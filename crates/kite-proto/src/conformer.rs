// SPDX-License-Identifier: Apache-2.0
//! Protocol contracts for the Pure-Rust Offline SMILES -> 3D Conformer Generator (`v0.5.0`).

use serde::{Deserialize, Serialize};

use crate::docking::PoseTrustReport;

fn default_seed() -> u64 {
    42
}

fn default_num_conformers() -> usize {
    5
}

fn default_true() -> bool {
    true
}

/// Request to generate a 3D conformer directly from a SMILES string offline in pure Rust.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct GenerateConformerRequest {
    pub smiles: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub name: Option<String>,
    #[serde(default = "default_seed")]
    pub seed: u64,
    #[serde(default = "default_num_conformers")]
    pub num_conformers: usize,
    #[serde(default = "default_true")]
    pub add_explicit_hydrogens: bool,
    #[serde(default)]
    pub add_to_library: bool,
}

impl Default for GenerateConformerRequest {
    fn default() -> Self {
        Self {
            smiles: String::new(),
            name: None,
            seed: default_seed(),
            num_conformers: default_num_conformers(),
            add_explicit_hydrogens: true,
            add_to_library: false,
        }
    }
}

/// Output of the pure-Rust SMILES -> 3D distance-geometry + force-field conformer generator.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct GenerateConformerResponse {
    pub name: String,
    pub smiles: String,
    pub sdf: String,
    pub heavy_atom_count: usize,
    pub total_atom_count: usize,
    pub rotatable_bonds: usize,
    pub chiral_centers: usize,
    pub conformers_evaluated: usize,
    pub best_energy: f64,
    pub pose_trust: PoseTrustReport,
    pub elapsed_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub added_ligand_id: Option<String>,
}
