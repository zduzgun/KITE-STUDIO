// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust Density Studio — X-Ray (`2Fo-Fc` / `Fo-Fc`) & Cryo-EM CCP4/MRC2014 Map Engine.
//!
//! Zero-GPL alternative to Coot/Phenix ligand density validation:
//! - Full CCP4 / MRC2014 binary parser (auto-endian, modes 0/1/2/6, `MAPC/MAPR/MAPS` axis permutation,
//!   triclinic fractionalization, unit-cell periodic wrapping, and MRC2014 Cryo-EM `ORIGIN` offsets)
//! - Allowlisted 1-click PDBe X-ray map fetch (`2Fo-Fc` + `Fo-Fc`) with in-memory LRU cache
//! - Analytical Gaussian real-space `ρ_calc` scorer: RSCC, RSR, EDIA-like per-atom support, and
//!   multi-pose redocking density ranking
//! - `Fo-Fc` positive (`+3σ` unmodeled) / negative (`-3σ` clash) peak detector
//! - Pocket-cropped Surface Nets extractor producing both Coot-style chicken-wire edges and smooth
//!   indexed isosurface triangles for 60 FPS Mol* rendering.

use std::collections::{BTreeMap, HashMap};
use std::fs;
use std::path::Path;
use std::sync::Arc;
use kite_proto::SafeInstant as Instant;

use kite_proto::{
    DensityAtomSupport, DensityCandidatePose, DensityContourMesh, DensityContourRequest,
    DensityDifferencePeak, DensityLoadRequest, DensityPoseScore, DensityValidationReport,
};

use crate::analysis::resolve_active_ligand_with_mode;
use crate::online_hub::https_get_bytes_allowlisted;
use crate::{CoreError, ParsedAtom, ParsedComplex, StudioCore};

const MAX_DENSITY_MAP_BYTES: usize = 128 * 1024 * 1024;
const MAX_CACHED_DENSITY_SETS: usize = 4;
const MAX_CONTOUR_GRID_DIM: usize = 44;
const MAX_CONTOUR_EDGES: usize = 16_000;

/// Parsed CCP4 / MRC2014 3D volumetric density map with exact crystallographic coordinate transforms.
#[derive(Debug, Clone)]
pub struct ParsedCcp4Map {
    pub nx: usize,
    pub ny: usize,
    pub nz: usize,
    pub ncstart: i32,
    pub nrstart: i32,
    pub nsstart: i32,
    pub mx: i32,
    pub my: i32,
    pub mz: i32,
    pub unit_cell: [f32; 6],
    pub mapc: usize, // 1..=3
    pub mapr: usize, // 1..=3
    pub maps: usize, // 1..=3
    pub ispg: i32,
    pub origin: [f64; 3],
    pub mean: f32,
    pub rms: f32,
    /// True only when the actual voxel payload has non-zero variance (`calc_rms > 1e-6`, `KS-83`).
    pub has_variance: bool,
    /// Fractional-to-orthogonal 3x3 matrix (`r = origin + frac_to_cart * frac`).
    pub frac_to_cart: [[f64; 3]; 3],
    /// Orthogonal-to-fractional 3x3 matrix (`frac = cart_to_frac * (r - origin)`).
    pub cart_to_frac: [[f64; 3]; 3],
    /// Flat voxel array indexed as `c + nx * (r + ny * s)`.
    pub data: Vec<f32>,
}

/// Cached primary + optional `Fo-Fc` difference density pair keyed by `map_key`.
#[derive(Debug, Clone)]
pub(crate) struct CachedDensitySet {
    pub map_key: String,
    pub map_source: String,
    pub primary: Arc<ParsedCcp4Map>,
    pub diff: Option<Arc<ParsedCcp4Map>>,
}

/// Small bounded in-memory cache held on [`StudioCore`] so σ-slider changes run in `<20 ms`.
#[derive(Debug, Default)]
pub(crate) struct DensityMapCache {
    entries: HashMap<String, CachedDensitySet>,
    order: Vec<String>,
}

impl DensityMapCache {
    pub(crate) fn get(&self, key: &str) -> Option<CachedDensitySet> {
        self.entries.get(key).cloned()
    }

    /// Promotes an existing key to the MRU back of `order` after a successful density operation (`KS-87`).
    /// Never inserts unknown keys and is only called AFTER validation/report generation succeeds.
    pub(crate) fn touch(&mut self, key: &str) {
        if self.entries.contains_key(key) {
            self.order.retain(|k| k != key);
            self.order.push(key.to_string());
        }
    }

    pub(crate) fn insert(&mut self, set: CachedDensitySet) {
        let key = set.map_key.clone();
        self.order.retain(|k| k != &key);
        self.order.push(key.clone());
        self.entries.insert(key, set);
        while self.order.len() > MAX_CACHED_DENSITY_SETS {
            let oldest = self.order.remove(0);
            self.entries.remove(&oldest);
        }
    }

    pub(crate) fn clear(&mut self) {
        self.entries.clear();
        self.order.clear();
    }
}

fn read_i32(bytes: &[u8], word: usize, le: bool) -> i32 {
    let off = word * 4;
    let arr = [bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]];
    if le {
        i32::from_le_bytes(arr)
    } else {
        i32::from_be_bytes(arr)
    }
}

fn read_f32(bytes: &[u8], word: usize, le: bool) -> f32 {
    let off = word * 4;
    let arr = [bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]];
    if le {
        f32::from_le_bytes(arr)
    } else {
        f32::from_be_bytes(arr)
    }
}

/// Builds both orthogonalization (`frac -> cart`) and inverse (`cart -> frac`) matrices from unit-cell parameters.
fn build_cell_matrices(
    a: f64,
    b: f64,
    c: f64,
    alpha_deg: f64,
    beta_deg: f64,
    gamma_deg: f64,
) -> ([[f64; 3]; 3], [[f64; 3]; 3]) {
    let deg = std::f64::consts::PI / 180.0;
    let a = a.max(1e-3);
    let b = b.max(1e-3);
    let c = c.max(1e-3);
    let ca = (alpha_deg * deg).cos();
    let cb = (beta_deg * deg).cos();
    let cg = (gamma_deg * deg).cos();
    let sg = (gamma_deg * deg).sin().max(1e-6);
    let vol_factor = (1.0 - ca * ca - cb * cb - cg * cg + 2.0 * ca * cb * cg)
        .max(1e-12)
        .sqrt();

    let o00 = a;
    let o01 = b * cg;
    let o02 = c * cb;
    let o11 = b * sg;
    let o12 = c * (ca - cb * cg) / sg;
    let o22 = c * vol_factor / sg;

    let inv00 = 1.0 / o00;
    let inv11 = 1.0 / o11;
    let inv22 = 1.0 / o22;
    let inv01 = -o01 * inv00 * inv11;
    let inv12 = -o12 * inv11 * inv22;
    let inv02 = (o01 * o12 - o02 * o11) * inv00 * inv11 * inv22;

    let f2c = [[o00, o01, o02], [0.0, o11, o12], [0.0, 0.0, o22]];
    let c2f = [[inv00, inv01, inv02], [0.0, inv11, inv12], [0.0, 0.0, inv22]];
    (f2c, c2f)
}

/// Parses a binary CCP4 or MRC2014 electron-density / cryo-EM map into [`ParsedCcp4Map`].
pub fn parse_ccp4_mrc_bytes(bytes: &[u8], label: &str) -> Result<ParsedCcp4Map, CoreError> {
    if bytes.len() < 1024 {
        return Err(CoreError::Parse {
            id: label.to_string(),
            reason: format!("CCP4/MRC map too short ({} bytes, expected >= 1024)", bytes.len()),
        });
    }

    // Detect endianness using MAPC/MAPR/MAPS words (16..19) and MODE (3).
    let is_valid_axes = |le: bool| -> bool {
        let c = read_i32(bytes, 16, le);
        let r = read_i32(bytes, 17, le);
        let s = read_i32(bytes, 18, le);
        let m = read_i32(bytes, 3, le);
        let nx = read_i32(bytes, 0, le);
        let ny = read_i32(bytes, 1, le);
        let nz = read_i32(bytes, 2, le);
        (1..=3).contains(&c)
            && (1..=3).contains(&r)
            && (1..=3).contains(&s)
            && c != r
            && r != s
            && c != s
            && matches!(m, 0 | 1 | 2 | 6)
            && nx > 0
            && ny > 0
            && nz > 0
            && nx <= 2048
            && ny <= 2048
            && nz <= 2048
    };

    let le = if is_valid_axes(true) {
        true
    } else if is_valid_axes(false) {
        false
    } else {
        return Err(CoreError::Parse {
            id: label.to_string(),
            reason: "unrecognized CCP4/MRC header (invalid MAPC/MAPR/MAPS or MODE)".to_string(),
        });
    };

    let nx = read_i32(bytes, 0, le) as usize;
    let ny = read_i32(bytes, 1, le) as usize;
    let nz = read_i32(bytes, 2, le) as usize;
    let mode = read_i32(bytes, 3, le);
    let ncstart = read_i32(bytes, 4, le);
    let nrstart = read_i32(bytes, 5, le);
    let nsstart = read_i32(bytes, 6, le);
    let mut mx = read_i32(bytes, 7, le);
    let mut my = read_i32(bytes, 8, le);
    let mut mz = read_i32(bytes, 9, le);

    let cell_a = read_f32(bytes, 10, le);
    let cell_b = read_f32(bytes, 11, le);
    let cell_c = read_f32(bytes, 12, le);
    let mut alpha = read_f32(bytes, 13, le);
    let mut beta = read_f32(bytes, 14, le);
    let mut gamma = read_f32(bytes, 15, le);

    let mapc = read_i32(bytes, 16, le) as usize;
    let mapr = read_i32(bytes, 17, le) as usize;
    let maps = read_i32(bytes, 18, le) as usize;

    let dmean_hdr = read_f32(bytes, 21, le);
    let ispg = read_i32(bytes, 22, le);
    let nsymbt = read_i32(bytes, 23, le).max(0) as usize;
    let origin_x = read_f32(bytes, 49, le);
    let origin_y = read_f32(bytes, 50, le);
    let origin_z = read_f32(bytes, 51, le);
    let rms_hdr = read_f32(bytes, 54, le);

    if !(alpha.is_finite() && alpha > 10.0 && alpha < 170.0) {
        alpha = 90.0;
    }
    if !(beta.is_finite() && beta > 10.0 && beta < 170.0) {
        beta = 90.0;
    }
    if !(gamma.is_finite() && gamma > 10.0 && gamma < 170.0) {
        gamma = 90.0;
    }
    if mx <= 0 {
        mx = nx as i32;
    }
    if my <= 0 {
        my = ny as i32;
    }
    if mz <= 0 {
        mz = nz as i32;
    }

    let voxel_count = nx
        .checked_mul(ny)
        .and_then(|v| v.checked_mul(nz))
        .ok_or_else(|| CoreError::Parse {
            id: label.to_string(),
            reason: "grid dimension overflow in CCP4/MRC map".to_string(),
        })?;
    if voxel_count == 0 || voxel_count > 64_000_000 {
        return Err(CoreError::Parse {
            id: label.to_string(),
            reason: format!("unsupported voxel count ({voxel_count}) in CCP4/MRC map"),
        });
    }

    let elem_bytes: usize = match mode {
        0 => 1,
        1 | 6 => 2,
        2 => 4,
        _ => {
            return Err(CoreError::Parse {
                id: label.to_string(),
                reason: format!("unsupported CCP4/MRC data mode {mode}"),
            });
        }
    };

    let data_offset = 1024usize
        .checked_add(nsymbt)
        .ok_or_else(|| CoreError::Parse {
            id: label.to_string(),
            reason: "invalid NSYMBT offset".to_string(),
        })?;
    let required_bytes = data_offset
        .checked_add(voxel_count.saturating_mul(elem_bytes))
        .ok_or_else(|| CoreError::Parse {
            id: label.to_string(),
            reason: "voxel byte length overflow".to_string(),
        })?;

    if bytes.len() < required_bytes {
        return Err(CoreError::Parse {
            id: label.to_string(),
            reason: format!(
                "truncated CCP4/MRC payload: got {} bytes, need {} ({}x{}x{}, mode {}, nsymbt {})",
                bytes.len(),
                required_bytes,
                nx,
                ny,
                nz,
                mode,
                nsymbt
            ),
        });
    }

    let raw = &bytes[data_offset..required_bytes];
    let mut data = Vec::with_capacity(voxel_count);
    let mut sum = 0.0_f64;
    let mut sum2 = 0.0_f64;

    match mode {
        2 => {
            for &arr in raw.as_chunks::<4>().0 {
                let mut v = if le {
                    f32::from_le_bytes(arr)
                } else {
                    f32::from_be_bytes(arr)
                };
                if !v.is_finite() {
                    v = 0.0;
                }
                sum += f64::from(v);
                sum2 += f64::from(v) * f64::from(v);
                data.push(v);
            }
        }
        0 => {
            for &b in raw {
                let v = f32::from(b as i8);
                sum += f64::from(v);
                sum2 += f64::from(v) * f64::from(v);
                data.push(v);
            }
        }
        1 => {
            for &arr in raw.as_chunks::<2>().0 {
                let v = f32::from(if le {
                    i16::from_le_bytes(arr)
                } else {
                    i16::from_be_bytes(arr)
                });
                sum += f64::from(v);
                sum2 += f64::from(v) * f64::from(v);
                data.push(v);
            }
        }
        6 => {
            for &arr in raw.as_chunks::<2>().0 {
                let v = f32::from(if le {
                    u16::from_le_bytes(arr)
                } else {
                    u16::from_be_bytes(arr)
                });
                sum += f64::from(v);
                sum2 += f64::from(v) * f64::from(v);
                data.push(v);
            }
        }
        _ => unreachable!(),
    }

    let n_f = voxel_count as f64;
    let calc_mean = (sum / n_f) as f32;
    let calc_var = (sum2 / n_f - f64::from(calc_mean) * f64::from(calc_mean)).max(0.0);
    let calc_rms = calc_var.sqrt() as f32;

    let has_variance = calc_rms.is_finite() && calc_rms > 1e-6;
    let mean = if has_variance && dmean_hdr.is_finite() && rms_hdr.is_finite() && rms_hdr > 1e-6 {
        dmean_hdr
    } else {
        calc_mean
    };
    let rms = if !has_variance {
        0.0
    } else if rms_hdr.is_finite() && rms_hdr > 1e-6 {
        rms_hdr
    } else {
        calc_rms
    };

    let origin = [
        if origin_x.is_finite() { f64::from(origin_x) } else { 0.0 },
        if origin_y.is_finite() { f64::from(origin_y) } else { 0.0 },
        if origin_z.is_finite() { f64::from(origin_z) } else { 0.0 },
    ];

    let cell_a = if cell_a.is_finite() && cell_a > 0.1 { cell_a } else { mx as f32 };
    let cell_b = if cell_b.is_finite() && cell_b > 0.1 { cell_b } else { my as f32 };
    let cell_c = if cell_c.is_finite() && cell_c > 0.1 { cell_c } else { mz as f32 };

    let (frac_to_cart, cart_to_frac) = build_cell_matrices(
        f64::from(cell_a),
        f64::from(cell_b),
        f64::from(cell_c),
        f64::from(alpha),
        f64::from(beta),
        f64::from(gamma),
    );

    Ok(ParsedCcp4Map {
        nx,
        ny,
        nz,
        ncstart,
        nrstart,
        nsstart,
        mx,
        my,
        mz,
        unit_cell: [cell_a, cell_b, cell_c, alpha, beta, gamma],
        mapc,
        mapr,
        maps,
        ispg,
        origin,
        mean,
        rms,
        has_variance,
        frac_to_cart,
        cart_to_frac,
        data,
    })
}

impl ParsedCcp4Map {
    /// Returns approximate Cartesian voxel spacing `[dx, dy, dz]` in Å.
    pub fn voxel_spacing_angstrom(&self) -> [f32; 3] {
        [
            self.unit_cell[0] / (self.mx.max(1) as f32),
            self.unit_cell[1] / (self.my.max(1) as f32),
            self.unit_cell[2] / (self.mz.max(1) as f32),
        ]
    }

    /// Maps crystallographic grid index `g` onto stored array axis `[0, n_stored)` with exact
    /// periodic unit-cell wrapping when the axis covers a full unit cell (`KS-80`).
    ///
    /// - Full periodic axis (`allow_wrap && m_cell > 0 && n_stored >= m_cell`): maps continuously onto
    ///   `[0, m_cell)` so the seam interval `[m_cell - 1, m_cell)` trilinearly interpolates between
    ///   voxel `m_cell - 1` and periodic copy voxel `0`.
    /// - Partial/cropped periodic axis (`n_stored < m_cell`): never fabricates wrap neighbors past
    ///   `n_stored - 1`; only points strictly inside `[0, n_stored - 1]` (or a periodic copy thereof)
    ///   are valid.
    /// - Non-periodic axis (`!allow_wrap || m_cell <= 0`): strictly `[0, n_stored - 1]`.
    #[inline]
    fn map_axis_coord(g_cryst: f64, start: i32, n_stored: usize, m_cell: i32, allow_wrap: bool) -> Option<f64> {
        if n_stored == 0 {
            return None;
        }
        let local = g_cryst - f64::from(start);
        if allow_wrap && m_cell > 0 {
            let m_u = m_cell as usize;
            let m = f64::from(m_cell);
            if n_stored >= m_u {
                let mut wrapped = local.rem_euclid(m);
                if wrapped >= m {
                    wrapped = 0.0;
                }
                return Some(wrapped);
            }
            let hi = (n_stored.saturating_sub(1)) as f64;
            if local >= 0.0 && local <= hi {
                return Some(local);
            }
            let wrapped = local.rem_euclid(m);
            if wrapped >= 0.0 && wrapped <= hi {
                return Some(wrapped);
            }
            let wrapped_hi = wrapped - m;
            if wrapped_hi >= 0.0 && wrapped_hi <= hi {
                return Some(wrapped_hi);
            }
            return None;
        }
        let hi = (n_stored.saturating_sub(1)) as f64;
        if local >= 0.0 && local <= hi {
            Some(local)
        } else {
            None
        }
    }

    /// Trilinearly interpolates the raw density value at Cartesian crystal coordinate `(x, y, z)` in Å.
    pub fn sample_raw(&self, x: f64, y: f64, z: f64) -> Option<f32> {
        let dx = x - self.origin[0];
        let dy = y - self.origin[1];
        let dz = z - self.origin[2];

        let u = self.cart_to_frac[0][0] * dx + self.cart_to_frac[0][1] * dy + self.cart_to_frac[0][2] * dz;
        let v = self.cart_to_frac[1][1] * dy + self.cart_to_frac[1][2] * dz;
        let w = self.cart_to_frac[2][2] * dz;

        let g_xyz = [u * f64::from(self.mx), v * f64::from(self.my), w * f64::from(self.mz)];
        let m_xyz = [self.mx, self.my, self.mz];
        let allow_wrap = self.ispg > 0
            || (self.origin[0].abs() < 1e-6 && self.origin[1].abs() < 1e-6 && self.origin[2].abs() < 1e-6);

        let mc = m_xyz[self.mapc - 1];
        let mr = m_xyz[self.mapr - 1];
        let ms = m_xyz[self.maps - 1];
        let c_f = Self::map_axis_coord(g_xyz[self.mapc - 1], self.ncstart, self.nx, mc, allow_wrap)?;
        let r_f = Self::map_axis_coord(g_xyz[self.mapr - 1], self.nrstart, self.ny, mr, allow_wrap)?;
        let s_f = Self::map_axis_coord(g_xyz[self.maps - 1], self.nsstart, self.nz, ms, allow_wrap)?;

        let axis_interp = |coord: f64, n_stored: usize, m_cell: i32| -> (usize, usize, f32) {
            if allow_wrap && m_cell > 0 && n_stored >= (m_cell as usize) {
                let period = m_cell as usize;
                let base = (coord.floor() as usize).min(period - 1);
                let next = (base + 1) % period;
                let frac = (coord - base as f64).clamp(0.0, 1.0) as f32;
                (base, next, frac)
            } else {
                let base = (coord.floor() as usize).min(n_stored - 1);
                let next = (base + 1).min(n_stored - 1);
                let frac = (coord - base as f64).clamp(0.0, 1.0) as f32;
                (base, next, frac)
            }
        };

        let (c0, c1, fc) = axis_interp(c_f, self.nx, mc);
        let (r0, r1, fr) = axis_interp(r_f, self.ny, mr);
        let (s0, s1, fs) = axis_interp(s_f, self.nz, ms);

        let at = |c: usize, r: usize, s: usize| -> f32 {
            self.data[c + self.nx * (r + self.ny * s)]
        };

        let v000 = at(c0, r0, s0);
        let v100 = at(c1, r0, s0);
        let v010 = at(c0, r1, s0);
        let v110 = at(c1, r1, s0);
        let v001 = at(c0, r0, s1);
        let v101 = at(c1, r0, s1);
        let v011 = at(c0, r1, s1);
        let v111 = at(c1, r1, s1);

        let c00 = v000 * (1.0 - fc) + v100 * fc;
        let c10 = v010 * (1.0 - fc) + v110 * fc;
        let c01 = v001 * (1.0 - fc) + v101 * fc;
        let c11 = v011 * (1.0 - fc) + v111 * fc;
        let c0v = c00 * (1.0 - fr) + c10 * fr;
        let c1v = c01 * (1.0 - fr) + c11 * fr;
        Some(c0v * (1.0 - fs) + c1v * fs)
    }

    /// Trilinearly interpolates the σ-normalized density `(val - mean) / rms` at Cartesian `(x, y, z)`.
    /// Returns `None` when the map is constant (`!has_variance`, `KS-83`) or the point lies out of bounds.
    #[inline]
    pub fn sample_sigma(&self, x: f64, y: f64, z: f64) -> Option<f32> {
        if !self.has_variance || self.rms <= 1e-6 {
            return None;
        }
        self.sample_raw(x, y, z)
            .map(|v| (v - self.mean) / self.rms)
    }

    /// Collects all native CCP4/MRC map voxel nodes falling inside Cartesian bounding box `[bmin, bmax]`,
    /// returning `(cartesian_coords, raw_density_values)` with zero trilinear peak-blurring.
    pub fn sample_native_grid_in_box(
        &self,
        bmin: [f64; 3],
        bmax: [f64; 3],
    ) -> (Vec<[f64; 3]>, Vec<f64>) {
        let mut gmin = [i64::MAX; 3];
        let mut gmax = [i64::MIN; 3];
        let m_xyz = [self.mx.max(1), self.my.max(1), self.mz.max(1)];
        for &x in &[bmin[0], bmax[0]] {
            for &y in &[bmin[1], bmax[1]] {
                for &z in &[bmin[2], bmax[2]] {
                    let dx = x - self.origin[0];
                    let dy = y - self.origin[1];
                    let dz = z - self.origin[2];
                    let u = self.cart_to_frac[0][0] * dx
                        + self.cart_to_frac[0][1] * dy
                        + self.cart_to_frac[0][2] * dz;
                    let v = self.cart_to_frac[1][1] * dy + self.cart_to_frac[1][2] * dz;
                    let w = self.cart_to_frac[2][2] * dz;
                    let gs = [
                        u * f64::from(m_xyz[0]),
                        v * f64::from(m_xyz[1]),
                        w * f64::from(m_xyz[2]),
                    ];
                    for k in 0..3 {
                        gmin[k] = gmin[k].min(gs[k].floor() as i64);
                        gmax[k] = gmax[k].max(gs[k].ceil() as i64);
                    }
                }
            }
        }
        // Guard against absurd bounding boxes
        let span_x = (gmax[0] - gmin[0] + 1).clamp(0, 128) as usize;
        let span_y = (gmax[1] - gmin[1] + 1).clamp(0, 128) as usize;
        let span_z = (gmax[2] - gmin[2] + 1).clamp(0, 128) as usize;
        if span_x == 0 || span_y == 0 || span_z == 0 {
            return (Vec::new(), Vec::new());
        }
        let allow_wrap = self.ispg > 0
            || (self.origin[0].abs() < 1e-6
                && self.origin[1].abs() < 1e-6
                && self.origin[2].abs() < 1e-6);

        let inv_m = [
            1.0 / f64::from(m_xyz[0]),
            1.0 / f64::from(m_xyz[1]),
            1.0 / f64::from(m_xyz[2]),
        ];
        let map_idx = |g: i64, start: i32, n_stored: usize, m_cell: i32| -> Option<usize> {
            let local = g - i64::from(start);
            if local >= 0 && (local as usize) < n_stored {
                return Some(local as usize);
            }
            if allow_wrap && m_cell > 0 {
                let w = local.rem_euclid(i64::from(m_cell));
                if w >= 0 && (w as usize) < n_stored {
                    return Some(w as usize);
                }
            }
            None
        };

        let mut pts = Vec::with_capacity((span_x * span_y * span_z).min(16_384));
        let mut vals = Vec::with_capacity((span_x * span_y * span_z).min(16_384));
        for gz in gmin[2]..=(gmin[2] + span_z as i64 - 1) {
            let w_frac = gz as f64 * inv_m[2];
            for gy in gmin[1]..=(gmin[1] + span_y as i64 - 1) {
                let v_frac = gy as f64 * inv_m[1];
                for gx in gmin[0]..=(gmin[0] + span_x as i64 - 1) {
                    let g_arr = [gx, gy, gz];
                    let Some(ic) =
                        map_idx(g_arr[self.mapc - 1], self.ncstart, self.nx, m_xyz[self.mapc - 1])
                    else {
                        continue;
                    };
                    let Some(ir) =
                        map_idx(g_arr[self.mapr - 1], self.nrstart, self.ny, m_xyz[self.mapr - 1])
                    else {
                        continue;
                    };
                    let Some(is_) =
                        map_idx(g_arr[self.maps - 1], self.nsstart, self.nz, m_xyz[self.maps - 1])
                    else {
                        continue;
                    };
                    let u_frac = gx as f64 * inv_m[0];
                    let cx = self.origin[0]
                        + self.frac_to_cart[0][0] * u_frac
                        + self.frac_to_cart[0][1] * v_frac
                        + self.frac_to_cart[0][2] * w_frac;
                    let cy = self.origin[1]
                        + self.frac_to_cart[1][1] * v_frac
                        + self.frac_to_cart[1][2] * w_frac;
                    let cz = self.origin[2] + self.frac_to_cart[2][2] * w_frac;
                    let val = f64::from(self.data[ic + self.nx * (ir + self.ny * is_)]);
                    pts.push([cx, cy, cz]);
                    vals.push(val);
                }
            }
        }
        (pts, vals)
    }
}

fn atomic_number(elem: &str) -> f64 {
    match elem.trim().to_ascii_uppercase().as_str() {
        "H" | "D" => 1.0,
        "B" => 5.0,
        "C" => 6.0,
        "N" => 7.0,
        "O" => 8.0,
        "F" => 9.0,
        "P" => 15.0,
        "S" => 16.0,
        "CL" => 17.0,
        "BR" => 35.0,
        "I" => 53.0,
        "ZN" => 30.0,
        "MG" => 12.0,
        "FE" => 26.0,
        "CU" => 29.0,
        "CA" => 20.0,
        "MN" => 25.0,
        "CO" => 27.0,
        "NI" => 28.0,
        "CD" => 48.0,
        _ => 6.0,
    }
}

/// Computes Pearson correlation returning `None` whenever sample count `< 4` or either input has zero variance (`KS-83`).
fn pearson_corr_opt(xs: &[f64], ys: &[f64]) -> Option<f64> {
    if xs.len() < 4 || xs.len() != ys.len() {
        return None;
    }
    let n = xs.len() as f64;
    let mx = xs.iter().sum::<f64>() / n;
    let my = ys.iter().sum::<f64>() / n;
    let mut num = 0.0;
    let mut dx2 = 0.0;
    let mut dy2 = 0.0;
    for (&x, &y) in xs.iter().zip(ys.iter()) {
        let vx = x - mx;
        let vy = y - my;
        num += vx * vy;
        dx2 += vx * vx;
        dy2 += vy * vy;
    }
    let denom = (dx2 * dy2).sqrt();
    if !denom.is_finite() || denom <= 1e-12 {
        None
    } else {
        Some((num / denom).clamp(-1.0, 1.0))
    }
}

/// Unified decimal half-away-from-zero 2-decimal formatter matching `densityStudioPanel.js::formatDensity2dp` (`KS-86`).
/// Ensures `0.155 -> "0.16"`, `-0.155 -> "-0.16"`, `-0.004 -> "0.00"`, and non-finite -> `"N/A"`.
pub(crate) fn format_density_2dp(v: f32) -> String {
    if !v.is_finite() {
        return "N/A".to_string();
    }
    let scaled = f64::from(v).abs() * 100.0;
    let rounded_int = (scaled + 0.5 + 1e-5).floor() as i64;
    let sign = if v < 0.0 && rounded_int > 0 { "-" } else { "" };
    let whole = rounded_int / 100;
    let frac = rounded_int % 100;
    format!("{sign}{whole}.{frac:02}")
}

fn classify_density_verdict(rscc: f32, mean_sigma: f32, unsupported_frac: f32) -> (&'static str, String) {
    let rscc_s = format_density_2dp(rscc);
    let sig_s = format_density_2dp(mean_sigma);
    if rscc >= 0.85 && mean_sigma >= 1.2 && unsupported_frac <= 0.10 {
        (
            "excellent",
            format!("Strong experimental support (RSCC {rscc_s}, mean {sig_s}σ). Reliable crystal/pose fit."),
        )
    } else if rscc >= 0.72 && mean_sigma >= 0.85 && unsupported_frac <= 0.25 {
        (
            "good",
            format!("Good density fit (RSCC {rscc_s}, mean {sig_s}σ) with minor flexible periphery."),
        )
    } else if rscc >= 0.55 && mean_sigma >= 0.5 {
        (
            "caution",
            format!("Partial density support (RSCC {rscc_s}, mean {sig_s}σ). Inspect weak/unmodeled ligand regions before trusting redocking RMSD."),
        )
    } else {
        (
            "poor",
            format!("Weak or mismatched density support (RSCC {rscc_s}, mean {sig_s}σ). Reference pose or docked pose lacks experimental density backing."),
        )
    }
}

/// Content-addressed immutable density cache key covering primary bytes, optional diff bytes, and source label (`KS-81`).
fn compute_density_cache_key(
    prefix: &str,
    primary_bytes: &[u8],
    diff_bytes: Option<&[u8]>,
    map_source: &str,
) -> String {
    let p_hex = crate::sha256::sha256_hex(primary_bytes);
    let d_tag = match diff_bytes {
        Some(db) => {
            let d_hex = crate::sha256::sha256_hex(db);
            format!("d{}", &d_hex[..12])
        }
        None => "nodiff".to_string(),
    };
    let mut meta_buf = Vec::with_capacity(prefix.len() + 1 + map_source.len());
    meta_buf.extend_from_slice(prefix.as_bytes());
    meta_buf.push(0);
    meta_buf.extend_from_slice(map_source.as_bytes());
    let s_hex = crate::sha256::sha256_hex(&meta_buf);

    format!("{prefix}:{}_{}_{}", &p_hex[..12], d_tag, &s_hex[..8])
}

/// International Tables Vol. C (Cromer-Mann / Waasmaier-Kirfel) 5-Gaussian atomic form factors `(a_k, b_k)`.
/// Real-space density integrates to exact atomic number `Z` in physical `e⁻/Å³` units:
/// `ρ(r) = occ · Σ_k a_k · (4π / (b_k + B_eff))^(3/2) · exp(-4π² r² / (b_k + B_eff))`.
fn cromer_mann_params(elem: &str) -> Option<([f64; 5], [f64; 5])> {
    match elem.trim().to_ascii_uppercase().as_str() {
        "C" => Some((
            [2.3100, 1.0200, 1.5886, 0.8650, 0.2156],
            [20.8439, 10.2075, 0.5687, 51.6512, 0.0],
        )),
        "N" => Some((
            [12.2126, 3.1322, 2.0125, 1.1663, -11.5290],
            [0.0057, 9.8933, 28.9975, 0.5826, 0.0],
        )),
        "O" => Some((
            [3.0485, 2.2868, 1.5463, 0.8670, 0.2508],
            [13.2771, 5.7011, 0.3239, 32.9089, 0.0],
        )),
        "F" => Some((
            [3.5392, 2.6412, 1.5170, 1.0243, 0.2776],
            [10.2825, 4.2944, 0.2615, 26.1476, 0.0],
        )),
        "NA" => Some((
            [4.7626, 3.1736, 1.2674, 1.1128, 0.6760],
            [3.2850, 8.8422, 0.3136, 129.4240, 0.0],
        )),
        "MG" => Some((
            [5.4204, 2.1735, 1.2269, 2.3073, 0.8584],
            [2.8275, 79.2611, 0.3808, 7.1937, 0.0],
        )),
        "P" => Some((
            [6.4345, 4.1791, 1.7800, 1.4908, 1.1149],
            [1.9067, 27.1570, 0.5260, 68.1645, 0.0],
        )),
        "S" => Some((
            [6.9053, 5.2034, 1.4379, 1.5863, 0.8669],
            [1.4679, 22.2151, 0.2536, 56.1720, 0.0],
        )),
        "CL" => Some((
            [11.4604, 7.1964, 6.2556, 1.6455, -9.5574],
            [0.0104, 1.1662, 18.5194, 47.7784, 0.0],
        )),
        "K" => Some((
            [8.2186, 7.4398, 1.0519, 0.8659, 1.4228],
            [12.7949, 0.7748, 213.1870, 41.6841, 0.0],
        )),
        "CA" => Some((
            [8.6266, 7.3873, 1.5899, 1.0211, 1.3751],
            [10.4421, 0.6599, 85.7484, 178.4370, 0.0],
        )),
        "MN" => Some((
            [11.2819, 7.3573, 3.0193, 2.2441, 1.0896],
            [5.3409, 0.3432, 17.8674, 83.7543, 0.0],
        )),
        "FE" => Some((
            [11.7695, 7.3573, 3.5222, 2.3045, 1.0369],
            [4.7611, 0.3072, 15.3535, 76.8805, 0.0],
        )),
        "CU" => Some((
            [13.3380, 7.1676, 5.6158, 1.6735, 1.1910],
            [3.5828, 0.2470, 11.3966, 64.8126, 0.0],
        )),
        "ZN" => Some((
            [14.0743, 7.0318, 5.1652, 2.4100, 1.3041],
            [3.2655, 0.2333, 10.3163, 58.7097, 0.0],
        )),
        "BR" => Some((
            [17.1789, 5.2358, 5.6377, 3.9851, 2.9557],
            [2.1723, 16.5796, 0.2609, 41.4328, 0.0],
        )),
        "I" => Some((
            [20.1472, 18.9949, 7.5138, 2.2735, 4.0712],
            [4.3470, 0.3814, 27.7660, 66.8776, 0.0],
        )),
        _ => None,
    }
}

/// Crystal model atom with occupancy and isotropic B-factor for physical `Fc` real-space electron density.
#[derive(Debug, Clone)]
struct DensityModelAtom {
    elem: String,
    pos: [f64; 3],
    occ: f64,
    b_factor: f64,
    is_protein_backbone: bool,
}

/// Extracted crystallographic context (resolution, full environment atoms including metals/waters/altlocs).
#[derive(Debug, Clone, Default)]
struct DensityModelContext {
    resolution_angstrom: Option<f64>,
    all_atoms: Vec<DensityModelAtom>,
}

/// Precomputed real-space Gaussian kernel term for fast `ρ_calc` evaluation.
struct RealSpaceGaussian {
    pos: [f64; 3],
    weight: f64,
    inv_var: f64, // 4π² / (b_k + B_eff)
    cut2: f64,
}

fn compile_cromer_mann_kernels(atoms: &[DensityModelAtom], d_min: f64) -> Vec<RealSpaceGaussian> {
    let four_pi = 4.0 * std::f64::consts::PI;
    let four_pi2 = four_pi * std::f64::consts::PI;
    // Resolution PSF broadening σ_psf ≈ 0.20 * d_min -> B_res = 8π² σ_psf²
    let b_res = 2.0 * four_pi2 * (0.20 * d_min).powi(2);
    let mut kernels = Vec::with_capacity(atoms.len() * 5);

    for a in atoms {
        if a.occ <= 1e-4 {
            continue;
        }
        let b_eff = a.b_factor.clamp(4.0, 150.0) + b_res;
        if let Some((aks, bks)) = cromer_mann_params(&a.elem) {
            for k in 0..5 {
                let ak = aks[k];
                if ak.abs() < 1e-6 {
                    continue;
                }
                let btot = (bks[k] + b_eff).max(3.0);
                let inv_var = four_pi2 / btot;
                let weight = a.occ * ak * (four_pi / btot).powf(1.5);
                // Truncate where exp(-d² * inv_var) < 1e-4 => d² > 9.21 / inv_var
                let cut2 = (9.21 / inv_var).min(25.0);
                kernels.push(RealSpaceGaussian {
                    pos: a.pos,
                    weight,
                    inv_var,
                    cut2,
                });
            }
        } else {
            let btot = (12.0 + b_eff).max(3.0);
            let inv_var = four_pi2 / btot;
            let weight = a.occ * atomic_number(&a.elem) * (four_pi / btot).powf(1.5);
            let cut2 = (9.21 / inv_var).min(25.0);
            kernels.push(RealSpaceGaussian {
                pos: a.pos,
                weight,
                inv_var,
                cut2,
            });
        }
    }
    kernels
}

#[inline]
fn eval_kernels_at(kernels: &[RealSpaceGaussian], p: [f64; 3]) -> f64 {
    let mut sum = 0.0_f64;
    for k in kernels {
        let dx = p[0] - k.pos[0];
        let dy = p[1] - k.pos[1];
        let dz = p[2] - k.pos[2];
        let d2 = dx * dx + dy * dy + dz * dz;
        if d2 <= k.cut2 {
            sum += k.weight * (-d2 * k.inv_var).exp();
        }
    }
    sum
}

/// Extracts crystallographic resolution (`REMARK 2` / `_refine.ls_d_res_high`) and all crystal heavy atoms
/// (including occupancy, B-factors, metals, waters, and partial-occupancy `altloc` conformers) from raw PDB/mmCIF.
fn extract_density_model_context(
    core: &StudioCore,
    complex: &ParsedComplex,
) -> DensityModelContext {
    let raw_text: Option<String> = core
        .registry()
        .read()
        .ok()
        .and_then(|reg| reg.get_receptor(&complex.summary.id).map(|r| r.raw_text.clone()))
        .or_else(|| {
            core.load_receptor_bundle(&complex.summary.id)
                .ok()
                .and_then(|b| b.raw_pdb_path)
                .and_then(|p| fs::read_to_string(p).ok())
        });

    if let Some(raw) = raw_text {
        let mut resolution = None;
        let mut all_atoms = Vec::new();
        for line in raw.lines() {
            if resolution.is_none() && line.starts_with("REMARK   2 RESOLUTION.") {
                if let Some(tok) = line.get(22..).and_then(|s| s.split_whitespace().next()) {
                    if let Ok(r) = tok.parse::<f64>() {
                        if (0.4..=12.0).contains(&r) {
                            resolution = Some(r);
                        }
                    }
                }
            } else if resolution.is_none() && line.starts_with("_refine.ls_d_res_high") {
                if let Some(tok) = line.split_whitespace().nth(1) {
                    if let Ok(r) = tok.parse::<f64>() {
                        if (0.4..=12.0).contains(&r) {
                            resolution = Some(r);
                        }
                    }
                }
            }
            if (line.starts_with("ATOM  ") || line.starts_with("HETATM")) && line.len() >= 54 {
                let elem_raw = line.get(76..78).unwrap_or("").trim().to_ascii_uppercase();
                let aname = line.get(12..16).unwrap_or("").trim().to_ascii_uppercase();
                let elem = if !elem_raw.is_empty() {
                    elem_raw
                } else {
                    aname
                        .chars()
                        .find(|c| c.is_ascii_alphabetic())
                        .map(|c| c.to_string())
                        .unwrap_or_else(|| "C".to_string())
                };
                if elem == "H" || elem == "D" {
                    continue;
                }
                let Ok(x) = line[30..38].trim().parse::<f64>() else {
                    continue;
                };
                let Ok(y) = line[38..46].trim().parse::<f64>() else {
                    continue;
                };
                let Ok(z) = line[46..54].trim().parse::<f64>() else {
                    continue;
                };
                let occ = line
                    .get(54..60)
                    .and_then(|s| s.trim().parse::<f64>().ok())
                    .unwrap_or(1.0)
                    .clamp(0.0, 1.0);
                let b_factor = line
                    .get(60..66)
                    .and_then(|s| s.trim().parse::<f64>().ok())
                    .unwrap_or(25.0)
                    .clamp(2.0, 200.0);
                let is_protein_backbone = line.starts_with("ATOM  ")
                    && matches!(aname.as_str(), "N" | "CA" | "C" | "O")
                    && occ >= 0.95;
                all_atoms.push(DensityModelAtom {
                    elem,
                    pos: [x, y, z],
                    occ,
                    b_factor,
                    is_protein_backbone,
                });
            }
        }
        if !all_atoms.is_empty() {
            return DensityModelContext {
                resolution_angstrom: resolution,
                all_atoms,
            };
        }
    }

    // Fallback when raw PDB/mmCIF is absent: build environment from ParsedComplex + aux metals/waters.
    let mut all_atoms = Vec::with_capacity(complex.protein_atoms.len() + complex.ligand_atoms.len());
    for a in &complex.protein_atoms {
        let e = a.elem.trim().to_ascii_uppercase();
        if e == "H" || e == "D" {
            continue;
        }
        let aname = a.id.atom_name.trim().to_ascii_uppercase();
        all_atoms.push(DensityModelAtom {
            elem: e,
            pos: [
                f64::from(a.x) + complex.centroid[0],
                f64::from(a.y) + complex.centroid[1],
                f64::from(a.z) + complex.centroid[2],
            ],
            occ: 1.0,
            b_factor: 25.0,
            is_protein_backbone: matches!(aname.as_str(), "N" | "CA" | "C" | "O"),
        });
    }
    if let Ok(bundle) = core.load_receptor_bundle(&complex.summary.id) {
        for m in &bundle.aux.metal_atoms {
            all_atoms.push(DensityModelAtom {
                elem: m.elem.to_ascii_uppercase(),
                pos: [
                    m.x + complex.centroid[0],
                    m.y + complex.centroid[1],
                    m.z + complex.centroid[2],
                ],
                occ: 1.0,
                b_factor: 20.0,
                is_protein_backbone: false,
            });
        }
        for w in &bundle.aux.waters {
            all_atoms.push(DensityModelAtom {
                elem: "O".to_string(),
                pos: [
                    w.x + complex.centroid[0],
                    w.y + complex.centroid[1],
                    w.z + complex.centroid[2],
                ],
                occ: 1.0,
                b_factor: 30.0,
                is_protein_backbone: false,
            });
        }
    }
    DensityModelContext {
        resolution_angstrom: None,
        all_atoms,
    }
}

/// Calibrates global map scale `a` and solvent offset `b` (`ρ_obs ≈ a · ρ_calc + b`) on well-ordered
/// pocket protein backbone voxels strictly outside the ligand mask, preventing local overfitting on weak ligands.
fn calibrate_pocket_map_scale(
    map_2fofc: &ParsedCcp4Map,
    lig_coords: &[[f64; 3]],
    ctx: &DensityModelContext,
    d_min: f64,
    mask_r: f64,
) -> Option<(f64, f64)> {
    if lig_coords.is_empty() || ctx.all_atoms.is_empty() {
        return None;
    }
    let mut lmin = [f64::INFINITY; 3];
    let mut lmax = [f64::NEG_INFINITY; 3];
    let mut ctr = [0.0_f64; 3];
    for p in lig_coords {
        for k in 0..3 {
            lmin[k] = lmin[k].min(p[k]);
            lmax[k] = lmax[k].max(p[k]);
            ctr[k] += p[k];
        }
    }
    let nf = lig_coords.len() as f64;
    ctr = [ctr[0] / nf, ctr[1] / nf, ctr[2] / nf];

    let near_bb: Vec<[f64; 3]> = ctx
        .all_atoms
        .iter()
        .filter(|a| {
            a.is_protein_backbone
                && (a.pos[0] - ctr[0]).powi(2)
                    + (a.pos[1] - ctr[1]).powi(2)
                    + (a.pos[2] - ctr[2]).powi(2)
                    <= 100.0
        })
        .map(|a| a.pos)
        .collect();
    if near_bb.len() < 8 {
        return None;
    }

    let cal_lo = [lmin[0] - 6.0, lmin[1] - 6.0, lmin[2] - 6.0];
    let cal_hi = [lmax[0] + 6.0, lmax[1] + 6.0, lmax[2] + 6.0];
    let (gpts, gobs) = map_2fofc.sample_native_grid_in_box(cal_lo, cal_hi);
    if gpts.is_empty() {
        return None;
    }

    let mask_r2 = mask_r * mask_r;
    let mut cal_pts = Vec::new();
    let mut cal_obs = Vec::new();
    for (p, o) in gpts.into_iter().zip(gobs) {
        let in_bb = near_bb.iter().any(|b| {
            (p[0] - b[0]).powi(2) + (p[1] - b[1]).powi(2) + (p[2] - b[2]).powi(2) <= mask_r2
        });
        if !in_bb {
            continue;
        }
        let in_lig = lig_coords.iter().any(|l| {
            (p[0] - l[0]).powi(2) + (p[1] - l[1]).powi(2) + (p[2] - l[2]).powi(2) <= mask_r2
        });
        if in_lig {
            continue;
        }
        cal_pts.push(p);
        cal_obs.push(o);
    }
    if cal_pts.len() < 24 {
        return None;
    }

    // Evenly subsample up to 1000 calibration points for <15 ms performance.
    let stride = (cal_pts.len() / 1000).max(1);
    let mut sub_pts = Vec::with_capacity(1000);
    let mut sub_obs = Vec::with_capacity(1000);
    let mut pmin = [f64::INFINITY; 3];
    let mut pmax = [f64::NEG_INFINITY; 3];
    for idx in (0..cal_pts.len()).step_by(stride).take(1000) {
        let p = cal_pts[idx];
        for k in 0..3 {
            pmin[k] = pmin[k].min(p[k] - 4.0);
            pmax[k] = pmax[k].max(p[k] + 4.0);
        }
        sub_pts.push(p);
        sub_obs.push(cal_obs[idx]);
    }

    let cal_atoms: Vec<DensityModelAtom> = ctx
        .all_atoms
        .iter()
        .filter(|a| {
            a.pos[0] >= pmin[0]
                && a.pos[0] <= pmax[0]
                && a.pos[1] >= pmin[1]
                && a.pos[1] <= pmax[1]
                && a.pos[2] >= pmin[2]
                && a.pos[2] <= pmax[2]
        })
        .cloned()
        .collect();
    if cal_atoms.is_empty() {
        return None;
    }
    let kernels = compile_cromer_mann_kernels(&cal_atoms, d_min);
    let sub_calc: Vec<f64> = sub_pts.iter().map(|&p| eval_kernels_at(&kernels, p)).collect();

    let n = sub_obs.len() as f64;
    let mo = sub_obs.iter().sum::<f64>() / n;
    let mc = sub_calc.iter().sum::<f64>() / n;
    let mut cov = 0.0_f64;
    let mut varc = 0.0_f64;
    for (&o, &c) in sub_obs.iter().zip(sub_calc.iter()) {
        cov += (o - mo) * (c - mc);
        varc += (c - mc) * (c - mc);
    }
    if varc <= 1e-12 || cov <= 0.0 {
        return None;
    }
    let a = cov / varc;
    let b = mo - a * mc;
    Some((a, b))
}

/// Structured per-ligand density evaluation outcome cleanly separating scored measurements from
/// unscorable maps (`out_of_bounds`, `zero_variance`, `insufficient_samples`) and apo receptors (`not_applicable`).
#[derive(Debug, Clone)]
struct LigandDensityEval {
    scoring_status: &'static str,
    scoring_reason: Option<&'static str>,
    scoring_message: Option<String>,
    rscc: Option<f32>,
    rsr: Option<f32>,
    mean_edia: Option<f32>,
    mean_sigma_2fofc: Option<f32>,
    min_sigma_2fofc: Option<f32>,
    unsupported_atom_count: Option<usize>,
    negative_diff_atoms: usize,
    covered_atom_count: usize,
    valid_sample_count: usize,
    atom_supports: Vec<DensityAtomSupport>,
}

/// Evaluates crystallographic RSCC, RSR, Local Density Support (LDS), and per-atom metrics using
/// 5-Gaussian Cromer-Mann atomic density on native CCP4 map grid voxels with surrounding crystal environment.
#[allow(clippy::too_many_arguments)]
fn evaluate_ligand_density_with_context(
    map_2fofc: &ParsedCcp4Map,
    map_fofc: Option<&ParsedCcp4Map>,
    atoms: &[(String, String, [f64; 3])],
    ctx: Option<&DensityModelContext>,
    calibrated_ab: Option<(f64, f64)>,
    exclude_crystal_lig_coords: Option<&[[f64; 3]]>,
) -> LigandDensityEval {
    if atoms.is_empty() {
        return LigandDensityEval {
            scoring_status: "not_applicable",
            scoring_reason: Some("no_active_ligand"),
            scoring_message: Some(
                "Map loaded on apo receptor (no active ligand to score RSCC/RSR; 2Fo-Fc pocket contours remain available).".to_string(),
            ),
            rscc: None,
            rsr: None,
            mean_edia: None,
            mean_sigma_2fofc: None,
            min_sigma_2fofc: None,
            unsupported_atom_count: None,
            negative_diff_atoms: 0,
            covered_atom_count: 0,
            valid_sample_count: 0,
            atom_supports: Vec::new(),
        };
    }

    let vox = map_2fofc.voxel_spacing_angstrom();
    let mean_vox = f64::from(vox[0] + vox[1] + vox[2]) / 3.0;
    let d_min = ctx
        .and_then(|c| c.resolution_angstrom)
        .unwrap_or_else(|| (mean_vox * 2.10).clamp(0.8, 4.5));
    let mask_r = (1.35 + 0.20 * d_min).clamp(1.45, 2.30);
    let mask_r2 = mask_r * mask_r;
    let atom_r2 = (mask_r * 0.90).clamp(1.40, 1.95).powi(2);

    let mut bmin = [f64::INFINITY; 3];
    let mut bmax = [f64::NEG_INFINITY; 3];
    for (_, _, p) in atoms {
        for k in 0..3 {
            bmin[k] = bmin[k].min(p[k] - mask_r);
            bmax[k] = bmax[k].max(p[k] + mask_r);
        }
    }

    // Build model atoms (ligand atoms matched to their PDB B-factor/occupancy + nearby crystal environment).
    let mut model_atoms: Vec<DensityModelAtom> = Vec::with_capacity(atoms.len() + 128);
    let mut default_b = 25.0_f64;
    if let Some(c) = ctx {
        // Estimate typical pocket B-factor for docked candidate poses lacking explicit B-factors.
        let mut b_sum = 0.0_f64;
        let mut b_cnt = 0usize;
        for a in &c.all_atoms {
            if a.pos[0] >= bmin[0] - 4.0
                && a.pos[0] <= bmax[0] + 4.0
                && a.pos[1] >= bmin[1] - 4.0
                && a.pos[1] <= bmax[1] + 4.0
                && a.pos[2] >= bmin[2] - 4.0
                && a.pos[2] <= bmax[2] + 4.0
            {
                b_sum += a.b_factor;
                b_cnt += 1;
            }
        }
        if b_cnt > 0 {
            default_b = (b_sum / b_cnt as f64).clamp(10.0, 90.0);
        }
    }

    for (_, elem, r) in atoms {
        let mut occ = 1.0_f64;
        let mut b_factor = default_b;
        if let Some(c) = ctx {
            // Match exact crystal ligand atom occupancy & B-factor when evaluating crystal pose.
            if let Some(m) = c.all_atoms.iter().find(|a| {
                (a.pos[0] - r[0]).powi(2) + (a.pos[1] - r[1]).powi(2) + (a.pos[2] - r[2]).powi(2)
                    < 0.04
            }) {
                occ = m.occ;
                b_factor = m.b_factor;
            }
        }
        model_atoms.push(DensityModelAtom {
            elem: elem.clone(),
            pos: *r,
            occ,
            b_factor,
            is_protein_backbone: false,
        });
    }

    // Append all nearby crystal environment atoms (protein, metals like Zn2+, cofactors, waters, altlocs)
    // excluding atoms that duplicate either the scored ligand or the displaced crystal ligand.
    if let Some(c) = ctx {
        let env_pad = 5.5_f64;
        for a in &c.all_atoms {
            if a.pos[0] < bmin[0] - env_pad
                || a.pos[0] > bmax[0] + env_pad
                || a.pos[1] < bmin[1] - env_pad
                || a.pos[1] > bmax[1] + env_pad
                || a.pos[2] < bmin[2] - env_pad
                || a.pos[2] > bmax[2] + env_pad
            {
                continue;
            }
            let dup_active = atoms.iter().any(|(_, _, r)| {
                (a.pos[0] - r[0]).powi(2) + (a.pos[1] - r[1]).powi(2) + (a.pos[2] - r[2]).powi(2)
                    < 0.04
            });
            if dup_active {
                continue;
            }
            if let Some(excl) = exclude_crystal_lig_coords {
                let dup_cryst = excl.iter().any(|r| {
                    (a.pos[0] - r[0]).powi(2)
                        + (a.pos[1] - r[1]).powi(2)
                        + (a.pos[2] - r[2]).powi(2)
                        < 0.04
                });
                if dup_cryst {
                    continue;
                }
            }
            model_atoms.push(a.clone());
        }
    }

    let kernels = compile_cromer_mann_kernels(&model_atoms, d_min);

    // Sample native CCP4 voxel grid nodes inside the ligand mask (zero trilinear peak blurring).
    let (native_pts, native_obs) = map_2fofc.sample_native_grid_in_box(bmin, bmax);
    let mut masked_pts = Vec::with_capacity(native_pts.len().min(4096));
    let mut all_obs = Vec::with_capacity(native_pts.len().min(4096));
    for (p, o) in native_pts.into_iter().zip(native_obs) {
        let in_mask = atoms.iter().any(|(_, _, r)| {
            (p[0] - r[0]).powi(2) + (p[1] - r[1]).powi(2) + (p[2] - r[2]).powi(2) <= mask_r2
        });
        if in_mask {
            masked_pts.push(p);
            all_obs.push(o);
        }
    }

    // Fallback to fine isotropic Cartesian grid only if map grid is too coarse (<16 voxels in mask).
    if masked_pts.len() < 16 {
        masked_pts.clear();
        all_obs.clear();
        let step = 0.40_f64;
        let nx = (((bmax[0] - bmin[0]) / step).ceil() as usize + 1).clamp(2, 64);
        let ny = (((bmax[1] - bmin[1]) / step).ceil() as usize + 1).clamp(2, 64);
        let nz = (((bmax[2] - bmin[2]) / step).ceil() as usize + 1).clamp(2, 64);
        for iz in 0..nz {
            let pz = bmin[2] + iz as f64 * step;
            for iy in 0..ny {
                let py = bmin[1] + iy as f64 * step;
                for ix in 0..nx {
                    let px = bmin[0] + ix as f64 * step;
                    let in_mask = atoms.iter().any(|(_, _, r)| {
                        (px - r[0]).powi(2) + (py - r[1]).powi(2) + (pz - r[2]).powi(2) <= mask_r2
                    });
                    if !in_mask {
                        continue;
                    }
                    if let Some(raw_v) = map_2fofc.sample_raw(px, py, pz) {
                        masked_pts.push([px, py, pz]);
                        all_obs.push(f64::from(raw_v));
                    }
                }
            }
        }
    }

    let valid_sample_count = masked_pts.len();
    let atom_raw_samples: Vec<Option<f32>> = atoms
        .iter()
        .map(|(_, _, r)| map_2fofc.sample_raw(r[0], r[1], r[2]))
        .collect();
    let covered_atom_count = atom_raw_samples.iter().filter(|s| s.is_some()).count();

    // KS-83: Explicitly classify out-of-bounds, constant/zero-variance, or insufficient-sample maps
    // instead of fabricating RSCC=0.00, 37/37 weak atoms, and Poor!
    if covered_atom_count == 0 && valid_sample_count == 0 {
        let atom_supports = atoms
            .iter()
            .map(|(name, elem, r)| DensityAtomSupport {
                atom_name: name.clone(),
                elem: elem.clone(),
                coords: [r[0] as f32, r[1] as f32, r[2] as f32],
                covered: false,
                sigma_2fofc: None,
                sigma_fofc: None,
                local_rscc: None,
                edia_score: None,
                status: "out_of_bounds".to_string(),
            })
            .collect();
        return LigandDensityEval {
            scoring_status: "unscorable",
            scoring_reason: Some("out_of_bounds"),
            scoring_message: Some(format!(
                "Map does not cover the ligand coordinates (0/{} atoms covered, 0 map samples in mask). Check map origin, space group, or receptor alignment.",
                atoms.len()
            )),
            rscc: None,
            rsr: None,
            mean_edia: None,
            mean_sigma_2fofc: None,
            min_sigma_2fofc: None,
            unsupported_atom_count: None,
            negative_diff_atoms: 0,
            covered_atom_count: 0,
            valid_sample_count: 0,
            atom_supports,
        };
    }

    if !map_2fofc.has_variance {
        let atom_supports = atoms
            .iter()
            .zip(atom_raw_samples.iter())
            .map(|((name, elem, r), raw_s)| {
                let cov = raw_s.is_some();
                DensityAtomSupport {
                    atom_name: name.clone(),
                    elem: elem.clone(),
                    coords: [r[0] as f32, r[1] as f32, r[2] as f32],
                    covered: cov,
                    sigma_2fofc: None,
                    sigma_fofc: None,
                    local_rscc: None,
                    edia_score: None,
                    status: if cov {
                        "unscorable".to_string()
                    } else {
                        "out_of_bounds".to_string()
                    },
                }
            })
            .collect();
        return LigandDensityEval {
            scoring_status: "unscorable",
            scoring_reason: Some("zero_variance"),
            scoring_message: Some(format!(
                "Primary density map has zero variance (constant field; map RMS = 0.00, {covered_atom_count}/{} atoms covered, {valid_sample_count} samples). RSCC, RSR, and σ-levels are undefined.",
                atoms.len()
            )),
            rscc: None,
            rsr: None,
            mean_edia: None,
            mean_sigma_2fofc: None,
            min_sigma_2fofc: None,
            unsupported_atom_count: None,
            negative_diff_atoms: 0,
            covered_atom_count,
            valid_sample_count,
            atom_supports,
        };
    }

    let mut all_calc = Vec::with_capacity(masked_pts.len());
    let mut atom_obs: Vec<Vec<f64>> = vec![Vec::with_capacity(48); atoms.len()];
    let mut atom_calc: Vec<Vec<f64>> = vec![Vec::with_capacity(48); atoms.len()];

    for (&p, &obs) in masked_pts.iter().zip(all_obs.iter()) {
        let rho_calc = eval_kernels_at(&kernels, p);
        all_calc.push(rho_calc);
        for (ai, (_, _, r)) in atoms.iter().enumerate() {
            let dx = p[0] - r[0];
            let dy = p[1] - r[1];
            let dz = p[2] - r[2];
            if dx * dx + dy * dy + dz * dz <= atom_r2 {
                atom_obs[ai].push(obs);
                atom_calc[ai].push(rho_calc);
            }
        }
    }

    let rscc_opt = pearson_corr_opt(&all_obs, &all_calc).map(|v| ((v as f32) * 1000.0).round() / 1000.0);

    // Real-space R-factor (RSR) using pocket-calibrated global (a, b) and exact physical F000/V = 0.38 e⁻/Å³ baseline.
    let rsr_opt = if rscc_opt.is_some() && valid_sample_count >= 4 {
        let (scale_a, offset_b) = calibrated_ab.unwrap_or_else(|| {
            let n = all_obs.len() as f64;
            let mo = all_obs.iter().sum::<f64>() / n;
            let mc = all_calc.iter().sum::<f64>() / n;
            let mut cov = 0.0_f64;
            let mut varc = 0.0_f64;
            for (&o, &c) in all_obs.iter().zip(all_calc.iter()) {
                cov += (o - mo) * (c - mc);
                varc += (c - mc) * (c - mc);
            }
            let a = if varc > 1e-12 { (cov / varc).max(0.0) } else { 0.0 };
            let b = mo - a * mc;
            (a, b)
        });
        let f000_map = 0.38 * scale_a;
        let mut rsr_num = 0.0_f64;
        let mut rsr_den = 0.0_f64;
        for (&o, &c) in all_obs.iter().zip(all_calc.iter()) {
            let o_abs = o + f000_map;
            let c_abs = (scale_a * c + offset_b) + f000_map;
            rsr_num += (o_abs - c_abs).abs();
            rsr_den += (o_abs + c_abs).abs();
        }
        if rsr_den > 1e-9 {
            let raw_rsr = (rsr_num / rsr_den).clamp(0.0, 1.0) as f32;
            Some((raw_rsr * 1000.0).round() / 1000.0)
        } else {
            None
        }
    } else {
        None
    };

    let mut atom_supports = Vec::with_capacity(atoms.len());
    let mut sum_sig = 0.0_f32;
    let mut min_sig = f32::INFINITY;
    let mut sum_edia = 0.0_f32;
    let mut measured_atoms = 0usize;
    let mut unsupported_count = 0usize;
    let mut neg_diff_atoms = 0usize;

    for (ai, (name, elem, r)) in atoms.iter().enumerate() {
        let s2_opt = map_2fofc.sample_sigma(r[0], r[1], r[2]);
        let sf_opt = map_fofc.and_then(|dm| dm.sample_sigma(r[0], r[1], r[2]));
        let Some(s2) = s2_opt else {
            atom_supports.push(DensityAtomSupport {
                atom_name: name.clone(),
                elem: elem.clone(),
                coords: [r[0] as f32, r[1] as f32, r[2] as f32],
                covered: false,
                sigma_2fofc: None,
                sigma_fofc: sf_opt.map(|v| (v * 100.0).round() / 100.0),
                local_rscc: None,
                edia_score: None,
                status: "out_of_bounds".to_string(),
            });
            continue;
        };

        let sf = sf_opt.unwrap_or(0.0);
        let loc_rscc_opt = pearson_corr_opt(&atom_obs[ai], &atom_calc[ai]).map(|v| v as f32);
        let loc_rscc_for_lds = loc_rscc_opt.unwrap_or(0.0);

        // Bounded Local Density Support (LDS) proxy [0.0, 1.2] (stored in `edia_score` for wire compatibility).
        let base_edia = ((s2 / 1.5).clamp(0.0, 1.1) * 0.65 + loc_rscc_for_lds.clamp(0.0, 1.0) * 0.45)
            - if sf <= -2.5 { ((-sf - 2.5) * 0.15).min(0.5) } else { 0.0 };
        let edia = base_edia.clamp(0.0, 1.2);

        let status = if sf <= -3.0 {
            neg_diff_atoms += 1;
            "clash"
        } else if s2 < 0.5 {
            unsupported_count += 1;
            "missing"
        } else if s2 < 1.0 {
            unsupported_count += 1;
            "weak"
        } else if s2 < 1.5 {
            "acceptable"
        } else {
            "strong"
        };

        measured_atoms += 1;
        sum_sig += s2;
        if s2 < min_sig {
            min_sig = s2;
        }
        sum_edia += edia;

        atom_supports.push(DensityAtomSupport {
            atom_name: name.clone(),
            elem: elem.clone(),
            coords: [r[0] as f32, r[1] as f32, r[2] as f32],
            covered: true,
            sigma_2fofc: Some((s2 * 100.0).round() / 100.0),
            sigma_fofc: sf_opt.map(|v| (v * 100.0).round() / 100.0),
            local_rscc: loc_rscc_opt.map(|v| (v * 1000.0).round() / 1000.0),
            edia_score: Some((edia * 100.0).round() / 100.0),
            status: status.to_string(),
        });
    }

    let (mean_sig_opt, min_sig_opt, mean_edia_opt, unsup_opt) = if measured_atoms > 0 {
        let n_f = measured_atoms as f32;
        (
            Some(((sum_sig / n_f) * 100.0).round() / 100.0),
            Some((min_sig * 100.0).round() / 100.0),
            Some(((sum_edia / n_f) * 100.0).round() / 100.0),
            Some(unsupported_count),
        )
    } else {
        (None, None, None, None)
    };

    if valid_sample_count < 4 || covered_atom_count == 0 || rscc_opt.is_none() {
        let reason = if covered_atom_count == 0 {
            "out_of_bounds"
        } else if valid_sample_count < 4 {
            "insufficient_samples"
        } else {
            "zero_variance"
        };
        let message = match reason {
            "out_of_bounds" => format!(
                "Map does not cover any ligand atom coordinates (0/{} atoms covered, {valid_sample_count} mask samples).",
                atoms.len()
            ),
            "insufficient_samples" => format!(
                "Insufficient density samples inside ligand mask ({valid_sample_count} samples, {covered_atom_count}/{} atoms covered; at least 4 samples required for RSCC).",
                atoms.len()
            ),
            _ => format!(
                "Zero local density variance inside ligand mask ({covered_atom_count}/{} atoms covered, {valid_sample_count} samples). RSCC correlation is undefined.",
                atoms.len()
            ),
        };
        return LigandDensityEval {
            scoring_status: "unscorable",
            scoring_reason: Some(reason),
            scoring_message: Some(message),
            rscc: None,
            rsr: None,
            mean_edia: None,
            mean_sigma_2fofc: mean_sig_opt,
            min_sigma_2fofc: min_sig_opt,
            unsupported_atom_count: unsup_opt,
            negative_diff_atoms: neg_diff_atoms,
            covered_atom_count,
            valid_sample_count,
            atom_supports,
        };
    }

    let partial = covered_atom_count < atoms.len();
    LigandDensityEval {
        scoring_status: "scored",
        scoring_reason: if partial { Some("partial_coverage") } else { None },
        scoring_message: if partial {
            Some(format!(
                "Partial map coverage: {covered_atom_count}/{} heavy atoms covered ({valid_sample_count} map samples).",
                atoms.len()
            ))
        } else {
            None
        },
        rscc: rscc_opt,
        rsr: rsr_opt,
        mean_edia: mean_edia_opt,
        mean_sigma_2fofc: mean_sig_opt,
        min_sigma_2fofc: min_sig_opt,
        unsupported_atom_count: unsup_opt,
        negative_diff_atoms: neg_diff_atoms,
        covered_atom_count,
        valid_sample_count,
        atom_supports,
    }
}

/// Evaluates RSCC, RSR, Local Density Support (LDS), and per-atom support without external crystal context
/// (used for standalone synthetic unit tests).
#[cfg(test)]
fn evaluate_ligand_density(
    map_2fofc: &ParsedCcp4Map,
    map_fofc: Option<&ParsedCcp4Map>,
    atoms: &[(String, String, [f64; 3])],
) -> LigandDensityEval {
    evaluate_ligand_density_with_context(map_2fofc, map_fofc, atoms, None, None, None)
}

/// Detects significant `Fo-Fc` positive (`+σ`) and negative (`-σ`) difference peaks within the pocket.
fn detect_difference_peaks(
    diff_map: &ParsedCcp4Map,
    center: [f64; 3],
    radius: f64,
    sigma_threshold: f32,
    lig_atoms: &[(String, String, [f64; 3])],
    prot_atoms: &[ParsedAtom],
    centroid: [f64; 3],
) -> Vec<DensityDifferencePeak> {
    if !diff_map.has_variance {
        return Vec::new();
    }
    let step = 0.60_f64;
    let dim = (((2.0 * radius) / step).ceil() as usize + 1).clamp(5, 36);
    let half = (dim as f64 - 1.0) * 0.5 * step;
    let origin = [center[0] - half, center[1] - half, center[2] - half];
    let r2_limit = radius * radius;

    let mut grid = vec![0.0_f32; dim * dim * dim];
    let idx3 = |x: usize, y: usize, z: usize| x + dim * (y + dim * z);

    for z in 0..dim {
        let pz = origin[2] + z as f64 * step;
        for y in 0..dim {
            let py = origin[1] + y as f64 * step;
            for x in 0..dim {
                let px = origin[0] + x as f64 * step;
                let d2 = (px - center[0]).powi(2) + (py - center[1]).powi(2) + (pz - center[2]).powi(2);
                if d2 <= r2_limit {
                    if let Some(s) = diff_map.sample_sigma(px, py, pz) {
                        grid[idx3(x, y, z)] = s;
                    }
                }
            }
        }
    }

    let thr = sigma_threshold.abs().max(2.0);
    let mut raw_peaks: Vec<(f32, [f64; 3])> = Vec::new();
    for z in 1..(dim - 1) {
        for y in 1..(dim - 1) {
            for x in 1..(dim - 1) {
                let val = grid[idx3(x, y, z)];
                if val.abs() < thr {
                    continue;
                }
                let is_pos = val > 0.0;
                let mut is_ext = true;
                'nbr: for dz in -1_isize..=1 {
                    for dy in -1_isize..=1 {
                        for dx in -1_isize..=1 {
                            if dx == 0 && dy == 0 && dz == 0 {
                                continue;
                            }
                            let nv = grid[idx3(
                                (x as isize + dx) as usize,
                                (y as isize + dy) as usize,
                                (z as isize + dz) as usize,
                            )];
                            if (is_pos && nv > val) || (!is_pos && nv < val) {
                                is_ext = false;
                                break 'nbr;
                            }
                        }
                    }
                }
                if is_ext {
                    raw_peaks.push((
                        val,
                        [
                            origin[0] + x as f64 * step,
                            origin[1] + y as f64 * step,
                            origin[2] + z as f64 * step,
                        ],
                    ));
                }
            }
        }
    }

    raw_peaks.sort_by(|a, b| b.0.abs().total_cmp(&a.0.abs()));

    // Non-maximum suppression (minimum 1.8 Å separation between reported peaks of same sign).
    let mut kept: Vec<(f32, [f64; 3])> = Vec::new();
    for (sig, pos) in raw_peaks {
        if kept.iter().any(|(ks, kp)| {
            (ks.signum() == sig.signum())
                && ((kp[0] - pos[0]).powi(2) + (kp[1] - pos[1]).powi(2) + (kp[2] - pos[2]).powi(2)) < 1.8 * 1.8
        }) {
            continue;
        }
        kept.push((sig, pos));
        if kept.len() >= 12 {
            break;
        }
    }

    kept.into_iter()
        .map(|(sig, pos)| {
            let mut best_label = "Pocket".to_string();
            let mut best_d2 = f64::INFINITY;
            for (name, _, r) in lig_atoms {
                let d2 = (r[0] - pos[0]).powi(2) + (r[1] - pos[1]).powi(2) + (r[2] - pos[2]).powi(2);
                if d2 < best_d2 {
                    best_d2 = d2;
                    best_label = format!("Ligand:{name}");
                }
            }
            for pa in prot_atoms {
                let rx = f64::from(pa.x) + centroid[0];
                let ry = f64::from(pa.y) + centroid[1];
                let rz = f64::from(pa.z) + centroid[2];
                let d2 = (rx - pos[0]).powi(2) + (ry - pos[1]).powi(2) + (rz - pos[2]).powi(2);
                if d2 < best_d2 {
                    best_d2 = d2;
                    best_label = format!("{}:{}{}:{}", pa.id.chain, pa.id.res_name, pa.id.res_seq, pa.id.atom_name);
                }
            }
            DensityDifferencePeak {
                kind: if sig >= 0.0 {
                    "positive_unmodeled".to_string()
                } else {
                    "negative_clash".to_string()
                },
                sigma: (sig * 100.0).round() / 100.0,
                coords: [pos[0] as f32, pos[1] as f32, pos[2] as f32],
                nearest_label: best_label,
                distance_angstrom: (best_d2.sqrt() as f32 * 100.0).round() / 100.0,
            }
        })
        .collect()
}

/// Extracts a tight ligand-hugging Surface Nets isosurface (Coot/PyMOL `carve` style) producing
/// both crisp chicken-wire edges and smooth indexed triangles covering the ENTIRE ligand.
#[allow(clippy::too_many_arguments)]
fn extract_pocket_contour_mesh(
    map: &ParsedCcp4Map,
    lig_atoms: &[(String, String, [f64; 3])],
    fallback_center: [f64; 3],
    carve_radius: f64,
    sigma_level: f32,
    invert_sign: bool,
    color_hex: u32,
    label: &str,
) -> DensityContourMesh {
    if !map.has_variance {
        return DensityContourMesh {
            sigma_level,
            color_hex,
            label: label.to_string(),
            edge_coords: Vec::new(),
            vertices: Vec::new(),
            indices: Vec::new(),
        };
    }
    let carve = carve_radius.clamp(2.2, 6.0);
    let mut bmin = [f64::INFINITY; 3];
    let mut bmax = [f64::NEG_INFINITY; 3];
    if !lig_atoms.is_empty() {
        for (_, _, r) in lig_atoms {
            for k in 0..3 {
                bmin[k] = bmin[k].min(r[k] - carve);
                bmax[k] = bmax[k].max(r[k] + carve);
            }
        }
    } else {
        for k in 0..3 {
            bmin[k] = fallback_center[k] - carve;
            bmax[k] = fallback_center[k] + carve;
        }
    }

    let span = [
        (bmax[0] - bmin[0]).max(4.0),
        (bmax[1] - bmin[1]).max(4.0),
        (bmax[2] - bmin[2]).max(4.0),
    ];
    let max_span = span[0].max(span[1]).max(span[2]);
    let step = (max_span / (MAX_CONTOUR_GRID_DIM as f64 - 1.0)).clamp(0.42, 0.72);
    let nx = ((span[0] / step).ceil() as usize + 1).clamp(8, MAX_CONTOUR_GRID_DIM);
    let ny = ((span[1] / step).ceil() as usize + 1).clamp(8, MAX_CONTOUR_GRID_DIM);
    let nz = ((span[2] / step).ceil() as usize + 1).clamp(8, MAX_CONTOUR_GRID_DIM);
    let carve2 = (carve + step * 0.4).powi(2);

    // Sample scalar field: positive inside the contour level, negative outside the carve envelope.
    let mut field = vec![-1.0_f32; nx * ny * nz];
    let idx = |x: usize, y: usize, z: usize| x + nx * (y + ny * z);

    for z in 0..nz {
        let pz = bmin[2] + z as f64 * step;
        for y in 0..ny {
            let py = bmin[1] + y as f64 * step;
            for x in 0..nx {
                let px = bmin[0] + x as f64 * step;
                let inside_carve = if !lig_atoms.is_empty() {
                    lig_atoms.iter().any(|(_, _, r)| {
                        (px - r[0]).powi(2) + (py - r[1]).powi(2) + (pz - r[2]).powi(2) <= carve2
                    })
                } else {
                    (px - fallback_center[0]).powi(2)
                        + (py - fallback_center[1]).powi(2)
                        + (pz - fallback_center[2]).powi(2)
                        <= carve2
                };
                if !inside_carve {
                    continue;
                }
                if let Some(sig) = map.sample_sigma(px, py, pz) {
                    field[idx(x, y, z)] = if invert_sign {
                        sigma_level - sig
                    } else {
                        sig - sigma_level
                    };
                }
            }
        }
    }

    // Surface Nets step 1: allocate one dual vertex per sign-changing grid cell.
    let cx_dim = nx - 1;
    let cy_dim = ny - 1;
    let cz_dim = nz - 1;
    let mut cell_vert: Vec<i32> = vec![-1; cx_dim * cy_dim * cz_dim];
    let cidx = |x: usize, y: usize, z: usize| x + cx_dim * (y + cy_dim * z);
    let mut vertices: Vec<f32> = Vec::with_capacity(4096);

    const CUBE_EDGES: [(usize, usize); 12] = [
        (0, 1), (2, 3), (4, 5), (6, 7),
        (0, 2), (1, 3), (4, 6), (5, 7),
        (0, 4), (1, 5), (2, 6), (3, 7),
    ];
    const CORNER_OFF: [[usize; 3]; 8] = [
        [0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0],
        [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1],
    ];

    for z in 0..cz_dim {
        for y in 0..cy_dim {
            for x in 0..cx_dim {
                let mut vals = [0.0_f32; 8];
                let mut mask = 0u8;
                for (ci, off) in CORNER_OFF.iter().enumerate() {
                    let v = field[idx(x + off[0], y + off[1], z + off[2])];
                    vals[ci] = v;
                    if v >= 0.0 {
                        mask |= 1 << ci;
                    }
                }
                if mask == 0 || mask == 0xFF {
                    continue;
                }
                let mut acc = [0.0_f64; 3];
                let mut count = 0.0_f64;
                for &(a, b) in &CUBE_EDGES {
                    let va = vals[a];
                    let vb = vals[b];
                    if (va >= 0.0) != (vb >= 0.0) {
                        let denom = va - vb;
                        let t = if denom.abs() > 1e-8 {
                            f64::from((va / denom).clamp(0.0, 1.0))
                        } else {
                            0.5
                        };
                        let oa = CORNER_OFF[a];
                        let ob = CORNER_OFF[b];
                        acc[0] += oa[0] as f64 * (1.0 - t) + ob[0] as f64 * t;
                        acc[1] += oa[1] as f64 * (1.0 - t) + ob[1] as f64 * t;
                        acc[2] += oa[2] as f64 * (1.0 - t) + ob[2] as f64 * t;
                        count += 1.0;
                    }
                }
                if count > 0.0 {
                    let vid = (vertices.len() / 3) as i32;
                    cell_vert[cidx(x, y, z)] = vid;
                    vertices.push((bmin[0] + (x as f64 + acc[0] / count) * step) as f32);
                    vertices.push((bmin[1] + (y as f64 + acc[1] / count) * step) as f32);
                    vertices.push((bmin[2] + (z as f64 + acc[2] / count) * step) as f32);
                }
            }
        }
    }

    // Surface Nets step 2: emit quads + deduplicated wireframe edges across sign-changing interior grid edges.
    let mut indices: Vec<u32> = Vec::with_capacity(8192);
    let mut edge_set: BTreeMap<(u32, u32), ()> = BTreeMap::new();

    let mut emit_quad = |q: [i32; 4], flip: bool| {
        if q[0] < 0 || q[1] < 0 || q[2] < 0 || q[3] < 0 {
            return;
        }
        let u = [q[0] as u32, q[1] as u32, q[2] as u32, q[3] as u32];
        if flip {
            indices.extend_from_slice(&[u[0], u[2], u[1], u[0], u[3], u[2]]);
        } else {
            indices.extend_from_slice(&[u[0], u[1], u[2], u[0], u[2], u[3]]);
        }
        for (a, b) in [(u[0], u[1]), (u[1], u[2]), (u[2], u[3]), (u[3], u[0])] {
            let key = if a < b { (a, b) } else { (b, a) };
            if edge_set.len() < MAX_CONTOUR_EDGES {
                edge_set.insert(key, ());
            }
        }
    };

    for z in 1..cz_dim {
        for y in 1..cy_dim {
            for x in 1..cx_dim {
                let v0 = field[idx(x, y, z)] >= 0.0;
                if x < cx_dim {
                    let vx = field[idx(x + 1, y, z)] >= 0.0;
                    if v0 != vx {
                        emit_quad(
                            [
                                cell_vert[cidx(x, y - 1, z - 1)],
                                cell_vert[cidx(x, y, z - 1)],
                                cell_vert[cidx(x, y, z)],
                                cell_vert[cidx(x, y - 1, z)],
                            ],
                            !v0,
                        );
                    }
                }
                if y < cy_dim {
                    let vy = field[idx(x, y + 1, z)] >= 0.0;
                    if v0 != vy {
                        emit_quad(
                            [
                                cell_vert[cidx(x - 1, y, z - 1)],
                                cell_vert[cidx(x - 1, y, z)],
                                cell_vert[cidx(x, y, z)],
                                cell_vert[cidx(x, y, z - 1)],
                            ],
                            !v0,
                        );
                    }
                }
                if z < cz_dim {
                    let vz = field[idx(x, y, z + 1)] >= 0.0;
                    if v0 != vz {
                        emit_quad(
                            [
                                cell_vert[cidx(x - 1, y - 1, z)],
                                cell_vert[cidx(x, y - 1, z)],
                                cell_vert[cidx(x, y, z)],
                                cell_vert[cidx(x - 1, y, z)],
                            ],
                            !v0,
                        );
                    }
                }
            }
        }
    }

    let mut edge_coords = Vec::with_capacity(edge_set.len() * 6);
    for (a, b) in edge_set.keys() {
        let ia = (*a as usize) * 3;
        let ib = (*b as usize) * 3;
        edge_coords.extend_from_slice(&[
            vertices[ia],
            vertices[ia + 1],
            vertices[ia + 2],
            vertices[ib],
            vertices[ib + 1],
            vertices[ib + 2],
        ]);
    }

    DensityContourMesh {
        sigma_level,
        color_hex,
        label: label.to_string(),
        edge_coords,
        vertices,
        indices,
    }
}

type CrystalLigandAtoms = Vec<(String, String, [f64; 3])>;

fn active_ligand_crystal_atoms(
    core: &StudioCore,
    complex: &ParsedComplex,
    ligand_id: Option<&str>,
    centered_ligand_coords: Option<&[f32]>,
    target_mode: Option<kite_proto::LigandTargetMode>,
) -> Result<(Vec<ParsedAtom>, CrystalLigandAtoms, [f64; 3]), CoreError> {
    if let Some(lid) = ligand_id {
        if lid.trim().is_empty() {
            return Err(CoreError::InvalidDockingConfig {
                field: "ligand_id".to_string(),
                reason: "ligand_id must not be blank when provided".to_string(),
            });
        }
    }
    let lig_atoms = resolve_active_ligand_with_mode(
        core,
        complex,
        ligand_id,
        centered_ligand_coords,
        target_mode,
    )?;
    let mut pts = Vec::new();
    let mut c = [0.0_f64; 3];
    for a in &lig_atoms {
        let e = a.elem.trim().to_ascii_uppercase();
        if e == "H" || e == "D" {
            continue;
        }
        let r = [
            f64::from(a.x) + complex.centroid[0],
            f64::from(a.y) + complex.centroid[1],
            f64::from(a.z) + complex.centroid[2],
        ];
        c[0] += r[0];
        c[1] += r[1];
        c[2] += r[2];
        pts.push((a.id.atom_name.clone(), e, r));
    }
    if !pts.is_empty() {
        let n = pts.len() as f64;
        return Ok((lig_atoms, pts, [c[0] / n, c[1] / n, c[2] / n]));
    }
    // Apo fallback: center on receptor centroid.
    Ok((lig_atoms, Vec::new(), complex.centroid))
}

#[allow(clippy::too_many_arguments)]
fn build_density_report(
    core: &StudioCore,
    complex: &ParsedComplex,
    set: &CachedDensitySet,
    sigma_2fofc: f32,
    sigma_fofc: f32,
    pocket_radius_angstrom: f32,
    ligand_id: Option<&str>,
    centered_ligand_coords: Option<&[f32]>,
    target_mode: Option<kite_proto::LigandTargetMode>,
    target_label: Option<&str>,
    candidate_poses: &[DensityCandidatePose],
    t0: Instant,
) -> Result<DensityValidationReport, CoreError> {
    use kite_proto::LigandTargetMode;

    let sigma_2fofc = sigma_2fofc.clamp(0.3, 4.0);
    let sigma_fofc = sigma_fofc.clamp(1.5, 6.0);
    let pocket_radius = pocket_radius_angstrom.clamp(3.0, 12.0);

    let (all_lig_atoms, lig_atoms, center) = active_ligand_crystal_atoms(
        core,
        complex,
        ligand_id,
        centered_ligand_coords,
        target_mode,
    )?;

    // KS-72 & KS-88: Strictly validate EVERY supplied candidate pose (positive unique pose_rank and exact
    // active ligand atom count + finiteness) across the ENTIRE input array BEFORE applying the 12-item cap!
    // Mapping indexes `all_lig_atoms` (full ligand atom order) and skips H/D after indexing so heavy-atom
    // elements and coordinates stay aligned even on hydrogen-bearing ligands.
    let expected_cand_floats = all_lig_atoms.len() * 3;
    let mut seen_candidate_ranks: HashMap<u32, usize> = HashMap::with_capacity(candidate_poses.len());
    let mut validated_candidates: Vec<(&DensityCandidatePose, CrystalLigandAtoms)> =
        Vec::with_capacity(candidate_poses.len().min(12));
    for (idx, cand) in candidate_poses.iter().enumerate() {
        let rank_field = format!("candidate_poses[{idx}].pose_rank");
        if cand.pose_rank == 0 {
            return Err(CoreError::InvalidDensityInput {
                field: rank_field,
                reason: format!(
                    "invalid candidate_poses[{idx}] (label={:?}): pose_rank=0 is reserved for the primary density target; candidate pose_rank must be >= 1",
                    cand.label
                ),
            });
        }
        if let Some(&prev_idx) = seen_candidate_ranks.get(&cand.pose_rank) {
            return Err(CoreError::InvalidDensityInput {
                field: rank_field,
                reason: format!(
                    "duplicate candidate_poses[{idx}].pose_rank={} (label={:?}): already used at candidate_poses[{prev_idx}]; candidate pose_rank values must be unique positive integers",
                    cand.pose_rank, cand.label
                ),
            });
        }
        seen_candidate_ranks.insert(cand.pose_rank, idx);

        let field = format!("candidate_poses[{idx}].centered_coords");
        if all_lig_atoms.is_empty() {
            return Err(CoreError::InvalidDockingConfig {
                field,
                reason: format!(
                    "No active ligand is available for {:?}. Omit candidate_poses or select a ligand before supplying candidate_poses[{idx}] (pose_rank={}, label={:?}, got {} floats).",
                    complex.summary.id,
                    cand.pose_rank,
                    cand.label,
                    cand.centered_coords.len()
                ),
            });
        }
        let non_finite = cand.centered_coords.iter().filter(|v| !v.is_finite()).count();
        if cand.centered_coords.len() != expected_cand_floats || non_finite > 0 {
            return Err(CoreError::InvalidDockingConfig {
                field,
                reason: format!(
                    "invalid candidate_poses[{idx}] (pose_rank={}, label={:?}): centered_coords must contain {} finite floats matching the {} active ligand atoms (got {}, non_finite={})",
                    cand.pose_rank,
                    cand.label,
                    expected_cand_floats,
                    all_lig_atoms.len(),
                    cand.centered_coords.len(),
                    non_finite
                ),
            });
        }
        if validated_candidates.len() < 12 {
            let mut cand_atoms = Vec::with_capacity(lig_atoms.len());
            for (atom_i, atom) in all_lig_atoms.iter().enumerate() {
                let e = atom.elem.trim().to_ascii_uppercase();
                if e == "H" || e == "D" {
                    continue;
                }
                let r = [
                    f64::from(cand.centered_coords[atom_i * 3]) + complex.centroid[0],
                    f64::from(cand.centered_coords[atom_i * 3 + 1]) + complex.centroid[1],
                    f64::from(cand.centered_coords[atom_i * 3 + 2]) + complex.centroid[2],
                ];
                cand_atoms.push((atom.id.atom_name.clone(), e, r));
            }
            validated_candidates.push((cand, cand_atoms));
        }
    }

    let model_ctx = extract_density_model_context(core, complex);
    let vox = set.primary.voxel_spacing_angstrom();
    let mean_vox = f64::from(vox[0] + vox[1] + vox[2]) / 3.0;
    let d_min = model_ctx
        .resolution_angstrom
        .unwrap_or_else(|| (mean_vox * 2.10).clamp(0.8, 4.5));
    let mask_r = (1.35 + 0.20 * d_min).clamp(1.45, 2.30);

    // KS-75: Anchor crystal-ligand exclusion and pocket scale calibration strictly to the complex's
    // immutable crystal ligand (never the currently selected primary docking pose), so:
    //  1) Candidate pose scores/rankings are 100% invariant to which primary target is selected;
    //  2) Redocked poses displace the crystal ligand consistently whether scored as primary or candidate;
    //  3) When an apo receptor has no bound crystal ligand, each pose calibrates strictly on its own pocket.
    let no_active_target = matches!(
        target_mode,
        Some(LigandTargetMode::None | LigandTargetMode::Apo)
    );
    let crystal_lig_coords: Vec<[f64; 3]> = if no_active_target {
        Vec::new()
    } else {
        complex
            .ligand_atoms
            .iter()
            .filter(|a| !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D"))
            .map(|a| {
                [
                    f64::from(a.x) + complex.centroid[0],
                    f64::from(a.y) + complex.centroid[1],
                    f64::from(a.z) + complex.centroid[2],
                ]
            })
            .collect()
    };
    let exclude_crystal_ref: Option<&[[f64; 3]]> = if !crystal_lig_coords.is_empty() {
        Some(crystal_lig_coords.as_slice())
    } else {
        None
    };
    let reference_calibrated_ab = if !crystal_lig_coords.is_empty() {
        calibrate_pocket_map_scale(&set.primary, &crystal_lig_coords, &model_ctx, d_min, mask_r)
    } else {
        None
    };

    let lig_coords: Vec<[f64; 3]> = lig_atoms.iter().map(|(_, _, r)| *r).collect();
    let primary_calibrated_ab = reference_calibrated_ab.or_else(|| {
        if !lig_coords.is_empty() {
            calibrate_pocket_map_scale(&set.primary, &lig_coords, &model_ctx, d_min, mask_r)
        } else {
            None
        }
    });

    let mut primary_eval = evaluate_ligand_density_with_context(
        &set.primary,
        set.diff.as_deref(),
        &lig_atoms,
        Some(&model_ctx),
        primary_calibrated_ab,
        exclude_crystal_ref,
    );
    if target_mode == Some(LigandTargetMode::None) && primary_eval.scoring_status == "not_applicable"
    {
        primary_eval.scoring_reason = Some("no_active_ligand_target");
        primary_eval.scoring_message = Some(
            "Map loaded with no active ligand pose (RSCC/RSR not applicable; select a valid pose or Crystal ligand to score ligand density support)."
                .to_string(),
        );
    }

    let total_heavy = lig_atoms.len();
    let effective_target_mode = match target_mode {
        Some(LigandTargetMode::None) => LigandTargetMode::None,
        Some(LigandTargetMode::Apo) => LigandTargetMode::Apo,
        Some(LigandTargetMode::Crystal) => LigandTargetMode::Crystal,
        Some(LigandTargetMode::Cofactor) => LigandTargetMode::Cofactor,
        Some(LigandTargetMode::Pose) => LigandTargetMode::Pose,
        Some(LigandTargetMode::Library) => LigandTargetMode::Library,
        Some(LigandTargetMode::Auto) | None => {
            if total_heavy == 0 {
                LigandTargetMode::Apo
            } else if centered_ligand_coords.is_some() {
                LigandTargetMode::Pose
            } else if ligand_id.map(str::trim).filter(|s| !s.is_empty()).is_some() {
                LigandTargetMode::Library
            } else {
                LigandTargetMode::Crystal
            }
        }
    };
    let verdict_from_eval = |ev: &LigandDensityEval, n_atoms: usize| -> (&'static str, String) {
        if ev.scoring_status == "not_applicable" {
            return (
                "not_applicable",
                ev.scoring_message.clone().unwrap_or_else(|| {
                    "Map loaded on apo receptor (no active ligand to score RSCC/RSR; 2Fo-Fc pocket contours remain available).".to_string()
                }),
            );
        }
        if ev.scoring_status != "scored" {
            return (
                "unscorable",
                ev.scoring_message.clone().unwrap_or_else(|| {
                    "Ligand density could not be scored on this map.".to_string()
                }),
            );
        }
        let rscc = ev.rscc.unwrap_or(0.0);
        let mean_sig = ev.mean_sigma_2fofc.unwrap_or(0.0);
        let denom = ev.covered_atom_count.max(1) as f32;
        let unsupported_frac = ev.unsupported_atom_count.unwrap_or(0) as f32 / denom;
        let (v, mut summary) = classify_density_verdict(rscc, mean_sig, unsupported_frac);
        if ev.covered_atom_count < n_atoms {
            summary.push_str(&format!(
                " ({}/{} heavy atoms covered by map extent.)",
                ev.covered_atom_count, n_atoms
            ));
        }
        (v, summary)
    };
    let (verdict, verdict_summary) = verdict_from_eval(&primary_eval, total_heavy);

    // KS-75: Resolve an explicit, unambiguous target label for the primary RSCC/atom support/contour.
    let resolved_target_label = target_label
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            if total_heavy == 0 {
                if target_mode == Some(LigandTargetMode::None) {
                    "No Active Ligand".to_string()
                } else {
                    "Apo Receptor".to_string()
                }
            } else if centered_ligand_coords.is_some() {
                if let Some(lid) = ligand_id.map(str::trim).filter(|s| !s.is_empty()) {
                    format!("Docked Pose ({lid})")
                } else {
                    "Active Docked Pose".to_string()
                }
            } else if let Some(lid) = ligand_id.map(str::trim).filter(|s| !s.is_empty()) {
                format!("Library Ligand ({lid})")
            } else {
                let res = all_lig_atoms
                    .first()
                    .map(|a| a.id.res_name.trim())
                    .filter(|s| !s.is_empty())
                    .unwrap_or("Ligand");
                format!("Crystal {res}")
            }
        });

    // Evaluate crystal/active pose + validated docked candidate poses!
    let mut pose_scores = Vec::new();
    if total_heavy > 0 {
        pose_scores.push(DensityPoseScore {
            pose_rank: 0,
            label: resolved_target_label.clone(),
            score_kcal_mol: None,
            scoring_status: primary_eval.scoring_status.to_string(),
            scoring_reason: primary_eval.scoring_reason.map(str::to_string),
            covered_atom_count: primary_eval.covered_atom_count,
            valid_sample_count: primary_eval.valid_sample_count,
            rscc: primary_eval.rscc,
            rsr: primary_eval.rsr,
            mean_sigma_2fofc: primary_eval.mean_sigma_2fofc,
            min_atom_sigma: primary_eval.min_sigma_2fofc,
            unsupported_atom_count: primary_eval.unsupported_atom_count,
            negative_diff_atoms: primary_eval.negative_diff_atoms,
            verdict: verdict.to_string(),
        });
    }

    for (cand, cand_atoms) in validated_candidates {
        if cand_atoms.is_empty() {
            continue;
        }
        let cand_coords: Vec<[f64; 3]> = cand_atoms.iter().map(|(_, _, r)| *r).collect();
        let cand_cal_ab = reference_calibrated_ab.or_else(|| {
            calibrate_pocket_map_scale(&set.primary, &cand_coords, &model_ctx, d_min, mask_r)
        });
        let c_eval = evaluate_ligand_density_with_context(
            &set.primary,
            set.diff.as_deref(),
            &cand_atoms,
            Some(&model_ctx),
            cand_cal_ab,
            exclude_crystal_ref,
        );
        let (c_verd, _) = verdict_from_eval(&c_eval, cand_atoms.len());
        pose_scores.push(DensityPoseScore {
            pose_rank: cand.pose_rank,
            label: cand.label.clone(),
            score_kcal_mol: cand.score_kcal_mol,
            scoring_status: c_eval.scoring_status.to_string(),
            scoring_reason: c_eval.scoring_reason.map(str::to_string),
            covered_atom_count: c_eval.covered_atom_count,
            valid_sample_count: c_eval.valid_sample_count,
            rscc: c_eval.rscc,
            rsr: c_eval.rsr,
            mean_sigma_2fofc: c_eval.mean_sigma_2fofc,
            min_atom_sigma: c_eval.min_sigma_2fofc,
            unsupported_atom_count: c_eval.unsupported_atom_count,
            negative_diff_atoms: c_eval.negative_diff_atoms,
            verdict: c_verd.to_string(),
        });
    }

    let diff_peaks = set
        .diff
        .as_deref()
        .map(|dm| {
            detect_difference_peaks(
                dm,
                center,
                f64::from(pocket_radius),
                sigma_fofc,
                &lig_atoms,
                &complex.protein_atoms,
                complex.centroid,
            )
        })
        .unwrap_or_default();

    // Carve tightly around the entire ligand (2.6 Å shell hugs full elongated ligands cleanly like Coot/PyMOL)
    let carve_r = if lig_atoms.is_empty() {
        f64::from(pocket_radius)
    } else {
        (f64::from(pocket_radius) * 0.48).clamp(2.3, 3.6)
    };
    let contour_2fofc = extract_pocket_contour_mesh(
        &set.primary,
        &lig_atoms,
        center,
        carve_r,
        sigma_2fofc,
        false,
        0x2563eb, // Scientific royal blue (2Fo-Fc)
        &format!("2Fo-Fc ({sigma_2fofc:.1}σ)"),
    );

    let contour_fofc_pos = set.diff.as_deref().map(|dm| {
        extract_pocket_contour_mesh(
            dm,
            &lig_atoms,
            center,
            carve_r + 0.6,
            sigma_fofc,
            false,
            0x16a34a, // Emerald green (+Fo-Fc unmodeled)
            &format!("+Fo-Fc (+{sigma_fofc:.1}σ)"),
        )
    });

    let contour_fofc_neg = set.diff.as_deref().map(|dm| {
        extract_pocket_contour_mesh(
            dm,
            &lig_atoms,
            center,
            carve_r + 0.6,
            -sigma_fofc,
            true,
            0xdc2626, // Crimson red (-Fo-Fc clash/over-modeled)
            &format!("-Fo-Fc (-{sigma_fofc:.1}σ)"),
        )
    });

    Ok(DensityValidationReport {
        complex_id: complex.summary.id.clone(),
        map_key: set.map_key.clone(),
        map_source: set.map_source.clone(),
        map_status: "loaded".to_string(),
        scoring_status: primary_eval.scoring_status.to_string(),
        scoring_reason: primary_eval.scoring_reason.map(str::to_string),
        scoring_message: primary_eval.scoring_message,
        target_label: Some(resolved_target_label),
        ligand_target_mode: Some(effective_target_mode),
        has_diff_map: set.diff.is_some(),
        grid_dims: [set.primary.nx, set.primary.ny, set.primary.nz],
        voxel_spacing_angstrom: set.primary.voxel_spacing_angstrom(),
        unit_cell: set.primary.unit_cell,
        map_mean: (set.primary.mean * 10000.0).round() / 10000.0,
        map_rms: (set.primary.rms * 10000.0).round() / 10000.0,
        sigma_2fofc,
        sigma_fofc,
        ligand_rscc: primary_eval.rscc,
        ligand_rsr: primary_eval.rsr,
        mean_edia: primary_eval.mean_edia,
        mean_sigma_2fofc: primary_eval.mean_sigma_2fofc,
        min_sigma_2fofc: primary_eval.min_sigma_2fofc,
        unsupported_atom_count: primary_eval.unsupported_atom_count,
        total_heavy_atoms: total_heavy,
        covered_atom_count: primary_eval.covered_atom_count,
        valid_sample_count: primary_eval.valid_sample_count,
        verdict: verdict.to_string(),
        verdict_summary,
        atom_supports: primary_eval.atom_supports,
        diff_peaks,
        pose_scores,
        contour_2fofc,
        contour_fofc_pos,
        contour_fofc_neg,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

/// Loads an X-Ray/Cryo-EM map (auto PDBe fetch or local `.ccp4`/`.mrc`), caches it, and scores ligand fit.
/// Loads an X-Ray (`2Fo-Fc`/`Fo-Fc`) or Cryo-EM CCP4/MRC map (auto PDBe or local) and computes
/// real-space RSCC/RSR/EDIA ligand validation and pocket-cropped Mol* contour meshes.
#[allow(dead_code)]
pub fn load_and_validate_density(
    core: &StudioCore,
    req: &DensityLoadRequest,
) -> Result<DensityValidationReport, CoreError> {
    let session = core.capture_project_session();
    load_and_validate_density_for_session(core, req, &session)
}

fn decode_density_base64(input: &str, field: &str) -> Result<Vec<u8>, CoreError> {
    crate::decode_base64_bytes(input).map_err(|reason| CoreError::InvalidDensityInput {
        field: field.to_string(),
        reason: format!("invalid CCP4/MRC base64 payload: {reason}"),
    })
}

fn parse_density_input_bytes(bytes: &[u8], label: &str, field: &str) -> Result<ParsedCcp4Map, CoreError> {
    parse_ccp4_mrc_bytes(bytes, label).map_err(|err| match err {
        CoreError::Parse { reason, .. } => CoreError::InvalidDensityInput {
            field: field.to_string(),
            reason: format!("failed to parse CCP4/MRC map {label:?}: {reason}"),
        },
        other => other,
    })
}

pub fn load_and_validate_density_for_session(
    core: &StudioCore,
    req: &DensityLoadRequest,
    session: &crate::ProjectSessionToken,
) -> Result<DensityValidationReport, CoreError> {
    core.ensure_project_session_current(session, "load_and_validate_density")?;
    let t0 = Instant::now();
    let complex = core.load_complex(&req.complex_id)?;
    let source_kind = req.source_kind.trim().to_ascii_lowercase();

    let set = match source_kind.as_str() {
        "pdbe_auto" | "pdbe" | "auto" | "" => {
            let raw_id = req
                .pdb_id
                .as_deref()
                .unwrap_or(&complex.summary.id)
                .trim()
                .to_ascii_lowercase();
            let stripped = raw_id
                .strip_suffix(".pdb")
                .or_else(|| raw_id.strip_suffix(".cif"))
                .or_else(|| raw_id.strip_suffix(".mmcif"))
                .or_else(|| raw_id.strip_suffix(".ent"))
                .unwrap_or(&raw_id);
            let pdb4 = if stripped.len() == 4 && stripped.bytes().all(|b| b.is_ascii_alphanumeric()) {
                stripped.to_string()
            } else {
                return Err(CoreError::InvalidDensityInput {
                    field: "pdb_id".to_string(),
                    reason: format!("PDBe auto-map requires a 4-character PDB ID (got {raw_id:?})"),
                });
            };
            let map_key = format!("pdbe:{pdb4}");
            let cached_opt = core
                .density_cache
                .read()
                .ok()
                .and_then(|cache| cache.get(&map_key));
            if let Some(cached) = cached_opt {
                let report = build_density_report(
                    core,
                    &complex,
                    &cached,
                    req.sigma_2fofc,
                    req.sigma_fofc,
                    req.pocket_radius_angstrom,
                    req.ligand_id.as_deref(),
                    req.centered_ligand_coords.as_deref(),
                    req.ligand_target_mode,
                    req.target_label.as_deref(),
                    &req.candidate_poses,
                    t0,
                )?;
                if let Ok(mut cache) = core.density_cache.write() {
                    cache.touch(&map_key);
                }
                return Ok(report);
            }
            let url_2fofc = format!("https://www.ebi.ac.uk/pdbe/coordinates/files/{pdb4}.ccp4");
            let url_diff = format!("https://www.ebi.ac.uk/pdbe/coordinates/files/{pdb4}_diff.ccp4");
            // Fetch 2Fo-Fc and optional Fo-Fc maps concurrently so wall-clock latency is bounded by one transfer.
            let (res_2fofc, res_diff) = std::thread::scope(|s| {
                let h_2fofc = s.spawn(|| https_get_bytes_allowlisted(&url_2fofc, MAX_DENSITY_MAP_BYTES, 45));
                let h_diff = s.spawn(|| https_get_bytes_allowlisted(&url_diff, MAX_DENSITY_MAP_BYTES, 35));
                let r1 = h_2fofc.join().unwrap_or_else(|_| {
                    Err(CoreError::ExternalBinaryFailed {
                        message: format!("PDBe 2Fo-Fc fetch worker panicked for {pdb4}"),
                        detail: None,
                    })
                });
                let r2 = h_diff.join().ok().and_then(|r| r.ok());
                (r1, r2)
            });
            let bytes_2fofc = res_2fofc?;
            let primary = Arc::new(parse_ccp4_mrc_bytes(&bytes_2fofc, &format!("{pdb4}.ccp4"))?);
            let diff = res_diff
                .and_then(|b| parse_ccp4_mrc_bytes(&b, &format!("{pdb4}_diff.ccp4")).ok())
                .map(Arc::new);
            CachedDensitySet {
                map_key,
                map_source: format!("PDBe X-Ray ({})", pdb4.to_ascii_uppercase()),
                primary,
                diff,
            }
        }
        "local_ccp4" | "upload" | "base64" => {
            let b64 = req.map_base64.as_deref().ok_or_else(|| {
                CoreError::InvalidDensityInput {
                    field: "map_base64".to_string(),
                    reason: "local_ccp4 requires map_base64 payload".to_string(),
                }
            })?;
            let bytes = decode_density_base64(b64, "map_base64")?;
            if bytes.len() > MAX_DENSITY_MAP_BYTES {
                return Err(CoreError::InvalidDensityInput {
                    field: "map_base64".to_string(),
                    reason: format!(
                        "CCP4/MRC map exceeds {} MB safety limit",
                        MAX_DENSITY_MAP_BYTES / (1024 * 1024)
                    ),
                });
            }
            let map_label = crate::safe_display_filename(
                req.map_filename.as_deref().unwrap_or(""),
                "uploaded CCP4/MRC map",
            );
            let primary = Arc::new(parse_density_input_bytes(&bytes, &map_label, "map_base64")?);
            let (diff, diff_bytes_opt) = if let Some(db64) = req.diff_map_base64.as_deref() {
                if !db64.trim().is_empty() {
                    let db = decode_density_base64(db64, "diff_map_base64")?;
                    if db.len() > MAX_DENSITY_MAP_BYTES {
                        return Err(CoreError::InvalidDensityInput {
                            field: "diff_map_base64".to_string(),
                            reason: format!(
                                "CCP4/MRC difference map exceeds {} MB safety limit",
                                MAX_DENSITY_MAP_BYTES / (1024 * 1024)
                            ),
                        });
                    }
                    let diff_label = crate::safe_display_filename(
                        req.diff_map_filename.as_deref().unwrap_or(""),
                        "uploaded difference map",
                    );
                    let parsed_diff =
                        Arc::new(parse_density_input_bytes(&db, &diff_label, "diff_map_base64")?);
                    (Some(parsed_diff), Some(db))
                } else {
                    (None, None)
                }
            } else {
                (None, None)
            };
            let map_source = if req
                .map_filename
                .as_deref()
                .map(str::trim)
                .is_some_and(|s| !s.is_empty())
            {
                format!("Local CCP4 / MRC Map ({map_label})")
            } else {
                "Local CCP4 / MRC Map".to_string()
            };
            let map_key =
                compute_density_cache_key("local", &bytes, diff_bytes_opt.as_deref(), &map_source);
            CachedDensitySet {
                map_key,
                map_source,
                primary,
                diff,
            }
        }
        "local_path" | "file" => {
            let path_str = req.map_path.as_deref().ok_or_else(|| {
                CoreError::InvalidDensityInput {
                    field: "map_path".to_string(),
                    reason: "local_path requires map_path".to_string(),
                }
            })?;
            let path = Path::new(path_str);
            let bytes = fs::read(path).map_err(|source| CoreError::Io {
                path: path_str.to_string(),
                source,
            })?;
            if bytes.len() > MAX_DENSITY_MAP_BYTES {
                return Err(CoreError::InvalidDensityInput {
                    field: "map_path".to_string(),
                    reason: format!(
                        "CCP4/MRC file exceeds {} MB safety limit",
                        MAX_DENSITY_MAP_BYTES / (1024 * 1024)
                    ),
                });
            }
            let fname = crate::safe_display_filename(path_str, "CCP4/MRC map");
            let primary = Arc::new(parse_density_input_bytes(&bytes, &fname, "map_path")?);
            let (diff, diff_bytes_opt) = if let Some(dp) = req.diff_map_path.as_deref() {
                if !dp.trim().is_empty() {
                    let db = fs::read(dp).map_err(|source| CoreError::Io {
                        path: dp.to_string(),
                        source,
                    })?;
                    if db.len() > MAX_DENSITY_MAP_BYTES {
                        return Err(CoreError::InvalidDensityInput {
                            field: "diff_map_path".to_string(),
                            reason: format!(
                                "CCP4/MRC difference file exceeds {} MB safety limit",
                                MAX_DENSITY_MAP_BYTES / (1024 * 1024)
                            ),
                        });
                    }
                    let diff_fname = crate::safe_display_filename(dp, "difference map");
                    let parsed_diff =
                        Arc::new(parse_density_input_bytes(&db, &diff_fname, "diff_map_path")?);
                    (Some(parsed_diff), Some(db))
                } else {
                    (None, None)
                }
            } else {
                (None, None)
            };
            let map_source = format!("Local Map ({fname})");
            let map_key =
                compute_density_cache_key("file", &bytes, diff_bytes_opt.as_deref(), &map_source);
            CachedDensitySet {
                map_key,
                map_source,
                primary,
                diff,
            }
        }
        other => {
            return Err(CoreError::InvalidDensityInput {
                field: "source_kind".to_string(),
                reason: format!(
                    "unsupported density source_kind {other:?} (expected pdbe_auto | local_ccp4 | local_path)"
                ),
            });
        }
    };

    // KS-82: Validate ligand/candidates and build the full report BEFORE committing `set` into
    // `density_cache`, so rejected requests (400/404) or stale sessions NEVER mutate or evict valid cache entries!
    let report = build_density_report(
        core,
        &complex,
        &set,
        req.sigma_2fofc,
        req.sigma_fofc,
        req.pocket_radius_angstrom,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
        req.target_label.as_deref(),
        &req.candidate_poses,
        t0,
    )?;

    core.store_density_cache_for_session(session, set)?;
    Ok(report)
}

/// Fast `<20 ms` contour & pose re-evaluation against an already cached CCP4/MRC density set.
pub fn recontour_cached_density(
    core: &StudioCore,
    req: &DensityContourRequest,
) -> Result<DensityValidationReport, CoreError> {
    let t0 = Instant::now();
    let complex = core.load_complex(&req.complex_id)?;
    let set = core
        .density_cache
        .read()
        .ok()
        .and_then(|c| c.get(&req.map_key))
        .ok_or_else(|| CoreError::DensityMapNotFound {
            map_key: req.map_key.clone(),
        })?;

    let report = build_density_report(
        core,
        &complex,
        &set,
        req.sigma_2fofc,
        req.sigma_fofc,
        req.pocket_radius_angstrom,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
        req.target_label.as_deref(),
        &req.candidate_poses,
        t0,
    )?;

    // KS-87: Refresh LRU recency ONLY after validation and report generation succeed!
    if let Ok(mut cache) = core.density_cache.write() {
        cache.touch(&req.map_key);
    }
    Ok(report)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Builds a synthetic MRC2014 float32 map placing Gaussian electron density peaks at `atoms`.
    fn make_synthetic_ccp4_map(
        origin: [f32; 3],
        spacing: f32,
        n: usize,
        atoms: &[([f64; 3], f64)],
    ) -> Vec<u8> {
        let mut header = vec![0u8; 1024];
        let write_i32 = |buf: &mut [u8], word: usize, val: i32| {
            buf[word * 4..word * 4 + 4].copy_from_slice(&val.to_le_bytes());
        };
        let write_f32 = |buf: &mut [u8], word: usize, val: f32| {
            buf[word * 4..word * 4 + 4].copy_from_slice(&val.to_le_bytes());
        };
        let cell = spacing * n as f32;
        write_i32(&mut header, 0, n as i32);
        write_i32(&mut header, 1, n as i32);
        write_i32(&mut header, 2, n as i32);
        write_i32(&mut header, 3, 2); // float32
        write_i32(&mut header, 4, 0);
        write_i32(&mut header, 5, 0);
        write_i32(&mut header, 6, 0);
        write_i32(&mut header, 7, n as i32);
        write_i32(&mut header, 8, n as i32);
        write_i32(&mut header, 9, n as i32);
        write_f32(&mut header, 10, cell);
        write_f32(&mut header, 11, cell);
        write_f32(&mut header, 12, cell);
        write_f32(&mut header, 13, 90.0);
        write_f32(&mut header, 14, 90.0);
        write_f32(&mut header, 15, 90.0);
        write_i32(&mut header, 16, 1);
        write_i32(&mut header, 17, 2);
        write_i32(&mut header, 18, 3);
        write_f32(&mut header, 49, origin[0]);
        write_f32(&mut header, 50, origin[1]);
        write_f32(&mut header, 51, origin[2]);

        let mut payload = Vec::with_capacity(n * n * n * 4);
        let inv = 1.0 / (2.0 * 0.65_f64 * 0.65_f64);
        for z in 0..n {
            let pz = f64::from(origin[2]) + z as f64 * f64::from(spacing);
            for y in 0..n {
                let py = f64::from(origin[1]) + y as f64 * f64::from(spacing);
                for x in 0..n {
                    let px = f64::from(origin[0]) + x as f64 * f64::from(spacing);
                    let mut val = 0.0_f64;
                    for &(r, znum) in atoms {
                        let d2 = (px - r[0]).powi(2) + (py - r[1]).powi(2) + (pz - r[2]).powi(2);
                        if d2 < 9.0 {
                            val += znum * (-d2 * inv).exp();
                        }
                    }
                    payload.extend_from_slice(&(val as f32).to_le_bytes());
                }
            }
        }
        header.extend_from_slice(&payload);
        header
    }

    #[test]
    fn synthetic_ccp4_map_scores_high_rscc_and_extracts_contour_mesh() {
        let atoms_true = vec![
            ([5.0, 5.0, 5.0], 6.0),
            ([6.4, 5.0, 5.0], 7.0),
            ([5.0, 6.4, 5.0], 8.0),
        ];
        let bytes = make_synthetic_ccp4_map([0.0, 0.0, 0.0], 0.5, 24, &atoms_true);
        let parsed = parse_ccp4_mrc_bytes(&bytes, "synth.ccp4").expect("parse synthetic ccp4");
        assert_eq!((parsed.nx, parsed.ny, parsed.nz), (24, 24, 24));

        let lig = vec![
            ("C1".to_string(), "C".to_string(), [5.0, 5.0, 5.0]),
            ("N2".to_string(), "N".to_string(), [6.4, 5.0, 5.0]),
            ("O3".to_string(), "O".to_string(), [5.0, 6.4, 5.0]),
        ];
        let ev = evaluate_ligand_density(&parsed, None, &lig);
        assert_eq!(ev.scoring_status, "scored");
        let rscc = ev.rscc.expect("rscc");
        let rsr = ev.rsr.expect("rsr");
        let edia = ev.mean_edia.expect("edia");
        let mean_sig = ev.mean_sigma_2fofc.expect("mean_sig");
        let unsup = ev.unsupported_atom_count.expect("unsup");
        assert!(rscc > 0.92, "expected RSCC > 0.92 on exact Gaussian map, got {rscc}");
        assert!(rsr < 0.25, "expected RSR < 0.25, got {rsr}");
        assert!(mean_sig > 2.0, "expected strong mean sigma, got {mean_sig}");
        assert_eq!(unsup, 0);
        assert_eq!(ev.atom_supports.len(), 3);
        assert!(edia > 0.8);

        // Shifted wrong pose overlapping map density tails must drop dramatically in measured RSCC (Poor)!
        let bad_lig = vec![
            ("C1".to_string(), "C".to_string(), [7.2, 7.2, 5.0]),
            ("N2".to_string(), "N".to_string(), [8.6, 7.2, 5.0]),
            ("O3".to_string(), "O".to_string(), [7.2, 8.6, 5.0]),
        ];
        let bad_ev = evaluate_ligand_density(&parsed, None, &bad_lig);
        assert_eq!(bad_ev.scoring_status, "scored");
        let bad_rscc = bad_ev.rscc.expect("bad_rscc");
        let bad_sig = bad_ev.mean_sigma_2fofc.expect("bad_sig");
        assert!(bad_rscc < 0.35 && bad_sig < 0.2, "shifted pose should fail: rscc={bad_rscc} sig={bad_sig}");

        // Pose placed in an exact zero-variance clipped corner of the synthetic map must report unscorable (KS-83)
        let empty_corner_lig = vec![
            ("C1".to_string(), "C".to_string(), [9.5, 9.5, 9.5]),
            ("N2".to_string(), "N".to_string(), [10.9, 9.5, 9.5]),
            ("O3".to_string(), "O".to_string(), [9.5, 10.9, 9.5]),
        ];
        let corner_ev = evaluate_ligand_density(&parsed, None, &empty_corner_lig);
        assert_eq!(corner_ev.scoring_status, "unscorable");
        assert_eq!(corner_ev.scoring_reason, Some("zero_variance"));
        assert_eq!(corner_ev.rscc, None);

        let mesh = extract_pocket_contour_mesh(&parsed, &lig, [5.5, 5.5, 5.0], 2.6, 1.5, false, 0x2563eb, "2Fo-Fc");
        assert!(!mesh.edge_coords.is_empty(), "expected wireframe contour edges");
        assert!(!mesh.vertices.is_empty() && !mesh.indices.is_empty(), "expected smooth isosurface triangles");
    }

    /// Helper matching Codex Tur 14 `qa14.mrc` (36^3 cosine map on 2HYY).
    fn make_qa14_mrc_bytes() -> Vec<u8> {
        let n = 36usize;
        let mut buf = vec![0u8; 1024];
        let wi = |b: &mut [u8], w: usize, v: i32| b[w * 4..w * 4 + 4].copy_from_slice(&v.to_le_bytes());
        let wf = |b: &mut [u8], w: usize, v: f32| b[w * 4..w * 4 + 4].copy_from_slice(&v.to_le_bytes());
        wi(&mut buf, 0, n as i32);
        wi(&mut buf, 1, n as i32);
        wi(&mut buf, 2, n as i32);
        wi(&mut buf, 3, 2);
        wi(&mut buf, 7, n as i32);
        wi(&mut buf, 8, n as i32);
        wi(&mut buf, 9, n as i32);
        wf(&mut buf, 10, n as f32);
        wf(&mut buf, 11, n as f32);
        wf(&mut buf, 12, n as f32);
        wf(&mut buf, 13, 90.0);
        wf(&mut buf, 14, 90.0);
        wf(&mut buf, 15, 90.0);
        wi(&mut buf, 16, 1);
        wi(&mut buf, 17, 2);
        wi(&mut buf, 18, 3);
        wf(&mut buf, 19, -3.0);
        wf(&mut buf, 20, 3.0);
        wf(&mut buf, 21, 0.0);
        wf(&mut buf, 22, 1.0);
        buf[208..216].copy_from_slice(b"MAP DA\0\0");
        wf(&mut buf, 54, 1.0);
        for z in 0..n {
            for y in 0..n {
                for x in 0..n {
                    let val = ((x as f64) - 15.0).cos()
                        + ((y as f64) - 14.0).cos()
                        + ((z as f64) - 18.0).cos();
                    buf.extend_from_slice(&(val as f32).to_le_bytes());
                }
            }
        }
        buf
    }

    fn base64_encode_bytes(data: &[u8]) -> String {
        const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        let mut out = String::with_capacity(data.len().div_ceil(3) * 4);
        for chunk in data.chunks(3) {
            let b0 = chunk[0] as u32;
            let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
            let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
            let triple = (b0 << 16) | (b1 << 8) | b2;
            out.push(TABLE[((triple >> 18) & 0x3f) as usize] as char);
            out.push(TABLE[((triple >> 12) & 0x3f) as usize] as char);
            out.push(if chunk.len() > 1 { TABLE[((triple >> 6) & 0x3f) as usize] as char } else { '=' });
            out.push(if chunk.len() > 2 { TABLE[(triple & 0x3f) as usize] as char } else { '=' });
        }
        out
    }

    #[test]
    fn ks72_rejects_malformed_candidate_poses_and_blank_ligand_id_while_preserving_valid_and_hydrogens() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);
        let complex = core.load_complex("2HYY").expect("load 2HYY");
        let valid_xyz: Vec<f32> = complex
            .ligand_atoms
            .iter()
            .flat_map(|a| [a.x, a.y, a.z])
            .collect();
        assert_eq!(valid_xyz.len(), 111);

        let mrc_b64 = base64_encode_bytes(&make_qa14_mrc_bytes());
        let base_load = |ligand_id: Option<String>, cands: Vec<DensityCandidatePose>| DensityLoadRequest {
            complex_id: "2HYY".to_string(),
            source_kind: "local_ccp4".to_string(),
            pdb_id: None,
            map_base64: Some(mrc_b64.clone()),
            map_filename: Some("qa14.mrc".to_string()),
            diff_map_base64: None,
            diff_map_filename: None,
            map_path: None,
            diff_map_path: None,
            sigma_2fofc: 1.0,
            sigma_fofc: 3.0,
            pocket_radius_angstrom: 5.5,
            ligand_id,
            centered_ligand_coords: None,
            target_label: None,
            candidate_poses: cands,
            ligand_target_mode: None,
        };

        // 1) Valid 111-float candidate preserves exact reference RSCC (~0.155)
        let ok_rep = load_and_validate_density(
            &core,
            &base_load(
                None,
                vec![DensityCandidatePose {
                    pose_rank: 1,
                    label: "len111".to_string(),
                    score_kcal_mol: Some(-9.5),
                    centered_coords: valid_xyz.clone(),
                }],
            ),
        )
        .expect("valid 111 candidate succeeds");
        assert_eq!(ok_rep.pose_scores.len(), 2);
        assert!(
            (ok_rep.pose_scores[0].rscc.expect("p0") - ok_rep.pose_scores[1].rscc.expect("p1")).abs() < 1e-4,
            "identical crystal candidate must match primary RSCC"
        );
        let map_key = ok_rep.map_key.clone();

        // 2) Every malformed length (0, 2, 3, 4, 108, 109, 110, 112, 114) MUST be rejected on BOTH load AND recontour!
        let mut extended = valid_xyz.clone();
        extended.extend_from_slice(&[1.0, 2.0, 3.0]);
        for bad_len in [0usize, 2, 3, 4, 108, 109, 110, 112, 114] {
            let cand = DensityCandidatePose {
                pose_rank: 2,
                label: format!("len{bad_len}"),
                score_kcal_mol: None,
                centered_coords: extended[..bad_len].to_vec(),
            };
            let err_load = load_and_validate_density(&core, &base_load(None, vec![cand.clone()]))
                .expect_err("KS-72: malformed candidate length must be rejected on load");
            let se = err_load.to_structured_error();
            assert_eq!(se.code, kite_proto::KiteErrorCode::InvalidDockingConfig);
            assert!(se.message.contains("111") && se.message.contains(&bad_len.to_string()), "got: {se:?}");
            assert!(
                se.field.as_deref().is_some_and(|f| f.contains("candidate_poses[0].centered_coords")),
                "field should identify candidate_poses[0].centered_coords, got: {se:?}"
            );

            let err_recontour = recontour_cached_density(
                &core,
                &DensityContourRequest {
                    complex_id: "2HYY".to_string(),
                    map_key: map_key.clone(),
                    sigma_2fofc: 1.2,
                    sigma_fofc: 3.0,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![cand],
                    ligand_target_mode: None,
                },
            )
            .expect_err("KS-72: malformed candidate length must be rejected on recontour");
            assert_eq!(err_recontour.to_structured_error().code, kite_proto::KiteErrorCode::InvalidDockingConfig);
        }

        // 3) NaN / +Inf / -Inf inside 111-float candidate MUST be rejected!
        for bad_val in [f32::NAN, f32::INFINITY, f32::NEG_INFINITY] {
            let mut coords = valid_xyz.clone();
            coords[6] = bad_val;
            let err = load_and_validate_density(
                &core,
                &base_load(
                    None,
                    vec![DensityCandidatePose {
                        pose_rank: 3,
                        label: "nonfinite".to_string(),
                        score_kcal_mol: None,
                        centered_coords: coords,
                    }],
                ),
            )
            .expect_err("KS-72: non-finite candidate coordinate must be rejected");
            assert_eq!(err.to_structured_error().code, kite_proto::KiteErrorCode::InvalidDockingConfig);
        }

        // 4) Mixed order (valid at index 0, invalid at index 1) MUST reject with index 1!
        let err_mixed = load_and_validate_density(
            &core,
            &base_load(
                None,
                vec![
                    DensityCandidatePose {
                        pose_rank: 1,
                        label: "ok".to_string(),
                        score_kcal_mol: None,
                        centered_coords: valid_xyz.clone(),
                    },
                    DensityCandidatePose {
                        pose_rank: 2,
                        label: "short108".to_string(),
                        score_kcal_mol: None,
                        centered_coords: valid_xyz[..108].to_vec(),
                    },
                ],
            ),
        )
        .expect_err("KS-72: mixed valid+invalid candidate_poses must fail");
        assert!(
            err_mixed
                .to_structured_error()
                .field
                .as_deref()
                .is_some_and(|f| f.contains("candidate_poses[1].centered_coords")),
            "must report index 1, got: {:?}",
            err_mixed.to_structured_error()
        );

        // 5) Blank ligand_id="   " rejected on BOTH load and recontour (contract parity with HydroSite)
        let err_blank = load_and_validate_density(&core, &base_load(Some("   ".to_string()), vec![]))
            .expect_err("blank ligand_id must be rejected on density load");
        assert_eq!(err_blank.to_structured_error().field.as_deref(), Some("ligand_id"));
        let err_blank_rec = recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: map_key.clone(),
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: Some("   ".to_string()),
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect_err("blank ligand_id must be rejected on density recontour");
        assert_eq!(err_blank_rec.to_structured_error().field.as_deref(), Some("ligand_id"));

        // 6) Hydrogen-bearing SDF library ligand: candidate coordinates align with FULL atom array
        // (C1, H1, N2, H2, O3 = 5 atoms / 15 floats) and skip H AFTER indexing so N2/O3 map to their
        // true coordinates (not shifted onto H1!). Also verify >12 candidates still validate index 12!
        let h_pdb = "\
ATOM      1  CA  ALA A   1       1.000   1.000   1.000  1.00 20.00           C\n\
HETATM    2  C1  LIG A 200       5.000   5.000   5.000  1.00 20.00           C\n\
END\n";
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "h_rec_ks72.pdb".to_string(),
            content: h_pdb.to_string(),
            format: Some(kite_proto::ReceptorFormat::Pdb),
            id: Some("HREC_KS72".to_string()),
        })
        .expect("register host receptor");
        // V2000 SDF with 5 atoms: C(5,5,5), H(5,3.9,5), N(6.4,5,5), H(7.4,5,5), O(5,6.4,5)
        let h_sdf = "\
h_lig_ks72
  KITE_TEST

  5  4  0  0  0  0  0  0  0  0999 V2000
    5.0000    5.0000    5.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    5.0000    3.9000    5.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
    6.4000    5.0000    5.0000 N   0  0  0  0  0  0  0  0  0  0  0  0
    7.4000    5.0000    5.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
    5.0000    6.4000    5.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  1  3  1  0  0  0  0
  3  4  1  0  0  0  0
  1  5  1  0  0  0  0
M  END
$$$$
";
        let up = core
            .register_ligands(kite_proto::UploadLigandsRequest {
                filename: "h_lig_ks72.sdf".to_string(),
                content: h_sdf.to_string(),
                format: None,
            })
            .expect("register H-bearing SDF ligand");
        let h_lig_id = up.added[0].ligand_id.clone();
        assert_eq!(up.added[0].total_atom_count, 5, "SDF preserves total_atom_count=5 (3 heavy + 2 H)");
        assert_eq!(up.added[0].heavy_atom_count, 3, "SDF separates 3 heavy atoms from explicit_h");
        let h_complex = core.load_complex("HREC_KS72").expect("load host receptor");
        let (all_h_atoms, heavy_h_atoms, _) =
            active_ligand_crystal_atoms(&core, &h_complex, Some(&h_lig_id), None, None)
                .expect("resolve H-bearing SDF ligand");
        assert_eq!(all_h_atoms.len(), 3, "canonical ParsedLigand.atoms stores 3 heavy atoms [C1, N2, O3]");
        assert_eq!(heavy_h_atoms.len(), 3, "3 heavy atoms scored in electron density");
        assert_eq!(
            all_h_atoms.iter().map(|a| a.elem.as_str()).collect::<Vec<_>>(),
            vec!["C", "N", "O"],
            "heavy-atom element order preserved after separating explicit H"
        );
        let h_heavy_coords: Vec<f32> = all_h_atoms
            .iter()
            .flat_map(|a| [a.x, a.y, a.z])
            .collect();
        assert_eq!(h_heavy_coords.len(), 9);
        // Unstripped 5-atom (15-float) vector including H1/H2 at indices 1 and 3:
        // OLD buggy code silently truncated 15 -> 9 and mapped H1 onto N2 and N2 onto O3!
        let mut h_all15_coords = Vec::with_capacity(15);
        for p in [
            [5.0_f64, 5.0, 5.0],
            [5.0, 3.9, 5.0],
            [6.4, 5.0, 5.0],
            [7.4, 5.0, 5.0],
            [5.0, 6.4, 5.0],
        ] {
            h_all15_coords.push((p[0] - h_complex.centroid[0]) as f32);
            h_all15_coords.push((p[1] - h_complex.centroid[1]) as f32);
            h_all15_coords.push((p[2] - h_complex.centroid[2]) as f32);
        }
        assert_eq!(h_all15_coords.len(), 15);
        let gauss_b64 = base64_encode_bytes(&make_synthetic_ccp4_map(
            [0.0, 0.0, 0.0],
            0.5,
            24,
            &[([5.0, 5.0, 5.0], 6.0), ([6.4, 5.0, 5.0], 7.0), ([5.0, 6.4, 5.0], 8.0)],
        ));
        let h_rep = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "HREC_KS72".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(gauss_b64.clone()),
                map_filename: Some("gauss.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: Some(h_lig_id.clone()),
                centered_ligand_coords: Some(h_heavy_coords.clone()),
                target_label: None,
                candidate_poses: vec![DensityCandidatePose {
                    pose_rank: 1,
                    label: "h_heavy_exact".to_string(),
                    score_kcal_mol: None,
                    centered_coords: h_heavy_coords.clone(),
                }],
                ligand_target_mode: None,
            },
        )
        .expect("canonical 9-float heavy candidate on H-bearing SDF ligand succeeds");
        assert!(
            (h_rep.pose_scores[0].rscc.expect("hp0") - h_rep.pose_scores[1].rscc.expect("hp1")).abs() < 1e-4
                && h_rep.pose_scores[1].rscc.expect("hp1") > 0.90,
            "KS-72 H-alignment: candidate RSCC {:?} must match primary {:?} (>0.90)",
            h_rep.pose_scores[1].rscc,
            h_rep.pose_scores[0].rscc
        );
        // Unstripped 15-float (all-atom with H) candidate on 3-heavy-atom SDF ligand MUST be rejected
        // (expected 9, got 15) — never silently truncated to [C1, H1, N2]!
        let err_unstripped_h = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "HREC_KS72".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(gauss_b64.clone()),
                map_filename: Some("gauss.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: Some(h_lig_id.clone()),
                centered_ligand_coords: Some(h_heavy_coords.clone()),
                target_label: None,
                candidate_poses: vec![DensityCandidatePose {
                    pose_rank: 1,
                    label: "unstripped_all15".to_string(),
                    score_kcal_mol: None,
                    centered_coords: h_all15_coords,
                }],
                ligand_target_mode: None,
            },
        )
        .expect_err("unstripped 15-float all-atom vector on 3-heavy-atom ligand must fail instead of truncating");
        assert!(err_unstripped_h.to_string().contains("9") && err_unstripped_h.to_string().contains("15"));

        // 7) Candidate cap boundary: 12 valid candidates -> 13 pose_scores (primary + 12);
        //    13 candidates where index 12 is invalid -> REJECTED (never silently dropped by cap!)
        let twelve_valid: Vec<DensityCandidatePose> = (1..=12)
            .map(|rank| DensityCandidatePose {
                pose_rank: rank,
                label: format!("cand_{rank}"),
                score_kcal_mol: None,
                centered_coords: h_heavy_coords.clone(),
            })
            .collect();
        let rep12 = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "HREC_KS72".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(gauss_b64.clone()),
                map_filename: Some("gauss.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: Some(h_lig_id.clone()),
                centered_ligand_coords: Some(h_heavy_coords.clone()),
                target_label: None,
                candidate_poses: twelve_valid.clone(),
                ligand_target_mode: None,
            },
        )
        .expect("12 valid candidates succeed");
        assert_eq!(rep12.pose_scores.len(), 13, "primary + 12 valid candidates");

        let mut thirteen_with_bad_last = twelve_valid;
        thirteen_with_bad_last.push(DensityCandidatePose {
            pose_rank: 13,
            label: "bad_13th".to_string(),
            score_kcal_mol: None,
            centered_coords: vec![0.0, 1.0, 2.0],
        });
        let err_13th = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "HREC_KS72".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(gauss_b64),
                map_filename: Some("gauss.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: Some(h_lig_id),
                centered_ligand_coords: Some(h_heavy_coords),
                target_label: None,
                candidate_poses: thirteen_with_bad_last,
                ligand_target_mode: None,
            },
        )
        .expect_err("malformed candidate at index 12 must still be rejected");
        assert_eq!(
            err_13th.to_structured_error().field.as_deref(),
            Some("candidate_poses[12].centered_coords")
        );
    }

    fn make_qa14_shifted_mrc_bytes(ncstart: i32, nrstart: i32, nsstart: i32, map_order: [i32; 3], scale: f32) -> Vec<u8> {
        let n = 36usize;
        let mut buf = vec![0u8; 1024];
        let wi = |b: &mut [u8], w: usize, v: i32| b[w * 4..w * 4 + 4].copy_from_slice(&v.to_le_bytes());
        let wf = |b: &mut [u8], w: usize, v: f32| b[w * 4..w * 4 + 4].copy_from_slice(&v.to_le_bytes());
        wi(&mut buf, 0, n as i32);
        wi(&mut buf, 1, n as i32);
        wi(&mut buf, 2, n as i32);
        wi(&mut buf, 3, 2);
        wi(&mut buf, 4, ncstart);
        wi(&mut buf, 5, nrstart);
        wi(&mut buf, 6, nsstart);
        wi(&mut buf, 7, n as i32);
        wi(&mut buf, 8, n as i32);
        wi(&mut buf, 9, n as i32);
        wf(&mut buf, 10, n as f32);
        wf(&mut buf, 11, n as f32);
        wf(&mut buf, 12, n as f32);
        wf(&mut buf, 13, 90.0);
        wf(&mut buf, 14, 90.0);
        wf(&mut buf, 15, 90.0);
        wi(&mut buf, 16, map_order[0]);
        wi(&mut buf, 17, map_order[1]);
        wi(&mut buf, 18, map_order[2]);
        wf(&mut buf, 19, -3.0 * scale.abs());
        wf(&mut buf, 20, 3.0 * scale.abs());
        wf(&mut buf, 21, 0.0);
        wi(&mut buf, 22, 1); // ISPG = 1 (periodic P1)
        buf[208..216].copy_from_slice(b"MAP DA\0\0");
        wf(&mut buf, 54, scale.abs());

        let starts = [ncstart, nrstart, nsstart];
        for s in 0..n {
            for r in 0..n {
                for c in 0..n {
                    let mut xyz = [0_i32; 3];
                    xyz[(map_order[0] - 1) as usize] = (c as i32 + starts[0]).rem_euclid(n as i32);
                    xyz[(map_order[1] - 1) as usize] = (r as i32 + starts[1]).rem_euclid(n as i32);
                    xyz[(map_order[2] - 1) as usize] = (s as i32 + starts[2]).rem_euclid(n as i32);
                    let val = scale
                        * (((xyz[0] as f64) - 15.0).cos()
                            + ((xyz[1] as f64) - 14.0).cos()
                            + ((xyz[2] as f64) - 18.0).cos()) as f32;
                    buf.extend_from_slice(&val.to_le_bytes());
                }
            }
        }
        buf
    }

    #[test]
    fn ks75_candidate_scores_are_invariant_to_primary_target_and_order_and_match_primary() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);
        let complex = core.load_complex("2HYY").expect("load 2HYY");
        let crystal_xyz: Vec<f32> = complex
            .ligand_atoms
            .iter()
            .flat_map(|a| [a.x, a.y, a.z])
            .collect();
        let shift_pose = |dx: f32, dy: f32, dz: f32| -> Vec<f32> {
            crystal_xyz
                .as_chunks::<3>()
                .0
                .iter()
                .flat_map(|c| [c[0] + dx, c[1] + dy, c[2] + dz])
                .collect()
        };
        let pose1 = shift_pose(0.4, -0.3, 0.2);
        let pose2 = shift_pose(-1.1, 0.8, -0.5);
        let pose3 = shift_pose(2.2, 1.5, -1.7);
        let cands_normal = vec![
            DensityCandidatePose { pose_rank: 1, label: "Pose #1".to_string(), score_kcal_mol: Some(-11.0), centered_coords: pose1.clone() },
            DensityCandidatePose { pose_rank: 2, label: "Pose #2".to_string(), score_kcal_mol: Some(-10.2), centered_coords: pose2.clone() },
            DensityCandidatePose { pose_rank: 3, label: "Pose #3".to_string(), score_kcal_mol: Some(-9.1), centered_coords: pose3.clone() },
        ];
        let mut cands_rev = cands_normal.clone();
        cands_rev.reverse();

        let b64 = base64_encode_bytes(&make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0));
        let primaries: Vec<(&str, Option<Vec<f32>>)> = vec![
            ("Crystal STI", None),
            ("Redocked Pose #1", Some(pose1.clone())),
            ("Redocked Pose #2", Some(pose2.clone())),
            ("Redocked Pose #3", Some(pose3.clone())),
        ];

        let mut baseline_by_rank: Option<BTreeMap<u32, DensityPoseScore>> = None;
        for (label, p_coords) in &primaries {
            for cands in [&cands_normal, &cands_rev] {
                let rep = load_and_validate_density(
                    &core,
                    &DensityLoadRequest {
                        complex_id: "2HYY".to_string(),
                        source_kind: "local_ccp4".to_string(),
                        pdb_id: None,
                        map_base64: Some(b64.clone()),
                        map_filename: Some("qa14.mrc".to_string()),
                        diff_map_base64: None,
                        diff_map_filename: None,
                        map_path: None,
                        diff_map_path: None,
                        sigma_2fofc: 1.0,
                        sigma_fofc: 3.0,
                        pocket_radius_angstrom: 5.5,
                        ligand_id: None,
                        centered_ligand_coords: p_coords.clone(),
                        target_label: Some((*label).to_string()),
                        candidate_poses: cands.clone(),
                        ligand_target_mode: None,
                    },
                )
                .expect("load ks75");
                let rec = recontour_cached_density(
                    &core,
                    &DensityContourRequest {
                        complex_id: "2HYY".to_string(),
                        map_key: rep.map_key.clone(),
                        sigma_2fofc: 1.3,
                        sigma_fofc: 3.0,
                        pocket_radius_angstrom: 5.5,
                        ligand_id: None,
                        centered_ligand_coords: p_coords.clone(),
                        target_label: Some((*label).to_string()),
                        candidate_poses: cands.clone(),
                        ligand_target_mode: None,
                    },
                )
                .expect("recontour ks75");

                for r in [&rep, &rec] {
                    let by_rank: BTreeMap<u32, DensityPoseScore> = r
                        .pose_scores
                        .iter()
                        .filter(|p| p.pose_rank > 0)
                        .map(|p| (p.pose_rank, p.clone()))
                        .collect();
                    assert_eq!(by_rank.len(), 3);
                    if let Some(ref base) = baseline_by_rank {
                        assert_eq!(
                            &by_rank, base,
                            "KS-75: candidate pose scores changed under primary={label}"
                        );
                    } else {
                        baseline_by_rank = Some(by_rank.clone());
                    }
                    // When primary matches candidate rank k, primary row (pose_rank=0) MUST equal candidate rank k!
                    if *label == "Redocked Pose #1" {
                        let p0 = &r.pose_scores[0];
                        let p1 = &by_rank[&1];
                        assert_eq!(p0.rscc, p1.rscc);
                        assert_eq!(p0.rsr, p1.rsr);
                        assert_eq!(p0.mean_sigma_2fofc, p1.mean_sigma_2fofc);
                        assert_eq!(p0.min_atom_sigma, p1.min_atom_sigma);
                        assert_eq!(p0.unsupported_atom_count, p1.unsupported_atom_count);
                        assert_eq!(p0.verdict, p1.verdict);
                    }
                }
            }
        }
        // Verify distinct poses actually produce distinct RSCCs (non-constant scoring).
        let base = baseline_by_rank.unwrap();
        assert_ne!(base[&1].rscc, base[&3].rscc, "distinct pose coordinates must yield distinct RSCC");
    }

    #[test]
    fn ks80_full_periodic_mrc_seam_and_axis_permutations_preserve_every_atom_while_cropped_stays_bounded() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);

        let base_bytes = make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0);
        let base_map = parse_ccp4_mrc_bytes(&base_bytes, "base.mrc").expect("parse base");

        // Seam points along X, Y, Z, corners, exact end (35.0), seam (35.346), wrap (36.0)
        let probe_pts = [
            [15.346, 12.271, 17.710], // C14 from Codex Tur 15 report!
            [35.0, 0.0, 0.0],
            [34.9999, 10.2, 5.5],
            [35.0001, 10.2, 5.5],
            [35.9999, 35.9999, 35.9999],
            [36.0, 36.0, 36.0],
            [-0.25, 35.5, 18.25],
        ];
        let base_vals: Vec<f32> = probe_pts
            .iter()
            .map(|p| base_map.sample_raw(p[0], p[1], p[2]).expect("base sample"))
            .collect();
        // Analytical trilinear check on C14 (15.346, 12.271, 17.710) == ~1.550683
        assert!((base_vals[0] - 1.550683).abs() < 1e-4, "C14 raw value got {}", base_vals[0]);

        let load_shifted = |nc: i32, nr: i32, ns: i32, order: [i32; 3]| -> DensityValidationReport {
            let p_bytes = make_qa14_shifted_mrc_bytes(nc, nr, ns, order, 1.0);
            let d_bytes = make_qa14_shifted_mrc_bytes(nc, nr, ns, order, -2.0);
            let p_map = parse_ccp4_mrc_bytes(&p_bytes, "shifted.mrc").expect("parse shifted");
            for (pt, &exp) in probe_pts.iter().zip(&base_vals) {
                let got = p_map.sample_raw(pt[0], pt[1], pt[2]).expect("periodic seam sample");
                assert!(
                    (got - exp).abs() < 1e-4,
                    "KS-80 seam mismatch at {pt:?} start=({nc},{nr},{ns}) order={order:?}: got {got}, expected {exp}"
                );
            }
            load_and_validate_density(
                &core,
                &DensityLoadRequest {
                    complex_id: "2HYY".to_string(),
                    source_kind: "local_ccp4".to_string(),
                    pdb_id: None,
                    map_base64: Some(base64_encode_bytes(&p_bytes)),
                    map_filename: Some(format!("shift_{nc}_{nr}_{ns}.mrc")),
                    diff_map_base64: Some(base64_encode_bytes(&d_bytes)),
                    diff_map_filename: Some(format!("diff_{nc}_{nr}_{ns}.mrc")),
                    map_path: None,
                    diff_map_path: None,
                    sigma_2fofc: 1.0,
                    sigma_fofc: 3.0,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![],
                    ligand_target_mode: None,
                },
            )
            .expect("load shifted")
        };

        let ref_rep = load_shifted(0, 0, 0, [1, 2, 3]);
        let ref_c14 = ref_rep.atom_supports.iter().find(|a| a.atom_name == "C14").expect("C14");
        assert_eq!(ref_c14.status, "strong");

        for (nc, nr, ns, order) in [
            (10, 0, 0, [1, 2, 3]),
            (16, 0, 0, [1, 2, 3]),
            (-20, 0, 0, [1, 2, 3]),
            (36, 0, 0, [1, 2, 3]),
            (0, 13, 18, [1, 2, 3]),
            (16, 13, 18, [2, 3, 1]),
            (16, -7, 18, [3, 1, 2]),
            (-5, 11, 29, [3, 2, 1]),
        ] {
            let rep = load_shifted(nc, nr, ns, order);
            assert_eq!(rep.ligand_rscc, ref_rep.ligand_rscc);
            assert_eq!(rep.ligand_rsr, ref_rep.ligand_rsr);
            assert_eq!(rep.mean_sigma_2fofc, ref_rep.mean_sigma_2fofc);
            assert_eq!(rep.unsupported_atom_count, ref_rep.unsupported_atom_count);
            assert_eq!(rep.verdict, ref_rep.verdict);
            assert_eq!(rep.atom_supports.len(), ref_rep.atom_supports.len());
            for (a, b) in rep.atom_supports.iter().zip(&ref_rep.atom_supports) {
                assert_eq!(a.atom_name, b.atom_name);
                assert_eq!(a.covered, b.covered);
                assert_eq!(a.status, b.status, "atom {} status drifted for start=({nc},{nr},{ns}) order={order:?}", a.atom_name);
                assert_eq!(a.sigma_2fofc, b.sigma_2fofc);
                assert_eq!(a.sigma_fofc, b.sigma_fofc);
            }
        }

        // Cropped partial periodic map (nx=20 < mx=36): x=20.5 MUST remain None (never artificially wrapped!)
        let mut cropped = vec![0u8; 1024];
        let wi = |b: &mut [u8], w: usize, v: i32| b[w * 4..w * 4 + 4].copy_from_slice(&v.to_le_bytes());
        let wf = |b: &mut [u8], w: usize, v: f32| b[w * 4..w * 4 + 4].copy_from_slice(&v.to_le_bytes());
        wi(&mut cropped, 0, 20);
        wi(&mut cropped, 1, 20);
        wi(&mut cropped, 2, 20);
        wi(&mut cropped, 3, 2);
        wi(&mut cropped, 7, 36);
        wi(&mut cropped, 8, 36);
        wi(&mut cropped, 9, 36);
        wf(&mut cropped, 10, 36.0);
        wf(&mut cropped, 11, 36.0);
        wf(&mut cropped, 12, 36.0);
        wf(&mut cropped, 13, 90.0);
        wf(&mut cropped, 14, 90.0);
        wf(&mut cropped, 15, 90.0);
        wi(&mut cropped, 16, 1);
        wi(&mut cropped, 17, 2);
        wi(&mut cropped, 18, 3);
        wi(&mut cropped, 22, 1);
        wf(&mut cropped, 54, 1.0);
        for z in 0..20 {
            for y in 0..20 {
                for x in 0..20 {
                    let v = if x == 5 && y == 5 && z == 5 { 0.0_f32 } else { (x + y + z) as f32 };
                    cropped.extend_from_slice(&v.to_le_bytes());
                }
            }
        }
        let cropped_map = parse_ccp4_mrc_bytes(&cropped, "cropped.mrc").expect("parse cropped");
        assert!(cropped_map.sample_raw(5.0, 5.0, 5.0).is_some(), "measured 0.0 inside cropped map must be Some");
        assert!(cropped_map.sample_raw(19.5, 5.0, 5.0).is_none(), "past cropped nx-1=19 must stay None");
        assert!(cropped_map.sample_raw(25.0, 5.0, 5.0).is_none(), "outside cropped map must stay None");
    }

    #[test]
    fn ks81_ks82_cache_pair_identity_eviction_and_atomic_rejected_loads() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);

        let primary_bytes = make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0);
        let diff1_bytes = make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 2.5);
        let diff2_bytes = make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], -3.0);
        let b64_p = base64_encode_bytes(&primary_bytes);
        let b64_d1 = base64_encode_bytes(&diff1_bytes);
        let b64_d2 = base64_encode_bytes(&diff2_bytes);

        let mk_req = |name: &str, pb: &str, db: Option<&str>, lig: Option<&str>, cands: Vec<DensityCandidatePose>| DensityLoadRequest {
            complex_id: "2HYY".to_string(),
            source_kind: "local_ccp4".to_string(),
            pdb_id: None,
            map_base64: Some(pb.to_string()),
            map_filename: Some(name.to_string()),
            diff_map_base64: db.map(str::to_string),
            diff_map_filename: db.map(|_| "diff.mrc".to_string()),
            map_path: None,
            diff_map_path: None,
            sigma_2fofc: 1.0,
            sigma_fofc: 2.5,
            pocket_radius_angstrom: 5.5,
            ligand_id: lig.map(str::to_string),
            centered_ligand_coords: None,
            target_label: None,
            candidate_poses: cands,
            ligand_target_mode: None,
        };

        // KS-81: A (primary+diff1) -> B (primary only) -> C (primary+diff2) all keep distinct immutable keys!
        let rep_a = load_and_validate_density(&core, &mk_req("paired_A.mrc", &b64_p, Some(&b64_d1), None, vec![])).expect("A");
        let rep_b = load_and_validate_density(&core, &mk_req("single_B.mrc", &b64_p, None, None, vec![])).expect("B");
        let rep_c = load_and_validate_density(&core, &mk_req("paired_C.mrc", &b64_p, Some(&b64_d2), None, vec![])).expect("C");

        assert_ne!(rep_a.map_key, rep_b.map_key);
        assert_ne!(rep_a.map_key, rep_c.map_key);
        assert_ne!(rep_b.map_key, rep_c.map_key);
        assert!(rep_a.has_diff_map && !rep_b.has_diff_map && rep_c.has_diff_map);

        // Recontouring A, B, C after all three loaded preserves exact source, diff presence, and diff signals!
        for orig in [&rep_a, &rep_b, &rep_c] {
            let rec = recontour_cached_density(
                &core,
                &DensityContourRequest {
                    complex_id: "2HYY".to_string(),
                    map_key: orig.map_key.clone(),
                    sigma_2fofc: 1.2,
                    sigma_fofc: 2.5,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![],
                    ligand_target_mode: None,
                },
            )
            .expect("recontour live key");
            assert_eq!(rec.map_source, orig.map_source);
            assert_eq!(rec.has_diff_map, orig.has_diff_map);
            assert_eq!(rec.diff_peaks.len(), orig.diff_peaks.len());
        }

        // Fill 4th slot with D, then verify KS-82: rejected 5th loads MUST NOT touch cache count, order, or A!
        let alt_bytes = make_qa14_shifted_mrc_bytes(1, 0, 0, [1, 2, 3], 1.5);
        let b64_alt = base64_encode_bytes(&alt_bytes);
        let rep_d = load_and_validate_density(&core, &mk_req("fourth_D.mrc", &b64_alt, None, None, vec![])).expect("D");
        let order_before = core.density_cache.read().unwrap().order.clone();
        assert_eq!(order_before.len(), 4);

        // Rejected 404 (Missing13) with fresh primary bytes AND same primary bytes
        let err_404 = load_and_validate_density(
            &core,
            &mk_req("invalid_C.mrc", &b64_p, None, Some("Missing13"), vec![]),
        )
        .expect_err("Missing13 must fail");
        assert_eq!(err_404.to_structured_error().code, kite_proto::KiteErrorCode::LigandNotFound);

        let fifth_bytes = make_qa14_shifted_mrc_bytes(2, 0, 0, [1, 2, 3], 1.7);
        let b64_fifth = base64_encode_bytes(&fifth_bytes);
        let err_400 = load_and_validate_density(
            &core,
            &mk_req(
                "invalid_D.mrc",
                &b64_fifth,
                None,
                None,
                vec![DensityCandidatePose {
                    pose_rank: 1,
                    label: "bad".to_string(),
                    score_kcal_mol: None,
                    centered_coords: vec![],
                }],
            ),
        )
        .expect_err("empty candidate coords must fail 400");
        assert_eq!(err_400.to_structured_error().code, kite_proto::KiteErrorCode::InvalidDockingConfig);

        // Corrupt header and corrupt diff map must also leave cache untouched
        assert!(load_and_validate_density(&core, &mk_req("bad_hdr.mrc", "AAAA", None, None, vec![])).is_err());
        assert!(load_and_validate_density(&core, &mk_req("bad_diff.mrc", &b64_fifth, Some("AAAA"), None, vec![])).is_err());

        // Exact cache entries and LRU order MUST be completely unchanged!
        let order_after = core.density_cache.read().unwrap().order.clone();
        assert_eq!(order_after, order_before, "KS-82: rejected loads must never mutate or evict cache");
        assert!(core.density_cache.read().unwrap().get(&rep_a.map_key).unwrap().diff.is_some());
        assert_eq!(core.density_cache.read().unwrap().get(&rep_d.map_key).unwrap().map_source, rep_d.map_source);

        // Valid 5th load evicts oldest (A), leaving B/C/D/E valid and A returning explicit cache-miss error!
        let rep_e = load_and_validate_density(&core, &mk_req("fifth_E.mrc", &b64_fifth, None, None, vec![])).expect("E");
        assert_eq!(core.density_cache.read().unwrap().order.len(), 4);
        assert!(recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: rep_a.map_key.clone(),
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .is_err());
        assert!(core.density_cache.read().unwrap().get(&rep_e.map_key).is_some());

        // local_path branch: same primary file with vs without diff file gets distinct keys
        let tmp_dir = std::env::temp_dir().join(format!("kite_ks81_path_{}", std::process::id()));
        let _ = fs::create_dir_all(&tmp_dir);
        let p_path = tmp_dir.join("p.mrc");
        let d_path = tmp_dir.join("d.mrc");
        fs::write(&p_path, &primary_bytes).unwrap();
        fs::write(&d_path, &diff1_bytes).unwrap();
        let lp_pair = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_path".to_string(),
                pdb_id: None,
                map_base64: None,
                map_filename: None,
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: Some(p_path.to_string_lossy().to_string()),
                diff_map_path: Some(d_path.to_string_lossy().to_string()),
                sigma_2fofc: 1.0,
                sigma_fofc: 2.5,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("local_path pair");
        let lp_single = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_path".to_string(),
                pdb_id: None,
                map_base64: None,
                map_filename: None,
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: Some(p_path.to_string_lossy().to_string()),
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 2.5,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("local_path single");
        assert_ne!(lp_pair.map_key, lp_single.map_key);
        assert!(lp_pair.has_diff_map && !lp_single.has_diff_map);
        let _ = fs::remove_dir_all(&tmp_dir);
    }

    #[test]
    fn ks83_ks84_ks86_unscorable_maps_apo_not_applicable_mixed_candidates_and_unified_rounding() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);

        // 1) KS-83: flat0, flat1, flat3 (zero variance) & farBox (ISPG=0, origin 72 Å) -> unscorable, NEVER Poor/0.00!
        for flat_val in [0.0_f32, 1.0, 3.0] {
            let mut flat = make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0);
            for w in [19usize, 20, 21] {
                flat[w * 4..w * 4 + 4].copy_from_slice(&flat_val.to_le_bytes());
            }
            flat[54 * 4..54 * 4 + 4].copy_from_slice(&0.0_f32.to_le_bytes());
            for chunk in flat[1024..].as_chunks_mut::<4>().0 {
                chunk.copy_from_slice(&flat_val.to_le_bytes());
            }
            let rep = load_and_validate_density(
                &core,
                &DensityLoadRequest {
                    complex_id: "2HYY".to_string(),
                    source_kind: "local_ccp4".to_string(),
                    pdb_id: None,
                    map_base64: Some(base64_encode_bytes(&flat)),
                    map_filename: Some(format!("flat{flat_val}.mrc")),
                    diff_map_base64: None,
                    diff_map_filename: None,
                    map_path: None,
                    diff_map_path: None,
                    sigma_2fofc: 1.0,
                    sigma_fofc: 3.0,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![],
                    ligand_target_mode: None,
                },
            )
            .expect("flat map loads cleanly");
            assert_eq!(rep.map_status, "loaded");
            assert_eq!(rep.scoring_status, "unscorable");
            assert_eq!(rep.scoring_reason.as_deref(), Some("zero_variance"));
            assert_eq!(rep.verdict, "unscorable");
            assert_eq!(rep.ligand_rscc, None);
            assert_eq!(rep.ligand_rsr, None);
            assert_eq!(rep.unsupported_atom_count, None);
            assert_eq!(rep.covered_atom_count, 37);
            assert!(rep.valid_sample_count > 0);
            assert!(rep.contour_2fofc.edge_coords.is_empty());
            let json = serde_json::to_string(&rep).unwrap();
            assert!(!json.contains("NaN") && !json.contains("Infinity"));
        }

        // Out-of-bounds ISPG=0 box (origin 72 Å)
        let mut far = make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0);
        far[22 * 4..22 * 4 + 4].copy_from_slice(&0_i32.to_le_bytes());
        for w in [49usize, 50, 51] {
            far[w * 4..w * 4 + 4].copy_from_slice(&72.0_f32.to_le_bytes());
        }
        let far_rep = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(base64_encode_bytes(&far)),
                map_filename: Some("farBox.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("farBox loads cleanly");
        assert_eq!(far_rep.scoring_status, "unscorable");
        assert_eq!(far_rep.scoring_reason.as_deref(), Some("out_of_bounds"));
        assert_eq!(far_rep.verdict, "unscorable");
        assert_eq!(far_rep.ligand_rscc, None);
        assert_eq!(far_rep.covered_atom_count, 0);
        assert_eq!(far_rep.valid_sample_count, 0);
        assert!(far_rep.atom_supports.iter().all(|a| !a.covered && a.status == "out_of_bounds" && a.sigma_2fofc.is_none()));

        // Mixed candidate list on nearBox (ISPG=0, origin 0.01 Å): Pose 1 inside -> scored; Pose 2 shifted +120 Å -> unscorable!
        let mut near = make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0);
        near[22 * 4..22 * 4 + 4].copy_from_slice(&0_i32.to_le_bytes());
        for w in [49usize, 50, 51] {
            near[w * 4..w * 4 + 4].copy_from_slice(&0.01_f32.to_le_bytes());
        }
        let complex = core.load_complex("2HYY").unwrap();
        let in_coords: Vec<f32> = complex.ligand_atoms.iter().flat_map(|a| [a.x, a.y, a.z]).collect();
        let far_coords: Vec<f32> = complex.ligand_atoms.iter().flat_map(|a| [a.x + 120.0, a.y + 120.0, a.z + 120.0]).collect();
        let mixed_rep = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(base64_encode_bytes(&near)),
                map_filename: Some("nearBox.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![
                    DensityCandidatePose { pose_rank: 1, label: "Inside".to_string(), score_kcal_mol: None, centered_coords: in_coords },
                    DensityCandidatePose { pose_rank: 2, label: "Outside".to_string(), score_kcal_mol: None, centered_coords: far_coords },
                ],
                ligand_target_mode: None,
            },
        )
        .expect("mixed candidates");
        assert_eq!(mixed_rep.scoring_status, "scored");
        assert_eq!(mixed_rep.pose_scores[1].scoring_status, "scored");
        assert!(mixed_rep.pose_scores[1].rscc.is_some());
        assert_eq!(mixed_rep.pose_scores[2].scoring_status, "unscorable");
        assert_eq!(mixed_rep.pose_scores[2].scoring_reason.as_deref(), Some("out_of_bounds"));
        assert_eq!(mixed_rep.pose_scores[2].rscc, None);
        assert_eq!(mixed_rep.pose_scores[2].verdict, "unscorable");

        // 2) KS-84: Apo receptor (omitted coords) -> not_applicable (NEVER Good/0.00/1.00!); explicit [] still rejected (KS-78)!
        let apo_pdb = "ATOM      1  CA  ALA A   1      15.000  14.000  18.000  1.00 20.00           C\nEND\n";
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "apo_ks84.pdb".to_string(),
            content: apo_pdb.to_string(),
            format: Some(kite_proto::ReceptorFormat::Pdb),
            id: Some("APO_KS84".to_string()),
        })
        .unwrap();
        let qa_b64 = base64_encode_bytes(&make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0));
        let apo_rep = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "APO_KS84".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(qa_b64.clone()),
                map_filename: Some("qa14.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("apo loads");
        assert_eq!(apo_rep.map_status, "loaded");
        assert_eq!(apo_rep.scoring_status, "not_applicable");
        assert_eq!(apo_rep.scoring_reason.as_deref(), Some("no_active_ligand"));
        assert_eq!(apo_rep.verdict, "not_applicable");
        assert_eq!(apo_rep.ligand_rscc, None);
        assert_eq!(apo_rep.ligand_rsr, None);
        assert_eq!(apo_rep.unsupported_atom_count, None);
        assert!(apo_rep.pose_scores.is_empty());
        assert!(!apo_rep.contour_2fofc.edge_coords.is_empty(), "apo 2Fo-Fc pocket contours remain visible");

        let apo_empty_err = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "APO_KS84".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(qa_b64),
                map_filename: Some("qa14.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: Some(vec![]),
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect_err("KS-78 preserved: explicit empty coords on apo still rejected");
        assert_eq!(apo_empty_err.to_structured_error().code, kite_proto::KiteErrorCode::InvalidLigandCoords);

        // 3) KS-86: Unified half-away-from-zero rounding across positive, negative, zero, and boundary values
        assert_eq!(format_density_2dp(0.155), "0.16");
        assert_eq!(format_density_2dp(-0.155), "-0.16");
        assert_eq!(format_density_2dp(0.154), "0.15");
        assert_eq!(format_density_2dp(0.156), "0.16");
        assert_eq!(format_density_2dp(-0.154), "-0.15");
        assert_eq!(format_density_2dp(-0.156), "-0.16");
        assert_eq!(format_density_2dp(0.145), "0.15");
        assert_eq!(format_density_2dp(0.0), "0.00");
        assert_eq!(format_density_2dp(-0.004), "0.00");
        assert_eq!(format_density_2dp(f32::NAN), "N/A");
        assert_eq!(format_density_2dp(f32::INFINITY), "N/A");
        let (_, summary_155) = classify_density_verdict(0.155, 0.25, 0.75);
        assert!(summary_155.contains("RSCC 0.16"), "summary got: {summary_155}");
    }

    #[test]
    fn ks87_lru_touch_preserves_recently_recontoured_and_evicts_lru_without_mutating_on_failure() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);

        let mk_map = |shift: i32, scale: f32, name: &str| {
            let bytes = make_qa14_shifted_mrc_bytes(shift, 0, 0, [1, 2, 3], scale);
            DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(base64_encode_bytes(&bytes)),
                map_filename: Some(name.to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            }
        };

        // Load A, B, C, D (capacity = 4)
        let rep_a = load_and_validate_density(&core, &mk_map(0, 1.0, "A.mrc")).expect("load A");
        let rep_b = load_and_validate_density(&core, &mk_map(1, 1.1, "B.mrc")).expect("load B");
        let rep_c = load_and_validate_density(&core, &mk_map(2, 1.2, "C.mrc")).expect("load C");
        let rep_d = load_and_validate_density(&core, &mk_map(3, 1.3, "D.mrc")).expect("load D");
        assert_eq!(core.density_cache.read().unwrap().order.len(), 4);

        // Failed recontour on A (invalid candidate coords) MUST NOT mutate LRU order!
        let order_before_fail = core.density_cache.read().unwrap().order.clone();
        let bad_rc = recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: rep_a.map_key.clone(),
                sigma_2fofc: 1.2,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![DensityCandidatePose {
                    pose_rank: 1,
                    label: "bad".to_string(),
                    score_kcal_mol: None,
                    centered_coords: vec![1.0, 2.0, 3.0],
                }],
                ligand_target_mode: None,
            },
        );
        assert!(bad_rc.is_err(), "failed recontour must error");
        assert_eq!(
            core.density_cache.read().unwrap().order,
            order_before_fail,
            "KS-87: failed recontour must not refresh LRU order"
        );

        // Successful recontour of A at 1.2 sigma refreshes A to MRU; B is now oldest!
        let rc_a = recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: rep_a.map_key.clone(),
                sigma_2fofc: 1.2,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("recontour A at 1.2 sigma");
        assert!((rc_a.sigma_2fofc - 1.2).abs() < 1e-4);

        // Load E -> MUST evict B (LRU), keeping C, D, A, E (still bounded at 4)
        let rep_e = load_and_validate_density(&core, &mk_map(4, 1.4, "E.mrc")).expect("load E");
        let order_after_e = core.density_cache.read().unwrap().order.clone();
        assert_eq!(order_after_e.len(), 4);
        assert_eq!(
            order_after_e,
            vec![
                rep_c.map_key.clone(),
                rep_d.map_key.clone(),
                rep_a.map_key.clone(),
                rep_e.map_key.clone()
            ],
            "KS-87: B must be evicted and A must remain cached after recontouring A"
        );

        // A can still be recontoured at 1.9 sigma; B returns explicit DENSITY_MAP_NOT_FOUND
        let rc_a_19 = recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: rep_a.map_key.clone(),
                sigma_2fofc: 1.9,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("A must still recontour at 1.9 sigma after E evicted B");
        assert!((rc_a_19.sigma_2fofc - 1.9).abs() < 1e-4);

        let err_b = recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: rep_b.map_key.clone(),
                sigma_2fofc: 1.5,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect_err("B was evicted as LRU");
        let se_b = err_b.to_structured_error();
        assert_eq!(se_b.code.as_str(), "DENSITY_MAP_NOT_FOUND");
        assert_eq!(se_b.field.as_deref(), Some("map_key"));

        // Reverse-order check: touch C, then load F -> D must be evicted, C survives
        recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: rep_c.map_key.clone(),
                sigma_2fofc: 1.4,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("recontour C");
        let _rep_f = load_and_validate_density(&core, &mk_map(5, 1.5, "F.mrc")).expect("load F");
        assert!(core.density_cache.read().unwrap().get(&rep_d.map_key).is_none(), "D must be evicted");
        assert!(core.density_cache.read().unwrap().get(&rep_c.map_key).is_some(), "C must survive");
        assert!(core.density_cache.read().unwrap().get(&rep_a.map_key).is_some(), "A must survive");
    }

    #[test]
    fn ks88_rejects_zero_and_duplicate_candidate_pose_ranks_across_full_array_before_truncation() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);
        let complex = core.load_complex("2HYY").expect("load 2HYY");
        let base_xyz: Vec<f32> = complex
            .ligand_atoms
            .iter()
            .flat_map(|a| [a.x, a.y, a.z])
            .collect();
        let shift_xyz = |dx: f32| -> Vec<f32> {
            base_xyz
                .as_chunks::<3>()
                .0
                .iter()
                .flat_map(|c| [c[0] + dx, c[1], c[2]])
                .collect()
        };
        let b64 = base64_encode_bytes(&make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0));
        let mk_load = |cands: Vec<DensityCandidatePose>| DensityLoadRequest {
            complex_id: "2HYY".to_string(),
            source_kind: "local_ccp4".to_string(),
            pdb_id: None,
            map_base64: Some(b64.clone()),
            map_filename: Some("ks88.mrc".to_string()),
            diff_map_base64: None,
            diff_map_filename: None,
            map_path: None,
            diff_map_path: None,
            sigma_2fofc: 1.0,
            sigma_fofc: 3.0,
            pocket_radius_angstrom: 5.5,
            ligand_id: None,
            centered_ligand_coords: None,
            target_label: None,
            candidate_poses: cands,
            ligand_target_mode: None,
        };

        // 1) Load with [0] -> rejected with field candidate_poses[0].pose_rank and NO cache write
        let err0 = load_and_validate_density(
            &core,
            &mk_load(vec![DensityCandidatePose {
                pose_rank: 0,
                label: "reserved_zero".to_string(),
                score_kcal_mol: Some(-9.0),
                centered_coords: shift_xyz(0.5),
            }]),
        )
        .expect_err("pose_rank=0 must be rejected");
        let se0 = err0.to_structured_error();
        assert_eq!(se0.code.as_str(), "INVALID_DENSITY_INPUT");
        assert_eq!(se0.field.as_deref(), Some("candidate_poses[0].pose_rank"));
        assert_eq!(core.density_cache.read().unwrap().order.len(), 0, "invalid load must not write cache");

        // 2) Duplicate [1, 1] -> rejected at index 1
        let err_dup = load_and_validate_density(
            &core,
            &mk_load(vec![
                DensityCandidatePose { pose_rank: 1, label: "A".to_string(), score_kcal_mol: None, centered_coords: shift_xyz(0.5) },
                DensityCandidatePose { pose_rank: 1, label: "B".to_string(), score_kcal_mol: None, centered_coords: shift_xyz(1.0) },
            ]),
        )
        .expect_err("duplicate pose_rank [1,1] must be rejected");
        let se_dup = err_dup.to_structured_error();
        assert_eq!(se_dup.code.as_str(), "INVALID_DENSITY_INPUT");
        assert_eq!(se_dup.field.as_deref(), Some("candidate_poses[1].pose_rank"));

        // 3) Duplicate at 13th element (index 12, past the 12-item output cap) -> rejected at index 12
        let mut thirteen: Vec<DensityCandidatePose> = (1..=12)
            .map(|r| DensityCandidatePose {
                pose_rank: r,
                label: format!("Pose #{r}"),
                score_kcal_mol: None,
                centered_coords: shift_xyz(0.1 * r as f32),
            })
            .collect();
        thirteen.push(DensityCandidatePose {
            pose_rank: 3,
            label: "Dup13".to_string(),
            score_kcal_mol: None,
            centered_coords: shift_xyz(2.0),
        });
        let err13 = load_and_validate_density(&core, &mk_load(thirteen))
            .expect_err("duplicate rank at 13th element (index 12) must be rejected before cap");
        let se13 = err13.to_structured_error();
        assert_eq!(se13.code.as_str(), "INVALID_DENSITY_INPUT");
        assert_eq!(se13.field.as_deref(), Some("candidate_poses[12].pose_rank"));

        // 4) Valid [1, 2] and reversed [2, 1] succeed and preserve exact identity + scores
        let rep_12 = load_and_validate_density(
            &core,
            &mk_load(vec![
                DensityCandidatePose { pose_rank: 1, label: "P1".to_string(), score_kcal_mol: Some(-10.0), centered_coords: shift_xyz(0.4) },
                DensityCandidatePose { pose_rank: 2, label: "P2".to_string(), score_kcal_mol: Some(-8.5), centered_coords: shift_xyz(2.0) },
            ]),
        )
        .expect("valid [1,2]");
        let rep_21 = load_and_validate_density(
            &core,
            &mk_load(vec![
                DensityCandidatePose { pose_rank: 2, label: "P2".to_string(), score_kcal_mol: Some(-8.5), centered_coords: shift_xyz(2.0) },
                DensityCandidatePose { pose_rank: 1, label: "P1".to_string(), score_kcal_mol: Some(-10.0), centered_coords: shift_xyz(0.4) },
            ]),
        )
        .expect("valid [2,1]");
        assert_eq!(rep_12.pose_scores.len(), 3);
        assert_eq!(rep_21.pose_scores.len(), 3);
        let p1_a = rep_12.pose_scores.iter().find(|p| p.pose_rank == 1).unwrap();
        let p1_b = rep_21.pose_scores.iter().find(|p| p.pose_rank == 1).unwrap();
        let p2_a = rep_12.pose_scores.iter().find(|p| p.pose_rank == 2).unwrap();
        let p2_b = rep_21.pose_scores.iter().find(|p| p.pose_rank == 2).unwrap();
        assert_eq!(p1_a.rscc, p1_b.rscc);
        assert_eq!(p2_a.rscc, p2_b.rscc);

        // 5) Recontour also rejects [0], [1, 1], and 13th duplicate
        let rc_err0 = recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: rep_12.map_key.clone(),
                sigma_2fofc: 1.2,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![DensityCandidatePose {
                    pose_rank: 0,
                    label: "zero".to_string(),
                    score_kcal_mol: None,
                    centered_coords: shift_xyz(0.4),
                }],
                ligand_target_mode: None,
            },
        )
        .expect_err("recontour pose_rank=0 must fail");
        assert_eq!(rc_err0.to_structured_error().field.as_deref(), Some("candidate_poses[0].pose_rank"));
    }

    #[test]
    fn ks89_density_errors_use_density_codes_and_exact_fields_without_md_or_geometry_leak() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);
        let valid_bytes = make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0);
        let valid_b64 = base64_encode_bytes(&valid_bytes);
        let truncated_b64 = base64_encode_bytes(&valid_bytes[..1100]);

        let valid_rep = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(valid_b64.clone()),
                map_filename: Some("valid.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("valid load");

        let cases: Vec<(&str, DensityLoadRequest, &str)> = vec![
            (
                "missing_map_base64",
                DensityLoadRequest {
                    complex_id: "2HYY".to_string(),
                    source_kind: "local_ccp4".to_string(),
                    pdb_id: None,
                    map_base64: None,
                    map_filename: None,
                    diff_map_base64: None,
                    diff_map_filename: None,
                    map_path: None,
                    diff_map_path: None,
                    sigma_2fofc: 1.0,
                    sigma_fofc: 3.0,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![],
                    ligand_target_mode: None,
                },
                "map_base64",
            ),
            (
                "bad_base64_primary",
                DensityLoadRequest {
                    complex_id: "2HYY".to_string(),
                    source_kind: "local_ccp4".to_string(),
                    pdb_id: None,
                    map_base64: Some("%%%not-b64%%%".to_string()),
                    map_filename: Some("bad.mrc".to_string()),
                    diff_map_base64: None,
                    diff_map_filename: None,
                    map_path: None,
                    diff_map_path: None,
                    sigma_2fofc: 1.0,
                    sigma_fofc: 3.0,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![],
                    ligand_target_mode: None,
                },
                "map_base64",
            ),
            (
                "bad_base64_diff",
                DensityLoadRequest {
                    complex_id: "2HYY".to_string(),
                    source_kind: "local_ccp4".to_string(),
                    pdb_id: None,
                    map_base64: Some(valid_b64.clone()),
                    map_filename: Some("ok.mrc".to_string()),
                    diff_map_base64: Some("%%%not-b64%%%".to_string()),
                    diff_map_filename: Some("bad_diff.mrc".to_string()),
                    map_path: None,
                    diff_map_path: None,
                    sigma_2fofc: 1.0,
                    sigma_fofc: 3.0,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![],
                    ligand_target_mode: None,
                },
                "diff_map_base64",
            ),
            (
                "empty_mrc",
                DensityLoadRequest {
                    complex_id: "2HYY".to_string(),
                    source_kind: "local_ccp4".to_string(),
                    pdb_id: None,
                    map_base64: Some(String::new()),
                    map_filename: Some("empty.mrc".to_string()),
                    diff_map_base64: None,
                    diff_map_filename: None,
                    map_path: None,
                    diff_map_path: None,
                    sigma_2fofc: 1.0,
                    sigma_fofc: 3.0,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![],
                    ligand_target_mode: None,
                },
                "map_base64",
            ),
            (
                "truncated_mrc",
                DensityLoadRequest {
                    complex_id: "2HYY".to_string(),
                    source_kind: "local_ccp4".to_string(),
                    pdb_id: None,
                    map_base64: Some(truncated_b64),
                    map_filename: Some("trunc.mrc".to_string()),
                    diff_map_base64: None,
                    diff_map_filename: None,
                    map_path: None,
                    diff_map_path: None,
                    sigma_2fofc: 1.0,
                    sigma_fofc: 3.0,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![],
                    ligand_target_mode: None,
                },
                "map_base64",
            ),
            (
                "corrupt_diff_mrc",
                DensityLoadRequest {
                    complex_id: "2HYY".to_string(),
                    source_kind: "local_ccp4".to_string(),
                    pdb_id: None,
                    map_base64: Some(valid_b64),
                    map_filename: Some("ok.mrc".to_string()),
                    diff_map_base64: Some(base64_encode_bytes(b"corrupt_diff_bytes")),
                    diff_map_filename: Some("bad_diff.mrc".to_string()),
                    map_path: None,
                    diff_map_path: None,
                    sigma_2fofc: 1.0,
                    sigma_fofc: 3.0,
                    pocket_radius_angstrom: 5.5,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    target_label: None,
                    candidate_poses: vec![],
                    ligand_target_mode: None,
                },
                "diff_map_base64",
            ),
        ];

        for (name, req, expected_field) in cases {
            let err = load_and_validate_density(&core, &req)
                .expect_err(&format!("KS-89 case {name} must fail"));
            let se = err.to_structured_error();
            assert_eq!(
                se.code.as_str(),
                "INVALID_DENSITY_INPUT",
                "KS-89 case {name} wrong code: {se:?}"
            );
            assert_eq!(
                se.field.as_deref(),
                Some(expected_field),
                "KS-89 case {name} wrong field: {se:?}"
            );
            let msg_lc = se.message.to_ascii_lowercase();
            assert!(
                !msg_lc.contains("trajectory") && !msg_lc.contains("measurement"),
                "KS-89 case {name} leaked MD/geometry wording: {}",
                se.message
            );
        }

        // Missing map_key -> DENSITY_MAP_NOT_FOUND with field map_key
        let miss_err = recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: "local:sha256:missing_key".to_string(),
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect_err("missing map_key must fail");
        let se_miss = miss_err.to_structured_error();
        assert_eq!(se_miss.code.as_str(), "DENSITY_MAP_NOT_FOUND");
        assert_eq!(se_miss.field.as_deref(), Some("map_key"));

        // Existing valid cached key remains intact after all errors
        let recover = recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: valid_rep.map_key,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("cached key recovers cleanly");
        assert_eq!(recover.ligand_rscc, valid_rep.ligand_rscc);
    }

    #[test]
    fn ks92_explicit_ligand_target_mode_none_blocks_hidden_crystal_fallback_across_all_analyses() {
        use kite_proto::{
            AlanineScanRequest, HydroSiteRequest, LigandTargetMode, MedChemAnalyzeRequest,
            MolecularSurfaceRequest, PharmacophoreExtractRequest, PocketDiscoveryRequest,
            PoseStrainRequest, ProtonationSensitivityRequest, RGroupMutateRequest, SurfaceScope,
        };

        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);
        let complex = core.load_complex("2HYY").expect("load 2HYY");
        assert_eq!(complex.ligand_atoms.len(), 37, "2HYY has 37 crystal STI atoms");

        let map_b64 = base64_encode_bytes(&make_qa14_shifted_mrc_bytes(0, 0, 0, [1, 2, 3], 1.0));

        // 1. Legacy omitted mode & explicit Crystal mode MUST still score Crystal STI identically.
        let legacy_rep = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(map_b64.clone()),
                map_filename: Some("ks92_legacy.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![],
                ligand_target_mode: None,
            },
        )
        .expect("legacy crystal density load");
        assert_eq!(legacy_rep.scoring_status, "scored");
        assert_eq!(legacy_rep.total_heavy_atoms, 37);
        assert_eq!(legacy_rep.atom_supports.len(), 37);
        assert!(legacy_rep.ligand_rscc.is_some());
        assert_eq!(legacy_rep.ligand_target_mode, Some(LigandTargetMode::Crystal));

        let explicit_crystal = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(map_b64.clone()),
                map_filename: Some("ks92_crystal.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: Some("Crystal STI".to_string()),
                candidate_poses: vec![],
                ligand_target_mode: Some(LigandTargetMode::Crystal),
            },
        )
        .expect("explicit crystal density load");
        assert_eq!(explicit_crystal.ligand_rscc, legacy_rep.ligand_rscc);
        assert_eq!(explicit_crystal.ligand_rsr, legacy_rep.ligand_rsr);
        assert_eq!(explicit_crystal.valid_sample_count, legacy_rep.valid_sample_count);

        // 2. Explicit LigandTargetMode::None MUST NOT score Crystal STI (even if target_label claims "Crystal STI")!
        let no_pose_rep = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: "2HYY".to_string(),
                source_kind: "local_ccp4".to_string(),
                pdb_id: None,
                map_base64: Some(map_b64),
                map_filename: Some("ks92_nopose.mrc".to_string()),
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: None,
                diff_map_path: None,
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: Some("Crystal STI".to_string()),
                candidate_poses: vec![],
                ligand_target_mode: Some(LigandTargetMode::None),
            },
        )
        .expect("map-only density load under LigandTargetMode::None");
        assert_eq!(no_pose_rep.scoring_status, "not_applicable");
        assert_eq!(no_pose_rep.scoring_reason.as_deref(), Some("no_active_ligand_target"));
        assert_eq!(no_pose_rep.verdict, "not_applicable");
        assert_eq!(no_pose_rep.ligand_rscc, None);
        assert_eq!(no_pose_rep.ligand_rsr, None);
        assert_eq!(no_pose_rep.total_heavy_atoms, 0);
        assert_eq!(no_pose_rep.covered_atom_count, 0);
        assert_eq!(no_pose_rep.valid_sample_count, 0);
        assert!(no_pose_rep.atom_supports.is_empty());
        assert!(no_pose_rep.pose_scores.is_empty());
        assert_eq!(no_pose_rep.ligand_target_mode, Some(LigandTargetMode::None));

        // 3. Recontouring a previously crystal-cached map_key with LigandTargetMode::None MUST ALSO be not_applicable!
        let rc_no_pose = recontour_cached_density(
            &core,
            &DensityContourRequest {
                complex_id: "2HYY".to_string(),
                map_key: legacy_rep.map_key.clone(),
                sigma_2fofc: 1.9,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: Some("No Pose (7ZYS · Failed)".to_string()),
                candidate_poses: vec![],
                ligand_target_mode: Some(LigandTargetMode::None),
            },
        )
        .expect("recontour map-only under LigandTargetMode::None");
        assert_eq!(rc_no_pose.scoring_status, "not_applicable");
        assert_eq!(rc_no_pose.ligand_rscc, None);
        assert_eq!(rc_no_pose.total_heavy_atoms, 0);
        assert!(rc_no_pose.atom_supports.is_empty());

        // 4. All pose/ligand-requiring engines MUST reject LigandTargetMode::None on 2HYY (never score Crystal STI)!
        assert!(matches!(
            core.analyze_pose_strain(&PoseStrainRequest {
                complex_id: "2HYY".to_string(),
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::None),
                candidate_poses: vec![],
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.analyze_protonation_sensitivity(&ProtonationSensitivityRequest {
                complex_id: "2HYY".to_string(),
                assay_ph: 7.4,
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::None),
                include_pocket_his: true,
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.mutate_residue(&kite_proto::PointMutationRequest {
                complex_id: "2HYY".to_string(),
                mutation: kite_proto::PointMutationSpec {
                    chain: "A".to_string(),
                    res_seq: 315,
                    ins_code: String::new(),
                    target_res_name: "ILE".to_string(),
                },
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::None),
                register_mutant_complex: false,
                include_pdb: false,
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.run_alanine_scan(&AlanineScanRequest {
                complex_id: "2HYY".to_string(),
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::None),
                pocket_radius_angstrom: 5.0,
                target_res_name: "ALA".to_string(),
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.analyze_hydrosite(&HydroSiteRequest {
                complex_id: "2HYY".to_string(),
                md_session_id: None,
                pocket_radius_angstrom: 6.5,
                grid_spacing_angstrom: 0.75,
                max_frames: 60,
                temperature_k: 300.0,
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::None),
                center_angstrom: None,
                include_rgroup_suggestions: true,
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.analyze_medchem(&MedChemAnalyzeRequest {
                complex_id: "2HYY".to_string(),
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::None),
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.mutate_ligand_rgroup(&RGroupMutateRequest {
                complex_id: "2HYY".to_string(),
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::None),
                anchor_atom_index: 0,
                substituent_id: "F".to_string(),
                register_in_library: false,
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.extract_pharmacophore(&PharmacophoreExtractRequest {
                complex_id: Some("2HYY".to_string()),
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::None),
                md_session_id: None,
                min_occupancy_pct: None,
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.analyze_ligand_interactions_with_mode("2HYY", None, None, Some(LigandTargetMode::None)),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.generate_interaction_diagram_2d_with_mode("2HYY", None, None, Some(LigandTargetMode::None)),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            crate::surface::compute_molecular_surface_for_core(
                &core,
                &MolecularSurfaceRequest {
                    complex_id: "2HYY".to_string(),
                    scope: SurfaceScope::Ligand,
                    ligand_target_mode: Some(LigandTargetMode::None),
                    ..Default::default()
                },
                1,
            ),
            Err(CoreError::NoLigandAtoms(_))
        ));

        // 5. Receptor-only capabilities remain OPEN under LigandTargetMode::None without touching Crystal STI!
        let seq_none = core
            .get_complex_sequence_with_mode("2HYY", None, None, Some(LigandTargetMode::None))
            .expect("sequence remains open under LigandTargetMode::None");
        assert_eq!(seq_none.pocket_residue_count, 0, "zero crystal pocket residues under None");
        let pockets_none = core
            .discover_pockets(&PocketDiscoveryRequest {
                complex_id: "2HYY".to_string(),
                ligand_target_mode: Some(LigandTargetMode::None),
                ..Default::default()
            })
            .expect("blind receptor pockets stay open under LigandTargetMode::None");
        assert!(!pockets_none.pockets.is_empty());

        // 6. Explicit Pose / Library without required payload MUST reject (never fall back to Crystal)!
        assert!(matches!(
            core.analyze_pose_strain(&PoseStrainRequest {
                complex_id: "2HYY".to_string(),
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::Pose),
                candidate_poses: vec![],
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
        assert!(matches!(
            core.analyze_pose_strain(&PoseStrainRequest {
                complex_id: "2HYY".to_string(),
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: Some(LigandTargetMode::Library),
                candidate_poses: vec![],
            }),
            Err(CoreError::NoLigandAtoms(_))
        ));
    }
}
