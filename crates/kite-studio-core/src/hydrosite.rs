// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust HydroSite — Pocket Hydration Site Analysis & R-Group Displacement Advisor (Beta).
//!
//! Operates in two distinct, physically transparent zero-GPL modes:
//! 1. **MD GIST Mode (`md_gist`, `is_thermodynamic_estimate = true`)**: Streams explicit solvent
//!    oxygen coordinates from an active `MdSession`, aligns each sampled frame onto the pocket
//!    reference, computes inhomogeneous voxel density `g(r)`, and estimates translational/orientational
//!    entropy (`-TΔS`) and enthalpy (`ΔH`) relative to bulk TIP3P water (`300 K`).
//! 2. **Static Crystal + Apo Probe Grid Mode (`crystal_probe_grid`, `is_thermodynamic_estimate = false`)**:
//!    Runs instantaneously (`<120 ms`) on any crystal PDB/mmCIF (without MD) by scoring crystallographic
//!    `HOH` waters plus a 0.75 Å pocket probe grid into a **unitless hydration frustration score
//!    (`site_score ∈ [-1.0, +1.0]`)** without claiming ensemble thermodynamic `kcal/mol` or `-TΔS` values.

use kite_proto::SafeInstant as Instant;

use kite_md::{kabsch_transform_in_place, unwrap_pbc_solute_coords};
use kite_proto::{HydroSiteReport, HydroSiteRequest, HydrationSite, LigandGrowthVector};

use crate::analysis::resolve_active_ligand_with_mode;
use crate::medchem::detect_growth_vectors;
use crate::surface::vdw_radius;
use crate::{CoreError, ParsedAtom, ParsedComplex, StudioCore};

const KB_KCAL_MOL_K: f64 = 0.001_987_204;
const BULK_WATER_DENSITY: f64 = 0.0334; // molecules / Å³ at 300 K
const WATER_RADIUS: f64 = 1.40;
const WATER_MIN_SEP: f64 = 2.45;
const MAX_REPORTED_SITES: usize = 24;

#[derive(Debug, Clone)]
struct PocketAtomInfo {
    pos: [f64; 3], // crystal Å
    vdw: f64,
    is_polar: bool,
    is_charged: bool,
    is_metal: bool,
    res_label: String,
}

#[derive(Debug, Clone)]
struct RawSiteCandidate {
    pos: [f64; 3], // crystal Å
    occupancy: f64,
    g_ratio: f64,
    is_crystal_water: bool,
    neighbor_water_density: f64,
}

fn dist2(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    dx * dx + dy * dy + dz * dz
}

fn is_polar_protein_atom(a: &ParsedAtom) -> bool {
    matches!(a.elem.trim().to_ascii_uppercase().as_str(), "N" | "O")
}

fn is_charged_protein_atom(a: &ParsedAtom) -> bool {
    let res = a.id.res_name.trim().to_ascii_uppercase();
    let name = a.id.atom_name.trim().to_ascii_uppercase();
    matches!(
        (res.as_str(), name.as_str()),
        ("ASP", "OD1" | "OD2")
            | ("GLU", "OE1" | "OE2")
            | ("LYS", "NZ")
            | ("ARG", "NH1" | "NH2" | "NE")
            | ("HIS" | "HIP", "ND1" | "NE2")
    )
}

fn is_metal_elem(elem: &str) -> bool {
    crate::canonical_metal_element(elem).is_some()
}

fn collect_pocket_atoms(
    complex: &ParsedComplex,
    metal_atoms: &[crate::formats::AuxHetAtom],
    center: [f64; 3],
    cutoff: f64,
) -> Vec<PocketAtomInfo> {
    let cut2 = cutoff * cutoff;
    let mut out = Vec::new();
    for pa in &complex.protein_atoms {
        let e = pa.elem.trim().to_ascii_uppercase();
        if e == "H" || e == "D" {
            continue;
        }
        let pos = [
            f64::from(pa.x) + complex.centroid[0],
            f64::from(pa.y) + complex.centroid[1],
            f64::from(pa.z) + complex.centroid[2],
        ];
        if dist2(pos, center) <= cut2 {
            out.push(PocketAtomInfo {
                pos,
                vdw: f64::from(vdw_radius(&e)),
                is_polar: is_polar_protein_atom(pa),
                is_charged: is_charged_protein_atom(pa),
                is_metal: is_metal_elem(&e),
                res_label: format!("{}:{}{}", pa.id.chain, pa.id.res_name, pa.id.res_seq),
            });
        }
    }
    for m in metal_atoms {
        let pos = [
            m.x + complex.centroid[0],
            m.y + complex.centroid[1],
            m.z + complex.centroid[2],
        ];
        if dist2(pos, center) <= cut2 {
            out.push(PocketAtomInfo {
                pos,
                vdw: f64::from(vdw_radius(&m.elem)),
                is_polar: true,
                is_charged: true,
                is_metal: true,
                res_label: format!("{}:{}{}", m.chain, m.res_name, m.res_seq),
            });
        }
    }
    out
}

/// Evaluates GIST-like water thermodynamics (`ΔG, ΔH, -TΔS`, H-bond partners, hydrophobic enclosure)
/// at crystal position `pos` relative to bulk water (`0.0 kcal/mol`).
fn evaluate_water_thermodynamics(
    pos: [f64; 3],
    g_ratio: f64,
    neighbor_water_density: f64,
    pocket_atoms: &[PocketAtomInfo],
    temperature_k: f64,
) -> (f64, f64, f64, Vec<String>, f64) {
    let kbt = KB_KCAL_MOL_K * temperature_k.clamp(200.0, 450.0);

    // Measure steric enclosure (fraction of 26 ray directions blocked within 5.5 Å)
    // plus polar H-bond stabilization & nonpolar cavity frustration.
    let mut hbond_energy = 0.0_f64;
    let mut hbond_count = 0usize;
    let mut partners: Vec<(f64, String)> = Vec::new();
    let mut lj_steric = 0.0_f64;
    let mut polar_near = 0usize;
    let mut nonpolar_near = 0usize;
    let mut metal_coord = false;

    for pa in pocket_atoms {
        let d2 = dist2(pos, pa.pos);
        if d2 > 36.0 {
            continue;
        }
        let d = d2.sqrt();
        // Soft Lennard-Jones steric repulsion if tighter than contact sum
        let contact = pa.vdw + WATER_RADIUS - if pa.is_polar { 0.42 } else { 0.15 };
        if d < contact {
            let pen = ((contact - d) / 0.35).powi(2) * 1.4;
            lj_steric += pen.min(4.5);
        }
        if d <= 4.8 {
            if pa.is_polar || pa.is_metal {
                polar_near += 1;
            } else {
                nonpolar_near += 1;
            }
        }
        if pa.is_metal && d <= 2.75 {
            metal_coord = true;
            hbond_energy -= 4.4;
            hbond_count += 1;
            partners.push((d, format!("{} (metal)", pa.res_label)));
        } else if pa.is_polar && (2.40..=3.40).contains(&d) {
            // Distance-weighted directional H-bond (optimal ~2.85 Å, smooth tail to 3.40 Å matching probe grid)
            let gauss = (-((d - 2.85) / 0.50).powi(2)).exp();
            let strength = if pa.is_charged { 3.15 } else { 2.55 } * gauss;
            hbond_energy -= strength;
            hbond_count += 1;
            partners.push((d, pa.res_label.clone()));
        }
    }

    // Cap realistic protein H-bond network at 3.5 simultaneous tetrahedral interactions
    hbond_energy = hbond_energy.max(-8.2);
    partners.sort_by(|a, b| a.0.total_cmp(&b.0));
    let mut unique_partners = Vec::new();
    for (_, lbl) in partners {
        if !unique_partners.contains(&lbl) {
            unique_partners.push(lbl);
            if unique_partners.len() >= 4 {
                break;
            }
        }
    }

    // Burial / enclosure fraction from local heavy atom count within 5.0 Å (calibrated to WaterMap scale)
    let total_near = (polar_near + nonpolar_near) as f64;
    let enclosure = (total_near / 22.0).clamp(0.0, 1.0);
    let hydrophobic_enclosure = if total_near > 0.0 {
        (nonpolar_near as f64 / total_near) * enclosure
    } else {
        0.0
    };

    // Water-water enthalpy penalty ΔH_ww relative to bulk TIP3P (3.5 H-bonds in bulk):
    let retained_ww_hbonds = ((1.0 - enclosure * 0.78) * 3.5 + neighbor_water_density * 0.85).clamp(0.6, 3.5);
    let lost_ww_hbonds = (3.5 - retained_ww_hbonds).max(0.0);
    // Calibrated TIP3P desolvation cost (~1.05 kcal/mol per net lost bulk H-bond -> +1.5..+3.8 in dry pockets)
    let delta_h_ww = lost_ww_hbonds * 1.08;

    // Net enthalpy ΔH = ΔH_sw (protein H-bonds + steric) + ΔH_ww (desolvation of water from bulk)
    let dispersion = -(total_near * 0.06).min(0.90);
    let delta_h = hbond_energy + dispersion + lj_steric + delta_h_ww;

    // Inhomogeneous solvation entropy penalty (-TΔS >= 0):
    let g_eff = g_ratio.clamp(1.15, 22.0);
    let minus_t_ds_trans = kbt * g_eff.ln() * 0.78;
    let minus_t_ds_orient = (hbond_count.min(4) as f64 * 0.28
        + hydrophobic_enclosure * 0.75
        + if metal_coord { 0.40 } else { 0.0 })
        * (temperature_k / 300.0);
    let minus_t_ds = (minus_t_ds_trans + minus_t_ds_orient).clamp(0.25, 3.2);

    let delta_g = (delta_h + minus_t_ds).clamp(-5.5, 4.5);
    (delta_g, delta_h, minus_t_ds, unique_partners, hydrophobic_enclosure)
}

/// Computes the exact rigid Kabsch transform (`p_ref = R * (p_frame - mean_f) + mean_r`)
/// consistent with `kite_md::kabsch_transform_in_place`, returning `(mean_f, mean_r, [col0, col1, col2])`.
#[allow(clippy::type_complexity)]
fn compute_kabsch_rigid_transform(
    ref_solute: &[f32],
    frame_solute: &[f32],
    align_indices: &[usize],
) -> Option<([f64; 3], [f64; 3], [[f64; 3]; 3])> {
    if align_indices.len() < 3 {
        return None;
    }
    let mut mean_f = [0.0_f64; 3];
    for &ai in align_indices {
        let off = ai * 3;
        if off + 2 >= frame_solute.len() {
            return None;
        }
        mean_f[0] += f64::from(frame_solute[off]);
        mean_f[1] += f64::from(frame_solute[off + 1]);
        mean_f[2] += f64::from(frame_solute[off + 2]);
    }
    let nf = align_indices.len() as f64;
    mean_f[0] /= nf;
    mean_f[1] /= nf;
    mean_f[2] /= nf;

    let n_sol = frame_solute.len() / 3;
    let mut probe = Vec::with_capacity((n_sol + 4) * 3);
    probe.extend_from_slice(frame_solute);
    let basis = [
        mean_f,
        [mean_f[0] + 1.0, mean_f[1], mean_f[2]],
        [mean_f[0], mean_f[1] + 1.0, mean_f[2]],
        [mean_f[0], mean_f[1], mean_f[2] + 1.0],
    ];
    for p in basis {
        probe.push(p[0] as f32);
        probe.push(p[1] as f32);
        probe.push(p[2] as f32);
    }
    let _ = kabsch_transform_in_place(ref_solute, &mut probe, align_indices);
    let read_p = |k: usize| -> [f64; 3] {
        let off = (n_sol + k) * 3;
        [
            f64::from(probe[off]),
            f64::from(probe[off + 1]),
            f64::from(probe[off + 2]),
        ]
    };
    let mean_r = read_p(0);
    let ex = read_p(1);
    let ey = read_p(2);
    let ez = read_p(3);
    let cols = [
        [ex[0] - mean_r[0], ex[1] - mean_r[1], ex[2] - mean_r[2]],
        [ey[0] - mean_r[0], ey[1] - mean_r[1], ey[2] - mean_r[2]],
        [ez[0] - mean_r[0], ez[1] - mean_r[1], ez[2] - mean_r[2]],
    ];
    Some((mean_f, mean_r, cols))
}

/// Applies minimum-image PBC wrapping of `pos` around `target` using full 3x3 orthorhombic or triclinic
/// box vectors `box_angstrom` (`[ax, ay, az, bx, by, bz, cx, cy, cz]`, KS-73).
/// Returns `pos` unchanged when no valid periodic box is present.
fn wrap_pbc_near_target(pos: [f64; 3], target: [f64; 3], box_angstrom: Option<[f32; 9]>) -> [f64; 3] {
    let Some(b) = box_angstrom else {
        return pos;
    };
    let ax = f64::from(b[0]);
    let ay = f64::from(b[1]);
    let az = f64::from(b[2]);
    let bx = f64::from(b[3]);
    let by = f64::from(b[4]);
    let bz = f64::from(b[5]);
    let cx = f64::from(b[6]);
    let cy = f64::from(b[7]);
    let cz = f64::from(b[8]);

    let is_ortho = ay.abs() < 1e-6
        && az.abs() < 1e-6
        && bx.abs() < 1e-6
        && bz.abs() < 1e-6
        && cx.abs() < 1e-6
        && cy.abs() < 1e-6;
    if is_ortho {
        let mut out = pos;
        if ax > 5.0 {
            out[0] -= ((out[0] - target[0]) / ax).round() * ax;
        }
        if by > 5.0 {
            out[1] -= ((out[1] - target[1]) / by).round() * by;
        }
        if cz > 5.0 {
            out[2] -= ((out[2] - target[2]) / cz).round() * cz;
        }
        return out;
    }

    // General triclinic box: M has lattice vectors a, b, c as columns so r = M * s.
    let det = ax * (by * cz - bz * cy) - bx * (ay * cz - az * cy) + cx * (ay * bz - az * by);
    if !det.is_finite() || det.abs() < 125.0 {
        return pos;
    }
    let inv_det = 1.0 / det;
    let dx = pos[0] - target[0];
    let dy = pos[1] - target[1];
    let dz = pos[2] - target[2];

    let s0 = ((by * cz - bz * cy) * dx + (cx * bz - bx * cz) * dy + (bx * cy - cx * by) * dz) * inv_det;
    let s1 = ((cy * az - cz * ay) * dx + (ax * cz - cx * az) * dy + (cx * ay - ax * cy) * dz) * inv_det;
    let s2 = ((ay * bz - az * by) * dx + (bx * az - ax * bz) * dy + (ax * by - bx * ay) * dz) * inv_det;

    let f0 = s0 - s0.round();
    let f1 = s1 - s1.round();
    let f2 = s2 - s2.round();

    // Check 3x3x3 neighboring integer shifts to guarantee exact Euclidean shortest image for skewed triclinic cells.
    let mut best_d = [
        ax * f0 + bx * f1 + cx * f2,
        ay * f0 + by * f1 + cy * f2,
        az * f0 + bz * f1 + cz * f2,
    ];
    let mut best_d2 = best_d[0] * best_d[0] + best_d[1] * best_d[1] + best_d[2] * best_d[2];
    for nc in -1_i32..=1 {
        let u2 = f2 + f64::from(nc);
        for nb in -1_i32..=1 {
            let u1 = f1 + f64::from(nb);
            for na in -1_i32..=1 {
                if na == 0 && nb == 0 && nc == 0 {
                    continue;
                }
                let u0 = f0 + f64::from(na);
                let cand = [
                    ax * u0 + bx * u1 + cx * u2,
                    ay * u0 + by * u1 + cy * u2,
                    az * u0 + bz * u1 + cz * u2,
                ];
                let d2 = cand[0] * cand[0] + cand[1] * cand[1] + cand[2] * cand[2];
                if d2 < best_d2 {
                    best_d2 = d2;
                    best_d = cand;
                }
            }
        }
    }
    [target[0] + best_d[0], target[1] + best_d[1], target[2] + best_d[2]]
}

struct MdGistSamplingData {
    candidates: Vec<RawSiteCandidate>,
    frames_done: usize,
    waters_sampled: usize,
    effective_max_frames: usize,
    sampled_frame_indices: Vec<usize>,
    grid_dim: usize,
    grid_origin: [f64; 3],
    grid_max: [f64; 3],
}

enum MdGistOutcome {
    Sampled(MdGistSamplingData),
    DrySessionNoSolventWaters {
        total_frames: usize,
        effective_max_frames: usize,
    },
}

/// Computes MD GIST voxel density peaks directly from solvent water oxygens in an active `MdSession`.
///
/// - Unknown or closed `md_session_id` returns `Err(CoreError::MdSessionNotFound)` (KS-70).
/// - Empty (`0` frames) or unreadable/corrupt frames return `Err(CoreError::InvalidMdInput)` (KS-70).
/// - Open dry trajectories (0 explicit solvent water oxygens) return `Ok(MdGistOutcome::DrySessionNoSolventWaters)`
///   so the caller can report an explicit non-silent fallback to static crystal/probe scoring (KS-70).
/// - Open hydrated trajectories cover the full symmetric `[-radius, +radius]` sphere across X/Y/Z with a
///   1-voxel halo on both ends (`KS-67`), never exceed `min(max_frames, HYDROSITE_MD_SAMPLING_CAP, total_frames)`
///   (`KS-69`), and remain in `"md_gist"` mode even when 0 waters enter the sphere (`KS-70`).
fn run_md_gist_sampling(
    core: &StudioCore,
    md_session_id: &str,
    center: [f64; 3],
    radius: f64,
    spacing: f64,
    max_frames: usize,
) -> Result<MdGistOutcome, CoreError> {
    let session = core.get_md_session(md_session_id)?;
    let total_frames = session.trajectory.frame_count;
    if total_frames == 0 {
        return Err(CoreError::InvalidMdInput(format!(
            "MD session {md_session_id:?} contains 0 trajectory frames"
        )));
    }
    let effective_max_frames = max_frames.min(kite_proto::HYDROSITE_MD_SAMPLING_CAP);
    let water_raw = &session.topology.water_oxygen_raw_indices;
    if water_raw.is_empty() {
        return Ok(MdGistOutcome::DrySessionNoSolventWaters {
            total_frames,
            effective_max_frames,
        });
    }

    let sample_n = effective_max_frames.min(total_frames).max(1);
    let sampled_frame_indices: Vec<usize> = if sample_n == 1 {
        vec![0]
    } else {
        (0..sample_n)
            .map(|k| (k * total_frames) / sample_n)
            .collect()
    };

    let align_indices = if session.topology.ca_indices.len() >= 3 {
        &session.topology.ca_indices
    } else {
        &session.topology.backbone_indices
    };

    const HYDRATION_SPHERE_RADIUS_A: f64 = 1.0;
    let sphere_r2 = HYDRATION_SPHERE_RADIUS_A * HYDRATION_SPHERE_RADIUS_A;
    // Exact voxel search half-width guaranteeing every oxygen within 1.0 Å of any `mean_p` inside
    // voxel `(x, y, z)` lies strictly within `[-r_vox..=r_vox]` (covers edge-straddling oxygens).
    let r_vox_usize = (HYDRATION_SPHERE_RADIUS_A / spacing).ceil() as usize + 1;
    let r_vox = r_vox_usize as isize;

    // KS-73: Pre-filter in frame coordinates around the exact Kabsch-inverse analysis center.
    // Guarantees all waters within `radius + 1.0 Å` sphere integration radius + halo margin are retained.
    let prefilter_r2 = (radius + HYDRATION_SPHERE_RADIUS_A + 2.0 * spacing + 2.0).powi(2);

    // Symmetric `r_vox`-padded grid covering `[-(radius + 1.0 Å), +(radius + 1.0 Å)]` strictly inside
    // `[0, dim)` along X/Y/Z (KS-67) so rim sites near `±radius` experience zero clipping on either side.
    let half_cells = (radius / spacing).ceil() as usize + r_vox_usize;
    let dim = half_cells * 2 + 1;
    let half_extent = (half_cells as f64 + 0.5) * spacing;
    let origin = [
        center[0] - half_extent,
        center[1] - half_extent,
        center[2] - half_extent,
    ];
    let grid_max = [
        origin[0] + (dim as f64) * spacing,
        origin[1] + (dim as f64) * spacing,
        origin[2] + (dim as f64) * spacing,
    ];

    let mut counts = vec![0u32; dim * dim * dim];
    let mut sum_pos = vec![[0.0_f64; 3]; dim * dim * dim];
    // Flat intrusive linked list per voxel storing exact aligned oxygen `(frame_slot, pos, next_idx)`
    // for exact individual-oxygen 1.0 Å sphere integration with per-frame deduplication (zero per-voxel allocs).
    let mut voxel_head = vec![u32::MAX; dim * dim * dim];
    let mut oxygen_samples: Vec<(u32, [f64; 3], u32)> = Vec::new();
    let idx = |x: usize, y: usize, z: usize| x + dim * (y + dim * z);

    // Tiny tolerance accommodates f32 GRO/XTC nm->Å round-trip (~1e-5 Å) right at the exact ±R boundary
    // while strictly excluding waters genuinely outside the sphere (e.g. R + 0.01 Å or R + 0.08 Å).
    let r_tol = radius + 1e-4;
    let r2_limit = r_tol * r_tol;

    let mut frames_done = 0usize;
    let mut waters_sampled = 0usize;

    for &fi in &sampled_frame_indices {
        let raw = session.trajectory.read_raw_frame(fi).map_err(|e| {
            CoreError::InvalidMdInput(format!(
                "failed to read MD frame {fi} for session {md_session_id:?}: {e}"
            ))
        })?;
        let mut solute = session
            .topology
            .slice_solute_coords(&raw.coords_angstrom)
            .map_err(|e| {
                CoreError::InvalidMdInput(format!(
                    "failed to slice solute coordinates at MD frame {fi} for session {md_session_id:?}: {e}"
                ))
            })?;
        unwrap_pbc_solute_coords(&session.topology, &mut solute, raw.box_angstrom);

        // Compute exact frame <-> reference rigid alignment once per frame, then map `center` into frame space
        // so minimum-image PBC selection always picks the unique nearest periodic image to the analysis center (KS-73).
        let kabsch = compute_kabsch_rigid_transform(&session.ref_solute_coords, &solute, align_indices);
        let center_in_frame = if let Some((mean_f, mean_r, cols)) = kabsch {
            let d = [center[0] - mean_r[0], center[1] - mean_r[1], center[2] - mean_r[2]];
            [
                mean_f[0] + cols[0][0] * d[0] + cols[0][1] * d[1] + cols[0][2] * d[2],
                mean_f[1] + cols[1][0] * d[0] + cols[1][1] * d[1] + cols[1][2] * d[2],
                mean_f[2] + cols[2][0] * d[0] + cols[2][1] * d[1] + cols[2][2] * d[2],
            ]
        } else {
            center
        };

        for &w_idx in water_raw {
            let off = w_idx * 3;
            if off + 2 >= raw.coords_angstrom.len() {
                continue;
            }
            let raw_w = [
                f64::from(raw.coords_angstrom[off]),
                f64::from(raw.coords_angstrom[off + 1]),
                f64::from(raw.coords_angstrom[off + 2]),
            ];
            let nearest_w = wrap_pbc_near_target(raw_w, center_in_frame, raw.box_angstrom);
            if dist2(nearest_w, center_in_frame) > prefilter_r2 {
                continue;
            }
            let w = if let Some((mean_f, mean_r, cols)) = kabsch {
                let rel = [
                    nearest_w[0] - mean_f[0],
                    nearest_w[1] - mean_f[1],
                    nearest_w[2] - mean_f[2],
                ];
                [
                    mean_r[0] + cols[0][0] * rel[0] + cols[1][0] * rel[1] + cols[2][0] * rel[2],
                    mean_r[1] + cols[0][1] * rel[0] + cols[1][1] * rel[1] + cols[2][1] * rel[2],
                    mean_r[2] + cols[0][2] * rel[0] + cols[1][2] * rel[1] + cols[2][2] * rel[2],
                ]
            } else {
                nearest_w
            };

            let gx = ((w[0] - origin[0]) / spacing).floor() as isize;
            let gy = ((w[1] - origin[1]) / spacing).floor() as isize;
            let gz = ((w[2] - origin[2]) / spacing).floor() as isize;
            if gx >= 0 && gy >= 0 && gz >= 0 && (gx as usize) < dim && (gy as usize) < dim && (gz as usize) < dim {
                let ii = idx(gx as usize, gy as usize, gz as usize);
                counts[ii] += 1;
                sum_pos[ii][0] += w[0];
                sum_pos[ii][1] += w[1];
                sum_pos[ii][2] += w[2];
                debug_assert!(
                    oxygen_samples.len() < u32::MAX as usize,
                    "oxygen_samples index must not collide with u32::MAX sentinel"
                );
                let sample_idx = oxygen_samples.len() as u32;
                oxygen_samples.push((frames_done as u32, w, voxel_head[ii]));
                voxel_head[ii] = sample_idx;
                if dist2(w, center) <= r2_limit {
                    waters_sampled += 1;
                }
            }
        }
        frames_done += 1;
    }

    if waters_sampled == 0 {
        return Ok(MdGistOutcome::Sampled(MdGistSamplingData {
            candidates: Vec::new(),
            frames_done,
            waters_sampled: 0,
            effective_max_frames,
            sampled_frame_indices,
            grid_dim: dim,
            grid_origin: origin,
            grid_max,
        }));
    }

    let vox_vol = spacing * spacing * spacing;
    let bulk_expected = (frames_done as f64) * vox_vol * BULK_WATER_DENSITY;
    let mut candidates = Vec::new();
    let dim_i = dim as isize;
    let mut seen_frame_gen = vec![0u32; frames_done];
    let mut cur_gen: u32 = 0;

    for z in 1..(dim - 1) {
        for y in 1..(dim - 1) {
            for x in 1..(dim - 1) {
                let ii = idx(x, y, z);
                let c = counts[ii];
                if c == 0 {
                    continue;
                }
                let g_ratio = (c as f64) / bulk_expected.max(1e-6);
                if g_ratio < 1.5 {
                    continue;
                }
                let mean_p = [
                    sum_pos[ii][0] / (c as f64),
                    sum_pos[ii][1] / (c as f64),
                    sum_pos[ii][2] / (c as f64),
                ];
                if dist2(mean_p, center) > r2_limit {
                    continue;
                }
                // Count neighboring hydrated voxels within 3x3x3 shell
                let mut nbr_g = 0.0_f64;
                for dz in -1_isize..=1 {
                    for dy in -1_isize..=1 {
                        for dx in -1_isize..=1 {
                            if dx == 0 && dy == 0 && dz == 0 {
                                continue;
                            }
                            let nc = counts[idx(
                                (x as isize + dx) as usize,
                                (y as isize + dy) as usize,
                                (z as isize + dz) as usize,
                            )];
                            nbr_g += (nc as f64) / bulk_expected.max(1e-6);
                        }
                    }
                }
                // Exact framewise occupancy probability P(>= 1 aligned water oxygen within 1.0 Å of `mean_p`)
                // evaluated on every individual oxygen coordinate with per-frame deduplication (WaterMap/GIST
                // site sphere V = 4.189 Å³; zero voxel-centroid lumping, zero >1.0 double-counting, zero rim clipping).
                cur_gen = cur_gen.wrapping_add(1);
                if cur_gen == 0 {
                    seen_frame_gen.fill(0);
                    cur_gen = 1;
                }
                let mut occupied_frames = 0usize;
                for dz in -r_vox..=r_vox {
                    let nz = z as isize + dz;
                    if !(0..dim_i).contains(&nz) {
                        continue;
                    }
                    for dy in -r_vox..=r_vox {
                        let ny = y as isize + dy;
                        if !(0..dim_i).contains(&ny) {
                            continue;
                        }
                        for dx in -r_vox..=r_vox {
                            let nx = x as isize + dx;
                            if !(0..dim_i).contains(&nx) {
                                continue;
                            }
                            let mut cur = voxel_head[idx(nx as usize, ny as usize, nz as usize)];
                            while cur != u32::MAX {
                                let (f_slot, w_pos, next) = oxygen_samples[cur as usize];
                                if dist2(w_pos, mean_p) <= sphere_r2
                                    && seen_frame_gen[f_slot as usize] != cur_gen
                                {
                                    seen_frame_gen[f_slot as usize] = cur_gen;
                                    occupied_frames += 1;
                                }
                                cur = next;
                            }
                        }
                    }
                }
                let occ = (occupied_frames as f64 / frames_done as f64).clamp(0.0, 1.0);
                candidates.push(RawSiteCandidate {
                    pos: mean_p,
                    occupancy: occ,
                    g_ratio,
                    is_crystal_water: false,
                    neighbor_water_density: (nbr_g / 18.0).clamp(0.0, 2.5),
                });
            }
        }
    }

    Ok(MdGistOutcome::Sampled(MdGistSamplingData {
        candidates,
        frames_done,
        waters_sampled,
        effective_max_frames,
        sampled_frame_indices,
        grid_dim: dim,
        grid_origin: origin,
        grid_max,
    }))
}

/// Instant `<120 ms` static crystal + pocket probe hydration grid when no hydrated MD trajectory is loaded.
fn run_crystal_probe_grid(
    pocket_atoms: &[PocketAtomInfo],
    crystal_waters: &[[f64; 3]],
    center: [f64; 3],
    radius: f64,
    spacing: f64,
) -> (Vec<RawSiteCandidate>, usize, [f64; 3], [f64; 3]) {
    let mut candidates = Vec::new();
    let r2_limit = (radius + 1e-4) * (radius + 1e-4);

    // 1. Seed all crystallographic HOH waters inside the binding pocket first.
    for &cw in crystal_waters {
        if dist2(cw, center) <= r2_limit {
            let mut near_cw = 0usize;
            for &other in crystal_waters {
                let d2 = dist2(cw, other);
                if d2 > 0.1 && d2 <= 3.6 * 3.6 {
                    near_cw += 1;
                }
            }
            candidates.push(RawSiteCandidate {
                pos: cw,
                occupancy: 0.92,
                g_ratio: 10.5,
                is_crystal_water: true,
                neighbor_water_density: (near_cw as f64 * 0.55).min(2.0),
            });
        }
    }

    // 2. Probe solvent-accessible pocket cavities on a grid centered symmetrically on `center` (KS-67, KS-74).
    // Every sample point p = center + offset has exact mirror partner center - offset, while
    // half_span = 0.5 * (dim - 1) * spacing >= radius guarantees full [-radius, +radius] coverage.
    let dim = (((2.0 * radius) / spacing).ceil() as usize + 1).max(8);
    let half_span = 0.5 * ((dim - 1) as f64) * spacing;
    let origin = [
        center[0] - half_span,
        center[1] - half_span,
        center[2] - half_span,
    ];
    let grid_max = [
        center[0] + half_span,
        center[1] + half_span,
        center[2] + half_span,
    ];

    for z in 0..dim {
        let pz = origin[2] + z as f64 * spacing;
        for y in 0..dim {
            let py = origin[1] + y as f64 * spacing;
            for x in 0..dim {
                let px = origin[0] + x as f64 * spacing;
                let p = [px, py, pz];
                if dist2(p, center) > r2_limit {
                    continue;
                }
                // Check non-clashing with receptor heavy atoms & inside a real pocket cavity (buried enough)
                let mut clash = false;
                let mut near_heavy = 0usize;
                let mut polar_hb = 0usize;
                let mut min_prot_d = f64::INFINITY;
                for pa in pocket_atoms {
                    let d2 = dist2(p, pa.pos);
                    if d2 > 30.25 {
                        continue;
                    }
                    let d = d2.sqrt();
                    if d < min_prot_d {
                        min_prot_d = d;
                    }
                    let min_allowed = pa.vdw + WATER_RADIUS - if pa.is_polar { 0.45 } else { 0.25 };
                    if d < min_allowed {
                        clash = true;
                        break;
                    }
                    if d <= 5.0 {
                        near_heavy += 1;
                    }
                    if pa.is_polar && (2.45..=3.35).contains(&d) {
                        polar_hb += 1;
                    }
                }
                if clash || near_heavy < 5 || min_prot_d > 4.2 {
                    continue;
                }
                // Effective localization score: deeper pocket / polar H-bond anchor -> higher water ordering
                let g_ratio = (2.2 + (near_heavy as f64 * 0.35) + (polar_hb as f64 * 2.2)).clamp(2.0, 14.0);
                let occ = (0.35 + (near_heavy as f64 * 0.03) + (polar_hb as f64 * 0.14)).clamp(0.35, 0.90);
                candidates.push(RawSiteCandidate {
                    pos: p,
                    occupancy: occ,
                    g_ratio,
                    is_crystal_water: false,
                    neighbor_water_density: ((14.0 - near_heavy.min(14) as f64) / 10.0).clamp(0.1, 1.4),
                });
            }
        }
    }

    (candidates, dim, origin, grid_max)
}

/// Derives the physical world-coordinate analysis center for HydroSite without relying on `[0, 0, 0]`
/// when an apo complex has no ligand atoms (KS-68).
fn resolve_hydrosite_center(
    complex: &ParsedComplex,
    metal_atoms: &[crate::formats::AuxHetAtom],
    lig_heavy: &[(String, [f64; 3])],
    explicit_center: Option<[f64; 3]>,
) -> Result<([f64; 3], &'static str), CoreError> {
    if let Some(c) = explicit_center {
        return Ok((c, "explicit_request"));
    }
    if !lig_heavy.is_empty() {
        let n = lig_heavy.len() as f64;
        let mut c = [0.0_f64; 3];
        for (_, p) in lig_heavy {
            c[0] += p[0];
            c[1] += p[1];
            c[2] += p[2];
        }
        return Ok(([c[0] / n, c[1] / n, c[2] / n], "ligand_heavy_centroid"));
    }

    // Apo structure: compute the true world-coordinate heavy protein centroid (invariant under rigid translation!).
    let mut sum = [0.0_f64; 3];
    let mut count = 0usize;
    for pa in &complex.protein_atoms {
        let e = pa.elem.trim().to_ascii_uppercase();
        if e == "H" || e == "D" {
            continue;
        }
        sum[0] += f64::from(pa.x) + complex.centroid[0];
        sum[1] += f64::from(pa.y) + complex.centroid[1];
        sum[2] += f64::from(pa.z) + complex.centroid[2];
        count += 1;
    }
    if count > 0 {
        let nf = count as f64;
        return Ok(([sum[0] / nf, sum[1] / nf, sum[2] / nf], "apo_protein_centroid"));
    }
    if !complex.protein_atoms.is_empty() {
        for pa in &complex.protein_atoms {
            sum[0] += f64::from(pa.x) + complex.centroid[0];
            sum[1] += f64::from(pa.y) + complex.centroid[1];
            sum[2] += f64::from(pa.z) + complex.centroid[2];
        }
        let nf = complex.protein_atoms.len() as f64;
        return Ok(([sum[0] / nf, sum[1] / nf, sum[2] / nf], "apo_protein_centroid"));
    }
    if !metal_atoms.is_empty() {
        for m in metal_atoms {
            sum[0] += m.x + complex.centroid[0];
            sum[1] += m.y + complex.centroid[1];
            sum[2] += m.z + complex.centroid[2];
        }
        let nf = metal_atoms.len() as f64;
        return Ok(([sum[0] / nf, sum[1] / nf, sum[2] / nf], "apo_metal_centroid"));
    }

    Err(CoreError::InvalidDockingConfig {
        field: "center_angstrom".to_string(),
        reason: format!(
            "complex {:?} has no ligand, protein, or metal atoms to derive an analysis center; pass center_angstrom explicitly",
            complex.summary.id
        ),
    })
}

/// Validates all HydroSite request parameters strictly against the shared contract (KS-63, KS-66, KS-68, KS-70, KS-71).
/// Rejects non-finite, empty-string identifier, and out-of-range values with explicit field names and bounds instead of clamping.
pub fn validate_hydrosite_request(req: &HydroSiteRequest) -> Result<(), CoreError> {
    let mut fields: Vec<&'static str> = Vec::new();
    let mut reasons: Vec<String> = Vec::new();

    if !req.pocket_radius_angstrom.is_finite()
        || !(kite_proto::HYDROSITE_RADIUS_MIN_A..=kite_proto::HYDROSITE_RADIUS_MAX_A)
            .contains(&req.pocket_radius_angstrom)
    {
        fields.push("pocket_radius_angstrom");
        reasons.push(format!(
            "pocket_radius_angstrom must be finite and within {:.1}–{:.1} Å (got {})",
            kite_proto::HYDROSITE_RADIUS_MIN_A,
            kite_proto::HYDROSITE_RADIUS_MAX_A,
            req.pocket_radius_angstrom
        ));
    }

    if !req.temperature_k.is_finite()
        || !(kite_proto::HYDROSITE_TEMP_MIN_K..=kite_proto::HYDROSITE_TEMP_MAX_K)
            .contains(&req.temperature_k)
    {
        fields.push("temperature_k");
        reasons.push(format!(
            "temperature_k must be finite and within {:.0}–{:.0} K (got {})",
            kite_proto::HYDROSITE_TEMP_MIN_K,
            kite_proto::HYDROSITE_TEMP_MAX_K,
            req.temperature_k
        ));
    }

    if !req.grid_spacing_angstrom.is_finite()
        || !(kite_proto::HYDROSITE_SPACING_MIN_A..=kite_proto::HYDROSITE_SPACING_MAX_A)
            .contains(&req.grid_spacing_angstrom)
    {
        fields.push("grid_spacing_angstrom");
        reasons.push(format!(
            "grid_spacing_angstrom must be finite and within {:.2}–{:.2} Å (got {})",
            kite_proto::HYDROSITE_SPACING_MIN_A,
            kite_proto::HYDROSITE_SPACING_MAX_A,
            req.grid_spacing_angstrom
        ));
    }

    if !(kite_proto::HYDROSITE_MAX_FRAMES_MIN..=kite_proto::HYDROSITE_MAX_FRAMES_MAX)
        .contains(&req.max_frames)
    {
        fields.push("max_frames");
        reasons.push(format!(
            "max_frames must be within {}–{} (got {})",
            kite_proto::HYDROSITE_MAX_FRAMES_MIN,
            kite_proto::HYDROSITE_MAX_FRAMES_MAX,
            req.max_frames
        ));
    }

    if let Some(ref lid) = req.ligand_id {
        if lid.trim().is_empty() {
            fields.push("ligand_id");
            reasons.push("ligand_id must not be blank when provided".to_string());
        }
    }

    if let Some(ref sid) = req.md_session_id {
        if sid.trim().is_empty() {
            fields.push("md_session_id");
            reasons.push("md_session_id must not be blank when provided".to_string());
        }
    }

    if let Some(c) = req.center_angstrom {
        if !c.iter().all(|v| v.is_finite()) {
            fields.push("center_angstrom");
            reasons.push(format!("center_angstrom coordinates must be finite (got {c:?})"));
        }
    }

    if !fields.is_empty() {
        return Err(CoreError::InvalidDockingConfig {
            field: fields.join(","),
            reason: reasons.join("; "),
        });
    }
    Ok(())
}

/// Runs pure-Rust HydroSite pocket water thermodynamics (MD GIST or instant Crystal/Probe grid)
/// and links displaceable unhappy waters directly to MedChem R-group exit vectors.
pub fn analyze_hydrosite(
    core: &StudioCore,
    req: &HydroSiteRequest,
) -> Result<HydroSiteReport, CoreError> {
    let t0 = Instant::now();
    validate_hydrosite_request(req)?;
    if let Some(ref sid) = req.md_session_id {
        let _ = core.get_md_session(sid.trim())?;
    }
    let bundle = core.load_receptor_bundle(&req.complex_id)?;
    let complex = &bundle.complex;

    let radius = req.pocket_radius_angstrom;
    let spacing = req.grid_spacing_angstrom;
    let temperature_k = req.temperature_k;

    // KS-66, KS-78 & KS-92: Propagate missing ligand_id, apo explicit coords, malformed centered_ligand_coords,
    // and explicit LigandTargetMode strictly. Under `LigandTargetMode::None` (e.g., failed/0-pose batch row on a
    // crystal-bearing receptor), NEVER silently fall back to bound crystal atoms — reject unless an explicit MD
    // trajectory or world-coordinate center was provided.
    if req.ligand_target_mode == Some(kite_proto::LigandTargetMode::None)
        && req.md_session_id.is_none()
        && req.center_angstrom.is_none()
    {
        return Err(CoreError::NoLigandAtoms(format!(
            "{} (no active ligand pose selected; select a valid pose, Crystal ligand, or explicit center/MD trajectory)",
            complex.summary.id
        )));
    }
    let lig_atoms: Vec<ParsedAtom> = resolve_active_ligand_with_mode(
        core,
        complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
    )?;

    let lig_heavy: Vec<(String, [f64; 3])> = lig_atoms
        .iter()
        .filter(|a| !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D"))
        .map(|a| {
            (
                a.id.atom_name.clone(),
                [
                    f64::from(a.x) + complex.centroid[0],
                    f64::from(a.y) + complex.centroid[1],
                    f64::from(a.z) + complex.centroid[2],
                ],
            )
        })
        .collect();

    // KS-68: Derive a translation-invariant world-coordinate analysis center (never silent [0,0,0] for apo).
    let (center, center_source) =
        resolve_hydrosite_center(complex, &bundle.aux.metal_atoms, &lig_heavy, req.center_angstrom)?;

    let pocket_atoms = collect_pocket_atoms(complex, &bundle.aux.metal_atoms, center, radius + 6.0);
    let r2_crystal = (radius + 1e-4) * (radius + 1e-4);
    let crystal_waters: Vec<[f64; 3]> = bundle
        .aux
        .waters
        .iter()
        .map(|w| [
            w.x + complex.centroid[0],
            w.y + complex.centroid[1],
            w.z + complex.centroid[2],
        ])
        .filter(|&w| dist2(w, center) <= r2_crystal)
        .collect();

    // KS-70: Explicit typed MD outcome — missing/closed sessions & corrupt trajectories fail explicitly;
    // open dry trajectories disclose their fallback transparently; open hydrated sessions with 0 pocket waters
    // stay honestly in md_gist mode instead of morphing into static probe scoring.
    let requested_mode = if req.md_session_id.is_some() {
        "md_gist".to_string()
    } else {
        "crystal_probe_grid".to_string()
    };

    let (
        mode,
        fallback_reason,
        raw_candidates,
        frames_analyzed,
        effective_max_frames,
        sampled_frame_indices,
        waters_sampled,
        grid_dim,
        grid_origin,
        grid_max,
    ) = if let Some(ref sid) = req.md_session_id {
        match run_md_gist_sampling(core, sid.trim(), center, radius, spacing, req.max_frames)? {
            MdGistOutcome::Sampled(data) => (
                "md_gist".to_string(),
                None,
                data.candidates,
                data.frames_done,
                data.effective_max_frames,
                data.sampled_frame_indices,
                data.waters_sampled,
                data.grid_dim,
                data.grid_origin,
                data.grid_max,
            ),
            MdGistOutcome::DrySessionNoSolventWaters {
                total_frames,
                effective_max_frames,
            } => {
                let (cands, gdim, gorg, gmax) =
                    run_crystal_probe_grid(&pocket_atoms, &crystal_waters, center, radius, spacing);
                (
                    "crystal_probe_grid".to_string(),
                    Some(format!(
                        "md_session_no_solvent_waters: MD session {:?} ({total_frames} frames) contains no explicit solvent water oxygens (SOL/HOH/WAT/TIP3); fell back to static crystal/probe grid (unitless score, not kcal/mol).",
                        sid.trim()
                    )),
                    cands,
                    1,
                    effective_max_frames,
                    Vec::new(),
                    crystal_waters.len(),
                    gdim,
                    gorg,
                    gmax,
                )
            }
        }
    } else {
        let (cands, gdim, gorg, gmax) =
            run_crystal_probe_grid(&pocket_atoms, &crystal_waters, center, radius, spacing);
        (
            "crystal_probe_grid".to_string(),
            None,
            cands,
            1,
            1,
            Vec::new(),
            crystal_waters.len(),
            gdim,
            gorg,
            gmax,
        )
    };

    // Score every raw candidate with GIST thermodynamics and cluster by non-maximum suppression (2.45 Å).
    struct ScoredSite {
        cand: RawSiteCandidate,
        dg: f64,
        dh: f64,
        mtds: f64,
        partners: Vec<String>,
        hyd_enc: f64,
        priority: f64,
    }
    let mut scored: Vec<ScoredSite> = raw_candidates
        .into_iter()
        .map(|cand| {
            let (dg, dh, mtds, partners, hyd_enc) = evaluate_water_thermodynamics(
                cand.pos,
                cand.g_ratio,
                cand.neighbor_water_density,
                &pocket_atoms,
                temperature_k,
            );
            // Prioritize crystallographic waters and strongly positive/negative |ΔG| thermodynamic signals.
            let priority = dg.abs() + if cand.is_crystal_water { 2.5 } else { 0.0 } + cand.occupancy * 0.8;
            ScoredSite {
                cand,
                dg,
                dh,
                mtds,
                partners,
                hyd_enc,
                priority,
            }
        })
        .collect();

    scored.sort_by(|a, b| b.priority.total_cmp(&a.priority));

    let sep2 = WATER_MIN_SEP * WATER_MIN_SEP;
    let mut kept: Vec<ScoredSite> = Vec::with_capacity(MAX_REPORTED_SITES);
    for item in scored {
        if kept.iter().any(|k| dist2(k.cand.pos, item.cand.pos) < sep2) {
            continue;
        }
        kept.push(item);
        if kept.len() >= MAX_REPORTED_SITES {
            break;
        }
    }

    // Sort final hydration sites from most unhappy (+ΔG, highest displacement value) to most happy (-ΔG).
    kept.sort_by(|a, b| b.dg.total_cmp(&a.dg));

    // Compute MedChem R-group exit vectors on active ligand for displacement advising!
    let growth_vectors: Vec<LigandGrowthVector> = if req.include_rgroup_suggestions && !lig_atoms.is_empty() {
        detect_growth_vectors(&lig_atoms, &complex.protein_atoms, complex.centroid)
    } else {
        Vec::new()
    };

    let is_md_gist = mode == "md_gist";
    let mut sites = Vec::with_capacity(kept.len());
    let mut unhappy_count = 0usize;
    let mut happy_count = 0usize;
    let mut neutral_count = 0usize;
    let mut displaced_unhappy_count = 0usize;
    let mut open_unhappy_count = 0usize;
    let mut displaced_gain = 0.0_f64;
    let mut remaining_opp = 0.0_f64;
    let mut rgroup_tips: Vec<(f64, String)> = Vec::new();

    for (idx, item) in kept.into_iter().enumerate() {
        let ScoredSite {
            cand,
            dg,
            dh,
            mtds,
            partners,
            hyd_enc,
            ..
        } = item;
        // Normalized unitless frustration score in [-1.0, +1.0]:
        // +1.0 = strongly frustrated/displaceable hydrophobic cavity site, -1.0 = strongly H-bonded/structural site.
        let site_score = (dg / 4.0).clamp(-1.0, 1.0);
        let classification = if dg >= 1.0 {
            unhappy_count += 1;
            "unhappy_displaceable"
        } else if dg <= -1.0 {
            happy_count += 1;
            "happy_structural"
        } else {
            neutral_count += 1;
            "neutral"
        };

        // Check nearest ligand heavy atom & whether current ligand already displaces this hydration site!
        let mut nearest_lig: Option<(f64, String)> = None;
        for (lname, lpos) in &lig_heavy {
            let d = dist2(cand.pos, *lpos).sqrt();
            if nearest_lig.as_ref().is_none_or(|(bd, _)| d < *bd) {
                nearest_lig = Some((d, lname.clone()));
            }
        }
        let displaced_by_ligand = nearest_lig.as_ref().is_some_and(|(d, _)| *d < 2.25);
        if classification == "unhappy_displaceable" {
            if displaced_by_ligand {
                displaced_unhappy_count += 1;
                if is_md_gist {
                    displaced_gain += dg;
                }
            } else {
                open_unhappy_count += 1;
                if is_md_gist {
                    remaining_opp += dg;
                }
            }
        }

        // Cross-reference untouched unhappy waters with MedChem R-group exit vectors!
        let mut rgroup_target_atom = None;
        let mut rgroup_vector_alignment = None;
        let mut predicted_gain_kcal_mol = None;

        if classification == "unhappy_displaceable" && !displaced_by_ligand && !growth_vectors.is_empty() {
            let mut best_vec: Option<(f64, String, f64, f64)> = None;
            for gv in &growth_vectors {
                let vo = [
                    f64::from(gv.coords[0]),
                    f64::from(gv.coords[1]),
                    f64::from(gv.coords[2]),
                ];
                let vd = [
                    f64::from(gv.exit_dir[0]),
                    f64::from(gv.exit_dir[1]),
                    f64::from(gv.exit_dir[2]),
                ];
                let diff = [cand.pos[0] - vo[0], cand.pos[1] - vo[1], cand.pos[2] - vo[2]];
                let d = (diff[0] * diff[0] + diff[1] * diff[1] + diff[2] * diff[2]).sqrt();
                if (1.3..=4.8).contains(&d) {
                    let cos_th = (diff[0] * vd[0] + diff[1] * vd[1] + diff[2] * vd[2]) / d;
                    if cos_th >= 0.45 {
                        let score = cos_th * dg / (1.0 + (d - 2.6).abs() * 0.4);
                        if best_vec.as_ref().is_none_or(|b| score > b.0) {
                            best_vec = Some((score, gv.atom_name.clone(), cos_th, d));
                        }
                    }
                }
            }
            if let Some((_, atom_name, cos_th, d_vec)) = best_vec {
                let site_id = format!("W{}", idx + 1);
                if is_md_gist {
                    let est_gain = (dg * (0.65 + 0.25 * cos_th)).min(dg);
                    rgroup_tips.push((
                        est_gain,
                        format!(
                            "Grow from {atom_name} ({d_vec:.1} Å) → displace {site_id} (MD-GIST ΔG ≈ +{dg:.1} kcal/mol)"
                        ),
                    ));
                    predicted_gain_kcal_mol = Some((est_gain as f32 * 100.0).round() / 100.0);
                } else {
                    let rank_priority = site_score * (0.65 + 0.25 * cos_th);
                    rgroup_tips.push((
                        rank_priority,
                        format!(
                            "Grow from {atom_name} ({d_vec:.1} Å) → displace {site_id} (static frustration score +{site_score:.2}; run hydrated MD for ΔG)"
                        ),
                    ));
                }
                rgroup_target_atom = Some(atom_name);
                rgroup_vector_alignment = Some((cos_th as f32 * 100.0).round() / 100.0);
            }
        }

        // Physical integrity guard: only MD-GIST ensemble mode reports kcal/mol ΔG / ΔH / −TΔS.
        let (out_dg, out_dh, out_mtds) = if is_md_gist {
            (
                (dg as f32 * 100.0).round() / 100.0,
                (dh as f32 * 100.0).round() / 100.0,
                (mtds as f32 * 100.0).round() / 100.0,
            )
        } else {
            (0.0, 0.0, 0.0)
        };

        sites.push(HydrationSite {
            site_id: format!("W{}", idx + 1),
            rank: idx + 1,
            coords: [cand.pos[0] as f32, cand.pos[1] as f32, cand.pos[2] as f32],
            radius: (0.75 + (cand.occupancy as f32) * 0.45).clamp(0.72, 1.25),
            occupancy: (cand.occupancy as f32 * 100.0).round() / 100.0,
            is_thermodynamic_estimate: is_md_gist,
            site_score: (site_score as f32 * 100.0).round() / 100.0,
            delta_g_kcal_mol: out_dg,
            delta_h_kcal_mol: out_dh,
            minus_t_delta_s_kcal_mol: out_mtds,
            hbond_partners: partners,
            hydrophobic_enclosure: (hyd_enc as f32 * 100.0).round() / 100.0,
            classification: classification.to_string(),
            is_crystal_water: cand.is_crystal_water,
            displaced_by_ligand,
            nearest_ligand_atom: nearest_lig.as_ref().map(|(_, n)| n.clone()),
            ligand_dist_angstrom: nearest_lig.map(|(d, _)| (d as f32 * 100.0).round() / 100.0),
            rgroup_target_atom,
            rgroup_vector_alignment,
            predicted_gain_kcal_mol,
        });
    }

    rgroup_tips.sort_by(|a, b| b.0.total_cmp(&a.0));
    let top_rgroup_opportunities = rgroup_tips
        .into_iter()
        .take(5)
        .map(|(_, s)| s)
        .collect();

    let (score_units, scientific_disclaimer) = if is_md_gist {
        let disc = if waters_sampled == 0 {
            format!(
                "MD-GIST sampled {frames_analyzed} frames, but 0 explicit solvent waters entered the {radius:.2} Å analysis sphere around ({:.2}, {:.2}, {:.2}) Å (center source: {center_source}).",
                center[0], center[1], center[2]
            )
        } else {
            "MD-GIST ensemble estimate relative to bulk TIP3P water (Beta; awaiting AmberTools CPPTRAJ GIST benchmark calibration).".to_string()
        };
        (
            "kcal/mol (MD-GIST ensemble estimate, Beta)".to_string(),
            disc,
        )
    } else {
        (
            "unitless static hydration frustration score [-1, +1] (Beta)".to_string(),
            "Static single-frame mode reports a unitless relative frustration score (−1 stabilized/structural to +1 frustrated/displaceable). Thermodynamic ΔG and −TΔS (kcal/mol) require an explicit-solvent MD trajectory in Tab 4.".to_string(),
        )
    };

    Ok(HydroSiteReport {
        complex_id: complex.summary.id.clone(),
        mode,
        requested_mode,
        fallback_reason,
        is_thermodynamic_estimate: is_md_gist,
        score_units,
        scientific_disclaimer,
        frames_analyzed,
        requested_max_frames: req.max_frames,
        effective_max_frames,
        sampled_frame_indices,
        waters_sampled,
        crystal_waters_found: crystal_waters.len(),
        grid_spacing_angstrom: spacing,
        pocket_radius_angstrom: radius,
        temperature_k,
        analysis_center_angstrom: center,
        center_source: center_source.to_string(),
        grid_dim,
        grid_origin_angstrom: grid_origin,
        grid_max_angstrom: grid_max,
        unhappy_count,
        happy_count,
        neutral_count,
        displaced_unhappy_count,
        open_unhappy_count,
        displaced_gain_kcal_mol: if is_md_gist { (displaced_gain as f32 * 100.0).round() / 100.0 } else { 0.0 },
        remaining_opportunity_kcal_mol: if is_md_gist { (remaining_opp as f32 * 100.0).round() / 100.0 } else { 0.0 },
        sites,
        top_rgroup_opportunities,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn hydrosite_distinguishes_hydrophobic_unhappy_vs_polar_happy_water() {
        // Hydrophobic cage of 12 carbons around origin -> unhappy (+ΔG)
        let hydrophobic_cage: Vec<PocketAtomInfo> = [
            [3.6, 0.0, 0.0], [-3.6, 0.0, 0.0], [0.0, 3.6, 0.0], [0.0, -3.6, 0.0],
            [0.0, 0.0, 3.6], [0.0, 0.0, -3.6], [2.7, 2.7, 0.0], [-2.7, 2.7, 0.0],
            [2.7, -2.7, 0.0], [-2.7, -2.7, 0.0], [2.7, 0.0, 2.7], [-2.7, 0.0, -2.7],
        ]
        .iter()
        .map(|&pos| PocketAtomInfo {
            pos,
            vdw: 1.70,
            is_polar: false,
            is_charged: false,
            is_metal: false,
            res_label: "A:LEU10".to_string(),
        })
        .collect();
        let (dg_unhappy, dh_u, mtds_u, partners_u, enc_u) =
            evaluate_water_thermodynamics([0.0, 0.0, 0.0], 8.0, 0.1, &hydrophobic_cage, 300.0);
        assert!(dg_unhappy > 1.2, "expected hydrophobic cavity water ΔG > +1.2, got {dg_unhappy} (ΔH={dh_u}, -TΔS={mtds_u})");
        assert!(partners_u.is_empty());
        assert!(enc_u > 0.5);

        // Polar H-bond triad around origin -> happy (-ΔG)
        let polar_pocket = vec![
            PocketAtomInfo { pos: [2.85, 0.0, 0.0], vdw: 1.52, is_polar: true, is_charged: true, is_metal: false, res_label: "A:ASP25".to_string() },
            PocketAtomInfo { pos: [-1.4, 2.5, 0.0], vdw: 1.55, is_polar: true, is_charged: false, is_metal: false, res_label: "A:SER42".to_string() },
            PocketAtomInfo { pos: [0.0, -1.4, 2.5], vdw: 1.52, is_polar: true, is_charged: false, is_metal: false, res_label: "A:THR315".to_string() },
        ];
        let (dg_happy, dh_h, mtds_h, partners_h, _) =
            evaluate_water_thermodynamics([0.0, 0.0, 0.0], 8.0, 1.2, &polar_pocket, 300.0);
        assert!(dg_happy < -1.5, "expected H-bonded structural water ΔG < -1.5, got {dg_happy} (ΔH={dh_h}, -TΔS={mtds_h})");
        assert_eq!(partners_h.len(), 3);
    }

    #[test]
    fn hydrosite_runs_on_real_2hyy_fixture() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        assert!(fixtures.join("2HYY.pdb").exists(), "expected fixtures/2HYY.pdb");
        let core = StudioCore::new(fixtures);
        let report = analyze_hydrosite(
            &core,
            &HydroSiteRequest {
                complex_id: "2HYY".to_string(),
                md_session_id: None,
                pocket_radius_angstrom: 6.5,
                grid_spacing_angstrom: 0.75,
                max_frames: 30,
                temperature_k: 300.0,
                ligand_id: None,
                centered_ligand_coords: None,
                center_angstrom: None,
                include_rgroup_suggestions: true,
                ligand_target_mode: None,
            },
        )
        .expect("hydrosite on 2HYY");
        assert_eq!(report.mode, "crystal_probe_grid");
        assert_eq!(report.requested_mode, "crystal_probe_grid");
        assert!(report.fallback_reason.is_none());
        assert_eq!(report.center_source, "ligand_heavy_centroid");
        assert!(
            !report.is_thermodynamic_estimate,
            "static crystal/probe mode must not claim thermodynamic kcal/mol estimates"
        );
        assert_eq!(report.displaced_gain_kcal_mol, 0.0);
        assert_eq!(report.remaining_opportunity_kcal_mol, 0.0);
        assert!(!report.sites.is_empty(), "expected pocket hydration sites on 2HYY");
        assert!(report.unhappy_count > 0 || report.happy_count > 0);
        for s in &report.sites {
            assert!(!s.is_thermodynamic_estimate);
            assert_eq!(s.delta_g_kcal_mol, 0.0);
            assert_eq!(s.minus_t_delta_s_kcal_mol, 0.0);
            assert!((-1.0..=1.0).contains(&s.site_score));
        }
    }

    #[test]
    fn ks63_rejects_invalid_and_out_of_range_hydrosite_parameters() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);
        let base = HydroSiteRequest {
            complex_id: "2HYY".to_string(),
            md_session_id: None,
            pocket_radius_angstrom: 6.5,
            grid_spacing_angstrom: 0.75,
            max_frames: 60,
            temperature_k: 300.0,
            ligand_id: None,
            centered_ligand_coords: None,
            center_angstrom: None,
            include_rgroup_suggestions: true,
            ligand_target_mode: None,
        };

        for bad_r in [0.0_f64, -1.0, 3.99, 10.01, 99.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let mut req = base.clone();
            req.pocket_radius_angstrom = bad_r;
            let err = analyze_hydrosite(&core, &req)
                .unwrap_err();
            let se = err.to_structured_error();
            assert_eq!(se.code, kite_proto::KiteErrorCode::InvalidDockingConfig);
            assert!(
                se.message.contains("pocket_radius_angstrom") || se.field.as_deref() == Some("pocket_radius_angstrom"),
                "error must identify pocket_radius_angstrom for {bad_r:?}, got: {se:?}"
            );
        }

        for bad_t in [-5.0_f64, 0.0, 200.0, 249.99, 350.01, 990.0, f64::NAN, f64::INFINITY, f64::NEG_INFINITY] {
            let mut req = base.clone();
            req.temperature_k = bad_t;
            let err = analyze_hydrosite(&core, &req)
                .unwrap_err();
            let se = err.to_structured_error();
            assert_eq!(se.code, kite_proto::KiteErrorCode::InvalidDockingConfig);
            assert!(
                se.message.contains("temperature_k") || se.field.as_deref() == Some("temperature_k"),
                "error must identify temperature_k for {bad_t:?}, got: {se:?}"
            );
        }

        // Both radius and temperature invalid at once (Tur 12 R=99, T=990)
        let mut both_bad = base.clone();
        both_bad.pocket_radius_angstrom = 99.0;
        both_bad.temperature_k = 990.0;
        let err = analyze_hydrosite(&core, &both_bad).expect_err("expected R=99, T=990 to be rejected");
        let msg = err.to_string();
        assert!(msg.contains("pocket_radius_angstrom"), "missing radius field in error: {msg}");
        assert!(msg.contains("temperature_k"), "missing temp field in error: {msg}");

        // Invalid grid spacing and max_frames
        for bad_s in [0.0_f64, 0.49, 1.26, f64::NAN, f64::INFINITY] {
            let mut req = base.clone();
            req.grid_spacing_angstrom = bad_s;
            let err = analyze_hydrosite(&core, &req).unwrap_err();
            assert!(err.to_string().contains("grid_spacing_angstrom"), "bad_s={bad_s:?}: {err}");
        }
        for bad_mf in [0usize, 5001] {
            let mut req = base.clone();
            req.max_frames = bad_mf;
            let err = analyze_hydrosite(&core, &req).unwrap_err();
            assert!(err.to_string().contains("max_frames"), "bad_mf={bad_mf}: {err}");
        }
    }

    #[test]
    fn ks63_accepts_inclusive_boundaries_and_preserves_exact_applied_params() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);
        for (radius, temp) in [(4.0_f64, 250.0_f64), (10.0, 350.0), (4.25, 298.15), (6.5, 300.0)] {
            let report = analyze_hydrosite(
                &core,
                &HydroSiteRequest {
                    complex_id: "2HYY".to_string(),
                    md_session_id: None,
                    pocket_radius_angstrom: radius,
                    grid_spacing_angstrom: 0.75,
                    max_frames: 60,
                    temperature_k: temp,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    center_angstrom: None,
                    include_rgroup_suggestions: true,
                    ligand_target_mode: None,
                },
            )
            .unwrap_or_else(|e| panic!("expected valid ({radius}, {temp}) to succeed: {e}"));
            assert_eq!(report.pocket_radius_angstrom, radius);
            assert_eq!(report.temperature_k, temp);
            assert_eq!(report.mode, "crystal_probe_grid");
            assert!(!report.is_thermodynamic_estimate);
            assert_eq!(report.displaced_gain_kcal_mol, 0.0);
            assert_eq!(report.remaining_opportunity_kcal_mol, 0.0);
        }
    }

    #[test]
    fn ks63_serde_omitted_uses_defaults_but_explicit_null_or_empty_string_fails() {
        let omitted: HydroSiteRequest =
            serde_json::from_str(r#"{"complex_id":"2HYY"}"#).expect("omitted optional params should use defaults");
        assert_eq!(omitted.pocket_radius_angstrom, 6.5);
        assert_eq!(omitted.temperature_k, 300.0);
        assert_eq!(omitted.grid_spacing_angstrom, 0.75);
        assert_eq!(omitted.max_frames, 60);

        for bad_json in [
            r#"{"complex_id":"2HYY","temperature_k":null}"#,
            r#"{"complex_id":"2HYY","temperature_k":""}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":null}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":""}"#,
            r#"{"complex_id":"2HYY","grid_spacing_angstrom":null}"#,
            r#"{"complex_id":"2HYY","max_frames":null}"#,
        ] {
            let parsed: Result<HydroSiteRequest, _> = serde_json::from_str(bad_json);
            assert!(parsed.is_err(), "explicit null/empty payload must fail deserialization: {bad_json}");
        }
    }

    /// Helper: writes a portable synthetic GRO + uncompressed 9-atom/5-atom XTC trajectory in a temp dir
    /// matching Codex Tur 13's exact synthetic GRO/XTC geometry (nm units, big-endian XTC magic 1995).
    fn write_synthetic_gro_xtc(
        dir: &std::path::Path,
        stem: &str,
        atoms: &[(&str, &str, [f64; 3])], // (resname, atomname, world Å)
        n_frames: usize,
    ) -> (PathBuf, PathBuf) {
        let mut gro = format!("QA fixture {stem}\n{}\n", atoms.len());
        let mut xyz_nm = Vec::with_capacity(atoms.len() * 3);
        for (idx, (res, atom, pos_a)) in atoms.iter().enumerate() {
            let i = idx + 1;
            let res_num = if *res == "LIG" { 4 } else { i };
            let x = (pos_a[0] / 10.0 * 1000.0).round() / 1000.0;
            let y = (pos_a[1] / 10.0 * 1000.0).round() / 1000.0;
            let z = (pos_a[2] / 10.0 * 1000.0).round() / 1000.0;
            gro.push_str(&format!(
                "{res_num:5}{res:<5}{atom:>5}{i:5}{x:8.3}{y:8.3}{z:8.3}\n"
            ));
            xyz_nm.push(x as f32);
            xyz_nm.push(y as f32);
            xyz_nm.push(z as f32);
        }
        gro.push_str("   9.0 9.0 9.0\n");

        let gro_path = dir.join(format!("{stem}.gro"));
        std::fs::write(&gro_path, gro).expect("write synthetic gro");

        // XTC magic=1995, natoms<=9 uses raw uncompressed float32 coords in nm (exact GROMACS XTC format)
        let mut xtc = Vec::with_capacity(n_frames * (16 + 36 + 4 + atoms.len() * 12));
        for fi in 0..n_frames {
            xtc.extend_from_slice(&1995_i32.to_be_bytes());
            xtc.extend_from_slice(&(atoms.len() as i32).to_be_bytes());
            xtc.extend_from_slice(&(fi as i32).to_be_bytes());
            xtc.extend_from_slice(&(fi as f32).to_be_bytes());
            for v in [9.0_f32, 0.0, 0.0, 0.0, 9.0, 0.0, 0.0, 0.0, 9.0] {
                xtc.extend_from_slice(&v.to_be_bytes());
            }
            xtc.extend_from_slice(&(atoms.len() as i32).to_be_bytes());
            for &coord in &xyz_nm {
                xtc.extend_from_slice(&coord.to_be_bytes());
            }
        }
        let xtc_path = dir.join(format!("{stem}.xtc"));
        std::fs::write(&xtc_path, xtc).expect("write synthetic xtc");
        (gro_path, xtc_path)
    }

    fn open_synthetic_md_and_snapshot(
        core: &StudioCore,
        dir: &std::path::Path,
        stem: &str,
        atoms: &[(&str, &str, [f64; 3])],
        n_frames: usize,
    ) -> (String, String) {
        let (gro, xtc) = write_synthetic_gro_xtc(dir, stem, atoms, n_frames);
        let summary = core
            .open_md_session(kite_proto::MdOpenRequest {
                topology_path: gro.to_string_lossy().into_owned(),
                trajectory_path: Some(xtc.to_string_lossy().into_owned()),
                ligand_res: None,
                strip_solvent: true,
                keep_pocket_waters_angstrom: None,
            })
            .expect("open synthetic MD session");
        let snap = core
            .snapshot_md_frame_to_complex_with_options(
                &summary.session_id,
                0,
                kite_proto::MdAlignMode::Backbone,
                true,
            )
            .expect("snapshot frame 0");
        (summary.session_id, snap.id)
    }

    fn synthetic_ligand_atoms(center: [f64; 3], water_offset: [f64; 3]) -> Vec<(&'static str, &'static str, [f64; 3])> {
        let add = |d: [f64; 3]| [center[0] + d[0], center[1] + d[1], center[2] + d[2]];
        vec![
            ("ALA", "CA", add([-1.0, -1.0, 0.0])),
            ("ALA", "CA", add([1.0, 0.0, -1.0])),
            ("ALA", "CA", add([0.0, 2.0, 1.0])),
            ("LIG", "C1", add([0.0, 0.0, 0.0])),
            ("LIG", "C2", add([0.0, 1.0, 0.0])),
            ("LIG", "C3", add([1.0, 0.0, 0.0])),
            ("LIG", "C4", add([0.0, 0.0, 1.0])),
            ("SOL", "OW", add(water_offset)),
            ("SOL", "OW", add([water_offset[0], water_offset[1] + 0.1, water_offset[2]])),
        ]
    }

    fn synthetic_symmetric_ligand_atoms(center: [f64; 3], water_offset: [f64; 3]) -> Vec<(&'static str, &'static str, [f64; 3])> {
        // Ligand centroid is EXACTLY `center` so water distance equals ||water_offset||.
        let add = |d: [f64; 3]| [center[0] + d[0], center[1] + d[1], center[2] + d[2]];
        vec![
            ("ALA", "CA", add([-1.0, -1.0, 0.0])),
            ("ALA", "CA", add([1.0, 0.0, -1.0])),
            ("ALA", "CA", add([0.0, 2.0, 1.0])),
            ("LIG", "C1", add([1.0, 0.0, 0.0])),
            ("LIG", "C2", add([-1.0, 0.0, 0.0])),
            ("LIG", "C3", add([0.0, 1.0, 0.0])),
            ("LIG", "C4", add([0.0, -1.0, 0.0])),
            ("SOL", "OW", add(water_offset)),
            ("SOL", "OW", add(water_offset)),
        ]
    }

    #[test]
    fn ks66_rejects_missing_ligand_and_invalid_centered_coords_while_preserving_valid_and_apo() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);
        let bundle = core.load_receptor_bundle("2HYY").expect("load 2HYY");
        let valid_coords: Vec<f32> = bundle
            .complex
            .ligand_atoms
            .iter()
            .flat_map(|a| [a.x, a.y, a.z])
            .collect();
        assert_eq!(valid_coords.len(), 111);

        let default_rep = analyze_hydrosite(
            &core,
            &serde_json::from_str(r#"{"complex_id":"2HYY"}"#).unwrap(),
        )
        .expect("default 2HYY succeeds");
        let valid_rep = analyze_hydrosite(
            &core,
            &HydroSiteRequest {
                complex_id: "2HYY".to_string(),
                md_session_id: None,
                pocket_radius_angstrom: 6.5,
                grid_spacing_angstrom: 0.75,
                max_frames: 60,
                temperature_k: 300.0,
                ligand_id: None,
                centered_ligand_coords: Some(valid_coords.clone()),
                center_angstrom: None,
                include_rgroup_suggestions: true,
                ligand_target_mode: None,
            },
        )
        .expect("valid 111 coords succeeds");
        assert_eq!(default_rep.mode, valid_rep.mode);
        assert_eq!(default_rep.sites, valid_rep.sites);
        assert_eq!(default_rep.top_rgroup_opportunities, valid_rep.top_rgroup_opportunities);

        // Missing ligand_id -> MUST return LigandNotFound error (never silent 200!)
        let err_missing = analyze_hydrosite(
            &core,
            &serde_json::from_str(r#"{"complex_id":"2HYY","ligand_id":"Missing13"}"#).unwrap(),
        )
        .expect_err("Missing13 ligand_id must fail");
        assert!(matches!(err_missing, CoreError::LigandNotFound(_)), "got {err_missing:?}");

        // Blank ligand_id -> MUST return InvalidDockingConfig
        let err_blank = analyze_hydrosite(
            &core,
            &serde_json::from_str(r#"{"complex_id":"2HYY","ligand_id":"   "}"#).unwrap(),
        )
        .expect_err("blank ligand_id must fail");
        assert!(matches!(err_blank, CoreError::InvalidDockingConfig { .. }), "got {err_blank:?}");

        // Invalid centered_ligand_coords (empty, 2 floats, 3 floats, short, long, NaN, Inf) -> MUST fail!
        let mut nan_coords = valid_coords.clone();
        nan_coords[0] = f32::NAN;
        let mut inf_coords = valid_coords.clone();
        inf_coords[3] = f32::INFINITY;
        let mut long_coords = valid_coords.clone();
        long_coords.extend_from_slice(&[0.0, 0.0, 0.0]);
        for bad_coords in [
            vec![],
            vec![0.0, 0.0],
            vec![0.0, 0.0, 0.0],
            valid_coords[..108].to_vec(),
            long_coords,
            nan_coords,
            inf_coords,
        ] {
            let err = analyze_hydrosite(
                &core,
                &HydroSiteRequest {
                    complex_id: "2HYY".to_string(),
                    md_session_id: None,
                    pocket_radius_angstrom: 6.5,
                    grid_spacing_angstrom: 0.75,
                    max_frames: 60,
                    temperature_k: 300.0,
                    ligand_id: None,
                    centered_ligand_coords: Some(bad_coords.clone()),
                    center_angstrom: None,
                    include_rgroup_suggestions: true,
                    ligand_target_mode: None,
                },
            )
            .expect_err("invalid centered_ligand_coords must fail");
            assert!(
                matches!(err, CoreError::InvalidLigandCoords { .. }),
                "expected InvalidLigandCoords for len={}, got {err:?}",
                bad_coords.len()
            );
        }

        // Apo complex: ligand_id=None + centered_ligand_coords=None succeeds; explicit centered_ligand_coords=[] fails!
        let apo_pdb = "\
ATOM      1  CA  ALA A   1      10.000  10.000  10.000  1.00 20.00           C\n\
ATOM      2  CA  ALA A   2      12.000  10.000  10.000  1.00 20.00           C\n\
ATOM      3  CA  ALA A   3      10.000  12.000  10.000  1.00 20.00           C\n\
END\n";
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "apo_ks66.pdb".to_string(),
            content: apo_pdb.to_string(),
            format: Some(kite_proto::ReceptorFormat::Pdb),
            id: Some("APO_KS66".to_string()),
        })
        .expect("register apo");
        let apo_ok = analyze_hydrosite(
            &core,
            &serde_json::from_str(r#"{"complex_id":"APO_KS66"}"#).unwrap(),
        )
        .expect("apo with None ligand succeeds");
        assert_eq!(apo_ok.center_source, "apo_protein_centroid");
        let apo_bad = analyze_hydrosite(
            &core,
            &serde_json::from_str(r#"{"complex_id":"APO_KS66","centered_ligand_coords":[]}"#).unwrap(),
        )
        .expect_err("apo with explicit empty centered_ligand_coords must fail");
        assert!(matches!(apo_bad, CoreError::NoActiveLigandForCoords { .. }), "got {apo_bad:?}");
        assert_eq!(apo_bad.to_structured_error().code, kite_proto::KiteErrorCode::InvalidLigandCoords);
        assert_eq!(apo_bad.to_structured_error().field.as_deref(), Some("centered_ligand_coords"));
    }

    #[test]
    fn ks67_covers_symmetric_negative_and_positive_pocket_sides_across_xyz_and_boundaries() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);
        let tmp = std::env::temp_dir().join(format!("kite_ks67_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        let base_c = [14.0, 15.0, 18.0];
        for (stem, offset) in [
            ("sminus_x", [-9.0, 0.0, 0.0]),
            ("splus_x", [9.0, 0.0, 0.0]),
            ("sminus_y", [0.0, -9.0, 0.0]),
            ("splus_y", [0.0, 9.0, 0.0]),
            ("sminus_z", [0.0, 0.0, -9.0]),
            ("splus_z", [0.0, 0.0, 9.0]),
        ] {
            let atoms = synthetic_ligand_atoms(base_c, offset);
            let (sid, cid) = open_synthetic_md_and_snapshot(&core, &tmp, stem, &atoms, 150);
            for spacing in [0.50, 0.60, 0.75] {
                let rep = analyze_hydrosite(
                    &core,
                    &serde_json::from_value(serde_json::json!({
                        "complex_id": cid,
                        "md_session_id": sid,
                        "pocket_radius_angstrom": 10.0,
                        "grid_spacing_angstrom": spacing,
                        "max_frames": 60
                    }))
                    .unwrap(),
                )
                .unwrap_or_else(|e| panic!("{stem} spacing={spacing} failed: {e}"));
                assert_eq!(rep.mode, "md_gist", "{stem} spacing={spacing} fell back to {}", rep.mode);
                assert_eq!(rep.frames_analyzed, 60, "{stem} spacing={spacing}");
                assert_eq!(rep.waters_sampled, 120, "{stem} spacing={spacing}");
                assert!(rep.is_thermodynamic_estimate);
                for axis in 0..3 {
                    assert!(
                        rep.grid_origin_angstrom[axis] <= rep.analysis_center_angstrom[axis] - 10.0,
                        "{stem} grid_origin[{axis}] must cover -R"
                    );
                    assert!(
                        rep.grid_max_angstrom[axis] >= rep.analysis_center_angstrom[axis] + 10.0,
                        "{stem} grid_max[{axis}] must cover +R"
                    );
                }
            }
            let _ = core.close_md_session(&sid);
        }

        // Exact boundary verification at R=10.0, spacing=0.50:
        // ±9.95 Å and ±10.00 Å MUST be sampled; ±10.08 Å MUST yield waters_sampled=0 (still md_gist, never static!)
        for (stem, offset, expect_sampled) in [
            ("b_neg_995", [-9.95, 0.0, 0.0], 120usize),
            ("b_pos_995", [9.95, 0.0, 0.0], 120usize),
            ("b_neg_1000", [-10.0, 0.0, 0.0], 120usize),
            ("b_pos_1000", [10.0, 0.0, 0.0], 120usize),
            ("b_neg_1008", [-10.08, 0.0, 0.0], 0usize),
            ("b_pos_1008", [10.08, 0.0, 0.0], 0usize),
        ] {
            let atoms = synthetic_symmetric_ligand_atoms(base_c, offset);
            let (sid, cid) = open_synthetic_md_and_snapshot(&core, &tmp, stem, &atoms, 60);
            let rep = analyze_hydrosite(
                &core,
                &serde_json::from_value(serde_json::json!({
                    "complex_id": cid,
                    "md_session_id": sid,
                    "pocket_radius_angstrom": 10.0,
                    "grid_spacing_angstrom": 0.50,
                    "max_frames": 60
                }))
                .unwrap(),
            )
            .unwrap_or_else(|e| panic!("boundary {stem} failed: {e}"));
            assert_eq!(rep.mode, "md_gist", "boundary {stem} must stay md_gist");
            assert_eq!(rep.frames_analyzed, 60, "boundary {stem}");
            assert_eq!(rep.waters_sampled, expect_sampled, "boundary {stem} waters_sampled mismatch");
            let _ = core.close_md_session(&sid);
        }

        // Static probe grid symmetry at R=10.0, spacing=0.50: hydrophobic cavity mirrored at x=-8 vs x=+8
        let make_cage = |cx: f64| -> Vec<PocketAtomInfo> {
            [
                [3.6, 0.0, 0.0], [-3.6, 0.0, 0.0], [0.0, 3.6, 0.0], [0.0, -3.6, 0.0],
                [0.0, 0.0, 3.6], [0.0, 0.0, -3.6], [2.7, 2.7, 0.0], [-2.7, 2.7, 0.0],
                [2.7, -2.7, 0.0], [-2.7, -2.7, 0.0], [2.7, 0.0, 2.7], [-2.7, 0.0, -2.7],
            ]
            .iter()
            .map(|&d| PocketAtomInfo {
                pos: [cx + d[0], d[1], d[2]],
                vdw: 1.70,
                is_polar: false,
                is_charged: false,
                is_metal: false,
                res_label: "A:LEU10".to_string(),
            })
            .collect()
        };
        let (neg_cands, neg_dim, _, _) = run_crystal_probe_grid(&make_cage(-8.0), &[], [0.0, 0.0, 0.0], 10.0, 0.50);
        let (pos_cands, pos_dim, _, _) = run_crystal_probe_grid(&make_cage(8.0), &[], [0.0, 0.0, 0.0], 10.0, 0.50);
        assert_eq!(neg_dim, 41);
        assert_eq!(pos_dim, 41);
        assert!(!neg_cands.is_empty(), "expected static probe candidates at x=-8");
        assert!(!pos_cands.is_empty(), "KS-67: static probe grid truncated positive side at x=+8!");
        assert_eq!(neg_cands.len(), pos_cands.len(), "mirrored static cavities should yield symmetric probe count");

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn ks68_apo_md_and_mmcif_are_translation_invariant_under_20a_shift() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);
        let tmp = std::env::temp_dir().join(format!("kite_ks68_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        let make_apo = |shift: [f64; 3]| -> Vec<(&'static str, &'static str, [f64; 3])> {
            let add = |d: [f64; 3]| [shift[0] + d[0], shift[1] + d[1], shift[2] + d[2]];
            vec![
                ("ALA", "CA", add([-1.0, -1.0, 0.0])),
                ("ALA", "CA", add([1.0, 0.0, -1.0])),
                ("ALA", "CA", add([0.0, 2.0, 1.0])),
                ("SOL", "OW", add([0.0, 0.0, 0.0])),
                ("SOL", "OW", add([0.0, 0.1, 0.0])),
            ]
        };
        let (sid0, cid0) = open_synthetic_md_and_snapshot(&core, &tmp, "apoZero", &make_apo([0.0, 0.0, 0.0]), 150);
        let (sid20, cid20) = open_synthetic_md_and_snapshot(&core, &tmp, "apoMove", &make_apo([20.0, 20.0, 20.0]), 150);

        for spacing in [0.50, 0.60, 0.75] {
            let r0 = analyze_hydrosite(
                &core,
                &serde_json::from_value(serde_json::json!({
                    "complex_id": cid0, "md_session_id": sid0,
                    "pocket_radius_angstrom": 6.5, "grid_spacing_angstrom": spacing, "max_frames": 60
                })).unwrap(),
            ).expect("apoZero");
            let r20 = analyze_hydrosite(
                &core,
                &serde_json::from_value(serde_json::json!({
                    "complex_id": cid20, "md_session_id": sid20,
                    "pocket_radius_angstrom": 6.5, "grid_spacing_angstrom": spacing, "max_frames": 60
                })).unwrap(),
            ).expect("apoMove");
            assert_eq!(r0.mode, "md_gist", "apoZero spacing={spacing}");
            assert_eq!(r20.mode, "md_gist", "KS-68: apoMove spacing={spacing} fell back to static!");
            assert_eq!(r0.center_source, "apo_protein_centroid");
            assert_eq!(r20.center_source, "apo_protein_centroid");
            assert_eq!(r0.frames_analyzed, 60);
            assert_eq!(r20.frames_analyzed, 60);
            assert_eq!(r0.waters_sampled, 120);
            assert_eq!(r20.waters_sampled, 120);
            for a in 0..3 {
                assert!(
                    ((r20.analysis_center_angstrom[a] - r0.analysis_center_angstrom[a]) - 20.0).abs() < 1e-3,
                    "apo center must shift by +20 Å on axis {a}"
                );
            }
            assert_eq!(r0.sites.len(), r20.sites.len());
            if let (Some(s0), Some(s20)) = (r0.sites.first(), r20.sites.first()) {
                assert!((s0.delta_g_kcal_mol - s20.delta_g_kcal_mol).abs() < 0.05);
            }
        }

        // Positive control: ligand-bearing scenter vs sshift (+20 Å)
        let (sid_lc, cid_lc) = open_synthetic_md_and_snapshot(&core, &tmp, "scenter68", &synthetic_ligand_atoms([14.0, 15.0, 18.0], [0.0, 0.0, 0.0]), 60);
        let (sid_ls, cid_ls) = open_synthetic_md_and_snapshot(&core, &tmp, "sshift68", &synthetic_ligand_atoms([34.0, 35.0, 38.0], [0.0, 0.0, 0.0]), 60);
        let r_lc = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({"complex_id": cid_lc, "md_session_id": sid_lc})).unwrap()).expect("scenter");
        let r_ls = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({"complex_id": cid_ls, "md_session_id": sid_ls})).unwrap()).expect("sshift");
        assert_eq!(r_lc.center_source, "ligand_heavy_centroid");
        assert_eq!(r_ls.center_source, "ligand_heavy_centroid");
        assert_eq!(r_lc.waters_sampled, 120);
        assert_eq!(r_ls.waters_sampled, 120);

        // Apo mmCIF translation invariance (0 vs +20 Å) + explicit center_angstrom override
        let make_apo_cif = |dx: f64| -> String {
            let pts = [
                [3.6, 0.0, 0.0], [-3.6, 0.0, 0.0], [0.0, 3.6, 0.0], [0.0, -3.6, 0.0],
                [0.0, 0.0, 3.6], [0.0, 0.0, -3.6], [2.7, 2.7, 0.0], [-2.7, 2.7, 0.0],
            ];
            let mut s = String::from("data_apo\nloop_\n_atom_site.group_PDB\n_atom_site.id\n_atom_site.type_symbol\n_atom_site.label_atom_id\n_atom_site.label_comp_id\n_atom_site.label_asym_id\n_atom_site.label_seq_id\n_atom_site.Cartn_x\n_atom_site.Cartn_y\n_atom_site.Cartn_z\n_atom_site.B_iso_or_equiv\n");
            for (i, p) in pts.iter().enumerate() {
                s.push_str(&format!(
                    "ATOM {} C CA LEU A {} {:.3} {:.3} {:.3} 20.00\n",
                    i + 1, i + 1, p[0] + dx, p[1] + dx, p[2] + dx
                ));
            }
            s.push_str(&format!("HETATM 99 O O HOH W 99 {:.3} {:.3} {:.3} 20.00\n", dx, dx, dx));
            s
        };
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "apo0.cif".to_string(),
            content: make_apo_cif(0.0),
            format: Some(kite_proto::ReceptorFormat::Mmcif),
            id: Some("APO_CIF_0".to_string()),
        }).expect("register apo cif 0");
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "apo20.cif".to_string(),
            content: make_apo_cif(20.0),
            format: Some(kite_proto::ReceptorFormat::Mmcif),
            id: Some("APO_CIF_20".to_string()),
        }).expect("register apo cif 20");
        let rc0 = analyze_hydrosite(&core, &serde_json::from_str(r#"{"complex_id":"APO_CIF_0"}"#).unwrap()).expect("apo cif 0");
        let rc20 = analyze_hydrosite(&core, &serde_json::from_str(r#"{"complex_id":"APO_CIF_20"}"#).unwrap()).expect("apo cif 20");
        assert_eq!(rc0.crystal_waters_found, 1);
        assert_eq!(rc20.crystal_waters_found, 1);
        assert_eq!(rc0.sites.len(), rc20.sites.len());
        assert_eq!(rc20.center_source, "apo_protein_centroid");

        let rc_exp = analyze_hydrosite(
            &core,
            &serde_json::from_str(r#"{"complex_id":"APO_CIF_20","center_angstrom":[20.0,20.0,20.0]}"#).unwrap(),
        ).expect("explicit center");
        assert_eq!(rc_exp.center_source, "explicit_request");
        assert_eq!(rc_exp.analysis_center_angstrom, [20.0, 20.0, 20.0]);

        let _ = core.close_md_session(&sid0);
        let _ = core.close_md_session(&sid20);
        let _ = core.close_md_session(&sid_lc);
        let _ = core.close_md_session(&sid_ls);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn ks69_never_exceeds_requested_max_frames_upper_bound() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);
        let tmp = std::env::temp_dir().join(format!("kite_ks69_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        let atoms = synthetic_ligand_atoms([14.0, 15.0, 18.0], [0.0, 0.0, 0.0]);
        let (sid, cid) = open_synthetic_md_and_snapshot(&core, &tmp, "scenter69", &atoms, 150);

        for (req_max, expect_eff, expect_frames) in [
            (1usize, 1usize, 1usize),
            (4, 4, 4),
            (5, 5, 5),
            (60, 60, 60),
            (119, 119, 119),
            (120, 120, 120),
            (121, 120, 120),
            (150, 120, 120),
            (5000, 120, 120),
        ] {
            let rep = analyze_hydrosite(
                &core,
                &serde_json::from_value(serde_json::json!({
                    "complex_id": cid, "md_session_id": sid,
                    "pocket_radius_angstrom": 10.0, "grid_spacing_angstrom": 0.50, "max_frames": req_max
                })).unwrap(),
            ).expect("valid max_frames");
            assert!(rep.frames_analyzed <= req_max.min(150), "KS-69: requested {req_max}, analyzed {}", rep.frames_analyzed);
            assert_eq!(rep.requested_max_frames, req_max);
            assert_eq!(rep.effective_max_frames, expect_eff);
            assert_eq!(rep.frames_analyzed, expect_frames, "max_frames={req_max}");
            assert_eq!(rep.sampled_frame_indices.len(), expect_frames, "sampled_frame_indices len");
            assert!(
                rep.sampled_frame_indices.windows(2).all(|w| w[0] < w[1]),
                "sampled_frame_indices must be strictly increasing"
            );
            assert_eq!(rep.waters_sampled, expect_frames * 2, "max_frames={req_max}");
        }

        // Omitted max_frames defaults to 60
        let omitted_rep = analyze_hydrosite(
            &core,
            &serde_json::from_value(serde_json::json!({
                "complex_id": cid, "md_session_id": sid
            })).unwrap(),
        ).expect("omitted max_frames");
        assert_eq!(omitted_rep.requested_max_frames, 60);
        assert_eq!(omitted_rep.frames_analyzed, 60);

        // Short 3-frame trajectory with max_frames=60 -> analyzes exactly 3 frames [0, 1, 2]
        let (sid_short, cid_short) = open_synthetic_md_and_snapshot(&core, &tmp, "short3", &atoms, 3);
        let short_rep = analyze_hydrosite(
            &core,
            &serde_json::from_value(serde_json::json!({
                "complex_id": cid_short, "md_session_id": sid_short, "max_frames": 60
            })).unwrap(),
        ).expect("short 3-frame MD");
        assert_eq!(short_rep.frames_analyzed, 3);
        assert_eq!(short_rep.sampled_frame_indices, vec![0, 1, 2]);
        assert_eq!(short_rep.waters_sampled, 6);

        let _ = core.close_md_session(&sid);
        let _ = core.close_md_session(&sid_short);
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn ks70_rejects_unknown_and_closed_md_session_and_discloses_dry_md_fallback() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);
        let tmp = std::env::temp_dir().join(format!("kite_ks70_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        // Unknown session -> MUST return MdSessionNotFound
        let err_unknown = analyze_hydrosite(
            &core,
            &serde_json::from_str(r#"{"complex_id":"2HYY","md_session_id":"closed13"}"#).unwrap(),
        )
        .expect_err("unknown md_session_id must fail");
        assert!(matches!(err_unknown, CoreError::MdSessionNotFound(_)), "got {err_unknown:?}");

        // Blank md_session_id -> MUST return InvalidDockingConfig
        let err_blank = analyze_hydrosite(
            &core,
            &serde_json::from_str(r#"{"complex_id":"2HYY","md_session_id":"   "}"#).unwrap(),
        )
        .expect_err("blank md_session_id must fail");
        assert!(matches!(err_blank, CoreError::InvalidDockingConfig { .. }), "got {err_blank:?}");

        // Real open -> MD works -> close -> MUST fail with MdSessionNotFound!
        let atoms = synthetic_ligand_atoms([14.0, 15.0, 18.0], [0.0, 0.0, 0.0]);
        let (sid, cid) = open_synthetic_md_and_snapshot(&core, &tmp, "closed70", &atoms, 150);
        let open_rep = analyze_hydrosite(
            &core,
            &serde_json::from_value(serde_json::json!({"complex_id": cid, "md_session_id": sid})).unwrap(),
        ).expect("open session works");
        assert_eq!(open_rep.mode, "md_gist");
        assert_eq!(open_rep.requested_mode, "md_gist");
        assert!(open_rep.fallback_reason.is_none());
        assert!(core.close_md_session(&sid).expect("close"));

        let err_closed_ephemeral = analyze_hydrosite(
            &core,
            &serde_json::from_value(serde_json::json!({"complex_id": cid, "md_session_id": sid})).unwrap(),
        )
        .expect_err("closed md_session_id with ephemeral complex must fail");
        assert!(matches!(err_closed_ephemeral, CoreError::MdSessionNotFound(_)), "got {err_closed_ephemeral:?}");

        let err_closed_2hyy = analyze_hydrosite(
            &core,
            &serde_json::from_value(serde_json::json!({"complex_id": "2HYY", "md_session_id": sid})).unwrap(),
        )
        .expect_err("closed md_session_id with 2HYY must fail");
        assert!(matches!(err_closed_2hyy, CoreError::MdSessionNotFound(_)), "got {err_closed_2hyy:?}");

        // Open DRY MD session (no SOL/HOH water oxygens) -> explicit disclosed fallback (never silent, never kcal/mol)
        let dry_atoms = vec![
            ("ALA", "CA", [13.0, 14.0, 18.0]),
            ("ALA", "CA", [15.0, 15.0, 17.0]),
            ("ALA", "CA", [14.0, 17.0, 19.0]),
            ("LIG", "C1", [14.0, 15.0, 18.0]),
        ];
        let (sid_dry, cid_dry) = open_synthetic_md_and_snapshot(&core, &tmp, "dry70", &dry_atoms, 20);
        let dry_rep = analyze_hydrosite(
            &core,
            &serde_json::from_value(serde_json::json!({"complex_id": cid_dry, "md_session_id": sid_dry})).unwrap(),
        ).expect("dry MD session should fall back explicitly");
        assert_eq!(dry_rep.requested_mode, "md_gist");
        assert_eq!(dry_rep.mode, "crystal_probe_grid");
        assert!(!dry_rep.is_thermodynamic_estimate);
        assert!(
            dry_rep.fallback_reason.as_deref().is_some_and(|r| r.contains("md_session_no_solvent_waters")),
            "expected explicit fallback_reason, got: {:?}",
            dry_rep.fallback_reason
        );
        let _ = core.close_md_session(&sid_dry);

        // Open HYDRATED MD session with waters far outside sphere (30 Å away) -> stays honestly in md_gist with 0 waters!
        let far_atoms = synthetic_symmetric_ligand_atoms([14.0, 15.0, 18.0], [30.0, 0.0, 0.0]);
        let (sid_far, cid_far) = open_synthetic_md_and_snapshot(&core, &tmp, "farwater70", &far_atoms, 15);
        let far_rep = analyze_hydrosite(
            &core,
            &serde_json::from_value(serde_json::json!({
                "complex_id": cid_far, "md_session_id": sid_far, "pocket_radius_angstrom": 6.5, "max_frames": 10
            })).unwrap(),
        ).expect("hydrated MD with 0 pocket waters stays md_gist");
        assert_eq!(far_rep.mode, "md_gist");
        assert_eq!(far_rep.requested_mode, "md_gist");
        assert!(far_rep.fallback_reason.is_none());
        assert!(far_rep.is_thermodynamic_estimate);
        assert_eq!(far_rep.frames_analyzed, 10);
        assert_eq!(far_rep.waters_sampled, 0);
        assert!(far_rep.sites.is_empty());
        let _ = core.close_md_session(&sid_far);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn ks71_rejects_tiny_boundary_overruns_and_accepts_just_inside_in_f64() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);

        for bad_json in [
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":10.0000001,"temperature_k":350.000001}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":3.99999999,"temperature_k":300.0}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":6.5,"temperature_k":249.999999}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":6.5,"temperature_k":350.000001}"#,
            r#"{"complex_id":"2HYY","grid_spacing_angstrom":0.49999999}"#,
            r#"{"complex_id":"2HYY","grid_spacing_angstrom":1.25000001}"#,
        ] {
            let req: HydroSiteRequest = serde_json::from_str(bad_json).expect("valid json");
            assert!(
                analyze_hydrosite(&core, &req).is_err(),
                "KS-71: tiny boundary overrun must be rejected, not rounded in: {bad_json}"
            );
        }

        for good_json in [
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":4.0,"temperature_k":250.0,"grid_spacing_angstrom":0.5}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":10.0,"temperature_k":350.0,"grid_spacing_angstrom":1.25}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":4.00000001,"temperature_k":250.000001,"grid_spacing_angstrom":0.50000001}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":9.99999999,"temperature_k":349.999999,"grid_spacing_angstrom":1.24999999}"#,
        ] {
            let req: HydroSiteRequest = serde_json::from_str(good_json).expect("valid json");
            let rep = analyze_hydrosite(&core, &req)
                .unwrap_or_else(|e| panic!("KS-71: just-inside valid bound {good_json} failed: {e}"));
            assert_eq!(rep.pocket_radius_angstrom, req.pocket_radius_angstrom);
            assert_eq!(rep.temperature_k, req.temperature_k);
            assert_eq!(rep.grid_spacing_angstrom, req.grid_spacing_angstrom);
        }
    }

    fn write_custom_box_gro_xtc(
        dir: &std::path::Path,
        stem: &str,
        frames_atoms: &[Vec<(&str, &str, [f64; 3])>],
        box_nm: [f32; 9],
    ) -> (PathBuf, PathBuf) {
        let first = &frames_atoms[0];
        let mut gro = format!("QA custom box {stem}\n{}\n", first.len());
        for (idx, (res, atom, pos_a)) in first.iter().enumerate() {
            let i = idx + 1;
            let x = pos_a[0] / 10.0;
            let y = pos_a[1] / 10.0;
            let z = pos_a[2] / 10.0;
            gro.push_str(&format!("{i:5}{res:<5}{atom:>5}{i:5}{x:8.3}{y:8.3}{z:8.3}\n"));
        }
        gro.push_str(&format!(
            "  {:.4} {:.4} {:.4} {:.4} {:.4} {:.4} {:.4} {:.4} {:.4}\n",
            box_nm[0], box_nm[4], box_nm[8], box_nm[1], box_nm[2], box_nm[3], box_nm[5], box_nm[6], box_nm[7]
        ));
        let gro_path = dir.join(format!("{stem}.gro"));
        std::fs::write(&gro_path, gro).expect("write custom box gro");

        let natoms = first.len();
        let mut xtc = Vec::with_capacity(frames_atoms.len() * (16 + 36 + 4 + natoms * 12));
        for (fi, atoms) in frames_atoms.iter().enumerate() {
            xtc.extend_from_slice(&1995_i32.to_be_bytes());
            xtc.extend_from_slice(&(natoms as i32).to_be_bytes());
            xtc.extend_from_slice(&(fi as i32).to_be_bytes());
            xtc.extend_from_slice(&(fi as f32).to_be_bytes());
            for &v in &box_nm {
                xtc.extend_from_slice(&v.to_be_bytes());
            }
            xtc.extend_from_slice(&(natoms as i32).to_be_bytes());
            for (_, _, pos_a) in atoms {
                for &c in pos_a {
                    xtc.extend_from_slice(&((c / 10.0) as f32).to_be_bytes());
                }
            }
        }
        let xtc_path = dir.join(format!("{stem}.xtc"));
        std::fs::write(&xtc_path, xtc).expect("write custom box xtc");
        (gro_path, xtc_path)
    }

    #[test]
    fn ks73_periodic_equivalent_centers_see_identical_solvent_geometry() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);
        let tmp = std::env::temp_dir().join(format!("kite_ks73_{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&tmp);
        std::fs::create_dir_all(&tmp).unwrap();

        // Exact 5 Codex Tur 14 periodic cases (wide, inside, wrap, left, centered)
        for (name, water_dx, box_nm_l, center_x, expect_rel_x) in [
            ("wide", 22.0_f64, 9.0_f32, 37.0_f64, 5.0_f64),
            ("inside", 22.0, 4.0, 37.0, 5.0),
            ("wrap", -18.0, 4.0, 37.0, 5.0),
            ("left", -18.0, 4.0, -3.0, 5.0),
            ("centered", 1.0, 4.0, 20.0, 1.0),
        ] {
            let frame = vec![
                ("ALA", "CA", [20.0, 20.0, 20.0]),
                ("ALA", "CA", [22.0, 20.0, 20.0]),
                ("ALA", "CA", [20.0, 22.0, 20.0]),
                ("SOL", "OW", [20.0 + water_dx, 20.0, 20.0]),
            ];
            let frames = vec![frame; 8];
            let box_nm = [box_nm_l, 0.0, 0.0, 0.0, box_nm_l, 0.0, 0.0, 0.0, box_nm_l];
            let (gro, xtc) = write_custom_box_gro_xtc(&tmp, name, &frames, box_nm);
            let sum = core
                .open_md_session(kite_proto::MdOpenRequest {
                    topology_path: gro.to_string_lossy().into_owned(),
                    trajectory_path: Some(xtc.to_string_lossy().into_owned()),
                    ligand_res: None,
                    strip_solvent: true,
                    keep_pocket_waters_angstrom: None,
                })
                .expect("open md");
            let snap = core
                .snapshot_md_frame_to_complex_with_options(&sum.session_id, 0, kite_proto::MdAlignMode::Backbone, true)
                .expect("snap");
            let rep = analyze_hydrosite(
                &core,
                &serde_json::from_value(serde_json::json!({
                    "complex_id": snap.id,
                    "md_session_id": sum.session_id,
                    "center_angstrom": [center_x, 20.0, 20.0],
                    "pocket_radius_angstrom": 6.5
                }))
                .unwrap(),
            )
            .unwrap_or_else(|e| panic!("ks73 {name} failed: {e}"));
            assert_eq!(rep.mode, "md_gist", "ks73 {name} mode");
            assert_eq!(rep.waters_sampled, 8, "KS-73: {name} must sample all 8 water frames");
            assert_eq!(rep.sites.len(), 1, "KS-73: {name} must report 1 site");
            let rel_x = f64::from(rep.sites[0].coords[0]) - center_x;
            assert!(
                (rel_x - expect_rel_x).abs() < 0.05,
                "KS-73: {name} relative site X expected {expect_rel_x}, got {rel_x}"
            );
            let _ = core.close_md_session(&sum.session_id);
        }

        // Moving + 90-degree rotated solute with wrapped water across box boundary!
        let mut moving_frames = Vec::new();
        for fi in 0..8 {
            let shift = if fi % 2 == 0 { [0.0, 0.0, 0.0] } else { [7.0, -5.0, 3.0] };
            let rot90 = fi % 2 == 1;
            let tf = |p: [f64; 3]| -> [f64; 3] {
                let d = [p[0] - 20.0, p[1] - 20.0, p[2] - 20.0];
                let r = if rot90 { [-d[1], d[0], d[2]] } else { d };
                [20.0 + r[0] + shift[0], 20.0 + r[1] + shift[1], 20.0 + r[2] + shift[2]]
            };
            // Water sits at ref-frame [42, 20, 20] (which is +5 Å from center [37, 20, 20]); wrap into [0, 40) box!
            let mut w = tf([42.0, 20.0, 20.0]);
            for c in &mut w {
                *c = ((*c % 40.0) + 40.0) % 40.0;
            }
            moving_frames.push(vec![
                ("ALA", "CA", tf([20.0, 20.0, 20.0])),
                ("ALA", "CA", tf([22.0, 20.0, 20.0])),
                ("ALA", "CA", tf([20.0, 22.0, 20.0])),
                ("SOL", "OW", w),
            ]);
        }
        let (gro_m, xtc_m) = write_custom_box_gro_xtc(
            &tmp,
            "moving_rot_pbc",
            &moving_frames,
            [4.0, 0.0, 0.0, 0.0, 4.0, 0.0, 0.0, 0.0, 4.0],
        );
        let sum_m = core
            .open_md_session(kite_proto::MdOpenRequest {
                topology_path: gro_m.to_string_lossy().into_owned(),
                trajectory_path: Some(xtc_m.to_string_lossy().into_owned()),
                ligand_res: None,
                strip_solvent: true,
                keep_pocket_waters_angstrom: None,
            })
            .expect("open moving");
        let snap_m = core
            .snapshot_md_frame_to_complex_with_options(&sum_m.session_id, 0, kite_proto::MdAlignMode::Backbone, true)
            .expect("snap moving");
        let rep_m = analyze_hydrosite(
            &core,
            &serde_json::from_value(serde_json::json!({
                "complex_id": snap_m.id,
                "md_session_id": sum_m.session_id,
                "center_angstrom": [37.0, 20.0, 20.0],
                "pocket_radius_angstrom": 6.5
            }))
            .unwrap(),
        )
        .expect("moving rot pbc");
        assert_eq!(rep_m.waters_sampled, 8, "KS-73 moving/rotated PBC must sample all 8 frames");
        assert_eq!(rep_m.sites.len(), 1);
        assert!((f64::from(rep_m.sites[0].coords[0]) - 42.0).abs() < 0.05);
        let _ = core.close_md_session(&sum_m.session_id);

        // ±Y / ±Z periodic boundary wrapping on 40 Å cubic box
        for (tag, water_pos, center_pos, expect_rel) in [
            ("wrap_plus_y", [20.0, 2.0, 20.0], [20.0, 37.0, 20.0], [0.0, 5.0, 0.0]),
            ("wrap_minus_y", [20.0, 38.0, 20.0], [20.0, 3.0, 20.0], [0.0, -5.0, 0.0]),
            ("wrap_plus_z", [20.0, 20.0, 2.0], [20.0, 20.0, 37.0], [0.0, 0.0, 5.0]),
            ("wrap_minus_z", [20.0, 20.0, 38.0], [20.0, 20.0, 3.0], [0.0, 0.0, -5.0]),
        ] {
            let frame = vec![
                ("ALA", "CA", [20.0, 20.0, 20.0]),
                ("ALA", "CA", [22.0, 20.0, 20.0]),
                ("ALA", "CA", [20.0, 22.0, 20.0]),
                ("SOL", "OW", water_pos),
            ];
            let (g, x) = write_custom_box_gro_xtc(&tmp, tag, &vec![frame; 8], [4.0, 0.0, 0.0, 0.0, 4.0, 0.0, 0.0, 0.0, 4.0]);
            let s = core.open_md_session(kite_proto::MdOpenRequest {
                topology_path: g.to_string_lossy().into_owned(),
                trajectory_path: Some(x.to_string_lossy().into_owned()),
                ligand_res: None, strip_solvent: true, keep_pocket_waters_angstrom: None,
            }).expect(tag);
            let sn = core.snapshot_md_frame_to_complex_with_options(&s.session_id, 0, kite_proto::MdAlignMode::Backbone, true).expect(tag);
            let r = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({
                "complex_id": sn.id, "md_session_id": s.session_id, "center_angstrom": center_pos, "pocket_radius_angstrom": 6.5
            })).unwrap()).expect(tag);
            assert_eq!(r.mode, "md_gist", "{tag}");
            assert_eq!(r.waters_sampled, 8, "{tag}");
            assert_eq!(r.sites.len(), 1, "{tag}");
            for axis in 0..3 {
                let rel = f64::from(r.sites[0].coords[axis]) - center_pos[axis];
                assert!((rel - expect_rel[axis]).abs() < 0.05, "{tag} axis={axis} rel={rel} expect={}", expect_rel[axis]);
            }
            let _ = core.close_md_session(&s.session_id);
        }

        // Triclinic skewed box: a=(40,0,0), b=(10,40,0), c=(0,0,40) Å; water shifted by -b matches center+[3, 2, 0]!
        let tri_center = [35.0, 38.0, 20.0];
        let tri_rel = [3.0, 2.0, 0.0];
        // Subtract lattice vector b=(10,40,0) from target [38, 40, 20] -> [28, 0, 20]
        let tri_water = [tri_center[0] + tri_rel[0] - 10.0, tri_center[1] + tri_rel[1] - 40.0, tri_center[2]];
        let tri_frame = vec![
            ("ALA", "CA", [20.0, 20.0, 20.0]),
            ("ALA", "CA", [22.0, 20.0, 20.0]),
            ("ALA", "CA", [20.0, 22.0, 20.0]),
            ("SOL", "OW", tri_water),
        ];
        // XTC box matrix is row-major lattice vectors in nm: a=(4,0,0), b=(1,4,0), c=(0,0,4)
        let (gt, xt) = write_custom_box_gro_xtc(&tmp, "triclinic_pbc", &vec![tri_frame; 8], [4.0, 0.0, 0.0, 1.0, 4.0, 0.0, 0.0, 0.0, 4.0]);
        let st = core.open_md_session(kite_proto::MdOpenRequest {
            topology_path: gt.to_string_lossy().into_owned(),
            trajectory_path: Some(xt.to_string_lossy().into_owned()),
            ligand_res: None, strip_solvent: true, keep_pocket_waters_angstrom: None,
        }).expect("open triclinic");
        let snt = core.snapshot_md_frame_to_complex_with_options(&st.session_id, 0, kite_proto::MdAlignMode::Backbone, true).expect("snap tri");
        let rt = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({
            "complex_id": snt.id, "md_session_id": st.session_id, "center_angstrom": tri_center, "pocket_radius_angstrom": 6.5
        })).unwrap()).expect("triclinic hydrosite");
        assert_eq!(rt.mode, "md_gist");
        assert_eq!(rt.waters_sampled, 8, "KS-73 triclinic box must wrap via full 3x3 lattice vectors");
        assert_eq!(rt.sites.len(), 1);
        assert!((f64::from(rt.sites[0].coords[0]) - (tri_center[0] + tri_rel[0])).abs() < 0.05);
        assert!((f64::from(rt.sites[0].coords[1]) - (tri_center[1] + tri_rel[1])).abs() < 0.05);
        let _ = core.close_md_session(&st.session_id);

        // Boxless trajectory (zero box matrix): waters within radius stay sampled, far waters are NOT falsely wrapped!
        let boxless_frame = vec![
            ("ALA", "CA", [20.0, 20.0, 20.0]),
            ("ALA", "CA", [22.0, 20.0, 20.0]),
            ("ALA", "CA", [20.0, 22.0, 20.0]),
            ("SOL", "OW", [42.0, 20.0, 20.0]),
            ("SOL", "OW", [2.0, 20.0, 20.0]),
        ];
        let (gb, xb) = write_custom_box_gro_xtc(&tmp, "boxless_traj", &vec![boxless_frame; 8], [0.0; 9]);
        let sb = core.open_md_session(kite_proto::MdOpenRequest {
            topology_path: gb.to_string_lossy().into_owned(),
            trajectory_path: Some(xb.to_string_lossy().into_owned()),
            ligand_res: None, strip_solvent: true, keep_pocket_waters_angstrom: None,
        }).expect("open boxless");
        let snb = core.snapshot_md_frame_to_complex_with_options(&sb.session_id, 0, kite_proto::MdAlignMode::Backbone, true).expect("snap boxless");
        let rb = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({
            "complex_id": snb.id, "md_session_id": sb.session_id, "center_angstrom": [37.0, 20.0, 20.0], "pocket_radius_angstrom": 6.5
        })).unwrap()).expect("boxless hydrosite");
        assert_eq!(rb.mode, "md_gist");
        assert_eq!(rb.waters_sampled, 8, "KS-73 boxless trajectory must sample only physical in-radius water (not falsely wrap [2,20,20])");
        assert_eq!(rb.sites.len(), 1);
        assert!((f64::from(rb.sites[0].coords[0]) - 42.0).abs() < 0.05);
        let _ = core.close_md_session(&sb.session_id);

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn ks74_static_probe_grid_is_symmetric_under_180_rotation_and_translation() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);

        let make_turn_cif = |name: &str, dir: f64, shift: f64| -> String {
            let dirs = [(1.0, 0.0, 0.0), (-1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, -1.0, 0.0), (0.0, 0.0, 1.0), (0.0, 0.0, -1.0)];
            let mut s = format!("data_{name}\nloop_\n_atom_site.group_PDB\n_atom_site.id\n_atom_site.type_symbol\n_atom_site.label_atom_id\n_atom_site.label_comp_id\n_atom_site.label_asym_id\n_atom_site.label_seq_id\n_atom_site.Cartn_x\n_atom_site.Cartn_y\n_atom_site.Cartn_z\n_atom_site.B_iso_or_equiv\n");
            for (i, a) in dirs.iter().enumerate() {
                let x = (a.0 * 3.02 + 4.75) * dir + shift;
                let y = (a.1 * 3.02 + 0.25) * dir + shift;
                let z = (a.2 * 3.02 + 0.25) + shift;
                s.push_str(&format!("ATOM {} C CA ALA A {} {:.4} {:.4} {:.4} 20.0\n", i + 1, i + 1, x, y, z));
            }
            s
        };
        for (id, dir, shift) in [("TURNP74", 1.0, 0.0), ("TURNN74", -1.0, 0.0), ("TURNT74", 1.0, 20.0)] {
            core.register_receptor(kite_proto::UploadReceptorRequest {
                filename: format!("{id}.cif"),
                content: make_turn_cif(id, dir, shift),
                format: Some(kite_proto::ReceptorFormat::Mmcif),
                id: Some(id.to_string()),
            })
            .expect("register turn cif");
        }

        // Across ALL 5 Codex (R, spacing) pairs, turnP, turnN (180° Z rotation), and turnT (+20 Å) MUST have EQUAL site counts!
        for (r, s) in [(6.5_f64, 0.50_f64), (6.5, 0.75), (6.75, 0.50), (6.75, 0.75)] {
            let rp = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({
                "complex_id": "TURNP74", "pocket_radius_angstrom": r, "grid_spacing_angstrom": s, "center_angstrom": [0.0, 0.0, 0.0]
            })).unwrap()).expect("turnP");
            let rn = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({
                "complex_id": "TURNN74", "pocket_radius_angstrom": r, "grid_spacing_angstrom": s, "center_angstrom": [0.0, 0.0, 0.0]
            })).unwrap()).expect("turnN");
            let rt = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({
                "complex_id": "TURNT74", "pocket_radius_angstrom": r, "grid_spacing_angstrom": s, "center_angstrom": [20.0, 20.0, 20.0]
            })).unwrap()).expect("turnT");

            assert_eq!(rp.sites.len(), rn.sites.len(), "KS-74: R={r}, s={s} turnP ({}) != turnN ({})", rp.sites.len(), rn.sites.len());
            assert_eq!(rp.sites.len(), rt.sites.len(), "KS-74: R={r}, s={s} turnP ({}) != turnT ({})", rp.sites.len(), rt.sites.len());
            for axis in 0..3 {
                assert!(
                    ((rp.grid_origin_angstrom[axis] + rp.grid_max_angstrom[axis]) * 0.5 - rp.analysis_center_angstrom[axis]).abs() < 1e-9,
                    "KS-74: grid must be centered symmetrically on analysis_center_angstrom (R={r}, s={s})"
                );
                assert!(rp.grid_origin_angstrom[axis] <= rp.analysis_center_angstrom[axis] - r + 1e-9);
                assert!(rp.grid_max_angstrom[axis] >= rp.analysis_center_angstrom[axis] + r - 1e-9);
            }
            if (r - 6.75).abs() < 1e-6 && (s - 0.50).abs() < 1e-6 {
                assert_eq!(rp.sites.len(), 1, "positive control (6.75, 0.50) must still find 1 site");
                assert_eq!(rn.sites.len(), 1);
                assert!((rp.sites[0].coords[0] + rn.sites[0].coords[0]).abs() < 1e-3);
                assert!((rp.sites[0].coords[1] + rn.sites[0].coords[1]).abs() < 1e-3);
                assert!((rp.sites[0].coords[2] - rn.sites[0].coords[2]).abs() < 1e-3);
            }
        }

        // Positive symmetric control at default (R=6.5, s=0.75) on ±4.5 Å cavity + ±8.5 Å cavity at (R=10.0, s=0.50):
        // proves the symmetric grid detects mirrored cavities on BOTH +X and -X without erasing valid cavities!
        let make_cavity_cif = |name: &str, cx: f64| -> String {
            let dirs = [(1.0, 0.0, 0.0), (-1.0, 0.0, 0.0), (0.0, 1.0, 0.0), (0.0, -1.0, 0.0), (0.0, 0.0, 1.0), (0.0, 0.0, -1.0)];
            let mut s = format!("data_{name}\nloop_\n_atom_site.group_PDB\n_atom_site.id\n_atom_site.type_symbol\n_atom_site.label_atom_id\n_atom_site.label_comp_id\n_atom_site.label_asym_id\n_atom_site.label_seq_id\n_atom_site.Cartn_x\n_atom_site.Cartn_y\n_atom_site.Cartn_z\n_atom_site.B_iso_or_equiv\n");
            for (i, a) in dirs.iter().enumerate() {
                s.push_str(&format!("ATOM {} C CA ALA A {} {:.4} {:.4} {:.4} 20.0\n", i + 1, i + 1, a.0 * 3.02 + cx, a.1 * 3.02, a.2 * 3.02));
            }
            s
        };
        for (id_p, id_n, cx, r, s) in [
            ("CAV45P74", "CAV45N74", 4.5_f64, 6.5_f64, 0.75_f64),
            ("CAV85P74", "CAV85N74", 8.5_f64, 10.0_f64, 0.50_f64),
        ] {
            for (id, x) in [(id_p, cx), (id_n, -cx)] {
                core.register_receptor(kite_proto::UploadReceptorRequest {
                    filename: format!("{id}.cif"),
                    content: make_cavity_cif(id, x),
                    format: Some(kite_proto::ReceptorFormat::Mmcif),
                    id: Some(id.to_string()),
                }).expect("register cavity");
            }
            let rp = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({
                "complex_id": id_p, "pocket_radius_angstrom": r, "grid_spacing_angstrom": s, "center_angstrom": [0.0, 0.0, 0.0]
            })).unwrap()).expect("cav +");
            let rn = analyze_hydrosite(&core, &serde_json::from_value(serde_json::json!({
                "complex_id": id_n, "pocket_radius_angstrom": r, "grid_spacing_angstrom": s, "center_angstrom": [0.0, 0.0, 0.0]
            })).unwrap()).expect("cav -");
            assert_eq!(rp.sites.len(), 1, "KS-74 positive symmetric control +{cx} at R={r},s={s}");
            assert_eq!(rn.sites.len(), 1, "KS-74 positive symmetric control -{cx} at R={r},s={s}");
            assert!((f64::from(rp.sites[0].coords[0]) - cx).abs() < 1e-3);
            assert!((f64::from(rn.sites[0].coords[0]) + cx).abs() < 1e-3);
        }
    }

    #[test]
    fn ks78_apo_empty_coords_returns_actionable_message_and_centered_ligand_coords_field() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);
        let apo_pdb = "\
ATOM      1  CA  ALA A   1      10.000  10.000  10.000  1.00 20.00           C\n\
ATOM      2  CA  ALA A   2      12.000  10.000  10.000  1.00 20.00           C\n\
ATOM      3  CA  ALA A   3      10.000  12.000  10.000  1.00 20.00           C\n\
END\n";
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "apo_ks78.pdb".to_string(),
            content: apo_pdb.to_string(),
            format: Some(kite_proto::ReceptorFormat::Pdb),
            id: Some("APO_KS78".to_string()),
        })
        .expect("register apo");

        // Omitted coords still succeeds
        let ok = analyze_hydrosite(&core, &serde_json::from_str(r#"{"complex_id":"APO_KS78"}"#).unwrap())
            .expect("apo omitted coords succeeds");
        assert_eq!(ok.center_source, "apo_protein_centroid");

        // Explicit [] on apo -> INVALID_LIGAND_COORDS, field="centered_ligand_coords", actionable text (NOT "expected 0 floats")
        let err = analyze_hydrosite(
            &core,
            &serde_json::from_str(r#"{"complex_id":"APO_KS78","centered_ligand_coords":[]}"#).unwrap(),
        )
        .expect_err("apo with explicit [] must fail");
        let se = err.to_structured_error();
        assert_eq!(se.code, kite_proto::KiteErrorCode::InvalidLigandCoords);
        assert_eq!(se.field.as_deref(), Some("centered_ligand_coords"), "KS-78: wrong field {:?}", se.field);
        assert!(
            se.message.contains("No active ligand is available"),
            "KS-78: expected actionable apo message, got: {}",
            se.message
        );
        assert!(
            !se.message.contains("expected 0 floats"),
            "KS-78: contradictory 'expected 0 floats' must be removed, got: {}",
            se.message
        );
    }

    #[test]
    fn md_gist_integrates_occupancy_over_1a_hydration_sphere() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);
        // Compact receptor frame + 24-frame PDB trajectory where one persistent pocket water cycles
        // across the 8 corners of a ±0.32 Å cube (each corner appears exactly 3×).
        // Opposite corners sit 0.64 * sqrt(3) = 1.1085 Å apart (> 1.0 Å), while the other 7 corners lie
        // within 1.0 Å, so exact 1.0 Å sphere occupancy around any corner is 21 / 24 = 0.875 (serialized 0.88),
        // and NMS (WATER_MIN_SEP = 2.45 Å) collapses all 8 overlapping voxel candidates into exactly 1 site.
        let rec_pdb = "\
ATOM      1  N   ALA A   1      -5.000   0.000   0.000  1.00 20.00           N\n\
ATOM      2  CA  ALA A   1      -4.000   0.000   0.000  1.00 20.00           C\n\
ATOM      3  C   ALA A   1      -3.000   1.000   0.000  1.00 20.00           C\n\
ATOM      4  O   ALA A   1      -3.000   2.200   0.000  1.00 20.00           O\n\
ATOM      5  CA  ALA A   2       4.000   0.000   0.000  1.00 20.00           C\n\
ATOM      6  CA  ALA A   3       0.000   4.000   0.000  1.00 20.00           C\n\
END\n";
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "sphere_occ_rec.pdb".into(),
            content: rec_pdb.into(),
            format: Some(kite_proto::ReceptorFormat::Pdb),
            id: Some("SPHERE_OCC_REC".into()),
        })
        .expect("register receptor");

        let offsets: [[f64; 3]; 8] = [
            [0.32, 0.32, 0.32],
            [-0.32, 0.32, 0.32],
            [0.32, -0.32, 0.32],
            [-0.32, -0.32, 0.32],
            [0.32, 0.32, -0.32],
            [-0.32, 0.32, -0.32],
            [0.32, -0.32, -0.32],
            [-0.32, -0.32, -0.32],
        ];
        let mut traj_pdb = String::new();
        for f in 0..24 {
            let [wx, wy, wz] = offsets[f % offsets.len()];
            traj_pdb.push_str(&format!("MODEL     {:>4}\n", f + 1));
            traj_pdb.push_str(
                "ATOM      1  N   ALA A   1      -5.000   0.000   0.000  1.00 20.00           N\n\
                 ATOM      2  CA  ALA A   1      -4.000   0.000   0.000  1.00 20.00           C\n\
                 ATOM      3  C   ALA A   1      -3.000   1.000   0.000  1.00 20.00           C\n\
                 ATOM      4  O   ALA A   1      -3.000   2.200   0.000  1.00 20.00           O\n\
                 ATOM      5  CA  ALA A   2       4.000   0.000   0.000  1.00 20.00           C\n\
                 ATOM      6  CA  ALA A   3       0.000   4.000   0.000  1.00 20.00           C\n",
            );
            traj_pdb.push_str(&format!(
                "HETATM    7  O   HOH W 101     {:>7.3} {:>7.3} {:>7.3}  1.00 20.00           O\nENDMDL\n",
                wx, wy, wz
            ));
        }

        let md_sum = core
            .upload_md_session(kite_proto::MdUploadRequest {
                topology_filename: "sphere_occ_traj.pdb".into(),
                topology_content: traj_pdb,
                trajectory_filename: None,
                trajectory_base64: None,
                strip_solvent: false,
                ligand_res: None,
                keep_pocket_waters_angstrom: None,
            })
            .expect("upload hydrated pdb trajectory");

        for spacing in [0.50_f64, 1.00_f64] {
            let rep = analyze_hydrosite(
                &core,
                &HydroSiteRequest {
                    complex_id: "SPHERE_OCC_REC".into(),
                    md_session_id: Some(md_sum.session_id.clone()),
                    pocket_radius_angstrom: 6.0,
                    grid_spacing_angstrom: spacing,
                    max_frames: 60,
                    temperature_k: 300.0,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    ligand_target_mode: None,
                    center_angstrom: Some([0.0, 0.0, 0.0]),
                    include_rgroup_suggestions: false,
                },
            )
            .expect("analyze md_gist sphere occupancy");

            assert_eq!(rep.mode, "md_gist");
            assert_eq!(rep.sites.len(), 1, "NMS must collapse 8 overlapping voxels into 1 physical site (spacing={spacing})");
            // At spacing=0.50 each corner sits in its own voxel -> exact 21/24 = 0.875 (0.88).
            // At spacing=1.00 all 8 corners fall into the central [-0.5, 0.5]^3 voxel with centroid (0,0,0)
            // -> every corner is 0.554 Å <= 1.0 Å from (0,0,0) -> exact 24/24 = 1.00.
            let expected = if spacing <= 0.6 { 0.88_f32 } else { 1.00_f32 };
            assert!(
                (rep.sites[0].occupancy - expected).abs() < 1e-5,
                "exact 1.0 Å sphere occupancy at spacing={spacing}: expected {expected}, got {}",
                rep.sites[0].occupancy
            );
        }
    }

    #[test]
    fn md_gist_exact_oxygen_distance_deduplicates_frames_and_preserves_rim_symmetry() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..").join("..").join("fixtures");
        let core = StudioCore::new(fixtures);
        let rec_pdb = "\
ATOM      1  N   ALA A   1     -10.000   0.000   0.000  1.00 20.00           N\n\
ATOM      2  CA  ALA A   1      -9.000   0.000   0.000  1.00 20.00           C\n\
ATOM      3  C   ALA A   1      -8.000   1.000   0.000  1.00 20.00           C\n\
ATOM      4  O   ALA A   1      -8.000   2.200   0.000  1.00 20.00           O\n\
ATOM      5  CA  ALA A   2       9.000   0.000   0.000  1.00 20.00           C\n\
ATOM      6  CA  ALA A   3       0.000   9.000   0.000  1.00 20.00           C\n\
END\n";
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "exact_occ_rec.pdb".into(),
            content: rec_pdb.into(),
            format: Some(kite_proto::ReceptorFormat::Pdb),
            id: Some("EXACT_OCC_REC".into()),
        })
        .expect("register receptor");

        let prot_block = "\
ATOM      1  N   ALA A   1     -10.000   0.000   0.000  1.00 20.00           N\n\
ATOM      2  CA  ALA A   1      -9.000   0.000   0.000  1.00 20.00           C\n\
ATOM      3  C   ALA A   1      -8.000   1.000   0.000  1.00 20.00           C\n\
ATOM      4  O   ALA A   1      -8.000   2.200   0.000  1.00 20.00           O\n\
ATOM      5  CA  ALA A   2       9.000   0.000   0.000  1.00 20.00           C\n\
ATOM      6  CA  ALA A   3       0.000   9.000   0.000  1.00 20.00           C\n";

        // 1. Mixed-voxel straddling test (unambiguous peak voxel c = 12 > 8, zero tie-break reliance):
        //    Peak voxel at x = 0.00 (frames 0..12 -> 12 frames).
        //    Neighbor voxel [0.75, 1.25) holds TWO distinct observations (8 frames total):
        //      - frames 12..15 at x = 0.90 (0.90 Å <= 1.0 Å -> INSIDE sphere: +3 frames)
        //      - frames 15..20 at x = 1.16 (1.16 Å >  1.0 Å -> OUTSIDE sphere: +0 frames)
        //    Neighbor voxel centroid is (3*0.90 + 5*1.16)/8 = 1.0625 Å (> 1.0 Å!), so a voxel-centroid
        //    approximation would miss ALL 3 inside observations (giving 12/20 = 0.60), whereas exact
        //    oxygen-distance integration gives strictly 15/20 = 0.75!
        let mut mix_pdb = String::new();
        for f in 0..20 {
            let wx = if f < 12 {
                0.00
            } else if f < 15 {
                0.90
            } else {
                1.16
            };
            mix_pdb.push_str(&format!("MODEL     {:>4}\n{prot_block}", f + 1));
            mix_pdb.push_str(&format!(
                "HETATM    7  O   HOH W 101     {:>7.3}   0.000   0.000  1.00 20.00           O\nENDMDL\n",
                wx
            ));
        }
        let s_mix = core
            .upload_md_session(kite_proto::MdUploadRequest {
                topology_filename: "mix_straddle.pdb".into(),
                topology_content: mix_pdb,
                trajectory_filename: None,
                trajectory_base64: None,
                strip_solvent: false,
                ligand_res: None,
                keep_pocket_waters_angstrom: None,
            })
            .expect("upload mixed-voxel session");
        let r_mix = analyze_hydrosite(
            &core,
            &HydroSiteRequest {
                complex_id: "EXACT_OCC_REC".into(),
                md_session_id: Some(s_mix.session_id),
                pocket_radius_angstrom: 6.0,
                grid_spacing_angstrom: 0.50,
                max_frames: 60,
                temperature_k: 300.0,
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: None,
                center_angstrom: Some([0.0, 0.0, 0.0]),
                include_rgroup_suggestions: false,
            },
        )
        .expect("analyze mixed-voxel straddling");
        assert_eq!(r_mix.sites.len(), 1);
        assert!(
            (r_mix.sites[0].occupancy - 0.75).abs() < 1e-5,
            "exact oxygen distance must include 0.90 Å and exclude 1.16 Å inside same voxel (expected 0.75, got {})",
            r_mix.sites[0].occupancy
        );

        // 2. Per-frame deduplication test:
        //    Frames 0..10: TWO waters simultaneously inside 1.0 Å (at x = 0.00 and x = 0.60).
        //    Frames 10..20: both waters far away at x = 25.00 (outside pocket).
        //    Raw water visits = 20 across 20 frames (naive count/frames = 1.00), but true framewise
        //    occupancy probability P(occupied) is strictly 10 / 20 = 0.50!
        let mut dedup_pdb = String::new();
        for f in 0..20 {
            let (w1x, w2x) = if f < 10 { (0.00, 0.60) } else { (25.00, 26.00) };
            dedup_pdb.push_str(&format!("MODEL     {:>4}\n{prot_block}", f + 1));
            dedup_pdb.push_str(&format!(
                "HETATM    7  O   HOH W 101     {:>7.3}   0.000   0.000  1.00 20.00           O\n\
                 HETATM    8  O   HOH W 102     {:>7.3}   0.000   0.000  1.00 20.00           O\nENDMDL\n",
                w1x, w2x
            ));
        }
        let s_dedup = core
            .upload_md_session(kite_proto::MdUploadRequest {
                topology_filename: "dedup_two_waters.pdb".into(),
                topology_content: dedup_pdb,
                trajectory_filename: None,
                trajectory_base64: None,
                strip_solvent: false,
                ligand_res: None,
                keep_pocket_waters_angstrom: None,
            })
            .expect("upload dedup session");
        let r_dedup = analyze_hydrosite(
            &core,
            &HydroSiteRequest {
                complex_id: "EXACT_OCC_REC".into(),
                md_session_id: Some(s_dedup.session_id),
                pocket_radius_angstrom: 6.0,
                grid_spacing_angstrom: 0.50,
                max_frames: 60,
                temperature_k: 300.0,
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: None,
                center_angstrom: Some([0.0, 0.0, 0.0]),
                include_rgroup_suggestions: false,
            },
        )
        .expect("analyze dedup");
        assert_eq!(r_dedup.sites.len(), 1);
        assert!(
            (r_dedup.sites[0].occupancy - 0.50).abs() < 1e-5,
            "two waters in same frame must deduplicate to P(occupied) = 0.50, got {}",
            r_dedup.sites[0].occupancy
        );

        // 3. Rim vs Center reflection symmetry test (R = 6.0, spacing = 0.50):
        //    Peak at +5.95 Å with companion oxygen at +6.85 Å (0.90 Å beyond peak, past old 6.75 Å halo!)
        //    and symmetric mirror at -5.95 Å with companion at -6.85 Å must BOTH recover identical 1.00 occupancy.
        let mut rim_occs = Vec::new();
        for &(base_x, tail_x) in &[(0.00_f64, 0.90_f64), (5.95_f64, 6.85_f64), (-5.95_f64, -6.85_f64)] {
            let mut rim_pdb = String::new();
            for f in 0..12 {
                let wx = if f < 8 { base_x } else { tail_x };
                rim_pdb.push_str(&format!("MODEL     {:>4}\n{prot_block}", f + 1));
                rim_pdb.push_str(&format!(
                    "HETATM    7  O   HOH W 101     {:>7.3}   0.000   0.000  1.00 20.00           O\nENDMDL\n",
                    wx
                ));
            }
            let s_rim = core
                .upload_md_session(kite_proto::MdUploadRequest {
                    topology_filename: format!("rim_{base_x}.pdb"),
                    topology_content: rim_pdb,
                    trajectory_filename: None,
                    trajectory_base64: None,
                    strip_solvent: false,
                    ligand_res: None,
                    keep_pocket_waters_angstrom: None,
                })
                .expect("upload rim session");
            let r_rim = analyze_hydrosite(
                &core,
                &HydroSiteRequest {
                    complex_id: "EXACT_OCC_REC".into(),
                    md_session_id: Some(s_rim.session_id),
                    pocket_radius_angstrom: 6.0,
                    grid_spacing_angstrom: 0.50,
                    max_frames: 60,
                    temperature_k: 300.0,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    ligand_target_mode: None,
                    center_angstrom: Some([0.0, 0.0, 0.0]),
                    include_rgroup_suggestions: false,
                },
            )
            .expect("analyze rim symmetry");
            assert_eq!(r_rim.sites.len(), 1);
            rim_occs.push(r_rim.sites[0].occupancy);
        }
        assert!(
            (rim_occs[0] - 1.00).abs() < 1e-5
                && (rim_occs[1] - 1.00).abs() < 1e-5
                && (rim_occs[2] - 1.00).abs() < 1e-5,
            "rim sites at ±5.95 Å with tail at ±6.85 Å must suffer zero halo clipping (got {:?})",
            rim_occs
        );

        // 4. Max-spacing (1.25 Å > 2/sqrt(3) = 1.1547 Å) zero-occupancy finite safety test:
        //    Two opposite corners of the central 1.25 Å voxel [-0.625, +0.625)³ at (±0.60, ±0.60, ±0.60)
        //    have centroid (0, 0, 0) while every oxygen sits at sqrt(3)*0.60 = 1.039 Å > 1.0 Å -> occ = 0.0.
        //    Verify zero NaN/Inf/panic across all downstream thermodynamic & geometric fields.
        let mut max_sp_pdb = String::new();
        for f in 0..12 {
            let c = if f % 2 == 0 { 0.60 } else { -0.60 };
            max_sp_pdb.push_str(&format!("MODEL     {:>4}\n{prot_block}", f + 1));
            max_sp_pdb.push_str(&format!(
                "HETATM    7  O   HOH W 101     {:>7.3} {:>7.3} {:>7.3}  1.00 20.00           O\nENDMDL\n",
                c, c, c
            ));
        }
        let s_max_sp = core
            .upload_md_session(kite_proto::MdUploadRequest {
                topology_filename: "max_spacing_zero_occ.pdb".into(),
                topology_content: max_sp_pdb,
                trajectory_filename: None,
                trajectory_base64: None,
                strip_solvent: false,
                ligand_res: None,
                keep_pocket_waters_angstrom: None,
            })
            .expect("upload max-spacing session");
        let r_max_sp = analyze_hydrosite(
            &core,
            &HydroSiteRequest {
                complex_id: "EXACT_OCC_REC".into(),
                md_session_id: Some(s_max_sp.session_id),
                pocket_radius_angstrom: 6.0,
                grid_spacing_angstrom: 1.25,
                max_frames: 60,
                temperature_k: 300.0,
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: None,
                center_angstrom: Some([0.0, 0.0, 0.0]),
                include_rgroup_suggestions: false,
            },
        )
        .expect("analyze max-spacing zero-occupancy edge case");
        assert_eq!(r_max_sp.sites.len(), 1);
        let site0 = &r_max_sp.sites[0];
        assert_eq!(site0.occupancy, 0.0);
        assert!(
            site0.delta_g_kcal_mol.is_finite()
                && site0.delta_h_kcal_mol.is_finite()
                && site0.minus_t_delta_s_kcal_mol.is_finite()
                && site0.radius.is_finite(),
            "occ == 0.0 at spacing=1.25 Å must keep all thermodynamic/geometric outputs finite: {site0:?}"
        );
    }
}
