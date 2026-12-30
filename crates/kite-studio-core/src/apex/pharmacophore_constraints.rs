// SPDX-License-Identifier: Apache-2.0
//! Pharmacophore Feature Sphere & Conserved-Core RMSD Docking Constraints (`v0.8.0`).
//!
//! Evaluates docked poses against user-defined 3D pharmacophore feature spheres (H-bond donor,
//! acceptor, aromatic, hydrophobic, charged, excluded volume) and/or conserved scaffold core
//! coordinate restraints with complete, auditable per-constraint provenance.

use serde::{Deserialize, Serialize};

use crate::apex::prep::PreppedAtom;

/// Chemical feature type for a 3D pharmacophore sphere constraint.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ConstraintFeatureKind {
    Donor,
    Acceptor,
    Aromatic,
    Hydrophobic,
    Positive,
    Negative,
    ExcludedVolume,
}

/// One 3D spherical pharmacophore constraint in world coordinates (Å).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PharmacophoreFeatureSphere {
    pub label: String,
    pub kind: ConstraintFeatureKind,
    pub center: [f64; 3],
    pub radius_angstrom: f64,
    #[serde(default = "default_required")]
    pub required: bool,
    #[serde(default = "default_weight")]
    pub penalty_kcal: f64,
}

fn default_required() -> bool {
    true
}
fn default_weight() -> f64 {
    2.5
}

/// Optional conserved scaffold core coordinate restraint (in world coordinates, Å).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CoreRestraintSpec {
    /// Zero-based indices into the ligand heavy-atom array.
    pub ligand_atom_indices: Vec<usize>,
    /// Target world coordinates for each corresponding index (`[x, y, z]`).
    pub target_world_coords: Vec<[f64; 3]>,
    /// Maximum allowed core RMSD (Å) without penalty/rejection.
    #[serde(default = "default_core_max_rmsd")]
    pub max_rmsd_angstrom: f64,
    /// Penalty applied per Å above `max_rmsd_angstrom`.
    #[serde(default = "default_core_slope")]
    pub penalty_per_angstrom_kcal: f64,
}

fn default_core_max_rmsd() -> f64 {
    1.5
}
fn default_core_slope() -> f64 {
    2.0
}

/// Complete constraint specification for pharmacophore/core-guided post-docking filtering & rescoring.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct DockingConstraintSpec {
    #[serde(default)]
    pub spheres: Vec<PharmacophoreFeatureSphere>,
    #[serde(default)]
    pub core_restraint: Option<CoreRestraintSpec>,
}

/// Auditable per-sphere match record.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct SphereMatchRecord {
    pub label: String,
    pub kind: ConstraintFeatureKind,
    pub required: bool,
    pub satisfied: bool,
    pub min_distance_angstrom: Option<f64>,
    pub matched_atom_index: Option<usize>,
}

/// Complete constraint evaluation report for one docked pose.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct PoseConstraintEvaluation {
    pub all_required_satisfied: bool,
    pub spheres_matched: usize,
    pub spheres_total: usize,
    pub excluded_volume_violations: usize,
    pub core_rmsd_angstrom: Option<f64>,
    pub total_penalty_kcal: f64,
    pub sphere_results: Vec<SphereMatchRecord>,
}

fn atom_matches_feature(atom: &PreppedAtom, kind: ConstraintFeatureKind) -> bool {
    match kind {
        ConstraintFeatureKind::Donor => atom.is_donor,
        ConstraintFeatureKind::Acceptor => atom.is_acceptor,
        ConstraintFeatureKind::Aromatic => atom.is_aromatic,
        ConstraintFeatureKind::Hydrophobic => atom.is_hydrophobic,
        ConstraintFeatureKind::Positive => atom.formal_charge > 0,
        ConstraintFeatureKind::Negative => atom.formal_charge < 0,
        ConstraintFeatureKind::ExcludedVolume => true,
    }
}

/// Evaluates a candidate ligand pose (`centered_coords`, length `3 * ligand_atoms.len()`, shifted
/// back to world space by `centroid`) against pharmacophore spheres and optional core RMSD restraint.
pub fn evaluate_pose_constraints(
    ligand_atoms: &[PreppedAtom],
    centered_coords: &[f32],
    centroid: [f64; 3],
    spec: &DockingConstraintSpec,
) -> PoseConstraintEvaluation {
    let n = ligand_atoms.len();
    let world_xyz: Vec<[f64; 3]> = (0..n)
        .map(|i| {
            if centered_coords.len() >= (i + 1) * 3 {
                [
                    f64::from(centered_coords[i * 3]) + centroid[0],
                    f64::from(centered_coords[i * 3 + 1]) + centroid[1],
                    f64::from(centered_coords[i * 3 + 2]) + centroid[2],
                ]
            } else {
                [
                    ligand_atoms[i].x + centroid[0],
                    ligand_atoms[i].y + centroid[1],
                    ligand_atoms[i].z + centroid[2],
                ]
            }
        })
        .collect();

    let mut sphere_results = Vec::with_capacity(spec.spheres.len());
    let mut spheres_matched = 0usize;
    let mut excluded_volume_violations = 0usize;
    let mut total_penalty_kcal = 0.0_f64;
    let mut all_required_satisfied = true;

    for s in &spec.spheres {
        let r = s.radius_angstrom.max(0.1);
        let mut best_dist = f64::INFINITY;
        let mut best_idx = None;
        for (idx, atom) in ligand_atoms.iter().enumerate() {
            if !atom_matches_feature(atom, s.kind) {
                continue;
            }
            let p = world_xyz[idx];
            let dx = p[0] - s.center[0];
            let dy = p[1] - s.center[1];
            let dz = p[2] - s.center[2];
            let d = (dx * dx + dy * dy + dz * dz).sqrt();
            if d < best_dist {
                best_dist = d;
                best_idx = Some(idx);
            }
        }

        let satisfied = if s.kind == ConstraintFeatureKind::ExcludedVolume {
            let clean = !best_dist.is_finite() || best_dist >= r;
            if !clean {
                excluded_volume_violations += 1;
            }
            clean
        } else {
            best_dist.is_finite() && best_dist <= r
        };

        if satisfied {
            spheres_matched += 1;
        } else {
            total_penalty_kcal += s.penalty_kcal.max(0.0);
            if s.required {
                all_required_satisfied = false;
            }
        }

        sphere_results.push(SphereMatchRecord {
            label: s.label.clone(),
            kind: s.kind,
            required: s.required,
            satisfied,
            min_distance_angstrom: best_dist.is_finite().then_some(best_dist),
            matched_atom_index: best_idx,
        });
    }

    let core_rmsd_angstrom = if let Some(core) = &spec.core_restraint {
        let pair_n = core
            .ligand_atom_indices
            .len()
            .min(core.target_world_coords.len());
        if pair_n > 0 {
            let mut sum_sq = 0.0_f64;
            let mut count = 0usize;
            for k in 0..pair_n {
                let idx = core.ligand_atom_indices[k];
                if let Some(p) = world_xyz.get(idx) {
                    let t = core.target_world_coords[k];
                    let dx = p[0] - t[0];
                    let dy = p[1] - t[1];
                    let dz = p[2] - t[2];
                    sum_sq += dx * dx + dy * dy + dz * dz;
                    count += 1;
                }
            }
            if count > 0 {
                let rmsd = (sum_sq / count as f64).sqrt();
                if rmsd > core.max_rmsd_angstrom {
                    total_penalty_kcal +=
                        (rmsd - core.max_rmsd_angstrom) * core.penalty_per_angstrom_kcal.max(0.0);
                    all_required_satisfied = false;
                }
                Some(rmsd)
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };

    PoseConstraintEvaluation {
        all_required_satisfied,
        spheres_matched,
        spheres_total: spec.spheres.len(),
        excluded_volume_violations,
        core_rmsd_angstrom,
        total_penalty_kcal,
        sphere_results,
    }
}
