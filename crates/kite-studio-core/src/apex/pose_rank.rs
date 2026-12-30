// SPDX-License-Identifier: Apache-2.0
//! Transparent Physics-Grounded Pose Reranker (`pose_rank.rs`, `v0.7.0`).
//!
//! Archived Astex85 3-seed analysis revealed that 43/57 (75.4%) of completed Vina Top-1 failures
//! already contain a crystal-like (`<= 2.0 Å`) pose within Top-5. `pose_rank.rs` provides an
//! interpretable, non-ML composite score that preserves Vina affinity while penalizing geometric
//! / steric Pose Trust defects and rewarding specific directional polar/metal/aromatic recognition.

use serde::{Deserialize, Serialize};

use kite_proto::{DockingPoseRow, InteractionKind};

use crate::apex::prep::PreppedAtom;
use crate::{analyze_interactions_on_parsed, ParsedComplex};

/// Transparent per-term breakdown for one reranked docking pose.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RerankedPoseEntry {
    pub pose_id: u32,
    pub original_vina_rank: usize,
    pub rerank_rank: usize,
    pub vina_kcal: f64,
    pub rerank_score: f64,
    pub pose_trust_penalty: f64,
    pub directional_interaction_bonus: f64,
    pub burial_complementarity_bonus: f64,
    pub hbond_count: usize,
    pub salt_bridge_count: usize,
    pub metal_coord_count: usize,
    pub pi_stack_count: usize,
    pub summary: String,
}

/// Evaluates transparent physics-grounded reranking across all candidate poses of a docking run.
///
/// Lower `rerank_score` is better (same sign convention as kcal/mol docking affinity).
/// Weights are strictly physics-motivated constants — never fitted to Astex85 or test benchmarks.
pub fn rerank_docking_poses(
    complex: &ParsedComplex,
    receptor_atoms: &[PreppedAtom],
    poses: &[DockingPoseRow],
    pose_coords: &[Vec<f32>],
) -> Vec<RerankedPoseEntry> {
    let mut entries = Vec::with_capacity(poses.len());

    for (idx, pose) in poses.iter().enumerate() {
        let vina_kcal = f64::from(pose.affinity_kcal);

        // 1. Pose Trust geometric / steric penalty (non-negotiable physical sanity gate)
        let pose_trust_penalty = match pose.pose_trust.as_ref() {
            Some(pt) => {
                let mut pen = 0.0_f64;
                if pt.status == "invalid" {
                    pen += 4.0;
                } else if pt.status == "caution" {
                    pen += 0.75;
                }
                pen += (pt.severe_clash_count as f64) * 1.5;
                pen += (pt.chirality_inverted_count as f64) * 3.0;
                pen
            }
            None => 0.0,
        };

        // 2. Specific directional interaction recovery via deterministic Rust `kite-ifp-v2`
        let mut hbond_count = pose.hbond_count;
        let mut salt_bridge_count = 0usize;
        let mut metal_coord_count = 0usize;
        let mut pi_stack_count = 0usize;
        let mut burial_contacts = 0usize;

        if let Some(coords) = pose_coords.get(idx) {
            if coords.len() == complex.ligand_atoms.len() * 3 {
                let moved_overlay = if !pose.flex_receptor_coords.is_empty() {
                    Some(crate::apex::vina::overlay_flex_receptor_coords(
                        complex,
                        receptor_atoms,
                        &pose.flex_receptor_coords,
                    ))
                } else {
                    None
                };
                let eff_complex: &ParsedComplex = moved_overlay
                    .as_ref()
                    .map(|(c, _)| c)
                    .unwrap_or(complex);
                let eff_receptor_atoms: &[PreppedAtom] = moved_overlay
                    .as_ref()
                    .map(|(_, r)| r.as_slice())
                    .unwrap_or(receptor_atoms);
                let interactions = analyze_interactions_on_parsed(
                    eff_complex,
                    &eff_complex.metal_atoms,
                    Some(coords),
                );
                hbond_count = interactions
                    .iter()
                    .filter(|r| r.kind == InteractionKind::HydrogenBond)
                    .count();
                salt_bridge_count = interactions
                    .iter()
                    .filter(|r| r.kind == InteractionKind::SaltBridge)
                    .count();
                metal_coord_count = interactions
                    .iter()
                    .filter(|r| r.kind == InteractionKind::MetalCoordination)
                    .count();
                pi_stack_count = interactions
                    .iter()
                    .filter(|r| r.kind == InteractionKind::PiStacking)
                    .count();

                // Pocket burial complementarity: fraction of ligand heavy atoms making clean
                // 2.8..=4.5 Å non-clashing contact with effective (moved flex if present) receptor heavy atoms
                for ai in 0..complex.ligand_atoms.len() {
                    let ax = f64::from(coords[ai * 3]);
                    let ay = f64::from(coords[ai * 3 + 1]);
                    let az = f64::from(coords[ai * 3 + 2]);
                    let in_pocket = eff_receptor_atoms.iter().any(|r| {
                        let dx = r.x - ax;
                        let dy = r.y - ay;
                        let dz = r.z - az;
                        let d2 = dx * dx + dy * dy + dz * dz;
                        (7.84..=20.25).contains(&d2) // 2.8..=4.5 Å
                    });
                    if in_pocket {
                        burial_contacts += 1;
                    }
                }
            }
        }

        // Conservative bounded bonuses (capped so specific directional contacts break near-ties
        // without overriding large genuine Vina energy gaps)
        let directional_bonus = -((hbond_count.min(6) as f64) * 0.22
            + (salt_bridge_count.min(3) as f64) * 0.40
            + (metal_coord_count.min(3) as f64) * 0.65
            + (pi_stack_count.min(3) as f64) * 0.18);

        let burial_frac = if complex.ligand_atoms.is_empty() {
            0.0
        } else {
            (burial_contacts as f64) / (complex.ligand_atoms.len() as f64)
        };
        let burial_bonus = -0.35 * burial_frac;

        let rerank_score =
            ((vina_kcal + pose_trust_penalty + directional_bonus + burial_bonus) * 1000.0).round()
                / 1000.0;

        entries.push(RerankedPoseEntry {
            pose_id: pose.pose_id,
            original_vina_rank: idx + 1,
            rerank_rank: 0,
            vina_kcal: (vina_kcal * 1000.0).round() / 1000.0,
            rerank_score,
            pose_trust_penalty: (pose_trust_penalty * 1000.0).round() / 1000.0,
            directional_interaction_bonus: (directional_bonus * 1000.0).round() / 1000.0,
            burial_complementarity_bonus: (burial_bonus * 1000.0).round() / 1000.0,
            hbond_count,
            salt_bridge_count,
            metal_coord_count,
            pi_stack_count,
            summary: format!(
                "Vina {vina_kcal:.2} + TrustPen {pose_trust_penalty:+.2} + DirInt {directional_bonus:+.2} (HB={hbond_count}, SB={salt_bridge_count}, Met={metal_coord_count}, Pi={pi_stack_count}) + Burial {burial_bonus:+.2}"
            ),
        });
    }

    entries.sort_by(|a, b| {
        a.rerank_score
            .total_cmp(&b.rerank_score)
            .then_with(|| a.original_vina_rank.cmp(&b.original_vina_rank))
    });
    for (rank, e) in entries.iter_mut().enumerate() {
        e.rerank_rank = rank + 1;
    }
    entries
}
