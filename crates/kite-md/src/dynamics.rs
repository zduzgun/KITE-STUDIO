// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust MD conformational dynamics suite:
//! - Cα Principal Component Analysis (exact block subspace iteration + Rayleigh-Ritz Jacobi)
//! - 2D Boltzmann Free Energy Landscape (FEL: ΔG = -kB·T·ln(P / P_max)) + local basin finder
//! - Daura (1999) GROMOS RMSD Clustering + medoid extraction
//! - Dynamic Cross-Correlation Matrix (DCCM: C_ij ∈ [-1, +1])

use kite_proto::{
    MdClusterSummary, MdClusteringReport, MdDccmPair, MdDccmReport, MdFelBasin, MdPcaFelReport,
    MdPcaFramePoint,
};

use crate::topology::MdTopology;

const KB_KCAL_MOL_K: f64 = 0.001_987_204_259;
const FEL_GRID_SIZE: usize = 32;
const MAX_CLUSTERING_SAMPLES: usize = 240;
const MAX_DCCM_GRID: usize = 128;
const MAX_CLUSTERS_OUT: usize = 10;

/// Output bundle of all Faz B conformational dynamics analyses computed from aligned Cα trajectories.
pub struct DynamicsOutput {
    pub pca_fel: Option<MdPcaFelReport>,
    pub clustering: Option<MdClusteringReport>,
    pub dccm: Option<MdDccmReport>,
}

/// Computes PCA/FEL, Daura (1999) GROMOS RMSD Clustering, and DCCM from aligned Cα coordinates.
///
/// `ca_frames` has length `n_frames`, each frame holds `n_ca * 3` aligned Å coordinates matching
/// `ca_res_indices` (indices into `topo.residues`).
pub fn compute_dynamics_suite(
    topo: &MdTopology,
    ca_res_indices: &[usize],
    frame_indices: &[usize],
    frame_times_ps: &[f32],
    ca_frames: &[Vec<f32>],
    cluster_cutoff_angstrom: f32,
    fel_temperature_k: f32,
) -> DynamicsOutput {
    let n_frames = ca_frames.len();
    let n_ca = ca_res_indices.len();
    if n_frames < 3 || n_ca < 3 {
        return DynamicsOutput {
            pca_fel: None,
            clustering: None,
            dccm: None,
        };
    }

    let dim = n_ca * 3;
    let inv_nf = 1.0 / (n_frames as f64);

    // 1. Compute mean Cα coordinates and centered displacement matrix ΔX (n_frames × 3*n_ca)
    let mut mean = vec![0.0f64; dim];
    for frame in ca_frames {
        for (m, &v) in mean.iter_mut().zip(frame.iter()) {
            *m += f64::from(v);
        }
    }
    for m in &mut mean {
        *m *= inv_nf;
    }

    let mut dx = vec![0.0f64; n_frames * dim];
    let mut total_sq = 0.0f64;
    for (t, frame) in ca_frames.iter().enumerate() {
        let row = &mut dx[t * dim..(t + 1) * dim];
        for j in 0..dim {
            let d = f64::from(frame[j]) - mean[j];
            row[j] = d;
            total_sq += d * d;
        }
    }

    // 2. Daura (1999) GROMOS RMSD Clustering
    let clustering = compute_gromos_clustering(
        ca_frames,
        n_ca,
        frame_indices,
        frame_times_ps,
        cluster_cutoff_angstrom,
    );

    // 3. Exact Cα PCA (top-5 PCs) + 2D Boltzmann FEL
    let cluster_ids = clustering
        .as_ref()
        .map(|c| c.frame_cluster_ids.as_slice())
        .unwrap_or(&[]);
    let pca_fel = compute_pca_and_fel(
        &dx,
        n_frames,
        dim,
        total_sq,
        frame_indices,
        frame_times_ps,
        cluster_ids,
        fel_temperature_k,
    );

    // 4. Dynamic Cross-Correlation Matrix (DCCM)
    let dccm = compute_dccm(topo, ca_res_indices, &dx, n_frames, n_ca);

    DynamicsOutput {
        pca_fel,
        clustering,
        dccm,
    }
}

/// Deterministic top-k PCA via block subspace iteration with Modified Gram-Schmidt + Jacobi Rayleigh-Ritz.
#[allow(clippy::too_many_arguments)]
fn compute_pca_and_fel(
    dx: &[f64],
    n_frames: usize,
    dim: usize,
    total_sq: f64,
    frame_indices: &[usize],
    frame_times_ps: &[f32],
    cluster_ids: &[u16],
    temperature_k: f32,
) -> Option<MdPcaFelReport> {
    if n_frames < 3 || dim < 3 || total_sq <= 1e-12 {
        return None;
    }
    let denom = (n_frames - 1).max(1) as f64;
    let total_var = total_sq / denom;

    // Basis size k = min(6, min(n_frames - 1, dim)) so top-5 PCs converge rapidly
    let k = 6usize.min(n_frames - 1).min(dim).max(2);

    // Deterministic trigonometric orthogonalized initial basis Q (k vectors of length dim)
    let mut q: Vec<Vec<f64>> = (0..k)
        .map(|m| {
            (0..dim)
                .map(|j| {
                    let phase = ((m + 1) as f64) * ((j + 1) as f64) * 1.324_717_957_24;
                    phase.sin() + 0.37 * (phase * 0.53 + (m as f64)).cos()
                })
                .collect()
        })
        .collect();
    orthonormalize_rows(&mut q);

    let mut scores = vec![0.0f64; n_frames];
    let mut z: Vec<Vec<f64>> = vec![vec![0.0f64; dim]; k];

    // 24 iterations of simultaneous subspace iteration: Z = C * Q = (1/(N-1)) * ΔX^T * (ΔX * Q)
    for _iter in 0..24 {
        for m in 0..k {
            let qm = &q[m];
            // scores[t] = dot(dx[t], qm)
            for t in 0..n_frames {
                let row = &dx[t * dim..(t + 1) * dim];
                let mut acc = 0.0f64;
                for j in 0..dim {
                    acc += row[j] * qm[j];
                }
                scores[t] = acc;
            }
            // z[m] = (1/denom) * sum_t scores[t] * dx[t]
            let zm = &mut z[m];
            zm.fill(0.0);
            for t in 0..n_frames {
                let s = scores[t];
                if s == 0.0 {
                    continue;
                }
                let row = &dx[t * dim..(t + 1) * dim];
                for j in 0..dim {
                    zm[j] += s * row[j];
                }
            }
            let inv_d = 1.0 / denom;
            for v in zm.iter_mut() {
                *v *= inv_d;
            }
        }
        q.clone_from_slice(&z);
        orthonormalize_rows(&mut q);
    }

    // Final Rayleigh-Ritz projection: B = Q * C * Q^T (k × k symmetric)
    for m in 0..k {
        let qm = &q[m];
        for t in 0..n_frames {
            let row = &dx[t * dim..(t + 1) * dim];
            let mut acc = 0.0f64;
            for j in 0..dim {
                acc += row[j] * qm[j];
            }
            scores[t] = acc;
        }
        let zm = &mut z[m];
        zm.fill(0.0);
        for t in 0..n_frames {
            let s = scores[t];
            let row = &dx[t * dim..(t + 1) * dim];
            for j in 0..dim {
                zm[j] += s * row[j];
            }
        }
        let inv_d = 1.0 / denom;
        for v in zm.iter_mut() {
            *v *= inv_d;
        }
    }

    let mut b = vec![vec![0.0f64; k]; k];
    for i in 0..k {
        for j in i..k {
            let val: f64 = q[i].iter().zip(z[j].iter()).map(|(a, b)| a * b).sum();
            b[i][j] = val;
            b[j][i] = val;
        }
    }
    let (eigvals, eigvecs_small) = jacobi_symmetric_eigen(&b);

    // Reconstruct sorted eigenvectors in dim-space
    let mut order: Vec<usize> = (0..k).collect();
    order.sort_by(|&a, &b_idx| eigvals[b_idx].total_cmp(&eigvals[a]));

    let n_pcs = 5usize.min(k);
    let mut pcs: Vec<Vec<f64>> = Vec::with_capacity(n_pcs);
    let mut explained_variance_pct = Vec::with_capacity(n_pcs);
    for &idx in order.iter().take(n_pcs) {
        let lam = eigvals[idx].max(0.0);
        explained_variance_pct.push(((lam / total_var.max(1e-12)) * 100.0).clamp(0.0, 100.0) as f32);
        let mut vec_d = vec![0.0f64; dim];
        for m in 0..k {
            let coeff = eigvecs_small[m][idx];
            for j in 0..dim {
                vec_d[j] += coeff * q[m][j];
            }
        }
        // Deterministic sign convention: make largest-magnitude element positive
        if let Some((_, &max_v)) = vec_d
            .iter()
            .enumerate()
            .max_by(|a, b_v| a.1.abs().total_cmp(&b_v.1.abs()))
        {
            if max_v < 0.0 {
                for v in &mut vec_d {
                    *v = -*v;
                }
            }
        }
        pcs.push(vec_d);
    }

    // Project all frames onto PC1, PC2, PC3 (Å)
    let mut frames_out = Vec::with_capacity(n_frames);
    let mut pc1_min = f32::INFINITY;
    let mut pc1_max = f32::NEG_INFINITY;
    let mut pc2_min = f32::INFINITY;
    let mut pc2_max = f32::NEG_INFINITY;

    for t in 0..n_frames {
        let row = &dx[t * dim..(t + 1) * dim];
        let p1 = dot_slice(row, &pcs[0]) as f32;
        let p2 = if pcs.len() > 1 {
            dot_slice(row, &pcs[1]) as f32
        } else {
            0.0
        };
        let p3 = if pcs.len() > 2 {
            dot_slice(row, &pcs[2]) as f32
        } else {
            0.0
        };
        pc1_min = pc1_min.min(p1);
        pc1_max = pc1_max.max(p1);
        pc2_min = pc2_min.min(p2);
        pc2_max = pc2_max.max(p2);
        frames_out.push(MdPcaFramePoint {
            frame_index: frame_indices[t],
            time_ps: frame_times_ps[t],
            pc1: p1,
            pc2: p2,
            pc3: p3,
            cluster_id: cluster_ids.get(t).copied().unwrap_or(0),
        });
    }

    let pad1 = ((pc1_max - pc1_min).abs() * 0.08).max(0.5);
    let pad2 = ((pc2_max - pc2_min).abs() * 0.08).max(0.5);
    let g1_min = pc1_min - pad1;
    let g1_max = pc1_max + pad1;
    let g2_min = pc2_min - pad2;
    let g2_max = pc2_max + pad2;
    let span1 = (g1_max - g1_min).max(1e-5);
    let span2 = (g2_max - g2_min).max(1e-5);

    // 2D raw histogram + gentle Gaussian KDE smoothing (sigma = 0.85 bin)
    let g = FEL_GRID_SIZE;
    let mut raw_hist = vec![0.0f64; g * g];
    for pt in &frames_out {
        let cx = (((pt.pc1 - g1_min) / span1) * (g as f32))
            .floor()
            .clamp(0.0, (g - 1) as f32) as usize;
        let cy = (((pt.pc2 - g2_min) / span2) * (g as f32))
            .floor()
            .clamp(0.0, (g - 1) as f32) as usize;
        raw_hist[cy * g + cx] += 1.0;
    }

    let sigma = 0.85f64;
    let inv_2s2 = 1.0 / (2.0 * sigma * sigma);
    let mut smooth = vec![0.0f64; g * g];
    let mut max_density = 0.0f64;
    for r in 0..g {
        for c in 0..g {
            let mut acc = 0.0f64;
            let mut has_near_raw = false;
            for dr in -2isize..=2 {
                let rr = r as isize + dr;
                if rr < 0 || rr >= g as isize {
                    continue;
                }
                for dc in -2isize..=2 {
                    let cc = c as isize + dc;
                    if cc < 0 || cc >= g as isize {
                        continue;
                    }
                    let rv = raw_hist[(rr as usize) * g + (cc as usize)];
                    if rv > 0.0 {
                        let d2 = (dr * dr + dc * dc) as f64;
                        if dr.abs() <= 1 && dc.abs() <= 1 {
                            has_near_raw = true;
                        }
                        acc += rv * (-d2 * inv_2s2).exp();
                    }
                }
            }
            if has_near_raw && acc > 1e-6 {
                smooth[r * g + c] = acc;
                if acc > max_density {
                    max_density = acc;
                }
            }
        }
    }

    let temp_k = f64::from(temperature_k.clamp(10.0, 2000.0));
    let kbt = KB_KCAL_MOL_K * temp_k;
    let mut fel_grid_kcal_mol: Vec<Option<f32>> = vec![None; g * g];
    let mut max_dg = 0.0f32;
    if max_density > 0.0 {
        for i in 0..(g * g) {
            let d = smooth[i];
            if d > 1e-6 {
                let dg = (-kbt * (d / max_density).ln()).max(0.0) as f32;
                if dg > max_dg {
                    max_dg = dg;
                }
                fel_grid_kcal_mol[i] = Some(dg);
            }
        }
    }

    // Detect up to 5 distinct local free-energy basins (local minima in smoothed FEL)
    let mut cand_minima: Vec<(f32, usize, usize)> = Vec::new();
    for r in 0..g {
        for c in 0..g {
            let Some(val) = fel_grid_kcal_mol[r * g + c] else {
                continue;
            };
            let mut is_min = true;
            for dr in -1isize..=1 {
                for dc in -1isize..=1 {
                    if dr == 0 && dc == 0 {
                        continue;
                    }
                    let rr = r as isize + dr;
                    let cc = c as isize + dc;
                    if rr >= 0 && rr < g as isize && cc >= 0 && cc < g as isize {
                        if let Some(nb) = fel_grid_kcal_mol[(rr as usize) * g + (cc as usize)] {
                            if nb < val - 1e-5 {
                                is_min = false;
                                break;
                            }
                        }
                    }
                }
                if !is_min {
                    break;
                }
            }
            if is_min {
                cand_minima.push((val, r, c));
            }
        }
    }
    cand_minima.sort_by(|a, b_m| a.0.total_cmp(&b_m.0));

    let mut chosen_cells: Vec<(f32, usize, usize)> = Vec::new();
    for (dg, r, c) in cand_minima {
        let too_close = chosen_cells.iter().any(|&(_, cr, cc)| {
            let dr = (r as isize - cr as isize) as f32;
            let dc = (c as isize - cc as isize) as f32;
            (dr * dr + dc * dc).sqrt() < 4.0
        });
        if !too_close {
            chosen_cells.push((dg, r, c));
            if chosen_cells.len() >= 5 {
                break;
            }
        }
    }

    let mut basins = Vec::with_capacity(chosen_cells.len());
    let cell_w = span1 / (g as f32);
    let cell_h = span2 / (g as f32);
    let rad1 = cell_w * 2.2;
    let rad2 = cell_h * 2.2;

    for (bi, &(dg, r, c)) in chosen_cells.iter().enumerate() {
        let b_pc1 = g1_min + (c as f32 + 0.5) * cell_w;
        let b_pc2 = g2_min + (r as f32 + 0.5) * cell_h;
        let mut best_pt: Option<(f32, &MdPcaFramePoint)> = None;
        let mut near_count = 0usize;
        for pt in &frames_out {
            let d1 = (pt.pc1 - b_pc1) / rad1.max(1e-4);
            let d2 = (pt.pc2 - b_pc2) / rad2.max(1e-4);
            let d_norm = d1 * d1 + d2 * d2;
            if d_norm <= 1.0 {
                near_count += 1;
            }
            let d_euclid = (pt.pc1 - b_pc1).powi(2) + (pt.pc2 - b_pc2).powi(2);
            if best_pt.is_none_or(|(bd, _)| d_euclid < bd) {
                best_pt = Some((d_euclid, pt));
            }
        }
        if let Some((_, rep)) = best_pt {
            basins.push(MdFelBasin {
                basin_id: (bi + 1) as u16,
                pc1: rep.pc1,
                pc2: rep.pc2,
                delta_g_kcal_mol: dg,
                population_pct: ((near_count as f32) * 100.0) / (n_frames as f32),
                representative_frame_index: rep.frame_index,
                time_ps: rep.time_ps,
            });
        }
    }

    Some(MdPcaFelReport {
        explained_variance_pct,
        pc1_min: g1_min,
        pc1_max: g1_max,
        pc2_min: g2_min,
        pc2_max: g2_max,
        fel_grid_size: g,
        temperature_k: temp_k as f32,
        max_delta_g_kcal_mol: max_dg.max(0.5),
        fel_grid_kcal_mol,
        basins,
        frames: frames_out,
    })
}

/// Daura et al. (1999) GROMOS RMSD clustering over aligned Cα trajectories.
fn compute_gromos_clustering(
    ca_frames: &[Vec<f32>],
    n_ca: usize,
    frame_indices: &[usize],
    frame_times_ps: &[f32],
    cutoff_angstrom: f32,
) -> Option<MdClusteringReport> {
    let n_frames = ca_frames.len();
    if n_frames < 2 || n_ca < 2 {
        return None;
    }
    let cutoff = cutoff_angstrom.clamp(0.2, 10.0);
    let cutoff_sq_sum = (cutoff as f64) * (cutoff as f64) * (n_ca as f64);

    // Evenly subsample up to MAX_CLUSTERING_SAMPLES frames for O(M^2) pairwise matrix
    let sample_slots: Vec<usize> = if n_frames <= MAX_CLUSTERING_SAMPLES {
        (0..n_frames).collect()
    } else {
        (0..MAX_CLUSTERING_SAMPLES)
            .map(|i| (i * (n_frames - 1)) / (MAX_CLUSTERING_SAMPLES - 1))
            .collect()
    };
    let m = sample_slots.len();

    // Precompute neighbor adjacency lists within cutoff
    let mut neighbors: Vec<Vec<usize>> = vec![Vec::new(); m];
    for i in 0..m {
        neighbors[i].push(i);
        let fi = &ca_frames[sample_slots[i]];
        for j in (i + 1)..m {
            let fj = &ca_frames[sample_slots[j]];
            let mut sq = 0.0f64;
            for (a, b) in fi.iter().zip(fj.iter()) {
                let d = f64::from(*a - *b);
                sq += d * d;
                if sq > cutoff_sq_sum {
                    break;
                }
            }
            if sq <= cutoff_sq_sum {
                neighbors[i].push(j);
                neighbors[j].push(i);
            }
        }
    }

    // Greedy Daura (1999) extraction of cluster medoids
    let mut alive = vec![true; m];
    let mut medoid_slots: Vec<usize> = Vec::new();
    let mut remaining = m;

    while remaining > 0 && medoid_slots.len() < MAX_CLUSTERS_OUT {
        let mut best_i = None;
        let mut best_cnt = 0usize;
        for i in 0..m {
            if !alive[i] {
                continue;
            }
            let cnt = neighbors[i].iter().filter(|&&nb| alive[nb]).count();
            if cnt > best_cnt {
                best_cnt = cnt;
                best_i = Some(i);
            }
        }
        let Some(center) = best_i else {
            break;
        };
        medoid_slots.push(sample_slots[center]);
        let members: Vec<usize> = neighbors[center]
            .iter()
            .copied()
            .filter(|&nb| alive[nb])
            .collect();
        for nb in members {
            alive[nb] = false;
            remaining = remaining.saturating_sub(1);
        }
    }

    // Assign ALL analyzed frames to their closest medoid (strictly within cutoff, or 0 for singleton tail)
    let n_clusters = medoid_slots.len();
    let mut frame_cluster_ids = vec![0u16; n_frames];
    let mut counts = vec![0usize; n_clusters];
    let mut intra_rmsd_sums = vec![0.0f64; n_clusters];

    for t in 0..n_frames {
        let ft = &ca_frames[t];
        let mut best_c: Option<(usize, f64)> = None;
        for (ci, &mslot) in medoid_slots.iter().enumerate() {
            let fm = &ca_frames[mslot];
            let mut sq = 0.0f64;
            for (a, b) in ft.iter().zip(fm.iter()) {
                let d = f64::from(*a - *b);
                sq += d * d;
            }
            let rmsd = (sq / (n_ca as f64)).sqrt();
            if rmsd <= f64::from(cutoff) && best_c.is_none_or(|(_, br)| rmsd < br) {
                best_c = Some((ci, rmsd));
            }
        }
        if let Some((ci, rmsd)) = best_c {
            frame_cluster_ids[t] = (ci + 1) as u16;
            counts[ci] += 1;
            intra_rmsd_sums[ci] += rmsd;
        }
    }

    // Sort clusters by actual full-trajectory population descending and remap IDs 1..K
    let mut order: Vec<usize> = (0..n_clusters).filter(|&ci| counts[ci] > 0).collect();
    order.sort_by(|&a, &b| counts[b].cmp(&counts[a]));
    let mut remap = vec![0u16; n_clusters + 1];
    let mut clusters = Vec::with_capacity(order.len());
    for (new_idx, &old_ci) in order.iter().enumerate() {
        let cid = (new_idx + 1) as u16;
        remap[old_ci + 1] = cid;
        let mslot = medoid_slots[old_ci];
        let size = counts[old_ci];
        clusters.push(MdClusterSummary {
            cluster_id: cid,
            size,
            population_pct: ((size as f32) * 100.0) / (n_frames as f32),
            medoid_frame_index: frame_indices[mslot],
            medoid_time_ps: frame_times_ps[mslot],
            mean_intra_rmsd_angstrom: (intra_rmsd_sums[old_ci] / (size.max(1) as f64)) as f32,
        });
    }
    for cid in &mut frame_cluster_ids {
        *cid = remap[*cid as usize];
    }

    Some(MdClusteringReport {
        algorithm: "GROMOS (Daura 1999)".to_string(),
        cutoff_angstrom: cutoff,
        total_frames: n_frames,
        sampled_frames: m,
        clusters,
        frame_cluster_ids,
    })
}

/// Computes normalized Cα Dynamic Cross-Correlation Matrix C_ij ∈ [-1, +1] and top pairs.
fn compute_dccm(
    topo: &MdTopology,
    ca_res_indices: &[usize],
    dx: &[f64],
    n_frames: usize,
    n_ca: usize,
) -> Option<MdDccmReport> {
    if n_frames < 3 || n_ca < 4 {
        return None;
    }
    let dim = n_ca * 3;
    // Subsample up to 250 evenly spaced frames for fast O(N_r^2 * M) correlation accumulation
    let stride = (n_frames / 250).max(1);
    let sample_t: Vec<usize> = (0..n_frames).step_by(stride).collect();

    // Per-residue norm sqrt(sum_t ||Δr_i(t)||^2)
    let mut norms = vec![0.0f64; n_ca];
    for &t in &sample_t {
        let row = &dx[t * dim..(t + 1) * dim];
        for (i, norm_slot) in norms.iter_mut().enumerate().take(n_ca) {
            let o = i * 3;
            *norm_slot += row[o] * row[o] + row[o + 1] * row[o + 1] + row[o + 2] * row[o + 2];
        }
    }
    for v in &mut norms {
        *v = v.sqrt();
    }

    // Downsample grid indices evenly to <= MAX_DCCM_GRID for crisp SVG matrix
    let grid_size = n_ca.min(MAX_DCCM_GRID);
    let grid_res_slots: Vec<usize> = if n_ca <= grid_size {
        (0..n_ca).collect()
    } else {
        (0..grid_size)
            .map(|g| (g * (n_ca - 1)) / (grid_size - 1))
            .collect()
    };

    let residue_labels: Vec<String> = grid_res_slots
        .iter()
        .map(|&slot| {
            let r = &topo.residues[ca_res_indices[slot]];
            format!("{} {}:{}", r.res_name, r.chain, r.res_seq)
        })
        .collect();
    let residue_keys: Vec<String> = grid_res_slots
        .iter()
        .map(|&slot| {
            let r = &topo.residues[ca_res_indices[slot]];
            format!("{}:{}", r.chain, r.res_seq)
        })
        .collect();

    let mut matrix = vec![0.0f32; grid_size * grid_size];
    let mut corr_pairs: Vec<MdDccmPair> = Vec::new();
    let mut anti_pairs: Vec<MdDccmPair> = Vec::new();

    for gi in 0..grid_size {
        let i = grid_res_slots[gi];
        matrix[gi * grid_size + gi] = 1.0;
        let ni = norms[i];
        for gj in (gi + 1)..grid_size {
            let j = grid_res_slots[gj];
            let nj = norms[j];
            let c_ij = if ni > 1e-8 && nj > 1e-8 {
                let mut acc = 0.0f64;
                let oi = i * 3;
                let oj = j * 3;
                for &t in &sample_t {
                    let row = &dx[t * dim..(t + 1) * dim];
                    acc += row[oi] * row[oj]
                        + row[oi + 1] * row[oj + 1]
                        + row[oi + 2] * row[oj + 2];
                }
                (acc / (ni * nj)).clamp(-1.0, 1.0) as f32
            } else {
                0.0
            };
            matrix[gi * grid_size + gj] = c_ij;
            matrix[gj * grid_size + gi] = c_ij;

            // Track non-local strongly correlated/anti-correlated pairs (|res_i - res_j| >= 8)
            if j.abs_diff(i) >= 8 {
                if c_ij >= 0.55 {
                    corr_pairs.push(MdDccmPair {
                        res_i_label: residue_labels[gi].clone(),
                        res_j_label: residue_labels[gj].clone(),
                        res_i_key: residue_keys[gi].clone(),
                        res_j_key: residue_keys[gj].clone(),
                        corr: c_ij,
                    });
                } else if c_ij <= -0.35 {
                    anti_pairs.push(MdDccmPair {
                        res_i_label: residue_labels[gi].clone(),
                        res_j_label: residue_labels[gj].clone(),
                        res_i_key: residue_keys[gi].clone(),
                        res_j_key: residue_keys[gj].clone(),
                        corr: c_ij,
                    });
                }
            }
        }
    }

    corr_pairs.sort_by(|a, b| b.corr.total_cmp(&a.corr));
    corr_pairs.truncate(8);
    anti_pairs.sort_by(|a, b| a.corr.total_cmp(&b.corr));
    anti_pairs.truncate(8);

    Some(MdDccmReport {
        grid_size,
        residue_labels,
        residue_keys,
        matrix,
        top_correlated: corr_pairs,
        top_anticorrelated: anti_pairs,
    })
}

#[inline]
fn dot_slice(a: &[f64], b: &[f64]) -> f64 {
    let mut s = 0.0f64;
    for (x, y) in a.iter().zip(b.iter()) {
        s += x * y;
    }
    s
}

/// Modified Gram-Schmidt orthonormalization of rows in `vecs`.
fn orthonormalize_rows(vecs: &mut [Vec<f64>]) {
    let n = vecs.len();
    for i in 0..n {
        for j in 0..i {
            let proj = dot_slice(&vecs[i], &vecs[j]);
            let (left, right) = vecs.split_at_mut(i);
            for (vi, &vj) in right[0].iter_mut().zip(left[j].iter()) {
                *vi -= proj * vj;
            }
        }
        let norm = dot_slice(&vecs[i], &vecs[i]).sqrt();
        if norm > 1e-12 {
            let inv = 1.0 / norm;
            for v in &mut vecs[i] {
                *v *= inv;
            }
        } else {
            // Deterministic orthogonal fallback unit vector
            let dim = vecs[i].len();
            vecs[i].fill(0.0);
            if dim > 0 {
                vecs[i][i % dim] = 1.0;
            }
        }
    }
}

/// Cyclic Jacobi eigen-decomposition for a small symmetric `k × k` matrix (`k <= 8`).
fn jacobi_symmetric_eigen(a_in: &[Vec<f64>]) -> (Vec<f64>, Vec<Vec<f64>>) {
    let k = a_in.len();
    let mut a = a_in.to_vec();
    let mut v = vec![vec![0.0f64; k]; k];
    for (i, row) in v.iter_mut().enumerate() {
        row[i] = 1.0;
    }
    for _sweep in 0..40 {
        let mut max_off = 0.0f64;
        for p in 0..k {
            for q in (p + 1)..k {
                let apq = a[p][q];
                if apq.abs() > max_off {
                    max_off = apq.abs();
                }
                if apq.abs() < 1e-14 {
                    continue;
                }
                let app = a[p][p];
                let aqq = a[q][q];
                let tau = (aqq - app) / (2.0 * apq);
                let t = if tau >= 0.0 {
                    1.0 / (tau + (1.0 + tau * tau).sqrt())
                } else {
                    -1.0 / (-tau + (1.0 + tau * tau).sqrt())
                };
                let c = 1.0 / (1.0 + t * t).sqrt();
                let s = t * c;

                a[p][p] = app - t * apq;
                a[q][q] = aqq + t * apq;
                a[p][q] = 0.0;
                a[q][p] = 0.0;

                for r in 0..k {
                    if r != p && r != q {
                        let arp = a[r][p];
                        let arq = a[r][q];
                        a[r][p] = c * arp - s * arq;
                        a[p][r] = a[r][p];
                        a[r][q] = s * arp + c * arq;
                        a[q][r] = a[r][q];
                    }
                    let vrp = v[r][p];
                    let vrq = v[r][q];
                    v[r][p] = c * vrp - s * vrq;
                    v[r][q] = s * vrp + c * vrq;
                }
            }
        }
        if max_off < 1e-12 {
            break;
        }
    }
    let eigvals = (0..k).map(|i| a[i][i]).collect();
    (eigvals, v)
}
