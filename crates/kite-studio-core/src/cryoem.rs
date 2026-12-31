// SPDX-License-Identifier: Apache-2.0
//! Cryo-EM Real-Space Q-Score & 3D Fourier-Space Half-Map FSC (`v1.0.0`).
//!
//! - **Q-Score (`compute_cryoem_qscore`)**: Pintilie-style (Pintilie et al., *Nature Methods* 2020)
//!   per-atom radial Gaussian correlation (`sigma = 0.6 Å` default, radial shells `0.0..=2.0 Å`
//!   sampled on Fibonacci spheres around each atom with nearest-neighbor Voronoi sample exclusion
//!   so sample points closer to another atom are discarded before correlation).
//! - **Half-Map FSC (`compute_half_map_fsc`)**: Genuine 3D reciprocal-space Fourier Shell
//!   Correlation computed via exact separable 3D DFT (Cooley-Tukey radix-2 FFT + Bluestein chirp-z
//!   for arbitrary grid dimensions), voxel-spacing-aware spatial-frequency shells, and first
//!   downward threshold-crossing interpolation at the gold-standard `0.143` and `0.500` cutoffs.

use std::f64::consts::PI;

use serde::{Deserialize, Serialize};

use crate::density::ParsedCcp4Map;

pub const QSCORE_METHOD_NOTE: &str = "Pintilie-style radial Gaussian Q-score with nearest-neighbor Voronoi sample exclusion (experimental EMDB calibration pending).";

/// Per-atom Cryo-EM Q-score record.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AtomQScore {
    pub atom_index: usize,
    pub q_score: f32,
    pub center_density: f32,
    pub sampled_points: usize,
    pub excluded_neighbor_points: usize,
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
    /// Fraction of atoms with Q-score >= 0.40 (typical ~3 Å resolved reference threshold).
    pub fraction_well_resolved: f32,
    pub method_note: String,
    pub per_atom: Vec<AtomQScore>,
}

/// One reciprocal-space frequency shell in a 3D Fourier Shell Correlation (FSC) curve.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HalfMapShellPoint {
    pub shell_index: usize,
    /// Mean reciprocal-space spatial frequency in this shell (`Å⁻¹`).
    pub spatial_freq_inv_angstrom: f32,
    /// Corresponding resolution `1 / s` (`Å`).
    pub resolution_angstrom: f32,
    /// Complex Fourier Shell Correlation `Re(Σ F1·F2*) / sqrt(Σ|F1|² · Σ|F2|²)`.
    pub fsc_correlation: f32,
    /// Number of complex reciprocal-space lattice points in this shell.
    pub fourier_pairs: usize,
}

/// Genuine 3D reciprocal-space half-map Fourier Shell Correlation (FSC) report.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct HalfMapFscReport {
    pub global_pearson_r: f32,
    pub nyquist_resolution_angstrom: f32,
    pub shell_count: usize,
    pub shells_above_0143: usize,
    pub shells_above_0500: usize,
    /// Gold-standard FSC=0.143 resolution via first downward crossing linear interpolation (`Å`).
    pub resolution_0143_angstrom: Option<f32>,
    /// True when FSC remained >= 0.143 through the highest populated shell (Nyquist-limited, censored).
    #[serde(default)]
    pub nyquist_limited_0143: bool,
    /// Conservative FSC=0.500 resolution via first downward crossing linear interpolation (`Å`).
    pub resolution_0500_angstrom: Option<f32>,
    /// True when FSC remained >= 0.500 through the highest populated shell (Nyquist-limited, censored).
    #[serde(default)]
    pub nyquist_limited_0500: bool,
    pub shells: Vec<HalfMapShellPoint>,
}

#[derive(Debug, Clone, Copy, Default)]
struct C64 {
    re: f64,
    im: f64,
}

impl C64 {
    #[inline]
    fn new(re: f64, im: f64) -> Self {
        Self { re, im }
    }
    #[inline]
    fn add(self, o: Self) -> Self {
        Self::new(self.re + o.re, self.im + o.im)
    }
    #[inline]
    fn sub(self, o: Self) -> Self {
        Self::new(self.re - o.re, self.im - o.im)
    }
    #[inline]
    fn mul(self, o: Self) -> Self {
        Self::new(self.re * o.re - self.im * o.im, self.re * o.im + self.im * o.re)
    }
    #[inline]
    fn norm_sq(self) -> f64 {
        self.re * self.re + self.im * self.im
    }
}

/// In-place iterative radix-2 Cooley-Tukey FFT (`buf.len()` must be a power of 2).
fn fft_radix2_in_place(buf: &mut [C64], inverse: bool) {
    let n = buf.len();
    if n <= 1 {
        return;
    }
    // Bit-reversal permutation
    let mut j = 0usize;
    for i in 1..n {
        let mut bit = n >> 1;
        while (j & bit) != 0 {
            j ^= bit;
            bit >>= 1;
        }
        j ^= bit;
        if i < j {
            buf.swap(i, j);
        }
    }
    let sign = if inverse { 1.0 } else { -1.0 };
    let mut len = 2usize;
    while len <= n {
        let half = len >> 1;
        let angle = sign * 2.0 * PI / (len as f64);
        let wlen = C64::new(angle.cos(), angle.sin());
        for start in (0..n).step_by(len) {
            let mut w = C64::new(1.0, 0.0);
            for k in 0..half {
                let u = buf[start + k];
                let v = buf[start + k + half].mul(w);
                buf[start + k] = u.add(v);
                buf[start + k + half] = u.sub(v);
                w = w.mul(wlen);
            }
        }
        len <<= 1;
    }
    if inverse {
        let inv_n = 1.0 / (n as f64);
        for c in buf.iter_mut() {
            c.re *= inv_n;
            c.im *= inv_n;
        }
    }
}

/// Precomputed 1D exact DFT plan supporting arbitrary length `n` via radix-2 or Bluestein chirp-z.
struct Fft1DPlan {
    n: usize,
    is_pow2: bool,
    m: usize,
    chirp: Vec<C64>,
    b_fft: Vec<C64>,
}

impl Fft1DPlan {
    fn new(n: usize) -> Self {
        let is_pow2 = n.is_power_of_two();
        if is_pow2 || n <= 1 {
            return Self {
                n,
                is_pow2: true,
                m: n,
                chirp: Vec::new(),
                b_fft: Vec::new(),
            };
        }
        let m = (2 * n - 1).next_power_of_two();
        let mut chirp = Vec::with_capacity(n);
        for k in 0..n {
            // w_k = exp(-i * pi * k^2 / n)
            let theta = -PI * ((k * k) % (2 * n)) as f64 / (n as f64);
            chirp.push(C64::new(theta.cos(), theta.sin()));
        }
        let mut b = vec![C64::default(); m];
        b[0] = C64::new(1.0, 0.0);
        for k in 1..n {
            // conj(w_k) = exp(+i * pi * k^2 / n)
            let c = C64::new(chirp[k].re, -chirp[k].im);
            b[k] = c;
            b[m - k] = c;
        }
        fft_radix2_in_place(&mut b, false);
        Self {
            n,
            is_pow2: false,
            m,
            chirp,
            b_fft: b,
        }
    }

    fn forward_in_place(&self, line: &mut [C64], scratch: &mut [C64]) {
        if self.n <= 1 {
            return;
        }
        if self.is_pow2 {
            fft_radix2_in_place(line, false);
            return;
        }
        for c in scratch[..self.m].iter_mut() {
            *c = C64::default();
        }
        for i in 0..self.n {
            scratch[i] = line[i].mul(self.chirp[i]);
        }
        fft_radix2_in_place(&mut scratch[..self.m], false);
        for i in 0..self.m {
            scratch[i] = scratch[i].mul(self.b_fft[i]);
        }
        fft_radix2_in_place(&mut scratch[..self.m], true);
        for i in 0..self.n {
            line[i] = scratch[i].mul(self.chirp[i]);
        }
    }
}

/// Exact 3D forward discrete Fourier transform of a real volume stored in `x + nx*(y + ny*z)` order.
fn fft3d_real(data: &[f32], nx: usize, ny: usize, nz: usize) -> Vec<C64> {
    let mut vol: Vec<C64> = data.iter().map(|&v| C64::new(f64::from(v), 0.0)).collect();
    let plan_x = Fft1DPlan::new(nx);
    let plan_y = Fft1DPlan::new(ny);
    let plan_z = Fft1DPlan::new(nz);

    let max_m = plan_x.m.max(plan_y.m).max(plan_z.m).max(1);
    let mut scratch = vec![C64::default(); max_m];

    // Transform along X (contiguous)
    for z in 0..nz {
        for y in 0..ny {
            let off = nx * (y + ny * z);
            plan_x.forward_in_place(&mut vol[off..off + nx], &mut scratch);
        }
    }
    // Transform along Y
    let mut line_y = vec![C64::default(); ny];
    for z in 0..nz {
        for x in 0..nx {
            for y in 0..ny {
                line_y[y] = vol[x + nx * (y + ny * z)];
            }
            plan_y.forward_in_place(&mut line_y, &mut scratch);
            for y in 0..ny {
                vol[x + nx * (y + ny * z)] = line_y[y];
            }
        }
    }
    // Transform along Z
    let mut line_z = vec![C64::default(); nz];
    for y in 0..ny {
        for x in 0..nx {
            for z in 0..nz {
                line_z[z] = vol[x + nx * (y + ny * z)];
            }
            plan_z.forward_in_place(&mut line_z, &mut scratch);
            for z in 0..nz {
                vol[x + nx * (y + ny * z)] = line_z[z];
            }
        }
    }
    vol
}

fn fibonacci_sphere_directions(n: usize) -> Vec<[f64; 3]> {
    let golden = PI * (3.0 - 5.0_f64.sqrt());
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
/// non-zero shell). Sample points closer to any other atom than to the scored atom are excluded
/// (Voronoi neighbor exclusion per Pintilie et al., *Nature Methods* 2020).
pub fn compute_cryoem_qscore(
    map: &ParsedCcp4Map,
    atom_coords_world: &[[f64; 3]],
    sigma_angstrom: f64,
) -> CryoEmQScoreReport {
    let sigma = sigma_angstrom.clamp(0.25, 2.5);
    let inv_2s2 = 0.5 / (sigma * sigma);
    let shells: [f64; 8] = [0.25, 0.50, 0.75, 1.00, 1.25, 1.50, 1.75, 2.00];
    let dirs = fibonacci_sphere_directions(8);

    // Pre-filter nearby atom indices within 4.2 Å for fast Voronoi exclusion
    let max_nb_d2 = 4.2_f64 * 4.2_f64;
    let mut neighbors: Vec<Vec<usize>> = vec![Vec::new(); atom_coords_world.len()];
    for i in 0..atom_coords_world.len() {
        let [xi, yi, zi] = atom_coords_world[i];
        for j in (i + 1)..atom_coords_world.len() {
            let [xj, yj, zj] = atom_coords_world[j];
            let d2 = (xi - xj).powi(2) + (yi - yj).powi(2) + (zi - zj).powi(2);
            if d2 <= max_nb_d2 {
                neighbors[i].push(j);
                neighbors[j].push(i);
            }
        }
    }

    let mut per_atom = Vec::with_capacity(atom_coords_world.len());
    let mut q_vals: Vec<f32> = Vec::with_capacity(atom_coords_world.len());

    for (idx, &[ax, ay, az]) in atom_coords_world.iter().enumerate() {
        let mut map_samples: Vec<f64> = Vec::with_capacity(1 + shells.len() * dirs.len());
        let mut ref_samples: Vec<f64> = Vec::with_capacity(1 + shells.len() * dirs.len());
        let mut excluded_neighbor_points = 0usize;

        let center_density = map.sample_raw(ax, ay, az).unwrap_or(0.0);
        if let Some(v0) = map.sample_raw(ax, ay, az) {
            map_samples.push(f64::from(v0));
            ref_samples.push(1.0); // exp(0) = 1.0
        }

        for &r in &shells {
            let r2 = r * r;
            let g_r = (-r2 * inv_2s2).exp();
            for &[dx, dy, dz] in &dirs {
                let px = ax + r * dx;
                let py = ay + r * dy;
                let pz = az + r * dz;
                let closer_to_other = neighbors[idx].iter().any(|&nb_i| {
                    let [nx, ny, nz] = atom_coords_world[nb_i];
                    let nd2 = (px - nx).powi(2) + (py - ny).powi(2) + (pz - nz).powi(2);
                    nd2 + 1e-9 < r2
                });
                if closer_to_other {
                    excluded_neighbor_points += 1;
                    continue;
                }
                if let Some(v) = map.sample_raw(px, py, pz) {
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
            excluded_neighbor_points,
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
            method_note: QSCORE_METHOD_NOTE.to_string(),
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
        method_note: QSCORE_METHOD_NOTE.to_string(),
        per_atom,
    }
}

/// Interpolates the first downward threshold crossing across populated Fourier shells (`Å`).
/// Returns `(resolution_angstrom, nyquist_limited)` where `nyquist_limited = true` indicates the
/// curve stayed `>= threshold` all the way to the highest populated shell (censored at Nyquist).
fn first_crossing_resolution_angstrom(
    shells: &[HalfMapShellPoint],
    threshold: f32,
) -> (Option<f32>, bool) {
    let populated: Vec<&HalfMapShellPoint> = shells
        .iter()
        .filter(|s| s.fourier_pairs > 0 && s.spatial_freq_inv_angstrom > 0.0)
        .collect();
    if populated.is_empty() {
        return (None, false);
    }
    if populated[0].fsc_correlation < threshold {
        return (None, false);
    }
    for w in populated.windows(2) {
        let prev = w[0];
        let cur = w[1];
        if prev.fsc_correlation >= threshold && cur.fsc_correlation < threshold {
            let denom = (prev.fsc_correlation - cur.fsc_correlation).max(1e-9);
            let frac = ((prev.fsc_correlation - threshold) / denom).clamp(0.0, 1.0);
            let s_cross = prev.spatial_freq_inv_angstrom
                + frac * (cur.spatial_freq_inv_angstrom - prev.spatial_freq_inv_angstrom);
            if s_cross > 1e-9 {
                return (Some(1.0 / s_cross), false);
            }
        }
    }
    // Never dropped below threshold up to Nyquist -> Nyquist-limited (explicitly flagged!)
    let res = populated
        .last()
        .filter(|s| s.spatial_freq_inv_angstrom > 1e-9)
        .map(|s| 1.0 / s.spatial_freq_inv_angstrom);
    (res, res.is_some())
}

/// Computes genuine 3D reciprocal-space Fourier Shell Correlation (FSC) between two compatible
/// orthogonal XYZ half-maps (`half_a`, `half_b`) with strict CCP4 header validation (dimensions,
/// axis mapping `MAPC/MAPR/MAPS == 1/2/3`, grid starts, orthogonal unit-cell geometry, finite
/// origins, and voxel spacing), voxel-spacing-aware spatial frequency bins, and gold-standard
/// `0.143` / `0.500` first-crossing resolution interpolation.
/// Hard upper bound on voxel count for in-memory 3D FFT half-map FSC (~320^3 voxels)
/// to prevent unbounded multi-GB allocations on oversized or corrupt CCP4 headers.
pub const MAX_FSC_VOXELS: usize = 33_554_432;

fn pearson_r_f32(xs: &[f32], ys: &[f32]) -> f64 {
    let n = xs.len().min(ys.len());
    if n < 2 {
        return 0.0;
    }
    let nf = n as f64;
    let mut sum_x = 0.0_f64;
    let mut sum_y = 0.0_f64;
    for i in 0..n {
        sum_x += f64::from(xs[i]);
        sum_y += f64::from(ys[i]);
    }
    let mx = sum_x / nf;
    let my = sum_y / nf;
    let mut num = 0.0_f64;
    let mut dx2 = 0.0_f64;
    let mut dy2 = 0.0_f64;
    for i in 0..n {
        let dx = f64::from(xs[i]) - mx;
        let dy = f64::from(ys[i]) - my;
        num += dx * dy;
        dx2 += dx * dx;
        dy2 += dy * dy;
    }
    let denom = (dx2 * dy2).sqrt();
    if denom <= 1e-18 {
        0.0
    } else {
        (num / denom).clamp(-1.0, 1.0)
    }
}

pub fn compute_half_map_fsc(
    half_a: &ParsedCcp4Map,
    half_b: &ParsedCcp4Map,
    num_shells: usize,
) -> Option<HalfMapFscReport> {
    let expected_voxels = half_a
        .nx
        .checked_mul(half_a.ny)
        .and_then(|v| v.checked_mul(half_a.nz))?;
    if expected_voxels == 0
        || expected_voxels > MAX_FSC_VOXELS
        || half_a.data.len() != expected_voxels
        || half_a.nx != half_b.nx
        || half_a.ny != half_b.ny
        || half_a.nz != half_b.nz
        || half_a.ncstart != half_b.ncstart
        || half_a.nrstart != half_b.nrstart
        || half_a.nsstart != half_b.nsstart
        || half_a.mx != half_b.mx
        || half_a.my != half_b.my
        || half_a.mz != half_b.mz
        || half_a.mapc != half_b.mapc
        || half_a.mapr != half_b.mapr
        || half_a.maps != half_b.maps
        || half_a.mapc != 1
        || half_a.mapr != 2
        || half_a.maps != 3
        || half_a.data.len() != half_b.data.len()
        || half_a.data.is_empty()
        || half_a.nx < 2
        || half_a.ny < 2
        || half_a.nz < 2
    {
        return None;
    }
    // Validate orthogonal unit cell lengths & angles (90 deg +/- 0.5 deg) and agreement
    for k in 0..3 {
        let la = half_a.unit_cell[k];
        let lb = half_b.unit_cell[k];
        if !la.is_finite() || !lb.is_finite() || la <= 1e-5 || lb <= 1e-5 || (la - lb).abs() > 1e-3 {
            return None;
        }
        let ang_a = half_a.unit_cell[k + 3];
        let ang_b = half_b.unit_cell[k + 3];
        if !ang_a.is_finite()
            || !ang_b.is_finite()
            || (ang_a - 90.0).abs() > 0.5
            || (ang_b - 90.0).abs() > 0.5
            || (ang_a - ang_b).abs() > 1e-2
        {
            return None;
        }
    }
    let sp_a = half_a.voxel_spacing_angstrom();
    let sp_b = half_b.voxel_spacing_angstrom();
    for k in 0..3 {
        if !sp_a[k].is_finite()
            || !sp_b[k].is_finite()
            || sp_a[k] <= 1e-5
            || sp_b[k] <= 1e-5
            || (sp_a[k] - sp_b[k]).abs() > 1e-4
        {
            return None;
        }
        if !half_a.origin[k].is_finite()
            || !half_b.origin[k].is_finite()
            || (half_a.origin[k] - half_b.origin[k]).abs() > 1e-3
        {
            return None;
        }
    }
    if !half_a.data.iter().all(|v| v.is_finite()) || !half_b.data.iter().all(|v| v.is_finite()) {
        return None;
    }

    let global_r = pearson_r_f32(&half_a.data, &half_b.data) as f32;

    let f1 = fft3d_real(&half_a.data, half_a.nx, half_a.ny, half_a.nz);
    let f2 = fft3d_real(&half_b.data, half_b.nx, half_b.ny, half_b.nz);

    let dx = f64::from(sp_a[0]);
    let dy = f64::from(sp_a[1]);
    let dz = f64::from(sp_a[2]);
    let lx = (half_a.nx as f64) * dx;
    let ly = (half_a.ny as f64) * dy;
    let lz = (half_a.nz as f64) * dz;

    let max_spacing = dx.max(dy).max(dz);
    let nyquist_freq = 0.5 / max_spacing; // Å⁻¹
    let nyquist_res = (2.0 * max_spacing) as f32;

    let n_shells = num_shells.clamp(4, 64);
    let mut cross_re = vec![0.0_f64; n_shells];
    let mut pow1 = vec![0.0_f64; n_shells];
    let mut pow2 = vec![0.0_f64; n_shells];
    let mut freq_sum = vec![0.0_f64; n_shells];
    let mut pairs = vec![0usize; n_shells];

    let signed_idx = |i: usize, n: usize| -> f64 {
        if i <= n / 2 {
            i as f64
        } else {
            (i as isize - n as isize) as f64
        }
    };

    for kz in 0..half_a.nz {
        let fz = signed_idx(kz, half_a.nz) / lz;
        for ky in 0..half_a.ny {
            let fy = signed_idx(ky, half_a.ny) / ly;
            let row_off = half_a.nx * (ky + half_a.ny * kz);
            for kx in 0..half_a.nx {
                if kx == 0 && ky == 0 && kz == 0 {
                    continue; // Exclude DC component
                }
                let fx = signed_idx(kx, half_a.nx) / lx;
                let s = (fx * fx + fy * fy + fz * fz).sqrt();
                if s <= 0.0 || s > nyquist_freq + 1e-12 {
                    continue;
                }
                let bin = ((s / nyquist_freq) * (n_shells as f64)).floor() as usize;
                let idx = bin.min(n_shells - 1);
                let c1 = f1[row_off + kx];
                let c2 = f2[row_off + kx];
                cross_re[idx] += c1.re * c2.re + c1.im * c2.im;
                pow1[idx] += c1.norm_sq();
                pow2[idx] += c2.norm_sq();
                freq_sum[idx] += s;
                pairs[idx] += 1;
            }
        }
    }

    let mut shells = Vec::with_capacity(n_shells);
    let mut above_0143 = 0usize;
    let mut above_0500 = 0usize;

    for s_idx in 0..n_shells {
        let denom = (pow1[s_idx] * pow2[s_idx]).sqrt();
        let fsc = if pairs[s_idx] > 0 && denom > 1e-18 {
            (cross_re[s_idx] / denom).clamp(-1.0, 1.0) as f32
        } else {
            0.0
        };
        let mean_s = if pairs[s_idx] > 0 {
            (freq_sum[s_idx] / (pairs[s_idx] as f64)) as f32
        } else {
            (((s_idx as f64) + 0.5) * nyquist_freq / (n_shells as f64)) as f32
        };
        if pairs[s_idx] > 0 && fsc >= 0.143 {
            above_0143 += 1;
        }
        if pairs[s_idx] > 0 && fsc >= 0.500 {
            above_0500 += 1;
        }
        shells.push(HalfMapShellPoint {
            shell_index: s_idx,
            spatial_freq_inv_angstrom: mean_s,
            resolution_angstrom: if mean_s > 1e-9 { 1.0 / mean_s } else { f32::INFINITY },
            fsc_correlation: fsc,
            fourier_pairs: pairs[s_idx],
        });
    }

    let (resolution_0143_angstrom, nyquist_limited_0143) =
        first_crossing_resolution_angstrom(&shells, 0.143);
    let (resolution_0500_angstrom, nyquist_limited_0500) =
        first_crossing_resolution_angstrom(&shells, 0.500);

    Some(HalfMapFscReport {
        global_pearson_r: global_r,
        nyquist_resolution_angstrom: nyquist_res,
        shell_count: n_shells,
        shells_above_0143: above_0143,
        shells_above_0500: above_0500,
        resolution_0143_angstrom,
        nyquist_limited_0143,
        resolution_0500_angstrom,
        nyquist_limited_0500,
        shells,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bluestein_fft_matches_exact_dft_for_non_power_of_two_lengths() {
        for n in [5usize, 7, 12, 28] {
            let input: Vec<C64> = (0..n)
                .map(|k| C64::new(((k as f64) * 0.7).sin() + 0.3, ((k as f64) * 1.1).cos()))
                .collect();
            let mut got = input.clone();
            let plan = Fft1DPlan::new(n);
            let mut scratch = vec![C64::default(); plan.m];
            plan.forward_in_place(&mut got, &mut scratch);

            for (k, g) in got.iter().enumerate() {
                let mut re = 0.0;
                let mut im = 0.0;
                for (j, x) in input.iter().enumerate() {
                    let ang = -2.0 * PI * ((k * j) as f64) / (n as f64);
                    let w = C64::new(ang.cos(), ang.sin());
                    let prod = x.mul(w);
                    re += prod.re;
                    im += prod.im;
                }
                assert!(
                    (g.re - re).abs() < 1e-9 && (g.im - im).abs() < 1e-9,
                    "Bluestein mismatch at n={n}, k={k}: got ({}, {}), expected ({re}, {im})",
                    g.re,
                    g.im
                );
            }
        }
    }
}
