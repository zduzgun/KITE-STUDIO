// SPDX-License-Identifier: Apache-2.0
//! Maestro-SID-style 7-class MD interaction timeline, water-bridge perception,
//! and custom collective-variable (Distance / Angle / Dihedral) trajectory analysis.

use std::collections::{BTreeSet, HashSet};
use std::f64::consts::PI;
use kite_proto::SafeInstant as Instant;

use kite_proto::{
    MdAtomSelector, MdGeometryKind, MdGeometryPoint, MdGeometryPreset, MdGeometrySeriesReport,
    MdGeometrySeriesRequest, MdHistogramBin, MdInteractionKind, MdInteractionTimelineSummary,
    MdResidueInteractionOccupancy, MD_INTER_BIT_HALOGEN_BOND, MD_INTER_BIT_HBOND,
    MD_INTER_BIT_HYDROPHOBIC, MD_INTER_BIT_METAL, MD_INTER_BIT_PI_STACKING,
    MD_INTER_BIT_SALT_BRIDGE, MD_INTER_BIT_WATER_BRIDGE,
};

use crate::analysis::{
    align_indices_for_mode, kabsch_transform_in_place, min_image_shift_for_box,
    unwrap_pbc_solute_coords,
};
use crate::error::MdError;
use crate::topology::MdTopology;
use crate::trajectory::TrajectoryIndex;

const HYDROPHOBIC_CUT_SQ: f32 = 4.0 * 4.0;
const SALT_BRIDGE_CUT_SQ: f32 = 5.5 * 5.5;
const PI_STACK_CENTROID_CUT_SQ: f32 = 5.5 * 5.5;
const PI_STACK_MAX_OFFSET_SQ: f32 = 2.0 * 2.0;
const HALOGEN_CUT_SQ: f32 = 4.0 * 4.0;
const HALOGEN_MIN_COS: f64 = -std::f64::consts::FRAC_1_SQRT_2; // cos(135 deg), Auffinger/PLIP standard
const WATER_BRIDGE_CUT_SQ: f32 = 3.5 * 3.5;

#[derive(Debug, Clone)]
struct ResidueSidMeta {
    res_idx: usize,
    residue_key: String,
    chain: String,
    res_seq: i32,
    res_name: String,
    code1: String,
    all_heavy: Vec<usize>,
    polar_atoms: Vec<usize>,
    hydrophobic_carbons: Vec<usize>,
    pos_charge_atoms: Vec<usize>,
    neg_charge_atoms: Vec<usize>,
    aromatic_rings: Vec<Vec<usize>>,
}

#[derive(Debug, Clone)]
struct LigandSidMeta {
    all_heavy: Vec<usize>,
    polar_atoms: Vec<usize>,
    hydrophobic_carbons: Vec<usize>,
    pos_charge_atoms: Vec<usize>,
    neg_charge_atoms: Vec<usize>,
    aromatic_rings: Vec<Vec<usize>>,
    halogen_donors: Vec<(usize, usize)>,
}

/// Precomputed topological features & per-frame accumulator for 7-class MD interaction timelines.
pub struct InteractionTimelineAccum {
    residues: Vec<ResidueSidMeta>,
    ligand: LigandSidMeta,
    atom_to_res: Vec<Option<usize>>,
    water_bridge_enabled: bool,
    frame_count: usize,
    per_frame_total_contacts: Vec<u16>,
    // [residue_slot][frame_slot] -> 7-bit mask
    bitmasks: Vec<Vec<u8>>,
    min_dist_sum: Vec<f64>,
    min_dist_hits: Vec<usize>,
}

fn covalent_radius(elem: &str) -> f32 {
    match elem.trim().to_ascii_uppercase().as_str() {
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
        _ => 0.78,
    }
}

fn build_covalent_adj(topo: &MdTopology, ref_coords: &[f32], indices: &[usize]) -> Vec<Vec<usize>> {
    let n = indices.len();
    let mut adj = vec![Vec::new(); n];
    for i in 0..n {
        let ai = indices[i];
        let ra = covalent_radius(&topo.solute_atoms[ai].elem);
        let oa = ai * 3;
        for j in (i + 1)..n {
            let aj = indices[j];
            let rb = covalent_radius(&topo.solute_atoms[aj].elem);
            let ob = aj * 3;
            let dx = ref_coords[oa] - ref_coords[ob];
            let dy = ref_coords[oa + 1] - ref_coords[ob + 1];
            let dz = ref_coords[oa + 2] - ref_coords[ob + 2];
            let d2 = dx * dx + dy * dy + dz * dz;
            let max_d = ra + rb + 0.45;
            if d2 >= 0.36 && d2 <= max_d * max_d {
                adj[i].push(j);
                adj[j].push(i);
            }
        }
    }
    adj
}

fn ring_centroid_and_normal(coords: &[f32], ring: &[usize]) -> Option<([f64; 3], [f64; 3])> {
    if ring.len() < 3 {
        return None;
    }
    let mut cx = 0.0f64;
    let mut cy = 0.0f64;
    let mut cz = 0.0f64;
    for &idx in ring {
        let o = idx * 3;
        cx += f64::from(coords[o]);
        cy += f64::from(coords[o + 1]);
        cz += f64::from(coords[o + 2]);
    }
    let inv = 1.0 / (ring.len() as f64);
    let c = [cx * inv, cy * inv, cz * inv];

    // Newell plane normal across ordered ring vertices
    let mut nx = 0.0f64;
    let mut ny = 0.0f64;
    let mut nz = 0.0f64;
    for i in 0..ring.len() {
        let a = ring[i] * 3;
        let b = ring[(i + 1) % ring.len()] * 3;
        let x1 = f64::from(coords[a]) - c[0];
        let y1 = f64::from(coords[a + 1]) - c[1];
        let z1 = f64::from(coords[a + 2]) - c[2];
        let x2 = f64::from(coords[b]) - c[0];
        let y2 = f64::from(coords[b + 1]) - c[1];
        let z2 = f64::from(coords[b + 2]) - c[2];
        nx += (y1 - y2) * (z1 + z2);
        ny += (z1 - z2) * (x1 + x2);
        nz += (x1 - x2) * (y1 + y2);
    }
    let len = (nx * nx + ny * ny + nz * nz).sqrt();
    if len <= 1e-6 {
        return None;
    }
    Some((c, [nx / len, ny / len, nz / len]))
}

fn is_planar_ring(coords: &[f32], ring: &[usize]) -> bool {
    let Some((c, n)) = ring_centroid_and_normal(coords, ring) else {
        return false;
    };
    for &idx in ring {
        let o = idx * 3;
        let d = (f64::from(coords[o]) - c[0]) * n[0]
            + (f64::from(coords[o + 1]) - c[1]) * n[1]
            + (f64::from(coords[o + 2]) - c[2]) * n[2];
        if d.abs() > 0.16 {
            return false;
        }
    }
    true
}

fn detect_ligand_planar_rings(
    topo: &MdTopology,
    ref_coords: &[f32],
    lig_heavy: &[usize],
    adj: &[Vec<usize>],
) -> Vec<Vec<usize>> {
    let n = lig_heavy.len();
    let mut seen: HashSet<Vec<usize>> = HashSet::new();
    let mut rings: Vec<Vec<usize>> = Vec::new();
    for start in 0..n {
        let mut stack: Vec<(usize, Vec<usize>)> = vec![(start, vec![start])];
        while let Some((cur, path)) = stack.pop() {
            let depth = path.len();
            for &nxt in &adj[cur] {
                if nxt == start && (depth == 5 || depth == 6) {
                    let mut canon = path.clone();
                    canon.sort_unstable();
                    if seen.insert(canon) {
                        let solute_ring: Vec<usize> =
                            path.iter().map(|&li| lig_heavy[li]).collect();
                        let all_sp2_elems = solute_ring.iter().all(|&si| {
                            matches!(
                                topo.solute_atoms[si].elem.as_str(),
                                "C" | "N" | "O" | "S"
                            )
                        });
                        if all_sp2_elems && is_planar_ring(ref_coords, &solute_ring) {
                            rings.push(solute_ring);
                        }
                    }
                    continue;
                }
                if nxt < start || depth >= 6 || path.contains(&nxt) {
                    continue;
                }
                let mut next_path = path.clone();
                next_path.push(nxt);
                stack.push((nxt, next_path));
            }
        }
    }
    rings
}

fn build_protein_rings(topo: &MdTopology, res_atoms: &[usize], res_name: &str) -> Vec<Vec<usize>> {
    let find_atoms = |names: &[&str]| -> Option<Vec<usize>> {
        let mut out = Vec::with_capacity(names.len());
        for &target in names {
            let found = res_atoms
                .iter()
                .copied()
                .find(|&si| topo.solute_atoms[si].name.eq_ignore_ascii_case(target))?;
            out.push(found);
        }
        Some(out)
    };
    let mut rings = Vec::new();
    match res_name {
        "PHE" | "TYR" | "PTR" => {
            if let Some(r) = find_atoms(&["CG", "CD1", "CE1", "CZ", "CE2", "CD2"]) {
                rings.push(r);
            }
        }
        "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP" => {
            if let Some(r) = find_atoms(&["CG", "ND1", "CE1", "NE2", "CD2"]) {
                rings.push(r);
            }
        }
        "TRP" => {
            if let Some(r5) = find_atoms(&["CG", "CD1", "NE1", "CE2", "CD2"]) {
                rings.push(r5);
            }
            if let Some(r6) = find_atoms(&["CD2", "CE2", "CZ2", "CH2", "CZ3", "CE3"]) {
                rings.push(r6);
            }
        }
        _ => {}
    }
    rings
}

impl InteractionTimelineAccum {
    pub fn new(topo: &MdTopology, ref_coords: &[f32], planned_frames: usize) -> Self {
        let mut atom_to_res = vec![None; topo.solute_atoms.len()];
        let mut residues = Vec::with_capacity(topo.residues.len());

        for (ri, r) in topo.residues.iter().enumerate() {
            let res_up = r.res_name.trim().to_ascii_uppercase();
            let mut all_heavy = Vec::new();
            let mut polar_atoms = Vec::new();
            let mut hydrophobic_carbons = Vec::new();
            let mut pos_charge_atoms = Vec::new();
            let mut neg_charge_atoms = Vec::new();

            for &si in &r.atom_solute_indices {
                atom_to_res[si] = Some(ri);
                let a = &topo.solute_atoms[si];
                let elem = a.elem.trim().to_ascii_uppercase();
                if elem == "H" || elem == "D" {
                    continue;
                }
                all_heavy.push(si);
                let name = a.name.trim().to_ascii_uppercase();
                if matches!(elem.as_str(), "N" | "O") {
                    polar_atoms.push(si);
                }
                // Hydrophobic carbons: strictly apolar carbons bonded ONLY to C/H (Salentin 2015 / PLIP standard)
                if elem == "C" && name != "C" && name != "CA" {
                    let is_polar_c = matches!(
                        (res_up.as_str(), name.as_str()),
                        ("SER", "CB")
                            | ("THR", "CB")
                            | ("CYS" | "CYX" | "CSO" | "CME", "CB")
                            | ("MET" | "MSE", "CG" | "CE")
                            | ("ASP" | "ASH" | "ASN", "CG")
                            | ("GLU" | "GLH" | "GLN", "CD")
                            | ("LYS" | "LYN", "CE")
                            | ("ARG", "CD" | "CZ")
                            | ("HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP", "CG" | "CD2" | "CE1")
                            | ("TRP", "CD1" | "CE2")
                            | ("TYR" | "PTR", "CZ")
                            | ("PRO", "CD")
                    );
                    if !is_polar_c {
                        hydrophobic_carbons.push(si);
                    }
                }
                match (res_up.as_str(), name.as_str()) {
                    ("ARG", "NH1" | "NH2" | "NE")
                    | ("LYS", "NZ")
                    | ("HIP" | "HSP", "ND1" | "NE2") => pos_charge_atoms.push(si),
                    ("ASP", "OD1" | "OD2") | ("GLU", "OE1" | "OE2") => neg_charge_atoms.push(si),
                    _ => {}
                }
            }

            let aromatic_rings = build_protein_rings(topo, &r.atom_solute_indices, &res_up);
            let residue_key = if r.ins_code != ' ' && r.ins_code != '\0' {
                format!("{}:{}_{}", r.chain, r.res_seq, r.ins_code)
            } else {
                format!("{}:{}", r.chain, r.res_seq)
            };

            residues.push(ResidueSidMeta {
                res_idx: ri,
                residue_key,
                chain: r.chain.clone(),
                res_seq: r.res_seq,
                res_name: r.res_name.clone(),
                code1: r.code1.clone(),
                all_heavy,
                polar_atoms,
                hydrophobic_carbons,
                pos_charge_atoms,
                neg_charge_atoms,
                aromatic_rings,
            });
        }

        // Precompute ligand chemical features from Frame 0 covalent connectivity
        let lig_heavy = topo.ligand_indices.clone();
        let lig_adj = build_covalent_adj(topo, ref_coords, &lig_heavy);
        let mut lig_hydrophobic = Vec::new();
        let mut lig_pos = Vec::new();
        let mut lig_neg = Vec::new();
        let mut lig_halogens = Vec::new();

        for (li, &si) in lig_heavy.iter().enumerate() {
            let elem = topo.solute_atoms[si].elem.trim().to_ascii_uppercase();
            let nbrs = &lig_adj[li];
            if elem == "C" {
                let polar_nbrs = nbrs
                    .iter()
                    .filter(|&&ni| {
                        !matches!(
                            topo.solute_atoms[lig_heavy[ni]].elem.as_str(),
                            "C" | "H" | "D"
                        )
                    })
                    .count();
                if polar_nbrs == 0 {
                    lig_hydrophobic.push(si);
                }
            } else if matches!(elem.as_str(), "CL" | "BR" | "I") {
                if let Some(&c_ni) = nbrs
                    .iter()
                    .find(|&&ni| topo.solute_atoms[lig_heavy[ni]].elem == "C")
                {
                    lig_halogens.push((lig_heavy[c_ni], si));
                }
            } else if elem == "O" && nbrs.len() == 1 {
                let parent_li = nbrs[0];
                let parent_elem = topo.solute_atoms[lig_heavy[parent_li]].elem.as_str();
                if matches!(parent_elem, "C" | "S" | "P") {
                    let o_count = lig_adj[parent_li]
                        .iter()
                        .filter(|&&ni| topo.solute_atoms[lig_heavy[ni]].elem == "O")
                        .count();
                    if o_count >= 2 {
                        lig_neg.push(si);
                    }
                }
            } else if elem == "N" {
                // Aliphatic basic amine / amidine nitrogen (not amide/sulfonamide)
                let has_carbonyl_or_sulfonyl = nbrs.iter().any(|&ni| {
                    let pe = topo.solute_atoms[lig_heavy[ni]].elem.as_str();
                    matches!(pe, "C" | "S")
                        && lig_adj[ni]
                            .iter()
                            .any(|&nni| topo.solute_atoms[lig_heavy[nni]].elem == "O")
                });
                if !has_carbonyl_or_sulfonyl && nbrs.len() <= 3 {
                    lig_pos.push(si);
                }
            }
        }

        let lig_rings = detect_ligand_planar_rings(topo, ref_coords, &lig_heavy, &lig_adj);
        let ligand = LigandSidMeta {
            all_heavy: lig_heavy,
            polar_atoms: topo.ligand_polar_indices.clone(),
            hydrophobic_carbons: lig_hydrophobic,
            pos_charge_atoms: lig_pos,
            neg_charge_atoms: lig_neg,
            aromatic_rings: lig_rings,
            halogen_donors: lig_halogens,
        };

        let n_res = residues.len();
        let water_bridge_enabled = !topo.water_oxygen_raw_indices.is_empty() && !ligand.polar_atoms.is_empty();
        Self {
            residues,
            ligand,
            atom_to_res,
            water_bridge_enabled,
            frame_count: 0,
            per_frame_total_contacts: Vec::with_capacity(planned_frames),
            bitmasks: vec![Vec::with_capacity(planned_frames); n_res],
            min_dist_sum: vec![0.0; n_res],
            min_dist_hits: vec![0; n_res],
        }
    }

    pub fn is_enabled(&self) -> bool {
        !self.ligand.all_heavy.is_empty() && !self.residues.is_empty()
    }

    pub fn residue_index_for_atom(&self, solute_idx: usize) -> Option<usize> {
        self.atom_to_res.get(solute_idx).copied().flatten()
    }

    /// Evaluates all 7 non-covalent interaction classes for one unwrapped trajectory frame.
    /// Must be called on unwrapped coordinates in the same PBC box frame as `raw_coords`.
    #[allow(clippy::too_many_arguments)]
    pub fn record_frame(
        &mut self,
        topo: &MdTopology,
        unwrapped_coords: &[f32],
        raw_coords: &[f32],
        box_mat: Option<[f32; 9]>,
        hbond_res_flags: &[bool],
        metal_res_flags: &[bool],
    ) {
        if !self.is_enabled() {
            return;
        }
        self.frame_count += 1;

        // 1. Compute ligand AABB + centroid in unwrapped frame
        let mut lmin = [f32::INFINITY; 3];
        let mut lmax = [f32::NEG_INFINITY; 3];
        let mut lcen = [0.0f64; 3];
        for &li in &self.ligand.all_heavy {
            let o = li * 3;
            let (x, y, z) = (unwrapped_coords[o], unwrapped_coords[o + 1], unwrapped_coords[o + 2]);
            lmin[0] = lmin[0].min(x);
            lmin[1] = lmin[1].min(y);
            lmin[2] = lmin[2].min(z);
            lmax[0] = lmax[0].max(x);
            lmax[1] = lmax[1].max(y);
            lmax[2] = lmax[2].max(z);
            lcen[0] += f64::from(x);
            lcen[1] += f64::from(y);
            lcen[2] += f64::from(z);
        }
        let inv_l = 1.0 / (self.ligand.all_heavy.len() as f64);
        lcen[0] *= inv_l;
        lcen[1] *= inv_l;
        lcen[2] *= inv_l;

        // 2. Precompute ligand aromatic ring centroids & normals for this frame
        let lig_ring_geom: Vec<([f64; 3], [f64; 3])> = self
            .ligand
            .aromatic_rings
            .iter()
            .filter_map(|r| ring_centroid_and_normal(unwrapped_coords, r))
            .collect();

        // 3. Water bridge pre-filter: find all water oxygens within 3.5 A of any ligand polar atom
        let mut pocket_waters: Vec<[f32; 3]> = Vec::new();
        if self.water_bridge_enabled && !topo.water_oxygen_raw_indices.is_empty() {
            for &w_raw in &topo.water_oxygen_raw_indices {
                let wo = w_raw * 3;
                if wo + 2 >= raw_coords.len() {
                    continue;
                }
                let mut wx = f64::from(raw_coords[wo]);
                let mut wy = f64::from(raw_coords[wo + 1]);
                let mut wz = f64::from(raw_coords[wo + 2]);
                if let Some(shift) =
                    min_image_shift_for_box([wx - lcen[0], wy - lcen[1], wz - lcen[2]], box_mat)
                {
                    wx += shift[0];
                    wy += shift[1];
                    wz += shift[2];
                }
                let (wxf, wyf, wzf) = (wx as f32, wy as f32, wz as f32);
                if wxf < lmin[0] - 3.6
                    || wxf > lmax[0] + 3.6
                    || wyf < lmin[1] - 3.6
                    || wyf > lmax[1] + 3.6
                    || wzf < lmin[2] - 3.6
                    || wzf > lmax[2] + 3.6
                {
                    continue;
                }
                let near_lig_polar = self.ligand.polar_atoms.iter().any(|&lp| {
                    let lo = lp * 3;
                    let dx = wxf - unwrapped_coords[lo];
                    let dy = wyf - unwrapped_coords[lo + 1];
                    let dz = wzf - unwrapped_coords[lo + 2];
                    dx * dx + dy * dy + dz * dz <= WATER_BRIDGE_CUT_SQ
                });
                if near_lig_polar {
                    pocket_waters.push([wxf, wyf, wzf]);
                }
            }
        }

        let pad = 6.0f32;
        let mut frame_total = 0u16;

        for (slot, r) in self.residues.iter().enumerate() {
            let mut mask = 0u8;
            if hbond_res_flags.get(r.res_idx).copied().unwrap_or(false) {
                mask |= MD_INTER_BIT_HBOND;
            }
            if metal_res_flags.get(r.res_idx).copied().unwrap_or(false) {
                mask |= MD_INTER_BIT_METAL;
            }

            // Fast residue AABB rejection against padded ligand box
            let mut in_box = false;
            for &pi in &r.all_heavy {
                let po = pi * 3;
                let (x, y, z) = (unwrapped_coords[po], unwrapped_coords[po + 1], unwrapped_coords[po + 2]);
                if x >= lmin[0] - pad
                    && x <= lmax[0] + pad
                    && y >= lmin[1] - pad
                    && y <= lmax[1] + pad
                    && z >= lmin[2] - pad
                    && z <= lmax[2] + pad
                {
                    in_box = true;
                    break;
                }
            }

            if in_box {
                // Hydrophobic (<= 4.0 A)
                if !r.hydrophobic_carbons.is_empty() && !self.ligand.hydrophobic_carbons.is_empty() {
                    'hydro: for &pc in &r.hydrophobic_carbons {
                        let po = pc * 3;
                        for &lc in &self.ligand.hydrophobic_carbons {
                            let lo = lc * 3;
                            let dx = unwrapped_coords[po] - unwrapped_coords[lo];
                            let dy = unwrapped_coords[po + 1] - unwrapped_coords[lo + 1];
                            let dz = unwrapped_coords[po + 2] - unwrapped_coords[lo + 2];
                            if dx * dx + dy * dy + dz * dz <= HYDROPHOBIC_CUT_SQ {
                                mask |= MD_INTER_BIT_HYDROPHOBIC;
                                break 'hydro;
                            }
                        }
                    }
                }

                // Salt Bridge (<= 4.5 A)
                let check_salt = |a_list: &[usize], b_list: &[usize]| -> bool {
                    for &ai in a_list {
                        let ao = ai * 3;
                        for &bi in b_list {
                            let bo = bi * 3;
                            let dx = unwrapped_coords[ao] - unwrapped_coords[bo];
                            let dy = unwrapped_coords[ao + 1] - unwrapped_coords[bo + 1];
                            let dz = unwrapped_coords[ao + 2] - unwrapped_coords[bo + 2];
                            if dx * dx + dy * dy + dz * dz <= SALT_BRIDGE_CUT_SQ {
                                return true;
                            }
                        }
                    }
                    false
                };
                if check_salt(&r.pos_charge_atoms, &self.ligand.neg_charge_atoms)
                    || check_salt(&r.neg_charge_atoms, &self.ligand.pos_charge_atoms)
                {
                    mask |= MD_INTER_BIT_SALT_BRIDGE;
                }

                // Pi-Pi Stacking (McGaughey 1998 / PLIP: centroid <= 5.5 A, angle <= 30 or >= 60 deg, dual-plane offset <= 2.0 A)
                if !r.aromatic_rings.is_empty() && !lig_ring_geom.is_empty() {
                    'pi: for pr in &r.aromatic_rings {
                        if let Some((pc, pn)) = ring_centroid_and_normal(unwrapped_coords, pr) {
                            for &(lc, ln) in &lig_ring_geom {
                                let vx = lc[0] - pc[0];
                                let vy = lc[1] - pc[1];
                                let vz = lc[2] - pc[2];
                                let d2 = vx * vx + vy * vy + vz * vz;
                                if (d2 as f32) > PI_STACK_CENTROID_CUT_SQ {
                                    continue;
                                }
                                let cos_ang = (pn[0] * ln[0] + pn[1] * ln[1] + pn[2] * ln[2]).abs().clamp(0.0, 1.0);
                                let ang_deg = cos_ang.acos().to_degrees();
                                if ang_deg <= 30.0 || ang_deg >= 60.0 {
                                    let proj_p = vx * pn[0] + vy * pn[1] + vz * pn[2];
                                    let proj_l = vx * ln[0] + vy * ln[1] + vz * ln[2];
                                    let off_p2 = (d2 - proj_p * proj_p).max(0.0) as f32;
                                    let off_l2 = (d2 - proj_l * proj_l).max(0.0) as f32;
                                    if off_p2.min(off_l2) <= PI_STACK_MAX_OFFSET_SQ {
                                        mask |= MD_INTER_BIT_PI_STACKING;
                                        break 'pi;
                                    }
                                }
                            }
                        }
                    }
                }

                // Halogen Bond (C-X...A <= 3.7 A, angle >= 140 deg)
                if !self.ligand.halogen_donors.is_empty() && !r.polar_atoms.is_empty() {
                    'hal: for &(c_idx, x_idx) in &self.ligand.halogen_donors {
                        let co = c_idx * 3;
                        let xo = x_idx * 3;
                        let cx = f64::from(unwrapped_coords[co] - unwrapped_coords[xo]);
                        let cy = f64::from(unwrapped_coords[co + 1] - unwrapped_coords[xo + 1]);
                        let cz = f64::from(unwrapped_coords[co + 2] - unwrapped_coords[xo + 2]);
                        let clen = (cx * cx + cy * cy + cz * cz).sqrt();
                        if clen <= 1e-6 {
                            continue;
                        }
                        for &acc in &r.polar_atoms {
                            let ao = acc * 3;
                            let ax = f64::from(unwrapped_coords[ao] - unwrapped_coords[xo]);
                            let ay = f64::from(unwrapped_coords[ao + 1] - unwrapped_coords[xo + 1]);
                            let az = f64::from(unwrapped_coords[ao + 2] - unwrapped_coords[xo + 2]);
                            let d2 = (ax * ax + ay * ay + az * az) as f32;
                            if d2 <= HALOGEN_CUT_SQ && d2 > 1e-4 {
                                let alen = f64::from(d2).sqrt();
                                let cos_ang = (cx * ax + cy * ay + cz * az) / (clen * alen);
                                if cos_ang <= HALOGEN_MIN_COS {
                                    mask |= MD_INTER_BIT_HALOGEN_BOND;
                                    break 'hal;
                                }
                            }
                        }
                    }
                }

                // Water Bridge (water <= 3.5 A from both ligand polar and residue polar)
                if !pocket_waters.is_empty() && !r.polar_atoms.is_empty() {
                    'wb: for w in &pocket_waters {
                        for &pp in &r.polar_atoms {
                            let po = pp * 3;
                            let dx = w[0] - unwrapped_coords[po];
                            let dy = w[1] - unwrapped_coords[po + 1];
                            let dz = w[2] - unwrapped_coords[po + 2];
                            if dx * dx + dy * dy + dz * dz <= WATER_BRIDGE_CUT_SQ {
                                mask |= MD_INTER_BIT_WATER_BRIDGE;
                                break 'wb;
                            }
                        }
                    }
                }
            }

            if mask != 0 {
                frame_total = frame_total.saturating_add(mask.count_ones() as u16);
                let mut min_d2 = f32::INFINITY;
                for &pi in &r.all_heavy {
                    let po = pi * 3;
                    for &li in &self.ligand.all_heavy {
                        let lo = li * 3;
                        let dx = unwrapped_coords[po] - unwrapped_coords[lo];
                        let dy = unwrapped_coords[po + 1] - unwrapped_coords[lo + 1];
                        let dz = unwrapped_coords[po + 2] - unwrapped_coords[lo + 2];
                        let d2 = dx * dx + dy * dy + dz * dz;
                        if d2 < min_d2 {
                            min_d2 = d2;
                        }
                    }
                }
                if min_d2.is_finite() {
                    self.min_dist_sum[slot] += f64::from(min_d2.sqrt());
                    self.min_dist_hits[slot] += 1;
                }
            }
            self.bitmasks[slot].push(mask);
        }

        self.per_frame_total_contacts.push(frame_total);
    }

    pub fn finalize(self) -> Option<MdInteractionTimelineSummary> {
        if !self.is_enabled() || self.frame_count == 0 {
            return None;
        }
        let n_f = self.frame_count as f64;
        let mut out: Vec<MdResidueInteractionOccupancy> = Vec::new();

        for (slot, r) in self.residues.into_iter().enumerate() {
            let masks = &self.bitmasks[slot];
            let mut c_hb = 0usize;
            let mut c_hy = 0usize;
            let mut c_sb = 0usize;
            let mut c_pi = 0usize;
            let mut c_hal = 0usize;
            let mut c_met = 0usize;
            let mut c_wb = 0usize;
            let mut c_any = 0usize;

            for &m in masks {
                if m != 0 {
                    c_any += 1;
                    if (m & MD_INTER_BIT_HBOND) != 0 {
                        c_hb += 1;
                    }
                    if (m & MD_INTER_BIT_HYDROPHOBIC) != 0 {
                        c_hy += 1;
                    }
                    if (m & MD_INTER_BIT_SALT_BRIDGE) != 0 {
                        c_sb += 1;
                    }
                    if (m & MD_INTER_BIT_PI_STACKING) != 0 {
                        c_pi += 1;
                    }
                    if (m & MD_INTER_BIT_HALOGEN_BOND) != 0 {
                        c_hal += 1;
                    }
                    if (m & MD_INTER_BIT_METAL) != 0 {
                        c_met += 1;
                    }
                    if (m & MD_INTER_BIT_WATER_BRIDGE) != 0 {
                        c_wb += 1;
                    }
                }
            }
            if c_any == 0 {
                continue;
            }
            let to_pct = |c: usize| -> f32 { ((c as f64 / n_f) * 100.0) as f32 };
            let hbond_pct = to_pct(c_hb);
            let hydrophobic_pct = to_pct(c_hy);
            let salt_bridge_pct = to_pct(c_sb);
            let pi_stacking_pct = to_pct(c_pi);
            let halogen_bond_pct = to_pct(c_hal);
            let metal_pct = to_pct(c_met);
            let water_bridge_pct = to_pct(c_wb);
            let any_contact_pct = to_pct(c_any);
            let total_fraction = ((c_hb + c_hy + c_sb + c_pi + c_hal + c_met + c_wb) as f64 / n_f) as f32;

            let candidates = [
                (MdInteractionKind::Metal, metal_pct),
                (MdInteractionKind::SaltBridge, salt_bridge_pct),
                (MdInteractionKind::Hbond, hbond_pct),
                (MdInteractionKind::PiStacking, pi_stacking_pct),
                (MdInteractionKind::HalogenBond, halogen_bond_pct),
                (MdInteractionKind::WaterBridge, water_bridge_pct),
                (MdInteractionKind::Hydrophobic, hydrophobic_pct),
            ];
            let dominant_kind = candidates
                .into_iter()
                .max_by(|a, b| a.1.total_cmp(&b.1))
                .map(|(k, _)| k)
                .unwrap_or(MdInteractionKind::Hydrophobic);

            let mean_min_distance_angstrom = if self.min_dist_hits[slot] > 0 {
                (self.min_dist_sum[slot] / (self.min_dist_hits[slot] as f64)) as f32
            } else {
                0.0
            };

            out.push(MdResidueInteractionOccupancy {
                residue_key: r.residue_key,
                chain: r.chain,
                res_seq: r.res_seq,
                res_name: r.res_name,
                code1: r.code1,
                hbond_pct,
                hydrophobic_pct,
                salt_bridge_pct,
                pi_stacking_pct,
                halogen_bond_pct,
                metal_pct,
                water_bridge_pct,
                any_contact_pct,
                total_fraction,
                dominant_kind,
                mean_min_distance_angstrom,
                timeline_bitmasks: masks.clone(),
            });
        }

        out.sort_by(|a, b| {
            b.any_contact_pct
                .total_cmp(&a.any_contact_pct)
                .then_with(|| b.total_fraction.total_cmp(&a.total_fraction))
                .then_with(|| a.res_seq.cmp(&b.res_seq))
        });
        out.truncate(32);

        Some(MdInteractionTimelineSummary {
            water_bridge_enabled: self.water_bridge_enabled,
            per_frame_total_contacts: self.per_frame_total_contacts,
            residues: out,
        })
    }
}

fn format_atom_label(topo: &MdTopology, idx: usize) -> String {
    let a = &topo.solute_atoms[idx];
    format!("{}:{}{}:{}", a.chain, a.res_name, a.res_seq, a.name)
}

fn selector_for_atom(topo: &MdTopology, idx: usize) -> MdAtomSelector {
    let a = &topo.solute_atoms[idx];
    MdAtomSelector {
        solute_index: Some(idx),
        chain: Some(a.chain.clone()),
        res_seq: Some(a.res_seq),
        res_name: Some(a.res_name.clone()),
        atom_name: Some(a.name.clone()),
    }
}

/// Resolves a flexible [`MdAtomSelector`] to an exact solute atom index.
pub fn resolve_atom_selector(topo: &MdTopology, sel: &MdAtomSelector) -> Result<usize, MdError> {
    if let Some(idx) = sel.solute_index {
        if idx < topo.solute_atoms.len() {
            return Ok(idx);
        }
        return Err(MdError::InvalidInput(format!(
            "solute_index {idx} out of bounds (solute_atoms={})",
            topo.solute_atoms.len()
        )));
    }

    let want_chain = sel
        .chain
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_uppercase);
    let want_res = sel
        .res_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_uppercase);
    let want_atom = sel
        .atom_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_uppercase);
    let want_seq = sel.res_seq;

    if want_chain.is_none() && want_res.is_none() && want_atom.is_none() && want_seq.is_none() {
        return Err(MdError::InvalidInput(
            "empty atom selector: specify solute_index or chain/res_seq/res_name/atom_name"
                .to_string(),
        ));
    }

    let found = topo.solute_atoms.iter().enumerate().find(|(_, a)| {
        let ok_chain = want_chain
            .as_deref()
            .is_none_or(|c| a.chain.eq_ignore_ascii_case(c));
        let ok_seq = want_seq.is_none_or(|s| a.res_seq == s);
        let ok_res = want_res
            .as_deref()
            .is_none_or(|r| a.res_name.eq_ignore_ascii_case(r));
        let ok_atom = want_atom
            .as_deref()
            .is_none_or(|n| a.name.eq_ignore_ascii_case(n));
        ok_chain && ok_seq && ok_res && ok_atom
    });

    if let Some((idx, _)) = found {
        Ok(idx)
    } else {
        Err(MdError::InvalidInput(format!(
            "no solute atom matched selector (chain={:?}, res_name={:?}, res_seq={:?}, atom_name={:?})",
            sel.chain, sel.res_name, sel.res_seq, sel.atom_name
        )))
    }
}

/// Automatically derives 2–5 scientifically informative Distance / Dihedral monitor presets from Frame 0.
pub fn suggest_geometry_presets(topo: &MdTopology, ref_coords: &[f32]) -> Vec<MdGeometryPreset> {
    let mut presets = Vec::new();
    let expected = topo.solute_atoms.len() * 3;
    if ref_coords.len() < expected {
        return presets;
    }

    // 1. Closest Metal <-> Ligand donor distance
    if !topo.metal_indices.is_empty() && !topo.ligand_polar_indices.is_empty() {
        let mut best: Option<(f32, usize, usize)> = None;
        for &mi in &topo.metal_indices {
            let mo = mi * 3;
            for &li in &topo.ligand_polar_indices {
                let lo = li * 3;
                let d2 = (ref_coords[mo] - ref_coords[lo]).powi(2)
                    + (ref_coords[mo + 1] - ref_coords[lo + 1]).powi(2)
                    + (ref_coords[mo + 2] - ref_coords[lo + 2]).powi(2);
                if best.is_none_or(|(bd, _, _)| d2 < bd) {
                    best = Some((d2, mi, li));
                }
            }
        }
        if let Some((d2, mi, li)) = best {
            if d2 <= 25.0 {
                let ma = &topo.solute_atoms[mi];
                let la = &topo.solute_atoms[li];
                presets.push(MdGeometryPreset {
                    id: "metal_ligand_dist".to_string(),
                    label: format!("Metal–Ligand: {}{}:{} ↔ {}:{}", ma.res_name, ma.res_seq, ma.name, la.res_name, la.name),
                    kind: MdGeometryKind::Distance,
                    atoms: vec![selector_for_atom(topo, mi), selector_for_atom(topo, li)],
                });
            }
        }
    }

    // 2. Closest Protein polar <-> Ligand polar H-bond distance
    if !topo.protein_polar_indices.is_empty() && !topo.ligand_polar_indices.is_empty() {
        let mut best: Option<(f32, usize, usize)> = None;
        for &pi in &topo.protein_polar_indices {
            let po = pi * 3;
            for &li in &topo.ligand_polar_indices {
                let lo = li * 3;
                let d2 = (ref_coords[po] - ref_coords[lo]).powi(2)
                    + (ref_coords[po + 1] - ref_coords[lo + 1]).powi(2)
                    + (ref_coords[po + 2] - ref_coords[lo + 2]).powi(2);
                if best.is_none_or(|(bd, _, _)| d2 < bd) {
                    best = Some((d2, pi, li));
                }
            }
        }
        if let Some((d2, pi, li)) = best {
            if d2 <= 20.25 {
                let pa = &topo.solute_atoms[pi];
                let la = &topo.solute_atoms[li];
                presets.push(MdGeometryPreset {
                    id: "key_hbond_dist".to_string(),
                    label: format!("Key H-Bond: {}{}:{} ↔ {}:{}", pa.res_name, pa.res_seq, pa.name, la.res_name, la.name),
                    kind: MdGeometryKind::Distance,
                    atoms: vec![selector_for_atom(topo, pi), selector_for_atom(topo, li)],
                });
            }
        }
    }

    // 3. Up to 2 rotatable Ligand internal dihedral torsions (non-ring central bonds A-B-C-D)
    if topo.ligand_indices.len() >= 4 {
        let lig_heavy = &topo.ligand_indices;
        let adj = build_covalent_adj(topo, ref_coords, lig_heavy);
        let rings = detect_ligand_planar_rings(topo, ref_coords, lig_heavy, &adj);
        let mut ring_edges: BTreeSet<(usize, usize)> = BTreeSet::new();
        for ring in &rings {
            for i in 0..ring.len() {
                let a = ring[i];
                let b = ring[(i + 1) % ring.len()];
                ring_edges.insert((a.min(b), a.max(b)));
            }
        }
        let mut added_torsions = 0usize;
        for b in 0..lig_heavy.len() {
            if adj[b].len() < 2 {
                continue;
            }
            for &c in &adj[b] {
                if c <= b || adj[c].len() < 2 {
                    continue;
                }
                let sb = lig_heavy[b];
                let sc = lig_heavy[c];
                if ring_edges.contains(&(sb.min(sc), sb.max(sc))) {
                    continue;
                }
                let Some(&a) = adj[b].iter().find(|&&x| x != c) else {
                    continue;
                };
                let Some(&d) = adj[c].iter().find(|&&x| x != b && x != a) else {
                    continue;
                };
                let (sa, sd) = (lig_heavy[a], lig_heavy[d]);
                presets.push(MdGeometryPreset {
                    id: format!("lig_torsion_{}", added_torsions + 1),
                    label: format!(
                        "Ligand Torsion τ{}: {}–{}–{}–{}",
                        added_torsions + 1,
                        topo.solute_atoms[sa].name,
                        topo.solute_atoms[sb].name,
                        topo.solute_atoms[sc].name,
                        topo.solute_atoms[sd].name
                    ),
                    kind: MdGeometryKind::Dihedral,
                    atoms: vec![
                        selector_for_atom(topo, sa),
                        selector_for_atom(topo, sb),
                        selector_for_atom(topo, sc),
                        selector_for_atom(topo, sd),
                    ],
                });
                added_torsions += 1;
                if added_torsions >= 2 {
                    break;
                }
            }
            if added_torsions >= 2 {
                break;
            }
        }
    }

    // 4. Pocket mouth opening distance (widest pair of pocket CA atoms on opposite sides of pocket)
    let pocket_cas: Vec<usize> = topo
        .residues
        .iter()
        .filter(|r| r.is_pocket)
        .filter_map(|r| r.ca_solute_idx)
        .collect();
    if pocket_cas.len() >= 2 {
        let mut best: Option<(f32, usize, usize)> = None;
        for i in 0..pocket_cas.len() {
            let ai = pocket_cas[i];
            let ao = ai * 3;
            for &bi in &pocket_cas[(i + 1)..] {
                let bo = bi * 3;
                let d2 = (ref_coords[ao] - ref_coords[bo]).powi(2)
                    + (ref_coords[ao + 1] - ref_coords[bo + 1]).powi(2)
                    + (ref_coords[ao + 2] - ref_coords[bo + 2]).powi(2);
                if best.is_none_or(|(bd, _, _)| d2 > bd) {
                    best = Some((d2, ai, bi));
                }
            }
        }
        if let Some((_, ai, bi)) = best {
            let a = &topo.solute_atoms[ai];
            let b = &topo.solute_atoms[bi];
            presets.push(MdGeometryPreset {
                id: "pocket_mouth_ca".to_string(),
                label: format!("Pocket Width: {}{} Cα ↔ {}{} Cα", a.res_name, a.res_seq, b.res_name, b.res_seq),
                kind: MdGeometryKind::Distance,
                atoms: vec![selector_for_atom(topo, ai), selector_for_atom(topo, bi)],
            });
        }
    }

    presets
}

fn eval_distance(coords: &[f32], a: usize, b: usize) -> f32 {
    let (ao, bo) = (a * 3, b * 3);
    let dx = f64::from(coords[ao] - coords[bo]);
    let dy = f64::from(coords[ao + 1] - coords[bo + 1]);
    let dz = f64::from(coords[ao + 2] - coords[bo + 2]);
    (dx * dx + dy * dy + dz * dz).sqrt() as f32
}

fn eval_angle_deg(coords: &[f32], a: usize, b: usize, c: usize) -> f32 {
    let (ao, bo, co) = (a * 3, b * 3, c * 3);
    let u = [
        f64::from(coords[ao] - coords[bo]),
        f64::from(coords[ao + 1] - coords[bo + 1]),
        f64::from(coords[ao + 2] - coords[bo + 2]),
    ];
    let v = [
        f64::from(coords[co] - coords[bo]),
        f64::from(coords[co + 1] - coords[bo + 1]),
        f64::from(coords[co + 2] - coords[bo + 2]),
    ];
    let lu = (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]).sqrt();
    let lv = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
    if lu <= 1e-8 || lv <= 1e-8 {
        return 0.0;
    }
    let cos_t = ((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv)).clamp(-1.0, 1.0);
    cos_t.acos().to_degrees() as f32
}

fn eval_dihedral_deg(coords: &[f32], a: usize, b: usize, c: usize, d: usize) -> f32 {
    let p = |idx: usize| -> [f64; 3] {
        let o = idx * 3;
        [f64::from(coords[o]), f64::from(coords[o + 1]), f64::from(coords[o + 2])]
    };
    let (p0, p1, p2, p3) = (p(a), p(b), p(c), p(d));
    let b0 = [p0[0] - p1[0], p0[1] - p1[1], p0[2] - p1[2]];
    let b1 = [p2[0] - p1[0], p2[1] - p1[1], p2[2] - p1[2]];
    let b2 = [p3[0] - p2[0], p3[1] - p2[1], p3[2] - p2[2]];
    let b1_len = (b1[0] * b1[0] + b1[1] * b1[1] + b1[2] * b1[2]).sqrt();
    if b1_len <= 1e-8 {
        return 0.0;
    }
    let b1u = [b1[0] / b1_len, b1[1] / b1_len, b1[2] / b1_len];
    let dot = |x: [f64; 3], y: [f64; 3]| x[0] * y[0] + x[1] * y[1] + x[2] * y[2];
    let cross = |x: [f64; 3], y: [f64; 3]| {
        [
            x[1] * y[2] - x[2] * y[1],
            x[2] * y[0] - x[0] * y[2],
            x[0] * y[1] - x[1] * y[0],
        ]
    };
    let d0 = dot(b0, b1u);
    let d2 = dot(b2, b1u);
    let v = [b0[0] - d0 * b1u[0], b0[1] - d0 * b1u[1], b0[2] - d0 * b1u[2]];
    let w = [b2[0] - d2 * b1u[0], b2[1] - d2 * b1u[1], b2[2] - d2 * b1u[2]];
    let x = dot(v, w);
    let y = dot(cross(b1u, v), w);
    y.atan2(x).to_degrees() as f32
}

/// Computes a custom Distance (2 atoms), Angle (3 atoms), or Dihedral (4 atoms) time series & histogram.
pub fn compute_geometry_series(
    session_id: &str,
    topo: &MdTopology,
    traj: &TrajectoryIndex,
    ref_solute: &[f32],
    req: &MdGeometrySeriesRequest,
) -> Result<MdGeometrySeriesReport, MdError> {
    let t0 = Instant::now();
    let required_atoms = match req.kind {
        MdGeometryKind::Distance => 2,
        MdGeometryKind::Angle => 3,
        MdGeometryKind::Dihedral => 4,
    };
    if req.atoms.len() != required_atoms {
        return Err(MdError::InvalidInput(format!(
            "{:?} requires exactly {required_atoms} atoms, got {}",
            req.kind,
            req.atoms.len()
        )));
    }
    let mut resolved = Vec::with_capacity(required_atoms);
    for sel in &req.atoms {
        resolved.push(resolve_atom_selector(topo, sel)?);
    }
    let resolved_labels: Vec<String> = resolved.iter().map(|&i| format_atom_label(topo, i)).collect();

    if traj.frame_count == 0 {
        return Err(MdError::InvalidInput("trajectory contains zero frames".to_string()));
    }
    let stride = req.stride.max(1);
    let start = req.start_frame.min(traj.frame_count - 1);
    let end = req
        .end_frame
        .unwrap_or(traj.frame_count - 1)
        .min(traj.frame_count - 1);
    if start > end {
        return Err(MdError::InvalidInput(format!(
            "start_frame ({start}) exceeds end_frame ({end})"
        )));
    }
    let frame_indices: Vec<usize> = (start..=end).step_by(stride).collect();
    let fit_indices = align_indices_for_mode(topo, req.align_mode);

    let mut points = Vec::with_capacity(frame_indices.len());
    let mut vals = Vec::with_capacity(frame_indices.len());

    traj.stream_frames(&frame_indices, |raw| {
        let mut coords = topo.slice_solute_coords(&raw.coords_angstrom)?;
        unwrap_pbc_solute_coords(topo, &mut coords, raw.box_angstrom);
        if !fit_indices.is_empty() {
            kabsch_transform_in_place(ref_solute, &mut coords, fit_indices);
        }
        let val = match req.kind {
            MdGeometryKind::Distance => eval_distance(&coords, resolved[0], resolved[1]),
            MdGeometryKind::Angle => eval_angle_deg(&coords, resolved[0], resolved[1], resolved[2]),
            MdGeometryKind::Dihedral => {
                eval_dihedral_deg(&coords, resolved[0], resolved[1], resolved[2], resolved[3])
            }
        };
        points.push(MdGeometryPoint {
            frame_index: raw.frame_index,
            time_ps: raw.time_ps,
            value: val,
        });
        vals.push(val);
        Ok(())
    })?;

    let n = vals.len().max(1);
    let mut sorted = vals.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    let min_v = *sorted.first().unwrap_or(&0.0);
    let max_v = *sorted.last().unwrap_or(&0.0);
    let median = if sorted.is_empty() {
        0.0
    } else if sorted.len() % 2 == 1 {
        sorted[sorted.len() / 2]
    } else {
        0.5 * (sorted[sorted.len() / 2 - 1] + sorted[sorted.len() / 2])
    };

    let (mean, std_dev) = if req.kind == MdGeometryKind::Dihedral {
        // Circular mean & circular standard deviation in degrees so +/-180 wraps cleanly
        let mut sum_sin = 0.0f64;
        let mut sum_cos = 0.0f64;
        for &deg in &vals {
            let rad = f64::from(deg) * (PI / 180.0);
            sum_sin += rad.sin();
            sum_cos += rad.cos();
        }
        let r_bar = ((sum_sin * sum_sin + sum_cos * sum_cos).sqrt() / (n as f64)).clamp(1e-9, 1.0);
        let mean_deg = sum_sin.atan2(sum_cos).to_degrees() as f32;
        let circ_std = ((-2.0 * r_bar.ln()).max(0.0).sqrt()).to_degrees() as f32;
        (mean_deg, circ_std)
    } else {
        let sum: f64 = vals.iter().map(|&v| f64::from(v)).sum();
        let m = sum / (n as f64);
        let var = vals
            .iter()
            .map(|&v| {
                let d = f64::from(v) - m;
                d * d
            })
            .sum::<f64>()
            / (n as f64);
        (m as f32, var.sqrt() as f32)
    };

    // Build 24-bin normalized histogram (fixed [-180, 180] for dihedral, dynamic padded range for distance/angle)
    const BINS: usize = 24;
    let (h_lo, h_hi) = match req.kind {
        MdGeometryKind::Dihedral => (-180.0f32, 180.0f32),
        _ => {
            let span = (max_v - min_v).max(0.1);
            let pad = span * 0.05;
            ((min_v - pad).max(0.0), max_v + pad)
        }
    };
    let bin_w = ((h_hi - h_lo) / (BINS as f32)).max(1e-4);
    let mut counts = [0usize; BINS];
    for &v in &vals {
        let idx = (((v - h_lo) / bin_w).floor() as isize).clamp(0, (BINS - 1) as isize) as usize;
        counts[idx] += 1;
    }
    let histogram: Vec<MdHistogramBin> = counts
        .into_iter()
        .enumerate()
        .map(|(i, count)| MdHistogramBin {
            bin_start: h_lo + (i as f32) * bin_w,
            bin_end: h_lo + ((i + 1) as f32) * bin_w,
            count,
            fraction: (count as f32) / (n as f32),
        })
        .collect();

    let unit = match req.kind {
        MdGeometryKind::Distance => "Å".to_string(),
        MdGeometryKind::Angle | MdGeometryKind::Dihedral => "°".to_string(),
    };
    let default_label = match req.kind {
        MdGeometryKind::Distance => format!("Distance · {} ↔ {}", resolved_labels[0], resolved_labels[1]),
        MdGeometryKind::Angle => format!(
            "Angle · {}–{}–{}",
            resolved_labels[0], resolved_labels[1], resolved_labels[2]
        ),
        MdGeometryKind::Dihedral => format!(
            "Dihedral · {}–{}–{}–{}",
            resolved_labels[0], resolved_labels[1], resolved_labels[2], resolved_labels[3]
        ),
    };
    let label = req
        .label
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or(default_label);

    Ok(MdGeometrySeriesReport {
        session_id: session_id.to_string(),
        label,
        kind: req.kind,
        unit,
        resolved_atoms: resolved_labels,
        mean,
        std_dev,
        min: min_v,
        max: max_v,
        median,
        compute_ms: t0.elapsed().as_millis().min(u128::from(u32::MAX)) as u32,
        histogram,
        points,
    })
}
