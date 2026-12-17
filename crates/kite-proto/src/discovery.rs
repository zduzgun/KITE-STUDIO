// SPDX-License-Identifier: Apache-2.0
//! Protocol contracts for KITE Studio discovery & structural engineering modules:
//! 1. In-Silico Point Mutation & Alanine/Resistance Scanning Lab
//! 2. Cryptic & Allosteric Pocket Hunter + Druggability
//! 3. In-Pocket MedChem R-Group Explorer & ADMET
//! 4. MD Ensemble Docking & 3D Dynamic Pharmacophore
//! 5. Surface Property Fields (ESP/MLP/pLDDT) & Live Online DB Hub
//! 6. Interactive Single-File Living Figure HTML Export

use serde::{Deserialize, Serialize};

use crate::docking::InteractionRow;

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
