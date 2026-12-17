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
use std::time::Instant;

use kite_proto::{
    DensityAtomSupport, DensityCandidatePose, DensityContourMesh, DensityContourRequest,
    DensityDifferencePeak, DensityLoadRequest, DensityPoseScore, DensityValidationReport,
};

use crate::analysis::resolve_active_ligand;
use crate::online_hub::https_get_bytes_allowlisted;
use crate::{decode_base64_standard, CoreError, ParsedAtom, ParsedComplex, StudioCore};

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

    let mean = if dmean_hdr.is_finite() && rms_hdr.is_finite() && rms_hdr > 1e-6 {
        dmean_hdr
    } else {
        calc_mean
    };
    let rms = if rms_hdr.is_finite() && rms_hdr > 1e-6 {
        rms_hdr
    } else if calc_rms > 1e-6 {
        calc_rms
    } else {
        1.0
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

    /// Maps crystallographic grid index `g` onto stored array axis `[0, n_stored)` with periodic
    /// unit-cell wrap fallback when the coordinate lies in a symmetry-equivalent cell copy.
    #[inline]
    fn map_axis_coord(g_cryst: f64, start: i32, n_stored: usize, m_cell: i32, allow_wrap: bool) -> Option<f64> {
        let local = g_cryst - f64::from(start);
        let hi = (n_stored.saturating_sub(1)) as f64;
        if local >= 0.0 && local <= hi {
            return Some(local);
        }
        if allow_wrap && m_cell > 0 {
            let m = f64::from(m_cell);
            // Wrap modulo unit-cell period relative to `start`.
            let wrapped = local.rem_euclid(m);
            if wrapped >= 0.0 && wrapped <= hi {
                return Some(wrapped);
            }
            let wrapped_hi = wrapped - m;
            if wrapped_hi >= 0.0 && wrapped_hi <= hi {
                return Some(wrapped_hi);
            }
        }
        None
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

        let c_f = Self::map_axis_coord(g_xyz[self.mapc - 1], self.ncstart, self.nx, m_xyz[self.mapc - 1], allow_wrap)?;
        let r_f = Self::map_axis_coord(g_xyz[self.mapr - 1], self.nrstart, self.ny, m_xyz[self.mapr - 1], allow_wrap)?;
        let s_f = Self::map_axis_coord(g_xyz[self.maps - 1], self.nsstart, self.nz, m_xyz[self.maps - 1], allow_wrap)?;

        let c0 = (c_f.floor() as usize).min(self.nx - 1);
        let r0 = (r_f.floor() as usize).min(self.ny - 1);
        let s0 = (s_f.floor() as usize).min(self.nz - 1);
        let c1 = if allow_wrap && self.nx == m_xyz[self.mapc - 1].max(0) as usize {
            (c0 + 1) % self.nx
        } else {
            (c0 + 1).min(self.nx - 1)
        };
        let r1 = if allow_wrap && self.ny == m_xyz[self.mapr - 1].max(0) as usize {
            (r0 + 1) % self.ny
        } else {
            (r0 + 1).min(self.ny - 1)
        };
        let s1 = if allow_wrap && self.nz == m_xyz[self.maps - 1].max(0) as usize {
            (s0 + 1) % self.nz
        } else {
            (s0 + 1).min(self.nz - 1)
        };

        let fc = (c_f - c0 as f64) as f32;
        let fr = (r_f - r0 as f64) as f32;
        let fs = (s_f - s0 as f64) as f32;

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
    #[inline]
    pub fn sample_sigma(&self, x: f64, y: f64, z: f64) -> Option<f32> {
        self.sample_raw(x, y, z)
            .map(|v| (v - self.mean) / self.rms.max(1e-6))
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
        "CA" => 20.0,
        _ => 6.0,
    }
}

fn pearson_corr(xs: &[f64], ys: &[f64]) -> f64 {
    if xs.len() < 4 || xs.len() != ys.len() {
        return 0.0;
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
    if denom <= 1e-12 {
        0.0
    } else {
        (num / denom).clamp(-1.0, 1.0)
    }
}

fn classify_density_verdict(rscc: f32, mean_sigma: f32, unsupported_frac: f32) -> (&'static str, String) {
    if rscc >= 0.85 && mean_sigma >= 1.2 && unsupported_frac <= 0.10 {
        (
            "excellent",
            format!("Strong experimental support (RSCC {rscc:.2}, mean {mean_sigma:.2}σ). Reliable crystal/pose fit."),
        )
    } else if rscc >= 0.72 && mean_sigma >= 0.85 && unsupported_frac <= 0.25 {
        (
            "good",
            format!("Good density fit (RSCC {rscc:.2}, mean {mean_sigma:.2}σ) with minor flexible periphery."),
        )
    } else if rscc >= 0.55 && mean_sigma >= 0.5 {
        (
            "caution",
            format!("Partial density support (RSCC {rscc:.2}, mean {mean_sigma:.2}σ). Inspect weak/unmodeled ligand regions before trusting redocking RMSD."),
        )
    } else {
        (
            "poor",
            format!("Weak or mismatched density support (RSCC {rscc:.2}, mean {mean_sigma:.2}σ). Reference pose or docked pose lacks experimental density backing."),
        )
    }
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
) -> (f32, f32, f32, f32, f32, usize, usize, Vec<DensityAtomSupport>) {
    if atoms.is_empty() {
        return (0.0, 1.0, 0.0, 0.0, 0.0, 0, 0, Vec::new());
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

    let rscc = pearson_corr(&all_obs, &all_calc) as f32;

    // Real-space R-factor (RSR) using pocket-calibrated global (a, b) and exact physical F000/V = 0.38 e⁻/Å³ baseline.
    let (scale_a, offset_b) = calibrated_ab.unwrap_or_else(|| {
        let n = all_obs.len() as f64;
        if n < 2.0 {
            return (1.0, 0.0);
        }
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

    // Scale-invariant F000/V baseline: 0.38 e⁻/Å³ in map units (= 0.38 * scale_a).
    let f000_map = 0.38 * scale_a;
    let mut rsr_num = 0.0_f64;
    let mut rsr_den = 0.0_f64;
    for (&o, &c) in all_obs.iter().zip(all_calc.iter()) {
        let o_abs = o + f000_map;
        let c_abs = (scale_a * c + offset_b) + f000_map;
        rsr_num += (o_abs - c_abs).abs();
        rsr_den += (o_abs + c_abs).abs();
    }
    let rsr = if rsr_den > 1e-9 {
        (rsr_num / rsr_den).clamp(0.0, 1.0) as f32
    } else {
        1.0
    };

    let mut atom_supports = Vec::with_capacity(atoms.len());
    let mut sum_sig = 0.0_f32;
    let mut min_sig = f32::INFINITY;
    let mut sum_edia = 0.0_f32;
    let mut unsupported_count = 0usize;
    let mut neg_diff_atoms = 0usize;

    for (ai, (name, elem, r)) in atoms.iter().enumerate() {
        let s2 = map_2fofc.sample_sigma(r[0], r[1], r[2]).unwrap_or(0.0);
        let sf = map_fofc
            .and_then(|dm| dm.sample_sigma(r[0], r[1], r[2]))
            .unwrap_or(0.0);
        let loc_rscc = pearson_corr(&atom_obs[ai], &atom_calc[ai]) as f32;

        // Bounded Local Density Support (LDS) proxy [0.0, 1.2] (stored in `edia_score` for wire compatibility).
        let base_edia = ((s2 / 1.5).clamp(0.0, 1.1) * 0.65 + loc_rscc.clamp(0.0, 1.0) * 0.45)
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

        sum_sig += s2;
        if s2 < min_sig {
            min_sig = s2;
        }
        sum_edia += edia;

        atom_supports.push(DensityAtomSupport {
            atom_name: name.clone(),
            elem: elem.clone(),
            coords: [r[0] as f32, r[1] as f32, r[2] as f32],
            sigma_2fofc: (s2 * 100.0).round() / 100.0,
            sigma_fofc: (sf * 100.0).round() / 100.0,
            local_rscc: (loc_rscc * 1000.0).round() / 1000.0,
            edia_score: (edia * 100.0).round() / 100.0,
            status: status.to_string(),
        });
    }

    let n_f = atoms.len() as f32;
    let mean_sig = sum_sig / n_f;
    let mean_edia = sum_edia / n_f;
    if !min_sig.is_finite() {
        min_sig = 0.0;
    }

    (
        (rscc * 1000.0).round() / 1000.0,
        (rsr * 1000.0).round() / 1000.0,
        (mean_edia * 100.0).round() / 100.0,
        (mean_sig * 100.0).round() / 100.0,
        (min_sig * 100.0).round() / 100.0,
        unsupported_count,
        neg_diff_atoms,
        atom_supports,
    )
}

/// Evaluates RSCC, RSR, Local Density Support (LDS), and per-atom support without external crystal context
/// (used for standalone synthetic unit tests).
#[cfg(test)]
fn evaluate_ligand_density(
    map_2fofc: &ParsedCcp4Map,
    map_fofc: Option<&ParsedCcp4Map>,
    atoms: &[(String, String, [f64; 3])],
) -> (f32, f32, f32, f32, f32, usize, usize, Vec<DensityAtomSupport>) {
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
) -> Result<(CrystalLigandAtoms, [f64; 3]), CoreError> {
    if let Ok(lig_atoms) = resolve_active_ligand(core, complex, ligand_id, centered_ligand_coords) {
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
            return Ok((pts, [c[0] / n, c[1] / n, c[2] / n]));
        }
    }
    // Apo fallback: center on receptor centroid.
    Ok((Vec::new(), complex.centroid))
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
    candidate_poses: &[DensityCandidatePose],
    t0: Instant,
) -> Result<DensityValidationReport, CoreError> {
    let sigma_2fofc = sigma_2fofc.clamp(0.3, 4.0);
    let sigma_fofc = sigma_fofc.clamp(1.5, 6.0);
    let pocket_radius = pocket_radius_angstrom.clamp(3.0, 12.0);

    let (lig_atoms, center) = active_ligand_crystal_atoms(core, complex, ligand_id, centered_ligand_coords)?;
    let model_ctx = extract_density_model_context(core, complex);
    let vox = set.primary.voxel_spacing_angstrom();
    let mean_vox = f64::from(vox[0] + vox[1] + vox[2]) / 3.0;
    let d_min = model_ctx
        .resolution_angstrom
        .unwrap_or_else(|| (mean_vox * 2.10).clamp(0.8, 4.5));
    let mask_r = (1.35 + 0.20 * d_min).clamp(1.45, 2.30);
    let lig_coords: Vec<[f64; 3]> = lig_atoms.iter().map(|(_, _, r)| *r).collect();
    let calibrated_ab = calibrate_pocket_map_scale(&set.primary, &lig_coords, &model_ctx, d_min, mask_r);

    let (rscc, rsr, mean_edia, mean_sig, min_sig, unsupported, neg_diff_atoms, atom_supports) =
        evaluate_ligand_density_with_context(
            &set.primary,
            set.diff.as_deref(),
            &lig_atoms,
            Some(&model_ctx),
            calibrated_ab,
            None,
        );

    let total_heavy = lig_atoms.len();
    let unsupported_frac = if total_heavy > 0 {
        unsupported as f32 / total_heavy as f32
    } else {
        0.0
    };
    let (verdict, verdict_summary) = if total_heavy > 0 {
        classify_density_verdict(rscc, mean_sig, unsupported_frac)
    } else {
        (
            "good",
            "Map loaded on apo receptor (no active ligand to score RSCC; 2Fo-Fc pocket contours ready).".to_string(),
        )
    };

    // Evaluate crystal/active pose + any supplied docked candidate poses!
    let mut pose_scores = Vec::new();
    if total_heavy > 0 {
        pose_scores.push(DensityPoseScore {
            pose_rank: 0,
            label: "Active / Crystal Ligand".to_string(),
            score_kcal_mol: None,
            rscc,
            rsr,
            mean_sigma_2fofc: mean_sig,
            min_atom_sigma: min_sig,
            unsupported_atom_count: unsupported,
            negative_diff_atoms: neg_diff_atoms,
            verdict: verdict.to_string(),
        });
    }

    for cand in candidate_poses.iter().take(12) {
        if cand.centered_coords.len() < 3 {
            continue;
        }
        // Build candidate heavy atom coordinates using active ligand element order.
        let mut cand_atoms = Vec::new();
        let n_pts = (cand.centered_coords.len() / 3).min(lig_atoms.len());
        for i in 0..n_pts {
            let (ref name, ref elem, _) = lig_atoms[i];
            let r = [
                f64::from(cand.centered_coords[i * 3]) + complex.centroid[0],
                f64::from(cand.centered_coords[i * 3 + 1]) + complex.centroid[1],
                f64::from(cand.centered_coords[i * 3 + 2]) + complex.centroid[2],
            ];
            cand_atoms.push((name.clone(), elem.clone(), r));
        }
        if cand_atoms.is_empty() {
            continue;
        }
        let (c_rscc, c_rsr, _, c_mean_sig, c_min_sig, c_unsup, c_neg, _) =
            evaluate_ligand_density_with_context(
                &set.primary,
                set.diff.as_deref(),
                &cand_atoms,
                Some(&model_ctx),
                calibrated_ab,
                Some(&lig_coords),
            );
        let c_uf = c_unsup as f32 / cand_atoms.len() as f32;
        let (c_verd, _) = classify_density_verdict(c_rscc, c_mean_sig, c_uf);
        pose_scores.push(DensityPoseScore {
            pose_rank: cand.pose_rank,
            label: cand.label.clone(),
            score_kcal_mol: cand.score_kcal_mol,
            rscc: c_rscc,
            rsr: c_rsr,
            mean_sigma_2fofc: c_mean_sig,
            min_atom_sigma: c_min_sig,
            unsupported_atom_count: c_unsup,
            negative_diff_atoms: c_neg,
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
        has_diff_map: set.diff.is_some(),
        grid_dims: [set.primary.nx, set.primary.ny, set.primary.nz],
        voxel_spacing_angstrom: set.primary.voxel_spacing_angstrom(),
        unit_cell: set.primary.unit_cell,
        map_mean: (set.primary.mean * 10000.0).round() / 10000.0,
        map_rms: (set.primary.rms * 10000.0).round() / 10000.0,
        sigma_2fofc,
        sigma_fofc,
        ligand_rscc: rscc,
        ligand_rsr: rsr,
        mean_edia,
        mean_sigma_2fofc: mean_sig,
        min_sigma_2fofc: min_sig,
        unsupported_atom_count: unsupported,
        total_heavy_atoms: total_heavy,
        verdict: verdict.to_string(),
        verdict_summary,
        atom_supports,
        diff_peaks,
        pose_scores,
        contour_2fofc,
        contour_fofc_pos,
        contour_fofc_neg,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

/// Loads an X-Ray/Cryo-EM map (auto PDBe fetch or local `.ccp4`/`.mrc`), caches it, and scores ligand fit.
pub fn load_and_validate_density(
    core: &StudioCore,
    req: &DensityLoadRequest,
) -> Result<DensityValidationReport, CoreError> {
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
            let pdb4 = if raw_id.len() >= 4 && raw_id.bytes().take(4).all(|b| b.is_ascii_alphanumeric()) {
                raw_id[..4].to_string()
            } else {
                return Err(CoreError::InvalidMeasurement(format!(
                    "PDBe auto-map requires a 4-character PDB ID (got {raw_id:?})"
                )));
            };
            let map_key = format!("pdbe:{pdb4}");
            if let Ok(cache) = core.density_cache.read() {
                if let Some(cached) = cache.get(&map_key) {
                    return build_density_report(
                        core,
                        &complex,
                        &cached,
                        req.sigma_2fofc,
                        req.sigma_fofc,
                        req.pocket_radius_angstrom,
                        req.ligand_id.as_deref(),
                        req.centered_ligand_coords.as_deref(),
                        &req.candidate_poses,
                        t0,
                    );
                }
            }
            let url_2fofc = format!("https://www.ebi.ac.uk/pdbe/coordinates/files/{pdb4}.ccp4");
            let url_diff = format!("https://www.ebi.ac.uk/pdbe/coordinates/files/{pdb4}_diff.ccp4");
            let bytes_2fofc = https_get_bytes_allowlisted(&url_2fofc, MAX_DENSITY_MAP_BYTES, 45)?;
            let primary = Arc::new(parse_ccp4_mrc_bytes(&bytes_2fofc, &format!("{pdb4}.ccp4"))?);
            let diff = https_get_bytes_allowlisted(&url_diff, MAX_DENSITY_MAP_BYTES, 35)
                .ok()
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
                CoreError::InvalidMeasurement("local_ccp4 requires map_base64 payload".to_string())
            })?;
            let bytes = decode_base64_standard(b64)?;
            if bytes.len() > MAX_DENSITY_MAP_BYTES {
                return Err(CoreError::InvalidMeasurement(format!(
                    "CCP4/MRC map exceeds {} MB safety limit",
                    MAX_DENSITY_MAP_BYTES / (1024 * 1024)
                )));
            }
            let primary = Arc::new(parse_ccp4_mrc_bytes(&bytes, "uploaded.ccp4")?);
            let diff = if let Some(db64) = req.diff_map_base64.as_deref() {
                if !db64.trim().is_empty() {
                    let db = decode_base64_standard(db64)?;
                    Some(Arc::new(parse_ccp4_mrc_bytes(&db, "uploaded_diff.ccp4")?))
                } else {
                    None
                }
            } else {
                None
            };
            let hash = kite_proto::fnv1a32(&bytes);
            CachedDensitySet {
                map_key: format!("local:{:08x}", hash),
                map_source: "Local CCP4 / MRC Map".to_string(),
                primary,
                diff,
            }
        }
        "local_path" | "file" => {
            let path_str = req.map_path.as_deref().ok_or_else(|| {
                CoreError::InvalidMeasurement("local_path requires map_path".to_string())
            })?;
            let path = Path::new(path_str);
            let bytes = fs::read(path).map_err(|source| CoreError::Io {
                path: path_str.to_string(),
                source,
            })?;
            if bytes.len() > MAX_DENSITY_MAP_BYTES {
                return Err(CoreError::InvalidMeasurement(format!(
                    "CCP4/MRC file exceeds {} MB safety limit",
                    MAX_DENSITY_MAP_BYTES / (1024 * 1024)
                )));
            }
            let primary = Arc::new(parse_ccp4_mrc_bytes(&bytes, path_str)?);
            let diff = if let Some(dp) = req.diff_map_path.as_deref() {
                if !dp.trim().is_empty() {
                    let db = fs::read(dp).map_err(|source| CoreError::Io {
                        path: dp.to_string(),
                        source,
                    })?;
                    Some(Arc::new(parse_ccp4_mrc_bytes(&db, dp)?))
                } else {
                    None
                }
            } else {
                None
            };
            let fname = path
                .file_name()
                .and_then(|s| s.to_str())
                .unwrap_or("local.ccp4");
            let hash = kite_proto::fnv1a32(&bytes);
            CachedDensitySet {
                map_key: format!("file:{:08x}", hash),
                map_source: format!("Local Map ({fname})"),
                primary,
                diff,
            }
        }
        other => {
            return Err(CoreError::InvalidMeasurement(format!(
                "unsupported density source_kind {other:?} (expected pdbe_auto | local_ccp4 | local_path)"
            )));
        }
    };

    if let Ok(mut cache) = core.density_cache.write() {
        cache.insert(set.clone());
    }

    build_density_report(
        core,
        &complex,
        &set,
        req.sigma_2fofc,
        req.sigma_fofc,
        req.pocket_radius_angstrom,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        &req.candidate_poses,
        t0,
    )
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
        .ok_or_else(|| {
            CoreError::InvalidMeasurement(format!(
                "density map {:?} is not in cache — load or fetch the map first",
                req.map_key
            ))
        })?;

    build_density_report(
        core,
        &complex,
        &set,
        req.sigma_2fofc,
        req.sigma_fofc,
        req.pocket_radius_angstrom,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        &req.candidate_poses,
        t0,
    )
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
        let (rscc, rsr, edia, mean_sig, _, unsup, _, supports) =
            evaluate_ligand_density(&parsed, None, &lig);
        assert!(rscc > 0.92, "expected RSCC > 0.92 on exact Gaussian map, got {rscc}");
        assert!(rsr < 0.25, "expected RSR < 0.25, got {rsr}");
        assert!(mean_sig > 2.0, "expected strong mean sigma, got {mean_sig}");
        assert_eq!(unsup, 0);
        assert_eq!(supports.len(), 3);
        assert!(edia > 0.8);

        // Shifted wrong pose must drop dramatically in RSCC!
        let bad_lig = vec![
            ("C1".to_string(), "C".to_string(), [9.5, 9.5, 9.5]),
            ("N2".to_string(), "N".to_string(), [10.9, 9.5, 9.5]),
            ("O3".to_string(), "O".to_string(), [9.5, 10.9, 9.5]),
        ];
        let (bad_rscc, _, _, bad_sig, _, _, _, _) =
            evaluate_ligand_density(&parsed, None, &bad_lig);
        assert!(bad_rscc < 0.35 && bad_sig < 0.2, "shifted pose should fail: rscc={bad_rscc} sig={bad_sig}");

        let mesh = extract_pocket_contour_mesh(&parsed, &lig, [5.5, 5.5, 5.0], 2.6, 1.5, false, 0x2563eb, "2Fo-Fc");
        assert!(!mesh.edge_coords.is_empty(), "expected wireframe contour edges");
        assert!(!mesh.vertices.is_empty() && !mesh.indices.is_empty(), "expected smooth isosurface triangles");
    }
}
