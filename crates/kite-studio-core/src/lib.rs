// SPDX-License-Identifier: Apache-2.0
//! Core PDB parsing, fixture management, benchmark generation, and KITE Apex docking engine.

pub mod analysis;
pub mod apex;
pub mod app_updater;
pub mod blender;
pub mod bundle;
pub mod campaign;
pub mod chem_graph;
pub mod cofold_import;
pub mod conformer3d;
pub mod cryoem;
pub mod pose_trust;
pub mod compare;
pub mod density;
pub mod diagram2d;
pub mod engine_manager;
pub mod enrichment;
pub mod export;
pub mod feedback;
pub mod formats;
pub mod hydrosite;
pub mod medchem;
pub mod mutation;
pub mod offline_policy;
pub mod online_hub;
pub mod pharmacophore;
pub mod pockets;
pub mod project;
pub mod receptor_prep;
pub mod recipe_runner;
pub mod registry;
pub(crate) mod runtime;
pub mod script;
pub mod sha256;
pub mod stream_sdf;
pub mod superpose;
pub mod surface;
pub mod trust_shield;
pub mod zip_archive;

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, RwLock};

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
    DockingJobSpec, DockingProgressEvent, EngineCatalogEntry, EngineId,
    EngineInstallProgressEvent, EngineInstallResult, EngineRegistryRefreshResult, FrameKind,
    GenerateConformerRequest, GenerateConformerResponse, GridBox, HydroSiteReport,
    HydroSiteRequest, InstallEngineRequest, InteractionDiagram2dReport, InteractionKind,
    InteractionRow, KiteErrorCode, KiteScriptReport, KiteScriptRequest, LigandLibraryItem,
    LigandTargetMode,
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

pub use project::archive::{write_file_atomically, ExternalReferencePolicy};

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
    /// Crystallographic isotropic B-factor or AlphaFold per-residue pLDDT (`0..100`) when present.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub b_factor: Option<f32>,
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
    /// Retained catalytic/structural metal ions (e.g. ZN, MG, FE, CU, CA, MN) in the same
    /// ligand-centroid-centered coordinate frame as `protein_atoms` and `ligand_atoms` (KS-57).
    /// Separate from `ligand_atoms` so docking ligand atom counts & scoring inputs stay untouched.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub metal_atoms: Vec<ParsedAtom>,
    pub helices: Vec<SecondaryStructureSpan>,
    pub sheets: Vec<SecondaryStructureSpan>,
}

/// Infers an accurate human-readable file format label from a filename/path or parser reason (KS-22).
pub(crate) fn format_label_for_source(source: &str, reason: &str) -> &'static str {
    let low_src = source.trim().to_ascii_lowercase();
    let low_rsn = reason.trim().to_ascii_lowercase();

    // Prioritize explicit file extension on the source/filename first.
    if low_src.ends_with(".sdf") || low_src.ends_with(".sd") || (low_src.ends_with(".mol") && !low_src.ends_with(".mol2")) {
        return "SDF ligand file";
    }
    if low_src.ends_with(".mol2") {
        return "MOL2 ligand file";
    }
    if low_src.ends_with(".mmcif") || low_src.ends_with(".cif") {
        return "mmCIF/CIF structure file";
    }
    if low_src.ends_with(".pdbqt") {
        return "PDBQT structure file";
    }
    if low_src.ends_with(".gro") {
        return "GRO topology file";
    }
    if low_src.ends_with(".xtc") {
        return "XTC trajectory file";
    }
    if low_src.ends_with(".dcd") {
        return "DCD trajectory file";
    }
    if low_src.ends_with(".ccp4") || low_src.ends_with(".mrc") || low_src.ends_with(".map") {
        return "CCP4/MRC density map";
    }
    if low_src.ends_with(".kiteproj") {
        return ".kiteproj project archive";
    }
    if low_src.ends_with(".pdb") || low_src.ends_with(".ent") {
        return "PDB structure file";
    }
    if low_src.ends_with(".csv") || low_src.ends_with(".tsv") {
        return "CSV/TSV table";
    }
    if low_src.ends_with(".json") || low_src.ends_with(".jsonl") {
        return "JSON file";
    }

    // Secondary inference from parser diagnostic message.
    if low_rsn.contains("ccp4") || low_rsn.contains("mrc") || low_rsn.contains("nsymbt") || low_rsn.contains("density") {
        return "CCP4/MRC density map";
    }
    if low_rsn.contains("sdf") || low_rsn.contains("v2000") || low_rsn.contains("v3000") {
        return "SDF ligand file";
    }
    if low_rsn.contains("mol2") || low_rsn.contains("tripos") {
        return "MOL2 ligand file";
    }
    if low_rsn.contains("mmcif") || low_rsn.contains("cif") || low_rsn.contains("_atom_site") {
        return "mmCIF/CIF structure file";
    }
    if low_rsn.contains("pdbqt") {
        return "PDBQT structure file";
    }
    if low_rsn.contains("xtc") {
        return "XTC trajectory file";
    }
    if low_rsn.contains("dcd") {
        return "DCD trajectory file";
    }
    if low_rsn.contains("gro") {
        return "GRO topology file";
    }
    if low_rsn.contains("kiteproj") {
        return ".kiteproj project archive";
    }
    if low_rsn.contains("pdb") || low_rsn.contains("atom") || low_rsn.contains("hetatm") {
        return "PDB structure file";
    }

    // 4-character alphanumeric PDB codes without extension (e.g. "2HYY")
    if source.len() == 4 && source.chars().all(|c| c.is_ascii_alphanumeric()) {
        return "PDB structure";
    }

    "input file"
}

/// Extracts a safe display basename (preserving spaces & Unicode/Turkish characters) while
/// stripping any directory prefix (`/` or `\`) and control characters so errors show the user's
/// true filename without leaking full local paths (`KS-22`).
pub(crate) fn safe_display_filename(raw: &str, fallback: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return fallback.to_string();
    }
    let last = trimmed
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(trimmed)
        .trim();
    let cleaned: String = last.chars().filter(|c| !c.is_control()).collect();
    let cleaned = cleaned.trim();
    if cleaned.is_empty() || cleaned == "." || cleaned == ".." {
        fallback.to_string()
    } else {
        cleaned.to_string()
    }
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

    #[error(
        "failed to read {} {:?}: {source}",
        format_label_for_source(path, ""),
        safe_display_filename(path, "file")
    )]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },

    #[error("failed to parse {} {id:?}: {reason}", format_label_for_source(id, reason))]
    Parse { id: String, reason: String },

    #[error("{operation} at {path:?} failed: {source}. {hint}")]
    WorkingDirIo {
        operation: String,
        path: String,
        hint: String,
        #[source]
        source: std::io::Error,
    },

    #[error("{message}")]
    StereoDefiningHydrogenLoss {
        ligand_name: String,
        affected_bonds: Vec<String>,
        message: String,
    },

    #[error(
        "invalid centered ligand coordinates for {id:?}: expected {expected} floats ({atoms} atoms), got {actual}"
    )]
    InvalidLigandCoords {
        id: String,
        field: &'static str,
        atoms: usize,
        expected: usize,
        actual: usize,
    },

    #[error(
        "No active ligand is available for {id:?}. Omit {field} or select a ligand before supplying coordinates (got {actual} floats)."
    )]
    NoActiveLigandForCoords {
        id: String,
        field: String,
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

    #[error(
        "project session changed while background operation {operation:?} was in flight (expected epoch {expected_epoch}, active epoch {current_epoch})"
    )]
    StaleProjectSession {
        expected_epoch: u64,
        current_epoch: u64,
        operation: String,
    },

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

    #[error("invalid density input ({field}): {reason}")]
    InvalidDensityInput { field: String, reason: String },

    #[error("density map {map_key:?} is not in cache — load or fetch the map first")]
    DensityMapNotFound { map_key: String },

    #[error("failed to install docking engine {engine_id:?}: {reason}")]
    EngineInstallFailed { engine_id: String, reason: String },

    #[error("docking engine installation cancelled for {0:?}")]
    EngineInstallCancelled(String),

    #[error("integrity verification failed for docking engine {engine_id:?}: {reason}")]
    EngineChecksumMismatch { engine_id: String, reason: String },

    #[error("docking engine {engine_id:?} is unsupported on this platform: {reason}")]
    EngineUnsupportedPlatform { engine_id: String, reason: String },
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
                detail: Some(safe_display_filename(path, "file")),
            },
            Self::Parse { id, reason } => StructuredError {
                code: KiteErrorCode::ParseError,
                message: self.to_string(),
                field: None,
                detail: Some(format!("{id}: {reason}")),
            },
            Self::InvalidLigandCoords { field, .. } => StructuredError {
                code: KiteErrorCode::InvalidLigandCoords,
                message: self.to_string(),
                field: Some((*field).to_string()),
                detail: None,
            },
            Self::NoActiveLigandForCoords { field, .. } => StructuredError {
                code: KiteErrorCode::InvalidLigandCoords,
                message: self.to_string(),
                field: Some(field.clone()),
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
            Self::StaleProjectSession {
                expected_epoch,
                current_epoch,
                operation,
            } => StructuredError {
                code: KiteErrorCode::RevisionConflict,
                message: self.to_string(),
                field: Some("project_session_epoch".to_string()),
                detail: Some(format!(
                    "operation={operation}, expected_epoch={expected_epoch}, current_epoch={current_epoch}"
                )),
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
            Self::WorkingDirIo {
                operation,
                path,
                hint,
                source,
            } => StructuredError {
                code: KiteErrorCode::WorkingDirError,
                message: self.to_string(),
                field: Some("working_dir".to_string()),
                detail: Some(format!(
                    "operation={operation}; path={path}; os_error={source}; remediation={hint}"
                )),
            },
            Self::StereoDefiningHydrogenLoss {
                ligand_name,
                affected_bonds,
                ..
            } => StructuredError {
                code: KiteErrorCode::StereoDefiningHLoss,
                message: self.to_string(),
                field: Some("prep.ligand.strip_explicit_h".to_string()),
                detail: Some(format!(
                    "ligand={ligand_name}; affected_bonds={}",
                    affected_bonds.join("; ")
                )),
            },
            Self::InvalidDensityInput { field, reason } => StructuredError {
                code: KiteErrorCode::InvalidDensityInput,
                message: self.to_string(),
                field: Some(field.clone()),
                detail: Some(reason.clone()),
            },
            Self::DensityMapNotFound { map_key } => StructuredError {
                code: KiteErrorCode::DensityMapNotFound,
                message: self.to_string(),
                field: Some("map_key".to_string()),
                detail: Some(map_key.clone()),
            },
            Self::EngineInstallFailed { engine_id, reason } => StructuredError {
                code: KiteErrorCode::EngineInstallFailed,
                message: self.to_string(),
                field: Some("engine_id".to_string()),
                detail: Some(format!("engine_id={engine_id}; reason={reason}")),
            },
            Self::EngineInstallCancelled(engine_id) => StructuredError {
                code: KiteErrorCode::EngineInstallCancelled,
                message: self.to_string(),
                field: Some("engine_id".to_string()),
                detail: Some(engine_id.clone()),
            },
            Self::EngineChecksumMismatch { engine_id, reason } => StructuredError {
                code: KiteErrorCode::EngineChecksumMismatch,
                message: self.to_string(),
                field: Some("sha256".to_string()),
                detail: Some(format!("engine_id={engine_id}; reason={reason}")),
            },
            Self::EngineUnsupportedPlatform { engine_id, reason } => StructuredError {
                code: KiteErrorCode::EngineUnsupportedPlatform,
                message: self.to_string(),
                field: Some("engine_id".to_string()),
                detail: Some(format!("engine_id={engine_id}; reason={reason}")),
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

/// Domain-agnostic standard RFC 4648 Base64 decoder (ignoring ASCII whitespace).
pub fn decode_base64_bytes(input: &str) -> Result<Vec<u8>, String> {
    let clean: Vec<u8> = input
        .bytes()
        .filter(|b| !b.is_ascii_whitespace())
        .collect();
    if clean.is_empty() {
        return Ok(Vec::new());
    }
    if !clean.len().is_multiple_of(4) {
        return Err("invalid base64 payload length (must be a multiple of 4 non-whitespace characters)".to_string());
    }
    let decode_char = |c: u8| -> Result<u8, String> {
        match c {
            b'A'..=b'Z' => Ok(c - b'A'),
            b'a'..=b'z' => Ok(c - b'a' + 26),
            b'0'..=b'9' => Ok(c - b'0' + 52),
            b'+' => Ok(62),
            b'/' => Ok(63),
            _ => Err(format!("invalid base64 character {:?}", c as char)),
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
            return Err("unexpected '=' padding in base64 payload".to_string());
        }
        if pad2 && !pad3 {
            return Err("malformed '=' padding in base64 payload".to_string());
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

/// Decodes standard Base64 ASCII text (ignoring ASCII whitespace) into raw bytes for MD payloads.
pub fn decode_base64_standard(input: &str) -> Result<Vec<u8>, CoreError> {
    decode_base64_bytes(input).map_err(|reason| {
        CoreError::InvalidMdInput(if reason.starts_with("invalid base64 payload length") {
            "invalid base64 trajectory payload length".to_string()
        } else {
            reason
        })
    })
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

/// Cross-platform temp directory helper that never panics on `wasm32-unknown-unknown`.
pub(crate) fn safe_temp_dir() -> PathBuf {
    #[cfg(not(target_arch = "wasm32"))]
    {
        std::env::temp_dir()
    }
    #[cfg(target_arch = "wasm32")]
    {
        PathBuf::from("/tmp")
    }
}

/// Returns current Unix timestamp in milliseconds.
pub fn current_epoch_ms() -> u64 {
    kite_proto::safe_epoch_ms()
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
    safe_temp_dir().join("kite-studio-agent")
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

/// Internal project-session consistency state guarded by `StudioCore::project_session`.
///
/// Lock hierarchy invariant (deadlock-free): `project_session` is ALWAYS acquired before any
/// inner state lock (`registry`, `runs`, `active_boxes`, `batch_state`, `md_sessions`,
/// `provenance`, `density_cache`, `last_project_state`). Long CPU/GPU jobs NEVER hold
/// `project_session` while computing; they capture a [`ProjectSessionToken`] at job acceptance
/// and atomically validate + commit under a shared read guard when persisting results.
#[derive(Debug)]
pub(crate) struct ProjectSessionState {
    pub(crate) epoch: u64,
    pub(crate) cancel_flag: Arc<AtomicBool>,
}

/// Immutable token binding an accepted background job to the exact project session generation
/// active when the job was accepted.
#[derive(Debug, Clone)]
pub struct ProjectSessionToken {
    epoch: u64,
    cancel_flag: Arc<AtomicBool>,
}

impl ProjectSessionToken {
    /// Returns the monotonic project session generation (`>= 1`).
    pub fn epoch(&self) -> u64 {
        self.epoch
    }

    /// Returns `true` once a newer project load or workspace reset invalidated this session.
    pub fn is_cancelled(&self) -> bool {
        self.cancel_flag.load(Ordering::Relaxed)
    }

    /// Returns the cooperative cancellation flag flipped when this project session ends.
    pub(crate) fn cancel_flag(&self) -> &AtomicBool {
        &self.cancel_flag
    }
}

thread_local! {
    /// Per-thread active single-docking cancellation flag so concurrent docking workers never steal another job's token.
    static CURRENT_SINGLE_DOCK_CANCEL: std::cell::RefCell<Option<Arc<AtomicBool>>> =
        const { std::cell::RefCell::new(None) };
}

/// Returns the single-docking cancellation flag bound to the current worker thread, if any.
pub(crate) fn current_thread_single_dock_cancel_flag() -> Option<Arc<AtomicBool>> {
    CURRENT_SINGLE_DOCK_CANCEL.with(|cell| cell.borrow().clone())
}

type ActiveDockCancels = Arc<RwLock<Vec<(Arc<AtomicBool>, bool)>>>;

/// RAII scope guard that registers a per-run single-docking cancellation flag on this thread
/// and removes it from both the thread-local slot and the global active list on exit.
pub(crate) struct SingleDockCancelGuard {
    list: ActiveDockCancels,
    flag: Arc<AtomicBool>,
    prev_tls: Option<Arc<AtomicBool>>,
}

impl Drop for SingleDockCancelGuard {
    fn drop(&mut self) {
        let prev = self.prev_tls.take();
        CURRENT_SINGLE_DOCK_CANCEL.with(|cell| {
            *cell.borrow_mut() = prev;
        });
        if let Ok(mut guard) = self.list.write() {
            if let Some(pos) = guard.iter().position(|(f, _)| Arc::ptr_eq(f, &self.flag)) {
                guard.remove(pos);
            }
        }
    }
}

/// Main engine coordinating PDB/mmCIF fixtures, session registry, batch docking, binary frames, and manifest reporting.
#[derive(Debug, Clone)]
pub struct StudioCore {
    fixtures_dir: PathBuf,
    bundled_bin_dir: Option<PathBuf>,
    bundled_bridge_script: Option<PathBuf>,
    prefs_path: PathBuf,
    pub(crate) project_session: Arc<RwLock<ProjectSessionState>>,
    registry: Arc<RwLock<registry::SessionRegistry>>,
    batch_state: Arc<apex::batch::BatchRuntimeState>,
    active_dock_cancels: ActiveDockCancels,
    engine_manager: Arc<engine_manager::EngineManager>,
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
            project_session: Arc::new(RwLock::new(ProjectSessionState {
                epoch: 1,
                cancel_flag: Arc::new(AtomicBool::new(false)),
            })),
            registry: Arc::new(RwLock::new(registry::SessionRegistry::new())),
            batch_state: Arc::new(apex::batch::BatchRuntimeState::new()),
            active_dock_cancels: Arc::new(RwLock::new(Vec::new())),
            engine_manager: Arc::new(engine_manager::EngineManager::new()),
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

    /// Captures a [`ProjectSessionToken`] for the currently active project workspace.
    /// Call synchronously when accepting any asynchronous or long-running job before queuing work.
    pub fn capture_project_session(&self) -> ProjectSessionToken {
        match self.project_session.read() {
            Ok(guard) => ProjectSessionToken {
                epoch: guard.epoch,
                cancel_flag: Arc::clone(&guard.cancel_flag),
            },
            Err(poisoned) => {
                let guard = poisoned.into_inner();
                ProjectSessionToken {
                    epoch: guard.epoch,
                    cancel_flag: Arc::clone(&guard.cancel_flag),
                }
            }
        }
    }

    /// Returns the monotonic generation counter of the currently active project workspace.
    pub fn project_session_epoch(&self) -> u64 {
        self.capture_project_session().epoch()
    }

    /// Returns `true` iff `session` still matches the currently active project workspace.
    pub fn is_project_session_current(&self, session: &ProjectSessionToken) -> bool {
        self.project_session
            .read()
            .map(|g| g.epoch == session.epoch)
            .unwrap_or(false)
    }

    /// Verifies that `session` is still current, returning [`CoreError::StaleProjectSession`] if not.
    pub(crate) fn ensure_project_session_current(
        &self,
        session: &ProjectSessionToken,
        operation: &str,
    ) -> Result<(), CoreError> {
        let current = self.project_session_epoch();
        if current != session.epoch {
            return Err(CoreError::StaleProjectSession {
                expected_epoch: session.epoch,
                current_epoch: current,
                operation: operation.to_string(),
            });
        }
        Ok(())
    }

    /// Atomically resets the active project workspace to a clean empty session, advancing
    /// `project_session_epoch` and invalidating any background jobs bound to the prior session.
    pub fn reset_project_workspace(&self) -> Result<u64, CoreError> {
        if self.batch_state.has_active_jobs() {
            return Err(CoreError::InvalidProjectArchive(
                "Cannot reset workspace while a batch screening job is actively running."
                    .to_string(),
            ));
        }
        let mut session_guard = self.project_session.write().map_err(|_| {
            CoreError::InvalidProjectArchive("project session lock poisoned".to_string())
        })?;
        // Ensure registry lock is healthy before mutating any store.
        let mut reg = self.registry.write().map_err(|_| {
            CoreError::InvalidProjectArchive("session registry lock poisoned".to_string())
        })?;
        self.batch_state.replace_reports(Vec::new())?;
        self.cancel_all_docking_jobs();
        session_guard.cancel_flag.store(true, Ordering::SeqCst);
        session_guard.epoch = session_guard.epoch.wrapping_add(1).max(1);
        session_guard.cancel_flag = Arc::new(AtomicBool::new(false));
        let new_epoch = session_guard.epoch;

        reg.replace_from_snapshot(Vec::new(), Vec::new());
        drop(reg);

        if let Ok(mut guard) = self.runs.write() {
            guard.clear();
        }
        if let Ok(mut guard) = self.active_boxes.write() {
            guard.clear();
        }
        if let Ok(mut guard) = self.md_sessions.write() {
            guard.clear();
        }
        if let Ok(mut guard) = self.provenance.write() {
            guard.clear();
        }
        if let Ok(mut guard) = self.density_cache.write() {
            guard.clear();
        }
        if let Ok(mut guard) = self.last_project_state.write() {
            *guard = None;
        }
        Ok(new_epoch)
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

    /// Retired built-in fixture IDs that must never be auto-listed even if a stale
    /// `.pdb` file remains in an older build or upgrade directory.
    const RETIRED_BUILTIN_FIXTURES: &'static [&'static str] = &["1HSG"];

    fn is_retired_builtin_fixture(id: &str) -> bool {
        Self::RETIRED_BUILTIN_FIXTURES
            .iter()
            .any(|retired| retired.eq_ignore_ascii_case(id))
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
                if Self::is_retired_builtin_fixture(&stem) {
                    return None;
                }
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
        let primary_key = primary_ligand_instance_of(&complex);
        let aux = formats::parse_pdb_aux_records_with_instance(
            &text,
            primary_key.as_ref(),
            &complex.summary.ligand_res,
            complex.centroid,
        );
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
        let element_count =
            (complex.protein_atoms.len() + complex.ligand_atoms.len() + complex.metal_atoms.len())
                as u32;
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

        let managed_engines = self.engine_manager.list_engines(self.bundled_bin_dir());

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
            managed_engines,
            ..defaults
        }
    }

    /// Returns the managed docking engine manager instance.
    pub fn engine_manager(&self) -> &engine_manager::EngineManager {
        &self.engine_manager
    }

    /// Lists all catalog docking and affinity engines with live host availability state.
    pub fn list_docking_engines(&self) -> Vec<EngineCatalogEntry> {
        self.engine_manager.list_engines(self.bundled_bin_dir())
    }

    /// Installs a verified managed docking engine with cooperative cancellation and live progress.
    pub fn install_docking_engine<F>(
        &self,
        req: InstallEngineRequest,
        on_progress: F,
    ) -> Result<EngineInstallResult, CoreError>
    where
        F: FnMut(EngineInstallProgressEvent),
    {
        self.engine_manager
            .install_engine(req, self.bundled_bin_dir(), on_progress)
    }

    /// Cancels an active docking engine installation if one is running.
    pub fn cancel_engine_install(&self, engine_id: EngineId) -> bool {
        self.engine_manager.cancel_install(engine_id)
    }

    /// Uninstalls a user-managed docking engine from the per-user engines directory.
    pub fn uninstall_docking_engine(
        &self,
        engine_id: EngineId,
    ) -> Result<EngineCatalogEntry, CoreError> {
        self.engine_manager
            .uninstall_engine(engine_id, self.bundled_bin_dir())
    }

    /// Sets or clears a user-specified local executable override for a docking engine.
    pub fn set_engine_binary_override(
        &self,
        engine_id: EngineId,
        binary_path: Option<&str>,
    ) -> Result<EngineCatalogEntry, CoreError> {
        self.engine_manager
            .set_binary_override(engine_id, binary_path, self.bundled_bin_dir())
    }

    /// Refreshes the pinned docking engine catalog from the allowlisted `zduzgun/KITE-STUDIO` release feed.
    pub fn refresh_docking_engine_registry(&self) -> Result<EngineRegistryRefreshResult, CoreError> {
        self.engine_manager
            .refresh_registry_from_remote(self.bundled_bin_dir(), None)
    }

    /// Generates `mmff94-rdkit-2025.09.4.json` locally from pinned upstream RDKit `Params.cpp`.
    pub fn prepare_kite_apex_mmff94(&self) -> Result<EngineCatalogEntry, CoreError> {
        self.engine_manager
            .prepare_kite_apex_mmff94(self.bundled_bin_dir())
    }

    /// Links or clears a verified local folder containing the three GNINA v1.3.3 ONNX logits models.
    pub fn set_kite_apex_models_dir(
        &self,
        models_dir: Option<&str>,
    ) -> Result<EngineCatalogEntry, CoreError> {
        self.engine_manager
            .set_kite_apex_models_dir(models_dir, self.bundled_bin_dir())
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
        self.inspect_receptor_prep_with_config_and_box(id, prep, None)
    }

    /// Inspects receptor and ligand preparation status under an explicit [`PrepConfig`] and optional active [`GridBox`].
    pub fn inspect_receptor_prep_with_config_and_box(
        &self,
        id: &str,
        prep: &PrepConfig,
        grid_box: Option<&GridBox>,
    ) -> Result<ReceptorPrepReport, CoreError> {
        let bundle = self.load_receptor_bundle(id)?;
        apex::prep::inspect_receptor_prep_with_aux_and_box(
            &bundle.complex,
            &bundle.aux,
            prep,
            grid_box,
        )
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
                let gbox = GridBox {
                    center: [
                        (sum[0] / n) as f32,
                        (sum[1] / n) as f32,
                        (sum[2] / n) as f32,
                    ],
                    size: [span, span, span],
                    padding_angstrom,
                };
                self.set_cached_grid_box(&complex.summary.id, &gbox);
                return Ok(gbox);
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
                let gbox = GridBox {
                    center: [
                        (sum[0] / n) as f32,
                        (sum[1] / n) as f32,
                        (sum[2] / n) as f32,
                    ],
                    size,
                    padding_angstrom,
                };
                self.set_cached_grid_box(&complex.summary.id, &gbox);
                return Ok(gbox);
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

        let gbox = GridBox {
            center,
            size,
            padding_angstrom,
        };
        self.set_cached_grid_box(&complex.summary.id, &gbox);
        Ok(gbox)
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

        let gbox = GridBox {
            center,
            size,
            padding_angstrom,
        };
        self.set_cached_grid_box(&complex.summary.id, &gbox);
        Ok(gbox)
    }

    /// Validates and persists an explicit (manual, pocket-derived, or auto) docking [`GridBox`]
    /// into [`StudioCore`]'s canonical per-receptor box table so `.kiteproj` saves capture it (KS-17/KS-02).
    pub fn set_grid_box(&self, id: &str, gbox: GridBox) -> Result<GridBox, CoreError> {
        let clean_id = id.trim();
        if clean_id.is_empty() {
            return Err(CoreError::InvalidComplexId(id.to_string()));
        }
        validate_complex_id(clean_id)?;
        if !gbox.center.iter().all(|v| v.is_finite()) {
            return Err(CoreError::InvalidGridBox(
                "grid box center coordinates must be finite".to_string(),
            ));
        }
        if !gbox
            .size
            .iter()
            .all(|v| v.is_finite() && *v > 0.0 && *v <= 300.0)
        {
            return Err(CoreError::InvalidGridBox(
                "grid box dimensions must be finite and in (0, 300] Å".to_string(),
            ));
        }
        if !gbox.padding_angstrom.is_finite() || gbox.padding_angstrom < 0.0 {
            return Err(CoreError::InvalidGridBox(
                "grid box padding_angstrom must be finite and non-negative".to_string(),
            ));
        }
        self.set_cached_grid_box(clean_id, &gbox);
        Ok(gbox)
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
        self.analyze_ligand_interactions_with_mode(id, ligand_id, centered_ligand_coords, None)
    }

    /// Analyzes non-covalent interactions honoring an explicit [`LigandTargetMode`] (`KS-92`).
    pub fn analyze_ligand_interactions_with_mode(
        &self,
        id: &str,
        ligand_id: Option<&str>,
        centered_ligand_coords: Option<&[f32]>,
        target_mode: Option<LigandTargetMode>,
    ) -> Result<Vec<InteractionRow>, CoreError> {
        self.analyze_ligand_interactions_with_flex(
            id,
            ligand_id,
            centered_ligand_coords,
            target_mode,
            &[],
        )
    }

    /// Analyzes non-covalent interactions using effective per-pose receptor coordinates (overlaying
    /// any moved Vina `--flex` side-chain coordinates onto receptor atoms before IFP profiling).
    pub fn analyze_ligand_interactions_with_flex(
        &self,
        id: &str,
        ligand_id: Option<&str>,
        centered_ligand_coords: Option<&[f32]>,
        target_mode: Option<LigandTargetMode>,
        flex_receptor_coords: &[kite_proto::FlexReceptorAtomCoord],
    ) -> Result<Vec<InteractionRow>, CoreError> {
        let bundle = self.load_receptor_bundle(id)?;
        let mut complex = if !flex_receptor_coords.is_empty() {
            let (moved, _) =
                apex::vina::overlay_flex_receptor_coords(&bundle.complex, &[], flex_receptor_coords);
            moved
        } else {
            bundle.complex
        };
        let metals = formats::aux_metals_to_parsed_atoms(&bundle.aux);

        let resolved = analysis::resolve_active_ligand_with_mode(
            self,
            &complex,
            ligand_id,
            centered_ligand_coords,
            target_mode,
        )?;
        if resolved.is_empty() {
            return Err(CoreError::NoLigandAtoms(complex.summary.id));
        }
        complex.ligand_atoms = resolved;

        Ok(analyze_interactions_on_parsed(&complex, &metals, None))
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
        let session = self.capture_project_session();
        self.load_and_validate_density_for_session(req, &session)
    }

    /// Session-bound variant of [`Self::load_and_validate_density`] that refuses to populate
    /// `density_cache` if the project session changed while the map was loading.
    pub fn load_and_validate_density_for_session(
        &self,
        req: &DensityLoadRequest,
        session: &ProjectSessionToken,
    ) -> Result<DensityValidationReport, CoreError> {
        density::load_and_validate_density_for_session(self, req, session)
    }

    /// Atomically caches a validated density map set iff `session` still matches the active project.
    pub(crate) fn store_density_cache_for_session(
        &self,
        session: &ProjectSessionToken,
        set: density::CachedDensitySet,
    ) -> Result<(), CoreError> {
        let guard = self.project_session.read().map_err(|_| {
            CoreError::InvalidProjectArchive("project session lock poisoned".to_string())
        })?;
        if guard.epoch != session.epoch {
            return Err(CoreError::StaleProjectSession {
                expected_epoch: session.epoch,
                current_epoch: guard.epoch,
                operation: "store_density_cache".to_string(),
            });
        }
        if let Ok(mut cache) = self.density_cache.write() {
            cache.insert(set);
        }
        Ok(())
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

    #[cfg(test)]
    pub(crate) fn store_docking_run(&self, spec: DockingJobSpec, result: DockingJobResult) -> DockingJobResult {
        let session = self.capture_project_session();
        self.store_docking_run_for_session(&session, spec, result)
            .expect("current project session token must commit")
    }

    /// Persists a batch of reconciled `(spec, result, has_real_3d)` docking runs atomically
    /// bound to `session`. Each entry is validated under `project_session.read()` before write.
    /// The optional `before_each_store` hook supports deterministic barrier testing without sleeps.
    pub fn commit_docking_runs_for_session(
        &self,
        session: &ProjectSessionToken,
        entries: Vec<(DockingJobSpec, DockingJobResult, bool)>,
        mut before_each_store: Option<&mut dyn FnMut(usize)>,
    ) -> Result<Vec<Option<u32>>, CoreError> {
        self.ensure_project_session_current(session, "commit_docking_runs_for_session")?;
        let mut run_ids = Vec::with_capacity(entries.len());
        for (idx, (spec, dock_res, has_real_3d)) in entries.into_iter().enumerate() {
            if let Some(ref mut hook) = before_each_store {
                hook(idx);
            }
            if has_real_3d {
                let stored = self.store_docking_run_for_session(session, spec, dock_res)?;
                run_ids.push(Some(stored.run_id));
            } else {
                self.ensure_project_session_current(session, "commit_docking_runs_for_session")?;
                run_ids.push(None);
            }
        }
        Ok(run_ids)
    }

    /// Atomically validates `session` under `project_session.read()` and persists the docking run,
    /// its cached GridBox, and its RunManifest into the active project's store.
    ///
    /// If another project was loaded or the workspace was reset since `session` was captured,
    /// returns [`CoreError::StaleProjectSession`] without mutating `runs`, `active_boxes`, or
    /// `run_counter`.
    pub(crate) fn store_docking_run_for_session(
        &self,
        session: &ProjectSessionToken,
        mut spec: DockingJobSpec,
        mut result: DockingJobResult,
    ) -> Result<DockingJobResult, CoreError> {
        let session_guard = self.project_session.read().map_err(|_| {
            CoreError::InvalidProjectArchive("project session lock poisoned".to_string())
        })?;
        if session_guard.epoch != session.epoch {
            return Err(CoreError::StaleProjectSession {
                expected_epoch: session.epoch,
                current_epoch: session_guard.epoch,
                operation: "store_docking_run".to_string(),
            });
        }
        let run_id = self.allocate_run_id();
        result.run_id = run_id;
        // KS-03a: Keep spec.search consistent with the actual engines executed by the CLI profile.
        if spec.pipeline == kite_proto::ApexPipeline::Dock
            && spec.profile != kite_proto::KiteProfile::Custom
            && !result.active_engines.is_empty()
        {
            let has = |needle: &str| {
                result
                    .active_engines
                    .iter()
                    .any(|e| e.eq_ignore_ascii_case(needle))
            };
            spec.search = kite_proto::SearchComponentConfig {
                kite3_grid_lbfgs: has("kite3"),
                qvina_mc_bfgs: has("qvina2") || has("qvina"),
                gnina_physics_search: has("gnina"),
                kite_ga_chemplp: has("kite_ga") || has("kite-ga"),
                kite2_diffusion: has("kite2"),
            };
        }
        if let Ok(mut box_guard) = self.active_boxes.write() {
            box_guard.insert(
                result.complex_id.trim().to_ascii_uppercase(),
                result.grid_box.clone(),
            );
        }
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
        drop(session_guard);
        Ok(result)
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
        let session = self.capture_project_session();
        self.run_docking_job_with_progress_for_session(spec, session, on_progress)
    }

    /// Session-bound docking execution with an explicit caller-owned cancellation token
    /// (used by MCP/agent jobs so cancelling one job never disturbs concurrent docking runs).
    pub fn run_docking_job_with_progress_and_cancel<F>(
        &self,
        spec: DockingJobSpec,
        cancel_flag: Arc<AtomicBool>,
        on_progress: F,
    ) -> Result<DockingJobResult, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        let session = self.capture_project_session();
        self.run_docking_job_with_progress_for_session_with_cancel(
            spec,
            session,
            cancel_flag,
            true,
            on_progress,
        )
    }

    /// Session-bound docking execution: binds the run to `session` captured at command acceptance
    /// so a project switch mid-docking cannot pollute the new project's `RunStore` or `active_boxes`.
    pub fn run_docking_job_with_progress_for_session<F>(
        &self,
        spec: DockingJobSpec,
        session: ProjectSessionToken,
        on_progress: F,
    ) -> Result<DockingJobResult, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        self.run_docking_job_with_progress_for_session_with_cancel(
            spec,
            session,
            Arc::new(AtomicBool::new(false)),
            false,
            on_progress,
        )
    }

    fn run_docking_job_with_progress_for_session_with_cancel<F>(
        &self,
        spec: DockingJobSpec,
        session: ProjectSessionToken,
        cancel_flag: Arc<AtomicBool>,
        is_agent: bool,
        mut on_progress: F,
    ) -> Result<DockingJobResult, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        self.ensure_project_session_current(&session, "run_docking_job")?;
        if cancel_flag.load(Ordering::SeqCst) {
            return Err(CoreError::BatchCancelled("single_docking".to_string()));
        }
        let _cancel_guard =
            self.begin_single_dock_cancel_scope_with_flag(Arc::clone(&cancel_flag), is_agent);
        let raw = apex::run_docking_job_with_progress_impl(self, spec.clone(), |ev| {
            if self.is_project_session_current(&session) {
                on_progress(ev);
            }
        });
        match raw {
            Ok(res) => {
                if cancel_flag.load(Ordering::SeqCst) {
                    return Err(CoreError::BatchCancelled("single_docking".to_string()));
                }
                self.store_docking_run_for_session(&session, spec, res)
            }
            Err(err) => {
                if !self.is_project_session_current(&session) {
                    return Err(CoreError::StaleProjectSession {
                        expected_epoch: session.epoch(),
                        current_epoch: self.project_session_epoch(),
                        operation: "run_docking_job".to_string(),
                    });
                }
                if cancel_flag.load(Ordering::SeqCst) {
                    return Err(CoreError::BatchCancelled("single_docking".to_string()));
                }
                Err(err)
            }
        }
    }

    /// Updates a stored docking run result in place after post-hoc Boltz-2 GPU rescoring,
    /// refusing to mutate another project's store if the project session changed.
    pub(crate) fn replace_docking_run_result_for_session(
        &self,
        session: &ProjectSessionToken,
        run_id: u32,
        updated: DockingJobResult,
    ) -> Result<bool, CoreError> {
        let session_guard = self.project_session.read().map_err(|_| {
            CoreError::InvalidProjectArchive("project session lock poisoned".to_string())
        })?;
        if session_guard.epoch != session.epoch {
            return Err(CoreError::StaleProjectSession {
                expected_epoch: session.epoch,
                current_epoch: session_guard.epoch,
                operation: "replace_docking_run_result".to_string(),
            });
        }
        let updated_manifest = self.runs.read().ok().and_then(|g| {
            g.get(&run_id)
                .map(|entry| project::manifest::build_run_manifest(self, run_id, &entry.spec, &updated))
        });
        let mut replaced = false;
        if let Ok(mut guard) = self.runs.write() {
            if let Some(entry) = guard.get_mut(&run_id) {
                entry.result = updated;
                if let Some(m) = updated_manifest {
                    entry.run_manifest = m;
                }
                replaced = true;
            }
        }
        drop(session_guard);
        Ok(replaced)
    }

    /// Stores a completed single-target batch screening report atomically for `session`.
    pub(crate) fn store_batch_report_for_session(
        &self,
        session: &ProjectSessionToken,
        report: BatchDockingReport,
    ) -> Result<(), CoreError> {
        let session_guard = self.project_session.read().map_err(|_| {
            CoreError::InvalidProjectArchive("project session lock poisoned".to_string())
        })?;
        if session_guard.epoch != session.epoch {
            return Err(CoreError::StaleProjectSession {
                expected_epoch: session.epoch,
                current_epoch: session_guard.epoch,
                operation: "store_batch_report".to_string(),
            });
        }
        self.batch_state.store_report(report);
        drop(session_guard);
        Ok(())
    }

    /// Stores a completed multi-protein matrix report atomically for `session`.
    pub(crate) fn store_matrix_report_for_session(
        &self,
        session: &ProjectSessionToken,
        report: MultiProteinBatchReport,
    ) -> Result<(), CoreError> {
        let session_guard = self.project_session.read().map_err(|_| {
            CoreError::InvalidProjectArchive("project session lock poisoned".to_string())
        })?;
        if session_guard.epoch != session.epoch {
            return Err(CoreError::StaleProjectSession {
                expected_epoch: session.epoch,
                current_epoch: session_guard.epoch,
                operation: "store_matrix_report".to_string(),
            });
        }
        self.batch_state.store_matrix_report(report);
        drop(session_guard);
        Ok(())
    }

    /// Session-bound GridBox update: refuses to write if the project session changed.
    pub fn set_cached_grid_box_for_session(
        &self,
        session: &ProjectSessionToken,
        complex_id: &str,
        gbox: &GridBox,
    ) -> Result<(), CoreError> {
        let session_guard = self.project_session.read().map_err(|_| {
            CoreError::InvalidProjectArchive("project session lock poisoned".to_string())
        })?;
        if session_guard.epoch != session.epoch {
            return Err(CoreError::StaleProjectSession {
                expected_epoch: session.epoch,
                current_epoch: session_guard.epoch,
                operation: "set_cached_grid_box".to_string(),
            });
        }
        if let Ok(mut guard) = self.active_boxes.write() {
            guard.insert(complex_id.trim().to_ascii_uppercase(), gbox.clone());
        }
        drop(session_guard);
        Ok(())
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
        let session = self.capture_project_session();
        self.append_provenance_for_session(
            &session,
            actor,
            action,
            params,
            input_sha256,
            output_sha256,
            verification,
        )
        .unwrap_or_else(|_| ProvenanceEntry {
            seq: 0,
            timestamp_ms: current_epoch_ms(),
            actor,
            action: String::new(),
            params: serde_json::Value::Null,
            input_sha256: None,
            output_sha256: None,
            verification: None,
        })
    }

    /// Session-bound provenance append: refuses to write into another project's ledger.
    #[allow(clippy::too_many_arguments)]
    pub fn append_provenance_for_session(
        &self,
        session: &ProjectSessionToken,
        actor: ProvenanceActor,
        action: impl Into<String>,
        params: serde_json::Value,
        input_sha256: Option<String>,
        output_sha256: Option<String>,
        verification: Option<serde_json::Value>,
    ) -> Result<ProvenanceEntry, CoreError> {
        let session_guard = self.project_session.read().map_err(|_| {
            CoreError::InvalidProjectArchive("project session lock poisoned".to_string())
        })?;
        if session_guard.epoch != session.epoch {
            return Err(CoreError::StaleProjectSession {
                expected_epoch: session.epoch,
                current_epoch: session_guard.epoch,
                operation: "append_provenance".to_string(),
            });
        }
        let entry = self.append_provenance_unlocked(
            actor,
            action,
            params,
            input_sha256,
            output_sha256,
            verification,
        );
        drop(session_guard);
        Ok(entry)
    }

    /// Internal provenance append used when caller ALREADY holds `project_session` read or write guard.
    pub(crate) fn append_provenance_unlocked(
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
        let session = self.capture_project_session();
        self.run_apex_rescore_with_progress_for_session(req, session, None, |_| {})
    }

    /// Executes universal fixed-pose Boltz-2 GPU Affinity rescoring with external cancellation support.
    pub fn run_apex_rescore_cancellable(
        &self,
        req: kite_proto::ApexRescoreRequest,
        cancel_flag: Option<&std::sync::atomic::AtomicBool>,
    ) -> Result<kite_proto::ApexRescoreReport, CoreError> {
        let session = self.capture_project_session();
        self.run_apex_rescore_with_progress_for_session(req, session, cancel_flag, |_| {})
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
        let session = self.capture_project_session();
        self.run_apex_rescore_with_progress_for_session(req, session, None, on_progress)
    }

    /// Session-bound Boltz-2 GPU Affinity rescoring captured at command acceptance.
    pub fn run_apex_rescore_with_progress_for_session<F>(
        &self,
        req: kite_proto::ApexRescoreRequest,
        session: ProjectSessionToken,
        cancel_flag: Option<&std::sync::atomic::AtomicBool>,
        on_progress: F,
    ) -> Result<kite_proto::ApexRescoreReport, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        apex::commands::rescore::run_apex_rescore_with_progress_for_session(
            self,
            req,
            session,
            cancel_flag,
            on_progress,
        )
    }

    /// Runs warm single-GPU universal multi-format fixed-pose rescoring (`score-batch` / `rescore`).
    pub fn run_universal_score_batch(
        &self,
        req: kite_proto::UniversalScoreBatchRequest,
    ) -> Result<kite_proto::UniversalScoreBatchReport, CoreError> {
        let session = self.capture_project_session();
        self.run_universal_score_batch_with_progress_for_session(req, session, |_| {})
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
        let session = self.capture_project_session();
        self.run_universal_score_batch_with_progress_for_session(req, session, on_progress)
    }

    /// Session-bound warm single-GPU `score-batch` bound at job acceptance (`KS-18`).
    pub fn run_universal_score_batch_with_progress_for_session<F>(
        &self,
        req: kite_proto::UniversalScoreBatchRequest,
        session: ProjectSessionToken,
        on_progress: F,
    ) -> Result<kite_proto::UniversalScoreBatchReport, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        apex::commands::score_batch::run_universal_score_batch_with_progress_for_session(
            self,
            req,
            session,
            on_progress,
        )
    }

    /// Executes an external docking CLI (`vina`, `qvina2`, `smina`, `gnina`, `kite`, template)
    /// followed immediately by Boltz-2 GPU Affinity rescoring (`kite-affinity run-docker`).
    pub fn run_external_docker_affinity(
        &self,
        req: kite_proto::RunExternalDockerAffinityRequest,
    ) -> Result<kite_proto::RunExternalDockerAffinityReport, CoreError> {
        let session = self.capture_project_session();
        self.run_external_docker_affinity_with_progress_for_session(req, session, |_| {})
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
        let session = self.capture_project_session();
        self.run_external_docker_affinity_with_progress_for_session(req, session, on_progress)
    }

    /// Session-bound `run-docker` + Boltz-2 GPU Affinity rescoring.
    pub fn run_external_docker_affinity_with_progress_for_session<F>(
        &self,
        req: kite_proto::RunExternalDockerAffinityRequest,
        session: ProjectSessionToken,
        on_progress: F,
    ) -> Result<kite_proto::RunExternalDockerAffinityReport, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        apex::commands::docker_bridge::run_external_docker_affinity_with_progress_for_session(
            self,
            req,
            session,
            on_progress,
        )
    }

    /// Runs standalone `kite2` RePaint AtomDiffusion pose generation (`kite-apex-plus-aff apex-support`).
    pub fn run_apex_support(
        &self,
        req: kite_proto::ApexSupportRequest,
    ) -> Result<kite_proto::ApexSupportReport, CoreError> {
        let session = self.capture_project_session();
        self.run_apex_support_with_progress_for_session(req, session, |_| {})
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
        let session = self.capture_project_session();
        self.run_apex_support_with_progress_for_session(req, session, on_progress)
    }

    /// Session-bound standalone `kite2` RePaint AtomDiffusion pose generation.
    pub fn run_apex_support_with_progress_for_session<F>(
        &self,
        req: kite_proto::ApexSupportRequest,
        session: ProjectSessionToken,
        on_progress: F,
    ) -> Result<kite_proto::ApexSupportReport, CoreError>
    where
        F: FnMut(DockingProgressEvent),
    {
        apex::commands::apex_support::run_apex_support_with_progress_for_session(
            self,
            req,
            session,
            on_progress,
        )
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
        self.register_receptor_with_preferred_ligand(req, None)
    }

    /// Parses and registers a receptor while optionally designating a specific residue name as the
    /// primary bound ligand (for example, evaluating a cofactor-as-ligand crystal structure).
    pub fn register_receptor_with_preferred_ligand(
        &self,
        req: UploadReceptorRequest,
        preferred_ligand_res: Option<&str>,
    ) -> Result<UploadedReceptorResponse, CoreError> {
        let display_filename = safe_display_filename(&req.filename, "structure file");
        let format = formats::detect_receptor_format(&req.filename, &req.content, req.format)?;
        let stem = Path::new(&display_filename)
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
                id: display_filename.clone(),
                reason: "session registry lock poisoned".to_string(),
            })?;
            reg.allocate_unique_receptor_id(&desired, &reserved_fixtures)
        };

        let fnv1a_hex = formats::fnv1a_hex_bytes(req.content.as_bytes());
        let (complex, aux) = formats::parse_receptor_text_with_preferred(
            &allocated_id,
            &req.content,
            format,
            fnv1a_hex,
            preferred_ligand_res,
        )
            .map_err(|err| match err {
                CoreError::Parse { reason, .. } => CoreError::Parse {
                    id: display_filename.clone(),
                    reason,
                },
                other => other,
            })?;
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
            owner_session_id: None,
        });

        Ok(UploadedReceptorResponse {
            summary,
            format,
            is_user_uploaded: true,
            prep_report,
        })
    }

    /// Returns the stored raw PDB/mmCIF text for a registered receptor (used by WASM/browser Mol* loading).
    pub fn get_raw_receptor_text(&self, id: &str) -> Option<String> {
        let reg = self.registry.read().ok()?;
        reg.get_receptor(id).map(|r| r.raw_text.clone())
    }

    /// Parses and appends one or more ligands (`.sdf`/`.mol2`) to the session screening library.
    pub fn register_ligands(
        &self,
        req: UploadLigandsRequest,
    ) -> Result<UploadLigandsResponse, CoreError> {
        let format = formats::detect_ligand_format(&req.filename, &req.content, req.format)?;
        let source_file = safe_display_filename(&req.filename, "ligand file");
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

    /// Computes the cryptographic SHA-256 digest of a registered ligand's raw source text
    /// (trimmed for trailing newline consistency), or `None` if the ligand ID is unknown.
    pub fn ligand_content_sha256(&self, ligand_id: &str) -> Option<String> {
        let reg = self.registry.read().ok()?;
        let stored = reg.get_ligand(ligand_id)?;
        let trimmed = stored.parsed.raw_source_text.trim();
        if !trimmed.is_empty() {
            Some(sha256::sha256_hex(trimmed.as_bytes()))
        } else {
            // Fallback deterministic hash over canonical formula + FNV-1a + atom coordinates
            let mut buf = format!("{}|{}|", stored.item.formula, stored.item.fnv1a_hex);
            for a in &stored.parsed.atoms {
                buf.push_str(&format!(
                    "{}:{:.4},{:.4},{:.4};",
                    a.elem, a.x, a.y, a.z
                ));
            }
            Some(sha256::sha256_hex(buf.as_bytes()))
        }
    }

    /// Generates an offline pure-Rust 3D conformer directly from a SMILES string
    /// (Distance Geometry + L-BFGS + Pose Trust), optionally registering it in the session library.
    pub fn generate_3d_conformer(
        &self,
        req: &GenerateConformerRequest,
    ) -> Result<GenerateConformerResponse, CoreError> {
        let mut resp = conformer3d::generate_3d_conformer(req)?;
        if req.add_to_library {
            resp.added_ligand_id =
                script::add_generated_conformer_to_library(self, &resp.name, &resp.sdf);
        }
        Ok(resp)
    }

    /// Executes a `KITE Script` selection/command program deterministically against the active complex.
    pub fn run_kite_script(&self, req: &KiteScriptRequest) -> KiteScriptReport {
        script::execute_kite_script(self, req)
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
        let session = self.capture_project_session();
        self.run_batch_docking_for_session(spec, &session, on_progress)
    }

    /// Session-bound batch screening queue bound at command acceptance.
    pub fn run_batch_docking_for_session<F>(
        &self,
        spec: BatchDockingSpec,
        session: &ProjectSessionToken,
        on_progress: F,
    ) -> Result<BatchDockingReport, CoreError>
    where
        F: FnMut(BatchProgressEvent) + Send,
    {
        apex::batch::run_batch_docking_for_session_impl(self, spec, session, on_progress)
    }

    /// Inspects an existing crash-safe `campaign_checkpoint.json` directory without mutating it.
    pub fn inspect_campaign_checkpoint(
        &self,
        checkpoint_dir: &str,
    ) -> Result<Option<kite_proto::CampaignCheckpointSummary>, CoreError> {
        apex::checkpoint::inspect_checkpoint_dir(checkpoint_dir)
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
        let session = self.capture_project_session();
        self.run_batch_rescore_top_for_session(req, &session, on_progress)
    }

    /// Session-bound Stage B batch Top-N rescoring.
    pub fn run_batch_rescore_top_for_session<F>(
        &self,
        req: kite_proto::BatchRescoreTopRequest,
        session: &ProjectSessionToken,
        on_progress: F,
    ) -> Result<BatchDockingReport, CoreError>
    where
        F: FnMut(BatchProgressEvent) + Send,
    {
        apex::batch::run_batch_rescore_top_for_session_impl(self, req, session, on_progress)
    }

    /// Registers a per-run single-docking cancellation flag with RAII cleanup bound to the current thread.
    #[cfg(test)]
    pub(crate) fn begin_single_dock_cancel_scope(&self) -> (Arc<AtomicBool>, SingleDockCancelGuard) {
        let flag = Arc::new(AtomicBool::new(false));
        let scope = self.begin_single_dock_cancel_scope_with_flag(Arc::clone(&flag), false);
        (flag, scope)
    }

    pub(crate) fn begin_single_dock_cancel_scope_with_flag(
        &self,
        flag: Arc<AtomicBool>,
        is_agent: bool,
    ) -> SingleDockCancelGuard {
        if let Ok(mut guard) = self.active_dock_cancels.write() {
            guard.push((Arc::clone(&flag), is_agent));
        }
        let prev_tls = CURRENT_SINGLE_DOCK_CANCEL.with(|cell| cell.borrow_mut().replace(Arc::clone(&flag)));
        SingleDockCancelGuard {
            list: Arc::clone(&self.active_dock_cancels),
            flag,
            prev_tls,
        }
    }

    /// Returns the cancellation flag bound strictly to the currently executing docking thread, if any.
    pub(crate) fn current_single_dock_cancel_flag(&self) -> Option<Arc<AtomicBool>> {
        CURRENT_SINGLE_DOCK_CANCEL.with(|cell| cell.borrow().clone())
    }

    /// Signals cancellation for actively running UI-owned single-ligand native docking subprocesses
    /// without disturbing concurrent MCP/agent-owned docking jobs.
    pub fn cancel_docking_job(&self) -> bool {
        let Ok(guard) = self.active_dock_cancels.read() else {
            return false;
        };
        let mut any = false;
        for (flag, is_agent) in guard.iter() {
            if !*is_agent {
                flag.store(true, Ordering::SeqCst);
                any = true;
            }
        }
        any
    }

    /// Signals cancellation for ALL active single-ligand docking jobs (UI and agent-owned),
    /// used strictly during full workspace reset.
    pub(crate) fn cancel_all_docking_jobs(&self) -> bool {
        let Ok(guard) = self.active_dock_cancels.read() else {
            return false;
        };
        if guard.is_empty() {
            return false;
        }
        for (flag, _) in guard.iter() {
            flag.store(true, Ordering::SeqCst);
        }
        true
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

    /// Exports a stored single docking / rescored run's poses & Boltz-2 affinity metrics
    /// as `(filename, mime_type, raw_bytes)`.
    pub fn export_run_affinity_results(
        &self,
        run_id: u32,
        format: BatchExportFormat,
    ) -> Result<(String, String, Vec<u8>), CoreError> {
        let run = self
            .get_docking_run(run_id)
            .ok_or_else(|| CoreError::InvalidDockingConfig {
                field: "run_id".to_string(),
                reason: format!("docking run #{run_id} not found"),
            })?;
        export::export_run_affinity_report(&run, format)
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
        let session = self.capture_project_session();
        self.run_multi_protein_batch_docking_for_session(spec, &session, on_progress)
    }

    /// Session-bound multi-protein selectivity matrix docking bound at command acceptance.
    pub fn run_multi_protein_batch_docking_for_session<F>(
        &self,
        spec: MultiProteinBatchSpec,
        session: &ProjectSessionToken,
        on_progress: F,
    ) -> Result<MultiProteinBatchReport, CoreError>
    where
        F: FnMut(MultiProteinBatchProgressEvent) + Send,
    {
        apex::batch::run_multi_protein_batch_docking_for_session_impl(
            self,
            spec,
            session,
            on_progress,
        )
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

    pub fn get_complex_sequence_with_mode(
        &self,
        id: &str,
        ligand_id: Option<&str>,
        centered_ligand_coords: Option<&[f32]>,
        target_mode: Option<LigandTargetMode>,
    ) -> Result<ComplexSequenceReport, CoreError> {
        analysis::extract_complex_sequence_with_mode(
            self,
            id,
            ligand_id,
            centered_ligand_coords,
            target_mode,
        )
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

    pub fn generate_interaction_diagram_2d_with_mode(
        &self,
        id: &str,
        ligand_id: Option<&str>,
        centered_ligand_coords: Option<&[f32]>,
        target_mode: Option<LigandTargetMode>,
    ) -> Result<InteractionDiagram2dReport, CoreError> {
        diagram2d::generate_interaction_diagram_2d_with_mode(
            self,
            id,
            ligand_id,
            centered_ligand_coords,
            target_mode,
        )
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
        self.upload_md_session_with_bytes(req, traj_bytes)
    }

    /// Opens an in-memory MD session from uploaded topology text + optional raw binary trajectory bytes.
    pub fn upload_md_session_with_bytes(
        &self,
        req: MdUploadRequest,
        traj_bytes: Option<Vec<u8>>,
    ) -> Result<MdSessionSummary, CoreError> {
        if req.topology_content.trim().is_empty() {
            return Err(CoreError::InvalidMdInput(
                "uploaded MD topology content is empty".to_string(),
            ));
        }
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

    /// Closes and releases an active MD session along with any transient preview structures owned by it (`KS-33`/`KS-25`).
    pub fn close_md_session(&self, session_id: &str) -> Result<bool, CoreError> {
        let key = session_id.trim();
        let removed = {
            let mut guard = self
                .md_sessions
                .write()
                .map_err(|_| CoreError::InvalidMdInput("MD session map lock poisoned".into()))?;
            guard.remove(key).is_some()
        };
        if let Ok(mut reg) = self.registry.write() {
            reg.remove_transient_receptors_for_session(key);
        }
        Ok(removed)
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
        self.read_md_frame_smoothed_for_ref(
            session_id,
            frame_index,
            align_mode,
            smooth_window,
            None,
            request_id,
        )
    }

    /// Reads one MD frame aligned to an optional explicit `reference_frame` (or session active ref) with ligand RMSD metadata (`KS-27`/`KS-28`).
    pub fn read_md_frame_smoothed_for_ref(
        &self,
        session_id: &str,
        frame_index: usize,
        align_mode: MdAlignMode,
        smooth_window: usize,
        reference_frame: Option<usize>,
        request_id: u64,
    ) -> Result<Vec<u8>, CoreError> {
        let session = self.get_md_session(session_id)?;
        session
            .read_frame_packet_smoothed_for_ref(
                frame_index,
                align_mode,
                smooth_window,
                reference_frame,
                request_id,
            )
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
        let t0 = kite_proto::SafeInstant::now();
        let session = self.get_md_session(&req.session_id)?;
        let mut base = session
            .compute_binding_energy_builtin(&req)
            .map_err(map_md_error)?;

        if req.engine == MdBindingScoreEngine::KiteApex {
            let mut scored_points = Vec::with_capacity(base.points.len());
            for mut pt in base.points {
                let snap = self.snapshot_md_frame_to_complex_with_options(
                    &req.session_id,
                    pt.frame_index,
                    req.align_mode,
                    true,
                )?;
                let score_res = self.run_apex_score(ApexScoreRequest {
                    complex_id: snap.id.clone(),
                    mode: ApexScoreMode::ScoreReference,
                    ..Default::default()
                });
                if let Ok(mut reg) = self.registry.write() {
                    reg.remove_transient_receptor(&snap.id);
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

    /// Exports a verified cached MD analysis table as `(filename, mime, bytes)`.
    ///
    /// **KS-39 policy:** Export NEVER silently runs a new default analysis or mutates the active
    /// reference frame when no cached report exists (e.g. before analysis or after a failed/rejected
    /// analysis). Callers must run a valid analysis first.
    pub fn export_md_csv(
        &self,
        session_id: &str,
        kind: MdExportKind,
    ) -> Result<(String, String, Vec<u8>), CoreError> {
        self.export_md_csv_checked(session_id, kind, None)
    }

    /// Exports a verified cached MD analysis table, optionally asserting `expected_report_revision`
    /// so UI/client exports cannot silently write a different report produced concurrently (`KS-39`).
    pub fn export_md_csv_checked(
        &self,
        session_id: &str,
        kind: MdExportKind,
        expected_report_revision: Option<u64>,
    ) -> Result<(String, String, Vec<u8>), CoreError> {
        let session = self.get_md_session(session_id)?;
        let report = session.last_report().ok_or_else(|| {
            CoreError::InvalidMdInput(format!(
                "no valid cached MD analysis report available for session '{session_id}' (run Trajectory Analytics before exporting; previous report may not exist or was invalidated by a failed/rejected analysis)"
            ))
        })?;
        if let Some(expected_rev) = expected_report_revision {
            if report.report_revision != Some(expected_rev) {
                return Err(CoreError::InvalidMdInput(format!(
                    "MD analysis report changed (expected revision {expected_rev}, active cached revision {:?}); refresh or re-run Trajectory Analytics before exporting",
                    report.report_revision
                )));
            }
        }
        if kind == MdExportKind::ClusterMedoidsPdb {
            return session
                .export_cluster_medoids_pdb_for_report(&report, None, 5)
                .map_err(map_md_error);
        }
        Ok(export_md_csv(&report, kind))
    }

    /// Snapshots an MD frame as a canonical permanent receptor complex registered in the main KITE session.
    pub fn snapshot_md_frame_to_complex(
        &self,
        session_id: &str,
        frame_index: usize,
        align_mode: MdAlignMode,
    ) -> Result<ComplexSummary, CoreError> {
        self.snapshot_md_frame_to_complex_with_options(session_id, frame_index, align_mode, false)
    }

    /// Snapshots an MD frame either as a transient preview structure (`ephemeral = true`, isolated from docking targets & `.kiteproj` archives)
    /// or as a permanent user-promoted receptor target (`ephemeral = false`) (`KS-33`).
    pub fn snapshot_md_frame_to_complex_with_options(
        &self,
        session_id: &str,
        frame_index: usize,
        align_mode: MdAlignMode,
        ephemeral: bool,
    ) -> Result<ComplexSummary, CoreError> {
        let session = self.get_md_session(session_id)?;
        let pdb_text = session
            .snapshot_pdb(frame_index, align_mode)
            .map_err(map_md_error)?;
        let raw_id = format!("{}_f{}", session.session_id, frame_index);
        if !ephemeral {
            let uploaded = self.register_receptor(UploadReceptorRequest {
                filename: format!("{raw_id}.pdb"),
                content: pdb_text,
                id: Some(raw_id),
                format: Some(ReceptorFormat::Pdb),
            })?;
            return Ok(uploaded.summary);
        }

        let preview_id = formats::sanitize_identifier(&raw_id, "MD_PREVIEW", 48).to_ascii_uppercase();
        validate_complex_id(&preview_id)?;
        let fnv1a_hex = formats::fnv1a_hex_bytes(pdb_text.as_bytes());
        let (mut complex, aux) =
            formats::parse_receptor_text(&preview_id, &pdb_text, ReceptorFormat::Pdb, fnv1a_hex)?;
        complex.summary.is_ephemeral = true;
        complex.summary.title = format!(
            "{} · Frame {} (MD Preview)",
            session.topology.title,
            frame_index + 1
        );
        let summary = complex.summary.clone();
        let mut reg = self.registry.write().map_err(|_| CoreError::Parse {
            id: preview_id.clone(),
            reason: "session registry lock poisoned".to_string(),
        })?;
        // Replace any previous transient preview belonging to this same MD session (prevents KS-25/KS-33 accumulation).
        reg.remove_transient_receptors_for_session(&session.session_id);
        reg.insert_transient_receptor(registry::StoredReceptor {
            summary: summary.clone(),
            complex,
            aux,
            format: ReceptorFormat::Pdb,
            raw_text: pdb_text,
            is_user_uploaded: false,
            owner_session_id: Some(session.session_id.clone()),
        });
        Ok(summary)
    }

    fn resolve_pdb_path(&self, id: &str) -> Result<PathBuf, CoreError> {
        if Self::is_retired_builtin_fixture(id) {
            return Err(CoreError::ComplexNotFound {
                id: id.to_string(),
                dir: self.fixtures_dir.display().to_string(),
            });
        }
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
pub(crate) type LigandInstanceKey = (u16, String, i32, char, String);

pub(crate) fn primary_ligand_instance_of(complex: &ParsedComplex) -> Option<LigandInstanceKey> {
    complex.ligand_atoms.first().map(|a| {
        (
            a.id.model,
            a.id.chain.clone(),
            a.id.res_seq,
            a.id.ins_code,
            a.id.res_name.to_ascii_uppercase(),
        )
    })
}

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

    let pref_upper = preferred_res
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| !s.is_empty());

    let mut groups: BTreeMap<LigandInstanceKey, Vec<[f64; 3]>> = BTreeMap::new();
    for &(model, chain, res_seq, ins_code, res_name, elem, x, y, z) in candidates {
        if model != primary_model || elem == "H" || elem == "D" {
            continue;
        }
        let res_upper = res_name.trim().to_ascii_uppercase();
        if let Some(ref pref) = pref_upper {
            if &res_upper != pref {
                continue;
            }
            if is_solvent_or_buffer_res(&res_upper)
                || metal_residue_alias(&res_upper).is_some()
                || canonical_metal_element(elem).is_some()
                || unsupported_metal_residue_alias(&res_upper).is_some()
            {
                continue;
            }
        } else if is_solvent_or_buffer_res(&res_upper)
            || detect_cofactor_symbol(&res_upper, elem).is_some()
            || unsupported_metal_residue_alias(&res_upper).is_some()
        {
            continue;
        }
        groups
            .entry((model, chain.to_string(), res_seq, ins_code, res_name.to_string()))
            .or_default()
            .push([x, y, z]);
    }
    if groups.is_empty() && pref_upper.is_some() {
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
    parse_pdb_text_with_preferred(id, pdb_text, fnv1a_hex, None)
}

/// Parses PDB text into a [`ParsedComplex`] with an optional caller-designated primary ligand residue name.
pub fn parse_pdb_text_with_preferred(
    id: &str,
    pdb_text: &str,
    fnv1a_hex: String,
    preferred_ligand_res: Option<&str>,
) -> Result<ParsedComplex, CoreError> {
    let canonical_id = id.to_ascii_uppercase();
    let known = known_complex_metadata(&canonical_id);

    let mut current_model: u16 = 1;
    let mut title_parts: Vec<String> = Vec::new();
    let mut helices: Vec<SecondaryStructureSpan> = Vec::new();
    let mut sheets: Vec<SecondaryStructureSpan> = Vec::new();
    let mut protein_atoms: Vec<ParsedAtom> = Vec::new();
    let mut het_atoms: Vec<(ParsedAtom, String)> = Vec::new();
    let mut chain_set: BTreeSet<String> = BTreeSet::new();
    let (pdb_altloc_winners, _) = crate::receptor_prep::resolve_pdb_altloc_winners(pdb_text);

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
                if alt_loc != ' ' {
                    let ch_raw = slice_ascii(bytes, 21, 22).trim();
                    let ch = if ch_raw.is_empty() { "A" } else { ch_raw };
                    let rs = slice_ascii(bytes, 22, 26).trim().parse::<i32>().unwrap_or(0);
                    let ic = byte_char_or_space(bytes, 26);
                    let winner = pdb_altloc_winners
                        .get(&(current_model, ch.to_string(), rs, ic))
                        .copied()
                        .unwrap_or('A');
                    if alt_loc != winner {
                        continue;
                    }
                }

                let atom_name = slice_ascii(bytes, 12, 16).trim();
                let raw_elem_col = slice_ascii(bytes, 76, 78).trim().to_ascii_uppercase();
                let elem = infer_element(&raw_elem_col, atom_name);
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
                if !x.is_finite() || !y.is_finite() || !z.is_finite() {
                    return Err(CoreError::Parse {
                        id: canonical_id.clone(),
                        reason: format!("non-finite coordinates in line: {line}"),
                    });
                }

                let b_factor = slice_ascii(bytes, 60, 66)
                    .trim()
                    .parse::<f32>()
                    .ok()
                    .filter(|v| v.is_finite());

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
                    b_factor,
                };

                if is_hetatm {
                    het_atoms.push((parsed, raw_elem_col));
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
        .map(|(a, raw_elem)| {
            // KS-60: Use unified canonical metal resolution so element-blank FE2/CU1 ions are
            // recognized as metals (never misclassified as primary organic ligands or F/C atoms).
            let effective_elem = match resolve_het_metal_element(&a.id.res_name, &a.id.atom_name, raw_elem) {
                HetMetalResolution::Metal(sym) => sym,
                _ => a.elem.as_str(),
            };
            (
                a.id.model,
                a.id.chain.as_str(),
                a.id.res_seq,
                a.id.ins_code,
                a.id.res_name.as_str(),
                effective_elem,
                f64::from(a.x),
                f64::from(a.y),
                f64::from(a.z),
            )
        })
        .collect();

    let effective_pref = preferred_ligand_res
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| known.map(|(lig, _)| lig));
    let primary_instance = pick_primary_ligand_instance(
        &protein_coords,
        &het_candidates,
        effective_pref,
    );
    let ligand_res = primary_instance
        .as_ref()
        .map(|k| k.4.clone())
        .or_else(|| known.map(|(lig, _)| lig.to_string()))
        .unwrap_or_default();

    let mut ligand_atoms: Vec<ParsedAtom> = Vec::new();
    let mut metal_atoms: Vec<ParsedAtom> = Vec::new();
    for (mut a, raw_elem_col) in het_atoms {
        let is_primary_ligand = primary_instance.as_ref().is_some_and(|pk| {
            a.id.model == pk.0
                && a.id.chain == pk.1
                && a.id.res_seq == pk.2
                && a.id.ins_code == pk.3
                && a.id.res_name == pk.4
        });
        if is_primary_ligand {
            ligand_atoms.push(a);
            continue;
        }
        // KS-57 / KS-60: Preserve catalytic/structural metal ions (ZN/MG/FE/CU/CA/MN including
        // PDB aliases FE2/CU1 and heme FE) using ONE unified Rust resolver across prep, PDB, mmCIF,
        // and 3D topology. Explicit conflicting elements (e.g. FE2 with explicit 'C') are rejected.
        if let HetMetalResolution::Metal(canonical_sym) =
            resolve_het_metal_element(&a.id.res_name, &a.id.atom_name, &raw_elem_col)
        {
            a.elem = canonical_sym.to_string();
            metal_atoms.push(a);
        }
    }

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
    for atom in &mut metal_atoms {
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
        is_ephemeral: false,
    };

    Ok(ParsedComplex {
        summary,
        centroid,
        protein_atoms,
        ligand_atoms,
        metal_atoms,
        helices,
        sheets,
    })
}

/// Single canonical list of catalytic/structural metal elements supported across receptor prep,
/// PDB/mmCIF parsers, 3D topology, interaction analysis, 2D diagram, HydroSite, and surface models (`C-05`).
#[allow(dead_code)]
pub(crate) const SUPPORTED_METAL_ELEMENTS: &[&str] =
    &["ZN", "MG", "FE", "CU", "CA", "MN", "CO", "NI", "CD"];

pub(crate) fn canonical_metal_element(elem: &str) -> Option<&'static str> {
    match elem.trim().to_ascii_uppercase().as_str() {
        "ZN" => Some("ZN"),
        "MG" => Some("MG"),
        "FE" => Some("FE"),
        "CU" => Some("CU"),
        "CA" => Some("CA"),
        "MN" => Some("MN"),
        "CO" => Some("CO"),
        "NI" => Some("NI"),
        "CD" => Some("CD"),
        _ => None,
    }
}

/// Maps standard wwPDB monatomic metal ion residue names (including oxidation-state aliases like
/// `FE2`, `CU1`, `3CO`, `3NI`) to their canonical element symbol (`KS-60`, `C-05`).
pub(crate) fn metal_residue_alias(res_name: &str) -> Option<&'static str> {
    match res_name.trim().to_ascii_uppercase().as_str() {
        "ZN" | "ZN2" => Some("ZN"),
        "MG" => Some("MG"),
        "FE" | "FE2" => Some("FE"),
        "CU" | "CU1" => Some("CU"),
        "CA" => Some("CA"),
        "MN" | "MN3" => Some("MN"),
        "CO" | "3CO" => Some("CO"),
        "NI" | "3NI" => Some("NI"),
        "CD" => Some("CD"),
        _ => None,
    }
}

/// Recognizes non-buffer monatomic metal elements outside [`SUPPORTED_METAL_ELEMENTS`] so KITE can
/// surface a visible preparation warning instead of silently dropping coordination metadata (`C-05`).
pub(crate) fn unsupported_metal_element(elem: &str) -> Option<&'static str> {
    match elem.trim().to_ascii_uppercase().as_str() {
        "PT" => Some("PT"),
        "HG" => Some("HG"),
        "AU" => Some("AU"),
        "AG" => Some("AG"),
        "PB" => Some("PB"),
        "RU" => Some("RU"),
        "OS" => Some("OS"),
        "IR" => Some("IR"),
        "RH" => Some("RH"),
        "PD" => Some("PD"),
        "MO" => Some("MO"),
        "W" => Some("W"),
        "V" => Some("V"),
        "CR" => Some("CR"),
        "BA" => Some("BA"),
        "SR" => Some("SR"),
        "GD" => Some("GD"),
        "EU" => Some("EU"),
        "TB" => Some("TB"),
        "YB" => Some("YB"),
        "LA" => Some("LA"),
        "CE" => Some("CE"),
        "SM" => Some("SM"),
        "U" => Some("U"),
        "TI" => Some("TI"),
        "AL" => Some("AL"),
        "GA" => Some("GA"),
        "IN" => Some("IN"),
        "SN" => Some("SN"),
        "BI" => Some("BI"),
        "SB" => Some("SB"),
        "TL" => Some("TL"),
        "CS" => Some("CS"),
        "RB" => Some("RB"),
        "LI" => Some("LI"),
        _ => None,
    }
}

/// Maps standalone wwPDB residue aliases for unsupported monatomic metal ions (`C-05`).
pub(crate) fn unsupported_metal_residue_alias(res_name: &str) -> Option<&'static str> {
    match res_name.trim().to_ascii_uppercase().as_str() {
        "PT" | "PT4" => Some("PT"),
        "HG" => Some("HG"),
        "AU" | "AU3" => Some("AU"),
        "AG" => Some("AG"),
        "PB" => Some("PB"),
        "RU" => Some("RU"),
        "OS" | "OS4" => Some("OS"),
        "IR" | "IR3" => Some("IR"),
        "RH" | "RH3" => Some("RH"),
        "PD" => Some("PD"),
        "MO" | "4MO" | "6MO" => Some("MO"),
        "W" => Some("W"),
        "V" => Some("V"),
        "CR" => Some("CR"),
        "BA" => Some("BA"),
        "SR" => Some("SR"),
        "GD" | "GD3" => Some("GD"),
        "EU" | "EU3" => Some("EU"),
        "TB" => Some("TB"),
        "YB" | "YB2" => Some("YB"),
        "LA" => Some("LA"),
        "CE" => Some("CE"),
        "SM" => Some("SM"),
        "U1" => Some("U"),
        "TI" => Some("TI"),
        "AL" => Some("AL"),
        "GA" => Some("GA"),
        "IN" => Some("IN"),
        "SN" => Some("SN"),
        "BI" => Some("BI"),
        "SB" => Some("SB"),
        "TL" => Some("TL"),
        "CS" => Some("CS"),
        "RB" => Some("RB"),
        "LI" => Some("LI"),
        _ => None,
    }
}

/// Unified metal-ion resolution outcome shared across receptor prep, PDB, mmCIF, and 3D topology (`KS-60`, `C-05`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum HetMetalResolution {
    Metal(&'static str),
    NotMetal,
    UnsupportedMetal {
        res_name: String,
        atom_name: String,
        element: &'static str,
    },
    Conflict {
        res_name: String,
        atom_name: String,
        explicit_elem: String,
        expected_metal: &'static str,
    },
}

pub(crate) fn format_unsupported_metal_warning(
    element: &str,
    res_name: &str,
    chain: &str,
    res_seq: i32,
) -> String {
    format!(
        "Unsupported metal ion {element} ({res_name} {chain}:{res_seq}) is outside the supported coordination metal set (ZN, MG, FE, CU, CA, MN, CO, NI, CD) — excluded from automatic metal coordination analysis."
    )
}

/// Resolves whether a non-ligand `HETATM` record is a supported catalytic/structural metal ion (`KS-60`, `C-05`).
///
/// Rules:
/// - Distinguishes blank/missing element column from an explicit conflicting element (`FE2` with `C`/`F` -> `Conflict`).
/// - Recognizes standard wwPDB ion residue aliases (`ZN`, `MG`, `FE`, `FE2`, `CU`, `CU1`, `CA`, `MN`, `CO`, `3CO`, `NI`, `3NI`, `CD`)
///   when element is matching OR blank with consistent atom name.
/// - Recognizes central `FE` inside `HEM`/`HEC` without promoting non-Fe heme carbons/nitrogens.
/// - Surfaces `UnsupportedMetal` for non-buffer heavy/transition metal ions (`PT`, `HG`, `AU`, `BA`, `SR`, `GD`, `RU`, etc.)
///   so preparation reports a visible warning instead of silently dropping coordination sites.
/// - Never promotes protein `ATOM` records (caller filters to HETATM), `CL`/`NA`/`K` salt ions, or arbitrary ligand atoms.
pub(crate) fn resolve_het_metal_element(
    res_name: &str,
    atom_name: &str,
    explicit_raw_elem: &str,
) -> HetMetalResolution {
    let res = res_name.trim().to_ascii_uppercase();
    let atom = atom_name.trim().to_ascii_uppercase();
    let raw_e = explicit_raw_elem.trim().to_ascii_uppercase();
    let raw_e_effective = if raw_e == "X" { "" } else { raw_e.as_str() };

    if matches!(res.as_str(), "HEM" | "HEC") {
        if atom == "FE" {
            if raw_e_effective.is_empty() || raw_e_effective == "FE" {
                return HetMetalResolution::Metal("FE");
            }
            return HetMetalResolution::Conflict {
                res_name: res,
                atom_name: atom,
                explicit_elem: raw_e_effective.to_string(),
                expected_metal: "FE",
            };
        }
        return if raw_e_effective == "FE" {
            HetMetalResolution::Metal("FE")
        } else {
            HetMetalResolution::NotMetal
        };
    }

    if let Some(expected) = metal_residue_alias(&res) {
        if !raw_e_effective.is_empty() {
            return if canonical_metal_element(raw_e_effective) == Some(expected) {
                HetMetalResolution::Metal(expected)
            } else {
                HetMetalResolution::Conflict {
                    res_name: res,
                    atom_name: atom,
                    explicit_elem: raw_e_effective.to_string(),
                    expected_metal: expected,
                }
            };
        }
        // Blank element column: require atom name to be consistent with the metal ion or residue alias.
        if atom == expected || atom == res {
            return HetMetalResolution::Metal(expected);
        }
        return HetMetalResolution::Conflict {
            res_name: res,
            atom_name: atom,
            explicit_elem: "<blank>".to_string(),
            expected_metal: expected,
        };
    }

    if let Some(sym) = canonical_metal_element(raw_e_effective) {
        return HetMetalResolution::Metal(sym);
    }

    if let Some(unsup) = unsupported_metal_element(raw_e_effective) {
        return HetMetalResolution::UnsupportedMetal {
            res_name: res,
            atom_name: atom,
            element: unsup,
        };
    }
    if raw_e_effective.is_empty() {
        if let Some(unsup) = unsupported_metal_residue_alias(&res) {
            if atom == unsup || atom == res {
                return HetMetalResolution::UnsupportedMetal {
                    res_name: res,
                    atom_name: atom,
                    element: unsup,
                };
            }
        }
    }

    HetMetalResolution::NotMetal
}

/// Canonical biological organic cofactors (heme/porphyrins, nicotinamides, flavins, pyridoxal,
/// thiamine, biotin, pterins, cobalamins, S-adenosyl/CoA, iron-sulfur clusters) preserved during
/// receptor prep rather than misclassified as a disposable bound drug ligand (`T-6a`).
pub(crate) fn canonical_organic_cofactor(res_name: &str) -> Option<&'static str> {
    match res_name.trim().to_ascii_uppercase().as_str() {
        "HEM" | "HEC" => Some("HEM"),
        "HEA" => Some("HEA"),
        "HEB" => Some("HEB"),
        "HEO" => Some("HEO"),
        "DHE" => Some("DHE"),
        "NAD" => Some("NAD"),
        "NAI" => Some("NAI"),
        "NAJ" => Some("NAJ"),
        "NAP" => Some("NAP"),
        "NDP" => Some("NDP"),
        "FAD" => Some("FAD"),
        "FMN" => Some("FMN"),
        "PLP" => Some("PLP"),
        "PMP" => Some("PMP"),
        "TPP" => Some("TPP"),
        "TDP" => Some("TDP"),
        "BTN" => Some("BTN"),
        "SAM" => Some("SAM"),
        "SAH" => Some("SAH"),
        "COA" => Some("COA"),
        "ACO" => Some("ACO"),
        "BH4" => Some("BH4"),
        "THB" => Some("THB"),
        "THF" => Some("THF"),
        "PQQ" => Some("PQQ"),
        "MGD" => Some("MGD"),
        "FES" => Some("FES"),
        "SF4" => Some("SF4"),
        "F3S" => Some("F3S"),
        "CBL" => Some("CBL"),
        "B12" => Some("B12"),
        _ => None,
    }
}

pub(crate) fn detect_cofactor_symbol_from_het(
    res_name: &str,
    atom_name: &str,
    explicit_raw_elem: &str,
) -> Option<&'static str> {
    let res = res_name.trim().to_ascii_uppercase();
    if let Some(cof) = canonical_organic_cofactor(&res) {
        return Some(cof);
    }
    match resolve_het_metal_element(&res, atom_name, explicit_raw_elem) {
        HetMetalResolution::Metal(sym) => Some(sym),
        _ => None,
    }
}

fn detect_cofactor_symbol<'a>(res_name: &'a str, raw_elem: &'a str) -> Option<&'a str> {
    if let Some(cof) = canonical_organic_cofactor(res_name) {
        return Some(cof);
    }
    metal_residue_alias(res_name).or_else(|| canonical_metal_element(raw_elem))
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
                let elem = match resolve_het_metal_element(&res_name, atom_name, &raw_elem) {
                    HetMetalResolution::Metal(sym) => sym.to_string(),
                    _ => continue,
                };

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
                if !x.is_finite() || !y.is_finite() || !z.is_finite() {
                    continue;
                }

                let b_factor = slice_ascii(bytes, 60, 66)
                    .trim()
                    .parse::<f32>()
                    .ok()
                    .filter(|v| v.is_finite());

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
                    b_factor,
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
                field: "centered_ligand_coords",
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
    fn ks57_4dfr_topology_frame_preserves_calcium_b161_separately_from_mtx() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let frame = core
            .load_complex_frame("4dfr", 57)
            .expect("4DFR frame should encode");
        let (header, payload) = decode_frame(&frame).expect("frame should decode");
        assert_eq!(header.kind, FrameKind::TopologyBytes);
        let parsed: ParsedComplex =
            serde_json::from_slice(payload).expect("topology JSON should decode");
        assert_eq!(parsed.summary.id, "4DFR");
        assert_eq!(parsed.protein_atoms.len(), 1262, "4DFR protein atoms must stay 1262");
        assert_eq!(parsed.ligand_atoms.len(), 33, "4DFR MTX ligand atoms must stay 33");
        // Verify CA B:161 (serial 2576) is present in serialized topology JSON as a metal atom!
        let val: serde_json::Value = serde_json::from_slice(payload).unwrap();
        let metals = val
            .get("metal_atoms")
            .and_then(|v| v.as_array())
            .expect("KS-57: 4DFR topology payload MUST include metal_atoms array");
        assert_eq!(metals.len(), 1, "KS-57: 4DFR must contain exactly 1 metal atom (CA B:161)");
        assert_eq!(metals[0]["serial"], 2576);
        assert_eq!(metals[0]["elem"], "CA");
        assert_eq!(metals[0]["id"]["chain"], "B");
        assert_eq!(metals[0]["id"]["res_seq"], 161);
        assert_eq!(metals[0]["id"]["res_name"], "CA");
        assert_eq!(header.element_count, 1262 + 33 + 1);
        // Verify CL B:160 bulk counter-ion is NOT included in metal_atoms or ligand_atoms
        assert!(
            parsed
                .metal_atoms
                .iter()
                .all(|a| !(a.id.res_name == "CL" && a.id.res_seq == 160)),
            "KS-57: CL B:160 buffer counter-ion must stay excluded from metal_atoms"
        );
        // Verify 2HYY & 3HTB stay unaffected (0 metals)
        for no_metal_id in ["2hyy", "3htb"] {
            let f = core.load_complex_frame(no_metal_id, 58).unwrap();
            let (_, p) = decode_frame(&f).unwrap();
            let c: ParsedComplex = serde_json::from_slice(p).unwrap();
            assert!(c.metal_atoms.is_empty(), "{no_metal_id} should have 0 metal_atoms");
        }
        // Verify mmCIF parser preserves metal_atoms (including alt_loc) and excludes CL counter-ions
        let sample_cif = concat!(
            "data_TEST_METAL\n",
            "loop_\n",
            "_atom_site.group_PDB\n",
            "_atom_site.id\n",
            "_atom_site.type_symbol\n",
            "_atom_site.label_atom_id\n",
            "_atom_site.label_alt_id\n",
            "_atom_site.label_comp_id\n",
            "_atom_site.auth_asym_id\n",
            "_atom_site.auth_seq_id\n",
            "_atom_site.Cartn_x\n",
            "_atom_site.Cartn_y\n",
            "_atom_site.Cartn_z\n",
            "_atom_site.pdbx_PDB_model_num\n",
            "ATOM 1 C CA . ALA A 10 10.0 20.0 30.0 1\n",
            "HETATM 2 N N1 . LIG B 162 18.0 68.0 42.0 1\n",
            "HETATM 3 CL CL . CL B 160 1.0 2.0 3.0 1\n",
            "HETATM 4 CA CA A CA B 161 -0.163 59.862 58.649 1\n"
        );
        let (cif_complex, _) = formats::cif::parse_cif_text(
            "TEST_METAL",
            sample_cif,
            "deadbeef".to_string(),
        )
        .expect("mmCIF with CA metal should parse");
        assert_eq!(cif_complex.metal_atoms.len(), 1);
        assert_eq!(cif_complex.metal_atoms[0].id.chain, "B");
        assert_eq!(cif_complex.metal_atoms[0].id.res_seq, 161);
        assert_eq!(cif_complex.metal_atoms[0].id.alt_loc, 'A');
        assert_eq!(cif_complex.metal_atoms[0].elem, "CA");
        assert!((cif_complex.metal_atoms[0].x - (-18.163)).abs() < 1e-3);

        // Backwards compatibility: legacy JSON without `metal_atoms` field deserializes cleanly
        let mut legacy_val: serde_json::Value = serde_json::to_value(&parsed).unwrap();
        legacy_val.as_object_mut().unwrap().remove("metal_atoms");
        let legacy_parsed: ParsedComplex =
            serde_json::from_value(legacy_val).expect("legacy ParsedComplex without metal_atoms must deserialize");
        assert!(legacy_parsed.metal_atoms.is_empty());
    }

    #[test]
    fn ks60_element_blank_fe2_and_cu1_preserved_consistently_in_pdb_mmcif_prep_and_topology() {
        let base_pdb = concat!(
            "ATOM      1  N   ALA B  93       1.000   2.000   3.000  1.00 20.00           N  \n",
            "ATOM      2  CA  ALA B  93       2.400   2.000   3.000  1.00 20.00           C  \n",
            "ATOM      3  F   ALA B  93       3.000   2.000   3.000  1.00 20.00              \n",
            "HETATM 2575 CL    CL B 160      28.190  68.250  51.411  1.00 31.90          CL  \n",
            "HETATM 2577  N1  MTX B 162      18.000  68.000  42.000  1.00 20.00           N  \n",
            "HETATM 2578  F1  MTX B 162      19.000  68.000  42.000  1.00 20.00              \n",
            "HETATM 2579  C1  MTX B 162      20.000  68.000  42.000  1.00 20.00           C  \n",
        );

        let variants: &[(&str, &str, &str, &str)] = &[
            (
                "Fe_blank",
                "HETATM 2576 FE   FE2 B 161      -0.163  59.862  58.649  1.00 25.90            \n",
                "FE",
                "FE2",
            ),
            (
                "FeName_shifted_blank",
                "HETATM 2576  FE  FE2 B 161      -0.163  59.862  58.649  1.00 25.90            \n",
                "FE",
                "FE2",
            ),
            (
                "FeFull_explicit",
                "HETATM 2576 FE   FE2 B 161      -0.163  59.862  58.649  1.00 25.90          FE\n",
                "FE",
                "FE2",
            ),
            (
                "Cu_blank",
                "HETATM 2576 CU   CU1 B 161      -0.163  59.862  58.649  1.00 25.90            \n",
                "CU",
                "CU1",
            ),
            (
                "CuName_shifted_blank",
                "HETATM 2576  CU  CU1 B 161      -0.163  59.862  58.649  1.00 25.90            \n",
                "CU",
                "CU1",
            ),
            (
                "CuFull_explicit",
                "HETATM 2576 CU   CU1 B 161      -0.163  59.862  58.649  1.00 25.90          CU\n",
                "CU",
                "CU1",
            ),
        ];

        for (label, ion_line, want_elem, want_res) in variants {
            let pdb = format!("{base_pdb}{ion_line}END\n");
            let parsed = parse_pdb_text(label, &pdb, "deadbeef".to_string())
                .unwrap_or_else(|e| panic!("KS-60 {label} must parse: {e}"));
            assert_eq!(parsed.protein_atoms.len(), 3, "KS-60 {label} protein atoms unchanged");
            assert_eq!(parsed.ligand_atoms.len(), 3, "KS-60 {label} ligand atoms unchanged");
            assert_eq!(
                parsed.metal_atoms.len(),
                1,
                "KS-60 {label} MUST preserve exactly 1 metal ion ({want_elem} B:161), got {:?}",
                parsed.metal_atoms
            );
            let m = &parsed.metal_atoms[0];
            assert_eq!(m.elem, *want_elem);
            assert_eq!(m.id.res_name, *want_res);
            assert_eq!(m.id.chain, "B");
            assert_eq!(m.id.res_seq, 161);
            assert_eq!(m.serial, 2576);
            // World coordinate exact match against (-0.163, 59.862, 58.649)
            let wx = f64::from(m.x) + parsed.centroid[0];
            let wy = f64::from(m.y) + parsed.centroid[1];
            let wz = f64::from(m.z) + parsed.centroid[2];
            assert!((wx - (-0.163)).abs() < 1e-3 && (wy - 59.862).abs() < 1e-3 && (wz - 58.649).abs() < 1e-3);

            // Prep report MUST agree with topology (metal_cofactors contains the metal label)
            let prep = inspect_receptor_prep_text(label, &pdb, "deadbeef".to_string()).unwrap();
            assert!(
                prep.metal_cofactors.iter().any(|c| c == &format!("{want_elem} B:161")),
                "KS-60 {label} prep metal_cofactors must contain {want_elem} B:161, got {:?}",
                prep.metal_cofactors
            );
        }

        // Negative: explicit conflicting element on FE2 (e.g. 'C') MUST NOT silently become FE metal
        // AND must emit an explicit diagnostic warning in prep!
        let conflict_pdb = format!(
            "{base_pdb}HETATM 2576 FE   FE2 B 161      -0.163  59.862  58.649  1.00 25.90           C\nEND\n"
        );
        let pc = parse_pdb_text("FE_CONFLICT", &conflict_pdb, "deadbeef".to_string()).unwrap();
        assert!(
            pc.metal_atoms.is_empty(),
            "KS-60 explicit conflicting element 'C' on FE2 must NOT be silently promoted to metal"
        );
        let prep_conflict = inspect_receptor_prep_text("FE_CONFLICT", &conflict_pdb, "deadbeef".to_string()).unwrap();
        assert!(
            prep_conflict.warnings.iter().any(|w| w.contains("Conflicting metal element") && w.contains("FE2")),
            "KS-60 conflicting element must emit prep warning, got {:?}",
            prep_conflict.warnings
        );

        // Negative: blank element on FE2 with non-metal atom name ('O1') MUST NOT become FE metal!
        let bad_atom_pdb = format!(
            "{base_pdb}HETATM 2576  O1  FE2 B 161      -0.163  59.862  58.649  1.00 25.90            \nEND\n"
        );
        let pba = parse_pdb_text("FE_BAD_ATOM", &bad_atom_pdb, "deadbeef".to_string()).unwrap();
        assert!(pba.metal_atoms.is_empty());
        let prep_ba = inspect_receptor_prep_text("FE_BAD_ATOM", &bad_atom_pdb, "deadbeef".to_string()).unwrap();
        assert!(
            prep_ba.warnings.iter().any(|w| w.contains("Ambiguous metal residue") && w.contains("FE2")),
            "KS-60 ambiguous blank-element atom on FE2 must emit prep warning, got {:?}",
            prep_ba.warnings
        );

        // Heme (HEM) negative/positive check: ONLY central FE is metal, NEVER CHA/NA/C1A/O1A!
        let hem_pdb = concat!(
            "ATOM      1  N   ALA B  93       1.000   2.000   3.000  1.00 20.00           N  \n",
            "ATOM      2  CA  ALA B  93       2.400   2.000   3.000  1.00 20.00           C  \n",
            "HETATM 2600 FE   HEM B 200      10.000  20.000  30.000  1.00 20.00            \n",
            "HETATM 2601  CHA HEM B 200      11.000  20.000  30.000  1.00 20.00            \n",
            "HETATM 2602  NA  HEM B 200      10.000  21.000  30.000  1.00 20.00            \n",
            "HETATM 2603  O1A HEM B 200      10.000  20.000  31.000  1.00 20.00            \n",
            "END\n"
        );
        let p_hem = parse_pdb_text("HEM_TEST", hem_pdb, "deadbeef".to_string()).unwrap();
        assert_eq!(p_hem.metal_atoms.len(), 1, "HEM must keep ONLY central FE as metal, not CHA/NA/O1A");
        assert_eq!(p_hem.metal_atoms[0].elem, "FE");
        assert_eq!(p_hem.metal_atoms[0].serial, 2600);

        // mmCIF with missing type_symbol ('.' and '?') on FE2 and CU1 plus conflicting 'C' on FE2 MUST match PDB semantics!
        let cif_blank_elem = concat!(
            "data_KS60_CIF\n",
            "loop_\n",
            "_atom_site.group_PDB\n",
            "_atom_site.id\n",
            "_atom_site.type_symbol\n",
            "_atom_site.label_atom_id\n",
            "_atom_site.label_alt_id\n",
            "_atom_site.label_comp_id\n",
            "_atom_site.auth_asym_id\n",
            "_atom_site.auth_seq_id\n",
            "_atom_site.Cartn_x\n",
            "_atom_site.Cartn_y\n",
            "_atom_site.Cartn_z\n",
            "_atom_site.pdbx_PDB_model_num\n",
            "ATOM 1 C CA . ALA B 93 2.4 2.0 3.0 1\n",
            "HETATM 2 N N1 . MTX B 162 18.0 68.0 42.0 1\n",
            "HETATM 2575 CL CL . CL B 160 28.19 68.25 51.411 1\n",
            "HETATM 2576 . FE . FE2 B 161 -0.163 59.862 58.649 1\n",
            "HETATM 2577 ? CU . CU1 B 163 1.000 60.000 59.000 1\n",
            "HETATM 2578 C FE . FE2 B 164 2.000 61.000 60.000 1\n"
        );
        let (cif_c, cif_aux) = formats::cif::parse_cif_text("KS60_CIF", cif_blank_elem, "deadbeef".to_string()).unwrap();
        assert_eq!(cif_c.metal_atoms.len(), 2, "KS-60 mmCIF missing type_symbol FE2 & CU1 preserved; CL & conflicting C excluded");
        assert_eq!(cif_c.metal_atoms[0].elem, "FE");
        assert_eq!(cif_c.metal_atoms[0].serial, 2576);
        assert_eq!(cif_c.metal_atoms[1].elem, "CU");
        assert_eq!(cif_c.metal_atoms[1].serial, 2577);
        assert!(
            cif_aux.metal_warnings.iter().any(|w| w.contains("Conflicting metal element") && w.contains("164")),
            "KS-60 mmCIF conflicting element warning expected, got {:?}",
            cif_aux.metal_warnings
        );
    }

    #[test]
    fn c05_unified_metal_list_co_ni_cd_and_unsupported_ion_warning() {
        let core = StudioCore::new(workspace_fixtures_dir());
        // Fixture containing CO, NI, CD coordinating a ligand N/O atom <= 2.4 A, plus unsupported PT ion
        let pdb = "\
ATOM      1  N   HIS A  10       0.000   0.000   0.000  1.00 20.00           N\n\
ATOM      2  CA  HIS A  10       1.450   0.000   0.000  1.00 20.00           C\n\
ATOM      3  C   HIS A  10       2.000   1.400   0.000  1.00 20.00           C\n\
ATOM      4  O   HIS A  10       1.200   2.300   0.000  1.00 20.00           O\n\
HETATM   10  N1  LIG A 200       5.000   0.000   0.000  1.00 20.00           N\n\
HETATM   11  O1  LIG A 200       6.400   0.000   0.000  1.00 20.00           O\n\
HETATM   12  C1  LIG A 200       5.700   1.200   0.000  1.00 20.00           C\n\
HETATM   13  C2  LIG A 200       5.700  -1.200   0.000  1.00 20.00           C\n\
HETATM   20 CO    CO A 301       5.000   0.000   2.100  1.00 20.00          CO\n\
HETATM   21 NI    NI A 302       6.400   0.000   2.150  1.00 20.00          NI\n\
HETATM   22 CD    CD A 303       5.000   0.000  -2.250  1.00 20.00          CD\n\
HETATM   23 PT    PT A 304       9.000   0.000   0.000  1.00 20.00          PT\n\
END\n";
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "c05_metals.pdb".to_string(),
            content: pdb.to_string(),
            format: Some(kite_proto::ReceptorFormat::Pdb),
            id: Some("C05_METALS".to_string()),
        })
        .expect("register C05_METALS");

        let complex = core.load_complex("C05_METALS").expect("load C05_METALS");
        assert_eq!(complex.summary.ligand_res, "LIG");
        let metal_elems: Vec<&str> = complex.metal_atoms.iter().map(|a| a.elem.as_str()).collect();
        assert_eq!(metal_elems, vec!["CO", "NI", "CD"], "C-05: CO, NI, CD must be preserved in metal_atoms; PT excluded");

        let prep = core
            .inspect_receptor_prep("C05_METALS")
            .expect("inspect prep C05_METALS");
        assert!(prep.metal_cofactors.iter().any(|m| m.starts_with("CO A:301")), "prep metals: {:?}", prep.metal_cofactors);
        assert!(prep.metal_cofactors.iter().any(|m| m.starts_with("NI A:302")), "prep metals: {:?}", prep.metal_cofactors);
        assert!(prep.metal_cofactors.iter().any(|m| m.starts_with("CD A:303")), "prep metals: {:?}", prep.metal_cofactors);
        assert!(
            prep.warnings.iter().any(|w| w.contains("Unsupported metal ion PT") && w.contains("304")),
            "C-05: unsupported PT ion must emit a visible prep warning, got {:?}",
            prep.warnings
        );

        let inter = core
            .analyze_interactions("C05_METALS", None)
            .expect("analyze interactions C05_METALS");
        let metal_rows: Vec<&str> = inter
            .iter()
            .filter(|r| r.kind == InteractionKind::MetalCoordination)
            .map(|r| r.res_name.as_str())
            .collect();
        assert!(metal_rows.contains(&"CO"), "C-05: expected CO coordination contact, got {:?}", metal_rows);
        assert!(metal_rows.contains(&"NI"), "C-05: expected NI coordination contact, got {:?}", metal_rows);
        assert!(metal_rows.contains(&"CD"), "C-05: expected CD coordination contact, got {:?}", metal_rows);

        // Same CO/NI/CD + unsupported HG check in mmCIF
        let cif = concat!(
            "data_C05_CIF\n",
            "loop_\n",
            "_atom_site.group_PDB\n",
            "_atom_site.id\n",
            "_atom_site.type_symbol\n",
            "_atom_site.label_atom_id\n",
            "_atom_site.label_alt_id\n",
            "_atom_site.label_comp_id\n",
            "_atom_site.auth_asym_id\n",
            "_atom_site.auth_seq_id\n",
            "_atom_site.Cartn_x\n",
            "_atom_site.Cartn_y\n",
            "_atom_site.Cartn_z\n",
            "_atom_site.pdbx_PDB_model_num\n",
            "ATOM 1 C CA . ALA A 1 0.0 0.0 0.0 1\n",
            "HETATM 2 N N1 . LIG A 200 5.0 0.0 0.0 1\n",
            "HETATM 3 CO CO . CO A 301 5.0 0.0 2.1 1\n",
            "HETATM 4 NI NI . NI A 302 5.0 2.1 0.0 1\n",
            "HETATM 5 CD CD . CD A 303 5.0 -2.1 0.0 1\n",
            "HETATM 6 HG HG . HG A 305 9.0 0.0 0.0 1\n"
        );
        let (cif_c, cif_aux) = formats::cif::parse_cif_text("C05_CIF", cif, "c05cafebabe".to_string()).unwrap();
        let cif_elems: Vec<&str> = cif_c.metal_atoms.iter().map(|a| a.elem.as_str()).collect();
        assert_eq!(cif_elems, vec!["CO", "NI", "CD"]);
        assert!(
            cif_aux.metal_warnings.iter().any(|w| w.contains("Unsupported metal ion HG") && w.contains("305")),
            "C-05 mmCIF unsupported HG warning expected, got {:?}",
            cif_aux.metal_warnings
        );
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
        assert!(!prep_2hyy.warnings.is_empty());
        assert!(prep_2hyy.warnings[0].contains("No catalytic metals or biological cofactors detected"));
        assert!(prep_2hyy.warnings[0].contains("Scope note:"));
        assert_eq!(
            prep_2hyy.receptor_audit.as_ref().map(|a| a.empty_ad4_type_count),
            Some(0)
        );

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
        assert_eq!(prep_3htb.stripped_buffer_atoms, 14);
        assert!(
            prep_3htb
                .warnings
                .iter()
                .any(|w| w.contains("buffer") && w.contains("PO4") && w.contains("BME")),
            "3HTB contains PO4 and BME crystallization buffers and must disclose removal instead of claiming clean receptor: {:?}",
            prep_3htb.warnings
        );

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
        custom_spec.search = kite_proto::SearchComponentConfig {
            kite3_grid_lbfgs: false,
            qvina_mc_bfgs: false,
            gnina_physics_search: false,
            kite_ga_chemplp: false,
            kite2_diffusion: false,
        };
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
            b_factor: None,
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

    #[test]
    fn retired_1hsg_builtin_fixture_is_never_listed_or_loaded_even_if_stale_file_exists() {
        let tmp = std::env::temp_dir().join(format!(
            "kite_retired_fixture_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).expect("create temp fixtures dir");
        let src_2hyy = workspace_fixtures_dir().join("2HYY.pdb");
        fs::copy(&src_2hyy, tmp.join("2HYY.pdb")).expect("copy 2HYY");
        fs::copy(&src_2hyy, tmp.join("1HSG.pdb")).expect("seed stale 1HSG");

        let core = StudioCore::new(tmp.clone());
        let ids: Vec<String> = core.list_complexes().into_iter().map(|c| c.id).collect();
        assert_eq!(ids, vec!["2HYY".to_string()]);
        assert!(
            matches!(core.load_complex("1HSG"), Err(CoreError::ComplexNotFound { .. })),
            "stale 1HSG.pdb in fixtures dir must never resolve as a built-in fixture"
        );
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn ks22_corrupt_files_report_true_format_never_pdb_fixture() {
        let cases: &[(&str, &str, &str)] = &[
            ("broken.sdf", "corrupt V2000 atom block", "SDF ligand file"),
            ("broken.mol2", "missing @<TRIPOS>ATOM section", "MOL2 ligand file"),
            ("broken.cif", "malformed _atom_site loop", "mmCIF/CIF structure file"),
            ("broken.mmcif", "truncated mmCIF header", "mmCIF/CIF structure file"),
            ("broken.pdbqt", "invalid AutoDock atom type", "PDBQT structure file"),
            ("broken.gro", "truncated GRO atom table", "GRO topology file"),
            ("broken.xtc", "truncated XTC compressed frame", "XTC trajectory file"),
            ("broken.dcd", "invalid DCD magic header", "DCD trajectory file"),
            ("broken.ccp4", "invalid CCP4/MRC MAP header", "CCP4/MRC density map"),
            ("broken.mrc", "invalid MRC grid dimensions", "CCP4/MRC density map"),
            ("broken.kiteproj", "truncated ZIP end-of-central-directory", ".kiteproj project archive"),
            ("broken.pdb", "zero ATOM records", "PDB structure file"),
        ];

        for &(filename, reason, expected_fmt) in cases {
            let parse_msg = CoreError::Parse {
                id: filename.to_string(),
                reason: reason.to_string(),
            }
            .to_string();
            assert!(
                parse_msg.contains(expected_fmt),
                "Parse error for {filename} should name '{expected_fmt}', got: {parse_msg}"
            );
            assert!(
                parse_msg.contains(filename),
                "Parse error for {filename} should include filename, got: {parse_msg}"
            );
            assert!(
                !parse_msg.contains("PDB fixture"),
                "Parse error for {filename} must never say 'PDB fixture': {parse_msg}"
            );

            let io_msg = CoreError::Io {
                path: filename.to_string(),
                source: std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "unexpected EOF"),
            }
            .to_string();
            assert!(
                io_msg.contains(expected_fmt),
                "Io error for {filename} should name '{expected_fmt}', got: {io_msg}"
            );
            assert!(
                !io_msg.contains("PDB fixture"),
                "Io error for {filename} must never say 'PDB fixture': {io_msg}"
            );
        }

        // Also test real StudioCore entrypoints on corrupt SDF, CIF, and CCP4 bytes
        let core = StudioCore::new(workspace_fixtures_dir());
        let sdf_err = core
            .register_ligands(UploadLigandsRequest {
                filename: "corrupt_ligs.sdf".to_string(),
                content: "NOT_AN_SDF_AT_ALL\ngarbage".to_string(),
                format: None,
            })
            .expect_err("corrupt SDF must fail");
        let sdf_msg = sdf_err.to_string();
        assert!(!sdf_msg.contains("PDB fixture"), "corrupt SDF error: {sdf_msg}");
        assert!(sdf_msg.contains("SDF") || sdf_msg.contains("corrupt_ligs.sdf"), "corrupt SDF error: {sdf_msg}");

        // KS-22 Tur 4: original safe basenames (never canonical "BAD", never hardcoded "uploaded.ccp4",
        // never leaking full local directory paths; preserving spaces and Turkish Unicode characters).
        let pdb_err = core
            .register_receptor(UploadReceptorRequest {
                filename: "C:\\Users\\secret_user\\Desktop\\bad.pdb".to_string(),
                content: "REMARK no atoms here\n".to_string(),
                id: None,
                format: None,
            })
            .expect_err("corrupt PDB must fail");
        let pdb_msg = pdb_err.to_string();
        assert!(!pdb_msg.contains("PDB fixture"), "corrupt PDB error: {pdb_msg}");
        assert!(pdb_msg.contains("\"bad.pdb\""), "must preserve original bad.pdb: {pdb_msg}");
        assert!(!pdb_msg.contains("\"BAD\""), "must not show canonical BAD instead of bad.pdb: {pdb_msg}");
        assert!(!pdb_msg.contains("secret_user"), "must not leak full local path: {pdb_msg}");

        let tr_pdb_err = core
            .register_receptor(UploadReceptorRequest {
                filename: "bozuk yapı (ğüşıöç).pdb".to_string(),
                content: "REMARK empty\n".to_string(),
                id: None,
                format: None,
            })
            .expect_err("Turkish-named corrupt PDB must fail");
        assert!(tr_pdb_err.to_string().contains("bozuk yapı (ğüşıöç).pdb"));

        let xtc_io_msg = CoreError::Io {
            path: "C:/Users/secret_user/tur4/bad.xtc".to_string(),
            source: std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "failed to fill whole buffer"),
        }
        .to_string();
        assert!(xtc_io_msg.contains("XTC trajectory file"));
        assert!(xtc_io_msg.contains("\"bad.xtc\""));
        assert!(!xtc_io_msg.contains("secret_user"));

        let cif_err = core
            .register_receptor(UploadReceptorRequest {
                filename: "corrupt_rec.cif".to_string(),
                content: "data_bad\nnot_a_valid_cif".to_string(),
                id: Some("BAD_CIF".to_string()),
                format: Some(ReceptorFormat::Mmcif),
            })
            .expect_err("corrupt CIF must fail");
        let cif_msg = cif_err.to_string();
        assert!(!cif_msg.contains("PDB fixture"), "corrupt CIF error: {cif_msg}");
        assert!(cif_msg.contains("mmCIF") && cif_msg.contains("corrupt_rec.cif"), "corrupt CIF error: {cif_msg}");

        let ccp4_err = core
            .load_and_validate_density(&DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some("bm90X2FfY2NwNF9tYXA=".to_string()),
                map_filename: Some("C:\\temp\\invalid.ccp4".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.0,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: Vec::new(),
                ligand_target_mode: None,
            })
            .expect_err("corrupt CCP4 must fail");
        let ccp4_msg = ccp4_err.to_string();
        assert!(!ccp4_msg.contains("PDB fixture"), "corrupt CCP4 error: {ccp4_msg}");
        assert!(ccp4_msg.contains("\"invalid.ccp4\""), "must show invalid.ccp4, got: {ccp4_msg}");
        assert!(!ccp4_msg.contains("uploaded.ccp4"), "must not hardcode uploaded.ccp4: {ccp4_msg}");
        assert!(!ccp4_msg.contains("C:\\temp"), "must not leak full path: {ccp4_msg}");

        // Empty filename falls back to honest generic label (never fake "uploaded.ccp4")
        let ccp4_anon = core
            .load_and_validate_density(&DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some("bm90X2FfY2NwNF9tYXA=".to_string()),
                map_filename: None,
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.0,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: Vec::new(),
                ligand_target_mode: None,
            })
            .expect_err("anonymous corrupt CCP4 must fail");
        let anon_msg = ccp4_anon.to_string();
        assert!(anon_msg.contains("uploaded CCP4/MRC map") && !anon_msg.contains("uploaded.ccp4"), "{anon_msg}");
    }

    #[test]
    fn s22_2_non_finite_coordinates_rejected_in_pdb_mmcif_sdf_and_mol2() {
        let core = StudioCore::new(workspace_fixtures_dir());

        // 1. PDB with NaN coordinates
        let nan_pdb = "\
ATOM      1  N   ALA A   1       0.000   0.000   0.000  1.00 20.00           N
ATOM      2  CA  ALA A   1         nan     nan     nan  1.00 20.00           C
ATOM      3  C   ALA A   1       2.009   1.420   0.000  1.00 20.00           C
END
";
        let pdb_err = core
            .register_receptor(UploadReceptorRequest {
                filename: "nan_atoms.pdb".to_string(),
                content: nan_pdb.to_string(),
                format: Some(ReceptorFormat::Pdb),
                id: Some("NAN_PDB_TEST".to_string()),
            })
            .expect_err("PDB with NaN coordinates must be rejected");
        assert!(matches!(pdb_err, CoreError::Parse { .. }), "got {pdb_err:?}");
        assert!(
            pdb_err.to_string().to_ascii_lowercase().contains("non-finite")
                && pdb_err.to_string().contains("CA  ALA"),
            "PDB error should mention non-finite and offending line: {pdb_err}"
        );

        // PDB with Inf coordinates
        let inf_pdb = "\
ATOM      1  N   ALA A   1         inf   0.000   0.000  1.00 20.00           N
END
";
        let inf_err = parse_pdb_text("INF_PDB", inf_pdb, "00000000".to_string())
            .expect_err("PDB with Inf coordinates must be rejected");
        assert!(matches!(inf_err, CoreError::Parse { .. }));

        // 2. mmCIF with NaN Cartn_x
        let nan_cif = "\
data_NAN_CIF
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_comp_id
_atom_site.auth_asym_id
_atom_site.auth_seq_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
ATOM 1 C CA ALA A 1 NaN 0.000 0.000
";
        let cif_err = core
            .register_receptor(UploadReceptorRequest {
                filename: "nan_atoms.cif".to_string(),
                content: nan_cif.to_string(),
                format: Some(ReceptorFormat::Mmcif),
                id: Some("NAN_CIF_TEST".to_string()),
            })
            .expect_err("mmCIF with NaN coordinates must be rejected");
        assert!(matches!(cif_err, CoreError::Parse { .. }), "got {cif_err:?}");

        // 3. SDF V2000 with NaN coordinates
        let nan_sdf = "\
nan_lig
  KITE

  1  0  0  0  0  0  0  0  0  0999 V2000
       nan    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
M  END
$$$$
";
        let sdf_err = formats::sdf::parse_sdf_library("nan_lig.sdf", nan_sdf)
            .expect_err("SDF with NaN coordinates must be rejected");
        assert!(matches!(sdf_err, CoreError::Parse { .. }), "got {sdf_err:?}");

        // 4. MOL2 with Inf coordinates
        let inf_mol2 = "\
@<TRIPOS>MOLECULE
inf_lig
 1 0 0 0 0
SMALL
NO_CHARGES
@<TRIPOS>ATOM
      1 C1          inf    0.0000    0.0000 C.3       1 LIG       0.0000
";
        let mol2_err = formats::mol2::parse_mol2_library("inf_lig.mol2", inf_mol2)
            .expect_err("MOL2 with Inf coordinates must be rejected");
        assert!(matches!(mol2_err, CoreError::Parse { .. }), "got {mol2_err:?}");
    }

    #[test]
    fn single_docking_cancel_flag_terminates_active_scope_and_resets_cleanly() {
        let core = StudioCore::new(workspace_fixtures_dir());
        assert!(
            !core.cancel_docking_job(),
            "cancel_docking_job must return false when no single docking job is running"
        );
        assert!(core.current_single_dock_cancel_flag().is_none());

        {
            let (flag, _guard) = core.begin_single_dock_cancel_scope();
            assert!(!flag.load(Ordering::SeqCst));
            assert!(core.current_single_dock_cancel_flag().is_some());

            // Cancel via direct cancel_docking_job()
            assert!(core.cancel_docking_job());
            assert!(flag.load(Ordering::SeqCst));
        }

        // Guard dropped: active list is clean again
        assert!(core.current_single_dock_cancel_flag().is_none());
        assert!(!core.cancel_docking_job());

        // Workspace reset also flips active single-docking cancel flags
        {
            let (flag, _guard) = core.begin_single_dock_cancel_scope();
            let _ = core.reset_project_workspace().expect("reset succeeds");
            assert!(
                flag.load(Ordering::SeqCst),
                "reset_project_workspace must cancel in-flight single docking jobs"
            );
        }

        // Real subprocess termination check via supervise_child
        let (flag, _guard) = core.begin_single_dock_cancel_scope();
        let flag_clone = Arc::clone(&flag);
        let killer = std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(80));
            flag_clone.store(true, Ordering::SeqCst);
        });
        let started = std::time::Instant::now();
        #[cfg(unix)]
        let child = std::process::Command::new("/bin/sleep")
            .arg("10")
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .expect("spawn sleep");
        #[cfg(windows)]
        let child = std::process::Command::new("cmd")
            .args(["/C", "ping -n 10 127.0.0.1 >nul"])
            .stdout(std::process::Stdio::piped())
            .stderr(std::process::Stdio::piped())
            .spawn()
            .expect("spawn ping");
        let res = crate::runtime::process::supervise_child(
            child,
            "cancel-test-bin",
            10,
            Some(flag.as_ref()),
            |_| {},
        );
        let _ = killer.join();
        assert!(
            matches!(res, Err(CoreError::ExternalBinaryFailed { ref message, .. }) if message.contains("cancelled by user")),
            "expected user-cancelled error from supervise_child when single-dock cancel flag fires, got {res:?}"
        );
        assert!(
            started.elapsed() < std::time::Duration::from_secs(2),
            "cancelled subprocess must terminate promptly, took {:?}",
            started.elapsed()
        );
    }

    #[test]
    fn concurrent_single_dock_cancel_flags_stay_thread_isolated() {
        let core = Arc::new(StudioCore::new(workspace_fixtures_dir()));
        let flag_a = Arc::new(AtomicBool::new(false));
        let flag_b = Arc::new(AtomicBool::new(false));
        let barrier = Arc::new(std::sync::Barrier::new(2));

        let core_a = Arc::clone(&core);
        let fa = Arc::clone(&flag_a);
        let ba = Arc::clone(&barrier);
        let ta = std::thread::spawn(move || {
            let _ga = core_a.begin_single_dock_cancel_scope_with_flag(Arc::clone(&fa), false);
            ba.wait();
            let cur = core_a.current_single_dock_cancel_flag().expect("thread A flag");
            assert!(Arc::ptr_eq(&cur, &fa), "thread A must see its own cancel flag");
            fa.store(true, Ordering::SeqCst);
            assert!(cur.load(Ordering::SeqCst));
            ba.wait();
        });

        let core_b = Arc::clone(&core);
        let fb = Arc::clone(&flag_b);
        let bb = Arc::clone(&barrier);
        let tb = std::thread::spawn(move || {
            let _gb = core_b.begin_single_dock_cancel_scope_with_flag(Arc::clone(&fb), true);
            bb.wait();
            bb.wait();
            let cur = core_b.current_single_dock_cancel_flag().expect("thread B flag");
            assert!(Arc::ptr_eq(&cur, &fb), "thread B must see its own cancel flag");
            assert!(
                !cur.load(Ordering::SeqCst),
                "cancelling job A must NOT flip concurrent job B's cancel flag"
            );
        });

        ta.join().expect("thread A join");
        tb.join().expect("thread B join");

        // UI cancel_docking_job() must only cancel UI-owned jobs, never concurrent agent-owned jobs.
        let ui_flag = Arc::new(AtomicBool::new(false));
        let agent_flag = Arc::new(AtomicBool::new(false));
        {
            let _g_agent =
                core.begin_single_dock_cancel_scope_with_flag(Arc::clone(&agent_flag), true);
            assert!(
                !core.cancel_docking_job(),
                "UI cancel must return false when only agent-owned docking jobs are active"
            );
            assert!(
                !agent_flag.load(Ordering::SeqCst),
                "UI cancel_docking_job must NOT cancel an agent-owned docking job"
            );
            {
                let _g_ui =
                    core.begin_single_dock_cancel_scope_with_flag(Arc::clone(&ui_flag), false);
                assert!(core.cancel_docking_job());
                assert!(ui_flag.load(Ordering::SeqCst));
                assert!(
                    !agent_flag.load(Ordering::SeqCst),
                    "UI cancel must leave concurrent agent-owned docking job untouched"
                );
            }
            // Full workspace reset cancels all active jobs (including agent-owned jobs in that session).
            let _ = core.reset_project_workspace().expect("reset succeeds");
            assert!(agent_flag.load(Ordering::SeqCst));
        }
    }
}
