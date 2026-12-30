// SPDX-License-Identifier: Apache-2.0
//! Crash-safe, atomic per-ligand campaign checkpointing & resume (`kite-campaign-checkpoint-v1`).
//!
//! Persists completed `BatchLigandResult` records (with docked poses and Pose Trust reports) to
//! `<checkpoint_dir>/campaign_checkpoint.json` via write-to-temp + atomic `rename`, so sudden power
//! loss, OOM kills, or manual cancellation never corrupt saved progress and resumed runs execute
//! strictly the uncompleted ligands after verifying protocol compatibility.

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

use kite_proto::{
    AffinityMode, ApexPipeline, BatchDockingReport, BatchDockingSpec, BatchItemStatus,
    BatchLigandResult, CampaignCheckpointSummary, GridBox, KiteProfile, MultiProteinBatchSpec,
    PrepConfig, ScoringFunction, CAMPAIGN_CHECKPOINT_SCHEMA_VERSION,
};
use serde::{Deserialize, Serialize};

use crate::apex::prep::PREP_PROTOCOL_VERSION;
use crate::registry::StoredLigand;
use crate::sha256::sha256_hex;
use crate::{current_epoch_ms, CoreError};

pub const CHECKPOINT_FILENAME: &str = "campaign_checkpoint.json";

static TEMP_WRITE_SEQ: AtomicU64 = AtomicU64::new(1);

/// Integrity-checked Stage A auxiliary docking artifacts (`hybrid_candidates.sdf`, `run.json`)
/// persisted alongside checkpoint items so cross-session Hybrid Boltz-2 Stage B resumes receive
/// the exact physical-anchor metadata and hybrid candidate pool produced during Stage A.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PersistedStageAArtifacts {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hybrid_candidates_sdf: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub run_json_raw: Option<String>,
    pub sha256: String,
}

impl PersistedStageAArtifacts {
    pub fn from_raw(
        hybrid_candidates_sdf: Option<String>,
        run_json_raw: Option<String>,
    ) -> Option<Self> {
        let hyb = hybrid_candidates_sdf.filter(|s| !s.trim().is_empty());
        let rj = run_json_raw.filter(|s| !s.trim().is_empty());
        if hyb.is_none() && rj.is_none() {
            return None;
        }
        let sha256 = Self::compute_digest(hyb.as_deref(), rj.as_deref());
        Some(Self {
            hybrid_candidates_sdf: hyb,
            run_json_raw: rj,
            sha256,
        })
    }

    pub fn compute_digest(hyb: Option<&str>, run_json: Option<&str>) -> String {
        let mut buf = Vec::new();
        buf.extend_from_slice(b"stage_a_art_v1|hyb=");
        if let Some(h) = hyb {
            buf.extend_from_slice(h.as_bytes());
        }
        buf.extend_from_slice(b"\0run=");
        if let Some(r) = run_json {
            buf.extend_from_slice(r.as_bytes());
        }
        sha256_hex(&buf)
    }

    pub fn verify(&self, ligand_id: &str) -> Result<(), CoreError> {
        let expected = Self::compute_digest(
            self.hybrid_candidates_sdf.as_deref(),
            self.run_json_raw.as_deref(),
        );
        if !self.sha256.eq_ignore_ascii_case(&expected) {
            return Err(CoreError::InvalidDockingConfig {
                field: "checkpoint".to_string(),
                reason: format!(
                    "Stage A auxiliary artifact SHA-256 mismatch for ligand '{ligand_id}': stored '{}', computed '{expected}'",
                    self.sha256
                ),
            });
        }
        Ok(())
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CheckpointLigandRecord {
    pub ligand_id: String,
    pub fnv1a_hex: String,
    pub result: BatchLigandResult,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub stage_a_artifacts: Option<PersistedStageAArtifacts>,
}

/// Canonical screening-rank sort order identical to `apex::batch::finalize_batch_results`.
pub(crate) fn sort_batch_results_canonical(results: &mut [BatchLigandResult]) {
    results.sort_by(|a, b| {
        let rank_cat = |s: BatchItemStatus| match s {
            BatchItemStatus::Completed => 0u8,
            BatchItemStatus::Running => 1,
            BatchItemStatus::Pending => 2,
            BatchItemStatus::Skipped => 3,
            BatchItemStatus::Failed => 4,
        };
        rank_cat(a.status)
            .cmp(&rank_cat(b.status))
            .then_with(|| match (a.best_cnn_score, b.best_cnn_score) {
                (Some(sa), Some(sb)) => sb.total_cmp(&sa),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => std::cmp::Ordering::Equal,
            })
            .then_with(|| match (a.best_cnn_affinity_pk, b.best_cnn_affinity_pk) {
                (Some(pa), Some(pb)) => pb.total_cmp(&pa),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => std::cmp::Ordering::Equal,
            })
            .then_with(|| match (a.best_affinity_kcal, b.best_affinity_kcal) {
                (Some(aa), Some(ab)) => aa.total_cmp(&ab),
                (Some(_), None) => std::cmp::Ordering::Less,
                (None, Some(_)) => std::cmp::Ordering::Greater,
                (None, None) => std::cmp::Ordering::Equal,
            })
            .then_with(|| a.ligand_id.cmp(&b.ligand_id))
    });
    for (idx, row) in results.iter_mut().enumerate() {
        row.rank = idx + 1;
    }
}

/// Computes the exact number of completed ligands with poses that Stage B is required to score
/// for `spec` (`min(top_n, completed_with_poses)`).
pub(crate) fn expected_stage_b_rescore_count(
    spec: &BatchDockingSpec,
    results: &[BatchLigandResult],
) -> usize {
    let completed_with_poses = results
        .iter()
        .filter(|r| r.status == BatchItemStatus::Completed && !r.poses.is_empty())
        .count();
    if completed_with_poses == 0 {
        return 0;
    }
    let top_n = spec
        .affinity
        .as_ref()
        .and_then(|a| a.top_n_ligands)
        .map(|n| n.max(1) as usize)
        .unwrap_or(completed_with_poses);
    completed_with_poses.min(top_n)
}

fn validate_stage_b_coverage(
    results_in_screening_order: &[BatchLigandResult],
    expected_n: usize,
) -> bool {
    if expected_n == 0 {
        return false;
    }
    let mut selected_scored = 0usize;
    let mut seen_ranks = BTreeSet::new();
    for row in results_in_screening_order {
        if row.status == BatchItemStatus::Completed
            && !row.poses.is_empty()
            && selected_scored < expected_n
        {
            let has_score = row
                .boltz2_hybrid_s_rank
                .or(row.boltz2_best_s_rank)
                .is_some_and(|v| v.is_finite());
            let Some(aff_rank) = row.boltz2_affinity_rank else {
                return false;
            };
            if !has_score || aff_rank == 0 || aff_rank > expected_n || !seen_ranks.insert(aff_rank)
            {
                return false;
            }
            selected_scored += 1;
        }
    }
    selected_scored == expected_n && seen_ranks.len() == expected_n
}

pub fn hybrid_stage_a_artifacts_sufficient(
    spec: &BatchDockingSpec,
    artifacts: Option<&PersistedStageAArtifacts>,
) -> bool {
    let wants_hybrid = spec
        .affinity
        .as_ref()
        .is_some_and(|a| a.enabled && a.mode == AffinityMode::Hybrid);
    if !wants_hybrid {
        return true;
    }
    // Determine artifact requirements from the effective execution path (mirroring `batch.rs`):
    // genuine Custom component pooling (`custom::run_custom_batch_docking`) never emits Stage A
    // `run.json` or `hybrid_candidates.sdf` (Stage B synthesizes `run.json` from docked poses),
    // whereas Custom configs resolving to a named KITE profile execute through the KITE CLI path.
    let effective_profile = if spec.pipeline == ApexPipeline::Dock
        && spec.profile == KiteProfile::Custom
    {
        match spec.search.matching_named_profile() {
            Some(named) => named,
            None => return true,
        }
    } else {
        spec.profile
    };
    let uses_kite_cli = matches!(
        spec.pipeline,
        ApexPipeline::Dock | ApexPipeline::DockNative | ApexPipeline::GninaOriginal
    );
    if !uses_kite_cli {
        return true;
    }
    let Some(art) = artifacts else {
        return false;
    };
    if art.run_json_raw.as_deref().map(str::trim).unwrap_or("").is_empty() {
        return false;
    }
    if spec.pipeline == ApexPipeline::Dock && effective_profile == KiteProfile::ApexPlus {
        return !art
            .hybrid_candidates_sdf
            .as_deref()
            .map(str::trim)
            .unwrap_or("")
            .is_empty();
    }
    true
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CampaignCheckpointFile {
    pub schema_version: String,
    pub kind: String, // "single_batch" | "multi_protein"
    pub protocol_fingerprint_sha256: String,
    #[serde(default)]
    pub complex_ids: Vec<String>,
    pub pipeline: ApexPipeline,
    pub scoring_function: ScoringFunction,
    pub profile: KiteProfile,
    pub seed: u64,
    pub exhaustiveness: u32,
    #[serde(default)]
    pub prep_protocol_version: String,
    pub total_items: usize,
    pub updated_at_ms: u64,
    /// Completed or failed items keyed by `ligand_id` (single_batch) or `<complex_id>::<ligand_id>` (multi_protein).
    #[serde(default)]
    pub items: BTreeMap<String, CheckpointLigandRecord>,
    /// True only when global Stage B Boltz-2 GPU Affinity rescoring has completed over the exact
    /// campaign membership recorded in `stage_b_ligand_ids` and its annotated results are stored in `items`.
    #[serde(default)]
    pub stage_b_completed: bool,
    #[serde(default)]
    pub stage_b_expected_rescored_count: usize,
    #[serde(default)]
    pub stage_b_ligand_ids: Vec<String>,
    #[serde(default)]
    pub boltz2_affinity_enabled: bool,
    #[serde(default)]
    pub boltz2_rescored_count: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub boltz2_gpu_device: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub boltz2_error: Option<String>,
}

/// Validates and resolves a user-supplied checkpoint directory path (rejecting NUL bytes and
/// creating the directory when `create_if_missing` is true).
pub fn resolve_checkpoint_dir(raw: &str, create_if_missing: bool) -> Result<PathBuf, CoreError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.contains('\0') {
        return Err(CoreError::InvalidDockingConfig {
            field: "checkpoint_dir".to_string(),
            reason: "checkpoint_dir must be a non-empty valid directory path".to_string(),
        });
    }
    let dir = PathBuf::from(trimmed);
    if dir.exists() && !dir.is_dir() {
        return Err(CoreError::InvalidDockingConfig {
            field: "checkpoint_dir".to_string(),
            reason: format!("checkpoint_dir '{}' exists and is not a directory", dir.display()),
        });
    }
    if create_if_missing && !dir.exists() {
        fs::create_dir_all(&dir).map_err(|source| CoreError::Io {
            path: dir.display().to_string(),
            source,
        })?;
    }
    Ok(dir)
}

fn norm_f32_bits(v: f32) -> u32 {
    if v == 0.0 {
        0.0_f32.to_bits()
    } else {
        v.to_bits()
    }
}

fn fmt_box(gb: &GridBox) -> String {
    // Exact IEEE-754 bit encoding (zero rounding loss) so sub-millimeter GridBox edits never collide
    format!(
        "{:08x},{:08x},{:08x}|{:08x},{:08x},{:08x}|{:08x}",
        norm_f32_bits(gb.center[0]),
        norm_f32_bits(gb.center[1]),
        norm_f32_bits(gb.center[2]),
        norm_f32_bits(gb.size[0]),
        norm_f32_bits(gb.size[1]),
        norm_f32_bits(gb.size[2]),
        norm_f32_bits(gb.padding_angstrom),
    )
}

fn fmt_prep(prep: &PrepConfig) -> String {
    let serialized = serde_json::to_string(prep).unwrap_or_default();
    format!("{PREP_PROTOCOL_VERSION}|{serialized}")
}

fn fmt_scientific_runtime(rt: &kite_proto::RuntimeConfig) -> String {
    // Exclude non-scientific CPU thread count / resource %, bind EVERY scientific runtime setting
    format!(
        "dev={:?}|cal={}:{}|cnn={}|mmff={}|gpu={:?}|ag={}|nrun={:?}",
        rt.compute_device,
        rt.use_calibration,
        rt.calibration_file.as_deref().unwrap_or(""),
        rt.cnn_model_dir.as_deref().unwrap_or(""),
        rt.mmff94_data_path.as_deref().unwrap_or(""),
        rt.gpu_device_index,
        rt.autogrid_bin_path.as_deref().unwrap_or(""),
        rt.autodock_nrun,
    )
}

/// Computes a deterministic SHA-256 protocol fingerprint for a single-receptor batch run so
/// resuming refuses silently merging results from a different receptor, GridBox, seed, or engine.
pub fn single_batch_protocol_fingerprint(spec: &BatchDockingSpec) -> String {
    single_batch_protocol_fingerprint_with_digests(spec, "", "")
}

/// Computes a deterministic v4 SHA-256 protocol fingerprint binding receptor content SHA-256,
/// complete resolved engine/auxiliary executable & resource digests, exact bit-level GridBox,
/// full scoring/search/runtime/affinity/prep configs, and seed parameters.
pub fn single_batch_protocol_fingerprint_with_digests(
    spec: &BatchDockingSpec,
    receptor_sha256: &str,
    engine_binary_sha256: &str,
) -> String {
    let search_json = serde_json::to_string(&spec.search).unwrap_or_default();
    let scoring_json = serde_json::to_string(&spec.scoring).unwrap_or_default();
    let affinity_json = serde_json::to_string(&spec.affinity).unwrap_or_default();
    let payload = format!(
        "v4|single|complex={}|rec_sha={}|eng_sha={}|pipeline={:?}|profile={:?}|search={search_json}|scoring={scoring_json}|runtime={}|affinity={affinity_json}|seed={}|exh={}|modes={}|box={}|prep={}",
        spec.complex_id.trim().to_ascii_uppercase(),
        receptor_sha256.trim(),
        engine_binary_sha256.trim(),
        spec.pipeline,
        spec.profile,
        fmt_scientific_runtime(&spec.runtime),
        spec.seed,
        spec.exhaustiveness,
        spec.num_modes,
        fmt_box(&spec.grid_box),
        fmt_prep(&spec.prep),
    );
    sha256_hex(payload.as_bytes())
}

/// Computes a deterministic SHA-256 protocol fingerprint for a multi-protein campaign.
pub fn multi_protein_protocol_fingerprint(
    spec: &MultiProteinBatchSpec,
    complex_ids: &[String],
) -> String {
    multi_protein_protocol_fingerprint_with_digests(spec, complex_ids, &[], "")
}

/// Computes a deterministic v4 SHA-256 protocol fingerprint for a multi-protein campaign including
/// per-receptor content digests, resolved engine/auxiliary digests, and complete scientific settings.
pub fn multi_protein_protocol_fingerprint_with_digests(
    spec: &MultiProteinBatchSpec,
    complex_ids: &[String],
    receptor_digests: &[String],
    engine_binary_sha256: &str,
) -> String {
    let joined = complex_ids
        .iter()
        .map(|s| s.trim().to_ascii_uppercase())
        .collect::<Vec<_>>()
        .join(",");
    let joined_digests = receptor_digests.join(",");
    let search_json = serde_json::to_string(&spec.search).unwrap_or_default();
    let scoring_json = serde_json::to_string(&spec.scoring).unwrap_or_default();
    let affinity_json = serde_json::to_string(&spec.affinity).unwrap_or_default();
    let payload = format!(
        "v4|multi|complexes={joined}|rec_shas={joined_digests}|eng_sha={}|pipeline={:?}|profile={:?}|search={search_json}|scoring={scoring_json}|runtime={}|affinity={affinity_json}|seed={}|exh={}|modes={}|prep={}",
        engine_binary_sha256.trim(),
        spec.pipeline,
        spec.profile,
        fmt_scientific_runtime(&spec.runtime),
        spec.seed,
        spec.exhaustiveness,
        spec.num_modes,
        fmt_prep(&spec.prep),
    );
    sha256_hex(payload.as_bytes())
}

/// Durably and atomically writes `checkpoint` to `<dir>/campaign_checkpoint.json` via
/// temporary sibling + `sync_data()` + atomic `rename` + parent-directory `sync_all()` on Unix.
pub fn write_checkpoint_atomic(
    dir: &Path,
    checkpoint: &CampaignCheckpointFile,
) -> Result<PathBuf, CoreError> {
    use std::io::Write;

    if !dir.exists() {
        fs::create_dir_all(dir).map_err(|source| CoreError::Io {
            path: dir.display().to_string(),
            source,
        })?;
    }
    let final_path = dir.join(CHECKPOINT_FILENAME);
    let seq = TEMP_WRITE_SEQ.fetch_add(1, Ordering::Relaxed);
    let pid = std::process::id();
    let tmp_path = dir.join(format!("{CHECKPOINT_FILENAME}.tmp.{pid}.{seq}"));
    let json_bytes = serde_json::to_vec_pretty(checkpoint)?;
    {
        let mut f = fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&tmp_path)
            .map_err(|source| CoreError::Io {
                path: tmp_path.display().to_string(),
                source,
            })?;
        f.write_all(&json_bytes).map_err(|source| CoreError::Io {
            path: tmp_path.display().to_string(),
            source,
        })?;
        f.sync_data().map_err(|source| CoreError::Io {
            path: tmp_path.display().to_string(),
            source,
        })?;
    }
    if let Err(rename_err) = fs::rename(&tmp_path, &final_path) {
        // Windows fallback when destination already exists
        let _ = fs::remove_file(&final_path);
        if let Err(second_err) = fs::rename(&tmp_path, &final_path) {
            let _ = fs::remove_file(&tmp_path);
            return Err(CoreError::Io {
                path: final_path.display().to_string(),
                source: if second_err.raw_os_error().is_some() {
                    second_err
                } else {
                    rename_err
                },
            });
        }
    }
    #[cfg(unix)]
    if let Ok(d) = fs::File::open(dir) {
        let _ = d.sync_all();
    }
    Ok(final_path)
}

/// Loads and validates `<dir>/campaign_checkpoint.json` if it exists.
pub fn load_checkpoint_file(dir: &Path) -> Result<Option<CampaignCheckpointFile>, CoreError> {
    let path = dir.join(CHECKPOINT_FILENAME);
    if !path.is_file() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path).map_err(|source| CoreError::Io {
        path: path.display().to_string(),
        source,
    })?;
    let parsed: CampaignCheckpointFile =
        serde_json::from_str(&raw).map_err(|err| CoreError::InvalidDockingConfig {
            field: "checkpoint_dir".to_string(),
            reason: format!(
                "corrupted or unreadable campaign checkpoint '{}': {err}",
                path.display()
            ),
        })?;
    if parsed.schema_version != CAMPAIGN_CHECKPOINT_SCHEMA_VERSION {
        return Err(CoreError::InvalidDockingConfig {
            field: "checkpoint_dir".to_string(),
            reason: format!(
                "unsupported campaign checkpoint schema '{}' (expected '{CAMPAIGN_CHECKPOINT_SCHEMA_VERSION}')",
                parsed.schema_version
            ),
        });
    }
    Ok(Some(parsed))
}

/// Non-mutating inspection of a checkpoint directory for UI resume discovery.
pub fn inspect_checkpoint_dir(raw_dir: &str) -> Result<Option<CampaignCheckpointSummary>, CoreError> {
    let dir = resolve_checkpoint_dir(raw_dir, false)?;
    let Some(cp) = load_checkpoint_file(&dir)? else {
        return Ok(None);
    };
    let completed = cp
        .items
        .values()
        .filter(|r| r.result.status == BatchItemStatus::Completed)
        .count();
    let failed = cp
        .items
        .values()
        .filter(|r| r.result.status == BatchItemStatus::Failed)
        .count();
    let remaining = cp.total_items.saturating_sub(completed);
    let path_str = dir.join(CHECKPOINT_FILENAME).display().to_string();
    Ok(Some(CampaignCheckpointSummary {
        schema_version: cp.schema_version,
        checkpoint_path: path_str,
        kind: cp.kind,
        protocol_fingerprint_sha256: cp.protocol_fingerprint_sha256,
        complex_ids: cp.complex_ids,
        pipeline: cp.pipeline,
        scoring_function: cp.scoring_function,
        seed: cp.seed,
        exhaustiveness: cp.exhaustiveness,
        total_items: cp.total_items,
        completed_items: completed,
        failed_items: failed,
        remaining_items: remaining,
        updated_at_ms: cp.updated_at_ms,
        can_resume: completed > 0 || failed > 0,
        warning: if remaining == 0 && completed > 0 {
            Some("All items in this checkpoint are already completed; resuming restores cached results without re-docking.".to_string())
        } else {
            None
        },
    }))
}

/// Runtime manager held during a single-receptor batch run when `checkpoint_dir` is configured.
/// Persists each completed/failed item incrementally via `sync_data()` append-only JSONL
/// (`campaign_checkpoint.jsonl`) and writes the atomic summary (`campaign_checkpoint.json`) on flush.
pub struct SingleBatchCheckpointHandle {
    pub dir: PathBuf,
    pub path: PathBuf,
    pub state: CampaignCheckpointFile,
    pub ligand_hashes: BTreeMap<String, String>,
    pub jsonl_log: AppendOnlyCheckpointLog,
}

#[derive(Debug, Clone)]
pub struct StageBCacheMetadata {
    pub boltz2_affinity_enabled: bool,
    pub boltz2_rescored_count: usize,
    pub boltz2_gpu_device: Option<String>,
    pub boltz2_error: Option<String>,
}

pub struct PreparedBatchResume {
    pub handle: Option<SingleBatchCheckpointHandle>,
    pub resumed_results: Vec<BatchLigandResult>,
    pub resumed_stage_a_artifacts: BTreeMap<String, PersistedStageAArtifacts>,
    pub remaining_ligand_ids: Vec<String>,
    /// Present only when `spec.affinity` is enabled AND `campaign_checkpoint.json` already holds a
    /// verified, complete, screening-rank-ordered Stage B rescore for the exact requested `spec.ligand_ids` membership.
    pub stage_b_cached_results: Option<Vec<BatchLigandResult>>,
    pub stage_b_metadata: Option<StageBCacheMetadata>,
}

/// Prepares optional crash-safe checkpointing and resume partitioning for a single-receptor batch run.
pub fn prepare_single_batch_checkpoint(
    spec: &BatchDockingSpec,
    stored_ligands: &[StoredLigand],
) -> Result<PreparedBatchResume, CoreError> {
    prepare_single_batch_checkpoint_with_digests(spec, stored_ligands, "", "")
}

/// Prepares crash-safe append-only JSONL + atomic summary checkpointing bound to exact receptor
/// content SHA-256 and engine binary SHA-256 digests.
pub fn prepare_single_batch_checkpoint_with_digests(
    spec: &BatchDockingSpec,
    stored_ligands: &[StoredLigand],
    receptor_sha256: &str,
    engine_binary_sha256: &str,
) -> Result<PreparedBatchResume, CoreError> {
    let Some(raw_dir) = spec
        .checkpoint_dir
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    else {
        return Ok(PreparedBatchResume {
            handle: None,
            resumed_results: Vec::new(),
            resumed_stage_a_artifacts: BTreeMap::new(),
            remaining_ligand_ids: spec.ligand_ids.clone(),
            stage_b_cached_results: None,
            stage_b_metadata: None,
        });
    };

    let dir = resolve_checkpoint_dir(raw_dir, true)?;
    let fp = single_batch_protocol_fingerprint_with_digests(
        spec,
        receptor_sha256,
        engine_binary_sha256,
    );
    let mut ligand_hashes = BTreeMap::new();
    for s in stored_ligands {
        ligand_hashes.insert(s.item.ligand_id.clone(), s.item.fnv1a_hex.clone());
    }

    let mut resumed_results = Vec::new();
    let mut resumed_stage_a_artifacts: BTreeMap<String, PersistedStageAArtifacts> = BTreeMap::new();
    let mut resumed_ids: BTreeSet<String> = BTreeSet::new();
    let mut seeded_items: BTreeMap<String, CheckpointLigandRecord> = BTreeMap::new();
    let mut stage_b_cached_results: Option<Vec<BatchLigandResult>> = None;
    let mut stage_b_metadata: Option<StageBCacheMetadata> = None;
    let wants_affinity = spec.affinity.as_ref().is_some_and(|a| a.enabled);

    if !spec.resume_from_checkpoint {
        // Fresh run in checkpoint_dir: replace any stale JSONL log from a prior run
        let stale_jsonl = dir.join(CHECKPOINT_JSONL_FILENAME);
        if stale_jsonl.is_file() {
            let _ = fs::remove_file(&stale_jsonl);
        }
    }

    let (mut jsonl_log, recovered_jsonl) = AppendOnlyCheckpointLog::open_or_create(
        &dir,
        &fp,
        receptor_sha256,
        engine_binary_sha256,
        spec.ligand_ids.len(),
    )?;

    if spec.resume_from_checkpoint {
        // 1. Recover durable append-only JSONL records first (covers items written before a crash!)
        //    Strictly validate inner BatchLigandResult payload, ligand_id, and status consistency.
        for s in stored_ligands {
            if let Some(CheckpointLogEntry::Item {
                item_key,
                fnv1a_hex,
                status,
                payload_json,
                stage_a_artifacts,
                ..
            }) = recovered_jsonl.completed.get(&s.item.ligand_id)
            {
                let parsed_res: BatchLigandResult =
                    serde_json::from_str(payload_json).map_err(|e| {
                        CoreError::InvalidDockingConfig {
                            field: "checkpoint".to_string(),
                            reason: format!(
                                "Corrupted committed checkpoint payload for ligand '{item_key}': {e}"
                            ),
                        }
                    })?;
                if parsed_res.ligand_id != s.item.ligand_id {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "checkpoint".to_string(),
                        reason: format!(
                            "Committed checkpoint payload ligand_id '{}' disagrees with outer item_key '{}'",
                            parsed_res.ligand_id, s.item.ligand_id
                        ),
                    });
                }
                let status_matches = (status == "completed"
                    && parsed_res.status == BatchItemStatus::Completed)
                    || (status == "failed" && parsed_res.status == BatchItemStatus::Failed);
                if !status_matches {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "checkpoint".to_string(),
                        reason: format!(
                            "Committed checkpoint status '{status}' disagrees with payload status '{:?}' for ligand '{}'",
                            parsed_res.status, s.item.ligand_id
                        ),
                    });
                }
                if let Some(ref art) = stage_a_artifacts {
                    art.verify(&s.item.ligand_id)?;
                }
                if fnv1a_hex == &s.item.fnv1a_hex {
                    if let Some(ref art) = stage_a_artifacts {
                        resumed_stage_a_artifacts.insert(s.item.ligand_id.clone(), art.clone());
                    }
                    let rec = CheckpointLigandRecord {
                        ligand_id: s.item.ligand_id.clone(),
                        fnv1a_hex: fnv1a_hex.clone(),
                        result: parsed_res.clone(),
                        stage_a_artifacts: stage_a_artifacts.clone(),
                    };
                    seeded_items.insert(s.item.ligand_id.clone(), rec);
                    if parsed_res.status == BatchItemStatus::Completed {
                        resumed_results.push(parsed_res);
                        resumed_ids.insert(s.item.ligand_id.clone());
                    }
                }
            }
        }
        // 2. Also inspect summary JSON checkpoint if present (validating protocol match & preserving Failed records)
        if let Some(existing) = load_checkpoint_file(&dir)? {
            if existing.kind != "single_batch" {
                return Err(CoreError::InvalidDockingConfig {
                    field: "checkpoint_dir".to_string(),
                    reason: format!(
                        "checkpoint in '{}' is kind '{}' (expected 'single_batch')",
                        dir.display(),
                        existing.kind
                    ),
                });
            }
            if existing.protocol_fingerprint_sha256 != fp {
                return Err(CoreError::InvalidDockingConfig {
                    field: "checkpoint_dir".to_string(),
                    reason: "existing campaign checkpoint protocol mismatch (receptor, GridBox, engine, prep, seed, or exhaustiveness differs); start in a new checkpoint folder or match original docking settings".to_string(),
                });
            }
            for s in stored_ligands {
                if let Some(rec) = existing.items.get(&s.item.ligand_id) {
                    if let Some(ref art) = rec.stage_a_artifacts {
                        art.verify(&s.item.ligand_id)?;
                    }
                }
                // Never splice JSON artifacts onto a JSONL-recovered result: each storage layer
                // must supply a coherent `(result, stage_a_artifacts)` pair atomically.
                if seeded_items.contains_key(&s.item.ligand_id) {
                    continue;
                }
                if let Some(rec) = existing.items.get(&s.item.ligand_id) {
                    if rec.fnv1a_hex == s.item.fnv1a_hex {
                        if let Some(ref art) = rec.stage_a_artifacts {
                            resumed_stage_a_artifacts.insert(s.item.ligand_id.clone(), art.clone());
                        }
                        if rec.result.status == BatchItemStatus::Completed {
                            resumed_results.push(rec.result.clone());
                            resumed_ids.insert(s.item.ligand_id.clone());
                            seeded_items.insert(s.item.ligand_id.clone(), rec.clone());
                        } else if rec.result.status == BatchItemStatus::Failed {
                            seeded_items.insert(s.item.ligand_id.clone(), rec.clone());
                        }
                    }
                }
            }
            // Only reuse cached Stage B affinity annotations when the checkpoint recorded complete
            // Stage B coverage over the EXACT same campaign ligand membership and every ligand matches.
            if wants_affinity
                && existing.stage_b_completed
                && existing.boltz2_affinity_enabled
                && existing.boltz2_error.is_none()
                && existing.stage_b_ligand_ids == spec.ligand_ids
            {
                let mut sb_items = Vec::with_capacity(stored_ligands.len());
                let mut all_matched = !stored_ligands.is_empty();
                for s in stored_ligands {
                    if let Some(rec) = existing.items.get(&s.item.ligand_id) {
                        if rec.fnv1a_hex == s.item.fnv1a_hex
                            && rec.result.status == BatchItemStatus::Completed
                        {
                            sb_items.push(rec.result.clone());
                            seeded_items.insert(s.item.ligand_id.clone(), rec.clone());
                        } else {
                            all_matched = false;
                            break;
                        }
                    } else {
                        all_matched = false;
                        break;
                    }
                }
                if all_matched && sb_items.len() == spec.ligand_ids.len() {
                    // Restore exact canonical screening-rank order matching uninterrupted execution
                    sort_batch_results_canonical(&mut sb_items);
                    let expected_n = expected_stage_b_rescore_count(spec, &sb_items);
                    let coverage_ok = expected_n > 0
                        && existing.stage_b_expected_rescored_count == expected_n
                        && existing.boltz2_rescored_count == expected_n
                        && validate_stage_b_coverage(&sb_items, expected_n);
                    if coverage_ok {
                        stage_b_cached_results = Some(sb_items);
                        stage_b_metadata = Some(StageBCacheMetadata {
                            boltz2_affinity_enabled: existing.boltz2_affinity_enabled,
                            boltz2_rescored_count: existing.boltz2_rescored_count,
                            boltz2_gpu_device: existing.boltz2_gpu_device.clone(),
                            boltz2_error: existing.boltz2_error.clone(),
                        });
                    }
                }
            }
        }
        // If Hybrid Stage B is enabled on a KITE CLI pipeline and Stage B is NOT already cached,
        // ensure every resumed Stage A item carries its required Stage A auxiliary artifacts;
        // any item lacking them is invalidated in `jsonl_log` + removed from `seeded_items` and
        // scheduled back into `remaining_ligand_ids` so Stage A durably appends a fresh coherent pair.
        if stage_b_cached_results.is_none() {
            resumed_results.retain(|res| {
                let ok = hybrid_stage_a_artifacts_sufficient(
                    spec,
                    resumed_stage_a_artifacts.get(&res.ligand_id),
                );
                if !ok {
                    resumed_ids.remove(&res.ligand_id);
                    seeded_items.remove(&res.ligand_id);
                    resumed_stage_a_artifacts.remove(&res.ligand_id);
                    jsonl_log.invalidate_completed_key(&res.ligand_id);
                }
                ok
            });
        }
    }

    let remaining_ligand_ids: Vec<String> = spec
        .ligand_ids
        .iter()
        .filter(|id| !resumed_ids.contains(id.as_str()))
        .cloned()
        .collect();
    if !remaining_ligand_ids.is_empty() {
        stage_b_cached_results = None;
        stage_b_metadata = None;
    }

    let (sb_done, sb_expected, sb_ids, b2_en, b2_cnt, b2_gpu, b2_err) =
        if let Some(ref meta) = stage_b_metadata {
            (
                true,
                meta.boltz2_rescored_count,
                spec.ligand_ids.clone(),
                meta.boltz2_affinity_enabled,
                meta.boltz2_rescored_count,
                meta.boltz2_gpu_device.clone(),
                meta.boltz2_error.clone(),
            )
        } else {
            (false, 0, Vec::new(), false, 0, None, None)
        };

    let cp_file = CampaignCheckpointFile {
        schema_version: CAMPAIGN_CHECKPOINT_SCHEMA_VERSION.to_string(),
        kind: "single_batch".to_string(),
        protocol_fingerprint_sha256: fp,
        complex_ids: vec![spec.complex_id.trim().to_ascii_uppercase()],
        pipeline: spec.pipeline,
        scoring_function: spec.scoring.scoring_function,
        profile: spec.profile,
        seed: spec.seed,
        exhaustiveness: spec.exhaustiveness,
        prep_protocol_version: PREP_PROTOCOL_VERSION.to_string(),
        total_items: spec.ligand_ids.len(),
        updated_at_ms: current_epoch_ms(),
        items: seeded_items,
        stage_b_completed: sb_done,
        stage_b_expected_rescored_count: sb_expected,
        stage_b_ligand_ids: sb_ids,
        boltz2_affinity_enabled: b2_en,
        boltz2_rescored_count: b2_cnt,
        boltz2_gpu_device: b2_gpu,
        boltz2_error: b2_err,
    };
    let path = write_checkpoint_atomic(&dir, &cp_file)?;

    Ok(PreparedBatchResume {
        handle: Some(SingleBatchCheckpointHandle {
            dir,
            path,
            state: cp_file,
            ligand_hashes,
            jsonl_log,
        }),
        resumed_results,
        resumed_stage_a_artifacts,
        remaining_ligand_ids,
        stage_b_cached_results,
        stage_b_metadata,
    })
}

impl SingleBatchCheckpointHandle {
    /// Durably appends a single completed or failed ligand outcome (plus optional Stage A
    /// auxiliary artifacts) to `campaign_checkpoint.jsonl` with `sync_data()`.
    pub fn record_item(&mut self, result: &BatchLigandResult) -> Result<(), CoreError> {
        self.record_item_with_artifacts(result, None)
    }

    /// Durably appends a single completed or failed ligand outcome with integrity-checked
    /// Stage A auxiliary artifacts (`hybrid_candidates.sdf`, `run.json`).
    pub fn record_item_with_artifacts(
        &mut self,
        result: &BatchLigandResult,
        stage_a_artifacts: Option<PersistedStageAArtifacts>,
    ) -> Result<(), CoreError> {
        if matches!(
            result.status,
            BatchItemStatus::Pending | BatchItemStatus::Running | BatchItemStatus::Skipped
        ) {
            return Ok(());
        }
        let hash = self
            .ligand_hashes
            .get(&result.ligand_id)
            .cloned()
            .unwrap_or_default();
        let payload_json = serde_json::to_string(result)?;
        let status_str = match result.status {
            BatchItemStatus::Completed => "completed",
            BatchItemStatus::Failed => "failed",
            _ => "other",
        };
        let top1 = result
            .best_affinity_kcal
            .map(|v| format!("{v:.3}"));
        let trust = result
            .poses
            .first()
            .and_then(|p| p.pose_trust.as_ref())
            .map(|t| t.status.clone());
        self.jsonl_log.append_item(CheckpointLogEntry::Item {
            item_key: result.ligand_id.clone(),
            fnv1a_hex: hash.clone(),
            status: status_str.to_string(),
            top1_kcal: top1,
            pose_trust_status: trust,
            payload_json,
            stage_a_artifacts: stage_a_artifacts.clone(),
        })?;
        let preserved_art = stage_a_artifacts.or_else(|| {
            self.state
                .items
                .get(&result.ligand_id)
                .and_then(|prev| prev.stage_a_artifacts.clone())
        });
        self.state.items.insert(
            result.ligand_id.clone(),
            CheckpointLigandRecord {
                ligand_id: result.ligand_id.clone(),
                fnv1a_hex: hash,
                result: result.clone(),
                stage_a_artifacts: preserved_art,
            },
        );
        self.state.updated_at_ms = current_epoch_ms();
        Ok(())
    }

    /// Flushes the complete merged Stage A ligand results into `campaign_checkpoint.json`
    /// (resetting `stage_b_completed = false` so a crash before Stage B completes triggers Stage B on resume).
    pub fn flush_all(&mut self, results: &[BatchLigandResult]) -> Result<(), CoreError> {
        self.flush_all_with_artifacts(results, &BTreeMap::new())
    }

    /// Flushes merged Stage A ligand results and their integrity-checked auxiliary artifacts.
    pub fn flush_all_with_artifacts(
        &mut self,
        results: &[BatchLigandResult],
        stage_a_artifacts: &BTreeMap<String, PersistedStageAArtifacts>,
    ) -> Result<(), CoreError> {
        for r in results {
            if matches!(
                r.status,
                BatchItemStatus::Completed | BatchItemStatus::Failed
            ) {
                let hash = self
                    .ligand_hashes
                    .get(&r.ligand_id)
                    .cloned()
                    .unwrap_or_default();
                let art = stage_a_artifacts.get(&r.ligand_id).cloned().or_else(|| {
                    self.state
                        .items
                        .get(&r.ligand_id)
                        .and_then(|prev| prev.stage_a_artifacts.clone())
                });
                self.state.items.insert(
                    r.ligand_id.clone(),
                    CheckpointLigandRecord {
                        ligand_id: r.ligand_id.clone(),
                        fnv1a_hex: hash,
                        result: r.clone(),
                        stage_a_artifacts: art,
                    },
                );
            }
        }
        self.state.stage_b_completed = false;
        self.state.stage_b_expected_rescored_count = 0;
        self.state.stage_b_ligand_ids.clear();
        self.state.boltz2_affinity_enabled = false;
        self.state.boltz2_rescored_count = 0;
        self.state.boltz2_gpu_device = None;
        self.state.boltz2_error = None;
        self.state.updated_at_ms = current_epoch_ms();
        write_checkpoint_atomic(&self.dir, &self.state)?;
        Ok(())
    }

    /// Atomically persists the complete global Stage B Boltz-2 GPU Affinity annotated report into
    /// `campaign_checkpoint.json`, marking `stage_b_completed = true` ONLY when EVERY selected
    /// Top-N hit reconciled cleanly without error.
    pub fn flush_with_stage_b(
        &mut self,
        report: &BatchDockingReport,
        spec: &BatchDockingSpec,
        stage_a_artifacts: &BTreeMap<String, PersistedStageAArtifacts>,
    ) -> Result<(), CoreError> {
        for r in &report.results {
            if matches!(
                r.status,
                BatchItemStatus::Completed | BatchItemStatus::Failed
            ) {
                let hash = self
                    .ligand_hashes
                    .get(&r.ligand_id)
                    .cloned()
                    .unwrap_or_default();
                let art = stage_a_artifacts.get(&r.ligand_id).cloned().or_else(|| {
                    self.state
                        .items
                        .get(&r.ligand_id)
                        .and_then(|prev| prev.stage_a_artifacts.clone())
                });
                self.state.items.insert(
                    r.ligand_id.clone(),
                    CheckpointLigandRecord {
                        ligand_id: r.ligand_id.clone(),
                        fnv1a_hex: hash,
                        result: r.clone(),
                        stage_a_artifacts: art,
                    },
                );
            }
        }
        let mut canonical_rows = report.results.clone();
        sort_batch_results_canonical(&mut canonical_rows);
        let expected_n = expected_stage_b_rescore_count(spec, &canonical_rows);
        let succeeded = report.boltz2_affinity_enabled
            && report.boltz2_error.is_none()
            && expected_n > 0
            && report.boltz2_rescored_count == expected_n
            && validate_stage_b_coverage(&canonical_rows, expected_n);
        self.state.stage_b_completed = succeeded;
        self.state.stage_b_expected_rescored_count = if succeeded { expected_n } else { 0 };
        self.state.stage_b_ligand_ids = if succeeded {
            spec.ligand_ids.clone()
        } else {
            Vec::new()
        };
        self.state.boltz2_affinity_enabled = report.boltz2_affinity_enabled;
        self.state.boltz2_rescored_count = report.boltz2_rescored_count;
        self.state.boltz2_gpu_device = report.boltz2_gpu_device.clone();
        self.state.boltz2_error = report.boltz2_error.clone();
        self.state.updated_at_ms = current_epoch_ms();
        write_checkpoint_atomic(&self.dir, &self.state)?;
        Ok(())
    }
}

/// Sanitizes a receptor complex ID for a deterministic per-target checkpoint subfolder name.
pub fn multi_target_checkpoint_subdir(base_dir: &Path, complex_id: &str) -> PathBuf {
    let safe: String = complex_id
        .trim()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' { c } else { '_' })
        .collect();
    base_dir.join(format!("target_{}", if safe.is_empty() { "receptor" } else { &safe }))
}

/// Writes/updates the top-level multi-protein campaign summary checkpoint file atomically.
pub fn write_multi_protein_checkpoint(
    dir: &Path,
    spec: &MultiProteinBatchSpec,
    complex_ids: &[String],
    total_pairs: usize,
    items: BTreeMap<String, CheckpointLigandRecord>,
) -> Result<PathBuf, CoreError> {
    write_multi_protein_checkpoint_with_digests(dir, spec, complex_ids, &[], "", total_pairs, items)
}

/// Writes/updates the top-level multi-protein campaign summary checkpoint file atomically,
/// binding per-receptor SHA-256 digests and resolved engine/auxiliary binary digests into its `v4` fingerprint.
pub fn write_multi_protein_checkpoint_with_digests(
    dir: &Path,
    spec: &MultiProteinBatchSpec,
    complex_ids: &[String],
    receptor_digests: &[String],
    engine_binary_sha256: &str,
    total_pairs: usize,
    items: BTreeMap<String, CheckpointLigandRecord>,
) -> Result<PathBuf, CoreError> {
    let cp = CampaignCheckpointFile {
        schema_version: CAMPAIGN_CHECKPOINT_SCHEMA_VERSION.to_string(),
        kind: "multi_protein".to_string(),
        protocol_fingerprint_sha256: multi_protein_protocol_fingerprint_with_digests(
            spec,
            complex_ids,
            receptor_digests,
            engine_binary_sha256,
        ),
        complex_ids: complex_ids.to_vec(),
        pipeline: spec.pipeline,
        scoring_function: spec.scoring.scoring_function,
        profile: spec.profile,
        seed: spec.seed,
        exhaustiveness: spec.exhaustiveness,
        prep_protocol_version: PREP_PROTOCOL_VERSION.to_string(),
        total_items: total_pairs,
        updated_at_ms: current_epoch_ms(),
        items,
        stage_b_completed: false,
        stage_b_expected_rescored_count: 0,
        stage_b_ligand_ids: Vec::new(),
        boltz2_affinity_enabled: false,
        boltz2_rescored_count: 0,
        boltz2_gpu_device: None,
        boltz2_error: None,
    };
    write_checkpoint_atomic(dir, &cp)
}

// ===========================================================================
// Append-Only Durable JSONL Campaign Log (`kite-campaign-checkpoint-v2-jsonl`, v0.8.0)
// ===========================================================================

pub const CHECKPOINT_JSONL_FILENAME: &str = "campaign_checkpoint.jsonl";
pub const CHECKPOINT_JSONL_SCHEMA: &str = "kite-campaign-checkpoint-v2-jsonl";

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "record_type", rename_all = "snake_case")]
pub enum CheckpointLogEntry {
    Header {
        schema_version: String,
        protocol_fingerprint_sha256: String,
        receptor_sha256: String,
        engine_binary_sha256: String,
        total_items: usize,
    },
    Item {
        item_key: String,
        fnv1a_hex: String,
        status: String,
        top1_kcal: Option<String>,
        pose_trust_status: Option<String>,
        payload_json: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        stage_a_artifacts: Option<PersistedStageAArtifacts>,
    },
}

/// Recovered state from an append-only durable JSONL checkpoint log.
#[derive(Debug, Clone)]
pub struct RecoveredAppendOnlyLog {
    pub protocol_fingerprint_sha256: String,
    pub receptor_sha256: String,
    pub engine_binary_sha256: String,
    pub total_items: usize,
    pub completed: BTreeMap<String, CheckpointLogEntry>,
    pub truncated_torn_tail: bool,
}

/// Durable append-only JSONL campaign checkpoint writer with per-record `sync_data()` and
/// crash-safe torn-tail recovery (zero O(N²) rewrite cost for 100k-compound screens).
pub struct AppendOnlyCheckpointLog {
    path: PathBuf,
    protocol_fingerprint_sha256: String,
    completed_keys: BTreeSet<String>,
}

impl AppendOnlyCheckpointLog {
    /// Opens an existing append-only log (verifying protocol fingerprint and stripping any torn
    /// partial tail line left by a hard kill) or initializes a fresh log with a header record.
    pub fn open_or_create(
        dir: &Path,
        protocol_fingerprint_sha256: &str,
        receptor_sha256: &str,
        engine_binary_sha256: &str,
        total_items: usize,
    ) -> Result<(Self, RecoveredAppendOnlyLog), CoreError> {
        use std::io::Write;

        fs::create_dir_all(dir).map_err(|source| CoreError::Io {
            path: dir.display().to_string(),
            source,
        })?;
        let path = dir.join(CHECKPOINT_JSONL_FILENAME);

        if path.is_file() {
            let recovered = Self::recover_existing(
                &path,
                protocol_fingerprint_sha256,
                receptor_sha256,
                engine_binary_sha256,
            )?;
            let completed_keys = recovered
                .completed
                .iter()
                .filter_map(|(k, entry)| match entry {
                    CheckpointLogEntry::Item { status, .. } if status == "completed" => {
                        Some(k.clone())
                    }
                    _ => None,
                })
                .collect();
            return Ok((
                Self {
                    path,
                    protocol_fingerprint_sha256: protocol_fingerprint_sha256.to_string(),
                    completed_keys,
                },
                recovered,
            ));
        }

        let header = CheckpointLogEntry::Header {
            schema_version: CHECKPOINT_JSONL_SCHEMA.to_string(),
            protocol_fingerprint_sha256: protocol_fingerprint_sha256.to_string(),
            receptor_sha256: receptor_sha256.to_string(),
            engine_binary_sha256: engine_binary_sha256.to_string(),
            total_items,
        };
        let mut line = serde_json::to_string(&header).map_err(|e| CoreError::InvalidDockingConfig {
            field: "checkpoint".to_string(),
            reason: format!("serialize jsonl header: {e}"),
        })?;
        line.push('\n');

        let mut file = fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(true)
            .open(&path)
            .map_err(|source| CoreError::Io {
                path: path.display().to_string(),
                source,
            })?;
        file.write_all(line.as_bytes()).map_err(|source| CoreError::Io {
            path: path.display().to_string(),
            source,
        })?;
        file.sync_data().map_err(|source| CoreError::Io {
            path: path.display().to_string(),
            source,
        })?;

        let recovered = RecoveredAppendOnlyLog {
            protocol_fingerprint_sha256: protocol_fingerprint_sha256.to_string(),
            receptor_sha256: receptor_sha256.to_string(),
            engine_binary_sha256: engine_binary_sha256.to_string(),
            total_items,
            completed: BTreeMap::new(),
            truncated_torn_tail: false,
        };
        Ok((
            Self {
                path,
                protocol_fingerprint_sha256: protocol_fingerprint_sha256.to_string(),
                completed_keys: BTreeSet::new(),
            },
            recovered,
        ))
    }

    fn recover_existing(
        path: &Path,
        expected_fingerprint: &str,
        expected_receptor_sha: &str,
        expected_engine_sha: &str,
    ) -> Result<RecoveredAppendOnlyLog, CoreError> {
        use std::io::{BufRead, BufReader};

        let file = fs::File::open(path).map_err(|source| CoreError::Io {
            path: path.display().to_string(),
            source,
        })?;
        let mut reader = BufReader::new(file);
        let mut line = String::new();
        let mut valid_bytes: u64 = 0;
        let mut truncated_torn_tail = false;

        let mut header_fp: Option<String> = None;
        let mut header_rec = String::new();
        let mut header_bin = String::new();
        let mut total_items = 0usize;
        let mut completed: BTreeMap<String, CheckpointLogEntry> = BTreeMap::new();

        loop {
            line.clear();
            let n = reader.read_line(&mut line).map_err(|source| CoreError::Io {
                path: path.display().to_string(),
                source,
            })?;
            if n == 0 {
                break;
            }
            let trimmed = line.trim();
            if trimmed.is_empty() {
                valid_bytes += n as u64;
                continue;
            }
            // A record is only considered durably committed if it terminates with '\n' AND parses cleanly
            let has_newline = line.ends_with('\n');
            match serde_json::from_str::<CheckpointLogEntry>(trimmed) {
                Ok(entry) if has_newline => {
                    match &entry {
                        CheckpointLogEntry::Header {
                            schema_version,
                            protocol_fingerprint_sha256,
                            receptor_sha256,
                            engine_binary_sha256,
                            total_items: ti,
                        } => {
                            if schema_version != CHECKPOINT_JSONL_SCHEMA {
                                return Err(CoreError::InvalidDockingConfig {
                                    field: "checkpoint".to_string(),
                                    reason: format!(
                                        "Unsupported append-only checkpoint schema '{schema_version}'"
                                    ),
                                });
                            }
                            if protocol_fingerprint_sha256 != expected_fingerprint {
                                return Err(CoreError::InvalidDockingConfig {
                                    field: "checkpoint".to_string(),
                                    reason: format!(
                                        "checkpoint protocol mismatch on resume: log has {}, current job has {}",
                                        &protocol_fingerprint_sha256
                                            [..protocol_fingerprint_sha256.len().min(12)],
                                        &expected_fingerprint[..expected_fingerprint.len().min(12)]
                                    ),
                                });
                            }
                            if receptor_sha256 != expected_receptor_sha {
                                return Err(CoreError::InvalidDockingConfig {
                                    field: "checkpoint".to_string(),
                                    reason: format!(
                                        "Receptor digest mismatch on resume: log has '{}', current job has '{}'",
                                        receptor_sha256, expected_receptor_sha
                                    ),
                                });
                            }
                            if engine_binary_sha256 != expected_engine_sha {
                                return Err(CoreError::InvalidDockingConfig {
                                    field: "checkpoint".to_string(),
                                    reason: format!(
                                        "Engine binary digest mismatch on resume: log has '{}', current job has '{}'",
                                        engine_binary_sha256, expected_engine_sha
                                    ),
                                });
                            }
                            header_fp = Some(protocol_fingerprint_sha256.clone());
                            header_rec = receptor_sha256.clone();
                            header_bin = engine_binary_sha256.clone();
                            total_items = *ti;
                        }
                        CheckpointLogEntry::Item {
                            item_key,
                            status,
                            payload_json,
                            ..
                        } => {
                            let inner_val = serde_json::from_str::<serde_json::Value>(payload_json);
                            if item_key.trim().is_empty()
                                || !matches!(status.as_str(), "completed" | "failed")
                                || !matches!(inner_val, Ok(serde_json::Value::Object(_)))
                            {
                                return Err(CoreError::InvalidDockingConfig {
                                    field: "checkpoint".to_string(),
                                    reason: format!(
                                        "Invalid checkpoint item record at byte offset {valid_bytes} in '{}' (item_key={item_key:?}, status={status:?}, valid_payload_object={})",
                                        path.display(),
                                        matches!(inner_val, Ok(serde_json::Value::Object(_)))
                                    ),
                                });
                            }
                            // Preserve an already-completed state if a stale retry somehow re-emits
                            // a failure, while allowing a successful retry (`failed -> completed`)
                            // to supersede an earlier failed record.
                            let keep_existing = matches!(
                                completed.get(item_key),
                                Some(CheckpointLogEntry::Item { status: prev, .. })
                                    if prev == "completed" && status != "completed"
                            );
                            if !keep_existing {
                                completed.insert(item_key.clone(), entry);
                            }
                        }
                    }
                    valid_bytes += n as u64;
                }
                _ => {
                    // Only truncate an INCOMPLETE, UNTERMINATED partial record strictly at EOF
                    // (a torn crash write that never finished flushing '\n'). Any newline-terminated
                    // malformed line OR interior malformed line followed by later bytes is a
                    // committed corruption and MUST fail closed!
                    let more_bytes = reader
                        .fill_buf()
                        .map(|b| !b.is_empty())
                        .unwrap_or(true);
                    if more_bytes || has_newline {
                        return Err(CoreError::InvalidDockingConfig {
                            field: "checkpoint".to_string(),
                            reason: format!(
                                "Corrupted committed record at byte offset {valid_bytes} in '{}' (newline_terminated={has_newline}, trailing_bytes={more_bytes}); refusing to silently truncate committed progress",
                                path.display()
                            ),
                        });
                    }
                    truncated_torn_tail = true;
                    break;
                }
            }
        }

        let Some(fp) = header_fp else {
            return Err(CoreError::InvalidDockingConfig {
                field: "checkpoint".to_string(),
                reason: "Append-only checkpoint log is missing a valid header record".to_string(),
            });
        };

        if truncated_torn_tail {
            let f = fs::OpenOptions::new()
                .write(true)
                .open(path)
                .map_err(|source| CoreError::Io {
                    path: path.display().to_string(),
                    source,
                })?;
            f.set_len(valid_bytes).map_err(|source| CoreError::Io {
                path: path.display().to_string(),
                source,
            })?;
            f.sync_data().map_err(|source| CoreError::Io {
                path: path.display().to_string(),
                source,
            })?;
        }

        Ok(RecoveredAppendOnlyLog {
            protocol_fingerprint_sha256: fp,
            receptor_sha256: header_rec,
            engine_binary_sha256: header_bin,
            total_items,
            completed,
            truncated_torn_tail,
        })
    }

    pub fn protocol_fingerprint(&self) -> &str {
        &self.protocol_fingerprint_sha256
    }

    pub fn is_completed(&self, item_key: &str) -> bool {
        self.completed_keys.contains(item_key)
    }

    /// Removes `item_key` from the in-memory completed deduplication set when a recovery step
    /// schedules regeneration (e.g., missing required Hybrid Stage A artifacts), allowing the
    /// regenerated coherent `(result, stage_a_artifacts)` record to be durably appended.
    pub fn invalidate_completed_key(&mut self, item_key: &str) {
        self.completed_keys.remove(item_key);
    }

    /// Durably appends a single completed/failed item record and calls `sync_data()`.
    /// Deduplicates already-completed terminal keys while permitting `failed -> completed` retry
    /// transitions so a recovered retry durably supersedes an earlier failure.
    pub fn append_item(&mut self, entry: CheckpointLogEntry) -> Result<bool, CoreError> {
        use std::io::Write;

        let (key, is_completed) = match &entry {
            CheckpointLogEntry::Item {
                item_key, status, ..
            } => (item_key.clone(), status == "completed"),
            CheckpointLogEntry::Header { .. } => {
                return Err(CoreError::InvalidDockingConfig {
                    field: "checkpoint".to_string(),
                    reason: "append_item only accepts CheckpointLogEntry::Item".to_string(),
                });
            }
        };
        if self.completed_keys.contains(&key) {
            return Ok(false);
        }
        let mut line = serde_json::to_string(&entry).map_err(|e| CoreError::InvalidDockingConfig {
            field: "checkpoint".to_string(),
            reason: format!("serialize checkpoint item: {e}"),
        })?;
        line.push('\n');

        let mut file = fs::OpenOptions::new()
            .append(true)
            .open(&self.path)
            .map_err(|source| CoreError::Io {
                path: self.path.display().to_string(),
                source,
            })?;
        file.write_all(line.as_bytes()).map_err(|source| CoreError::Io {
            path: self.path.display().to_string(),
            source,
        })?;
        file.sync_data().map_err(|source| CoreError::Io {
            path: self.path.display().to_string(),
            source,
        })?;
        if is_completed {
            self.completed_keys.insert(key);
        }
        Ok(true)
    }
}
