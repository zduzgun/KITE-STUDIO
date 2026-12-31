//! Temporary sandbox directories, PDB/PDBQT/SDF writers, pocket config writers, and MSA staging.

use std::fmt::Write as _;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use kite_proto::{AffinityConfig, AffinityMsaMode, DockingPoseRow, GridBox, InlineFilePayload, PocketFormat};

use crate::apex::prep::{covalent_radius, PreppedDockingInputs};
use crate::formats::kekulize_bond_orders;
use crate::{decode_base64_standard, CoreError, ParsedAtom};

static TEMP_DIR_SEQ: AtomicU64 = AtomicU64::new(1);

pub(crate) fn working_dir_io_error(
    operation: &str,
    path: &Path,
    source: std::io::Error,
) -> CoreError {
    let hint = match source.kind() {
        std::io::ErrorKind::PermissionDenied => {
            "Check write permissions on this directory or set TEMP/TMP to a writable folder."
        }
        std::io::ErrorKind::NotFound => {
            "Parent path could not be located; verify the drive/path exists or set TEMP/TMP to a writable directory."
        }
        std::io::ErrorKind::AlreadyExists => {
            "A file or conflicting entry already occupies this path; set TEMP/TMP to a writable directory."
        }
        _ => "Verify disk space, path validity, and write permissions for the working directory (TEMP/TMP).",
    };
    CoreError::WorkingDirIo {
        operation: operation.to_string(),
        path: path.display().to_string(),
        hint: hint.to_string(),
        source,
    }
}

pub(crate) struct TempDirGuard {
    pub path: PathBuf,
}

impl TempDirGuard {
    pub fn create(prefix: &str) -> Result<Self, CoreError> {
        let base = crate::safe_temp_dir();
        Self::create_in(&base, prefix)
    }

    pub fn create_in(base: &Path, prefix: &str) -> Result<Self, CoreError> {
        if base.exists() {
            if !base.is_dir() {
                return Err(CoreError::WorkingDirIo {
                    operation: "Create temporary working directory".to_string(),
                    path: base.display().to_string(),
                    hint: "Configured working/TEMP path points to an existing file rather than a directory. Point TEMP/TMP to a writable folder and retry.".to_string(),
                    source: std::io::Error::new(
                        std::io::ErrorKind::AlreadyExists,
                        "parent working path is a file, not a directory",
                    ),
                });
            }
        } else if let Err(source) = fs::create_dir_all(base) {
            return Err(working_dir_io_error(
                "Create parent working directory",
                base,
                source,
            ));
        }

        let pid = std::process::id();
        for _ in 0..32 {
            let seq = TEMP_DIR_SEQ.fetch_add(1, Ordering::Relaxed);
            let nanos = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos() & 0xffff_ffff)
                .unwrap_or(0);
            let dir = base.join(format!("{prefix}_{pid}_{nanos:08x}_{seq}"));
            match fs::create_dir(&dir) {
                Ok(()) => return Ok(Self { path: dir }),
                Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
                Err(source) => {
                    return Err(working_dir_io_error(
                        "Create temporary working directory",
                        &dir,
                        source,
                    ));
                }
            }
        }
        Err(working_dir_io_error(
            "Create temporary working directory",
            &base.join(prefix),
            std::io::Error::new(
                std::io::ErrorKind::AlreadyExists,
                "failed to allocate unique temporary working directory",
            ),
        ))
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.path);
    }
}

pub(crate) fn write_filtered_receptor_pdb(
    path: &Path,
    inputs: &PreppedDockingInputs,
    centroid: [f64; 3],
) -> Result<(), CoreError> {
    let mut out = String::with_capacity(inputs.receptor_atoms.len() * 82 + 16);
    for (idx, atom) in inputs.receptor_atoms.iter().enumerate() {
        let serial = ((idx + 1) % 100_000).max(1);
        let rec = if atom.is_hetatm || atom.is_metal || atom.res_name == "HOH" {
            "HETATM"
        } else {
            "ATOM  "
        };
        let x = atom.x + centroid[0];
        let y = atom.y + centroid[1];
        let z = atom.z + centroid[2];
        let chain = atom.residue_key.0.chars().next().unwrap_or('A');
        let ins = atom.residue_key.2;
        let name_field = if atom.atom_name.len() >= 4 {
            format!("{:<4.4}", atom.atom_name)
        } else {
            format!(" {:<3}", atom.atom_name)
        };
        let _ = writeln!(
            out,
            "{rec}{serial:>5} {name_field} {:>3} {chain}{:>4}{ins}   {x:8.3}{y:8.3}{z:8.3}  1.00  0.00          {:>2}",
            atom.res_name,
            atom.residue_key.1,
            atom.elem
        );
    }
    out.push_str("END\n");
    fs::write(path, out).map_err(|source| working_dir_io_error("Write staged receptor PDB", path, source))
}

pub(crate) fn write_auto_receptor_pdbqt(
    path: &Path,
    inputs: &PreppedDockingInputs,
    centroid: [f64; 3],
) -> Result<(), CoreError> {
    crate::apex::vina::write_vina_receptor_pdbqt(path, inputs, centroid)
}

pub(crate) fn infer_kekule_bond_orders_from_3d(
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
) -> Vec<u8> {
    let n = atoms.len();
    let mut max_val = vec![4i32; n];
    let mut deg = vec![0i32; n];
    for &(u, v) in bonds {
        if u < n && v < n {
            deg[u] += 1;
            deg[v] += 1;
        }
    }
    for (i, atom) in atoms.iter().enumerate() {
        max_val[i] = match atom.elem.as_str() {
            "C" => 4,
            "N" => 3,
            "O" => 2,
            "S" => {
                if deg[i] > 2 {
                    6
                } else {
                    2
                }
            }
            "P" => {
                if deg[i] > 3 {
                    5
                } else {
                    3
                }
            }
            "F" | "CL" | "BR" | "I" => 1,
            _ => 4,
        };
    }

    let mut orders = vec![1u8; bonds.len()];
    let mut used_val = deg;

    // Seed non-aromatic double/triple bonds from `chem_graph` first so valence-aware functional
    // groups (e.g. carbonyls, elongated push-pull exocyclic sp2=sp2 C=C in 1U4D DBQ) take priority
    // over naive distance thresholds before Kekulizing aromatic rings below.
    let cg = crate::chem_graph::build_chem_graph_with_inputs(atoms, Some(bonds), None, &[]);
    let hi_map = crate::chem_graph::heavy_index_map(&cg, n);
    let cg_orders = crate::chem_graph::bond_order_map_from_graph(&cg);
    for (bi, &(u, v)) in bonds.iter().enumerate() {
        if u >= n || v >= n {
            continue;
        }
        if let (Some(hu), Some(hv)) = (hi_map[u], hi_map[v]) {
            if !cg.is_aromatic[hu] && !cg.is_aromatic[hv] {
                let key = if hu < hv { (hu, hv) } else { (hv, hu) };
                let ord = cg_orders.get(&key).copied().unwrap_or(1);
                if ord == 3 && used_val[u] + 2 <= max_val[u] && used_val[v] + 2 <= max_val[v] {
                    orders[bi] = 3;
                    used_val[u] += 2;
                    used_val[v] += 2;
                } else if ord == 2 && used_val[u] < max_val[u] && used_val[v] < max_val[v] {
                    orders[bi] = 2;
                    used_val[u] += 1;
                    used_val[v] += 1;
                }
            }
        }
    }

    let mut indexed: Vec<(usize, f64)> = bonds
        .iter()
        .enumerate()
        .map(|(bi, &(u, v))| {
            let dx = f64::from(atoms[u].x - atoms[v].x);
            let dy = f64::from(atoms[u].y - atoms[v].y);
            let dz = f64::from(atoms[u].z - atoms[v].z);
            (bi, (dx * dx + dy * dy + dz * dz).sqrt())
        })
        .collect();
    indexed.sort_by(|a, b| a.1.total_cmp(&b.1));

    for (bi, d) in indexed {
        if orders[bi] != 1 {
            continue;
        }
        let (u, v) = bonds[bi];
        let (ea, eb) = (atoms[u].elem.as_str(), atoms[v].elem.as_str());
        let expected_single = covalent_radius(ea) + covalent_radius(eb);
        if d <= expected_single * 0.82 && used_val[u] + 2 <= max_val[u] && used_val[v] + 2 <= max_val[v]
        {
            orders[bi] = 3;
            used_val[u] += 2;
            used_val[v] += 2;
        } else if d <= expected_single * 0.93
            && used_val[u] < max_val[u]
            && used_val[v] < max_val[v]
        {
            orders[bi] = 2;
            used_val[u] += 1;
            used_val[v] += 1;
        }
    }

    orders
}

/// Optional stereochemical, formal-charge, and exact Cartesian coordinate metadata for V2000 SDF writing (`T-4`, `T-6b`).
#[derive(Debug, Clone, Copy, Default)]
pub(crate) struct SdfWriteMeta<'a> {
    pub bond_stereos: Option<&'a [u8]>,
    pub formal_charges: Option<&'a [i8]>,
    pub atom_parities: Option<&'a [u8]>,
    pub raw_coords_exact: Option<&'a [[f64; 3]]>,
    pub source_dim_code: Option<&'a str>,
}

pub(crate) fn format_single_sdf_record(
    mol_name: &str,
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
    orders: &[u8],
    centroid: [f64; 3],
    centered_override: Option<&[f32]>,
    tags: &[(&str, String)],
) -> String {
    format_single_sdf_record_with_meta(
        mol_name,
        atoms,
        bonds,
        orders,
        centroid,
        centered_override,
        tags,
        SdfWriteMeta::default(),
    )
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn format_single_sdf_record_with_meta(
    mol_name: &str,
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
    orders: &[u8],
    centroid: [f64; 3],
    centered_override: Option<&[f32]>,
    tags: &[(&str, String)],
    meta: SdfWriteMeta<'_>,
) -> String {
    let clean_name = if mol_name.trim().is_empty() {
        "LIG"
    } else {
        mol_name.trim()
    };

    let mut coords: Vec<[f64; 3]> = Vec::with_capacity(atoms.len());
    let mut has_nonzero_z = false;
    for (idx, atom) in atoms.iter().enumerate() {
        let [x, y, z] = if let Some(ov) = centered_override {
            [
                f64::from(ov[idx * 3]) + centroid[0],
                f64::from(ov[idx * 3 + 1]) + centroid[1],
                f64::from(ov[idx * 3 + 2]) + centroid[2],
            ]
        } else if let Some(raw) = meta.raw_coords_exact.and_then(|s| s.get(idx)) {
            *raw
        } else {
            [
                f64::from(atom.x) + centroid[0],
                f64::from(atom.y) + centroid[1],
                f64::from(atom.z) + centroid[2],
            ]
        };
        if z.abs() > 1e-4 {
            has_nonzero_z = true;
        }
        coords.push([x, y, z]);
    }

    // MDL CTFile V2000 line 2 columns 21-22 (0-based 20..22): "3D" whenever any non-zero Z coordinate
    // exists (eliminates RDKit "molecule is tagged as 2D" warning) or source declared 3D; "2D" for true planar 2D.
    let dim_code = if has_nonzero_z || matches!(meta.source_dim_code, Some("3D")) {
        "3D"
    } else {
        "2D"
    };

    let mut out = String::with_capacity(atoms.len() * 72 + bonds.len() * 24 + 160);
    let _ = writeln!(out, "{clean_name}");
    // Exact 22-column V2000 program/timestamp/dimension line: "  KITE-Stu          3D" (cols 20..22 = dim)
    let _ = writeln!(out, "  KITE-Stu          {dim_code}");
    let _ = writeln!(out);
    let _ = writeln!(
        out,
        "{:>3}{:>3}  0  0  0  0  0  0  0  0999 V2000",
        atoms.len(),
        bonds.len()
    );

    let mut charge_entries: Vec<(usize, i8)> = Vec::new();
    for (idx, atom) in atoms.iter().enumerate() {
        let [x, y, z] = coords[idx];
        let sym = crate::formats::titlecase_element_symbol(&atom.elem);
        let parity = meta
            .atom_parities
            .and_then(|p| p.get(idx).copied())
            .filter(|&v| v <= 3)
            .unwrap_or(0);
        if let Some(chg) = meta.formal_charges.and_then(|c| c.get(idx).copied()) {
            if chg != 0 {
                charge_entries.push((idx + 1, chg));
            }
        }
        let _ = writeln!(
            out,
            "{x:10.4}{y:10.4}{z:10.4} {:<3} 0  0{:>3}  0  0  0  0  0  0  0  0  0",
            sym, parity
        );
    }

    for (idx, &(u, v)) in bonds.iter().enumerate() {
        let ord = orders[idx].clamp(1, 3);
        let stereo = meta
            .bond_stereos
            .and_then(|s| s.get(idx).copied())
            .filter(|&st| matches!(st, 0 | 1 | 3 | 4 | 6))
            .unwrap_or(0);
        let _ = writeln!(
            out,
            "{:>3}{:>3}{:>3}{:>3}  0  0  0",
            u + 1,
            v + 1,
            ord,
            stereo
        );
    }

    // Emit MDL V2000 M  CHG lines (up to 8 entries per line) whenever non-zero formal charges exist.
    for chunk in charge_entries.chunks(8) {
        let _ = write!(out, "M  CHG{:>3}", chunk.len());
        for &(atom_1based, chg) in chunk {
            let _ = write!(out, "{:>4}{:>4}", atom_1based, chg);
        }
        out.push('\n');
    }

    out.push_str("M  END\n");
    for (k, v) in tags {
        if !v.trim().is_empty() {
            let _ = writeln!(out, ">  <{k}>\n{v}\n");
        }
    }
    out.push_str("$$$$\n");
    out
}

/// Writes a single heavy-atom Kekule V2000 SDF preserving exact `0..atoms.len()` atom ordering.
pub(crate) fn write_ligand_kekule_sdf(
    path: &Path,
    mol_name: &str,
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
    explicit_orders: Option<&[u8]>,
    centroid: [f64; 3],
    centered_override: Option<&[f32]>,
) -> Result<(), CoreError> {
    write_ligand_kekule_sdf_with_meta(
        path,
        mol_name,
        atoms,
        bonds,
        explicit_orders,
        centroid,
        centered_override,
        SdfWriteMeta::default(),
    )
}

/// Writes a single heavy-atom Kekule V2000 SDF with full stereo, formal charge, dim-tag, and exact coordinate preservation.
#[allow(clippy::too_many_arguments)]
pub(crate) fn write_ligand_kekule_sdf_with_meta(
    path: &Path,
    mol_name: &str,
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
    explicit_orders: Option<&[u8]>,
    centroid: [f64; 3],
    centered_override: Option<&[f32]>,
    meta: SdfWriteMeta<'_>,
) -> Result<(), CoreError> {
    let orders = match explicit_orders {
        Some(raw) if raw.len() == bonds.len() && !raw.is_empty() => {
            kekulize_bond_orders(atoms, bonds, raw)
        }
        _ => infer_kekule_bond_orders_from_3d(atoms, bonds),
    };
    let out = format_single_sdf_record_with_meta(
        mol_name,
        atoms,
        bonds,
        &orders,
        centroid,
        centered_override,
        &[],
        meta,
    );
    fs::write(path, out).map_err(|source| working_dir_io_error("Write staged ligand SDF", path, source))
}

/// Serializes multiple docked `DockingPoseRow`s (e.g. from Vina, GNINA, or Apex) into one
/// multi-record Kekule V2000 `.sdf` suitable for universal or batch Boltz-2 GPU rescoring.
#[allow(dead_code)]
pub(crate) fn write_multi_pose_kekule_sdf(
    path: &Path,
    mol_name: &str,
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
    explicit_orders: Option<&[u8]>,
    centroid: [f64; 3],
    poses: &[DockingPoseRow],
) -> Result<(), CoreError> {
    let orders = match explicit_orders {
        Some(raw) if raw.len() == bonds.len() && !raw.is_empty() => {
            kekulize_bond_orders(atoms, bonds, raw)
        }
        _ => infer_kekule_bond_orders_from_3d(atoms, bonds),
    };
    let expected = atoms.len() * 3;
    let mut combined = String::with_capacity(poses.len() * (atoms.len() * 72 + 128));
    let clean_stem = if mol_name.trim().is_empty() {
        "LIG"
    } else {
        mol_name.trim()
    };
    for pose in poses {
        if pose.coords_centered.len() != expected {
            return Err(CoreError::InvalidLigandCoords {
                id: clean_stem.to_string(),
                field: "coords_centered",
                atoms: atoms.len(),
                expected,
                actual: pose.coords_centered.len(),
            });
        }
        let eng = if pose.source_engine.trim().is_empty() {
            "dock"
        } else {
            pose.source_engine.trim()
        };
        let title = format!("{clean_stem}_pose_{}_{}", pose.pose_id, eng);
        let mut tags: Vec<(&str, String)> = vec![
            ("KITE3_SOURCE_ENGINE", eng.to_string()),
            ("KITE3_ENGINE_RANK", pose.engine_rank.to_string()),
        ];
        if let Some(native) = pose.native_score.filter(|v| v.is_finite()) {
            tags.push(("KITE3_NATIVE_SCORE", format!("{native:.4}")));
        }
        if let Some(cr) = pose.cnn_rank {
            tags.push(("KITE3_CNN_RANK", cr.to_string()));
        }
        if let Some(cs) = pose.cnn_score {
            tags.push(("CNNscore", format!("{cs:.5}")));
        }
        if let Some(pk) = pose.cnn_affinity_pk {
            tags.push(("CNNaffinity", format!("{pk:.5}")));
        }
        combined.push_str(&format_single_sdf_record(
            &title,
            atoms,
            bonds,
            &orders,
            centroid,
            Some(&pose.coords_centered),
            &tags,
        ));
    }
    fs::write(path, combined).map_err(|source| {
        working_dir_io_error("Write staged multi-pose SDF", path, source)
    })
}

pub(crate) fn write_pocket_file(
    dir: &Path,
    grid_box: &GridBox,
    format: PocketFormat,
) -> Result<(PathBuf, String), CoreError> {
    match format {
        PocketFormat::ConfigTxt => {
            let p = dir.join("config.txt");
            let text = format!(
                "center_x = {:.4}\ncenter_y = {:.4}\ncenter_z = {:.4}\nsize_x = {:.4}\nsize_y = {:.4}\nsize_z = {:.4}\n",
                grid_box.center[0],
                grid_box.center[1],
                grid_box.center[2],
                grid_box.size[0],
                grid_box.size[1],
                grid_box.size[2]
            );
            fs::write(&p, &text)
                .map_err(|source| working_dir_io_error("Write docking config.txt", &p, source))?;
            Ok((p, text))
        }
        PocketFormat::BoxJson => {
            #[derive(serde::Serialize)]
            struct BoxJsonPayload {
                #[serde(rename = "center_A")]
                center_a: [f32; 3],
                #[serde(rename = "size_A")]
                size_a: [f32; 3],
            }
            let p = dir.join("box.json");
            // Serialize directly from [f32; 3] so serde_json/ryu emits shortest exact f32 decimals
            // (e.g. 13.426, 19.057) without f32->f64 widening noise (13.425999641418457) that can
            // perturb docking grid discretization boundaries on sensitive targets.
            let payload = BoxJsonPayload {
                center_a: grid_box.center,
                size_a: grid_box.size,
            };
            let text = serde_json::to_string_pretty(&payload)?;
            fs::write(&p, &text)
                .map_err(|source| working_dir_io_error("Write docking box.json", &p, source))?;
            Ok((p, text))
        }
    }
}

pub(crate) fn write_inline_payload(
    dir: &Path,
    default_name: &str,
    payload: &InlineFilePayload,
) -> Result<PathBuf, CoreError> {
    let fname = Path::new(&payload.filename)
        .file_name()
        .and_then(|s| s.to_str())
        .filter(|s| !s.is_empty())
        .unwrap_or(default_name);
    let path = dir.join(fname);
    fs::write(&path, &payload.content)
        .map_err(|source| working_dir_io_error("Write staged inline payload", &path, source))?;
    Ok(path)
}

/// Splits an optional `CHAIN:` prefix without misclassifying Windows drive letters (`C:\...`).
pub(crate) fn split_optional_msa_chain_prefix(raw: &str) -> (Option<&str>, &str) {
    let trimmed = raw.trim();
    if let Some((prefix, rest)) = trimmed.split_once(':') {
        let is_windows_drive = prefix.len() == 1
            && prefix.chars().all(|ch| ch.is_ascii_alphabetic())
            && !rest.starts_with(r"\\?\")
            && (rest.starts_with('\\') || rest.starts_with('/'));
        if !is_windows_drive
            && !prefix.is_empty()
            && prefix.len() <= 4
            && prefix.chars().all(|ch| ch.is_ascii_alphanumeric())
        {
            return (Some(prefix), rest);
        }
    }
    (None, trimmed)
}

/// Validates and stages `CHAIN:aln.a3m[.gz]` inline payloads and filesystem paths into `dir`,
/// returning CLI `--msa` string specs.
#[allow(dead_code)]
pub(crate) fn stage_msa_inputs(
    dir: &Path,
    cfg: &AffinityConfig,
) -> Result<Vec<String>, CoreError> {
    if cfg.msa_mode != AffinityMsaMode::LocalA3m {
        return Ok(Vec::new());
    }
    let msa_dir = dir.join("msa_inputs");
    let mut specs = Vec::new();

    for (idx, payload) in cfg.msa_files.iter().enumerate() {
        fs::create_dir_all(&msa_dir)
            .map_err(|source| working_dir_io_error("Create MSA staging directory", &msa_dir, source))?;
        let raw_name = payload.filename.trim();
        let (chain_prefix_ref, file_part) = split_optional_msa_chain_prefix(raw_name);
        let chain_prefix = chain_prefix_ref.map(str::to_string);
        let fname = Path::new(file_part)
            .file_name()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| format!("msa_{idx}.a3m"));
        let dest = msa_dir.join(format!("{idx:02}_{fname}"));
        let bytes = if let Some(b64) = payload.content.strip_prefix("base64:") {
            decode_base64_standard(b64)?
        } else {
            payload.content.as_bytes().to_vec()
        };
        fs::write(&dest, &bytes)
            .map_err(|source| working_dir_io_error("Write staged MSA file", &dest, source))?;
        match chain_prefix {
            Some(c) => specs.push(format!("{c}:{}", dest.display())),
            None => specs.push(dest.display().to_string()),
        }
    }

    for path_spec in &cfg.msa_paths {
        let trimmed = path_spec.trim();
        if trimmed.is_empty() {
            continue;
        }
        let (_, path_part) = split_optional_msa_chain_prefix(trimmed);
        let check_path = Path::new(path_part);
        if !check_path.is_file() {
            return Err(CoreError::InvalidDockingConfig {
                field: "affinity.msa_paths".to_string(),
                reason: format!("MSA file not found: {}", check_path.display()),
            });
        }
        specs.push(trimmed.to_string());
    }

    if specs.is_empty() {
        return Err(CoreError::InvalidDockingConfig {
            field: "affinity.msa_mode".to_string(),
            reason: "local_a3m MSA mode requires at least one `.a3m` / `.a3m.gz` file".to_string(),
        });
    }

    Ok(specs)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apex::prep::PreppedAtom;
    use crate::CanonicalAtomId;
    use kite_proto::KiteErrorCode;

    struct CleanupDir(PathBuf);
    impl Drop for CleanupDir {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    #[test]
    fn windows_drive_letter_is_not_treated_as_msa_chain_prefix() {
        assert_eq!(
            split_optional_msa_chain_prefix(r"C:\msa\receptor.a3m.gz"),
            (None, r"C:\msa\receptor.a3m.gz")
        );
        assert_eq!(
            split_optional_msa_chain_prefix("D:/data/chain_a.a3m"),
            (None, "D:/data/chain_a.a3m")
        );
        assert_eq!(
            split_optional_msa_chain_prefix(r"A:C:\msa\chain_a.a3m"),
            (Some("A"), r"C:\msa\chain_a.a3m")
        );
        assert_eq!(
            split_optional_msa_chain_prefix("B:chain_b.a3m.gz"),
            (Some("B"), "chain_b.a3m.gz")
        );
        assert_eq!(
            split_optional_msa_chain_prefix(r"A:\\?\D:\data\chain_a.a3m"),
            (Some("A"), r"\\?\D:\data\chain_a.a3m")
        );
    }

    #[test]
    fn t5_temp_dir_guard_creates_missing_parents_and_separates_file_or_perm_errors() {
        let root = std::env::temp_dir().join(format!(
            "kite_t5_unit_{}_{}",
            std::process::id(),
            TEMP_DIR_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        let _cleanup = CleanupDir(root.clone());

        // 1. Missing 2-level parent directory is safely created and cleaned up
        let nested = root.join("missing_lvl1").join("missing_lvl2");
        assert!(!nested.exists());
        {
            let guard = TempDirGuard::create_in(&nested, "kite_t5_ok").expect("create missing parents");
            assert!(guard.path.is_dir());
        }

        // 2. Existing file at working-dir path returns WORKING_DIR_ERROR (NOT IO_ERROR / "failed to read input file")
        let blocker_file = root.join("not_a_dir.txt");
        fs::write(&blocker_file, b"file blocking dir").expect("write blocker file");
        let err = TempDirGuard::create_in(&blocker_file, "kite_t5_block")
            .err()
            .expect("file as dir must fail");
        let se = err.to_structured_error();
        assert_eq!(se.code, KiteErrorCode::WorkingDirError);
        assert!(!se.message.to_ascii_lowercase().contains("failed to read input file"), "msg={}", se.message);
        assert!(se.message.contains("file"), "msg={}", se.message);

        // 3. Controlled PermissionDenied mapping also yields WORKING_DIR_ERROR with remediation hint
        let perm_err = working_dir_io_error(
            "Create temporary working directory",
            &root.join("denied"),
            std::io::Error::new(std::io::ErrorKind::PermissionDenied, "access denied"),
        );
        let perm_se = perm_err.to_structured_error();
        assert_eq!(perm_se.code, KiteErrorCode::WorkingDirError);
        assert!(perm_se.message.contains("permission"), "msg={}", perm_se.message);
        assert!(!perm_se.message.to_ascii_lowercase().contains("failed to read input file"));
    }

    #[test]
    fn t4_t6b_sdf_writer_sets_3d_or_2d_dim_tag_preserves_stereo_charges_and_exact_coords() {
        let mk_atom = |idx: usize, elem: &str, x: f32, y: f32, z: f32| ParsedAtom {
            id: CanonicalAtomId {
                model: 1,
                chain: "L".to_string(),
                res_seq: 1,
                ins_code: ' ',
                res_name: "LIG".to_string(),
                atom_name: format!("{elem}{}", idx + 1),
                alt_loc: ' ',
            },
            serial: (idx + 1) as i32,
            x,
            y,
            z,
            elem: elem.to_string(),
            is_hetatm: true,
            b_factor: None,
        };

        // 3D molecule with non-zero Z, wedge bond stereo (1), and formal charge (+1, -1)
        let atoms_3d = vec![
            mk_atom(0, "N", 0.0, 0.0, 0.0),
            mk_atom(1, "C", 1.45, 0.0, 0.5),
            mk_atom(2, "O", 2.20, 1.10, -0.35),
        ];
        let raw_exact = vec![[1.2345, -2.3456, 3.4567], [2.6845, -2.3456, 3.9567], [3.4345, -1.2456, 3.1067]];
        let bonds = vec![(0, 1), (1, 2)];
        let orders = vec![1, 1];
        let stereos = vec![1, 6];
        let charges = vec![1i8, 0, -1];
        let parities = vec![0u8, 2, 0];

        let sdf_3d = format_single_sdf_record_with_meta(
            "TEST_3D",
            &atoms_3d,
            &bonds,
            &orders,
            [99.0, -50.0, 12.0], // must be ignored when raw_coords_exact is supplied!
            None,
            &[],
            SdfWriteMeta {
                bond_stereos: Some(&stereos),
                formal_charges: Some(&charges),
                atom_parities: Some(&parities),
                raw_coords_exact: Some(&raw_exact),
                source_dim_code: Some("3D"),
            },
        );
        let lines_3d: Vec<&str> = sdf_3d.lines().collect();
        assert_eq!(lines_3d[1].get(20..22), Some("3D"), "line2={:?}", lines_3d[1]);
        assert!(lines_3d[4].contains("    1.2345   -2.3456    3.4567"), "atom0={:?}", lines_3d[4]);
        assert!(lines_3d[5].get(39..42).map(str::trim) == Some("2"), "parity={:?}", lines_3d[5]);
        assert!(lines_3d[7].get(9..12).map(str::trim) == Some("1"), "bond0 stereo={:?}", lines_3d[7]);
        assert!(lines_3d[8].get(9..12).map(str::trim) == Some("6"), "bond1 stereo={:?}", lines_3d[8]);
        assert!(sdf_3d.contains("M  CHG  2   1   1   3  -1"), "missing M CHG:\n{sdf_3d}");

        // True planar 2D molecule (all Z == 0) emits "2D" dim code
        let atoms_2d = vec![
            mk_atom(0, "C", 0.0, 0.0, 0.0),
            mk_atom(1, "O", 1.4, 0.0, 0.0),
        ];
        let sdf_2d = format_single_sdf_record_with_meta(
            "TEST_2D",
            &atoms_2d,
            &[(0, 1)],
            &[2],
            [0.0, 0.0, 0.0],
            None,
            &[],
            SdfWriteMeta {
                source_dim_code: Some("2D"),
                ..Default::default()
            },
        );
        let lines_2d: Vec<&str> = sdf_2d.lines().collect();
        assert_eq!(lines_2d[1].get(20..22), Some("2D"), "line2={:?}", lines_2d[1]);
    }

    #[test]
    fn t6a_receptor_pdb_writer_marks_organic_cofactors_as_hetatm() {
        let root = std::env::temp_dir().join(format!(
            "kite_t6a_writer_{}_{}",
            std::process::id(),
            TEMP_DIR_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&root).unwrap();
        let _cleanup = CleanupDir(root.clone());

        let inputs = PreppedDockingInputs {
            complex_id: "TEST".to_string(),
            ligand_atoms: Vec::new(),
            ligand_bonds: Vec::new(),
            ligand_torsions: Vec::new(),
            receptor_atoms: vec![
                PreppedAtom {
                    x: 1.0, y: 2.0, z: 3.0, elem: "C".to_string(), charge: 0.0, vdw_radius: 1.9,
                    is_donor: false, is_acceptor: false, is_hydrophobic: true,
                    is_metal: false, is_hetatm: false, metal_coordinating: false,
                    residue_key: ("A".to_string(), 10, ' '), atom_name: "CA".to_string(), res_name: "ALA".to_string(),
                    formal_charge: 0, ad4_type: String::new(), polar_h_count: 0, polar_h_charge: 0.0,
                    is_aromatic: false, is_carbonyl_c: false, protonation_mode: kite_proto::ProtonationMode::PhysiologicalPh74,
                },
                PreppedAtom {
                    x: 4.0, y: 5.0, z: 6.0, elem: "P".to_string(), charge: 0.05, vdw_radius: 2.1,
                    is_donor: false, is_acceptor: false, is_hydrophobic: false,
                    is_metal: false, is_hetatm: true, metal_coordinating: false,
                    residue_key: ("A".to_string(), 201, ' '), atom_name: "PA".to_string(), res_name: "NAP".to_string(),
                    formal_charge: 0, ad4_type: String::new(), polar_h_count: 0, polar_h_charge: 0.0,
                    is_aromatic: false, is_carbonyl_c: false, protonation_mode: kite_proto::ProtonationMode::PhysiologicalPh74,
                },
            ],
            flexible_hinges: Vec::new(),
            prep_report: Default::default(),
        };
        let pdb_path = root.join("rec.pdb");
        write_filtered_receptor_pdb(&pdb_path, &inputs, [0.0, 0.0, 0.0]).unwrap();
        let text = fs::read_to_string(&pdb_path).unwrap();
        let lines: Vec<&str> = text.lines().collect();
        assert!(lines[0].starts_with("ATOM  ") && lines[0].contains("ALA"), "line0={}", lines[0]);
        assert!(lines[1].starts_with("HETATM") && lines[1].contains("NAP"), "line1={}", lines[1]);
    }

    #[test]
    fn t6c_box_json_writer_preserves_clean_f32_decimals_without_widening_noise() {
        let root = std::env::temp_dir().join(format!(
            "kite_t6c_box_{}_{}",
            std::process::id(),
            TEMP_DIR_SEQ.fetch_add(1, Ordering::Relaxed)
        ));
        fs::create_dir_all(&root).unwrap();
        let _cleanup = CleanupDir(root.clone());

        let gb = GridBox {
            center: [13.426, 15.922, -10.441],
            size: [19.057, 18.805, 16.036],
            padding_angstrom: 4.0,
        };
        let (_p, text) = write_pocket_file(&root, &gb, PocketFormat::BoxJson).unwrap();
        assert!(text.contains("13.426,"), "clean center X expected, got:\n{text}");
        assert!(text.contains("19.057,"), "clean size X expected, got:\n{text}");
        assert!(text.contains("16.036"), "clean size Z expected, got:\n{text}");
        assert!(!text.contains("13.425999"), "f32->f64 widening noise must not appear:\n{text}");
    }
}
