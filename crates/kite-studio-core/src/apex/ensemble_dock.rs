// SPDX-License-Identifier: Apache-2.0
//! Native Receptor Ensemble Docking with Boltzmann Docking-Score Consensus (`v0.7.0` / `v1.0.0`).
//!
//! Docks a single target ligand across an ensemble of receptor conformations (e.g., apo/holo PDBs
//! or MD medoid snapshots exported from `kite-md`) and aggregates empirical docking scores via:
//! - Best-of-ensemble (`min E_m`)
//! - Arithmetic mean (`mean E_m`)
//! - Boltzmann-weighted docking-score consensus: `E_Boltz = -RT ln( (1/M) Σ exp(-E_m / RT) )`
//!
//! Note: empirical docking scores are NOT thermodynamic binding free energies (ΔG°); the
//! Boltzmann-weighted aggregate is a temperature-parameterized docking-score consensus metric.

use serde::{Deserialize, Serialize};

use kite_proto::DockingJobSpec;

use crate::{CoreError, StudioCore};

const GAS_CONSTANT_KCAL_MOL_K: f64 = 0.001_987_204_258_640_83;

/// Per-conformation result inside a receptor ensemble docking campaign.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EnsembleMemberOutcome {
    pub complex_id: String,
    pub best_affinity_kcal: f64,
    pub pose_count: usize,
    pub boltzmann_weight: f64,
    pub pose_trust_status: Option<String>,
    pub elapsed_ms: u64,
}

/// Aggregated multi-conformation receptor ensemble docking consensus summary.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EnsembleDockingReport {
    pub ligand_id: Option<String>,
    pub temperature_k: f64,
    pub member_count: usize,
    pub best_complex_id: String,
    pub best_affinity_kcal: f64,
    pub mean_affinity_kcal: f64,
    /// Boltzmann-weighted docking-score consensus across receptor conformations (not experimental ΔG°).
    pub boltzmann_weighted_kcal: f64,
    pub members: Vec<EnsembleMemberOutcome>,
}

/// Computes numerically stable Boltzmann-weighted docking-score consensus and normalized per-member weights.
pub fn compute_boltzmann_ensemble_energy(
    energies_kcal: &[f64],
    temperature_k: f64,
) -> (f64, Vec<f64>) {
    if energies_kcal.is_empty() {
        return (0.0, Vec::new());
    }
    let rt = (GAS_CONSTANT_KCAL_MOL_K * temperature_k.max(1.0)).max(1e-6);
    let e_min = energies_kcal
        .iter()
        .copied()
        .fold(f64::INFINITY, f64::min);
    let raw_w: Vec<f64> = energies_kcal
        .iter()
        .map(|&e| (-(e - e_min) / rt).exp())
        .collect();
    let sum_w: f64 = raw_w.iter().sum::<f64>().max(1e-30);
    let weights: Vec<f64> = raw_w.iter().map(|&w| w / sum_w).collect();
    let e_boltz = e_min - rt * (sum_w / (energies_kcal.len() as f64)).ln();
    (e_boltz, weights)
}

/// Executes deterministic receptor ensemble docking across `complex_ids` and aggregates via
/// Boltzmann-weighted docking-score consensus.
///
/// Requires an identical ligand across all ensemble conformations: if `base_spec.ligand_id` is
/// `None` and multiple conformations carry distinct co-crystallized ligands, fails closed and
/// requires an explicit `ligand_id`.
pub fn run_receptor_ensemble_docking(
    core: &StudioCore,
    complex_ids: &[String],
    base_spec: &DockingJobSpec,
    temperature_k: f64,
) -> Result<EnsembleDockingReport, CoreError> {
    if complex_ids.is_empty() {
        return Err(CoreError::InvalidDockingConfig {
            field: "complex_ids".to_string(),
            reason: "Ensemble docking requires at least one receptor conformation".to_string(),
        });
    }

    // Prevent silently aggregating scores of different crystal ligands across different PDBs
    if complex_ids.len() > 1 && base_spec.ligand_id.is_none() {
        let mut expected_lig: Option<(String, usize)> = None;
        for cid in complex_ids {
            let bundle = core.load_receptor_bundle(cid)?;
            let res_name = bundle
                .complex
                .summary
                .ligand_res
                .trim()
                .to_ascii_uppercase();
            let atom_cnt = bundle.complex.ligand_atoms.len();
            if atom_cnt == 0 {
                return Err(CoreError::InvalidDockingConfig {
                    field: "ligand_id".to_string(),
                    reason: format!(
                        "Ensemble conformation '{cid}' has no co-crystallized ligand; specify an explicit ligand_id"
                    ),
                });
            }
            if let Some((ref exp_res, exp_cnt)) = expected_lig {
                if *exp_res != res_name || exp_cnt != atom_cnt {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "ligand_id".to_string(),
                        reason: format!(
                            "Ensemble conformations carry different crystal ligands ('{exp_res}'/{exp_cnt} atoms vs '{cid}':'{res_name}'/{atom_cnt} atoms); supply an explicit ligand_id to dock one shared ligand across all conformations"
                        ),
                    });
                }
            } else {
                expected_lig = Some((res_name, atom_cnt));
            }
        }
    }

    let mut raw_members: Vec<(String, f64, usize, Option<String>, u64)> =
        Vec::with_capacity(complex_ids.len());

    for cid in complex_ids {
        let mut spec = base_spec.clone();
        spec.complex_id = cid.clone();
        if spec.grid_box.size.iter().all(|&s| s <= 0.1) {
            spec.grid_box = core.auto_grid_box(cid, 4.0)?;
        }
        let res = core.run_docking_job(spec)?;
        let best_pose = res.poses.first();
        let best_kcal = best_pose
            .map(|p| f64::from(p.affinity_kcal))
            .unwrap_or(0.0);
        let trust = best_pose
            .and_then(|p| p.pose_trust.as_ref())
            .map(|t| t.status.clone());
        raw_members.push((
            cid.clone(),
            best_kcal,
            res.poses.len(),
            trust,
            res.elapsed_ms,
        ));
    }

    let energies: Vec<f64> = raw_members.iter().map(|m| m.1).collect();
    let (boltz_kcal, weights) = compute_boltzmann_ensemble_energy(&energies, temperature_k);
    let mean_kcal = energies.iter().sum::<f64>() / (energies.len() as f64);

    let mut best_idx = 0usize;
    for i in 1..raw_members.len() {
        if raw_members[i].1 < raw_members[best_idx].1 {
            best_idx = i;
        }
    }

    let members: Vec<EnsembleMemberOutcome> = raw_members
        .into_iter()
        .zip(weights)
        .map(
            |((cid, best_affinity_kcal, pose_count, pose_trust_status, elapsed_ms), w)| {
                EnsembleMemberOutcome {
                    complex_id: cid,
                    best_affinity_kcal: (best_affinity_kcal * 1000.0).round() / 1000.0,
                    pose_count,
                    boltzmann_weight: (w * 10_000.0).round() / 10_000.0,
                    pose_trust_status,
                    elapsed_ms,
                }
            },
        )
        .collect();

    Ok(EnsembleDockingReport {
        ligand_id: base_spec.ligand_id.clone(),
        temperature_k,
        member_count: members.len(),
        best_complex_id: members[best_idx].complex_id.clone(),
        best_affinity_kcal: members[best_idx].best_affinity_kcal,
        mean_affinity_kcal: (mean_kcal * 1000.0).round() / 1000.0,
        boltzmann_weighted_kcal: (boltz_kcal * 1000.0).round() / 1000.0,
        members,
    })
}
