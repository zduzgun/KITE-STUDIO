// SPDX-License-Identifier: Apache-2.0
//! Protocol contracts for KITE Studio discovery & structural engineering modules:
//! 1. In-Silico Point Mutation & Alanine/Resistance Scanning Lab
//! 2. Cryptic & Allosteric Pocket Hunter + Druggability
//! 3. In-Pocket MedChem R-Group Explorer & ADMET
//! 4. MD Ensemble Docking & 3D Dynamic Pharmacophore
//! 5. Surface Property Fields (ESP/MLP/pLDDT) & Live Online DB Hub

use serde::{Deserialize, Serialize};

use crate::docking::InteractionRow;

/// Explicit ligand target selection mode for structural analysis requests (`KS-92`).
///
/// Backward compatibility: omitting this field (`None`, equivalent to [`LigandTargetMode::Auto`])
/// preserves legacy API semantics where empty `ligand_id` + empty `centered_ligand_coords`
/// resolves to the complex's bound crystal ligand when present, or apo otherwise.
/// Passing [`LigandTargetMode::None`] (e.g., failed/0-pose batch row or cleared pose) or
/// [`LigandTargetMode::Apo`] guarantees Rust NEVER silently falls back to `complex.ligand_atoms`.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LigandTargetMode {
    /// Legacy omitted default: `ligand_id`/`centered_ligand_coords` if present, else bound crystal, else apo.
    #[default]
    Auto,
    /// Explicitly target the receptor's bound crystal ligand.
    Crystal,
    /// Explicitly target a docked/redocked pose (`centered_ligand_coords` required).
    Pose,
    /// Explicitly target a registered library ligand (`ligand_id` required).
    Library,
    /// Explicitly target a retained organic cofactor from receptor aux records (`S22-1`).
    /// Optional `ligand_id` selects a specific cofactor (e.g. `"ACO"` or `"ACO A:266"`).
    Cofactor,
    /// Explicitly NO active ligand target (e.g., failed/0-pose batch row on a crystal-bearing receptor).
    None,
    /// Explicitly apo receptor (no ligand target).
    Apo,
}

fn default_pocket_radius() -> f32 {
    5.0
}

fn default_scan_target_aa() -> String {
    "ALA".to_string()
}

/// Target residue & substitution identity for in-silico point mutation.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct PointMutationSpec {
    pub chain: String,
    pub res_seq: i32,
    #[serde(default)]
    pub ins_code: String,
    /// Target amino acid (3-letter e.g. `"ILE"` or 1-letter e.g. `"I"`).
    pub target_res_name: String,
}

/// Request payload for single-residue in-silico point mutation + ΔΔG resistance analysis.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PointMutationRequest {
    pub complex_id: String,
    pub mutation: PointMutationSpec,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    /// If true, registers the mutated structure into the active `SessionRegistry` for 3D loading or redocking.
    #[serde(default)]
    pub register_mutant_complex: bool,
    /// If true, includes the reconstructed mutant PDB text in the response payload.
    #[serde(default)]
    pub include_pdb: bool,
}

/// Breakdown of AutoDock Vina empirical intermolecular energy terms (kcal/mol).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MutationEnergyDecomposition {
    pub total_kcal_mol: f32,
    pub gauss1: f32,
    pub gauss2: f32,
    pub repulsion: f32,
    pub hydrophobic: f32,
    pub hbond: f32,
    pub metal: f32,
}

/// Atomic steric clash detected after mutating a binding-site side chain.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct StericClashContact {
    pub protein_chain: String,
    pub protein_res_seq: i32,
    pub protein_res_name: String,
    pub protein_atom: String,
    /// `"ligand"` or `"receptor"`.
    pub partner_kind: String,
    pub partner_label: String,
    pub distance_angstrom: f32,
    pub overlap_angstrom: f32,
    /// Crystal-frame Å coordinates of the mutated residue atom.
    pub atom_a_coords: [f32; 3],
    /// Crystal-frame Å coordinates of the clashing partner atom.
    pub atom_b_coords: [f32; 3],
}

/// Rebuilt heavy atom coordinate of a mutated side chain (crystal Å).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MutatedSidechainAtom {
    pub atom_name: String,
    pub elem: String,
    pub coords: [f32; 3],
}

/// Complete ΔΔG, clash, interaction diff, and rotamer report for an in-silico point mutation.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PointMutationReport {
    pub complex_id: String,
    pub mutation_label: String,
    pub short_label: String,
    pub chain: String,
    pub res_seq: i32,
    pub wt_res_name: String,
    pub wt_code1: String,
    pub mut_res_name: String,
    pub mut_code1: String,
    pub rotamer_rank: usize,
    pub rotamers_evaluated: usize,
    #[serde(default)]
    pub chi_angles_deg: Vec<f32>,
    pub wt_energy: MutationEnergyDecomposition,
    pub mutant_energy: MutationEnergyDecomposition,
    /// `mutant_energy.total_kcal_mol - wt_energy.total_kcal_mol` (positive = destabilizing / resistance).
    pub ddg_kcal_mol: f32,
    pub delta_hbond: f32,
    pub delta_hydrophobic: f32,
    pub delta_repulsion: f32,
    pub internal_clash_kcal_mol: f32,
    /// `"resistance_strong"` | `"destabilizing"` | `"neutral"` | `"stabilizing"`.
    pub classification: String,
    #[serde(default)]
    pub lost_interactions: Vec<InteractionRow>,
    #[serde(default)]
    pub gained_interactions: Vec<InteractionRow>,
    pub retained_interaction_count: usize,
    #[serde(default)]
    pub clashes: Vec<StericClashContact>,
    #[serde(default)]
    pub mutated_atoms: Vec<MutatedSidechainAtom>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub registered_complex_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mutant_pdb_text: Option<String>,
    pub compute_ms: u32,
}

/// Request payload for automated binding-pocket Alanine (or custom AA) hotspot scan.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AlanineScanRequest {
    pub complex_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    #[serde(default = "default_pocket_radius")]
    pub pocket_radius_angstrom: f32,
    #[serde(default = "default_scan_target_aa")]
    pub target_res_name: String,
}

impl Default for AlanineScanRequest {
    fn default() -> Self {
        Self {
            complex_id: String::new(),
            ligand_id: None,
            centered_ligand_coords: None,
            ligand_target_mode: None,
            pocket_radius_angstrom: default_pocket_radius(),
            target_res_name: default_scan_target_aa(),
        }
    }
}

/// Single residue hotspot row produced by [`AlanineScanReport`].
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AlanineScanResidueRow {
    pub chain: String,
    pub res_seq: i32,
    pub ins_code: String,
    pub wt_res_name: String,
    pub wt_code1: String,
    pub mut_res_name: String,
    pub mut_code1: String,
    pub mutation_label: String,
    pub min_ligand_dist_angstrom: f32,
    pub ddg_kcal_mol: f32,
    pub delta_hbond: f32,
    pub delta_hydrophobic: f32,
    pub delta_repulsion: f32,
    pub lost_contact_count: usize,
    pub gained_contact_count: usize,
    pub clash_count: usize,
    pub is_hotspot: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ca_coords: Option<[f32; 3]>,
}

/// Ranked binding-site Alanine scanning hotspot report.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AlanineScanReport {
    pub complex_id: String,
    pub target_res_name: String,
    pub wt_score_kcal_mol: f32,
    pub pocket_radius_angstrom: f32,
    #[serde(default)]
    pub rows: Vec<AlanineScanResidueRow>,
    pub hotspot_count: usize,
    pub compute_ms: u32,
}

// ============================================================================
// Module 2: Cryptic & Allosteric Pocket Hunter + Druggability Engine
// ============================================================================

fn default_pocket_grid_spacing() -> f32 {
    1.0
}

fn default_pocket_min_volume() -> f32 {
    45.0
}

fn default_pocket_max_count() -> usize {
    10
}

/// Request payload for pure-Rust blind pocket discovery and druggability scoring.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PocketDiscoveryRequest {
    pub complex_id: String,
    #[serde(default = "default_pocket_grid_spacing")]
    pub grid_spacing_angstrom: f32,
    #[serde(default = "default_pocket_min_volume")]
    pub min_volume_angstrom3: f32,
    #[serde(default = "default_pocket_max_count")]
    pub max_pockets: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
}

impl Default for PocketDiscoveryRequest {
    fn default() -> Self {
        Self {
            complex_id: String::new(),
            grid_spacing_angstrom: default_pocket_grid_spacing(),
            min_volume_angstrom3: default_pocket_min_volume(),
            max_pockets: default_pocket_max_count(),
            ligand_id: None,
            centered_ligand_coords: None,
            ligand_target_mode: None,
        }
    }
}

/// Representative alpha-sphere filling a discovered cavity (crystal Å).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PocketAlphaSphere {
    pub coords: [f32; 3],
    pub radius: f32,
}

/// Discovered protein binding pocket or buried cryptic cavity with druggability metrics.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DiscoveredPocket {
    pub rank: usize,
    pub pocket_id: String,
    pub label: String,
    pub center: [f32; 3],
    /// Recommended Docking GridBox size (`[sx, sy, sz]` in Å, padded for 1-click GridBox export).
    pub grid_box_size: [f32; 3],
    pub volume_angstrom3: f32,
    pub enclosure_fraction: f32,
    pub hydrophobicity_fraction: f32,
    pub polar_atom_count: usize,
    pub hbond_donor_count: usize,
    pub hbond_acceptor_count: usize,
    pub druggability_score: f32,
    /// `"druggable"` (≥ 0.65) | `"moderate"` (0.40–0.65) | `"difficult"` (< 0.40).
    pub classification: String,
    pub overlaps_active_ligand: bool,
    pub ligand_overlap_fraction: f32,
    #[serde(default)]
    pub lining_residues: Vec<String>,
    #[serde(default)]
    pub alpha_spheres: Vec<PocketAlphaSphere>,
}

/// Complete blind pocket discovery & druggability report for a receptor.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PocketDiscoveryReport {
    pub complex_id: String,
    pub grid_spacing_angstrom: f32,
    pub total_pockets_found: usize,
    pub druggable_count: usize,
    #[serde(default)]
    pub pockets: Vec<DiscoveredPocket>,
    pub compute_ms: u32,
}

/// Request payload for tracking cryptic/allosteric pocket opening across an MD trajectory.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdCrypticPocketRequest {
    pub session_id: String,
    #[serde(default = "default_cryptic_samples")]
    pub sample_count: usize,
    #[serde(default = "default_pocket_min_volume")]
    pub min_volume_angstrom3: f32,
}

fn default_cryptic_samples() -> usize {
    12
}

/// Tracked dynamic pocket time-series across sampled MD snapshots.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdTrackedPocketSeries {
    pub pocket_id: String,
    pub label: String,
    pub center: [f32; 3],
    pub grid_box_size: [f32; 3],
    pub is_cryptic: bool,
    pub min_volume_angstrom3: f32,
    pub max_volume_angstrom3: f32,
    pub mean_volume_angstrom3: f32,
    pub peak_druggability: f32,
    pub peak_frame_index: usize,
    pub peak_time_ps: f32,
    #[serde(default)]
    pub lining_residues: Vec<String>,
    #[serde(default)]
    pub volumes_by_sample: Vec<f32>,
    #[serde(default)]
    pub druggability_by_sample: Vec<f32>,
}

/// MD cryptic & allosteric pocket opening timeline report.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdCrypticPocketReport {
    pub session_id: String,
    #[serde(default)]
    pub sampled_frame_indices: Vec<usize>,
    #[serde(default)]
    pub sampled_times_ps: Vec<f32>,
    #[serde(default)]
    pub tracked_pockets: Vec<MdTrackedPocketSeries>,
    pub cryptic_count: usize,
    pub compute_ms: u32,
}

// ============================================================================
// Module 3: In-Pocket MedChem R-Group Explorer & Pure-Rust ADMET Studio
// ============================================================================

/// Pure-Rust physicochemical, ADMET, drug-likeness (QED, CNS-MPO), and PAINS alert profile.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct AdmetProfile {
    pub formula: String,
    pub heavy_atoms: usize,
    pub molecular_weight: f32,
    pub clogp: f32,
    pub tpsa: f32,
    pub hbd: usize,
    pub hba: usize,
    pub rotatable_bonds: usize,
    pub aromatic_rings: usize,
    pub fsp3: f32,
    pub formal_charge_est: i32,
    pub lipinski_violations: usize,
    pub veber_compliant: bool,
    /// Bickerton (2012) Quantitative Estimate of Drug-likeness (`0.00`–`1.00`).
    pub qed: f32,
    /// Wager (2016) CNS Multi-Parameter Optimization score (`0.0`–`6.0`).
    pub cns_mpo: f32,
    /// Estimated Synthetic Accessibility proxy (`1.0` easy – `10.0` hard).
    pub sa_score_est: f32,
    #[serde(default)]
    pub alerts: Vec<String>,
}

/// Candidate 3D attachment site (open-valence exit vector) on a bound ligand.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct LigandGrowthVector {
    pub atom_index: usize,
    pub atom_name: String,
    pub elem: String,
    pub coords: [f32; 3],
    pub exit_dir: [f32; 3],
    pub pocket_clearance_angstrom: f32,
    pub is_aromatic: bool,
}

/// Request to analyze the active ligand's ADMET profile and discover 3D R-group growth vectors.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct MedChemAnalyzeRequest {
    pub complex_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
}

/// Parent ligand ADMET profile, current Vina score, and available 3D growth vectors.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MedChemAnalyzeReport {
    pub complex_id: String,
    pub ligand_name: String,
    pub vina_score_kcal_mol: f32,
    pub ligand_efficiency: f32,
    pub admet: AdmetProfile,
    #[serde(default)]
    pub growth_vectors: Vec<LigandGrowthVector>,
    pub compute_ms: u32,
}

/// Request to attach an R-group substituent at a ligand atom inside the 3D pocket (or sweep all R-groups).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct RGroupMutateRequest {
    pub complex_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    pub anchor_atom_index: usize,
    /// Substituent ID (e.g. `"F"`, `"Cl"`, `"Me"`, `"CF3"`, `"OH"`, `"OMe"`, `"NH2"`, `"CN"`, `"CONH2"`, `"COOH"`, `"SO2NH2"`, `"Et"`, `"iPr"`, `"cPr"`, `"Ph"`, `"Br"`), or `"ALL"` to sweep all 16.
    pub substituent_id: String,
    #[serde(default)]
    pub register_in_library: bool,
}

/// Single evaluated 3D R-group analog result (Matched Molecular Pair).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RGroupAnalogResult {
    pub substituent_id: String,
    pub substituent_label: String,
    pub analog_name: String,
    pub anchor_atom_name: String,
    pub best_torsion_deg: f32,
    pub parent_score_kcal_mol: f32,
    pub analog_score_kcal_mol: f32,
    /// `analog_score - parent_score` (negative = improved binding affinity!).
    pub ddg_kcal_mol: f32,
    pub delta_hbond: f32,
    pub delta_hydrophobic: f32,
    pub delta_repulsion: f32,
    pub ligand_efficiency: f32,
    pub delta_qed: f32,
    pub delta_clogp: f32,
    pub admet: AdmetProfile,
    pub gained_contact_count: usize,
    pub lost_contact_count: usize,
    #[serde(default)]
    pub gained_interactions: Vec<InteractionRow>,
    #[serde(default)]
    pub added_atoms: Vec<MutatedSidechainAtom>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub registered_ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub analog_sdf_text: Option<String>,
}

/// Response for single R-group attachment or full 16-substituent MMP sweep at an anchor atom.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RGroupDesignReport {
    pub complex_id: String,
    pub parent_ligand_name: String,
    pub anchor_atom_index: usize,
    pub anchor_atom_name: String,
    pub parent_score_kcal_mol: f32,
    pub parent_admet: AdmetProfile,
    #[serde(default)]
    pub analogs: Vec<RGroupAnalogResult>,
    pub compute_ms: u32,
}

// ============================================================================
// Module 4: MD Medoid -> Ensemble Docking Bridge & 3D Dynamic Pharmacophore
// ============================================================================

fn default_ensemble_max_conformations() -> usize {
    5
}

/// Request to export top GROMOS cluster medoids (or uniform MD snapshots) into the active
/// `SessionRegistry` as aligned receptor conformations ready for Multi-Protein Ensemble Docking.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdEnsembleExportRequest {
    pub session_id: String,
    #[serde(default = "default_ensemble_max_conformations")]
    pub max_conformations: usize,
    #[serde(default)]
    pub include_ligand_in_snapshot: bool,
}

/// Single exported MD receptor conformation with GROMOS cluster population weight.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdEnsembleConformation {
    pub complex_id: String,
    pub cluster_id: u16,
    pub frame_index: usize,
    pub time_ps: f32,
    pub population_fraction: f32,
}

/// Result of exporting MD cluster medoids for Tab 1 Multi-Protein Matrix Ensemble Docking.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MdEnsembleExportReport {
    pub session_id: String,
    #[serde(default)]
    pub conformations: Vec<MdEnsembleConformation>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub shared_grid_box: Option<crate::docking::GridBox>,
    pub compute_ms: u32,
}

/// Single 3D pharmacophore feature sphere (`hbd`, `hba`, `aromatic`, `hydrophobic`, `cationic`, `anionic`, `halogen`, `metal`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PharmacophoreFeature {
    pub id: String,
    pub kind: String,
    pub label: String,
    pub coords: [f32; 3],
    pub tolerance_angstrom: f32,
    /// Relative importance weight (`0.0`–`1.0`; MD occupancy fraction when extracted from MD SID).
    pub weight: f32,
    pub source_residue: Option<String>,
}

/// Request to extract a 3D static or MD-dynamic pharmacophore model.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct PharmacophoreExtractRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub complex_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub md_session_id: Option<String>,
    /// Minimum MD interaction occupancy (%) for dynamic pharmacophore features (default `50.0`).
    #[serde(default)]
    pub min_occupancy_pct: Option<f32>,
}

/// Extracted 3D pharmacophore query model.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PharmacophoreModel {
    pub source_label: String,
    pub is_dynamic_md: bool,
    #[serde(default)]
    pub features: Vec<PharmacophoreFeature>,
    pub compute_ms: u32,
}

/// Request to screen the active session ligand library against a 3D pharmacophore query.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PharmacophoreScreenRequest {
    pub features: Vec<PharmacophoreFeature>,
    #[serde(default)]
    pub min_matched_features: usize,
}

/// Ranked candidate hit from 3D pharmacophore virtual pre-screening.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PharmacophoreHitRow {
    pub rank: usize,
    pub ligand_id: String,
    pub ligand_name: String,
    pub fitness_score: f32,
    pub matched_features: usize,
    pub total_features: usize,
    pub rmsd_angstrom: f32,
    #[serde(default)]
    pub matched_kinds: Vec<String>,
}

/// Complete 3D pharmacophore library pre-screening report.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PharmacophoreScreenReport {
    pub query_feature_count: usize,
    pub screened_ligands: usize,
    #[serde(default)]
    pub hits: Vec<PharmacophoreHitRow>,
    pub compute_ms: u32,
}

// ============================================================================
// Module 5B: Live Online Structure & Bioactivity Hub (RCSB / AlphaFold / PubChem / ChEMBL)
// ============================================================================

/// Request to fetch a protein structure directly from RCSB PDB or AlphaFold DB into the active session.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OnlineStructureFetchRequest {
    /// `"rcsb_pdb"` or `"alphafold"`.
    pub source: String,
    /// 4-character PDB ID (e.g. `"7L10"`) or UniProt Accession (e.g. `"P00519"`).
    pub query: String,
}

/// Result of importing a structure from RCSB PDB or AlphaFold DB.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OnlineStructureFetchReport {
    pub source: String,
    pub resolved_id: String,
    pub title: String,
    pub source_url: String,
    pub is_alphafold: bool,
    pub summary: crate::docking::ComplexSummary,
    pub compute_ms: u32,
}

/// Request to fetch a 3D ligand from PubChem by name, numeric CID, or SMILES into the session library.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OnlineLigandFetchRequest {
    /// `"name"`, `"cid"`, `"smiles"`, or `"auto"`.
    #[serde(default)]
    pub query_kind: String,
    pub query: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub label: Option<String>,
}

/// Result of importing a 3D ligand conformer from PubChem.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct OnlineLigandFetchReport {
    pub query: String,
    pub source_url: String,
    pub is_3d_conformer: bool,
    pub added_count: usize,
    #[serde(default)]
    pub ligand_ids: Vec<String>,
    pub compute_ms: u32,
}

/// Request to search ChEMBL for potent bioactive inhibitors of a biological target.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ChemblTargetSearchRequest {
    /// Gene name, target title, or ChEMBL target ID (e.g. `"ABL1"`, `"CA2"`, `"CHEMBL1862"`).
    pub query: String,
    #[serde(default = "default_chembl_limit")]
    pub limit: usize,
}

fn default_chembl_limit() -> usize {
    12
}

/// Single bioactive compound entry fetched from ChEMBL API.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChemblCompoundRow {
    pub molecule_chembl_id: String,
    pub pref_name: String,
    pub standard_type: String,
    pub standard_value_nm: f32,
    pub pchembl_value: f32,
    pub canonical_smiles: String,
}

/// ChEMBL target bioactivity query result ready for 1-click 3D PubChem import into Batch Docking.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ChemblBioactivityReport {
    pub query: String,
    pub target_chembl_id: String,
    pub target_name: String,
    pub organism: String,
    #[serde(default)]
    pub compounds: Vec<ChemblCompoundRow>,
    pub compute_ms: u32,
}

// ============================================================================
// Module 7 (v0.3.0): Density Studio — X-Ray / Cryo-EM CCP4/MRC Map & RSCC Judge
// ============================================================================

fn default_sigma_2fofc() -> f32 {
    1.0
}

fn default_sigma_fofc() -> f32 {
    3.0
}

fn default_density_radius() -> f32 {
    5.5
}

/// Optional docked candidate pose evaluated alongside the crystal ligand against electron density.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DensityCandidatePose {
    pub pose_rank: u32,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score_kcal_mol: Option<f32>,
    /// Centered coordinates (Å relative to complex centroid, flat `[x0,y0,z0,...]`).
    pub centered_coords: Vec<f32>,
}

/// Request to load an X-Ray (`2Fo-Fc` / `Fo-Fc`) or Cryo-EM `.ccp4`/`.mrc` map and score ligand fit.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DensityLoadRequest {
    pub complex_id: String,
    /// `"pdbe_auto"` | `"local_ccp4"` | `"local_path"`.
    #[serde(default = "default_density_source_kind")]
    pub source_kind: String,
    /// Optional 4-char PDB ID override for `"pdbe_auto"` (defaults to `complex_id`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pdb_id: Option<String>,
    /// Base64-encoded primary `.ccp4`/`.mrc` file bytes for `"local_ccp4"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub map_base64: Option<String>,
    /// Optional original filename (basename) of the uploaded primary `.ccp4`/`.mrc` map (`KS-22`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub map_filename: Option<String>,
    /// Optional base64-encoded `Fo-Fc` difference map bytes for `"local_ccp4"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub diff_map_base64: Option<String>,
    /// Optional original filename (basename) of the uploaded difference map (`KS-22`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub diff_map_filename: Option<String>,
    /// Local filesystem path to primary `.ccp4`/`.mrc` map for `"local_path"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub map_path: Option<String>,
    /// Optional local filesystem path to `Fo-Fc` difference map for `"local_path"`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub diff_map_path: Option<String>,
    #[serde(default = "default_sigma_2fofc")]
    pub sigma_2fofc: f32,
    #[serde(default = "default_sigma_fofc")]
    pub sigma_fofc: f32,
    #[serde(default = "default_density_radius")]
    pub pocket_radius_angstrom: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    /// Optional human-readable label for the selected primary target (e.g., `"Crystal STI"`, `"Redocked Pose #9"`, KS-75).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_label: Option<String>,
    #[serde(default)]
    pub candidate_poses: Vec<DensityCandidatePose>,
}

fn default_density_source_kind() -> String {
    "pdbe_auto".to_string()
}

/// Fast re-contour & pose re-evaluation request against an already cached CCP4/MRC map.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DensityContourRequest {
    pub complex_id: String,
    pub map_key: String,
    #[serde(default = "default_sigma_2fofc")]
    pub sigma_2fofc: f32,
    #[serde(default = "default_sigma_fofc")]
    pub sigma_fofc: f32,
    #[serde(default = "default_density_radius")]
    pub pocket_radius_angstrom: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    /// Optional human-readable label for the selected primary target (`KS-75`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_label: Option<String>,
    #[serde(default)]
    pub candidate_poses: Vec<DensityCandidatePose>,
}

fn default_true() -> bool {
    true
}

fn default_map_status_loaded() -> String {
    "loaded".to_string()
}

fn default_scoring_status_scored() -> String {
    "scored".to_string()
}

/// Per-atom real-space density support metric (2Fo-Fc σ, Fo-Fc σ, local RSCC, and local density support proxy).
/// Note: `edia_score` is retained for wire compatibility and currently reports a local density support proxy
/// pending calibration against published `EDIAscorer`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DensityAtomSupport {
    pub atom_name: String,
    pub elem: String,
    pub coords: [f32; 3],
    /// Whether this atom falls inside the spatial extent of the primary density map (`KS-83`).
    #[serde(default = "default_true")]
    pub covered: bool,
    pub sigma_2fofc: Option<f32>,
    pub sigma_fofc: Option<f32>,
    pub local_rscc: Option<f32>,
    pub edia_score: Option<f32>,
    /// `"strong"` | `"acceptable"` | `"weak"` | `"missing"` | `"clash"` | `"out_of_bounds"` | `"unscorable"`.
    pub status: String,
}

/// Significant positive (`> +3σ` unmodeled) or negative (`< -3σ` clash/over-modeled) Fo-Fc peak.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DensityDifferencePeak {
    /// `"positive_unmodeled"` | `"negative_clash"`.
    pub kind: String,
    pub sigma: f32,
    pub coords: [f32; 3],
    pub nearest_label: String,
    pub distance_angstrom: f32,
}

/// Electron-density validation summary for a single crystal or docked pose.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DensityPoseScore {
    pub pose_rank: u32,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub score_kcal_mol: Option<f32>,
    /// `"scored"` | `"unscorable"` | `"not_applicable"` (`KS-83`, `KS-84`).
    #[serde(default = "default_scoring_status_scored")]
    pub scoring_status: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scoring_reason: Option<String>,
    #[serde(default)]
    pub covered_atom_count: usize,
    #[serde(default)]
    pub valid_sample_count: usize,
    pub rscc: Option<f32>,
    pub rsr: Option<f32>,
    pub mean_sigma_2fofc: Option<f32>,
    pub min_atom_sigma: Option<f32>,
    pub unsupported_atom_count: Option<usize>,
    pub negative_diff_atoms: usize,
    /// `"excellent"` | `"good"` | `"caution"` | `"poor"` | `"unscorable"` | `"not_applicable"`.
    pub verdict: String,
}

/// Pocket-cropped isosurface contour mesh (wireframe edges + indexed triangles in crystal Å).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct DensityContourMesh {
    pub sigma_level: f32,
    pub color_hex: u32,
    pub label: String,
    /// Flat `[x1,y1,z1, x2,y2,z2, ...]` wireframe edges for 60 FPS Mol* chicken-wire lines.
    #[serde(default)]
    pub edge_coords: Vec<f32>,
    /// Flat `[x,y,z, ...]` smooth Surface Nets vertices for optional translucent surface mode.
    #[serde(default)]
    pub vertices: Vec<f32>,
    /// Triangle indices referencing `vertices`.
    #[serde(default)]
    pub indices: Vec<u32>,
}

/// Complete X-Ray / Cryo-EM Density Judge report with RSCC, RSR, Fo-Fc peaks, and Mol* contour meshes.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DensityValidationReport {
    pub complex_id: String,
    pub map_key: String,
    pub map_source: String,
    /// Explicit map-loading status (`"loaded"`), decoupled from ligand scoring status (`KS-83`, `KS-84`).
    #[serde(default = "default_map_status_loaded")]
    pub map_status: String,
    /// Structured ligand scoring status: `"scored"` | `"unscorable"` | `"not_applicable"` (`KS-83`, `KS-84`).
    #[serde(default = "default_scoring_status_scored")]
    pub scoring_status: String,
    /// Machine-readable reason when unscorable or not applicable (`"out_of_bounds"` | `"zero_variance"` | `"insufficient_samples"` | `"no_active_ligand"` | `"partial_coverage"`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scoring_reason: Option<String>,
    /// Concise scientific explanation accompanying `scoring_status`.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub scoring_message: Option<String>,
    /// Human-readable label identifying the exact ligand or pose scored as primary target (`KS-75`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target_label: Option<String>,
    /// Machine-readable target selection mode applied when building this report (`KS-92`).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    pub has_diff_map: bool,
    pub grid_dims: [usize; 3],
    pub voxel_spacing_angstrom: [f32; 3],
    pub unit_cell: [f32; 6],
    pub map_mean: f32,
    pub map_rms: f32,
    pub sigma_2fofc: f32,
    pub sigma_fofc: f32,
    pub ligand_rscc: Option<f32>,
    pub ligand_rsr: Option<f32>,
    pub mean_edia: Option<f32>,
    pub mean_sigma_2fofc: Option<f32>,
    pub min_sigma_2fofc: Option<f32>,
    pub unsupported_atom_count: Option<usize>,
    pub total_heavy_atoms: usize,
    #[serde(default)]
    pub covered_atom_count: usize,
    #[serde(default)]
    pub valid_sample_count: usize,
    /// `"excellent"` | `"good"` | `"caution"` | `"poor"` | `"unscorable"` | `"not_applicable"`.
    pub verdict: String,
    pub verdict_summary: String,
    #[serde(default)]
    pub atom_supports: Vec<DensityAtomSupport>,
    #[serde(default)]
    pub diff_peaks: Vec<DensityDifferencePeak>,
    #[serde(default)]
    pub pose_scores: Vec<DensityPoseScore>,
    pub contour_2fofc: DensityContourMesh,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contour_fofc_pos: Option<DensityContourMesh>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub contour_fofc_neg: Option<DensityContourMesh>,
    pub compute_ms: u32,
}

// ============================================================================
// Module 8 (v0.3.0): HydroSite — WaterMap-Grade GIST Pocket Water Thermodynamics
// ============================================================================

/// Shared HydroSite parameter bounds enforced across Rust core, Tauri IPC, HTTP daemon, and UI (KS-63, KS-71).
/// Stored in `f64` so JSON/JS (`Number`) and Rust share exact IEEE-754 double precision at every inclusive boundary.
pub const HYDROSITE_RADIUS_MIN_A: f64 = 4.0;
pub const HYDROSITE_RADIUS_MAX_A: f64 = 10.0;
pub const HYDROSITE_RADIUS_DEFAULT_A: f64 = 6.5;

pub const HYDROSITE_SPACING_MIN_A: f64 = 0.5;
pub const HYDROSITE_SPACING_MAX_A: f64 = 1.25;
pub const HYDROSITE_SPACING_DEFAULT_A: f64 = 0.75;

pub const HYDROSITE_TEMP_MIN_K: f64 = 250.0;
pub const HYDROSITE_TEMP_MAX_K: f64 = 350.0;
pub const HYDROSITE_TEMP_DEFAULT_K: f64 = 300.0;

pub const HYDROSITE_MAX_FRAMES_MIN: usize = 1;
pub const HYDROSITE_MAX_FRAMES_MAX: usize = 5000;
pub const HYDROSITE_MAX_FRAMES_DEFAULT: usize = 60;
/// Internal MD-GIST per-run sampling cap (upper bound on analyzed frames; requested `max_frames` is never exceeded).
pub const HYDROSITE_MD_SAMPLING_CAP: usize = 120;

fn default_hydrosite_radius() -> f64 {
    HYDROSITE_RADIUS_DEFAULT_A
}

fn default_hydrosite_spacing() -> f64 {
    HYDROSITE_SPACING_DEFAULT_A
}

fn default_hydrosite_frames() -> usize {
    HYDROSITE_MAX_FRAMES_DEFAULT
}

fn default_hydrosite_temp() -> f64 {
    HYDROSITE_TEMP_DEFAULT_K
}

fn default_true_flag() -> bool {
    true
}

/// Request payload for pure-Rust HydroSite pocket hydration thermodynamics (MD GIST or crystal/probe grid).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HydroSiteRequest {
    pub complex_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub md_session_id: Option<String>,
    #[serde(default = "default_hydrosite_radius")]
    pub pocket_radius_angstrom: f64,
    #[serde(default = "default_hydrosite_spacing")]
    pub grid_spacing_angstrom: f64,
    #[serde(default = "default_hydrosite_frames")]
    pub max_frames: usize,
    #[serde(default = "default_hydrosite_temp")]
    pub temperature_k: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    /// Optional explicit world-coordinate pocket center in Å (useful for apo or custom cavities, KS-68).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub center_angstrom: Option<[f64; 3]>,
    #[serde(default = "default_true_flag")]
    pub include_rgroup_suggestions: bool,
}

/// Single discrete pocket hydration site with mode-aware scoring:
/// - In `"md_gist"` mode (`is_thermodynamic_estimate = true`): reports MD ensemble `ΔG, ΔH, −TΔS` (kcal/mol).
/// - In `"crystal_probe_grid"` mode (`is_thermodynamic_estimate = false`): reports a unitless relative
///   hydration frustration score `site_score ∈ [-1.0, +1.0]` (`+1` frustrated/displaceable, `-1` stabilized/structural)
///   and zeros out thermodynamic `kcal/mol` fields so single-frame geometry is never misreported as ensemble entropy.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HydrationSite {
    pub site_id: String,
    pub rank: usize,
    pub coords: [f32; 3],
    pub radius: f32,
    pub occupancy: f32,
    #[serde(default)]
    pub is_thermodynamic_estimate: bool,
    /// Unitless relative hydration frustration score in `[-1.0, +1.0]` (`+` unhappy/displaceable, `-` happy/structural).
    #[serde(default)]
    pub site_score: f32,
    pub delta_g_kcal_mol: f32,
    pub delta_h_kcal_mol: f32,
    pub minus_t_delta_s_kcal_mol: f32,
    #[serde(default)]
    pub hbond_partners: Vec<String>,
    pub hydrophobic_enclosure: f32,
    /// `"unhappy_displaceable"` | `"happy_structural"` | `"neutral"`.
    pub classification: String,
    pub is_crystal_water: bool,
    pub displaced_by_ligand: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub nearest_ligand_atom: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_dist_angstrom: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rgroup_target_atom: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub rgroup_vector_alignment: Option<f32>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub predicted_gain_kcal_mol: Option<f32>,
}

/// Complete pocket hydration report with unhappy/happy water sites & R-group displacement hints.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HydroSiteReport {
    pub complex_id: String,
    /// `"md_gist"` | `"crystal_probe_grid"`.
    pub mode: String,
    /// Requested analysis mode (`"md_gist"` when `md_session_id` was supplied, else `"crystal_probe_grid"`).
    #[serde(default)]
    pub requested_mode: String,
    /// Explicit non-silent explanation whenever a valid open MD session lacked explicit solvent waters
    /// and fell back to static crystal/probe scoring (`None` otherwise, KS-70).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fallback_reason: Option<String>,
    /// `true` only when explicit-solvent MD frames were analyzed (`"md_gist"`); `false` for static probe mode.
    #[serde(default)]
    pub is_thermodynamic_estimate: bool,
    #[serde(default)]
    pub score_units: String,
    #[serde(default)]
    pub scientific_disclaimer: String,
    pub frames_analyzed: usize,
    /// Caller's requested `max_frames` upper bound (never exceeded by `frames_analyzed`, KS-69).
    #[serde(default)]
    pub requested_max_frames: usize,
    /// Effective sampling cap applied to MD-GIST (`min(requested_max_frames, HYDROSITE_MD_SAMPLING_CAP)`).
    #[serde(default)]
    pub effective_max_frames: usize,
    /// Exact 0-based trajectory frame indices sampled in `"md_gist"` mode (length equals `frames_analyzed`).
    #[serde(default)]
    pub sampled_frame_indices: Vec<usize>,
    pub waters_sampled: usize,
    pub crystal_waters_found: usize,
    pub grid_spacing_angstrom: f64,
    pub pocket_radius_angstrom: f64,
    pub temperature_k: f64,
    /// World-coordinate analysis center in Å actually used for the pocket sphere and grid (KS-68).
    #[serde(default)]
    pub analysis_center_angstrom: [f64; 3],
    /// Provenance of `analysis_center_angstrom`: `"explicit_request"` | `"ligand_heavy_centroid"` |
    /// `"apo_protein_centroid"` | `"apo_metal_centroid"`.
    #[serde(default)]
    pub center_source: String,
    /// Cubic grid dimension along each axis covering the entire `[-R, +R]` pocket symmetrically (KS-67).
    #[serde(default)]
    pub grid_dim: usize,
    /// World-coordinate minimum corner of the analysis grid in Å (KS-67).
    #[serde(default)]
    pub grid_origin_angstrom: [f64; 3],
    /// World-coordinate maximum corner of the analysis grid in Å (KS-67).
    #[serde(default)]
    pub grid_max_angstrom: [f64; 3],
    pub unhappy_count: usize,
    pub happy_count: usize,
    pub neutral_count: usize,
    #[serde(default)]
    pub displaced_unhappy_count: usize,
    #[serde(default)]
    pub open_unhappy_count: usize,
    pub displaced_gain_kcal_mol: f32,
    pub remaining_opportunity_kcal_mol: f32,
    #[serde(default)]
    pub sites: Vec<HydrationSite>,
    #[serde(default)]
    pub top_rgroup_opportunities: Vec<String>,
    pub compute_ms: u32,
}

// ============================================================================
// Module 9 (v0.3.0): Trust Shield — Pose Strain & Protonation/Tautomer Sensitivity
// ============================================================================

/// Request payload for pure-Rust ligand conformational strain & torsion diagnostics.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PoseStrainRequest {
    pub complex_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    #[serde(default)]
    pub candidate_poses: Vec<DensityCandidatePose>,
}

/// Per-rotatable-bond dihedral strain diagnostic with 3D endpoints for Mol* traffic-light overlays.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TorsionDiagnostic {
    pub bond_label: String,
    pub atom_indices: [usize; 4],
    pub atom_a_coords: [f32; 3],
    pub atom_b_coords: [f32; 3],
    pub dihedral_deg: f32,
    pub nearest_ideal_deg: f32,
    pub strain_kcal_mol: f32,
    /// `"sp3-sp3"` | `"sp2-sp3"` | `"sp2-sp2-amide"` | `"biaryl"` | `"conjugate"`.
    pub barrier_type: String,
    /// `"relaxed"` | `"moderate"` | `"strained"`.
    pub severity: String,
}

/// Compact internal conformational strain summary for a docked candidate pose.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PoseStrainSummary {
    pub pose_rank: u32,
    pub label: String,
    pub total_strain_kcal_mol: f32,
    pub torsion_strain_kcal_mol: f32,
    pub bond_angle_strain_kcal_mol: f32,
    pub intramolecular_clash_kcal_mol: f32,
    pub strained_torsion_count: usize,
    /// `"trusted"` | `"caution"` | `"high_strain"`.
    pub trust_badge: String,
}

/// Complete conformational strain report for the active ligand pose and optional docked pose ensemble.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PoseStrainReport {
    pub complex_id: String,
    pub ligand_name: String,
    pub total_strain_kcal_mol: f32,
    pub torsion_strain_kcal_mol: f32,
    pub bond_angle_strain_kcal_mol: f32,
    pub intramolecular_clash_kcal_mol: f32,
    pub rotatable_bonds_checked: usize,
    pub strained_torsion_count: usize,
    /// `"trusted"` | `"caution"` | `"high_strain"`.
    pub trust_badge: String,
    pub summary: String,
    #[serde(default)]
    pub torsions: Vec<TorsionDiagnostic>,
    #[serde(default)]
    pub pose_summaries: Vec<PoseStrainSummary>,
    pub compute_ms: u32,
}

fn default_assay_ph() -> f32 {
    7.4
}

/// Request payload for assay-pH protonation & tautomer sensitivity analysis on ligand & pocket residues.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProtonationSensitivityRequest {
    pub complex_id: String,
    #[serde(default = "default_assay_ph")]
    pub assay_ph: f32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ligand_target_mode: Option<LigandTargetMode>,
    #[serde(default = "default_true_flag")]
    pub include_pocket_his: bool,
}

/// Detected ionizable or tautomeric functional group in the ligand or binding pocket.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct IonizableGroupSite {
    /// `"ligand"` | `"pocket"`.
    pub owner: String,
    pub site_label: String,
    pub group_type: String,
    pub estimated_pka: f32,
    pub fraction_protonated: f32,
    pub dominant_state: String,
    pub is_ambiguous_at_ph: bool,
    pub coords: [f32; 3],
}

/// Single enumerated protonation/tautomer microstate evaluated against the active binding pocket.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct MicrostateScenarioRow {
    pub scenario_id: String,
    pub label: String,
    pub net_ligand_charge: i32,
    pub boltzmann_weight_pct: f32,
    pub vina_score_kcal_mol: f32,
    pub delta_score_kcal_mol: f32,
    pub hbond_count: usize,
    pub salt_bridge_count: usize,
    #[serde(default)]
    pub flipped_contacts: Vec<String>,
    /// `"dominant"` | `"competitive"` | `"rank_flip_risk"` | `"minor"`.
    pub verdict: String,
}

/// Complete assay-pH protonation & tautomer sensitivity report highlighting chemical-assumption risks.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ProtonationSensitivityReport {
    pub complex_id: String,
    pub assay_ph: f32,
    pub dominant_ligand_charge: i32,
    pub ambiguous_site_count: usize,
    pub max_score_swing_kcal_mol: f32,
    /// `"low"` | `"moderate"` | `"high"`.
    pub rank_flip_risk: String,
    pub summary: String,
    #[serde(default)]
    pub ionizable_sites: Vec<IonizableGroupSite>,
    #[serde(default)]
    pub scenarios: Vec<MicrostateScenarioRow>,
    pub compute_ms: u32,
}
