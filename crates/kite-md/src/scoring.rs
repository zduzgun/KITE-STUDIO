// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust AutoDock Vina (Trott & Olson 2010) empirical intermolecular binding energy scorer
//! for MD trajectory snapshots, plus snapshot selection helpers for external KITE Apex / Vina engines.

use kite_proto::SafeInstant as Instant;

use kite_proto::{
    MdAnalysisReport, MdBindingEnergyPoint, MdBindingEnergyReport, MdBindingEnergyRequest,
    MdBindingScoreEngine,
};

use crate::analysis::{
    align_indices_for_mode, kabsch_transform_in_place, unwrap_pbc_solute_coords, vdw_radius,
};
use crate::error::MdError;
use crate::topology::{AtomRole, MdTopology};
use crate::trajectory::TrajectoryIndex;

// AutoDock Vina 1.1/1.2 empirical weights (Trott & Olson, J. Comput. Chem. 2010, 31, 455-461)
const W_GAUSS1: f64 = -0.035_579;
const W_GAUSS2: f64 = -0.005_156;
const W_REPULSION: f64 = 0.840_245;
const W_HYDROPHOBIC: f64 = -0.035_069;
const W_HBOND: f64 = -0.587_439;
const W_METAL: f64 = -0.85;
const W_ROT: f64 = 0.058_46;
const SCORE_CUTOFF: f64 = 8.0;
const SCORE_CUTOFF_SQ: f64 = SCORE_CUTOFF * SCORE_CUTOFF;

/// Selects `(frame_index, optional_cluster_id)` snapshots along the trajectory for binding-energy scoring.
pub fn select_scoring_frames(
    traj_frame_count: usize,
    req: &MdBindingEnergyRequest,
    last_report: Option<&MdAnalysisReport>,
) -> Vec<(usize, Option<u16>)> {
    if traj_frame_count == 0 {
        return Vec::new();
    }
    let max_samples = req.sample_count.clamp(2, 60);

    if req.use_cluster_medoids {
        if let Some(cl) = last_report.and_then(|r| r.clustering.as_ref()) {
            if !cl.clusters.is_empty() {
                let mut out: Vec<(usize, Option<u16>)> = cl
                    .clusters
                    .iter()
                    .take(max_samples)
                    .map(|c| (c.medoid_frame_index.min(traj_frame_count - 1), Some(c.cluster_id)))
                    .collect();
                out.sort_by_key(|&(fi, _)| fi);
                out.dedup_by_key(|item| item.0);
                if !out.is_empty() {
                    return out;
                }
            }
        }
    }

    if traj_frame_count <= max_samples {
        return (0..traj_frame_count).map(|i| (i, None)).collect();
    }
    let mut out = Vec::with_capacity(max_samples);
    for s in 0..max_samples {
        let fi = (s * (traj_frame_count - 1)) / (max_samples - 1);
        if out.last().copied().map(|(x, _)| x) != Some(fi) {
            out.push((fi, None));
        }
    }
    out
}

/// Estimates ligand rotatable bonds from Frame-0 heavy-atom covalent graph (for Vina entropy term).
fn estimate_ligand_rotatable_bonds(topo: &MdTopology, ref_coords: &[f32]) -> usize {
    let lig = &topo.ligand_indices;
    let n = lig.len();
    if n < 4 {
        return 0;
    }
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    for i in 0..n {
        let ai = lig[i];
        let oi = ai * 3;
        for j in (i + 1)..n {
            let aj = lig[j];
            let oj = aj * 3;
            let dx = f64::from(ref_coords[oi] - ref_coords[oj]);
            let dy = f64::from(ref_coords[oi + 1] - ref_coords[oj + 1]);
            let dz = f64::from(ref_coords[oi + 2] - ref_coords[oj + 2]);
            let d2 = dx * dx + dy * dy + dz * dz;
            if d2 <= 1.92 * 1.92 {
                adj[i].push(j);
                adj[j].push(i);
            }
        }
    }
    // Count non-terminal bonds not in 3..6-membered rings (simple BFS shortest-path check without edge)
    let mut rot = 0usize;
    for i in 0..n {
        if adj[i].len() < 2 {
            continue;
        }
        for &j in &adj[i] {
            if j <= i || adj[j].len() < 2 {
                continue;
            }
            // Check if i and j remain connected in <= 5 hops when removing edge (i, j)
            let mut visited = vec![false; n];
            let mut q = std::collections::VecDeque::new();
            visited[i] = true;
            q.push_back((i, 0usize));
            let mut in_ring = false;
            while let Some((u, depth)) = q.pop_front() {
                if depth >= 5 {
                    continue;
                }
                for &w in &adj[u] {
                    if (u == i && w == j) || (u == j && w == i) {
                        continue;
                    }
                    if w == j {
                        in_ring = true;
                        break;
                    }
                    if !visited[w] {
                        visited[w] = true;
                        q.push_back((w, depth + 1));
                    }
                }
                if in_ring {
                    break;
                }
            }
            if !in_ring {
                rot += 1;
            }
        }
    }
    rot.min(20)
}

#[derive(Debug, Clone, Copy)]
struct AtomScoreMeta {
    solute_idx: usize,
    vdw: f64,
    is_hydrophobic: bool,
    is_polar: bool,
    is_metal: bool,
}

fn classify_atom_meta(topo: &MdTopology, idx: usize) -> AtomScoreMeta {
    let a = &topo.solute_atoms[idx];
    let elem = a.elem.trim().to_ascii_uppercase();
    let vdw = f64::from(vdw_radius(&elem));
    let is_metal = a.role == AtomRole::Metal;
    let is_polar = matches!(elem.as_str(), "N" | "O" | "F")
        || (elem == "S" && a.name.to_ascii_uppercase().starts_with("SG"));
    let is_hydrophobic = matches!(elem.as_str(), "C" | "S" | "CL" | "BR" | "I") && !is_polar;
    AtomScoreMeta {
        solute_idx: idx,
        vdw,
        is_hydrophobic,
        is_polar,
        is_metal,
    }
}

#[inline]
fn linear_ramp(d: f64, lo: f64, hi: f64) -> f64 {
    if d <= lo {
        1.0
    } else if d >= hi {
        0.0
    } else {
        (hi - d) / (hi - lo)
    }
}

/// Evaluates AutoDock Vina (2010) empirical binding energy + decomposition on a single frame's coordinates.
pub fn score_frame_vina_empirical(
    topo: &MdTopology,
    coords: &[f32],
    n_rot: usize,
    frame_index: usize,
    time_ps: f32,
    cluster_id: Option<u16>,
) -> MdBindingEnergyPoint {
    let lig_meta: Vec<AtomScoreMeta> = topo
        .ligand_indices
        .iter()
        .filter(|&&i| !topo.solute_atoms[i].elem.eq_ignore_ascii_case("H"))
        .map(|&i| classify_atom_meta(topo, i))
        .collect();
    if lig_meta.is_empty() {
        return MdBindingEnergyPoint {
            frame_index,
            time_ps,
            cluster_id,
            score_kcal_mol: 0.0,
            cnn_score: None,
            cnn_affinity_pk: None,
            gauss1: 0.0,
            gauss2: 0.0,
            repulsion: 0.0,
            hydrophobic: 0.0,
            hbond: 0.0,
            metal_term: 0.0,
        };
    }

    // Ligand AABB for fast receptor atom culling
    let mut lmin = [f64::INFINITY; 3];
    let mut lmax = [f64::NEG_INFINITY; 3];
    for lm in &lig_meta {
        let o = lm.solute_idx * 3;
        for ax in 0..3 {
            let v = f64::from(coords[o + ax]);
            lmin[ax] = lmin[ax].min(v);
            lmax[ax] = lmax[ax].max(v);
        }
    }

    let mut rec_meta: Vec<AtomScoreMeta> = Vec::new();
    for &i in topo.protein_indices.iter().chain(topo.metal_indices.iter()) {
        if topo.solute_atoms[i].elem.eq_ignore_ascii_case("H") {
            continue;
        }
        let o = i * 3;
        let (x, y, z) = (
            f64::from(coords[o]),
            f64::from(coords[o + 1]),
            f64::from(coords[o + 2]),
        );
        if x < lmin[0] - SCORE_CUTOFF
            || x > lmax[0] + SCORE_CUTOFF
            || y < lmin[1] - SCORE_CUTOFF
            || y > lmax[1] + SCORE_CUTOFF
            || z < lmin[2] - SCORE_CUTOFF
            || z > lmax[2] + SCORE_CUTOFF
        {
            continue;
        }
        rec_meta.push(classify_atom_meta(topo, i));
    }

    let mut sum_g1 = 0.0f64;
    let mut sum_g2 = 0.0f64;
    let mut sum_rep = 0.0f64;
    let mut sum_hyd = 0.0f64;
    let mut sum_hb = 0.0f64;
    let mut sum_met = 0.0f64;

    for lm in &lig_meta {
        let lo = lm.solute_idx * 3;
        let (lx, ly, lz) = (
            f64::from(coords[lo]),
            f64::from(coords[lo + 1]),
            f64::from(coords[lo + 2]),
        );
        for rm in &rec_meta {
            let ro = rm.solute_idx * 3;
            let dx = lx - f64::from(coords[ro]);
            let dy = ly - f64::from(coords[ro + 1]);
            let dz = lz - f64::from(coords[ro + 2]);
            let r2 = dx * dx + dy * dy + dz * dz;
            if r2 > SCORE_CUTOFF_SQ || r2 < 1e-6 {
                continue;
            }
            let r = r2.sqrt();
            let d = r - (lm.vdw + rm.vdw);

            // Vina steric Gaussians + short-range repulsion
            sum_g1 += (-(d / 0.5) * (d / 0.5)).exp();
            sum_g2 += (-((d - 3.0) / 2.0) * ((d - 3.0) / 2.0)).exp();
            if d < 0.0 {
                // Soften extreme MD thermal clash slightly while keeping steric penalty responsive
                let d_clamped = d.max(-1.2);
                sum_rep += d_clamped * d_clamped;
            }

            if lm.is_hydrophobic && rm.is_hydrophobic {
                sum_hyd += linear_ramp(d, 0.5, 1.5);
            }
            if lm.is_polar && rm.is_polar {
                sum_hb += linear_ramp(d, -0.7, 0.0);
            }
            if rm.is_metal && lm.is_polar && r <= 2.9 {
                sum_met += linear_ramp(r, 2.0, 2.9);
            }
        }
    }

    let c_g1 = W_GAUSS1 * sum_g1;
    let c_g2 = W_GAUSS2 * sum_g2;
    let c_rep = W_REPULSION * sum_rep;
    let c_hyd = W_HYDROPHOBIC * sum_hyd;
    let c_hb = W_HBOND * sum_hb;
    let c_met = W_METAL * sum_met;
    let raw_inter = c_g1 + c_g2 + c_rep + c_hyd + c_hb + c_met;
    let denom = 1.0 + W_ROT * (n_rot as f64);
    let score = (raw_inter / denom) as f32;

    MdBindingEnergyPoint {
        frame_index,
        time_ps,
        cluster_id,
        score_kcal_mol: score,
        cnn_score: None,
        cnn_affinity_pk: None,
        gauss1: (c_g1 / denom) as f32,
        gauss2: (c_g2 / denom) as f32,
        repulsion: (c_rep / denom) as f32,
        hydrophobic: (c_hyd / denom) as f32,
        hbond: (c_hb / denom) as f32,
        metal_term: (c_met / denom) as f32,
    }
}

/// Computes an empirical Vina binding-energy curve directly across MD snapshots in pure Rust.
pub fn compute_binding_energy_builtin(
    session_id: &str,
    topo: &MdTopology,
    traj: &TrajectoryIndex,
    ref_solute: &[f32],
    req: &MdBindingEnergyRequest,
    last_report: Option<&MdAnalysisReport>,
) -> Result<MdBindingEnergyReport, MdError> {
    let t0 = Instant::now();
    if topo.ligand_indices.is_empty() {
        return Err(MdError::InvalidInput(
            "binding energy scoring requires a ligand residue in the MD topology".to_string(),
        ));
    }
    let selected = select_scoring_frames(traj.frame_count, req, last_report);
    if selected.is_empty() {
        return Err(MdError::InvalidInput(
            "trajectory contains zero frames to score".to_string(),
        ));
    }

    let n_rot = estimate_ligand_rotatable_bonds(topo, ref_solute);
    let fit_idx = align_indices_for_mode(topo, req.align_mode);
    let frame_ids: Vec<usize> = selected.iter().map(|&(fi, _)| fi).collect();
    let cluster_lookup: std::collections::HashMap<usize, Option<u16>> =
        selected.into_iter().collect();

    let mut points = Vec::with_capacity(frame_ids.len());
    traj.stream_frames(&frame_ids, |raw| {
        let mut coords = topo.slice_solute_coords(&raw.coords_angstrom)?;
        unwrap_pbc_solute_coords(topo, &mut coords, raw.box_angstrom);
        if !fit_idx.is_empty() {
            kabsch_transform_in_place(ref_solute, &mut coords, fit_idx);
        }
        let cid = cluster_lookup.get(&raw.frame_index).copied().flatten();
        points.push(score_frame_vina_empirical(
            topo,
            &coords,
            n_rot,
            raw.frame_index,
            raw.time_ps,
            cid,
        ));
        Ok(())
    })?;

    Ok(finalize_binding_energy_report(
        session_id,
        match req.engine {
            MdBindingScoreEngine::BuiltInVinaEmpirical => {
                "Built-in Vina Empirical (Trott & Olson 2010)"
            }
            MdBindingScoreEngine::KiteApex => "KITE Apex 3-CNN",
            MdBindingScoreEngine::AutoDockVina => "AutoDock Vina",
        },
        points,
        t0.elapsed().as_millis().min(u128::from(u32::MAX)) as u32,
    ))
}

/// Aggregates score statistics across evaluated MD snapshot points.
pub fn finalize_binding_energy_report(
    session_id: &str,
    engine_label: &str,
    points: Vec<MdBindingEnergyPoint>,
    compute_ms: u32,
) -> MdBindingEnergyReport {
    if points.is_empty() {
        return MdBindingEnergyReport {
            session_id: session_id.to_string(),
            engine_label: engine_label.to_string(),
            compute_ms,
            ..Default::default()
        };
    }
    let n = points.len() as f64;
    let sum: f64 = points.iter().map(|p| f64::from(p.score_kcal_mol)).sum();
    let mean = sum / n;
    let var: f64 = points
        .iter()
        .map(|p| (f64::from(p.score_kcal_mol) - mean).powi(2))
        .sum::<f64>()
        / n;
    let mut min_v = f32::INFINITY;
    let mut max_v = f32::NEG_INFINITY;
    let mut best_fi = points[0].frame_index;
    let mut best_t = points[0].time_ps;
    let mut pk_sum = 0.0f64;
    let mut pk_cnt = 0usize;

    for p in &points {
        if p.score_kcal_mol < min_v {
            min_v = p.score_kcal_mol;
            best_fi = p.frame_index;
            best_t = p.time_ps;
        }
        if p.score_kcal_mol > max_v {
            max_v = p.score_kcal_mol;
        }
        if let Some(pk) = p.cnn_affinity_pk {
            pk_sum += f64::from(pk);
            pk_cnt += 1;
        }
    }

    MdBindingEnergyReport {
        session_id: session_id.to_string(),
        engine_label: engine_label.to_string(),
        mean_kcal_mol: mean as f32,
        std_kcal_mol: var.sqrt() as f32,
        min_kcal_mol: min_v,
        max_kcal_mol: max_v,
        best_frame_index: best_fi,
        best_time_ps: best_t,
        mean_cnn_pk: (pk_cnt > 0).then_some((pk_sum / (pk_cnt as f64)) as f32),
        compute_ms,
        points,
    }
}
