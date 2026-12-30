// SPDX-License-Identifier: Apache-2.0
//! Cryo-EM Real-Space Q-Score & Half-Map FSC Fidelity Validation (`v1.0.0`).
//!
//! Implements Pintilie et al. (2020) *Nature Methods* per-atom radial Gaussian Q-score
//! (`sigma = 0.6 Å` default, radial shells `0.0..=2.0 Å` sampled on Fibonacci spheres around each
//! atom and trilinearly interpolated from a [`ParsedCcp4Map`]) plus half-map correlation fidelity.

use serde::{Deserialize, Serialize};

use crate::density::ParsedCcp4Map;

/// Per-atom Cryo-EM Q-score record.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AtomQScore {
    pub atom_index: usize,
    pub q_score: f32,
    pub center_density: f32,
    pub sampled_points: usize,
}

/// Complete Cryo-EM real-space Q-score validation report.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CryoEmQScoreReport {
    pub sigma_angstrom: f32,
    pub atom_count: usize,
    pub mean_q_score: f32,
    pub median_q_score: f32,
    pub min_q_score: f32,
    pub max_q_score: f32,
    /// Fraction of atoms with Q-score >= 0.40 (standard ~3 Å well-resolved threshold).
    pub fraction_well_resolved: f32,
    pub per_atom: Vec<AtomQScore>,
}

/// One spatial shell in a half-map fidelity / FSC profile.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HalfMapShellPoint {
    pub shell_index: usize,
    pub radius_voxels: f32,
    pub fsc_correlation: f32,
    pub voxel_pairs: usize,
}

/// Half-map consistency & radial shell correlation report.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HalfMapFscReport {
    pub global_pearson_r: f32,
    pub shell_count: usize,
    pub shells_above_0143: usize,
    pub shells_above_0500: usize,
    pub estimated_resolution_angstrom: Option<f32>,
    pub shells: Vec<HalfMapShellPoint>,
}

fn fibonacci_sphere_directions(n: usize) -> Vec<[f64; 3]> {
    let golden = std::f64::consts::PI * (3.0 - 5.0_f64.sqrt());
    let mut dirs = Vec::with_capacity(n);
    for i in 0..n {
        let y = 1.0 - (2.0 * (i as f64) + 1.0) / (n as f64);
        let r = (1.0 - y * y).max(0.0).sqrt();
        let theta = golden * (i as f64);
        dirs.push([theta.cos() * r, y, theta.sin() * r]);
    }
    dirs
}

fn pearson_r(xs: &[f64], ys: &[f64]) -> f64 {
    let n = xs.len().min(ys.len());
    if n < 2 {
        return 0.0;
    }
    let nf = n as f64;
    let mx = xs[..n].iter().sum::<f64>() / nf;
    let my = ys[..n].iter().sum::<f64>() / nf;
    let mut cov = 0.0;
    let mut vx = 0.0;
    let mut vy = 0.0;
    for i in 0..n {
        let dx = xs[i] - mx;
        let dy = ys[i] - my;
        cov += dx * dy;
        vx += dx * dx;
        vy += dy * dy;
    }
    if vx <= 1e-18 || vy <= 1e-18 {
        return 0.0;
    }
    (cov / (vx * vy).sqrt()).clamp(-1.0, 1.0)
}

/// Computes Pintilie-style per-atom Cryo-EM Q-scores against a parsed CCP4/MRC2014 density map.
///
/// Reference Gaussian: `g(r) = exp(-0.5 * (r / sigma)^2)` sampled across radial shells
/// `r in {0.0, 0.25, 0.50, 0.75, 1.00, 1.25, 1.50, 1.75, 2.00} Å` (`8` Fibonacci directions per
/// non-zero shell). Higher Q-score (`-> 1.0`) means sharp atom-centered density match.
pub fn compute_cryoem_qscore(
    map: &ParsedCcp4Map,
    atom_coords_world: &[[f64; 3]],
    sigma_angstrom: f64,
) -> CryoEmQScoreReport {
    let sigma = sigma_angstrom.clamp(0.25, 2.5);
    let inv_2s2 = 0.5 / (sigma * sigma);
    let shells: [f64; 8] = [0.25, 0.50, 0.75, 1.00, 1.25, 1.50, 1.75, 2.00];
    let dirs = fibonacci_sphere_directions(8);

    let mut per_atom = Vec::with_capacity(atom_coords_world.len());
    let mut q_vals: Vec<f32> = Vec::with_capacity(atom_coords_world.len());

    for (idx, &[ax, ay, az]) in atom_coords_world.iter().enumerate() {
        let mut map_samples: Vec<f64> = Vec::with_capacity(1 + shells.len() * dirs.len());
        let mut ref_samples: Vec<f64> = Vec::with_capacity(1 + shells.len() * dirs.len());

        let center_density = map.sample_raw(ax, ay, az).unwrap_or(0.0);
        if let Some(v0) = map.sample_raw(ax, ay, az) {
            map_samples.push(f64::from(v0));
            ref_samples.push(1.0); // exp(0) = 1.0
        }

        for &r in &shells {
            let g_r = (-r * r * inv_2s2).exp();
            for &[dx, dy, dz] in &dirs {
                if let Some(v) = map.sample_raw(ax + r * dx, ay + r * dy, az + r * dz) {
                    map_samples.push(f64::from(v));
                    ref_samples.push(g_r);
                }
            }
        }

        let q = pearson_r(&map_samples, &ref_samples) as f32;
        q_vals.push(q);
        per_atom.push(AtomQScore {
            atom_index: idx,
            q_score: q,
            center_density,
            sampled_points: map_samples.len(),
        });
    }

    if q_vals.is_empty() {
        return CryoEmQScoreReport {
            sigma_angstrom: sigma as f32,
            atom_count: 0,
            mean_q_score: 0.0,
            median_q_score: 0.0,
            min_q_score: 0.0,
            max_q_score: 0.0,
            fraction_well_resolved: 0.0,
            per_atom,
        };
    }

    let sum: f64 = q_vals.iter().map(|&q| f64::from(q)).sum();
    let mean = (sum / q_vals.len() as f64) as f32;
    let well_resolved = q_vals.iter().filter(|&&q| q >= 0.40).count();
    let mut sorted = q_vals.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let mid = sorted.len() / 2;
    let median = if sorted.len().is_multiple_of(2) {
        0.5 * (sorted[mid - 1] + sorted[mid])
    } else {
        sorted[mid]
    };

    CryoEmQScoreReport {
        sigma_angstrom: sigma as f32,
        atom_count: q_vals.len(),
        mean_q_score: mean,
        median_q_score: median,
        min_q_score: sorted[0],
        max_q_score: *sorted.last().unwrap_or(&0.0),
        fraction_well_resolved: (well_resolved as f32) / (q_vals.len() as f32),
        per_atom,
    }
}

/// Computes half-map consistency & radial shell correlation fidelity between two same-grid
/// half-maps (`half_a`, `half_b`) with standard `0.143` and `0.500` thresholds.
pub fn compute_half_map_fsc(
    half_a: &ParsedCcp4Map,
    half_b: &ParsedCcp4Map,
    num_shells: usize,
) -> Option<HalfMapFscReport> {
    if half_a.nx != half_b.nx
        || half_a.ny != half_b.ny
        || half_a.nz != half_b.nz
        || half_a.data.len() != half_b.data.len()
        || half_a.data.is_empty()
    {
        return None;
    }

    let a64: Vec<f64> = half_a.data.iter().map(|&v| f64::from(v)).collect();
    let b64: Vec<f64> = half_b.data.iter().map(|&v| f64::from(v)).collect();
    let global_r = pearson_r(&a64, &b64) as f32;

    let n_shells = num_shells.clamp(4, 32);
    let cx = (half_a.nx as f64) * 0.5;
    let cy = (half_a.ny as f64) * 0.5;
    let cz = (half_a.nz as f64) * 0.5;
    let max_r = (cx.min(cy).min(cz)).max(1.0);

    let mut shell_a: Vec<Vec<f64>> = vec![Vec::new(); n_shells];
    let mut shell_b: Vec<Vec<f64>> = vec![Vec::new(); n_shells];

    for z in 0..half_a.nz {
        let dz = (z as f64) - cz;
        for y in 0..half_a.ny {
            let dy = (y as f64) - cy;
            let row_off = half_a.nx * (y + half_a.ny * z);
            for x in 0..half_a.nx {
                let dx = (x as f64) - cx;
                let r = (dx * dx + dy * dy + dz * dz).sqrt();
                let bin = ((r / max_r) * (n_shells as f64)).floor() as usize;
                let idx = bin.min(n_shells - 1);
                let flat = row_off + x;
                shell_a[idx].push(f64::from(half_a.data[flat]));
                shell_b[idx].push(f64::from(half_b.data[flat]));
            }
        }
    }

    let spacing = half_a.voxel_spacing_angstrom();
    let mean_vox = ((spacing[0] + spacing[1] + spacing[2]) / 3.0).max(0.1);
    let mut shells = Vec::with_capacity(n_shells);
    let mut above_0143 = 0usize;
    let mut above_0500 = 0usize;
    let mut highest_pass_shell: Option<usize> = None;

    for s in 0..n_shells {
        let fsc = pearson_r(&shell_a[s], &shell_b[s]) as f32;
        if fsc >= 0.143 {
            above_0143 += 1;
            highest_pass_shell = Some(s + 1);
        }
        if fsc >= 0.500 {
            above_0500 += 1;
        }
        shells.push(HalfMapShellPoint {
            shell_index: s,
            radius_voxels: (((s as f64) + 0.5) * max_r / (n_shells as f64)) as f32,
            fsc_correlation: fsc,
            voxel_pairs: shell_a[s].len(),
        });
    }

    // Nyquist resolution = 2 * voxel_spacing; scale inversely by highest passing shell fraction
    let estimated_resolution_angstrom = highest_pass_shell.map(|k| {
        let frac = (k as f32 / n_shells as f32).clamp(0.1, 1.0);
        (2.0 * mean_vox) / frac
    });

    Some(HalfMapFscReport {
        global_pearson_r: global_r,
        shell_count: n_shells,
        shells_above_0143: above_0143,
        shells_above_0500: above_0500,
        estimated_resolution_angstrom,
        shells,
    })
}
