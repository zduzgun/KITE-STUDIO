// SPDX-License-Identifier: Apache-2.0
//! AutoDock-GPU (OpenCL / CUDA Lamarckian Genetic Algorithm) execution driver:
//! pure-Rust PDBQT preparation (shared with [`super::vina`]), automated AutoGrid4 `.gpf`
//! generation & map building, `--devnum` OpenCL/CUDA device selection, `.dlg` pose & energy
//! decomposition parser, and single + batch/multi-protein virtual screening support.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use kite_proto::{
    ApexCitation, ApexPipeline, ApexRunArtifacts, BatchDockingReport, BatchItemStatus,
    BatchJobStatus, BatchLigandResult, BatchProgressEvent, DockingJobResult, DockingJobSpec,
    DockingPoseRow, DockingProgressEvent, EngineExecutionMode, EngineId, GridBox, InputPrepAudit,
    InteractionKind, ScoreBreakdown, ScoringFunction,
};

use super::batch::{
    failed_item_result, finalize_batch_results, prepare_ligand_coordinates, skipped_item_result,
    validate_ligand_explicit_h_for_engine,
};
use super::external::{clean_display_path, working_dir_io_error, TempDirGuard};
use super::prep::{prepare_batch_ligand_inputs_from_snapshot_with_orders, PreppedDockingInputs};
use super::vina::{
    build_vina_ligand_pdbqt, build_vina_multi_pose_sdf, build_vina_top1_complex_pdb,
    write_vina_receptor_pdbqt, VinaBatchRunInput, VinaLigandPdbqtInput,
};
use crate::engine_manager::wsl_bridge::{build_wsl_exec_args, win_to_wsl_path};
use crate::engine_manager::ResolvedManagedEngine;
use crate::formats::detect_stereo_defining_explicit_h;
use crate::sha256::sha256_hex;
use crate::{analyze_interactions_on_parsed, fnv1a32, CoreError, ParsedComplex, StudioCore};

/// Standard AutoGrid4 grid point spacing in Angstroms.
pub const DEFAULT_AUTOGRID_SPACING_ANGSTROM: f32 = 0.375;

/// Parsed docked pose and decomposed AutoDock4 energy terms from an AutoDock-GPU `.dlg` file.
#[derive(Debug, Clone, PartialEq)]
pub struct ParsedAutoDockPose {
    pub run_number: u32,
    pub affinity_kcal: f32,
    pub vdw_hbond_desolv_kcal: f32,
    pub electrostatic_kcal: f32,
    pub torsional_kcal: f32,
    pub rmsd_lb: f32,
    pub rmsd_ub: f32,
    pub coords_centered: Vec<f32>,
}

fn is_pdbqt_hydrogen_atom_type(ad_type: &str, line: &str) -> bool {
    if ad_type.eq_ignore_ascii_case("H") || ad_type.eq_ignore_ascii_case("HD") {
        return true;
    }
    if line.len() >= 16 {
        let name = line[12..16].trim().to_ascii_uppercase();
        if (name.starts_with('H')
            || (name.len() >= 2
                && name.as_bytes()[0].is_ascii_digit()
                && name.as_bytes()[1] == b'H'))
            && (ad_type.is_empty() || ad_type.eq_ignore_ascii_case("D"))
        {
            return true;
        }
    }
    false
}

/// Extracts unique sorted AutoDock4 atom types present in a `.pdbqt` text buffer.
pub fn collect_pdbqt_ad4_types(pdbqt_text: &str) -> Vec<String> {
    let mut types = BTreeSet::new();
    for line in pdbqt_text.lines() {
        let trimmed = line.trim_start();
        if !(trimmed.starts_with("ATOM") || trimmed.starts_with("HETATM")) {
            continue;
        }
        let col_type = line
            .get(76..)
            .map(|s| s.get(..3).unwrap_or(s).trim())
            .filter(|s| !s.is_empty());
        let token = col_type.or_else(|| trimmed.split_whitespace().last());
        if let Some(raw) = token {
            let clean = raw.trim();
            if !clean.is_empty()
                && clean.len() <= 3
                && clean.bytes().all(|b| b.is_ascii_alphanumeric())
            {
                types.insert(clean.to_string());
            }
        }
    }
    types.into_iter().collect()
}

/// Computes AutoGrid4-compliant even integer grid counts (`npts` in `2..=126` per axis).
pub fn compute_autogrid_npts(size: [f32; 3], spacing: f32) -> [u32; 3] {
    let sp = if spacing.is_finite() && spacing > 0.05 {
        spacing
    } else {
        DEFAULT_AUTOGRID_SPACING_ANGSTROM
    };
    let to_even_pts = |len: f32| -> u32 {
        let raw = (len.max(1.0) / sp).ceil() as u32;
        let even = if raw.is_multiple_of(2) { raw } else { raw + 1 };
        even.clamp(2, 126)
    };
    [
        to_even_pts(size[0]),
        to_even_pts(size[1]),
        to_even_pts(size[2]),
    ]
}

/// Generates a deterministic AutoGrid4 Grid Parameter File (`.gpf`) from a `GridBox` and
/// receptor/ligand AutoDock4 atom type lists.
pub fn write_autogrid_gpf(
    gpf_path: &Path,
    receptor_filename: &str,
    grid_box: &GridBox,
    receptor_types: &[String],
    ligand_types: &[String],
    spacing: f32,
) -> Result<String, CoreError> {
    if receptor_types.is_empty() || ligand_types.is_empty() {
        return Err(CoreError::InvalidDockingConfig {
            field: "autogrid4".to_string(),
            reason: "AutoGrid4 GPF requires non-empty receptor_types and ligand_types".to_string(),
        });
    }
    let stem = receptor_filename
        .strip_suffix(".pdbqt")
        .unwrap_or(receptor_filename);
    let npts = compute_autogrid_npts(grid_box.size, spacing);
    let mut text = format!(
        "npts {} {} {}\n\
gridfld {stem}.maps.fld\n\
spacing {:.3}\n\
receptor_types {}\n\
ligand_types {}\n\
receptor {receptor_filename}\n\
gridcenter {:.4} {:.4} {:.4}\n\
smooth 0.5\n",
        npts[0],
        npts[1],
        npts[2],
        spacing,
        receptor_types.join(" "),
        ligand_types.join(" "),
        grid_box.center[0],
        grid_box.center[1],
        grid_box.center[2],
    );
    for t in ligand_types {
        text.push_str(&format!("map {stem}.{t}.map\n"));
    }
    text.push_str(&format!(
        "elecmap {stem}.e.map\n\
dsolvmap {stem}.d.map\n\
dielectric -0.1465\n"
    ));
    fs::write(gpf_path, &text)
        .map_err(|source| working_dir_io_error("Write AutoGrid4 receptor.gpf", gpf_path, source))?;
    Ok(text)
}

/// Resolves the `autogrid4` executable needed to generate `.maps.fld` grids for AutoDock-GPU.
pub fn resolve_autogrid4_binary(
    explicit_path: Option<&str>,
    autodock_gpu_bin: &Path,
    bundled_bin_dir: Option<&Path>,
    exec_mode: EngineExecutionMode,
) -> Result<PathBuf, CoreError> {
    let names: &[&str] = if cfg!(windows) && exec_mode == EngineExecutionMode::Native {
        &["autogrid4.exe", "autogrid4"]
    } else {
        &["autogrid4"]
    };

    let check_candidate = |p: &Path| -> Option<PathBuf> {
        if p.is_file() {
            return Some(p.to_path_buf());
        }
        if p.is_dir() {
            for n in names {
                let c = p.join(n);
                if c.is_file() {
                    return Some(c);
                }
            }
        }
        None
    };

    if let Some(raw) = explicit_path.map(str::trim).filter(|s| !s.is_empty()) {
        return check_candidate(Path::new(raw)).ok_or_else(|| {
            CoreError::UnavailableKiteBinary(format!(
                "configured autogrid4 binary path does not resolve to an executable: {raw}"
            ))
        });
    }

    if let Ok(env_val) = std::env::var("AUTOGRID_BIN_PATH") {
        let trimmed = env_val.trim();
        if !trimmed.is_empty() {
            return check_candidate(Path::new(trimmed)).ok_or_else(|| {
                CoreError::UnavailableKiteBinary(format!(
                    "AUTOGRID_BIN_PATH points to missing autogrid4 executable: {trimmed}"
                ))
            });
        }
    }

    if let Some(parent) = autodock_gpu_bin.parent() {
        if let Some(found) = check_candidate(parent) {
            return Ok(found);
        }
    }

    if let Some(bdir) = bundled_bin_dir {
        if let Some(found) = check_candidate(bdir) {
            return Ok(found);
        }
    }

    if let Some(path_os) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_os) {
            if let Some(found) = check_candidate(&dir) {
                return Ok(found);
            }
        }
    }

    if exec_mode == EngineExecutionMode::Wsl2 {
        return Ok(PathBuf::from("autogrid4"));
    }

    Err(CoreError::UnavailableKiteBinary(
        "AutoGrid4 (`autogrid4`) executable not found. AutoDock-GPU requires AutoGrid4 affinity maps (`.maps.fld`). Place `autogrid4` next to your AutoDock-GPU binary, add it to PATH, or set AutoGrid4 Path in Tab 1 Advanced."
            .to_string(),
    ))
}

/// Builds deterministic AutoDock-GPU CLI arguments including OpenCL/CUDA `--devnum` and `--nrun`.
pub fn build_autodock_gpu_cli_args(
    fld_file: &str,
    ligand_file: &str,
    resnam: &str,
    nrun: u32,
    devnum: u32,
    seed: u64,
) -> Vec<String> {
    let mut args = vec![
        "--ffile".to_string(),
        fld_file.to_string(),
        "--lfile".to_string(),
        ligand_file.to_string(),
        "--nrun".to_string(),
        nrun.clamp(1, 1000).to_string(),
        "--resnam".to_string(),
        resnam.to_string(),
        "--devnum".to_string(),
        devnum.clamp(1, 16).to_string(),
        "--xmloutput".to_string(),
        "0".to_string(),
    ];
    if seed > 0 {
        let clamped_seed = i32::try_from(seed).unwrap_or(i32::MAX);
        args.push("--seed".to_string());
        args.push(clamped_seed.to_string());
    }
    args
}

fn parse_energy_value_after_eq(line: &str) -> Option<f32> {
    let (_, rhs) = line.split_once('=')?;
    let tok = rhs
        .split_whitespace()
        .next()?
        .trim_start_matches('+');
    tok.parse::<f32>().ok().filter(|v| v.is_finite())
}

/// Parses an AutoDock4 / AutoDock-GPU `.dlg` output file (`DOCKED:` blocks), extracting
/// heavy-atom 3D poses, binding free energy, and decomposed vdW/electrostatic/torsional terms.
pub fn parse_autodock_dlg(
    dlg_text: &str,
    expected_heavy: usize,
    heavy_index_order: Option<&[usize]>,
    centroid: [f64; 3],
) -> Result<Vec<ParsedAutoDockPose>, CoreError> {
    let mut poses: Vec<ParsedAutoDockPose> = Vec::new();
    let mut in_model = false;
    let mut run_number: u32 = 0;
    let mut affinity_kcal: Option<f32> = None;
    let mut vdw_kcal: f32 = 0.0;
    let mut elec_kcal: f32 = 0.0;
    let mut tors_kcal: f32 = 0.0;
    let mut raw_coords: Vec<[f32; 3]> = Vec::new();

    let flush_pose = |poses: &mut Vec<ParsedAutoDockPose>,
                      run_num: u32,
                      affinity: Option<f32>,
                      vdw: f32,
                      elec: f32,
                      tors: f32,
                      raw: &[[f32; 3]]|
     -> Result<(), CoreError> {
        if raw.is_empty() {
            return Ok(());
        }
        if raw.len() != expected_heavy {
            return Err(CoreError::ExternalBinaryFailed {
                message: format!(
                    "AutoDock-GPU .dlg heavy atom count mismatch: expected {expected_heavy}, got {}",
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
        poses.push(ParsedAutoDockPose {
            run_number: if run_num > 0 {
                run_num
            } else {
                (poses.len() as u32) + 1
            },
            affinity_kcal: affinity.unwrap_or(0.0),
            vdw_hbond_desolv_kcal: vdw,
            electrostatic_kcal: elec,
            torsional_kcal: tors,
            rmsd_lb: 0.0,
            rmsd_ub: 0.0,
            coords_centered: centered,
        });
        Ok(())
    };

    for raw_line in dlg_text.lines() {
        let Some(after_prefix) = raw_line.strip_prefix("DOCKED:") else {
            continue;
        };
        let payload = after_prefix.strip_prefix(' ').unwrap_or(after_prefix);
        let trimmed = payload.trim_start();

        if let Some(rest) = trimmed.strip_prefix("MODEL") {
            in_model = true;
            run_number = rest
                .split_whitespace()
                .next()
                .and_then(|s| s.parse::<u32>().ok())
                .unwrap_or((poses.len() as u32) + 1);
            affinity_kcal = None;
            vdw_kcal = 0.0;
            elec_kcal = 0.0;
            tors_kcal = 0.0;
            raw_coords.clear();
            continue;
        }
        if trimmed.starts_with("ENDMDL") {
            flush_pose(
                &mut poses,
                run_number,
                affinity_kcal,
                vdw_kcal,
                elec_kcal,
                tors_kcal,
                &raw_coords,
            )?;
            in_model = false;
            raw_coords.clear();
            continue;
        }
        if trimmed.starts_with("USER") {
            let low = trimmed.to_ascii_lowercase();
            if low.contains("estimated free energy of binding") {
                if let Some(v) = parse_energy_value_after_eq(trimmed) {
                    affinity_kcal = Some(v);
                }
            } else if low.contains("vdw + hbond + desolv") {
                if let Some(v) = parse_energy_value_after_eq(trimmed) {
                    vdw_kcal = v;
                }
            } else if low.contains("electrostatic energy") {
                if let Some(v) = parse_energy_value_after_eq(trimmed) {
                    elec_kcal = v;
                }
            } else if low.contains("torsional free energy") {
                if let Some(v) = parse_energy_value_after_eq(trimmed) {
                    tors_kcal = v;
                }
            }
            continue;
        }
        if trimmed.starts_with("ATOM") || trimmed.starts_with("HETATM") {
            let ad_type = payload
                .get(76..)
                .map(|s| s.get(..3).unwrap_or(s).trim())
                .unwrap_or("");
            if is_pdbqt_hydrogen_atom_type(ad_type, payload) {
                continue;
            }
            if payload.len() >= 54 {
                if let (Ok(x), Ok(y), Ok(z)) = (
                    payload[30..38].trim().parse::<f64>(),
                    payload[38..46].trim().parse::<f64>(),
                    payload[46..54].trim().parse::<f64>(),
                ) {
                    raw_coords.push([
                        (x - centroid[0]) as f32,
                        (y - centroid[1]) as f32,
                        (z - centroid[2]) as f32,
                    ]);
                }
            }
        }
    }

    if in_model || (poses.is_empty() && !raw_coords.is_empty()) {
        flush_pose(
            &mut poses,
            run_number,
            affinity_kcal,
            vdw_kcal,
            elec_kcal,
            tors_kcal,
            &raw_coords,
        )?;
    }

    if poses.is_empty() {
        return Err(CoreError::ExternalBinaryFailed {
            message: "AutoDock-GPU .dlg output contained zero DOCKED poses".to_string(),
            detail: None,
        });
    }

    // Rank poses deterministically by lowest binding free energy (kcal/mol), tie-breaking by run_number.
    poses.sort_by(|a, b| {
        a.affinity_kcal
            .total_cmp(&b.affinity_kcal)
            .then_with(|| a.run_number.cmp(&b.run_number))
    });

    if poses.len() > 1 {
        let ref_coords = poses[0].coords_centered.clone();
        let n_atoms = expected_heavy.max(1) as f64;
        for pose in poses.iter_mut().skip(1) {
            let mut sum_sq = 0.0_f64;
            for idx in 0..expected_heavy {
                let dx = f64::from(pose.coords_centered[idx * 3] - ref_coords[idx * 3]);
                let dy = f64::from(pose.coords_centered[idx * 3 + 1] - ref_coords[idx * 3 + 1]);
                let dz = f64::from(pose.coords_centered[idx * 3 + 2] - ref_coords[idx * 3 + 2]);
                sum_sq += dx * dx + dy * dy + dz * dz;
            }
            let rmsd = (sum_sq / n_atoms).sqrt() as f32;
            pose.rmsd_lb = (rmsd * 1000.0).round() / 1000.0;
            pose.rmsd_ub = pose.rmsd_lb;
        }
    }

    Ok(poses)
}

fn run_subprocess_in_workdir(
    bin: &Path,
    args: &[String],
    exec_mode: EngineExecutionMode,
    wsl_distro: Option<&str>,
    work_dir: &Path,
    label: &str,
    timeout_secs: u64,
) -> Result<(), CoreError> {
    let mut cmd = match exec_mode {
        EngineExecutionMode::Native => {
            let mut c = Command::new(bin);
            c.args(args).current_dir(work_dir);
            c
        }
        EngineExecutionMode::Wsl2 => {
            let wsl_bin = if bin.is_absolute() {
                win_to_wsl_path(&bin.display().to_string())?
            } else {
                bin.display().to_string()
            };
            let wsl_cwd = win_to_wsl_path(&work_dir.display().to_string())?;
            let mut wsl_args = Vec::with_capacity(args.len() + 6);
            if let Some(d) = wsl_distro.map(str::trim).filter(|s| !s.is_empty()) {
                wsl_args.push("-d".to_string());
                wsl_args.push(d.to_string());
            }
            wsl_args.push("--cd".to_string());
            wsl_args.push(wsl_cwd);
            let exec_tail = build_wsl_exec_args(None, &wsl_bin, args)?;
            wsl_args.extend(exec_tail);
            let mut c = Command::new("wsl.exe");
            c.args(&wsl_args);
            c
        }
        EngineExecutionMode::Unavailable => {
            return Err(CoreError::UnavailableKiteBinary(format!(
                "{label} execution mode is unavailable on this host"
            )));
        }
    };

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    cmd.stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|e| {
        if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::PermissionDenied) {
            CoreError::UnavailableKiteBinary(format!(
                "failed to launch {label} binary {:?}: {e}",
                bin.display()
            ))
        } else {
            CoreError::ExternalBinaryFailed {
                message: format!("failed to execute {label}: {e}"),
                detail: None,
            }
        }
    })?;

    let mut job = crate::runtime::process::JobObjectGuard::new_kill_on_close().inspect(|g| {
        let _ = g.attach_child(&child);
    });

    let mut stdout_pipe = child.stdout.take();
    let mut stderr_pipe = child.stderr.take();
    let out_handle = std::thread::spawn(move || {
        let mut buf = Vec::new();
        if let Some(ref mut r) = stdout_pipe {
            let _ = r.read_to_end(&mut buf);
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

    let deadline = Instant::now() + Duration::from_secs(timeout_secs.max(1));
    let cancel_flag = crate::current_thread_single_dock_cancel_flag();
    let status = loop {
        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => {
                if cancel_flag
                    .as_ref()
                    .is_some_and(|f| f.load(std::sync::atomic::Ordering::SeqCst))
                {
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
                    let err_b = err_handle.join().unwrap_or_default();
                    let tail = String::from_utf8_lossy(&err_b).trim().to_string();
                    return Err(CoreError::ExternalBinaryFailed {
                        message: format!("{label} timed out after {timeout_secs}s"),
                        detail: (!tail.is_empty()).then_some(tail),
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
                    message: format!("failed waiting on {label}: {e}"),
                    detail: None,
                });
            }
        }
    };

    drop(job.take());
    let stdout_b = out_handle.join().unwrap_or_default();
    let stderr_b = err_handle.join().unwrap_or_default();
    if !status.success() {
        let err_s = String::from_utf8_lossy(&stderr_b).trim().to_string();
        let out_s = String::from_utf8_lossy(&stdout_b).trim().to_string();
        let detail = match (err_s.is_empty(), out_s.is_empty()) {
            (false, _) => Some(err_s),
            (true, false) => Some(out_s),
            (true, true) => None,
        };
        return Err(CoreError::ExternalBinaryFailed {
            message: format!("{label} exited with status {:?}", status.code()),
            detail,
        });
    }
    Ok(())
}

fn autodock_gpu_citations() -> Vec<ApexCitation> {
    vec![
        ApexCitation {
            component: "AutoDock-GPU".to_string(),
            doi: Some("10.1021/acs.jctc.0c01006".to_string()),
            text: "Santos-Martins, D., Solis-Vasquez, L., Tillack, A. F., Sanner, M. F., Koch, A., & Forli, S. (2021). Accelerating AutoDock4 with GPUs and Gradient-Based Local Search. J. Chem. Theory Comput., 17(2), 1060-1073.".to_string(),
        },
        ApexCitation {
            component: "AutoDock4 & AutoGrid4".to_string(),
            doi: Some("10.1002/jcc.21256".to_string()),
            text: "Morris, G. M., Huey, R., Lindstrom, W., Sanner, M. F., Belew, R. K., Goodsell, D. S., & Olson, A. J. (2009). AutoDock4 and AutoDockTools4: Automated docking with selective receptor flexibility. J. Comput. Chem., 30(16), 2785-2791.".to_string(),
        },
    ]
}

pub(crate) fn resolve_autodock_gpu_binary(
    core: &StudioCore,
    spec_exec: &kite_proto::ExecutionConfig,
) -> Result<ResolvedManagedEngine, CoreError> {
    let explicit = spec_exec
        .engine_bin_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    core.engine_manager().resolve_engine_binary(
        EngineId::AutoDockGpu,
        explicit,
        core.bundled_bin_dir(),
    )
}

/// Runs single-ligand AutoDock-GPU docking (`AutoGrid4` map build -> `AutoDock-GPU` LGA search -> `.dlg` parse).
pub(crate) fn run_autodock_gpu_docking_with_progress<F>(
    core: &StudioCore,
    spec: &DockingJobSpec,
    mut on_progress: F,
) -> Result<DockingJobResult, CoreError>
where
    F: FnMut(DockingProgressEvent),
{
    let start = Instant::now();
    on_progress(DockingProgressEvent {
        percent: 3,
        stage: "Preparing receptor & ligand PDBQT for AutoDock-GPU".to_string(),
        elapsed_ms: 0,
        detail: None,
    });

    let resolved = resolve_autodock_gpu_binary(core, &spec.execution)?;
    let autogrid_bin = resolve_autogrid4_binary(
        spec.runtime.autogrid_bin_path.as_deref(),
        &resolved.binary_path,
        core.bundled_bin_dir(),
        resolved.execution_mode,
    )?;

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

    let temp_guard = TempDirGuard::create("kite_studio_adgpu")?;
    let rec_pdbqt = temp_guard.path.join("receptor.pdbqt");
    let lig_pdbqt = temp_guard.path.join("ligand.pdbqt");
    let gpf_path = temp_guard.path.join("receptor.gpf");

    if let Some(ref payload) = spec.prepared_inputs.vina_receptor_pdbqt {
        fs::write(&rec_pdbqt, &payload.content).map_err(|source| {
            working_dir_io_error("Write staged receptor PDBQT", &rec_pdbqt, source)
        })?;
    } else {
        write_vina_receptor_pdbqt(&rec_pdbqt, &target.inputs, target.complex.centroid)?;
    }

    let empty_h: &[[f64; 3]] = &[];
    let explicit_h_slice = if spec.prep.ligand.strip_explicit_h {
        empty_h
    } else {
        target.explicit_h.as_slice()
    };
    let heavy_order_opt = if let Some(ref payload) = spec.prepared_inputs.vina_ligand_pdbqt {
        crate::apex::vina::validate_prestaged_ligand_pdbqt(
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
            explicit_h: explicit_h_slice,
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

    let rec_text = fs::read_to_string(&rec_pdbqt).unwrap_or_default();
    let lig_text = fs::read_to_string(&lig_pdbqt).unwrap_or_default();
    let receptor_types = collect_pdbqt_ad4_types(&rec_text);
    let ligand_types = collect_pdbqt_ad4_types(&lig_text);

    let gpf_text = write_autogrid_gpf(
        &gpf_path,
        "receptor.pdbqt",
        &spec.grid_box,
        &receptor_types,
        &ligand_types,
        DEFAULT_AUTOGRID_SPACING_ANGSTROM,
    )?;

    on_progress(DockingProgressEvent {
        percent: 14,
        stage: "Building AutoGrid4 affinity maps".to_string(),
        elapsed_ms: start.elapsed().as_millis() as u64,
        detail: None,
    });

    let ag_args = vec![
        "-p".to_string(),
        "receptor.gpf".to_string(),
        "-l".to_string(),
        "receptor.glg".to_string(),
    ];
    run_subprocess_in_workdir(
        &autogrid_bin,
        &ag_args,
        resolved.execution_mode,
        resolved.wsl_distro.as_deref(),
        &temp_guard.path,
        "AutoGrid4",
        spec.execution.timeout_secs.min(600),
    )?;

    let fld_path = temp_guard.path.join("receptor.maps.fld");
    if !fld_path.is_file() {
        return Err(CoreError::ExternalBinaryFailed {
            message: "AutoGrid4 completed without writing receptor.maps.fld".to_string(),
            detail: None,
        });
    }

    let devnum = spec.runtime.gpu_device_index.unwrap_or(1).clamp(1, 16);
    let nrun = spec
        .runtime
        .autodock_nrun
        .unwrap_or_else(|| spec.num_modes.clamp(10, 100))
        .clamp(1, 1000);

    on_progress(DockingProgressEvent {
        percent: 38,
        stage: format!("Running AutoDock-GPU (Device #{devnum}, {nrun} LGA runs)"),
        elapsed_ms: start.elapsed().as_millis() as u64,
        detail: None,
    });

    let adgpu_args = build_autodock_gpu_cli_args(
        "receptor.maps.fld",
        "ligand.pdbqt",
        "dock_out",
        nrun,
        devnum,
        spec.seed,
    );
    run_subprocess_in_workdir(
        &resolved.binary_path,
        &adgpu_args,
        resolved.execution_mode,
        resolved.wsl_distro.as_deref(),
        &temp_guard.path,
        "AutoDock-GPU",
        spec.execution.timeout_secs,
    )?;

    on_progress(DockingProgressEvent {
        percent: 92,
        stage: "Parsing AutoDock-GPU .dlg poses & energy breakdown".to_string(),
        elapsed_ms: start.elapsed().as_millis() as u64,
        detail: None,
    });

    let dlg_path = temp_guard.path.join("dock_out.dlg");
    let dlg_text = fs::read_to_string(&dlg_path).map_err(|e| CoreError::ExternalBinaryFailed {
        message: format!("AutoDock-GPU did not write dock_out.dlg: {e}"),
        detail: None,
    })?;
    let parsed_poses = parse_autodock_dlg(
        &dlg_text,
        target.complex.ligand_atoms.len(),
        heavy_order_opt.as_deref(),
        target.complex.centroid,
    )?;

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
    let prep_audit = InputPrepAudit {
        receptor_sha256_in: target.receptor_sha256_in.clone(),
        receptor_sha256_staged: sha256_hex(rec_text.as_bytes()),
        receptor_atoms_in: target.receptor_atoms_in,
        receptor_atoms_staged: target.inputs.receptor_atoms.len(),
        receptor_explicit_h_stripped: target.receptor_explicit_h_stripped,
        ligand_sha256_in: target.ligand_sha256_in.clone(),
        ligand_sha256_staged: sha256_hex(lig_text.as_bytes()),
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
    for (idx, dp) in parsed_poses.into_iter().enumerate() {
        if !spec.export_all_poses && idx >= spec.num_modes as usize {
            break;
        }
        let hbond_count = analyze_interactions_on_parsed(
            &target.complex,
            &target.metals,
            Some(&dp.coords_centered),
        )
        .iter()
        .filter(|r| r.kind == InteractionKind::HydrogenBond)
        .count();
        let ligand_efficiency = (((-dp.affinity_kcal) / n_heavy) * 1000.0).round() / 1000.0;
        let (crystal_rmsd_angstrom, crystal_rmsd_raw_angstrom) =
            if let Some(ref c_coords) = crystal_coords {
                let (sym, raw) = crate::compute_crystal_redocking_rmsd(
                    c_coords,
                    &dp.coords_centered,
                    &target.complex.ligand_atoms,
                    &target.inputs.ligand_bonds,
                );
                (Some(sym), Some(raw))
            } else {
                (None, None)
            };
        let pose_trust = Some(crate::pose_trust::evaluate_pose_trust(
            &target.inputs.receptor_atoms,
            &target.complex.ligand_atoms,
            &target.inputs.ligand_bonds,
            target.explicit_orders.as_deref(),
            &dp.coords_centered,
        ));
        let rank = (idx as u32) + 1;
        poses.push(DockingPoseRow {
            pose_id: rank,
            affinity_kcal: dp.affinity_kcal,
            rmsd_lb: dp.rmsd_lb,
            rmsd_ub: dp.rmsd_ub,
            ligand_efficiency,
            hbond_count,
            coords_centered: dp.coords_centered,
            source_engine: "autodock_gpu".to_string(),
            engine_rank: rank,
            consensus_score: dp.affinity_kcal,
            cnn_rank: None,
            cnn_score: None,
            cnn_affinity_pk: None,
            native_score: Some(dp.affinity_kcal),
            pool_index: Some(dp.run_number),
            model_scores: None,
            model_affinities_pk: None,
            breakdown: Some(ScoreBreakdown {
                vdw_kcal: dp.vdw_hbond_desolv_kcal,
                electrostatic_kcal: dp.electrostatic_kcal,
                torsion_penalty: dp.torsional_kcal,
                ..Default::default()
            }),
            crystal_rmsd_angstrom,
            crystal_rmsd_raw_angstrom,
            is_redock_success: crystal_rmsd_angstrom.map(|r| r < 2.0),
            pose_trust,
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
        "autodock_gpu",
        &poses,
    )?;

    let mut results_csv =
        String::from("pose_id,source_engine,affinity_kcal,vdw_hbond_desolv_kcal,electrostatic_kcal,torsional_kcal,rmsd_lb,rmsd_ub,ligand_efficiency,hbond_count\n");
    let mut results_txt = format!(
        "# AutoDock-GPU Docking Results\n# Engine: {} (OpenCL/CUDA Device #{devnum}, nrun={nrun}, seed={})\n\n",
        resolved.version, spec.seed
    );
    for p in &poses {
        let bd = p.breakdown.unwrap_or_default();
        results_csv.push_str(&format!(
            "{},autodock_gpu,{:.3},{:.3},{:.3},{:.3},{:.3},{:.3},{:.3},{}\n",
            p.pose_id,
            p.affinity_kcal,
            bd.vdw_kcal,
            bd.electrostatic_kcal,
            bd.torsion_penalty,
            p.rmsd_lb,
            p.rmsd_ub,
            p.ligand_efficiency,
            p.hbond_count
        ));
        results_txt.push_str(&format!(
            "Mode {:>2}: {:>7.3} kcal/mol  vdw={:.2}  elec={:.2}  tors={:.2}  rmsd={:.3}  LE={:.3}  HB={}\n",
            p.pose_id, p.affinity_kcal, bd.vdw_kcal, bd.electrostatic_kcal, bd.torsion_penalty, p.rmsd_lb, p.ligand_efficiency, p.hbond_count
        ));
    }

    let cites = autodock_gpu_citations();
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
        "engine": "autodock_gpu",
        "binary_version": resolved.version,
        "execution_mode": resolved.execution_mode,
        "gpu_device_index": devnum,
        "nrun": nrun,
        "seed": spec.seed,
        "pose_count": pool_size,
        "elapsed_seconds": (elapsed_ms as f64) / 1000.0,
    }))
    .ok();

    let mut pool_counts = BTreeMap::new();
    pool_counts.insert("autodock_gpu".to_string(), pool_size);
    let mode_tag = if resolved.execution_mode == EngineExecutionMode::Wsl2 {
        "wsl2"
    } else {
        "native"
    };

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
        engine_mode: format!("autodock_gpu:{mode_tag}"),
        pipeline: ApexPipeline::AutoDockGpu,
        grid_box: spec.grid_box.clone(),
        ligand_centroid: [
            target.complex.centroid[0] as f32,
            target.complex.centroid[1] as f32,
            target.complex.centroid[2] as f32,
        ],
        poses,
        profile: spec.profile,
        scoring_function: ScoringFunction::VinaEmpirical,
        compute_backend: format!("gpu (OpenCL/CUDA Device #{devnum})"),
        binary_path: clean_display_path(&resolved.binary_path),
        binary_version: resolved.version,
        cnn_device: format!("gpu:{devnum}"),
        cuda_fallback_reason: None,
        cpu_workers: None,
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
        active_engines: vec!["autodock_gpu".to_string()],
        citations: cites,
        artifacts: Some(ApexRunArtifacts {
            results_txt: Some(results_txt),
            results_csv: Some(results_csv),
            poses_sdf: Some(sdf_text),
            poses_pdbqt: Some(dlg_text),
            complex_top1_pdb,
            run_json,
            pocket_text: Some(gpf_text),
            citations_txt: Some(citations_txt),
            ..Default::default()
        }),
        prep_summary: Some(target.inputs.prep_report),
        is_redocking,
        crystal_ligand_res,
        best_crystal_rmsd_angstrom,
        input_prep_audit: Some(prep_audit),
        ..Default::default()
    })
}

struct AdGpuBatchItem<'a> {
    orig_idx: usize,
    stored: &'a crate::registry::StoredLigand,
    lig_complex: ParsedComplex,
    heavy_index_order: Vec<usize>,
    lig_filename: String,
}

/// Runs multi-ligand virtual screening through AutoDock-GPU, building shared AutoGrid4 maps once
/// for the union of all ligand AD4 atom types and docking each ligand sequentially on the chosen GPU.
pub(crate) fn run_autodock_gpu_batch_docking<F>(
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

    let resolved = resolve_autodock_gpu_binary(core, &spec.execution)?;
    let autogrid_bin = resolve_autogrid4_binary(
        spec.runtime.autogrid_bin_path.as_deref(),
        &resolved.binary_path,
        core.bundled_bin_dir(),
        resolved.execution_mode,
    )?;
    let temp_guard = TempDirGuard::create("kite_studio_adgpu_batch")?;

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
    let rec_text = fs::read_to_string(&rec_pdbqt).unwrap_or_default();
    let receptor_types = collect_pdbqt_ad4_types(&rec_text);

    let total_ligands = stored_ligands.len();
    let mut harvested: BTreeMap<usize, BatchLigandResult> = BTreeMap::new();
    let mut work_items: Vec<AdGpuBatchItem<'_>> = Vec::with_capacity(total_ligands);
    let mut union_ligand_types: BTreeSet<String> = BTreeSet::new();
    let mut completed_ligands = 0usize;
    let mut failed_ligands = 0usize;
    let empty_h: &[[f64; 3]] = &[];

    for (orig_idx, stored) in stored_ligands.iter().enumerate() {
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
            harvested.insert(
                orig_idx,
                failed_item_result(stored, t0.elapsed().as_millis() as u64, err.to_string(), None),
            );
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
                harvested.insert(
                    orig_idx,
                    failed_item_result(stored, t0.elapsed().as_millis() as u64, err_msg, None),
                );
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
                    explicit_h: if spec.prep.ligand.strip_explicit_h {
                        empty_h
                    } else {
                        &placed.explicit_h_centered
                    },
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
                    harvested.insert(
                        orig_idx,
                        failed_item_result(stored, t0.elapsed().as_millis() as u64, msg, None),
                    );
                    continue;
                }
                for t in collect_pdbqt_ad4_types(&lig_gen.pdbqt_text) {
                    union_ligand_types.insert(t);
                }
                let lig_filename = format!("lig_{orig_idx}.pdbqt");
                let lig_path = temp_guard.path.join(&lig_filename);
                fs::write(&lig_path, &lig_gen.pdbqt_text).map_err(|source| {
                    working_dir_io_error("Write staged batch ligand PDBQT", &lig_path, source)
                })?;
                work_items.push(AdGpuBatchItem {
                    orig_idx,
                    stored,
                    lig_complex,
                    heavy_index_order: lig_gen.heavy_index_order,
                    lig_filename,
                });
            }
        }
    }

    if !work_items.is_empty() {
        let gpf_path = temp_guard.path.join("receptor.gpf");
        let lig_type_vec: Vec<String> = union_ligand_types.into_iter().collect();
        write_autogrid_gpf(
            &gpf_path,
            "receptor.pdbqt",
            &spec.grid_box,
            &receptor_types,
            &lig_type_vec,
            DEFAULT_AUTOGRID_SPACING_ANGSTROM,
        )?;
        let ag_args = vec![
            "-p".to_string(),
            "receptor.gpf".to_string(),
            "-l".to_string(),
            "receptor.glg".to_string(),
        ];
        run_subprocess_in_workdir(
            &autogrid_bin,
            &ag_args,
            resolved.execution_mode,
            resolved.wsl_distro.as_deref(),
            &temp_guard.path,
            "AutoGrid4",
            spec.execution.timeout_secs.min(600),
        )?;
    }

    let devnum = spec.runtime.gpu_device_index.unwrap_or(1).clamp(1, 16);
    let nrun = spec
        .runtime
        .autodock_nrun
        .unwrap_or_else(|| spec.num_modes.clamp(10, 100))
        .clamp(1, 1000);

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

    for item in &work_items {
        if cancel_flag.load(std::sync::atomic::Ordering::Relaxed)
            || batch_start.elapsed().as_secs() >= spec.execution.timeout_secs.max(1)
        {
            harvested.insert(
                item.orig_idx,
                skipped_item_result(item.stored, "Cancelled or batch timeout reached"),
            );
            continue;
        }
        let item_t0 = Instant::now();
        let resnam = format!("out_{}", item.orig_idx);
        let args = build_autodock_gpu_cli_args(
            "receptor.maps.fld",
            &item.lig_filename,
            &resnam,
            nrun,
            devnum,
            spec.seed,
        );
        let rem_timeout = spec
            .execution
            .timeout_secs
            .saturating_sub(batch_start.elapsed().as_secs())
            .max(5);
        let run_res = run_subprocess_in_workdir(
            &resolved.binary_path,
            &args,
            resolved.execution_mode,
            resolved.wsl_distro.as_deref(),
            &temp_guard.path,
            "AutoDock-GPU",
            rem_timeout,
        );
        let item_ms = item_t0.elapsed().as_millis() as u64;
        let dlg_path = temp_guard.path.join(format!("{resnam}.dlg"));
        let item_result = match run_res {
            Err(err) => {
                failed_ligands += 1;
                failed_item_result(item.stored, item_ms, err.to_string(), None)
            }
            Ok(()) => match fs::read_to_string(&dlg_path)
                .map_err(|e| CoreError::ExternalBinaryFailed {
                    message: format!("failed reading AutoDock-GPU .dlg output: {e}"),
                    detail: None,
                })
                .and_then(|txt| {
                    parse_autodock_dlg(
                        &txt,
                        item.lig_complex.ligand_atoms.len(),
                        Some(&item.heavy_index_order),
                        bundle.complex.centroid,
                    )
                }) {
                Err(err) => {
                    failed_ligands += 1;
                    failed_item_result(item.stored, item_ms, err.to_string(), None)
                }
                Ok(parsed_poses) => {
                    let n_heavy = item.lig_complex.ligand_atoms.len().max(1) as f32;
                    let mut pose_rows = Vec::with_capacity(parsed_poses.len());
                    for (pi, dp) in parsed_poses.into_iter().enumerate() {
                        if !spec.export_all_poses && pi >= spec.num_modes as usize {
                            break;
                        }
                        let hb = analyze_interactions_on_parsed(
                            &item.lig_complex,
                            metals,
                            Some(&dp.coords_centered),
                        )
                        .iter()
                        .filter(|r| r.kind == InteractionKind::HydrogenBond)
                        .count();
                        let le = (((-dp.affinity_kcal) / n_heavy) * 1000.0).round() / 1000.0;
                        let rank = (pi as u32) + 1;
                        pose_rows.push(DockingPoseRow {
                            pose_id: rank,
                            affinity_kcal: dp.affinity_kcal,
                            rmsd_lb: dp.rmsd_lb,
                            rmsd_ub: dp.rmsd_ub,
                            ligand_efficiency: le,
                            hbond_count: hb,
                            coords_centered: dp.coords_centered,
                            source_engine: "autodock_gpu".to_string(),
                            engine_rank: rank,
                            consensus_score: dp.affinity_kcal,
                            native_score: Some(dp.affinity_kcal),
                            breakdown: Some(ScoreBreakdown {
                                vdw_kcal: dp.vdw_hbond_desolv_kcal,
                                electrostatic_kcal: dp.electrostatic_kcal,
                                torsion_penalty: dp.torsional_kcal,
                                ..Default::default()
                            }),
                            ..Default::default()
                        });
                    }
                    if let Some(best) = pose_rows.first() {
                        completed_ligands += 1;
                        BatchLigandResult {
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
                            best_source_engine: "autodock_gpu".to_string(),
                            pose_count: pose_rows.len(),
                            elapsed_ms: item_ms,
                            poses: pose_rows,
                            log_tail: None,
                            error: None,
                            ..Default::default()
                        }
                    } else {
                        failed_ligands += 1;
                        failed_item_result(
                            item.stored,
                            item_ms,
                            "no valid AutoDock-GPU poses produced".to_string(),
                            None,
                        )
                    }
                }
            },
        };
        harvested.insert(item.orig_idx, item_result.clone());
        on_progress(BatchProgressEvent {
            batch_id: batch_id.to_string(),
            status: BatchJobStatus::Running,
            total_ligands,
            completed_ligands,
            failed_ligands,
            current_ligand_id: Some(item.stored.item.ligand_id.clone()),
            current_ligand_name: Some(item.stored.item.name.clone()),
            latest_result: Some(item_result),
            elapsed_ms: batch_start.elapsed().as_millis() as u64,
        });
    }

    let was_cancelled = cancel_flag.load(std::sync::atomic::Ordering::Relaxed);
    let results = finalize_batch_results(harvested);
    let job_status = if was_cancelled {
        BatchJobStatus::Cancelled
    } else if completed_ligands == 0 && failed_ligands > 0 {
        BatchJobStatus::Failed
    } else {
        BatchJobStatus::Completed
    };
    let mode_tag = if resolved.execution_mode == EngineExecutionMode::Wsl2 {
        "wsl2"
    } else {
        "native"
    };

    let report = BatchDockingReport {
        batch_id: batch_id.to_string(),
        complex_id: bundle.complex.summary.id.clone(),
        status: job_status,
        engine_mode: format!("autodock_gpu:{mode_tag}"),
        pipeline: ApexPipeline::AutoDockGpu,
        binary_path: clean_display_path(&resolved.binary_path),
        binary_version: resolved.version,
        profile: spec.profile,
        scoring_function: ScoringFunction::VinaEmpirical,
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

    #[test]
    fn computes_even_bounded_autogrid_npts_and_writes_valid_gpf() {
        let npts = compute_autogrid_npts([20.0, 22.5, 15.0], 0.375);
        assert!(npts.iter().all(|&n| (2..=126).contains(&n) && n % 2 == 0));
        assert_eq!(npts, [54, 60, 40]);

        let huge = compute_autogrid_npts([100.0, 0.5, 20.0], 0.375);
        assert_eq!(huge, [126, 4, 54]);

        let tmp = TempDirGuard::create("kite_gpf_test").unwrap();
        let gpf = tmp.path.join("receptor.gpf");
        let box_cfg = GridBox {
            center: [14.5, 16.25, 17.75],
            size: [20.0, 22.5, 15.0],
            padding_angstrom: 4.0,
        };
        let text = write_autogrid_gpf(
            &gpf,
            "receptor.pdbqt",
            &box_cfg,
            &["A".into(), "C".into(), "HD".into(), "OA".into()],
            &["A".into(), "C".into(), "OA".into()],
            0.375,
        )
        .expect("write gpf");
        assert!(text.contains("npts 54 60 40"));
        assert!(text.contains("gridfld receptor.maps.fld"));
        assert!(text.contains("map receptor.A.map"));
        assert!(text.contains("elecmap receptor.e.map"));
        assert!(text.contains("dsolvmap receptor.d.map"));
    }

    #[test]
    fn parses_autodock_gpu_dlg_sorts_by_free_energy_and_unpermutes_atoms() {
        let dlg = "\
DOCKED: MODEL        1
DOCKED: USER    Estimated Free Energy of Binding    =   -7.25 kcal/mol
DOCKED: USER        vdW + Hbond + desolv Energy     =   -8.10 kcal/mol
DOCKED: USER        Electrostatic Energy            =   -0.64 kcal/mol
DOCKED: USER    (3) Torsional Free Energy           =   +1.49 kcal/mol
DOCKED: ROOT
DOCKED: HETATM    1  O1  LIG     1      12.000  20.000  30.000  1.00  0.00    -0.300 OA
DOCKED: HETATM    2  HD  LIG     1      12.500  20.000  30.000  1.00  0.00    +0.200 HD
DOCKED: HETATM    3  C1  LIG     1      10.500  20.500  30.000  1.00  0.00    +0.100 C
DOCKED: ENDROOT
DOCKED: ENDMDL
DOCKED: MODEL        2
DOCKED: USER    Estimated Free Energy of Binding    =  -10.40 kcal/mol
DOCKED: USER        vdW + Hbond + desolv Energy     =  -11.10 kcal/mol
DOCKED: USER        Electrostatic Energy            =   -0.79 kcal/mol
DOCKED: USER    (3) Torsional Free Energy           =   +1.49 kcal/mol
DOCKED: ROOT
DOCKED: HETATM    1  O1  LIG     1      11.000  20.000  30.000  1.00  0.00    -0.300 OA
DOCKED: HETATM    2  HD  LIG     1      11.500  20.000  30.000  1.00  0.00    +0.200 HD
DOCKED: HETATM    3  C1  LIG     1      10.000  20.000  30.000  1.00  0.00    +0.100 C
DOCKED: ENDROOT
DOCKED: ENDMDL
";
        // PDBQT order emitted index 1 (O1) first, then index 0 (C1)
        let poses = parse_autodock_dlg(dlg, 2, Some(&[1, 0]), [10.0, 20.0, 30.0])
            .expect("parse dlg");
        assert_eq!(poses.len(), 2);
        // Model 2 (-10.40) must rank before Model 1 (-7.25)
        assert_eq!(poses[0].run_number, 2);
        assert!((poses[0].affinity_kcal - (-10.40)).abs() < 0.001);
        assert!((poses[0].vdw_hbond_desolv_kcal - (-11.10)).abs() < 0.001);
        assert!((poses[0].electrostatic_kcal - (-0.79)).abs() < 0.001);
        assert!((poses[0].torsional_kcal - 1.49).abs() < 0.001);
        // Unpermuted coords: atom 0 (C1) at [0,0,0], atom 1 (O1) at [1,0,0]
        assert_eq!(poses[0].coords_centered, vec![0.0, 0.0, 0.0, 1.0, 0.0, 0.0]);
        assert!(poses[1].rmsd_lb > 0.5);
    }

    #[test]
    fn builds_autodock_gpu_cli_args_with_devnum_nrun_and_seed() {
        let args = build_autodock_gpu_cli_args(
            "receptor.maps.fld",
            "ligand.pdbqt",
            "dock_out",
            50,
            2,
            1337,
        );
        assert_eq!(
            args,
            vec![
                "--ffile",
                "receptor.maps.fld",
                "--lfile",
                "ligand.pdbqt",
                "--nrun",
                "50",
                "--resnam",
                "dock_out",
                "--devnum",
                "2",
                "--xmloutput",
                "0",
                "--seed",
                "1337",
            ]
        );
    }
}
