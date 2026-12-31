// SPDX-License-Identifier: Apache-2.0
//! Shared Vina-family & standalone GNINA docking driver (`QuickVina 2`, `QuickVina-W`, `smina`,
//! `GNINA v1.3 Standalone`) reusing pure-Rust PDBQT/GridBox preparation from [`super::vina`]
//! with native & Windows WSL2 execution and single + batch/multi-protein screening support.

use std::collections::BTreeMap;
use std::fs;
use std::io::{ErrorKind, Read};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use kite_proto::{
    ApexCitation, ApexPipeline, ApexRunArtifacts, BatchDockingReport,
    BatchItemStatus, BatchJobStatus, BatchLigandResult, BatchProgressEvent, ComputeDevice,
    DockingJobResult, DockingJobSpec, DockingPoseRow, DockingProgressEvent, EngineExecutionMode,
    EngineId, FlexibleSideChainMode, GridBox, InputPrepAudit, InteractionKind, ScoreBreakdown,
    ScoringFunction,
};

use super::batch::{
    failed_item_result, finalize_batch_results, prepare_ligand_coordinates, skipped_item_result,
    validate_ligand_explicit_h_for_engine,
};
use super::external::{
    clean_display_path, configure_kite_command, working_dir_io_error, write_filtered_receptor_pdb,
    write_ligand_kekule_sdf_with_meta, SdfWriteMeta, TempDirGuard,
};
use super::prep::{prepare_batch_ligand_inputs_from_snapshot_with_orders, PreppedDockingInputs};
use super::vina::{
    build_vina_ligand_pdbqt, build_vina_multi_pose_sdf, build_vina_top1_complex_pdb,
    parse_vina_output_pdbqt, write_vina_receptor_pdbqt, VinaBatchRunInput, VinaLigandPdbqtInput,
};
use crate::engine_manager::wsl_bridge::{build_wsl_exec_args, win_to_wsl_path};
use crate::engine_manager::ResolvedManagedEngine;
use crate::formats::detect_stereo_defining_explicit_h;
use crate::sha256::sha256_hex;
use crate::{analyze_interactions_on_parsed, fnv1a32, CoreError, ParsedComplex, StudioCore};

/// Parsed pose returned by a Vina-family PDBQT or standalone GNINA SDF run.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ParsedFamilyPose {
    pub affinity_kcal: f32,
    pub native_score: f32,
    pub rmsd_lb: f32,
    pub rmsd_ub: f32,
    pub cnn_score: Option<f32>,
    pub cnn_affinity_pk: Option<f32>,
    pub coords_centered: Vec<f32>,
}

/// Builds effective per-atom formal charges merging input SDF/MOL2 charges with user overrides.
fn effective_formal_charges_for_sdf(
    base: Option<&[i8]>,
    n_atoms: usize,
    overrides: &BTreeMap<usize, i8>,
) -> Option<Vec<i8>> {
    if base.is_none() && overrides.is_empty() {
        return None;
    }
    let mut charges = match base {
        Some(b) if b.len() == n_atoms => b.to_vec(),
        _ => vec![0i8; n_atoms],
    };
    for (&idx, &chg) in overrides {
        if idx < n_atoms {
            charges[idx] = chg;
        }
    }
    Some(charges)
}

/// Audits an actually serialized V2000 SDF artifact to report the exact `M  CHG` formal charge
/// sum and non-zero bond-stereo record count present in the staged file.
fn audit_staged_sdf_metadata(sdf_bytes: &[u8]) -> (i32, usize) {
    let text = String::from_utf8_lossy(sdf_bytes);
    let lines: Vec<&str> = text.lines().collect();
    if lines.len() < 4 {
        return (0, 0);
    }
    let counts_line = lines[3];
    let n_atoms: usize = counts_line.get(0..3).and_then(|s| s.trim().parse().ok()).unwrap_or(0);
    let n_bonds: usize = counts_line.get(3..6).and_then(|s| s.trim().parse().ok()).unwrap_or(0);

    let mut stereo_bonds = 0usize;
    let bond_start = 4 + n_atoms;
    for line in lines.iter().skip(bond_start).take(n_bonds) {
        if let Some(st) = line.get(9..12).and_then(|s| s.trim().parse::<u8>().ok()) {
            if st != 0 {
                stereo_bonds += 1;
            }
        }
    }

    let mut chg_sum = 0i32;
    for line in &lines {
        if let Some(rest) = line.strip_prefix("M  CHG") {
            let toks: Vec<i32> = rest
                .split_whitespace()
                .filter_map(|t| t.parse::<i32>().ok())
                .collect();
            if let Some(&cnt) = toks.first() {
                for k in 0..(cnt.max(0) as usize) {
                    if let Some(&val) = toks.get(2 + 2 * k) {
                        chg_sum += val;
                    }
                }
            }
        }
    }
    (chg_sum, stereo_bonds)
}

fn engine_display_name(pipeline: ApexPipeline) -> &'static str {
    match pipeline {
        ApexPipeline::QuickVina2 => "QuickVina 2",
        ApexPipeline::QuickVinaW => "QuickVina-W",
        ApexPipeline::Smina => "smina",
        ApexPipeline::GninaStandalone => "GNINA v1.3",
        _ => "Vina-family",
    }
}

fn engine_source_tag(pipeline: ApexPipeline, sf: ScoringFunction) -> &'static str {
    match pipeline {
        ApexPipeline::QuickVina2 => "qvina2",
        ApexPipeline::QuickVinaW => "qvina_w",
        ApexPipeline::Smina => {
            if sf == ScoringFunction::Vinardo {
                "smina_vinardo"
            } else {
                "smina"
            }
        }
        ApexPipeline::GninaStandalone => "gnina",
        _ => "vina",
    }
}

fn engine_citations(pipeline: ApexPipeline, sf: ScoringFunction) -> Vec<ApexCitation> {
    let mut out = match pipeline {
        ApexPipeline::QuickVina2 => vec![ApexCitation {
            component: "QuickVina 2".to_string(),
            doi: Some("10.1093/bioinformatics/btv082".to_string()),
            text: "Alhossary, A., Handoko, S. D., Mu, Y., & Kwoh, C.-K. (2015). Fast, accurate, and reliable molecular docking with QuickVina 2. Bioinformatics, 31(13), 2214-2216.".to_string(),
        }],
        ApexPipeline::QuickVinaW => vec![ApexCitation {
            component: "QuickVina-W".to_string(),
            doi: Some("10.1038/s41598-017-15571-7".to_string()),
            text: "Hassan, N. M., Alhossary, A. A., Mu, Y., & Kwoh, C.-K. (2017). Protein-Ligand Blind Docking Using QuickVina-W With Inter-Process Spatio-Temporal Integration. Scientific Reports, 7, 15451.".to_string(),
        }],
        ApexPipeline::Smina => vec![ApexCitation {
            component: "smina".to_string(),
            doi: Some("10.1021/ci300604z".to_string()),
            text: "Koes, D. R., Baumgartner, M. P., & Camacho, C. J. (2013). Lessons Learned in Empirical Scoring with smina from the CSAR 2011 Benchmarking Exercise. J. Chem. Inf. Model., 53(8), 1893-1904.".to_string(),
        }],
        ApexPipeline::GninaStandalone => vec![ApexCitation {
            component: "GNINA 1.0 / 1.3".to_string(),
            doi: Some("10.1186/s13321-021-00522-2".to_string()),
            text: "McNutt, A. T., Francoeur, P., Aggarwal, R., Masuda, T., Meli, R., Ragoza, M., Sunseri, J., & Koes, D. R. (2021). GNINA 1.0: molecular docking with deep learning. J. Cheminform., 13, 43.".to_string(),
        }],
        _ => Vec::new(),
    };
    if pipeline == ApexPipeline::Smina && sf == ScoringFunction::Vinardo {
        out.push(ApexCitation {
            component: "Vinardo Scoring Function".to_string(),
            doi: Some("10.1371/journal.pone.0155183".to_string()),
            text: "Quiroga, R., & Villarreal, M. A. (2016). Vinardo: A Scoring Function Based on Autodock Vina Improves Scoring, Docking, and Virtual Screening. PLoS ONE, 11(5), e0155183.".to_string(),
        });
    }
    out
}

/// Converts a host filesystem path for either native execution or WSL2 execution.
fn format_path_for_exec(path: &Path, mode: EngineExecutionMode) -> Result<String, CoreError> {
    let raw = path.display().to_string();
    match mode {
        EngineExecutionMode::Native => Ok(raw),
        EngineExecutionMode::Wsl2 => win_to_wsl_path(&raw),
        EngineExecutionMode::Unavailable => Err(CoreError::UnavailableKiteBinary(
            "Selected engine execution mode is unavailable on this host".to_string(),
        )),
    }
}

/// Writes a Vina-compatible `config.txt` tailored to `qvina2`, `qvina_w`, or `smina`.
/// Note: `qvina2` and `qvina_w` do NOT accept `scoring = ...`, whereas `smina` accepts `--scoring`.
#[allow(clippy::too_many_arguments)]
fn write_family_config_txt(
    path: &Path,
    pipeline: ApexPipeline,
    grid_box: &GridBox,
    sf: ScoringFunction,
    exhaustiveness: u32,
    num_modes: u32,
    cpu: u32,
    seed: u64,
) -> Result<String, CoreError> {
    let mut text = format!(
        "center_x = {:.4}\ncenter_y = {:.4}\ncenter_z = {:.4}\nsize_x = {:.4}\nsize_y = {:.4}\nsize_z = {:.4}\nexhaustiveness = {exhaustiveness}\nnum_modes = {num_modes}\ncpu = {cpu}\n",
        grid_box.center[0],
        grid_box.center[1],
        grid_box.center[2],
        grid_box.size[0],
        grid_box.size[1],
        grid_box.size[2],
    );
    if pipeline == ApexPipeline::Smina && sf == ScoringFunction::Vinardo {
        text.push_str("scoring = vinardo\n");
    }
    if seed > 0 {
        let clamped_seed = i32::try_from(seed).unwrap_or(i32::MAX);
        text.push_str(&format!("seed = {clamped_seed}\n"));
    }
    fs::write(path, &text)
        .map_err(|source| working_dir_io_error("Write engine config.txt", path, source))?;
    Ok(text)
}

/// Parses Vina/QuickVina/smina multi-`MODEL` output `.pdbqt`, normalizing smina's
/// `REMARK minimizedAffinity` headers into standard `REMARK VINA RESULT` lines if needed.
pub(crate) fn parse_vina_family_pdbqt(
    pdbqt_text: &str,
    expected_heavy: usize,
    heavy_index_order: Option<&[usize]>,
    centroid: [f64; 3],
) -> Result<Vec<ParsedFamilyPose>, CoreError> {
    // smina outputs `REMARK minimizedAffinity -8.42` instead of `REMARK VINA RESULT: -8.42 0.0 0.0`
    let has_vina_remark = pdbqt_text.contains("REMARK VINA RESULT:");
    let normalized = if !has_vina_remark && pdbqt_text.contains("REMARK minimizedAffinity") {
        let mut out = String::with_capacity(pdbqt_text.len() + 256);
        for line in pdbqt_text.lines() {
            let trimmed = line.trim_start();
            if let Some(rest) = trimmed.strip_prefix("REMARK minimizedAffinity") {
                if let Some(score) = rest
                    .split_whitespace()
                    .next()
                    .and_then(|s| s.parse::<f32>().ok())
                {
                    out.push_str(&format!("REMARK VINA RESULT: {score:.4} 0.000 0.000\n"));
                    continue;
                }
            }
            out.push_str(line);
            out.push('\n');
        }
        out
    } else {
        pdbqt_text.to_string()
    };

    let parsed = parse_vina_output_pdbqt(&normalized, expected_heavy, heavy_index_order, centroid)?;
    Ok(parsed
        .into_iter()
        .map(|p| ParsedFamilyPose {
            affinity_kcal: p.affinity_kcal,
            native_score: p.affinity_kcal,
            rmsd_lb: p.rmsd_lb,
            rmsd_ub: p.rmsd_ub,
            cnn_score: None,
            cnn_affinity_pk: None,
            coords_centered: p.coords_centered,
        })
        .collect())
}

/// Parses multi-record standalone GNINA `.sdf` output extracting heavy-atom 3D coordinates,
/// `minimizedAffinity`, `CNNscore`, and `CNNaffinity` (pK) per pose.
pub(crate) fn parse_gnina_output_sdf(
    sdf_text: &str,
    expected_heavy: usize,
    centroid: [f64; 3],
) -> Result<Vec<ParsedFamilyPose>, CoreError> {
    let mut poses = Vec::new();
    for raw_block in sdf_text.split("$$$$") {
        let block = raw_block.trim_matches(|c| c == '\r' || c == '\n');
        if block.trim().is_empty() {
            continue;
        }
        let lines: Vec<&str> = block.lines().collect();
        if lines.len() < 5 {
            continue;
        }
        let counts_line = lines[3];
        let atom_count = counts_line
            .get(0..3)
            .and_then(|s| s.trim().parse::<usize>().ok())
            .or_else(|| {
                counts_line
                    .split_whitespace()
                    .next()
                    .and_then(|s| s.parse::<usize>().ok())
            })
            .ok_or_else(|| CoreError::ExternalBinaryFailed {
                message: "Malformed GNINA output SDF counts line".to_string(),
                detail: Some(counts_line.to_string()),
            })?;
        if lines.len() < 4 + atom_count {
            return Err(CoreError::ExternalBinaryFailed {
                message: "Truncated GNINA output SDF atom block".to_string(),
                detail: None,
            });
        }

        let mut coords_centered = Vec::with_capacity(expected_heavy * 3);
        let mut heavy_count = 0usize;
        for atom_line in &lines[4..4 + atom_count] {
            let parsed_tuple = if atom_line.len() >= 34 {
                let x = atom_line[0..10].trim().parse::<f64>();
                let y = atom_line[10..20].trim().parse::<f64>();
                let z = atom_line[20..30].trim().parse::<f64>();
                let elem = atom_line[31..34.min(atom_line.len())].trim();
                match (x, y, z) {
                    (Ok(x), Ok(y), Ok(z)) => Some((x, y, z, elem.to_string())),
                    _ => None,
                }
            } else {
                None
            };
            let (x, y, z, elem) = match parsed_tuple {
                Some(v) => v,
                None => {
                    let parts: Vec<&str> = atom_line.split_whitespace().collect();
                    if parts.len() < 4 {
                        continue;
                    }
                    let Ok(x) = parts[0].parse::<f64>() else { continue };
                    let Ok(y) = parts[1].parse::<f64>() else { continue };
                    let Ok(z) = parts[2].parse::<f64>() else { continue };
                    (x, y, z, parts[3].to_string())
                }
            };
            if elem.eq_ignore_ascii_case("H") || elem.eq_ignore_ascii_case("D") {
                continue;
            }
            heavy_count += 1;
            coords_centered.push((x - centroid[0]) as f32);
            coords_centered.push((y - centroid[1]) as f32);
            coords_centered.push((z - centroid[2]) as f32);
        }

        if heavy_count != expected_heavy {
            return Err(CoreError::ExternalBinaryFailed {
                message: format!(
                    "GNINA output SDF heavy atom count mismatch: expected {expected_heavy}, got {heavy_count}"
                ),
                detail: None,
            });
        }

        // Parse SD data tags (`> <CNNscore>`, `> <CNNaffinity>`, `> <minimizedAffinity>`)
        let mut minimized_affinity: Option<f32> = None;
        let mut cnn_score: Option<f32> = None;
        let mut cnn_affinity_pk: Option<f32> = None;

        let mut i = 4 + atom_count;
        while i < lines.len() {
            let trimmed = lines[i].trim();
            if trimmed.starts_with('>') {
                if let (Some(lt), Some(gt)) = (trimmed.find('<'), trimmed.rfind('>')) {
                    if gt > lt + 1 {
                        let tag = trimmed[lt + 1..gt].trim().to_ascii_lowercase();
                        let val_line = lines.get(i + 1).map(|s| s.trim()).unwrap_or("");
                        if let Ok(val) = val_line.parse::<f32>() {
                            if val.is_finite() {
                                match tag.as_str() {
                                    "minimizedaffinity" | "vina_score" | "affinity" => {
                                        minimized_affinity = Some(val);
                                    }
                                    "cnnscore" | "cnn_score" => {
                                        cnn_score = Some(val);
                                    }
                                    "cnnaffinity" | "cnn_affinity" => {
                                        cnn_affinity_pk = Some(val);
                                    }
                                    _ => {}
                                }
                            }
                        }
                    }
                }
            }
            i += 1;
        }

        let native_score = minimized_affinity.unwrap_or(0.0);
        let affinity_kcal = if let Some(pk) = cnn_affinity_pk.filter(|v| v.is_finite() && *v > 0.0) {
            ((-1.364 * pk) * 100.0).round() / 100.0
        } else {
            native_score
        };

        poses.push(ParsedFamilyPose {
            affinity_kcal,
            native_score,
            rmsd_lb: 0.0,
            rmsd_ub: 0.0,
            cnn_score,
            cnn_affinity_pk,
            coords_centered,
        });
    }

    if poses.is_empty() {
        return Err(CoreError::ExternalBinaryFailed {
            message: "GNINA produced zero binding poses in output SDF".to_string(),
            detail: None,
        });
    }

    // Compute RMSD relative to pose 0 so table columns stay populated cleanly.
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

fn run_family_subprocess_with_progress<F>(
    resolved: &ResolvedManagedEngine,
    engine_label: &str,
    raw_args: &[String],
    timeout_secs: u64,
    started_at: Instant,
    cancel_flag: Option<&std::sync::atomic::AtomicBool>,
    mut on_progress: F,
) -> Result<(), CoreError>
where
    F: FnMut(DockingProgressEvent),
{
    let (launch_bin, launch_args): (PathBuf, Vec<String>) = match resolved.execution_mode {
        EngineExecutionMode::Native => (resolved.binary_path.clone(), raw_args.to_vec()),
        EngineExecutionMode::Wsl2 => {
            let wsl_bin = win_to_wsl_path(&resolved.binary_path.display().to_string())?;
            let wsl_args = build_wsl_exec_args(
                resolved.wsl_distro.as_deref(),
                &wsl_bin,
                raw_args,
            )?;
            (PathBuf::from("wsl.exe"), wsl_args)
        }
        EngineExecutionMode::Unavailable => {
            return Err(CoreError::UnavailableKiteBinary(format!(
                "{engine_label} execution mode is unavailable on this host"
            )));
        }
    };

    let bin_str = launch_bin.display().to_string();
    let mut cmd = configure_kite_command(&launch_bin, &launch_args, None);
    cmd.stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut child = cmd.spawn().map_err(|e| {
        if matches!(e.kind(), ErrorKind::NotFound | ErrorKind::PermissionDenied) {
            CoreError::UnavailableKiteBinary(format!(
                "failed to launch {engine_label} binary {bin_str:?}: {e}"
            ))
        } else {
            CoreError::ExternalBinaryFailed {
                message: format!("failed to execute {engine_label} binary {bin_str:?}: {e}"),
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

    let deadline = Instant::now() + Duration::from_secs(timeout_secs.max(1));
    let mut last_reported_pct = 10u8;
    let status = loop {
        let stars = star_count.load(Ordering::Relaxed);
        let pct = (10 + ((stars.min(51) * 82) / 51)) as u8;
        if pct > last_reported_pct {
            last_reported_pct = pct;
            on_progress(DockingProgressEvent {
                percent: pct,
                stage: format!("{engine_label} search"),
                elapsed_ms: started_at.elapsed().as_millis() as u64,
                detail: None,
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
                        message: format!("{engine_label} timed out after {timeout_secs}s"),
                        detail: (!err_tail.is_empty()).then_some(err_tail),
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
                    message: format!("failed waiting on {engine_label}: {e}"),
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
            message: format!("{engine_label} exited with status {:?}", status.code()),
            detail,
        });
    }

    Ok(())
}

pub(crate) fn resolve_family_binary(
    core: &StudioCore,
    pipeline: ApexPipeline,
    spec_exec: &kite_proto::ExecutionConfig,
) -> Result<ResolvedManagedEngine, CoreError> {
    let engine_id = EngineId::from_pipeline(pipeline);
    let explicit = spec_exec
        .engine_bin_path
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    core.engine_manager()
        .resolve_engine_binary(engine_id, explicit, core.bundled_bin_dir())
}

#[allow(clippy::too_many_arguments)]
fn build_gnina_cli_args(
    rec_path: &Path,
    lig_path: &Path,
    out_sdf: &Path,
    grid_box: &GridBox,
    exhaustiveness: u32,
    num_modes: u32,
    cpu: u32,
    seed: u64,
    compute_device: ComputeDevice,
    exec_mode: EngineExecutionMode,
) -> Result<Vec<String>, CoreError> {
    let mut args = vec![
        "-r".to_string(),
        format_path_for_exec(rec_path, exec_mode)?,
        "-l".to_string(),
        format_path_for_exec(lig_path, exec_mode)?,
        "--center_x".to_string(),
        format!("{:.4}", grid_box.center[0]),
        "--center_y".to_string(),
        format!("{:.4}", grid_box.center[1]),
        "--center_z".to_string(),
        format!("{:.4}", grid_box.center[2]),
        "--size_x".to_string(),
        format!("{:.4}", grid_box.size[0]),
        "--size_y".to_string(),
        format!("{:.4}", grid_box.size[1]),
        "--size_z".to_string(),
        format!("{:.4}", grid_box.size[2]),
        "--exhaustiveness".to_string(),
        exhaustiveness.to_string(),
        "--num_modes".to_string(),
        num_modes.to_string(),
        "--cpu".to_string(),
        cpu.to_string(),
        "-o".to_string(),
        format_path_for_exec(out_sdf, exec_mode)?,
    ];
    if seed > 0 {
        let clamped_seed = i32::try_from(seed).unwrap_or(i32::MAX);
        args.push("--seed".to_string());
        args.push(clamped_seed.to_string());
    }
    if compute_device == ComputeDevice::Cpu {
        args.push("--no_gpu".to_string());
    }
    Ok(args)
}

/// Runs single-ligand docking through `QuickVina 2`, `QuickVina-W`, `smina`, or `Standalone GNINA`.
pub(crate) fn run_vina_family_docking_with_progress<F>(
    core: &StudioCore,
    spec: &DockingJobSpec,
    mut on_progress: F,
) -> Result<DockingJobResult, CoreError>
where
    F: FnMut(DockingProgressEvent),
{
    let start = Instant::now();
    let label = engine_display_name(spec.pipeline);
    if spec.prep.flexible_side_chains.mode != FlexibleSideChainMode::Rigid {
        return Err(CoreError::InvalidDockingConfig {
            field: "prep.flexible_side_chains".to_string(),
            reason: "Flexible receptor side chains (--flex) are supported in single-receptor AutoDock Vina docking; batch screening requires rigid receptor mode".to_string(),
        });
    }

    let is_gnina = spec.pipeline == ApexPipeline::GninaStandalone;

    on_progress(DockingProgressEvent {
        percent: 2,
        stage: format!("Preparing receptor & ligand for {label}"),
        elapsed_ms: 0,
        detail: None,
    });

    let resolved = resolve_family_binary(core, spec.pipeline, &spec.execution)?;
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

    let temp_guard = TempDirGuard::create("kite_studio_vina_family")?;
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
    let scoring_sf = if spec.pipeline == ApexPipeline::Smina
        && spec.scoring.scoring_function == ScoringFunction::Vinardo
    {
        ScoringFunction::Vinardo
    } else {
        ScoringFunction::VinaEmpirical
    };
    let source_tag = engine_source_tag(spec.pipeline, scoring_sf);

    let (rec_staged_path, lig_staged_path, config_txt_opt, parsed_poses, poses_pdbqt_opt, raw_sdf_opt) =
        if is_gnina {
            let rec_pdb = temp_guard.path.join("receptor.pdb");
            let lig_sdf = temp_guard.path.join("ligand.sdf");
            let out_sdf = temp_guard.path.join("poses.sdf");
            write_filtered_receptor_pdb(&rec_pdb, &target.inputs, target.complex.centroid)?;
            let eff_charges = effective_formal_charges_for_sdf(
                target.formal_charges.as_deref(),
                target.complex.ligand_atoms.len(),
                &spec.prep.ligand.atom_charge_overrides,
            );
            write_ligand_kekule_sdf_with_meta(
                &lig_sdf,
                &target.mol_name,
                &target.complex.ligand_atoms,
                &target.inputs.ligand_bonds,
                target.explicit_orders.as_deref(),
                target.complex.centroid,
                None,
                SdfWriteMeta {
                    bond_stereos: target.bond_stereos.as_deref(),
                    formal_charges: eff_charges.as_deref(),
                    atom_parities: target.atom_parities.as_deref(),
                    raw_coords_exact: target.exact_world_coords.as_deref(),
                    source_dim_code: target.source_dim_code.as_deref(),
                    explicit_h: Some(&target.explicit_h),
                },
            )?;

            on_progress(DockingProgressEvent {
                percent: 8,
                stage: format!("Launching {label}"),
                elapsed_ms: start.elapsed().as_millis() as u64,
                detail: None,
            });

            let args = build_gnina_cli_args(
                &rec_pdb,
                &lig_sdf,
                &out_sdf,
                &spec.grid_box,
                spec.exhaustiveness,
                num_modes,
                cpu,
                spec.seed,
                spec.runtime.compute_device,
                resolved.execution_mode,
            )?;
            let cancel_flag = core.current_single_dock_cancel_flag();
            run_family_subprocess_with_progress(
                &resolved,
                label,
                &args,
                spec.execution.timeout_secs,
                start,
                cancel_flag.as_deref(),
                &mut on_progress,
            )?;

            on_progress(DockingProgressEvent {
                percent: 95,
                stage: "Parsing GNINA SDF poses & CNN scores".to_string(),
                elapsed_ms: start.elapsed().as_millis() as u64,
                detail: None,
            });

            let sdf_out = fs::read_to_string(&out_sdf).map_err(|e| {
                CoreError::ExternalBinaryFailed {
                    message: format!("GNINA did not write output SDF: {e}"),
                    detail: None,
                }
            })?;
            let parsed = parse_gnina_output_sdf(
                &sdf_out,
                target.complex.ligand_atoms.len(),
                target.complex.centroid,
            )?;
            (rec_pdb, lig_sdf, None, parsed, None, Some(sdf_out))
        } else {
            let rec_pdbqt = temp_guard.path.join("receptor.pdbqt");
            let lig_pdbqt = temp_guard.path.join("ligand.pdbqt");
            let cfg_path = temp_guard.path.join("config.txt");
            let out_pdbqt = temp_guard.path.join("poses.pdbqt");

            if let Some(ref payload) = spec.prepared_inputs.vina_receptor_pdbqt {
                // Strip trailing/standalone `END` records that Vina 1.1.2-derived parsers
                // (QuickVina 2, QuickVina-W, smina) reject with "Unknown or inappropriate tag".
                let sanitized: String = payload
                    .content
                    .lines()
                    .filter(|line| line.trim() != "END")
                    .map(|line| format!("{line}\n"))
                    .collect();
                fs::write(&rec_pdbqt, sanitized).map_err(|source| {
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

            let config_txt = write_family_config_txt(
                &cfg_path,
                spec.pipeline,
                &spec.grid_box,
                scoring_sf,
                spec.exhaustiveness,
                num_modes,
                cpu,
                spec.seed,
            )?;

            on_progress(DockingProgressEvent {
                percent: 8,
                stage: format!("Launching {label}"),
                elapsed_ms: start.elapsed().as_millis() as u64,
                detail: None,
            });

            let args = vec![
                "--receptor".to_string(),
                format_path_for_exec(&rec_pdbqt, resolved.execution_mode)?,
                "--ligand".to_string(),
                format_path_for_exec(&lig_pdbqt, resolved.execution_mode)?,
                "--config".to_string(),
                format_path_for_exec(&cfg_path, resolved.execution_mode)?,
                "--out".to_string(),
                format_path_for_exec(&out_pdbqt, resolved.execution_mode)?,
            ];
            let cancel_flag = core.current_single_dock_cancel_flag();
            run_family_subprocess_with_progress(
                &resolved,
                label,
                &args,
                spec.execution.timeout_secs,
                start,
                cancel_flag.as_deref(),
                &mut on_progress,
            )?;

            on_progress(DockingProgressEvent {
                percent: 95,
                stage: format!("Parsing {label} poses & interactions"),
                elapsed_ms: start.elapsed().as_millis() as u64,
                detail: None,
            });

            let pdbqt_out_text = fs::read_to_string(&out_pdbqt).map_err(|e| {
                CoreError::ExternalBinaryFailed {
                    message: format!("{label} did not write output PDBQT: {e}"),
                    detail: None,
                }
            })?;
            let parsed = parse_vina_family_pdbqt(
                &pdbqt_out_text,
                target.complex.ligand_atoms.len(),
                heavy_order_opt.as_deref(),
                target.complex.centroid,
            )?;
            (
                rec_pdbqt,
                lig_pdbqt,
                Some(config_txt),
                parsed,
                Some(pdbqt_out_text),
                None,
            )
        };

    let rec_staged_bytes = fs::read(&rec_staged_path).unwrap_or_default();
    let lig_staged_bytes = fs::read(&lig_staged_path).unwrap_or_default();
    let (formal_charge_sum, stereo_bonds_preserved) = if is_gnina {
        audit_staged_sdf_metadata(&lig_staged_bytes)
    } else {
        let fc = effective_formal_charges_for_sdf(
            target.formal_charges.as_deref(),
            target.complex.ligand_atoms.len(),
            &spec.prep.ligand.atom_charge_overrides,
        )
        .map(|c| c.iter().map(|&v| i32::from(v)).sum())
        .unwrap_or(0);
        let st = target
            .bond_stereos
            .as_ref()
            .map(|s| s.iter().filter(|&&v| v != 0).count())
            .unwrap_or(0);
        (fc, st)
    };
    let prep_audit = InputPrepAudit {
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
    for (idx, fp) in parsed_poses.into_iter().enumerate() {
        if !spec.export_all_poses && idx >= spec.num_modes as usize {
            break;
        }
        let hbond_count = analyze_interactions_on_parsed(
            &target.complex,
            &target.metals,
            Some(&fp.coords_centered),
        )
        .iter()
        .filter(|r| r.kind == InteractionKind::HydrogenBond)
        .count();
        let ligand_efficiency = (((-fp.affinity_kcal) / n_heavy) * 1000.0).round() / 1000.0;
        let (crystal_rmsd_angstrom, crystal_rmsd_raw_angstrom) =
            if let Some(ref c_coords) = crystal_coords {
                let (sym, raw) = crate::compute_crystal_redocking_rmsd(
                    c_coords,
                    &fp.coords_centered,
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
            &fp.coords_centered,
        ));
        let rank_num = (idx as u32) + 1;
        poses.push(DockingPoseRow {
            pose_id: rank_num,
            affinity_kcal: fp.affinity_kcal,
            rmsd_lb: fp.rmsd_lb,
            rmsd_ub: fp.rmsd_ub,
            ligand_efficiency,
            hbond_count,
            coords_centered: fp.coords_centered,
            source_engine: source_tag.to_string(),
            engine_rank: rank_num,
            consensus_score: fp.cnn_score.unwrap_or(fp.affinity_kcal),
            cnn_rank: fp.cnn_score.map(|_| rank_num),
            cnn_score: fp.cnn_score,
            cnn_affinity_pk: fp.cnn_affinity_pk,
            native_score: Some(fp.native_score),
            pool_index: None,
            model_scores: None,
            model_affinities_pk: None,
            breakdown: Some(ScoreBreakdown::default()),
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
    let top1_cnn_score = poses.first().and_then(|p| p.cnn_score);
    let top1_cnn_affinity_pk = poses.first().and_then(|p| p.cnn_affinity_pk);

    let sdf_text = match raw_sdf_opt {
        Some(raw) => raw,
        None => build_vina_multi_pose_sdf(
            &temp_guard.path,
            &target.mol_name,
            &target.complex,
            &target.inputs.ligand_bonds,
            target.explicit_orders.as_deref(),
            source_tag,
            &poses,
        )?,
    };

    let mut results_csv =
        String::from("pose_id,source_engine,affinity_kcal,native_score,cnn_score,cnn_affinity_pk,rmsd_lb,rmsd_ub,ligand_efficiency,hbond_count\n");
    let mut results_txt = format!(
        "# {label} Docking Results\n# Engine: {} ({source_tag})\n# Exhaustiveness: {} | CPU: {cpu} | Seed: {}\n\n",
        resolved.version, spec.exhaustiveness, spec.seed
    );
    for p in &poses {
        results_csv.push_str(&format!(
            "{},{},{:.3},{},{},{},{:.3},{:.3},{:.3},{}\n",
            p.pose_id,
            source_tag,
            p.affinity_kcal,
            p.native_score.map(|v| format!("{v:.3}")).unwrap_or_default(),
            p.cnn_score.map(|v| format!("{v:.4}")).unwrap_or_default(),
            p.cnn_affinity_pk.map(|v| format!("{v:.3}")).unwrap_or_default(),
            p.rmsd_lb,
            p.rmsd_ub,
            p.ligand_efficiency,
            p.hbond_count
        ));
        results_txt.push_str(&format!(
            "Mode {:>2}: {:>7.3} kcal/mol  rmsd_lb={:.3}  LE={:.3}  HB={}\n",
            p.pose_id, p.affinity_kcal, p.rmsd_lb, p.ligand_efficiency, p.hbond_count
        ));
    }

    let cites = engine_citations(spec.pipeline, scoring_sf);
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
        "engine": source_tag,
        "pipeline": spec.pipeline,
        "binary_version": resolved.version,
        "execution_mode": resolved.execution_mode,
        "exhaustiveness": spec.exhaustiveness,
        "cpu_workers": cpu,
        "seed": spec.seed,
        "pose_count": pool_size,
        "elapsed_seconds": (elapsed_ms as f64) / 1000.0,
    }))
    .ok();

    let mut pool_counts = BTreeMap::new();
    pool_counts.insert(source_tag.to_string(), pool_size);
    let backend_label = match resolved.execution_mode {
        EngineExecutionMode::Wsl2 => format!("wsl2 ({cpu} {label} threads)"),
        _ => {
            if is_gnina && spec.runtime.compute_device != ComputeDevice::Cpu {
                format!("auto ({label}, {cpu} CPU threads)")
            } else {
                format!("cpu ({cpu} {label} threads)")
            }
        }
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
        engine_mode: format!("{source_tag}:{}", resolved.execution_mode_tag()),
        pipeline: spec.pipeline,
        grid_box: spec.grid_box.clone(),
        ligand_centroid: [
            target.complex.centroid[0] as f32,
            target.complex.centroid[1] as f32,
            target.complex.centroid[2] as f32,
        ],
        poses,
        profile: spec.profile,
        scoring_function: scoring_sf,
        compute_backend: backend_label,
        binary_path: clean_display_path(&resolved.binary_path),
        binary_version: resolved.version,
        cnn_device: if is_gnina {
            match spec.runtime.compute_device {
                ComputeDevice::Cpu => "cpu".to_string(),
                ComputeDevice::Cuda => "cuda".to_string(),
                ComputeDevice::Auto => "auto".to_string(),
            }
        } else {
            "cpu".to_string()
        },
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
        top1_cnn_score,
        top1_cnn_affinity_pk,
        active_engines: vec![source_tag.to_string()],
        citations: cites,
        artifacts: Some(ApexRunArtifacts {
            results_txt: Some(results_txt),
            results_csv: Some(results_csv),
            poses_sdf: Some(sdf_text),
            poses_pdbqt: poses_pdbqt_opt,
            complex_top1_pdb,
            run_json,
            pocket_text: config_txt_opt,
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

trait ExecutionModeTag {
    fn execution_mode_tag(&self) -> &'static str;
}

impl ExecutionModeTag for ResolvedManagedEngine {
    fn execution_mode_tag(&self) -> &'static str {
        match self.execution_mode {
            EngineExecutionMode::Native => "native",
            EngineExecutionMode::Wsl2 => "wsl2",
            EngineExecutionMode::Unavailable => "unavailable",
        }
    }
}

struct FamilyBatchItem<'a> {
    orig_idx: usize,
    stored: &'a crate::registry::StoredLigand,
    lig_complex: ParsedComplex,
    heavy_index_order: Option<Vec<usize>>,
    lig_input_path: PathBuf,
    out_path: PathBuf,
}

/// Runs multi-ligand batch (and multi-protein campaign) screening through `QuickVina 2`,
/// `QuickVina-W`, `smina`, or `Standalone GNINA`.
pub(crate) fn run_vina_family_batch_docking<F>(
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

    let label = engine_display_name(spec.pipeline);
    if spec.prep.flexible_side_chains.mode != FlexibleSideChainMode::Rigid {
        return Err(CoreError::InvalidDockingConfig {
            field: "prep.flexible_side_chains".to_string(),
            reason: "Flexible receptor side chains (--flex) are supported in single-receptor AutoDock Vina docking; batch screening requires rigid receptor mode".to_string(),
        });
    }

    let is_gnina = spec.pipeline == ApexPipeline::GninaStandalone;
    let resolved = resolve_family_binary(core, spec.pipeline, &spec.execution)?;
    let temp_guard = TempDirGuard::create("kite_studio_vina_family_batch")?;

    let base_inputs = PreppedDockingInputs {
        complex_id: snapshot.base_report.complex_id.clone(),
        ligand_atoms: Vec::new(),
        ligand_bonds: Vec::new(),
        ligand_torsions: Vec::new(),
        receptor_atoms: snapshot.receptor_atoms.clone(),
        flexible_hinges: snapshot.flexible_hinges.clone(),
        prep_report: snapshot.base_report.clone(),
    };

    let rec_path = if is_gnina {
        let p = temp_guard.path.join("receptor.pdb");
        write_filtered_receptor_pdb(&p, &base_inputs, bundle.complex.centroid)?;
        p
    } else {
        let p = temp_guard.path.join("receptor.pdbqt");
        write_vina_receptor_pdbqt(&p, &base_inputs, bundle.complex.centroid)?;
        p
    };

    let total_ligands = stored_ligands.len();
    let logical_cpus = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(4);
    let max_workers: usize = if is_gnina && spec.runtime.compute_device != ComputeDevice::Cpu {
        1
    } else {
        spec.parallel_jobs
            .filter(|&j| j > 0)
            .map(|j| (j as usize).min(4))
            .unwrap_or_else(|| (logical_cpus / 2).clamp(1, 4))
            .min(total_ligands.max(1))
    };
    let cpus_per_worker = if spec.runtime.threads > 0 {
        spec.runtime.threads.clamp(1, 64)
    } else {
        (logical_cpus / max_workers).clamp(1, 32) as u32
    };

    let scoring_sf = if spec.pipeline == ApexPipeline::Smina
        && spec.scoring.scoring_function == ScoringFunction::Vinardo
    {
        ScoringFunction::Vinardo
    } else {
        ScoringFunction::VinaEmpirical
    };
    let source_tag = engine_source_tag(spec.pipeline, scoring_sf);
    let num_modes = if spec.export_all_poses {
        50
    } else {
        spec.num_modes.clamp(1, 500)
    };
    let cfg_path = temp_guard.path.join("config.txt");
    if !is_gnina {
        write_family_config_txt(
            &cfg_path,
            spec.pipeline,
            &spec.grid_box,
            scoring_sf,
            spec.exhaustiveness,
            num_modes,
            cpus_per_worker,
            spec.seed,
        )?;
    }

    let mut harvested: BTreeMap<usize, BatchLigandResult> = BTreeMap::new();
    let mut work_items: Vec<FamilyBatchItem<'_>> = Vec::with_capacity(total_ligands);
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

                if is_gnina {
                    let lig_sdf = temp_guard.path.join(format!("lig_{orig_idx}.sdf"));
                    let out_sdf = temp_guard.path.join(format!("out_{orig_idx}.sdf"));
                    let eff_charges = effective_formal_charges_for_sdf(
                        (!stored.parsed.formal_charges.is_empty())
                            .then_some(stored.parsed.formal_charges.as_slice()),
                        lig_complex.ligand_atoms.len(),
                        &spec.prep.ligand.atom_charge_overrides,
                    );
                    if let Err(err) = write_ligand_kekule_sdf_with_meta(
                        &lig_sdf,
                        &stored.item.name,
                        &lig_complex.ligand_atoms,
                        &lig_inputs.ligand_bonds,
                        explicit_orders,
                        bundle.complex.centroid,
                        None,
                        SdfWriteMeta {
                            bond_stereos: (!stored.parsed.bond_stereos.is_empty())
                                .then_some(stored.parsed.bond_stereos.as_slice()),
                            formal_charges: eff_charges.as_deref(),
                            atom_parities: (!stored.parsed.atom_parities.is_empty())
                                .then_some(stored.parsed.atom_parities.as_slice()),
                            raw_coords_exact: Some(&placed.exact_world_coords),
                            source_dim_code: (!stored.parsed.source_dim_code.is_empty())
                                .then_some(stored.parsed.source_dim_code.as_str()),
                            explicit_h: Some(&placed.explicit_h_centered),
                        },
                    ) {
                        failed_ligands += 1;
                        harvested.insert(
                            orig_idx,
                            failed_item_result(
                                stored,
                                t0.elapsed().as_millis() as u64,
                                err.to_string(),
                                None,
                            ),
                        );
                        continue;
                    }
                    work_items.push(FamilyBatchItem {
                        orig_idx,
                        stored,
                        lig_complex,
                        heavy_index_order: None,
                        lig_input_path: lig_sdf,
                        out_path: out_sdf,
                    });
                } else {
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
                            failed_item_result(
                                stored,
                                t0.elapsed().as_millis() as u64,
                                msg,
                                None,
                            ),
                        );
                        continue;
                    }
                    let lig_pdbqt = temp_guard.path.join(format!("lig_{orig_idx}.pdbqt"));
                    let out_pdbqt = temp_guard.path.join(format!("out_{orig_idx}.pdbqt"));
                    fs::write(&lig_pdbqt, &lig_gen.pdbqt_text).map_err(|source| {
                        working_dir_io_error("Write staged batch ligand PDBQT", &lig_pdbqt, source)
                    })?;
                    work_items.push(FamilyBatchItem {
                        orig_idx,
                        stored,
                        lig_complex,
                        heavy_index_order: Some(lig_gen.heavy_index_order),
                        lig_input_path: lig_pdbqt,
                        out_path: out_pdbqt,
                    });
                }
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

    let queue_idx = AtomicUsize::new(0);
    let (res_tx, res_rx) = std::sync::mpsc::channel::<(usize, BatchLigandResult)>();
    let progress_cb = Mutex::new(&mut on_progress);
    let completed_counter = AtomicUsize::new(completed_ligands);
    let failed_counter = AtomicUsize::new(failed_ligands);

    std::thread::scope(|s| {
        for _ in 0..max_workers {
            let q = &queue_idx;
            let items = &work_items;
            let tx = res_tx.clone();
            let cf = &cancel_flag;
            let res_ref = &resolved;
            let rec_p = &rec_path;
            let cfg_p = &cfg_path;
            let pcb = &progress_cb;
            let comp_c = &completed_counter;
            let fail_c = &failed_counter;
            s.spawn(move || loop {
                let idx = q.fetch_add(1, Ordering::Relaxed);
                if idx >= items.len() {
                    break;
                }
                let item = &items[idx];
                if cf.load(Ordering::Relaxed)
                    || batch_start.elapsed().as_secs() >= spec.execution.timeout_secs.max(1)
                {
                    let r = skipped_item_result(item.stored, "Cancelled or batch timeout reached");
                    let _ = tx.send((item.orig_idx, r));
                    continue;
                }
                let item_t0 = Instant::now();
                let args_res = if is_gnina {
                    build_gnina_cli_args(
                        rec_p,
                        &item.lig_input_path,
                        &item.out_path,
                        &spec.grid_box,
                        spec.exhaustiveness,
                        num_modes,
                        cpus_per_worker,
                        spec.seed,
                        spec.runtime.compute_device,
                        res_ref.execution_mode,
                    )
                } else {
                    match (
                        format_path_for_exec(rec_p, res_ref.execution_mode),
                        format_path_for_exec(&item.lig_input_path, res_ref.execution_mode),
                        format_path_for_exec(cfg_p, res_ref.execution_mode),
                        format_path_for_exec(&item.out_path, res_ref.execution_mode),
                    ) {
                        (Ok(r), Ok(l), Ok(c), Ok(o)) => Ok(vec![
                            "--receptor".to_string(),
                            r,
                            "--ligand".to_string(),
                            l,
                            "--config".to_string(),
                            c,
                            "--out".to_string(),
                            o,
                        ]),
                        (Err(e), _, _, _) | (_, Err(e), _, _) | (_, _, Err(e), _) | (_, _, _, Err(e)) => {
                            Err(e)
                        }
                    }
                };
                let rem_timeout = spec
                    .execution
                    .timeout_secs
                    .saturating_sub(batch_start.elapsed().as_secs())
                    .max(5);
                let run_res = args_res.and_then(|args| {
                    run_family_subprocess_with_progress(
                        res_ref,
                        label,
                        &args,
                        rem_timeout,
                        item_t0,
                        None,
                        |_| {},
                    )
                });
                let item_ms = item_t0.elapsed().as_millis() as u64;
                let item_result = match run_res {
                    Err(err) => {
                        fail_c.fetch_add(1, Ordering::Relaxed);
                        failed_item_result(item.stored, item_ms, err.to_string(), None)
                    }
                    Ok(()) => {
                        let parsed_res = fs::read_to_string(&item.out_path)
                            .map_err(|e| CoreError::ExternalBinaryFailed {
                                message: format!("failed reading {label} output: {e}"),
                                detail: None,
                            })
                            .and_then(|txt| {
                                if is_gnina {
                                    parse_gnina_output_sdf(
                                        &txt,
                                        item.lig_complex.ligand_atoms.len(),
                                        bundle.complex.centroid,
                                    )
                                } else {
                                    parse_vina_family_pdbqt(
                                        &txt,
                                        item.lig_complex.ligand_atoms.len(),
                                        item.heavy_index_order.as_deref(),
                                        bundle.complex.centroid,
                                    )
                                }
                            });
                        match parsed_res {
                            Err(err) => {
                                fail_c.fetch_add(1, Ordering::Relaxed);
                                failed_item_result(item.stored, item_ms, err.to_string(), None)
                            }
                            Ok(parsed_poses) => {
                                let n_heavy = item.lig_complex.ligand_atoms.len().max(1) as f32;
                                let mut pose_rows = Vec::with_capacity(parsed_poses.len());
                                for (pi, fp) in parsed_poses.into_iter().enumerate() {
                                    if !spec.export_all_poses && pi >= spec.num_modes as usize {
                                        break;
                                    }
                                    let hb = analyze_interactions_on_parsed(
                                        &item.lig_complex,
                                        metals,
                                        Some(&fp.coords_centered),
                                    )
                                    .iter()
                                    .filter(|r| r.kind == InteractionKind::HydrogenBond)
                                    .count();
                                    let le =
                                        (((-fp.affinity_kcal) / n_heavy) * 1000.0).round() / 1000.0;
                                    let rank_num = (pi as u32) + 1;
                                    pose_rows.push(DockingPoseRow {
                                        pose_id: rank_num,
                                        affinity_kcal: fp.affinity_kcal,
                                        rmsd_lb: fp.rmsd_lb,
                                        rmsd_ub: fp.rmsd_ub,
                                        ligand_efficiency: le,
                                        hbond_count: hb,
                                        coords_centered: fp.coords_centered,
                                        source_engine: source_tag.to_string(),
                                        engine_rank: rank_num,
                                        consensus_score: fp.cnn_score.unwrap_or(fp.affinity_kcal),
                                        cnn_rank: fp.cnn_score.map(|_| rank_num),
                                        cnn_score: fp.cnn_score,
                                        cnn_affinity_pk: fp.cnn_affinity_pk,
                                        native_score: Some(fp.native_score),
                                        pool_index: None,
                                        model_scores: None,
                                        model_affinities_pk: None,
                                        breakdown: Some(ScoreBreakdown::default()),
                                        crystal_rmsd_angstrom: None,
                                        crystal_rmsd_raw_angstrom: None,
                                        ..Default::default()
                                    });
                                }
                                if let Some(best) = pose_rows.first() {
                                    comp_c.fetch_add(1, Ordering::Relaxed);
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
                                        best_cnn_score: best.cnn_score,
                                        best_cnn_affinity_pk: best.cnn_affinity_pk,
                                        best_native_score: best.native_score,
                                        best_ligand_efficiency: Some(best.ligand_efficiency),
                                        best_hbond_count: best.hbond_count,
                                        best_source_engine: source_tag.to_string(),
                                        pose_count: pose_rows.len(),
                                        elapsed_ms: item_ms,
                                        poses: pose_rows,
                                        log_tail: None,
                                        error: None,
                                        ..Default::default()
                                    }
                                } else {
                                    fail_c.fetch_add(1, Ordering::Relaxed);
                                    failed_item_result(
                                        item.stored,
                                        item_ms,
                                        format!("no valid {label} poses produced"),
                                        None,
                                    )
                                }
                            }
                        }
                    }
                };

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

    let results = finalize_batch_results(harvested);
    let job_status = if was_cancelled {
        BatchJobStatus::Cancelled
    } else if completed_ligands == 0 && failed_ligands > 0 {
        BatchJobStatus::Failed
    } else {
        BatchJobStatus::Completed
    };

    let report = BatchDockingReport {
        batch_id: batch_id.to_string(),
        complex_id: bundle.complex.summary.id.clone(),
        status: job_status,
        engine_mode: format!("{source_tag}:{}", resolved.execution_mode_tag()),
        pipeline: spec.pipeline,
        binary_path: clean_display_path(&resolved.binary_path),
        binary_version: resolved.version,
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

    #[test]
    fn parses_gnina_output_sdf_with_cnn_scores_and_skips_hydrogens() {
        let sdf = "\
mol_pose_1
  gnina 1.3

  3  2  0  0  0  0  0  0  0  0999 V2000
   10.5000   20.2500   30.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   11.5000   20.2500   30.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
   12.0000   20.2500   30.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  2  3  1  0  0  0  0
M  END
> <minimizedAffinity>
-8.45

> <CNNscore>
0.9123

> <CNNaffinity>
7.50

$$$$
mol_pose_2
  gnina 1.3

  2  1  0  0  0  0  0  0  0  0999 V2000
   11.5000   21.2500   30.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   12.5000   21.2500   30.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
M  END
> <minimizedAffinity>
-7.10

> <CNNscore>
0.7420

> <CNNaffinity>
6.20

$$$$
";
        let poses = parse_gnina_output_sdf(sdf, 2, [10.0, 20.0, 30.0])
            .expect("parse GNINA SDF");
        assert_eq!(poses.len(), 2);
        assert_eq!(poses[0].cnn_score, Some(0.9123));
        assert_eq!(poses[0].cnn_affinity_pk, Some(7.50));
        assert_eq!(poses[0].native_score, -8.45);
        assert!((poses[0].affinity_kcal - (-10.23)).abs() < 0.02);
        assert_eq!(poses[0].coords_centered, vec![0.5, 0.25, 0.0, 1.5, 0.25, 0.0]);
        assert!(poses[1].rmsd_lb > 1.0);
    }

    #[test]
    fn parses_smina_minimized_affinity_pdbqt_output() {
        let pdbqt = "\
MODEL 1
REMARK minimizedAffinity -9.125
ROOT
ATOM      1  C1  LIG     1      10.500  20.000  30.000  1.00  0.00    +0.000 C
ENDROOT
ENDMDL
";
        let poses = parse_vina_family_pdbqt(pdbqt, 1, None, [10.0, 20.0, 30.0])
            .expect("parse smina pdbqt");
        assert_eq!(poses.len(), 1);
        assert!((poses[0].affinity_kcal - (-9.125)).abs() < 0.001);
        assert_eq!(poses[0].coords_centered, vec![0.5, 0.0, 0.0]);
    }
}
