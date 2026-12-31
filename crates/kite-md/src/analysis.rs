use std::collections::{BTreeMap, HashMap};
use std::f64::consts::PI;
use std::sync::OnceLock;
use kite_proto::SafeInstant as Instant;

use kite_proto::{
    MdAlignMode, MdAnalysisReport, MdAnalyzeRequest, MdExportKind, MdFrameMetricPoint,
    MdHBondOccupancy, MdMetalCoordinationSeries, MdMetalDonorOccupancy, MdRmsfPoint,
};

use crate::dssp::DsspTimelineAccum;
use crate::dynamics::compute_dynamics_suite;
use crate::error::MdError;
use crate::interactions::InteractionTimelineAccum;
use crate::topology::{AtomRole, MdTopology};
use crate::trajectory::TrajectoryIndex;

const SHRAKE_RUPLEY_POINTS: usize = 92;
const SPATIAL_CELL_ANGSTROM: f32 = 6.0;

#[inline]
pub fn vdw_radius(elem: &str) -> f32 {
    match elem.trim().to_ascii_uppercase().as_str() {
        "H" | "D" => 1.20,
        "C" => 1.70,
        "N" => 1.55,
        "O" => 1.52,
        "F" => 1.47,
        "P" => 1.80,
        "S" => 1.80,
        "CL" => 1.75,
        "BR" => 1.85,
        "I" => 1.98,
        "ZN" => 1.39,
        "MG" => 1.73,
        "FE" => 1.56,
        "CA" => 1.97,
        "MN" => 1.61,
        _ => 1.70,
    }
}

fn invert_3x3(m: &[f32; 9]) -> Option<[[f64; 3]; 3]> {
    let a = [
        [f64::from(m[0]), f64::from(m[1]), f64::from(m[2])],
        [f64::from(m[3]), f64::from(m[4]), f64::from(m[5])],
        [f64::from(m[6]), f64::from(m[7]), f64::from(m[8])],
    ];
    let c00 = a[1][1] * a[2][2] - a[1][2] * a[2][1];
    let c01 = a[1][2] * a[2][0] - a[1][0] * a[2][2];
    let c02 = a[1][0] * a[2][1] - a[1][1] * a[2][0];
    let det = a[0][0] * c00 + a[0][1] * c01 + a[0][2] * c02;
    if det.abs() < 1.0e-6 {
        return None;
    }
    let inv_det = 1.0 / det;
    Some([
        [
            c00 * inv_det,
            (a[0][2] * a[2][1] - a[0][1] * a[2][2]) * inv_det,
            (a[0][1] * a[1][2] - a[0][2] * a[1][1]) * inv_det,
        ],
        [
            c01 * inv_det,
            (a[0][0] * a[2][2] - a[0][2] * a[2][0]) * inv_det,
            (a[0][2] * a[1][0] - a[0][0] * a[1][2]) * inv_det,
        ],
        [
            c02 * inv_det,
            (a[0][1] * a[2][0] - a[0][0] * a[2][1]) * inv_det,
            (a[0][0] * a[1][1] - a[0][1] * a[1][0]) * inv_det,
        ],
    ])
}

#[inline]
fn min_image_shift(diff: [f64; 3], box_mat: &[f32; 9], inv: &[[f64; 3]; 3]) -> [f64; 3] {
    // Rows of box_mat are lattice vectors a, b, c; fractional coords f = diff * inv.
    let a = [f64::from(box_mat[0]), f64::from(box_mat[1]), f64::from(box_mat[2])];
    let b = [f64::from(box_mat[3]), f64::from(box_mat[4]), f64::from(box_mat[5])];
    let c = [f64::from(box_mat[6]), f64::from(box_mat[7]), f64::from(box_mat[8])];

    let f0 = diff[0] * inv[0][0] + diff[1] * inv[1][0] + diff[2] * inv[2][0];
    let f1 = diff[0] * inv[0][1] + diff[1] * inv[1][1] + diff[2] * inv[2][1];
    let f2 = diff[0] * inv[0][2] + diff[1] * inv[1][2] + diff[2] * inv[2][2];
    let base0 = f0.round();
    let base1 = f1.round();
    let base2 = f2.round();

    let is_orthorhombic = a[1].abs() < 1e-6
        && a[2].abs() < 1e-6
        && b[0].abs() < 1e-6
        && b[2].abs() < 1e-6
        && c[0].abs() < 1e-6
        && c[1].abs() < 1e-6;

    if is_orthorhombic {
        if base0 == 0.0 && base1 == 0.0 && base2 == 0.0 {
            return [0.0, 0.0, 0.0];
        }
        return [-(base0 * a[0]), -(base1 * b[1]), -(base2 * c[2])];
    }

    // Exact Wigner-Seitz minimum-image search over the 27 lattice neighbors around
    // `(base0, base1, base2)`. Naive fractional rounding fails on non-orthogonal
    // triclinic / rhombic dodecahedron cells (GROMACS pbc_dx), throwing solutes onto
    // an oblique corner rather than the Euclidean nearest periodic image.
    let mut best_shift = [0.0_f64; 3];
    let mut best_d2 = f64::INFINITY;
    for d0 in -1..=1 {
        let s0 = base0 + f64::from(d0);
        for d1 in -1..=1 {
            let s1 = base1 + f64::from(d1);
            for d2 in -1..=1 {
                let s2 = base2 + f64::from(d2);
                let sx = -(s0 * a[0] + s1 * b[0] + s2 * c[0]);
                let sy = -(s0 * a[1] + s1 * b[1] + s2 * c[1]);
                let sz = -(s0 * a[2] + s1 * b[2] + s2 * c[2]);
                let rx = diff[0] + sx;
                let ry = diff[1] + sy;
                let rz = diff[2] + sz;
                let d2 = rx * rx + ry * ry + rz * rz;
                if d2 < best_d2 {
                    best_d2 = d2;
                    best_shift = [sx, sy, sz];
                }
            }
        }
    }
    best_shift
}

pub(crate) fn min_image_shift_for_box(diff: [f64; 3], box_mat: Option<[f32; 9]>) -> Option<[f64; 3]> {
    let bm = box_mat?;
    let inv = invert_3x3(&bm)?;
    Some(min_image_shift(diff, &bm, &inv))
}

/// Unwraps contiguous chains/ligands across periodic box boundaries and centers molecules around the receptor anchor.
pub fn unwrap_pbc_solute_coords(
    topo: &MdTopology,
    coords: &mut [f32],
    box_mat: Option<[f32; 9]>,
) {
    let Some(bm) = box_mat else {
        return;
    };
    let Some(inv) = invert_3x3(&bm) else {
        return;
    };
    if topo.solute_atoms.is_empty() {
        return;
    }

    // Group solute indices by molecule identity: protein/nucleic by chain, ligand by res, metals individually
    let mut groups: Vec<Vec<usize>> = Vec::new();
    let mut group_map: BTreeMap<(u8, String, i32), usize> = BTreeMap::new();
    for (idx, a) in topo.solute_atoms.iter().enumerate() {
        let key = match a.role {
            AtomRole::Protein | AtomRole::Nucleic => (0, a.chain.clone(), 0),
            AtomRole::Ligand => (1, format!("{}:{}", a.chain, a.res_name), a.res_seq),
            AtomRole::Metal => (2, a.chain.clone(), idx as i32),
            AtomRole::Solvent => (3, a.chain.clone(), a.res_seq),
        };
        if let Some(&gid) = group_map.get(&key) {
            groups[gid].push(idx);
        } else {
            let gid = groups.len();
            group_map.insert(key, gid);
            groups.push(vec![idx]);
        }
    }

    // 1. Sequential intra-molecular unwrap
    for g in &groups {
        for pair in g.windows(2) {
            let prev = pair[0];
            let curr = pair[1];
            let diff = [
                f64::from(coords[curr * 3] - coords[prev * 3]),
                f64::from(coords[curr * 3 + 1] - coords[prev * 3 + 1]),
                f64::from(coords[curr * 3 + 2] - coords[prev * 3 + 2]),
            ];
            let shift = min_image_shift(diff, &bm, &inv);
            if shift[0] != 0.0 || shift[1] != 0.0 || shift[2] != 0.0 {
                coords[curr * 3] = (f64::from(coords[curr * 3]) + shift[0]) as f32;
                coords[curr * 3 + 1] = (f64::from(coords[curr * 3 + 1]) + shift[1]) as f32;
                coords[curr * 3 + 2] = (f64::from(coords[curr * 3 + 2]) + shift[2]) as f32;
            }
        }
    }

    // 2. Shift whole groups to nearest periodic image of the protein Cα centroid
    // (centered like `gmx trjconv -pbc mol -center` rather than anchoring to a floppy N-terminus).
    let anchor_indices: &[usize] = if !topo.ca_indices.is_empty() {
        &topo.ca_indices
    } else if !topo.protein_indices.is_empty() {
        &topo.protein_indices
    } else {
        &[]
    };
    let anchor = if !anchor_indices.is_empty() {
        let mut s = [0.0f64; 3];
        for &idx in anchor_indices {
            s[0] += f64::from(coords[idx * 3]);
            s[1] += f64::from(coords[idx * 3 + 1]);
            s[2] += f64::from(coords[idx * 3 + 2]);
        }
        let inv_a = 1.0 / (anchor_indices.len() as f64);
        [s[0] * inv_a, s[1] * inv_a, s[2] * inv_a]
    } else {
        [
            f64::from(coords[0]),
            f64::from(coords[1]),
            f64::from(coords[2]),
        ]
    };

    for g in &groups {
        if g.is_empty() {
            continue;
        }
        let mut c = [0.0f64; 3];
        for &idx in g {
            c[0] += f64::from(coords[idx * 3]);
            c[1] += f64::from(coords[idx * 3 + 1]);
            c[2] += f64::from(coords[idx * 3 + 2]);
        }
        let n = g.len() as f64;
        c[0] /= n;
        c[1] /= n;
        c[2] /= n;
        let diff = [c[0] - anchor[0], c[1] - anchor[1], c[2] - anchor[2]];
        let shift = min_image_shift(diff, &bm, &inv);
        if shift[0] != 0.0 || shift[1] != 0.0 || shift[2] != 0.0 {
            for &idx in g {
                coords[idx * 3] = (f64::from(coords[idx * 3]) + shift[0]) as f32;
                coords[idx * 3 + 1] = (f64::from(coords[idx * 3 + 1]) + shift[1]) as f32;
                coords[idx * 3 + 2] = (f64::from(coords[idx * 3 + 2]) + shift[2]) as f32;
            }
        }
    }
}

fn solve_symmetric_4x4_max_eigenvector(mut a: [[f64; 4]; 4]) -> [f64; 4] {
    let mut v = [
        [1.0, 0.0, 0.0, 0.0],
        [0.0, 1.0, 0.0, 0.0],
        [0.0, 0.0, 1.0, 0.0],
        [0.0, 0.0, 0.0, 1.0],
    ];

    for _ in 0..64 {
        let mut max_off = 0.0_f64;
        for (p, row) in a.iter().enumerate().take(3) {
            for &val in row.iter().skip(p + 1) {
                max_off = max_off.max(val.abs());
            }
        }
        if max_off <= 1e-15 {
            break;
        }
        for p in 0..3 {
            for q in (p + 1)..4 {
                let apq = a[p][q];
                if apq.abs() <= 1e-15 {
                    continue;
                }
                let tau = (a[q][q] - a[p][p]) / (2.0 * apq);
                let t = if tau >= 0.0 {
                    1.0 / (tau + (1.0 + tau * tau).sqrt())
                } else {
                    -1.0 / (-tau + (1.0 + tau * tau).sqrt())
                };
                let c = 1.0 / (1.0 + t * t).sqrt();
                let s = t * c;

                a[p][p] -= t * apq;
                a[q][q] += t * apq;
                a[p][q] = 0.0;
                a[q][p] = 0.0;

                for r in 0..4 {
                    if r != p && r != q {
                        let arp = a[r][p];
                        let arq = a[r][q];
                        let new_rp = c * arp - s * arq;
                        let new_rq = s * arp + c * arq;
                        a[r][p] = new_rp;
                        a[p][r] = new_rp;
                        a[r][q] = new_rq;
                        a[q][r] = new_rq;
                    }
                    let vrp = v[r][p];
                    let vrq = v[r][q];
                    v[r][p] = c * vrp - s * vrq;
                    v[r][q] = s * vrp + c * vrq;
                }
            }
        }
    }

    let mut best_col = 0usize;
    let mut best_val = a[0][0];
    for (c, row) in a.iter().enumerate().skip(1) {
        if row[c] > best_val {
            best_val = row[c];
            best_col = c;
        }
    }
    [v[0][best_col], v[1][best_col], v[2][best_col], v[3][best_col]]
}

/// Solves exact proper Horn quaternion Kabsch rotation mapping `coords[fit_indices]` onto `ref_coords[fit_indices]`.
pub fn kabsch_transform_in_place(
    ref_coords: &[f32],
    coords: &mut [f32],
    fit_indices: &[usize],
) -> bool {
    if fit_indices.len() < 3 {
        return false;
    }
    let n = fit_indices.len() as f64;
    let mut rc = [0.0f64; 3];
    let mut mc = [0.0f64; 3];
    for &idx in fit_indices {
        let o = idx * 3;
        rc[0] += f64::from(ref_coords[o]);
        rc[1] += f64::from(ref_coords[o + 1]);
        rc[2] += f64::from(ref_coords[o + 2]);
        mc[0] += f64::from(coords[o]);
        mc[1] += f64::from(coords[o + 1]);
        mc[2] += f64::from(coords[o + 2]);
    }
    rc[0] /= n;
    rc[1] /= n;
    rc[2] /= n;
    mc[0] /= n;
    mc[1] /= n;
    mc[2] /= n;

    let mut h = [[0.0f64; 3]; 3];
    for &idx in fit_indices {
        let o = idx * 3;
        let mx = f64::from(coords[o]) - mc[0];
        let my = f64::from(coords[o + 1]) - mc[1];
        let mz = f64::from(coords[o + 2]) - mc[2];
        let rx = f64::from(ref_coords[o]) - rc[0];
        let ry = f64::from(ref_coords[o + 1]) - rc[1];
        let rz = f64::from(ref_coords[o + 2]) - rc[2];

        h[0][0] += mx * rx;
        h[0][1] += mx * ry;
        h[0][2] += mx * rz;
        h[1][0] += my * rx;
        h[1][1] += my * ry;
        h[1][2] += my * rz;
        h[2][0] += mz * rx;
        h[2][1] += mz * ry;
        h[2][2] += mz * rz;
    }

    let sxx = h[0][0];
    let sxy = h[0][1];
    let sxz = h[0][2];
    let syx = h[1][0];
    let syy = h[1][1];
    let syz = h[1][2];
    let szx = h[2][0];
    let szy = h[2][1];
    let szz = h[2][2];

    let k = [
        [sxx + syy + szz, syz - szy, szx - sxz, sxy - syx],
        [syz - szy, sxx - syy - szz, sxy + syx, szx + sxz],
        [szx - sxz, sxy + syx, -sxx + syy - szz, syz + szy],
        [sxy - syx, szx + sxz, syz + szy, -sxx - syy + szz],
    ];

    let q = solve_symmetric_4x4_max_eigenvector(k);
    let norm = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
    if norm <= 1e-12 {
        return false;
    }
    let w = q[0] / norm;
    let x = q[1] / norm;
    let y = q[2] / norm;
    let z = q[3] / norm;

    let r = [
        [
            1.0 - 2.0 * (y * y + z * z),
            2.0 * (x * y - w * z),
            2.0 * (x * z + w * y),
        ],
        [
            2.0 * (x * y + w * z),
            1.0 - 2.0 * (x * x + z * z),
            2.0 * (y * z - w * x),
        ],
        [
            2.0 * (x * z - w * y),
            2.0 * (y * z + w * x),
            1.0 - 2.0 * (x * x + y * y),
        ],
    ];

    let t = [
        rc[0] - (r[0][0] * mc[0] + r[0][1] * mc[1] + r[0][2] * mc[2]),
        rc[1] - (r[1][0] * mc[0] + r[1][1] * mc[1] + r[1][2] * mc[2]),
        rc[2] - (r[2][0] * mc[0] + r[2][1] * mc[1] + r[2][2] * mc[2]),
    ];

    for p in coords.as_chunks_mut::<3>().0 {
        let px = f64::from(p[0]);
        let py = f64::from(p[1]);
        let pz = f64::from(p[2]);
        p[0] = (r[0][0] * px + r[0][1] * py + r[0][2] * pz + t[0]) as f32;
        p[1] = (r[1][0] * px + r[1][1] * py + r[1][2] * pz + t[1]) as f32;
        p[2] = (r[2][0] * px + r[2][1] * py + r[2][2] * pz + t[2]) as f32;
    }

    true
}

pub fn align_indices_for_mode(topo: &MdTopology, mode: MdAlignMode) -> &[usize] {
    match mode {
        MdAlignMode::None => &[],
        MdAlignMode::Ca => {
            if topo.ca_indices.len() >= 3 {
                &topo.ca_indices
            } else if topo.backbone_indices.len() >= 3 {
                &topo.backbone_indices
            } else {
                &topo.protein_indices
            }
        }
        MdAlignMode::Backbone => {
            if topo.backbone_indices.len() >= 3 {
                &topo.backbone_indices
            } else if topo.ca_indices.len() >= 3 {
                &topo.ca_indices
            } else {
                &topo.protein_indices
            }
        }
    }
}

pub fn compute_rmsd_subset(a: &[f32], b: &[f32], indices: &[usize]) -> Option<f32> {
    if indices.is_empty() {
        return None;
    }
    let mut sum_sq = 0.0f64;
    for &idx in indices {
        let o = idx * 3;
        let dx = f64::from(a[o] - b[o]);
        let dy = f64::from(a[o + 1] - b[o + 1]);
        let dz = f64::from(a[o + 2] - b[o + 2]);
        sum_sq += dx * dx + dy * dy + dz * dz;
    }
    Some((sum_sq / (indices.len() as f64)).sqrt() as f32)
}

/// Canonical IUPAC standard atomic weights (amu) used for mass-weighted Radius of Gyration.
///
/// Unknown or untyped element symbols fall back to Carbon (`12.011 amu`), matching standard
/// MDTraj / MDAnalysis heavy-atom conventions. Non-finite coordinates or empty selections are
/// handled explicitly by [`compute_mass_weighted_rg_subset_opt`] returning `None` rather than `0.0`.
pub fn atomic_mass_amu(elem: &str) -> f64 {
    match elem.trim().to_ascii_uppercase().as_str() {
        "H" | "D" => 1.008,
        "C" => 12.011,
        "N" => 14.007,
        "O" => 15.999,
        "F" => 18.998,
        "NA" => 22.990,
        "MG" => 24.305,
        "P" => 30.974,
        "S" => 32.060,
        "CL" => 35.450,
        "K" => 39.098,
        "CA" => 40.078,
        "MN" => 54.938,
        "FE" => 55.845,
        "CO" => 58.933,
        "NI" => 58.693,
        "CU" => 63.546,
        "ZN" => 65.380,
        "SE" => 78.971,
        "BR" => 79.904,
        "I" => 126.904,
        _ => 12.011,
    }
}

/// Canonical atom selection used for standard protein Radius of Gyration across BOTH live playback
/// (`MdSession::read_prepared_frame`) and trajectory analytics (`analyze_trajectory`) (`KS-26`, `C-06`).
///
/// Selection scope (separate from calculation):
/// - Returns `topology.protein_indices` when non-empty, otherwise falls back to `topology.ca_indices`.
/// - `MdTopology::solute_atoms` keeps explicit `H`/`D` atoms whether `strip_solvent` is `true` or `false`;
///   `H`/`D` are excluded when building `protein_indices`, `backbone_indices`, and `ligand_indices`.
/// - `protein_indices` includes all heavy protein/nucleic atoms **including** C-terminal `OXT` (for a
///   single `ALA` with `N, CA, C, O, OXT, H`, `solute_atoms` holds `[N, CA, C, O, OXT, H]`,
///   `backbone_indices` holds `[N, CA, C, O]`, and `rg_selection_indices` holds `[N, CA, C, O, OXT]`).
pub fn rg_selection_indices(topo: &MdTopology) -> &[usize] {
    if !topo.protein_indices.is_empty() {
        &topo.protein_indices
    } else {
        &topo.ca_indices
    }
}

/// Precomputes the per-solute-atom IUPAC atomic mass table (amu) once per MD session (`KS-26`).
pub fn compute_solute_masses(topo: &MdTopology) -> Vec<f64> {
    topo.solute_atoms
        .iter()
        .map(|a| atomic_mass_amu(&a.elem))
        .collect()
}

/// Computes IUPAC atomic-mass-weighted radius of gyration over the supplied `indices` slice (`KS-26`, `C-06`).
///
/// Calculation scope (separate from [`rg_selection_indices`]):
/// - Evaluates $R_g = \sqrt{\sum m_i \|\mathbf{r}_i - \mathbf{r}_{\text{com}}\|^2 / \sum m_i}$ over
///   whichever `solute_atoms` indices are passed in `indices` (if explicit `H` indices are passed, they
///   are weighted at `1.008` amu).
/// - Standard MD playback and trajectory analytics pass [`rg_selection_indices`] (`protein_indices`:
///   heavy protein/nucleic atoms including C-terminal `OXT`, excluding `H`/`D`).
/// - In Claude's local audit on protonated MD trajectories, KITE's heavy-atom `rg_selection_indices`
///   sat `0.008–0.010 Å` below all-atom `gmx gyrate` (`Protein` group with explicit hydrogens), while
///   matching heavy-atom reference calculations on identical atom selections to `< 1e-4 Å`.
///
/// Returns `None` when `indices` is empty, an index is out of bounds, any referenced coordinate is
/// non-finite, or total mass is non-positive (never silently returns `0.0` for invalid data).
pub fn compute_mass_weighted_rg_subset_opt(
    coords: &[f32],
    indices: &[usize],
    masses: &[f64],
) -> Option<f32> {
    if indices.is_empty() {
        return None;
    }
    let mut com = [0.0f64; 3];
    let mut total_mass = 0.0f64;
    for &idx in indices {
        let o = idx.checked_mul(3)?;
        let x = *coords.get(o)?;
        let y = *coords.get(o + 1)?;
        let z = *coords.get(o + 2)?;
        if !x.is_finite() || !y.is_finite() || !z.is_finite() {
            return None;
        }
        let m = masses.get(idx).copied().unwrap_or(12.011);
        if !m.is_finite() || m <= 0.0 {
            return None;
        }
        com[0] += m * f64::from(x);
        com[1] += m * f64::from(y);
        com[2] += m * f64::from(z);
        total_mass += m;
    }
    if !total_mass.is_finite() || total_mass <= 1e-12 {
        return None;
    }
    com[0] /= total_mass;
    com[1] /= total_mass;
    com[2] /= total_mass;

    let mut mr2 = 0.0f64;
    for &idx in indices {
        let o = idx * 3;
        let m = masses.get(idx).copied().unwrap_or(12.011);
        let dx = f64::from(coords[o]) - com[0];
        let dy = f64::from(coords[o + 1]) - com[1];
        let dz = f64::from(coords[o + 2]) - com[2];
        mr2 += m * (dx * dx + dy * dy + dz * dz);
    }
    let rg = (mr2 / total_mass).sqrt();
    if rg.is_finite() {
        Some(rg as f32)
    } else {
        None
    }
}

/// Convenience wrapper over [`compute_mass_weighted_rg_subset_opt`] returning `0.0` on empty/invalid
/// input (heavy-atom mass-weighted Rg; see [`compute_mass_weighted_rg_subset_opt`] for selection details).
pub fn compute_mass_weighted_rg_subset(coords: &[f32], indices: &[usize], masses: &[f64]) -> f32 {
    compute_mass_weighted_rg_subset_opt(coords, indices, masses).unwrap_or(0.0)
}

/// Unweighted geometric radius of gyration (equal mass per atom). Kept explicitly distinct from the
/// canonical mass-weighted [`compute_mass_weighted_rg_subset_opt`] used across player, analysis, and CSV.
pub fn compute_rg_subset(coords: &[f32], indices: &[usize]) -> f32 {
    if indices.is_empty() {
        return 0.0;
    }
    let mut mean = [0.0f64; 3];
    for &idx in indices {
        let o = idx * 3;
        mean[0] += f64::from(coords[o]);
        mean[1] += f64::from(coords[o + 1]);
        mean[2] += f64::from(coords[o + 2]);
    }
    let n = indices.len() as f64;
    mean[0] /= n;
    mean[1] /= n;
    mean[2] /= n;

    let mut rg2 = 0.0f64;
    for &idx in indices {
        let o = idx * 3;
        let dx = f64::from(coords[o]) - mean[0];
        let dy = f64::from(coords[o + 1]) - mean[1];
        let dz = f64::from(coords[o + 2]) - mean[2];
        rg2 += dx * dx + dy * dy + dz * dz;
    }
    (rg2 / n).sqrt() as f32
}

fn fibonacci_sphere_92() -> &'static [[f32; 3]; SHRAKE_RUPLEY_POINTS] {
    static PTS: OnceLock<[[f32; 3]; SHRAKE_RUPLEY_POINTS]> = OnceLock::new();
    PTS.get_or_init(|| {
        let mut pts = [[0.0f32; 3]; SHRAKE_RUPLEY_POINTS];
        let golden = PI * (3.0 - 5.0_f64.sqrt());
        for (i, slot) in pts.iter_mut().enumerate() {
            let y = 1.0 - (2.0 * (i as f64 + 0.5)) / (SHRAKE_RUPLEY_POINTS as f64);
            let r = (1.0 - y * y).max(0.0).sqrt();
            let theta = golden * (i as f64);
            *slot = [(theta.cos() * r) as f32, y as f32, (theta.sin() * r) as f32];
        }
        pts
    })
}

#[derive(Clone, Copy)]
struct SasaSphere {
    x: f32,
    y: f32,
    z: f32,
    r: f32,
}

struct SpatialGrid {
    inv_cell: f32,
    cells: HashMap<(i32, i32, i32), std::ops::Range<usize>>,
    atom_indices: Vec<usize>,
}

impl SpatialGrid {
    fn build(atoms: &[SasaSphere], cell_size: f32) -> Self {
        let inv_cell = 1.0 / cell_size.max(1.0);
        let mut buckets: BTreeMap<(i32, i32, i32), Vec<usize>> = BTreeMap::new();
        for (i, a) in atoms.iter().enumerate() {
            let key = (
                (a.x * inv_cell).floor() as i32,
                (a.y * inv_cell).floor() as i32,
                (a.z * inv_cell).floor() as i32,
            );
            buckets.entry(key).or_default().push(i);
        }
        let mut cells = HashMap::with_capacity(buckets.len());
        let mut atom_indices = Vec::with_capacity(atoms.len());
        for (key, list) in buckets {
            let start = atom_indices.len();
            atom_indices.extend(list);
            let end = atom_indices.len();
            cells.insert(key, start..end);
        }
        Self {
            inv_cell,
            cells,
            atom_indices,
        }
    }

    fn collect_within(&self, x: f32, y: f32, z: f32, radius: f32, out: &mut Vec<usize>) {
        out.clear();
        let x0 = ((x - radius) * self.inv_cell).floor() as i32;
        let x1 = ((x + radius) * self.inv_cell).floor() as i32;
        let y0 = ((y - radius) * self.inv_cell).floor() as i32;
        let y1 = ((y + radius) * self.inv_cell).floor() as i32;
        let z0 = ((z - radius) * self.inv_cell).floor() as i32;
        let z1 = ((z + radius) * self.inv_cell).floor() as i32;
        for cx in x0..=x1 {
            for cy in y0..=y1 {
                for cz in z0..=z1 {
                    if let Some(range) = self.cells.get(&(cx, cy, cz)) {
                        out.extend_from_slice(&self.atom_indices[range.clone()]);
                    }
                }
            }
        }
    }
}

fn compute_protein_sasa_pair(
    topo: &MdTopology,
    coords: &[f32],
    probe: f32,
) -> (f32, Option<f32>) {
    let prot_spheres: Vec<SasaSphere> = topo
        .protein_indices
        .iter()
        .map(|&idx| SasaSphere {
            x: coords[idx * 3],
            y: coords[idx * 3 + 1],
            z: coords[idx * 3 + 2],
            r: vdw_radius(&topo.solute_atoms[idx].elem),
        })
        .collect();
    let lig_spheres: Vec<SasaSphere> = topo
        .ligand_indices
        .iter()
        .map(|&idx| SasaSphere {
            x: coords[idx * 3],
            y: coords[idx * 3 + 1],
            z: coords[idx * 3 + 2],
            r: vdw_radius(&topo.solute_atoms[idx].elem),
        })
        .collect();

    if prot_spheres.is_empty() {
        return (0.0, None);
    }

    let pts = fibonacci_sphere_92();
    let prot_grid = SpatialGrid::build(&prot_spheres, SPATIAL_CELL_ANGSTROM);
    let lig_grid = (!lig_spheres.is_empty()).then(|| SpatialGrid::build(&lig_spheres, SPATIAL_CELL_ANGSTROM));
    let mut prot_nbrs = Vec::with_capacity(64);
    let mut lig_nbrs = Vec::with_capacity(32);

    let mut total_sasa = 0.0f64;
    let mut holo_sasa = 0.0f64;

    for (i, a) in prot_spheres.iter().enumerate() {
        let ri = a.r + probe;
        let search_r = ri + 2.0 + probe;
        prot_grid.collect_within(a.x, a.y, a.z, search_r, &mut prot_nbrs);
        prot_nbrs.retain(|&j| {
            if j == i {
                return false;
            }
            let b = prot_spheres[j];
            let max_d = ri + b.r + probe;
            let dx = b.x - a.x;
            let dy = b.y - a.y;
            let dz = b.z - a.z;
            dx * dx + dy * dy + dz * dz < max_d * max_d
        });

        lig_nbrs.clear();
        if let Some(lg) = &lig_grid {
            lg.collect_within(a.x, a.y, a.z, search_r, &mut lig_nbrs);
            lig_nbrs.retain(|&lj| {
                let b = lig_spheres[lj];
                let max_d = ri + b.r + probe;
                let dx = b.x - a.x;
                let dy = b.y - a.y;
                let dz = b.z - a.z;
                dx * dx + dy * dy + dz * dz < max_d * max_d
            });
        }

        let mut apo_exposed = 0usize;
        let mut holo_exposed = 0usize;
        for pt in pts {
            let sx = a.x + ri * pt[0];
            let sy = a.y + ri * pt[1];
            let sz = a.z + ri * pt[2];

            let mut occ = false;
            for &j in &prot_nbrs {
                let b = prot_spheres[j];
                let rj = b.r + probe;
                let dx = sx - b.x;
                let dy = sy - b.y;
                let dz = sz - b.z;
                if dx * dx + dy * dy + dz * dz < rj * rj - 1.0e-5 {
                    occ = true;
                    break;
                }
            }
            if !occ {
                apo_exposed += 1;
                if !lig_nbrs.is_empty() {
                    let mut lig_occ = false;
                    for &lj in &lig_nbrs {
                        let b = lig_spheres[lj];
                        let rl = b.r + probe;
                        let dx = sx - b.x;
                        let dy = sy - b.y;
                        let dz = sz - b.z;
                        if dx * dx + dy * dy + dz * dz < rl * rl - 1.0e-5 {
                            lig_occ = true;
                            break;
                        }
                    }
                    if !lig_occ {
                        holo_exposed += 1;
                    }
                } else {
                    holo_exposed += 1;
                }
            }
        }

        let full_area = 4.0 * PI * f64::from(ri) * f64::from(ri);
        total_sasa += full_area * (apo_exposed as f64 / SHRAKE_RUPLEY_POINTS as f64);
        holo_sasa += full_area * (holo_exposed as f64 / SHRAKE_RUPLEY_POINTS as f64);
    }

    let buried = if lig_spheres.is_empty() {
        None
    } else {
        Some((total_sasa - holo_sasa).max(0.0) as f32)
    };
    (total_sasa as f32, buried)
}

/// Strictly validates 0-based half-open `[start_frame, end_frame)`, `reference_frame`, and `stride` (`KS-29`).
pub fn validate_analysis_request(
    frame_count: usize,
    req: &MdAnalyzeRequest,
) -> Result<(usize, usize, usize, usize), MdError> {
    if frame_count == 0 {
        return Err(MdError::InvalidInput("trajectory contains 0 frames".into()));
    }
    if req.reference_frame >= frame_count {
        return Err(MdError::InvalidInput(format!(
            "reference_frame {} is out of bounds for {} frames (valid 0-based range: 0..={})",
            req.reference_frame,
            frame_count,
            frame_count - 1
        )));
    }
    if req.stride == 0 {
        return Err(MdError::InvalidInput(
            "stride must be an integer >= 1 (got 0)".into(),
        ));
    }
    if req.start_frame >= frame_count {
        return Err(MdError::InvalidInput(format!(
            "start_frame {} is out of bounds for {} frames (valid 0-based range: 0..={})",
            req.start_frame,
            frame_count,
            frame_count - 1
        )));
    }
    let end_frame = match req.end_frame {
        Some(e) => {
            if e == 0 {
                return Err(MdError::InvalidInput(format!(
                    "end_frame 0 produces an empty [start, end) range; use an integer in {}..={frame_count} or leave End blank for all frames",
                    req.start_frame + 1
                )));
            }
            if e > frame_count {
                return Err(MdError::InvalidInput(format!(
                    "end_frame {e} exceeds trajectory frame count ({frame_count}); valid exclusive end_frame range is {}..={frame_count}",
                    req.start_frame + 1
                )));
            }
            if e <= req.start_frame {
                return Err(MdError::InvalidInput(format!(
                    "invalid frame range [start={}, end={e}): end_frame must be strictly greater than start_frame (0-based half-open interval)",
                    req.start_frame
                )));
            }
            e
        }
        None => frame_count,
    };
    // KS-36: Strictly validate all scientific analysis cutoffs, FEL temperature, and SASA sample count
    // before running expensive trajectory work. Never silently clamp out-of-range or non-finite values.
    if !req.hbond_cutoff_angstrom.is_finite()
        || !(2.0..=6.0).contains(&req.hbond_cutoff_angstrom)
    {
        return Err(MdError::InvalidInput(format!(
            "hbond_cutoff_angstrom must be a finite number in 2.0..=6.0 Å (got {})",
            req.hbond_cutoff_angstrom
        )));
    }
    if !req.metal_cutoff_angstrom.is_finite()
        || !(1.8..=4.5).contains(&req.metal_cutoff_angstrom)
    {
        return Err(MdError::InvalidInput(format!(
            "metal_cutoff_angstrom must be a finite number in 1.8..=4.5 Å (got {})",
            req.metal_cutoff_angstrom
        )));
    }
    if !req.fel_temperature_k.is_finite() || !(50.0..=1000.0).contains(&req.fel_temperature_k) {
        return Err(MdError::InvalidInput(format!(
            "fel_temperature_k must be a finite number in 50..=1000 K (got {})",
            req.fel_temperature_k
        )));
    }
    if !req.cluster_cutoff_angstrom.is_finite()
        || !(0.2..=10.0).contains(&req.cluster_cutoff_angstrom)
    {
        return Err(MdError::InvalidInput(format!(
            "cluster_cutoff_angstrom must be a finite number in 0.2..=10.0 Å (got {})",
            req.cluster_cutoff_angstrom
        )));
    }
    if !(5..=500).contains(&req.sasa_max_samples) {
        return Err(MdError::InvalidInput(format!(
            "sasa_max_samples must be an integer in 5..=500 (got {})",
            req.sasa_max_samples
        )));
    }

    Ok((req.reference_frame, req.start_frame, end_frame, req.stride))
}

/// Runs streaming quantitative MD analytics over `[start_frame..end_frame]` in O(atoms) memory.
pub fn analyze_trajectory(
    session_id: &str,
    topo: &MdTopology,
    traj: &TrajectoryIndex,
    req: &MdAnalyzeRequest,
) -> Result<MdAnalysisReport, MdError> {
    let t0 = Instant::now();
    let (ref_frame, start_frame, end_frame, stride) =
        validate_analysis_request(traj.frame_count, req)?;

    let frame_indices: Vec<usize> = (start_frame..end_frame).step_by(stride).collect();
    if frame_indices.is_empty() {
        return Err(MdError::InvalidInput("no frames selected by stride/range".into()));
    }

    // Prepare unwrapped reference coordinates
    let raw_ref = traj.read_raw_frame(ref_frame)?;
    let mut ref_solute = topo.slice_solute_coords(&raw_ref.coords_angstrom)?;
    unwrap_pbc_solute_coords(topo, &mut ref_solute, raw_ref.box_angstrom);

    let fit_indices = align_indices_for_mode(topo, req.align_mode);
    let rmsd_backbone_indices = if !topo.backbone_indices.is_empty() {
        &topo.backbone_indices
    } else if !topo.ca_indices.is_empty() {
        &topo.ca_indices
    } else {
        &topo.protein_indices
    };
    let rg_indices = rg_selection_indices(topo);
    let solute_masses = compute_solute_masses(topo);

    // Precompute bonded heavy antecedents, bonded explicit hydrogens, and per-atom (donor, acceptor)
    // flags once on `ref_solute` (Phase V3/beta.4: per-residue & per-ligand-instance explicit-H gating,
    // protein/nucleic/ligand separation, CHARMM/Amber protonation aliases, and ligand acceptor chemistry).
    let n_solute = topo.solute_atoms.len();
    let mut polar_heavy_antecedents: Vec<Vec<usize>> = vec![Vec::new(); n_solute];
    let mut polar_bonded_h: Vec<Vec<usize>> = vec![Vec::new(); n_solute];
    let mut da_flags: Vec<(bool, bool)> = vec![(false, false); n_solute];

    // 1. Protein & Nucleic residues: track explicit-H completeness PER RESIDUE (never global across
    //    the whole chain or bleeding from nucleic acids into protein) so partially hydrogenated
    //    structures only enforce explicit-H donor gating on residues that actually carry polar H.
    for r in &topo.residues {
        for &ai in &r.atom_solute_indices {
            if !matches!(topo.solute_atoms[ai].elem.as_str(), "N" | "O" | "S") {
                continue;
            }
            let ao = ai * 3;
            let h_bond_max_d2 = if topo.solute_atoms[ai].elem == "S" {
                2.10
            } else {
                1.69
            };
            for &bi in &r.atom_solute_indices {
                if ai == bi {
                    continue;
                }
                let bo = bi * 3;
                let dx = ref_solute[ao] - ref_solute[bo];
                let dy = ref_solute[ao + 1] - ref_solute[bo + 1];
                let dz = ref_solute[ao + 2] - ref_solute[bo + 2];
                let d2 = dx * dx + dy * dy + dz * dz;
                if matches!(topo.solute_atoms[bi].elem.as_str(), "H" | "D") {
                    if (0.36..=h_bond_max_d2).contains(&d2) {
                        polar_bonded_h[ai].push(bi);
                    }
                } else if (0.20..=3.80).contains(&d2) {
                    polar_heavy_antecedents[ai].push(bi);
                }
            }
        }
        // Detect cross-residue disulfide S-S bridges (SG-SG <= 2.50 A -> d2 <= 6.25) across ALL
        // protein sulfur atoms (including CYX SG, which is omitted from protein_polar_indices) so
        // mixed CYS-CYX bridges never leave a bridged CYS classified as a free thiol.
        for &ai in &r.atom_solute_indices {
            let a = &topo.solute_atoms[ai];
            if a.role == AtomRole::Protein && a.elem == "S" && a.name.trim().eq_ignore_ascii_case("SG") {
                let ao = ai * 3;
                for (pi, pb) in topo.solute_atoms.iter().enumerate() {
                    if pi == ai || pb.role != AtomRole::Protein || pb.elem != "S" {
                        continue;
                    }
                    let po = pi * 3;
                    let dx = ref_solute[ao] - ref_solute[po];
                    let dy = ref_solute[ao + 1] - ref_solute[po + 1];
                    let dz = ref_solute[ao + 2] - ref_solute[po + 2];
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if (2.25..=6.25).contains(&d2) && !polar_heavy_antecedents[ai].contains(&pi) {
                        polar_heavy_antecedents[ai].push(pi);
                    }
                }
            }
        }

        let res_has_polar_h = r.atom_solute_indices.iter().any(|&idx| {
            matches!(topo.solute_atoms[idx].elem.as_str(), "N" | "O" | "S")
                && !polar_bonded_h[idx].is_empty()
        });

        for &idx in &r.atom_solute_indices {
            let a = &topo.solute_atoms[idx];
            if !matches!(a.elem.as_str(), "N" | "O" | "S") {
                continue;
            }
            if a.role == AtomRole::Protein {
                let an = a.name.trim().to_ascii_uppercase();
                let rn = a.res_name.trim().to_ascii_uppercase();
                let is_his = matches!(
                    rn.as_str(),
                    "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP"
                );
                let is_carboxyl_o = matches!(
                    an.as_str(),
                    "OD1" | "OD2" | "OE1" | "OE2" | "OXT" | "OT1" | "OT2"
                );
                let is_protonated_acid_res =
                    matches!(rn.as_str(), "ASH" | "ASPP" | "GLH" | "GLUP");
                let has_h = !polar_bonded_h[idx].is_empty();

                let can_donate = if res_has_polar_h {
                    has_h
                } else if is_his && matches!(an.as_str(), "ND1" | "NE2") {
                    // Explicit tautomer labels in H-free topologies: HID/HSD only donate from ND1,
                    // HIE/HSE only donate from NE2, HIP/HSP and ambiguous HIS can donate from both.
                    !matches!(
                        (rn.as_str(), an.as_str()),
                        ("HID" | "HSD", "NE2") | ("HIE" | "HSE", "ND1")
                    )
                } else if an == "SG" && matches!(rn.as_str(), "CYS" | "CYSH" | "CYM" | "CSS" | "CYX") {
                    let is_disulfide = rn == "CYX"
                        || polar_heavy_antecedents[idx]
                            .iter()
                            .any(|&nb| topo.solute_atoms[nb].elem == "S");
                    !is_disulfide && rn != "CYM"
                } else if is_protonated_acid_res && matches!(an.as_str(), "OD2" | "OE2") {
                    true
                } else {
                    !matches!(
                        an.as_str(),
                        "O" | "OXT" | "OT1" | "OT2" | "OD1" | "OD2" | "OE1" | "OE2"
                    ) && !(an == "N" && rn == "PRO")
                };

                let can_accept = if is_his && matches!(an.as_str(), "ND1" | "NE2") {
                    if res_has_polar_h {
                        !has_h
                    } else {
                        !matches!(
                            (rn.as_str(), an.as_str()),
                            ("HIP" | "HSP", _)
                                | ("HID" | "HSD", "ND1")
                                | ("HIE" | "HSE", "NE2")
                        )
                    }
                } else if is_carboxyl_o {
                    // Unprotonated carboxylate/carbonyl O accepts; protonated carboxyl hydroxyl -OH
                    // has its lone pair delocalized into the carbonyl pi* system and acts as donor.
                    if res_has_polar_h {
                        !has_h
                    } else {
                        !(is_protonated_acid_res && matches!(an.as_str(), "OD2" | "OE2"))
                    }
                } else if an == "O" {
                    // Backbone carbonyl O (or protonated C-terminal O with bonded H)
                    !(res_has_polar_h && has_h)
                } else if an == "SG" && matches!(rn.as_str(), "CYS" | "CYSH" | "CYM" | "CSS" | "CYX") {
                    let is_disulfide = rn == "CYX"
                        || polar_heavy_antecedents[idx]
                            .iter()
                            .any(|&nb| topo.solute_atoms[nb].elem == "S");
                    !is_disulfide
                } else {
                    !matches!(
                        an.as_str(),
                        "N" | "NZ" | "NE" | "NH1" | "NH2" | "NE1" | "ND2" | "NE2"
                    ) || matches!(
                        (rn.as_str(), an.as_str()),
                        ("SER", "OG") | ("THR", "OG1") | ("TYR", "OH")
                    )
                };
                da_flags[idx] = (can_donate, can_accept);
            } else if a.role == AtomRole::Nucleic {
                let has_h = !polar_bonded_h[idx].is_empty();
                let can_donate = if res_has_polar_h { has_h } else { true };
                let total_deg = polar_heavy_antecedents[idx].len() + polar_bonded_h[idx].len();
                let can_accept = if res_has_polar_h {
                    !(a.elem == "N" && (total_deg >= 4 || (total_deg == 3 && has_h)))
                } else {
                    true
                };
                da_flags[idx] = (can_donate, can_accept);
            }
        }
    }

    // 2. Ligand instances: group by `(res_name, chain, res_seq, ins_code)` so explicit-H completeness
    //    and covalent bond perception never bleed across distinct ligand/cofactor instances.
    if !topo.ligand_indices.is_empty() {
        let mut lig_groups: HashMap<(String, String, i32, char), Vec<usize>> = HashMap::new();
        for (i, a) in topo.solute_atoms.iter().enumerate() {
            if a.role == AtomRole::Ligand {
                lig_groups
                    .entry((a.res_name.clone(), a.chain.clone(), a.res_seq, a.ins_code))
                    .or_default()
                    .push(i);
            }
        }

        let cov_radius = |elem: &str| -> f32 {
            match elem {
                "H" | "D" => 0.31,
                "C" => 0.76,
                "N" => 0.71,
                "O" => 0.66,
                "F" => 0.57,
                "P" => 1.07,
                "S" => 1.05,
                "CL" => 1.02,
                "BR" => 1.20,
                "I" => 1.39,
                _ => 0.85,
            }
        };

        for group_atoms in lig_groups.values() {
            // Build heavy-atom covalent adjacency inside this ligand instance for functional-group
            // acceptor classification (amide N, neutral sulfonamide N, planar [nH], sulfonyl S).
            let mut heavy_adj: HashMap<usize, Vec<(usize, f32)>> = HashMap::new();
            let mut lig_bonded_h_count = 0usize;
            let mut lig_c_count = 0usize;
            let mut lig_heavy_list: Vec<usize> = Vec::new();
            let mut lig_h_list: Vec<usize> = Vec::new();
            for &idx in group_atoms {
                match topo.solute_atoms[idx].elem.as_str() {
                    "H" | "D" => {
                        lig_h_list.push(idx);
                    }
                    "C" => {
                        lig_c_count += 1;
                        lig_heavy_list.push(idx);
                    }
                    _ => lig_heavy_list.push(idx),
                }
            }
            for (ii, &ai) in lig_heavy_list.iter().enumerate() {
                let ao = ai * 3;
                let ra = cov_radius(&topo.solute_atoms[ai].elem);
                for &bi in &lig_heavy_list[ii + 1..] {
                    let bo = bi * 3;
                    let rb = cov_radius(&topo.solute_atoms[bi].elem);
                    let dx = ref_solute[ao] - ref_solute[bo];
                    let dy = ref_solute[ao + 1] - ref_solute[bo + 1];
                    let dz = ref_solute[ao + 2] - ref_solute[bo + 2];
                    let d2 = dx * dx + dy * dy + dz * dz;
                    let max_d = ra + rb + 0.45;
                    if d2 >= 0.20 && d2 <= max_d * max_d {
                        let d = d2.sqrt();
                        heavy_adj.entry(ai).or_default().push((bi, d));
                        heavy_adj.entry(bi).or_default().push((ai, d));
                    }
                }
            }
            // Assign each ligand H to its single nearest heavy atom within covalent H bond cutoff.
            for &hi in &lig_h_list {
                let ho = hi * 3;
                let mut best: Option<(usize, f32)> = None;
                for &ai in &lig_heavy_list {
                    let ao = ai * 3;
                    let max_d2 = if topo.solute_atoms[ai].elem == "S" {
                        2.10
                    } else {
                        1.69
                    };
                    let dx = ref_solute[ao] - ref_solute[ho];
                    let dy = ref_solute[ao + 1] - ref_solute[ho + 1];
                    let dz = ref_solute[ao + 2] - ref_solute[ho + 2];
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if (0.36..=max_d2).contains(&d2) && best.is_none_or(|(_, bd2)| d2 < bd2) {
                        best = Some((ai, d2));
                    }
                }
                if let Some((owner, _)) = best {
                    lig_bonded_h_count += 1;
                    if matches!(topo.solute_atoms[owner].elem.as_str(), "N" | "O" | "S") {
                        polar_bonded_h[owner].push(hi);
                    }
                }
            }

            let mut lig_polar_with_h = 0usize;
            for &ai in &lig_heavy_list {
                if !matches!(topo.solute_atoms[ai].elem.as_str(), "N" | "O" | "S") {
                    continue;
                }
                if let Some(nbrs) = heavy_adj.get(&ai) {
                    for &(bi, _) in nbrs {
                        polar_heavy_antecedents[ai].push(bi);
                    }
                }
                if !polar_bonded_h[ai].is_empty() {
                    lig_polar_with_h += 1;
                }
            }

            // A ligand instance is treated as explicitly hydrogenated if any polar atom carries an
            // explicit bonded H OR if it carries realistic bonded aliphatic hydrogenation (>= 2
            // covalently assigned H atoms and >= half its carbons), preventing a single stray H
            // (including on 1-2 carbon ligands) from silencing genuine unhydrogenated donors.
            let lig_explicit_h = lig_polar_with_h > 0
                || (lig_c_count > 0 && lig_bonded_h_count >= 2 && lig_bonded_h_count * 2 >= lig_c_count);

            for &ai in &lig_heavy_list {
                let elem = topo.solute_atoms[ai].elem.as_str();
                if !matches!(elem, "N" | "O" | "S") {
                    continue;
                }
                let heavy_nbrs = heavy_adj.get(&ai).map(Vec::as_slice).unwrap_or(&[]);
                let bonded_hs = &polar_bonded_h[ai];
                let can_donate = if lig_explicit_h {
                    !bonded_hs.is_empty()
                } else {
                    true
                };

                let can_accept = match elem {
                    "O" => {
                        let total_deg = heavy_nbrs.len() + bonded_hs.len();
                        total_deg < 3
                    }
                    "S" => {
                        // Oxidized sulfur (sulfonyl -SO2-, sulfate, sulfoxide S=O) does not accept H-bonds
                        // on the sulfur center (its oxygens accept instead). Also exclude aromatic 5-ring
                        // sulfur (thiophene/thiazole: 2 carbon neighbors with d(S,C) <= 1.77 A and
                        // C-S-C angle <= 96 deg), whose lone pair is delocalized in the aromatic pi system.
                        let bonded_o_count = heavy_nbrs
                            .iter()
                            .filter(|&&(nb, _)| topo.solute_atoms[nb].elem == "O")
                            .count();
                        let total_deg = heavy_nbrs.len() + bonded_hs.len();
                        let is_aromatic_s = bonded_hs.is_empty()
                            && heavy_nbrs.len() == 2
                            && heavy_nbrs
                                .iter()
                                .all(|&(nb, d_sc)| topo.solute_atoms[nb].elem == "C" && d_sc <= 1.77)
                            && {
                                let ao = ai * 3;
                                let o0 = heavy_nbrs[0].0 * 3;
                                let o1 = heavy_nbrs[1].0 * 3;
                                let u = [
                                    f64::from(ref_solute[o0] - ref_solute[ao]),
                                    f64::from(ref_solute[o0 + 1] - ref_solute[ao + 1]),
                                    f64::from(ref_solute[o0 + 2] - ref_solute[ao + 2]),
                                ];
                                let v = [
                                    f64::from(ref_solute[o1] - ref_solute[ao]),
                                    f64::from(ref_solute[o1 + 1] - ref_solute[ao + 1]),
                                    f64::from(ref_solute[o1 + 2] - ref_solute[ao + 2]),
                                ];
                                let nu = (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]).sqrt();
                                let nv = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
                                nu > 1e-6
                                    && nv > 1e-6
                                    && ((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (nu * nv))
                                        .clamp(-1.0, 1.0)
                                        .acos()
                                        .to_degrees()
                                        <= 96.0
                            };
                        bonded_o_count == 0 && total_deg <= 2 && !is_aromatic_s
                    }
                    "N" => {
                        let total_deg = heavy_nbrs.len() + bonded_hs.len();
                        // Unconditionally reject neutral amide / urea / carbamate N bonded to a
                        // carbonyl C=O (d(C,O) <= 1.32 A, deg(O) <= 1, no H on O), whether or not
                        // explicit hydrogens are present on the ligand.
                        let bonded_to_carbonyl = heavy_nbrs.iter().any(|&(c_nb, _)| {
                            topo.solute_atoms[c_nb].elem == "C"
                                && heavy_adj.get(&c_nb).is_some_and(|cnbrs| {
                                    cnbrs.iter().any(|&(o_nb, d_co)| {
                                        topo.solute_atoms[o_nb].elem == "O"
                                            && d_co <= 1.32
                                            && heavy_adj.get(&o_nb).map_or(0, Vec::len) <= 1
                                            && polar_bonded_h[o_nb].is_empty()
                                    })
                                })
                        });
                        if bonded_to_carbonyl {
                            false
                        } else if lig_explicit_h && total_deg >= 4 {
                            // Quaternary / protonated ammonium R-NH3+, R2-NH2+, R3-NH+
                            false
                        } else if lig_explicit_h && total_deg == 3 {
                            // Planar conjugated/aromatic trivalent N (pyrrole/indole [nH],
                            // protonated aromatic [nH+], planar sulfonamide, aniline-like sp2 N):
                            // bond-angle sum >= 352 deg. Pyramidal sp3 sulfonamide -SO2-NH2
                            // (e.g. CA2/2fou N1, angle sum ~292 deg) retains its localized lone pair.
                            let mut all_3 = Vec::with_capacity(3);
                            for &(nb, _) in heavy_nbrs {
                                all_3.push(nb);
                            }
                            for &hi in bonded_hs {
                                all_3.push(hi);
                            }
                            let is_planar_n = if all_3.len() == 3 {
                                let ao = ai * 3;
                                let vec_to = |j: usize| -> [f64; 3] {
                                    let jo = j * 3;
                                    [
                                        f64::from(ref_solute[jo] - ref_solute[ao]),
                                        f64::from(ref_solute[jo + 1] - ref_solute[ao + 1]),
                                        f64::from(ref_solute[jo + 2] - ref_solute[ao + 2]),
                                    ]
                                };
                                let ang_deg = |u: [f64; 3], v: [f64; 3]| -> f64 {
                                    let nu = (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]).sqrt();
                                    let nv = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
                                    if nu <= 1e-6 || nv <= 1e-6 {
                                        return 0.0;
                                    }
                                    ((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (nu * nv))
                                        .clamp(-1.0, 1.0)
                                        .acos()
                                        .to_degrees()
                                };
                                let v0 = vec_to(all_3[0]);
                                let v1 = vec_to(all_3[1]);
                                let v2 = vec_to(all_3[2]);
                                ang_deg(v0, v1) + ang_deg(v1, v2) + ang_deg(v2, v0) >= 352.0
                            } else {
                                false
                            };
                            !is_planar_n
                        } else {
                            // Heavy-atom fallback or divalent/monovalent N (pyridine =N-, nitrile #N,
                            // deprotonated sulfonamide -NH-): reject only obvious quaternary heavy-deg >= 4.
                            heavy_nbrs.len() < 4
                        }
                    }
                    _ => false,
                };

                da_flags[ai] = (can_donate, can_accept);
            }
        }
    }

    // Determine evenly spaced indices within frame_indices for SASA sampling
    let sasa_max = req.sasa_max_samples.max(1);
    let mut sasa_mask = vec![false; frame_indices.len()];
    if req.compute_sasa {
        if frame_indices.len() <= sasa_max {
            sasa_mask.fill(true);
        } else {
            let n_m1 = (frame_indices.len() - 1) as f64;
            let k_m1 = (sasa_max - 1).max(1) as f64;
            for k in 0..sasa_max {
                let pos = ((k as f64 / k_m1) * n_m1).round() as usize;
                sasa_mask[pos.min(frame_indices.len() - 1)] = true;
            }
        }
    }

    // Streaming RMSF accumulators (shifted by ref_solute to prevent catastrophic cancellation)
    let res_ca_refs: Vec<(usize, [f64; 3])> = topo
        .residues
        .iter()
        .enumerate()
        .filter_map(|(ri, r)| {
            let ca = r.ca_solute_idx?;
            let o = ca * 3;
            Some((
                ri,
                [
                    f64::from(ref_solute[o]),
                    f64::from(ref_solute[o + 1]),
                    f64::from(ref_solute[o + 2]),
                ],
            ))
        })
        .collect();
    let mut res_dx_sum = vec![[0.0f64; 3]; topo.residues.len()];
    let mut res_dx2_sum = vec![0.0f64; topo.residues.len()];

    // H-bond accumulators: (a_solute_idx, b_solute_idx) -> (sum_dist, count)
    let has_lig_polar = !topo.ligand_polar_indices.is_empty();
    let hbond_cut2 = req.hbond_cutoff_angstrom * req.hbond_cutoff_angstrom;
    let metal_cut2 = req.metal_cutoff_angstrom * req.metal_cutoff_angstrom;
    let mut hbond_accum: BTreeMap<(usize, usize), (f64, usize)> = BTreeMap::new();

    // Metal donor accumulators: metal_solute_idx -> (donor_solute_idx -> (sum, min, max, count))
    let mut metal_cn_series: Vec<Vec<u32>> = vec![Vec::with_capacity(frame_indices.len()); topo.metal_indices.len()];
    let mut metal_donor_accum: Vec<BTreeMap<usize, (f64, f32, f32, usize)>> =
        vec![BTreeMap::new(); topo.metal_indices.len()];
    let candidate_donors: Vec<usize> = topo
        .solute_atoms
        .iter()
        .enumerate()
        .filter_map(|(idx, a)| {
            matches!(a.role, AtomRole::Protein | AtomRole::Nucleic | AtomRole::Ligand)
                .then_some(())
                .and(matches!(a.elem.as_str(), "N" | "O" | "S").then_some(idx))
        })
        .collect();

    let mut frames_out = Vec::with_capacity(frame_indices.len());
    let mut pos_in_list = 0usize;
    let mut sid_accum = InteractionTimelineAccum::new(topo, &ref_solute, frame_indices.len());
    let mut hbond_res_flags = vec![false; topo.residues.len()];
    let mut metal_res_flags = vec![false; topo.residues.len()];

    // Faz B accumulators: aligned Cα coordinates (for PCA/FEL, GROMOS Clustering, DCCM) & DSSP timeline
    let ca_res_indices: Vec<usize> = res_ca_refs.iter().map(|&(ri, _)| ri).collect();
    let mut ca_frames: Vec<Vec<f32>> = if req.compute_advanced_dynamics && ca_res_indices.len() >= 3 {
        Vec::with_capacity(frame_indices.len())
    } else {
        Vec::new()
    };
    let mut dyn_frame_indices: Vec<usize> = Vec::with_capacity(frame_indices.len());
    let mut dyn_frame_times: Vec<f32> = Vec::with_capacity(frame_indices.len());
    let mut dssp_accum = if req.compute_advanced_dynamics {
        Some(DsspTimelineAccum::new(topo, frame_indices.len()))
    } else {
        None
    };
    let total_target_frames = frame_indices.len();

    let mut sum_bb_rmsd = 0.0f64;
    let mut max_bb_rmsd = 0.0f32;
    let mut sum_lig_rmsd = 0.0f64;
    let mut max_lig_rmsd = 0.0f32;
    let mut lig_rmsd_count = 0usize;
    let mut sum_rg = 0.0f64;
    let mut sum_sasa = 0.0f64;
    let mut sasa_count = 0usize;
    let mut sum_buried = 0.0f64;
    let mut buried_count = 0usize;

    let mut frame_idx_map = HashMap::with_capacity(frame_indices.len());
    for (pos, &f_idx) in frame_indices.iter().enumerate() {
        frame_idx_map.insert(f_idx, pos);
    }

    traj.stream_frames(&frame_indices, |raw| {
        let mut coords = topo.slice_solute_coords(&raw.coords_angstrom)?;
        unwrap_pbc_solute_coords(topo, &mut coords, raw.box_angstrom);

        let passes_md_hbond_geom = |ai: usize, bi: usize, frame_coords: &[f32]| -> bool {
            let (da, aa) = da_flags[ai];
            let (db, ab) = da_flags[bi];
            if !((da && ab) || (db && aa)) {
                return false;
            }
            let check_dir = |donor: usize, acc: usize| -> bool {
                let doff = donor * 3;
                let aoff = acc * 3;
                let hs = &polar_bonded_h[donor];
                if !hs.is_empty() {
                    // Explicit-H directional geometry: require at least one covalently bonded H/D
                    // (within <= 1.8 A to reject broken PBC wraps) with D-H...A >= 120 deg (cos <= -0.5).
                    // Note: combined with the outer D...A <= hbond_cutoff_angstrom (default 3.5 A) gate
                    // (similar in angle threshold to gmx hbond / Baker-Hubbard, using a D...A cutoff).
                    for &h_idx in hs {
                        let hoff = h_idx * 3;
                        let hdx = f64::from(frame_coords[doff] - frame_coords[hoff]);
                        let hdy = f64::from(frame_coords[doff + 1] - frame_coords[hoff + 1]);
                        let hdz = f64::from(frame_coords[doff + 2] - frame_coords[hoff + 2]);
                        let hd_len = (hdx * hdx + hdy * hdy + hdz * hdz).sqrt();
                        let hax = f64::from(frame_coords[aoff] - frame_coords[hoff]);
                        let hay = f64::from(frame_coords[aoff + 1] - frame_coords[hoff + 1]);
                        let haz = f64::from(frame_coords[aoff + 2] - frame_coords[hoff + 2]);
                        let ha_len = (hax * hax + hay * hay + haz * haz).sqrt();
                        if hd_len > 1e-6 && hd_len <= 1.8 && ha_len > 1e-6 {
                            let cos_dha = (hdx * hax + hdy * hay + hdz * haz) / (hd_len * ha_len);
                            if cos_dha <= -0.5 {
                                return true;
                            }
                        }
                    }
                    return false;
                }
                let ants = &polar_heavy_antecedents[donor];
                if ants.is_empty() {
                    return true;
                }
                let mut rx = 0.0f64;
                let mut ry = 0.0f64;
                let mut rz = 0.0f64;
                for &r_idx in ants {
                    let ro = r_idx * 3;
                    rx += f64::from(frame_coords[ro] - frame_coords[doff]);
                    ry += f64::from(frame_coords[ro + 1] - frame_coords[doff + 1]);
                    rz += f64::from(frame_coords[ro + 2] - frame_coords[doff + 2]);
                }
                let rlen = (rx * rx + ry * ry + rz * rz).sqrt();
                let ax = f64::from(frame_coords[aoff] - frame_coords[doff]);
                let ay = f64::from(frame_coords[aoff + 1] - frame_coords[doff + 1]);
                let az = f64::from(frame_coords[aoff + 2] - frame_coords[doff + 2]);
                let alen = (ax * ax + ay * ay + az * az).sqrt();
                if rlen <= 1e-6 || alen <= 1e-6 {
                    return true;
                }
                let cos_ang = (rx * ax + ry * ay + rz * az) / (rlen * alen);
                cos_ang <= 0.0
            };
            (da && ab && check_dir(ai, bi)) || (db && aa && check_dir(bi, ai))
        };

        // H-bond count + occupancy (rigid-body invariant: computed on unwrapped PBC frame before Kabsch)
        hbond_res_flags.fill(false);
        metal_res_flags.fill(false);
        let mut hbond_count = 0u32;
        if has_lig_polar {
            for &pi in &topo.protein_polar_indices {
                let po = pi * 3;
                for &li in &topo.ligand_polar_indices {
                    let lo = li * 3;
                    let dx = coords[po] - coords[lo];
                    let dy = coords[po + 1] - coords[lo + 1];
                    let dz = coords[po + 2] - coords[lo + 2];
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if d2 <= hbond_cut2 && passes_md_hbond_geom(pi, li, &coords) {
                        hbond_count += 1;
                        if let Some(ri) = sid_accum.residue_index_for_atom(pi) {
                            hbond_res_flags[ri] = true;
                        }
                        let entry = hbond_accum.entry((pi, li)).or_insert((0.0, 0));
                        entry.0 += f64::from(d2.sqrt());
                        entry.1 += 1;
                    }
                }
            }
        } else {
            // Apo trajectory: non-local protein polar contacts (>= 4 residues apart)
            for (idx_a, &pa) in topo.protein_polar_indices.iter().enumerate() {
                let ra = &topo.solute_atoms[pa];
                let ao = pa * 3;
                for &pb in &topo.protein_polar_indices[idx_a + 1..] {
                    let rb = &topo.solute_atoms[pb];
                    if ra.chain == rb.chain && (ra.res_seq - rb.res_seq).abs() < 4 {
                        continue;
                    }
                    let bo = pb * 3;
                    let dx = coords[ao] - coords[bo];
                    let dy = coords[ao + 1] - coords[bo + 1];
                    let dz = coords[ao + 2] - coords[bo + 2];
                    if dx.abs() > req.hbond_cutoff_angstrom
                        || dy.abs() > req.hbond_cutoff_angstrom
                        || dz.abs() > req.hbond_cutoff_angstrom
                    {
                        continue;
                    }
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if d2 <= hbond_cut2 && passes_md_hbond_geom(pa, pb, &coords) {
                        hbond_count += 1;
                        let entry = hbond_accum.entry((pa, pb)).or_insert((0.0, 0));
                        entry.0 += f64::from(d2.sqrt());
                        entry.1 += 1;
                    }
                }
            }
        }

        // Metal coordination tracking (also marks protein residues bridging metal <-> ligand for SID)
        let mut metal_coord_total = 0u32;
        for (mi, &m_idx) in topo.metal_indices.iter().enumerate() {
            let mo = m_idx * 3;
            let mut cn = 0u32;
            let mut metal_touches_lig = false;
            let mut metal_prot_residues: Vec<usize> = Vec::new();
            for &di in &candidate_donors {
                let d_o = di * 3;
                let dx = coords[mo] - coords[d_o];
                let dy = coords[mo + 1] - coords[d_o + 1];
                let dz = coords[mo + 2] - coords[d_o + 2];
                let d2 = dx * dx + dy * dy + dz * dz;
                if d2 <= metal_cut2 {
                    let dist = d2.sqrt();
                    cn += 1;
                    if topo.solute_atoms[di].role == AtomRole::Ligand {
                        metal_touches_lig = true;
                    } else if let Some(ri) = sid_accum.residue_index_for_atom(di) {
                        metal_prot_residues.push(ri);
                    }
                    let entry = metal_donor_accum[mi]
                        .entry(di)
                        .or_insert((0.0, f32::INFINITY, 0.0, 0));
                    entry.0 += f64::from(dist);
                    entry.1 = entry.1.min(dist);
                    entry.2 = entry.2.max(dist);
                    entry.3 += 1;
                }
            }
            if metal_touches_lig {
                for ri in metal_prot_residues {
                    metal_res_flags[ri] = true;
                }
            }
            metal_cn_series[mi].push(cn);
            metal_coord_total += cn;
        }

        // Maestro-SID 7-class per-residue interaction timeline & water bridges (same unwrapped PBC box frame as raw coords)
        if sid_accum.is_enabled() {
            sid_accum.record_frame(
                topo,
                &coords,
                &raw.coords_angstrom,
                raw.box_angstrom,
                &hbond_res_flags,
                &metal_res_flags,
            );
        }

        if !fit_indices.is_empty() {
            kabsch_transform_in_place(&ref_solute, &mut coords, fit_indices);
        }

        let bb_rmsd = compute_rmsd_subset(&ref_solute, &coords, rmsd_backbone_indices).unwrap_or(0.0);
        let lig_rmsd = compute_rmsd_subset(&ref_solute, &coords, &topo.ligand_indices);
        let rg = compute_mass_weighted_rg_subset(&coords, rg_indices, &solute_masses);

        sum_bb_rmsd += f64::from(bb_rmsd);
        max_bb_rmsd = max_bb_rmsd.max(bb_rmsd);
        if let Some(lr) = lig_rmsd {
            sum_lig_rmsd += f64::from(lr);
            max_lig_rmsd = max_lig_rmsd.max(lr);
            lig_rmsd_count += 1;
        }
        sum_rg += f64::from(rg);

        let mut ca_frame_vec = if req.compute_advanced_dynamics && ca_res_indices.len() >= 3 {
            Vec::with_capacity(ca_res_indices.len() * 3)
        } else {
            Vec::new()
        };
        for &(ri, rref) in &res_ca_refs {
            if let Some(ca) = topo.residues[ri].ca_solute_idx {
                let o = ca * 3;
                let dx = f64::from(coords[o]) - rref[0];
                let dy = f64::from(coords[o + 1]) - rref[1];
                let dz = f64::from(coords[o + 2]) - rref[2];
                res_dx_sum[ri][0] += dx;
                res_dx_sum[ri][1] += dy;
                res_dx_sum[ri][2] += dz;
                res_dx2_sum[ri] += dx * dx + dy * dy + dz * dz;
                if req.compute_advanced_dynamics && ca_res_indices.len() >= 3 {
                    ca_frame_vec.push(coords[o]);
                    ca_frame_vec.push(coords[o + 1]);
                    ca_frame_vec.push(coords[o + 2]);
                }
            }
        }
        if !ca_frame_vec.is_empty() {
            ca_frames.push(ca_frame_vec);
            dyn_frame_indices.push(raw.frame_index);
            dyn_frame_times.push(raw.time_ps);
        }
        if let Some(dssp) = dssp_accum.as_mut() {
            dssp.record_frame(
                raw.frame_index,
                raw.time_ps,
                &coords,
                pos_in_list + 1 >= total_target_frames,
            );
        }

        let (total_sasa, buried_sasa) = if sasa_mask[pos_in_list] {
            let (ts, bs) = compute_protein_sasa_pair(topo, &coords, 1.4);
            sum_sasa += f64::from(ts);
            sasa_count += 1;
            if let Some(b) = bs {
                sum_buried += f64::from(b);
                buried_count += 1;
            }
            (Some(ts), bs)
        } else {
            (None, None)
        };

        frames_out.push(MdFrameMetricPoint {
            frame_index: raw.frame_index,
            step: raw.step,
            time_ps: raw.time_ps,
            backbone_rmsd_angstrom: bb_rmsd,
            ligand_rmsd_angstrom: lig_rmsd,
            rg_angstrom: rg,
            total_sasa_angstrom2: total_sasa,
            buried_sasa_angstrom2: buried_sasa,
            hbond_count,
            metal_coord_count: metal_coord_total,
        });
        pos_in_list += 1;
        Ok(())
    })?;

    let n_analyzed = frames_out.len();
    let n_f64 = n_analyzed as f64;

    let rmsf: Vec<MdRmsfPoint> = topo
        .residues
        .iter()
        .enumerate()
        .filter(|(_, r)| r.ca_solute_idx.is_some())
        .map(|(ri, r)| {
            let mx = res_dx_sum[ri][0] / n_f64;
            let my = res_dx_sum[ri][1] / n_f64;
            let mz = res_dx_sum[ri][2] / n_f64;
            let mean_sq = res_dx2_sum[ri] / n_f64;
            let var = (mean_sq - (mx * mx + my * my + mz * mz)).max(0.0);
            MdRmsfPoint {
                chain: r.chain.clone(),
                res_seq: r.res_seq,
                res_name: r.res_name.clone(),
                code1: r.code1.clone(),
                rmsf_angstrom: var.sqrt() as f32,
                is_pocket: r.is_pocket,
            }
        })
        .collect();

    let mut hbonds: Vec<MdHBondOccupancy> = hbond_accum
        .into_iter()
        .map(|((ai, bi), (dist_sum, count))| {
            let a = &topo.solute_atoms[ai];
            let b = &topo.solute_atoms[bi];
            let partner_label = if has_lig_polar {
                format!("{}:{}:{}", b.res_name, b.chain, b.res_seq)
            } else {
                format!("{} {}:{}", b.res_name, b.chain, b.res_seq)
            };
            MdHBondOccupancy {
                protein_chain: a.chain.clone(),
                protein_res_seq: a.res_seq,
                protein_res_name: a.res_name.clone(),
                protein_atom: a.name.clone(),
                partner_label,
                partner_atom: b.name.clone(),
                is_ligand_contact: has_lig_polar,
                occupancy_pct: ((count as f64 / n_f64) * 100.0) as f32,
                mean_distance_angstrom: (dist_sum / (count.max(1) as f64)) as f32,
                active_frames: count,
                total_frames: n_analyzed,
            }
        })
        .collect();
    hbonds.sort_by(|a, b| {
        b.occupancy_pct
            .total_cmp(&a.occupancy_pct)
            .then_with(|| a.mean_distance_angstrom.total_cmp(&b.mean_distance_angstrom))
    });
    hbonds.truncate(60);

    let metals: Vec<MdMetalCoordinationSeries> = topo
        .metal_indices
        .iter()
        .enumerate()
        .map(|(mi, &m_idx)| {
            let ma = &topo.solute_atoms[m_idx];
            let cn_vec = &metal_cn_series[mi];
            let mean_cn = if cn_vec.is_empty() {
                0.0
            } else {
                cn_vec.iter().map(|&c| f64::from(c)).sum::<f64>() / (cn_vec.len() as f64)
            } as f32;
            let mut donors: Vec<MdMetalDonorOccupancy> = metal_donor_accum[mi]
                .iter()
                .map(|(&di, &(dist_sum, min_d, max_d, count))| {
                    let da = &topo.solute_atoms[di];
                    MdMetalDonorOccupancy {
                        donor_label: format!("{} {}:{}", da.res_name, da.chain, da.res_seq),
                        donor_atom: da.name.clone(),
                        occupancy_pct: ((count as f64 / n_f64) * 100.0) as f32,
                        mean_distance_angstrom: (dist_sum / (count.max(1) as f64)) as f32,
                        min_distance_angstrom: min_d,
                        max_distance_angstrom: max_d,
                    }
                })
                .collect();
            donors.sort_by(|a, b| b.occupancy_pct.total_cmp(&a.occupancy_pct));
            MdMetalCoordinationSeries {
                metal_label: format!("{}:{}:{}", ma.res_name, ma.chain, ma.res_seq),
                element: ma.elem.clone(),
                mean_coord_number: mean_cn,
                coord_numbers: cn_vec.clone(),
                donors,
            }
        })
        .collect();

    let dynamics = if req.compute_advanced_dynamics && !ca_frames.is_empty() {
        compute_dynamics_suite(
            topo,
            &ca_res_indices,
            &dyn_frame_indices,
            &dyn_frame_times,
            &ca_frames,
            req.cluster_cutoff_angstrom,
            req.fel_temperature_k,
        )
    } else {
        crate::dynamics::DynamicsOutput {
            pca_fel: None,
            clustering: None,
            dccm: None,
        }
    };
    let dssp_timeline = dssp_accum.and_then(|d| d.finalize());

    Ok(MdAnalysisReport {
        session_id: session_id.to_string(),
        align_mode: req.align_mode,
        reference_frame: ref_frame,
        analyzed_frames: n_analyzed,
        total_frames: traj.frame_count,
        stride,
        mean_backbone_rmsd_angstrom: (sum_bb_rmsd / n_f64) as f32,
        max_backbone_rmsd_angstrom: max_bb_rmsd,
        mean_ligand_rmsd_angstrom: (lig_rmsd_count > 0)
            .then_some((sum_lig_rmsd / lig_rmsd_count.max(1) as f64) as f32),
        max_ligand_rmsd_angstrom: (lig_rmsd_count > 0).then_some(max_lig_rmsd),
        mean_rg_angstrom: (sum_rg / n_f64) as f32,
        mean_sasa_angstrom2: (sasa_count > 0)
            .then_some((sum_sasa / sasa_count.max(1) as f64) as f32),
        mean_buried_sasa_angstrom2: (buried_count > 0)
            .then_some((sum_buried / buried_count.max(1) as f64) as f32),
        compute_ms: t0.elapsed().as_millis().min(u128::from(u32::MAX)) as u32,
        frames: frames_out,
        rmsf,
        hbonds,
        metals,
        interaction_timeline: sid_accum.finalize(),
        pca_fel: dynamics.pca_fel,
        clustering: dynamics.clustering,
        dccm: dynamics.dccm,
        dssp_timeline,
        start_frame: Some(req.start_frame),
        end_frame: req.end_frame,
        compute_sasa: Some(req.compute_sasa),
        sasa_max_samples: Some(req.sasa_max_samples),
        hbond_cutoff_angstrom: Some(req.hbond_cutoff_angstrom),
        metal_cutoff_angstrom: Some(req.metal_cutoff_angstrom),
        cluster_cutoff_angstrom: Some(req.cluster_cutoff_angstrom),
        fel_temperature_k: Some(req.fel_temperature_k),
        report_revision: None,
    })
}

fn csv_escape(s: &str) -> String {
    if s.contains([',', '"', '\n', '\r']) {
        format!("\"{}\"", s.replace('"', "\"\""))
    } else {
        s.to_string()
    }
}

/// Serializes an [`MdAnalysisReport`] table into RFC-4180 CSV bytes.
pub fn export_md_csv(
    report: &MdAnalysisReport,
    kind: MdExportKind,
) -> (String, String, Vec<u8>) {
    use std::fmt::Write as _;
    let mut out = String::with_capacity(4096);
    let suffix = match kind {
        MdExportKind::TimeSeries => {
            out.push_str(
                "frame_index,step,time_ps,backbone_rmsd_angstrom,ligand_rmsd_angstrom,rg_angstrom,total_sasa_angstrom2,buried_sasa_angstrom2,hbond_count,metal_coord_count\r\n",
            );
            for f in &report.frames {
                let _ = write!(
                    out,
                    "{},{},{:.4},{:.4},{},{:.4},{},{},{},{}\r\n",
                    f.frame_index,
                    f.step,
                    f.time_ps,
                    f.backbone_rmsd_angstrom,
                    f.ligand_rmsd_angstrom.map(|v| format!("{v:.4}")).unwrap_or_default(),
                    f.rg_angstrom,
                    f.total_sasa_angstrom2.map(|v| format!("{v:.2}")).unwrap_or_default(),
                    f.buried_sasa_angstrom2.map(|v| format!("{v:.2}")).unwrap_or_default(),
                    f.hbond_count,
                    f.metal_coord_count,
                );
            }
            "timeseries"
        }
        MdExportKind::Rmsf => {
            out.push_str("chain,res_seq,res_name,code1,rmsf_angstrom,is_pocket\r\n");
            for r in &report.rmsf {
                let _ = write!(
                    out,
                    "{},{},{},{},{:.4},{}\r\n",
                    csv_escape(&r.chain),
                    r.res_seq,
                    csv_escape(&r.res_name),
                    csv_escape(&r.code1),
                    r.rmsf_angstrom,
                    r.is_pocket,
                );
            }
            "rmsf"
        }
        MdExportKind::Contacts => {
            out.push_str(
                "kind,protein_chain,protein_res_seq,protein_res_name,protein_atom,partner_label,partner_atom,is_ligand_contact,occupancy_pct,mean_distance_angstrom,active_frames,total_frames\r\n",
            );
            for h in &report.hbonds {
                let _ = write!(
                    out,
                    "hbond,{},{},{},{},{},{},{},{:.2},{:.3},{},{}\r\n",
                    csv_escape(&h.protein_chain),
                    h.protein_res_seq,
                    csv_escape(&h.protein_res_name),
                    csv_escape(&h.protein_atom),
                    csv_escape(&h.partner_label),
                    csv_escape(&h.partner_atom),
                    h.is_ligand_contact,
                    h.occupancy_pct,
                    h.mean_distance_angstrom,
                    h.active_frames,
                    h.total_frames,
                );
            }
            for m in &report.metals {
                for d in &m.donors {
                    let _ = write!(
                        out,
                        "metal,,,{},{},{},{},,{:.2},{:.3},,\r\n",
                        csv_escape(&m.metal_label),
                        csv_escape(&m.element),
                        csv_escape(&d.donor_label),
                        csv_escape(&d.donor_atom),
                        d.occupancy_pct,
                        d.mean_distance_angstrom,
                    );
                }
            }
            "contacts"
        }
        MdExportKind::InteractionTimeline => {
            out.push_str(
                "residue_key,chain,res_seq,res_name,code1,any_contact_pct,total_fraction,dominant_kind,hbond_pct,hydrophobic_pct,salt_bridge_pct,pi_stacking_pct,halogen_bond_pct,metal_pct,water_bridge_pct,mean_min_distance_angstrom\r\n",
            );
            if let Some(tl) = &report.interaction_timeline {
                for r in &tl.residues {
                    let dom = format!("{:?}", r.dominant_kind).to_ascii_lowercase();
                    let _ = write!(
                        out,
                        "{},{},{},{},{},{:.2},{:.4},{},{:.2},{:.2},{:.2},{:.2},{:.2},{:.2},{:.2},{:.3}\r\n",
                        csv_escape(&r.residue_key),
                        csv_escape(&r.chain),
                        r.res_seq,
                        csv_escape(&r.res_name),
                        csv_escape(&r.code1),
                        r.any_contact_pct,
                        r.total_fraction,
                        dom,
                        r.hbond_pct,
                        r.hydrophobic_pct,
                        r.salt_bridge_pct,
                        r.pi_stacking_pct,
                        r.halogen_bond_pct,
                        r.metal_pct,
                        r.water_bridge_pct,
                        r.mean_min_distance_angstrom,
                    );
                }
            }
            "interaction_timeline"
        }
        MdExportKind::Pca => {
            out.push_str("frame_index,time_ps,pc1_angstrom,pc2_angstrom,pc3_angstrom,cluster_id\r\n");
            if let Some(pca) = &report.pca_fel {
                for f in &pca.frames {
                    let _ = write!(
                        out,
                        "{},{:.4},{:.4},{:.4},{:.4},{}\r\n",
                        f.frame_index, f.time_ps, f.pc1, f.pc2, f.pc3, f.cluster_id
                    );
                }
            }
            "pca_fel"
        }
        MdExportKind::Clusters | MdExportKind::ClusterMedoidsPdb => {
            out.push_str("cluster_id,size,population_pct,medoid_frame_index,medoid_time_ps,mean_intra_rmsd_angstrom\r\n");
            if let Some(cl) = &report.clustering {
                for c in &cl.clusters {
                    let _ = write!(
                        out,
                        "{},{},{:.2},{},{:.4},{:.4}\r\n",
                        c.cluster_id,
                        c.size,
                        c.population_pct,
                        c.medoid_frame_index,
                        c.medoid_time_ps,
                        c.mean_intra_rmsd_angstrom
                    );
                }
            }
            "clusters"
        }
        MdExportKind::Dssp => {
            out.push_str("frame_index,time_ps,helix_pct,sheet_pct,turn_pct,coil_pct\r\n");
            if let Some(dssp) = &report.dssp_timeline {
                for f in &dssp.frame_summaries {
                    let _ = write!(
                        out,
                        "{},{:.4},{:.2},{:.2},{:.2},{:.2}\r\n",
                        f.frame_index, f.time_ps, f.helix_pct, f.sheet_pct, f.turn_pct, f.coil_pct
                    );
                }
            }
            "dssp_timeline"
        }
        MdExportKind::Dccm => {
            out.push_str("res_i_key,res_i_label,res_j_key,res_j_label,correlation\r\n");
            if let Some(dccm) = &report.dccm {
                for p in dccm
                    .top_correlated
                    .iter()
                    .chain(dccm.top_anticorrelated.iter())
                {
                    let _ = write!(
                        out,
                        "{},{},{},{},{:.4}\r\n",
                        csv_escape(&p.res_i_key),
                        csv_escape(&p.res_i_label),
                        csv_escape(&p.res_j_key),
                        csv_escape(&p.res_j_label),
                        p.corr
                    );
                }
            }
            "dccm_pairs"
        }
        MdExportKind::BindingEnergy => {
            out.push_str("frame_index,time_ps,cluster_id,score_kcal_mol,cnn_score,cnn_affinity_pk\r\n");
            "binding_energy"
        }
    };

    let filename = format!("{}_{suffix}.csv", report.session_id);
    (filename, "text/csv; charset=utf-8".to_string(), out.into_bytes())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mass_weighted_rg_differs_from_unweighted_on_unequal_masses() {
        // Light atom (C=12.011) at x=-10, heavy atom (Zn=65.38) at x=+10 -> COM shifts toward Zn, reducing Rg
        let coords = [-10.0_f32, 0.0, 0.0, 10.0, 0.0, 0.0];
        let indices = [0usize, 1usize];
        let masses = [atomic_mass_amu("C"), atomic_mass_amu("ZN")];
        let unweighted = compute_rg_subset(&coords, &indices);
        let weighted = compute_mass_weighted_rg_subset(&coords, &indices, &masses);
        assert!((unweighted - 10.0).abs() < 1e-4);
        let m1 = masses[0];
        let m2 = masses[1];
        let expected_weighted = ((400.0 * m1 * m2) / ((m1 + m2) * (m1 + m2))).sqrt() as f32;
        assert!(
            (weighted - expected_weighted).abs() < 1e-4 && weighted < unweighted,
            "mass-weighted Rg ({weighted}) must match analytical formula ({expected_weighted})"
        );
    }

    #[test]
    fn ks26_hand_verifiable_two_atom_equal_subset_and_invalid_rg_cases() {
        // 1) Exact hand-verifiable unequal-mass two-atom dimer:
        //    m1 = 1.0 at x = 0.0, m2 = 3.0 at x = 4.0 -> COM = (1*0 + 3*4)/4 = 3.0
        //    Rg = sqrt((1*(0-3)^2 + 3*(4-3)^2) / 4) = sqrt((9 + 3)/4) = sqrt(3) = 1.73205080757...
        let coords = [0.0_f32, 0.0, 0.0, 4.0, 0.0, 0.0];
        let rg = compute_mass_weighted_rg_subset_opt(&coords, &[0, 1], &[1.0, 3.0])
            .expect("valid dimer");
        assert!(
            (f64::from(rg) - 3.0_f64.sqrt()).abs() < 1e-6,
            "expected sqrt(3)=1.7320508, got {rg}"
        );

        // 2) Equal-mass dimer matches geometric unweighted Rg identically (d/2 = 2.0)
        let rg_eq = compute_mass_weighted_rg_subset_opt(&coords, &[0, 1], &[12.011, 12.011])
            .expect("valid equal mass dimer");
        let rg_geom = compute_rg_subset(&coords, &[0, 1]);
        assert!((rg_eq - 2.0).abs() < 1e-6);
        assert!((rg_eq - rg_geom).abs() < 1e-6);

        // 3) Non-contiguous subset mapping ignores spectator atoms [0, 2] with extreme coordinates
        let superset = [
            9999.0_f32, -9999.0, 5000.0, // atom 0 (spectator)
            0.0, 0.0, 0.0,               // atom 1 (selected, m=1)
            -8888.0, 7777.0, -6666.0,    // atom 2 (spectator)
            4.0, 0.0, 0.0,               // atom 3 (selected, m=3)
        ];
        let superset_masses = [100.0, 1.0, 200.0, 3.0];
        let rg_sub = compute_mass_weighted_rg_subset_opt(&superset, &[1, 3], &superset_masses)
            .expect("valid subset");
        assert!(
            (f64::from(rg_sub) - 3.0_f64.sqrt()).abs() < 1e-6,
            "subset mapping must isolate [1, 3] cleanly, got {rg_sub}"
        );

        // 4) Empty selection, out-of-bounds index, and non-finite coords return None (never silent 0.0)
        assert_eq!(compute_mass_weighted_rg_subset_opt(&coords, &[], &[1.0, 3.0]), None);
        assert_eq!(compute_mass_weighted_rg_subset_opt(&coords, &[0, 99], &[1.0, 3.0]), None);
        let nan_coords = [f32::NAN, 0.0, 0.0, 4.0, 0.0, 0.0];
        assert_eq!(compute_mass_weighted_rg_subset_opt(&nan_coords, &[0, 1], &[1.0, 3.0]), None);

        // 5) Documented unknown-element mass fallback policy: defaults to Carbon (12.011 amu)
        assert!((atomic_mass_amu("XX") - 12.011).abs() < 1e-9);
    }

    #[test]
    fn ks08_triclinic_dodecahedron_min_image_uses_wigner_seitz_nearest_image() {
        // Exact GROMACS rhombic dodecahedron cell from CA1_comp1_2foy_Rep2 frame 682:
        // a = [83.60, 0, 0], b = [0, 83.60, 0], c = [41.80, 41.80, 59.11] (angles 60, 60, 90 deg).
        // diff = l_com - p_com = [+19.20, +17.67, -30.60] has |diff| = 40.21 A and
        // fractional coords (+0.489, +0.470, -0.518). Naive fractional rounding adds +c,
        // yielding |diff'| = 89.8 A (artifactual 98.49 A RMSD); Wigner-Seitz keeps shift = [0,0,0].
        let box_mat: [f32; 9] = [
            83.60, 0.0, 0.0,
            0.0, 83.60, 0.0,
            41.80, 41.80, 59.11,
        ];
        let diff = [19.20_f64, 17.67, -30.60];
        let shift = min_image_shift_for_box(diff, Some(box_mat)).expect("invertible dodecahedron box");
        let imaged = [diff[0] + shift[0], diff[1] + shift[1], diff[2] + shift[2]];
        let d_raw = (diff[0].powi(2) + diff[1].powi(2) + diff[2].powi(2)).sqrt();
        let d_img = (imaged[0].powi(2) + imaged[1].powi(2) + imaged[2].powi(2)).sqrt();
        assert!(
            d_img <= d_raw + 1e-9,
            "minimum-image distance ({d_img:.3} A) must never exceed raw distance ({d_raw:.3} A)"
        );
        assert!(
            shift[0].abs() < 1e-6 && shift[1].abs() < 1e-6 && shift[2].abs() < 1e-6,
            "expected zero shift for already-nearest image in dodecahedron, got {shift:?}"
        );

        // When a molecule genuinely crosses +c, shifting by -c must recover the short Euclidean vector
        let shifted_diff = [diff[0] + 41.80, diff[1] + 41.80, diff[2] + 59.11];
        let recover = min_image_shift_for_box(shifted_diff, Some(box_mat)).expect("shift");
        let back = [
            shifted_diff[0] + recover[0],
            shifted_diff[1] + recover[1],
            shifted_diff[2] + recover[2],
        ];
        let err = ((back[0] - diff[0]).powi(2)
            + (back[1] - diff[1]).powi(2)
            + (back[2] - diff[2]).powi(2))
        .sqrt();
        assert!(
            err < 1e-3,
            "wrapped triclinic vector should recover nearest image within 1e-3 A, err={err}"
        );
    }

    #[test]
    fn c06_ala_atom_selection_solute_backbone_and_rg_indices_with_and_without_strip_solvent() {
        let pdb = "\
ATOM      1  N   ALA A   1       0.000   0.000   0.000  1.00 20.00           N\n\
ATOM      2  CA  ALA A   1       1.458   0.000   0.000  1.00 20.00           C\n\
ATOM      3  C   ALA A   1       2.009   1.420   0.000  1.00 20.00           C\n\
ATOM      4  O   ALA A   1       1.251   2.390   0.000  1.00 20.00           O\n\
ATOM      5  OXT ALA A   1       3.250   1.500   0.000  1.00 20.00           O\n\
ATOM      6  H   ALA A   1      -0.300  -0.900   0.000  1.00 20.00           H\n\
HETATM    7  O   HOH A 101       8.000   0.000   0.000  1.00 20.00           O\n\
END\n";

        for strip in [true, false] {
            let topo = MdTopology::from_text("c06_ala.pdb", pdb, strip, None)
                .expect("parse C-06 ALA fixture");
            let solute_names: Vec<&str> = topo
                .solute_atoms
                .iter()
                .filter(|a| a.res_name == "ALA")
                .map(|a| a.name.as_str())
                .collect();
            let bb_names: Vec<&str> = topo
                .backbone_indices
                .iter()
                .map(|&i| topo.solute_atoms[i].name.as_str())
                .collect();
            let rg_names: Vec<&str> = rg_selection_indices(&topo)
                .iter()
                .map(|&i| topo.solute_atoms[i].name.as_str())
                .collect();

            // Solute retains explicit H regardless of strip_solvent (solvent stripping removes HOH only).
            assert_eq!(solute_names, vec!["N", "CA", "C", "O", "OXT", "H"], "strip={strip}");
            // Backbone mask keeps N, CA, C, O (excludes C-terminal OXT and H).
            assert_eq!(bb_names, vec!["N", "CA", "C", "O"], "strip={strip}");
            // Standard Rg selection (protein_indices) keeps all heavy protein atoms INCLUDING OXT, EXCLUDING H.
            assert_eq!(rg_names, vec!["N", "CA", "C", "O", "OXT"], "strip={strip}");

            // Solvent stripping controls HOH presence in solute_atoms, not H filtering.
            let has_hoh = topo.solute_atoms.iter().any(|a| a.res_name == "HOH");
            assert_eq!(has_hoh, !strip, "strip={strip} HOH presence");

            // Calculation function itself computes exact mass-weighted Rg over ANY passed index slice:
            // heavy-only rg_selection_indices vs explicit all-atom slice including H must differ cleanly.
            let coords: Vec<f32> = topo
                .solute_atoms
                .iter()
                .flat_map(|a| a.ref_xyz)
                .collect();
            let masses = compute_solute_masses(&topo);
            let rg_heavy = compute_mass_weighted_rg_subset_opt(&coords, rg_selection_indices(&topo), &masses)
                .expect("heavy Rg");
            let all_ala_indices: Vec<usize> = topo
                .solute_atoms
                .iter()
                .enumerate()
                .filter(|(_, a)| a.res_name == "ALA")
                .map(|(i, _)| i)
                .collect();
            let rg_all_atom = compute_mass_weighted_rg_subset_opt(&coords, &all_ala_indices, &masses)
                .expect("all-atom Rg");
            assert!(
                (rg_all_atom - rg_heavy).abs() > 1e-3,
                "calculator must honor passed indices including H when supplied: heavy={rg_heavy}, all={rg_all_atom}"
            );
        }
    }

    #[test]
    fn explicit_h_donor_gating_rejects_acceptor_acceptor_and_verifies_dha_angle() {
        // Explicit-H single-model PDB with:
        //   - GLU A:106 (acceptor-only OE1/OE2, 0 attached H)
        //   - LIG L:200 with:
        //       * O2 (sulfonyl =O acceptor-only, 0 attached H) at 2.80 A from GLU OE1 -> MUST NOT form H-bond!
        //       * N1 (donor with explicit H1 pointing linearly toward GLU OE2 at 2.90 A, angle 180 deg) -> MUST form 100% H-bond!
        //       * N2 (donor with explicit H2 pointing directly AWAY from GLU OE2 at 2.90 A, angle 0 deg) -> MUST NOT form H-bond!
        let pdb = "\
MODEL        1
ATOM      1  N   GLU A 106       0.000   0.000   0.000  1.00 20.00           N
ATOM      2  H   GLU A 106      -0.950   0.000   0.000  1.00 20.00           H
ATOM      3  CA  GLU A 106       1.458   0.000   0.000  1.00 20.00           C
ATOM      4  C   GLU A 106       2.009   1.420   0.000  1.00 20.00           C
ATOM      5  O   GLU A 106       1.251   2.390   0.000  1.00 20.00           O
ATOM      6  CD  GLU A 106       4.000   0.000   0.000  1.00 20.00           C
ATOM      7  OE1 GLU A 106       5.000   0.800   0.000  1.00 20.00           O
ATOM      8  OE2 GLU A 106       5.000  -0.800   0.000  1.00 20.00           O
HETATM    9  S   LIG L 200       8.800   0.800   0.000  1.00 20.00           S
HETATM   10  O2  LIG L 200       7.800   0.800   0.000  1.00 20.00           O
HETATM   11  N1  LIG L 200       7.900  -0.800   0.000  1.00 20.00           N
HETATM   12  H1  LIG L 200       6.900  -0.800   0.000  1.00 20.00           H
HETATM   13  N2  LIG L 200       5.000  -3.700   0.000  1.00 20.00           N
HETATM   14  H2  LIG L 200       5.000  -4.700   0.000  1.00 20.00           H
ENDMDL
END
";
        let topo = MdTopology::from_text("explicit_h_hbond.pdb", pdb, true, Some("LIG"))
            .expect("parse explicit-H fixture");
        let traj = TrajectoryIndex::open_memory(
            "explicit_h_hbond.pdb",
            std::sync::Arc::new(pdb.as_bytes().to_vec()),
        )
        .expect("index explicit-H trajectory");
        let req = kite_proto::MdAnalyzeRequest {
            session_id: "test_explicit_h".to_string(),
            compute_sasa: false,
            compute_advanced_dynamics: false,
            hbond_cutoff_angstrom: 3.5,
            ..Default::default()
        };
        let report = analyze_trajectory("test_explicit_h", &topo, &traj, &req).expect("analyze");
        assert!(
            report
                .hbonds
                .iter()
                .any(|h| h.protein_atom == "OE2" && h.partner_atom == "N1" && h.occupancy_pct > 99.0),
            "linear explicit-H donor N1-H1...OE2 must be detected: {:?}",
            report.hbonds
        );
        assert!(
            !report
                .hbonds
                .iter()
                .any(|h| h.protein_atom == "OE1" && h.partner_atom == "O2"),
            "acceptor-acceptor OE1...O2 (0 attached H) must be rejected: {:?}",
            report.hbonds
        );
        assert!(
            !report
                .hbonds
                .iter()
                .any(|h| h.protein_atom == "OE2" && h.partner_atom == "N2"),
            "pointing-away explicit-H donor N2-H2...OE2 (angle 0 deg < 120 deg) must be rejected: {:?}",
            report.hbonds
        );
    }

    #[test]
    fn explicit_h_boundary_angles_deuterium_cys_charmm_his_partial_h_and_ligand_nonacceptors() {
        // Test 1: Exact 119 deg (reject) vs 121 deg (pass) D-H...A angle + deuterium (D) donor
        //   Place D=(0,0,0), H=(1,0,0), so vector H->D is (-1,0,0).
        //   Place A = H + 2.0 * (cos(180-theta), sin(180-theta), 0):
        //     theta = 119 deg -> cos_dha = -cos(61 deg) = -0.4848 > -0.5 -> REJECT
        //     theta = 121 deg -> cos_dha = -cos(59 deg) = -0.5150 <= -0.5 -> PASS
        //   Check D...A distance: for theta=121 deg, |A-D| = sqrt((1 + 2*cos(59))^2 + (2*sin(59))^2) = 2.66 A <= 3.5 A.
        let run_angle_case = |theta_deg: f64, h_elem: &str| -> bool {
            let alpha = (180.0 - theta_deg).to_radians();
            let ax = 1.0 + 2.0 * alpha.cos();
            let ay = 2.0 * alpha.sin();
            let pdb = format!(
                "\
MODEL        1
ATOM      1  N   GLU A 106      -5.000   0.000   0.000  1.00 20.00           N
ATOM      2  H   GLU A 106      -5.950   0.000   0.000  1.00 20.00           H
ATOM      3  CA  GLU A 106      -3.500   0.000   0.000  1.00 20.00           C
ATOM      4  OE1 GLU A 106    {ax:8.3}{ay:8.3}   0.000  1.00 20.00           O
HETATM    5  N1  LIG L 200       0.000   0.000   0.000  1.00 20.00           N
HETATM    6  H1  LIG L 200       1.000   0.000   0.000  1.00 20.00          {h_elem:>2}
ENDMDL
END
"
            );
            let topo = MdTopology::from_text("ang.pdb", &pdb, true, Some("LIG")).unwrap();
            let traj = TrajectoryIndex::open_memory(
                "ang.pdb",
                std::sync::Arc::new(pdb.as_bytes().to_vec()),
            )
            .unwrap();
            let req = kite_proto::MdAnalyzeRequest {
                session_id: "ang".to_string(),
                compute_sasa: false,
                compute_advanced_dynamics: false,
                hbond_cutoff_angstrom: 3.5,
                ..Default::default()
            };
            let rep = analyze_trajectory("ang", &topo, &traj, &req).unwrap();
            rep.hbonds
                .iter()
                .any(|h| h.protein_atom == "OE1" && h.partner_atom == "N1")
        };
        assert!(!run_angle_case(119.0, "H"), "119 deg must be rejected");
        assert!(run_angle_case(121.0, "H"), "121 deg must pass");
        assert!(run_angle_case(121.0, "D"), "deuterium D donor at 121 deg must pass");

        // Test 2: CYS SG-HG donor (S-H bond 1.34 A) + CHARMM HSD + partial-H isolation +
        //         ligand sulfonyl S and neutral amide N rejected as acceptors!
        let pdb2 = "\
MODEL        1
ATOM      1  N   CYS A  10      -3.000   0.000   0.000  1.00 20.00           N
ATOM      2  H   CYS A  10      -3.950   0.000   0.000  1.00 20.00           H
ATOM      3  CA  CYS A  10      -1.500   0.000   0.000  1.00 20.00           C
ATOM      4  CB  CYS A  10      -1.000   1.400   0.000  1.00 20.00           C
ATOM      5  SG  CYS A  10       0.000   0.000   0.000  1.00 20.00           S
ATOM      6  HG  CYS A  10       1.340   0.000   0.000  1.00 20.00           H
ATOM      7  N   SER A  20      10.000   0.000   0.000  1.00 20.00           N
ATOM      8  CA  SER A  20      11.500   0.000   0.000  1.00 20.00           C
ATOM      9  CB  SER A  20      12.000   1.400   0.000  1.00 20.00           C
ATOM     10  OG  SER A  20      13.400   1.400   0.000  1.00 20.00           O
ATOM     11  N   HSD A  30      20.000   0.000   0.000  1.00 20.00           N
ATOM     12  H   HSD A  30      20.000  -1.000   0.000  1.00 20.00           H
ATOM     13  CA  HSD A  30      21.400   0.000   0.000  1.00 20.00           C
ATOM     14  ND1 HSD A  30      22.000   2.000   0.000  1.00 20.00           N
ATOM     15  HD1 HSD A  30      22.000   3.000   0.000  1.00 20.00           H
ATOM     16  N   THR A  40      30.000   0.000   0.000  1.00 20.00           N
ATOM     17  H   THR A  40      30.000   1.000   0.000  1.00 20.00           H
ATOM     18  CA  THR A  40      31.500   0.000   0.000  1.00 20.00           C
HETATM   19  O1  LIG L 200       3.200   0.000   0.000  1.00 20.00           O
HETATM   20  C1  LIG L 200       4.450   0.000   0.000  1.00 20.00           C
HETATM   21  O2  LIG L 200      16.200   1.400   0.000  1.00 20.00           O
HETATM   22  S1  LIG L 200      30.000   3.000   0.000  1.00 20.00           S
HETATM   23  OS1 LIG L 200      31.400   3.400   0.000  1.00 20.00           O
HETATM   24  OS2 LIG L 200      28.600   3.400   0.000  1.00 20.00           O
HETATM   25  CA1 LIG L 200      22.000   6.000   0.000  1.00 20.00           C
HETATM   26  OA1 LIG L 200      23.220   6.000   0.000  1.00 20.00           O
HETATM   27  NA1 LIG L 200      21.300   4.900   0.000  1.00 20.00           N
HETATM   28  HA1 LIG L 200      20.300   4.900   0.000  1.00 20.00           H
HETATM   29  HA2 LIG L 200      21.800   4.000   0.000  1.00 20.00           H
ENDMDL
END
";
        let topo2 = MdTopology::from_text("chem.pdb", pdb2, true, Some("LIG")).unwrap();
        let traj2 = TrajectoryIndex::open_memory(
            "chem.pdb",
            std::sync::Arc::new(pdb2.as_bytes().to_vec()),
        )
        .unwrap();
        let req2 = kite_proto::MdAnalyzeRequest {
            session_id: "chem".to_string(),
            compute_sasa: false,
            compute_advanced_dynamics: false,
            hbond_cutoff_angstrom: 3.5,
            ..Default::default()
        };
        let rep2 = analyze_trajectory("chem", &topo2, &traj2, &req2).unwrap();
        assert!(
            rep2.hbonds
                .iter()
                .any(|h| h.protein_atom == "SG" && h.partner_atom == "O1"),
            "CYS SG-HG (1.34 A) must donate to LIG O1: {:?}",
            rep2.hbonds
        );
        assert!(
            rep2.hbonds
                .iter()
                .any(|h| h.protein_atom == "OG" && h.partner_atom == "O2"),
            "unhydrogenated SER A:20 must fall back per-residue and still donate to LIG O2: {:?}",
            rep2.hbonds
        );
        assert!(
            !rep2
                .hbonds
                .iter()
                .any(|h| h.protein_atom == "N" && h.partner_atom == "S1"),
            "oxidized sulfonyl S1 must be rejected as H-bond acceptor: {:?}",
            rep2.hbonds
        );
        assert!(
            !rep2
                .hbonds
                .iter()
                .any(|h| h.protein_atom == "ND1" && h.partner_atom == "NA1"),
            "neutral amide NA1 must be rejected as H-bond acceptor (and protonated HSD ND1-HD1 cannot accept): {:?}",
            rep2.hbonds
        );

        // Test 3: H-free HSD NE2 (non-donor!), H-free ligand amide N (non-acceptor!),
        //         mixed CYS-CYX disulfide suppression, planar [nH] rejection vs pyramidal
        //         sulfonamide NH2 preservation, oxonium O rejection, and multi-instance ligand isolation.
        let pdb3 = "\
MODEL        1
ATOM      1  N   HSD A  10       0.000   0.000   0.000  1.00 20.00           N
ATOM      2  CA  HSD A  10       1.458   0.000   0.000  1.00 20.00           C
ATOM      3  CB  HSD A  10       2.000   1.400   0.000  1.00 20.00           C
ATOM      4  NE2 HSD A  10       3.000   2.000   0.000  1.00 20.00           N
ATOM      5  N   CYS A  20      10.000   0.000   0.000  1.00 20.00           N
ATOM      6  CA  CYS A  20      11.458   0.000   0.000  1.00 20.00           C
ATOM      7  CB  CYS A  20      12.000   1.400   0.000  1.00 20.00           C
ATOM      8  SG  CYS A  20      13.000   2.000   0.000  1.00 20.00           S
ATOM      9  N   CYX A  21      16.000   0.000   0.000  1.00 20.00           N
ATOM     10  CA  CYX A  21      16.000   1.458   0.000  1.00 20.00           C
ATOM     11  CB  CYX A  21      15.500   2.000   0.000  1.00 20.00           C
ATOM     12  SG  CYX A  21      15.050   2.000   0.000  1.00 20.00           S
ATOM     13  N   THR A  30      25.000   0.000   0.000  1.00 20.00           N
ATOM     14  H   THR A  30      25.000   1.000   0.000  1.00 20.00           H
ATOM     15  CA  THR A  30      26.458   0.000   0.000  1.00 20.00           C
ATOM     16  N   THR A  40      35.000   0.000   0.000  1.00 20.00           N
ATOM     17  H   THR A  40      35.000   1.000   0.000  1.00 20.00           H
ATOM     18  CA  THR A  40      36.458   0.000   0.000  1.00 20.00           C
ATOM     19  N   THR A  50      45.000   0.000   0.000  1.00 20.00           N
ATOM     20  H   THR A  50      45.000   1.000   0.000  1.00 20.00           H
ATOM     21  CA  THR A  50      46.458   0.000   0.000  1.00 20.00           C
ATOM     22  N   THR A  60      55.000   0.000   0.000  1.00 20.00           N
ATOM     23  H   THR A  60      55.000   1.000   0.000  1.00 20.00           H
ATOM     24  CA  THR A  60      56.458   0.000   0.000  1.00 20.00           C
HETATM   25  CA0 LIG L 200       3.000   6.000   0.000  1.00 20.00           C
HETATM   26  OA0 LIG L 200       4.230   6.000   0.000  1.00 20.00           O
HETATM   27  NA0 LIG L 200       3.000   4.800   0.000  1.00 20.00           N
HETATM   28  O1  LIG L 200      13.000   4.900   0.000  1.00 20.00           O
HETATM   29  C1  LIG L 200      13.000   6.200   0.000  1.00 20.00           C
HETATM   30  NP1 LIG L 201      25.000   3.000   0.000  1.00 20.00           N
HETATM   31  CP1 LIG L 201      23.800   3.693   0.000  1.00 20.00           C
HETATM   32  CP2 LIG L 201      26.200   3.693   0.000  1.00 20.00           C
HETATM   33  HP1 LIG L 201      25.000   1.990   0.000  1.00 20.00           H
HETATM   34  NS1 LIG L 201      35.000   3.000   0.000  1.00 20.00           N
HETATM   35  SS1 LIG L 201      35.000   4.300   1.050  1.00 20.00           S
HETATM   36  HS1 LIG L 201      34.150   3.350  -0.450  1.00 20.00           H
HETATM   37  HS2 LIG L 201      35.850   3.350  -0.450  1.00 20.00           H
HETATM   38  OX1 LIG L 201      45.000   3.000   0.000  1.00 20.00           O
HETATM   39  HX1 LIG L 201      45.800   3.500   0.000  1.00 20.00           H
HETATM   40  HX2 LIG L 201      44.200   3.500   0.000  1.00 20.00           H
HETATM   41  HX3 LIG L 201      45.000   3.000   0.980  1.00 20.00           H
HETATM   42  OC2 LIG L 202      55.000   3.000   0.000  1.00 20.00           O
HETATM   43  CC2 LIG L 202      55.000   4.350   0.000  1.00 20.00           C
ENDMDL
END
";
        let topo3 = MdTopology::from_text("edge.pdb", pdb3, true, Some("LIG")).unwrap();
        let traj3 = TrajectoryIndex::open_memory(
            "edge.pdb",
            std::sync::Arc::new(pdb3.as_bytes().to_vec()),
        )
        .unwrap();
        let req3 = kite_proto::MdAnalyzeRequest {
            session_id: "edge".to_string(),
            compute_sasa: false,
            compute_advanced_dynamics: false,
            hbond_cutoff_angstrom: 3.5,
            ..Default::default()
        };
        let rep3 = analyze_trajectory("edge", &topo3, &traj3, &req3).unwrap();
        // H-free HSD NE2 cannot donate, and H-free ligand amide NA0 cannot accept:
        // Wait: NA0 (unhydrogenated) COULD donate to HSD NE2 (acceptor!), so test HSD NE2 vs acceptor-only O!
        assert!(
            !rep3
                .hbonds
                .iter()
                .any(|h| h.protein_atom == "SG" && h.partner_atom == "O1"),
            "mixed CYS-CYX disulfide SG (d=2.05 A) must be suppressed: {:?}",
            rep3.hbonds
        );
        assert!(
            !rep3
                .hbonds
                .iter()
                .any(|h| h.protein_res_seq == 30 && h.partner_atom == "NP1"),
            "planar trivalent pyrrole-like NP1 (360 deg) must be rejected as acceptor: {:?}",
            rep3.hbonds
        );
        assert!(
            rep3
                .hbonds
                .iter()
                .any(|h| h.protein_res_seq == 40 && h.partner_atom == "NS1"),
            "pyramidal sp3 sulfonamide NS1 must remain H-bond acceptor: {:?}",
            rep3.hbonds
        );
        assert!(
            !rep3
                .hbonds
                .iter()
                .any(|h| h.protein_res_seq == 50 && h.partner_atom == "OX1"),
            "oxonium OX1 (total_deg=3) must be rejected as acceptor: {:?}",
            rep3.hbonds
        );
        assert!(
            rep3
                .hbonds
                .iter()
                .any(|h| h.protein_res_seq == 60 && h.partner_atom == "OC2"),
            "separate unhydrogenated ligand instance L:202 must remain unaffected by L:201 H: {:?}",
            rep3.hbonds
        );

        // Test 4: H-free HSD NE2 vs carbonyl O (acceptor-only) -> must NOT donate!
        //         H-free ligand amide NA0 vs THR N-H (donor-only) -> must NOT accept!
        let pdb4 = "\
MODEL        1
ATOM      1  N   HSD A  10       0.000   0.000   0.000  1.00 20.00           N
ATOM      2  CA  HSD A  10       1.458   0.000   0.000  1.00 20.00           C
ATOM      3  NE2 HSD A  10       3.000   2.000   0.000  1.00 20.00           N
ATOM      4  N   THR A  20      20.000   0.000   0.000  1.00 20.00           N
ATOM      5  H   THR A  20      20.000   1.000   0.000  1.00 20.00           H
ATOM      6  CA  THR A  20      21.458   0.000   0.000  1.00 20.00           C
HETATM    7  O1  LIG L 200       3.000   4.800   0.000  1.00 20.00           O
HETATM    8  C1  LIG L 200       3.000   6.020   0.000  1.00 20.00           C
HETATM    9  C2  LIG L 200       1.700   6.700   0.000  1.00 20.00           C
HETATM   10  H1  LIG L 200       0.800   6.100   0.000  1.00 20.00           H
HETATM   11  H2  LIG L 200       1.700   7.750   0.000  1.00 20.00           H
HETATM   12  CA0 LIG L 201      20.000   4.330   0.000  1.00 20.00           C
HETATM   13  OA0 LIG L 201      21.065   4.945   0.000  1.00 20.00           O
HETATM   14  NA0 LIG L 201      20.000   3.000   0.000  1.00 20.00           N
ENDMDL
END
";
        let topo4 = MdTopology::from_text("hsd_amide.pdb", pdb4, true, Some("LIG")).unwrap();
        let traj4 = TrajectoryIndex::open_memory(
            "hsd_amide.pdb",
            std::sync::Arc::new(pdb4.as_bytes().to_vec()),
        )
        .unwrap();
        let rep4 = analyze_trajectory("hsd_amide", &topo4, &traj4, &req3).unwrap();
        assert!(
            !rep4
                .hbonds
                .iter()
                .any(|h| h.protein_atom == "NE2" && h.partner_atom == "O1"),
            "H-free HSD NE2 must NOT donate to acceptor-only carbonyl O1: {:?}",
            rep4.hbonds
        );
        assert!(
            !rep4
                .hbonds
                .iter()
                .any(|h| h.protein_atom == "N" && h.partner_atom == "NA0"),
            "H-free ligand amide NA0 must NOT accept from THR N-H: {:?}",
            rep4.hbonds
        );
    }
}
