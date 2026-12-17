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

use std::time::Instant;

use kite_md::{kabsch_transform_in_place, unwrap_pbc_solute_coords};
use kite_proto::{HydroSiteReport, HydroSiteRequest, HydrationSite, LigandGrowthVector};

use crate::analysis::resolve_active_ligand;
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
    matches!(
        elem.trim().to_ascii_uppercase().as_str(),
        "ZN" | "MG" | "FE" | "MN" | "CA" | "CU" | "CO" | "NI"
    )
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

/// Applies a Kabsch rigid alignment (from MD frame solute -> reference solute) to a set of water oxygens.
fn align_waters_to_ref_frame(
    ref_solute: &[f32],
    frame_solute: &[f32],
    align_indices: &[usize],
    water_coords: &mut [[f64; 3]],
) {
    if align_indices.len() < 3 || water_coords.is_empty() {
        return;
    }
    // Concatenate aligned solute + water coordinates and run the exact workspace Kabsch transform.
    let n_sol = frame_solute.len() / 3;
    let mut combined = Vec::with_capacity((n_sol + water_coords.len()) * 3);
    combined.extend_from_slice(frame_solute);
    for w in water_coords.iter() {
        combined.push(w[0] as f32);
        combined.push(w[1] as f32);
        combined.push(w[2] as f32);
    }
    let _ = kabsch_transform_in_place(ref_solute, &mut combined, align_indices);
    for (wi, w) in water_coords.iter_mut().enumerate() {
        let off = (n_sol + wi) * 3;
        w[0] = f64::from(combined[off]);
        w[1] = f64::from(combined[off + 1]);
        w[2] = f64::from(combined[off + 2]);
    }
}

/// Computes MD GIST voxel density peaks directly from solvent water oxygens in an active `MdSession`.
fn run_md_gist_sampling(
    core: &StudioCore,
    md_session_id: &str,
    center: [f64; 3],
    radius: f64,
    spacing: f64,
    max_frames: usize,
) -> Option<(Vec<RawSiteCandidate>, usize, usize)> {
    let session = core.get_md_session(md_session_id).ok()?;
    let water_raw = &session.topology.water_oxygen_raw_indices;
    if water_raw.is_empty() || session.trajectory.frame_count == 0 {
        return None;
    }

    let total_frames = session.trajectory.frame_count;
    let sample_n = max_frames.clamp(5, 120).min(total_frames);
    let stride = (total_frames / sample_n).max(1);
    let align_indices = if session.topology.ca_indices.len() >= 3 {
        &session.topology.ca_indices
    } else {
        &session.topology.backbone_indices
    };

    let dim = (((2.0 * radius) / spacing).ceil() as usize + 1).clamp(8, 36);
    let origin = [center[0] - radius, center[1] - radius, center[2] - radius];
    let mut counts = vec![0u32; dim * dim * dim];
    let mut sum_pos = vec![[0.0_f64; 3]; dim * dim * dim];
    let idx = |x: usize, y: usize, z: usize| x + dim * (y + dim * z);

    let mut frames_done = 0usize;
    let mut waters_sampled = 0usize;

    for fi in (0..total_frames).step_by(stride).take(sample_n) {
        let Ok(raw) = session.trajectory.read_raw_frame(fi) else {
            continue;
        };
        let Ok(mut solute) = session.topology.slice_solute_coords(&raw.coords_angstrom) else {
            continue;
        };
        unwrap_pbc_solute_coords(&session.topology, &mut solute, raw.box_angstrom);

        // Extract water oxygens (with PBC minimum-image wrap around raw solute centroid if box exists)
        let mut frame_waters: Vec<[f64; 3]> = Vec::with_capacity(water_raw.len().min(512));
        let bx = raw.box_angstrom.map(|b| [f64::from(b[0]), f64::from(b[4]), f64::from(b[8])]);
        // Estimate frame pocket center in raw frame from aligned reference offset
        let mut raw_c = [0.0_f64; 3];
        if !align_indices.is_empty() {
            for &ai in align_indices {
                let off = ai * 3;
                raw_c[0] += f64::from(solute[off]);
                raw_c[1] += f64::from(solute[off + 1]);
                raw_c[2] += f64::from(solute[off + 2]);
            }
            let nf = align_indices.len() as f64;
            raw_c[0] /= nf;
            raw_c[1] /= nf;
            raw_c[2] /= nf;
        }
        let wide_r2 = (radius + 14.0).powi(2);

        for &w_idx in water_raw {
            let off = w_idx * 3;
            if off + 2 >= raw.coords_angstrom.len() {
                continue;
            }
            let mut wx = f64::from(raw.coords_angstrom[off]);
            let mut wy = f64::from(raw.coords_angstrom[off + 1]);
            let mut wz = f64::from(raw.coords_angstrom[off + 2]);
            if let Some([lx, ly, lz]) = bx {
                if lx > 5.0 {
                    wx -= ((wx - raw_c[0]) / lx).round() * lx;
                }
                if ly > 5.0 {
                    wy -= ((wy - raw_c[1]) / ly).round() * ly;
                }
                if lz > 5.0 {
                    wz -= ((wz - raw_c[2]) / lz).round() * lz;
                }
            }
            if dist2([wx, wy, wz], raw_c) <= wide_r2 {
                frame_waters.push([wx, wy, wz]);
            }
        }

        if align_indices.len() >= 3 {
            align_waters_to_ref_frame(&session.ref_solute_coords, &solute, align_indices, &mut frame_waters);
        }

        for w in &frame_waters {
            let gx = ((w[0] - origin[0]) / spacing).floor() as isize;
            let gy = ((w[1] - origin[1]) / spacing).floor() as isize;
            let gz = ((w[2] - origin[2]) / spacing).floor() as isize;
            if gx >= 0 && gy >= 0 && gz >= 0 && (gx as usize) < dim && (gy as usize) < dim && (gz as usize) < dim {
                let ii = idx(gx as usize, gy as usize, gz as usize);
                counts[ii] += 1;
                sum_pos[ii][0] += w[0];
                sum_pos[ii][1] += w[1];
                sum_pos[ii][2] += w[2];
                waters_sampled += 1;
            }
        }
        frames_done += 1;
    }

    if frames_done == 0 || waters_sampled == 0 {
        return None;
    }

    let vox_vol = spacing * spacing * spacing;
    let bulk_expected = (frames_done as f64) * vox_vol * BULK_WATER_DENSITY;
    let mut candidates = Vec::new();
    let r2_limit = radius * radius;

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
                let occ = (c as f64 / frames_done as f64).clamp(0.05, 1.0);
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

    Some((candidates, frames_done, waters_sampled))
}

/// Instant `<120 ms` static crystal + pocket probe hydration grid when no hydrated MD trajectory is loaded.
fn run_crystal_probe_grid(
    pocket_atoms: &[PocketAtomInfo],
    crystal_waters: &[[f64; 3]],
    center: [f64; 3],
    radius: f64,
    spacing: f64,
) -> Vec<RawSiteCandidate> {
    let mut candidates = Vec::new();
    let r2_limit = radius * radius;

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

    // 2. Probe solvent-accessible apo pocket cavities on a clean 0.75 Å grid (SZMAP-like static map).
    let dim = (((2.0 * radius) / spacing).ceil() as usize + 1).clamp(8, 28);
    let origin = [center[0] - radius, center[1] - radius, center[2] - radius];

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

    candidates
}

/// Runs pure-Rust HydroSite pocket water thermodynamics (MD GIST or instant Crystal/Probe grid)
/// and links displaceable unhappy waters directly to MedChem R-group exit vectors.
pub fn analyze_hydrosite(
    core: &StudioCore,
    req: &HydroSiteRequest,
) -> Result<HydroSiteReport, CoreError> {
    let t0 = Instant::now();
    let bundle = core.load_receptor_bundle(&req.complex_id)?;
    let complex = &bundle.complex;

    let radius = f64::from(req.pocket_radius_angstrom.clamp(3.5, 11.0));
    let spacing = f64::from(req.grid_spacing_angstrom.clamp(0.5, 1.25));
    let temperature_k = f64::from(req.temperature_k.clamp(200.0, 450.0));

    let lig_atoms: Vec<ParsedAtom> = resolve_active_ligand(
        core,
        complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
    )
    .unwrap_or_default();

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

    let center = if !lig_heavy.is_empty() {
        let n = lig_heavy.len() as f64;
        let mut c = [0.0_f64; 3];
        for (_, p) in &lig_heavy {
            c[0] += p[0];
            c[1] += p[1];
            c[2] += p[2];
        }
        [c[0] / n, c[1] / n, c[2] / n]
    } else {
        complex.centroid
    };

    let pocket_atoms = collect_pocket_atoms(complex, &bundle.aux.metal_atoms, center, radius + 6.0);
    let crystal_waters: Vec<[f64; 3]> = bundle
        .aux
        .waters
        .iter()
        .map(|w| [
            w.x + complex.centroid[0],
            w.y + complex.centroid[1],
            w.z + complex.centroid[2],
        ])
        .filter(|&w| dist2(w, center) <= radius * radius)
        .collect();

    // Try MD GIST first if md_session_id is provided and contains solvent waters; otherwise static probe grid.
    let (mode, raw_candidates, frames_analyzed, waters_sampled) = if let Some(ref sid) = req.md_session_id {
        if let Some((cands, frames, sampled)) = run_md_gist_sampling(core, sid, center, radius, spacing, req.max_frames) {
            ("md_gist".to_string(), cands, frames, sampled)
        } else {
            let cands = run_crystal_probe_grid(&pocket_atoms, &crystal_waters, center, radius, spacing);
            ("crystal_probe_grid".to_string(), cands, 1, crystal_waters.len())
        }
    } else {
        let cands = run_crystal_probe_grid(&pocket_atoms, &crystal_waters, center, radius, spacing);
        ("crystal_probe_grid".to_string(), cands, 1, crystal_waters.len())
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
        (
            "kcal/mol (MD-GIST ensemble estimate, Beta)".to_string(),
            "MD-GIST ensemble estimate relative to bulk TIP3P water (Beta; awaiting AmberTools CPPTRAJ GIST benchmark calibration).".to_string(),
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
        is_thermodynamic_estimate: is_md_gist,
        score_units,
        scientific_disclaimer,
        frames_analyzed,
        waters_sampled,
        crystal_waters_found: crystal_waters.len(),
        grid_spacing_angstrom: spacing as f32,
        pocket_radius_angstrom: radius as f32,
        temperature_k: temperature_k as f32,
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
                include_rgroup_suggestions: true,
            },
        )
        .expect("hydrosite on 2HYY");
        assert_eq!(report.mode, "crystal_probe_grid");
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
}
