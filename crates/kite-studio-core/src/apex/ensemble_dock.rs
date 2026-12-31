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
    /// Number of conformations that returned at least one finite scored docking pose.
    #[serde(default)]
    pub scored_member_count: usize,
    /// Total conformations requested before excluding zero-pose / unscoreable arms.
    #[serde(default)]
    pub requested_member_count: usize,
    /// Conformations that returned zero poses (or non-finite scores) and were excluded
    /// from Boltzmann and arithmetic consensus rather than fabricating `0.0 kcal/mol`.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub excluded_complex_ids: Vec<String>,
    pub best_complex_id: String,
    pub best_affinity_kcal: f64,
    pub mean_affinity_kcal: f64,
    /// Boltzmann-weighted docking-score consensus across receptor conformations (not experimental ΔG°).
    pub boltzmann_weighted_kcal: f64,
    pub members: Vec<EnsembleMemberOutcome>,
}

/// Raw per-conformation docking outcome passed into [`aggregate_ensemble_outcomes`].
#[derive(Debug, Clone, PartialEq)]
pub struct EnsembleRawMember {
    pub complex_id: String,
    pub best_affinity_kcal: Option<f64>,
    pub pose_count: usize,
    pub pose_trust_status: Option<String>,
    pub elapsed_ms: u64,
}

/// Aggregates per-conformation docking outcomes via Boltzmann-weighted consensus while failing
/// closed on missing poses: any conformation with `pose_count == 0` or a non-finite score is
/// explicitly excluded and recorded in `excluded_complex_ids` rather than substituting `0.0`.
pub fn aggregate_ensemble_outcomes(
    ligand_id: Option<String>,
    temperature_k: f64,
    raw_members: Vec<EnsembleRawMember>,
) -> Result<EnsembleDockingReport, CoreError> {
    let requested_member_count = raw_members.len();
    let mut scored: Vec<(String, f64, usize, Option<String>, u64)> =
        Vec::with_capacity(requested_member_count);
    let mut excluded_complex_ids: Vec<String> = Vec::new();

    for m in raw_members {
        match m.best_affinity_kcal {
            Some(kcal) if m.pose_count > 0 && kcal.is_finite() => {
                scored.push((
                    m.complex_id,
                    kcal,
                    m.pose_count,
                    m.pose_trust_status,
                    m.elapsed_ms,
                ));
            }
            _ => {
                excluded_complex_ids.push(m.complex_id);
            }
        }
    }

    if scored.is_empty() {
        return Err(CoreError::InvalidDockingConfig {
            field: "complex_ids".to_string(),
            reason: format!(
                "No ensemble conformation produced a valid docking pose (0/{requested_member_count} scored; excluded: {})",
                excluded_complex_ids.join(", ")
            ),
        });
    }

    let energies: Vec<f64> = scored.iter().map(|m| m.1).collect();
    let (boltz_kcal, weights) = compute_boltzmann_ensemble_energy(&energies, temperature_k);
    let mean_kcal = energies.iter().sum::<f64>() / (energies.len() as f64);

    let mut best_idx = 0usize;
    for i in 1..scored.len() {
        if scored[i].1 < scored[best_idx].1 {
            best_idx = i;
        }
    }

    let members: Vec<EnsembleMemberOutcome> = scored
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
        ligand_id,
        temperature_k,
        member_count: members.len(),
        scored_member_count: members.len(),
        requested_member_count,
        excluded_complex_ids,
        best_complex_id: members[best_idx].complex_id.clone(),
        best_affinity_kcal: members[best_idx].best_affinity_kcal,
        mean_affinity_kcal: (mean_kcal * 1000.0).round() / 1000.0,
        boltzmann_weighted_kcal: (boltz_kcal * 1000.0).round() / 1000.0,
        members,
    })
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

/// Computes a distance-derived 3D chemical-graph and tetrahedral stereochemical-parity
/// consistency signature for a co-crystallized ligand (element multiset + covalent distance-inferred
/// connectivity + 3-round Weisfeiler-Lehman refinement + signed-volume parity over non-degenerate
/// tetrahedral centers so enantiomers with identical pairwise distances receive opposite tags).
///
/// Note: For authoritative bond-order and stereochemical ligand identity across conformations,
/// callers should supply an explicit shared `ligand_id` (SDF/MOL2).
fn canonical_crystal_ligand_graph_signature(atoms: &[crate::ParsedAtom]) -> String {
    let n = atoms.len();
    let cov_rad = |elem: &str| -> f64 {
        match elem.to_ascii_uppercase().as_str() {
            "C" => 0.77,
            "N" => 0.71,
            "O" => 0.66,
            "S" => 1.05,
            "P" => 1.07,
            "F" => 0.57,
            "CL" => 1.02,
            "BR" => 1.20,
            "I" => 1.39,
            "B" => 0.84,
            "SI" => 1.11,
            _ => 0.90,
        }
    };
    let mut adj: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];
    for i in 0..n {
        let ri = cov_rad(&atoms[i].elem);
        for j in (i + 1)..n {
            let rj = cov_rad(&atoms[j].elem);
            let dx = f64::from(atoms[i].x - atoms[j].x);
            let dy = f64::from(atoms[i].y - atoms[j].y);
            let dz = f64::from(atoms[i].z - atoms[j].z);
            let d = (dx * dx + dy * dy + dz * dz).sqrt();
            if d >= 0.45 && d <= ri + rj + 0.42 {
                let bo = if d <= 1.24 {
                    3u8
                } else if d <= 1.36 {
                    2u8
                } else {
                    1u8
                };
                adj[i].push((j, bo));
                adj[j].push((i, bo));
            }
        }
    }
    let fnv64 = |bytes: &[u8]| -> u64 {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        for &b in bytes {
            h ^= u64::from(b);
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
        h
    };
    let mut colors: Vec<u64> = (0..n)
        .map(|i| fnv64(format!("{}:{}", atoms[i].elem.to_ascii_uppercase(), adj[i].len()).as_bytes()))
        .collect();
    for _ in 0..3 {
        let mut next = vec![0u64; n];
        for i in 0..n {
            let mut nbs: Vec<(u64, u8)> = adj[i].iter().map(|&(nb, bo)| (colors[nb], bo)).collect();
            nbs.sort_unstable();
            let mut buf = format!("{:016x}|", colors[i]);
            for (c, bo) in nbs {
                buf.push_str(&format!("{c:016x}:{bo},"));
            }
            next[i] = fnv64(buf.as_bytes());
        }
        colors = next;
    }
    // Encode 3D tetrahedral stereochemical parity for every 3- or 4-neighbor center with distinct
    // WL-colored neighbors so mirror-image enantiomers receive opposite parity signs.
    let mut stereo_tags: Vec<(u64, i8)> = Vec::new();
    for i in 0..n {
        let deg = adj[i].len();
        if deg == 3 || deg == 4 {
            let mut nbs: Vec<(u64, usize)> = adj[i].iter().map(|&(nb, _)| (colors[nb], nb)).collect();
            nbs.sort_unstable();
            let all_distinct = nbs.windows(2).all(|w| w[0].0 != w[1].0);
            if all_distinct {
                let p0 = [f64::from(atoms[i].x), f64::from(atoms[i].y), f64::from(atoms[i].z)];
                let vec_to = |k: usize| -> [f64; 3] {
                    [
                        f64::from(atoms[k].x) - p0[0],
                        f64::from(atoms[k].y) - p0[1],
                        f64::from(atoms[k].z) - p0[2],
                    ]
                };
                let (v1, v2, v3) = if deg == 4 {
                    let a = vec_to(nbs[0].1);
                    let b = vec_to(nbs[1].1);
                    let c = vec_to(nbs[2].1);
                    let d = vec_to(nbs[3].1);
                    (
                        [a[0] - d[0], a[1] - d[1], a[2] - d[2]],
                        [b[0] - d[0], b[1] - d[1], b[2] - d[2]],
                        [c[0] - d[0], c[1] - d[1], c[2] - d[2]],
                    )
                } else {
                    (vec_to(nbs[0].1), vec_to(nbs[1].1), vec_to(nbs[2].1))
                };
                let cross = [
                    v1[1] * v2[2] - v1[2] * v2[1],
                    v1[2] * v2[0] - v1[0] * v2[2],
                    v1[0] * v2[1] - v1[1] * v2[0],
                ];
                let det = cross[0] * v3[0] + cross[1] * v3[1] + cross[2] * v3[2];
                if det.abs() > 0.25 {
                    stereo_tags.push((colors[i], if det > 0.0 { 1 } else { -1 }));
                }
            }
        }
    }
    stereo_tags.sort_unstable();
    colors.sort_unstable();
    let mut elems: Vec<String> = atoms.iter().map(|a| a.elem.to_ascii_uppercase()).collect();
    elems.sort();
    let mut out = format!("n={n}|e={}|wl=", elems.join(","));
    for c in colors {
        out.push_str(&format!("{c:016x},"));
    }
    out.push_str("|chiral=");
    for (c, s) in stereo_tags {
        out.push_str(&format!("{c:016x}:{s},"));
    }
    crate::sha256::sha256_hex(out.as_bytes())
}

/// Executes deterministic receptor ensemble docking across `complex_ids` and aggregates via
/// Boltzmann-weighted docking-score consensus.
///
/// Requires an identical ligand across all ensemble conformations: if `base_spec.ligand_id` is
/// `None` and multiple conformations carry distinct co-crystallized ligand chemical graphs, fails
/// closed and requires an explicit `ligand_id`.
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
    // (compares canonical heavy-atom chemical graph signatures, not just residue name + count).
    if complex_ids.len() > 1 && base_spec.ligand_id.is_none() {
        let mut expected_lig: Option<(String, usize, String)> = None;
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
            let graph_sig = canonical_crystal_ligand_graph_signature(&bundle.complex.ligand_atoms);
            if let Some((ref exp_res, exp_cnt, ref exp_sig)) = expected_lig {
                if *exp_res != res_name || exp_cnt != atom_cnt || *exp_sig != graph_sig {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "ligand_id".to_string(),
                        reason: format!(
                            "Ensemble conformations carry different crystal ligand chemical graphs ('{exp_res}'/{exp_cnt} atoms [{}] vs '{cid}':'{res_name}'/{atom_cnt} atoms [{}]); supply an explicit ligand_id to dock one shared ligand across all conformations",
                            &exp_sig[..12],
                            &graph_sig[..12]
                        ),
                    });
                }
            } else {
                expected_lig = Some((res_name, atom_cnt, graph_sig));
            }
        }
    }

    let mut raw_members: Vec<EnsembleRawMember> = Vec::with_capacity(complex_ids.len());

    for cid in complex_ids {
        let mut spec = base_spec.clone();
        spec.complex_id = cid.clone();
        if spec.grid_box.size.iter().all(|&s| s <= 0.1) {
            spec.grid_box = core.auto_grid_box(cid, 4.0)?;
        }
        match core.run_docking_job(spec) {
            Ok(res) => {
                let best_pose = res.poses.first();
                let best_kcal = best_pose
                    .map(|p| f64::from(p.affinity_kcal))
                    .filter(|v| v.is_finite());
                let trust = best_pose
                    .and_then(|p| p.pose_trust.as_ref())
                    .map(|t| t.status.clone());
                raw_members.push(EnsembleRawMember {
                    complex_id: cid.clone(),
                    best_affinity_kcal: best_kcal,
                    pose_count: res.poses.len(),
                    pose_trust_status: trust,
                    elapsed_ms: res.elapsed_ms,
                });
            }
            Err(CoreError::ExternalBinaryFailed {
                detail: Some(ref code),
                ..
            }) if code == crate::apex::vina::VINA_ZERO_POSES_DETAIL => {
                raw_members.push(EnsembleRawMember {
                    complex_id: cid.clone(),
                    best_affinity_kcal: None,
                    pose_count: 0,
                    pose_trust_status: None,
                    elapsed_ms: 0,
                });
            }
            Err(err) => return Err(err),
        }
    }

    aggregate_ensemble_outcomes(base_spec.ligand_id.clone(), temperature_k, raw_members)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aggregate_excludes_zero_pose_arm_instead_of_fabricating_zero_kcal() {
        let report = aggregate_ensemble_outcomes(
            Some("LIG_1".to_string()),
            298.15,
            vec![
                EnsembleRawMember {
                    complex_id: "CONF_A".to_string(),
                    best_affinity_kcal: Some(-9.0),
                    pose_count: 5,
                    pose_trust_status: Some("pass".to_string()),
                    elapsed_ms: 120,
                },
                EnsembleRawMember {
                    complex_id: "CONF_EMPTY".to_string(),
                    best_affinity_kcal: None,
                    pose_count: 0,
                    pose_trust_status: None,
                    elapsed_ms: 80,
                },
                EnsembleRawMember {
                    complex_id: "CONF_B".to_string(),
                    best_affinity_kcal: Some(-7.0),
                    pose_count: 4,
                    pose_trust_status: Some("pass".to_string()),
                    elapsed_ms: 110,
                },
            ],
        )
        .expect("two valid arms should aggregate cleanly");

        assert_eq!(report.requested_member_count, 3);
        assert_eq!(report.member_count, 2);
        assert_eq!(report.scored_member_count, 2);
        assert_eq!(report.excluded_complex_ids, vec!["CONF_EMPTY"]);
        assert_eq!(report.best_complex_id, "CONF_A");
        assert!((report.mean_affinity_kcal - (-8.0)).abs() < 1e-3);
        let w_sum: f64 = report.members.iter().map(|m| m.boltzmann_weight).sum();
        assert!((w_sum - 1.0).abs() < 1e-3);
    }

    #[test]
    fn aggregate_fails_closed_when_all_arms_have_zero_poses() {
        let err = aggregate_ensemble_outcomes(
            None,
            298.15,
            vec![EnsembleRawMember {
                complex_id: "CONF_EMPTY".to_string(),
                best_affinity_kcal: None,
                pose_count: 0,
                pose_trust_status: None,
                elapsed_ms: 50,
            }],
        )
        .expect_err("all-empty ensemble must fail closed");
        assert!(err.to_string().contains("0/1 scored"));
    }
}
