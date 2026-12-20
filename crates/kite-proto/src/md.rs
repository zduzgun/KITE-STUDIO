use serde::{Deserialize, Serialize};

use crate::docking::default_true;

fn default_one_usize() -> usize {
    1
}

fn default_sasa_max_samples() -> usize {
    80
}

fn default_hbond_cutoff() -> f32 {
    3.5
}

fn default_metal_cutoff() -> f32 {
    2.8
}

fn default_cluster_cutoff() -> f32 {
    1.5
}

fn default_fel_temp_k() -> f32 {
    300.0
}

fn default_score_samples() -> usize {
    12
}

/// Supported topology and trajectory file formats for Phase 3 MD analysis.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MdFormat {
    #[default]
    Xtc,
    Dcd,
    Pdb,
    Gro,
}

/// Structural alignment basis applied to trajectory frames prior to RMSD/RMSF calculation.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MdAlignMode {
    #[default]
    Ca,
    Backbone,
    None,
}

/// Export table kind for MD CSV / PDB generation.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MdExportKind {
    #[default]
    TimeSeries,
    Rmsf,
    Contacts,
    InteractionTimeline,
    Pca,
    Clusters,
    ClusterMedoidsPdb,
    Dssp,
    Dccm,
    BindingEnergy,
}

/// Non-covalent interaction category tracked per residue across MD trajectory frames (Maestro SID parity).
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MdInteractionKind {
    #[default]
    Hbond,
    Hydrophobic,
    SaltBridge,
    PiStacking,
    HalogenBond,
    Metal,
    WaterBridge,
}

/// Bitmask constants matching `MdResidueInteractionOccupancy::timeline_bitmasks`.
pub const MD_INTER_BIT_HBOND: u8 = 1 << 0;
pub const MD_INTER_BIT_HYDROPHOBIC: u8 = 1 << 1;
pub const MD_INTER_BIT_SALT_BRIDGE: u8 = 1 << 2;
pub const MD_INTER_BIT_PI_STACKING: u8 = 1 << 3;
pub const MD_INTER_BIT_HALOGEN_BOND: u8 = 1 << 4;
pub const MD_INTER_BIT_METAL: u8 = 1 << 5;
pub const MD_INTER_BIT_WATER_BRIDGE: u8 = 1 << 6;

/// Custom geometric collective variable kind measured across MD trajectory frames.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MdGeometryKind {
    #[default]
    Distance,
    Angle,
    Dihedral,
}

/// Flexible selector resolving a single solute atom for MD distance/angle/dihedral time series.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct MdAtomSelector {
    #[serde(default)]
    pub solute_index: Option<usize>,
    #[serde(default)]
    pub chain: Option<String>,
    #[serde(default)]
    pub res_seq: Option<i32>,
    #[serde(default)]
    pub res_name: Option<String>,
    #[serde(default)]
    pub atom_name: Option<String>,
}

/// Auto-suggested geometric measurement preset derived from Frame 0 topology & contacts.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MdGeometryPreset {
    pub id: String,
    pub label: String,
    pub kind: MdGeometryKind,
    pub atoms: Vec<MdAtomSelector>,
}

/// Request to compute a custom Distance (2 atoms), Angle (3 atoms), or Dihedral (4 atoms) time series.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MdGeometrySeriesRequest {
    pub session_id: String,
    pub kind: MdGeometryKind,
    pub atoms: Vec<MdAtomSelector>,
    #[serde(default)]
    pub label: Option<String>,
    #[serde(default)]
    pub align_mode: MdAlignMode,
    #[serde(default)]
    pub start_frame: usize,
    #[serde(default)]
    pub end_frame: Option<usize>,
    #[serde(default = "default_one_usize")]
    pub stride: usize,
}

/// One frame sample of a custom MD geometric collective variable.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdGeometryPoint {
    pub frame_index: usize,
    pub time_ps: f32,
    pub value: f32,
}

/// One bin in a normalized distribution histogram for an MD collective variable.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdHistogramBin {
    pub bin_start: f32,
    pub bin_end: f32,
    pub count: usize,
    pub fraction: f32,
}

/// Complete time-series, summary statistics, and distribution histogram for a custom MD geometry monitor.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdGeometrySeriesReport {
    pub session_id: String,
    pub label: String,
    pub kind: MdGeometryKind,
    pub unit: String,
    #[serde(default)]
    pub resolved_atoms: Vec<String>,
    pub mean: f32,
    pub std_dev: f32,
    pub min: f32,
    pub max: f32,
    pub median: f32,
    pub compute_ms: u32,
    #[serde(default)]
    pub histogram: Vec<MdHistogramBin>,
    #[serde(default)]
    pub points: Vec<MdGeometryPoint>,
}

/// Request to open an MD topology + trajectory file pair from disk for streaming analysis.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdOpenRequest {
    pub topology_path: String,
    #[serde(default)]
    pub trajectory_path: Option<String>,
    #[serde(default = "default_true")]
    pub strip_solvent: bool,
    #[serde(default)]
    pub ligand_res: Option<String>,
    /// When `strip_solvent` is true, optionally retain water residues within this radius (Å) of the ligand in Frame 0.
    #[serde(default)]
    pub keep_pocket_waters_angstrom: Option<f32>,
}

/// Request to open an in-memory MD session from uploaded topology and base64-encoded trajectory bytes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdUploadRequest {
    pub topology_filename: String,
    pub topology_content: String,
    #[serde(default)]
    pub trajectory_filename: Option<String>,
    #[serde(default)]
    pub trajectory_base64: Option<String>,
    #[serde(default = "default_true")]
    pub strip_solvent: bool,
    #[serde(default)]
    pub ligand_res: Option<String>,
    #[serde(default)]
    pub keep_pocket_waters_angstrom: Option<f32>,
}

/// Metadata summary returned when an MD trajectory session is opened.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdSessionSummary {
    pub session_id: String,
    pub title: String,
    pub topology_format: MdFormat,
    pub trajectory_format: MdFormat,
    pub total_atoms: usize,
    pub solute_atoms: usize,
    pub protein_atoms: usize,
    pub ligand_atoms: usize,
    pub metal_atoms: usize,
    pub solvent_stripped: bool,
    pub frame_count: usize,
    pub start_time_ps: f32,
    pub end_time_ps: f32,
    pub dt_ps: f32,
    pub has_box: bool,
    #[serde(default)]
    pub chain_ids: Vec<String>,
    #[serde(default)]
    pub ligand_res: Option<String>,
    #[serde(default)]
    pub metal_labels: Vec<String>,
    #[serde(default)]
    pub has_solvent_waters: bool,
    #[serde(default)]
    pub geometry_presets: Vec<MdGeometryPreset>,
}

/// Configuration for running quantitative MD trajectory analysis in Rust.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdAnalyzeRequest {
    pub session_id: String,
    #[serde(default)]
    pub align_mode: MdAlignMode,
    #[serde(default)]
    pub reference_frame: usize,
    #[serde(default = "default_one_usize")]
    pub stride: usize,
    #[serde(default)]
    pub start_frame: usize,
    #[serde(default)]
    pub end_frame: Option<usize>,
    #[serde(default = "default_true")]
    pub compute_sasa: bool,
    #[serde(default = "default_sasa_max_samples")]
    pub sasa_max_samples: usize,
    #[serde(default = "default_hbond_cutoff")]
    pub hbond_cutoff_angstrom: f32,
    #[serde(default = "default_metal_cutoff")]
    pub metal_cutoff_angstrom: f32,
    /// Compute Faz B conformational dynamics (PCA/FEL, GROMOS RMSD Clustering, DCCM, DSSP timeline).
    #[serde(default = "default_true")]
    pub compute_advanced_dynamics: bool,
    /// GROMOS RMSD clustering cutoff in Å (default 1.5 Å).
    #[serde(default = "default_cluster_cutoff")]
    pub cluster_cutoff_angstrom: f32,
    /// Temperature in Kelvin for Free Energy Landscape ΔG = -kB·T·ln(P/Pmax) (default 300 K).
    #[serde(default = "default_fel_temp_k")]
    pub fel_temperature_k: f32,
}

impl Default for MdAnalyzeRequest {
    fn default() -> Self {
        Self {
            session_id: String::new(),
            align_mode: MdAlignMode::Ca,
            reference_frame: 0,
            stride: 1,
            start_frame: 0,
            end_frame: None,
            compute_sasa: true,
            sasa_max_samples: 80,
            hbond_cutoff_angstrom: 3.5,
            metal_cutoff_angstrom: 2.8,
            compute_advanced_dynamics: true,
            cluster_cutoff_angstrom: 1.5,
            fel_temperature_k: 300.0,
        }
    }
}

/// Per-frame time-series metrics emitted by pure-Rust MD trajectory analysis.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdFrameMetricPoint {
    pub frame_index: usize,
    pub step: i32,
    pub time_ps: f32,
    pub backbone_rmsd_angstrom: f32,
    #[serde(default)]
    pub ligand_rmsd_angstrom: Option<f32>,
    pub rg_angstrom: f32,
    #[serde(default)]
    pub total_sasa_angstrom2: Option<f32>,
    #[serde(default)]
    pub buried_sasa_angstrom2: Option<f32>,
    pub hbond_count: u32,
    pub metal_coord_count: u32,
}

/// Per-residue C-alpha root-mean-square fluctuation over the aligned trajectory.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdRmsfPoint {
    pub chain: String,
    pub res_seq: i32,
    pub res_name: String,
    pub code1: String,
    pub rmsf_angstrom: f32,
    pub is_pocket: bool,
}

/// Persistent polar contact / hydrogen-bond occupancy across analyzed trajectory frames.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdHBondOccupancy {
    pub protein_chain: String,
    pub protein_res_seq: i32,
    pub protein_res_name: String,
    pub protein_atom: String,
    pub partner_label: String,
    pub partner_atom: String,
    pub is_ligand_contact: bool,
    pub occupancy_pct: f32,
    pub mean_distance_angstrom: f32,
    pub active_frames: usize,
    pub total_frames: usize,
}

/// Per-donor statistics for a catalytic or structural metal center over MD frames.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdMetalDonorOccupancy {
    pub donor_label: String,
    pub donor_atom: String,
    pub occupancy_pct: f32,
    pub mean_distance_angstrom: f32,
    pub min_distance_angstrom: f32,
    pub max_distance_angstrom: f32,
}

/// Coordination-number trajectory and persistent donor table for one metal ion.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdMetalCoordinationSeries {
    pub metal_label: String,
    pub element: String,
    pub mean_coord_number: f32,
    #[serde(default)]
    pub coord_numbers: Vec<u32>,
    #[serde(default)]
    pub donors: Vec<MdMetalDonorOccupancy>,
}

/// Per-residue 7-class protein-ligand interaction occupancy and per-frame bitmask timeline (Maestro SID).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdResidueInteractionOccupancy {
    pub residue_key: String,
    pub chain: String,
    pub res_seq: i32,
    pub res_name: String,
    pub code1: String,
    pub hbond_pct: f32,
    pub hydrophobic_pct: f32,
    pub salt_bridge_pct: f32,
    pub pi_stacking_pct: f32,
    pub halogen_bond_pct: f32,
    pub metal_pct: f32,
    pub water_bridge_pct: f32,
    pub any_contact_pct: f32,
    pub total_fraction: f32,
    pub dominant_kind: MdInteractionKind,
    pub mean_min_distance_angstrom: f32,
    #[serde(default)]
    pub timeline_bitmasks: Vec<u8>,
}

/// Complete Maestro-SID-style interaction summary & residue-by-time matrix across analyzed MD frames.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MdInteractionTimelineSummary {
    #[serde(default)]
    pub water_bridge_enabled: bool,
    #[serde(default)]
    pub per_frame_total_contacts: Vec<u16>,
    #[serde(default)]
    pub residues: Vec<MdResidueInteractionOccupancy>,
}

/// One frame projected onto the top 3 Cα Principal Components (Å).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdPcaFramePoint {
    pub frame_index: usize,
    pub time_ps: f32,
    pub pc1: f32,
    pub pc2: f32,
    pub pc3: f32,
    #[serde(default)]
    pub cluster_id: u16,
}

/// Detected Free Energy Landscape local basin with representative minimum-energy frame.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdFelBasin {
    pub basin_id: u16,
    pub pc1: f32,
    pub pc2: f32,
    pub delta_g_kcal_mol: f32,
    pub population_pct: f32,
    pub representative_frame_index: usize,
    pub time_ps: f32,
}

/// Cα Principal Component Analysis & 2D Boltzmann Free Energy Landscape (ΔG = -kB·T·ln P).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MdPcaFelReport {
    #[serde(default)]
    pub explained_variance_pct: Vec<f32>,
    pub pc1_min: f32,
    pub pc1_max: f32,
    pub pc2_min: f32,
    pub pc2_max: f32,
    pub fel_grid_size: usize,
    pub temperature_k: f32,
    pub max_delta_g_kcal_mol: f32,
    /// Row-major `fel_grid_size × fel_grid_size` free energy values in kcal/mol (`None` = unpopulated).
    #[serde(default)]
    pub fel_grid_kcal_mol: Vec<Option<f32>>,
    #[serde(default)]
    pub basins: Vec<MdFelBasin>,
    #[serde(default)]
    pub frames: Vec<MdPcaFramePoint>,
}

/// Summary statistics and medoid snapshot for one GROMOS RMSD conformational cluster.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdClusterSummary {
    pub cluster_id: u16,
    pub size: usize,
    pub population_pct: f32,
    pub medoid_frame_index: usize,
    pub medoid_time_ps: f32,
    pub mean_intra_rmsd_angstrom: f32,
}

/// Daura (1999) GROMOS RMSD conformational clustering across MD trajectory frames.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MdClusteringReport {
    pub algorithm: String,
    pub cutoff_angstrom: f32,
    pub total_frames: usize,
    pub sampled_frames: usize,
    #[serde(default)]
    pub clusters: Vec<MdClusterSummary>,
    /// Cluster ID (1-based; 0 = singleton/unassigned tail) for every analyzed frame slot.
    #[serde(default)]
    pub frame_cluster_ids: Vec<u16>,
}

/// One strongly correlated or anti-correlated Cα residue pair from the DCCM.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdDccmPair {
    pub res_i_label: String,
    pub res_j_label: String,
    pub res_i_key: String,
    pub res_j_key: String,
    pub corr: f32,
}

/// Dynamic Cross-Correlation Matrix (C_ij ∈ [-1, +1]) across Cα displacement vectors.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MdDccmReport {
    pub grid_size: usize,
    #[serde(default)]
    pub residue_labels: Vec<String>,
    #[serde(default)]
    pub residue_keys: Vec<String>,
    /// Row-major `grid_size × grid_size` normalized correlation values in `[-1, +1]`.
    #[serde(default)]
    pub matrix: Vec<f32>,
    #[serde(default)]
    pub top_correlated: Vec<MdDccmPair>,
    #[serde(default)]
    pub top_anticorrelated: Vec<MdDccmPair>,
}

/// Per-frame Kabsch-Sander DSSP secondary-structure composition percentages.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdDsspFrameSummary {
    pub frame_index: usize,
    pub time_ps: f32,
    pub helix_pct: f32,
    pub sheet_pct: f32,
    pub turn_pct: f32,
    pub coil_pct: f32,
}

/// Per-residue DSSP stability summary and transition count across the MD trajectory.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdDsspResidueSummary {
    pub residue_key: String,
    pub res_name: String,
    pub chain: String,
    pub res_seq: i32,
    pub helix_pct: f32,
    pub sheet_pct: f32,
    pub turn_pct: f32,
    pub coil_pct: f32,
    pub transitions: u32,
}

/// Time-resolved Kabsch-Sander (1983) DSSP secondary structure timeline (`H/G/I/E/B/T/S/C`).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MdDsspTimelineReport {
    #[serde(default)]
    pub residue_labels: Vec<String>,
    #[serde(default)]
    pub residue_keys: Vec<String>,
    #[serde(default)]
    pub frame_indices: Vec<usize>,
    #[serde(default)]
    pub frame_times_ps: Vec<f32>,
    /// One ASCII string per residue (length = `frame_indices.len()`), chars in `H,G,I,E,B,T,S,C`.
    #[serde(default)]
    pub matrix_codes: Vec<String>,
    #[serde(default)]
    pub frame_summaries: Vec<MdDsspFrameSummary>,
    pub mean_helix_pct: f32,
    pub mean_sheet_pct: f32,
    pub mean_turn_pct: f32,
    pub mean_coil_pct: f32,
    #[serde(default)]
    pub dynamic_residues: Vec<MdDsspResidueSummary>,
}

/// Scoring engine used to evaluate protein-ligand binding energy along MD trajectory snapshots.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MdBindingScoreEngine {
    #[default]
    BuiltInVinaEmpirical,
    KiteApex,
    AutoDockVina,
}

/// Request to score binding energy across uniformly sampled frames or GROMOS cluster medoids.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MdBindingEnergyRequest {
    pub session_id: String,
    #[serde(default)]
    pub engine: MdBindingScoreEngine,
    #[serde(default = "default_score_samples")]
    pub sample_count: usize,
    #[serde(default)]
    pub use_cluster_medoids: bool,
    #[serde(default)]
    pub align_mode: MdAlignMode,
}

/// Single MD snapshot binding energy score and Vina empirical decomposition.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdBindingEnergyPoint {
    pub frame_index: usize,
    pub time_ps: f32,
    #[serde(default)]
    pub cluster_id: Option<u16>,
    pub score_kcal_mol: f32,
    #[serde(default)]
    pub cnn_score: Option<f32>,
    #[serde(default)]
    pub cnn_affinity_pk: Option<f32>,
    #[serde(default)]
    pub gauss1: f32,
    #[serde(default)]
    pub gauss2: f32,
    #[serde(default)]
    pub repulsion: f32,
    #[serde(default)]
    pub hydrophobic: f32,
    #[serde(default)]
    pub hbond: f32,
    #[serde(default)]
    pub metal_term: f32,
}

/// Trajectory binding energy time series across sampled MD snapshots.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MdBindingEnergyReport {
    pub session_id: String,
    pub engine_label: String,
    pub mean_kcal_mol: f32,
    pub std_kcal_mol: f32,
    pub min_kcal_mol: f32,
    pub max_kcal_mol: f32,
    pub best_frame_index: usize,
    pub best_time_ps: f32,
    #[serde(default)]
    pub mean_cnn_pk: Option<f32>,
    pub compute_ms: u32,
    #[serde(default)]
    pub points: Vec<MdBindingEnergyPoint>,
}

/// Single thermodynamic property curve parsed from GROMACS `.edr` or `.xvg`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdThermodynamicsSeries {
    pub name: String,
    pub unit: String,
    pub mean: f32,
    pub std_dev: f32,
    pub min: f32,
    pub max: f32,
    #[serde(default)]
    pub values: Vec<f32>,
}

/// Parsed GROMACS `.edr` / `.xvg` energy, temperature, and pressure time series.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MdThermodynamicsReport {
    pub filename: String,
    pub format: String,
    pub frame_count: usize,
    #[serde(default)]
    pub times_ps: Vec<f32>,
    #[serde(default)]
    pub series: Vec<MdThermodynamicsSeries>,
}

/// Request to parse a GROMACS `.edr` or `.xvg` file from disk or base64 payload.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct MdThermodynamicsRequest {
    #[serde(default)]
    pub path: Option<String>,
    #[serde(default)]
    pub filename: Option<String>,
    #[serde(default)]
    pub content_base64: Option<String>,
}

/// One MD run entry submitted for multi-replica or Apo-vs-Holo ensemble comparison.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdCompareRunInput {
    pub run_id: String,
    pub label: String,
    #[serde(default)]
    pub role: String,
    pub report: MdAnalysisReport,
}

/// Ensemble Mean ± SD time point across multiple MD runs.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdCompareEnsemblePoint {
    pub time_ps: f32,
    pub mean: f32,
    pub std_dev: f32,
    pub min: f32,
    pub max: f32,
}

/// Per-residue ΔRMSF (`target − base`, e.g., Holo − Apo) flexibility difference.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdDeltaRmsfPoint {
    pub residue_key: String,
    pub chain: String,
    pub res_seq: i32,
    pub res_name: String,
    pub base_rmsf: f32,
    pub target_rmsf: f32,
    pub delta_rmsf: f32,
    pub is_pocket: bool,
}

/// Summary row for one run inside a multi-replica / Apo-Holo comparison table.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdCompareRunStats {
    pub run_id: String,
    pub label: String,
    pub role: String,
    pub analyzed_frames: usize,
    pub mean_bb_rmsd: f32,
    pub std_bb_rmsd: f32,
    #[serde(default)]
    pub mean_lig_rmsd: Option<f32>,
    pub mean_rg: f32,
    #[serde(default)]
    pub mean_sasa: Option<f32>,
    pub top_hbond_pct: f32,
}

/// Request to compare 2–6 MD runs (replicas or Apo vs. Holo).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdComparisonRequest {
    pub runs: Vec<MdCompareRunInput>,
    #[serde(default)]
    pub base_run_id: Option<String>,
    #[serde(default)]
    pub target_run_id: Option<String>,
}

/// Aggregate multi-replica Mean ± SD envelope and per-residue ΔRMSF comparison report.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MdComparisonReport {
    #[serde(default)]
    pub runs: Vec<MdCompareRunStats>,
    #[serde(default)]
    pub rmsd_ensemble: Vec<MdCompareEnsemblePoint>,
    #[serde(default)]
    pub rg_ensemble: Vec<MdCompareEnsemblePoint>,
    pub delta_rmsf_base_label: String,
    pub delta_rmsf_target_label: String,
    #[serde(default)]
    pub delta_rmsf: Vec<MdDeltaRmsfPoint>,
}

/// Aggregate quantitative MD trajectory analysis report returned by `kite-md`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdAnalysisReport {
    pub session_id: String,
    pub align_mode: MdAlignMode,
    pub reference_frame: usize,
    pub analyzed_frames: usize,
    pub total_frames: usize,
    pub stride: usize,
    pub mean_backbone_rmsd_angstrom: f32,
    pub max_backbone_rmsd_angstrom: f32,
    #[serde(default)]
    pub mean_ligand_rmsd_angstrom: Option<f32>,
    #[serde(default)]
    pub max_ligand_rmsd_angstrom: Option<f32>,
    pub mean_rg_angstrom: f32,
    #[serde(default)]
    pub mean_sasa_angstrom2: Option<f32>,
    #[serde(default)]
    pub mean_buried_sasa_angstrom2: Option<f32>,
    pub compute_ms: u32,
    #[serde(default)]
    pub frames: Vec<MdFrameMetricPoint>,
    #[serde(default)]
    pub rmsf: Vec<MdRmsfPoint>,
    #[serde(default)]
    pub hbonds: Vec<MdHBondOccupancy>,
    #[serde(default)]
    pub metals: Vec<MdMetalCoordinationSeries>,
    #[serde(default)]
    pub interaction_timeline: Option<MdInteractionTimelineSummary>,
    #[serde(default)]
    pub pca_fel: Option<MdPcaFelReport>,
    #[serde(default)]
    pub clustering: Option<MdClusteringReport>,
    #[serde(default)]
    pub dccm: Option<MdDccmReport>,
    #[serde(default)]
    pub dssp_timeline: Option<MdDsspTimelineReport>,
    /// Applied 0-based inclusive start frame for provenance verification (`KS-36`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub start_frame: Option<usize>,
    /// Applied 0-based exclusive end frame (`None` = trajectory end) (`KS-36`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub end_frame: Option<usize>,
    /// Whether Shrake–Rupley SASA was requested for this report (`KS-36`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub compute_sasa: Option<bool>,
    /// Applied SASA frame sampling cap (`KS-36`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sasa_max_samples: Option<usize>,
    /// Applied hydrogen-bond distance cutoff in Å (`KS-36`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub hbond_cutoff_angstrom: Option<f32>,
    /// Applied metal coordination cutoff in Å (`KS-36`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub metal_cutoff_angstrom: Option<f32>,
    /// Applied GROMOS RMSD clustering cutoff in Å (`KS-36`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cluster_cutoff_angstrom: Option<f32>,
    /// Applied FEL Boltzmann temperature in Kelvin (`KS-36`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fel_temperature_k: Option<f32>,
    /// Monotonic session-scoped report revision stamped by `MdSession` for export coherence (`KS-39`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub report_revision: Option<u64>,
}
