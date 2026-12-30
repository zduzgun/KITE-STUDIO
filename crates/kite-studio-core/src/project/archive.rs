use std::collections::{BTreeMap, BTreeSet};
use std::fs::{self, File};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use kite_md::{MdSession, TrajectorySource};
use kite_proto::{
    BatchDockingReport, BinaryFingerprint, BlobDescriptor, ComplexSummary, GridBox,
    MdAnalysisReport, MdFormat, MdSessionSummary, MdTrajectoryPolicy, MdTrajectoryStorage,
    ProjectAuditSnapshot, ProjectCounts, ProjectInspectReport, ProjectIntegrityReport,
    ProjectLoadResponse, ProjectManifest, ProjectSaveRequest, ProjectSaveSummary,
    ProjectViewBookmark, ProvenanceEntry, ReceptorFormat, RunManifest, KITEPROJ_SCHEMA_VERSION,
    PROTOCOL_VERSION,
};
use serde::{Deserialize, Serialize};

use crate::formats::{detect_receptor_format, fnv1a_hex_bytes, parse_receptor_text};
use crate::project::manifest::{
    build_batch_stage_fingerprints, build_run_manifest, fingerprint_binary, hash_json_sha256,
    receptor_sha256_for_complex,
};
use crate::registry::{StoredLigand, StoredReceptor};
use crate::sha256::{sha256_hex, sha256_reader};
use crate::zip_archive::{
    read_zip_stored, write_zip_stored_owned, MAX_PROJECT_ARCHIVE_BYTES,
    MAX_PROJECT_ARCHIVE_ENTRIES,
};
use crate::{
    current_epoch_ms, validate_complex_id, CoreError, StoredDockingRun, StudioCore,
};

/// Access policy governing whether `.kiteproj` external MD trajectory references may be probed on disk.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ExternalReferencePolicy {
    /// Never probe host paths for `ExternalFileRef` entries (used by untrusted inspection endpoints).
    Deny,
    /// Only probe `<project_dir_hint>/<safe_leaf_filename>`; never follow `original_path`.
    ProjectDirectoryOnly,
    /// Allow `<project_dir_hint>` or `original_path` only when canonicalized inside an explicitly granted root.
    GrantedRoots(Vec<PathBuf>),
    /// Trusted local desktop file-open mode (`open_kite_project` / OS file association double-click).
    LocalDesktop,
}

fn is_unc_or_device_path(raw: &str) -> bool {
    let trimmed = raw.trim();
    if trimmed.contains('\0') {
        return true;
    }
    if let Some(rest) = trimmed.strip_prefix(r"\\?\") {
        let b = rest.as_bytes();
        let is_local_drive = b.len() >= 3
            && b[0].is_ascii_alphabetic()
            && b[1] == b':'
            && (b[2] == b'\\' || b[2] == b'/');
        return !is_local_drive;
    }
    trimmed.starts_with(r"\\") || trimmed.starts_with("//")
}

const DEFAULT_MD_AUTO_EMBED_MAX_BYTES: u64 = 64 * 1024 * 1024;
static ATOMIC_WRITE_SEQ: AtomicU64 = AtomicU64::new(1);

/// Writes `bytes` to `path` via a sibling temporary file + `sync_all()` + atomic replace
/// so a mid-write I/O error never truncates or corrupts an existing `.kiteproj` archive.
pub fn write_file_atomically(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let parent = path.parent().filter(|p| !p.as_os_str().is_empty()).unwrap_or_else(|| Path::new("."));
    if !parent.exists() {
        fs::create_dir_all(parent)?;
    }
    let leaf = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("project.kiteproj");
    let seq = ATOMIC_WRITE_SEQ.fetch_add(1, Ordering::Relaxed);
    let tmp_path = parent.join(format!(
        ".{leaf}.tmp-{}-{seq}",
        std::process::id()
    ));

    let write_res = (|| -> std::io::Result<()> {
        let mut f = File::create(&tmp_path)?;
        f.write_all(bytes)?;
        f.sync_all()?;
        Ok(())
    })();

    if let Err(err) = write_res {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }

    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    Ok(())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArchivedReceptorEntry {
    summary: ComplexSummary,
    format: ReceptorFormat,
    blob_sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArchivedLigandRef {
    ligand_id: String,
    blob_sha256: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArchivedRegistryState {
    receptors: Vec<ArchivedReceptorEntry>,
    ligands: Vec<ArchivedLigandRef>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArchivedBatchEntry {
    report: BatchDockingReport,
    #[serde(default)]
    binaries: Vec<BinaryFingerprint>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct ArchivedMdSessionEntry {
    session_id: String,
    topology_filename: String,
    topology_blob_sha256: String,
    strip_solvent: bool,
    #[serde(default)]
    ligand_res_override: Option<String>,
    trajectory_format: MdFormat,
    natoms: usize,
    frame_count: usize,
    has_box: bool,
    time_range: (f32, f32, f32),
    trajectory_storage: MdTrajectoryStorage,
    #[serde(default)]
    cached_report: Option<MdAnalysisReport>,
}

#[derive(Serialize)]
struct CanonicalManifestPreimage<'a> {
    schema_version: &'a str,
    project_id: &'a str,
    title: &'a str,
    notes: &'a Option<String>,
    created_at_ms: u64,
    kite_studio_version: &'a str,
    protocol_version: u16,
    counts: &'a ProjectCounts,
    fixture_digests: &'a BTreeMap<String, String>,
    blobs: &'a [BlobDescriptor],
    entry_digests: &'a BTreeMap<String, String>,
    bookmark: &'a Option<ProjectViewBookmark>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    campaign: &'a Option<kite_proto::CampaignSpec>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    hit_triage_sha256: &'a Option<String>,
}

fn compute_hit_triage_sha256(
    triage: &BTreeMap<String, kite_proto::HitTriageEntry>,
) -> Result<String, CoreError> {
    let bytes = serde_json::to_vec(triage)?;
    Ok(sha256_hex(&bytes))
}

fn compute_manifest_sha256_with_schema(manifest: &ProjectManifest, schema_version: &str) -> String {
    let preimage = CanonicalManifestPreimage {
        schema_version,
        project_id: &manifest.project_id,
        title: &manifest.title,
        notes: &manifest.notes,
        created_at_ms: manifest.created_at_ms,
        kite_studio_version: &manifest.kite_studio_version,
        protocol_version: manifest.protocol_version,
        counts: &manifest.counts,
        fixture_digests: &manifest.fixture_digests,
        blobs: &manifest.blobs,
        entry_digests: &manifest.entry_digests,
        bookmark: &manifest.bookmark,
        campaign: &manifest.campaign,
        hit_triage_sha256: &manifest.hit_triage_sha256,
    };
    serde_json::to_vec(&preimage)
        .map(|b| sha256_hex(&b))
        .unwrap_or_default()
}

/// Computes the canonical preimage SHA-256 of a `ProjectManifest` bound strictly to `schema_version`.
pub fn compute_manifest_sha256_for_schema(manifest: &ProjectManifest, schema_version: &str) -> String {
    compute_manifest_sha256_with_schema(manifest, schema_version)
}

fn compute_manifest_sha256(manifest: &ProjectManifest) -> String {
    compute_manifest_sha256_with_schema(manifest, &manifest.schema_version)
}

fn insert_blob(
    blob_map: &mut BTreeMap<String, (BlobDescriptor, Vec<u8>)>,
    bytes: Vec<u8>,
    kind: &str,
    label: Option<String>,
) -> String {
    let digest = sha256_hex(&bytes);
    let len = bytes.len() as u64;
    blob_map.entry(digest.clone()).or_insert_with(|| {
        (
            BlobDescriptor {
                sha256: digest.clone(),
                bytes: len,
                kind: kind.to_string(),
                label,
            },
            bytes,
        )
    });
    digest
}

struct VerifiedArchive {
    manifest: ProjectManifest,
    integrity: ProjectIntegrityReport,
    registry_state: ArchivedRegistryState,
    boxes: BTreeMap<String, GridBox>,
    runs: Vec<StoredDockingRun>,
    batches: Vec<ArchivedBatchEntry>,
    md_entries: Vec<ArchivedMdSessionEntry>,
    provenance: Vec<ProvenanceEntry>,
    blobs: BTreeMap<String, Vec<u8>>,
}

/// Migrates a `.kiteproj` manifest JSON document from supported pre-1.0 legacy schema tags
/// (`kiteproj-v0` / missing `schema_version`) into the frozen `kiteproj-v1` schema (`v1.0.0`),
/// rejecting unrecognized future major schemas cleanly.
pub fn migrate_project_manifest_json(
    raw_json: &str,
) -> Result<(ProjectManifest, Vec<String>), CoreError> {
    let mut val: serde_json::Value = serde_json::from_str(raw_json).map_err(|err| {
        CoreError::InvalidProjectArchive(format!("malformed kiteproj.json: {err}"))
    })?;
    let mut notes = Vec::new();
    let obj = val.as_object_mut().ok_or_else(|| {
        CoreError::InvalidProjectArchive("kiteproj.json root must be a JSON object".to_string())
    })?;

    let raw_schema = match obj.get("schema_version") {
        None | Some(serde_json::Value::Null) => String::new(),
        Some(serde_json::Value::String(s)) => s.trim().to_string(),
        Some(other) => {
            return Err(CoreError::InvalidProjectArchive(format!(
                "invalid non-string schema_version {other} (expected string)"
            )));
        }
    };

    match raw_schema.as_str() {
        "" => {
            obj.insert(
                "schema_version".to_string(),
                serde_json::Value::String(KITEPROJ_SCHEMA_VERSION.to_string()),
            );
            notes.push("Upgraded legacy untagged manifest to kiteproj-v1".to_string());
        }
        "kiteproj-v0" | "kiteproj-v0.9" => {
            obj.insert(
                "schema_version".to_string(),
                serde_json::Value::String(KITEPROJ_SCHEMA_VERSION.to_string()),
            );
            notes.push(format!(
                "Migrated legacy schema '{raw_schema}' -> '{KITEPROJ_SCHEMA_VERSION}'"
            ));
        }
        s if s == KITEPROJ_SCHEMA_VERSION => {}
        other => {
            return Err(CoreError::InvalidProjectArchive(format!(
                "unsupported schema_version {other:?} (expected {KITEPROJ_SCHEMA_VERSION:?})"
            )));
        }
    }

    let manifest: ProjectManifest = serde_json::from_value(val).map_err(|err| {
        CoreError::InvalidProjectArchive(format!("malformed kiteproj.json after migration: {err}"))
    })?;
    Ok((manifest, notes))
}

fn parse_and_verify_archive(
    core: &StudioCore,
    archive_bytes: &[u8],
    project_dir_hint: Option<&Path>,
    ext_policy: &ExternalReferencePolicy,
) -> Result<VerifiedArchive, CoreError> {
    let entries = read_zip_stored(
        archive_bytes,
        MAX_PROJECT_ARCHIVE_ENTRIES,
        MAX_PROJECT_ARCHIVE_BYTES,
    )?;

    let manifest_bytes = entries.get("kiteproj.json").ok_or_else(|| {
        CoreError::InvalidProjectArchive("archive is missing required kiteproj.json".to_string())
    })?;
    let manifest_raw = std::str::from_utf8(manifest_bytes).map_err(|_| {
        CoreError::InvalidProjectArchive("kiteproj.json is not valid UTF-8".to_string())
    })?;
    let raw_val: serde_json::Value = serde_json::from_str(manifest_raw).map_err(|err| {
        CoreError::InvalidProjectArchive(format!("malformed kiteproj.json: {err}"))
    })?;
    let pre_migration_schema = match raw_val.get("schema_version") {
        None | Some(serde_json::Value::Null) => String::new(),
        Some(serde_json::Value::String(s)) => s.trim().to_string(),
        Some(other) => {
            return Err(CoreError::InvalidProjectArchive(format!(
                "invalid non-string schema_version {other} (expected string)"
            )));
        }
    };
    let (manifest, migration_notes) = migrate_project_manifest_json(manifest_raw)?;

    // Strictly verify the manifest digest against its ORIGINAL pre-migration schema version only.
    // A relabeled `kiteproj-v0` manifest retaining a `kiteproj-v1` digest MUST fail verification!
    let expected_original_sha = if pre_migration_schema == KITEPROJ_SCHEMA_VERSION {
        compute_manifest_sha256(&manifest)
    } else {
        compute_manifest_sha256_with_schema(&manifest, &pre_migration_schema)
    };
    let manifest_sha256_ok =
        !manifest.manifest_sha256.is_empty() && expected_original_sha == manifest.manifest_sha256;

    let mut tampered_blobs = Vec::new();
    let mut legacy_triage_warnings = Vec::new();
    if let Some(expected_triage_sha) = manifest.hit_triage_sha256.as_deref() {
        let actual_triage_sha = compute_hit_triage_sha256(&manifest.hit_triage)?;
        if actual_triage_sha != expected_triage_sha {
            tampered_blobs.push(format!(
                "hit_triage (digest mismatch: expected {expected_triage_sha}, got {actual_triage_sha})"
            ));
        }
    } else if !manifest.hit_triage.is_empty() {
        legacy_triage_warnings.push(
            "Legacy kiteproj-v1 hit_triage entries are not covered by hit_triage_sha256; re-save to protect triage decisions.".to_string(),
        );
    }
    let mut verified_blob_count = 0usize;
    let mut blobs = BTreeMap::new();

    for desc in &manifest.blobs {
        let entry_path = format!("blobs/{}", desc.sha256);
        match entries.get(&entry_path) {
            None => {
                tampered_blobs.push(format!("{entry_path} (missing)"));
            }
            Some(bytes) => {
                let actual_sha = sha256_hex(bytes);
                if actual_sha != desc.sha256 || (bytes.len() as u64) != desc.bytes {
                    tampered_blobs.push(format!(
                        "{entry_path} (digest or size mismatch: expected {}, got {actual_sha})",
                        desc.sha256
                    ));
                } else {
                    verified_blob_count += 1;
                    blobs.insert(desc.sha256.clone(), bytes.clone());
                }
            }
        }
    }

    // Ensure every structured manifest entry digest also matches the ZIP payload cleanly,
    // and reject any unlisted injected entries inside the ZIP container.
    let declared_blob_paths: BTreeSet<String> = manifest
        .blobs
        .iter()
        .map(|b| format!("blobs/{}", b.sha256))
        .collect();
    for entry_path in entries.keys() {
        if entry_path == "kiteproj.json" {
            continue;
        }
        if entry_path.starts_with("blobs/") {
            if !declared_blob_paths.contains(entry_path) {
                tampered_blobs.push(format!("{entry_path} (undeclared blob entry)"));
            }
        } else if !manifest.entry_digests.contains_key(entry_path) {
            tampered_blobs.push(format!("{entry_path} (undeclared manifest entry)"));
        }
    }
    for (entry_path, expected_sha) in &manifest.entry_digests {
        match entries.get(entry_path) {
            None => tampered_blobs.push(format!("{entry_path} (missing entry)")),
            Some(bytes) => {
                let actual = sha256_hex(bytes);
                if actual != *expected_sha {
                    tampered_blobs.push(format!("{entry_path} (entry digest mismatch)"));
                }
            }
        }
    }

    let reg_bytes = entries.get("state/registry.json").ok_or_else(|| {
        CoreError::InvalidProjectArchive("archive missing state/registry.json".to_string())
    })?;
    let registry_state: ArchivedRegistryState =
        serde_json::from_slice(reg_bytes).map_err(|err| {
            CoreError::InvalidProjectArchive(format!("malformed state/registry.json: {err}"))
        })?;

    let box_bytes = entries.get("state/boxes.json").ok_or_else(|| {
        CoreError::InvalidProjectArchive("archive missing state/boxes.json".to_string())
    })?;
    let boxes: BTreeMap<String, GridBox> = serde_json::from_slice(box_bytes).map_err(|err| {
        CoreError::InvalidProjectArchive(format!("malformed state/boxes.json: {err}"))
    })?;

    let mut runs = Vec::new();
    let mut batches = Vec::new();
    let mut md_entries = Vec::new();

    for (name, bytes) in &entries {
        if name.starts_with("runs/") && name.ends_with(".json") {
            let run: StoredDockingRun = serde_json::from_slice(bytes).map_err(|err| {
                CoreError::InvalidProjectArchive(format!("malformed run record {name}: {err}"))
            })?;
            runs.push(run);
        } else if name.starts_with("batches/") && name.ends_with(".json") {
            let batch: ArchivedBatchEntry = serde_json::from_slice(bytes).map_err(|err| {
                CoreError::InvalidProjectArchive(format!("malformed batch record {name}: {err}"))
            })?;
            batches.push(batch);
        } else if name.starts_with("md/") && name.ends_with(".json") {
            let md: ArchivedMdSessionEntry = serde_json::from_slice(bytes).map_err(|err| {
                CoreError::InvalidProjectArchive(format!("malformed MD record {name}: {err}"))
            })?;
            md_entries.push(md);
        }
    }
    runs.sort_by_key(|r| r.run_id);

    let mut provenance = Vec::new();
    if let Some(prov_bytes) = entries.get("provenance/recipe.kite.jsonl") {
        let prov_text = std::str::from_utf8(prov_bytes).map_err(|_| {
            CoreError::InvalidProjectArchive("provenance/recipe.kite.jsonl is not UTF-8".to_string())
        })?;
        for (line_idx, line) in prov_text.lines().enumerate() {
            let trimmed = line.trim();
            if trimmed.is_empty() {
                continue;
            }
            let entry: ProvenanceEntry = serde_json::from_str(trimmed).map_err(|err| {
                CoreError::InvalidProjectArchive(format!(
                    "malformed provenance line {}: {err}",
                    line_idx + 1
                ))
            })?;
            provenance.push(entry);
        }
    }

    // Check fixture digests against host fixtures directory.
    let mut fixture_drift_warnings = legacy_triage_warnings;
    for (complex_id, expected_sha) in &manifest.fixture_digests {
        match core.resolve_pdb_path(complex_id) {
            Ok(path) => match File::open(&path).and_then(sha256_reader) {
                Ok((actual_sha, _)) if actual_sha == *expected_sha => {}
                Ok((actual_sha, _)) => fixture_drift_warnings.push(format!(
                    "Fixture {complex_id} SHA-256 drifted (archived {}, host {})",
                    &expected_sha[..12.min(expected_sha.len())],
                    &actual_sha[..12.min(actual_sha.len())]
                )),
                Err(err) => fixture_drift_warnings.push(format!(
                    "Failed reading host fixture {complex_id}: {err}"
                )),
            },
            Err(_) => fixture_drift_warnings.push(format!(
                "Built-in fixture {complex_id} (sha256={}) not found in host fixtures directory",
                &expected_sha[..12.min(expected_sha.len())]
            )),
        }
    }

    // Check binary drift against host capabilities & managed engines (warning-only).
    let caps = core.docking_capabilities();
    let host_kite = caps
        .resolved_kite_bin_path
        .as_deref()
        .map(|p| {
            fingerprint_binary(
                "host_kite",
                p,
                caps.binary_version.as_deref().unwrap_or(""),
                None,
            )
        });
    let host_aff = caps
        .resolved_affinity_bin_path
        .as_deref()
        .map(|p| {
            fingerprint_binary(
                "host_aff",
                p,
                caps.affinity_binary_version.as_deref().unwrap_or(""),
                None,
            )
        });
    let host_vina = caps
        .resolved_vina_bin_path
        .as_deref()
        .map(|p| {
            fingerprint_binary(
                "host_vina",
                p,
                caps.vina_binary_version.as_deref().unwrap_or(""),
                None,
            )
        });
    let mut host_managed_engines: BTreeMap<kite_proto::EngineId, BinaryFingerprint> =
        BTreeMap::new();
    for entry in core.list_docking_engines() {
        if let Some(ref bin_path) = entry.resolved_binary_path {
            let ver = entry
                .installed_version
                .as_deref()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or(&entry.version);
            host_managed_engines.insert(
                entry.id,
                fingerprint_binary(
                    entry.id.as_str(),
                    bin_path,
                    &format!("{} {ver}", entry.name),
                    None,
                ),
            );
        }
    }

    let mut binary_drift_warnings = migration_notes;
    let mut seen_warn: BTreeSet<String> = binary_drift_warnings.iter().cloned().collect();
    let all_archived_bins = runs
        .iter()
        .flat_map(|r| r.run_manifest.binaries.iter().map(|b| (format!("Run #{}", r.run_id), b)))
        .chain(
            batches
                .iter()
                .flat_map(|b| b.binaries.iter().map(|fp| (format!("Batch {}", b.report.batch_id), fp))),
        );

    for (ctx, fp) in all_archived_bins {
        let Some(ref archived_sha) = fp.sha256 else {
            continue;
        };
        let host_match = match infer_archived_engine_id(fp) {
            Some(kite_proto::EngineId::Boltz2Affinity) => host_aff
                .as_ref()
                .or_else(|| host_managed_engines.get(&kite_proto::EngineId::Boltz2Affinity))
                .or(host_kite.as_ref()),
            Some(kite_proto::EngineId::AutoDockVina) => host_vina
                .as_ref()
                .or_else(|| host_managed_engines.get(&kite_proto::EngineId::AutoDockVina)),
            Some(kite_proto::EngineId::KiteApex) => host_kite
                .as_ref()
                .or_else(|| host_managed_engines.get(&kite_proto::EngineId::KiteApex)),
            Some(eng_id) => host_managed_engines.get(&eng_id),
            None => host_kite.as_ref(),
        };
        let warn_msg = match host_match {
            None => Some(format!(
                "{ctx} [{}]: archived binary {} (sha256={}) is not resolved on this host",
                fp.role,
                fp.binary_version,
                &archived_sha[..12.min(archived_sha.len())]
            )),
            Some(host_fp) if host_fp.sha256.as_deref() != Some(archived_sha.as_str()) => {
                let host_short = host_fp
                    .sha256
                    .as_deref()
                    .map(|s| &s[..12.min(s.len())])
                    .unwrap_or("unpinned");
                Some(format!(
                    "{ctx} [{}]: host binary {} (sha256={host_short}) differs from archived {} (sha256={})",
                    fp.role,
                    host_fp.binary_version,
                    fp.binary_version,
                    &archived_sha[..12.min(archived_sha.len())]
                ))
            }
            _ => None,
        };
        if let Some(msg) = warn_msg {
            if seen_warn.insert(msg.clone()) {
                binary_drift_warnings.push(msg);
            }
        }
    }

    // Compute cryptographic integrity verdict BEFORE touching any external filesystem paths.
    let verified = manifest_sha256_ok && tampered_blobs.is_empty();

    // Check external MD trajectory files only when archive integrity passed and policy permits probing.
    let mut missing_external_trajectories = Vec::new();
    if verified {
        for md in &md_entries {
            if let MdTrajectoryStorage::ExternalFileRef {
                original_filename,
                original_path,
                sha256,
                bytes,
                ..
            } = &md.trajectory_storage
            {
                if matches!(ext_policy, ExternalReferencePolicy::Deny) {
                    missing_external_trajectories.push(format!(
                        "{} ({}, external ref not probed during inspect)",
                        md.session_id, original_filename
                    ));
                    continue;
                }
                if resolve_matching_external_trajectory_with_policy(
                    project_dir_hint,
                    original_filename,
                    original_path.as_deref(),
                    sha256,
                    *bytes,
                    ext_policy,
                )
                .is_none()
                {
                    missing_external_trajectories.push(format!(
                        "{} ({}, sha256={})",
                        md.session_id,
                        original_filename,
                        &sha256[..12.min(sha256.len())]
                    ));
                }
            }
        }
    }

    let integrity = ProjectIntegrityReport {
        verified,
        manifest_sha256_ok,
        verified_blob_count,
        tampered_blobs,
        fixture_drift_warnings,
        binary_drift_warnings,
        missing_external_trajectories,
    };

    Ok(VerifiedArchive {
        manifest,
        integrity,
        registry_state,
        boxes,
        runs,
        batches,
        md_entries,
        provenance,
        blobs,
    })
}

/// Infers which catalog [`kite_proto::EngineId`] produced an archived [`BinaryFingerprint`]
/// so `.kiteproj` binary-drift checks compare each run against its own matching host engine
/// (preventing QuickVina 2 / QuickVina-W / smina / GNINA / AutoDock-GPU from being falsely
/// compared against bundled AutoDock Vina).
fn infer_archived_engine_id(fp: &BinaryFingerprint) -> Option<kite_proto::EngineId> {
    use kite_proto::EngineId;

    if matches!(fp.role.as_str(), "boltz2_affinity" | "batch_stage_b") {
        return Some(EngineId::Boltz2Affinity);
    }
    let path_low = fp.binary_path.to_ascii_lowercase();
    let ver_low = fp.binary_version.to_ascii_lowercase();
    let file_low = Path::new(&fp.binary_path)
        .file_name()
        .and_then(|s| s.to_str())
        .map(str::to_ascii_lowercase)
        .unwrap_or_default();
    let combined = format!("{file_low} {path_low} {ver_low}");

    if combined.contains("qvina-w")
        || combined.contains("qvina_w")
        || combined.contains("quickvina-w")
        || combined.contains("quickvina_w")
    {
        return Some(EngineId::QuickVinaW);
    }
    if combined.contains("qvina2") || combined.contains("quickvina") || file_low.starts_with("qvina")
    {
        return Some(EngineId::QuickVina2);
    }
    if combined.contains("smina") {
        return Some(EngineId::Smina);
    }
    if combined.contains("autodock_gpu")
        || combined.contains("autodock-gpu")
        || combined.contains("autogrid4")
    {
        return Some(EngineId::AutoDockGpu);
    }
    if combined.contains("kite-affinity")
        || combined.contains("kite_affinity")
        || combined.contains("boltz2")
    {
        return Some(EngineId::Boltz2Affinity);
    }
    if combined.contains("kite-apex")
        || combined.contains("kite_apex")
        || file_low == "kite"
        || file_low == "kite.exe"
    {
        return Some(EngineId::KiteApex);
    }
    if combined.contains("gnina") {
        return Some(EngineId::GninaStandalone);
    }
    if combined.contains("vina") {
        return Some(EngineId::AutoDockVina);
    }
    None
}

fn resolve_matching_external_trajectory_with_policy(
    project_dir_hint: Option<&Path>,
    original_filename: &str,
    original_path: Option<&str>,
    expected_sha256: &str,
    expected_bytes: u64,
    policy: &ExternalReferencePolicy,
) -> Option<PathBuf> {
    if matches!(policy, ExternalReferencePolicy::Deny) {
        return None;
    }

    let mut candidates = Vec::new();
    if let Some(dir) = project_dir_hint {
        let leaf = Path::new(original_filename)
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("");
        if !leaf.is_empty() && !leaf.contains('/') && !leaf.contains('\\') && leaf != ".." {
            candidates.push(dir.join(leaf));
        }
    }
    if !matches!(policy, ExternalReferencePolicy::ProjectDirectoryOnly) {
        if let Some(raw) = original_path {
            let trimmed = raw.trim();
            if !trimmed.is_empty() && !is_unc_or_device_path(trimmed) {
                let p = PathBuf::from(trimmed);
                if !candidates.contains(&p) {
                    candidates.push(p);
                }
            }
        }
    }

    for cand in candidates {
        let cand_str = cand.to_string_lossy();
        if is_unc_or_device_path(&cand_str) {
            continue;
        }
        if cand
            .components()
            .any(|c| matches!(c, std::path::Component::ParentDir))
        {
            continue;
        }
        let Ok(sym_meta) = fs::symlink_metadata(&cand) else {
            continue;
        };
        if sym_meta.file_type().is_symlink() {
            continue;
        }
        let Ok(canon) = fs::canonicalize(&cand) else {
            continue;
        };
        if is_unc_or_device_path(&canon.to_string_lossy()) {
            continue;
        }
        if let ExternalReferencePolicy::GrantedRoots(roots) = policy {
            let in_roots = roots.iter().any(|root| {
                let root_canon = fs::canonicalize(root).unwrap_or_else(|_| root.clone());
                canon.starts_with(&root_canon)
            });
            if !in_roots {
                continue;
            }
        }
        let Ok(meta) = fs::metadata(&canon) else {
            continue;
        };
        if !meta.is_file() || meta.len() != expected_bytes {
            continue;
        }
        if let Ok(file) = File::open(&canon) {
            if let Ok((actual_sha, actual_bytes)) = sha256_reader(file) {
                if actual_sha == expected_sha256 && actual_bytes == expected_bytes {
                    return Some(canon);
                }
            }
        }
    }
    None
}

fn is_valid_grid_box(gbox: &GridBox) -> bool {
    gbox.center.iter().all(|v| v.is_finite())
        && gbox
            .size
            .iter()
            .all(|v| v.is_finite() && *v > 0.0 && *v <= 300.0)
        && gbox.padding_angstrom.is_finite()
        && gbox.padding_angstrom >= 0.0
}

fn compute_crystal_auto_box_from_complex(
    complex: &crate::ParsedComplex,
    padding_angstrom: f32,
) -> Option<GridBox> {
    if complex.ligand_atoms.is_empty() {
        return None;
    }
    let mut min_xyz = [f64::INFINITY; 3];
    let mut max_xyz = [f64::NEG_INFINITY; 3];
    for atom in &complex.ligand_atoms {
        let cx = f64::from(atom.x) + complex.centroid[0];
        let cy = f64::from(atom.y) + complex.centroid[1];
        let cz = f64::from(atom.z) + complex.centroid[2];
        min_xyz[0] = min_xyz[0].min(cx);
        min_xyz[1] = min_xyz[1].min(cy);
        min_xyz[2] = min_xyz[2].min(cz);
        max_xyz[0] = max_xyz[0].max(cx);
        max_xyz[1] = max_xyz[1].max(cy);
        max_xyz[2] = max_xyz[2].max(cz);
    }
    let pad2 = 2.0 * f64::from(padding_angstrom);
    Some(GridBox {
        center: [
            ((min_xyz[0] + max_xyz[0]) * 0.5) as f32,
            ((min_xyz[1] + max_xyz[1]) * 0.5) as f32,
            ((min_xyz[2] + max_xyz[2]) * 0.5) as f32,
        ],
        size: [
            (max_xyz[0] - min_xyz[0] + pad2).max(12.0) as f32,
            (max_xyz[1] - min_xyz[1] + pad2).max(12.0) as f32,
            (max_xyz[2] - min_xyz[2] + pad2).max(12.0) as f32,
        ],
        padding_angstrom,
    })
}

struct CandidateReceptorInfo {
    sha256_variants: [String; 3],
    crystal_ligand_atoms: usize,
    crystal_auto_box: Option<GridBox>,
}

fn receptor_sha256_variants(raw_text: &str) -> [String; 3] {
    let raw = sha256_hex(raw_text.as_bytes());
    let lf_text = raw_text.replace("\r\n", "\n");
    let lf = sha256_hex(lf_text.as_bytes());
    let crlf_text = lf_text.replace('\n', "\r\n");
    let crlf = sha256_hex(crlf_text.as_bytes());
    [raw, lf, crlf]
}

fn resolve_candidate_receptor_info(
    core: &StudioCore,
    restored_receptors: &[StoredReceptor],
    complex_id: &str,
) -> Option<CandidateReceptorInfo> {
    let key = complex_id.trim().to_ascii_uppercase();
    if key.is_empty() {
        return None;
    }
    if let Some(rec) = restored_receptors
        .iter()
        .find(|r| r.summary.id.eq_ignore_ascii_case(&key))
    {
        return Some(CandidateReceptorInfo {
            sha256_variants: receptor_sha256_variants(&rec.raw_text),
            crystal_ligand_atoms: rec.complex.ligand_atoms.len(),
            crystal_auto_box: compute_crystal_auto_box_from_complex(&rec.complex, 4.0),
        });
    }
    let path = core.resolve_pdb_path(&key).ok()?;
    let raw_text = fs::read_to_string(&path).ok()?;
    let sha256_variants = receptor_sha256_variants(&raw_text);
    let fnv = fnv1a_hex_bytes(raw_text.as_bytes());
    let (complex, _aux) = parse_receptor_text(&key, &raw_text, ReceptorFormat::Pdb, fnv).ok()?;
    Some(CandidateReceptorInfo {
        sha256_variants,
        crystal_ligand_atoms: complex.ligand_atoms.len(),
        crystal_auto_box: compute_crystal_auto_box_from_complex(&complex, 4.0),
    })
}

fn is_run_compatible_with_candidate(
    run: &StoredDockingRun,
    target_complex: &str,
    target_info: Option<&CandidateReceptorInfo>,
    restored_ligands: &[StoredLigand],
) -> bool {
    if !run.result.complex_id.eq_ignore_ascii_case(target_complex) {
        return false;
    }
    let Some(info) = target_info else {
        return false;
    };
    // Verify receptor identity (blocks same-name / different-content receptors while tolerating LF/CRLF line endings)
    let expected_rec_sha = run.run_manifest.receptor_sha256.trim();
    if !expected_rec_sha.is_empty()
        && !info
            .sha256_variants
            .iter()
            .any(|v| !v.is_empty() && v == expected_rec_sha)
    {
        return false;
    }
    let eff_lig_id = run
        .result
        .ligand_id
        .as_deref()
        .or(run.spec.ligand_id.as_deref())
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let expected_floats = if let Some(lid) = eff_lig_id {
        let Some(stored_lig) = restored_ligands.iter().find(|l| l.item.ligand_id == lid) else {
            return false;
        };
        // Verify ligand cryptographic identity so same-atom-count different ligands are rejected (KS-17)
        if let Some(ref exp_lig_sha) = run.run_manifest.ligand_sha256 {
            let trimmed = exp_lig_sha.trim();
            if !trimmed.is_empty() {
                let actual_sha = hash_json_sha256(stored_lig);
                if actual_sha != trimmed {
                    return false;
                }
            }
        }
        stored_lig.parsed.atoms.len() * 3
    } else {
        info.crystal_ligand_atoms * 3
    };

    if expected_floats == 0 {
        return false;
    }

    run.result.poses.iter().all(|pose| {
        pose.coords_centered.len() == expected_floats
            && pose.coords_centered.iter().all(|v| v.is_finite())
    })
}

fn extract_trailing_md_seq(session_id: &str) -> u64 {
    session_id
        .rsplit('_')
        .next()
        .and_then(|s| s.parse::<u64>().ok())
        .unwrap_or(0)
}

impl StudioCore {
    /// Captures all active session data, cryptographic `RunManifest`s, and SHA-256 blobs into a `.kiteproj` archive.
    pub fn save_project(
        &self,
        req: ProjectSaveRequest,
    ) -> Result<(Vec<u8>, ProjectSaveSummary), CoreError> {
        let now_ms = current_epoch_ms();
        let threshold = req
            .auto_embed_max_bytes
            .unwrap_or(DEFAULT_MD_AUTO_EMBED_MAX_BYTES)
            .min(MAX_PROJECT_ARCHIVE_BYTES as u64);

        let mut blob_map: BTreeMap<String, (BlobDescriptor, Vec<u8>)> = BTreeMap::new();

        // Point-in-time consistent snapshot under shared `project_session` read lock so
        // `save_project` and `load_project` share one atomic consistency boundary without
        // holding any lock across blob hashing, disk I/O, or ZIP serialization.
        let (
            save_epoch,
            receptors_snap,
            ligands_snap,
            boxes,
            mut runs,
            batches_raw,
            md_sessions,
            prov_entries,
        ) = {
            let session_guard = self.project_session.read().map_err(|_| {
                CoreError::InvalidProjectArchive("project session lock poisoned".into())
            })?;
            let save_epoch = session_guard.epoch;
            let (receptors_snap, ligands_snap) = self
                .registry
                .read()
                .map_err(|_| {
                    CoreError::InvalidProjectArchive("session registry lock poisoned".into())
                })?
                .export_snapshot();
            let mut boxes = self
                .active_boxes
                .read()
                .map(|g| g.clone())
                .unwrap_or_default();
            if !req.grid_boxes.is_empty() {
                let mut box_write = self.active_boxes.write().ok();
                for (raw_cid, gbox) in req.grid_boxes {
                    let cid = raw_cid.trim().to_ascii_uppercase();
                    if !cid.is_empty()
                        && validate_complex_id(&cid).is_ok()
                        && is_valid_grid_box(&gbox)
                    {
                        boxes.insert(cid.clone(), gbox.clone());
                        if let Some(ref mut guard) = box_write {
                            guard.insert(cid, gbox);
                        }
                    }
                }
            }
            let runs: Vec<StoredDockingRun> = self
                .runs
                .read()
                .map(|g| g.values().cloned().collect())
                .unwrap_or_default();
            let batches_raw = self.batch_state.list_reports();
            let md_sessions: Vec<Arc<MdSession>> = self
                .md_sessions
                .read()
                .map(|g| g.values().cloned().collect())
                .unwrap_or_default();
            let prov_entries = self.list_provenance();
            drop(session_guard);
            (
                save_epoch,
                receptors_snap,
                ligands_snap,
                boxes,
                runs,
                batches_raw,
                md_sessions,
                prov_entries,
            )
        };

        // 1. Serialize uploaded receptors + ligand library snapshot
        let uploaded_ids: BTreeSet<String> = receptors_snap
            .iter()
            .map(|r| r.summary.id.to_ascii_uppercase())
            .collect();

        let mut archived_receptors = Vec::with_capacity(receptors_snap.len());
        for rec in receptors_snap {
            let blob_sha256 = insert_blob(
                &mut blob_map,
                rec.raw_text.into_bytes(),
                "receptor",
                Some(rec.summary.id.clone()),
            );
            archived_receptors.push(ArchivedReceptorEntry {
                summary: rec.summary,
                format: rec.format,
                blob_sha256,
            });
        }

        let mut archived_ligands = Vec::with_capacity(ligands_snap.len());
        for lig in ligands_snap {
            let bytes = serde_json::to_vec(&lig)?;
            let blob_sha256 = insert_blob(
                &mut blob_map,
                bytes,
                "ligand_record",
                Some(lig.item.ligand_id.clone()),
            );
            archived_ligands.push(ArchivedLigandRef {
                ligand_id: lig.item.ligand_id,
                blob_sha256,
            });
        }

        let registry_state = ArchivedRegistryState {
            receptors: archived_receptors,
            ligands: archived_ligands,
        };

        // 2. Finalize RunManifests & batch fingerprints from the consistent snapshot
        for run in &mut runs {
            if run.run_manifest.manifest_version.is_empty()
                || run.run_manifest.receptor_sha256.is_empty()
            {
                run.run_manifest =
                    build_run_manifest(self, run.run_id, &run.spec, &run.result);
            }
        }

        let mut archived_batches = Vec::with_capacity(batches_raw.len());
        for report in batches_raw {
            let binaries = build_batch_stage_fingerprints(self, &report);
            archived_batches.push(ArchivedBatchEntry { report, binaries });
        }

        // 3. Collect built-in fixture SHA-256 digests referenced by runs, boxes, or batches
        let mut referenced_complexes = BTreeSet::new();
        for cid in boxes.keys() {
            referenced_complexes.insert(cid.to_ascii_uppercase());
        }
        for run in &runs {
            referenced_complexes.insert(run.result.complex_id.to_ascii_uppercase());
        }
        for b in &archived_batches {
            referenced_complexes.insert(b.report.complex_id.to_ascii_uppercase());
        }
        if let Some(ref bm) = req.bookmark {
            if let Some(ref cid) = bm.active_complex {
                referenced_complexes.insert(cid.to_ascii_uppercase());
            }
        }
        let mut fixture_digests = BTreeMap::new();
        for cid in referenced_complexes {
            if !uploaded_ids.contains(&cid) && validate_complex_id(&cid).is_ok() {
                let sha = receptor_sha256_for_complex(self, &cid);
                if !sha.is_empty() {
                    fixture_digests.insert(cid, sha);
                }
            }
        }

        // 4. Serialize active MD sessions from the consistent snapshot (topology + EmbeddedBlob or ExternalFileRef + cached report)
        let mut archived_md = Vec::with_capacity(md_sessions.len());
        for sess in md_sessions {
            let top_name = if sess.topology.source_filename.trim().is_empty() {
                format!("{}.pdb", sess.session_id)
            } else {
                sess.topology.source_filename.clone()
            };
            let top_bytes = if sess.topology.raw_text.is_empty() {
                sess.topology_pdb().map_err(crate::map_md_error)?.into_bytes()
            } else {
                sess.topology.raw_text.as_bytes().to_vec()
            };
            let topology_blob_sha256 =
                insert_blob(&mut blob_map, top_bytes, "md_topology", Some(top_name.clone()));

            let summary = sess.summary();
            let time_range = sess.trajectory.time_range();

            let trajectory_storage = match &sess.trajectory.source {
                TrajectorySource::Disk(path) => {
                    let file = File::open(path).map_err(|source| CoreError::Io {
                        path: path.display().to_string(),
                        source,
                    })?;
                    let (sha256, bytes) = sha256_reader(file).map_err(|source| CoreError::Io {
                        path: path.display().to_string(),
                        source,
                    })?;
                    let orig_name = path
                        .file_name()
                        .and_then(|s| s.to_str())
                        .unwrap_or("trajectory")
                        .to_string();
                    let should_embed = match req.md_trajectory_policy {
                        MdTrajectoryPolicy::AlwaysEmbed => true,
                        MdTrajectoryPolicy::AutoThreshold => bytes <= threshold,
                        MdTrajectoryPolicy::ExternalRefOnly => false,
                    };
                    if should_embed {
                        if bytes > (MAX_PROJECT_ARCHIVE_BYTES as u64) / 2 {
                            return Err(CoreError::InvalidProjectArchive(format!(
                                "MD trajectory '{}' ({bytes} bytes) exceeds inline .kiteproj embed cap; choose ExternalRefOnly policy",
                                orig_name
                            )));
                        }
                        let raw = fs::read(path).map_err(|source| CoreError::Io {
                            path: path.display().to_string(),
                            source,
                        })?;
                        let blob_sha =
                            insert_blob(&mut blob_map, raw, "md_trajectory", Some(orig_name.clone()));
                        MdTrajectoryStorage::EmbeddedBlob {
                            filename: orig_name,
                            sha256: blob_sha,
                            bytes,
                            frame_count: summary.frame_count,
                        }
                    } else {
                        MdTrajectoryStorage::ExternalFileRef {
                            original_filename: orig_name,
                            original_path: Some(path.display().to_string()),
                            sha256,
                            bytes,
                            frame_count: summary.frame_count,
                        }
                    }
                }
                TrajectorySource::Memory { label, bytes } => {
                    let len = bytes.len() as u64;
                    let sha256 = sha256_hex(bytes.as_slice());
                    let should_embed = match req.md_trajectory_policy {
                        MdTrajectoryPolicy::AlwaysEmbed => true,
                        MdTrajectoryPolicy::AutoThreshold => len <= threshold,
                        MdTrajectoryPolicy::ExternalRefOnly => false,
                    };
                    if should_embed {
                        let blob_sha = insert_blob(
                            &mut blob_map,
                            bytes.as_ref().clone(),
                            "md_trajectory",
                            Some(label.clone()),
                        );
                        MdTrajectoryStorage::EmbeddedBlob {
                            filename: label.clone(),
                            sha256: blob_sha,
                            bytes: len,
                            frame_count: summary.frame_count,
                        }
                    } else {
                        MdTrajectoryStorage::ExternalFileRef {
                            original_filename: label.clone(),
                            original_path: None,
                            sha256,
                            bytes: len,
                            frame_count: summary.frame_count,
                        }
                    }
                }
                TrajectorySource::DetachedExternal {
                    label,
                    expected_sha256,
                    expected_bytes,
                } => MdTrajectoryStorage::ExternalFileRef {
                    original_filename: label.clone(),
                    original_path: None,
                    sha256: expected_sha256.clone(),
                    bytes: *expected_bytes,
                    frame_count: summary.frame_count,
                },
            };

            archived_md.push(ArchivedMdSessionEntry {
                session_id: sess.session_id.clone(),
                topology_filename: top_name,
                topology_blob_sha256,
                strip_solvent: sess.strip_solvent,
                ligand_res_override: sess.ligand_res_override.clone(),
                trajectory_format: summary.trajectory_format,
                natoms: summary.total_atoms,
                frame_count: summary.frame_count,
                has_box: summary.has_box,
                time_range,
                trajectory_storage,
                cached_report: sess.last_report(),
            });
        }

        // 5. Serialize Provenance Ledger from the consistent snapshot
        let prov_count = prov_entries.len();
        let mut prov_jsonl = String::new();
        for entry in &prov_entries {
            if let Ok(line) = serde_json::to_string(entry) {
                prov_jsonl.push_str(&line);
                prov_jsonl.push('\n');
            }
        }
        let prov_bytes = prov_jsonl.into_bytes();

        // Build deterministic sorted ZIP entry table & digest map
        let mut entry_map: BTreeMap<String, Vec<u8>> = BTreeMap::new();
        entry_map.insert(
            "state/registry.json".to_string(),
            serde_json::to_vec_pretty(&registry_state)?,
        );
        entry_map.insert("state/boxes.json".to_string(), serde_json::to_vec_pretty(&boxes)?);
        for run in &runs {
            entry_map.insert(
                format!("runs/run_{:04}.json", run.run_id),
                serde_json::to_vec_pretty(run)?,
            );
        }
        for batch in &archived_batches {
            entry_map.insert(
                format!("batches/batch_{}.json", batch.report.batch_id),
                serde_json::to_vec_pretty(batch)?,
            );
        }
        for md in &archived_md {
            entry_map.insert(
                format!("md/{}.json", md.session_id),
                serde_json::to_vec_pretty(md)?,
            );
        }
        entry_map.insert("provenance/recipe.kite.jsonl".to_string(), prov_bytes);

        let mut entry_digests = BTreeMap::new();
        for (path, bytes) in &entry_map {
            entry_digests.insert(path.clone(), sha256_hex(bytes));
        }

        let mut blob_descs = Vec::with_capacity(blob_map.len());
        for (sha, (desc, bytes)) in blob_map {
            blob_descs.push(desc);
            entry_map.insert(format!("blobs/{sha}"), bytes);
        }

        let counts = ProjectCounts {
            uploaded_receptors: registry_state.receptors.len(),
            ligands: registry_state.ligands.len(),
            docking_runs: runs.len(),
            batch_reports: archived_batches.len(),
            md_sessions: archived_md.len(),
            provenance_entries: prov_count,
            blobs: blob_descs.len(),
        };

        let title = req
            .title
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or("KITE Studio Project")
            .to_string();
        let notes = req
            .notes
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string);

        let title_sha = sha256_hex(title.as_bytes());
        let project_id = format!("proj_{now_ms}_{}", &title_sha[..8]);
        let hit_triage_sha256 = Some(compute_hit_triage_sha256(&req.hit_triage)?);
        let mut manifest = ProjectManifest {
            schema_version: KITEPROJ_SCHEMA_VERSION.to_string(),
            project_id,
            title,
            notes,
            created_at_ms: now_ms,
            kite_studio_version: env!("CARGO_PKG_VERSION").to_string(),
            protocol_version: PROTOCOL_VERSION,
            counts,
            fixture_digests,
            blobs: blob_descs,
            entry_digests,
            manifest_sha256: String::new(),
            bookmark: req.bookmark,
            campaign: req.campaign,
            hit_triage: req.hit_triage,
            hit_triage_sha256,
        };
        manifest.manifest_sha256 = compute_manifest_sha256(&manifest);

        entry_map.insert("kiteproj.json".to_string(), serde_json::to_vec_pretty(&manifest)?);

        let total_entries: Vec<(String, Vec<u8>)> = entry_map.into_iter().collect();
        let archive_bytes = write_zip_stored_owned(&total_entries)?;
        let archive_sha256 = sha256_hex(&archive_bytes);
        let run_manifests: Vec<RunManifest> = runs.into_iter().map(|r| r.run_manifest).collect();

        let verified_integrity = ProjectIntegrityReport {
            verified: true,
            manifest_sha256_ok: true,
            verified_blob_count: manifest.blobs.len(),
            ..Default::default()
        };
        if let Ok(session_guard) = self.project_session.read() {
            if session_guard.epoch == save_epoch {
                if let Ok(mut guard) = self.last_project_state.write() {
                    *guard = Some((manifest.clone(), verified_integrity));
                }
            }
        }

        let summary = ProjectSaveSummary {
            manifest,
            archive_bytes: archive_bytes.len(),
            archive_sha256,
            run_manifests,
        };
        Ok((archive_bytes, summary))
    }

    /// Inspects and cryptographically verifies a `.kiteproj` archive under the trusted desktop policy.
    pub fn inspect_project(
        &self,
        archive_bytes: &[u8],
        project_dir_hint: Option<&Path>,
    ) -> Result<ProjectInspectReport, CoreError> {
        self.inspect_project_with_policy(
            archive_bytes,
            project_dir_hint,
            &ExternalReferencePolicy::LocalDesktop,
        )
    }

    /// Inspects and cryptographically verifies a `.kiteproj` archive under an explicit [`ExternalReferencePolicy`].
    pub fn inspect_project_with_policy(
        &self,
        archive_bytes: &[u8],
        project_dir_hint: Option<&Path>,
        ext_policy: &ExternalReferencePolicy,
    ) -> Result<ProjectInspectReport, CoreError> {
        let verified =
            parse_and_verify_archive(self, archive_bytes, project_dir_hint, ext_policy)?;
        let run_manifests = verified
            .runs
            .iter()
            .map(|r| r.run_manifest.clone())
            .collect();
        let batch_ids = verified
            .batches
            .iter()
            .map(|b| b.report.batch_id.clone())
            .collect();
        let md_sessions = verified
            .md_entries
            .iter()
            .map(|m| MdSessionSummary {
                session_id: m.session_id.clone(),
                title: m.topology_filename.clone(),
                topology_format: if m.topology_filename.to_ascii_lowercase().ends_with(".gro") {
                    MdFormat::Gro
                } else {
                    MdFormat::Pdb
                },
                trajectory_format: m.trajectory_format,
                total_atoms: m.natoms,
                solute_atoms: m.natoms,
                protein_atoms: 0,
                ligand_atoms: 0,
                metal_atoms: 0,
                solvent_stripped: m.strip_solvent,
                frame_count: m.frame_count,
                start_time_ps: m.time_range.0,
                end_time_ps: m.time_range.1,
                dt_ps: m.time_range.2,
                has_box: m.has_box,
                chain_ids: Vec::new(),
                ligand_res: m.ligand_res_override.clone(),
                metal_labels: Vec::new(),
                has_solvent_waters: false,
                geometry_presets: Vec::new(),
            })
            .collect();

        Ok(ProjectInspectReport {
            manifest: verified.manifest,
            integrity: verified.integrity,
            run_manifests,
            batch_ids,
            md_sessions,
        })
    }

    /// Verifies and atomically restores an entire `.kiteproj` archive under the trusted desktop policy.
    pub fn load_project(
        &self,
        archive_bytes: &[u8],
        project_dir_hint: Option<&Path>,
    ) -> Result<ProjectLoadResponse, CoreError> {
        self.load_project_with_policy(
            archive_bytes,
            project_dir_hint,
            &ExternalReferencePolicy::LocalDesktop,
        )
    }

    /// Verifies and atomically restores a `.kiteproj` archive under an explicit [`ExternalReferencePolicy`].
    pub fn load_project_with_policy(
        &self,
        archive_bytes: &[u8],
        project_dir_hint: Option<&Path>,
        ext_policy: &ExternalReferencePolicy,
    ) -> Result<ProjectLoadResponse, CoreError> {
        if self.batch_state.has_active_jobs() {
            return Err(CoreError::InvalidProjectArchive(
                "Cannot load .kiteproj while a batch screening job is actively running."
                    .to_string(),
            ));
        }

        let verified =
            parse_and_verify_archive(self, archive_bytes, project_dir_hint, ext_policy)?;
        if !verified.integrity.verified {
            let reason = if !verified.integrity.manifest_sha256_ok {
                "kiteproj.json manifest_sha256 verification failed".to_string()
            } else {
                format!(
                    "tampered or missing blobs: {}",
                    verified.integrity.tampered_blobs.join("; ")
                )
            };
            return Err(CoreError::ProjectIntegrityFailed(reason));
        }

        // Rebuild uploaded receptors from verified blobs BEFORE acquiring mutating locks.
        let mut restored_receptors = Vec::with_capacity(verified.registry_state.receptors.len());
        let mut restored_complex_summaries = Vec::with_capacity(verified.registry_state.receptors.len());
        for rec in verified.registry_state.receptors {
            validate_complex_id(&rec.summary.id)?;
            let raw_bytes = verified.blobs.get(&rec.blob_sha256).ok_or_else(|| {
                CoreError::ProjectIntegrityFailed(format!(
                    "missing verified receptor blob {}",
                    rec.blob_sha256
                ))
            })?;
            let raw_text = String::from_utf8(raw_bytes.clone()).map_err(|_| {
                CoreError::InvalidProjectArchive(format!(
                    "receptor blob {} is not valid UTF-8",
                    rec.blob_sha256
                ))
            })?;
            let fmt = detect_receptor_format(&rec.summary.id, &raw_text, Some(rec.format))?;
            let fnv1a_hex = fnv1a_hex_bytes(raw_text.as_bytes());
            let (mut complex, aux) = parse_receptor_text(&rec.summary.id, &raw_text, fmt, fnv1a_hex)?;
            complex.summary.title = rec.summary.title.clone();
            let summary = complex.summary.clone();
            restored_complex_summaries.push(summary.clone());
            restored_receptors.push(StoredReceptor {
                summary,
                complex,
                aux,
                format: fmt,
                raw_text,
                is_user_uploaded: true,
                owner_session_id: None,
            });
        }

        // Rebuild ligands from verified blobs.
        let mut restored_ligands = Vec::with_capacity(verified.registry_state.ligands.len());
        for lig_ref in verified.registry_state.ligands {
            let bytes = verified.blobs.get(&lig_ref.blob_sha256).ok_or_else(|| {
                CoreError::ProjectIntegrityFailed(format!(
                    "missing verified ligand blob {}",
                    lig_ref.blob_sha256
                ))
            })?;
            let stored_lig: StoredLigand = serde_json::from_slice(bytes).map_err(|err| {
                CoreError::InvalidProjectArchive(format!(
                    "malformed ligand blob {}: {err}",
                    lig_ref.blob_sha256
                ))
            })?;
            restored_ligands.push(stored_lig);
        }

        // Rebuild MD sessions (EmbeddedBlob or ExternalFileRef / detached fallback).
        let mut restored_md_map: BTreeMap<String, Arc<MdSession>> = BTreeMap::new();
        let mut restored_md_summaries = Vec::with_capacity(verified.md_entries.len());
        for md in verified.md_entries {
            let top_bytes = verified.blobs.get(&md.topology_blob_sha256).ok_or_else(|| {
                CoreError::ProjectIntegrityFailed(format!(
                    "missing MD topology blob {}",
                    md.topology_blob_sha256
                ))
            })?;
            let top_text = String::from_utf8(top_bytes.clone()).map_err(|_| {
                CoreError::InvalidProjectArchive(format!(
                    "MD topology blob {} is not valid UTF-8",
                    md.topology_blob_sha256
                ))
            })?;

            let sess = match &md.trajectory_storage {
                MdTrajectoryStorage::EmbeddedBlob {
                    filename,
                    sha256,
                    ..
                } => {
                    let traj_bytes = verified.blobs.get(sha256).ok_or_else(|| {
                        CoreError::ProjectIntegrityFailed(format!(
                            "missing MD trajectory blob {sha256}"
                        ))
                    })?;
                    let s = MdSession::open_memory(
                        md.session_id.clone(),
                        &md.topology_filename,
                        &top_text,
                        Some(filename),
                        Some(traj_bytes.clone()),
                        md.strip_solvent,
                        md.ligand_res_override.as_deref(),
                    )
                    .map_err(crate::map_md_error)?;
                    s.set_last_report(md.cached_report.clone());
                    s
                }
                MdTrajectoryStorage::ExternalFileRef {
                    original_filename,
                    original_path,
                    sha256,
                    bytes,
                    frame_count,
                } => {
                    if let Some(matched_path) = resolve_matching_external_trajectory_with_policy(
                        project_dir_hint,
                        original_filename,
                        original_path.as_deref(),
                        sha256,
                        *bytes,
                        ext_policy,
                    ) {
                        let s = MdSession::open_with_disk_trajectory(
                            md.session_id.clone(),
                            &md.topology_filename,
                            &top_text,
                            &matched_path,
                            md.strip_solvent,
                            md.ligand_res_override.as_deref(),
                        )
                        .map_err(crate::map_md_error)?;
                        s.set_last_report(md.cached_report.clone());
                        s
                    } else {
                        MdSession::open_detached(
                            md.session_id.clone(),
                            &md.topology_filename,
                            &top_text,
                            md.strip_solvent,
                            md.ligand_res_override.as_deref(),
                            original_filename.clone(),
                            sha256.clone(),
                            *bytes,
                            md.trajectory_format,
                            (*frame_count).max(md.frame_count),
                            md.has_box,
                            md.time_range,
                            md.cached_report.clone(),
                        )
                        .map_err(crate::map_md_error)?
                    }
                }
            };

            let summary = sess.summary();
            restored_md_summaries.push(summary);
            restored_md_map.insert(md.session_id, Arc::new(sess));
        }

        // Validate relationships & resolve active context BEFORE committing any mutation to StudioCore (KS-17 / KS-02).
        let batch_reports: Vec<BatchDockingReport> =
            verified.batches.into_iter().map(|b| b.report).collect();

        let mut normalized_boxes: BTreeMap<String, GridBox> = BTreeMap::new();
        for (cid, gbox) in verified.boxes {
            let key = cid.trim().to_ascii_uppercase();
            if !key.is_empty() && is_valid_grid_box(&gbox) {
                normalized_boxes.insert(key, gbox);
            }
        }

        let bookmark = verified.manifest.bookmark.as_ref();
        let target_complex: Option<String> = bookmark
            .and_then(|b| b.active_complex.as_deref())
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_ascii_uppercase())
            .or_else(|| {
                bookmark
                    .and_then(|b| b.active_run_id)
                    .and_then(|rid| verified.runs.iter().find(|r| r.run_id == rid))
                    .map(|r| r.result.complex_id.to_ascii_uppercase())
            })
            .or_else(|| {
                if bookmark.is_none() {
                    verified
                        .runs
                        .last()
                        .map(|r| r.result.complex_id.to_ascii_uppercase())
                        .or_else(|| {
                            batch_reports
                                .last()
                                .map(|b| b.complex_id.to_ascii_uppercase())
                        })
                } else {
                    None
                }
            })
            .or_else(|| normalized_boxes.keys().next().cloned())
            .or_else(|| {
                restored_receptors
                    .first()
                    .map(|r| r.summary.id.to_ascii_uppercase())
            });

        let target_info = target_complex
            .as_deref()
            .and_then(|cid| resolve_candidate_receptor_info(self, &restored_receptors, cid));

        let mut integrity = verified.integrity;

        // Active docking run:
        // - If bookmark is present, strictly honor `active_run_id` (`None` means no active run for this target!).
        // - Never apply a docking run belonging to a foreign protein or incompatible/mismatched ligand.
        let active_docking_result = if let Some(bm) = bookmark {
            if let Some(rid) = bm.active_run_id {
                match verified.runs.iter().find(|r| r.run_id == rid) {
                    Some(run) => {
                        let compat = target_complex.as_deref().is_none_or(|tc| {
                            is_run_compatible_with_candidate(
                                run,
                                tc,
                                target_info.as_ref(),
                                &restored_ligands,
                            )
                        });
                        if compat {
                            Some(run.result.clone())
                        } else {
                            integrity.fixture_drift_warnings.push(format!(
                                "Skipped incompatible active_run_id #{rid} (run target {:?}) for active target {:?}.",
                                run.result.complex_id,
                                target_complex.as_deref().unwrap_or("")
                            ));
                            None
                        }
                    }
                    None => {
                        integrity.fixture_drift_warnings.push(format!(
                            "Skipped missing active_run_id #{rid}: not present in project archive."
                        ));
                        None
                    }
                }
            } else {
                None
            }
        } else {
            verified
                .runs
                .iter()
                .rev()
                .find(|r| {
                    target_complex.as_deref().is_none_or(|tc| {
                        is_run_compatible_with_candidate(
                            r,
                            tc,
                            target_info.as_ref(),
                            &restored_ligands,
                        )
                    })
                })
                .map(|r| r.result.clone())
        };

        // Active batch report:
        // - If bookmark is present, strictly honor `active_batch_id` (`None` means none active) and verify target match.
        let active_batch_report = if let Some(bm) = bookmark {
            bm.active_batch_id.as_deref().and_then(|bid| {
                batch_reports
                    .iter()
                    .find(|b| {
                        b.batch_id == bid
                            && target_complex
                                .as_deref()
                                .is_none_or(|tc| b.complex_id.eq_ignore_ascii_case(tc))
                    })
                    .cloned()
            })
        } else {
            batch_reports
                .iter()
                .rev()
                .find(|b| {
                    target_complex
                        .as_deref()
                        .is_none_or(|tc| b.complex_id.eq_ignore_ascii_case(tc))
                })
                .cloned()
        };

        // Active GridBox:
        // - ONLY from `target_complex`'s own saved box (NEVER another receptor's box!).
        // - If missing for `target_complex`, compute crystal Auto-Box if holo; leave `None` if apo.
        let active_grid_box = if let Some(ref tc) = target_complex {
            if let Some(saved_box) = normalized_boxes.get(tc).cloned() {
                Some(saved_box)
            } else if let Some(auto_box) = target_info.as_ref().and_then(|i| i.crystal_auto_box.clone()) {
                normalized_boxes.insert(tc.clone(), auto_box.clone());
                Some(auto_box)
            } else {
                None
            }
        } else {
            None
        };

        let active_md_report = if let Some(bm) = bookmark {
            bm.active_md_session_id
                .as_deref()
                .and_then(|sid| restored_md_map.get(sid))
                .and_then(|s| s.last_report())
        } else {
            restored_md_map.values().find_map(|s| s.last_report())
        };

        // Everything validated and constructed! Acquire the exclusive `project_session` write lock
        // so project replacement, session epoch advancement, old-session cancellation, and store
        // commits happen atomically with respect to all background writers and `save_project`.
        let restored_ligands_count = restored_ligands.len();
        let mut run_map = BTreeMap::new();
        let mut max_run_id = 0u32;
        let mut restored_run_ids = Vec::with_capacity(verified.runs.len());
        let mut run_manifests = Vec::with_capacity(verified.runs.len());
        for run in verified.runs {
            max_run_id = max_run_id.max(run.run_id);
            restored_run_ids.push(run.run_id);
            run_manifests.push(run.run_manifest.clone());
            run_map.insert(run.run_id, run);
        }
        let mut max_md_seq = 0u64;
        for sid in restored_md_map.keys() {
            max_md_seq = max_md_seq.max(extract_trailing_md_seq(sid));
        }
        let mut max_prov_seq = 0u64;
        for entry in &verified.provenance {
            max_prov_seq = max_prov_seq.max(entry.seq);
        }

        {
            let mut session_guard = self.project_session.write().map_err(|_| {
                CoreError::InvalidProjectArchive("project session lock poisoned".to_string())
            })?;
            // Ensure registry lock is healthy BEFORE mutating any component so failed loads preserve workspace atomically.
            let mut reg = self.registry.write().map_err(|_| {
                CoreError::InvalidProjectArchive("session registry lock poisoned".to_string())
            })?;
            self.batch_state.replace_reports(batch_reports.clone())?;

            // Invalidate all in-flight jobs bound to the previous project session atomically:
            // 1) flip the old session's cooperative cancel flag (best-effort GPU/CLI termination)
            // 2) strictly advance the monotonic epoch (even reopening the exact same archive gets a new epoch)
            session_guard.cancel_flag.store(true, Ordering::SeqCst);
            session_guard.epoch = session_guard.epoch.wrapping_add(1).max(1);
            session_guard.cancel_flag = Arc::new(std::sync::atomic::AtomicBool::new(false));

            reg.replace_from_snapshot(restored_receptors, restored_ligands);
            drop(reg);

            if let Ok(mut guard) = self.runs.write() {
                *guard = run_map;
            }
            self.run_counter
                .fetch_max(u64::from(max_run_id).saturating_add(1), Ordering::SeqCst);

            if let Ok(mut guard) = self.active_boxes.write() {
                *guard = normalized_boxes.clone();
            }

            if let Ok(mut guard) = self.md_sessions.write() {
                *guard = restored_md_map.clone();
            }
            if max_md_seq > 0 {
                self.md_counter
                    .fetch_max(max_md_seq.saturating_add(1), Ordering::SeqCst);
            }

            if let Ok(mut guard) = self.provenance.write() {
                *guard = verified.provenance;
            }
            self.prov_counter
                .fetch_max(max_prov_seq.saturating_add(1), Ordering::SeqCst);

            if let Ok(mut cache) = self.density_cache.write() {
                cache.clear();
            }

            if let Ok(mut guard) = self.last_project_state.write() {
                *guard = Some((verified.manifest.clone(), integrity.clone()));
            }

            self.append_provenance_unlocked(
                kite_proto::ProvenanceActor::Human,
                "kite_project_load",
                serde_json::json!({
                    "project_id": verified.manifest.project_id,
                    "title": verified.manifest.title,
                    "blobs": integrity.verified_blob_count,
                    "runs": restored_run_ids.len(),
                }),
                Some(verified.manifest.manifest_sha256.clone()),
                None,
                Some(serde_json::json!({ "verified": integrity.verified })),
            );
        }

        let restored_batch_ids: Vec<String> =
            batch_reports.iter().map(|b| b.batch_id.clone()).collect();

        // List all available complexes (fixtures + uploaded) for UI dropdown synchronization.
        let all_complexes = self.list_complexes();
        let complexes_for_resp = if all_complexes.is_empty() {
            restored_complex_summaries
        } else {
            all_complexes
        };

        Ok(ProjectLoadResponse {
            manifest: verified.manifest,
            integrity,
            run_manifests,
            restored_complexes: complexes_for_resp,
            restored_ligands_count,
            restored_run_ids,
            restored_batch_ids,
            restored_md_sessions: restored_md_summaries,
            active_grid_box,
            restored_boxes: normalized_boxes,
            active_docking_result,
            active_batch_report,
            active_md_report,
        })
    }

    /// Returns a live snapshot of active `.kiteproj` metadata and all RunStore [`RunManifest`]s.
    pub fn project_audit_snapshot(&self) -> ProjectAuditSnapshot {
        let (active_project, integrity) = self
            .last_project_state
            .read()
            .ok()
            .and_then(|g| g.clone())
            .map(|(m, i)| (Some(m), Some(i)))
            .unwrap_or((None, None));
        let (receptors, ligands) = self
            .registry
            .read()
            .map(|r| r.export_snapshot())
            .unwrap_or_default();
        let run_manifests = self
            .list_docking_runs()
            .into_iter()
            .map(|r| r.run_manifest)
            .collect();
        ProjectAuditSnapshot {
            active_project,
            integrity,
            run_manifests,
            uploaded_receptors: receptors.len(),
            ligands: ligands.len(),
            batch_reports: self.batch_state.list_reports().len(),
            md_sessions: self.list_md_sessions().len(),
            provenance_entries: self.list_provenance().len(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use kite_md::{write_xtc_frame, MdTopology};
    use kite_proto::{MdAlignMode, MdOpenRequest};

    struct TempDirGuard(PathBuf);

    impl TempDirGuard {
        fn new(prefix: &str) -> Self {
            let stamp = current_epoch_ms();
            let dir = std::env::temp_dir().join(format!("{prefix}_{}_{stamp}", std::process::id()));
            let _ = fs::create_dir_all(&dir);
            Self(dir)
        }
    }

    impl Drop for TempDirGuard {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    const MINI_MD_PDB: &str = "\
ATOM      1  CA  ALA A   1      10.000  10.000  10.000  1.00  0.00           C
ATOM      2  CA  ALA A   2      13.800  10.000  10.000  1.00  0.00           C
ATOM      3  CA  ALA A   3      17.600  11.000  10.000  1.00  0.00           C
ATOM      4  CA  ALA A   4      21.400  10.000  10.000  1.00  0.00           C
END
";

    fn build_external_md_archive() -> (TempDirGuard, PathBuf, PathBuf, String, Vec<u8>) {
        let tmp = TempDirGuard::new("kite_ext_policy");
        let top_path = tmp.0.join("top.pdb");
        let xtc_path = tmp.0.join("traj_ext.xtc");
        fs::write(&top_path, MINI_MD_PDB).expect("write mini pdb");

        let topo = MdTopology::from_text("top.pdb", MINI_MD_PDB, false, None).expect("md topo");
        let mut base = vec![0.0f32; topo.total_atoms * 3];
        for (idx, atom) in topo.solute_atoms.iter().enumerate() {
            let raw_idx = topo.solute_to_raw[idx];
            base[raw_idx * 3..raw_idx * 3 + 3].copy_from_slice(&atom.ref_xyz);
        }
        let mut xtc_bytes = Vec::new();
        let box_ang = [50.0f32, 0.0, 0.0, 0.0, 50.0, 0.0, 0.0, 0.0, 50.0];
        for i in 0..3usize {
            let mut f = base.clone();
            f[0] += i as f32 * 0.25;
            write_xtc_frame(&mut xtc_bytes, i as i32, i as f32 * 10.0, box_ang, &f, 1000.0)
                .expect("write xtc frame");
        }
        fs::write(&xtc_path, xtc_bytes).expect("write xtc");

        let fixtures_empty = tmp.0.join("empty_fixtures");
        let _ = fs::create_dir_all(&fixtures_empty);
        let core = StudioCore::new(fixtures_empty);
        let md_summary = core
            .open_md_session(MdOpenRequest {
                topology_path: top_path.to_string_lossy().into_owned(),
                trajectory_path: Some(xtc_path.to_string_lossy().into_owned()),
                strip_solvent: false,
                ligand_res: None,
                keep_pocket_waters_angstrom: None,
            })
            .expect("open md session");
        let (archive_bytes, _) = core
            .save_project(ProjectSaveRequest {
                title: Some("External Ref Policy Test".to_string()),
                notes: None,
                md_trajectory_policy: MdTrajectoryPolicy::ExternalRefOnly,
                auto_embed_max_bytes: None,
                bookmark: None,
                campaign: None,
                grid_boxes: BTreeMap::new(),
                hit_triage: BTreeMap::new(),
            })
            .expect("save external ref project");
        (tmp, top_path, xtc_path, md_summary.session_id, archive_bytes)
    }

    #[test]
    fn unc_and_device_paths_are_detected() {
        assert!(is_unc_or_device_path(r"\\server\share\traj.xtc"));
        assert!(is_unc_or_device_path("//server/share/traj.xtc"));
        assert!(is_unc_or_device_path(r"\\.\PhysicalDrive0"));
        assert!(is_unc_or_device_path(r"\\?\UNC\server\share\traj.xtc"));
        assert!(!is_unc_or_device_path(r"\\?\C:\Users\Demo\traj.xtc"));
        assert!(!is_unc_or_device_path("C:/Users/Demo/traj.xtc"));
    }

    #[test]
    fn external_reference_policy_denies_inspect_probe_and_enforces_granted_roots() {
        let (tmp, _top, _xtc, sid, archive_bytes) = build_external_md_archive();
        let other_root = TempDirGuard::new("kite_other_root");
        let fixtures_empty = tmp.0.join("empty_fixtures");

        // 1. ExternalReferencePolicy::Deny skips touching disk during inspect while still verifying blobs
        let inspect_core = StudioCore::new(fixtures_empty.clone());
        let inspect = inspect_core
            .inspect_project_with_policy(&archive_bytes, Some(&tmp.0), &ExternalReferencePolicy::Deny)
            .expect("inspect under Deny");
        assert!(inspect.integrity.verified);
        assert_eq!(inspect.integrity.missing_external_trajectories.len(), 1);
        assert!(
            inspect.integrity.missing_external_trajectories[0].contains("not probed"),
            "unexpected message: {:?}",
            inspect.integrity.missing_external_trajectories
        );

        // 2. Tampered archive (!verified) must NOT probe external files even under LocalDesktop
        let mut entries: Vec<(String, Vec<u8>)> = read_zip_stored(&archive_bytes, 4096, 64 * 1024 * 1024)
            .expect("unpack zip")
            .into_iter()
            .collect();
        let reg_entry = entries
            .iter_mut()
            .find(|(k, _)| k == "state/registry.json")
            .expect("registry.json present");
        reg_entry.1.push(b' ');
        let tampered_zip = write_zip_stored_owned(&entries).expect("repack zip");
        let tampered_inspect = inspect_core
            .inspect_project_with_policy(&tampered_zip, Some(&tmp.0), &ExternalReferencePolicy::LocalDesktop)
            .expect("inspect tampered archive");
        assert!(!tampered_inspect.integrity.verified);
        assert!(tampered_inspect.integrity.missing_external_trajectories.is_empty());

        // 3. GrantedRoots excluding tmp.0 blocks external trajectory resolution (falls back cleanly to detached frame 0)
        let denied_load_core = StudioCore::new(fixtures_empty.clone());
        let loaded_denied = denied_load_core
            .load_project_with_policy(
                &archive_bytes,
                None,
                &ExternalReferencePolicy::GrantedRoots(vec![other_root.0.clone()]),
            )
            .expect("load detached when root denied");
        assert!(loaded_denied.integrity.verified);
        assert_eq!(loaded_denied.integrity.missing_external_trajectories.len(), 1);
        assert!(denied_load_core.read_md_frame(&sid, 0, MdAlignMode::Ca, 1).is_ok());
        assert!(denied_load_core.read_md_frame(&sid, 1, MdAlignMode::Ca, 2).is_err());

        // 4. GrantedRoots including tmp.0 resolves external trajectory and unlocks all frames
        let allowed_load_core = StudioCore::new(fixtures_empty);
        let loaded_allowed = allowed_load_core
            .load_project_with_policy(
                &archive_bytes,
                None,
                &ExternalReferencePolicy::GrantedRoots(vec![tmp.0.clone()]),
            )
            .expect("load with granted root");
        assert!(loaded_allowed.integrity.verified);
        assert!(loaded_allowed.integrity.missing_external_trajectories.is_empty());
        assert!(allowed_load_core.read_md_frame(&sid, 2, MdAlignMode::Ca, 3).is_ok());
    }

    #[test]
    fn ks02_atomic_project_write_overwrites_cleanly_and_preserves_intact_file_on_error() {
        let tmp = TempDirGuard::new("ks02_atomic");
        let target = tmp.0.join("session.kiteproj");
        let original = b"ORIGINAL_INTACT_KITEPROJ_PAYLOAD";
        write_file_atomically(&target, original).expect("initial atomic write");
        assert_eq!(fs::read(&target).expect("read initial"), original);

        // Overwriting an existing file must replace it atomically and leave zero stray .tmp files
        let updated = b"UPDATED_KITEPROJ_PAYLOAD_V2";
        write_file_atomically(&target, updated).expect("overwrite atomic write");
        assert_eq!(fs::read(&target).expect("read updated"), updated);
        let leftovers: Vec<_> = fs::read_dir(&tmp.0)
            .expect("list dir")
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(leftovers.is_empty(), "stray temp files found: {leftovers:?}");

        // Failing to replace a directory path must return Err and leave zero stray .tmp files
        let dir_target = tmp.0.join("existing_dir_not_file");
        fs::create_dir_all(&dir_target).expect("create dir");
        assert!(write_file_atomically(&dir_target, b"should_fail").is_err());
        assert!(dir_target.is_dir());
        let leftovers_after_err: Vec<_> = fs::read_dir(&tmp.0)
            .expect("list dir")
            .filter_map(|e| e.ok())
            .filter(|e| e.file_name().to_string_lossy().contains(".tmp-"))
            .collect();
        assert!(
            leftovers_after_err.is_empty(),
            "failed atomic write leaked temp files: {leftovers_after_err:?}"
        );
    }

    #[test]
    fn ks02_ks03a_ks04_save_and_reload_roundtrip_with_and_without_campaign() {
        use kite_proto::{
            AffinityMode, ApexPipeline, Boltz2AffinityRunSummary, CampaignSpec, DockingJobResult,
            DockingJobSpec, DockingPoseRow, KiteProfile, PoseAffinityMetrics, ReproducibilityGrade,
        };

        let tmp = TempDirGuard::new("ks02_roundtrip");
        let fixtures_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .parent()
            .unwrap()
            .parent()
            .unwrap()
            .join("assets")
            .join("demo")
            .join("fixtures");
        if !fixtures_dir.join("2HYY.pdb").is_file() {
            return;
        }
        let dummy_bin = tmp.0.join("kite-dummy.exe");
        fs::write(&dummy_bin, b"dummy pinned binary bytes").expect("write dummy bin");

        for with_campaign in [false, true] {
            let core = StudioCore::new(fixtures_dir.clone());
            let mut spec = DockingJobSpec {
                complex_id: "2HYY".to_string(),
                pipeline: ApexPipeline::Dock,
                profile: KiteProfile::Hop,
                seed: 42,
                grid_box: GridBox {
                    center: [14.8775, 16.836, 17.241],
                    size: [23.9, 21.6, 16.8],
                    padding_angstrom: 4.0,
                },
                ..Default::default()
            };
            // Intentionally feed stale kite3_grid_lbfgs=true to verify store_docking_run reconciles KS-03a
            spec.search.kite3_grid_lbfgs = true;
            spec.search.kite_ga_chemplp = false;

            let result = DockingJobResult {
                complex_id: "2HYY".to_string(),
                pipeline: ApexPipeline::Dock,
                profile: KiteProfile::Hop,
                grid_box: spec.grid_box.clone(),
                active_engines: vec!["kite_ga".to_string()],
                seed: 20261201,
                cnn_device: "cpu".to_string(),
                compute_backend: "cpu (25 CPU workers)".to_string(),
                binary_path: dummy_bin.display().to_string(),
                binary_version: "kite-apex-plus-aff 1.0.0-alpha.4".to_string(),
                poses: vec![DockingPoseRow {
                    pose_id: 1,
                    affinity_kcal: -11.50,
                    source_engine: "kite_ga".to_string(),
                    cnn_score: Some(0.855),
                    cnn_affinity_pk: Some(8.4315),
                    native_score: Some(-79.49),
                    crystal_rmsd_angstrom: Some(0.88),
                    boltz2_affinity: Some(PoseAffinityMetrics {
                        affinity_rank: 1,
                        est_pk: 7.42,
                        s_rank: 0.81,
                        p_bind: 0.94,
                        ..Default::default()
                    }),
                    ..Default::default()
                }],
                boltz2_affinity: Some(Boltz2AffinityRunSummary {
                    affinity_mode: AffinityMode::Hybrid,
                    gpu_device: "NVIDIA GeForce RTX 4070 Laptop GPU".to_string(),
                    binary_path: Some(dummy_bin.display().to_string()),
                    binary_version: Some("kite-apex-plus-aff 1.0.0-alpha.4".to_string()),
                    n_poses_scored: 1,
                    hybrid_pk: Some(7.42),
                    ..Default::default()
                }),
                ..Default::default()
            };

            let stored_res = core.store_docking_run(spec, result);
            assert_eq!(stored_res.run_id, 1);

            let campaign = with_campaign.then(|| CampaignSpec {
                name: "Leukemia Selectivity Campaign".to_string(),
                ..Default::default()
            });

            let (bytes, save_summary) = core
                .save_project(ProjectSaveRequest {
                    title: Some(if with_campaign { "With Campaign" } else { "Single Run" }.to_string()),
                    notes: Some("KS-02 round-trip".to_string()),
                    md_trajectory_policy: MdTrajectoryPolicy::AutoThreshold,
                    auto_embed_max_bytes: None,
                    bookmark: None,
                    campaign: campaign.clone(),
                    grid_boxes: BTreeMap::new(),
                    hit_triage: BTreeMap::new(),
                })
                .expect("save_project");
            assert_eq!(save_summary.run_manifests.len(), 1);
            assert_eq!(
                save_summary.run_manifests[0].reproducibility_grade,
                ReproducibilityGrade::MixedCpuGpuSeeded
            );
            assert_eq!(save_summary.run_manifests[0].requested_seed, Some(42));
            assert_eq!(save_summary.run_manifests[0].effective_seed, 20261201);

            let proj_file = tmp.0.join(if with_campaign { "with_camp.kiteproj" } else { "no_camp.kiteproj" });
            write_file_atomically(&proj_file, &bytes).expect("atomic save to disk");

            // Reload into a completely fresh StudioCore (simulates app restart)
            let fresh_core = StudioCore::new(fixtures_dir.clone());
            let disk_bytes = fs::read(&proj_file).expect("read saved kiteproj");
            let loaded = fresh_core
                .load_project(&disk_bytes, Some(&tmp.0))
                .expect("load_project");
            assert!(loaded.integrity.verified);
            assert_eq!(loaded.manifest.campaign.is_some(), with_campaign);
            let restored_run = fresh_core.get_docking_run(1).expect("restored run #1");
            assert!(restored_run.spec.search.kite_ga_chemplp);
            assert!(!restored_run.spec.search.kite3_grid_lbfgs);
            assert_eq!(restored_run.result.poses.len(), 1);
            assert_eq!(
                restored_run.result.poses[0]
                    .boltz2_affinity
                    .as_ref()
                    .map(|a| a.est_pk),
                Some(7.42)
            );
            assert_eq!(
                restored_run.run_manifest.reproducibility_grade,
                ReproducibilityGrade::MixedCpuGpuSeeded
            );
            assert_eq!(restored_run.run_manifest.requested_seed, Some(42));
            assert_eq!(restored_run.run_manifest.effective_seed, 20261201);
        }
    }

    #[test]
    fn ks17_same_atom_count_different_ligand_rejected_even_on_signed_archive() {
        let fixtures_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures_dir.clone());
        let sdf_n = "\
lig_n
  KITE    3D

  4  3  0  0  0  0  0  0  0  0999 V2000
   12.0000   22.0000    6.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   13.4500   22.1000    6.1500 C   0  0  0  0  0  0  0  0  0  0  0  0
   14.2000   23.2500    5.7500 O   0  0  0  0  0  0  0  0  0  0  0  0
   11.2000   23.1000    6.3500 N   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  2  3  2  0  0  0  0
  1  4  1  0  0  0  0
M  END
$$$$
";
        let sdf_s = sdf_n.replace("   N   ", "   S   ").replace("lig_n", "lig_s");
        let lig_n = core
            .register_ligands(kite_proto::UploadLigandsRequest {
                filename: "lig_n.sdf".to_string(),
                content: sdf_n.to_string(),
                format: None,
            })
            .expect("lig_n")
            .added[0]
            .ligand_id
            .clone();
        let lig_s = core
            .register_ligands(kite_proto::UploadLigandsRequest {
                filename: "lig_s.sdf".to_string(),
                content: sdf_s,
                format: None,
            })
            .expect("lig_s")
            .added[0]
            .ligand_id
            .clone();

        let gbox = core.auto_grid_box("2HYY", 4.0).expect("2HYY box");
        let mut spec = kite_proto::DockingJobSpec::with_defaults("2HYY", gbox.clone());
        spec.ligand_id = Some(lig_n.clone());
        let res = kite_proto::DockingJobResult {
            run_id: 1,
            complex_id: "2HYY".to_string(),
            ligand_id: Some(lig_n.clone()),
            grid_box: gbox,
            poses: vec![kite_proto::DockingPoseRow {
                pose_id: 1,
                coords_centered: vec![0.0; 4 * 3],
                ..Default::default()
            }],
            ..Default::default()
        };
        let stored = core.store_docking_run(spec, res);
        let (orig_zip, _) = core
            .save_project(ProjectSaveRequest {
                bookmark: Some(ProjectViewBookmark {
                    active_complex: Some("2HYY".to_string()),
                    active_run_id: Some(stored.run_id),
                    ..Default::default()
                }),
                ..Default::default()
            })
            .expect("save archive");

        // Re-sign archive after swapping run ligand_id -> lig_s (identical 4-atom count, DIFFERENT ligand_sha256!)
        let mut entries = crate::zip_archive::read_zip_stored(&orig_zip, 4096, 64 * 1024 * 1024)
            .expect("unpack");
        let run_path = format!("runs/run_{:04}.json", stored.run_id);
        let mut run_json: serde_json::Value =
            serde_json::from_slice(entries.get(&run_path).expect("run entry")).expect("parse run");
        run_json["spec"]["ligand_id"] = serde_json::Value::String(lig_s.clone());
        run_json["result"]["ligand_id"] = serde_json::Value::String(lig_s);
        let new_run_bytes = serde_json::to_vec_pretty(&run_json).expect("encode run");
        let new_run_sha = sha256_hex(&new_run_bytes);
        entries.insert(run_path.clone(), new_run_bytes);

        let mut manifest: ProjectManifest =
            serde_json::from_slice(entries.get("kiteproj.json").expect("manifest")).expect("parse manifest");
        manifest.entry_digests.insert(run_path, new_run_sha);
        manifest.manifest_sha256 = compute_manifest_sha256(&manifest);
        entries.insert("kiteproj.json".to_string(), serde_json::to_vec_pretty(&manifest).expect("encode manifest"));

        let resigned_pairs: Vec<(String, Vec<u8>)> = entries.into_iter().collect();
        let resigned_zip = crate::zip_archive::write_zip_stored_owned(&resigned_pairs).expect("repack");

        let loaded = StudioCore::new(fixtures_dir)
            .load_project(&resigned_zip, None)
            .expect("signed archive loads cleanly");
        assert!(loaded.integrity.verified);
        assert!(
            loaded.active_docking_result.is_none(),
            "KS-17: Even on a cryptographically signed archive, same-atom-count ligand_sha256 mismatch MUST reject run"
        );
        assert!(
            loaded
                .integrity
                .fixture_drift_warnings
                .iter()
                .any(|w| w.contains("incompatible")),
            "Expected incompatibility warning, got {:?}",
            loaded.integrity.fixture_drift_warnings
        );
    }

    #[test]
    fn ks17_cross_platform_crlf_lf_receptor_sha256_restores_valid_run_while_rejecting_mutated_content() {
        let fixtures_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures_dir.clone());
        let raw_2hyy = fs::read_to_string(fixtures_dir.join("2HYY.pdb")).expect("read 2HYY");
        let crlf_sha = sha256_hex(raw_2hyy.replace("\r\n", "\n").replace('\n', "\r\n").as_bytes());

        let gbox = core.auto_grid_box("2HYY", 4.0).expect("2HYY box");
        let spec = kite_proto::DockingJobSpec::with_defaults("2HYY", gbox.clone());
        let res = kite_proto::DockingJobResult {
            run_id: 1,
            complex_id: "2HYY".to_string(),
            grid_box: gbox,
            poses: vec![kite_proto::DockingPoseRow {
                pose_id: 1,
                coords_centered: vec![0.0; 37 * 3],
                ..Default::default()
            }],
            ..Default::default()
        };
        let stored = core.store_docking_run(spec, res);
        let (orig_zip, _) = core
            .save_project(ProjectSaveRequest {
                bookmark: Some(ProjectViewBookmark {
                    active_complex: Some("2HYY".to_string()),
                    active_run_id: Some(stored.run_id),
                    ..Default::default()
                }),
                ..Default::default()
            })
            .expect("save archive");

        // Case 1: Run manifest carries CRLF digest of 2HYY.pdb (e.g. saved on Windows CRLF checkout) -> MUST restore!
        let resign_with_rec_sha = |rec_sha: &str| -> Vec<u8> {
            let mut entries = crate::zip_archive::read_zip_stored(&orig_zip, 4096, 64 * 1024 * 1024).expect("unpack");
            let run_path = format!("runs/run_{:04}.json", stored.run_id);
            let mut run_json: serde_json::Value =
                serde_json::from_slice(entries.get(&run_path).expect("run")).expect("parse");
            run_json["run_manifest"]["receptor_sha256"] = serde_json::Value::String(rec_sha.to_string());
            let new_run_bytes = serde_json::to_vec_pretty(&run_json).expect("encode");
            let new_run_sha = sha256_hex(&new_run_bytes);
            entries.insert(run_path.clone(), new_run_bytes);
            let mut manifest: ProjectManifest =
                serde_json::from_slice(entries.get("kiteproj.json").expect("manifest")).expect("parse");
            manifest.entry_digests.insert(run_path, new_run_sha);
            manifest.manifest_sha256 = compute_manifest_sha256(&manifest);
            entries.insert("kiteproj.json".to_string(), serde_json::to_vec_pretty(&manifest).expect("encode"));
            let pairs: Vec<(String, Vec<u8>)> = entries.into_iter().collect();
            crate::zip_archive::write_zip_stored_owned(&pairs).expect("repack")
        };

        let crlf_zip = resign_with_rec_sha(&crlf_sha);
        let loaded_crlf = StudioCore::new(fixtures_dir.clone())
            .load_project(&crlf_zip, None)
            .expect("load CRLF archive");
        assert!(
            loaded_crlf.active_docking_result.is_some(),
            "CRLF vs LF line-ending difference on identical 2HYY.pdb MUST restore valid docking run"
        );

        // Case 2: Different receptor content hash -> STILL rejected!
        let bogus_zip = resign_with_rec_sha("0000000000000000000000000000000000000000000000000000000000000000");
        let loaded_bogus = StudioCore::new(fixtures_dir)
            .load_project(&bogus_zip, None)
            .expect("load bogus hash archive");
        assert!(
            loaded_bogus.active_docking_result.is_none(),
            "Genuine receptor content mismatch MUST still be rejected"
        );
    }

    #[test]
    fn infer_archived_engine_id_distinguishes_managed_vina_family_engines() {
        use kite_proto::EngineId;

        let fp = |role: &str, path: &str, ver: &str| BinaryFingerprint {
            role: role.to_string(),
            binary_path: path.to_string(),
            binary_version: ver.to_string(),
            sha256: Some("0".repeat(64)),
            file_bytes: Some(1024),
            host_os: "macos".to_string(),
            host_arch: "aarch64".to_string(),
            gpu_device: None,
            compute_device: None,
        };

        assert_eq!(
            infer_archived_engine_id(&fp(
                "docking",
                "/Users/demo/Library/Application Support/KITE-STUDIO/engines/qvina2/qvina2",
                "2.1"
            )),
            Some(EngineId::QuickVina2)
        );
        assert_eq!(
            infer_archived_engine_id(&fp(
                "docking",
                "/Users/demo/Library/Application Support/KITE-STUDIO/engines/qvina_w/qvina-w",
                "1.2"
            )),
            Some(EngineId::QuickVinaW)
        );
        assert_eq!(
            infer_archived_engine_id(&fp(
                "docking",
                "/Applications/KITE Studio.app/Contents/Resources/resources/bin/vina",
                "AutoDock Vina v1.2.7"
            )),
            Some(EngineId::AutoDockVina)
        );
        assert_eq!(
            infer_archived_engine_id(&fp("docking", "/engines/smina/smina", "2020.12.10")),
            Some(EngineId::Smina)
        );
        assert_eq!(
            infer_archived_engine_id(&fp("docking", "/engines/gnina/gnina", "1.3.3")),
            Some(EngineId::GninaStandalone)
        );
        assert_eq!(
            infer_archived_engine_id(&fp(
                "docking",
                "/engines/autodock_gpu/autodock_gpu_128wi",
                "1.6"
            )),
            Some(EngineId::AutoDockGpu)
        );
        assert_eq!(
            infer_archived_engine_id(&fp(
                "docking",
                "/engines/kite_apex_metal/kite-apex-plus-aff",
                "1.0.0-alpha.4"
            )),
            Some(EngineId::KiteApex)
        );
        assert_eq!(
            infer_archived_engine_id(&fp(
                "boltz2_affinity",
                "/engines/kite_apex_metal/kite-apex-plus-aff",
                "1.0.0-alpha.4"
            )),
            Some(EngineId::Boltz2Affinity)
        );
    }

    #[test]
    fn hit_triage_sha256_detects_tampering_stripping_and_preserves_legacy_v1() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);
        let mut triage = BTreeMap::new();
        triage.insert(
            "DEMO_STI_01".to_string(),
            kite_proto::HitTriageEntry {
                key: "2HYY::DEMO_STI_01".to_string(),
                complex_id: "2HYY".to_string(),
                ligand_id: "DEMO_STI_01".to_string(),
                ligand_name: Some("Imatinib".to_string()),
                pose_id: Some(1),
                status: kite_proto::HitTriageStatus::Keep,
                note: "Verified hinge contact".to_string(),
                updated_at_ms: 1_700_000_000_000,
            },
        );
        let (archive_bytes, _) = core
            .save_project(ProjectSaveRequest {
                title: Some("Triage Digest Unit Test".to_string()),
                hit_triage: triage,
                ..Default::default()
            })
            .expect("save project");

        // Helper to rewrite kiteproj.json cleanly with valid ZIP CRC-32
        let rewrite_manifest = |raw_zip: &[u8], mutate: &dyn Fn(&mut ProjectManifest)| -> Vec<u8> {
            let mut entries = read_zip_stored(
                raw_zip,
                MAX_PROJECT_ARCHIVE_ENTRIES,
                MAX_PROJECT_ARCHIVE_BYTES,
            )
            .expect("read zip");
            let mut mf: ProjectManifest =
                serde_json::from_slice(entries.get("kiteproj.json").unwrap()).unwrap();
            mutate(&mut mf);
            entries.insert(
                "kiteproj.json".to_string(),
                serde_json::to_vec_pretty(&mf).unwrap(),
            );
            let pairs: Vec<(String, Vec<u8>)> = entries.into_iter().collect();
            write_zip_stored_owned(&pairs).expect("rezip")
        };

        // 1. Mutating hit_triage note while keeping manifest_sha256 unchanged -> fails hit_triage_sha256
        let tampered_note = rewrite_manifest(&archive_bytes, &|mf| {
            mf.hit_triage.get_mut("DEMO_STI_01").unwrap().note = "TAMPERED".to_string();
        });
        let rep1 = core.inspect_project(&tampered_note, None).expect("inspect 1");
        assert!(!rep1.integrity.verified);
        assert!(rep1
            .integrity
            .tampered_blobs
            .iter()
            .any(|s| s.contains("hit_triage")));

        // 2. Stripping hit_triage_sha256 from a new archive -> fails manifest_sha256
        let stripped = rewrite_manifest(&archive_bytes, &|mf| {
            mf.hit_triage_sha256 = None;
        });
        let rep2 = core.inspect_project(&stripped, None).expect("inspect 2");
        assert!(!rep2.integrity.verified);
        assert!(!rep2.integrity.manifest_sha256_ok);

        // 3. Genuine legacy v1 archive (manifest_sha256 computed without hit_triage_sha256) -> verifies with legacy warning
        let legacy_v1 = rewrite_manifest(&archive_bytes, &|mf| {
            mf.hit_triage_sha256 = None;
            mf.manifest_sha256 = compute_manifest_sha256(mf);
        });
        let rep3 = core.inspect_project(&legacy_v1, None).expect("inspect 3");
        assert!(rep3.integrity.verified);
        assert!(rep3.integrity.manifest_sha256_ok);
        assert!(rep3
            .integrity
            .fixture_drift_warnings
            .iter()
            .any(|w| w.contains("hit_triage_sha256")));
    }
}
