//! Clean-room pure-Rust PDBQT preparation, AutoDock Vina (`v1.2.7`+, Apache-2.0) discovery,
//! single-ligand & batch docking execution, and output parsing.

use std::collections::{BTreeMap, BTreeSet, HashMap, VecDeque};
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant, UNIX_EPOCH};

pub(crate) const VINA_ZERO_POSES_DETAIL: &str = "VINA_ZERO_POSES";

use kite_proto::{
    ApexCitation, ApexPipeline, ApexRunArtifacts, BatchDockingReport, BatchDockingSpec,
    BatchItemStatus, BatchJobStatus, BatchLigandResult, BatchProgressEvent, DiscoveredApexBinary,
    DockingJobResult, DockingJobSpec, DockingPoseRow, DockingProgressEvent, FlexReceptorAtomCoord,
    FlexibleSideChainMode, GridBox, InputPrepAudit, InteractionKind, ScoreBreakdown,
    ScoringFunction,
};

use super::batch::{
    failed_item_result, finalize_batch_results, prepare_ligand_coordinates, skipped_item_result,
    validate_ligand_explicit_h_for_engine,
};
use super::external::{
    clean_display_path, configure_kite_command, run_command_with_timeout, working_dir_io_error,
    TempDirGuard,
};
use super::prep::{
    covalent_radius, prepare_batch_ligand_inputs_from_snapshot_with_orders, PreppedAtom,
    PreppedDockingInputs, PreppedReceptorSnapshot,
};
use crate::formats::detect_stereo_defining_explicit_h;
use crate::sha256::sha256_hex;
use crate::registry::{LoadedReceptorBundle, StoredLigand};
use crate::{analyze_interactions_on_parsed, fnv1a32, CoreError, ParsedAtom, ParsedComplex, StudioCore};

#[derive(Clone, Debug)]
struct CachedVinaProbe {
    modified_nanos: u128,
    version: Option<String>,
}

static VINA_PROBE_CACHE: OnceLock<Mutex<BTreeMap<PathBuf, CachedVinaProbe>>> = OnceLock::new();

#[derive(Clone, Debug)]
pub(crate) struct ResolvedVinaBinary {
    pub path: PathBuf,
    pub version: String,
}

#[derive(Clone, Debug)]
pub struct GeneratedLigandPdbqt {
    pub pdbqt_text: String,
    pub heavy_index_order: Vec<usize>,
    pub active_torsions: usize,
    pub unsupported_elements: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct ParsedVinaPose {
    pub affinity_kcal: f32,
    pub rmsd_lb: f32,
    pub rmsd_ub: f32,
    pub coords_centered: Vec<f32>,
    pub flex_receptor_coords: Vec<FlexReceptorAtomCoord>,
}

fn binary_modified_nanos(path: &Path) -> u128 {
    fs::metadata(path)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0)
}

fn expand_vina_binary_candidate(path: &Path) -> Option<PathBuf> {
    if path.is_file() {
        return Some(path.to_path_buf());
    }
    if !path.is_dir() {
        return None;
    }
    let names: &[&str] = if cfg!(windows) {
        &["vina.exe", "vina_1.2.7_win.exe", "vina"]
    } else if cfg!(target_os = "macos") {
        &["vina", "vina_1.2.7_mac_aarch64", "vina_1.2.7_mac_x86_64"]
    } else {
        &["vina", "vina_1.2.7_linux_x86_64", "vina_1.2.7_linux_aarch64"]
    };
    for name in names {
        let direct = path.join(name);
        if direct.is_file() {
            return Some(direct);
        }
    }
    for sub in ["bin", "resources/bin"] {
        let dir = path.join(sub);
        if dir.is_dir() {
            for name in names {
                let nested = dir.join(name);
                if nested.is_file() {
                    return Some(nested);
                }
            }
        }
    }
    None
}

fn find_vina_in_path_candidates() -> Vec<PathBuf> {
    let mut out = Vec::new();
    let Some(path_os) = std::env::var_os("PATH") else {
        return out;
    };
    let names: &[&str] = if cfg!(windows) {
        &["vina.exe", "vina_1.2.7_win.exe", "vina"]
    } else {
        &["vina"]
    };
    for dir in std::env::split_paths(&path_os) {
        for name in names {
            let cand = dir.join(name);
            if cand.is_file() {
                out.push(cand);
            }
        }
    }
    out
}

fn probe_vina_version(path: &Path) -> Option<String> {
    let mtime = binary_modified_nanos(path);
    let cache = VINA_PROBE_CACHE.get_or_init(|| Mutex::new(BTreeMap::new()));
    let key = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    if let Ok(guard) = cache.lock() {
        if let Some(hit) = guard.get(&key) {
            if hit.modified_nanos == mtime {
                return hit.version.clone();
            }
        }
    }

    let version = run_command_with_timeout(path, &["--version".to_string()], None, 5)
        .ok()
        .filter(|o| o.success)
        .and_then(|o| {
            let text = String::from_utf8_lossy(&o.stdout);
            let line = text.lines().next().map(str::trim).unwrap_or("");
            (!line.is_empty()).then(|| line.to_string())
        });

    if let Ok(mut guard) = cache.lock() {
        guard.insert(
            key,
            CachedVinaProbe {
                modified_nanos: mtime,
                version: version.clone(),
            },
        );
    }

    version
}

/// Discovers bundled or system-installed AutoDock Vina binaries.
pub fn discover_vina_binaries(bundled_bin_dir: Option<&Path>) -> Vec<DiscoveredApexBinary> {
    let mut candidates: Vec<(PathBuf, &'static str)> = Vec::new();

    if let Ok(env_val) = std::env::var("VINA_BIN_PATH") {
        let trimmed = env_val.trim();
        if !trimmed.is_empty() {
            candidates.push((PathBuf::from(trimmed), "VINA_BIN_PATH"));
        }
    }

    if let Some(bdir) = bundled_bin_dir {
        candidates.push((bdir.to_path_buf(), "bundled_resource_bin"));
    }
    let managed_vina_dir =
        crate::engine_manager::managed_engine_dir(kite_proto::EngineId::AutoDockVina);
    candidates.push((managed_vina_dir, "managed_engine_dir"));

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push((dir.to_path_buf(), "bundled_exe_dir"));
            candidates.push((dir.join("bin"), "bundled_bin_dir"));
            candidates.push((dir.join("resources").join("bin"), "bundled_resources_bin"));
            for anc in dir.ancestors().take(4) {
                candidates.push((
                    anc.join("apps")
                        .join("shell-tauri")
                        .join("src-tauri")
                        .join("resources")
                        .join("bin"),
                    "workspace_bundled_bin",
                ));
            }
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        candidates.push((
            cwd.join("apps")
                .join("shell-tauri")
                .join("src-tauri")
                .join("resources")
                .join("bin"),
            "workspace_bundled_bin",
        ));
        if cfg!(debug_assertions) || std::env::var_os("KITE_ALLOW_CWD_BIN").is_some() {
            candidates.push((cwd.join("bin"), "workspace_bin_dir"));
        }
    }

    #[cfg(windows)]
    {
        if let Ok(local_app_data) = std::env::var("LOCALAPPDATA") {
            let trimmed = local_app_data.trim();
            if !trimmed.is_empty() {
                candidates.push((PathBuf::from(trimmed).join("KITE").join("bin"), "user_local_bin"));
            }
        }
        if let Ok(profile) = std::env::var("USERPROFILE") {
            let trimmed = profile.trim();
            if !trimmed.is_empty() {
                candidates.push((PathBuf::from(trimmed).join(".kite").join("bin"), "user_home_bin"));
            }
        }
    }
    #[cfg(not(windows))]
    {
        if let Ok(home) = std::env::var("HOME") {
            let trimmed = home.trim();
            if !trimmed.is_empty() {
                let hp = PathBuf::from(trimmed);
                candidates.push((hp.join(".kite").join("bin"), "user_home_bin"));
                candidates.push((hp.join(".local").join("bin"), "user_local_bin"));
            }
        }
        candidates.push((PathBuf::from("/usr/local/bin"), "system_local_bin"));
        candidates.push((PathBuf::from("/usr/bin"), "system_bin"));
    }

    for pc in find_vina_in_path_candidates() {
        candidates.push((pc, "PATH"));
    }

    let mut seen: BTreeSet<String> = BTreeSet::new();
    let mut discovered = Vec::new();
    for (raw_path, source) in candidates {
        let Some(path) = expand_vina_binary_candidate(&raw_path) else {
            continue;
        };
        let norm_key = path
            .canonicalize()
            .unwrap_or_else(|_| path.clone())
            .display()
            .to_string()
            .to_ascii_lowercase();
        if !seen.insert(norm_key) {
            continue;
        }
        let version = probe_vina_version(&path);
        discovered.push(DiscoveredApexBinary {
            path: clean_display_path(&path),
            version,
            source: source.to_string(),
            ..Default::default()
        });
    }

    discovered
}

pub(crate) fn resolve_vina_binary(
    explicit_path: Option<&str>,
    bundled_bin_dir: Option<&Path>,
) -> Result<ResolvedVinaBinary, CoreError> {
    if let Some(raw) = explicit_path.map(str::trim).filter(|s| !s.is_empty()) {
        let p = expand_vina_binary_candidate(Path::new(raw)).ok_or_else(|| {
            CoreError::UnavailableKiteBinary(format!(
                "configured AutoDock Vina binary path does not resolve to an executable file: {raw}"
            ))
        })?;
        let ver = probe_vina_version(&p).unwrap_or_else(|| "AutoDock Vina".to_string());
        return Ok(ResolvedVinaBinary { path: p, version: ver });
    }

    if let Ok(env_val) = std::env::var("VINA_BIN_PATH") {
        let trimmed = env_val.trim();
        if !trimmed.is_empty() {
            let p = expand_vina_binary_candidate(Path::new(trimmed)).ok_or_else(|| {
                CoreError::UnavailableKiteBinary(format!(
                    "VINA_BIN_PATH points to missing binary: {trimmed}"
                ))
            })?;
            let ver = probe_vina_version(&p).unwrap_or_else(|| "AutoDock Vina".to_string());
            return Ok(ResolvedVinaBinary { path: p, version: ver });
        }
    }

    if let Some(first) = discover_vina_binaries(bundled_bin_dir).into_iter().next() {
        let p = PathBuf::from(&first.path);
        let ver = first
            .version
            .or_else(|| probe_vina_version(&p))
            .unwrap_or_else(|| "AutoDock Vina".to_string());
        return Ok(ResolvedVinaBinary { path: p, version: ver });
    }

    Err(CoreError::UnavailableKiteBinary(
        "No AutoDock Vina (`vina`) executable found. Run `npm run fetch:vina`, set VINA_BIN_PATH, or configure the Vina binary path in KITE Studio.".to_string(),
    ))
}

pub(crate) fn try_ad4_titlecase_element(elem_upper: &str) -> Option<&'static str> {
    match elem_upper {
        "C" => Some("C"),
        "N" => Some("N"),
        "O" => Some("O"),
        "S" => Some("S"),
        "P" => Some("P"),
        "H" | "D" => Some("H"),
        "F" => Some("F"),
        "CL" => Some("Cl"),
        "BR" => Some("Br"),
        "I" => Some("I"),
        "ZN" => Some("Zn"),
        "MG" => Some("Mg"),
        "FE" => Some("Fe"),
        "CA" => Some("Ca"),
        "MN" => Some("Mn"),
        "CU" => Some("Cu"),
        "NA" => Some("Na"),
        "K" => Some("K"),
        "B" => Some("B"),
        "SI" => Some("Si"),
        "SE" => Some("Se"),
        "CO" => Some("Co"),
        "NI" => Some("Ni"),
        "AS" => Some("As"),
        "CD" => Some("Cd"),
        "HG" => Some("Hg"),
        "PT" => Some("Pt"),
        "AU" => Some("Au"),
        "PB" => Some("Pb"),
        "LI" => Some("Li"),
        "AL" => Some("Al"),
        "SR" => Some("Sr"),
        "BA" => Some("Ba"),
        "SN" => Some("Sn"),
        "SB" => Some("Sb"),
        "TE" => Some("Te"),
        _ => None,
    }
}

pub(crate) fn vina_receptor_ad4_type(atom: &PreppedAtom) -> Result<&'static str, String> {
    let up = atom.elem.trim().to_ascii_uppercase();
    if atom.is_metal {
        return try_ad4_titlecase_element(&up).ok_or(up);
    }
    let res = atom.res_name.as_str();
    let aname = atom.atom_name.as_str();
    match up.as_str() {
        "C" => {
            if matches!(
                res,
                "PHE" | "TYR" | "TRP" | "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP"
            ) && !matches!(aname, "CA" | "C" | "CB")
            {
                Ok("A")
            } else {
                Ok("C")
            }
        }
        "O" => Ok("OA"),
        "N" => {
            // Amide / positively charged / non-acceptor donor nitrogens -> N;
            // acceptor-capable ring N (e.g. deprotonated His, neutral LYN, or cofactor N) -> NA.
            if aname == "N"
                || matches!(res, "ARG" | "LYS")
                || (res == "ASN" && aname == "ND2")
                || (res == "GLN" && aname == "NE2")
                || (res == "TRP" && aname == "NE1")
                || (matches!(res, "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP")
                    && matches!(aname, "ND1" | "NE2")
                    && !atom.is_acceptor)
            {
                Ok("N")
            } else {
                Ok("NA")
            }
        }
        "S" => {
            if matches!(res, "MET" | "CYS" | "CYM") || atom.is_donor || atom.is_acceptor {
                Ok("SA")
            } else {
                Ok("S")
            }
        }
        _ => try_ad4_titlecase_element(&up).ok_or(up),
    }
}

fn cross3_f64(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

/// Synthesizes chemically appropriate unit direction vectors for `h_count` polar hydrogens
/// (`1` linear/bent, `2` symmetric 120° fan, `3` exact 109.47° tetrahedral cone).
fn synthesize_polar_h_dirs(
    origin: [f64; 3],
    neighbors: &[[f64; 3]],
    h_count: usize,
) -> Vec<[f64; 3]> {
    if h_count == 0 {
        return Vec::new();
    }
    let base_dir = normalized_polar_h_dir(origin, neighbors, None);
    if h_count == 1 {
        return vec![base_dir];
    }
    let ortho = if base_dir[0].abs() < 0.8 {
        [1.0, 0.0, 0.0]
    } else {
        [0.0, 1.0, 0.0]
    };
    let t = cross3_f64(base_dir, ortho);
    let tl = (t[0] * t[0] + t[1] * t[1] + t[2] * t[2]).sqrt().max(1e-6);
    let u = [t[0] / tl, t[1] / tl, t[2] / tl];
    let mut dirs = Vec::with_capacity(h_count);
    if h_count == 2 {
        // Symmetric 120° fan for -NH2 / -NH2+ / H2O
        for hi in 0..2 {
            let sign = if hi == 0 { 0.866_025 } else { -0.866_025 };
            let along = 0.5;
            dirs.push([
                base_dir[0] * along + u[0] * sign,
                base_dir[1] * along + u[1] * sign,
                base_dir[2] * along + u[2] * sign,
            ]);
        }
    } else {
        // Exact 109.47° tetrahedral cone for -NH3+ (or general >=3-H cone)
        let v = cross3_f64(base_dir, u);
        let along = 1.0_f64 / 3.0_f64;
        let rad = (8.0_f64 / 9.0_f64).sqrt();
        for hi in 0..h_count {
            let angle = (hi as f64) * (2.0 * std::f64::consts::PI / (h_count as f64));
            let ca = angle.cos() * rad;
            let sa = angle.sin() * rad;
            dirs.push([
                base_dir[0] * along + u[0] * ca + v[0] * sa,
                base_dir[1] * along + u[1] * ca + v[1] * sa,
                base_dir[2] * along + u[2] * ca + v[2] * sa,
            ]);
        }
    }
    dirs
}

fn authoritative_receptor_polar_h(atom: &PreppedAtom) -> (usize, f64) {
    if atom.is_metal || !matches!(atom.elem.as_str(), "N" | "O" | "S") {
        return (0, 0.0);
    }
    if atom.polar_h_count > 0 {
        let q = if atom.polar_h_charge.abs() > 1e-6 {
            atom.polar_h_charge
        } else {
            0.200
        };
        (atom.polar_h_count, q)
    } else if atom.is_donor && atom.ad4_type.is_empty() {
        // Legacy fallback only when receptor_prep_v3 did not populate explicit counts
        (1, 0.200)
    } else {
        (0, 0.0)
    }
}

fn polar_h_bond_length(elem_upper: &str) -> f64 {
    match elem_upper {
        "O" => 0.97,
        "S" => 1.34,
        _ => 1.01,
    }
}

fn normalized_polar_h_dir(
    origin: [f64; 3],
    neighbors: &[[f64; 3]],
    preferred_dir: Option<[f64; 3]>,
) -> [f64; 3] {
    if let Some(pref) = preferred_dir {
        let l2 = pref[0] * pref[0] + pref[1] * pref[1] + pref[2] * pref[2];
        if l2 > 1e-8 {
            let inv = 1.0 / l2.sqrt();
            return [pref[0] * inv, pref[1] * inv, pref[2] * inv];
        }
    }
    if neighbors.is_empty() {
        return [0.0, 0.0, 1.0];
    }
    let mut sum = [0.0_f64; 3];
    for nb in neighbors {
        let dx = origin[0] - nb[0];
        let dy = origin[1] - nb[1];
        let dz = origin[2] - nb[2];
        let d = (dx * dx + dy * dy + dz * dz).sqrt();
        if d > 1e-6 {
            sum[0] += dx / d;
            sum[1] += dy / d;
            sum[2] += dz / d;
        }
    }
    let len = (sum[0] * sum[0] + sum[1] * sum[1] + sum[2] * sum[2]).sqrt();
    if len > 1e-5 {
        return [sum[0] / len, sum[1] / len, sum[2] / len];
    }
    // Nearly collinear opposite neighbors (sp/planar degeneracy): pick an orthogonal axis
    let v = [
        neighbors[0][0] - origin[0],
        neighbors[0][1] - origin[1],
        neighbors[0][2] - origin[2],
    ];
    let trial = if v[0].abs() < 0.8 {
        [1.0, 0.0, 0.0]
    } else {
        [0.0, 1.0, 0.0]
    };
    let cx = v[1] * trial[2] - v[2] * trial[1];
    let cy = v[2] * trial[0] - v[0] * trial[2];
    let cz = v[0] * trial[1] - v[1] * trial[0];
    let clen = (cx * cx + cy * cy + cz * cz).sqrt().max(1e-6);
    [cx / clen, cy / clen, cz / clen]
}

struct PdbqtAtomLine<'a> {
    rec: &'a str,
    serial: usize,
    atom_name: &'a str,
    res_name: &'a str,
    chain: char,
    res_seq: i32,
    ins_code: char,
    xyz: [f64; 3],
    charge: f64,
    ad_type: &'a str,
}

fn format_pdbqt_atom_line(p: PdbqtAtomLine<'_>) -> String {
    let wrapped_serial = ((p.serial - 1) % 99_999) + 1;
    let name_field = if p.atom_name.len() >= 4 {
        format!("{:<4.4}", p.atom_name)
    } else {
        format!(" {:<3}", p.atom_name)
    };
    let clamped_q = p.charge.clamp(-9.999, 9.999);
    format!(
        "{:<6}{wrapped_serial:>5} {name_field} {:>3} {}{:>4}{}   {:8.3}{:8.3}{:8.3}  1.00  0.00    {clamped_q:+6.3} {:<2}",
        p.rec,
        p.res_name,
        p.chain,
        p.res_seq,
        p.ins_code,
        p.xyz[0],
        p.xyz[1],
        p.xyz[2],
        p.ad_type,
    )
}

/// Writes a clean-room AutoDock Vina receptor `.pdbqt` including polar hydrogens (`HD`)
/// on heavy receptor donors so Vina detects H-bond donor terms accurately.
pub fn write_vina_receptor_pdbqt(
    path: &Path,
    inputs: &PreppedDockingInputs,
    centroid: [f64; 3],
) -> Result<(), CoreError> {
    // Spatial hash cell size 2.0 A -> O(N) covalent-neighbor lookup for polar H placement.
    const CELL_A: f64 = 2.0;
    let cell_of = |p: &PreppedAtom| -> (i32, i32, i32) {
        (
            (p.x / CELL_A).floor() as i32,
            (p.y / CELL_A).floor() as i32,
            (p.z / CELL_A).floor() as i32,
        )
    };
    let mut grid: HashMap<(i32, i32, i32), Vec<usize>> =
        HashMap::with_capacity(inputs.receptor_atoms.len());
    for (idx, a) in inputs.receptor_atoms.iter().enumerate() {
        if a.is_metal {
            continue;
        }
        grid.entry(cell_of(a)).or_default().push(idx);
    }

    let mut out = String::with_capacity(inputs.receptor_atoms.len() * 100 + 32);
    let mut serial = 1usize;

    for (idx, atom) in inputs.receptor_atoms.iter().enumerate() {
        let rec = if atom.is_metal || atom.res_name == "HOH" {
            "HETATM"
        } else {
            "ATOM  "
        };
        let chain = atom.residue_key.0.chars().next().unwrap_or('A');
        let ins = atom.residue_key.2;
        let ad_type: &str = if !atom.ad4_type.is_empty() {
            if atom.ad4_type == "UNSUPPORTED" {
                return Err(CoreError::InvalidDockingConfig {
                    field: "receptor".to_string(),
                    reason: format!(
                        "Unsupported AD4 receptor element '{}' at {}:{}.{} ({}) — silent fallback typing is disabled",
                        atom.elem, atom.residue_key.0, atom.residue_key.1, atom.atom_name, atom.res_name
                    ),
                });
            }
            atom.ad4_type.as_str()
        } else {
            vina_receptor_ad4_type(atom).map_err(|bad_elem| CoreError::InvalidDockingConfig {
                field: "receptor".to_string(),
                reason: format!(
                    "Unsupported AD4 receptor element '{}' at {}:{}.{} ({}) — silent fallback typing is disabled",
                    bad_elem, atom.residue_key.0, atom.residue_key.1, atom.atom_name, atom.res_name
                ),
            })?
        };
        let xyz = [
            atom.x + centroid[0],
            atom.y + centroid[1],
            atom.z + centroid[2],
        ];
        out.push_str(&format_pdbqt_atom_line(PdbqtAtomLine {
            rec,
            serial,
            atom_name: &atom.atom_name,
            res_name: &atom.res_name,
            chain,
            res_seq: atom.residue_key.1,
            ins_code: ins,
            xyz,
            charge: atom.charge,
            ad_type,
        }));
        out.push('\n');
        serial += 1;

        let (h_count, h_charge) = authoritative_receptor_polar_h(atom);
        if h_count > 0 {
            let (cx, cy, cz) = cell_of(atom);
            let mut nbs = Vec::new();
            let origin = [atom.x, atom.y, atom.z];
            for dx in -1..=1 {
                for dy in -1..=1 {
                    for dz in -1..=1 {
                        if let Some(bucket) = grid.get(&(cx + dx, cy + dy, cz + dz)) {
                            for &nb_idx in bucket {
                                if nb_idx == idx {
                                    continue;
                                }
                                let nb = &inputs.receptor_atoms[nb_idx];
                                let vx = nb.x - origin[0];
                                let vy = nb.y - origin[1];
                                let vz = nb.z - origin[2];
                                let d2 = vx * vx + vy * vy + vz * vz;
                                if (0.16..=3.61).contains(&d2) {
                                    nbs.push([nb.x, nb.y, nb.z]);
                                }
                            }
                        }
                    }
                }
            }
            let bl = polar_h_bond_length(&atom.elem);
            for dir in synthesize_polar_h_dirs(origin, &nbs, h_count) {
                let h_xyz = [
                    xyz[0] + dir[0] * bl,
                    xyz[1] + dir[1] * bl,
                    xyz[2] + dir[2] * bl,
                ];
                out.push_str(&format_pdbqt_atom_line(PdbqtAtomLine {
                    rec,
                    serial,
                    atom_name: "HD",
                    res_name: &atom.res_name,
                    chain,
                    res_seq: atom.residue_key.1,
                    ins_code: ins,
                    xyz: h_xyz,
                    charge: h_charge,
                    ad_type: "HD",
                }));
                out.push('\n');
                serial += 1;
            }
        }
    }

    // Use TER (not END): Vina 1.1.2-derived parsers (QuickVina 2, QuickVina-W, smina)
    // reject trailing `END` tags in rigid receptor PDBQT files, while Vina 1.2.7 and
    // AutoGrid4 accept `TER` (matching AutoDockTools / Meeko receptor PDBQT output).
    out.push_str("TER\n");
    fs::write(path, out)
        .map_err(|source| working_dir_io_error("Write staged receptor PDBQT", path, source))
}

/// Splits the receptor into `rigid_path` (backbone + rigid residues) and `flex_path`
/// (`BEGIN_RES` / `ROOT` (`CA`) / `BRANCH` (`CB`..side-chain) / `ENDBRANCH` / `END_RES`)
/// for authentic AutoDock Vina `--flex` execution (`v0.7.0`).
/// Returns the list of residue keys actually written into `flex_path`.
pub fn write_vina_split_rigid_and_flex_pdbqt(
    rigid_path: &Path,
    flex_path: &Path,
    inputs: &PreppedDockingInputs,
    centroid: [f64; 3],
) -> Result<Vec<String>, CoreError> {
    let mut flex_keys: BTreeSet<(String, i32, char)> = BTreeSet::new();
    for h in &inputs.flexible_hinges {
        if let Some(anchor) = inputs.receptor_atoms.get(h.anchor_idx) {
            // GLY, ALA, PRO have no rotatable χ1 side chain
            if !matches!(anchor.res_name.as_str(), "GLY" | "ALA" | "PRO") {
                flex_keys.insert(anchor.residue_key.clone());
            }
        }
    }
    if flex_keys.is_empty() {
        write_vina_receptor_pdbqt(rigid_path, inputs, centroid)?;
        return Ok(Vec::new());
    }

    // Group atoms of each flexible residue; require both CA and CB + >=1 distal side-chain atom
    let mut by_flex_res: BTreeMap<(String, i32, char), Vec<usize>> = BTreeMap::new();
    for (idx, a) in inputs.receptor_atoms.iter().enumerate() {
        if !a.is_hetatm && !a.is_metal && flex_keys.contains(&a.residue_key) {
            by_flex_res.entry(a.residue_key.clone()).or_default().push(idx);
        }
    }

    let mut validated_flex_keys: BTreeSet<(String, i32, char)> = BTreeSet::new();
    let mut flex_out = String::new();
    let mut emitted_labels: Vec<String> = Vec::new();

    for (rkey, idxs) in &by_flex_res {
        let Some(ca_i) = idxs
            .iter()
            .copied()
            .find(|&i| inputs.receptor_atoms[i].atom_name == "CA")
        else {
            continue;
        };
        let Some(cb_i) = idxs
            .iter()
            .copied()
            .find(|&i| inputs.receptor_atoms[i].atom_name == "CB")
        else {
            continue;
        };
        let side_atoms: Vec<usize> = idxs
            .iter()
            .copied()
            .filter(|&i| {
                !matches!(
                    inputs.receptor_atoms[i].atom_name.as_str(),
                    "N" | "CA" | "C" | "O" | "OXT" | "CB"
                )
            })
            .collect();
        if side_atoms.is_empty() {
            continue;
        }
        validated_flex_keys.insert(rkey.clone());
        let rname = &inputs.receptor_atoms[ca_i].res_name;
        let chain_ch = rkey.0.chars().next().unwrap_or('A');
        let label = format!("{rname} {chain_ch}:{}", rkey.1);
        emitted_labels.push(label);

        flex_out.push_str(&format!(
            "BEGIN_RES {rname:<3} {chain_ch}{:>4}\nROOT\n",
            rkey.1
        ));
        let mut serial = 1usize;
        let emit_atom = |out: &mut String, a: &PreppedAtom, ser: &mut usize| -> Result<usize, CoreError> {
            let ad: &str = if !a.ad4_type.is_empty() && a.ad4_type != "UNSUPPORTED" {
                a.ad4_type.as_str()
            } else {
                vina_receptor_ad4_type(a).map_err(|bad_elem| CoreError::InvalidDockingConfig {
                    field: "receptor".to_string(),
                    reason: format!("Unsupported AD4 flexible-residue element '{bad_elem}'"),
                })?
            };
            let assigned = *ser;
            out.push_str(&format_pdbqt_atom_line(PdbqtAtomLine {
                rec: "ATOM  ",
                serial: assigned,
                atom_name: &a.atom_name,
                res_name: &a.res_name,
                chain: chain_ch,
                res_seq: rkey.1,
                ins_code: rkey.2,
                xyz: [a.x + centroid[0], a.y + centroid[1], a.z + centroid[2]],
                charge: a.charge,
                ad_type: ad,
            }));
            out.push('\n');
            *ser += 1;
            Ok(assigned)
        };

        let ca_ser = emit_atom(&mut flex_out, &inputs.receptor_atoms[ca_i], &mut serial)?;
        flex_out.push_str("ENDROOT\n");
        // χ1 rotatable branch anchored at CA -> CB containing the movable side-chain atoms
        let cb_ser = serial;
        flex_out.push_str(&format!("BRANCH {ca_ser:>3} {cb_ser:>3}\n"));
        emit_atom(&mut flex_out, &inputs.receptor_atoms[cb_i], &mut serial)?;
        for &si in &side_atoms {
            let a = &inputs.receptor_atoms[si];
            emit_atom(&mut flex_out, a, &mut serial)?;
            let (h_count, h_charge) = authoritative_receptor_polar_h(a);
            if h_count > 0 {
                let origin = [a.x, a.y, a.z];
                let mut nbs: Vec<[f64; 3]> = idxs
                    .iter()
                    .copied()
                    .filter(|&other_i| other_i != si)
                    .filter_map(|other_i| {
                        let nb = &inputs.receptor_atoms[other_i];
                        let d2 = (nb.x - origin[0]).powi(2)
                            + (nb.y - origin[1]).powi(2)
                            + (nb.z - origin[2]).powi(2);
                        (0.16..=3.61).contains(&d2).then_some([nb.x, nb.y, nb.z])
                    })
                    .collect();
                if nbs.is_empty() {
                    let cb_a = &inputs.receptor_atoms[cb_i];
                    nbs.push([cb_a.x, cb_a.y, cb_a.z]);
                }
                let bl = polar_h_bond_length(&a.elem);
                for dir in synthesize_polar_h_dirs(origin, &nbs, h_count) {
                    flex_out.push_str(&format_pdbqt_atom_line(PdbqtAtomLine {
                        rec: "ATOM  ",
                        serial,
                        atom_name: "HD",
                        res_name: &a.res_name,
                        chain: chain_ch,
                        res_seq: rkey.1,
                        ins_code: rkey.2,
                        xyz: [
                            a.x + centroid[0] + dir[0] * bl,
                            a.y + centroid[1] + dir[1] * bl,
                            a.z + centroid[2] + dir[2] * bl,
                        ],
                        charge: h_charge,
                        ad_type: "HD",
                    }));
                    flex_out.push('\n');
                    serial += 1;
                }
            }
        }
        flex_out.push_str(&format!("ENDBRANCH {ca_ser:>3} {cb_ser:>3}\n"));
        flex_out.push_str(&format!("END_RES {rname:<3} {chain_ch}{:>4}\n", rkey.1));
    }

    if validated_flex_keys.is_empty() {
        write_vina_receptor_pdbqt(rigid_path, inputs, centroid)?;
        return Ok(Vec::new());
    }

    // Build rigid receptor subset excluding CA + side-chain atoms moved into `flex_path`
    let mut rigid_inputs = inputs.clone();
    rigid_inputs.receptor_atoms.retain(|a| {
        a.is_hetatm
            || a.is_metal
            || !validated_flex_keys.contains(&a.residue_key)
            || matches!(a.atom_name.as_str(), "N" | "C" | "O" | "OXT")
    });
    write_vina_receptor_pdbqt(rigid_path, &rigid_inputs, centroid)?;
    fs::write(flex_path, flex_out)
        .map_err(|source| working_dir_io_error("Write staged flexible receptor PDBQT", flex_path, source))?;
    Ok(emitted_labels)
}

fn is_edge_in_cycle(n: usize, adj: &[Vec<usize>], u: usize, v: usize) -> bool {
    let mut visited = vec![false; n];
    let mut q = VecDeque::new();
    visited[u] = true;
    q.push_back(u);
    while let Some(curr) = q.pop_front() {
        if curr == v {
            return true;
        }
        for &nb in &adj[curr] {
            if (curr == u && nb == v) || (curr == v && nb == u) {
                continue;
            }
            if !visited[nb] {
                visited[nb] = true;
                q.push_back(nb);
            }
        }
    }
    false
}

fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

struct DisjointSet {
    parent: Vec<usize>,
}

impl DisjointSet {
    fn new(n: usize) -> Self {
        Self {
            parent: (0..n).collect(),
        }
    }
    fn find(&mut self, mut x: usize) -> usize {
        while self.parent[x] != x {
            self.parent[x] = self.parent[self.parent[x]];
            x = self.parent[x];
        }
        x
    }
    fn union(&mut self, a: usize, b: usize) {
        let ra = self.find(a);
        let rb = self.find(b);
        if ra != rb {
            self.parent[rb] = ra;
        }
    }
}

fn bond_pair_key(u: usize, v: usize) -> (usize, usize) {
    if u < v { (u, v) } else { (v, u) }
}

/// Input descriptor for building a clean-room AutoDock Vina ligand `.pdbqt`.
pub struct VinaLigandPdbqtInput<'a> {
    pub mol_name: &'a str,
    pub atoms: &'a [ParsedAtom],
    pub prepped_atoms: &'a [PreppedAtom],
    pub bonds: &'a [(usize, usize)],
    pub explicit_orders: Option<&'a [u8]>,
    pub explicit_h: &'a [[f64; 3]],
    pub allow_torsions: bool,
    pub centroid: [f64; 3],
    pub prep_config: Option<&'a kite_proto::PrepConfig>,
}

/// Builds an AutoDock Vina `.pdbqt` for a ligand with AD4 atom types, synthesized polar `HD` atoms,
/// and a strictly nested `ROOT`/`ENDROOT`/`BRANCH`/`ENDBRANCH` torsion tree + heavy-atom permutation map.
pub fn build_vina_ligand_pdbqt(input: VinaLigandPdbqtInput<'_>) -> GeneratedLigandPdbqt {
    let VinaLigandPdbqtInput {
        mol_name,
        atoms,
        prepped_atoms,
        bonds,
        explicit_orders,
        explicit_h,
        allow_torsions,
        centroid,
        prep_config,
    } = input;
    let n = atoms.len();
    if n == 0 {
        return GeneratedLigandPdbqt {
            pdbqt_text: "ROOT\nENDROOT\nTORSDOF 0\n".to_string(),
            heavy_index_order: Vec::new(),
            active_torsions: 0,
            unsupported_elements: Vec::new(),
        };
    }

    // Single unified chemical perception via `chem_graph` (`prep-v2-chemgraph`):
    // reuse exact `prepped_atoms` when already typed without explicit bond-order overrides;
    // otherwise evaluate `chem_graph::prepare_ligand_chemistry` with explicit SDF/MOL2 orders.
    let explicit_bonds = if bonds.is_empty() && n > 1 {
        None
    } else {
        Some(bonds)
    };
    let effective_prep = if let Some(cfg) = prep_config {
        cfg.clone()
    } else {
        let mut fallback = kite_proto::PrepConfig::default();
        if let Some(first) = prepped_atoms.first() {
            fallback.protonation_mode = first.protonation_mode;
            let caller_disabled_charges = prepped_atoms
                .iter()
                .all(|p| p.charge == 0.0 && p.polar_h_charge == 0.0)
                && n > 1
                && prepped_atoms.iter().any(|p| p.elem != first.elem);
            if caller_disabled_charges {
                fallback.ligand.assign_partial_charges = false;
            }
        }
        fallback
    };
    let has_user_overrides = !effective_prep.ligand.atom_charge_overrides.is_empty();
    let reuse_prepped = explicit_orders.is_none()
        && !has_user_overrides
        && prepped_atoms.len() == n
        && prepped_atoms.first().is_some_and(|p| !p.ad4_type.is_empty());

    let chem = crate::chem_graph::prepare_ligand_chemistry(
        atoms,
        explicit_bonds,
        explicit_orders,
        explicit_h,
        &effective_prep,
    );
    let idx_map = crate::chem_graph::heavy_index_map(&chem.graph, n);
    let heavy_bo_map = crate::chem_graph::bond_order_map_from_graph(&chem.graph);

    let mut adj = vec![Vec::<usize>::new(); n];
    let mut bond_order_map: BTreeMap<(usize, usize), u8> = BTreeMap::new();
    for (&(hu, hv), &ord) in &heavy_bo_map {
        let u = chem.graph.heavy_indices[hu];
        let v = chem.graph.heavy_indices[hv];
        if u < n && v < n && u != v && bond_order_map.insert(bond_pair_key(u, v), ord).is_none() {
            adj[u].push(v);
            adj[v].push(u);
        }
    }

    let mut is_carbonyl_c = vec![false; n];
    for (hi, &orig) in chem.graph.heavy_indices.iter().enumerate() {
        if orig < n {
            is_carbonyl_c[orig] = chem.is_carbonyl_c[hi];
        }
    }

    // Map any explicit ligand H atoms nearest to their parent heavy atom (within 1.30 A)
    // ONLY when input explicit-H emission is not stripped; chemical perception above still
    // receives full `explicit_h` occupancy regardless of `strip_explicit_h`.
    let mut explicit_h_for_atom: Vec<Vec<[f64; 3]>> = vec![Vec::new(); n];
    if !effective_prep.ligand.strip_explicit_h {
        for &hp in explicit_h {
            let mut best = None;
            let mut best_d2 = 1.30 * 1.30;
            for (i, a) in atoms.iter().enumerate() {
                let dx = hp[0] - f64::from(a.x);
                let dy = hp[1] - f64::from(a.y);
                let dz = hp[2] - f64::from(a.z);
                let d2 = dx * dx + dy * dy + dz * dz;
                if d2 < best_d2 {
                    best_d2 = d2;
                    best = Some(i);
                }
            }
            if let Some(idx) = best {
                explicit_h_for_atom[idx].push(hp);
            }
        }
    }

    // Collect unified AD4 atom types, Gasteiger heavy charges, polar HD counts, and Gasteiger polar H charges.
    let mut ad_types: Vec<String> = Vec::with_capacity(n);
    let mut charges: Vec<f64> = Vec::with_capacity(n);
    let mut polar_h_counts = vec![0usize; n];
    let mut polar_h_charges = vec![0.0_f64; n];
    let mut unsupported_elems: BTreeSet<String> = chem.unsupported_elements.into_iter().collect();

    for i in 0..n {
        if reuse_prepped {
            let p = &prepped_atoms[i];
            if p.ad4_type == "UNSUPPORTED" {
                unsupported_elems.insert(if p.elem.trim().is_empty() {
                    "EMPTY".to_string()
                } else {
                    p.elem.trim().to_ascii_uppercase()
                });
            }
            ad_types.push(p.ad4_type.clone());
            charges.push(p.charge);
            polar_h_counts[i] = p.polar_h_count;
            polar_h_charges[i] = p.polar_h_charge;
        } else if let Some(hi) = idx_map[i] {
            ad_types.push(chem.ad4_type[hi].to_string());
            charges.push(chem.heavy_charge[hi]);
            polar_h_counts[i] = chem.polar_h_count[hi];
            polar_h_charges[i] = chem.polar_h_charge[hi];
        } else {
            let elem = atoms[i].elem.trim().to_ascii_uppercase();
            match try_ad4_titlecase_element(&elem) {
                Some(t) => ad_types.push(t.to_string()),
                None => {
                    unsupported_elems.insert(if elem.is_empty() { "EMPTY".to_string() } else { elem });
                    ad_types.push("UNSUPPORTED".to_string());
                }
            }
            charges.push(0.0);
        }
    }
    if !unsupported_elems.is_empty() {
        return GeneratedLigandPdbqt {
            pdbqt_text: String::new(),
            heavy_index_order: Vec::new(),
            active_torsions: 0,
            unsupported_elements: unsupported_elems.into_iter().collect(),
        };
    }

    // Identify rotatable single bonds (bridge, non-terminal, single bond, not rigid amide/carbonyl).
    let mut rotatable_pairs: BTreeSet<(usize, usize)> = BTreeSet::new();
    if allow_torsions && n >= 4 {
        for &(u_raw, v_raw) in bonds {
            if u_raw >= n || v_raw >= n || u_raw == v_raw {
                continue;
            }
            let (u, v) = bond_pair_key(u_raw, v_raw);
            if rotatable_pairs.contains(&(u, v)) {
                continue;
            }
            if adj[u].len() < 2 || adj[v].len() < 2 {
                continue;
            }
            let ord = bond_order_map.get(&(u, v)).copied().unwrap_or(1);
            if ord >= 2 {
                continue;
            }
            let ea = atoms[u].elem.as_str();
            let eb = atoms[v].elem.as_str();
            if (is_carbonyl_c[u] && eb == "N") || (is_carbonyl_c[v] && ea == "N") {
                continue;
            }
            // Distance guard for partial double bonds when SDF had incomplete bond orders
            let dx = f64::from(atoms[u].x - atoms[v].x);
            let dy = f64::from(atoms[u].y - atoms[v].y);
            let dz = f64::from(atoms[u].z - atoms[v].z);
            let d = (dx * dx + dy * dy + dz * dz).sqrt();
            let expected_single = covalent_radius(ea) + covalent_radius(eb);
            if matches!((ea, eb), ("C", "N") | ("N", "C")) && d < 1.37 {
                continue;
            }
            if d < expected_single * 0.90 {
                continue;
            }
            if is_edge_in_cycle(n, &adj, u, v) {
                continue;
            }
            rotatable_pairs.insert((u, v));
        }
    }

    // Contract all non-rotatable edges into rigid components.
    let mut dsu = DisjointSet::new(n);
    for &(u, v) in bond_order_map.keys() {
        if !rotatable_pairs.contains(&(u, v)) {
            dsu.union(u, v);
        }
    }

    let mut comp_atoms_map: BTreeMap<usize, Vec<usize>> = BTreeMap::new();
    for i in 0..n {
        let rep = dsu.find(i);
        comp_atoms_map.entry(rep).or_default().push(i);
    }

    // Compute ligand center of mass and select root component closest to COM with highest connectivity.
    let mut com = [0.0_f64; 3];
    for a in atoms {
        com[0] += f64::from(a.x);
        com[1] += f64::from(a.y);
        com[2] += f64::from(a.z);
    }
    com[0] /= n as f64;
    com[1] /= n as f64;
    com[2] /= n as f64;

    // Group connected components (rotatable trees can have extra disconnected fragments if malformed).
    let mut mol_dsu = DisjointSet::new(n);
    for &(u, v) in bond_order_map.keys() {
        mol_dsu.union(u, v);
    }
    let mut mol_sizes: BTreeMap<usize, usize> = BTreeMap::new();
    for i in 0..n {
        *mol_sizes.entry(mol_dsu.find(i)).or_insert(0) += 1;
    }
    let primary_mol_rep = mol_sizes
        .into_iter()
        .max_by(|a, b| a.1.cmp(&b.1).then_with(|| b.0.cmp(&a.0)))
        .map(|(rep, _)| rep)
        .unwrap_or(0);

    let root_atom = (0..n)
        .filter(|&i| mol_dsu.find(i) == primary_mol_rep)
        .min_by(|&a, &b| {
            let ca_sz = comp_atoms_map.get(&dsu.find(a)).map(|v| v.len()).unwrap_or(1);
            let cb_sz = comp_atoms_map.get(&dsu.find(b)).map(|v| v.len()).unwrap_or(1);
            let da = (f64::from(atoms[a].x) - com[0]).powi(2)
                + (f64::from(atoms[a].y) - com[1]).powi(2)
                + (f64::from(atoms[a].z) - com[2]).powi(2);
            let db = (f64::from(atoms[b].x) - com[0]).powi(2)
                + (f64::from(atoms[b].y) - com[1]).powi(2)
                + (f64::from(atoms[b].z) - com[2]).powi(2);
            cb_sz
                .cmp(&ca_sz)
                .then_with(|| adj[b].len().cmp(&adj[a].len()))
                .then_with(|| da.total_cmp(&db))
        })
        .unwrap_or(0);
    let root_comp = dsu.find(root_atom);

    // Build tree adjacency between rigid components along rotatable bridges.
    // Key: comp_rep -> list of (my_atom, child_comp_rep, child_atom)
    let mut comp_edges: BTreeMap<usize, Vec<(usize, usize, usize)>> = BTreeMap::new();
    for &(u, v) in &rotatable_pairs {
        let cu = dsu.find(u);
        let cv = dsu.find(v);
        if cu != cv {
            comp_edges.entry(cu).or_default().push((u, cv, v));
            comp_edges.entry(cv).or_default().push((v, cu, u));
        }
    }

    let clean_res = mol_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(3)
        .collect::<String>()
        .to_ascii_uppercase();
    let res_label = if clean_res.is_empty() {
        "LIG".to_string()
    } else {
        clean_res
    };

    let mut out = String::with_capacity(n * 120 + 128);
    let _ = std::fmt::Write::write_str(
        &mut out,
        &format!(
            "REMARK  Name = {}\n",
            if mol_name.trim().is_empty() {
                "LIG"
            } else {
                mol_name.trim()
            }
        ),
    );

    struct EmitCtx<'a> {
        atoms: &'a [ParsedAtom],
        adj: &'a [Vec<usize>],
        charges: &'a [f64],
        ad_types: &'a [String],
        polar_h_counts: &'a [usize],
        polar_h_charges: &'a [f64],
        explicit_h_for_atom: &'a [Vec<[f64; 3]>],
        res_label: &'a str,
        centroid: [f64; 3],
        comp_atoms_map: &'a BTreeMap<usize, Vec<usize>>,
        comp_edges: &'a BTreeMap<usize, Vec<(usize, usize, usize)>>,
        out: String,
        next_serial: usize,
        orig_to_serial: Vec<usize>,
        heavy_index_order: Vec<usize>,
        visited_comps: BTreeSet<usize>,
        active_torsions: usize,
    }

    fn emit_heavy_atom_and_hd(ctx: &mut EmitCtx<'_>, orig_idx: usize) {
        let atom = &ctx.atoms[orig_idx];
        let serial = ctx.next_serial;
        ctx.next_serial += 1;
        ctx.orig_to_serial[orig_idx] = serial;
        ctx.heavy_index_order.push(orig_idx);

        let aname = if atom.id.atom_name.trim().is_empty() {
            format!("{}{}", atom.elem, orig_idx + 1)
        } else {
            atom.id.atom_name.clone()
        };
        let xyz = [
            f64::from(atom.x) + ctx.centroid[0],
            f64::from(atom.y) + ctx.centroid[1],
            f64::from(atom.z) + ctx.centroid[2],
        ];
        ctx.out.push_str(&format_pdbqt_atom_line(PdbqtAtomLine {
            rec: "HETATM",
            serial,
            atom_name: &aname,
            res_name: ctx.res_label,
            chain: ' ',
            res_seq: 1,
            ins_code: ' ',
            xyz,
            charge: ctx.charges[orig_idx],
            ad_type: ctx.ad_types[orig_idx].as_str(),
        }));
        ctx.out.push('\n');

        let h_count = ctx.polar_h_counts[orig_idx];
        if h_count > 0 {
            let origin = [f64::from(atom.x), f64::from(atom.y), f64::from(atom.z)];
            let nbs: Vec<[f64; 3]> = ctx.adj[orig_idx]
                .iter()
                .map(|&nb| {
                    [
                        f64::from(ctx.atoms[nb].x),
                        f64::from(ctx.atoms[nb].y),
                        f64::from(ctx.atoms[nb].z),
                    ]
                })
                .collect();
            let bl = polar_h_bond_length(atom.elem.as_str());
            let exp_hs = &ctx.explicit_h_for_atom[orig_idx];
            // Only reuse input explicit H vectors verbatim when the count matches the pH-adjusted count
            let use_explicit_coords = exp_hs.len() == h_count;
            let h_charge = ctx.polar_h_charges[orig_idx];

            for hi in 0..h_count {
                let pref = if use_explicit_coords {
                    exp_hs
                        .get(hi)
                        .map(|hp| [hp[0] - origin[0], hp[1] - origin[1], hp[2] - origin[2]])
                } else {
                    None
                };
                let mut dir = normalized_polar_h_dir(origin, &nbs, pref);
                if pref.is_none() && (h_count == 2 || h_count == 3) {
                    let ortho = if dir[0].abs() < 0.8 {
                        [1.0, 0.0, 0.0]
                    } else {
                        [0.0, 1.0, 0.0]
                    };
                    let t = cross3(dir, ortho);
                    let tl = (t[0] * t[0] + t[1] * t[1] + t[2] * t[2]).sqrt().max(1e-6);
                    let u = [t[0] / tl, t[1] / tl, t[2] / tl];
                    if h_count == 2 {
                        // Symmetrical 120 deg fan for -NH2 / -NH2+
                        let sign = if hi == 0 { 0.866_025 } else { -0.866_025 };
                        let along = 0.5;
                        dir = [
                            dir[0] * along + u[0] * sign,
                            dir[1] * along + u[1] * sign,
                            dir[2] * along + u[2] * sign,
                        ];
                    } else {
                        // Exact tetrahedral 109.47 deg 3-H cone for protonated -NH3+
                        let v = cross3(dir, u);
                        let along = 1.0_f64 / 3.0_f64;
                        let rad = (8.0_f64 / 9.0_f64).sqrt();
                        let angle = (hi as f64) * (2.0 * std::f64::consts::PI / 3.0);
                        let ca = angle.cos() * rad;
                        let sa = angle.sin() * rad;
                        dir = [
                            dir[0] * along + u[0] * ca + v[0] * sa,
                            dir[1] * along + u[1] * ca + v[1] * sa,
                            dir[2] * along + u[2] * ca + v[2] * sa,
                        ];
                    }
                }
                let h_xyz = [
                    xyz[0] + dir[0] * bl,
                    xyz[1] + dir[1] * bl,
                    xyz[2] + dir[2] * bl,
                ];
                let h_serial = ctx.next_serial;
                ctx.next_serial += 1;
                ctx.out.push_str(&format_pdbqt_atom_line(PdbqtAtomLine {
                    rec: "HETATM",
                    serial: h_serial,
                    atom_name: "HD",
                    res_name: ctx.res_label,
                    chain: ' ',
                    res_seq: 1,
                    ins_code: ' ',
                    xyz: h_xyz,
                    charge: h_charge,
                    ad_type: "HD",
                }));
                ctx.out.push('\n');
            }
        }
    }

    fn emit_branches_for_comp(ctx: &mut EmitCtx<'_>, comp_rep: usize) {
        let edges = ctx
            .comp_edges
            .get(&comp_rep)
            .cloned()
            .unwrap_or_default();
        for (parent_orig, child_comp, child_orig) in edges {
            if !ctx.visited_comps.insert(child_comp) {
                continue;
            }
            let s_parent = ctx.orig_to_serial[parent_orig];
            let s_child = ctx.next_serial;
            ctx.active_torsions += 1;
            ctx.out
                .push_str(&format!("BRANCH {s_parent} {s_child}\n"));

            // Child hinge atom MUST be emitted first so its serial matches s_child.
            emit_heavy_atom_and_hd(ctx, child_orig);
            if let Some(child_atoms) = ctx.comp_atoms_map.get(&child_comp).cloned() {
                for a in child_atoms {
                    if a != child_orig {
                        emit_heavy_atom_and_hd(ctx, a);
                    }
                }
            }
            emit_branches_for_comp(ctx, child_comp);
            ctx.out
                .push_str(&format!("ENDBRANCH {s_parent} {s_child}\n"));
        }
    }

    let mut ctx = EmitCtx {
        atoms,
        adj: &adj,
        charges: &charges,
        ad_types: &ad_types,
        polar_h_counts: &polar_h_counts,
        polar_h_charges: &polar_h_charges,
        explicit_h_for_atom: &explicit_h_for_atom,
        res_label: &res_label,
        centroid,
        comp_atoms_map: &comp_atoms_map,
        comp_edges: &comp_edges,
        out,
        next_serial: 1,
        orig_to_serial: vec![0; n],
        heavy_index_order: Vec::with_capacity(n),
        visited_comps: BTreeSet::new(),
        active_torsions: 0,
    };

    ctx.out.push_str("ROOT\n");
    ctx.visited_comps.insert(root_comp);
    if let Some(root_atoms) = comp_atoms_map.get(&root_comp).cloned() {
        // Emit root_atom first for determinism, then remaining atoms in root component.
        if root_atoms.contains(&root_atom) {
            emit_heavy_atom_and_hd(&mut ctx, root_atom);
        }
        for a in root_atoms {
            if a != root_atom {
                emit_heavy_atom_and_hd(&mut ctx, a);
            }
        }
    }
    // Include any disconnected extra fragments safely inside ROOT so zero heavy atoms are dropped.
    let mut disconnected_reps = Vec::new();
    for &comp_rep in comp_atoms_map.keys() {
        if comp_rep != root_comp
            && mol_dsu.find(comp_rep) != primary_mol_rep
            && ctx.visited_comps.insert(comp_rep)
        {
            disconnected_reps.push(comp_rep);
        }
    }
    for comp_rep in disconnected_reps {
        if let Some(extra) = comp_atoms_map.get(&comp_rep).cloned() {
            for a in extra {
                emit_heavy_atom_and_hd(&mut ctx, a);
            }
        }
    }
    ctx.out.push_str("ENDROOT\n");

    emit_branches_for_comp(&mut ctx, root_comp);

    debug_assert!(
        ctx.orig_to_serial.iter().all(|&s| s > 0),
        "all ligand heavy atoms must be emitted in PDBQT"
    );

    ctx.out
        .push_str(&format!("TORSDOF {}\n", ctx.active_torsions));

    GeneratedLigandPdbqt {
        pdbqt_text: ctx.out,
        heavy_index_order: ctx.heavy_index_order,
        active_torsions: ctx.active_torsions,
        unsupported_elements: Vec::new(),
    }
}

fn is_pdbqt_hydrogen_line(line: &str) -> bool {
    let bytes = line.as_bytes();
    let ad_type = line
        .get(76..)
        .map(|s| s.get(..3).unwrap_or(s).trim())
        .unwrap_or("");
    if ad_type.eq_ignore_ascii_case("H") || ad_type.eq_ignore_ascii_case("HD") {
        return true;
    }
    if bytes.len() >= 16 {
        let name = line[12..16].trim().to_ascii_uppercase();
        if (name.starts_with('H')
            || (name.len() >= 2 && name.as_bytes()[0].is_ascii_digit() && name.as_bytes()[1] == b'H'))
            && (ad_type.is_empty() || ad_type.eq_ignore_ascii_case("D"))
        {
            return true;
        }
    }
    false
}

/// Unscored or scored PDBQT pose model parsed from coordinate blocks (used by external
/// scoring/rescoring batch pipelines where input `.pdbqt` poses may legitimately lack
/// `REMARK VINA RESULT:` score remarks).
#[derive(Debug, Clone)]
pub struct ParsedPdbqtPose {
    pub affinity_kcal: Option<f32>,
    pub rmsd_lb: f32,
    pub rmsd_ub: f32,
    pub coords_centered: Vec<f32>,
    pub flex_receptor_coords: Vec<FlexReceptorAtomCoord>,
}

/// Parses multi-`MODEL` PDBQT coordinates without requiring `REMARK VINA RESULT:` score lines.
pub fn parse_pdbqt_poses_allow_unscored(
    pdbqt_text: &str,
    expected_heavy: usize,
    heavy_index_order: Option<&[usize]>,
    centroid: [f64; 3],
) -> Result<Vec<ParsedPdbqtPose>, CoreError> {
    parse_pdbqt_models_inner(
        pdbqt_text,
        expected_heavy,
        heavy_index_order,
        centroid,
        false,
        false,
    )
}

/// Parses multi-`MODEL` AutoDock Vina output `.pdbqt` coordinates and `REMARK VINA RESULT` lines,
/// un-permuting reordered heavy atoms back into canonical `0..expected_heavy` indexing.
/// Strictly requires a finite positional affinity token in `REMARK VINA RESULT:` for every MODEL.
pub fn parse_vina_output_pdbqt(
    pdbqt_text: &str,
    expected_heavy: usize,
    heavy_index_order: Option<&[usize]>,
    centroid: [f64; 3],
) -> Result<Vec<ParsedVinaPose>, CoreError> {
    parse_vina_output_pdbqt_mode(pdbqt_text, expected_heavy, heavy_index_order, centroid, false)
}

/// Strict AutoDock Vina output parser for native `--batch` / subprocess outputs: in addition to
/// finite positional affinity tokens, requires every `MODEL` block to be properly terminated by
/// `ENDMDL` so a truncated mid-write output after timeout or cancellation is NEVER committed as
/// a `Completed` checkpoint record.
pub fn parse_vina_output_pdbqt_strict(
    pdbqt_text: &str,
    expected_heavy: usize,
    heavy_index_order: Option<&[usize]>,
    centroid: [f64; 3],
) -> Result<Vec<ParsedVinaPose>, CoreError> {
    parse_vina_output_pdbqt_mode(pdbqt_text, expected_heavy, heavy_index_order, centroid, true)
}

fn parse_vina_output_pdbqt_mode(
    pdbqt_text: &str,
    expected_heavy: usize,
    heavy_index_order: Option<&[usize]>,
    centroid: [f64; 3],
    require_complete_endmdl: bool,
) -> Result<Vec<ParsedVinaPose>, CoreError> {
    let raw = parse_pdbqt_models_inner(
        pdbqt_text,
        expected_heavy,
        heavy_index_order,
        centroid,
        true,
        require_complete_endmdl,
    )?;
    raw.into_iter()
        .map(|p| {
            let Some(aff) = p.affinity_kcal.filter(|v| v.is_finite()) else {
                return Err(CoreError::ExternalBinaryFailed {
                    message: "AutoDock Vina output MODEL is missing a valid finite REMARK VINA RESULT affinity score".to_string(),
                    detail: Some("VINA_MISSING_AFFINITY".to_string()),
                });
            };
            Ok(ParsedVinaPose {
                affinity_kcal: aff,
                rmsd_lb: p.rmsd_lb,
                rmsd_ub: p.rmsd_ub,
                coords_centered: p.coords_centered,
                flex_receptor_coords: p.flex_receptor_coords,
            })
        })
        .collect()
}

fn parse_pdbqt_models_inner(
    pdbqt_text: &str,
    expected_heavy: usize,
    heavy_index_order: Option<&[usize]>,
    centroid: [f64; 3],
    require_affinity: bool,
    require_complete_endmdl: bool,
) -> Result<Vec<ParsedPdbqtPose>, CoreError> {
    let mut poses: Vec<ParsedPdbqtPose> = Vec::new();
    let mut in_model = false;
    let mut saw_closed_model = false;
    let mut in_flex_res = false;
    let mut affinity_kcal: Option<f32> = None;
    let mut malformed_vina_remark = false;
    let mut rmsd_lb: f32 = 0.0;
    let mut rmsd_ub: f32 = 0.0;
    let mut raw_coords: Vec<[f32; 3]> = Vec::new();
    let mut flex_coords: Vec<FlexReceptorAtomCoord> = Vec::new();

    let flush_model = |poses: &mut Vec<ParsedPdbqtPose>,
                       affinity: Option<f32>,
                       malformed_remark: bool,
                       rmsd_lb: f32,
                       rmsd_ub: f32,
                       raw: &[[f32; 3]],
                       flex: &[FlexReceptorAtomCoord]|
     -> Result<(), CoreError> {
        if raw.is_empty() {
            return Ok(());
        }
        if malformed_remark {
            return Err(CoreError::ExternalBinaryFailed {
                message: "AutoDock Vina output MODEL has a malformed REMARK VINA RESULT affinity token".to_string(),
                detail: Some("VINA_MALFORMED_AFFINITY".to_string()),
            });
        }
        if raw.len() != expected_heavy {
            return Err(CoreError::ExternalBinaryFailed {
                message: format!(
                    "Vina output PDBQT heavy atom count mismatch: expected {expected_heavy}, got {}",
                    raw.len()
                ),
                detail: None,
            });
        }
        let mut centered = vec![0.0_f32; expected_heavy * 3];
        match heavy_index_order {
            Some(order) if order.len() == expected_heavy => {
                for (pdbqt_idx, &[x, y, z]) in raw.iter().enumerate() {
                    let orig = order[pdbqt_idx];
                    centered[orig * 3] = x;
                    centered[orig * 3 + 1] = y;
                    centered[orig * 3 + 2] = z;
                }
            }
            _ => {
                for (idx, &[x, y, z]) in raw.iter().enumerate() {
                    centered[idx * 3] = x;
                    centered[idx * 3 + 1] = y;
                    centered[idx * 3 + 2] = z;
                }
            }
        }
        if require_affinity && affinity.filter(|v| v.is_finite()).is_none() {
            return Err(CoreError::ExternalBinaryFailed {
                message: "AutoDock Vina output MODEL is missing a valid finite REMARK VINA RESULT affinity score".to_string(),
                detail: Some("VINA_MISSING_AFFINITY".to_string()),
            });
        }
        poses.push(ParsedPdbqtPose {
            affinity_kcal: affinity.filter(|v| v.is_finite()),
            rmsd_lb,
            rmsd_ub,
            coords_centered: centered,
            flex_receptor_coords: flex.to_vec(),
        });
        Ok(())
    };

    for line in pdbqt_text.lines() {
        let trimmed = line.trim_start();
        if trimmed.starts_with("MODEL") {
            if require_complete_endmdl && in_model {
                return Err(CoreError::ExternalBinaryFailed {
                    message: "AutoDock Vina output PDBQT started a new MODEL before closing previous MODEL with ENDMDL".to_string(),
                    detail: Some("VINA_TRUNCATED_OUTPUT".to_string()),
                });
            }
            in_model = true;
            in_flex_res = false;
            affinity_kcal = None;
            malformed_vina_remark = false;
            rmsd_lb = 0.0;
            rmsd_ub = 0.0;
            raw_coords.clear();
            flex_coords.clear();
            continue;
        }
        if trimmed.starts_with("BEGIN_RES") {
            in_flex_res = true;
            continue;
        }
        if trimmed.starts_with("END_RES") {
            in_flex_res = false;
            continue;
        }
        if trimmed.starts_with("ENDMDL") {
            flush_model(
                &mut poses,
                affinity_kcal,
                malformed_vina_remark,
                rmsd_lb,
                rmsd_ub,
                &raw_coords,
                &flex_coords,
            )?;
            in_model = false;
            saw_closed_model = true;
            in_flex_res = false;
            raw_coords.clear();
            flex_coords.clear();
            continue;
        }
        if trimmed.starts_with("REMARK VINA RESULT:") {
            let rest = trimmed.trim_start_matches("REMARK VINA RESULT:").trim();
            let mut toks = rest.split_whitespace();
            match toks.next().and_then(|t| t.parse::<f32>().ok()) {
                Some(aff) if aff.is_finite() => {
                    affinity_kcal = Some(aff);
                    rmsd_lb = toks
                        .next()
                        .and_then(|t| t.parse::<f32>().ok())
                        .filter(|v| v.is_finite())
                        .unwrap_or(0.0);
                    rmsd_ub = toks
                        .next()
                        .and_then(|t| t.parse::<f32>().ok())
                        .filter(|v| v.is_finite())
                        .unwrap_or(0.0);
                }
                _ => {
                    affinity_kcal = None;
                    malformed_vina_remark = true;
                }
            }
            continue;
        }
        if trimmed.starts_with("ATOM") || trimmed.starts_with("HETATM") {
            if is_pdbqt_hydrogen_line(line) {
                continue;
            }
            if line.len() >= 54 {
                if let (Ok(x), Ok(y), Ok(z)) = (
                    line[30..38].trim().parse::<f64>(),
                    line[38..46].trim().parse::<f64>(),
                    line[46..54].trim().parse::<f64>(),
                ) {
                    let xyz = [
                        (x - centroid[0]) as f32,
                        (y - centroid[1]) as f32,
                        (z - centroid[2]) as f32,
                    ];
                    if in_flex_res {
                        let atom_name = line[12..16].trim().to_string();
                        let res_name = line[17..20].trim().to_string();
                        let chain = line
                            .as_bytes()
                            .get(21)
                            .map(|&b| (b as char).to_string())
                            .unwrap_or_else(|| "A".to_string());
                        let res_seq = line[22..26].trim().parse::<i32>().unwrap_or(0);
                        let ins_code = line.as_bytes().get(26).map(|&b| b as char).unwrap_or(' ');
                        flex_coords.push(FlexReceptorAtomCoord {
                            chain,
                            res_seq,
                            ins_code,
                            res_name,
                            atom_name,
                            xyz_centered: xyz,
                        });
                    } else {
                        raw_coords.push(xyz);
                    }
                }
            }
        }
    }

    if require_complete_endmdl {
        if in_model {
            return Err(CoreError::ExternalBinaryFailed {
                message: "AutoDock Vina output PDBQT truncated before ENDMDL".to_string(),
                detail: Some("VINA_TRUNCATED_OUTPUT".to_string()),
            });
        }
        if !saw_closed_model {
            return Err(CoreError::ExternalBinaryFailed {
                message: "AutoDock Vina output PDBQT contains no completed MODEL/ENDMDL block"
                    .to_string(),
                detail: Some("VINA_TRUNCATED_OUTPUT".to_string()),
            });
        }
    } else if in_model || (poses.is_empty() && !raw_coords.is_empty()) {
        flush_model(
            &mut poses,
            affinity_kcal,
            malformed_vina_remark,
            rmsd_lb,
            rmsd_ub,
            &raw_coords,
            &flex_coords,
        )?;
    }

    if poses.is_empty() {
        return Err(CoreError::ExternalBinaryFailed {
            message: "AutoDock Vina produced zero binding poses".to_string(),
            detail: Some(VINA_ZERO_POSES_DETAIL.to_string()),
        });
    }

    Ok(poses)
}

fn vina_scoring_arg(sf: ScoringFunction) -> &'static str {
    match sf {
        ScoringFunction::Vinardo => "vinardo",
        _ => "vina",
    }
}

pub(crate) fn format_vina_config_txt_opts(
    grid_box: &GridBox,
    scoring_arg: Option<&str>,
    exhaustiveness: u32,
    num_modes: u32,
    cpu: u32,
    seed: u64,
) -> String {
    let mut text = format!(
        "center_x = {:.4}\ncenter_y = {:.4}\ncenter_z = {:.4}\nsize_x = {:.4}\nsize_y = {:.4}\nsize_z = {:.4}\n",
        grid_box.center[0],
        grid_box.center[1],
        grid_box.center[2],
        grid_box.size[0],
        grid_box.size[1],
        grid_box.size[2],
    );
    if let Some(sf) = scoring_arg {
        text.push_str(&format!("scoring = {sf}\n"));
    }
    text.push_str(&format!(
        "exhaustiveness = {exhaustiveness}\nnum_modes = {num_modes}\ncpu = {cpu}\n"
    ));
    if seed > 0 {
        let clamped_seed = i32::try_from(seed).unwrap_or(i32::MAX);
        text.push_str(&format!("seed = {clamped_seed}\n"));
    }
    text
}

pub(crate) fn format_vina_config_txt(
    grid_box: &GridBox,
    scoring_arg: &str,
    exhaustiveness: u32,
    num_modes: u32,
    cpu: u32,
    seed: u64,
) -> String {
    format_vina_config_txt_opts(
        grid_box,
        Some(scoring_arg),
        exhaustiveness,
        num_modes,
        cpu,
        seed,
    )
}

pub(crate) fn write_vina_config_txt(
    path: &Path,
    grid_box: &GridBox,
    scoring_arg: &str,
    exhaustiveness: u32,
    num_modes: u32,
    cpu: u32,
    seed: u64,
) -> Result<String, CoreError> {
    let text = format_vina_config_txt(grid_box, scoring_arg, exhaustiveness, num_modes, cpu, seed);
    fs::write(path, &text)
        .map_err(|source| working_dir_io_error("Write Vina config.txt", path, source))?;
    Ok(text)
}

fn run_vina_subprocess_with_progress<F>(
    bin: &Path,
    args: &[String],
    timeout_secs: u64,
    started_at: Instant,
    cancel_flag: Option<&std::sync::atomic::AtomicBool>,
    on_progress: F,
) -> Result<(), CoreError>
where
    F: FnMut(DockingProgressEvent),
{
    let deadline = Instant::now() + Duration::from_secs(timeout_secs.max(1));
    run_vina_subprocess_with_deadline(
        bin,
        args,
        None,
        deadline,
        timeout_secs.max(1),
        started_at,
        cancel_flag,
        on_progress,
    )
}

#[allow(clippy::too_many_arguments)]
fn run_vina_subprocess_with_deadline<F>(
    bin: &Path,
    args: &[String],
    working_dir: Option<&Path>,
    deadline: Instant,
    reported_timeout_secs: u64,
    started_at: Instant,
    cancel_flag: Option<&std::sync::atomic::AtomicBool>,
    mut on_progress: F,
) -> Result<(), CoreError>
where
    F: FnMut(DockingProgressEvent),
{
    if cancel_flag.is_some_and(|f| f.load(Ordering::SeqCst)) {
        return Err(CoreError::BatchCancelled("single_docking".to_string()));
    }
    if Instant::now() >= deadline {
        return Err(CoreError::ExternalBinaryFailed {
            message: format!("AutoDock Vina timed out after {reported_timeout_secs}s"),
            detail: Some("VINA_TIMEOUT".to_string()),
        });
    }
    let bin_resolved = if working_dir.is_some() {
        fs::canonicalize(bin).unwrap_or_else(|_| {
            if bin.is_relative() && bin.components().count() > 1 {
                std::env::current_dir()
                    .map(|cwd| cwd.join(bin))
                    .unwrap_or_else(|_| bin.to_path_buf())
            } else {
                bin.to_path_buf()
            }
        })
    } else {
        bin.to_path_buf()
    };
    let bin_str = bin_resolved.display().to_string();
    let mut cmd = configure_kite_command(&bin_resolved, args, None);
    if let Some(dir) = working_dir {
        cmd.current_dir(dir);
    }
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| {
        if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::PermissionDenied) {
            CoreError::UnavailableKiteBinary(format!("failed to launch Vina binary {bin_str:?}: {e}"))
        } else {
            CoreError::ExternalBinaryFailed {
                message: format!("failed to execute Vina binary {bin_str:?}: {e}"),
                detail: None,
            }
        }
    })?;
    let mut job = crate::runtime::process::JobObjectGuard::new_kill_on_close().inspect(|g| {
        let _ = g.attach_child(&child);
    });

    let mut stdout_pipe = child.stdout.take();
    let mut stderr_pipe = child.stderr.take();
    let star_count = Arc::new(AtomicUsize::new(0));
    let star_count_reader = Arc::clone(&star_count);

    let out_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut r) = stdout_pipe {
            let mut chunk = [0u8; 256];
            loop {
                match r.read(&mut chunk) {
                    Ok(0) => break,
                    Ok(n) => {
                        let stars = chunk[..n].iter().filter(|&&b| b == b'*').count();
                        if stars > 0 {
                            star_count_reader.fetch_add(stars, Ordering::Relaxed);
                        }
                        buf.extend_from_slice(&chunk[..n]);
                    }
                    Err(e) if e.kind() == ErrorKind::Interrupted => continue,
                    Err(_) => break,
                }
            }
        }
        buf
    });
    let err_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut r) = stderr_pipe {
            let _ = r.read_to_end(&mut buf);
        }
        buf
    });

    let mut last_reported_pct = 10u8;
    let status = loop {
        let stars = star_count.load(Ordering::Relaxed);
        let pct = (10 + ((stars.min(51) * 82) / 51)) as u8;
        if pct > last_reported_pct {
            last_reported_pct = pct;
            on_progress(DockingProgressEvent {
                percent: pct,
                stage: "AutoDock Vina MC search".to_string(),
                elapsed_ms: started_at.elapsed().as_millis() as u64,
                detail: None,
            });
        }
        if cancel_flag.is_some_and(|f| f.load(Ordering::SeqCst)) {
            crate::runtime::process::kill_and_reap_child(&mut child);
            drop(job.take());
            let _ = out_handle.join();
            let _ = err_handle.join();
            return Err(CoreError::BatchCancelled("single_docking".to_string()));
        }
        if Instant::now() >= deadline {
            crate::runtime::process::kill_and_reap_child(&mut child);
            drop(job.take());
            let _ = out_handle.join();
            let err_bytes = err_handle.join().unwrap_or_default();
            let err_tail = String::from_utf8_lossy(&err_bytes).trim().to_string();
            return Err(CoreError::ExternalBinaryFailed {
                message: format!(
                    "AutoDock Vina timed out after {reported_timeout_secs}s"
                ),
                detail: Some(if err_tail.is_empty() {
                    "VINA_TIMEOUT".to_string()
                } else {
                    format!("VINA_TIMEOUT: {err_tail}")
                }),
            });
        }
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => {
                if cancel_flag.is_some_and(|f| f.load(Ordering::SeqCst)) {
                    crate::runtime::process::kill_and_reap_child(&mut child);
                    drop(job.take());
                    let _ = out_handle.join();
                    let _ = err_handle.join();
                    return Err(CoreError::BatchCancelled("single_docking".to_string()));
                }
                if Instant::now() >= deadline {
                    crate::runtime::process::kill_and_reap_child(&mut child);
                    drop(job.take());
                    let _ = out_handle.join();
                    let err_bytes = err_handle.join().unwrap_or_default();
                    let err_tail = String::from_utf8_lossy(&err_bytes).trim().to_string();
                    return Err(CoreError::ExternalBinaryFailed {
                        message: format!(
                            "AutoDock Vina timed out after {reported_timeout_secs}s"
                        ),
                        detail: Some(if err_tail.is_empty() {
                            "VINA_TIMEOUT".to_string()
                        } else {
                            format!("VINA_TIMEOUT: {err_tail}")
                        }),
                    });
                }
                std::thread::sleep(Duration::from_millis(25));
            }
            Err(e) => {
                crate::runtime::process::kill_and_reap_child(&mut child);
                drop(job.take());
                let _ = out_handle.join();
                let _ = err_handle.join();
                return Err(CoreError::ExternalBinaryFailed {
                    message: format!("failed waiting on AutoDock Vina: {e}"),
                    detail: None,
                });
            }
        }
    };

    drop(job.take());
    let stdout_bytes = out_handle.join().unwrap_or_default();
    let stderr_bytes = err_handle.join().unwrap_or_default();

    if !status.success() {
        let err_s = String::from_utf8_lossy(&stderr_bytes).trim().to_string();
        let out_s = String::from_utf8_lossy(&stdout_bytes).trim().to_string();
        let detail = match (err_s.is_empty(), out_s.is_empty()) {
            (false, _) => Some(err_s),
            (true, false) => Some(out_s),
            (true, true) => None,
        };
        return Err(CoreError::ExternalBinaryFailed {
            message: format!("AutoDock Vina exited with status {:?}", status.code()),
            detail,
        });
    }

    Ok(())
}

pub(crate) fn vina_citations(scoring_arg: &str) -> Vec<ApexCitation> {
    let mut cites = vec![
        ApexCitation {
            component: "AutoDock Vina 1.2.0".to_string(),
            doi: Some("10.1021/acs.jcim.1c00203".to_string()),
            text: "Eberhardt, J., Santos-Martins, D., Tillack, A. F., & Forli, S. (2021). AutoDock Vina 1.2.0: New Docking Methods, Expanded Force Field, and Python Bindings. J. Chem. Inf. Model., 61(8), 3891-3898.".to_string(),
        },
        ApexCitation {
            component: "AutoDock Vina 1.0".to_string(),
            doi: Some("10.1002/jcc.21334".to_string()),
            text: "Trott, O., & Olson, A. J. (2010). AutoDock Vina: improving the speed and accuracy of docking with a new scoring function, efficient optimization, and multithreading. J. Comput. Chem., 31(2), 455-461.".to_string(),
        },
    ];
    if scoring_arg == "vinardo" {
        cites.push(ApexCitation {
            component: "Vinardo Scoring Function".to_string(),
            doi: Some("10.1371/journal.pone.0155183".to_string()),
            text: "Quiroga, R., & Villarreal, M. A. (2016). Vinardo: A Scoring Function Based on Autodock Vina Improves Scoring, Docking, and Virtual Screening. PLoS ONE, 11(5), e0155183.".to_string(),
        });
    }
    cites
}

#[allow(clippy::too_many_arguments)]
pub(crate) fn build_vina_multi_pose_sdf(
    temp_dir: &Path,
    mol_name: &str,
    complex: &ParsedComplex,
    ligand_bonds: &[(usize, usize)],
    explicit_orders: Option<&[u8]>,
    explicit_h: &[[f64; 3]],
    scoring_arg: &str,
    poses: &[DockingPoseRow],
) -> Result<String, CoreError> {
    let mut out = String::new();
    let scratch = temp_dir.join("pose_tmp.sdf");
    for pose in poses {
        super::writers::write_ligand_kekule_sdf_with_meta(
            &scratch,
            mol_name,
            &complex.ligand_atoms,
            ligand_bonds,
            explicit_orders,
            complex.centroid,
            Some(&pose.coords_centered),
            super::writers::SdfWriteMeta {
                explicit_h: Some(explicit_h),
                ..Default::default()
            },
        )?;
        let raw = fs::read_to_string(&scratch).map_err(|source| CoreError::Io {
            path: scratch.display().to_string(),
            source,
        })?;
        let trimmed = raw.trim_end().trim_end_matches("$$$$").trim_end();
        out.push_str(trimmed);
        out.push_str(&format!(
            "\n> <VINA_SCORE>\n{:.3}\n\n> <VINA_RMSD_LB>\n{:.3}\n\n> <VINA_RMSD_UB>\n{:.3}\n\n> <SOURCE_ENGINE>\n{scoring_arg}\n\n$$$$\n",
            pose.affinity_kcal, pose.rmsd_lb, pose.rmsd_ub
        ));
    }
    Ok(out)
}

/// Overlays Vina `--flex` moved side-chain heavy-atom coordinates onto a cloned receptor
/// Validates a caller-supplied pre-staged ligand PDBQT against the canonical ligand heavy atoms:
/// enforces identical heavy-atom count, identical element sequence, and rigid-translation-invariant
/// per-atom coordinate correspondence (`<= 0.35 Å` after centroid alignment) so same-element
/// permutations or mismatched molecules fail closed across all docking engines.
pub(crate) fn validate_prestaged_ligand_pdbqt(
    pdbqt_content: &str,
    canonical_atoms: &[crate::ParsedAtom],
    centroid: [f64; 3],
    field: &str,
) -> Result<(), CoreError> {
    let mut staged: Vec<(String, [f64; 3])> = Vec::new();
    for line in pdbqt_content.lines() {
        let t = line.trim_start();
        if (t.starts_with("ATOM") || t.starts_with("HETATM")) && !is_pdbqt_hydrogen_line(line) {
            let ad_tok = line.split_whitespace().last().unwrap_or("");
            let elem = match ad_tok {
                "A" | "C" => "C",
                "NA" | "NS" | "N" => "N",
                "OA" | "OS" | "O" => "O",
                "SA" | "S" => "S",
                other => other,
            };
            let x = line
                .get(30..38)
                .and_then(|s| s.trim().parse::<f64>().ok())
                .ok_or_else(|| CoreError::InvalidDockingConfig {
                    field: field.to_string(),
                    reason: format!("Pre-staged ligand PDBQT contains invalid X coordinate: {line}"),
                })?;
            let y = line
                .get(38..46)
                .and_then(|s| s.trim().parse::<f64>().ok())
                .ok_or_else(|| CoreError::InvalidDockingConfig {
                    field: field.to_string(),
                    reason: format!("Pre-staged ligand PDBQT contains invalid Y coordinate: {line}"),
                })?;
            let z = line
                .get(46..54)
                .and_then(|s| s.trim().parse::<f64>().ok())
                .ok_or_else(|| CoreError::InvalidDockingConfig {
                    field: field.to_string(),
                    reason: format!("Pre-staged ligand PDBQT contains invalid Z coordinate: {line}"),
                })?;
            if !x.is_finite() || !y.is_finite() || !z.is_finite() {
                return Err(CoreError::InvalidDockingConfig {
                    field: field.to_string(),
                    reason: "Pre-staged ligand PDBQT contains non-finite coordinates".to_string(),
                });
            }
            staged.push((elem.to_ascii_uppercase(), [x, y, z]));
        }
    }
    if staged.len() != canonical_atoms.len() {
        return Err(CoreError::InvalidDockingConfig {
            field: field.to_string(),
            reason: format!(
                "Pre-staged ligand PDBQT heavy atom count ({}) does not match active ligand ({})",
                staged.len(),
                canonical_atoms.len()
            ),
        });
    }
    if staged.is_empty() {
        return Ok(());
    }
    // Compute mean coordinate shift between staged PDBQT and canonical world coordinates so a
    // single rigid recentering translation is allowed while any per-atom permutation is rejected.
    let mut shift = [0.0_f64; 3];
    for ((se, sc), la) in staged.iter().zip(canonical_atoms.iter()) {
        if se != &la.elem.to_ascii_uppercase() {
            return Err(CoreError::InvalidDockingConfig {
                field: field.to_string(),
                reason: format!(
                    "Pre-staged ligand PDBQT atom ordering differs from canonical ligand (staged '{se}' vs canonical '{}')",
                    la.elem
                ),
            });
        }
        shift[0] += sc[0] - (f64::from(la.x) + centroid[0]);
        shift[1] += sc[1] - (f64::from(la.y) + centroid[1]);
        shift[2] += sc[2] - (f64::from(la.z) + centroid[2]);
    }
    let n = staged.len() as f64;
    shift[0] /= n;
    shift[1] /= n;
    shift[2] /= n;

    for (i, ((_, sc), la)) in staged.iter().zip(canonical_atoms.iter()).enumerate() {
        let ex = f64::from(la.x) + centroid[0] + shift[0];
        let ey = f64::from(la.y) + centroid[1] + shift[1];
        let ez = f64::from(la.z) + centroid[2] + shift[2];
        let dist = ((sc[0] - ex).powi(2) + (sc[1] - ey).powi(2) + (sc[2] - ez).powi(2)).sqrt();
        if dist > 0.35 {
            return Err(CoreError::InvalidDockingConfig {
                field: field.to_string(),
                reason: format!(
                    "Pre-staged ligand PDBQT atom #{i} ({}) coordinate mismatch ({dist:.2} Å > 0.35 Å after rigid alignment; likely atom permutation or different conformer/molecule); let KITE Studio generate PDBQT or supply canonical atom order",
                    la.elem
                ),
            });
        }
    }
    Ok(())
}

/// Overlays moved flexible receptor side-chain atom coordinates from a Vina `--flex` pose onto a
/// complex and prepped receptor atom array so H-bonds, Pose Trust, and exported complexes reflect
/// the actual docked receptor conformation.
pub(crate) fn overlay_flex_receptor_coords(
    complex: &ParsedComplex,
    receptor_atoms: &[PreppedAtom],
    flex_coords: &[FlexReceptorAtomCoord],
) -> (ParsedComplex, Vec<PreppedAtom>) {
    let mut moved_map: HashMap<(String, i32, char, String), [f32; 3]> =
        HashMap::with_capacity(flex_coords.len());
    for fc in flex_coords {
        moved_map.insert(
            (
                fc.chain.trim().to_string(),
                fc.res_seq,
                fc.ins_code,
                fc.atom_name.trim().to_ascii_uppercase(),
            ),
            fc.xyz_centered,
        );
    }

    let mut pose_complex = complex.clone();
    for a in &mut pose_complex.protein_atoms {
        let key = (
            a.id.chain.trim().to_string(),
            a.id.res_seq,
            a.id.ins_code,
            a.id.atom_name.trim().to_ascii_uppercase(),
        );
        if let Some(&[x, y, z]) = moved_map.get(&key) {
            a.x = x;
            a.y = y;
            a.z = z;
        }
    }
    let mut pose_rec = receptor_atoms.to_vec();
    for a in &mut pose_rec {
        let key = (
            a.residue_key.0.trim().to_string(),
            a.residue_key.1,
            a.residue_key.2,
            a.atom_name.trim().to_ascii_uppercase(),
        );
        if let Some(&[x, y, z]) = moved_map.get(&key) {
            a.x = f64::from(x);
            a.y = f64::from(y);
            a.z = f64::from(z);
        }
    }
    (pose_complex, pose_rec)
}

pub(crate) fn build_vina_top1_complex_pdb(
    complex: &ParsedComplex,
    inputs: &PreppedDockingInputs,
    top_pose: &DockingPoseRow,
    mol_name: &str,
) -> String {
    use std::fmt::Write as _;
    let moved_receptor_storage;
    let effective_receptor: &[PreppedAtom] = if !top_pose.flex_receptor_coords.is_empty() {
        let (_mc, mr) = overlay_flex_receptor_coords(
            complex,
            &inputs.receptor_atoms,
            &top_pose.flex_receptor_coords,
        );
        moved_receptor_storage = mr;
        &moved_receptor_storage
    } else {
        &inputs.receptor_atoms
    };
    let mut out = String::with_capacity((effective_receptor.len() + complex.ligand_atoms.len()) * 84 + 32);
    let mut serial = 1usize;
    for atom in effective_receptor {
        let rec = if atom.is_metal || atom.res_name == "HOH" {
            "HETATM"
        } else {
            "ATOM  "
        };
        let x = atom.x + complex.centroid[0];
        let y = atom.y + complex.centroid[1];
        let z = atom.z + complex.centroid[2];
        let chain = atom.residue_key.0.chars().next().unwrap_or('A');
        let ins = atom.residue_key.2;
        let name_field = if atom.atom_name.len() >= 4 {
            format!("{:<4.4}", atom.atom_name)
        } else {
            format!(" {:<3}", atom.atom_name)
        };
        let _ = writeln!(
            out,
            "{rec}{:>5} {name_field} {:>3} {chain}{:>4}{ins}   {x:8.3}{y:8.3}{z:8.3}  1.00  0.00          {:>2}",
            ((serial - 1) % 99_999) + 1,
            atom.res_name,
            atom.residue_key.1,
            atom.elem
        );
        serial += 1;
    }
    let lig_res = mol_name
        .chars()
        .filter(|c| c.is_ascii_alphanumeric())
        .take(3)
        .collect::<String>()
        .to_ascii_uppercase();
    let res_label = if lig_res.is_empty() { "LIG" } else { &lig_res };
    for (idx, atom) in complex.ligand_atoms.iter().enumerate() {
        let x = f64::from(top_pose.coords_centered[idx * 3]) + complex.centroid[0];
        let y = f64::from(top_pose.coords_centered[idx * 3 + 1]) + complex.centroid[1];
        let z = f64::from(top_pose.coords_centered[idx * 3 + 2]) + complex.centroid[2];
        let name_field = if atom.id.atom_name.len() >= 4 {
            format!("{:<4.4}", atom.id.atom_name)
        } else {
            format!(" {:<3}", atom.id.atom_name)
        };
        let _ = writeln!(
            out,
            "HETATM{:>5} {name_field} {:>3} L   1    {x:8.3}{y:8.3}{z:8.3}  1.00  0.00          {:>2}",
            ((serial - 1) % 99_999) + 1,
            res_label,
            atom.elem
        );
        serial += 1;
    }
    out.push_str("END\n");
    out
}

/// Runs single-ligand AutoDock Vina docking (`vina` or `vinardo` scoring) with live progress.
pub(crate) fn run_vina_docking_with_progress<F>(
    core: &StudioCore,
    spec: &DockingJobSpec,
    mut on_progress: F,
) -> Result<DockingJobResult, CoreError>
where
    F: FnMut(DockingProgressEvent),
{
    let start = Instant::now();
    on_progress(DockingProgressEvent {
        percent: 2,
        stage: "Preparing receptor & ligand PDBQT".to_string(),
        elapsed_ms: 0,
        detail: None,
    });

    let bin = resolve_vina_binary(spec.execution.vina_bin_path.as_deref(), core.bundled_bin_dir())?;
    let target = super::external::resolve_single_dock_target(
        core,
        &spec.complex_id,
        spec.ligand_id.as_deref(),
        &spec.prep,
        &spec.grid_box,
    )?;

    validate_ligand_explicit_h_for_engine(
        spec.pipeline,
        &spec.prep,
        &target.mol_name,
        target.explicit_h.len(),
        &target.stereo_h_warnings,
    )?;

    let temp_guard = TempDirGuard::create("kite_studio_vina")?;
    let rec_pdbqt = temp_guard.path.join("receptor.pdbqt");
    let flex_pdbqt = temp_guard.path.join("receptor_flex.pdbqt");
    let lig_pdbqt = temp_guard.path.join("ligand.pdbqt");
    let cfg_path = temp_guard.path.join("config.txt");
    let out_pdbqt = temp_guard.path.join("poses.pdbqt");

    let executed_flex_residues: Vec<String> =
        if let Some(ref payload) = spec.prepared_inputs.vina_receptor_pdbqt {
            if spec.prep.flexible_side_chains.mode != kite_proto::FlexibleSideChainMode::Rigid {
                return Err(CoreError::InvalidDockingConfig {
                    field: "prepared_inputs.vina_receptor_pdbqt".to_string(),
                    reason: "Flexible receptor side chains cannot be executed with a pre-staged single rigid receptor PDBQT; omit prepared_inputs.vina_receptor_pdbqt so KITE Studio emits split rigid+flex PDBQTs or set flexible_side_chains.mode = rigid".to_string(),
                });
            }
            fs::write(&rec_pdbqt, &payload.content).map_err(|source| {
                working_dir_io_error("Write staged receptor PDBQT", &rec_pdbqt, source)
            })?;
            Vec::new()
        } else if !target.inputs.flexible_hinges.is_empty()
            && spec.prep.flexible_side_chains.mode != kite_proto::FlexibleSideChainMode::Rigid
        {
            write_vina_split_rigid_and_flex_pdbqt(
                &rec_pdbqt,
                &flex_pdbqt,
                &target.inputs,
                target.complex.centroid,
            )?
        } else {
            write_vina_receptor_pdbqt(&rec_pdbqt, &target.inputs, target.complex.centroid)?;
            Vec::new()
        };

    let heavy_order_opt: Option<Vec<usize>> =
        if let Some(ref payload) = spec.prepared_inputs.vina_ligand_pdbqt {
            validate_prestaged_ligand_pdbqt(
                &payload.content,
                &target.complex.ligand_atoms,
                target.complex.centroid,
                "prepared_inputs.vina_ligand_pdbqt",
            )?;
            fs::write(&lig_pdbqt, &payload.content).map_err(|source| {
                working_dir_io_error("Write staged ligand PDBQT", &lig_pdbqt, source)
            })?;
            None
        } else {
            let lig_gen = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
                mol_name: &target.mol_name,
                atoms: &target.complex.ligand_atoms,
                prepped_atoms: &target.inputs.ligand_atoms,
                bonds: &target.inputs.ligand_bonds,
                explicit_orders: target.explicit_orders.as_deref(),
                explicit_h: target.explicit_h.as_slice(),
                allow_torsions: spec.prep.ligand.allow_torsion_sampling,
                centroid: target.complex.centroid,
                prep_config: Some(&spec.prep),
            });
            if !lig_gen.unsupported_elements.is_empty() {
                return Err(CoreError::InvalidDockingConfig {
                    field: "ligand".to_string(),
                    reason: format!(
                        "Unsupported AD4 ligand element(s) ({}) — silent fallback typing is disabled",
                        lig_gen.unsupported_elements.join(", ")
                    ),
                });
            }
            fs::write(&lig_pdbqt, &lig_gen.pdbqt_text).map_err(|source| {
                working_dir_io_error("Write staged ligand PDBQT", &lig_pdbqt, source)
            })?;
            Some(lig_gen.heavy_index_order)
        };

    let rec_staged_bytes = fs::read(&rec_pdbqt).unwrap_or_default();
    let lig_staged_bytes = fs::read(&lig_pdbqt).unwrap_or_default();
    let formal_charge_sum: i32 = target
        .formal_charges
        .as_ref()
        .map(|c| c.iter().map(|&v| i32::from(v)).sum())
        .unwrap_or(0);
    let stereo_bonds_preserved = target
        .bond_stereos
        .as_ref()
        .map(|s| s.iter().filter(|&&v| v != 0).count())
        .unwrap_or(0);
    let vina_prep_audit = InputPrepAudit {
        receptor_sha256_in: target.receptor_sha256_in.clone(),
        receptor_sha256_staged: sha256_hex(&rec_staged_bytes),
        receptor_atoms_in: target.receptor_atoms_in,
        receptor_atoms_staged: target.inputs.receptor_atoms.len(),
        receptor_explicit_h_stripped: target.receptor_explicit_h_stripped,
        ligand_sha256_in: target.ligand_sha256_in.clone(),
        ligand_sha256_staged: sha256_hex(&lig_staged_bytes),
        ligand_atoms_in: target.ligand_atoms_in,
        ligand_heavy_atoms_in: target.ligand_heavy_atoms_in,
        ligand_atoms_staged: target.complex.ligand_atoms.len(),
        ligand_bonds_staged: target.inputs.ligand_bonds.len(),
        ligand_stereo_bonds_preserved: stereo_bonds_preserved,
        ligand_formal_charge_sum: formal_charge_sum,
        ligand_dim_tag: target
            .source_dim_code
            .clone()
            .unwrap_or_else(|| "3D".to_string()),
        coordinate_mode: target.coordinate_mode,
        coordinate_frame: target.coordinate_frame.clone(),
        translation_vector_angstrom: target.translation_vector_angstrom,
        explicit_h_in: target.explicit_h.len(),
        explicit_h_stripped: spec.prep.ligand.strip_explicit_h && !target.explicit_h.is_empty(),
        lossy_stereo_h_stripped: spec.prep.ligand.strip_explicit_h
            && !target.stereo_h_warnings.is_empty()
            && spec.prep.ligand.allow_lossy_stereo_h_strip,
        affected_stereo_bonds: target
            .stereo_h_warnings
            .iter()
            .map(|w| format!("{}: {}", w.bond_label, w.detail))
            .collect(),
        het_group_decisions: target.inputs.prep_report.het_group_decisions.clone(),
    };

    let scoring_sf = if spec.scoring.scoring_function == ScoringFunction::Vinardo {
        ScoringFunction::Vinardo
    } else {
        ScoringFunction::VinaEmpirical
    };
    let scoring_arg = vina_scoring_arg(scoring_sf);

    let logical_cpus = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let cpu = if spec.runtime.threads > 0 {
        spec.runtime.threads.clamp(1, 64)
    } else {
        ((logical_cpus * (spec.runtime.resources_pct as usize).clamp(10, 100)) / 100)
            .clamp(1, 64) as u32
    };
    let num_modes = if spec.export_all_poses {
        50
    } else {
        spec.num_modes.clamp(1, 500)
    };

    let config_txt = write_vina_config_txt(
        &cfg_path,
        &spec.grid_box,
        scoring_arg,
        spec.exhaustiveness,
        num_modes,
        cpu,
        spec.seed,
    )?;

    on_progress(DockingProgressEvent {
        percent: 8,
        stage: format!("Launching AutoDock Vina ({scoring_arg})"),
        elapsed_ms: start.elapsed().as_millis() as u64,
        detail: None,
    });

    let mut args = vec![
        "--receptor".to_string(),
        rec_pdbqt.display().to_string(),
        "--ligand".to_string(),
        lig_pdbqt.display().to_string(),
        "--config".to_string(),
        cfg_path.display().to_string(),
        "--verbosity".to_string(),
        "1".to_string(),
        "--out".to_string(),
        out_pdbqt.display().to_string(),
    ];
    if !executed_flex_residues.is_empty() {
        args.push("--flex".to_string());
        args.push(flex_pdbqt.display().to_string());
    }
    let cancel_flag = core.current_single_dock_cancel_flag();
    run_vina_subprocess_with_progress(
        &bin.path,
        &args,
        spec.execution.timeout_secs,
        start,
        cancel_flag.as_deref(),
        &mut on_progress,
    )?;

    on_progress(DockingProgressEvent {
        percent: 95,
        stage: "Parsing Vina poses & interactions".to_string(),
        elapsed_ms: start.elapsed().as_millis() as u64,
        detail: None,
    });

    let pdbqt_out_text = fs::read_to_string(&out_pdbqt).map_err(|e| CoreError::ExternalBinaryFailed {
        message: format!("AutoDock Vina did not write output PDBQT: {e}"),
        detail: None,
    })?;
    let parsed_poses = parse_vina_output_pdbqt(
        &pdbqt_out_text,
        target.complex.ligand_atoms.len(),
        heavy_order_opt.as_deref(),
        target.complex.centroid,
    )?;

    let is_redocking = spec
        .ligand_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_none()
        && spec.prepared_inputs.vina_ligand_pdbqt.is_none()
        && !target.complex.ligand_atoms.is_empty();
    let crystal_coords = is_redocking
        .then(|| crate::extract_centered_ligand_coords(&target.complex.ligand_atoms));

    let n_heavy = target.complex.ligand_atoms.len().max(1) as f32;
    let mut poses = Vec::with_capacity(parsed_poses.len());
    for (idx, vp) in parsed_poses.into_iter().enumerate() {
        if !spec.export_all_poses && idx >= spec.num_modes as usize {
            break;
        }
        let (hbond_count, pose_trust) = if !vp.flex_receptor_coords.is_empty() {
            let (pose_complex, pose_rec_atoms) = overlay_flex_receptor_coords(
                &target.complex,
                &target.inputs.receptor_atoms,
                &vp.flex_receptor_coords,
            );
            let hb = analyze_interactions_on_parsed(
                &pose_complex,
                &target.metals,
                Some(&vp.coords_centered),
            )
            .iter()
            .filter(|r| r.kind == InteractionKind::HydrogenBond)
            .count();
            let pt = crate::pose_trust::evaluate_pose_trust(
                &pose_rec_atoms,
                &target.complex.ligand_atoms,
                &target.inputs.ligand_bonds,
                target.explicit_orders.as_deref(),
                &vp.coords_centered,
            );
            (hb, Some(pt))
        } else {
            let hb = analyze_interactions_on_parsed(
                &target.complex,
                &target.metals,
                Some(&vp.coords_centered),
            )
            .iter()
            .filter(|r| r.kind == InteractionKind::HydrogenBond)
            .count();
            let pt = crate::pose_trust::evaluate_pose_trust(
                &target.inputs.receptor_atoms,
                &target.complex.ligand_atoms,
                &target.inputs.ligand_bonds,
                target.explicit_orders.as_deref(),
                &vp.coords_centered,
            );
            (hb, Some(pt))
        };
        let ligand_efficiency = (((-vp.affinity_kcal) / n_heavy) * 1000.0).round() / 1000.0;
        let (crystal_rmsd_angstrom, crystal_rmsd_raw_angstrom) =
            if let Some(ref c_coords) = crystal_coords {
                let (sym, raw) = crate::compute_crystal_redocking_rmsd(
                    c_coords,
                    &vp.coords_centered,
                    &target.complex.ligand_atoms,
                    &target.inputs.ligand_bonds,
                );
                (Some(sym), Some(raw))
            } else {
                (None, None)
            };
        poses.push(DockingPoseRow {
            pose_id: (idx as u32) + 1,
            affinity_kcal: vp.affinity_kcal,
            rmsd_lb: vp.rmsd_lb,
            rmsd_ub: vp.rmsd_ub,
            ligand_efficiency,
            hbond_count,
            coords_centered: vp.coords_centered,
            source_engine: scoring_arg.to_string(),
            engine_rank: (idx as u32) + 1,
            consensus_score: vp.affinity_kcal,
            cnn_rank: None,
            cnn_score: None,
            cnn_affinity_pk: None,
            native_score: Some(vp.affinity_kcal),
            pool_index: None,
            model_scores: None,
            model_affinities_pk: None,
            breakdown: Some(ScoreBreakdown::default()),
            crystal_rmsd_angstrom,
            crystal_rmsd_raw_angstrom,
            is_redock_success: crystal_rmsd_angstrom.map(|r| r < 2.0),
            pose_trust,
            flex_receptor_coords: vp.flex_receptor_coords,
            ..Default::default()
        });
    }
    let best_crystal_rmsd_angstrom = poses
        .iter()
        .filter_map(|p| p.crystal_rmsd_angstrom)
        .reduce(f32::min);
    let crystal_ligand_res = is_redocking.then(|| target.complex.summary.ligand_res.clone());

    let sdf_text = build_vina_multi_pose_sdf(
        &temp_guard.path,
        &target.mol_name,
        &target.complex,
        &target.inputs.ligand_bonds,
        target.explicit_orders.as_deref(),
        &target.explicit_h,
        scoring_arg,
        &poses,
    )?;

    let mut results_csv = if is_redocking {
        String::from("pose_id,source_engine,affinity_kcal,rmsd_lb,rmsd_ub,crystal_rmsd,ligand_efficiency,hbond_count\n")
    } else {
        String::from("pose_id,source_engine,affinity_kcal,rmsd_lb,rmsd_ub,ligand_efficiency,hbond_count\n")
    };
    let mut results_txt = format!(
        "# AutoDock Vina Docking Results\n# Engine: {} ({scoring_arg})\n# Exhaustiveness: {} | CPU: {cpu} | Seed: {}\n",
        bin.version, spec.exhaustiveness, spec.seed
    );
    if !executed_flex_residues.is_empty() {
        results_txt.push_str(&format!(
            "# Flexible Side Chains (--flex): {}\n",
            executed_flex_residues.join(", ")
        ));
    }
    results_txt.push('\n');
    for p in &poses {
        if let Some(cry_rmsd) = p.crystal_rmsd_angstrom {
            results_csv.push_str(&format!(
                "{},{},{:.3},{:.3},{:.3},{:.3},{:.3},{}\n",
                p.pose_id, scoring_arg, p.affinity_kcal, p.rmsd_lb, p.rmsd_ub, cry_rmsd, p.ligand_efficiency, p.hbond_count
            ));
            results_txt.push_str(&format!(
                "Mode {:>2}: {:>7.3} kcal/mol  rmsd_lb={:.3}  rmsd_ub={:.3}  crystal_rmsd={:.3}  LE={:.3}  HB={}\n",
                p.pose_id, p.affinity_kcal, p.rmsd_lb, p.rmsd_ub, cry_rmsd, p.ligand_efficiency, p.hbond_count
            ));
        } else {
            results_csv.push_str(&format!(
                "{},{},{:.3},{:.3},{:.3},{:.3},{}\n",
                p.pose_id, scoring_arg, p.affinity_kcal, p.rmsd_lb, p.rmsd_ub, p.ligand_efficiency, p.hbond_count
            ));
            results_txt.push_str(&format!(
                "Mode {:>2}: {:>7.3} kcal/mol  rmsd_lb={:.3}  rmsd_ub={:.3}  LE={:.3}  HB={}\n",
                p.pose_id, p.affinity_kcal, p.rmsd_lb, p.rmsd_ub, p.ligand_efficiency, p.hbond_count
            ));
        }
    }

    let cites = vina_citations(scoring_arg);
    let citations_txt = cites
        .iter()
        .map(|c| format!("[{}] {}", c.component, c.text))
        .collect::<Vec<_>>()
        .join("\n\n");
    let complex_top1_pdb = poses.first().map(|top| {
        build_vina_top1_complex_pdb(&target.complex, &target.inputs, top, &target.mol_name)
    });

    let elapsed_ms = start.elapsed().as_millis() as u64;
    let pool_size = poses.len();
    let run_id = (fnv1a32(target.complex.summary.id.as_bytes()) & 0x7fff_ffff).max(1);
    let run_json = serde_json::to_string_pretty(&serde_json::json!({
        "engine": scoring_arg,
        "binary_version": bin.version,
        "exhaustiveness": spec.exhaustiveness,
        "cpu_workers": cpu,
        "seed": spec.seed,
        "pose_count": pool_size,
        "elapsed_seconds": (elapsed_ms as f64) / 1000.0,
        "executed_flex_residues": executed_flex_residues,
    }))
    .ok();

    let mut pool_counts = BTreeMap::new();
    pool_counts.insert(scoring_arg.to_string(), pool_size);

    on_progress(DockingProgressEvent {
        percent: 100,
        stage: "Complete".to_string(),
        elapsed_ms,
        detail: None,
    });

    Ok(DockingJobResult {
        run_id,
        complex_id: target.complex.summary.id,
        ligand_id: spec.ligand_id.clone(),
        engine_mode: format!("vina:{scoring_arg}"),
        pipeline: ApexPipeline::AutoDockVina,
        grid_box: spec.grid_box.clone(),
        ligand_centroid: [
            target.complex.centroid[0] as f32,
            target.complex.centroid[1] as f32,
            target.complex.centroid[2] as f32,
        ],
        poses,
        profile: spec.profile,
        scoring_function: scoring_sf,
        compute_backend: format!("cpu ({cpu} Vina threads)"),
        binary_path: clean_display_path(&bin.path),
        binary_version: bin.version,
        cnn_device: "cpu".to_string(),
        cuda_fallback_reason: None,
        cpu_workers: Some(cpu as usize),
        ligand_torsions: Some(target.inputs.prep_report.ligand_rotatable_bonds),
        seed: spec.seed,
        elapsed_ms,
        search_seconds: Some((elapsed_ms as f64) / 1000.0),
        cnn_seconds: None,
        candidate_pool_size: pool_size,
        scored_pose_count: pool_size,
        exported_pose_count: pool_size,
        pool_counts_by_engine: pool_counts,
        top1_cnn_score: None,
        top1_cnn_affinity_pk: None,
        active_engines: vec![scoring_arg.to_string()],
        citations: cites,
        artifacts: Some(ApexRunArtifacts {
            results_txt: Some(results_txt),
            results_csv: Some(results_csv),
            poses_sdf: Some(sdf_text),
            poses_pdbqt: Some(pdbqt_out_text),
            complex_top1_pdb,
            run_json,
            pocket_text: Some(config_txt),
            citations_txt: Some(citations_txt),
            ..Default::default()
        }),
        prep_summary: Some(target.inputs.prep_report),
        is_redocking,
        crystal_ligand_res,
        best_crystal_rmsd_angstrom,
        input_prep_audit: Some(vina_prep_audit),
        ..Default::default()
    })
}

pub(crate) struct VinaBatchRunInput<'a> {
    pub(crate) core: &'a StudioCore,
    pub(crate) session: &'a crate::ProjectSessionToken,
    pub(crate) bundle: &'a LoadedReceptorBundle,
    pub(crate) snapshot: &'a PreppedReceptorSnapshot,
    pub(crate) metals: &'a [ParsedAtom],
    pub(crate) stored_ligands: &'a [StoredLigand],
    pub(crate) spec: &'a BatchDockingSpec,
    pub(crate) batch_id: &'a str,
    pub(crate) cancel_flag: Arc<AtomicBool>,
    pub(crate) batch_start: Instant,
}

struct VinaPreparedItem<'a> {
    orig_idx: usize,
    stored: &'a StoredLigand,
    lig_complex: ParsedComplex,
    heavy_index_order: Vec<usize>,
    out_pdbqt_path: PathBuf,
}

/// Chooses the optimal AutoDock Vina `v1.2.7 --batch` chunk size per worker so receptor affinity
/// maps are computed once in RAM per chunk (bit-identical to single-ligand `--receptor` with zero
/// ASCII `.map` truncation or `--force_even_voxels` drift) while keeping all parallel workers
/// saturated, command lines compact, and incremental checkpoints fresh.
pub(crate) fn choose_vina_batch_chunk_size(total_items: usize, max_workers: usize) -> usize {
    let w = max_workers.max(1);
    if total_items <= w {
        return 1;
    }
    let per_worker = total_items.div_ceil(w);
    if total_items >= 256 {
        per_worker.clamp(2, 32)
    } else {
        per_worker.clamp(2, 16)
    }
}

fn is_vina_timeout_error(err: &CoreError) -> bool {
    match err {
        CoreError::ExternalBinaryFailed { message, detail } => {
            message.contains("timed out")
                || detail
                    .as_deref()
                    .is_some_and(|d| d.starts_with("VINA_TIMEOUT"))
        }
        _ => false,
    }
}

fn is_vina_batch_flag_unsupported(err: &CoreError) -> bool {
    if is_vina_timeout_error(err) {
        return false;
    }
    match err {
        CoreError::ExternalBinaryFailed { message, detail } => {
            let hay = format!(
                "{} {}",
                message,
                detail.as_deref().unwrap_or("")
            )
            .to_ascii_lowercase();
            (hay.contains("unrecognised option")
                || hay.contains("unrecognized option")
                || hay.contains("unknown option")
                || hay.contains("invalid option"))
                && (hay.contains("--batch")
                    || hay.contains("--dir")
                    || hay.contains("--verbosity")
                    || hay.contains("scoring")
                    || hay.contains("batch"))
        }
        _ => false,
    }
}

/// Strictly parses and validates a single Vina output `.pdbqt` file without mutating batch counters.
/// Requires complete `MODEL ... ENDMDL` termination so truncated mid-write outputs are rejected.
#[allow(clippy::too_many_arguments)]
fn try_parse_vina_batch_item_output(
    item: &VinaPreparedItem<'_>,
    out_pdbqt_path: &Path,
    item_ms: u64,
    bundle_centroid: [f64; 3],
    snapshot: &PreppedReceptorSnapshot,
    metals: &[ParsedAtom],
    spec: &BatchDockingSpec,
    scoring_arg: &str,
) -> Result<BatchLigandResult, CoreError> {
    let txt = fs::read_to_string(out_pdbqt_path).map_err(|e| CoreError::ExternalBinaryFailed {
        message: format!("failed reading Vina output PDBQT: {e}"),
        detail: None,
    })?;
    let parsed_poses = parse_vina_output_pdbqt_strict(
        &txt,
        item.lig_complex.ligand_atoms.len(),
        Some(&item.heavy_index_order),
        bundle_centroid,
    )?;

    let n_heavy = item.lig_complex.ligand_atoms.len().max(1) as f32;
    let mut pose_rows = Vec::with_capacity(parsed_poses.len());
    for (pi, vp) in parsed_poses.into_iter().enumerate() {
        if !spec.export_all_poses && pi >= spec.num_modes as usize {
            break;
        }
        let hb = analyze_interactions_on_parsed(
            &item.lig_complex,
            metals,
            Some(&vp.coords_centered),
        )
        .iter()
        .filter(|r| r.kind == InteractionKind::HydrogenBond)
        .count();
        let le = (((-vp.affinity_kcal) / n_heavy) * 1000.0).round() / 1000.0;
        let pose_trust = Some(crate::pose_trust::evaluate_pose_trust(
            &snapshot.receptor_atoms,
            &item.lig_complex.ligand_atoms,
            &item.stored.parsed.bonds,
            if item.stored.parsed.bond_orders.len() == item.stored.parsed.bonds.len() {
                Some(item.stored.parsed.bond_orders.as_slice())
            } else {
                None
            },
            &vp.coords_centered,
        ));
        pose_rows.push(DockingPoseRow {
            pose_id: (pi as u32) + 1,
            affinity_kcal: vp.affinity_kcal,
            rmsd_lb: vp.rmsd_lb,
            rmsd_ub: vp.rmsd_ub,
            ligand_efficiency: le,
            hbond_count: hb,
            coords_centered: vp.coords_centered,
            source_engine: scoring_arg.to_string(),
            engine_rank: (pi as u32) + 1,
            consensus_score: vp.affinity_kcal,
            cnn_rank: None,
            cnn_score: None,
            cnn_affinity_pk: None,
            native_score: Some(vp.affinity_kcal),
            pool_index: None,
            model_scores: None,
            model_affinities_pk: None,
            breakdown: Some(ScoreBreakdown::default()),
            crystal_rmsd_angstrom: None,
            crystal_rmsd_raw_angstrom: None,
            pose_trust,
            ..Default::default()
        });
    }
    let Some(best) = pose_rows.first() else {
        return Err(CoreError::ExternalBinaryFailed {
            message: "no valid Vina poses produced".to_string(),
            detail: Some(VINA_ZERO_POSES_DETAIL.to_string()),
        });
    };
    Ok(BatchLigandResult {
        rank: 0,
        ligand_id: item.stored.item.ligand_id.clone(),
        ligand_name: item.stored.item.name.clone(),
        source_file: item.stored.item.source_file.clone(),
        format: item.stored.item.format,
        status: BatchItemStatus::Completed,
        heavy_atom_count: item.stored.item.heavy_atom_count,
        rotatable_bonds: item.stored.item.rotatable_bonds,
        molecular_weight: item.stored.item.molecular_weight,
        best_affinity_kcal: Some(best.affinity_kcal),
        best_cnn_score: None,
        best_cnn_affinity_pk: None,
        best_native_score: best.native_score,
        best_ligand_efficiency: Some(best.ligand_efficiency),
        best_hbond_count: best.hbond_count,
        best_source_engine: scoring_arg.to_string(),
        pose_count: pose_rows.len(),
        elapsed_ms: item_ms,
        poses: pose_rows,
        log_tail: None,
        error: None,
        ..Default::default()
    })
}

/// Runs PyRx-style multi-ligand virtual screening directly through AutoDock Vina workers,
/// using native Vina `v1.2+ --batch` in-RAM receptor affinity map reuse per worker chunk with
/// strict `ENDMDL` validation, instant mid-chunk cancellation that preserves already-finished
/// ligands, and fault-isolated single-ligand fallback.
pub(crate) fn run_vina_batch_docking<F>(
    input: VinaBatchRunInput<'_>,
    mut on_progress: F,
) -> Result<BatchDockingReport, CoreError>
where
    F: FnMut(BatchProgressEvent) + Send,
{
    let VinaBatchRunInput {
        core,
        session,
        bundle,
        snapshot,
        metals,
        stored_ligands,
        spec,
        batch_id,
        cancel_flag,
        batch_start,
    } = input;

    if spec.prep.flexible_side_chains.mode != FlexibleSideChainMode::Rigid {
        return Err(CoreError::InvalidDockingConfig {
            field: "prep.flexible_side_chains".to_string(),
            reason: "Flexible receptor side chains (--flex) are supported in single-receptor AutoDock Vina docking; batch screening requires rigid receptor mode".to_string(),
        });
    }

    let bin = resolve_vina_binary(spec.execution.vina_bin_path.as_deref(), core.bundled_bin_dir())?;
    let temp_guard = TempDirGuard::create("kite_studio_vina_batch")?;
    let timeout_secs = spec.execution.timeout_secs.max(1);
    let deadline = Instant::now() + Duration::from_secs(timeout_secs);

    let base_inputs = PreppedDockingInputs {
        complex_id: snapshot.base_report.complex_id.clone(),
        ligand_atoms: Vec::new(),
        ligand_bonds: Vec::new(),
        ligand_torsions: Vec::new(),
        receptor_atoms: snapshot.receptor_atoms.clone(),
        flexible_hinges: snapshot.flexible_hinges.clone(),
        prep_report: snapshot.base_report.clone(),
    };
    let rec_pdbqt = temp_guard.path.join("receptor.pdbqt");
    write_vina_receptor_pdbqt(&rec_pdbqt, &base_inputs, bundle.complex.centroid)?;

    let total_ligands = stored_ligands.len();
    let logical_cpus = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let max_workers: usize = spec
        .parallel_jobs
        .filter(|&j| j > 0)
        .map(|j| (j as usize).min(4))
        .unwrap_or_else(|| (logical_cpus / 2).clamp(1, 4))
        .min(total_ligands.max(1));
    let cpus_per_worker = if spec.runtime.threads > 0 {
        spec.runtime.threads.clamp(1, 64)
    } else {
        (logical_cpus / max_workers).clamp(1, 32) as u32
    };

    let scoring_sf = if spec.scoring.scoring_function == ScoringFunction::Vinardo {
        ScoringFunction::Vinardo
    } else {
        ScoringFunction::VinaEmpirical
    };
    let scoring_arg = vina_scoring_arg(scoring_sf);
    let num_modes = if spec.export_all_poses {
        50
    } else {
        spec.num_modes.clamp(1, 500)
    };
    let cfg_path = temp_guard.path.join("config.txt");
    write_vina_config_txt(
        &cfg_path,
        &spec.grid_box,
        scoring_arg,
        spec.exhaustiveness,
        num_modes,
        cpus_per_worker,
        spec.seed,
    )?;
    // Legacy Vina config omitting `scoring = vina` (default in both Vina 1.1.x and 1.2.x) used
    // only if the binary explicitly rejects `--batch` as an unrecognized CLI option.
    let cfg_legacy_path = temp_guard.path.join("config_legacy.txt");
    if scoring_sf == ScoringFunction::VinaEmpirical {
        let legacy_txt = format_vina_config_txt_opts(
            &spec.grid_box,
            None,
            spec.exhaustiveness,
            num_modes,
            cpus_per_worker,
            spec.seed,
        );
        fs::write(&cfg_legacy_path, legacy_txt).map_err(|source| {
            working_dir_io_error("Write legacy Vina config_legacy.txt", &cfg_legacy_path, source)
        })?;
    }

    let mut harvested: BTreeMap<usize, BatchLigandResult> = BTreeMap::new();
    let mut work_items: Vec<VinaPreparedItem<'_>> = Vec::with_capacity(total_ligands);
    let mut completed_ligands = 0usize;
    let mut failed_ligands = 0usize;
    let mut staging_timed_out = false;

    for (orig_idx, stored) in stored_ligands.iter().enumerate() {
        if cancel_flag.load(Ordering::Relaxed) || Instant::now() >= deadline {
            if !cancel_flag.load(Ordering::Relaxed) {
                staging_timed_out = true;
            }
            let reason = if cancel_flag.load(Ordering::Relaxed) {
                "Cancelled by user"
            } else {
                "Batch timeout reached"
            };
            let res = skipped_item_result(stored, reason);
            on_progress(BatchProgressEvent {
                batch_id: batch_id.to_string(),
                status: BatchJobStatus::Running,
                total_ligands,
                completed_ligands,
                failed_ligands,
                current_ligand_id: Some(stored.item.ligand_id.clone()),
                current_ligand_name: Some(stored.item.name.clone()),
                latest_result: Some(res.clone()),
                elapsed_ms: batch_start.elapsed().as_millis() as u64,
            });
            harvested.insert(orig_idx, res);
            continue;
        }
        let t0 = Instant::now();
        let stereo_warnings = detect_stereo_defining_explicit_h(&stored.parsed);
        if let Err(err) = validate_ligand_explicit_h_for_engine(
            spec.pipeline,
            &spec.prep,
            &stored.item.name,
            stored.parsed.explicit_h.len(),
            &stereo_warnings,
        ) {
            failed_ligands += 1;
            let res =
                failed_item_result(stored, t0.elapsed().as_millis() as u64, err.to_string(), None);
            on_progress(BatchProgressEvent {
                batch_id: batch_id.to_string(),
                status: BatchJobStatus::Running,
                total_ligands,
                completed_ligands,
                failed_ligands,
                current_ligand_id: Some(stored.item.ligand_id.clone()),
                current_ligand_name: Some(stored.item.name.clone()),
                latest_result: Some(res.clone()),
                elapsed_ms: batch_start.elapsed().as_millis() as u64,
            });
            harvested.insert(orig_idx, res);
            continue;
        }
        match prepare_ligand_coordinates(
            stored,
            bundle.complex.centroid,
            &spec.grid_box,
            spec.prep.ligand.coordinate_mode,
        ) {
            Err(err_msg) => {
                failed_ligands += 1;
                let res =
                    failed_item_result(stored, t0.elapsed().as_millis() as u64, err_msg, None);
                on_progress(BatchProgressEvent {
                    batch_id: batch_id.to_string(),
                    status: BatchJobStatus::Running,
                    total_ligands,
                    completed_ligands,
                    failed_ligands,
                    current_ligand_id: Some(stored.item.ligand_id.clone()),
                    current_ligand_name: Some(stored.item.name.clone()),
                    latest_result: Some(res.clone()),
                    elapsed_ms: batch_start.elapsed().as_millis() as u64,
                });
                harvested.insert(orig_idx, res);
            }
            Ok(placed) => {
                let explicit_orders = (!stored.parsed.bond_orders.is_empty())
                    .then_some(stored.parsed.bond_orders.as_slice());
                let lig_inputs = prepare_batch_ligand_inputs_from_snapshot_with_orders(
                    snapshot,
                    &placed.atoms_centered,
                    Some(&stored.parsed.bonds),
                    explicit_orders,
                    &placed.explicit_h_centered,
                    &spec.prep,
                );
                let mut lig_complex = bundle.complex.clone();
                lig_complex.ligand_atoms = placed.atoms_centered;
                lig_complex.summary.ligand_atom_count = lig_complex.ligand_atoms.len();
                lig_complex.summary.ligand_res = stored.item.name.clone();

                let lig_gen = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
                    mol_name: &stored.item.name,
                    atoms: &lig_complex.ligand_atoms,
                    prepped_atoms: &lig_inputs.ligand_atoms,
                    bonds: &lig_inputs.ligand_bonds,
                    explicit_orders,
                    explicit_h: &placed.explicit_h_centered,
                    allow_torsions: spec.prep.ligand.allow_torsion_sampling,
                    centroid: bundle.complex.centroid,
                    prep_config: Some(&spec.prep),
                });
                if !lig_gen.unsupported_elements.is_empty() {
                    let msg = format!(
                        "Unsupported AD4 ligand element(s): {}",
                        lig_gen.unsupported_elements.join(", ")
                    );
                    failed_ligands += 1;
                    let res =
                        failed_item_result(stored, t0.elapsed().as_millis() as u64, msg, None);
                    on_progress(BatchProgressEvent {
                        batch_id: batch_id.to_string(),
                        status: BatchJobStatus::Running,
                        total_ligands,
                        completed_ligands,
                        failed_ligands,
                        current_ligand_id: Some(stored.item.ligand_id.clone()),
                        current_ligand_name: Some(stored.item.name.clone()),
                        latest_result: Some(res.clone()),
                        elapsed_ms: batch_start.elapsed().as_millis() as u64,
                    });
                    harvested.insert(orig_idx, res);
                    continue;
                }
                let lig_pdbqt_path = temp_guard.path.join(format!("lig_{orig_idx}.pdbqt"));
                let out_pdbqt_path = temp_guard.path.join(format!("out_{orig_idx}.pdbqt"));
                fs::write(&lig_pdbqt_path, &lig_gen.pdbqt_text).map_err(|source| {
                    working_dir_io_error("Write staged batch ligand PDBQT", &lig_pdbqt_path, source)
                })?;
                work_items.push(VinaPreparedItem {
                    orig_idx,
                    stored,
                    lig_complex,
                    heavy_index_order: lig_gen.heavy_index_order,
                    out_pdbqt_path,
                });
            }
        }
    }

    on_progress(BatchProgressEvent {
        batch_id: batch_id.to_string(),
        status: BatchJobStatus::Running,
        total_ligands,
        completed_ligands,
        failed_ligands,
        current_ligand_id: work_items.first().map(|w| w.stored.item.ligand_id.clone()),
        current_ligand_name: work_items.first().map(|w| w.stored.item.name.clone()),
        latest_result: None,
        elapsed_ms: batch_start.elapsed().as_millis() as u64,
    });

    let chunk_size = choose_vina_batch_chunk_size(work_items.len(), max_workers);
    let chunks: Vec<&[VinaPreparedItem<'_>]> = if work_items.is_empty() {
        Vec::new()
    } else {
        work_items.chunks(chunk_size).collect()
    };
    let active_workers = max_workers.min(chunks.len().max(1));

    let chunk_queue_idx = AtomicUsize::new(0);
    let batch_flag_unsupported = AtomicBool::new(false);
    let timed_out = AtomicBool::new(staging_timed_out);
    let (res_tx, res_rx) = std::sync::mpsc::channel::<(usize, BatchLigandResult)>();
    let progress_cb = Mutex::new(&mut on_progress);
    let completed_counter = AtomicUsize::new(completed_ligands);
    let failed_counter = AtomicUsize::new(failed_ligands);
    let temp_root = &temp_guard.path;

    std::thread::scope(|s| {
        for _ in 0..active_workers {
            let cq = &chunk_queue_idx;
            let chunk_list = &chunks;
            let batch_unsupported = &batch_flag_unsupported;
            let to_flag = &timed_out;
            let tx = res_tx.clone();
            let cf = &cancel_flag;
            let bin_path = &bin.path;
            let pcb = &progress_cb;
            let comp_c = &completed_counter;
            let fail_c = &failed_counter;
            s.spawn(move || {
                let emit_result = |item: &VinaPreparedItem<'_>, item_result: BatchLigandResult| {
                    if let Ok(mut cb) = pcb.lock() {
                        cb(BatchProgressEvent {
                            batch_id: batch_id.to_string(),
                            status: BatchJobStatus::Running,
                            total_ligands,
                            completed_ligands: comp_c.load(Ordering::Relaxed),
                            failed_ligands: fail_c.load(Ordering::Relaxed),
                            current_ligand_id: Some(item.stored.item.ligand_id.clone()),
                            current_ligand_name: Some(item.stored.item.name.clone()),
                            latest_result: Some(item_result.clone()),
                            elapsed_ms: batch_start.elapsed().as_millis() as u64,
                        });
                    }
                    let _ = tx.send((item.orig_idx, item_result));
                };

                let run_single_item = |item: &VinaPreparedItem<'_>| -> BatchLigandResult {
                    let lig_rel = format!("lig_{}.pdbqt", item.orig_idx);
                    let out_rel = format!("out_{}.pdbqt", item.orig_idx);
                    for attempt in 0..2 {
                        let legacy_mode = batch_unsupported.load(Ordering::Relaxed);
                        if legacy_mode && scoring_sf == ScoringFunction::Vinardo {
                            fail_c.fetch_add(1, Ordering::Relaxed);
                            return failed_item_result(
                                item.stored,
                                0,
                                "Resolved AutoDock Vina binary does not support Vina v1.2+ `--batch` / `vinardo` scoring".to_string(),
                                None,
                            );
                        }
                        let item_t0 = Instant::now();
                        let mut args = vec![
                            "--receptor".to_string(),
                            "receptor.pdbqt".to_string(),
                            "--ligand".to_string(),
                            lig_rel.clone(),
                            "--config".to_string(),
                            if legacy_mode {
                                "config_legacy.txt".to_string()
                            } else {
                                "config.txt".to_string()
                            },
                            "--out".to_string(),
                            out_rel.clone(),
                        ];
                        if !legacy_mode {
                            args.push("--verbosity".to_string());
                            args.push("0".to_string());
                        }
                        let run_res = run_vina_subprocess_with_deadline(
                            bin_path,
                            &args,
                            Some(temp_root),
                            deadline,
                            timeout_secs,
                            item_t0,
                            Some(cf.as_ref()),
                            |_| {},
                        );
                        let item_ms = item_t0.elapsed().as_millis() as u64;
                        match run_res {
                            Err(CoreError::BatchCancelled(_)) => {
                                return skipped_item_result(item.stored, "Cancelled by user");
                            }
                            Err(err) => {
                                if !legacy_mode
                                    && attempt == 0
                                    && is_vina_batch_flag_unsupported(&err)
                                    && Instant::now() < deadline
                                {
                                    // Singleton chunk on a legacy Vina binary lacking `--verbosity` / `scoring =`:
                                    // switch to legacy mode and retry once.
                                    batch_unsupported.store(true, Ordering::Relaxed);
                                    continue;
                                }
                                if is_vina_timeout_error(&err) {
                                    to_flag.store(true, Ordering::Relaxed);
                                }
                                fail_c.fetch_add(1, Ordering::Relaxed);
                                return failed_item_result(
                                    item.stored,
                                    item_ms,
                                    err.to_string(),
                                    None,
                                );
                            }
                            Ok(()) => {
                                return match try_parse_vina_batch_item_output(
                                    item,
                                    &item.out_pdbqt_path,
                                    item_ms,
                                    bundle.complex.centroid,
                                    snapshot,
                                    metals,
                                    spec,
                                    scoring_arg,
                                ) {
                                    Ok(res) => {
                                        comp_c.fetch_add(1, Ordering::Relaxed);
                                        res
                                    }
                                    Err(err) => {
                                        fail_c.fetch_add(1, Ordering::Relaxed);
                                        failed_item_result(
                                            item.stored,
                                            item_ms,
                                            err.to_string(),
                                            None,
                                        )
                                    }
                                };
                            }
                        }
                    }
                    fail_c.fetch_add(1, Ordering::Relaxed);
                    failed_item_result(
                        item.stored,
                        0,
                        "AutoDock Vina single-ligand fallback exhausted retries".to_string(),
                        None,
                    )
                };

                loop {
                    let cidx = cq.fetch_add(1, Ordering::Relaxed);
                    if cidx >= chunk_list.len() {
                        break;
                    }
                    let chunk = chunk_list[cidx];
                    if cf.load(Ordering::Relaxed) || Instant::now() >= deadline {
                        let cancelled = cf.load(Ordering::Relaxed);
                        if !cancelled {
                            to_flag.store(true, Ordering::Relaxed);
                        }
                        let reason = if cancelled {
                            "Cancelled by user"
                        } else {
                            "Batch timeout reached"
                        };
                        for item in chunk {
                            emit_result(item, skipped_item_result(item.stored, reason));
                        }
                        continue;
                    }

                    let use_native_batch =
                        chunk.len() >= 2 && !batch_unsupported.load(Ordering::Relaxed);
                    if use_native_batch {
                        let chunk_rel = format!("chunk_{cidx}");
                        let chunk_out_dir = temp_root.join(&chunk_rel);
                        if fs::create_dir_all(&chunk_out_dir).is_ok() {
                            let chunk_t0 = Instant::now();
                            // Short relative filenames + current_dir(temp_root) keep total argv
                            // well under 1 KiB even for 32-ligand chunks on Windows.
                            let mut args = Vec::with_capacity(chunk.len() + 9);
                            args.push("--receptor".to_string());
                            args.push("receptor.pdbqt".to_string());
                            args.push("--batch".to_string());
                            for item in chunk {
                                args.push(format!("lig_{}.pdbqt", item.orig_idx));
                            }
                            args.push("--dir".to_string());
                            args.push(chunk_rel);
                            args.push("--config".to_string());
                            args.push("config.txt".to_string());
                            args.push("--verbosity".to_string());
                            args.push("0".to_string());

                            let batch_res = run_vina_subprocess_with_deadline(
                                bin_path,
                                &args,
                                Some(temp_root),
                                deadline,
                                timeout_secs,
                                chunk_t0,
                                Some(cf.as_ref()),
                                |_| {},
                            );
                            let chunk_ms = chunk_t0.elapsed().as_millis() as u64;

                            let expected_paths: Vec<PathBuf> = chunk
                                .iter()
                                .map(|item| {
                                    chunk_out_dir.join(format!("lig_{}_out.pdbqt", item.orig_idx))
                                })
                                .collect();

                            let chunk_cancelled =
                                matches!(batch_res, Err(CoreError::BatchCancelled(_)));
                            let chunk_timed_out = batch_res
                                .as_ref()
                                .err()
                                .is_some_and(is_vina_timeout_error);
                            if chunk_timed_out {
                                to_flag.store(true, Ordering::Relaxed);
                            }

                            // On mid-chunk cancellation or timeout, Vina writes chunk ligands
                            // strictly in input order: an item `pos` is guaranteed closed/flushed
                            // ONLY when `pos + 1` has already created its output file AND `pos`
                            // passes strict `ENDMDL` validation. Never commit the potentially
                            // mid-write final file as Completed!
                            if chunk_cancelled || chunk_timed_out {
                                let skip_reason = if chunk_cancelled {
                                    "Cancelled by user"
                                } else {
                                    "Batch timeout reached"
                                };
                                let approx_ms = (chunk_ms / (chunk.len().max(1) as u64)).max(1);
                                for (pos, (item, out_p)) in
                                    chunk.iter().zip(expected_paths.iter()).enumerate()
                                {
                                    let proved_closed = expected_paths[pos + 1..]
                                        .iter()
                                        .any(|later| later.exists());
                                    let item_result = if proved_closed {
                                        match try_parse_vina_batch_item_output(
                                            item,
                                            out_p,
                                            approx_ms,
                                            bundle.complex.centroid,
                                            snapshot,
                                            metals,
                                            spec,
                                            scoring_arg,
                                        ) {
                                            Ok(res) => {
                                                comp_c.fetch_add(1, Ordering::Relaxed);
                                                res
                                            }
                                            Err(_) => {
                                                skipped_item_result(item.stored, skip_reason)
                                            }
                                        }
                                    } else {
                                        skipped_item_result(item.stored, skip_reason)
                                    };
                                    emit_result(item, item_result);
                                }
                                continue;
                            }

                            let produced_count = expected_paths
                                .iter()
                                .filter(|p| {
                                    p.is_file()
                                        && fs::metadata(p).is_ok_and(|meta| meta.len() > 0)
                                })
                                .count();

                            if let Err(ref err) = batch_res {
                                if produced_count == 0 && is_vina_batch_flag_unsupported(err) {
                                    batch_unsupported.store(true, Ordering::Relaxed);
                                }
                            }

                            let approx_item_ms =
                                (chunk_ms / (produced_count.max(1) as u64)).max(1);
                            for (pos, (item, out_p)) in
                                chunk.iter().zip(expected_paths.iter()).enumerate()
                            {
                                // If the batch subprocess exited abnormally, only trust an item
                                // directly if any later expected output exists (proving Vina moved
                                // past this ligand and closed its file, even if an intervening
                                // ligand failed parsing and emitted no file).
                                let trust_batch_file = batch_res.is_ok()
                                    || expected_paths[pos + 1..].iter().any(|later| later.exists());
                                let parsed_from_batch = if trust_batch_file
                                    && out_p.is_file()
                                    && fs::metadata(out_p).is_ok_and(|meta| meta.len() > 0)
                                {
                                    try_parse_vina_batch_item_output(
                                        item,
                                        out_p,
                                        approx_item_ms,
                                        bundle.complex.centroid,
                                        snapshot,
                                        metals,
                                        spec,
                                        scoring_arg,
                                    )
                                    .ok()
                                } else {
                                    None
                                };

                                let item_result = if let Some(res) = parsed_from_batch {
                                    comp_c.fetch_add(1, Ordering::Relaxed);
                                    res
                                } else if cf.load(Ordering::Relaxed) || Instant::now() >= deadline {
                                    let cancelled = cf.load(Ordering::Relaxed);
                                    if !cancelled {
                                        to_flag.store(true, Ordering::Relaxed);
                                    }
                                    skipped_item_result(
                                        item.stored,
                                        if cancelled {
                                            "Cancelled by user"
                                        } else {
                                            "Batch timeout reached"
                                        },
                                    )
                                } else {
                                    // Fault-isolated single-ligand retry for any missing,
                                    // truncated, malformed, or zero-pose batch output.
                                    run_single_item(item)
                                };
                                emit_result(item, item_result);
                            }
                            continue;
                        }
                    }

                    for item in chunk {
                        if cf.load(Ordering::Relaxed) || Instant::now() >= deadline {
                            let cancelled = cf.load(Ordering::Relaxed);
                            if !cancelled {
                                to_flag.store(true, Ordering::Relaxed);
                            }
                            emit_result(
                                item,
                                skipped_item_result(
                                    item.stored,
                                    if cancelled {
                                        "Cancelled by user"
                                    } else {
                                        "Batch timeout reached"
                                    },
                                ),
                            );
                            continue;
                        }
                        let item_result = run_single_item(item);
                        emit_result(item, item_result);
                    }
                }
            });
        }
        drop(res_tx);
    });

    for (orig_idx, res) in res_rx {
        harvested.insert(orig_idx, res);
    }

    completed_ligands = completed_counter.load(Ordering::Relaxed);
    failed_ligands = failed_counter.load(Ordering::Relaxed);
    let was_cancelled = cancel_flag.load(Ordering::Relaxed);
    let hit_timeout = timed_out.load(Ordering::Relaxed);

    let results = finalize_batch_results(harvested);
    let job_status = if was_cancelled {
        BatchJobStatus::Cancelled
    } else if completed_ligands == 0 && (failed_ligands > 0 || hit_timeout) {
        BatchJobStatus::Failed
    } else {
        BatchJobStatus::Completed
    };

    let report = BatchDockingReport {
        batch_id: batch_id.to_string(),
        complex_id: bundle.complex.summary.id.clone(),
        status: job_status,
        engine_mode: format!("vina:{scoring_arg}"),
        pipeline: ApexPipeline::AutoDockVina,
        binary_path: clean_display_path(&bin.path),
        binary_version: bin.version,
        profile: spec.profile,
        scoring_function: scoring_sf,
        grid_box: spec.grid_box.clone(),
        prep: spec.prep.clone(),
        ligand_centroid: [
            bundle.complex.centroid[0] as f32,
            bundle.complex.centroid[1] as f32,
            bundle.complex.centroid[2] as f32,
        ],
        seed: spec.seed,
        total_ligands,
        completed_ligands,
        failed_ligands,
        elapsed_ms: batch_start.elapsed().as_millis() as u64,
        results,
        ..Default::default()
    };

    core.store_batch_report_for_session(session, report.clone())?;
    on_progress(BatchProgressEvent {
        batch_id: batch_id.to_string(),
        status: job_status,
        total_ligands,
        completed_ligands,
        failed_ligands,
        current_ligand_id: None,
        current_ligand_name: None,
        latest_result: None,
        elapsed_ms: report.elapsed_ms,
    });

    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apex::prep::prepare_docking_inputs_from_parts;
    use crate::formats::parse_ligands_text;
    use kite_proto::{LigandFormat, PrepConfig};

    fn workspace_fixtures() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
    }

    fn validate_pdbqt_branch_nesting(pdbqt: &str) -> (usize, usize) {
        let mut stack: Vec<(usize, usize)> = Vec::new();
        let mut serials_defined: BTreeSet<usize> = BTreeSet::new();
        let mut expected_child_serial: Option<usize> = None;
        let mut branches = 0usize;
        let mut atom_lines = 0usize;
        let mut in_root = false;
        let mut saw_torsdof = false;

        for line in pdbqt.lines() {
            let trimmed = line.trim();
            if trimmed == "ROOT" {
                assert!(!in_root, "duplicate ROOT");
                in_root = true;
            } else if trimmed == "ENDROOT" {
                assert!(in_root, "ENDROOT without ROOT");
                in_root = false;
            } else if let Some(rest) = trimmed.strip_prefix("BRANCH ") {
                let nums: Vec<usize> = rest
                    .split_whitespace()
                    .filter_map(|s| s.parse::<usize>().ok())
                    .collect();
                assert_eq!(nums.len(), 2, "invalid BRANCH line: {trimmed}");
                let (p, c) = (nums[0], nums[1]);
                assert!(
                    serials_defined.contains(&p),
                    "BRANCH parent serial {p} not defined before {trimmed}"
                );
                assert!(p < c, "expected parent {p} < child {c}");
                assert!(
                    expected_child_serial.is_none(),
                    "previous BRANCH missing child atom before nested BRANCH"
                );
                expected_child_serial = Some(c);
                stack.push((p, c));
                branches += 1;
            } else if let Some(rest) = trimmed.strip_prefix("ENDBRANCH ") {
                let nums: Vec<usize> = rest
                    .split_whitespace()
                    .filter_map(|s| s.parse::<usize>().ok())
                    .collect();
                assert_eq!(nums.len(), 2);
                let top = stack.pop().expect("unmatched ENDBRANCH");
                assert_eq!(top, (nums[0], nums[1]), "ENDBRANCH nesting mismatch");
            } else if trimmed.starts_with("TORSDOF ") {
                assert!(stack.is_empty(), "unclosed BRANCH before TORSDOF");
                saw_torsdof = true;
            } else if trimmed.starts_with("ATOM") || trimmed.starts_with("HETATM") {
                let serial: usize = line[6..11].trim().parse().expect("valid atom serial");
                if let Some(exp_c) = expected_child_serial.take() {
                    assert_eq!(
                        serial, exp_c,
                        "first atom inside BRANCH must match child serial {exp_c}"
                    );
                }
                assert!(serials_defined.insert(serial), "duplicate serial {serial}");
                atom_lines += 1;
            }
        }
        assert!(saw_torsdof, "missing TORSDOF");
        assert!(stack.is_empty(), "unclosed BRANCH at EOF");
        (branches, atom_lines)
    }

    #[test]
    fn receptor_pdbqt_on_2hyy_has_valid_ad4_types_and_polar_hydrogens() {
        let core = StudioCore::new(workspace_fixtures());
        let bundle = core.load_receptor_bundle("2HYY").expect("2HYY loads");
        let gbox = core.auto_grid_box("2HYY", 4.0).expect("auto box");
        let prepped = prepare_docking_inputs_from_parts(
            &bundle.complex,
            &bundle.aux,
            None,
            None,
            None,
            &gbox,
            &PrepConfig::default(),
        )
        .expect("prep inputs");

        let guard = TempDirGuard::create("kite_vina_rec_test").expect("tmp dir");
        let rec_path = guard.path.join("receptor.pdbqt");
        write_vina_receptor_pdbqt(&rec_path, &prepped, bundle.complex.centroid)
            .expect("write receptor pdbqt");
        let txt = fs::read_to_string(&rec_path).expect("read receptor pdbqt");

        let mut hd_count = 0usize;
        let mut arom_c_count = 0usize;
        let mut valid_atoms = 0usize;
        for line in txt.lines() {
            if line.starts_with("ATOM") || line.starts_with("HETATM") {
                valid_atoms += 1;
                let ad = line[76..].trim();
                assert!(
                    matches!(ad, "A" | "C" | "N" | "NA" | "OA" | "SA" | "S" | "HD"),
                    "unexpected receptor AD4 type {ad:?} in line: {line}"
                );
                if ad == "HD" {
                    hd_count += 1;
                }
                if ad == "A" {
                    arom_c_count += 1;
                }
            }
        }
        assert!(valid_atoms > bundle.complex.protein_atoms.len());
        assert!(hd_count > 100, "expected backbone + sidechain polar HD atoms");
        assert!(arom_c_count > 50, "expected aromatic carbons typed as A");
    }

    #[test]
    fn ligand_pdbqt_on_2hyy_4dfr_3htb_and_mini_library_validates_tree_and_bijection() {
        let core = StudioCore::new(workspace_fixtures());
        for cid in ["2HYY", "4DFR", "3HTB"] {
            let bundle = core.load_receptor_bundle(cid).expect("complex loads");
            let gbox = core.auto_grid_box(cid, 4.0).expect("auto box");
            let prepped = prepare_docking_inputs_from_parts(
                &bundle.complex,
                &bundle.aux,
                None,
                None,
                None,
                &gbox,
                &PrepConfig::default(),
            )
            .expect("prep");

            let gen = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
                mol_name: &bundle.complex.summary.ligand_res,
                atoms: &bundle.complex.ligand_atoms,
                prepped_atoms: &prepped.ligand_atoms,
                bonds: &prepped.ligand_bonds,
                explicit_orders: None,
                explicit_h: &bundle.aux.explicit_ligand_h,
                allow_torsions: true,
                centroid: bundle.complex.centroid,
                prep_config: None,
            });
            let (branches, atom_lines) = validate_pdbqt_branch_nesting(&gen.pdbqt_text);
            assert_eq!(branches, gen.active_torsions);
            assert!(atom_lines >= bundle.complex.ligand_atoms.len());
            if cid == "2HYY" {
                assert!(gen.active_torsions >= 6, "imatinib has rotatable bonds");
                assert!(
                    gen.pdbqt_text
                        .lines()
                        .any(|l| (l.starts_with("HETATM") || l.starts_with("ATOM"))
                            && l.get(76..).map(str::trim) == Some("A")),
                    "expected aromatic A carbons"
                );
            }
            if cid == "4DFR" {
                assert!(gen.active_torsions >= 7, "methotrexate has rotatable bonds");
            }
            // Verify bijection on heavy atom indices 0..n_heavy
            let mut sorted = gen.heavy_index_order.clone();
            sorted.sort_unstable();
            let expected: Vec<usize> = (0..bundle.complex.ligand_atoms.len()).collect();
            assert_eq!(sorted, expected);

            // Rigid mode check -> TORSDOF 0
            let rigid = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
                mol_name: &bundle.complex.summary.ligand_res,
                atoms: &bundle.complex.ligand_atoms,
                prepped_atoms: &prepped.ligand_atoms,
                bonds: &prepped.ligand_bonds,
                explicit_orders: None,
                explicit_h: &bundle.aux.explicit_ligand_h,
                allow_torsions: false,
                centroid: bundle.complex.centroid,
                prep_config: None,
            });
            assert_eq!(rigid.active_torsions, 0);
            assert!(rigid.pdbqt_text.contains("TORSDOF 0"));
        }

        // Also check mini_library.sdf Cl/Br/F TitleCase formatting
        let sdf_txt = fs::read_to_string(workspace_fixtures().join("samples").join("mini_library.sdf"))
            .expect("mini_library.sdf");
        let (ligs, skipped) = parse_ligands_text("mini_library.sdf", &sdf_txt, LigandFormat::Sdf)
            .expect("parse mini_library");
        assert!(!ligs.is_empty(), "expected parsed ligands from mini_library.sdf");
        assert_eq!(skipped.len(), 1, "expected only Corrupted_Entry skipped: {skipped:?}");
        for lig in &ligs {
            let gen = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
                mol_name: &lig.name,
                atoms: &lig.atoms,
                prepped_atoms: &[],
                bonds: &lig.bonds,
                explicit_orders: Some(&lig.bond_orders),
                explicit_h: &lig.explicit_h,
                allow_torsions: true,
                centroid: [0.0, 0.0, 0.0],
                prep_config: None,
            });
            let (branches, _) = validate_pdbqt_branch_nesting(&gen.pdbqt_text);
            assert_eq!(branches, gen.active_torsions);
            assert!(!gen.pdbqt_text.contains(" CL"), "must use Cl, not CL");
            assert!(!gen.pdbqt_text.contains(" BR"), "must use Br, not BR");
        }
    }

    #[test]
    fn parse_vina_output_pdbqt_unpermutes_reordered_heavy_atoms() {
        // Suppose original heavy indices were [0, 1, 2], emitted in PDBQT as [2, 0, 1] plus an HD.
        let fake_out = "\
MODEL 1
REMARK VINA RESULT:    -8.912      0.000      0.000
ROOT
HETATM    1  C3  LIG     1      12.000  20.000  30.000  1.00  0.00    +0.000 C
HETATM    2  HD  LIG     1      12.900  20.000  30.000  1.00  0.00    +0.200 HD
ENDROOT
BRANCH 1 3
HETATM    3  C1  LIG     1      10.000  20.000  30.000  1.00  0.00    +0.000 C
HETATM    4  O2  LIG     1      11.000  21.000  30.000  1.00  0.00    -0.300 OA
ENDBRANCH 1 3
TORSDOF 1
ENDMDL
";
        let order = [2usize, 0usize, 1usize];
        let poses = parse_vina_output_pdbqt(fake_out, 3, Some(&order), [10.0, 20.0, 30.0])
            .expect("parse poses");
        assert_eq!(poses.len(), 1);
        assert!((poses[0].affinity_kcal - (-8.912)).abs() < 1e-3);
        // Atom 0 (x=10-10=0), Atom 1 (x=11-10=1, y=21-20=1), Atom 2 (x=12-10=2)
        assert!((poses[0].coords_centered[0] - 0.0).abs() < 1e-4);
        assert!((poses[0].coords_centered[3] - 1.0).abs() < 1e-4);
        assert!((poses[0].coords_centered[4] - 1.0).abs() < 1e-4);
        assert!((poses[0].coords_centered[6] - 2.0).abs() < 1e-4);
    }

    #[test]
    fn parse_vina_output_pdbqt_rejects_missing_affinity_and_tags_zero_poses() {
        let missing_score = "\
MODEL 1
ROOT
HETATM    1  C1  LIG     1      10.000  20.000  30.000  1.00  0.00    +0.000 C
ENDROOT
ENDMDL
";
        let err = parse_vina_output_pdbqt(missing_score, 1, None, [10.0, 20.0, 30.0])
            .expect_err("MODEL missing REMARK VINA RESULT must never fabricate 0.0 kcal/mol");
        assert!(err.to_string().contains("missing a valid finite REMARK VINA RESULT"));

        let zero_err = parse_vina_output_pdbqt("", 1, None, [0.0, 0.0, 0.0])
            .expect_err("empty output must return tagged zero-pose error");
        match zero_err {
            CoreError::ExternalBinaryFailed { detail, .. } => {
                assert_eq!(detail.as_deref(), Some(VINA_ZERO_POSES_DETAIL));
            }
            other => panic!("expected ExternalBinaryFailed(VINA_ZERO_POSES), got {other:?}"),
        }

        // Malformed positional affinity token MUST NOT shift RMSD (0.000) into affinity!
        let bad_tok = "\
MODEL 1
REMARK VINA RESULT:   BAD    0.000    0.000
ROOT
HETATM    1  C1  LIG     1      10.000  20.000  30.000  1.00  0.00    +0.000 C
ENDROOT
ENDMDL
";
        let bad_err = parse_vina_output_pdbqt(bad_tok, 1, None, [10.0, 20.0, 30.0])
            .expect_err("malformed affinity token must be rejected, never shifted to RMSD");
        assert!(bad_err.to_string().contains("malformed REMARK VINA RESULT"));

        // External score-only PDBQT coordinate import preserves coordinates with affinity_kcal: None
        let unscored = parse_pdbqt_poses_allow_unscored(missing_score, 1, None, [10.0, 20.0, 30.0])
            .expect("unscored PDBQT coordinate import must preserve coordinates");
        assert_eq!(unscored.len(), 1);
        assert_eq!(unscored[0].affinity_kcal, None);
        assert_eq!(unscored[0].coords_centered.len(), 3);
    }

    fn make_atom(idx: usize, name: &str, elem: &str, xyz: [f32; 3]) -> ParsedAtom {
        ParsedAtom {
            id: crate::CanonicalAtomId {
                model: 0,
                chain: "A".to_string(),
                res_seq: 1,
                ins_code: ' ',
                res_name: "LIG".to_string(),
                atom_name: name.to_string(),
                alt_loc: ' ',
            },
            serial: (idx + 1) as i32,
            x: xyz[0],
            y: xyz[1],
            z: xyz[2],
            elem: elem.to_string(),
            is_hetatm: true,
            b_factor: Some(20.0),
        }
    }

    #[test]
    fn beta3_conjugated_exocyclic_cc_rigid_while_biphenyl_and_enone_single_stay_rotatable() {
        // 1. Elongated push-pull conjugated C=C (1.496 A, 1U4D DBQ pattern):
        // Two non-aromatic degree-3 trigonal planar carbons (360 deg, 2 deg twist), each in a
        // conjugated environment (C8 bonded to C3=C4; C9 bonded to N4 and C10=O2) -> MUST be
        // perceived as order 2 and NON-rotatable!
        let dbq_atoms = vec![
            make_atom(0, "C8", "C", [0.000, 0.000, 0.000]),
            make_atom(1, "C9", "C", [1.496, 0.000, 0.000]),
            make_atom(2, "C7", "C", [-0.750, 1.300, 0.000]),
            make_atom(3, "C3", "C", [-0.750, -1.300, 0.000]),
            make_atom(4, "N4", "N", [2.246, 1.290, 0.040]),
            make_atom(5, "C10", "C", [2.246, -1.290, -0.040]),
            // Carbonyl oxygen on C10 (1.248 A) saturates C10 so C9-C10 stays single
            make_atom(6, "O2", "O", [3.494, -1.290, -0.040]),
            // Conjugated double-bond partner C4 on C3 (1.358 A) matching 1U4D pyrrole C3=C4
            make_atom(7, "C4", "C", [-2.108, -1.300, 0.000]),
        ];
        let dbq_bonds = vec![(0, 1), (0, 2), (0, 3), (1, 4), (1, 5), (5, 6), (3, 7)];
        let dbq_graph = crate::chem_graph::build_chem_graph_with_inputs(
            &dbq_atoms,
            Some(&dbq_bonds),
            None,
            &[],
        );
        let dbq_bo = crate::chem_graph::bond_order_map_from_graph(&dbq_graph);
        assert_eq!(
            dbq_bo.get(&(0, 1)).copied(),
            Some(2),
            "Coplanar valence-deficit sp2-sp2 C=C at 1.496 A must be perceived as double bond"
        );
        assert_eq!(
            dbq_bo.get(&(1, 5)).copied(),
            Some(1),
            "Adjacent C9-C10(=O) bond must remain single (C10 saturated by C10=O2)"
        );
        let dbq_sdf_orders =
            crate::apex::writers::infer_kekule_bond_orders_from_3d(&dbq_atoms, &dbq_bonds);
        assert_eq!(
            dbq_sdf_orders[0], 2,
            "3D SDF Kekule writer must keep elongated conjugated C=C as order 2"
        );
        let dbq_pdbqt = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
            mol_name: "DBQ",
            atoms: &dbq_atoms,
            prepped_atoms: &[],
            bonds: &dbq_bonds,
            explicit_orders: None,
            explicit_h: &[],
            allow_torsions: true,
            centroid: [0.0, 0.0, 0.0],
            prep_config: None,
        });
        assert_eq!(
            dbq_pdbqt.active_torsions, 2,
            "Only C8-C3(=C4) and C9-C10(=O) single bridges may rotate; C8=C9 itself must stay rigid (TORSDOF 2, not 3): {}",
            dbq_pdbqt.pdbqt_text
        );
        assert!(
            !dbq_pdbqt.pdbqt_text.contains("BRANCH 1 2"),
            "C8=C9 must not be a torsion branch"
        );

        // Benzene 3D Kekule inference must produce alternating [2,1,2,1,2,1] (3 double + 3 single),
        // never over-promoting all 6 edges to double!
        let r_benz = 1.395_f32;
        let benz_atoms: Vec<ParsedAtom> = (0..6)
            .map(|k| {
                let ang = (k as f32) * std::f32::consts::FRAC_PI_3;
                make_atom(
                    k,
                    &format!("C{}", k + 1),
                    "C",
                    [r_benz * ang.cos(), r_benz * ang.sin(), 0.0],
                )
            })
            .collect();
        let benz_bonds = vec![(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0)];
        let benz_orders =
            crate::apex::writers::infer_kekule_bond_orders_from_3d(&benz_atoms, &benz_bonds);
        assert_eq!(
            benz_orders.iter().filter(|&&o| o == 2).count(),
            3,
            "Benzene must Kekulize to exactly 3 double bonds: {benz_orders:?}"
        );
        assert_eq!(
            benz_orders.iter().filter(|&&o| o == 1).count(),
            3,
            "Benzene must Kekulize to exactly 3 single bonds: {benz_orders:?}"
        );

        // 2. Control: strictly coplanar biphenyl (Ar-Ar = 1.48 A, 0 deg twist, both degree-3 planar)
        // MUST remain single bond & rotatable (`active_torsions == 1`)!
        let r = 1.395_f32;
        let mut biph_atoms = Vec::new();
        for k in 0..6 {
            let ang = (k as f32) * std::f32::consts::FRAC_PI_3;
            biph_atoms.push(make_atom(
                k,
                &format!("A{}", k + 1),
                "C",
                [r * ang.cos(), r * ang.sin(), 0.0],
            ));
        }
        // Second phenyl ring attached at A1 (x=+r, y=0) across 1.48 A bond -> center at x = 2r + 1.48
        let cx2 = 2.0 * r + 1.48;
        for k in 0..6 {
            let ang = std::f32::consts::PI + (k as f32) * std::f32::consts::FRAC_PI_3;
            biph_atoms.push(make_atom(
                6 + k,
                &format!("B{}", k + 1),
                "C",
                [cx2 + r * ang.cos(), r * ang.sin(), 0.0],
            ));
        }
        let biph_bonds = vec![
            (0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0),
            (6, 7), (7, 8), (8, 9), (9, 10), (10, 11), (11, 6),
            (0, 6), // biaryl C-C single bond (1.48 A, 0 deg twist)
        ];
        let biph_graph = crate::chem_graph::build_chem_graph_with_inputs(
            &biph_atoms,
            Some(&biph_bonds),
            None,
            &[],
        );
        assert!(biph_graph.is_aromatic[0] && biph_graph.is_aromatic[6]);
        let biph_bo = crate::chem_graph::bond_order_map_from_graph(&biph_graph);
        assert_eq!(
            biph_bo.get(&(0, 6)).copied(),
            Some(1),
            "Coplanar biphenyl Ar-Ar bond must remain single"
        );
        let biph_pdbqt = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
            mol_name: "BIP",
            atoms: &biph_atoms,
            prepped_atoms: &[],
            bonds: &biph_bonds,
            explicit_orders: None,
            explicit_h: &[],
            allow_torsions: true,
            centroid: [0.0, 0.0, 0.0],
            prep_config: None,
        });
        assert_eq!(
            biph_pdbqt.active_torsions, 1,
            "Coplanar biphenyl biaryl bond must remain rotatable"
        );

        // 3. Control: tetrahedral sp3 CH-CH bridge (1.52 A, angle sum ~328.5 deg) must remain single
        let sp3_atoms = vec![
            make_atom(0, "C1", "C", [0.000, 0.000, 0.000]),
            make_atom(1, "C2", "C", [1.520, 0.000, 0.000]),
            make_atom(2, "C3", "C", [-0.510, 1.240, 0.720]),
            make_atom(3, "C4", "C", [-0.510, -1.240, 0.720]),
            make_atom(4, "C5", "C", [2.030, 1.240, -0.720]),
            make_atom(5, "C6", "C", [2.030, -1.240, -0.720]),
        ];
        let sp3_bonds = vec![(0, 1), (0, 2), (0, 3), (1, 4), (1, 5)];
        let sp3_graph = crate::chem_graph::build_chem_graph_with_inputs(
            &sp3_atoms,
            Some(&sp3_bonds),
            None,
            &[],
        );
        let sp3_bo = crate::chem_graph::bond_order_map_from_graph(&sp3_graph);
        assert_eq!(
            sp3_bo.get(&(0, 1)).copied(),
            Some(1),
            "Tetrahedral sp3 CH-CH single bond must never be promoted to double"
        );
    }

    #[test]
    fn beta3_choose_vina_batch_chunk_size_scales_cleanly() {
        assert_eq!(choose_vina_batch_chunk_size(1, 4), 1);
        assert_eq!(choose_vina_batch_chunk_size(4, 4), 1);
        assert_eq!(choose_vina_batch_chunk_size(5, 4), 2);
        assert_eq!(choose_vina_batch_chunk_size(16, 4), 4);
        assert_eq!(choose_vina_batch_chunk_size(100, 4), 16);
        assert_eq!(choose_vina_batch_chunk_size(1000, 4), 32);
        assert_eq!(choose_vina_batch_chunk_size(6, 1), 6);
        assert_eq!(choose_vina_batch_chunk_size(64, 1), 16);
    }

    #[test]
    fn beta3_vina_batch_native_map_reuse_matches_single_ligand_scores() {
        let bundled_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("apps")
            .join("shell-tauri")
            .join("src-tauri")
            .join("resources")
            .join("bin");
        let Ok(vina_bin) = resolve_vina_binary(None, Some(&bundled_dir)) else {
            // Skip cleanly on environments without a local Vina binary
            return;
        };

        let core = StudioCore::new(workspace_fixtures()).with_bundled_bin_dir(bundled_dir);
        let sdf_txt = fs::read_to_string(
            workspace_fixtures().join("samples").join("mini_library.sdf"),
        )
        .expect("read mini_library.sdf");
        let uploaded_a = core
            .register_ligands(kite_proto::UploadLigandsRequest {
                filename: "mini_library_a.sdf".to_string(),
                format: Some(LigandFormat::Sdf),
                content: sdf_txt.clone(),
            })
            .expect("register mini_library_a");
        let uploaded_b = core
            .register_ligands(kite_proto::UploadLigandsRequest {
                filename: "mini_library_b.sdf".to_string(),
                format: Some(LigandFormat::Sdf),
                content: sdf_txt,
            })
            .expect("register mini_library_b");
        let lig_ids: Vec<String> = uploaded_a
            .added
            .iter()
            .chain(uploaded_b.added.iter())
            .map(|l| l.ligand_id.clone())
            .collect();
        assert!(lig_ids.len() >= 4, "need >= 4 ligands for batch chunk test, got {}", lig_ids.len());

        let gbox = core.auto_grid_box("3HTB", 4.0).expect("auto_grid_box 3HTB");
        let mut prep = PrepConfig::default();
        prep.ligand.coordinate_mode = kite_proto::LigandCoordinateMode::CenterInGridBox;

        // Run batch with parallel_jobs=Some(1) so ALL ligands execute in a single Vina `--batch` chunk!
        let mut progress_items = 0usize;
        let batch_report = core
            .run_batch_docking(
                BatchDockingSpec {
                    complex_id: "3HTB".to_string(),
                    ligand_ids: lig_ids.clone(),
                    grid_box: gbox.clone(),
                    pipeline: ApexPipeline::AutoDockVina,
                    num_modes: 3,
                    exhaustiveness: 2,
                    seed: 42,
                    parallel_jobs: Some(1),
                    prep: prep.clone(),
                    runtime: kite_proto::RuntimeConfig {
                        threads: 1,
                        ..Default::default()
                    },
                    execution: kite_proto::ExecutionConfig {
                        vina_bin_path: Some(vina_bin.path.display().to_string()),
                        ..Default::default()
                    },
                    ..Default::default()
                },
                |ev| {
                    if ev.latest_result.is_some() {
                        progress_items += 1;
                    }
                },
            )
            .expect("batch docking with Vina --batch map reuse");

        assert_eq!(batch_report.status, BatchJobStatus::Completed);
        assert_eq!(batch_report.completed_ligands, lig_ids.len());
        assert_eq!(progress_items, lig_ids.len(), "must emit exactly one progress item per ligand");

        // Compare top-2 ligands against single-ligand `--receptor --ligand` docking with identical seed & config!
        for target_id in lig_ids.iter().take(2) {
            let batch_row = batch_report
                .results
                .iter()
                .find(|r| &r.ligand_id == target_id)
                .expect("ligand in batch report");
            let single_res = core
                .run_docking_job(DockingJobSpec {
                    complex_id: "3HTB".to_string(),
                    ligand_id: Some(target_id.clone()),
                    grid_box: gbox.clone(),
                    pipeline: ApexPipeline::AutoDockVina,
                    num_modes: 3,
                    exhaustiveness: 2,
                    seed: 42,
                    prep: prep.clone(),
                    runtime: kite_proto::RuntimeConfig {
                        threads: 1,
                        ..Default::default()
                    },
                    execution: kite_proto::ExecutionConfig {
                        vina_bin_path: Some(vina_bin.path.display().to_string()),
                        ..Default::default()
                    },
                    ..Default::default()
                })
                .expect("single docking");
            let single_aff = single_res.poses[0].affinity_kcal;
            let batch_aff = batch_row.best_affinity_kcal.expect("batch best affinity");
            assert!(
                (single_aff - batch_aff).abs() < 1e-3,
                "Bit-identical Vina --batch parity failed for {target_id}: single={single_aff:.4}, batch={batch_aff:.4}"
            );
        }
    }
}
