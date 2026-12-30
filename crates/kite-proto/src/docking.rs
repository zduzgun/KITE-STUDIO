use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::affinity::{
    AffinityConfig, ApexBinaryTier, Boltz2AffinityRunSummary, Boltz2GpuEngineInfo,
    PoseAffinityMetrics, PoseOrigin,
};
use crate::engine_manager::EngineCatalogEntry;
use crate::frame::PROTOCOL_VERSION;

/// Summary metadata for a molecular complex fixture.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ComplexSummary {
    pub id: String,
    pub title: String,
    pub ligand_res: String,
    pub protein_atom_count: usize,
    pub ligand_atom_count: usize,
    pub chain_ids: Vec<String>,
    pub fnv1a_hex: String,
    /// True for transient preview structures (e.g. MD frame inspection in Analyze/Studio) that are NOT permanent docking targets (`KS-33`).
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub is_ephemeral: bool,
}

/// Runtime build, licensing, and protocol manifest exposed by core and daemon.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuntimeManifest {
    pub app: String,
    pub version: String,
    pub license: String,
    pub protocol_version: u16,
    pub zero_gpl: bool,
    pub fixtures_count: usize,
    #[serde(default)]
    pub capabilities: Option<DockingCapabilities>,
}

impl Default for RuntimeManifest {
    fn default() -> Self {
        Self {
            app: "KITE Studio".to_string(),
            version: env!("CARGO_PKG_VERSION").to_string(),
            license: "Apache-2.0".to_string(),
            protocol_version: PROTOCOL_VERSION,
            zero_gpl: true,
            fixtures_count: 0,
            capabilities: None,
        }
    }
}

pub(crate) fn default_true() -> bool {
    true
}

fn default_grid_padding() -> f32 {
    4.0
}

pub(crate) fn default_num_modes() -> u32 {
    10
}

pub(crate) fn default_exhaustiveness() -> u32 {
    8
}

pub(crate) fn default_seed() -> u64 {
    42
}

fn default_resources_pct() -> u32 {
    100
}

fn default_max_flex_residues() -> u32 {
    4
}

fn default_timeout_secs() -> u64 {
    600
}

/// High-level KITE Apex preset profile controlling which search/sampling engines run.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum KiteProfile {
    Hop,
    Cruise,
    Soar,
    #[default]
    Apex,
    #[serde(rename = "apex_plus", alias = "apex+", alias = "apex-plus")]
    ApexPlus,
    Custom,
}

impl KiteProfile {
    /// Returns the CLI `--mode` token understood by external `kite` binaries, if any.
    pub const fn as_cli_str(self) -> Option<&'static str> {
        match self {
            Self::Hop => Some("hop"),
            Self::Cruise => Some("cruise"),
            Self::Soar => Some("soar"),
            Self::Apex => Some("apex"),
            Self::ApexPlus => Some("apex+"),
            Self::Custom => None,
        }
    }
}

/// Docking pipeline subcommand or standalone Vina-family / GPU docking backend.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ApexPipeline {
    #[default]
    Dock,
    DockNative,
    GninaOriginal,
    #[serde(rename = "vina")]
    AutoDockVina,
    #[serde(rename = "qvina2")]
    QuickVina2,
    #[serde(rename = "qvina_w")]
    QuickVinaW,
    #[serde(rename = "smina")]
    Smina,
    #[serde(rename = "gnina_standalone")]
    GninaStandalone,
    #[serde(rename = "autodock_gpu")]
    AutoDockGpu,
}

impl ApexPipeline {
    /// Returns `true` for standalone Vina-family external engines (`qvina2`, `qvina_w`, `smina`, `gnina_standalone`).
    pub const fn is_vina_family_external(self) -> bool {
        matches!(
            self,
            Self::QuickVina2 | Self::QuickVinaW | Self::Smina | Self::GninaStandalone
        )
    }

    /// Returns `true` when the docking backend honors a user-controlled CLI `--seed` parameter.
    pub const fn supports_user_seed(self) -> bool {
        matches!(
            self,
            Self::AutoDockVina
                | Self::QuickVina2
                | Self::QuickVinaW
                | Self::Smina
                | Self::GninaStandalone
        )
    }
}

/// Pocket definition file format passed to `kite dock`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PocketFormat {
    #[default]
    BoxJson,
    ConfigTxt,
}

/// Rescoring mode selecting `kite score` vs `kite score-reference`.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ApexScoreMode {
    #[default]
    Score,
    ScoreReference,
}

/// Inline text file payload (e.g., `.pdbqt`, `.sdf`, or calibration JSON) supplied by the UI.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct InlineFilePayload {
    pub filename: String,
    pub content: String,
}

/// Optional pre-prepared `.pdbqt` and reference ligand overrides for `kite dock` and `kite gnina-original`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PreparedInputsConfig {
    #[serde(default)]
    pub vina_receptor_pdbqt: Option<InlineFilePayload>,
    #[serde(default)]
    pub vina_ligand_pdbqt: Option<InlineFilePayload>,
    #[serde(default)]
    pub ga_receptor_pdbqt: Option<InlineFilePayload>,
    #[serde(default)]
    pub gnina_reference_sdf: Option<InlineFilePayload>,
    #[serde(default)]
    pub ga_reference_sdf: Option<InlineFilePayload>,
    #[serde(default = "default_true")]
    pub pass_cnn_receptor_pdb: bool,
}

impl Default for PreparedInputsConfig {
    fn default() -> Self {
        Self {
            vina_receptor_pdbqt: None,
            vina_ligand_pdbqt: None,
            ga_receptor_pdbqt: None,
            gnina_reference_sdf: None,
            ga_reference_sdf: None,
            pass_cnn_receptor_pdb: true,
        }
    }
}

/// Toggle flags for the five KITE Apex search/sampling engines (`KITE3`, `QVina2`, `GNINA`, `KITE-GA`, `KITE2`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct SearchComponentConfig {
    #[serde(default = "default_true")]
    pub kite3_grid_lbfgs: bool,
    #[serde(default = "default_true")]
    pub qvina_mc_bfgs: bool,
    #[serde(default = "default_true")]
    pub gnina_physics_search: bool,
    #[serde(default = "default_true")]
    pub kite_ga_chemplp: bool,
    #[serde(default)]
    pub kite2_diffusion: bool,
}

impl Default for SearchComponentConfig {
    fn default() -> Self {
        Self {
            kite3_grid_lbfgs: true,
            qvina_mc_bfgs: true,
            gnina_physics_search: true,
            kite_ga_chemplp: true,
            kite2_diffusion: false,
        }
    }
}

impl SearchComponentConfig {
    /// Canonical search-component preset for a named KITE profile.
    pub const fn for_profile(profile: KiteProfile) -> Self {
        match profile {
            KiteProfile::Hop => Self {
                kite3_grid_lbfgs: false,
                qvina_mc_bfgs: false,
                gnina_physics_search: false,
                kite_ga_chemplp: true,
                kite2_diffusion: false,
            },
            KiteProfile::Cruise => Self {
                kite3_grid_lbfgs: false,
                qvina_mc_bfgs: true,
                gnina_physics_search: false,
                kite_ga_chemplp: true,
                kite2_diffusion: false,
            },
            KiteProfile::Soar => Self {
                kite3_grid_lbfgs: false,
                qvina_mc_bfgs: true,
                gnina_physics_search: true,
                kite_ga_chemplp: true,
                kite2_diffusion: false,
            },
            KiteProfile::Apex | KiteProfile::Custom => Self {
                kite3_grid_lbfgs: true,
                qvina_mc_bfgs: true,
                gnina_physics_search: true,
                kite_ga_chemplp: true,
                kite2_diffusion: false,
            },
            KiteProfile::ApexPlus => Self {
                kite3_grid_lbfgs: true,
                qvina_mc_bfgs: true,
                gnina_physics_search: true,
                kite_ga_chemplp: true,
                kite2_diffusion: true,
            },
        }
    }

    /// Returns `true` when at least one search generator is enabled.
    pub const fn any_enabled(&self) -> bool {
        self.kite3_grid_lbfgs
            || self.qvina_mc_bfgs
            || self.gnina_physics_search
            || self.kite_ga_chemplp
            || self.kite2_diffusion
    }

    /// Canonical engine identifier list for all enabled components.
    pub fn enabled_engine_names(&self) -> Vec<String> {
        let mut out = Vec::with_capacity(5);
        if self.kite3_grid_lbfgs {
            out.push("kite3".to_string());
        }
        if self.qvina_mc_bfgs {
            out.push("qvina2".to_string());
        }
        if self.gnina_physics_search {
            out.push("gnina".to_string());
        }
        if self.kite_ga_chemplp {
            out.push("kite_ga".to_string());
        }
        if self.kite2_diffusion {
            out.push("kite2".to_string());
        }
        out
    }

    /// Returns the exact named KITE Apex CLI `--mode` profile when the enabled flags match
    /// one of the five canonical presets, or `None` for custom subsets.
    pub const fn matching_named_profile(&self) -> Option<KiteProfile> {
        match (
            self.kite3_grid_lbfgs,
            self.qvina_mc_bfgs,
            self.gnina_physics_search,
            self.kite_ga_chemplp,
            self.kite2_diffusion,
        ) {
            (false, false, false, true, false) => Some(KiteProfile::Hop),
            (false, true, false, true, false) => Some(KiteProfile::Cruise),
            (false, true, true, true, false) => Some(KiteProfile::Soar),
            (true, true, true, true, false) => Some(KiteProfile::Apex),
            (true, true, true, true, true) => Some(KiteProfile::ApexPlus),
            _ => None,
        }
    }
}

/// Selectable scoring/ranking function metadata (external `kite` uses its 3-CNN ensemble / physical KITE3 ranking).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ScoringFunction {
    #[default]
    ApexConsensus,
    VinaEmpirical,
    Vinardo,
    ChemPlp,
    Grid3DInteraction,
}

/// Scoring configuration metadata carried in specs for bridge/report compatibility.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub struct ScoringConfig {
    #[serde(default)]
    pub scoring_function: ScoringFunction,
    #[serde(default = "default_true")]
    pub vdw_dispersion: bool,
    #[serde(default = "default_true")]
    pub hbond: bool,
    #[serde(default = "default_true")]
    pub hydrophobic: bool,
    #[serde(default = "default_true")]
    pub electrostatic: bool,
    #[serde(default = "default_true")]
    pub metal_coordination: bool,
    #[serde(default = "default_true")]
    pub torsional_penalty: bool,
}

impl Default for ScoringConfig {
    fn default() -> Self {
        Self {
            scoring_function: ScoringFunction::ApexConsensus,
            vdw_dispersion: true,
            hbond: true,
            hydrophobic: true,
            electrostatic: true,
            metal_coordination: true,
            torsional_penalty: true,
        }
    }
}

/// Compute device preference for external `kite` CNN evaluation (`auto`, `cpu`, `cuda`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ComputeDevice {
    #[default]
    Auto,
    Cpu,
    #[serde(alias = "gpu")]
    Cuda,
}

/// Runtime resource budget, device preference, calibration, and ONNX Runtime / model env overrides for `kite`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RuntimeConfig {
    #[serde(default)]
    pub threads: u32,
    #[serde(default = "default_resources_pct")]
    pub resources_pct: u32,
    #[serde(default)]
    pub compute_device: ComputeDevice,
    #[serde(default)]
    pub use_calibration: bool,
    #[serde(default)]
    pub calibration_file: Option<String>,
    #[serde(default)]
    pub ort_dylib_path: Option<String>,
    #[serde(default)]
    pub cuda_visible_devices: Option<String>,
    #[serde(default)]
    pub cnn_model_dir: Option<String>,
    #[serde(default)]
    pub mmff94_data_path: Option<String>,
    /// 1-indexed OpenCL/CUDA GPU device number (`--devnum`) for AutoDock-GPU.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub gpu_device_index: Option<u32>,
    /// Optional explicit `autogrid4` binary override path for AutoDock-GPU grid generation.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub autogrid_bin_path: Option<String>,
    /// Number of Lamarckian Genetic Algorithm runs (`--nrun`) for AutoDock-GPU (default 20).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub autodock_nrun: Option<u32>,
}

impl Default for RuntimeConfig {
    fn default() -> Self {
        Self {
            threads: 0,
            resources_pct: default_resources_pct(),
            compute_device: ComputeDevice::Auto,
            use_calibration: false,
            calibration_file: None,
            ort_dylib_path: None,
            cuda_visible_devices: None,
            cnn_model_dir: None,
            mmff94_data_path: None,
            gpu_device_index: None,
            autogrid_bin_path: None,
            autodock_nrun: None,
        }
    }
}

/// Crystallographic water handling during receptor preparation.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum WaterRetention {
    #[default]
    StripBulk,
    RetainBridging,
    RetainAll,
}

/// Non-water cofactor handling during receptor preparation.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CofactorRetention {
    #[default]
    RetainAll,
    RetainPocketOnly,
    StripAll,
}

/// Catalytic/structural metal handling during receptor preparation.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MetalRetention {
    #[default]
    RetainAndCoordinate,
    RetainPassive,
    StripAll,
}

/// Protonation state assignment mode for receptor and ligand preparation.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ProtonationMode {
    #[default]
    PhysiologicalPh74,
    CrystalAsIs,
    AcidicPh55,
    BasicPh85,
}

/// Side-chain flexibility mode during docking.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum FlexibleSideChainMode {
    #[default]
    Rigid,
    PocketPolarAuto,
    ExplicitResidues,
}

/// Flexible receptor side-chain selection settings.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct FlexibleSideChainConfig {
    #[serde(default)]
    pub mode: FlexibleSideChainMode,
    #[serde(default)]
    pub residues: Vec<String>,
    #[serde(default = "default_max_flex_residues")]
    pub max_residues: u32,
}

impl Default for FlexibleSideChainConfig {
    fn default() -> Self {
        Self {
            mode: FlexibleSideChainMode::Rigid,
            residues: Vec::new(),
            max_residues: default_max_flex_residues(),
        }
    }
}

/// Starting ligand Cartesian coordinate placement policy prior to docking (`T-6b`).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LigandCoordinateMode {
    /// Keep original input Cartesian coordinates unchanged (`translation = [0, 0, 0]`).
    #[default]
    PreserveOriginal,
    /// Translate ligand centroid to the docking `GridBox` center.
    CenterInGridBox,
    /// Translate ligand centroid to the docking `GridBox` center only if it lies outside the box.
    AutoCenterIfOutsideBox,
}

/// Ligand preparation options.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LigandPrepConfig {
    #[serde(default = "default_true")]
    pub strip_explicit_h: bool,
    #[serde(default = "default_true")]
    pub assign_partial_charges: bool,
    #[serde(default = "default_true")]
    pub allow_torsion_sampling: bool,
    #[serde(default)]
    pub coordinate_mode: LigandCoordinateMode,
    /// Explicit opt-in required to proceed when stripping explicit hydrogens destroys stereochemical
    /// definition (e.g., `C=N-H` E/Z imine or wedged 2D chiral H) (`T-4 / R-6`).
    #[serde(default)]
    pub allow_lossy_stereo_h_strip: bool,
    /// Revertable per-atom user formal-charge overrides keyed by original heavy-atom index (`-2..=+2`).
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub atom_charge_overrides: BTreeMap<usize, i8>,
}

impl Default for LigandPrepConfig {
    fn default() -> Self {
        Self {
            strip_explicit_h: true,
            assign_partial_charges: true,
            allow_torsion_sampling: true,
            coordinate_mode: LigandCoordinateMode::PreserveOriginal,
            allow_lossy_stereo_h_strip: false,
            atom_charge_overrides: BTreeMap::new(),
        }
    }
}

/// Complete receptor and ligand preparation configuration.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrepConfig {
    #[serde(default)]
    pub water_retention: WaterRetention,
    /// Optional canonical crystallographic water IDs (`A:701`, `A:HOH:701`) retained explicitly
    /// when non-empty (overrides `water_retention` to retain strictly these named waters).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub explicit_water_ids: Vec<String>,
    #[serde(default)]
    pub cofactor_retention: CofactorRetention,
    #[serde(default)]
    pub metal_retention: MetalRetention,
    #[serde(default)]
    pub protonation_mode: ProtonationMode,
    #[serde(default)]
    pub flexible_side_chains: FlexibleSideChainConfig,
    #[serde(default)]
    pub ligand: LigandPrepConfig,
}

/// Execution routing profile (`BuiltinApex` is rejected; KITE Studio invokes external `kite` exclusively).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExecutionProfile {
    #[default]
    Auto,
    BuiltinApex,
    ExternalBinary,
}

/// Subprocess invocation protocol for external KITE binaries.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExternalBinaryProtocol {
    #[default]
    Auto,
    DockJson,
    KiteCli,
}

/// Execution backend configuration including optional `KITE_BIN_PATH` override and pocket format.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ExecutionConfig {
    #[serde(default)]
    pub profile: ExecutionProfile,
    #[serde(default)]
    pub kite_bin_path: Option<String>,
    #[serde(default)]
    pub vina_bin_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub engine_bin_path: Option<String>,
    #[serde(default)]
    pub protocol: ExternalBinaryProtocol,
    #[serde(default = "default_timeout_secs")]
    pub timeout_secs: u64,
    #[serde(default)]
    pub pocket_format: PocketFormat,
}

impl Default for ExecutionConfig {
    fn default() -> Self {
        Self {
            profile: ExecutionProfile::Auto,
            kite_bin_path: None,
            vina_bin_path: None,
            engine_bin_path: None,
            protocol: ExternalBinaryProtocol::KiteCli,
            timeout_secs: default_timeout_secs(),
            pocket_format: PocketFormat::BoxJson,
        }
    }
}

/// 3D docking search box in crystal PDB Angstrom coordinates (matching Mol*).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GridBox {
    pub center: [f32; 3],
    pub size: [f32; 3],
    #[serde(default = "default_grid_padding")]
    pub padding_angstrom: f32,
}

impl Default for GridBox {
    fn default() -> Self {
        Self {
            center: [0.0, 0.0, 0.0],
            size: [20.0, 20.0, 20.0],
            padding_angstrom: default_grid_padding(),
        }
    }
}

/// Explicit pre-run and manifest decision record for each HETATM group in a receptor (`T-6a`).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrepHetGroupDecision {
    #[serde(default)]
    pub model: u16,
    #[serde(default)]
    pub chain: String,
    #[serde(default)]
    pub res_seq: i32,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub ins_code: String,
    #[serde(default)]
    pub res_name: String,
    #[serde(default)]
    pub atom_count: usize,
    /// `"cofactor" | "metal" | "unsupported_metal" | "bound_ligand" | "other_hetatm" | "solvent_buffer" | "water"`
    #[serde(default)]
    pub role: String,
    /// `"retained" | "removed" | "extracted_as_ligand" | "partially_retained"`
    #[serde(default)]
    pub action: String,
    #[serde(default)]
    pub reason: String,
}

/// Complete auditable provenance record of exact staged receptor and ligand preparation (`T-6a`, `T-6b`, `T-4`).
///
/// Traceability note (`C-06` / Round 17):
/// - `receptor_sha256_in` hashes the raw receptor structure text held in the session registry.
/// - `receptor_sha256_staged` and `ligand_sha256_staged` hash the exact byte streams written to the
///   staging files passed to the external docking worker.
/// - `ligand_sha256_in` hashes the LF-normalized (`\r\n` -> `\n`) SDF/MOL2 record ingested into the
///   session ligand library; when the original file on disk uses CRLF line endings, `ligand_sha256_in`
///   can differ from the raw disk file's SHA-256 while `ligand_sha256_staged` matches the exact staged
///   input bytes consumed by the worker.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct InputPrepAudit {
    #[serde(default)]
    pub receptor_sha256_in: String,
    #[serde(default)]
    pub receptor_sha256_staged: String,
    #[serde(default)]
    pub receptor_atoms_in: usize,
    #[serde(default)]
    pub receptor_atoms_staged: usize,
    #[serde(default)]
    pub receptor_explicit_h_stripped: usize,
    /// SHA-256 of the LF-normalized SDF/MOL2 ligand record ingested into the session library
    /// (may differ from raw CRLF disk bytes; see `ligand_sha256_staged` for exact staged worker bytes).
    #[serde(default)]
    pub ligand_sha256_in: String,
    /// Exact raw-byte SHA-256 of the prepared ligand file staged for the external docking worker.
    #[serde(default)]
    pub ligand_sha256_staged: String,
    #[serde(default)]
    pub ligand_atoms_in: usize,
    #[serde(default)]
    pub ligand_heavy_atoms_in: usize,
    #[serde(default)]
    pub ligand_atoms_staged: usize,
    #[serde(default)]
    pub ligand_bonds_staged: usize,
    #[serde(default)]
    pub ligand_stereo_bonds_preserved: usize,
    #[serde(default)]
    pub ligand_formal_charge_sum: i32,
    #[serde(default)]
    pub ligand_dim_tag: String,
    #[serde(default)]
    pub coordinate_mode: LigandCoordinateMode,
    #[serde(default)]
    pub coordinate_frame: String,
    #[serde(default)]
    pub translation_vector_angstrom: [f64; 3],
    #[serde(default)]
    pub explicit_h_in: usize,
    #[serde(default)]
    pub explicit_h_stripped: bool,
    #[serde(default)]
    pub lossy_stereo_h_stripped: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub affected_stereo_bonds: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub het_group_decisions: Vec<PrepHetGroupDecision>,
}

/// Machine-readable pre-docking chemical audit warning (non-blocking).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PrepAuditWarning {
    pub code: String,
    pub severity: String,
    pub message: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub atom_indices: Vec<usize>,
}

/// Per-heavy-atom chemical preparation summary for the Tab 1 Chemical Prep Inspector.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PrepAtomInspectionRow {
    pub atom_index: usize,
    pub atom_name: String,
    pub elem: String,
    pub ad4_type: String,
    pub formal_charge: i8,
    pub partial_charge: f64,
    pub polar_h_count: usize,
    pub polar_h_charge: f64,
    #[serde(default)]
    pub is_aromatic: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub role_tags: Vec<String>,
    /// Pre-ionization (`CrystalAsIs`, no overrides) baseline formal charge for Before/After diff.
    #[serde(default)]
    pub before_formal_charge: i8,
    /// Pre-ionization baseline AD4 type.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub before_ad4_type: String,
    /// Pre-ionization baseline polar HD count.
    #[serde(default)]
    pub before_polar_h_count: usize,
    /// True when active pH ionization or a user override altered formal charge, AD4 type, or polar H count.
    #[serde(default)]
    pub changed: bool,
    /// True when a revertable user formal-charge override is active on this atom.
    #[serde(default)]
    pub user_overridden: bool,
}

/// Compact pre-docking ligand chemical audit summary + preparation provenance.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ChemicalPrepAudit {
    pub prep_protocol_version: String,
    pub protonation_engine: String,
    pub charge_model: String,
    pub heavy_atoms: usize,
    pub explicit_h_atoms: usize,
    pub connected_components: usize,
    pub aromatic_rings: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub detected_functional_groups: Vec<String>,
    pub chiral_center_count: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unsupported_ad4_elements: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub warnings: Vec<PrepAuditWarning>,
    #[serde(default)]
    pub net_formal_charge: i32,
    #[serde(default)]
    pub net_partial_charge: f64,
    #[serde(default)]
    pub polar_h_count: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ionization_events: Vec<String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub ad4_type_counts: BTreeMap<String, usize>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub atom_inspector: Vec<PrepAtomInspectionRow>,
    #[serde(default)]
    pub user_override_count: usize,
}

/// Auditable histidine tautomer / protonation assignment (`v0.6.0` receptor-prep-v3).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct HistidineStateDecision {
    pub residue_key: String,
    pub state: String, // "HID" | "HIE" | "HIP"
    pub reason: String,
}

/// Auditable 180-degree Asn/Gln/His side-chain flip decision minimizing H-bond network energy.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ResidueFlipDecision {
    pub residue_key: String,
    pub res_name: String,
    pub flipped: bool,
    pub delta_score: f32,
    pub reason: String,
}

/// Auditable disulfide bridge (`SSBOND` header or geometric `SG-SG <= 2.35 A`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct DisulfideBondRecord {
    pub residue_a: String,
    pub residue_b: String,
    pub distance_angstrom: f32,
    pub source: String, // "ssbond_header" | "geometric_sg"
}

/// Auditable alternate-conformation occupancy decision (never silently drops higher-occupancy conformers).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct AltlocDecision {
    pub residue_key: String,
    pub res_name: String,
    pub selected_altloc: String,
    pub selected_occupancy: f32,
    pub discarded_altlocs: Vec<String>,
}

/// Missing heavy atoms detected against canonical 20-amino-acid templates.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MissingSidechainFinding {
    pub residue_key: String,
    pub res_name: String,
    pub missing_atoms: Vec<String>,
    pub reconstructed: bool,
}

/// Metal coordination sphere geometry and element-specific formal-charge audit.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MetalCoordinationAudit {
    pub metal_key: String,
    pub element: String,
    pub formal_charge: f32,
    pub coordination_number: usize,
    pub geometry: String, // "tetrahedral" | "octahedral" | "trigonal_bipyramidal" | "square_planar" | "linear" | "irregular"
    pub coordinating_ligands: Vec<String>,
}

/// Complete receptor-side chemical preparation audit (`receptor-prep-v3-hnet`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ReceptorChemicalAudit {
    pub receptor_protocol_version: String,
    pub protein_atoms_typed: usize,
    pub empty_ad4_type_count: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub his_states: Vec<HistidineStateDecision>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub amide_flips: Vec<ResidueFlipDecision>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub disulfide_bonds: Vec<DisulfideBondRecord>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub altloc_decisions: Vec<AltlocDecision>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub modified_residues: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub missing_sidechains: Vec<MissingSidechainFinding>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub metal_spheres: Vec<MetalCoordinationAudit>,
}

/// Formal per-engine capability declaration preventing UI/Methods vs execution mismatches.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct EngineCapabilityEntry {
    pub pipeline: String,
    pub supports_flexible_side_chains: bool,
    pub supports_charge_overrides: bool,
    pub supports_water_sensitivity: bool,
    pub supports_pharmacophore_constraints: bool,
    pub supports_ensemble_docking: bool,
    pub runs_in_browser_wasm: bool,
}

/// Receptor preparation diagnostic report for a molecular complex.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ReceptorPrepReport {
    pub complex_id: String,
    pub protein_atoms: usize,
    pub ligand_atoms: usize,
    pub water_count: usize,
    pub metal_cofactors: Vec<String>,
    pub warnings: Vec<String>,
    #[serde(default)]
    pub retained_waters: usize,
    #[serde(default)]
    pub retained_cofactors: Vec<String>,
    #[serde(default)]
    pub protonation_mode: ProtonationMode,
    #[serde(default)]
    pub flexible_residues: Vec<String>,
    #[serde(default)]
    pub ligand_rotatable_bonds: usize,
    #[serde(default)]
    pub stripped_buffer_atoms: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub het_group_decisions: Vec<PrepHetGroupDecision>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prep_protocol_version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub chemical_audit: Option<ChemicalPrepAudit>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub receptor_audit: Option<ReceptorChemicalAudit>,
}

/// Non-covalent protein-ligand interaction category.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum InteractionKind {
    HydrogenBond,
    Hydrophobic,
    SaltBridge,
    MetalCoordination,
    HalogenBond,
    PiStacking,
}

/// A single detected non-covalent interaction between receptor and ligand.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct InteractionRow {
    pub kind: InteractionKind,
    pub chain: String,
    pub res_seq: i32,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub ins_code: String,
    pub res_name: String,
    pub protein_atom: String,
    pub ligand_atom: String,
    pub distance_angstrom: f32,
}

/// Input parameters for a KITE Apex external CLI docking job.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DockingJobSpec {
    pub complex_id: String,
    #[serde(default)]
    pub ligand_id: Option<String>,
    pub grid_box: GridBox,
    #[serde(default)]
    pub pipeline: ApexPipeline,
    #[serde(default = "default_num_modes")]
    pub num_modes: u32,
    #[serde(default)]
    pub export_all_poses: bool,
    #[serde(default = "default_exhaustiveness")]
    pub exhaustiveness: u32,
    #[serde(default = "default_seed")]
    pub seed: u64,
    #[serde(default)]
    pub profile: KiteProfile,
    #[serde(default)]
    pub search: SearchComponentConfig,
    #[serde(default)]
    pub scoring: ScoringConfig,
    #[serde(default)]
    pub runtime: RuntimeConfig,
    #[serde(default)]
    pub prep: PrepConfig,
    #[serde(default)]
    pub prepared_inputs: PreparedInputsConfig,
    #[serde(default)]
    pub execution: ExecutionConfig,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub affinity: Option<AffinityConfig>,
}

impl Default for DockingJobSpec {
    fn default() -> Self {
        Self {
            complex_id: String::new(),
            ligand_id: None,
            grid_box: GridBox::default(),
            pipeline: ApexPipeline::default(),
            num_modes: default_num_modes(),
            export_all_poses: false,
            exhaustiveness: default_exhaustiveness(),
            seed: default_seed(),
            profile: KiteProfile::default(),
            search: SearchComponentConfig::default(),
            scoring: ScoringConfig::default(),
            runtime: RuntimeConfig::default(),
            prep: PrepConfig::default(),
            prepared_inputs: PreparedInputsConfig::default(),
            execution: ExecutionConfig::default(),
            affinity: None,
        }
    }
}

impl DockingJobSpec {
    /// Creates a [`DockingJobSpec`] for `complex_id` and `grid_box` with canonical defaults.
    pub fn with_defaults(complex_id: impl Into<String>, grid_box: GridBox) -> Self {
        Self {
            complex_id: complex_id.into(),
            grid_box,
            ..Self::default()
        }
    }
}

/// Decomposed energy terms for a docked binding mode.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ScoreBreakdown {
    #[serde(default)]
    pub vdw_kcal: f32,
    #[serde(default)]
    pub hbond_kcal: f32,
    #[serde(default)]
    pub hydrophobic_kcal: f32,
    #[serde(default)]
    pub electrostatic_kcal: f32,
    #[serde(default)]
    pub metal_kcal: f32,
    #[serde(default)]
    pub chemplp_score: f32,
    #[serde(default)]
    pub grid3d_score: f32,
    #[serde(default)]
    pub torsion_penalty: f32,
}

impl Default for ScoreBreakdown {
    fn default() -> Self {
        Self {
            vdw_kcal: 0.0,
            hbond_kcal: 0.0,
            hydrophobic_kcal: 0.0,
            electrostatic_kcal: 0.0,
            metal_kcal: 0.0,
            chemplp_score: 0.0,
            grid3d_score: 0.0,
            torsion_penalty: 0.0,
        }
    }
}

/// Single physical/chemical validity check in a PoseBusters-inspired Pose Trust audit.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PoseTrustCheck {
    pub name: String,
    pub passed: bool,
    /// `"pass"` | `"warn"` | `"fail"`
    pub severity: String,
    pub value: f32,
    pub threshold: f32,
    pub detail: String,
}

/// PoseBusters-inspired physical & chemical pose validity report (7 checks).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PoseTrustReport {
    /// `"valid"` (all pass) | `"caution"` (0 fail, >=1 warn) | `"invalid"` (>=1 fail)
    pub status: String,
    pub passed_checks: u8,
    pub total_checks: u8,
    pub min_protein_vdw_ratio: f32,
    pub severe_clash_count: u32,
    pub max_bond_dev_angstrom: f32,
    pub max_ring_planarity_angstrom: f32,
    pub chirality_inverted_count: u32,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub checks: Vec<PoseTrustCheck>,
}

/// Docked coordinates of a single moved heavy atom inside a Vina `--flex` flexible residue.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FlexReceptorAtomCoord {
    pub chain: String,
    pub res_seq: i32,
    pub ins_code: char,
    pub res_name: String,
    pub atom_name: String,
    pub xyz_centered: [f32; 3],
}

/// Ranked binding mode produced by the KITE Apex CLI.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DockingPoseRow {
    pub pose_id: u32,
    pub affinity_kcal: f32,
    pub rmsd_lb: f32,
    pub rmsd_ub: f32,
    pub ligand_efficiency: f32,
    pub hbond_count: usize,
    pub coords_centered: Vec<f32>,
    #[serde(default)]
    pub source_engine: String,
    #[serde(default)]
    pub engine_rank: u32,
    #[serde(default)]
    pub consensus_score: f32,
    #[serde(default)]
    pub cnn_rank: Option<u32>,
    #[serde(default)]
    pub cnn_score: Option<f32>,
    #[serde(default)]
    pub cnn_affinity_pk: Option<f32>,
    #[serde(default)]
    pub native_score: Option<f32>,
    #[serde(default)]
    pub pool_index: Option<u32>,
    #[serde(default)]
    pub model_scores: Option<[f32; 3]>,
    #[serde(default)]
    pub model_affinities_pk: Option<[f32; 3]>,
    #[serde(default)]
    pub breakdown: Option<ScoreBreakdown>,
    #[serde(default)]
    pub crystal_rmsd_angstrom: Option<f32>,
    #[serde(default)]
    pub crystal_rmsd_raw_angstrom: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub is_redock_success: Option<bool>,
    #[serde(default)]
    pub pose_origin: PoseOrigin,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hybrid_slot: Option<u32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hybrid_role: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_pose_tag: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub boltz2_affinity: Option<PoseAffinityMetrics>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pose_trust: Option<PoseTrustReport>,
    /// Per-pose moved heavy-atom coordinates for flexible receptor side chains (`AutoDock Vina --flex`).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub flex_receptor_coords: Vec<FlexReceptorAtomCoord>,
}

impl Default for DockingPoseRow {
    fn default() -> Self {
        Self {
            pose_id: 0,
            affinity_kcal: 0.0,
            rmsd_lb: 0.0,
            rmsd_ub: 0.0,
            ligand_efficiency: 0.0,
            hbond_count: 0,
            coords_centered: Vec::new(),
            source_engine: String::new(),
            engine_rank: 0,
            consensus_score: 0.0,
            cnn_rank: None,
            cnn_score: None,
            cnn_affinity_pk: None,
            native_score: None,
            pool_index: None,
            model_scores: None,
            model_affinities_pk: None,
            breakdown: None,
            crystal_rmsd_angstrom: None,
            crystal_rmsd_raw_angstrom: None,
            is_redock_success: None,
            pose_origin: PoseOrigin::ExportedTopN,
            hybrid_slot: None,
            hybrid_role: None,
            source_pose_tag: None,
            boltz2_affinity: None,
            pose_trust: None,
            flex_receptor_coords: Vec::new(),
        }
    }
}

/// Citation metadata emitted by `kite dock` / `kite cite`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApexCitation {
    pub component: String,
    #[serde(default)]
    pub doi: Option<String>,
    pub text: String,
}

/// Downloadable file artifacts emitted by a KITE Apex CLI run.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApexRunArtifacts {
    #[serde(default)]
    pub results_txt: Option<String>,
    #[serde(default)]
    pub results_csv: Option<String>,
    #[serde(default)]
    pub poses_sdf: Option<String>,
    #[serde(default)]
    pub poses_pdbqt: Option<String>,
    #[serde(default)]
    pub complex_top1_pdb: Option<String>,
    #[serde(default)]
    pub run_json: Option<String>,
    #[serde(default)]
    pub pocket_text: Option<String>,
    #[serde(default)]
    pub citations_txt: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub affinity_summary_json: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub affinity_results_csv: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hybrid_candidates_sdf: Option<String>,
}

/// Complete output of a KITE Apex CLI docking job.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DockingJobResult {
    pub run_id: u32,
    pub complex_id: String,
    #[serde(default)]
    pub ligand_id: Option<String>,
    pub engine_mode: String,
    #[serde(default)]
    pub pipeline: ApexPipeline,
    pub grid_box: GridBox,
    pub ligand_centroid: [f32; 3],
    pub poses: Vec<DockingPoseRow>,
    #[serde(default)]
    pub profile: KiteProfile,
    #[serde(default)]
    pub scoring_function: ScoringFunction,
    #[serde(default)]
    pub compute_backend: String,
    #[serde(default)]
    pub binary_path: String,
    #[serde(default)]
    pub binary_version: String,
    #[serde(default)]
    pub cnn_device: String,
    #[serde(default)]
    pub cuda_fallback_reason: Option<String>,
    #[serde(default)]
    pub cpu_workers: Option<usize>,
    #[serde(default)]
    pub ligand_torsions: Option<usize>,
    #[serde(default)]
    pub seed: u64,
    #[serde(default)]
    pub elapsed_ms: u64,
    #[serde(default)]
    pub search_seconds: Option<f64>,
    #[serde(default)]
    pub cnn_seconds: Option<f64>,
    #[serde(default)]
    pub candidate_pool_size: usize,
    #[serde(default)]
    pub scored_pose_count: usize,
    #[serde(default)]
    pub exported_pose_count: usize,
    #[serde(default)]
    pub hybrid_extra_pose_count: usize,
    #[serde(default)]
    pub pool_counts_by_engine: BTreeMap<String, usize>,
    #[serde(default)]
    pub top1_cnn_score: Option<f32>,
    #[serde(default)]
    pub top1_cnn_affinity_pk: Option<f32>,
    #[serde(default)]
    pub active_engines: Vec<String>,
    #[serde(default)]
    pub citations: Vec<ApexCitation>,
    #[serde(default)]
    pub artifacts: Option<ApexRunArtifacts>,
    #[serde(default)]
    pub prep_summary: Option<ReceptorPrepReport>,
    #[serde(default)]
    pub is_redocking: bool,
    #[serde(default)]
    pub crystal_ligand_res: Option<String>,
    #[serde(default)]
    pub best_crystal_rmsd_angstrom: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub boltz2_affinity: Option<Boltz2AffinityRunSummary>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub input_prep_audit: Option<InputPrepAudit>,
}

/// Compares all deterministic docking output fields while excluding wall-clock telemetry.
impl PartialEq for DockingJobResult {
    fn eq(&self, other: &Self) -> bool {
        self.run_id == other.run_id
            && self.complex_id == other.complex_id
            && self.ligand_id == other.ligand_id
            && self.engine_mode == other.engine_mode
            && self.pipeline == other.pipeline
            && self.grid_box == other.grid_box
            && self.ligand_centroid == other.ligand_centroid
            && self.poses == other.poses
            && self.profile == other.profile
            && self.scoring_function == other.scoring_function
            && self.compute_backend == other.compute_backend
            && self.binary_path == other.binary_path
            && self.binary_version == other.binary_version
            && self.cnn_device == other.cnn_device
            && self.cuda_fallback_reason == other.cuda_fallback_reason
            && self.cpu_workers == other.cpu_workers
            && self.ligand_torsions == other.ligand_torsions
            && self.seed == other.seed
            && self.candidate_pool_size == other.candidate_pool_size
            && self.scored_pose_count == other.scored_pose_count
            && self.exported_pose_count == other.exported_pose_count
            && self.hybrid_extra_pose_count == other.hybrid_extra_pose_count
            && self.pool_counts_by_engine == other.pool_counts_by_engine
            && self.top1_cnn_score == other.top1_cnn_score
            && self.top1_cnn_affinity_pk == other.top1_cnn_affinity_pk
            && self.active_engines == other.active_engines
            && self.citations == other.citations
            && self.prep_summary == other.prep_summary
            && self.is_redocking == other.is_redocking
            && self.crystal_ligand_res == other.crystal_ligand_res
            && self.best_crystal_rmsd_angstrom == other.best_crystal_rmsd_angstrom
            && self.boltz2_affinity == other.boltz2_affinity
            && self.input_prep_audit == other.input_prep_audit
    }
}

impl Default for DockingJobResult {
    fn default() -> Self {
        Self {
            run_id: 0,
            complex_id: String::new(),
            ligand_id: None,
            engine_mode: String::new(),
            pipeline: ApexPipeline::default(),
            grid_box: GridBox::default(),
            ligand_centroid: [0.0, 0.0, 0.0],
            poses: Vec::new(),
            profile: KiteProfile::default(),
            scoring_function: ScoringFunction::default(),
            compute_backend: String::new(),
            binary_path: String::new(),
            binary_version: String::new(),
            cnn_device: String::new(),
            cuda_fallback_reason: None,
            cpu_workers: None,
            ligand_torsions: None,
            seed: 0,
            elapsed_ms: 0,
            search_seconds: None,
            cnn_seconds: None,
            candidate_pool_size: 0,
            scored_pose_count: 0,
            exported_pose_count: 0,
            hybrid_extra_pose_count: 0,
            pool_counts_by_engine: BTreeMap::new(),
            top1_cnn_score: None,
            top1_cnn_affinity_pk: None,
            active_engines: Vec::new(),
            citations: Vec::new(),
            artifacts: None,
            prep_summary: None,
            is_redocking: false,
            crystal_ligand_res: None,
            best_crystal_rmsd_angstrom: None,
            boltz2_affinity: None,
            input_prep_audit: None,
        }
    }
}

/// Discovered `kite` binary candidate on host.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiscoveredApexBinary {
    pub path: String,
    #[serde(default)]
    pub version: Option<String>,
    pub source: String,
    #[serde(default)]
    pub tier: ApexBinaryTier,
    #[serde(default)]
    pub supports_apex_plus: bool,
    #[serde(default)]
    pub supports_boltz2_affinity: bool,
    #[serde(default)]
    pub supports_universal_rescore: bool,
}

/// Descriptor for a KITE Apex profile advertised by `kite profiles`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApexProfileDescriptor {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub engines: Vec<String>,
    #[serde(default)]
    pub is_default: bool,
}

/// Runtime capability descriptor advertised by core, daemon, and Tauri shell.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DockingCapabilities {
    #[serde(default)]
    pub profiles: Vec<KiteProfile>,
    #[serde(default)]
    pub search_engines: Vec<String>,
    #[serde(default)]
    pub scoring_functions: Vec<ScoringFunction>,
    #[serde(default)]
    pub compute_devices: Vec<ComputeDevice>,
    #[serde(default)]
    pub execution_profiles: Vec<ExecutionProfile>,
    #[serde(default)]
    pub water_retention_modes: Vec<WaterRetention>,
    #[serde(default)]
    pub cofactor_retention_modes: Vec<CofactorRetention>,
    #[serde(default)]
    pub metal_retention_modes: Vec<MetalRetention>,
    #[serde(default)]
    pub protonation_modes: Vec<ProtonationMode>,
    #[serde(default)]
    pub flexible_side_chain_modes: Vec<FlexibleSideChainMode>,
    #[serde(default)]
    pub detected_cpu_cores: usize,
    #[serde(default)]
    pub kite_bin_path_env_set: bool,
    #[serde(default)]
    pub builtin_engine_version: String,
    #[serde(default)]
    pub builtin_apex: bool,
    #[serde(default)]
    pub resolved_kite_bin_path: Option<String>,
    #[serde(default)]
    pub binary_version: Option<String>,
    #[serde(default)]
    pub discovered_binaries: Vec<DiscoveredApexBinary>,
    #[serde(default)]
    pub resolved_vina_bin_path: Option<String>,
    #[serde(default)]
    pub vina_binary_version: Option<String>,
    #[serde(default)]
    pub discovered_vina_binaries: Vec<DiscoveredApexBinary>,
    #[serde(default)]
    pub resolved_affinity_bin_path: Option<String>,
    #[serde(default)]
    pub affinity_binary_version: Option<String>,
    #[serde(default)]
    pub supports_apex_plus: bool,
    #[serde(default)]
    pub supports_boltz2_affinity: bool,
    #[serde(default)]
    pub supports_universal_rescore: bool,
    #[serde(default)]
    pub profiles_detail: Vec<ApexProfileDescriptor>,
    #[serde(default)]
    pub pipelines: Vec<String>,
    #[serde(default)]
    pub pocket_formats: Vec<String>,
    #[serde(default)]
    pub resource_presets: Vec<u32>,
    #[serde(default)]
    pub default_calibration_path: Option<String>,
    #[serde(default)]
    pub calibration_available: bool,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub managed_engines: Vec<EngineCatalogEntry>,
}

impl Default for DockingCapabilities {
    fn default() -> Self {
        Self {
            profiles: vec![
                KiteProfile::Hop,
                KiteProfile::Cruise,
                KiteProfile::Soar,
                KiteProfile::Apex,
            ],
            search_engines: vec![
                "kite3".to_string(),
                "qvina2".to_string(),
                "gnina".to_string(),
                "kite_ga".to_string(),
            ],
            scoring_functions: vec![
                ScoringFunction::ApexConsensus,
                ScoringFunction::VinaEmpirical,
                ScoringFunction::Vinardo,
            ],
            compute_devices: vec![ComputeDevice::Auto, ComputeDevice::Cpu, ComputeDevice::Cuda],
            execution_profiles: vec![ExecutionProfile::Auto, ExecutionProfile::ExternalBinary],
            water_retention_modes: vec![
                WaterRetention::StripBulk,
                WaterRetention::RetainBridging,
                WaterRetention::RetainAll,
            ],
            cofactor_retention_modes: vec![
                CofactorRetention::RetainAll,
                CofactorRetention::RetainPocketOnly,
                CofactorRetention::StripAll,
            ],
            metal_retention_modes: vec![
                MetalRetention::RetainAndCoordinate,
                MetalRetention::RetainPassive,
                MetalRetention::StripAll,
            ],
            protonation_modes: vec![
                ProtonationMode::PhysiologicalPh74,
                ProtonationMode::CrystalAsIs,
                ProtonationMode::AcidicPh55,
                ProtonationMode::BasicPh85,
            ],
            flexible_side_chain_modes: vec![
                FlexibleSideChainMode::Rigid,
                FlexibleSideChainMode::PocketPolarAuto,
                FlexibleSideChainMode::ExplicitResidues,
            ],
            detected_cpu_cores: 1,
            kite_bin_path_env_set: false,
            builtin_engine_version: String::new(),
            builtin_apex: false,
            resolved_kite_bin_path: None,
            binary_version: None,
            discovered_binaries: Vec::new(),
            resolved_vina_bin_path: None,
            vina_binary_version: None,
            discovered_vina_binaries: Vec::new(),
            resolved_affinity_bin_path: None,
            affinity_binary_version: None,
            supports_apex_plus: false,
            supports_boltz2_affinity: false,
            supports_universal_rescore: false,
            profiles_detail: vec![
                ApexProfileDescriptor {
                    id: "hop".to_string(),
                    label: "Hop (fast)".to_string(),
                    engines: vec!["kite3".to_string()],
                    is_default: false,
                },
                ApexProfileDescriptor {
                    id: "cruise".to_string(),
                    label: "Cruise (balanced)".to_string(),
                    engines: vec!["qvina2".to_string(), "kite_ga".to_string()],
                    is_default: true,
                },
                ApexProfileDescriptor {
                    id: "soar".to_string(),
                    label: "Soar (deep)".to_string(),
                    engines: vec!["kite3".to_string(), "qvina2".to_string(), "kite_ga".to_string()],
                    is_default: false,
                },
                ApexProfileDescriptor {
                    id: "apex".to_string(),
                    label: "Apex (max)".to_string(),
                    engines: vec![
                        "kite3".to_string(),
                        "qvina2".to_string(),
                        "gnina".to_string(),
                        "kite_ga".to_string(),
                    ],
                    is_default: false,
                },
            ],
            pipelines: vec![
                "dock".to_string(),
                "dock_native".to_string(),
                "gnina_original".to_string(),
                "vina".to_string(),
                "qvina2".to_string(),
                "qvina_w".to_string(),
                "smina".to_string(),
                "gnina_standalone".to_string(),
                "autodock_gpu".to_string(),
            ],
            pocket_formats: vec!["box_json".to_string(), "config_txt".to_string()],
            resource_presets: vec![60, 80, 100],
            default_calibration_path: None,
            calibration_available: false,
            managed_engines: Vec::new(),
        }
    }
}

/// Request payload for whole-receptor blind docking box calculation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WholeReceptorBoxRequest {
    pub id: String,
    #[serde(default)]
    pub padding_angstrom: Option<f32>,
}

/// Request payload for `kite doctor --json`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApexDoctorRequest {
    #[serde(default)]
    pub kite_bin_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub weights_path: Option<String>,
    #[serde(default)]
    pub compute_device: Option<ComputeDevice>,
    #[serde(default)]
    pub resources_pct: Option<u32>,
    #[serde(default)]
    pub ort_dylib_path: Option<String>,
    #[serde(default)]
    pub cuda_visible_devices: Option<String>,
    #[serde(default)]
    pub cnn_model_dir: Option<String>,
}

/// Health & CNN / Boltz-2 GPU smoke report returned by `kite doctor`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexDoctorReport {
    pub binary_path: String,
    pub version: String,
    pub os: String,
    pub arch: String,
    pub logical_cpus: usize,
    pub default_cpu_resource_percentage: u32,
    pub default_cpu_workers: usize,
    pub requested_device: String,
    pub cnn_device: String,
    #[serde(default)]
    pub cuda_build_enabled: bool,
    #[serde(default)]
    pub onnx_runtime: Option<String>,
    #[serde(default)]
    pub cnn_smoke_passed: bool,
    #[serde(default)]
    pub cuda_fallback_reason: Option<String>,
    #[serde(default)]
    pub error: Option<String>,
    #[serde(default)]
    pub cnn_models: Vec<String>,
    pub cnn_smoke_poses: usize,
    pub status: String,
    #[serde(default)]
    pub binary_tier: ApexBinaryTier,
    #[serde(default)]
    pub apex_plus_enabled: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub boltz2_gpu: Option<Boltz2GpuEngineInfo>,
}

/// Request payload for `kite calibrate`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexCalibrateRequest {
    #[serde(default)]
    pub complex_id: Option<String>,
    #[serde(default)]
    pub ligand_id: Option<String>,
    #[serde(default)]
    pub grid_box: Option<GridBox>,
    #[serde(default)]
    pub profile: Option<KiteProfile>,
    #[serde(default)]
    pub prep: Option<PrepConfig>,
    #[serde(default)]
    pub prepared_inputs: Option<PreparedInputsConfig>,
    #[serde(default)]
    pub kite_bin_path: Option<String>,
    #[serde(default)]
    pub compute_device: Option<ComputeDevice>,
    #[serde(default)]
    pub output_path: Option<String>,
    #[serde(default)]
    pub ort_dylib_path: Option<String>,
    #[serde(default)]
    pub cuda_visible_devices: Option<String>,
    #[serde(default)]
    pub cnn_model_dir: Option<String>,
    #[serde(default)]
    pub mmff94_data_path: Option<String>,
    #[serde(default)]
    pub timeout_secs: Option<u64>,
}

/// Host hardware calibration summary produced by `kite calibrate`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexCalibrationReport {
    pub kite_version: String,
    pub saved_path: String,
    pub logical_cpus: usize,
    pub cnn_device: String,
    #[serde(default)]
    pub cuda_fallback_reason: Option<String>,
    #[serde(default)]
    pub recommended_resources: Vec<u32>,
    pub cnn_smoke_seconds: f64,
}

/// Request payload for `kite score` or `kite score-reference`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexScoreRequest {
    pub complex_id: String,
    #[serde(default)]
    pub mode: ApexScoreMode,
    #[serde(default)]
    pub ligand_id: Option<String>,
    #[serde(default)]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default)]
    pub poses_sdf: Option<InlineFilePayload>,
    #[serde(default)]
    pub receptor_pdbqt: Option<InlineFilePayload>,
    #[serde(default)]
    pub prep: PrepConfig,
    #[serde(default)]
    pub runtime: RuntimeConfig,
    #[serde(default)]
    pub kite_bin_path: Option<String>,
}

/// Per-pose 3-CNN rescore result returned by `kite score` / `kite score-reference`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexScoredPose {
    pub pose_index: usize,
    pub cnn_score: f32,
    pub cnn_affinity_pk: f32,
    #[serde(default)]
    pub model_scores: BTreeMap<String, f32>,
    #[serde(default)]
    pub model_affinities_pk: BTreeMap<String, f32>,
}

/// Complete report returned by `kite score` / `kite score-reference`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexScoreReport {
    pub operation: String,
    pub receptor_typing: String,
    pub cnn_device: String,
    #[serde(default)]
    pub cuda_fallback_reason: Option<String>,
    #[serde(default)]
    pub models: Vec<String>,
    pub pose_count: usize,
    #[serde(default)]
    pub poses: Vec<ApexScoredPose>,
    #[serde(default)]
    pub raw_json: String,
}

/// Request payload for `kite type-raw`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexTypeRawRequest {
    pub complex_id: String,
    #[serde(default)]
    pub ligand_id: Option<String>,
    #[serde(default)]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default)]
    pub poses_sdf: Option<InlineFilePayload>,
    #[serde(default)]
    pub receptor_pdbqt: Option<InlineFilePayload>,
    #[serde(default)]
    pub prep: PrepConfig,
    #[serde(default)]
    pub runtime: RuntimeConfig,
    #[serde(default)]
    pub kite_bin_path: Option<String>,
}

/// Per-pose 28-channel voxel typing summary from `kite type-raw`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexTypeRawPoseSummary {
    pub pose_index: usize,
    pub ligand_atom_count: usize,
    pub center: [f32; 3],
    #[serde(default)]
    pub receptor_channel_counts: BTreeMap<String, usize>,
    #[serde(default)]
    pub ligand_channel_counts: BTreeMap<String, usize>,
}

/// Summary report + downloadable raw JSON for `kite type-raw`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexTypeRawReport {
    pub pose_count: usize,
    pub receptor_atom_count: usize,
    #[serde(default)]
    pub poses: Vec<ApexTypeRawPoseSummary>,
    #[serde(default)]
    pub raw_json: String,
}

/// Request payload for `kite verify-scores`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexVerifyScoresRequest {
    pub expected_json: String,
    pub actual_json: String,
    #[serde(default)]
    pub max_score_diff: Option<f64>,
    #[serde(default)]
    pub max_affinity_diff: Option<f64>,
    #[serde(default)]
    pub kite_bin_path: Option<String>,
}

/// Parity comparison outcome returned by `kite verify-scores`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ApexVerifyScoresReport {
    pub verified: bool,
    #[serde(default)]
    pub pose_count: Option<usize>,
    #[serde(default)]
    pub max_score_diff: Option<f64>,
    #[serde(default)]
    pub max_affinity_diff: Option<f64>,
    pub message: String,
    #[serde(default)]
    pub raw_json: String,
}

/// Request payload for `kite cite`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApexCiteRequest {
    #[serde(default)]
    pub mode: Option<KiteProfile>,
    #[serde(default)]
    pub kite_bin_path: Option<String>,
}

/// Formatted citation response from `kite cite`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApexCiteResponse {
    #[serde(default)]
    pub mode: Option<String>,
    pub text: String,
}

/// Request payload for `kite licenses`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApexLicensesRequest {
    #[serde(default)]
    pub full: bool,
    #[serde(default)]
    pub kite_bin_path: Option<String>,
}

/// Open-source license inventory response from `kite licenses`.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct ApexLicensesResponse {
    pub full: bool,
    pub text: String,
}

/// Incremental progress update streamed during external docking execution.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DockingProgressEvent {
    pub percent: u8,
    pub stage: String,
    pub elapsed_ms: u64,
    #[serde(default)]
    pub detail: Option<String>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::affinity::{AffinityMsaMode, AffinityMode, HybridConsensusSummary};

    #[test]
    fn docking_and_interaction_proto_types_serde_round_trip() {
        let grid_box = GridBox {
            center: [14.878, 16.836, 17.241],
            size: [23.899, 21.566, 16.798],
            padding_angstrom: 4.0,
        };
        let prep = ReceptorPrepReport {
            complex_id: "2HYY".to_string(),
            protein_atoms: 2073,
            ligand_atoms: 37,
            water_count: 51,
            metal_cofactors: vec![],
            warnings: vec!["Receptor clean".to_string()],
            ..Default::default()
        };
        let prep_dbg = format!("{prep:?}");
        assert!(prep_dbg.contains("2HYY"));

        let row = InteractionRow {
            kind: InteractionKind::HydrogenBond,
            chain: "A".to_string(),
            res_seq: 318,
            ins_code: String::new(),
            res_name: "MET".to_string(),
            protein_atom: "N".to_string(),
            ligand_atom: "N3".to_string(),
            distance_angstrom: 2.94,
        };
        assert_eq!(row.clone().kind, InteractionKind::HydrogenBond);

        let spec = DockingJobSpec {
            complex_id: "2HYY".to_string(),
            grid_box: grid_box.clone(),
            num_modes: 9,
            exhaustiveness: 8,
            seed: 42,
            ..Default::default()
        };
        assert_eq!(spec.clone().num_modes, 9);

        let result = DockingJobResult {
            run_id: 101,
            complex_id: "2HYY".to_string(),
            engine_mode: "kite-preview-scorer".to_string(),
            grid_box,
            ligand_centroid: [14.25, 15.28, 17.63],
            poses: vec![DockingPoseRow {
                pose_id: 1,
                affinity_kcal: -11.2,
                rmsd_lb: 0.0,
                rmsd_ub: 0.0,
                ligand_efficiency: 0.25,
                hbond_count: 5,
                coords_centered: vec![0.0, 0.0, 0.0],
                ..Default::default()
            }],
            ..Default::default()
        };
        assert_eq!(result.clone().poses.len(), 1);
        assert_eq!(prep.clone().water_count, 51);
    }

    #[test]
    fn external_apex_cli_proto_types_construct_and_clone() {
        let spec = DockingJobSpec {
            complex_id: "3HTB".to_string(),
            ligand_id: Some("lig_001".to_string()),
            pipeline: ApexPipeline::GninaOriginal,
            num_modes: 15,
            export_all_poses: true,
            runtime: RuntimeConfig {
                compute_device: ComputeDevice::Cuda,
                ..Default::default()
            },
            prepared_inputs: PreparedInputsConfig {
                vina_receptor_pdbqt: Some(InlineFilePayload {
                    filename: "rec.pdbqt".to_string(),
                    content: "ATOM ...\n".to_string(),
                }),
                pass_cnn_receptor_pdb: true,
                ..Default::default()
            },
            execution: ExecutionConfig {
                pocket_format: PocketFormat::ConfigTxt,
                timeout_secs: 900,
                ..Default::default()
            },
            ..Default::default()
        };
        assert_eq!(spec.clone().pipeline, ApexPipeline::GninaOriginal);
        assert!(spec.export_all_poses);

        let caps = DockingCapabilities::default();
        assert!(!caps.builtin_apex);
        assert_eq!(caps.profiles.len(), 4);
        assert_eq!(
            caps.pipelines,
            vec![
                "dock",
                "dock_native",
                "gnina_original",
                "vina",
                "qvina2",
                "qvina_w",
                "smina",
                "gnina_standalone",
                "autodock_gpu"
            ]
        );

        let doctor = ApexDoctorReport {
            binary_path: "kite.exe".to_string(),
            version: "1.0.0-alpha.5.standalone.3".to_string(),
            os: "windows".to_string(),
            arch: "x86_64".to_string(),
            logical_cpus: 16,
            default_cpu_resource_percentage: 80,
            default_cpu_workers: 12,
            requested_device: "auto".to_string(),
            cnn_device: "cpu".to_string(),
            cuda_build_enabled: true,
            onnx_runtime: None,
            cnn_smoke_passed: true,
            cuda_fallback_reason: Some("CUDA EP unavailable".to_string()),
            error: None,
            cnn_models: vec!["dense_1_3".to_string()],
            cnn_smoke_poses: 1,
            status: "ok".to_string(),
            ..Default::default()
        };
        assert_eq!(doctor.clone().cnn_device, "cpu");

        let score_report = ApexScoreReport {
            operation: "score".to_string(),
            receptor_typing: "pdb".to_string(),
            cnn_device: "cpu".to_string(),
            cuda_fallback_reason: None,
            models: vec!["dense_1_3".to_string()],
            pose_count: 1,
            poses: vec![ApexScoredPose {
                pose_index: 1,
                cnn_score: 0.88,
                cnn_affinity_pk: 6.4,
                model_scores: BTreeMap::from([("dense_1_3".to_string(), 0.88)]),
                model_affinities_pk: BTreeMap::from([("dense_1_3".to_string(), 6.4)]),
            }],
            raw_json: "{}".to_string(),
        };
        assert_eq!(score_report.clone().poses[0].cnn_score, 0.88);

        let cal = ApexCalibrationReport::default();
        let tr = ApexTypeRawReport::default();
        let vs = ApexVerifyScoresReport::default();
        let cite = ApexCiteResponse::default();
        let lic = ApexLicensesResponse::default();
        assert_eq!(cal.recommended_resources.len(), 0);
        assert_eq!(tr.pose_count, 0);
        assert!(!vs.verified);
        assert_eq!(cite.text, "");
        assert!(!lic.full);
    }

    #[test]
    fn apex_plus_and_affinity_docking_round_trip() {
        for raw in ["\"apex+\"", "\"apex_plus\"", "\"apex-plus\""] {
            let parsed: KiteProfile = serde_json::from_str(raw).expect("KiteProfile deserialize");
            assert_eq!(parsed, KiteProfile::ApexPlus);
        }
        assert_eq!(KiteProfile::ApexPlus.as_cli_str(), Some("apex+"));

        let spec = DockingJobSpec {
            complex_id: "2HYY".to_string(),
            profile: KiteProfile::ApexPlus,
            affinity: Some(AffinityConfig {
                enabled: true,
                mode: AffinityMode::Hybrid,
                top_k: Some(5),
                msa_mode: AffinityMsaMode::QueryOnly,
                ignore_hetatm: true,
                no_augment: false,
                ..Default::default()
            }),
            ..Default::default()
        };
        let spec_json = serde_json::to_string(&spec).expect("spec serialize");
        let spec_back: DockingJobSpec =
            serde_json::from_str(&spec_json).expect("spec deserialize");
        assert_eq!(spec_back, spec);

        let result = DockingJobResult {
            run_id: 77,
            complex_id: "2HYY".to_string(),
            profile: KiteProfile::ApexPlus,
            hybrid_extra_pose_count: 1,
            poses: vec![DockingPoseRow {
                pose_id: 11,
                affinity_kcal: -9.8,
                source_engine: "qvina2".to_string(),
                engine_rank: 1,
                cnn_rank: Some(12),
                is_redock_success: Some(true),
                pose_origin: PoseOrigin::AppendedHybridCandidate,
                hybrid_slot: Some(1),
                hybrid_role: Some("physical_anchor".to_string()),
                source_pose_tag: Some("qvina2_pose_1_cnnRank12".to_string()),
                boltz2_affinity: Some(PoseAffinityMetrics {
                    affinity_rank: 1,
                    input_pose_rank: 1,
                    s_rank: 0.72,
                    y_hat_log10_um: -0.95,
                    est_pk: 6.95,
                    p_bind: 0.91,
                    in_anchor_basin: true,
                    ..Default::default()
                }),
                ..Default::default()
            }],
            artifacts: Some(ApexRunArtifacts {
                affinity_summary_json: Some("affinity_summary.json".to_string()),
                affinity_results_csv: Some("affinity_results.csv".to_string()),
                hybrid_candidates_sdf: Some("hybrid_candidates.sdf".to_string()),
                ..Default::default()
            }),
            boltz2_affinity: Some(Boltz2AffinityRunSummary {
                affinity_mode: AffinityMode::Hybrid,
                poses_source_file: "hybrid_candidates.sdf".to_string(),
                hybrid_consensus: Some(HybridConsensusSummary::default()),
                ..Default::default()
            }),
            ..Default::default()
        };
        let res_json = serde_json::to_string(&result).expect("result serialize");
        let res_back: DockingJobResult =
            serde_json::from_str(&res_json).expect("result deserialize");
        assert_eq!(res_back, result);
        assert_eq!(res_back.poses[0].is_redock_success, Some(true));

        let doctor = ApexDoctorReport {
            binary_tier: ApexBinaryTier::ApexPlusAffinity,
            apex_plus_enabled: true,
            boltz2_gpu: Some(Boltz2GpuEngineInfo {
                device: "cuda:0".to_string(),
                payload_mb: 517.2,
                has_affinity_heads: true,
                has_structure_diffusion: true,
                cold_ready_s: 3.1,
                vram_used_mib: Some(2650.0),
                vram_total_mib: Some(12288.0),
            }),
            ..Default::default()
        };
        let doc_json = serde_json::to_string(&doctor).expect("doctor serialize");
        let doc_back: ApexDoctorReport =
            serde_json::from_str(&doc_json).expect("doctor deserialize");
        assert_eq!(doc_back, doctor);
    }
}
