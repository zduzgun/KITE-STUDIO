// SPDX-License-Identifier: Apache-2.0
//! Core PDB parsing, fixture management, benchmark generation, and KITE Apex docking engine.

pub mod analysis;
pub mod apex;
pub mod blender;
pub mod bundle;
pub mod campaign;
pub mod compare;
pub mod density;
pub mod diagram2d;
pub mod export;
pub mod formats;
pub mod hydrosite;
pub mod medchem;
pub mod mutation;
pub mod online_hub;
pub mod pharmacophore;
pub mod pockets;
pub mod project;
pub mod registry;
pub(crate) mod runtime;
pub mod sha256;
pub mod superpose;
pub mod surface;
pub mod trust_shield;
pub mod zip_archive;

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{SystemTime, UNIX_EPOCH};

use kite_md::{
    compare_md_reports, export_md_csv, finalize_binding_energy_report, parse_thermodynamics_bytes,
    parse_thermodynamics_file, MdError, MdSession,
};
use kite_proto::{
    encode_frame, encode_pose_frame, fnv1a32, AlanineScanReport, AlanineScanRequest,
    ApexCalibrateRequest, ApexCalibrationReport,
    ApexCiteRequest, ApexCiteResponse, ApexDoctorReport, ApexDoctorRequest, ApexLicensesRequest,
    ApexLicensesResponse, ApexScoreMode, ApexScoreReport, ApexScoreRequest, ApexTypeRawReport,
    ApexTypeRawRequest, ApexVerifyScoresReport, ApexVerifyScoresRequest, BatchDockingReport,
    BatchDockingSpec, BatchExportFormat, BatchProgressEvent, ChemblBioactivityReport,
    ChemblTargetSearchRequest, ComplexSequenceReport, ComplexSummary, DensityContourRequest,
    DensityLoadRequest, DensityValidationReport, DockingCapabilities, DockingJobResult,
    DockingJobSpec, DockingProgressEvent, FrameKind, GridBox, HydroSiteReport, HydroSiteRequest,
    InteractionDiagram2dReport, InteractionKind, InteractionRow, KiteErrorCode, LigandLibraryItem,
    MdAlignMode, MdAnalysisReport, MdAnalyzeRequest, MdBindingEnergyReport, MdBindingEnergyRequest,
    MdBindingScoreEngine, MdComparisonReport, MdComparisonRequest, MdCrypticPocketReport,
    MdCrypticPocketRequest, MdEnsembleExportReport, MdEnsembleExportRequest, MdExportKind,
    MdGeometrySeriesReport, MdGeometrySeriesRequest, MdOpenRequest, MdSessionSummary,
    MdThermodynamicsReport, MdThermodynamicsRequest, MdUploadRequest, MeasureGeometryRequest,
    MeasurementResult, MedChemAnalyzeReport, MedChemAnalyzeRequest, MolecularSurfaceRequest,
    MultiProteinBatchProgressEvent, MultiProteinBatchReport, MultiProteinBatchSpec,
    OnlineLigandFetchReport, OnlineLigandFetchRequest, OnlineStructureFetchReport,
    OnlineStructureFetchRequest, PharmacophoreExtractRequest, PharmacophoreModel,
    PharmacophoreScreenReport, PharmacophoreScreenRequest, PocketDiscoveryReport,
    PocketDiscoveryRequest, PointMutationReport, PointMutationRequest, PosePayload,
    PoseStrainReport, PoseStrainRequest, PrepConfig, ProtonationSensitivityReport,
    ProtonationSensitivityRequest, ProvenanceActor, ProvenanceEntry, ReceptorFormat,
    ReceptorPrepReport, ResolvedMatrixPlan, RGroupDesignReport, RGroupMutateRequest,
    RuntimeManifest, StructuredError, SuperposeRequest, SuperposeResult, SurfaceSasaMetrics,
    UploadLigandsRequest, UploadLigandsResponse, UploadReceptorRequest, UploadedReceptorResponse,
    PROTOCOL_VERSION,
};
use serde::{Deserialize, Serialize};
use thiserror::Error;

pub use project::archive::ExternalReferencePolicy;

/// Canonical PDB atom identifier tuple `(model, chain, res_seq, ins_code, res_name, atom_name, alt_loc)`.
#[derive(Debug, Clone, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct CanonicalAtomId {
    pub model: u16,
    pub chain: String,
    pub res_seq: i32,
    pub ins_code: char,
    pub res_name: String,
    pub atom_name: String,
    pub alt_loc: char,
}

/// A parsed heavy atom from a PDB file, with coordinates centered at the ligand centroid.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ParsedAtom {
    pub id: CanonicalAtomId,
    pub serial: i32,
    pub x: f32,
    pub y: f32,
    pub z: f32,
    pub elem: String,
    pub is_hetatm: bool,
}

/// Secondary structure span extracted from PDB `HELIX` or `SHEET` records.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SecondaryStructureSpan {
    pub kind: char,
    pub chain: String,
    pub start: i32,
    pub end: i32,
}

/// Complete parsed protein-ligand complex ready for serialization into `TopologyBytes`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ParsedComplex {
    pub summary: ComplexSummary,
    pub centroid: [f64; 3],
    pub protein_atoms: Vec<ParsedAtom>,
    pub ligand_atoms: Vec<ParsedAtom>,
    pub helices: Vec<SecondaryStructureSpan>,
    pub sheets: Vec<SecondaryStructureSpan>,
}

/// Errors returned by [`StudioCore`].
#[derive(Debug, Error)]
pub enum CoreError {
    #[error("invalid complex identifier: {0:?}")]
    InvalidComplexId(String),

    #[error("complex fixture {id:?} not found in {dir}")]
    ComplexNotFound { id: String, dir: String },

    #[error("complex {0:?} contains no ligand atoms")]
    NoLigandAtoms(String),

    #[error("failed to read PDB fixture {path}: {source}")]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },

    #[error("failed to parse PDB fixture {id:?}: {reason}")]
    Parse { id: String, reason: String },

    #[error(
        "invalid centered ligand coordinates for {id:?}: expected {expected} floats ({atoms} atoms), got {actual}"
    )]
    InvalidLigandCoords {
        id: String,
        atoms: usize,
        expected: usize,
        actual: usize,
    },

    #[error("invalid grid box configuration: {0}")]
    InvalidGridBox(String),

    #[error("invalid docking configuration for {field}: {reason}")]
    InvalidDockingConfig { field: String, reason: String },

    #[error("no search engines selected in KITE Apex configuration")]
    NoSearchEnginesSelected,

    #[error("unavailable KITE binary: {0}")]
    UnavailableKiteBinary(String),

    #[error("external KITE binary failed: {message}")]
    ExternalBinaryFailed {
        message: String,
        detail: Option<String>,
    },

    #[error("unsupported compute device: {0}")]
    UnsupportedComputeDevice(String),

    #[error("failed to serialize topology payload: {0}")]
    Serialize(#[from] serde_json::Error),

    #[error("unsupported molecular format: {0}")]
    UnsupportedFormat(String),

    #[error("ligand screening library is empty: {0}")]
    EmptyLigandLibrary(String),

    #[error("ligand {0:?} not found in session library")]
    LigandNotFound(String),

    #[error("batch screening job {0:?} not found")]
    BatchNotFound(String),

    #[error("batch screening job {0:?} was cancelled")]
    BatchCancelled(String),

    #[error("invalid geometry measurement: {0}")]
    InvalidMeasurement(String),

    #[error("invalid structural superposition: {0}")]
    InvalidSuperpose(String),

    #[error("MD session {0:?} not found")]
    MdSessionNotFound(String),

    #[error("invalid MD trajectory or topology input: {0}")]
    InvalidMdInput(String),

    #[error("action requires an active live KITE Studio window: {0}")]
    RequiresLiveWindow(String),

    #[error("access denied: {0}")]
    AccessDenied(String),

    #[error("agent or workbench session lost: {0}")]
    SessionLost(String),

    #[error("UI revision conflict: {0}")]
    RevisionConflict(String),

    #[error("invalid .kiteproj project archive: {0}")]
    InvalidProjectArchive(String),

    #[error("project archive integrity verification failed: {0}")]
    ProjectIntegrityFailed(String),

    #[error("campaign target has no assigned ligands: {0}")]
    CampaignEmptyTarget(String),

    #[error("apo protein target requires explicit Custom Box or Blind confirmation: {0}")]
    CampaignApoBlindUnconfirmed(String),

    #[error("campaign assignment references unresolved ligand set or protein group: {0}")]
    CampaignUnresolvedSet(String),
}

impl CoreError {
    /// Converts a [`CoreError`] into a wire-safe [`StructuredError`] with canonical [`KiteErrorCode`].
    pub fn to_structured_error(&self) -> StructuredError {
        match self {
            Self::InvalidComplexId(_) => StructuredError {
                code: KiteErrorCode::InvalidComplexId,
                message: self.to_string(),
                field: Some("complex_id".to_string()),
                detail: None,
            },
            Self::ComplexNotFound { id, dir } => StructuredError {
                code: KiteErrorCode::ComplexNotFound,
                message: self.to_string(),
                field: Some("complex_id".to_string()),
                detail: Some(format!("id={id}, dir={dir}")),
            },
            Self::NoLigandAtoms(_) => StructuredError {
                code: KiteErrorCode::NoLigandAtoms,
                message: self.to_string(),
                field: Some("complex_id".to_string()),
                detail: None,
            },
            Self::Io { path, .. } => StructuredError {
                code: KiteErrorCode::IoError,
                message: self.to_string(),
                field: None,
                detail: Some(path.clone()),
            },
            Self::Parse { id, reason } => StructuredError {
                code: KiteErrorCode::ParseError,
                message: self.to_string(),
                field: None,
                detail: Some(format!("{id}: {reason}")),
            },
            Self::InvalidLigandCoords { .. } => StructuredError {
                code: KiteErrorCode::InvalidLigandCoords,
                message: self.to_string(),
                field: Some("coords_centered".to_string()),
                detail: None,
            },
            Self::InvalidGridBox(_) => StructuredError {
                code: KiteErrorCode::InvalidGridBox,
                message: self.to_string(),
                field: Some("grid_box".to_string()),
                detail: None,
            },
            Self::InvalidDockingConfig { field, reason } => StructuredError {
                code: KiteErrorCode::InvalidDockingConfig,
                message: self.to_string(),
                field: Some(field.clone()),
                detail: Some(reason.clone()),
            },
            Self::NoSearchEnginesSelected => StructuredError {
                code: KiteErrorCode::NoSearchEnginesSelected,
                message: self.to_string(),
                field: Some("search".to_string()),
                detail: None,
            },
            Self::UnavailableKiteBinary(detail) => StructuredError {
                code: KiteErrorCode::UnavailableKiteBinary,
                message: self.to_string(),
                field: Some("execution.kite_bin_path".to_string()),
                detail: Some(detail.clone()),
            },
            Self::ExternalBinaryFailed { message, detail } => StructuredError {
                code: KiteErrorCode::ExternalBinaryFailed,
                message: message.clone(),
                field: Some("execution.kite_bin_path".to_string()),
                detail: detail.clone(),
            },
            Self::UnsupportedComputeDevice(detail) => StructuredError {
                code: KiteErrorCode::UnsupportedComputeDevice,
                message: self.to_string(),
                field: Some("runtime.compute_device".to_string()),
                detail: Some(detail.clone()),
            },
            Self::Serialize(err) => StructuredError {
                code: KiteErrorCode::InternalError,
                message: self.to_string(),
                field: None,
                detail: Some(err.to_string()),
            },
            Self::UnsupportedFormat(detail) => StructuredError {
                code: KiteErrorCode::UnsupportedFormat,
                message: self.to_string(),
                field: Some("format".to_string()),
                detail: Some(detail.clone()),
            },
            Self::EmptyLigandLibrary(detail) => StructuredError {
                code: KiteErrorCode::EmptyLigandLibrary,
                message: self.to_string(),
                field: Some("ligand_ids".to_string()),
                detail: Some(detail.clone()),
            },
            Self::LigandNotFound(id) => StructuredError {
                code: KiteErrorCode::LigandNotFound,
                message: self.to_string(),
                field: Some("ligand_id".to_string()),
                detail: Some(id.clone()),
            },
            Self::BatchNotFound(id) => StructuredError {
                code: KiteErrorCode::BatchNotFound,
                message: self.to_string(),
                field: Some("batch_id".to_string()),
                detail: Some(id.clone()),
            },
            Self::BatchCancelled(id) => StructuredError {
                code: KiteErrorCode::BatchCancelled,
                message: self.to_string(),
                field: Some("batch_id".to_string()),
                detail: Some(id.clone()),
            },
            Self::InvalidMeasurement(reason) => StructuredError {
                code: KiteErrorCode::InvalidMeasurement,
                message: self.to_string(),
                field: Some("atoms".to_string()),
                detail: Some(reason.clone()),
            },
            Self::InvalidSuperpose(reason) => StructuredError {
                code: KiteErrorCode::InvalidSuperpose,
                message: self.to_string(),
                field: Some("superpose".to_string()),
                detail: Some(reason.clone()),
            },
            Self::MdSessionNotFound(id) => StructuredError {
                code: KiteErrorCode::MdSessionNotFound,
                message: self.to_string(),
                field: Some("session_id".to_string()),
                detail: Some(id.clone()),
            },
            Self::InvalidMdInput(reason) => StructuredError {
                code: KiteErrorCode::InvalidMdInput,
                message: self.to_string(),
                field: Some("md".to_string()),
                detail: Some(reason.clone()),
            },
            Self::RequiresLiveWindow(detail) => StructuredError {
                code: KiteErrorCode::RequiresLiveWindow,
                message: self.to_string(),
                field: None,
                detail: Some(detail.clone()),
            },
            Self::AccessDenied(detail) => StructuredError {
                code: KiteErrorCode::AccessDenied,
                message: self.to_string(),
                field: None,
                detail: Some(detail.clone()),
            },
            Self::SessionLost(detail) => StructuredError {
                code: KiteErrorCode::SessionLost,
                message: self.to_string(),
                field: None,
                detail: Some(detail.clone()),
            },
            Self::RevisionConflict(detail) => StructuredError {
                code: KiteErrorCode::RevisionConflict,
                message: self.to_string(),
                field: Some("expected_revision".to_string()),
                detail: Some(detail.clone()),
            },
            Self::InvalidProjectArchive(detail) => StructuredError {
                code: KiteErrorCode::InvalidProjectArchive,
                message: self.to_string(),
                field: Some("project".to_string()),
                detail: Some(detail.clone()),
            },
            Self::ProjectIntegrityFailed(detail) => StructuredError {
                code: KiteErrorCode::ProjectIntegrityFailed,
                message: self.to_string(),
                field: Some("manifest_sha256".to_string()),
                detail: Some(detail.clone()),
            },
            Self::CampaignEmptyTarget(detail) => StructuredError {
                code: KiteErrorCode::CampaignEmptyTarget,
                message: self.to_string(),
                field: Some("targets".to_string()),
                detail: Some(detail.clone()),
            },
            Self::CampaignApoBlindUnconfirmed(detail) => StructuredError {
                code: KiteErrorCode::CampaignApoBlindUnconfirmed,
                message: self.to_string(),
                field: Some("targets".to_string()),
                detail: Some(detail.clone()),
            },
            Self::CampaignUnresolvedSet(detail) => StructuredError {
                code: KiteErrorCode::CampaignUnresolvedSet,
                message: self.to_string(),
                field: Some("campaign".to_string()),
                detail: Some(detail.clone()),
            },
        }
    }
}

fn map_md_error(err: MdError) -> CoreError {
    match err {
        MdError::SessionNotFound(id) => CoreError::MdSessionNotFound(id),
        MdError::InvalidInput(msg) => CoreError::InvalidMdInput(msg),
        MdError::Io { path, source } => CoreError::Io { path, source },
        MdError::Proto(e) => CoreError::InvalidMdInput(e.to_string()),
    }
}

/// Decodes standard Base64 ASCII text (ignoring ASCII whitespace) into raw bytes.
pub fn decode_base64_standard(input: &str) -> Result<Vec<u8>, CoreError> {
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.is_empty() {
        return Ok(Vec::new());
    }
    if !clean.len().is_multiple_of(4) {
        return Err(CoreError::InvalidMdInput(
            "invalid base64 trajectory payload length".to_string(),
        ));
    }
    let decode_char = |c: u8| -> Result<u8, CoreError> {
        match c {
            b'A'..=b'Z' => Ok(c - b'A'),
            b'a'..=b'z' => Ok(c - b'a' + 26),
            b'0'..=b'9' => Ok(c - b'0' + 52),
            b'+' => Ok(62),
            b'/' => Ok(63),
            _ => Err(CoreError::InvalidMdInput(format!(
                "invalid base64 character {:?}",
                c as char
            ))),
        }
    };
    let mut out = Vec::with_capacity((clean.len() / 4) * 3);
    for (idx, chunk) in clean.as_chunks::<4>().0.iter().enumerate() {
        let is_last = (idx + 1) * 4 == clean.len();
        let a = decode_char(chunk[0])?;
        let b = decode_char(chunk[1])?;
        let pad2 = chunk[2] == b'=';
        let pad3 = chunk[3] == b'=';
        if (pad2 || pad3) && !is_last {
            return Err(CoreError::InvalidMdInput(
                "unexpected '=' padding in base64 payload".to_string(),
            ));
        }
        if pad2 && !pad3 {
            return Err(CoreError::InvalidMdInput(
                "malformed '=' padding in base64 payload".to_string(),
            ));
        }
        let c = if pad2 { 0 } else { decode_char(chunk[2])? };
        let d = if pad3 { 0 } else { decode_char(chunk[3])? };
        out.push((a << 2) | (b >> 4));
        if !pad2 {
            out.push((b << 4) | (c >> 2));
        }
        if !pad3 {
            out.push((c << 6) | d);
        }
    }
    Ok(out)
}

/// Encodes raw bytes using RFC 4648 standard Base64 (`+`, `/`, `=` padding).
pub fn encode_base64_standard(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0] as usize;
        let b1 = chunk.get(1).copied().unwrap_or(0) as usize;
        let b2 = chunk.get(2).copied().unwrap_or(0) as usize;
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[(triple >> 18) & 0x3F] as char);
        out.push(TABLE[(triple >> 12) & 0x3F] as char);
        if chunk.len() > 1 {
            out.push(TABLE[(triple >> 6) & 0x3F] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[triple & 0x3F] as char);
        } else {
            out.push('=');
        }
    }
    out
}

/// Completed single-ligand docking execution retained in [`StudioCore`] (`RunStore`).
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StoredDockingRun {
    pub run_id: u32,
    pub spec: DockingJobSpec,
    pub result: DockingJobResult,
    pub created_at_ms: u64,
    #[serde(default)]
    pub run_manifest: kite_proto::RunManifest,
}

const MAX_STORED_DOCKING_RUNS: usize = 64;
const MAX_PROVENANCE_ENTRIES: usize = 2000;

/// Returns current Unix timestamp in milliseconds.
pub fn current_epoch_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// Returns the user-local directory for AI bridge session discovery (`live-session.json` / `headless-session.json`).
pub fn agent_state_dir() -> PathBuf {
    if let Ok(ovr) = std::env::var("KITE_AGENT_STATE_DIR") {
        let trimmed = ovr.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    #[cfg(windows)]
    {
        for key in ["LOCALAPPDATA", "APPDATA"] {
            if let Ok(base) = std::env::var(key) {
                let trimmed = base.trim();
                if !trimmed.is_empty() {
                    return PathBuf::from(trimmed).join("KITE-STUDIO").join("agent");
                }
            }
        }
    }
    if let Ok(home) = std::env::var("HOME") {
        let trimmed = home.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed).join(".kite-studio").join("agent");
        }
    }
    std::env::temp_dir().join("kite-studio-agent")
}

/// Returns the default directory used for managed AI agent artifacts and exports.
pub fn default_agent_artifact_dir() -> PathBuf {
    if let Ok(ovr) = std::env::var("KITE_AGENT_ARTIFACT_DIR") {
        let trimmed = ovr.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    agent_state_dir().join("artifacts")
}

/// Sanitizes an artifact filename stem for safe, non-traversing cross-platform file creation.
pub fn sanitize_artifact_stem(raw: &str, fallback: &str, max_len: usize) -> String {
    let mut out = String::with_capacity(raw.len().min(max_len));
    let mut prev_sep = false;
    for ch in raw.trim().chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch);
            prev_sep = false;
        } else if (ch == '-' || ch == '_') && !out.is_empty() && !prev_sep {
            out.push(ch);
            prev_sep = true;
        } else if !out.is_empty() && !prev_sep {
            out.push('_');
            prev_sep = true;
        }
        if out.len() >= max_len {
            break;
        }
    }
    let trimmed = out.trim_matches(|c| c == '_' || c == '-' || c == '.');
    let candidate = if trimmed.is_empty() {
        fallback.to_string()
    } else {
        trimmed.to_string()
    };
    let upper = candidate.to_ascii_uppercase();
    let is_reserved = matches!(upper.as_str(), "CON" | "PRN" | "AUX" | "NUL")
        || ((upper.starts_with("COM") || upper.starts_with("LPT"))
            && upper.len() == 4
            && upper.as_bytes()[3].is_ascii_digit());
    if is_reserved {
        format!("kite_{candidate}")
    } else {
        candidate
    }
}

/// Main engine coordinating PDB/mmCIF fixtures, session registry, batch docking, binary frames, and manifest reporting.
#[derive(Debug, Clone)]
pub struct StudioCore {
    fixtures_dir: PathBuf,
    bundled_bin_dir: Option<PathBuf>,
    bundled_bridge_script: Option<PathBuf>,
    prefs_path: PathBuf,
    registry: Arc<RwLock<registry::SessionRegistry>>,
    batch_state: Arc<apex::batch::BatchRuntimeState>,
    blender_state: Arc<blender::BlenderBridgeState>,
    md_sessions: Arc<RwLock<BTreeMap<String, Arc<MdSession>>>>,
    md_counter: Arc<AtomicU64>,
    run_counter: Arc<AtomicU64>,
    runs: Arc<RwLock<BTreeMap<u32, StoredDockingRun>>>,
    active_boxes: Arc<RwLock<BTreeMap<String, GridBox>>>,
    provenance: Arc<RwLock<Vec<ProvenanceEntry>>>,
    prov_counter: Arc<AtomicU64>,
    last_project_state: Arc<RwLock<Option<(kite_proto::ProjectManifest, kite_proto::ProjectIntegrityReport)>>>,
    pub(crate) density_cache: Arc<RwLock<density::DensityMapCache>>,
}

impl StudioCore {
    /// Creates a new [`StudioCore`] pointing at `fixtures_dir`.
    pub fn new(fixtures_dir: PathBuf) -> Self {
        Self {
            fixtures_dir,
            bundled_bin_dir: None,
            bundled_bridge_script: None,
            prefs_path: blender::default_user_prefs_path(),
            registry: Arc::new(RwLock::new(registry::SessionRegistry::new())),
            batch_state: Arc::new(apex::batch::BatchRuntimeState::new()),
            blender_state: Arc::new(blender::BlenderBridgeState::new()),
            md_sessions: Arc::new(RwLock::new(BTreeMap::new())),
            md_counter: Arc::new(AtomicU64::new(1)),
            run_counter: Arc::new(AtomicU64::new(1)),
            runs: Arc::new(RwLock::new(BTreeMap::new())),
            active_boxes: Arc::new(RwLock::new(BTreeMap::new())),
            provenance: Arc::new(RwLock::new(Vec::new())),
            prov_counter: Arc::new(AtomicU64::new(1)),
            last_project_state: Arc::new(RwLock::new(None)),
            density_cache: Arc::new(RwLock::new(density::DensityMapCache::default())),
        }
    }

    /// Configures an optional bundled executable resource directory (e.g. Tauri `resources/bin`).
    pub fn with_bundled_bin_dir(mut self, dir: PathBuf) -> Self {
        self.bundled_bin_dir = Some(dir);
        self
    }

    /// Configures the packaged readable `kite_blender_bridge.py` resource file path.
    pub fn with_bundled_bridge_script(mut self, path: PathBuf) -> Self {
        self.bundled_bridge_script = Some(path);
        self
    }

    /// Configures an explicit user preferences JSON path (isolated for tests).
    pub fn with_prefs_path(mut self, path: PathBuf) -> Self {
        self.prefs_path = path;
        self
    }

    /// Returns the optional bundled binary directory, if configured.
    pub fn bundled_bin_dir(&self) -> Option<&Path> {
        self.bundled_bin_dir.as_deref()
    }

    /// Returns the optional bundled `kite_blender_bridge.py` path, if configured.
    pub fn bundled_bridge_script(&self) -> Option<&Path> {
        self.bundled_bridge_script.as_deref()
    }

    /// Returns the configured user preferences JSON path.
    pub fn prefs_path(&self) -> &Path {
        &self.prefs_path
    }

    /// Returns the configured fixtures directory path.
    pub fn fixtures_dir(&self) -> &Path {
        &self.fixtures_dir
    }

    /// Returns a reference to the shared session registry.
    pub fn registry(&self) -> &Arc<RwLock<registry::SessionRegistry>> {
        &self.registry
    }

    /// Returns a reference to the shared batch runtime state.
    pub fn batch_state(&self) -> &apex::batch::BatchRuntimeState {
        &self.batch_state
    }

    fn list_fixture_complexes(&self) -> Vec<ComplexSummary> {
        let Ok(entries) = fs::read_dir(&self.fixtures_dir) else {
            return Vec::new();
        };

        let mut pdb_paths: Vec<(String, PathBuf)> = entries
            .filter_map(|entry| entry.ok())
            .filter_map(|entry| {
                let path = entry.path();
                if !path.is_file() {
                    return None;
                }
                let ext = path.extension()?.to_str()?;
                if !ext.eq_ignore_ascii_case("pdb") {
                    return None;
                }
                let stem = path.file_stem()?.to_str()?.to_ascii_uppercase();
                Some((stem, path))
            })
            .collect();

        pdb_paths.sort_by(|a, b| a.0.cmp(&b.0));

        pdb_paths
            .into_iter()
            .filter_map(|(id, path)| parse_pdb_file(&id, &path).ok().map(|c| c.summary))
            .collect()
    }

    /// Lists all valid `.pdb` fixtures plus user-uploaded receptors in deterministic order.
    pub fn list_complexes(&self) -> Vec<ComplexSummary> {
        let mut list = self.list_fixture_complexes();
        if let Ok(reg) = self.registry.read() {
            list.extend(reg.list_receptor_summaries());
        }
        list
    }

    pub(crate) fn load_receptor_bundle(
        &self,
        id: &str,
    ) -> Result<registry::LoadedReceptorBundle, CoreError> {
        validate_complex_id(id)?;
        if let Ok(reg) = self.registry.read() {
            if let Some(stored) = reg.get_receptor(id) {
                return Ok(registry::LoadedReceptorBundle {
                    complex: stored.complex.clone(),
                    aux: stored.aux.clone(),
                    raw_pdb_path: None,
                    format: stored.format,
                });
            }
        }

        let path = self.resolve_pdb_path(id)?;
        let canonical_id = path
            .file_stem()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_uppercase())
            .unwrap_or_else(|| id.to_ascii_uppercase());
        let raw_bytes = fs::read(&path).map_err(|source| CoreError::Io {
            path: path.display().to_string(),
            source,
        })?;
        let fnv1a_hex = format!("{:08x}", fnv1a32(&raw_bytes));
        let text = String::from_utf8_lossy(&raw_bytes);
        let complex = parse_pdb_text(&canonical_id, &text, fnv1a_hex)?;
        let aux = formats::parse_pdb_aux_records(&text, &complex.summary.ligand_res, complex.centroid);
        Ok(registry::LoadedReceptorBundle {
            complex,
            aux,
            raw_pdb_path: Some(path),
            format: ReceptorFormat::Pdb,
        })
    }

    /// Loads and parses a single complex fixture or user-uploaded receptor by ID (case-insensitive).
    pub fn load_complex(&self, id: &str) -> Result<ParsedComplex, CoreError> {
        Ok(self.load_receptor_bundle(id)?.complex)
    }

    /// Loads complex `id` and encodes its parsed topology as a [`FrameKind::TopologyBytes`] binary frame.
    pub fn load_complex_frame(&self, id: &str, request_id: u64) -> Result<Vec<u8>, CoreError> {
        let complex = self.load_complex(id)?;
        let element_count = (complex.protein_atoms.len() + complex.ligand_atoms.len()) as u32;
        let payload = serde_json::to_vec(&complex)?;
        Ok(encode_frame(
            FrameKind::TopologyBytes,
            request_id,
            element_count,
            &payload,
        ))
    }

    /// Generates a deterministic [`FrameKind::BenchBlob`] frame of `size_bytes` payload bytes.
    pub fn generate_bench_frame(&self, size_bytes: usize, request_id: u64) -> Vec<u8> {
        let mut payload = vec![0u8; size_bytes];
        for (i, slot) in payload.iter_mut().enumerate() {
            *slot = ((i.wrapping_mul(31) ^ (i >> 7)).wrapping_add(0xA5)) as u8;
        }
        let element_count = u32::try_from(size_bytes).unwrap_or(u32::MAX);
        encode_frame(FrameKind::BenchBlob, request_id, element_count, &payload)
    }

    /// Generates a synthetic preview/benchmark rigid-body oscillation pose stream (`PoseFrame`)
    /// around the reference crystal ligand for WebSocket throughput tests (never used by docking).
    pub fn generate_pose_frames(
        &self,
        id: &str,
        run_id: u32,
        count: u32,
    ) -> Result<Vec<Vec<u8>>, CoreError> {
        let complex = self.load_complex(id)?;
        if complex.ligand_atoms.is_empty() {
            return Err(CoreError::NoLigandAtoms(complex.summary.id));
        }

        let mut frames = Vec::with_capacity(count as usize);
        let atom_count = complex.ligand_atoms.len();
        let run_phase = (run_id as f64) * 0.73;

        for idx in 0..count {
            let phase = if count <= 1 {
                0.0
            } else {
                (idx as f64) * std::f64::consts::TAU / (count as f64)
            };

            // Smooth periodic docking oscillation around the centered crystal pose.
            let excursion = 0.5 - 0.5 * phase.cos();
            let synthetic_bench_metric = (-11.4 + 2.8 * excursion) as f32;
            let _ = synthetic_bench_metric;

            // Rigid-body rotation + pocket translation.
            let yaw = 0.14 * (phase + run_phase).sin() * excursion;
            let pitch = 0.10 * (phase * 2.0 + run_phase).cos() * excursion;
            let roll = 0.08 * (phase * 1.5 - run_phase).sin() * excursion;

            let tx = 0.42 * (phase + run_phase * 0.5).sin() * excursion;
            let ty = 0.30 * (phase * 2.0 + 0.4).sin() * excursion;
            let tz = 0.36 * (phase - run_phase * 0.3).cos() * excursion;

            let (sy, cy) = yaw.sin_cos();
            let (sp, cp) = pitch.sin_cos();
            let (sr, cr) = roll.sin_cos();

            let mut coords = Vec::with_capacity(atom_count * 3);
            for (atom_idx, atom) in complex.ligand_atoms.iter().enumerate() {
                let x0 = atom.x as f64;
                let y0 = atom.y as f64;
                let z0 = atom.z as f64;

                // Rotate around Z (roll), X (pitch), Y (yaw)
                let x1 = x0 * cr - y0 * sr;
                let y1 = x0 * sr + y0 * cr;
                let z1 = z0;

                let x2 = x1;
                let y2 = y1 * cp - z1 * sp;
                let z2 = y1 * sp + z1 * cp;

                let x3 = x2 * cy + z2 * sy;
                let y3 = y2;
                let z3 = -x2 * sy + z2 * cy;

                // Subtle local torsional breathing (~0.06 A) preserving covalent bond lengths
                let flex_scale = 0.06 * excursion;
                let atom_phase = phase + (atom_idx as f64) * 0.45 + run_phase;
                let fx = flex_scale * atom_phase.sin();
                let fy = flex_scale * (atom_phase * 1.3).cos();
                let fz = flex_scale * (atom_phase * 0.7).sin();

                coords.push((x3 + tx + fx) as f32);
                coords.push((y3 + ty + fy) as f32);
                coords.push((z3 + tz + fz) as f32);
            }

            let pose = PosePayload {
                run_id,
                pose_id: idx + 1,
                score_kcal: synthetic_bench_metric,
                coords,
            };
            frames.push(encode_pose_frame(u64::from(idx) + 1, &pose));
        }

        Ok(frames)
    }

    /// Returns supported KITE Apex CLI profiles, discovered binaries, pipelines, and detected host info.
    pub fn docking_capabilities(&self) -> DockingCapabilities {
        let detected_cpu_cores = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(1)
            .clamp(1, 64);
        let kite_bin_path_env_set = std::env::var("KITE_BIN_PATH")
            .map(|v| !v.trim().is_empty())
            .unwrap_or(false);
        let mut discovered_binaries = apex::external::discover_kite_binaries();
        let affinity_discovered = apex::external::discover_affinity_binaries(self.bundled_bin_dir());
        for cand in affinity_discovered {
            if !discovered_binaries
                .iter()
                .any(|d| d.path.eq_ignore_ascii_case(&cand.path))
            {
                discovered_binaries.push(cand);
            }
        }
        let resolved = apex::external::resolve_kite_binary(None).ok();
        let resolved_kite_bin_path = resolved
            .as_ref()
            .map(|b| apex::external::clean_display_path(&b.path));
        let binary_version = resolved.as_ref().map(|b| b.version.clone());
        let resolved_affinity =
            apex::external::resolve_affinity_binary(None, self.bundled_bin_dir()).ok();
        let resolved_affinity_bin_path = resolved_affinity
            .as_ref()
            .map(|b| apex::external::clean_display_path(&b.path));
        let affinity_binary_version = resolved_affinity.as_ref().map(|b| b.version.clone());
        let supports_apex_plus = resolved.as_ref().is_some_and(|b| b.supports_apex_plus)
            || discovered_binaries.iter().any(|b| b.supports_apex_plus);
        let supports_boltz2_affinity = resolved_affinity
            .as_ref()
            .is_some_and(|b| b.supports_boltz2_affinity);
        let supports_universal_rescore = resolved_affinity
            .as_ref()
            .is_some_and(|b| b.supports_universal_rescore);

        let discovered_vina_binaries = apex::vina::discover_vina_binaries(self.bundled_bin_dir());
        let resolved_vina = apex::vina::resolve_vina_binary(None, self.bundled_bin_dir()).ok();
        let resolved_vina_bin_path = resolved_vina
            .as_ref()
            .map(|b| apex::external::clean_display_path(&b.path));
        let vina_binary_version = resolved_vina.as_ref().map(|b| b.version.clone());
        let mut profiles_detail = resolved
            .as_ref()
            .map(|b| b.profiles.clone())
            .unwrap_or_else(apex::external::default_profiles_detail);
        if supports_apex_plus
            && !profiles_detail
                .iter()
                .any(|p| p.id == "apex+" || p.id == "apex_plus")
        {
            profiles_detail.push(kite_proto::ApexProfileDescriptor {
                id: "apex+".to_string(),
                label: "Apex+ (4 physical + Boltz-2 RePaint diffusion)".to_string(),
                engines: vec![
                    "kite3".to_string(),
                    "qvina2".to_string(),
                    "gnina".to_string(),
                    "kite_ga".to_string(),
                    "kite2".to_string(),
                ],
                is_default: false,
            });
        }
        let cal_path = apex::external::default_calibration_cache_path();
        let calibration_available = cal_path.is_file();

        let mut defaults = DockingCapabilities::default();
        if supports_apex_plus && !defaults.profiles.contains(&kite_proto::KiteProfile::ApexPlus) {
            defaults.profiles.push(kite_proto::KiteProfile::ApexPlus);
        }
        if supports_apex_plus && !defaults.search_engines.iter().any(|e| e == "kite2") {
            defaults.search_engines.push("kite2".to_string());
        }

        DockingCapabilities {
            detected_cpu_cores,
            kite_bin_path_env_set,
            builtin_apex: false,
            resolved_kite_bin_path,
            binary_version,
            discovered_binaries,
            resolved_vina_bin_path,
            vina_binary_version,
            discovered_vina_binaries,
            resolved_affinity_bin_path,
            affinity_binary_version,
            supports_apex_plus,
            supports_boltz2_affinity,
            supports_universal_rescore,
            profiles_detail,
            default_calibration_path: Some(cal_path.display().to_string()),
            calibration_available,
            ..defaults
        }
    }

    /// Returns runtime metadata, protocol version, and fixture inventory summary.
    pub fn runtime_manifest(&self) -> RuntimeManifest {
        RuntimeManifest {
            app: "KITE Studio".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            license: "Apache-2.0".to_string(),
            protocol_version: PROTOCOL_VERSION,
            zero_gpl: true,
            fixtures_count: self.list_complexes().len(),
            capabilities: Some(self.docking_capabilities()),
        }
    }

    /// Serializes both [`RuntimeManifest`] and complex summaries as pretty JSON for CLI inspection.
    pub fn inspect_json(&self) -> Result<String, CoreError> {
        #[derive(Serialize)]
        struct InspectReport {
            manifest: RuntimeManifest,
            complexes: Vec<ComplexSummary>,
        }

        let complexes = self.list_complexes();
        let manifest = RuntimeManifest {
            app: "KITE Studio".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            license: "Apache-2.0".to_string(),
            protocol_version: PROTOCOL_VERSION,
            zero_gpl: true,
            fixtures_count: complexes.len(),
            capabilities: Some(self.docking_capabilities()),
        };
        Ok(serde_json::to_string_pretty(&InspectReport {
            manifest,
            complexes,
        })?)
    }

    /// Inspects receptor preparation status using default [`PrepConfig`].
    pub fn inspect_receptor_prep(&self, id: &str) -> Result<ReceptorPrepReport, CoreError> {
        self.inspect_receptor_prep_with_config(id, &PrepConfig::default())
    }

    /// Inspects receptor and ligand preparation status under an explicit [`PrepConfig`].
    pub fn inspect_receptor_prep_with_config(
        &self,
        id: &str,
        prep: &PrepConfig,
    ) -> Result<ReceptorPrepReport, CoreError> {
        let bundle = self.load_receptor_bundle(id)?;
        apex::prep::inspect_receptor_prep_with_aux(&bundle.complex, &bundle.aux, prep)
    }

    /// Computes a crystal-coordinate 3D docking grid box around the ligand (or active site / protein center for apo receptors).
    pub fn auto_grid_box(&self, id: &str, padding_angstrom: f32) -> Result<GridBox, CoreError> {
        if !padding_angstrom.is_finite() || padding_angstrom < 0.0 {
            return Err(CoreError::InvalidGridBox(format!(
                "padding_angstrom must be finite and non-negative, got {padding_angstrom}"
            )));
        }
        let bundle = self.load_receptor_bundle(id)?;
        let complex = bundle.complex;
        if complex.ligand_atoms.is_empty() {
            if !bundle.aux.metal_atoms.is_empty() {
                let n = bundle.aux.metal_atoms.len() as f64;
                let mut sum = [0.0_f64; 3];
                for m in &bundle.aux.metal_atoms {
                    sum[0] += m.x + complex.centroid[0];
                    sum[1] += m.y + complex.centroid[1];
                    sum[2] += m.z + complex.centroid[2];
                }
                let span = (20.0_f32 + padding_angstrom).clamp(20.0, 40.0);
                return Ok(GridBox {
                    center: [
                        (sum[0] / n) as f32,
                        (sum[1] / n) as f32,
                        (sum[2] / n) as f32,
                    ],
                    size: [span, span, span],
                    padding_angstrom,
                });
            }
            if !complex.protein_atoms.is_empty() {
                let mut min_xyz = [f64::INFINITY; 3];
                let mut max_xyz = [f64::NEG_INFINITY; 3];
                let mut sum = [0.0_f64; 3];
                for atom in &complex.protein_atoms {
                    let cx = f64::from(atom.x) + complex.centroid[0];
                    let cy = f64::from(atom.y) + complex.centroid[1];
                    let cz = f64::from(atom.z) + complex.centroid[2];
                    sum[0] += cx;
                    sum[1] += cy;
                    sum[2] += cz;
                    min_xyz[0] = min_xyz[0].min(cx);
                    min_xyz[1] = min_xyz[1].min(cy);
                    min_xyz[2] = min_xyz[2].min(cz);
                    max_xyz[0] = max_xyz[0].max(cx);
                    max_xyz[1] = max_xyz[1].max(cy);
                    max_xyz[2] = max_xyz[2].max(cz);
                }
                let n = complex.protein_atoms.len() as f64;
                let pad2 = 2.0 * f64::from(padding_angstrom);
                let size = [
                    ((max_xyz[0] - min_xyz[0]) * 0.4 + pad2).clamp(20.0, 40.0) as f32,
                    ((max_xyz[1] - min_xyz[1]) * 0.4 + pad2).clamp(20.0, 40.0) as f32,
                    ((max_xyz[2] - min_xyz[2]) * 0.4 + pad2).clamp(20.0, 40.0) as f32,
                ];
                return Ok(GridBox {
                    center: [
                        (sum[0] / n) as f32,
                        (sum[1] / n) as f32,
                        (sum[2] / n) as f32,
                    ],
                    size,
                    padding_angstrom,
                });
            }
            return Err(CoreError::NoLigandAtoms(complex.summary.id));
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
        let center = [
            ((min_xyz[0] + max_xyz[0]) * 0.5) as f32,
            ((min_xyz[1] + max_xyz[1]) * 0.5) as f32,
            ((min_xyz[2] + max_xyz[2]) * 0.5) as f32,
        ];
        let size = [
            (max_xyz[0] - min_xyz[0] + pad2).max(12.0) as f32,
            (max_xyz[1] - min_xyz[1] + pad2).max(12.0) as f32,
            (max_xyz[2] - min_xyz[2] + pad2).max(12.0) as f32,
        ];

        Ok(GridBox {
            center,
            size,
            padding_angstrom,
        })
    }

    /// Computes a whole-receptor blind docking grid box covering all heavy protein + metal/cofactor atoms plus padding.
    pub fn whole_receptor_grid_box(
        &self,
        id: &str,
        padding_angstrom: f32,
    ) -> Result<GridBox, CoreError> {
        if !padding_angstrom.is_finite() || padding_angstrom < 0.0 || padding_angstrom > 40.0 {
            return Err(CoreError::InvalidGridBox(format!(
                "padding_angstrom must be finite and in [0, 40], got {padding_angstrom}"
            )));
        }
        let bundle = self.load_receptor_bundle(id)?;
        let complex = bundle.complex;
        let mut min_xyz = [f64::INFINITY; 3];
        let mut max_xyz = [f64::NEG_INFINITY; 3];
        let mut count = 0usize;

        for atom in &complex.protein_atoms {
            let cx = f64::from(atom.x) + complex.centroid[0];
            let cy = f64::from(atom.y) + complex.centroid[1];
            let cz = f64::from(atom.z) + complex.centroid[2];
            min_xyz[0] = min_xyz[0].min(cx);
            min_xyz[1] = min_xyz[1].min(cy);
            min_xyz[2] = min_xyz[2].min(cz);
            max_xyz[0] = max_xyz[0].max(cx);
            max_xyz[1] = max_xyz[1].max(cy);
            max_xyz[2] = max_xyz[2].max(cz);
            count += 1;
        }
        for m in &bundle.aux.metal_atoms {
            let cx = m.x + complex.centroid[0];
            let cy = m.y + complex.centroid[1];
            let cz = m.z + complex.centroid[2];
            min_xyz[0] = min_xyz[0].min(cx);
            min_xyz[1] = min_xyz[1].min(cy);
            min_xyz[2] = min_xyz[2].min(cz);
            max_xyz[0] = max_xyz[0].max(cx);
            max_xyz[1] = max_xyz[1].max(cy);
            max_xyz[2] = max_xyz[2].max(cz);
            count += 1;
        }

        if count == 0 {
            return Err(CoreError::InvalidGridBox(format!(
                "complex {:?} contains no receptor atoms for blind grid box sizing",
                complex.summary.id
            )));
        }

        let pad2 = 2.0 * f64::from(padding_angstrom);
        let center = [
            ((min_xyz[0] + max_xyz[0]) * 0.5) as f32,
            ((min_xyz[1] + max_xyz[1]) * 0.5) as f32,
            ((min_xyz[2] + max_xyz[2]) * 0.5) as f32,
        ];
        let size = [
            (max_xyz[0] - min_xyz[0] + pad2).clamp(12.0, 200.0) as f32,
            (max_xyz[1] - min_xyz[1] + pad2).clamp(12.0, 200.0) as f32,
            (max_xyz[2] - min_xyz[2] + pad2).clamp(12.0, 200.0) as f32,
        ];

        Ok(GridBox {
            center,
            size,
            padding_angstrom,
        })
    }

    /// Analyzes non-covalent interactions between receptor and crystal or custom centered ligand coordinates.
    pub fn analyze_interactions(
        &self,
        id: &str,
        centered_ligand_coords: Option<&[f32]>,
    ) -> Result<Vec<InteractionRow>, CoreError> {
        self.analyze_ligand_interactions(id, None, centered_ligand_coords)
    }

    /// Analyzes non-covalent interactions using either the bound crystal ligand or an uploaded library `ligand_id`.
    pub fn analyze_ligand_interactions(
        &self,
        id: &str,
        ligand_id: Option<&str>,
        centered_ligand_coords: Option<&[f32]>,
    ) -> Result<Vec<InteractionRow>, CoreError> {
        let bundle = self.load_receptor_bundle(id)?;
        let mut complex = bundle.complex;
        let metals = formats::aux_metals_to_parsed_atoms(&bundle.aux);

        if let Some(lid) = ligand_id.map(str::trim).filter(|s| !s.is_empty()) {
            let stored = {
                let reg = self.registry.read().map_err(|_| {
                    CoreError::LigandNotFound(format!("session registry lock poisoned ({lid})"))
                })?;
                reg.get_ligand(lid)
                    .cloned()
                    .ok_or_else(|| CoreError::LigandNotFound(lid.to_string()))?
            };
            complex.ligand_atoms = stored.parsed.atoms;
            for atom in &mut complex.ligand_atoms {
                atom.x = (f64::from(atom.x) - complex.centroid[0]) as f32;
                atom.y = (f64::from(atom.y) - complex.centroid[1]) as f32;
                atom.z = (f64::from(atom.z) - complex.centroid[2]) as f32;
            }
        }

        if complex.ligand_atoms.is_empty() {
            return Err(CoreError::NoLigandAtoms(complex.summary.id));
        }

        let expected = complex.ligand_atoms.len() * 3;
        if let Some(coords) = centered_ligand_coords {
            if coords.len() != expected || !coords.iter().all(|v| v.is_finite()) {
                return Err(CoreError::InvalidLigandCoords {
                    id: complex.summary.id,
                    atoms: complex.ligand_atoms.len(),
                    expected,
                    actual: coords.len(),
                });
            }
        }

        Ok(analyze_interactions_on_parsed(
            &complex,
            &metals,
            centered_ligand_coords,
        ))
    }

    /// Runs an in-silico point mutation with Dunbrack/Lovell rotamer packing and Vina empirical ΔΔG scoring.
    pub fn mutate_residue(
        &self,
        req: &PointMutationRequest,
    ) -> Result<PointMutationReport, CoreError> {
        mutation::run_point_mutation(self, req)
    }

    /// Runs automated binding-pocket Alanine (or custom target AA) hotspot scanning.
    pub fn run_alanine_scan(
        &self,
        req: &AlanineScanRequest,
    ) -> Result<AlanineScanReport, CoreError> {
        mutation::run_alanine_scan(self, req)
    }

    /// Discovers binding pockets and buried cryptic cavities with SiteMap/fpocket druggability scoring.
    pub fn discover_pockets(
        &self,
        req: &PocketDiscoveryRequest,
    ) -> Result<PocketDiscoveryReport, CoreError> {
        pockets::discover_pockets(self, req)
    }

    /// Tracks cryptic and allosteric pocket volume/druggability opening across an MD trajectory.
    pub fn track_md_cryptic_pockets(
        &self,
        req: &MdCrypticPocketRequest,
    ) -> Result<MdCrypticPocketReport, CoreError> {
        pockets::track_md_cryptic_pockets(self, req)
    }

    /// Computes pure-Rust physicochemical/ADMET descriptors (MW, cLogP, TPSA, QED, CNS-MPO, PAINS)
    /// and detects 3D pocket growth vectors on the active bound ligand.
    pub fn analyze_medchem(
        &self,
        req: &MedChemAnalyzeRequest,
    ) -> Result<MedChemAnalyzeReport, CoreError> {
        medchem::analyze_medchem(self, req)
    }

    /// Attaches a 3D med-chem R-group substituent (or sweeps all 16) inside the binding pocket
    /// with dihedral clash minimization and instant Vina ΔΔG / ADMET diff.
    pub fn mutate_ligand_rgroup(
        &self,
        req: &RGroupMutateRequest,
    ) -> Result<RGroupDesignReport, CoreError> {
        medchem::mutate_ligand_rgroup(self, req)
    }

    /// Exports top GROMOS cluster medoids (or uniform MD snapshots) as aligned receptor conformations
    /// ready for Tab 1 Multi-Protein Matrix Ensemble Docking.
    pub fn export_md_medoids_to_ensemble(
        &self,
        req: &MdEnsembleExportRequest,
    ) -> Result<MdEnsembleExportReport, CoreError> {
        pharmacophore::export_md_medoids_to_ensemble(self, req)
    }

    /// Extracts a 3D interaction-weighted or MD-dynamic pharmacophore model.
    pub fn extract_pharmacophore(
        &self,
        req: &PharmacophoreExtractRequest,
    ) -> Result<PharmacophoreModel, CoreError> {
        pharmacophore::extract_pharmacophore(self, req)
    }

    /// Screens the active session ligand library against a 3D pharmacophore model in milliseconds.
    pub fn screen_pharmacophore_library(
        &self,
        req: &PharmacophoreScreenRequest,
    ) -> Result<PharmacophoreScreenReport, CoreError> {
        pharmacophore::screen_pharmacophore_library(self, req)
    }

    /// Fetches a protein structure from RCSB PDB or AlphaFold DB into the active session registry.
    pub fn fetch_online_structure(
        &self,
        req: &OnlineStructureFetchRequest,
    ) -> Result<OnlineStructureFetchReport, CoreError> {
        online_hub::fetch_online_structure(self, req)
    }

    /// Fetches a 3D ligand conformer SDF from PubChem by name, CID, or SMILES into the ligand library.
    pub fn fetch_online_ligand(
        &self,
        req: &OnlineLigandFetchRequest,
    ) -> Result<OnlineLigandFetchReport, CoreError> {
        online_hub::fetch_online_ligand(self, req)
    }

    /// Loads an X-Ray (`2Fo-Fc`/`Fo-Fc`) or Cryo-EM CCP4/MRC map (auto PDBe or local) and computes
    /// real-space RSCC/RSR/EDIA ligand validation and pocket-cropped Mol* contour meshes.
    pub fn load_and_validate_density(
        &self,
        req: &DensityLoadRequest,
    ) -> Result<DensityValidationReport, CoreError> {
        density::load_and_validate_density(self, req)
    }

    /// Fast re-contour & pose re-evaluation against an already cached CCP4/MRC density set.
    pub fn recontour_cached_density(
        &self,
        req: &DensityContourRequest,
    ) -> Result<DensityValidationReport, CoreError> {
        density::recontour_cached_density(self, req)
    }

    /// Runs WaterMap-grade pure-Rust HydroSite pocket water thermodynamics (MD GIST or crystal/probe grid)
    /// and maps unhappy waters to MedChem R-group displacement vectors.
    pub fn analyze_hydrosite(
        &self,
        req: &HydroSiteRequest,
    ) -> Result<HydroSiteReport, CoreError> {
        hydrosite::analyze_hydrosite(self, req)
    }

    /// Evaluates MMFF-inspired ligand conformational strain & per-torsion traffic-light diagnostics.
    pub fn analyze_pose_strain(
        &self,
        req: &PoseStrainRequest,
    ) -> Result<PoseStrainReport, CoreError> {
        trust_shield::analyze_pose_strain(self, req)
    }

    /// Runs assay-pH protonation & tautomer sensitivity analysis across ligand & pocket microstates.
    pub fn analyze_protonation_sensitivity(
        &self,
        req: &ProtonationSensitivityRequest,
    ) -> Result<ProtonationSensitivityReport, CoreError> {
        trust_shield::analyze_protonation_sensitivity(self, req)
    }

    /// Searches ChEMBL for potent bioactive inhibitors of a target gene/name or ChEMBL target ID.
    pub fn search_chembl_target_actives(
        &self,
        req: &ChemblTargetSearchRequest,
    ) -> Result<ChemblBioactivityReport, CoreError> {
        online_hub::search_chembl_target_actives(req)
    }

    fn allocate_run_id(&self) -> u32 {
        loop {
            let seq = self.run_counter.fetch_add(1, Ordering::SeqCst);
            let id = ((seq % u64::from(i32::MAX as u32)) as u32).max(1);
            if id != 0 {
                return id;
            }
        }
    }

    pub(crate) fn store_docking_run(&self, spec: DockingJobSpec, mut result: DockingJobResult) -> DockingJobResult {
        let run_id = self.allocate_run_id();
        result.run_id = run_id;
        self.set_cached_grid_box(&result.complex_id, &result.grid_box);
        let run_manifest = project::manifest::build_run_manifest(self, run_id, &spec, &result);
        let entry = StoredDockingRun {
            run_id,
            spec,
            result: result.clone(),
            created_at_ms: current_epoch_ms(),
            run_manifest,
        };
        if let Ok(mut guard) = self.runs.write() {
            guard.insert(run_id, entry);
            while guard.len() > MAX_STORED_DOCKING_RUNS {
                if let Some(&oldest) = guard.keys().next() {
                    guard.remove(&oldest);
                } else {
                    break;
                }
            }
        }
        result
    }

    /// Executes docking via the external `kite` (`KITE Apex`) or bundled AutoDock Vina CLI binary
    /// and retains the result in the shared `RunStore`.
    pub fn run_docking_job(&self, spec: DockingJobSpec) -> Result<DockingJobResult, CoreError> {
        self.run_docking_job_with_progress(spec, |_| {})
    }

    /// Executes docking while streaming live stage & percent updates and retaining the run in `RunStore`.
    pub fn run_docking_job_with_progress<F>(
        &self,
        spec: DockingJobSpec,
        on_progress: F,
    ) -> Result<DockingJobResult, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        let raw = apex::run_docking_job_with_progress_impl(self, spec.clone(), on_progress)?;
        Ok(self.store_docking_run(spec, raw))
    }

    /// Updates a stored docking run result in place after post-hoc Boltz-2 GPU rescoring.
    pub(crate) fn replace_docking_run_result(&self, run_id: u32, updated: DockingJobResult) {
        let updated_manifest = self.runs.read().ok().and_then(|g| {
            g.get(&run_id)
                .map(|entry| project::manifest::build_run_manifest(self, run_id, &entry.spec, &updated))
        });
        if let Ok(mut guard) = self.runs.write() {
            if let Some(entry) = guard.get_mut(&run_id) {
                entry.result = updated;
                if let Some(m) = updated_manifest {
                    entry.run_manifest = m;
                }
            }
        }
    }

    /// Retrieves a stored single-docking execution by `run_id`.
    pub fn get_docking_run(&self, run_id: u32) -> Option<StoredDockingRun> {
        self.runs
            .read()
            .ok()
            .and_then(|g| g.get(&run_id).cloned())
    }

    /// Returns metadata for all stored single-docking executions ordered newest-last.
    pub fn list_docking_runs(&self) -> Vec<StoredDockingRun> {
        self.runs
            .read()
            .map(|g| g.values().cloned().collect())
            .unwrap_or_default()
    }

    /// Stores the active canonical docking [`GridBox`] for a complex.
    pub fn set_cached_grid_box(&self, complex_id: &str, gbox: &GridBox) {
        if let Ok(mut guard) = self.active_boxes.write() {
            guard.insert(complex_id.trim().to_ascii_uppercase(), gbox.clone());
        }
    }

    /// Retrieves the cached docking [`GridBox`] for a complex, if set.
    pub fn get_cached_grid_box(&self, complex_id: &str) -> Option<GridBox> {
        self.active_boxes
            .read()
            .ok()
            .and_then(|g| g.get(&complex_id.trim().to_ascii_uppercase()).cloned())
    }

    /// Analyzes 3D contacts for either a crystal ligand or a specific stored `(run_id, pose_id)`.
    pub fn analyze_stored_pose_interactions(
        &self,
        complex_id: &str,
        run_id: Option<u32>,
        pose_id: Option<u32>,
    ) -> Result<Vec<InteractionRow>, CoreError> {
        if let Some(rid) = run_id {
            let stored = self.get_docking_run(rid).ok_or_else(|| {
                CoreError::InvalidDockingConfig {
                    field: "run_id".to_string(),
                    reason: format!("docking run {rid} not found in RunStore"),
                }
            })?;
            let pose = match pose_id {
                Some(pid) => stored
                    .result
                    .poses
                    .iter()
                    .find(|p| p.pose_id == pid)
                    .ok_or_else(|| CoreError::InvalidDockingConfig {
                        field: "pose_id".to_string(),
                        reason: format!("pose {pid} not found in run {rid}"),
                    })?,
                None => stored.result.poses.first().ok_or_else(|| {
                    CoreError::NoLigandAtoms(stored.result.complex_id.clone())
                })?,
            };
            return self.analyze_ligand_interactions(
                &stored.result.complex_id,
                stored.result.ligand_id.as_deref(),
                Some(&pose.coords_centered),
            );
        }
        self.analyze_interactions(complex_id, None)
    }

    /// Generates a 2D pocket interaction diagram report for either a crystal ligand or stored `(run_id, pose_id)`.
    pub fn interaction_diagram_2d_for_run_pose(
        &self,
        complex_id: &str,
        run_id: Option<u32>,
        pose_id: Option<u32>,
    ) -> Result<InteractionDiagram2dReport, CoreError> {
        if let Some(rid) = run_id {
            let stored = self.get_docking_run(rid).ok_or_else(|| {
                CoreError::InvalidDockingConfig {
                    field: "run_id".to_string(),
                    reason: format!("docking run {rid} not found in RunStore"),
                }
            })?;
            let pose = match pose_id {
                Some(pid) => stored
                    .result
                    .poses
                    .iter()
                    .find(|p| p.pose_id == pid)
                    .ok_or_else(|| CoreError::InvalidDockingConfig {
                        field: "pose_id".to_string(),
                        reason: format!("pose {pid} not found in run {rid}"),
                    })?,
                None => stored.result.poses.first().ok_or_else(|| {
                    CoreError::NoLigandAtoms(stored.result.complex_id.clone())
                })?,
            };
            return self.generate_interaction_diagram_2d(
                &stored.result.complex_id,
                stored.result.ligand_id.as_deref(),
                Some(&pose.coords_centered),
            );
        }
        self.generate_interaction_diagram_2d(complex_id, None, None)
    }

    /// Appends a provenance event to the unified `recipe.kite.jsonl` ledger.
    pub fn append_provenance(
        &self,
        actor: ProvenanceActor,
        action: impl Into<String>,
        params: serde_json::Value,
        input_sha256: Option<String>,
        output_sha256: Option<String>,
        verification: Option<serde_json::Value>,
    ) -> ProvenanceEntry {
        let seq = self.prov_counter.fetch_add(1, Ordering::SeqCst);
        let entry = ProvenanceEntry {
            seq,
            timestamp_ms: current_epoch_ms(),
            actor,
            action: action.into(),
            params,
            input_sha256,
            output_sha256,
            verification,
        };
        if let Ok(mut guard) = self.provenance.write() {
            guard.push(entry.clone());
            if guard.len() > MAX_PROVENANCE_ENTRIES {
                let excess = guard.len() - MAX_PROVENANCE_ENTRIES;
                guard.drain(0..excess);
            }
        }
        entry
    }

    /// Returns a snapshot of recorded provenance entries.
    pub fn list_provenance(&self) -> Vec<ProvenanceEntry> {
        self.provenance
            .read()
            .map(|g| g.clone())
            .unwrap_or_default()
    }

    /// Serializes recorded provenance entries into newline-delimited JSON (`recipe.kite.jsonl`).
    pub fn export_provenance_jsonl(&self) -> String {
        let entries = self.list_provenance();
        let mut out = String::new();
        for entry in entries {
            if let Ok(line) = serde_json::to_string(&entry) {
                out.push_str(&line);
                out.push('\n');
            }
        }
        out
    }

    /// Runs `kite doctor --json` hardware and CNN smoke diagnostics.
    pub fn run_apex_doctor(&self, req: ApexDoctorRequest) -> Result<ApexDoctorReport, CoreError> {
        apex::external::run_apex_doctor_impl(req)
    }

    /// Runs `kite calibrate` and stores the validated local recommendation.
    pub fn run_apex_calibrate(
        &self,
        req: ApexCalibrateRequest,
    ) -> Result<ApexCalibrationReport, CoreError> {
        apex::external::run_apex_calibrate_impl(self, req)
    }

    /// Runs `kite score` or `kite score-reference` without re-docking.
    pub fn run_apex_score(&self, req: ApexScoreRequest) -> Result<ApexScoreReport, CoreError> {
        apex::external::run_apex_score_impl(self, req)
    }

    /// Runs `kite type-raw` to inspect 28-channel CNN voxel typing for receptor and ligand poses.
    pub fn run_apex_type_raw(
        &self,
        req: ApexTypeRawRequest,
    ) -> Result<ApexTypeRawReport, CoreError> {
        apex::external::run_apex_type_raw_impl(self, req)
    }

    /// Runs `kite verify-scores` parity comparison on two score JSON payloads.
    pub fn run_apex_verify_scores(
        &self,
        req: ApexVerifyScoresRequest,
    ) -> Result<ApexVerifyScoresReport, CoreError> {
        apex::external::run_apex_verify_scores_impl(req)
    }

    /// Executes universal fixed-pose Boltz-2 GPU Affinity rescoring for any stored run or uploaded poses.
    pub fn run_apex_rescore(
        &self,
        req: kite_proto::ApexRescoreRequest,
    ) -> Result<kite_proto::ApexRescoreReport, CoreError> {
        apex::commands::rescore::run_apex_rescore_with_cancel(self, req, None)
    }

    /// Executes universal fixed-pose Boltz-2 GPU Affinity rescoring with external cancellation support.
    pub fn run_apex_rescore_cancellable(
        &self,
        req: kite_proto::ApexRescoreRequest,
        cancel_flag: Option<&std::sync::atomic::AtomicBool>,
    ) -> Result<kite_proto::ApexRescoreReport, CoreError> {
        apex::commands::rescore::run_apex_rescore_with_cancel(self, req, cancel_flag)
    }

    /// Executes universal fixed-pose Boltz-2 GPU Affinity rescoring with live stage progress callbacks.
    pub fn run_apex_rescore_with_progress<F>(
        &self,
        req: kite_proto::ApexRescoreRequest,
        on_progress: F,
    ) -> Result<kite_proto::ApexRescoreReport, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        apex::commands::rescore::run_apex_rescore_with_progress(self, req, None, on_progress)
    }

    /// Runs warm single-GPU universal multi-format fixed-pose rescoring (`score-batch` / `rescore`).
    pub fn run_universal_score_batch(
        &self,
        req: kite_proto::UniversalScoreBatchRequest,
    ) -> Result<kite_proto::UniversalScoreBatchReport, CoreError> {
        apex::commands::score_batch::run_universal_score_batch_impl(self, req)
    }

    /// Runs warm single-GPU universal multi-format fixed-pose rescoring with live progress callbacks.
    pub fn run_universal_score_batch_with_progress<F>(
        &self,
        req: kite_proto::UniversalScoreBatchRequest,
        on_progress: F,
    ) -> Result<kite_proto::UniversalScoreBatchReport, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        apex::commands::score_batch::run_universal_score_batch_with_progress(self, req, on_progress)
    }

    /// Executes an external docking CLI (`vina`, `qvina2`, `smina`, `gnina`, `kite`, template)
    /// followed immediately by Boltz-2 GPU Affinity rescoring (`kite-affinity run-docker`).
    pub fn run_external_docker_affinity(
        &self,
        req: kite_proto::RunExternalDockerAffinityRequest,
    ) -> Result<kite_proto::RunExternalDockerAffinityReport, CoreError> {
        apex::commands::docker_bridge::run_external_docker_affinity_impl(self, req)
    }

    /// Runs `run-docker` + Boltz-2 GPU Affinity rescoring with live progress callbacks.
    pub fn run_external_docker_affinity_with_progress<F>(
        &self,
        req: kite_proto::RunExternalDockerAffinityRequest,
        on_progress: F,
    ) -> Result<kite_proto::RunExternalDockerAffinityReport, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        apex::commands::docker_bridge::run_external_docker_affinity_with_progress(
            self,
            req,
            on_progress,
        )
    }

    /// Runs standalone `kite2` RePaint AtomDiffusion pose generation (`kite-apex-plus-aff apex-support`).
    pub fn run_apex_support(
        &self,
        req: kite_proto::ApexSupportRequest,
    ) -> Result<kite_proto::ApexSupportReport, CoreError> {
        apex::commands::apex_support::run_apex_support_impl(self, req)
    }

    /// Runs standalone `kite2` RePaint AtomDiffusion pose generation with live progress callbacks.
    pub fn run_apex_support_with_progress<F>(
        &self,
        req: kite_proto::ApexSupportRequest,
        on_progress: F,
    ) -> Result<kite_proto::ApexSupportReport, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        apex::commands::apex_support::run_apex_support_with_progress(self, req, on_progress)
    }

    /// Evaluates deterministic correlation, error, ROC-AUC, and enrichment metrics against experimental pK.
    pub fn evaluate_affinity_benchmark(
        &self,
        req: kite_proto::AffinityValidationRequest,
    ) -> Result<kite_proto::AffinityValidationReport, CoreError> {
        apex::affinity_stats::evaluate_affinity_benchmark_impl(self, req)
    }

    /// Runs deterministic Comparative Pose & Residue Interaction Fingerprint (IFP) Explorer (`kite-ifp-v2`).
    pub fn compare_poses(
        &self,
        req: kite_proto::PoseComparisonRequest,
    ) -> Result<kite_proto::PoseComparisonReport, CoreError> {
        compare::compare_poses_impl(self, req)
    }

    /// Retrieves formatted citations via `kite cite`.
    pub fn get_apex_citations(
        &self,
        req: ApexCiteRequest,
    ) -> Result<ApexCiteResponse, CoreError> {
        apex::external::get_apex_citations_impl(req)
    }

    /// Retrieves open-source third-party notices via `kite licenses`.
    pub fn get_apex_licenses(
        &self,
        req: ApexLicensesRequest,
    ) -> Result<ApexLicensesResponse, CoreError> {
        apex::external::get_apex_licenses_impl(req)
    }

    /// Parses and registers a user-uploaded `.pdb` or `.cif` receptor in the active session.
    pub fn register_receptor(
        &self,
        req: UploadReceptorRequest,
    ) -> Result<UploadedReceptorResponse, CoreError> {
        let format = formats::detect_receptor_format(&req.filename, &req.content, req.format)?;
        let stem = Path::new(&req.filename)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("UPLOADED");
        let desired_raw = req
            .id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or(stem);
        let desired = formats::sanitize_identifier(desired_raw, "RECEPTOR", 48).to_ascii_uppercase();
        validate_complex_id(&desired)?;

        let reserved_fixtures: BTreeSet<String> = self
            .list_fixture_complexes()
            .into_iter()
            .map(|c| c.id.to_ascii_uppercase())
            .collect();

        let allocated_id = {
            let reg = self.registry.read().map_err(|_| CoreError::Parse {
                id: desired.clone(),
                reason: "session registry lock poisoned".to_string(),
            })?;
            reg.allocate_unique_receptor_id(&desired, &reserved_fixtures)
        };

        let fnv1a_hex = formats::fnv1a_hex_bytes(req.content.as_bytes());
        let (complex, aux) = formats::parse_receptor_text(&allocated_id, &req.content, format, fnv1a_hex)?;
        let prep_report =
            apex::prep::inspect_receptor_prep_with_aux(&complex, &aux, &PrepConfig::default())?;
        let summary = complex.summary.clone();

        let mut reg = self.registry.write().map_err(|_| CoreError::Parse {
            id: allocated_id.clone(),
            reason: "session registry lock poisoned".to_string(),
        })?;
        reg.insert_receptor(registry::StoredReceptor {
            summary: summary.clone(),
            complex,
            aux,
            format,
            raw_text: req.content,
            is_user_uploaded: true,
        });

        Ok(UploadedReceptorResponse {
            summary,
            format,
            is_user_uploaded: true,
            prep_report,
        })
    }

    /// Parses and appends one or more ligands (`.sdf`/`.mol2`) to the session screening library.
    pub fn register_ligands(
        &self,
        req: UploadLigandsRequest,
    ) -> Result<UploadLigandsResponse, CoreError> {
        let format = formats::detect_ligand_format(&req.filename, &req.content, req.format)?;
        let source_file = Path::new(&req.filename)
            .file_name()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("library")
            .to_string();
        let (parsed, skipped) = formats::parse_ligands_text(&source_file, &req.content, format)?;
        let mut reg = self.registry.write().map_err(|_| CoreError::Parse {
            id: source_file.clone(),
            reason: "session registry lock poisoned".to_string(),
        })?;
        Ok(reg.register_ligands(&source_file, parsed, skipped))
    }

    /// Lists all ligands currently registered in the session screening library.
    pub fn list_ligands(&self) -> Vec<LigandLibraryItem> {
        self.registry
            .read()
            .map(|r| r.list_ligands())
            .unwrap_or_default()
    }

    /// Removes a single ligand by ID from the session library.
    pub fn remove_ligand(&self, ligand_id: &str) -> Result<bool, CoreError> {
        let mut reg = self
            .registry
            .write()
            .map_err(|_| CoreError::LigandNotFound(ligand_id.to_string()))?;
        Ok(reg.remove_ligand(ligand_id))
    }

    /// Clears all ligands from the session library and returns the count removed.
    pub fn clear_ligands(&self) -> usize {
        self.registry
            .write()
            .map(|mut r| r.clear_ligands())
            .unwrap_or(0)
    }

    /// Executes a PyRx-style batch virtual screening queue across the specified ligands.
    pub fn run_batch_docking<F>(
        &self,
        spec: BatchDockingSpec,
        on_progress: F,
    ) -> Result<BatchDockingReport, CoreError>
    where
        F: FnMut(BatchProgressEvent) + Send,
    {
        apex::batch::run_batch_docking_impl(self, spec, on_progress)
    }

    /// Runs Stage B warm-GPU Boltz-2 Affinity rescoring over the Top-N hits of a completed batch run.
    pub fn run_batch_rescore_top<F>(
        &self,
        req: kite_proto::BatchRescoreTopRequest,
        on_progress: F,
    ) -> Result<BatchDockingReport, CoreError>
    where
        F: FnMut(BatchProgressEvent) + Send,
    {
        apex::batch::run_batch_rescore_top_impl(self, req, on_progress)
    }

    /// Signals cancellation for a running batch job (or all active batches if `batch_id` is `None`).
    pub fn cancel_batch_docking(&self, batch_id: Option<&str>) -> bool {
        self.batch_state.request_cancel(batch_id)
    }

    /// Retrieves a completed or cancelled batch docking report by `batch_id`.
    pub fn get_batch_report(&self, batch_id: &str) -> Result<BatchDockingReport, CoreError> {
        self.batch_state
            .get_report(batch_id)
            .ok_or_else(|| CoreError::BatchNotFound(batch_id.to_string()))
    }

    /// Exports a stored batch docking report as `(filename, mime_type, raw_bytes)`.
    pub fn export_batch_results(
        &self,
        batch_id: &str,
        format: BatchExportFormat,
    ) -> Result<(String, String, Vec<u8>), CoreError> {
        let report = self.get_batch_report(batch_id)?;
        export::export_batch_report(&report, format)
    }

    /// Deterministically resolves a multi-protein campaign specification into a preflight dry-run
    /// and execution plan (shared identically between UI dry-run preview and execution).
    pub fn resolve_campaign(
        &self,
        spec: &MultiProteinBatchSpec,
    ) -> Result<ResolvedMatrixPlan, CoreError> {
        campaign::resolve_campaign_impl(self, spec)
    }

    /// Executes multi-protein (`M × N`) selectivity matrix docking where each target receptor is
    /// docked inside its own binding pocket (`custom`, crystal `auto`, or `blind`).
    pub fn run_multi_protein_batch_docking<F>(
        &self,
        spec: MultiProteinBatchSpec,
        on_progress: F,
    ) -> Result<MultiProteinBatchReport, CoreError>
    where
        F: FnMut(MultiProteinBatchProgressEvent) + Send,
    {
        apex::batch::run_multi_protein_batch_docking_impl(self, spec, on_progress)
    }

    /// Retrieves a stored multi-protein matrix report by `matrix_id`.
    pub fn get_multi_protein_report(
        &self,
        matrix_id: &str,
    ) -> Result<MultiProteinBatchReport, CoreError> {
        self.batch_state
            .get_matrix_report(matrix_id)
            .ok_or_else(|| CoreError::BatchNotFound(matrix_id.to_string()))
    }

    /// Exports a stored multi-protein matrix report as `(filename, mime_type, raw_bytes)`.
    pub fn export_multi_protein_results(
        &self,
        matrix_id: &str,
        format: BatchExportFormat,
    ) -> Result<(String, String, Vec<u8>), CoreError> {
        let report = self.get_multi_protein_report(matrix_id)?;
        export::export_multi_protein_report(&report, format)
    }

    /// Writes a full multi-protein campaign output folder (Top-1 PDBs, SDFs, tables, interactions, scripts, manifest).
    pub fn export_multi_protein_bundle(
        &self,
        req: &kite_proto::CampaignBundleExportRequest,
    ) -> Result<kite_proto::CampaignBundleExportReport, CoreError> {
        bundle::export_multi_protein_bundle_impl(self, req)
    }

    /// Writes one validated frontend-rendered artifact (2D SVG/PNG, 3D PNG, GLB, HTML report) into a campaign bundle.
    pub fn write_bundle_visual_artifact(
        &self,
        req: &kite_proto::CampaignBundleArtifactWriteRequest,
    ) -> Result<kite_proto::CampaignBundleFileEntry, CoreError> {
        bundle::write_bundle_visual_artifact_impl(req)
    }

    /// Extracts polymer chain sequence, secondary structure, 5 A pocket flags, and selectable crystal atoms.
    pub fn get_complex_sequence(
        &self,
        id: &str,
        ligand_id: Option<&str>,
        centered_ligand_coords: Option<&[f32]>,
    ) -> Result<ComplexSequenceReport, CoreError> {
        analysis::extract_complex_sequence(self, id, ligand_id, centered_ligand_coords)
    }

    /// Computes a deterministic Euclidean distance (A) or vertex angle (deg) from resolved crystal atoms.
    pub fn measure_geometry(
        &self,
        req: MeasureGeometryRequest,
    ) -> Result<MeasurementResult, CoreError> {
        analysis::measure_geometry(self, req)
    }

    /// Superposes `req.mobile_id` onto `req.reference_id` using Horn/Kabsch rigid alignment.
    pub fn superpose_complexes(
        &self,
        req: &SuperposeRequest,
    ) -> Result<SuperposeResult, CoreError> {
        superpose::superpose_complexes(self, req)
    }

    /// Generates a deterministic 2D protein-ligand interaction diagram payload for Tab 2 visualization.
    pub fn generate_interaction_diagram_2d(
        &self,
        id: &str,
        ligand_id: Option<&str>,
        centered_ligand_coords: Option<&[f32]>,
    ) -> Result<InteractionDiagram2dReport, CoreError> {
        diagram2d::generate_interaction_diagram_2d(self, id, ligand_id, centered_ligand_coords)
    }

    /// Serializes a deterministic 2D interaction diagram payload as JSON (used by CLI diagnostics).
    pub fn interaction_diagram_2d_json(&self, id: &str) -> Result<String, CoreError> {
        let report = self.generate_interaction_diagram_2d(id, None, None)?;
        Ok(serde_json::to_string_pretty(&report)?)
    }

    /// Computes an exact pure-Rust molecular surface (`SES` / `SAS` / `vdW`) + Shrake-Rupley SASA
    /// and returns a 32-byte-framed binary `MeshChunk` packet alongside metrics.
    pub fn compute_molecular_surface(
        &self,
        req: &MolecularSurfaceRequest,
        request_id: u64,
    ) -> Result<(Vec<u8>, SurfaceSasaMetrics), CoreError> {
        surface::compute_molecular_surface_for_core(self, req, request_id)
    }

    fn next_md_session_id(&self, hint: &str) -> String {
        let seq = self.md_counter.fetch_add(1, Ordering::SeqCst);
        let stem = Path::new(hint)
            .file_stem()
            .and_then(|s| s.to_str())
            .unwrap_or("traj");
        let slug = formats::sanitize_identifier(stem, "traj", 24).to_ascii_lowercase();
        format!("md_{slug}_{seq}")
    }

    pub(crate) fn get_md_session(&self, session_id: &str) -> Result<Arc<MdSession>, CoreError> {
        let key = session_id.trim();
        let guard = self
            .md_sessions
            .read()
            .map_err(|_| CoreError::InvalidMdInput("MD session map lock poisoned".into()))?;
        guard
            .get(key)
            .cloned()
            .ok_or_else(|| CoreError::MdSessionNotFound(key.to_string()))
    }

    /// Opens a disk-backed streaming MD topology + trajectory session.
    pub fn open_md_session(&self, req: MdOpenRequest) -> Result<MdSessionSummary, CoreError> {
        let top_raw = req.topology_path.trim();
        if top_raw.is_empty() {
            return Err(CoreError::InvalidMdInput(
                "topology_path must not be empty".to_string(),
            ));
        }
        let top_path = Path::new(top_raw);
        let traj_path_opt = req
            .trajectory_path
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(PathBuf::from);
        let session_id = self.next_md_session_id(top_raw);
        let session = Arc::new(
            MdSession::open_files_with_options(
                session_id.clone(),
                top_path,
                traj_path_opt.as_deref(),
                req.strip_solvent,
                req.ligand_res.as_deref(),
                req.keep_pocket_waters_angstrom,
            )
            .map_err(map_md_error)?,
        );
        let summary = session.summary();
        let mut guard = self
            .md_sessions
            .write()
            .map_err(|_| CoreError::InvalidMdInput("MD session map lock poisoned".into()))?;
        guard.insert(session_id, session);
        Ok(summary)
    }

    /// Opens an in-memory MD session from uploaded topology text + optional base64 trajectory bytes.
    pub fn upload_md_session(&self, req: MdUploadRequest) -> Result<MdSessionSummary, CoreError> {
        if req.topology_content.trim().is_empty() {
            return Err(CoreError::InvalidMdInput(
                "uploaded MD topology content is empty".to_string(),
            ));
        }
        let traj_bytes = match req
            .trajectory_base64
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            Some(b64) => Some(decode_base64_standard(b64)?),
            None => None,
        };
        let session_id = self.next_md_session_id(&req.topology_filename);
        let session = Arc::new(
            MdSession::open_memory_with_options(
                session_id.clone(),
                &req.topology_filename,
                &req.topology_content,
                req.trajectory_filename.as_deref(),
                traj_bytes,
                req.strip_solvent,
                req.ligand_res.as_deref(),
                req.keep_pocket_waters_angstrom,
            )
            .map_err(map_md_error)?,
        );
        let summary = session.summary();
        let mut guard = self
            .md_sessions
            .write()
            .map_err(|_| CoreError::InvalidMdInput("MD session map lock poisoned".into()))?;
        guard.insert(session_id, session);
        Ok(summary)
    }

    /// Lists active MD sessions in deterministic order.
    pub fn list_md_sessions(&self) -> Vec<MdSessionSummary> {
        self.md_sessions
            .read()
            .map(|g| g.values().map(|s| s.summary()).collect())
            .unwrap_or_default()
    }

    /// Closes and releases an active MD session.
    pub fn close_md_session(&self, session_id: &str) -> Result<bool, CoreError> {
        let key = session_id.trim();
        let mut guard = self
            .md_sessions
            .write()
            .map_err(|_| CoreError::InvalidMdInput("MD session map lock poisoned".into()))?;
        Ok(guard.remove(key).is_some())
    }

    /// Returns canonical solute PDB records matching streamed MD coordinate indices.
    pub fn get_md_topology_pdb(&self, session_id: &str) -> Result<String, CoreError> {
        let session = self.get_md_session(session_id)?;
        session.topology_pdb().map_err(map_md_error)
    }

    /// Reads one MD frame and returns a binary [`FrameKind::TrajectoryFrame`] packet.
    pub fn read_md_frame(
        &self,
        session_id: &str,
        frame_index: usize,
        align_mode: MdAlignMode,
        request_id: u64,
    ) -> Result<Vec<u8>, CoreError> {
        self.read_md_frame_smoothed(session_id, frame_index, align_mode, 0, request_id)
    }

    /// Reads one MD frame optionally smoothed over `[i - w ..= i + w]` and returns a binary [`FrameKind::TrajectoryFrame`] packet.
    pub fn read_md_frame_smoothed(
        &self,
        session_id: &str,
        frame_index: usize,
        align_mode: MdAlignMode,
        smooth_window: usize,
        request_id: u64,
    ) -> Result<Vec<u8>, CoreError> {
        let session = self.get_md_session(session_id)?;
        session
            .read_frame_packet_smoothed(frame_index, align_mode, smooth_window, request_id)
            .map_err(map_md_error)
    }

    /// Computes RMSD, RMSF, Rg, Shrake-Rupley SASA, H-bond occupancy, and metal coordination metrics.
    pub fn analyze_md_trajectory(&self, req: MdAnalyzeRequest) -> Result<MdAnalysisReport, CoreError> {
        let session = self.get_md_session(&req.session_id)?;
        session.analyze(&req).map_err(map_md_error)
    }

    /// Computes a custom Distance (2 atoms), Angle (3 atoms), or Dihedral (4 atoms) time series & histogram.
    pub fn compute_md_geometry_series(
        &self,
        req: MdGeometrySeriesRequest,
    ) -> Result<MdGeometrySeriesReport, CoreError> {
        let session = self.get_md_session(&req.session_id)?;
        session.compute_geometry_series(&req).map_err(map_md_error)
    }

    /// Evaluates protein-ligand binding energy along sampled MD snapshots or GROMOS cluster medoids.
    pub fn score_md_binding_energy(
        &self,
        req: MdBindingEnergyRequest,
    ) -> Result<MdBindingEnergyReport, CoreError> {
        let t0 = std::time::Instant::now();
        let session = self.get_md_session(&req.session_id)?;
        let mut base = session
            .compute_binding_energy_builtin(&req)
            .map_err(map_md_error)?;

        if req.engine == MdBindingScoreEngine::KiteApex {
            let mut scored_points = Vec::with_capacity(base.points.len());
            for mut pt in base.points {
                let snap = self.snapshot_md_frame_to_complex(
                    &req.session_id,
                    pt.frame_index,
                    req.align_mode,
                )?;
                let score_res = self.run_apex_score(ApexScoreRequest {
                    complex_id: snap.id.clone(),
                    mode: ApexScoreMode::ScoreReference,
                    ..Default::default()
                });
                if let Ok(mut reg) = self.registry.write() {
                    reg.remove_receptor(&snap.id);
                }
                let apex_rep = score_res?;
                if let Some(first) = apex_rep.poses.first() {
                    pt.cnn_score = Some(first.cnn_score);
                    pt.cnn_affinity_pk = Some(first.cnn_affinity_pk);
                }
                scored_points.push(pt);
            }
            base = finalize_binding_energy_report(
                &req.session_id,
                "KITE Apex 3-CNN + Vina Empirical",
                scored_points,
                t0.elapsed().as_millis().min(u128::from(u32::MAX)) as u32,
            );
        }
        Ok(base)
    }

    /// Parses a GROMACS `.edr` (XDR binary) or `.xvg` (Grace text) thermodynamics file.
    pub fn parse_md_thermodynamics(
        &self,
        req: MdThermodynamicsRequest,
    ) -> Result<MdThermodynamicsReport, CoreError> {
        if let Some(path_str) = req.path.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
            return parse_thermodynamics_file(Path::new(path_str)).map_err(map_md_error);
        }
        if let Some(b64) = req
            .content_base64
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            let bytes = decode_base64_standard(b64)?;
            let name = req.filename.as_deref().unwrap_or("energy.xvg");
            return parse_thermodynamics_bytes(name, &bytes).map_err(map_md_error);
        }
        Err(CoreError::InvalidMdInput(
            "either path or content_base64 must be provided for thermodynamics parsing".to_string(),
        ))
    }

    /// Compares 2-8 MD analysis reports into an ensemble Mean ± SD envelope and per-residue ΔRMSF profile.
    pub fn compare_md_reports(
        &self,
        req: MdComparisonRequest,
    ) -> Result<MdComparisonReport, CoreError> {
        compare_md_reports(&req).map_err(map_md_error)
    }

    /// Exports cached (or freshly computed) MD analysis tables as `(filename, mime, bytes)`.
    pub fn export_md_csv(
        &self,
        session_id: &str,
        kind: MdExportKind,
    ) -> Result<(String, String, Vec<u8>), CoreError> {
        let session = self.get_md_session(session_id)?;
        let report = match session.last_report() {
            Some(r) => r,
            None => session
                .analyze(&MdAnalyzeRequest {
                    session_id: session.session_id.clone(),
                    ..Default::default()
                })
                .map_err(map_md_error)?,
        };
        if kind == MdExportKind::ClusterMedoidsPdb {
            return session
                .export_cluster_medoids_pdb(report.align_mode, 5)
                .map_err(map_md_error);
        }
        Ok(export_md_csv(&report, kind))
    }

    /// Snapshots an MD frame as a canonical receptor complex registered in the main KITE session.
    pub fn snapshot_md_frame_to_complex(
        &self,
        session_id: &str,
        frame_index: usize,
        align_mode: MdAlignMode,
    ) -> Result<ComplexSummary, CoreError> {
        let session = self.get_md_session(session_id)?;
        let pdb_text = session
            .snapshot_pdb(frame_index, align_mode)
            .map_err(map_md_error)?;
        let raw_id = format!("{}_f{}", session.session_id, frame_index);
        let uploaded = self.register_receptor(UploadReceptorRequest {
            filename: format!("{raw_id}.pdb"),
            content: pdb_text,
            id: Some(raw_id),
            format: Some(ReceptorFormat::Pdb),
        })?;
        Ok(uploaded.summary)
    }

    fn resolve_pdb_path(&self, id: &str) -> Result<PathBuf, CoreError> {
        let direct = self.fixtures_dir.join(format!("{id}.pdb"));
        if direct.is_file() {
            return Ok(direct);
        }

        let target_upper = id.to_ascii_uppercase();
        if let Ok(entries) = fs::read_dir(&self.fixtures_dir) {
            for entry in entries.flatten() {
                let path = entry.path();
                if path.is_file() {
                    let is_pdb = path
                        .extension()
                        .and_then(|e| e.to_str())
                        .is_some_and(|e| e.eq_ignore_ascii_case("pdb"));
                    let matches_stem = path
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .is_some_and(|s| s.eq_ignore_ascii_case(&target_upper));
                    if is_pdb && matches_stem {
                        return Ok(path);
                    }
                }
            }
        }

        Err(CoreError::ComplexNotFound {
            id: id.to_string(),
            dir: self.fixtures_dir.display().to_string(),
        })
    }
}

fn validate_complex_id(id: &str) -> Result<(), CoreError> {
    if id.is_empty()
        || id.len() > 64
        || !id
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
    {
        return Err(CoreError::InvalidComplexId(id.to_string()));
    }
    Ok(())
}

fn known_complex_metadata(id: &str) -> Option<(&'static str, &'static str)> {
    match id {
        "2HYY" => Some(("STI", "Human ABL1 Kinase + Imatinib (2HYY)")),
        "3HTB" => Some(("JZ4", "T4 Lysozyme L99A + 2-Propylphenol (3HTB)")),
        "4DFR" => Some(("MTX", "E. coli DHFR + Methotrexate (4DFR)")),
        _ => None,
    }
}

fn is_solvent_or_buffer_res(res_name: &str) -> bool {
    matches!(
        res_name,
        "HOH"
            | "DOD"
            | "WAT"
            | "SO4"
            | "PO4"
            | "BME"
            | "GOL"
            | "EDO"
            | "PEG"
            | "PG4"
            | "PGE"
            | "1PE"
            | "BOG"
            | "BGC"
            | "LMT"
            | "DMU"
            | "EPE"
            | "ACT"
            | "CIT"
            | "FMT"
            | "IMD"
            | "UNX"
            | "HED"
            | "CL"
            | "NA"
            | "MG"
            | "ZN"
            | "CA"
            | "FE"
            | "K"
            | "BR"
            | "IOD"
            | "DMS"
            | "MPD"
            | "TRS"
            | "MES"
            | "ACE"
            | "NH2"
    )
}

pub(crate) type PrimaryLigandCandidate<'a> = (u16, &'a str, i32, char, &'a str, &'a str, f64, f64, f64);
type LigandInstanceKey = (u16, String, i32, char, String);

pub(crate) fn pick_primary_ligand_instance(
    protein_coords_by_model: &[(u16, f64, f64, f64)],
    candidates: &[PrimaryLigandCandidate<'_>],
    preferred_res: Option<&str>,
) -> Option<LigandInstanceKey> {
    let primary_model = protein_coords_by_model
        .first()
        .map(|p| p.0)
        .or_else(|| candidates.iter().map(|c| c.0).min())
        .unwrap_or(1);

    let mut groups: BTreeMap<LigandInstanceKey, Vec<[f64; 3]>> = BTreeMap::new();
    for &(model, chain, res_seq, ins_code, res_name, elem, x, y, z) in candidates {
        if model != primary_model || elem == "H" || elem == "D" {
            continue;
        }
        if is_solvent_or_buffer_res(res_name) || detect_cofactor_symbol(res_name, elem).is_some() {
            continue;
        }
        if let Some(pref) = preferred_res {
            if res_name != pref {
                continue;
            }
        }
        groups
            .entry((model, chain.to_string(), res_seq, ins_code, res_name.to_string()))
            .or_default()
            .push([x, y, z]);
    }
    if groups.is_empty() && preferred_res.is_some() {
        return pick_primary_ligand_instance(protein_coords_by_model, candidates, None);
    }

    let mut best_key: Option<(u16, String, i32, char, String)> = None;
    let mut best_score: Option<(bool, usize, usize)> = None;

    for (key, pts) in groups {
        let count = pts.len();
        let min_x = pts.iter().map(|p| p[0]).fold(f64::INFINITY, f64::min) - 4.5;
        let max_x = pts.iter().map(|p| p[0]).fold(f64::NEG_INFINITY, f64::max) + 4.5;
        let min_y = pts.iter().map(|p| p[1]).fold(f64::INFINITY, f64::min) - 4.5;
        let max_y = pts.iter().map(|p| p[1]).fold(f64::NEG_INFINITY, f64::max) + 4.5;
        let min_z = pts.iter().map(|p| p[2]).fold(f64::INFINITY, f64::min) - 4.5;
        let max_z = pts.iter().map(|p| p[2]).fold(f64::NEG_INFINITY, f64::max) + 4.5;

        let mut contacts = 0usize;
        for &(pm, px, py, pz) in protein_coords_by_model {
            if pm != primary_model || px < min_x || px > max_x || py < min_y || py > max_y || pz < min_z || pz > max_z {
                continue;
            }
            if pts.iter().any(|p| {
                let dx = p[0] - px;
                let dy = p[1] - py;
                let dz = p[2] - pz;
                dx * dx + dy * dy + dz * dz <= 20.25
            }) {
                contacts += 1;
            }
        }

        let score = (count >= 5, count, contacts);
        let better = match (&best_score, &best_key) {
            (None, _) => true,
            (Some(bs), Some(bk)) => score > *bs || (score == *bs && key < *bk),
            _ => true,
        };
        if better {
            best_score = Some(score);
            best_key = Some(key);
        }
    }

    best_key
}

fn slice_ascii(bytes: &[u8], start: usize, end: usize) -> &str {
    if start >= bytes.len() {
        return "";
    }
    let clamped_end = end.min(bytes.len());
    std::str::from_utf8(&bytes[start..clamped_end]).unwrap_or("")
}

fn byte_char_or_space(bytes: &[u8], idx: usize) -> char {
    bytes
        .get(idx)
        .copied()
        .filter(|b| b.is_ascii())
        .map(char::from)
        .unwrap_or(' ')
}

fn infer_element(raw_elem: &str, atom_name: &str) -> String {
    let trimmed = raw_elem.trim();
    if !trimmed.is_empty() {
        return trimmed.to_ascii_uppercase();
    }
    for ch in atom_name.chars() {
        if ch.is_ascii_alphabetic() {
            return ch.to_ascii_uppercase().to_string();
        }
    }
    "C".to_string()
}

/// Parses a PDB file on disk into a [`ParsedComplex`] centered on its ligand centroid.
pub fn parse_pdb_file(id: &str, path: &Path) -> Result<ParsedComplex, CoreError> {
    let raw_bytes = fs::read(path).map_err(|source| CoreError::Io {
        path: path.display().to_string(),
        source,
    })?;
    let fnv1a_hex = format!("{:08x}", fnv1a32(&raw_bytes));
    let text = String::from_utf8_lossy(&raw_bytes);
    parse_pdb_text(id, &text, fnv1a_hex)
}

/// Parses PDB text into a [`ParsedComplex`] centered on its ligand centroid.
pub fn parse_pdb_text(id: &str, pdb_text: &str, fnv1a_hex: String) -> Result<ParsedComplex, CoreError> {
    let canonical_id = id.to_ascii_uppercase();
    let known = known_complex_metadata(&canonical_id);

    let mut current_model: u16 = 1;
    let mut title_parts: Vec<String> = Vec::new();
    let mut helices: Vec<SecondaryStructureSpan> = Vec::new();
    let mut sheets: Vec<SecondaryStructureSpan> = Vec::new();
    let mut protein_atoms: Vec<ParsedAtom> = Vec::new();
    let mut het_atoms: Vec<ParsedAtom> = Vec::new();
    let mut chain_set: BTreeSet<String> = BTreeSet::new();

    for line in pdb_text.lines() {
        let bytes = line.as_bytes();
        let rec = slice_ascii(bytes, 0, 6).trim();

        match rec {
            "TITLE" => {
                let fragment = slice_ascii(bytes, 10, 80).trim();
                if !fragment.is_empty() {
                    title_parts.push(fragment.to_string());
                }
            }
            "MODEL" => {
                if let Ok(model_num) = slice_ascii(bytes, 6, 14).trim().parse::<u16>() {
                    current_model = model_num;
                }
            }
            "HELIX" => {
                let chain_raw = slice_ascii(bytes, 19, 20).trim();
                let chain = if chain_raw.is_empty() { "A" } else { chain_raw };
                if let (Ok(start), Ok(end)) = (
                    slice_ascii(bytes, 21, 25).trim().parse::<i32>(),
                    slice_ascii(bytes, 33, 37).trim().parse::<i32>(),
                ) {
                    helices.push(SecondaryStructureSpan {
                        kind: 'H',
                        chain: chain.to_string(),
                        start,
                        end,
                    });
                }
            }
            "SHEET" => {
                let chain_raw = slice_ascii(bytes, 21, 22).trim();
                let chain = if chain_raw.is_empty() { "A" } else { chain_raw };
                if let (Ok(start), Ok(end)) = (
                    slice_ascii(bytes, 22, 26).trim().parse::<i32>(),
                    slice_ascii(bytes, 33, 37).trim().parse::<i32>(),
                ) {
                    sheets.push(SecondaryStructureSpan {
                        kind: 'E',
                        chain: chain.to_string(),
                        start,
                        end,
                    });
                }
            }
            "ATOM" | "HETATM" => {
                let alt_loc = byte_char_or_space(bytes, 16);
                if alt_loc != ' ' && alt_loc != 'A' {
                    continue;
                }

                let atom_name = slice_ascii(bytes, 12, 16).trim();
                let elem = infer_element(slice_ascii(bytes, 76, 78), atom_name);
                if elem == "H" {
                    continue;
                }

                let res_name = slice_ascii(bytes, 17, 20).trim().to_string();
                let chain_raw = slice_ascii(bytes, 21, 22).trim();
                let chain = if chain_raw.is_empty() {
                    "A".to_string()
                } else {
                    chain_raw.to_string()
                };
                let res_seq = slice_ascii(bytes, 22, 26)
                    .trim()
                    .parse::<i32>()
                    .map_err(|_| CoreError::Parse {
                        id: canonical_id.clone(),
                        reason: format!("invalid resSeq in line: {line}"),
                    })?;
                let ins_code = byte_char_or_space(bytes, 26);
                let serial = slice_ascii(bytes, 6, 11).trim().parse::<i32>().unwrap_or(0);

                let x = slice_ascii(bytes, 30, 38)
                    .trim()
                    .parse::<f32>()
                    .map_err(|_| CoreError::Parse {
                        id: canonical_id.clone(),
                        reason: format!("invalid X coordinate in line: {line}"),
                    })?;
                let y = slice_ascii(bytes, 38, 46)
                    .trim()
                    .parse::<f32>()
                    .map_err(|_| CoreError::Parse {
                        id: canonical_id.clone(),
                        reason: format!("invalid Y coordinate in line: {line}"),
                    })?;
                let z = slice_ascii(bytes, 46, 54)
                    .trim()
                    .parse::<f32>()
                    .map_err(|_| CoreError::Parse {
                        id: canonical_id.clone(),
                        reason: format!("invalid Z coordinate in line: {line}"),
                    })?;

                let is_hetatm = rec == "HETATM";
                let parsed = ParsedAtom {
                    id: CanonicalAtomId {
                        model: current_model,
                        chain: chain.clone(),
                        res_seq,
                        ins_code,
                        res_name,
                        atom_name: atom_name.to_string(),
                        alt_loc,
                    },
                    serial,
                    x,
                    y,
                    z,
                    elem,
                    is_hetatm,
                };

                if is_hetatm {
                    het_atoms.push(parsed);
                } else {
                    chain_set.insert(chain);
                    protein_atoms.push(parsed);
                }
            }
            _ => {}
        }
    }

    let protein_coords: Vec<(u16, f64, f64, f64)> = protein_atoms
        .iter()
        .map(|a| (a.id.model, f64::from(a.x), f64::from(a.y), f64::from(a.z)))
        .collect();
    let het_candidates: Vec<PrimaryLigandCandidate<'_>> = het_atoms
        .iter()
        .map(|a| {
            (
                a.id.model,
                a.id.chain.as_str(),
                a.id.res_seq,
                a.id.ins_code,
                a.id.res_name.as_str(),
                a.elem.as_str(),
                f64::from(a.x),
                f64::from(a.y),
                f64::from(a.z),
            )
        })
        .collect();

    let primary_instance = pick_primary_ligand_instance(
        &protein_coords,
        &het_candidates,
        known.map(|(lig, _)| lig),
    );
    let ligand_res = primary_instance
        .as_ref()
        .map(|k| k.4.clone())
        .or_else(|| known.map(|(lig, _)| lig.to_string()))
        .unwrap_or_default();

    let mut ligand_atoms: Vec<ParsedAtom> = het_atoms
        .into_iter()
        .filter(|a| {
            primary_instance.as_ref().is_some_and(|pk| {
                a.id.model == pk.0
                    && a.id.chain == pk.1
                    && a.id.res_seq == pk.2
                    && a.id.ins_code == pk.3
                    && a.id.res_name == pk.4
            })
        })
        .collect();

    let centroid = if !ligand_atoms.is_empty() {
        let mut sum = [0.0_f64; 3];
        for atom in &ligand_atoms {
            sum[0] += f64::from(atom.x);
            sum[1] += f64::from(atom.y);
            sum[2] += f64::from(atom.z);
        }
        let n = ligand_atoms.len() as f64;
        [sum[0] / n, sum[1] / n, sum[2] / n]
    } else {
        [0.0, 0.0, 0.0]
    };

    for atom in &mut protein_atoms {
        atom.x = (f64::from(atom.x) - centroid[0]) as f32;
        atom.y = (f64::from(atom.y) - centroid[1]) as f32;
        atom.z = (f64::from(atom.z) - centroid[2]) as f32;
    }
    for atom in &mut ligand_atoms {
        atom.x = (f64::from(atom.x) - centroid[0]) as f32;
        atom.y = (f64::from(atom.y) - centroid[1]) as f32;
        atom.z = (f64::from(atom.z) - centroid[2]) as f32;
    }

    let title = if let Some((_, known_title)) = known {
        known_title.to_string()
    } else if !title_parts.is_empty() {
        format!("{} ({canonical_id})", title_parts.join(" "))
    } else {
        canonical_id.clone()
    };

    let summary = ComplexSummary {
        id: canonical_id,
        title,
        ligand_res,
        protein_atom_count: protein_atoms.len(),
        ligand_atom_count: ligand_atoms.len(),
        chain_ids: chain_set.into_iter().collect(),
        fnv1a_hex,
    };

    Ok(ParsedComplex {
        summary,
        centroid,
        protein_atoms,
        ligand_atoms,
        helices,
        sheets,
    })
}

fn is_metal_element(elem: &str) -> bool {
    matches!(elem, "ZN" | "MG" | "FE" | "CU" | "CA" | "MN")
}

fn detect_cofactor_symbol<'a>(res_name: &'a str, raw_elem: &'a str) -> Option<&'a str> {
    match res_name {
        "ZN" | "MG" | "FE" | "CU" | "CA" | "MN" | "HEM" => Some(res_name),
        "FE2" => Some("FE"),
        "CU1" => Some("CU"),
        "HEC" => Some("HEM"),
        _ if is_metal_element(raw_elem) => Some(raw_elem),
        _ => None,
    }
}

/// Inspects raw PDB text for crystallographic HOH waters and ZN/MG/FE/CU/CA/MN/HEM cofactors.
pub fn inspect_receptor_prep_text(
    id: &str,
    pdb_text: &str,
    fnv1a_hex: String,
) -> Result<ReceptorPrepReport, CoreError> {
    apex::prep::inspect_receptor_prep_with_config_text(
        id,
        pdb_text,
        fnv1a_hex,
        &PrepConfig::default(),
    )
}

fn extract_centered_metal_atoms(
    pdb_text: &str,
    ligand_res: &str,
    centroid: [f64; 3],
) -> Vec<ParsedAtom> {
    let mut current_model: u16 = 1;
    let mut metals = Vec::new();

    for line in pdb_text.lines() {
        let bytes = line.as_bytes();
        let rec = slice_ascii(bytes, 0, 6).trim();
        match rec {
            "MODEL" => {
                if let Ok(m) = slice_ascii(bytes, 6, 14).trim().parse::<u16>() {
                    current_model = m;
                }
            }
            "HETATM" => {
                let alt_loc = byte_char_or_space(bytes, 16);
                if alt_loc != ' ' && alt_loc != 'A' {
                    continue;
                }
                let res_name = slice_ascii(bytes, 17, 20).trim().to_ascii_uppercase();
                if res_name == ligand_res || matches!(res_name.as_str(), "HOH" | "WAT" | "DOD") {
                    continue;
                }
                let atom_name = slice_ascii(bytes, 12, 16).trim();
                let raw_elem = slice_ascii(bytes, 76, 78).trim().to_ascii_uppercase();
                let elem = if !raw_elem.is_empty() {
                    raw_elem
                } else if is_metal_element(&res_name) {
                    res_name.clone()
                } else if matches!(res_name.as_str(), "HEM" | "HEC")
                    && atom_name.eq_ignore_ascii_case("FE")
                {
                    "FE".to_string()
                } else {
                    continue;
                };

                if !is_metal_element(&elem) {
                    continue;
                }

                let chain_raw = slice_ascii(bytes, 21, 22).trim();
                let chain = if chain_raw.is_empty() {
                    "A".to_string()
                } else {
                    chain_raw.to_string()
                };
                let Ok(res_seq) = slice_ascii(bytes, 22, 26).trim().parse::<i32>() else {
                    continue;
                };
                let ins_code = byte_char_or_space(bytes, 26);
                let serial = slice_ascii(bytes, 6, 11).trim().parse::<i32>().unwrap_or(0);
                let (Ok(x), Ok(y), Ok(z)) = (
                    slice_ascii(bytes, 30, 38).trim().parse::<f64>(),
                    slice_ascii(bytes, 38, 46).trim().parse::<f64>(),
                    slice_ascii(bytes, 46, 54).trim().parse::<f64>(),
                ) else {
                    continue;
                };

                metals.push(ParsedAtom {
                    id: CanonicalAtomId {
                        model: current_model,
                        chain,
                        res_seq,
                        ins_code,
                        res_name,
                        atom_name: atom_name.to_string(),
                        alt_loc,
                    },
                    serial,
                    x: (x - centroid[0]) as f32,
                    y: (y - centroid[1]) as f32,
                    z: (z - centroid[2]) as f32,
                    elem,
                    is_hetatm: true,
                });
            }
            _ => {}
        }
    }

    metals
}

/// Analyzes non-covalent receptor-ligand interactions directly from PDB text.
pub fn analyze_interactions_text(
    id: &str,
    pdb_text: &str,
    fnv1a_hex: String,
    centered_ligand_coords: Option<&[f32]>,
) -> Result<Vec<InteractionRow>, CoreError> {
    let complex = parse_pdb_text(id, pdb_text, fnv1a_hex)?;
    if complex.ligand_atoms.is_empty() {
        return Err(CoreError::NoLigandAtoms(complex.summary.id));
    }

    let expected = complex.ligand_atoms.len() * 3;
    if let Some(coords) = centered_ligand_coords {
        if coords.len() != expected || !coords.iter().all(|v| v.is_finite()) {
            return Err(CoreError::InvalidLigandCoords {
                id: complex.summary.id,
                atoms: complex.ligand_atoms.len(),
                expected,
                actual: coords.len(),
            });
        }
    }

    let metals =
        extract_centered_metal_atoms(pdb_text, &complex.summary.ligand_res, complex.centroid);
    Ok(analyze_interactions_on_parsed(
        &complex,
        &metals,
        centered_ligand_coords,
    ))
}

fn is_anionic_carboxylate_oxygen(atom: &ParsedAtom) -> bool {
    matches!(atom.id.res_name.as_str(), "ASP" | "GLU")
        && matches!(atom.id.atom_name.as_str(), "OD1" | "OD2" | "OE1" | "OE2")
}

fn is_cationic_sidechain_nitrogen(atom: &ParsedAtom) -> bool {
    (atom.id.res_name == "LYS" && atom.id.atom_name == "NZ")
        || (atom.id.res_name == "ARG"
            && matches!(atom.id.atom_name.as_str(), "NH1" | "NH2" | "NE"))
}

fn sort_rows_deterministically(rows: &mut [InteractionRow]) {
    rows.sort_by(|a, b| {
        a.kind
            .cmp(&b.kind)
            .then_with(|| a.distance_angstrom.total_cmp(&b.distance_angstrom))
            .then_with(|| a.chain.cmp(&b.chain))
            .then_with(|| a.res_seq.cmp(&b.res_seq))
            .then_with(|| a.protein_atom.cmp(&b.protein_atom))
            .then_with(|| a.ligand_atom.cmp(&b.ligand_atom))
    });
}

pub(crate) fn dist3_f64(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = b[0] - a[0];
    let dy = b[1] - a[1];
    let dz = b[2] - a[2];
    (dx * dx + dy * dy + dz * dz).sqrt()
}

pub(crate) fn vec3_dot_unit(a: [f64; 3], b: [f64; 3]) -> Option<f64> {
    let la = (a[0] * a[0] + a[1] * a[1] + a[2] * a[2]).sqrt();
    let lb = (b[0] * b[0] + b[1] * b[1] + b[2] * b[2]).sqrt();
    if la <= 1e-6 || lb <= 1e-6 {
        return None;
    }
    Some(((a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (la * lb)).clamp(-1.0, 1.0))
}

pub(crate) fn newell_ring_plane(coords: &[[f64; 3]]) -> Option<([f64; 3], [f64; 3], f64)> {
    if coords.len() < 4 {
        return None;
    }
    let nf = coords.len() as f64;
    let mut center = [0.0_f64; 3];
    for p in coords {
        center[0] += p[0];
        center[1] += p[1];
        center[2] += p[2];
    }
    center[0] /= nf;
    center[1] /= nf;
    center[2] /= nf;
    let mut normal = [0.0_f64; 3];
    for k in 0..coords.len() {
        let a = coords[k];
        let b = coords[(k + 1) % coords.len()];
        normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
        normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
        normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    let nlen = (normal[0] * normal[0] + normal[1] * normal[1] + normal[2] * normal[2]).sqrt();
    if nlen <= 1e-6 {
        return None;
    }
    let unit = [normal[0] / nlen, normal[1] / nlen, normal[2] / nlen];
    let max_dev = coords
        .iter()
        .map(|p| {
            ((p[0] - center[0]) * unit[0]
                + (p[1] - center[1]) * unit[1]
                + (p[2] - center[2]) * unit[2])
                .abs()
        })
        .fold(0.0_f64, f64::max);
    Some((center, unit, max_dev))
}

struct ProteinAromaticRing {
    chain: String,
    res_seq: i32,
    ins_code: char,
    res_name: String,
    anchor: String,
    center: [f64; 3],
    unit: [f64; 3],
    atom_indices: BTreeSet<usize>,
}

struct LigandAromaticRing {
    center: [f64; 3],
    unit: [f64; 3],
    atom_indices: BTreeSet<usize>,
}

fn extract_ligand_aromatic_rings(
    mg: &medchem::MolGraph,
    lig_xyz64: &[[f64; 3]],
) -> Vec<LigandAromaticRing> {
    let n = mg.elems.len();
    let mut seen: BTreeSet<Vec<usize>> = BTreeSet::new();
    let mut ordered_rings: Vec<Vec<usize>> = Vec::new();
    let adj_sets: Vec<BTreeSet<usize>> = mg
        .adj
        .iter()
        .map(|v| v.iter().map(|&(nb, _)| nb).collect())
        .collect();
    for start in 0..n {
        if !mg.is_aromatic[start] {
            continue;
        }
        for &(n1, _) in &mg.adj[start] {
            if n1 <= start || !mg.is_aromatic[n1] {
                continue;
            }
            for &(n2, _) in &mg.adj[n1] {
                if n2 == start || n2 <= start || !mg.is_aromatic[n2] {
                    continue;
                }
                for &(n3, _) in &mg.adj[n2] {
                    if n3 == n1 || n3 == start || n3 <= start || !mg.is_aromatic[n3] {
                        continue;
                    }
                    for &(n4, _) in &mg.adj[n3] {
                        if n4 == n2 || n4 == n1 || n4 == start || n4 <= start || !mg.is_aromatic[n4]
                        {
                            continue;
                        }
                        if adj_sets[start].contains(&n4) {
                            let mut key = vec![start, n1, n2, n3, n4];
                            key.sort_unstable();
                            if seen.insert(key) {
                                ordered_rings.push(vec![start, n1, n2, n3, n4]);
                            }
                        }
                        for &(n5, _) in &mg.adj[n4] {
                            if n5 == n3
                                || n5 == n2
                                || n5 == n1
                                || n5 == start
                                || n5 <= start
                                || !mg.is_aromatic[n5]
                            {
                                continue;
                            }
                            if adj_sets[start].contains(&n5) {
                                let mut key = vec![start, n1, n2, n3, n4, n5];
                                key.sort_unstable();
                                if seen.insert(key) {
                                    ordered_rings.push(vec![start, n1, n2, n3, n4, n5]);
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    let mut rings = Vec::new();
    for ring in ordered_rings {
        let orig_indices: Vec<usize> = ring.iter().map(|&gi| mg.heavy_indices[gi]).collect();
        let pts: Vec<[f64; 3]> = orig_indices.iter().map(|&idx| lig_xyz64[idx]).collect();
        if let Some((center, unit, max_dev)) = newell_ring_plane(&pts) {
            if max_dev <= 0.22 {
                rings.push(LigandAromaticRing {
                    center,
                    unit,
                    atom_indices: orig_indices.into_iter().collect(),
                });
            }
        }
    }
    rings
}

/// Returns `true` iff a protein carbon is strictly hydrophobic (covalently bonded ONLY to C/H,
/// Salentin et al. 2015 / PLIP definition).
fn is_hydrophobic_protein_carbon(res_name: &str, atom_name: &str, elem: &str) -> bool {
    if elem != "C" {
        return false;
    }
    let rn = res_name.trim().to_ascii_uppercase();
    let an = atom_name.trim().to_ascii_uppercase();
    if matches!(an.as_str(), "C" | "CA") {
        return false;
    }
    !matches!(
        (rn.as_str(), an.as_str()),
        ("SER", "CB")
            | ("THR", "CB")
            | ("CYS" | "CYX" | "CSO" | "CME", "CB")
            | ("MET" | "MSE", "CG" | "CE")
            | ("ASP" | "ASH" | "ASN", "CG")
            | ("GLU" | "GLH" | "GLN", "CD")
            | ("LYS" | "LYN", "CE")
            | ("ARG", "CD" | "CZ")
            | ("HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP", "CG" | "CD2" | "CE1")
            | ("TRP", "CD1" | "CE2")
            | ("TYR" | "PTR", "CZ")
            | ("PRO", "CD")
    )
}

fn protein_polar_roles(res_name: &str, atom_name: &str, elem: &str) -> (bool, bool) {
    let rn = res_name.trim().to_ascii_uppercase();
    let an = atom_name.trim().to_ascii_uppercase();
    if an == "N" {
        return (rn != "PRO", false);
    }
    if matches!(an.as_str(), "O" | "OXT") {
        return (false, true);
    }
    match (rn.as_str(), an.as_str()) {
        ("SER", "OG")
        | ("THR", "OG1")
        | ("TYR", "OH")
        | ("CYS", "SG")
        | ("HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP", "ND1" | "NE2") => (true, true),
        ("ASP" | "GLU", "OD1" | "OD2" | "OE1" | "OE2") => (false, true),
        ("ASH" | "GLH", "OD1" | "OD2" | "OE1" | "OE2") => (true, true),
        ("ASN", "OD1") | ("GLN", "OE1") => (false, true),
        ("ASN", "ND2")
        | ("GLN", "NE2")
        | ("LYS", "NZ")
        | ("ARG", "NE" | "NH1" | "NH2")
        | ("TRP", "NE1") => (true, false),
        _ => (matches!(elem, "N" | "O"), matches!(elem, "N" | "O")),
    }
}

fn protein_aromatic_rings(protein_atoms: &[ParsedAtom]) -> Vec<ProteinAromaticRing> {
    type ResKey = (String, i32, char, String);
    let mut by_res: BTreeMap<ResKey, Vec<(usize, &ParsedAtom)>> = BTreeMap::new();
    for (pi, p) in protein_atoms.iter().enumerate() {
        if matches!(
            p.id.res_name.as_str(),
            "PHE" | "TYR" | "PTR" | "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP" | "TRP"
        ) {
            by_res
                .entry((
                    p.id.chain.clone(),
                    p.id.res_seq,
                    p.id.ins_code,
                    p.id.res_name.clone(),
                ))
                .or_default()
                .push((pi, p));
        }
    }
    let mut out = Vec::new();
    for ((chain, res_seq, ins_code, res_name), atoms) in by_res {
        let specs: &[(&[&str], &str)] = match res_name.as_str() {
            "PHE" | "TYR" | "PTR" => &[(&["CG", "CD1", "CE1", "CZ", "CE2", "CD2"], "CG")],
            "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP" => {
                &[(&["CG", "ND1", "CE1", "NE2", "CD2"], "CG")]
            }
            "TRP" => &[
                (&["CG", "CD1", "NE1", "CE2", "CD2"], "CG"),
                (&["CD2", "CE2", "CZ2", "CH2", "CZ3", "CE3"], "CE2"),
            ],
            _ => &[],
        };
        for &(names, anchor) in specs {
            let mut pts = Vec::new();
            let mut atom_indices = BTreeSet::new();
            for nm in names {
                if let Some(&(pi, a)) = atoms.iter().find(|(_, a)| a.id.atom_name == *nm) {
                    pts.push([f64::from(a.x), f64::from(a.y), f64::from(a.z)]);
                    atom_indices.insert(pi);
                }
            }
            if pts.len() == names.len() {
                if let Some((center, unit, max_dev)) = newell_ring_plane(&pts) {
                    if max_dev <= 0.25 {
                        out.push(ProteinAromaticRing {
                            chain: chain.clone(),
                            res_seq,
                            ins_code,
                            res_name: res_name.clone(),
                            anchor: (*anchor).to_string(),
                            center,
                            unit,
                            atom_indices,
                        });
                    }
                }
            }
        }
    }
    out
}

#[inline]
fn normalize3_f64(v: [f64; 3]) -> Option<[f64; 3]> {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if l <= 1e-6 {
        None
    } else {
        Some([v[0] / l, v[1] / l, v[2] / l])
    }
}

#[inline]
fn cross3_f64(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn passes_directional_hbond(
    donor: [f64; 3],
    acceptor: [f64; 3],
    h_pts: &[[f64; 3]],
    heavy_pts: &[[f64; 3]],
    is_sp3_donor: bool,
) -> bool {
    const COS_MIN_DHA_100: f64 = -0.1736481777; // cos(100 deg), Hubbard & Haider / PLIP standard
    const COS_MIN_RDA_85: f64 = 0.0871557427; // cos(85 deg) for rotatable R-XH_n cone

    let check_h_pos = |h: [f64; 3]| -> bool {
        let h_to_d = [donor[0] - h[0], donor[1] - h[1], donor[2] - h[2]];
        let h_to_a = [acceptor[0] - h[0], acceptor[1] - h[1], acceptor[2] - h[2]];
        vec3_dot_unit(h_to_d, h_to_a).is_some_and(|cos_a| cos_a <= COS_MIN_DHA_100)
    };

    if !h_pts.is_empty() {
        return h_pts.iter().any(|&h| check_h_pos(h));
    }
    let d_to_a = [
        acceptor[0] - donor[0],
        acceptor[1] - donor[1],
        acceptor[2] - donor[2],
    ];
    match heavy_pts.len() {
        0 => true,
        1 => {
            let r = heavy_pts[0];
            let d_to_r = [r[0] - donor[0], r[1] - donor[1], r[2] - donor[2]];
            vec3_dot_unit(d_to_r, d_to_a).is_some_and(|cos_a| cos_a <= COS_MIN_RDA_85)
        }
        2 => {
            let Some(u1) = normalize3_f64([
                heavy_pts[0][0] - donor[0],
                heavy_pts[0][1] - donor[1],
                heavy_pts[0][2] - donor[2],
            ]) else {
                return true;
            };
            let Some(u2) = normalize3_f64([
                heavy_pts[1][0] - donor[0],
                heavy_pts[1][1] - donor[1],
                heavy_pts[1][2] - donor[2],
            ]) else {
                return true;
            };
            let Some(bis) = normalize3_f64([-(u1[0] + u2[0]), -(u1[1] + u2[1]), -(u1[2] + u2[2])])
            else {
                return false;
            };
            let h_planar = [
                donor[0] + 1.01 * bis[0],
                donor[1] + 1.01 * bis[1],
                donor[2] + 1.01 * bis[2],
            ];
            if check_h_pos(h_planar) {
                return true;
            }
            if is_sp3_donor {
                if let Some(perp) = normalize3_f64(cross3_f64(u1, u2)) {
                    // Tetrahedral NH2+ protons sit +/-54.7 deg out of the R1-N-R2 plane
                    let c54 = 0.5773502692_f64;
                    let s54 = 0.8164965809_f64;
                    for sign in [-1.0_f64, 1.0_f64] {
                        let h = [
                            donor[0] + 1.01 * (c54 * bis[0] + sign * s54 * perp[0]),
                            donor[1] + 1.01 * (c54 * bis[1] + sign * s54 * perp[1]),
                            donor[2] + 1.01 * (c54 * bis[2] + sign * s54 * perp[2]),
                        ];
                        if check_h_pos(h) {
                            return true;
                        }
                    }
                }
            }
            false
        }
        _ => {
            // sp3 tertiary protonated amine R3NH+: virtual H lies along outward sum of -u_i
            let mut sum = [0.0_f64; 3];
            for r in heavy_pts {
                if let Some(u) = normalize3_f64([r[0] - donor[0], r[1] - donor[1], r[2] - donor[2]])
                {
                    sum[0] -= u[0];
                    sum[1] -= u[1];
                    sum[2] -= u[2];
                }
            }
            let Some(uh) = normalize3_f64(sum) else {
                return false;
            };
            let h = [
                donor[0] + 1.01 * uh[0],
                donor[1] + 1.01 * uh[1],
                donor[2] + 1.01 * uh[2],
            ];
            check_h_pos(h)
        }
    }
}

fn analyze_interactions_on_parsed(
    complex: &ParsedComplex,
    metals: &[ParsedAtom],
    centered_ligand_coords: Option<&[f32]>,
) -> Vec<InteractionRow> {
    let lig_n = complex.ligand_atoms.len();
    let mut lig_for_graph: Vec<ParsedAtom> = Vec::with_capacity(lig_n);
    let mut lig_xyz: Vec<[f32; 3]> = Vec::with_capacity(lig_n);
    let mut lig_xyz64: Vec<[f64; 3]> = Vec::with_capacity(lig_n);
    let mut lig_elems: Vec<String> = Vec::with_capacity(lig_n);

    for (idx, atom) in complex.ligand_atoms.iter().enumerate() {
        let [x, y, z] = if let Some(c) = centered_ligand_coords {
            [c[idx * 3], c[idx * 3 + 1], c[idx * 3 + 2]]
        } else {
            [atom.x, atom.y, atom.z]
        };
        let mut cloned = atom.clone();
        cloned.x = x;
        cloned.y = y;
        cloned.z = z;
        lig_for_graph.push(cloned);
        lig_xyz.push([x, y, z]);
        lig_xyz64.push([f64::from(x), f64::from(y), f64::from(z)]);
        lig_elems.push(atom.elem.trim().to_ascii_uppercase());
    }

    // Use RDKit-verified valence-constrained molecular graph for ligand chemistry, aromaticity, and implicit H
    let mg = medchem::build_mol_graph(&lig_for_graph);
    let mut orig_to_mg: Vec<Option<usize>> = vec![None; lig_n];
    for (gi, &orig_idx) in mg.heavy_indices.iter().enumerate() {
        orig_to_mg[orig_idx] = Some(gi);
    }

    // Map explicit H neighbors (if the ligand contains explicit H)
    let mut lig_h_adj: Vec<Vec<usize>> = vec![Vec::new(); lig_n];
    for i in 0..lig_n {
        if lig_elems[i] != "H" && lig_elems[i] != "D" {
            continue;
        }
        let mut best: Option<(f64, usize)> = None;
        for j in 0..lig_n {
            if j == i || lig_elems[j] == "H" || lig_elems[j] == "D" {
                continue;
            }
            let d = dist3_f64(lig_xyz64[i], lig_xyz64[j]);
            if (0.40..=1.28).contains(&d) && best.is_none_or(|(bd, _)| d < bd) {
                best = Some((d, j));
            }
        }
        if let Some((_, heavy_j)) = best {
            lig_h_adj[heavy_j].push(i);
        }
    }

    let lig_rings = extract_ligand_aromatic_rings(&mg, &lig_xyz64);

    let mut is_cationic_lig_n = vec![false; lig_n];
    let mut is_anionic_lig_o = vec![false; lig_n];
    let mut is_hydrophobic_lig_c = vec![false; lig_n];
    let mut lig_can_donate = vec![false; lig_n];
    let mut lig_can_accept = vec![false; lig_n];
    let mut lig_is_sp3 = vec![false; lig_n];

    // Ligand charge groups for centroid-based Salt Bridge detection (<= 5.5 A)
    struct LigChargeGroup {
        is_positive: bool,
        center: [f64; 3],
        atom_indices: Vec<usize>,
    }
    let mut lig_charge_groups: Vec<LigChargeGroup> = Vec::new();
    let mut grouped_pos_parent: BTreeSet<usize> = BTreeSet::new();
    let mut grouped_neg_parent: BTreeSet<usize> = BTreeSet::new();

    for (gi, &orig_idx) in mg.heavy_indices.iter().enumerate() {
        let deg = mg.adj[gi].len();
        let total_h = mg.implicit_h[gi] + lig_h_adj[orig_idx].len();
        lig_is_sp3[orig_idx] = mg.hybrid[gi] == 3;
        match mg.elems[gi].as_str() {
            "C" => {
                // PLIP/Salentin definition: strictly hydrophobic carbon bonded ONLY to C (and H)
                let all_c = mg.adj[gi].iter().all(|&(nb, _)| mg.elems[nb] == "C");
                is_hydrophobic_lig_c[orig_idx] = all_c;
            }
            "N" => {
                let is_amide = mg.adj[gi].iter().any(|&(nb, _)| {
                    mg.elems[nb] == "C"
                        && mg.adj[nb].iter().any(|&(o, ord)| {
                            o != gi
                                && matches!(mg.elems[o].as_str(), "O" | "S")
                                && (ord >= 2 || mg.adj[o].len() == 1)
                        })
                });
                let is_sulfonamide = mg.adj[gi].iter().any(|&(nb, _)| {
                    mg.elems[nb] == "S"
                        && mg.adj[nb]
                            .iter()
                            .filter(|&&(o, _)| mg.elems[o] == "O")
                            .count()
                            >= 2
                });
                let is_nitrile = deg == 1
                    && mg.elems[mg.adj[gi][0].0] == "C"
                    && (mg.adj[gi][0].1 == 3
                        || dist3_f64(lig_xyz64[orig_idx], lig_xyz64[mg.heavy_indices[mg.adj[gi][0].0]])
                            < 1.22);
                let o_count = mg.adj[gi]
                    .iter()
                    .filter(|&&(nb, _)| mg.elems[nb] == "O")
                    .count();
                let is_aryl_n = mg.adj[gi].iter().any(|&(nb, _)| mg.is_aromatic[nb]);
                let amidine_parent = mg.adj[gi].iter().find_map(|&(nb, _)| {
                    if mg.elems[nb] == "C" && !mg.is_aromatic[nb] {
                        let n_cnt = mg.adj[nb]
                            .iter()
                            .filter(|&&(x, _)| mg.elems[x] == "N")
                            .count();
                        let os_cnt = mg.adj[nb]
                            .iter()
                            .filter(|&&(x, _)| matches!(mg.elems[x].as_str(), "O" | "S"))
                            .count();
                        if n_cnt >= 2 && os_cnt == 0 {
                            return Some(nb);
                        }
                    }
                    None
                });
                let is_basic_aliphatic = (1..=3).contains(&deg)
                    && !mg.is_aromatic[gi]
                    && !is_aryl_n
                    && !is_amide
                    && !is_sulfonamide
                    && !is_nitrile
                    && o_count == 0
                    && mg.adj[gi].iter().all(|&(nb, ord)| ord == 1 && !mg.is_aromatic[nb]);
                let is_quat = deg == 4 && o_count == 0;
                let is_cationic = deg == 0
                    || is_quat
                    || is_basic_aliphatic
                    || (amidine_parent.is_some() && !is_amide && !is_sulfonamide);
                is_cationic_lig_n[orig_idx] = is_cationic;

                if is_cationic {
                    if let Some(c_parent) = amidine_parent {
                        if grouped_pos_parent.insert(c_parent) {
                            let ns: Vec<usize> = mg.adj[c_parent]
                                .iter()
                                .filter(|&&(x, _)| mg.elems[x] == "N")
                                .map(|&(x, _)| mg.heavy_indices[x])
                                .collect();
                            if !ns.is_empty() {
                                let inv = 1.0 / (ns.len() as f64);
                                let mut c = [0.0_f64; 3];
                                for &ni in &ns {
                                    c[0] += lig_xyz64[ni][0];
                                    c[1] += lig_xyz64[ni][1];
                                    c[2] += lig_xyz64[ni][2];
                                }
                                lig_charge_groups.push(LigChargeGroup {
                                    is_positive: true,
                                    center: [c[0] * inv, c[1] * inv, c[2] * inv],
                                    atom_indices: ns,
                                });
                            }
                        }
                    } else {
                        lig_charge_groups.push(LigChargeGroup {
                            is_positive: true,
                            center: lig_xyz64[orig_idx],
                            atom_indices: vec![orig_idx],
                        });
                    }
                }

                // H-bond donor: has H (implicit or explicit) OR protonatable basic aliphatic amine at pH 7.4
                lig_can_donate[orig_idx] = deg == 0 || total_h >= 1 || is_basic_aliphatic;
                // H-bond acceptor: lone pair available (not quat N+, not pyrrole/indole NH, not amide/sulfonamide NH)
                lig_can_accept[orig_idx] = deg < 4
                    && !mg.pyrrole_n[gi]
                    && !(mg.is_aromatic[gi] && total_h >= 1)
                    && !is_amide
                    && !is_sulfonamide
                    && !(mg.formal_charge[gi] > 0);
            }
            "O" => {
                let anion_parent = if deg == 1 && lig_h_adj[orig_idx].is_empty() {
                    let nb = mg.adj[gi][0].0;
                    let nbe = mg.elems[nb].as_str();
                    let ok = if nbe == "C" {
                        mg.adj[nb]
                            .iter()
                            .filter(|&&(o, _)| mg.elems[o] == "O" && mg.adj[o].len() == 1)
                            .count()
                            >= 2
                    } else if nbe == "P" {
                        mg.adj[nb]
                            .iter()
                            .filter(|&&(o, _)| mg.elems[o] == "O")
                            .count()
                            >= 2
                    } else if nbe == "S" {
                        mg.adj[nb]
                            .iter()
                            .filter(|&&(o, _)| mg.elems[o] == "O")
                            .count()
                            >= 3
                    } else {
                        false
                    };
                    ok.then_some(nb)
                } else {
                    None
                };
                let is_anionic = deg == 0 || anion_parent.is_some();
                is_anionic_lig_o[orig_idx] = is_anionic;
                if is_anionic {
                    if let Some(parent_gi) = anion_parent {
                        if grouped_neg_parent.insert(parent_gi) {
                            let os: Vec<usize> = mg.adj[parent_gi]
                                .iter()
                                .filter(|&&(o, _)| mg.elems[o] == "O" && mg.adj[o].len() == 1)
                                .map(|&(o, _)| mg.heavy_indices[o])
                                .collect();
                            if !os.is_empty() {
                                let inv = 1.0 / (os.len() as f64);
                                let mut c = [0.0_f64; 3];
                                for &oi in &os {
                                    c[0] += lig_xyz64[oi][0];
                                    c[1] += lig_xyz64[oi][1];
                                    c[2] += lig_xyz64[oi][2];
                                }
                                lig_charge_groups.push(LigChargeGroup {
                                    is_positive: false,
                                    center: [c[0] * inv, c[1] * inv, c[2] * inv],
                                    atom_indices: os,
                                });
                            }
                        }
                    } else {
                        lig_charge_groups.push(LigChargeGroup {
                            is_positive: false,
                            center: lig_xyz64[orig_idx],
                            atom_indices: vec![orig_idx],
                        });
                    }
                }
                lig_can_accept[orig_idx] = deg < 3;
                lig_can_donate[orig_idx] = deg == 0 || (!is_anionic && total_h >= 1);
            }
            _ => {}
        }
    }

    // Pre-index intra-residue + inter-residue peptide-bond heavy and H neighbors for protein polar atoms
    let mut p_res_atoms: BTreeMap<(u16, String, i32, char), Vec<usize>> = BTreeMap::new();
    let mut backbone_c_by_res: BTreeMap<(u16, String, i32, char), [f64; 3]> = BTreeMap::new();
    for (pi, p) in complex.protein_atoms.iter().enumerate() {
        let key = (p.id.model, p.id.chain.clone(), p.id.res_seq, p.id.ins_code);
        p_res_atoms.entry(key.clone()).or_default().push(pi);
        if p.id.atom_name == "C" {
            backbone_c_by_res.insert(key, [f64::from(p.x), f64::from(p.y), f64::from(p.z)]);
        }
    }
    let prot_n = complex.protein_atoms.len();
    let mut prot_heavy_nbrs: Vec<Vec<[f64; 3]>> = vec![Vec::new(); prot_n];
    let mut prot_h_nbrs: Vec<Vec<[f64; 3]>> = vec![Vec::new(); prot_n];
    for ((model, chain, res_seq, _ins), idxs) in &p_res_atoms {
        for &pi in idxs {
            let p = &complex.protein_atoms[pi];
            if !matches!(p.elem.as_str(), "N" | "O" | "S") {
                continue;
            }
            let p_pt = [f64::from(p.x), f64::from(p.y), f64::from(p.z)];
            let mut heavy_cands: Vec<(f64, [f64; 3])> = Vec::new();
            for &pj in idxs {
                if pj == pi {
                    continue;
                }
                let q = &complex.protein_atoms[pj];
                let q_pt = [f64::from(q.x), f64::from(q.y), f64::from(q.z)];
                let d = dist3_f64(p_pt, q_pt);
                if q.elem == "H" {
                    if (0.75..=1.28).contains(&d) {
                        prot_h_nbrs[pi].push(q_pt);
                    }
                } else if (0.85..=1.92).contains(&d) {
                    heavy_cands.push((d, q_pt));
                }
            }
            // Enforce physical max heavy coordination (protein O/S atoms are always mono-bonded; N up to 2 intra-res)
            heavy_cands.sort_by(|a, b| a.0.total_cmp(&b.0));
            let max_heavy = if p.elem == "O" { 1 } else { 2 };
            for &(_, q_pt) in heavy_cands.iter().take(max_heavy) {
                prot_heavy_nbrs[pi].push(q_pt);
            }
            // Connect backbone amide N to previous residue's peptide carbonyl C(i-1)
            if p.id.atom_name == "N" {
                if let Some(&prev_c) =
                    backbone_c_by_res.get(&(*model, chain.clone(), res_seq - 1, ' '))
                {
                    let d = dist3_f64(p_pt, prev_c);
                    if (1.10..=1.65).contains(&d) {
                        prot_heavy_nbrs[pi].push(prev_c);
                    }
                }
            }
        }
    }

    let fmt_ins = |c: char| -> String {
        if c == ' ' {
            String::new()
        } else {
            c.to_string()
        }
    };
    let mut hbonds = Vec::new();
    let mut salt_bridges = Vec::new();
    let mut metal_coords = Vec::new();
    let mut halogen_bonds = Vec::new();
    let mut pi_stackings = Vec::new();
    let mut best_hydrophobic_per_res: BTreeMap<(String, i32, char), InteractionRow> =
        BTreeMap::new();

    // 1. Metal coordination (<= 2.8 A) + record co-coordinated protein/ligand atoms per metal ion
    let mut metal_prot_sets: Vec<BTreeSet<usize>> = vec![BTreeSet::new(); metals.len()];
    let mut metal_lig_sets: Vec<BTreeSet<usize>> = vec![BTreeSet::new(); metals.len()];
    for (mi, m) in metals.iter().enumerate() {
        for (pi, p) in complex.protein_atoms.iter().enumerate() {
            if !matches!(p.elem.as_str(), "N" | "O" | "S") {
                continue;
            }
            let dx = m.x - p.x;
            let dy = m.y - p.y;
            let dz = m.z - p.z;
            if dx.abs() <= 2.8 && dy.abs() <= 2.8 && dz.abs() <= 2.8 {
                let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                if (0.5..=2.8).contains(&dist) {
                    metal_prot_sets[mi].insert(pi);
                }
            }
        }
        for (idx, lig) in complex.ligand_atoms.iter().enumerate() {
            if !matches!(
                lig_elems[idx].as_str(),
                "N" | "O" | "S" | "P" | "F" | "CL" | "BR" | "I"
            ) {
                continue;
            }
            let [lx, ly, lz] = lig_xyz[idx];
            let dx = m.x - lx;
            let dy = m.y - ly;
            let dz = m.z - lz;
            if dx.abs() > 2.8 || dy.abs() > 2.8 || dz.abs() > 2.8 {
                continue;
            }
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            if (0.5..=2.8).contains(&dist) {
                metal_lig_sets[mi].insert(idx);
                metal_coords.push(InteractionRow {
                    kind: InteractionKind::MetalCoordination,
                    chain: m.id.chain.clone(),
                    res_seq: m.id.res_seq,
                    ins_code: fmt_ins(m.id.ins_code),
                    res_name: m.id.res_name.clone(),
                    protein_atom: m.id.atom_name.clone(),
                    ligand_atom: lig.id.atom_name.clone(),
                    distance_angstrom: dist,
                });
            }
        }
    }

    // 2. Salt bridges (charge-center centroid distance <= 5.5 A, Barlow & Thornton / PLIP standard)
    if !lig_charge_groups.is_empty() {
        for ((_, chain, res_seq, ins_code), idxs) in &p_res_atoms {
            let mut neg_atoms: Vec<usize> = Vec::new();
            let mut pos_atoms: Vec<usize> = Vec::new();
            let mut res_name = String::new();
            for &pi in idxs {
                let p = &complex.protein_atoms[pi];
                if res_name.is_empty() {
                    res_name = p.id.res_name.clone();
                }
                if is_anionic_carboxylate_oxygen(p) {
                    neg_atoms.push(pi);
                } else if is_cationic_sidechain_nitrogen(p) {
                    pos_atoms.push(pi);
                }
            }
            let emit_salt = |prot_is_pos: bool,
                             p_idxs: &[usize],
                             rows: &mut Vec<InteractionRow>| {
                if p_idxs.is_empty() {
                    return;
                }
                let inv = 1.0 / (p_idxs.len() as f64);
                let mut pc = [0.0_f64; 3];
                for &pi in p_idxs {
                    let p = &complex.protein_atoms[pi];
                    pc[0] += f64::from(p.x);
                    pc[1] += f64::from(p.y);
                    pc[2] += f64::from(p.z);
                }
                pc[0] *= inv;
                pc[1] *= inv;
                pc[2] *= inv;
                for lg in &lig_charge_groups {
                    if lg.is_positive == prot_is_pos {
                        continue;
                    }
                    let cdist = dist3_f64(pc, lg.center);
                    if !(1.5..=5.5).contains(&cdist) {
                        continue;
                    }
                    // Report the closest atom names for display clarity with the exact charge-centroid distance
                    let mut best_pair = (p_idxs[0], lg.atom_indices[0], f64::INFINITY);
                    for &pi in p_idxs {
                        let p = &complex.protein_atoms[pi];
                        let ppt = [f64::from(p.x), f64::from(p.y), f64::from(p.z)];
                        for &li in &lg.atom_indices {
                            let d = dist3_f64(ppt, lig_xyz64[li]);
                            if d < best_pair.2 {
                                best_pair = (pi, li, d);
                            }
                        }
                    }
                    rows.push(InteractionRow {
                        kind: InteractionKind::SaltBridge,
                        chain: chain.clone(),
                        res_seq: *res_seq,
                        ins_code: fmt_ins(*ins_code),
                        res_name: res_name.clone(),
                        protein_atom: complex.protein_atoms[best_pair.0].id.atom_name.clone(),
                        ligand_atom: complex.ligand_atoms[best_pair.1].id.atom_name.clone(),
                        distance_angstrom: cdist as f32,
                    });
                }
            };
            emit_salt(false, &neg_atoms, &mut salt_bridges);
            emit_salt(true, &pos_atoms, &mut salt_bridges);
        }
    }

    // 3. Aromatic Pi-Pi stacking (McGaughey 1998 / PLIP: d <= 5.5 A, gamma <= 30 or >= 60, dual-plane offset <= 2.0 A)
    let mut pi_stacked_ring_pairs: Vec<(BTreeSet<usize>, BTreeSet<usize>)> = Vec::new();
    if !lig_rings.is_empty() {
        let prot_rings = protein_aromatic_rings(&complex.protein_atoms);
        let mut best_pi_per_pair: BTreeMap<(String, i32, char, usize), InteractionRow> =
            BTreeMap::new();
        for pr in &prot_rings {
            for (r_idx, lr) in lig_rings.iter().enumerate() {
                let dvec = [
                    lr.center[0] - pr.center[0],
                    lr.center[1] - pr.center[1],
                    lr.center[2] - pr.center[2],
                ];
                let d = (dvec[0] * dvec[0] + dvec[1] * dvec[1] + dvec[2] * dvec[2]).sqrt();
                if !(0.5..=5.5).contains(&d) {
                    continue;
                }
                let cos_gamma = (pr.unit[0] * lr.unit[0]
                    + pr.unit[1] * lr.unit[1]
                    + pr.unit[2] * lr.unit[2])
                    .abs()
                    .clamp(0.0, 1.0);
                let gamma_deg = cos_gamma.acos().to_degrees();
                let proj_p = dvec[0] * pr.unit[0] + dvec[1] * pr.unit[1] + dvec[2] * pr.unit[2];
                let proj_l = dvec[0] * lr.unit[0] + dvec[1] * lr.unit[1] + dvec[2] * lr.unit[2];
                let off_p = (d * d - proj_p * proj_p).max(0.0).sqrt();
                let off_l = (d * d - proj_l * proj_l).max(0.0).sqrt();
                let min_offset = off_p.min(off_l);
                let is_parallel = gamma_deg <= 30.0 && min_offset <= 2.0;
                let is_t_shaped = gamma_deg >= 60.0 && min_offset <= 2.0;
                if is_parallel || is_t_shaped {
                    pi_stacked_ring_pairs.push((pr.atom_indices.clone(), lr.atom_indices.clone()));
                    let key = (pr.chain.clone(), pr.res_seq, pr.ins_code, r_idx);
                    let row = InteractionRow {
                        kind: InteractionKind::PiStacking,
                        chain: pr.chain.clone(),
                        res_seq: pr.res_seq,
                        ins_code: fmt_ins(pr.ins_code),
                        res_name: pr.res_name.clone(),
                        protein_atom: pr.anchor.clone(),
                        ligand_atom: format!("Ring{}", r_idx + 1),
                        distance_angstrom: d as f32,
                    };
                    if best_pi_per_pair
                        .get(&key)
                        .is_none_or(|prev| row.distance_angstrom < prev.distance_angstrom)
                    {
                        best_pi_per_pair.insert(key, row);
                    }
                }
            }
        }
        pi_stackings.extend(best_pi_per_pair.into_values());
    }

    // 4. Directional H-bonds (independent of Salt Bridges!), Halogen bonds, and strictly Hydrophobic contacts
    for (pi, p) in complex.protein_atoms.iter().enumerate() {
        if p.elem == "H" || p.elem == "D" {
            continue;
        }
        let p_pt = [f64::from(p.x), f64::from(p.y), f64::from(p.z)];
        let (p_can_donate, p_can_accept) =
            protein_polar_roles(&p.id.res_name, &p.id.atom_name, &p.elem);
        let p_hal_acc =
            matches!(p.elem.as_str(), "O" | "N" | "S") && prot_heavy_nbrs[pi].len() <= 1;
        let p_is_hydroph_c = is_hydrophobic_protein_carbon(&p.id.res_name, &p.id.atom_name, &p.elem);
        let p_is_sp3_donor = p.id.res_name == "LYS" && p.id.atom_name == "NZ";

        for (idx, lig) in complex.ligand_atoms.iter().enumerate() {
            let le = lig_elems[idx].as_str();
            if le == "H" || le == "D" {
                continue;
            }
            let [lx, ly, lz] = lig_xyz[idx];
            let dx = p.x - lx;
            if dx.abs() > 4.05 {
                continue;
            }
            let dy = p.y - ly;
            if dy.abs() > 4.05 {
                continue;
            }
            let dz = p.z - lz;
            if dz.abs() > 4.05 {
                continue;
            }
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            let l_pt = lig_xyz64[idx];

            // 4a. Directional Hydrogen Bond (2.2..=3.6 A; exclude co-coordinated ligands on the same metal ion)
            if (2.2..=3.6).contains(&dist)
                && matches!(p.elem.as_str(), "N" | "O" | "S")
                && matches!(le, "N" | "O")
                && !(p.elem == "S" && p.id.res_name != "CYS")
            {
                let shared_metal = metal_prot_sets
                    .iter()
                    .zip(metal_lig_sets.iter())
                    .any(|(ps, ls)| ps.contains(&pi) && ls.contains(&idx));
                let his_n_metal_bound = matches!(
                    p.id.res_name.as_str(),
                    "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP"
                ) && matches!(p.id.atom_name.as_str(), "ND1" | "NE2")
                    && metal_prot_sets.iter().any(|ps| ps.contains(&pi));
                if !shared_metal && !his_n_metal_bound {
                    let lig_h_pts: Vec<[f64; 3]> =
                        lig_h_adj[idx].iter().map(|&h| lig_xyz64[h]).collect();
                    let lig_heavy_pts: Vec<[f64; 3]> = orig_to_mg[idx]
                        .map(|gi| {
                            mg.adj[gi]
                                .iter()
                                .map(|&(nb, _)| lig_xyz64[mg.heavy_indices[nb]])
                                .collect()
                        })
                        .unwrap_or_default();
                    let p_donates_ok = p_can_donate
                        && lig_can_accept[idx]
                        && passes_directional_hbond(
                            p_pt,
                            l_pt,
                            &prot_h_nbrs[pi],
                            &prot_heavy_nbrs[pi],
                            p_is_sp3_donor,
                        );
                    let lig_donates_ok = lig_can_donate[idx]
                        && p_can_accept
                        && passes_directional_hbond(
                            l_pt,
                            p_pt,
                            &lig_h_pts,
                            &lig_heavy_pts,
                            lig_is_sp3[idx],
                        );
                    if p_donates_ok || lig_donates_ok {
                        hbonds.push(InteractionRow {
                            kind: InteractionKind::HydrogenBond,
                            chain: p.id.chain.clone(),
                            res_seq: p.id.res_seq,
                            ins_code: fmt_ins(p.id.ins_code),
                            res_name: p.id.res_name.clone(),
                            protein_atom: p.id.atom_name.clone(),
                            ligand_atom: lig.id.atom_name.clone(),
                            distance_angstrom: dist,
                        });
                    }
                }
            }

            // 4b. Sigma-Hole Halogen Bond (Auffinger 2004 / PLIP: C-{Cl,Br,I}...A <= 4.0 A, C-X...A >= 135, Y-A...X in [90, 150])
            if p_hal_acc
                && matches!(le, "CL" | "BR" | "I")
                && (2.5..=4.0).contains(&dist)
            {
                if let Some(gi) = orig_to_mg[idx] {
                    if mg.adj[gi].len() == 1 && mg.elems[mg.adj[gi][0].0] == "C" {
                        let c_orig = mg.heavy_indices[mg.adj[gi][0].0];
                        let x_to_c = [
                            lig_xyz64[c_orig][0] - l_pt[0],
                            lig_xyz64[c_orig][1] - l_pt[1],
                            lig_xyz64[c_orig][2] - l_pt[2],
                        ];
                        let x_to_a = [p_pt[0] - l_pt[0], p_pt[1] - l_pt[1], p_pt[2] - l_pt[2]];
                        let don_ok = vec3_dot_unit(x_to_c, x_to_a)
                            .is_some_and(|cos_a| cos_a <= -std::f64::consts::FRAC_1_SQRT_2); // >= 135 deg
                        let acc_ok = if let Some(&y_pt) = prot_heavy_nbrs[pi].first() {
                            let a_to_y = [y_pt[0] - p_pt[0], y_pt[1] - p_pt[1], y_pt[2] - p_pt[2]];
                            let a_to_x = [l_pt[0] - p_pt[0], l_pt[1] - p_pt[1], l_pt[2] - p_pt[2]];
                            vec3_dot_unit(a_to_y, a_to_x)
                                .is_some_and(|cos_a| (-0.8660254038..=0.0).contains(&cos_a)) // 90..=150 deg
                        } else {
                            true
                        };
                        if don_ok && acc_ok {
                            halogen_bonds.push(InteractionRow {
                                kind: InteractionKind::HalogenBond,
                                chain: p.id.chain.clone(),
                                res_seq: p.id.res_seq,
                                ins_code: fmt_ins(p.id.ins_code),
                                res_name: p.id.res_name.clone(),
                                protein_atom: p.id.atom_name.clone(),
                                ligand_atom: lig.id.atom_name.clone(),
                                distance_angstrom: dist,
                            });
                        }
                    }
                }
            }

            // 4c. Hydrophobic contact (PLIP/Salentin: strictly apolar C-C <= 4.0 A, excluding Pi-stacked ring pairs)
            if p_is_hydroph_c && is_hydrophobic_lig_c[idx] && (2.0..=4.0).contains(&dist) {
                let in_pi_pair = pi_stacked_ring_pairs
                    .iter()
                    .any(|(pr_set, lr_set)| pr_set.contains(&pi) && lr_set.contains(&idx));
                if !in_pi_pair {
                    let candidate = InteractionRow {
                        kind: InteractionKind::Hydrophobic,
                        chain: p.id.chain.clone(),
                        res_seq: p.id.res_seq,
                        ins_code: fmt_ins(p.id.ins_code),
                        res_name: p.id.res_name.clone(),
                        protein_atom: p.id.atom_name.clone(),
                        ligand_atom: lig.id.atom_name.clone(),
                        distance_angstrom: dist,
                    };
                    let key = (p.id.chain.clone(), p.id.res_seq, p.id.ins_code);
                    match best_hydrophobic_per_res.get_mut(&key) {
                        Some(existing) => {
                            let better = dist < existing.distance_angstrom
                                || (dist == existing.distance_angstrom
                                    && (&candidate.protein_atom, &candidate.ligand_atom)
                                        < (&existing.protein_atom, &existing.ligand_atom));
                            if better {
                                *existing = candidate;
                            }
                        }
                        None => {
                            best_hydrophobic_per_res.insert(key, candidate);
                        }
                    }
                }
            }
        }
    }

    let hydrophobics: Vec<InteractionRow> = best_hydrophobic_per_res.into_values().collect();
    let mut combined = Vec::with_capacity(
        hbonds.len()
            + hydrophobics.len()
            + salt_bridges.len()
            + metal_coords.len()
            + halogen_bonds.len()
            + pi_stackings.len(),
    );
    combined.extend(hbonds);
    combined.extend(hydrophobics);
    combined.extend(salt_bridges);
    combined.extend(metal_coords);
    combined.extend(halogen_bonds);
    combined.extend(pi_stackings);
    sort_rows_deterministically(&mut combined);
    combined
}

fn compute_rmsd_ub_and_lb(ref_coords: &[f32], pose_coords: &[f32], atoms: &[ParsedAtom]) -> (f32, f32) {
    let n = atoms.len();
    if n == 0 {
        return (0.0, 0.0);
    }
    let nf = n as f64;

    let mut sum_ub = 0.0_f64;
    for i in 0..n {
        let dx = f64::from(pose_coords[i * 3] - ref_coords[i * 3]);
        let dy = f64::from(pose_coords[i * 3 + 1] - ref_coords[i * 3 + 1]);
        let dz = f64::from(pose_coords[i * 3 + 2] - ref_coords[i * 3 + 2]);
        sum_ub += dx * dx + dy * dy + dz * dz;
    }
    let rmsd_ub = (sum_ub / nf).sqrt();

    // AutoDock Vina symmetry-aware lower-bound RMSD: max(mean_i min_j d_ij^2, mean_j min_i d_ij^2)
    let mut sum_p_to_r = 0.0_f64;
    for i in 0..n {
        let mut best = f64::INFINITY;
        for j in 0..n {
            if atoms[i].elem != atoms[j].elem {
                continue;
            }
            let dx = f64::from(pose_coords[i * 3] - ref_coords[j * 3]);
            let dy = f64::from(pose_coords[i * 3 + 1] - ref_coords[j * 3 + 1]);
            let dz = f64::from(pose_coords[i * 3 + 2] - ref_coords[j * 3 + 2]);
            best = best.min(dx * dx + dy * dy + dz * dz);
        }
        sum_p_to_r += best;
    }

    let mut sum_r_to_p = 0.0_f64;
    for j in 0..n {
        let mut best = f64::INFINITY;
        for i in 0..n {
            if atoms[i].elem != atoms[j].elem {
                continue;
            }
            let dx = f64::from(pose_coords[i * 3] - ref_coords[j * 3]);
            let dy = f64::from(pose_coords[i * 3 + 1] - ref_coords[j * 3 + 1]);
            let dz = f64::from(pose_coords[i * 3 + 2] - ref_coords[j * 3 + 2]);
            best = best.min(dx * dx + dy * dy + dz * dz);
        }
        sum_r_to_p += best;
    }

    let rmsd_lb = (sum_p_to_r.max(sum_r_to_p) / nf).sqrt().min(rmsd_ub);
    let round3 = |v: f64| ((v * 1000.0).round() / 1000.0) as f32;
    (round3(rmsd_lb), round3(rmsd_ub))
}

/// Extracts flattened `[x, y, z, ...]` centroid-centered coordinates from parsed ligand atoms.
pub(crate) fn extract_centered_ligand_coords(atoms: &[ParsedAtom]) -> Vec<f32> {
    let mut out = Vec::with_capacity(atoms.len() * 3);
    for a in atoms {
        out.push(a.x);
        out.push(a.y);
        out.push(a.z);
    }
    out
}

/// Computes `(symmetry_rmsd_angstrom, raw_1to1_rmsd_angstrom)` between a bound crystal
/// ligand conformation and a redocked pose without superimposition.
pub(crate) fn compute_crystal_redocking_rmsd(
    crystal_coords: &[f32],
    pose_coords: &[f32],
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
) -> (f32, f32) {
    let (sym, raw, _) = compute_crystal_redocking_rmsd_with_cap(crystal_coords, pose_coords, atoms, bonds);
    (sym, raw)
}

/// Computes `(symmetry_rmsd_angstrom, raw_1to1_rmsd_angstrom, search_capped)` with bounded DFS cap reporting.
pub(crate) fn compute_crystal_redocking_rmsd_with_cap(
    crystal_coords: &[f32],
    pose_coords: &[f32],
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
) -> (f32, f32, bool) {
    let n = atoms.len();
    if n == 0 || crystal_coords.len() < n * 3 || pose_coords.len() < n * 3 {
        return (0.0, 0.0, false);
    }

    let mut raw_sq_sum = 0.0_f64;
    for i in 0..n {
        let dx = f64::from(pose_coords[i * 3] - crystal_coords[i * 3]);
        let dy = f64::from(pose_coords[i * 3 + 1] - crystal_coords[i * 3 + 1]);
        let dz = f64::from(pose_coords[i * 3 + 2] - crystal_coords[i * 3 + 2]);
        raw_sq_sum += dx * dx + dy * dy + dz * dz;
    }

    let mut adj = vec![false; n * n];
    let mut deg = vec![0usize; n];
    for &(u, v) in bonds {
        if u < n && v < n && u != v && !adj[u * n + v] {
            adj[u * n + v] = true;
            adj[v * n + u] = true;
            deg[u] += 1;
            deg[v] += 1;
        }
    }
    if bonds.is_empty() && n > 1 {
        let radii: Vec<f64> = atoms
            .iter()
            .map(|a| apex::prep::covalent_radius(&a.elem.trim().to_ascii_uppercase()))
            .collect();
        for i in 0..n {
            for j in (i + 1)..n {
                let dx = f64::from(crystal_coords[i * 3] - crystal_coords[j * 3]);
                let dy = f64::from(crystal_coords[i * 3 + 1] - crystal_coords[j * 3 + 1]);
                let dz = f64::from(crystal_coords[i * 3 + 2] - crystal_coords[j * 3 + 2]);
                let d_sq = dx * dx + dy * dy + dz * dz;
                let max_d = radii[i] + radii[j] + 0.45;
                if d_sq >= 0.16 && d_sq <= max_d * max_d {
                    adj[i * n + j] = true;
                    adj[j * n + i] = true;
                    deg[i] += 1;
                    deg[j] += 1;
                }
            }
        }
    }

    let elems: Vec<String> = atoms
        .iter()
        .map(|a| a.elem.trim().to_ascii_uppercase())
        .collect();
    let mut colors: Vec<u64> = (0..n)
        .map(|i| {
            let mut h = fnv1a32(elems[i].as_bytes()) as u64;
            h = h.wrapping_mul(0x100_0000_01b3) ^ (deg[i] as u64);
            h
        })
        .collect();

    for _round in 0..4 {
        let mut next_colors = Vec::with_capacity(n);
        for i in 0..n {
            let mut nbr_colors: Vec<u64> = (0..n)
                .filter(|&j| adj[i * n + j])
                .map(|j| colors[j])
                .collect();
            nbr_colors.sort_unstable();
            let mut h = colors[i].wrapping_mul(0x9e37_79b9_7f4a_7c15);
            for nc in nbr_colors {
                h = h.rotate_left(13) ^ nc.wrapping_mul(0xbf58_476d_1ce4_e5b9);
            }
            next_colors.push(h);
        }
        colors = next_colors;
    }

    let mut class_map: BTreeMap<u64, Vec<usize>> = BTreeMap::new();
    for (i, &c) in colors.iter().enumerate() {
        class_map.entry(c).or_default().push(i);
    }

    let mut order: Vec<usize> = (0..n).collect();
    order.sort_by_key(|&i| {
        let csize = class_map.get(&colors[i]).map_or(n, |v| v.len());
        (csize, std::cmp::Reverse(deg[i]), i)
    });

    let dist_sq_pair = |p_idx: usize, c_idx: usize| -> f64 {
        let dx = f64::from(pose_coords[p_idx * 3] - crystal_coords[c_idx * 3]);
        let dy = f64::from(pose_coords[p_idx * 3 + 1] - crystal_coords[c_idx * 3 + 1]);
        let dz = f64::from(pose_coords[p_idx * 3 + 2] - crystal_coords[c_idx * 3 + 2]);
        dx * dx + dy * dy + dz * dz
    };
    let candidates_by_atom: Vec<Vec<(usize, f64)>> = (0..n)
        .map(|u| {
            let mut cands: Vec<(usize, f64)> = class_map
                .get(&colors[u])
                .into_iter()
                .flatten()
                .map(|&v| (v, dist_sq_pair(u, v)))
                .collect();
            cands.sort_by(|a, b| a.1.total_cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
            cands
        })
        .collect();

    struct AutoSearchCtx<'a> {
        n: usize,
        adj: &'a [bool],
        order: &'a [usize],
        candidates_by_atom: &'a [Vec<(usize, f64)>],
        mapped_target: Vec<usize>,
        used: Vec<bool>,
        best_sq_sum: f64,
        states_visited: usize,
    }

    fn dfs(ctx: &mut AutoSearchCtx<'_>, depth: usize, partial_sq_sum: f64) {
        if depth == ctx.n {
            if partial_sq_sum < ctx.best_sq_sum {
                ctx.best_sq_sum = partial_sq_sum;
            }
            return;
        }
        if ctx.states_visited >= 16_384 {
            return;
        }
        let u = ctx.order[depth];
        for &(v, d_sq) in &ctx.candidates_by_atom[u] {
            if ctx.used[v] {
                continue;
            }
            let next_sum = partial_sq_sum + d_sq;
            if next_sum >= ctx.best_sq_sum {
                break;
            }
            let mut valid = true;
            for prev_depth in 0..depth {
                let u_prev = ctx.order[prev_depth];
                let v_prev = ctx.mapped_target[u_prev];
                if ctx.adj[u * ctx.n + u_prev] != ctx.adj[v * ctx.n + v_prev] {
                    valid = false;
                    break;
                }
            }
            if !valid {
                continue;
            }
            ctx.states_visited += 1;
            ctx.used[v] = true;
            ctx.mapped_target[u] = v;
            dfs(ctx, depth + 1, next_sum);
            ctx.used[v] = false;
            if ctx.states_visited >= 16_384 {
                break;
            }
        }
    }

    let mut ctx = AutoSearchCtx {
        n,
        adj: &adj,
        order: &order,
        candidates_by_atom: &candidates_by_atom,
        mapped_target: vec![usize::MAX; n],
        used: vec![false; n],
        best_sq_sum: raw_sq_sum,
        states_visited: 0,
    };
    dfs(&mut ctx, 0, 0.0);

    let nf = n as f64;
    let round3 = |val: f64| ((val * 1000.0).round() / 1000.0) as f32;
    let sym_rmsd = round3((ctx.best_sq_sum / nf).sqrt());
    let raw_rmsd = round3((raw_sq_sum / nf).sqrt());
    (sym_rmsd.min(raw_rmsd), raw_rmsd, ctx.states_visited >= 16_384)
}

#[cfg(test)]
mod tests {
    use super::*;
    use kite_proto::{decode_frame, decode_pose_payload};

    fn workspace_fixtures_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
    }

    #[test]
    fn parses_real_builtin_leukemia_and_lysozyme_fixtures_matching_canonical_counts() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let list = core.list_complexes();
        assert_eq!(list.len(), 3);
        assert_eq!(list[0].id, "2HYY");
        assert_eq!(list[0].ligand_res, "STI");
        assert_eq!(list[0].protein_atom_count, 2073);
        assert_eq!(list[0].ligand_atom_count, 37);
        assert_eq!(list[0].chain_ids, vec!["A".to_string()]);

        assert_eq!(list[1].id, "3HTB");
        assert_eq!(list[1].ligand_res, "JZ4");
        assert_eq!(list[1].protein_atom_count, 1300);
        assert_eq!(list[1].ligand_atom_count, 10);
        assert_eq!(list[1].chain_ids, vec!["A".to_string()]);

        assert_eq!(list[2].id, "4DFR");
        assert_eq!(list[2].ligand_res, "MTX");
        assert_eq!(list[2].protein_atom_count, 1262);
        assert_eq!(list[2].ligand_atom_count, 33);
        assert_eq!(list[2].chain_ids, vec!["B".to_string()]);
    }

    #[test]
    fn ligand_coordinates_are_centered_at_origin() {
        let core = StudioCore::new(workspace_fixtures_dir());

        for id in ["2HYY", "3HTB", "4DFR"] {
            let complex = core.load_complex(id).expect("fixture should load");
            let n = complex.ligand_atoms.len() as f64;
            let (sx, sy, sz) = complex.ligand_atoms.iter().fold((0.0, 0.0, 0.0), |acc, a| {
                (acc.0 + f64::from(a.x), acc.1 + f64::from(a.y), acc.2 + f64::from(a.z))
            });
            assert!((sx / n).abs() < 1e-4, "{id} x centroid not centered: {}", sx / n);
            assert!((sy / n).abs() < 1e-4, "{id} y centroid not centered: {}", sy / n);
            assert!((sz / n).abs() < 1e-4, "{id} z centroid not centered: {}", sz / n);
        }
    }

    #[test]
    fn load_complex_frame_round_trips_topology_bytes() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let frame = core
            .load_complex_frame("2hyy", 42)
            .expect("2HYY frame should encode");
        let (header, payload) = decode_frame(&frame).expect("frame should decode");
        assert_eq!(header.kind, FrameKind::TopologyBytes);
        assert_eq!(header.request_id, 42);
        assert_eq!(header.element_count, 2073 + 37);

        let parsed: ParsedComplex =
            serde_json::from_slice(payload).expect("topology payload should be valid JSON");
        assert_eq!(parsed.summary.id, "2HYY");
        assert_eq!(parsed.protein_atoms.len(), 2073);
        assert_eq!(parsed.ligand_atoms.len(), 37);
    }

    #[test]
    fn four_mib_bench_frame_decodes_cleanly() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let size = 4 * 1024 * 1024;
        let frame = core.generate_bench_frame(size, 999);
        assert_eq!(frame.len(), kite_proto::HEADER_SIZE + size);

        let (header, payload) = decode_frame(&frame).expect("4 MiB bench frame should validate");
        assert_eq!(header.kind, FrameKind::BenchBlob);
        assert_eq!(header.request_id, 999);
        assert_eq!(header.payload_len as usize, size);
        assert_eq!(header.element_count as usize, size);
        assert_eq!(payload.len(), size);
    }

    #[test]
    fn pose_stream_generation_produces_valid_plausible_frames() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let base = core.load_complex("2HYY").expect("2HYY should load");
        let frames = core
            .generate_pose_frames("2HYY", 7, 30)
            .expect("poses should generate");
        assert_eq!(frames.len(), 30);

        for (i, frame) in frames.iter().enumerate() {
            let (header, payload) = decode_frame(frame).expect("pose frame should decode");
            assert_eq!(header.kind, FrameKind::PoseFrame);
            assert_eq!(header.element_count, 37);

            let pose = decode_pose_payload(payload).expect("pose payload should decode");
            assert_eq!(pose.run_id, 7);
            assert_eq!(pose.pose_id, (i as u32) + 1);
            assert!(
                (-11.41..=-8.59).contains(&pose.score_kcal),
                "unexpected score: {}",
                pose.score_kcal
            );
            assert_eq!(pose.coords.len(), 37 * 3);

            // Check maximum displacement stays physically bounded near the pocket
            for (atom_idx, atom) in base.ligand_atoms.iter().enumerate() {
                let dx = pose.coords[atom_idx * 3] - atom.x;
                let dy = pose.coords[atom_idx * 3 + 1] - atom.y;
                let dz = pose.coords[atom_idx * 3 + 2] - atom.z;
                let dist = (dx * dx + dy * dy + dz * dz).sqrt();
                assert!(dist < 3.0, "pose {i} atom {atom_idx} drifted too far: {dist}");
            }
        }
    }

    #[test]
    fn rejects_path_traversal_complex_id() {
        let core = StudioCore::new(workspace_fixtures_dir());
        assert!(matches!(
            core.load_complex("../2HYY"),
            Err(CoreError::InvalidComplexId(_))
        ));
    }

    #[test]
    fn runtime_manifest_reports_zero_gpl_and_fixtures_count() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let manifest = core.runtime_manifest();
        assert_eq!(manifest.protocol_version, 1);
        assert!(manifest.zero_gpl);
        assert_eq!(manifest.fixtures_count, 3);
        assert_eq!(manifest.license, "Apache-2.0");
    }

    #[test]
    fn receptor_prep_counts_waters_and_detects_metal_cofactors() {
        let core = StudioCore::new(workspace_fixtures_dir());

        let prep_2hyy = core
            .inspect_receptor_prep("2HYY")
            .expect("2HYY prep report");
        assert_eq!(prep_2hyy.complex_id, "2HYY");
        assert_eq!(prep_2hyy.protein_atoms, 2073);
        assert_eq!(prep_2hyy.ligand_atoms, 37);
        assert_eq!(prep_2hyy.water_count, 51);
        assert!(prep_2hyy.metal_cofactors.is_empty());
        assert_eq!(prep_2hyy.warnings.len(), 1);
        assert!(prep_2hyy.warnings[0].contains("Clean receptor confirmed"));

        let prep_4dfr = core
            .inspect_receptor_prep("4DFR")
            .expect("4DFR prep report");
        assert_eq!(prep_4dfr.complex_id, "4DFR");
        assert_eq!(prep_4dfr.protein_atoms, 1262);
        assert_eq!(prep_4dfr.ligand_atoms, 33);
        assert_eq!(prep_4dfr.water_count, 189);
        assert_eq!(prep_4dfr.metal_cofactors, vec!["CA B:161".to_string()]);
        assert!(prep_4dfr.warnings[0].contains("Cofactor preservation required"));

        let prep_3htb = core
            .inspect_receptor_prep("3HTB")
            .expect("3HTB prep report");
        assert_eq!(prep_3htb.complex_id, "3HTB");
        assert_eq!(prep_3htb.protein_atoms, 1300);
        assert_eq!(prep_3htb.ligand_atoms, 10);
        assert_eq!(prep_3htb.water_count, 220);
        assert!(prep_3htb.metal_cofactors.is_empty());
        assert!(prep_3htb.warnings[0].contains("Clean receptor confirmed"));

        // Synthetic metalloenzyme with ATOM CA (alpha carbon, NOT calcium) + HETATM ZN & HEM + HOH
        let metal_pdb = "\
ATOM      1  N   HIS A  94      10.000  10.000  10.000  1.00 12.00           N  \n\
ATOM      2  CA  HIS A  94      11.200  10.400  10.100  1.00 12.00           C  \n\
ATOM      3  NE2 HIS A  94      12.100  11.900  10.000  1.00 12.00           N  \n\
HETATM   10 ZN    ZN A 301      12.000  14.000  10.000  1.00 10.00          ZN  \n\
HETATM   11 FE   HEM A 401      18.000  18.000  18.000  1.00 15.00          FE  \n\
HETATM   12  C1  LIG A 501      12.000  16.900  10.000  1.00 14.00           C  \n\
HETATM   13  N1  LIG A 501      12.000  16.100  10.000  1.00 14.00           N  \n\
HETATM   20  O   HOH A 601      22.000  22.000  22.000  1.00 25.00           O  \n";
        let metal_prep =
            inspect_receptor_prep_text("9ZNC", metal_pdb, "deadbeef".to_string()).expect("prep");
        assert_eq!(metal_prep.protein_atoms, 3);
        assert_eq!(metal_prep.ligand_atoms, 2);
        assert_eq!(metal_prep.water_count, 1);
        assert_eq!(
            metal_prep.metal_cofactors,
            vec!["ZN A:301".to_string(), "HEM A:401".to_string()]
        );
        assert!(metal_prep.warnings[0].contains("Cofactor preservation required"));
    }

    #[test]
    fn auto_grid_box_matches_crystal_coordinates_and_clamps_minimum_12a() {
        let core = StudioCore::new(workspace_fixtures_dir());

        let box_2hyy = core.auto_grid_box("2HYY", 4.0).expect("2HYY auto box");
        assert_eq!(box_2hyy.padding_angstrom, 4.0);
        // STI crystal bounds with 4.0 A padding on each side
        assert!((box_2hyy.center[0] - 14.8775).abs() < 0.02);
        assert!((box_2hyy.center[1] - 16.836).abs() < 0.02);
        assert!((box_2hyy.center[2] - 17.241).abs() < 0.02);
        assert!((box_2hyy.size[0] - 23.899).abs() < 0.02);
        assert!((box_2hyy.size[1] - 21.566).abs() < 0.02);
        assert!((box_2hyy.size[2] - 16.798).abs() < 0.02);

        let box_4dfr = core.auto_grid_box("4DFR", 4.0).expect("4DFR auto box");
        assert_eq!(box_4dfr.padding_angstrom, 4.0);
        assert!((box_4dfr.center[0] - 19.052).abs() < 0.02);
        assert!((box_4dfr.center[1] - 69.5535).abs() < 0.02);
        assert!((box_4dfr.center[2] - 42.3705).abs() < 0.02);
        assert!((box_4dfr.size[0] - 16.488).abs() < 0.02);
        assert!((box_4dfr.size[1] - 17.115).abs() < 0.02);
        assert!((box_4dfr.size[2] - 21.035).abs() < 0.02);

        // 3HTB has a compact 10-atom fragment JZ4; small padding must clamp cleanly to 12.0 A
        let box_3htb = core.auto_grid_box("3HTB", 1.0).expect("3HTB auto box");
        for &dim in &box_3htb.size {
            assert!(dim >= 12.0, "expected >= 12.0 A clamp, got {dim}");
        }
        assert!((box_3htb.center[0] - 22.8).abs() < 2.0);
        assert!((box_3htb.center[1] - (-25.0)).abs() < 2.0);

        assert!(matches!(
            core.auto_grid_box("2HYY", -1.0),
            Err(CoreError::InvalidGridBox(_))
        ));
    }

    #[test]
    fn analyze_interactions_detects_hbonds_hydrophobic_salt_bridges_and_metals() {
        let core = StudioCore::new(workspace_fixtures_dir());

        for id in ["2HYY", "4DFR", "3HTB"] {
            let rows = core
                .analyze_interactions(id, None)
                .expect("interactions should analyze");
            assert!(!rows.is_empty(), "{id} must have non-covalent interactions");

            let hbonds: Vec<&InteractionRow> = rows
                .iter()
                .filter(|r| r.kind == InteractionKind::HydrogenBond)
                .collect();
            let hydros: Vec<&InteractionRow> = rows
                .iter()
                .filter(|r| r.kind == InteractionKind::Hydrophobic)
                .collect();
            assert!(!hbonds.is_empty(), "{id} should have real H-bonds");
            assert!(!hydros.is_empty(), "{id} should have hydrophobic contacts");

            for hb in &hbonds {
                assert!(
                    (2.2..=3.6).contains(&hb.distance_angstrom),
                    "H-bond out of range: {}",
                    hb.distance_angstrom
                );
            }
            for hy in &hydros {
                assert!(
                    (2.0..=4.0).contains(&hy.distance_angstrom),
                    "Hydrophobic out of range: {}",
                    hy.distance_angstrom
                );
            }

            // Verify sorted by kind then distance
            for pair in rows.windows(2) {
                assert!(
                    (pair[0].kind, pair[0].distance_angstrom)
                        <= (pair[1].kind, pair[1].distance_angstrom),
                    "rows not sorted: {:?} vs {:?}",
                    pair[0],
                    pair[1]
                );
            }
        }

        // Verify hinge Met318 H-bond in 2HYY and catalytic Asp27 H-bond in 4DFR
        let rows_2hyy = core.analyze_interactions("2HYY", None).unwrap();
        assert!(rows_2hyy.iter().any(|r| {
            r.kind == InteractionKind::HydrogenBond && r.res_name == "MET" && r.res_seq == 318
        }));
        let rows_4dfr = core.analyze_interactions("4DFR", None).unwrap();
        assert!(rows_4dfr.iter().any(|r| {
            r.kind == InteractionKind::HydrogenBond && r.res_name == "ASP" && r.res_seq == 27
        }));

        // Verify invalid coord slice is rejected cleanly
        assert!(matches!(
            core.analyze_interactions("2HYY", Some(&[0.0, 1.0])),
            Err(CoreError::InvalidLigandCoords { .. })
        ));

        // Synthetic test covering SaltBridge and MetalCoordination explicitly
        let synth_pdb = "\
ATOM      1  OD1 ASP A  25      10.000  10.000  10.000  1.00 12.00           O  \n\
ATOM      2  NZ  LYS A  50      15.000  10.000  10.000  1.00 12.00           N  \n\
HETATM    3 ZN    ZN A 301      10.000  15.000  10.000  1.00 10.00          ZN  \n\
HETATM    4  N1  LIG A 401      10.000  10.000  13.200  1.00 14.00           N  \n\
HETATM    5  O1  LIG A 401      15.000  10.000  13.600  1.00 14.00           O  \n\
HETATM    6  S1  LIG A 401      10.000  15.000  12.300  1.00 14.00           S  \n";
        let synth_rows =
            analyze_interactions_text("9SYN", synth_pdb, "cafebabe".to_string(), None).unwrap();
        assert_eq!(
            synth_rows
                .iter()
                .filter(|r| r.kind == InteractionKind::SaltBridge)
                .count(),
            2
        );
        assert_eq!(
            synth_rows
                .iter()
                .filter(|r| r.kind == InteractionKind::MetalCoordination)
                .count(),
            1
        );

        // Amide N (C(=O)-NH-C) near ASP OD1 and ketone O (C-C(=O)-C) near LYS NZ must NOT be SaltBridges
        let amide_ketone_pdb = "\
ATOM      1  OD1 ASP A  25      10.000  10.000  10.000  1.00 12.00           O  \n\
ATOM      2  CG  ASP A  25      10.000  11.200  10.000  1.00 12.00           C  \n\
ATOM      3  NZ  LYS A  50      20.000  10.000  10.000  1.00 12.00           N  \n\
ATOM      4  CE  LYS A  50      20.000  11.450  10.000  1.00 12.00           C  \n\
HETATM    5  N1  LIG A 401      10.000  10.000  13.000  1.00 14.00           N  \n\
HETATM    6  C1  LIG A 401      11.350  10.000  13.000  1.00 14.00           C  \n\
HETATM    7  O1  LIG A 401      11.950  11.050  13.000  1.00 14.00           O  \n\
HETATM    8  C2  LIG A 401      12.000   8.700  13.000  1.00 14.00           C  \n\
HETATM    9  O2  LIG A 401      20.000  10.000  13.000  1.00 14.00           O  \n\
HETATM   10  C3  LIG A 401      20.000   8.780  13.000  1.00 14.00           C  \n";
        let amide_rows =
            analyze_interactions_text("9AMD", amide_ketone_pdb, "deadbeef".to_string(), None)
                .unwrap();
        assert_eq!(
            amide_rows
                .iter()
                .filter(|r| r.kind == InteractionKind::SaltBridge)
                .count(),
            0,
            "Neutral amide N and ketone O must never be typed as SaltBridge: {:?}",
            amide_rows
        );
        assert!(amide_rows.iter().any(|r| {
            r.kind == InteractionKind::HydrogenBond && r.res_name == "ASP" && r.ligand_atom == "N1"
        }));
        assert!(amide_rows.iter().any(|r| {
            r.kind == InteractionKind::HydrogenBond && r.res_name == "LYS" && r.ligand_atom == "O2"
        }));

        // Halogen bond C-Cl...O=C: collinear (180 deg) passes, bent (90 deg) fails
        let hal_ok_pdb = "\
ATOM      1  O   ASP A  30      10.000  10.000  10.000  1.00 12.00           O  \n\
HETATM    2  CL1 LIG A 401      10.000  10.000  13.200  1.00 14.00          CL  \n\
HETATM    3  C1  LIG A 401      10.000  10.000  14.940  1.00 14.00           C  \n";
        let hal_ok =
            analyze_interactions_text("9HAL1", hal_ok_pdb, "11112222".to_string(), None).unwrap();
        assert!(
            hal_ok
                .iter()
                .any(|r| r.kind == InteractionKind::HalogenBond && r.ligand_atom == "CL1"),
            "Collinear C-Cl...O at 3.2 A must emit HalogenBond"
        );
        let hal_bent_pdb = "\
ATOM      1  O   ASP A  30      10.000  10.000  10.000  1.00 12.00           O  \n\
HETATM    2  CL1 LIG A 401      10.000  10.000  13.200  1.00 14.00          CL  \n\
HETATM    3  C1  LIG A 401      11.740  10.000  13.200  1.00 14.00           C  \n";
        let hal_bent =
            analyze_interactions_text("9HAL2", hal_bent_pdb, "33334444".to_string(), None).unwrap();
        assert!(
            !hal_bent
                .iter()
                .any(|r| r.kind == InteractionKind::HalogenBond),
            "90-deg bent C-Cl...O must NOT emit HalogenBond"
        );

        // Verify >12 H-bonds are NOT truncated silently
        let mut many_hb_pdb = String::from(
            "HETATM    1  O1  LIG A 401      10.000  10.000  10.000  1.00 14.00           O  \n\
             HETATM    2  C1  LIG A 401      10.000  10.000  11.230  1.00 14.00           C  \n",
        );
        for k in 0..16 {
            let ang = (k as f64) * (std::f64::consts::TAU / 16.0);
            let px = 10.0 + 2.9 * ang.cos();
            let py = 10.0 + 2.9 * ang.sin();
            many_hb_pdb.push_str(&format!(
                "ATOM  {:5}  OG  SER A{:4}    {:8.3}{:8.3}{:8.3}  1.00 12.00           O  \n",
                k + 3,
                10 + k,
                px,
                py,
                10.0
            ));
        }
        let many_rows =
            analyze_interactions_text("9MNY", &many_hb_pdb, "55556666".to_string(), None).unwrap();
        assert_eq!(
            many_rows
                .iter()
                .filter(|r| r.kind == InteractionKind::HydrogenBond)
                .count(),
            16,
            "All 16 H-bonds must be returned without 12-row truncation"
        );

        // Unknown AD4 element must surface explicit warning instead of silent carbon fallback
        let unknown_elem_pdb = "\
ATOM      1  CA  ALA A  10      10.000  10.000  10.000  1.00 12.00           C  \n\
HETATM    2  RU1 LIG A 401      14.000  10.000  10.000  1.00 14.00          RU  \n";
        let complex = parse_pdb_text("9UNK", unknown_elem_pdb, "77778888".to_string()).unwrap();
        let aux = formats::ReceptorAuxData::default();
        let gbox = kite_proto::GridBox {
            center: [12.0, 10.0, 10.0],
            size: [20.0, 20.0, 20.0],
            padding_angstrom: 4.0,
        };
        let inputs = apex::prep::prepare_docking_inputs_from_parts(
            &complex,
            &aux,
            None,
            None,
            None,
            &gbox,
            &PrepConfig::default(),
        )
        .unwrap();
        assert!(
            inputs.prep_report.warnings.iter().any(|w| w.contains("RU")),
            "Expected explicit warning for unsupported AD4 element RU, got: {:?}",
            inputs.prep_report.warnings
        );
    }

    #[test]
    fn docking_rejects_builtin_and_custom_and_supports_whole_receptor_blind_box() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let caps = core.docking_capabilities();
        assert!(!caps.builtin_apex);
        let expected_profiles = if caps.supports_apex_plus { 5 } else { 4 };
        assert_eq!(caps.profiles.len(), expected_profiles);

        let blind_2hyy = core
            .whole_receptor_grid_box("2HYY", 4.0)
            .expect("2HYY whole receptor blind box");
        let focused_2hyy = core
            .auto_grid_box("2HYY", 4.0)
            .expect("2HYY auto ligand box");
        assert!(blind_2hyy.size[0] > focused_2hyy.size[0]);
        assert!(blind_2hyy.size[1] > focused_2hyy.size[1]);
        assert!(blind_2hyy.size[2] > focused_2hyy.size[2]);

        let mut builtin_spec = DockingJobSpec::with_defaults("2HYY", focused_2hyy.clone());
        builtin_spec.execution.profile = kite_proto::ExecutionProfile::BuiltinApex;
        assert!(matches!(
            core.run_docking_job(builtin_spec),
            Err(CoreError::InvalidDockingConfig { .. })
        ));

        let mut custom_spec = DockingJobSpec::with_defaults("2HYY", focused_2hyy.clone());
        custom_spec.profile = kite_proto::KiteProfile::Custom;
        assert!(matches!(
            core.run_docking_job(custom_spec),
            Err(CoreError::InvalidDockingConfig { .. })
        ));

        let mut missing_bin_spec = DockingJobSpec::with_defaults("2HYY", focused_2hyy);
        missing_bin_spec.execution.kite_bin_path = Some("Z:\\nonexistent\\kite.exe".to_string());
        assert!(matches!(
            core.run_docking_job(missing_bin_spec),
            Err(CoreError::UnavailableKiteBinary(_))
        ));
    }

    #[test]
    fn run_store_allocates_unique_ids_and_provenance_exports_jsonl() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let gbox = core.auto_grid_box("2HYY", 4.0).expect("2HYY box");
        let spec = DockingJobSpec::with_defaults("2HYY", gbox.clone());
        let r1 = core.store_docking_run(
            spec.clone(),
            DockingJobResult {
                run_id: 99,
                complex_id: "2HYY".to_string(),
                ligand_id: None,
                engine_mode: "vina:vinardo".to_string(),
                pipeline: kite_proto::ApexPipeline::AutoDockVina,
                grid_box: gbox.clone(),
                ligand_centroid: [0.0, 0.0, 0.0],
                poses: Vec::new(),
                profile: kite_proto::KiteProfile::Apex,
                scoring_function: kite_proto::ScoringFunction::Vinardo,
                compute_backend: "cpu".to_string(),
                binary_path: "vina".to_string(),
                binary_version: "1.2.7".to_string(),
                cnn_device: "cpu".to_string(),
                cuda_fallback_reason: None,
                cpu_workers: Some(4),
                ligand_torsions: Some(6),
                seed: 42,
                elapsed_ms: 10,
                search_seconds: Some(0.01),
                cnn_seconds: None,
                candidate_pool_size: 0,
                scored_pose_count: 0,
                exported_pose_count: 0,
                pool_counts_by_engine: BTreeMap::new(),
                top1_cnn_score: None,
                top1_cnn_affinity_pk: None,
                active_engines: vec!["vinardo".to_string()],
                citations: Vec::new(),
                artifacts: None,
                prep_summary: None,
                ..Default::default()
            },
        );
        let r2 = core.store_docking_run(spec, r1.clone());
        assert_ne!(r1.run_id, r2.run_id);
        assert!(core.get_docking_run(r1.run_id).is_some());
        assert!(core.get_docking_run(r2.run_id).is_some());
        assert_eq!(core.get_cached_grid_box("2hyy"), Some(gbox));

        core.append_provenance(
            ProvenanceActor::Human,
            "select_residue",
            serde_json::json!({ "chain": "A", "res_seq": 318 }),
            None,
            None,
            None,
        );
        core.append_provenance(
            ProvenanceActor::Agent,
            "kite_set_box",
            serde_json::json!({ "complex_id": "2HYY", "padding_angstrom": 4.0 }),
            None,
            None,
            None,
        );
        let jsonl = core.export_provenance_jsonl();
        assert_eq!(jsonl.lines().count(), 2);
        assert_eq!(sanitize_artifact_stem("CON", "out", 32), "kite_CON");
        assert_eq!(sanitize_artifact_stem("../evil/name 1!", "out", 32), "evil_name_1");
    }

    fn make_ring_test_atom(idx: usize, elem: &str, x: f32, y: f32, z: f32) -> ParsedAtom {
        ParsedAtom {
            id: CanonicalAtomId {
                model: 1,
                chain: "L".to_string(),
                res_seq: 1,
                ins_code: ' ',
                res_name: "LIG".to_string(),
                atom_name: format!("{elem}{}", idx + 1),
                alt_loc: ' ',
            },
            serial: (idx as i32) + 1,
            x,
            y,
            z,
            elem: elem.to_string(),
            is_hetatm: true,
        }
    }

    #[test]
    fn compute_crystal_redocking_rmsd_handles_identical_shift_symmetry_and_asymmetry() {
        // Symmetric phenyl ring (C0..C5) attached to C6 at ortho-free Para position C0
        let coords_ref = vec![
            0.0_f32, 0.0, 0.0,   // C0 (ring ipso)
            1.2, 0.7, 0.0,       // C1
            1.2, 2.1, 0.0,       // C2
            0.0, 2.8, 0.0,       // C3
            -1.2, 2.1, 0.0,      // C4
            -1.2, 0.7, 0.0,      // C5
            0.0, -1.5, 0.0,      // C6 (tail on C0)
        ];
        let bonds = vec![
            (0, 1),
            (1, 2),
            (2, 3),
            (3, 4),
            (4, 5),
            (5, 0),
            (0, 6),
        ];
        let sym_atoms: Vec<ParsedAtom> = (0..7)
            .map(|i| {
                make_ring_test_atom(
                    i,
                    "C",
                    coords_ref[i * 3],
                    coords_ref[i * 3 + 1],
                    coords_ref[i * 3 + 2],
                )
            })
            .collect();

        // 1. Identical coordinates
        let (sym0, raw0) =
            compute_crystal_redocking_rmsd(&coords_ref, &coords_ref, &sym_atoms, &bonds);
        assert_eq!(sym0, 0.0);
        assert_eq!(raw0, 0.0);

        // 2. Uniform +1.5 A X-shift
        let mut shifted = coords_ref.clone();
        for x in shifted.iter_mut().step_by(3) {
            *x += 1.5;
        }
        let (sym_s, raw_s) =
            compute_crystal_redocking_rmsd(&coords_ref, &shifted, &sym_atoms, &bonds);
        assert!((sym_s - 1.5).abs() < 1e-3);
        assert!((raw_s - 1.5).abs() < 1e-3);

        // 3. 180-deg phenyl flip: swap C1<->C5 and C2<->C4 in 3D
        let mut flipped = coords_ref.clone();
        for (a, b) in [(1usize, 5usize), (2usize, 4usize)] {
            for k in 0..3 {
                flipped[a * 3 + k] = coords_ref[b * 3 + k];
                flipped[b * 3 + k] = coords_ref[a * 3 + k];
            }
        }
        let (sym_flip, raw_flip) =
            compute_crystal_redocking_rmsd(&coords_ref, &flipped, &sym_atoms, &bonds);
        assert!(raw_flip > 1.5, "raw RMSD should detect ring flip, got {raw_flip}");
        assert_eq!(sym_flip, 0.0, "symmetry RMSD must collapse symmetric ring flip");

        // 4. Asymmetric heteroatom (N at index 1 vs C at index 5) forbids flip
        let mut asym_atoms = sym_atoms;
        asym_atoms[1].elem = "N".to_string();
        let (sym_asym, raw_asym) =
            compute_crystal_redocking_rmsd(&coords_ref, &flipped, &asym_atoms, &bonds);
        assert!((sym_asym - raw_asym).abs() < 1e-3);
        assert!(sym_asym > 1.5);
    }
}
