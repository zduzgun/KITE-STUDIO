// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust blind cavity discovery, SiteMap/fpocket-calibrated druggability scoring,
//! 26-ray LIGSITE burial analysis, alpha-sphere cloud extraction, and MD cryptic pocket tracking.

use std::collections::{BTreeSet, VecDeque};
use kite_proto::SafeInstant as Instant;

use kite_proto::{
    DiscoveredPocket, MdAlignMode, MdCrypticPocketReport, MdCrypticPocketRequest,
    MdTrackedPocketSeries, PocketAlphaSphere, PocketDiscoveryReport, PocketDiscoveryRequest,
};

use crate::analysis::resolve_active_ligand_with_mode;
use crate::surface::vdw_radius;
use crate::{CoreError, StudioCore};

const PROBE_SMALL: f32 = 1.15; // solvent/drug minimum clearance above vdW surface (A); preserves tight cavities like T4L L99A
const PROBE_MAX_CLEARANCE: f32 = 4.4; // upper distance from protein surface for pocket voxels (prevents solvent-groove bleed)
const RAY_MAX_DIST: f32 = 12.5; // burial ray length (A)
const MIN_BURIAL_AXES: u8 = 6; // minimum protein-sandwiched axes out of 13 (canonical LIGSITE threshold)

/// The 13 unique grid directions (each tested in `+d` and `-d` = 26 rays, LIGSITE algorithm).
const RAY_DIRS: [[isize; 3]; 13] = [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
    [1, 1, 0],
    [1, -1, 0],
    [1, 0, 1],
    [1, 0, -1],
    [0, 1, 1],
    [0, 1, -1],
    [1, 1, 1],
    [1, 1, -1],
    [1, -1, 1],
    [1, -1, -1],
];

#[derive(Debug, Clone)]
pub(crate) struct PocketInputAtom {
    pub xyz: [f32; 3],
    pub r_vdw: f32,
    pub res_label: String,
    pub is_hydrophobic: bool,
    pub is_polar: bool,
    pub is_donor: bool,
    pub is_acceptor: bool,
}

fn classify_pocket_atom(
    xyz: [f32; 3],
    elem: &str,
    chain: &str,
    res_name: &str,
    res_seq: i32,
    atom_name: &str,
) -> PocketInputAtom {
    let e = elem.trim().to_ascii_uppercase();
    let r_vdw = vdw_radius(&e);
    let is_polar = matches!(e.as_str(), "N" | "O" | "F")
        || (e == "S" && atom_name.eq_ignore_ascii_case("SG"));
    let is_hydrophobic = matches!(e.as_str(), "C" | "S") && !is_polar;
    let is_donor = e == "N"
        || (e == "O" && matches!(atom_name, "OG" | "OG1" | "OH"))
        || (e == "S" && atom_name == "SG");
    let is_acceptor = e == "O"
        || (e == "N" && matches!(atom_name, "ND1" | "NE2"))
        || (e == "S" && matches!(atom_name, "SG" | "SD"));
    PocketInputAtom {
        xyz,
        r_vdw,
        res_label: format!("{}:{}{}", chain, res_name, res_seq),
        is_hydrophobic,
        is_polar,
        is_donor,
        is_acceptor,
    }
}

/// Core grid-based LIGSITE + dual-probe cavity discovery over crystal-frame protein heavy atoms.
pub(crate) fn discover_pockets_from_atoms(
    atoms: &[PocketInputAtom],
    ligand_crystal_coords: &[[f32; 3]],
    spacing: f32,
    min_volume: f32,
    max_pockets: usize,
) -> Vec<DiscoveredPocket> {
    if atoms.len() < 20 {
        return Vec::new();
    }
    let mut bmin = [f32::INFINITY; 3];
    let mut bmax = [f32::NEG_INFINITY; 3];
    for a in atoms {
        for ax in 0..3 {
            bmin[ax] = bmin[ax].min(a.xyz[ax]);
            bmax[ax] = bmax[ax].max(a.xyz[ax]);
        }
    }
    let pad = 3.5_f32;
    let max_span = (bmax[0] - bmin[0])
        .max(bmax[1] - bmin[1])
        .max(bmax[2] - bmin[2]);
    // Adapt grid spacing smoothly for huge multimeric receptors (>175 A) so no region is ever truncated.
    let h = spacing.clamp(0.8, 1.5).max((max_span + 2.0 * pad) / 176.0);
    let origin = [bmin[0] - pad, bmin[1] - pad, bmin[2] - pad];
    let nx = (((bmax[0] - bmin[0] + 2.0 * pad) / h).ceil() as usize + 1).clamp(4, 180);
    let ny = (((bmax[1] - bmin[1] + 2.0 * pad) / h).ceil() as usize + 1).clamp(4, 180);
    let nz = (((bmax[2] - bmin[2] + 2.0 * pad) / h).ceil() as usize + 1).clamp(4, 180);
    let total = nx * ny * nz;

    // 1. Compute exact minimum surface clearance `d_surf(v) = min_a (|v - a| - r_vdw_a)`
    //    within the active narrow band around protein atoms (<= 7.0 A).
    let mut d_surf = vec![f32::INFINITY; total];
    let mut occupied = vec![false; total];
    let band = PROBE_MAX_CLEARANCE + 2.2;
    for a in atoms {
        let r_max = a.r_vdw + band;
        let ix0 = (((a.xyz[0] - r_max - origin[0]) / h).floor().max(0.0) as usize).min(nx - 1);
        let ix1 = (((a.xyz[0] + r_max - origin[0]) / h).ceil().max(0.0) as usize).min(nx - 1);
        let iy0 = (((a.xyz[1] - r_max - origin[1]) / h).floor().max(0.0) as usize).min(ny - 1);
        let iy1 = (((a.xyz[1] + r_max - origin[1]) / h).ceil().max(0.0) as usize).min(ny - 1);
        let iz0 = (((a.xyz[2] - r_max - origin[2]) / h).floor().max(0.0) as usize).min(nz - 1);
        let iz1 = (((a.xyz[2] + r_max - origin[2]) / h).ceil().max(0.0) as usize).min(nz - 1);
        let r_max_sq = r_max * r_max;
        let occ_r = a.r_vdw + 0.55;
        let occ_r_sq = occ_r * occ_r;

        for ix in ix0..=ix1 {
            let dx = origin[0] + (ix as f32) * h - a.xyz[0];
            let dx2 = dx * dx;
            if dx2 > r_max_sq {
                continue;
            }
            for iy in iy0..=iy1 {
                let dy = origin[1] + (iy as f32) * h - a.xyz[1];
                let dxy2 = dx2 + dy * dy;
                if dxy2 > r_max_sq {
                    continue;
                }
                let base = (ix * ny + iy) * nz;
                for iz in iz0..=iz1 {
                    let dz = origin[2] + (iz as f32) * h - a.xyz[2];
                    let d2 = dxy2 + dz * dz;
                    if d2 > r_max_sq {
                        continue;
                    }
                    let idx = base + iz;
                    if d2 <= occ_r_sq {
                        occupied[idx] = true;
                        d_surf[idx] = -1.0;
                    } else {
                        let s = d2.sqrt() - a.r_vdw;
                        if s < d_surf[idx] {
                            d_surf[idx] = s;
                        }
                    }
                }
            }
        }
    }

    // 2. 26-ray (13-axis) LIGSITE burial scoring on all solvent-accessible near-protein voxels
    let mut burial = vec![0u8; total];
    let mut is_pocket_voxel = vec![false; total];
    let ray_steps = ((RAY_MAX_DIST / h).ceil() as isize).clamp(4, 18);
    let nxi = nx as isize;
    let nyi = ny as isize;
    let nzi = nz as isize;

    for ix in 1..(nx - 1) {
        for iy in 1..(ny - 1) {
            let base = (ix * ny + iy) * nz;
            for iz in 1..(nz - 1) {
                let idx = base + iz;
                let ds = d_surf[idx];
                if occupied[idx] || ds < PROBE_SMALL || ds > PROBE_MAX_CLEARANCE {
                    continue;
                }
                let mut axes_enclosed = 0u8;
                for &[dx, dy, dz] in &RAY_DIRS {
                    let step_len = ((dx * dx + dy * dy + dz * dz) as f32).sqrt();
                    let max_s = ((RAY_MAX_DIST / (h * step_len)).ceil() as isize).min(ray_steps);
                    let mut hit_pos = false;
                    for s in 1..=max_s {
                        let px = ix as isize + dx * s;
                        let py = iy as isize + dy * s;
                        let pz = iz as isize + dz * s;
                        if px < 0 || py < 0 || pz < 0 || px >= nxi || py >= nyi || pz >= nzi {
                            break;
                        }
                        if occupied[((px as usize) * ny + (py as usize)) * nz + (pz as usize)] {
                            hit_pos = true;
                            break;
                        }
                    }
                    if !hit_pos {
                        continue;
                    }
                    let mut hit_neg = false;
                    for s in 1..=max_s {
                        let px = ix as isize - dx * s;
                        let py = iy as isize - dy * s;
                        let pz = iz as isize - dz * s;
                        if px < 0 || py < 0 || pz < 0 || px >= nxi || py >= nyi || pz >= nzi {
                            break;
                        }
                        if occupied[((px as usize) * ny + (py as usize)) * nz + (pz as usize)] {
                            hit_neg = true;
                            break;
                        }
                    }
                    if hit_neg {
                        axes_enclosed += 1;
                    }
                }
                burial[idx] = axes_enclosed;
                if axes_enclosed >= MIN_BURIAL_AXES {
                    is_pocket_voxel[idx] = true;
                }
            }
        }
    }

    // 3. Connected-component 6-neighbor flood fill to extract distinct cavities
    let voxel_vol = h * h * h;
    let min_voxels = ((min_volume / voxel_vol).ceil() as usize).max(12);
    let mut visited = vec![false; total];
    type VoxelSample = (usize, usize, usize, f32, u8);
    let mut components: Vec<Vec<VoxelSample>> = Vec::new();
    let mut queue = VecDeque::new();

    for ix in 1..(nx - 1) {
        for iy in 1..(ny - 1) {
            for iz in 1..(nz - 1) {
                let start = (ix * ny + iy) * nz + iz;
                if !is_pocket_voxel[start] || visited[start] {
                    continue;
                }
                visited[start] = true;
                queue.push_back((ix, iy, iz));
                let mut comp = Vec::new();
                while let Some((cx, cy, cz)) = queue.pop_front() {
                    let cidx = (cx * ny + cy) * nz + cz;
                    comp.push((cx, cy, cz, d_surf[cidx], burial[cidx]));
                    for [ox, oy, oz] in [
                        [1isize, 0, 0],
                        [-1, 0, 0],
                        [0, 1, 0],
                        [0, -1, 0],
                        [0, 0, 1],
                        [0, 0, -1],
                    ] {
                        let nx_ = cx as isize + ox;
                        let ny_ = cy as isize + oy;
                        let nz_ = cz as isize + oz;
                        if nx_ <= 0
                            || ny_ <= 0
                            || nz_ <= 0
                            || nx_ >= nxi - 1
                            || ny_ >= nyi - 1
                            || nz_ >= nzi - 1
                        {
                            continue;
                        }
                        let ux = nx_ as usize;
                        let uy = ny_ as usize;
                        let uz = nz_ as usize;
                        let nidx = (ux * ny + uy) * nz + uz;
                        if is_pocket_voxel[nidx] && !visited[nidx] {
                            visited[nidx] = true;
                            queue.push_back((ux, uy, uz));
                        }
                    }
                }
                if comp.len() >= min_voxels {
                    components.push(comp);
                }
            }
        }
    }

    // 4. Characterize every cavity (volume, enclosure, lining chemistry, druggability, alpha-spheres)
    let mut pockets: Vec<DiscoveredPocket> = Vec::with_capacity(components.len());
    for comp in components {
        let volume = (comp.len() as f32) * voxel_vol;
        let mut csum = [0.0_f64; 3];
        let mut wsum = 0.0_f64;
        let mut pmin = [f32::INFINITY; 3];
        let mut pmax = [f32::NEG_INFINITY; 3];
        let mut burial_sum = 0.0_f64;
        let mut pts: Vec<([f32; 3], f32, u8)> = Vec::with_capacity(comp.len());
        let max_bur = comp.iter().map(|c| c.4).max().unwrap_or(MIN_BURIAL_AXES);
        let core_bur_floor = max_bur.saturating_sub(2).max(MIN_BURIAL_AXES);

        for &(ix, iy, iz, ds, bur) in &comp {
            let x = origin[0] + (ix as f32) * h;
            let y = origin[1] + (iy as f32) * h;
            let z = origin[2] + (iz as f32) * h;
            let b_frac = f64::from(bur) / 13.0;
            // Weight pocket center strongly toward the deeply enclosed binding core (prevents drift into shallow solvent lobes)
            let w = if bur >= core_bur_floor {
                b_frac.powi(4) * f64::from(ds.clamp(0.8, 2.8))
            } else {
                0.05 * b_frac.powi(4)
            };
            csum[0] += f64::from(x) * w;
            csum[1] += f64::from(y) * w;
            csum[2] += f64::from(z) * w;
            wsum += w;
            pmin[0] = pmin[0].min(x);
            pmin[1] = pmin[1].min(y);
            pmin[2] = pmin[2].min(z);
            pmax[0] = pmax[0].max(x);
            pmax[1] = pmax[1].max(y);
            pmax[2] = pmax[2].max(z);
            burial_sum += b_frac;
            pts.push(([x, y, z], ds, bur));
        }
        let nf = comp.len() as f64;
        let denom = wsum.max(1e-9);
        let center = [
            (csum[0] / denom) as f32,
            (csum[1] / denom) as f32,
            (csum[2] / denom) as f32,
        ];
        let grid_box_size = [
            (pmax[0] - pmin[0] + 6.0).clamp(14.0, 36.0),
            (pmax[1] - pmin[1] + 6.0).clamp(14.0, 36.0),
            (pmax[2] - pmin[2] + 6.0).clamp(14.0, 36.0),
        ];
        let enclosure = (burial_sum / nf) as f32;

        // Extract greedy non-overlapping representative alpha-spheres (deepest burial & clearance first)
        pts.sort_by(|a, b| {
            let sa = (f32::from(a.2) / 13.0) * 1.4 + a.1.min(3.2) * 0.35;
            let sb = (f32::from(b.2) / 13.0) * 1.4 + b.1.min(3.2) * 0.35;
            sb.total_cmp(&sa)
        });
        let mut alpha_spheres: Vec<PocketAlphaSphere> = Vec::new();
        for &(pt, ds, _) in &pts {
            if alpha_spheres.len() >= 40 {
                break;
            }
            let rad = ds.clamp(1.0, 3.0);
            let min_sep = (rad * 0.72).max(1.25);
            let min_sep_sq = min_sep * min_sep;
            let too_close = alpha_spheres.iter().any(|s| {
                let dx = s.coords[0] - pt[0];
                let dy = s.coords[1] - pt[1];
                let dz = s.coords[2] - pt[2];
                dx * dx + dy * dy + dz * dz < min_sep_sq
            });
            if !too_close {
                alpha_spheres.push(PocketAlphaSphere {
                    coords: pt,
                    radius: rad,
                });
            }
        }

        // Lining protein atoms within 4.6 A of any pocket alpha-sphere (fast AABB culled)
        let mut lining_residues = BTreeSet::new();
        let mut hydro_count = 0usize;
        let mut polar_count = 0usize;
        let mut donor_count = 0usize;
        let mut acceptor_count = 0usize;
        let mut total_lining = 0usize;
        let shell_pad = 5.2_f32;

        for a in atoms {
            if a.xyz[0] < pmin[0] - shell_pad
                || a.xyz[0] > pmax[0] + shell_pad
                || a.xyz[1] < pmin[1] - shell_pad
                || a.xyz[1] > pmax[1] + shell_pad
                || a.xyz[2] < pmin[2] - shell_pad
                || a.xyz[2] > pmax[2] + shell_pad
            {
                continue;
            }
            let touches = alpha_spheres.iter().any(|s| {
                let dx = a.xyz[0] - s.coords[0];
                let dy = a.xyz[1] - s.coords[1];
                let dz = a.xyz[2] - s.coords[2];
                let cutoff = s.radius + a.r_vdw + 1.65;
                dx * dx + dy * dy + dz * dz <= cutoff * cutoff
            });
            if touches {
                total_lining += 1;
                lining_residues.insert(a.res_label.clone());
                if a.is_hydrophobic {
                    hydro_count += 1;
                }
                if a.is_polar {
                    polar_count += 1;
                }
                if a.is_donor {
                    donor_count += 1;
                }
                if a.is_acceptor {
                    acceptor_count += 1;
                }
            }
        }

        let hydrophobicity = if total_lining > 0 {
            (hydro_count as f32) / (total_lining as f32)
        } else {
            0.0
        };

        // Check overlap with active crystal/docked ligand
        let ligand_overlap_fraction = if !ligand_crystal_coords.is_empty() {
            let hits = ligand_crystal_coords
                .iter()
                .filter(|lc| {
                    alpha_spheres.iter().any(|s| {
                        let dx = lc[0] - s.coords[0];
                        let dy = lc[1] - s.coords[1];
                        let dz = lc[2] - s.coords[2];
                        let r = s.radius + 2.2;
                        dx * dx + dy * dy + dz * dz <= r * r
                    })
                })
                .count();
            (hits as f32) / (ligand_crystal_coords.len() as f32)
        } else {
            0.0
        };
        let overlaps_active_ligand = ligand_overlap_fraction >= 0.25;

        // SiteMap/fpocket-calibrated Druggability Score (0..1)
        let druggability_score = compute_druggability_score(
            volume,
            enclosure,
            hydrophobicity,
            donor_count + acceptor_count,
        );
        let classification = if druggability_score >= 0.65 {
            "druggable"
        } else if druggability_score >= 0.40 {
            "moderate"
        } else {
            "difficult"
        }
        .to_string();

        pockets.push(DiscoveredPocket {
            rank: 0,
            pocket_id: String::new(),
            label: String::new(),
            center,
            grid_box_size,
            volume_angstrom3: volume,
            enclosure_fraction: enclosure,
            hydrophobicity_fraction: hydrophobicity,
            polar_atom_count: polar_count,
            hbond_donor_count: donor_count,
            hbond_acceptor_count: acceptor_count,
            druggability_score,
            classification,
            overlaps_active_ligand,
            ligand_overlap_fraction,
            lining_residues: lining_residues.into_iter().take(48).collect(),
            alpha_spheres,
        });
    }

    // Rank pockets by combined druggability & size priority (druggable cavities first)
    pockets.sort_by(|a, b| {
        let sa = a.druggability_score * 0.72 + (a.volume_angstrom3.min(1200.0) / 1200.0) * 0.28;
        let sb = b.druggability_score * 0.72 + (b.volume_angstrom3.min(1200.0) / 1200.0) * 0.28;
        sb.total_cmp(&sa)
            .then_with(|| b.volume_angstrom3.total_cmp(&a.volume_angstrom3))
    });
    pockets.truncate(max_pockets.clamp(1, 24));

    for (idx, p) in pockets.iter_mut().enumerate() {
        p.rank = idx + 1;
        p.pocket_id = format!("P{}", idx + 1);
        p.label = if p.overlaps_active_ligand {
            format!("Pocket #{} (Active Site)", idx + 1)
        } else if p.enclosure_fraction >= 0.72 {
            format!("Pocket #{} (Buried Cavity)", idx + 1)
        } else {
            format!("Pocket #{} (Allosteric/Cleft)", idx + 1)
        };
    }

    pockets
}

/// SiteMap/fpocket-calibrated druggability logistic score (0.00 to 1.00).
fn compute_druggability_score(
    volume: f32,
    enclosure: f32,
    hydrophobicity: f32,
    hbond_anchors: usize,
) -> f32 {
    // Volume factor: smooth rise from 45 -> 350 A^3, slight decay if huge shallow groove (> 2500 A^3)
    let vol_rise = 1.0 / (1.0 + (-((volume - 160.0) / 85.0)).exp());
    let vol_cap = if volume > 2200.0 {
        (1.0 - ((volume - 2200.0) / 4000.0)).clamp(0.65, 1.0)
    } else {
        1.0
    };
    let vol_score = vol_rise * vol_cap;

    // Enclosure factor: deep pockets (0.55..0.90) score strongly
    let enc_score = ((enclosure - 0.32) / 0.48).clamp(0.0, 1.0);

    // Hydrophobicity sweet spot (SiteMap: 0.45..0.82 apolar is ideal for small-molecule binding)
    let hyd_score = if (0.45..=0.85).contains(&hydrophobicity) {
        1.0
    } else if hydrophobicity < 0.45 {
        (hydrophobicity / 0.45).clamp(0.2, 1.0)
    } else {
        (1.0 - (hydrophobicity - 0.85) * 1.4).clamp(0.75, 1.0)
    };

    // Polar H-bond anchor factor (at least a few polar groups help specificity, though pure hydrophobic cavities like L99A still bind fragments)
    let polar_bonus = ((hbond_anchors as f32) / 14.0).clamp(0.35, 1.0);

    let raw = 0.34 * vol_score + 0.30 * enc_score + 0.24 * hyd_score + 0.12 * polar_bonus;
    raw.clamp(0.05, 0.99)
}

/// Runs blind pocket & cryptic cavity discovery on any loaded or uploaded complex.
pub fn discover_pockets(
    core: &StudioCore,
    req: &PocketDiscoveryRequest,
) -> Result<PocketDiscoveryReport, CoreError> {
    let t0 = Instant::now();
    let bundle = core.load_receptor_bundle(&req.complex_id)?;
    let complex = bundle.complex;
    let active_lig = resolve_active_ligand_with_mode(
        core,
        &complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
    )?;

    let primary_model = complex.protein_atoms.first().map(|a| a.id.model).unwrap_or(1);
    let rec_atoms: Vec<PocketInputAtom> = complex
        .protein_atoms
        .iter()
        .filter(|a| {
            a.id.model == primary_model
                && !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D")
        })
        .map(|a| {
            let xyz = [
                (f64::from(a.x) + complex.centroid[0]) as f32,
                (f64::from(a.y) + complex.centroid[1]) as f32,
                (f64::from(a.z) + complex.centroid[2]) as f32,
            ];
            classify_pocket_atom(
                xyz,
                &a.elem,
                &a.id.chain,
                &a.id.res_name,
                a.id.res_seq,
                &a.id.atom_name,
            )
        })
        .collect();

    let lig_coords: Vec<[f32; 3]> = active_lig
        .iter()
        .filter(|a| !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D"))
        .map(|a| {
            [
                (f64::from(a.x) + complex.centroid[0]) as f32,
                (f64::from(a.y) + complex.centroid[1]) as f32,
                (f64::from(a.z) + complex.centroid[2]) as f32,
            ]
        })
        .collect();

    let spacing = req.grid_spacing_angstrom.clamp(0.8, 1.5);
    let pockets = discover_pockets_from_atoms(
        &rec_atoms,
        &lig_coords,
        spacing,
        req.min_volume_angstrom3.clamp(25.0, 500.0),
        req.max_pockets.clamp(1, 20),
    );
    let druggable_count = pockets.iter().filter(|p| p.druggability_score >= 0.65).count();

    Ok(PocketDiscoveryReport {
        complex_id: complex.summary.id,
        grid_spacing_angstrom: spacing,
        total_pockets_found: pockets.len(),
        druggable_count,
        pockets,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

/// Tracks dynamic & cryptic pocket openings across sampled frames of an active MD trajectory.
pub fn track_md_cryptic_pockets(
    core: &StudioCore,
    req: &MdCrypticPocketRequest,
) -> Result<MdCrypticPocketReport, CoreError> {
    let t0 = Instant::now();
    let session = core.get_md_session(&req.session_id)?;
    let n_frames = session.trajectory.frame_count;
    if n_frames == 0 {
        return Err(CoreError::InvalidMdInput(
            "MD trajectory contains zero frames".to_string(),
        ));
    }

    let sample_n = req.sample_count.clamp(3, 24).min(n_frames);
    let mut frame_indices = Vec::with_capacity(sample_n);
    if n_frames <= sample_n {
        frame_indices.extend(0..n_frames);
    } else {
        for s in 0..sample_n {
            let fi = (s * (n_frames - 1)) / (sample_n - 1);
            if frame_indices.last().copied() != Some(fi) {
                frame_indices.push(fi);
            }
        }
    }

    let min_vol = req.min_volume_angstrom3.clamp(25.0, 400.0);
    let mut times_ps = Vec::with_capacity(frame_indices.len());
    let mut per_frame_pockets: Vec<Vec<DiscoveredPocket>> = Vec::with_capacity(frame_indices.len());

    for &fi in &frame_indices {
        let prepared = session
            .read_prepared_frame(fi, MdAlignMode::Ca)
            .map_err(|e| CoreError::InvalidMdInput(e.to_string()))?;
        times_ps.push(prepared.time_ps);
        let mut atoms = Vec::with_capacity(session.topology.protein_indices.len());
        for &idx in &session.topology.protein_indices {
            let a = &session.topology.solute_atoms[idx];
            if matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D") {
                continue;
            }
            let o = idx * 3;
            let xyz = [
                prepared.coords_angstrom[o],
                prepared.coords_angstrom[o + 1],
                prepared.coords_angstrom[o + 2],
            ];
            atoms.push(classify_pocket_atom(
                xyz,
                &a.elem,
                &a.chain,
                &a.res_name,
                a.res_seq,
                &a.name,
            ));
        }
        let pockets = discover_pockets_from_atoms(&atoms, &[], 1.2, min_vol, 8);
        per_frame_pockets.push(pockets);
    }

    // Track pockets across aligned frames by centroid spatial proximity (<= 6.5 A)
    struct TrackAccum {
        center_sum: [f64; 3],
        count: usize,
        grid_box: [f32; 3],
        lining: BTreeSet<String>,
        vols: Vec<f32>,
        drugs: Vec<f32>,
        peak_vol: f32,
        peak_drug: f32,
        peak_frame_idx: usize,
        peak_time_ps: f32,
    }

    let n_samples = frame_indices.len();
    let mut tracks: Vec<TrackAccum> = Vec::new();
    for (s_idx, pockets) in per_frame_pockets.iter().enumerate() {
        for p in pockets {
            let mut best_t: Option<(usize, f32)> = None;
            for (ti, tr) in tracks.iter().enumerate() {
                let cx = (tr.center_sum[0] / (tr.count as f64)) as f32;
                let cy = (tr.center_sum[1] / (tr.count as f64)) as f32;
                let cz = (tr.center_sum[2] / (tr.count as f64)) as f32;
                let d2 = (p.center[0] - cx).powi(2)
                    + (p.center[1] - cy).powi(2)
                    + (p.center[2] - cz).powi(2);
                if d2 <= 6.5 * 6.5 && best_t.map(|(_, bd2)| d2 < bd2).unwrap_or(true) {
                    best_t = Some((ti, d2));
                }
            }
            if let Some((ti, _)) = best_t {
                let tr = &mut tracks[ti];
                tr.center_sum[0] += f64::from(p.center[0]);
                tr.center_sum[1] += f64::from(p.center[1]);
                tr.center_sum[2] += f64::from(p.center[2]);
                tr.count += 1;
                if p.volume_angstrom3 > tr.vols[s_idx] {
                    tr.vols[s_idx] = p.volume_angstrom3;
                    tr.drugs[s_idx] = p.druggability_score;
                }
                if p.volume_angstrom3 > tr.peak_vol {
                    tr.peak_vol = p.volume_angstrom3;
                    tr.grid_box = p.grid_box_size;
                    tr.peak_frame_idx = frame_indices[s_idx];
                    tr.peak_time_ps = times_ps[s_idx];
                }
                if p.druggability_score > tr.peak_drug {
                    tr.peak_drug = p.druggability_score;
                }
                for r in &p.lining_residues {
                    tr.lining.insert(r.clone());
                }
            } else {
                let mut vols = vec![0.0_f32; n_samples];
                let mut drugs = vec![0.0_f32; n_samples];
                vols[s_idx] = p.volume_angstrom3;
                drugs[s_idx] = p.druggability_score;
                tracks.push(TrackAccum {
                    center_sum: [
                        f64::from(p.center[0]),
                        f64::from(p.center[1]),
                        f64::from(p.center[2]),
                    ],
                    count: 1,
                    grid_box: p.grid_box_size,
                    lining: p.lining_residues.iter().cloned().collect(),
                    vols,
                    drugs,
                    peak_vol: p.volume_angstrom3,
                    peak_drug: p.druggability_score,
                    peak_frame_idx: frame_indices[s_idx],
                    peak_time_ps: times_ps[s_idx],
                });
            }
        }
    }

    let mut tracked_pockets: Vec<MdTrackedPocketSeries> = tracks
        .into_iter()
        .filter(|tr| tr.peak_vol >= min_vol)
        .map(|tr| {
            let min_v = tr.vols.iter().copied().fold(f32::INFINITY, f32::min);
            let max_v = tr.vols.iter().copied().fold(0.0_f32, f32::max);
            let mean_v = tr.vols.iter().sum::<f32>() / (n_samples as f32);
            let is_cryptic = (min_v < 50.0 && max_v >= 110.0)
                || (max_v >= 140.0 && max_v / (min_v + 20.0) >= 2.1);
            MdTrackedPocketSeries {
                pocket_id: String::new(),
                label: String::new(),
                center: [
                    (tr.center_sum[0] / (tr.count as f64)) as f32,
                    (tr.center_sum[1] / (tr.count as f64)) as f32,
                    (tr.center_sum[2] / (tr.count as f64)) as f32,
                ],
                grid_box_size: tr.grid_box,
                is_cryptic,
                min_volume_angstrom3: min_v,
                max_volume_angstrom3: max_v,
                mean_volume_angstrom3: mean_v,
                peak_druggability: tr.peak_drug,
                peak_frame_index: tr.peak_frame_idx,
                peak_time_ps: tr.peak_time_ps,
                lining_residues: tr.lining.into_iter().take(24).collect(),
                volumes_by_sample: tr.vols,
                druggability_by_sample: tr.drugs,
            }
        })
        .collect();

    tracked_pockets.sort_by(|a, b| {
        b.is_cryptic
            .cmp(&a.is_cryptic)
            .then_with(|| b.peak_druggability.total_cmp(&a.peak_druggability))
            .then_with(|| b.max_volume_angstrom3.total_cmp(&a.max_volume_angstrom3))
    });
    tracked_pockets.truncate(8);
    for (idx, tr) in tracked_pockets.iter_mut().enumerate() {
        tr.pocket_id = format!("MP{}", idx + 1);
        tr.label = if tr.is_cryptic {
            format!("Cryptic Pocket #{}", idx + 1)
        } else {
            format!("Persistent Pocket #{}", idx + 1)
        };
    }

    let cryptic_count = tracked_pockets.iter().filter(|p| p.is_cryptic).count();

    Ok(MdCrypticPocketReport {
        session_id: req.session_id.clone(),
        sampled_frame_indices: frame_indices,
        sampled_times_ps: times_ps,
        tracked_pockets,
        cryptic_count,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fixtures_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
    }

    #[test]
    fn pocket_hunter_discovers_abl1_imatinib_active_site_with_high_druggability() {
        let core = StudioCore::new(fixtures_dir());
        let report = discover_pockets(
            &core,
            &PocketDiscoveryRequest {
                complex_id: "2HYY".to_string(),
                ..Default::default()
            },
        )
        .expect("discover pockets on 2HYY");
        assert!(
            !report.pockets.is_empty(),
            "2HYY must discover binding pockets"
        );
        let active = report.pockets.iter().find(|p| p.overlaps_active_ligand);
        assert!(
            active.is_some(),
            "Pocket Hunter must recover the crystal Imatinib active site on 2HYY"
        );
        let ap = active.unwrap();
        assert!(
            ap.druggability_score >= 0.65,
            "ABL1 active site should be druggable (>= 0.65), got {:.2}",
            ap.druggability_score
        );
        assert!(ap.volume_angstrom3 >= 150.0);
        assert!(!ap.alpha_spheres.is_empty());
    }

    #[test]
    fn pocket_hunter_recovers_t4_lysozyme_l99a_buried_cryptic_cavity() {
        let core = StudioCore::new(fixtures_dir());
        let report = discover_pockets(
            &core,
            &PocketDiscoveryRequest {
                complex_id: "3HTB".to_string(),
                min_volume_angstrom3: 40.0,
                ..Default::default()
            },
        )
        .expect("discover pockets on 3HTB");
        let l99a = report.pockets.iter().find(|p| p.overlaps_active_ligand);
        assert!(
            l99a.is_some(),
            "Pocket Hunter must recover the buried L99A hydrophobic cavity in 3HTB"
        );
        let cav = l99a.unwrap();
        assert!(
            cav.enclosure_fraction >= 0.60,
            "L99A cavity should be deeply enclosed, got {:.2}",
            cav.enclosure_fraction
        );
    }
}
