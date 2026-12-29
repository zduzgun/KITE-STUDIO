//! Orchestrator for user-toggled custom combinations of the five KITE Apex search components
//! (`KITE3`, `QVina2`, `GNINA`, `KITE-GA`, and `KITE2` Boltz-2 RePaint AtomDiffusion).
//!
//! Every enabled component runs through its genuine underlying binary (`dock --mode hop/cruise/soar`,
//! `kite dock-native`, `gnina-original`, `qvina2`, and/or `kite-apex-plus-aff apex-support`).
//! Pooled poses are optionally scored on a unified 3-CNN ONNX scale (`kite score`) when a classic
//! `kite` binary is available, and optionally rescored via Boltz-2 GPU Affinity when enabled.

use std::collections::BTreeMap;
use std::fs;
use std::sync::atomic::Ordering;
use std::time::Instant;

use kite_proto::{
    ApexPipeline, ApexRunArtifacts, ApexScoreMode, ApexScoreRequest, ApexSupportRequest,
    BatchDockingReport, BatchItemStatus, BatchJobStatus, BatchLigandResult, BatchProgressEvent,
    DockingJobResult, DockingJobSpec, DockingPoseRow, DockingProgressEvent, InlineFilePayload,
    KiteProfile, PocketFormat, ScoringFunction, SearchComponentConfig,
};

use crate::apex::commands::apex_support::run_apex_support_docking_only;
use crate::apex::commands::diagnostics::run_apex_score_impl;
use crate::apex::commands::rescore::rescore_docking_job_result;
use crate::apex::discovery::{resolve_affinity_binary, resolve_classic_kite_binary};
use crate::apex::external::{
    clean_display_path, resolve_single_dock_target, run_docking_job_external_with_progress,
};
use crate::apex::vina::VinaBatchRunInput;
use crate::apex::vina_family::run_vina_family_docking_with_progress;
use crate::apex::writers::{write_multi_pose_kekule_sdf, write_pocket_file, TempDirGuard};
use crate::{compute_rmsd_ub_and_lb, CoreError, StudioCore};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum CustomSubRun {
    NamedDock(KiteProfile),
    DockNative,
    GninaOriginal,
    QuickVina2,
    Kite2Diffusion,
}

impl CustomSubRun {
    pub(crate) const fn label(self) -> &'static str {
        match self {
            Self::NamedDock(KiteProfile::Hop) => "KITE-GA (hop)",
            Self::NamedDock(KiteProfile::Cruise) => "QVina2 + KITE-GA (cruise)",
            Self::NamedDock(KiteProfile::Soar) => "QVina2 + GNINA + KITE-GA (soar)",
            Self::NamedDock(KiteProfile::Apex) => "KITE Apex 4-engine",
            Self::NamedDock(KiteProfile::ApexPlus) => "KITE Apex+ 5-engine",
            Self::NamedDock(KiteProfile::Custom) => "Custom",
            Self::DockNative => "KITE3 physical search (dock-native)",
            Self::GninaOriginal => "GNINA physics + 3-CNN (gnina-original)",
            Self::QuickVina2 => "QuickVina 2 standalone (qvina2)",
            Self::Kite2Diffusion => "KITE2 Boltz-2 RePaint AtomDiffusion (apex-support)",
        }
    }
}

/// Deterministically decomposes any non-empty subset of the 5 KITE Apex search components
/// into the minimal list of real CLI sub-runs.
pub(crate) fn plan_custom_subruns(search: SearchComponentConfig) -> Vec<CustomSubRun> {
    if let Some(named) = search.matching_named_profile() {
        return vec![CustomSubRun::NamedDock(named)];
    }

    let need_kite3 = search.kite3_grid_lbfgs;
    let mut need_qvina2 = search.qvina_mc_bfgs;
    let mut need_gnina = search.gnina_physics_search;
    let need_kite_ga = search.kite_ga_chemplp;
    let need_kite2 = search.kite2_diffusion;

    let mut plan = Vec::new();
    if need_qvina2 && need_gnina && need_kite_ga {
        plan.push(CustomSubRun::NamedDock(KiteProfile::Soar));
        need_qvina2 = false;
        need_gnina = false;
    } else if need_qvina2 && need_kite_ga {
        plan.push(CustomSubRun::NamedDock(KiteProfile::Cruise));
        need_qvina2 = false;
    } else if need_kite_ga {
        plan.push(CustomSubRun::NamedDock(KiteProfile::Hop));
    }

    if need_kite3 {
        plan.push(CustomSubRun::DockNative);
    }
    if need_gnina {
        plan.push(CustomSubRun::GninaOriginal);
    }
    if need_qvina2 {
        plan.push(CustomSubRun::QuickVina2);
    }
    if need_kite2 {
        plan.push(CustomSubRun::Kite2Diffusion);
    }
    plan
}

fn map_three_cnn_values(models: &[String], values: &BTreeMap<String, f32>) -> Option<[f32; 3]> {
    let mut out = Vec::with_capacity(3);
    for name in models {
        if let Some(&v) = values.get(name) {
            out.push(v);
        }
    }
    if out.len() < 3 {
        out.clear();
        for &v in values.values().take(3) {
            out.push(v);
        }
    }
    if out.len() >= 3 {
        Some([out[0], out[1], out[2]])
    } else {
        None
    }
}

fn heavy_atom_rmsd(a: &[f32], b: &[f32]) -> f32 {
    if a.len() != b.len() || a.len() < 3 {
        return f32::INFINITY;
    }
    let n = a.len() / 3;
    let mut sum_sq = 0.0f64;
    for i in 0..n {
        let dx = f64::from(a[i * 3]) - f64::from(b[i * 3]);
        let dy = f64::from(a[i * 3 + 1]) - f64::from(b[i * 3 + 1]);
        let dz = f64::from(a[i * 3 + 2]) - f64::from(b[i * 3 + 2]);
        sum_sq += dx * dx + dy * dy + dz * dz;
    }
    (sum_sq / (n as f64)).sqrt() as f32
}

/// Runs a custom user-selected subset of KITE Apex search components (including solo `KITE2`,
/// solo `KITE3`, solo `QVina2`, solo `GNINA`, or any 2/3/4-engine mix).
pub(crate) fn run_custom_component_docking_with_progress<F>(
    core: &StudioCore,
    spec: &DockingJobSpec,
    mut on_progress: F,
) -> Result<DockingJobResult, CoreError>
where
    F: FnMut(DockingProgressEvent),
{
    let plan = plan_custom_subruns(spec.search);
    if plan.is_empty() {
        return Err(CoreError::InvalidDockingConfig {
            field: "search".to_string(),
            reason: "select at least one search component (KITE3, QVina2, GNINA, KITE-GA, or KITE2)"
                .to_string(),
        });
    }

    // Fast path: exact match to one of the 5 native single-command presets.
    if plan.len() == 1 {
        if let CustomSubRun::NamedDock(named) = plan[0] {
            let mut forwarded = spec.clone();
            forwarded.profile = named;
            return run_docking_job_external_with_progress(core, &forwarded, on_progress);
        }
    }

    let start = Instant::now();
    let wants_affinity = spec.affinity.as_ref().is_some_and(|a| a.enabled);
    if wants_affinity {
        let _ = resolve_affinity_binary(None, core.bundled_bin_dir())?;
    }

    let enabled_names = spec.search.enabled_engine_names();
    on_progress(DockingProgressEvent {
        percent: 2,
        stage: format!("Custom ensemble: {}", enabled_names.join(" + ")),
        elapsed_ms: 0,
        detail: Some(format!("{} sub-engine step(s)", plan.len())),
    });

    let target = resolve_single_dock_target(
        core,
        &spec.complex_id,
        spec.ligand_id.as_deref(),
        &spec.prep,
        &spec.grid_box,
    )?;

    let total_steps = plan.len();
    let mut pooled_poses: Vec<DockingPoseRow> = Vec::new();
    let mut last_bin_path = String::new();
    let mut last_bin_version = String::new();
    let mut last_audit = None;
    let mut last_cnn_device = String::new();
    let mut last_backend = String::new();
    let mut any_redocking = false;
    let session = core.capture_project_session();

    for (idx, step) in plan.iter().copied().enumerate() {
        let pct_start = 5 + ((idx * 65) / total_steps) as u8;
        let pct_span = (65 / total_steps).max(8) as u8;
        on_progress(DockingProgressEvent {
            percent: pct_start,
            stage: format!("Step {}/{}: {}", idx + 1, total_steps, step.label()),
            elapsed_ms: start.elapsed().as_millis() as u64,
            detail: None,
        });

        let mut step_result = match step {
            CustomSubRun::NamedDock(named) => {
                let mut sub = spec.clone();
                sub.profile = named;
                sub.affinity = None;
                run_docking_job_external_with_progress(core, &sub, |mut ev| {
                    ev.percent = pct_start + ((u16::from(ev.percent) * u16::from(pct_span)) / 100) as u8;
                    ev.stage = format!("[{}/{}] {}", idx + 1, total_steps, ev.stage);
                    on_progress(ev);
                })?
            }
            CustomSubRun::DockNative => {
                let mut sub = spec.clone();
                sub.pipeline = ApexPipeline::DockNative;
                sub.profile = KiteProfile::Apex;
                sub.affinity = None;
                let mut res = run_docking_job_external_with_progress(core, &sub, |mut ev| {
                    ev.percent = pct_start + ((u16::from(ev.percent) * u16::from(pct_span)) / 100) as u8;
                    ev.stage = format!("[{}/{}] {}", idx + 1, total_steps, ev.stage);
                    on_progress(ev);
                })?;
                for p in &mut res.poses {
                    p.source_engine = "kite3".to_string();
                }
                res
            }
            CustomSubRun::GninaOriginal => {
                let mut sub = spec.clone();
                sub.pipeline = ApexPipeline::GninaOriginal;
                sub.profile = KiteProfile::Apex;
                sub.affinity = None;
                let mut res = run_docking_job_external_with_progress(core, &sub, |mut ev| {
                    ev.percent = pct_start + ((u16::from(ev.percent) * u16::from(pct_span)) / 100) as u8;
                    ev.stage = format!("[{}/{}] {}", idx + 1, total_steps, ev.stage);
                    on_progress(ev);
                })?;
                for p in &mut res.poses {
                    p.source_engine = "gnina".to_string();
                }
                res
            }
            CustomSubRun::QuickVina2 => {
                let mut sub = spec.clone();
                sub.pipeline = ApexPipeline::QuickVina2;
                sub.profile = KiteProfile::Cruise;
                sub.affinity = None;
                let mut res = run_vina_family_docking_with_progress(core, &sub, |mut ev| {
                    ev.percent = pct_start + ((u16::from(ev.percent) * u16::from(pct_span)) / 100) as u8;
                    ev.stage = format!("[{}/{}] {}", idx + 1, total_steps, ev.stage);
                    on_progress(ev);
                })
                .map_err(|err| match err {
                    CoreError::UnavailableKiteBinary(msg) => CoreError::UnavailableKiteBinary(format!(
                        "Standalone QVina2 requires QuickVina 2 installed (install it in Step 3 Engines, or also enable KITE-GA to run Cruise via KITE Apex). Detail: {msg}"
                    )),
                    other => other,
                })?;
                for p in &mut res.poses {
                    p.source_engine = "qvina2".to_string();
                }
                res
            }
            CustomSubRun::Kite2Diffusion => {
                let aff_cfg = spec.affinity.clone().unwrap_or_default();
                let req = ApexSupportRequest {
                    complex_id: spec.complex_id.clone(),
                    ligand_id: spec.ligand_id.clone(),
                    grid_box: spec.grid_box.clone(),
                    prep: spec.prep.clone(),
                    kite_bin_path: spec.execution.kite_bin_path.clone(),
                    weights_path: aff_cfg.weights_path.clone(),
                    seed: Some(aff_cfg.affinity_seed.unwrap_or(spec.seed)),
                    rescore_with_affinity: false,
                    affinity: aff_cfg,
                    runtime: Some(spec.runtime.clone()),
                };
                let computed = run_apex_support_docking_only(core, &req, &session, |mut ev| {
                    ev.percent = pct_start + ((u16::from(ev.percent) * u16::from(pct_span)) / 100) as u8;
                    ev.stage = format!("[{}/{}] {}", idx + 1, total_steps, ev.stage);
                    on_progress(ev);
                })?;
                computed.dock_result
            }
        };

        if last_bin_path.is_empty() && !step_result.binary_path.is_empty() {
            last_bin_path = step_result.binary_path.clone();
            last_bin_version = step_result.binary_version.clone();
        }
        if last_audit.is_none() {
            last_audit = step_result.input_prep_audit.take();
        }
        if last_cnn_device.is_empty() && !step_result.cnn_device.is_empty() {
            last_cnn_device = step_result.cnn_device.clone();
        }
        if last_backend.is_empty() && !step_result.compute_backend.is_empty() {
            last_backend = step_result.compute_backend.clone();
        }
        any_redocking |= step_result.is_redocking;
        pooled_poses.extend(step_result.poses);
    }

    if pooled_poses.is_empty() {
        return Err(CoreError::ExternalBinaryFailed {
            message: format!(
                "custom search ({}) produced zero valid poses",
                enabled_names.join(" + ")
            ),
            detail: None,
        });
    }

    // Deduplicate cross-engine near-identical poses (< 0.50 A heavy-atom RMSD).
    let mut deduped: Vec<DockingPoseRow> = Vec::with_capacity(pooled_poses.len());
    for pose in pooled_poses {
        let is_dup = deduped.iter().any(|existing| {
            existing.source_engine != pose.source_engine
                && heavy_atom_rmsd(&existing.coords_centered, &pose.coords_centered) < 0.50
        });
        if !is_dup {
            deduped.push(pose);
        }
    }

    // Stage unified multi-pose SDF and run 3-CNN ONNX scoring when any pose lacks CNN scores
    // and a classic `kite` binary supporting `kite score` is installed.
    let temp_guard = TempDirGuard::create("kite_studio_custom_pool")?;
    let merged_sdf_path = temp_guard.path.join("custom_pool.sdf");
    write_multi_pose_kekule_sdf(
        &merged_sdf_path,
        &target.mol_name,
        &target.complex.ligand_atoms,
        &target.inputs.ligand_bonds,
        target.explicit_orders.as_deref(),
        target.complex.centroid,
        &deduped,
    )?;
    let merged_sdf_text = fs::read_to_string(&merged_sdf_path).unwrap_or_default();

    let needs_cnn_score = deduped.iter().any(|p| p.cnn_score.is_none());
    let mut scored_with_cnn = deduped.iter().all(|p| p.cnn_score.is_some());
    if needs_cnn_score && !merged_sdf_text.trim().is_empty() {
        if let Some(classic_bin) = resolve_classic_kite_binary(spec.execution.kite_bin_path.as_deref()) {
            on_progress(DockingProgressEvent {
                percent: 76,
                stage: format!("Scoring {} custom poses with 3-CNN ensemble", deduped.len()),
                elapsed_ms: start.elapsed().as_millis() as u64,
                detail: None,
            });
            let score_req = ApexScoreRequest {
                complex_id: spec.complex_id.clone(),
                ligand_id: spec.ligand_id.clone(),
                mode: ApexScoreMode::Score,
                centered_ligand_coords: None,
                poses_sdf: Some(InlineFilePayload {
                    filename: "custom_pool.sdf".to_string(),
                    content: merged_sdf_text.clone(),
                }),
                receptor_pdbqt: None,
                prep: spec.prep.clone(),
                kite_bin_path: Some(clean_display_path(&classic_bin.path)),
                runtime: spec.runtime.clone(),
            };
            if let Ok(score_rep) = run_apex_score_impl(core, score_req) {
                if !score_rep.cnn_device.is_empty() {
                    last_cnn_device = score_rep.cnn_device.clone();
                }
                for sp in score_rep.poses {
                    let idx = sp.pose_index.saturating_sub(1);
                    if let Some(row) = deduped.get_mut(idx) {
                        row.cnn_score = Some(sp.cnn_score);
                        row.cnn_affinity_pk = Some(sp.cnn_affinity_pk);
                        row.consensus_score = sp.cnn_score;
                        if row.affinity_kcal == 0.0 && sp.cnn_affinity_pk.is_finite() {
                            row.affinity_kcal = (-1.364 * sp.cnn_affinity_pk * 100.0).round() / 100.0;
                            let n_heavy = target.complex.ligand_atoms.len().max(1) as f32;
                            row.ligand_efficiency =
                                (((-row.affinity_kcal) / n_heavy) * 1000.0).round() / 1000.0;
                        }
                        if let Some(scores_arr) =
                            map_three_cnn_values(&score_rep.models, &sp.model_scores)
                        {
                            row.model_scores = Some(scores_arr);
                        }
                        if let Some(affs_arr) =
                            map_three_cnn_values(&score_rep.models, &sp.model_affinities_pk)
                        {
                            row.model_affinities_pk = Some(affs_arr);
                        }
                    }
                }
                scored_with_cnn = deduped.iter().any(|p| p.cnn_score.is_some());
            }
        }
    }

    if scored_with_cnn {
        deduped.sort_by(|a, b| {
            let ca = a.cnn_score.unwrap_or(-1.0);
            let cb = b.cnn_score.unwrap_or(-1.0);
            cb.total_cmp(&ca)
                .then_with(|| a.affinity_kcal.total_cmp(&b.affinity_kcal))
        });
    } else if enabled_names.len() > 1 {
        deduped.sort_by(|a, b| a.affinity_kcal.total_cmp(&b.affinity_kcal));
    }

    let candidate_pool_size = deduped.len();
    if !spec.export_all_poses {
        deduped.truncate(spec.num_modes as usize);
    }

    let ref_coords = deduped[0].coords_centered.clone();
    for (idx, row) in deduped.iter_mut().enumerate() {
        let rank_num = (idx + 1) as u32;
        row.pose_id = rank_num;
        if scored_with_cnn && row.cnn_score.is_some() {
            row.cnn_rank = Some(rank_num);
        }
        let (lb, ub) =
            compute_rmsd_ub_and_lb(&ref_coords, &row.coords_centered, &target.complex.ligand_atoms);
        row.rmsd_lb = lb;
        row.rmsd_ub = ub;
    }

    // Rewrite final ranked multi-pose SDF so downstream exports & Boltz-2 rescore match pose_id 1..N.
    let final_sdf_path = temp_guard.path.join("final_custom_poses.sdf");
    write_multi_pose_kekule_sdf(
        &final_sdf_path,
        &target.mol_name,
        &target.complex.ligand_atoms,
        &target.inputs.ligand_bonds,
        target.explicit_orders.as_deref(),
        target.complex.centroid,
        &deduped,
    )?;
    let final_sdf_text = fs::read_to_string(&final_sdf_path).ok();
    let (_, pocket_text) = write_pocket_file(&temp_guard.path, &spec.grid_box, PocketFormat::BoxJson)?;
    let best_crystal = deduped
        .iter()
        .filter_map(|p| p.crystal_rmsd_angstrom)
        .reduce(f32::min);

    let mut result = DockingJobResult {
        complex_id: target.complex.summary.id.clone(),
        ligand_id: spec.ligand_id.clone(),
        engine_mode: format!("kite-custom({})", enabled_names.join("+")),
        pipeline: ApexPipeline::Dock,
        binary_path: last_bin_path,
        binary_version: last_bin_version,
        profile: KiteProfile::Custom,
        scoring_function: ScoringFunction::ApexConsensus,
        seed: spec.seed,
        grid_box: spec.grid_box.clone(),
        ligand_centroid: [
            target.complex.centroid[0] as f32,
            target.complex.centroid[1] as f32,
            target.complex.centroid[2] as f32,
        ],
        elapsed_ms: start.elapsed().as_millis() as u64,
        is_redocking: any_redocking,
        best_crystal_rmsd_angstrom: best_crystal,
        exported_pose_count: deduped.len(),
        scored_pose_count: deduped.len(),
        candidate_pool_size,
        active_engines: enabled_names,
        cnn_device: if last_cnn_device.is_empty() {
            "cpu".to_string()
        } else {
            last_cnn_device
        },
        compute_backend: if last_backend.is_empty() {
            "cpu".to_string()
        } else {
            last_backend
        },
        input_prep_audit: last_audit,
        poses: deduped,
        artifacts: Some(ApexRunArtifacts {
            poses_sdf: final_sdf_text,
            pocket_text: Some(pocket_text),
            ..Default::default()
        }),
        ..Default::default()
    };

    if let Some(aff) = spec.affinity.as_ref().filter(|a| a.enabled) {
        on_progress(DockingProgressEvent {
            percent: 86,
            stage: "Running Stage 2 Boltz-2 GPU Affinity rescore".to_string(),
            elapsed_ms: start.elapsed().as_millis() as u64,
            detail: None,
        });
        rescore_docking_job_result(core, &mut result, aff, None, &spec.prep)?;
    }

    on_progress(DockingProgressEvent {
        percent: 100,
        stage: "Complete".to_string(),
        elapsed_ms: start.elapsed().as_millis() as u64,
        detail: None,
    });
    Ok(result)
}

/// Runs multi-ligand batch screening for `KiteProfile::Custom` by dispatching each ligand through
/// [`run_custom_component_docking_with_progress`] (without per-ligand Boltz-2 so Stage-B runs cleanly).
pub(crate) fn run_custom_batch_docking<F>(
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
        stored_ligands,
        spec,
        batch_id,
        cancel_flag,
        batch_start,
        ..
    } = input;

    let enabled_names = spec.search.enabled_engine_names();
    let total_ligands = stored_ligands.len();
    let mut completed_ligands = 0usize;
    let mut failed_ligands = 0usize;
    let mut results: Vec<BatchLigandResult> = Vec::with_capacity(total_ligands);
    let mut last_bin_path = String::new();
    let mut last_bin_version = String::new();

    for stored in stored_ligands {
        if cancel_flag.load(Ordering::Relaxed) {
            break;
        }
        on_progress(BatchProgressEvent {
            batch_id: batch_id.to_string(),
            status: BatchJobStatus::Running,
            total_ligands,
            completed_ligands,
            failed_ligands,
            current_ligand_id: Some(stored.item.ligand_id.clone()),
            current_ligand_name: Some(stored.item.name.clone()),
            latest_result: None,
            elapsed_ms: batch_start.elapsed().as_millis() as u64,
        });

        let item_t0 = Instant::now();
        let single_spec = DockingJobSpec {
            complex_id: spec.complex_id.clone(),
            ligand_id: Some(stored.item.ligand_id.clone()),
            grid_box: spec.grid_box.clone(),
            pipeline: ApexPipeline::Dock,
            num_modes: spec.num_modes,
            export_all_poses: spec.export_all_poses,
            exhaustiveness: spec.exhaustiveness,
            seed: spec.seed,
            profile: KiteProfile::Custom,
            search: spec.search,
            scoring: spec.scoring,
            runtime: spec.runtime.clone(),
            prep: spec.prep.clone(),
            prepared_inputs: Default::default(),
            execution: spec.execution.clone(),
            affinity: None,
        };

        let item_row = match run_custom_component_docking_with_progress(core, &single_spec, |_| {})
        {
            Ok(dock_res) => {
                if last_bin_path.is_empty() && !dock_res.binary_path.is_empty() {
                    last_bin_path = dock_res.binary_path.clone();
                    last_bin_version = dock_res.binary_version.clone();
                }
                if let Some(best) = dock_res.poses.first() {
                    completed_ligands += 1;
                    BatchLigandResult {
                        rank: 0,
                        ligand_id: stored.item.ligand_id.clone(),
                        ligand_name: stored.item.name.clone(),
                        source_file: stored.item.source_file.clone(),
                        format: stored.item.format,
                        status: BatchItemStatus::Completed,
                        heavy_atom_count: stored.item.heavy_atom_count,
                        rotatable_bonds: stored.item.rotatable_bonds,
                        molecular_weight: stored.item.molecular_weight,
                        best_affinity_kcal: Some(best.affinity_kcal),
                        best_cnn_score: best.cnn_score,
                        best_cnn_affinity_pk: best.cnn_affinity_pk,
                        best_native_score: best.native_score,
                        best_ligand_efficiency: Some(best.ligand_efficiency),
                        best_hbond_count: best.hbond_count,
                        best_source_engine: best.source_engine.clone(),
                        pose_count: dock_res.poses.len(),
                        elapsed_ms: item_t0.elapsed().as_millis() as u64,
                        poses: dock_res.poses,
                        log_tail: None,
                        error: None,
                        ..Default::default()
                    }
                } else {
                    failed_ligands += 1;
                    BatchLigandResult {
                        rank: 0,
                        ligand_id: stored.item.ligand_id.clone(),
                        ligand_name: stored.item.name.clone(),
                        source_file: stored.item.source_file.clone(),
                        format: stored.item.format,
                        status: BatchItemStatus::Failed,
                        heavy_atom_count: stored.item.heavy_atom_count,
                        rotatable_bonds: stored.item.rotatable_bonds,
                        molecular_weight: stored.item.molecular_weight,
                        elapsed_ms: item_t0.elapsed().as_millis() as u64,
                        error: Some("custom component docking produced zero poses".to_string()),
                        ..Default::default()
                    }
                }
            }
            Err(err) => {
                failed_ligands += 1;
                BatchLigandResult {
                    rank: 0,
                    ligand_id: stored.item.ligand_id.clone(),
                    ligand_name: stored.item.name.clone(),
                    source_file: stored.item.source_file.clone(),
                    format: stored.item.format,
                    status: BatchItemStatus::Failed,
                    heavy_atom_count: stored.item.heavy_atom_count,
                    rotatable_bonds: stored.item.rotatable_bonds,
                    molecular_weight: stored.item.molecular_weight,
                    elapsed_ms: item_t0.elapsed().as_millis() as u64,
                    error: Some(err.to_string()),
                    ..Default::default()
                }
            }
        };

        results.push(item_row.clone());
        on_progress(BatchProgressEvent {
            batch_id: batch_id.to_string(),
            status: BatchJobStatus::Running,
            total_ligands,
            completed_ligands,
            failed_ligands,
            current_ligand_id: Some(stored.item.ligand_id.clone()),
            current_ligand_name: Some(stored.item.name.clone()),
            latest_result: Some(item_row),
            elapsed_ms: batch_start.elapsed().as_millis() as u64,
        });
    }

    // Rank completed hits by CNN score (descending) when present, else affinity (ascending).
    results.sort_by(|a, b| {
        let a_ok = a.status == BatchItemStatus::Completed;
        let b_ok = b.status == BatchItemStatus::Completed;
        b_ok.cmp(&a_ok).then_with(|| {
            match (a.best_cnn_score, b.best_cnn_score) {
                (Some(ca), Some(cb)) => cb.total_cmp(&ca),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => a
                    .best_affinity_kcal
                    .unwrap_or(f32::INFINITY)
                    .total_cmp(&b.best_affinity_kcal.unwrap_or(f32::INFINITY)),
            }
        })
    });
    for (idx, r) in results.iter_mut().enumerate() {
        r.rank = if r.status == BatchItemStatus::Completed {
            idx + 1
        } else {
            0
        };
    }

    let job_status = if cancel_flag.load(Ordering::Relaxed) {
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
        engine_mode: format!("kite-custom({})", enabled_names.join("+")),
        pipeline: ApexPipeline::Dock,
        binary_path: last_bin_path,
        binary_version: last_bin_version,
        profile: KiteProfile::Custom,
        scoring_function: ScoringFunction::ApexConsensus,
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
    fn plan_custom_subruns_handles_solo_kite2_named_presets_and_mixed_subsets() {
        // Solo KITE2 -> only Kite2Diffusion!
        let solo_kite2 = SearchComponentConfig {
            kite3_grid_lbfgs: false,
            qvina_mc_bfgs: false,
            gnina_physics_search: false,
            kite_ga_chemplp: false,
            kite2_diffusion: true,
        };
        assert_eq!(plan_custom_subruns(solo_kite2), vec![CustomSubRun::Kite2Diffusion]);

        // Solo KITE3 -> DockNative
        let solo_kite3 = SearchComponentConfig {
            kite3_grid_lbfgs: true,
            qvina_mc_bfgs: false,
            gnina_physics_search: false,
            kite_ga_chemplp: false,
            kite2_diffusion: false,
        };
        assert_eq!(plan_custom_subruns(solo_kite3), vec![CustomSubRun::DockNative]);

        // Solo GNINA -> GninaOriginal
        let solo_gnina = SearchComponentConfig {
            kite3_grid_lbfgs: false,
            qvina_mc_bfgs: false,
            gnina_physics_search: true,
            kite_ga_chemplp: false,
            kite2_diffusion: false,
        };
        assert_eq!(plan_custom_subruns(solo_gnina), vec![CustomSubRun::GninaOriginal]);

        // Solo QVina2 -> QuickVina2
        let solo_qvina = SearchComponentConfig {
            kite3_grid_lbfgs: false,
            qvina_mc_bfgs: true,
            gnina_physics_search: false,
            kite_ga_chemplp: false,
            kite2_diffusion: false,
        };
        assert_eq!(plan_custom_subruns(solo_qvina), vec![CustomSubRun::QuickVina2]);

        // Solo KITE-GA -> NamedDock(Hop)
        let solo_ga = SearchComponentConfig::for_profile(KiteProfile::Hop);
        assert_eq!(
            plan_custom_subruns(solo_ga),
            vec![CustomSubRun::NamedDock(KiteProfile::Hop)]
        );

        // KITE3 + KITE2 -> DockNative + Kite2Diffusion
        let kite3_plus_kite2 = SearchComponentConfig {
            kite3_grid_lbfgs: true,
            qvina_mc_bfgs: false,
            gnina_physics_search: false,
            kite_ga_chemplp: false,
            kite2_diffusion: true,
        };
        assert_eq!(
            plan_custom_subruns(kite3_plus_kite2),
            vec![CustomSubRun::DockNative, CustomSubRun::Kite2Diffusion]
        );

        // QVina2 + GNINA + KITE-GA + KITE2 -> Soar + Kite2Diffusion (minimal decomposition!)
        let soar_plus_kite2 = SearchComponentConfig {
            kite3_grid_lbfgs: false,
            qvina_mc_bfgs: true,
            gnina_physics_search: true,
            kite_ga_chemplp: true,
            kite2_diffusion: true,
        };
        assert_eq!(
            plan_custom_subruns(soar_plus_kite2),
            vec![
                CustomSubRun::NamedDock(KiteProfile::Soar),
                CustomSubRun::Kite2Diffusion
            ]
        );

        // All 5 -> NamedDock(ApexPlus)
        assert_eq!(
            plan_custom_subruns(SearchComponentConfig::for_profile(KiteProfile::ApexPlus)),
            vec![CustomSubRun::NamedDock(KiteProfile::ApexPlus)]
        );
    }
}
