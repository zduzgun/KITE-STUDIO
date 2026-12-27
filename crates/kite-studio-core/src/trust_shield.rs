// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust Trust Shield — Conformational Pose Strain & Assay-pH Protonation/Tautomer Sensitivity.
//!
//! Zero-GPL / zero-LGPL physical quality gate for every docking pose:
//! 1. **Pose Strain Engine**: Evaluates MMFF94-inspired Fourier torsion barriers around every
//!    non-ring rotatable bond (`sp3-sp3`, `sp2-sp3`, `sp2-sp2-amide`, `biaryl`, `conjugate`),
//!    bond-length / valence-angle distortions, and intramolecular 1-4 / non-bonded steric clashes.
//!    Produces per-bond 3D endpoints for Mol* green/amber/red traffic-light overlays and batch-scores
//!    all candidate poses in the docking table.
//! 2. **Assay-pH Protonation & Tautomer Sensitivity Engine**: Detects ionizable & tautomeric
//!    functional groups on the ligand (amines, carboxylates, amidines, pyridines, imidazoles,
//!    phenols, sulfonamides, lactams) and pocket residues (His HID/HIE/HIP, Asp/Glu, Cys), computes
//!    Henderson-Hasselbalch populations at `assay_ph`, evaluates binding score & contact flips across
//!    plausible microstates, and flags rank-flip sensitivity risks.

use std::collections::{BTreeSet, VecDeque};
use std::f64::consts::PI;
use kite_proto::SafeInstant as Instant;

use kite_proto::{
    IonizableGroupSite, MicrostateScenarioRow, PoseStrainReport, PoseStrainRequest,
    PoseStrainSummary, ProtonationSensitivityReport, ProtonationSensitivityRequest,
    TorsionDiagnostic,
};

use crate::analysis::resolve_active_ligand_with_mode;
use crate::medchem::{build_mol_graph, MolGraph};
use crate::mutation::score_vina_empirical;
use crate::surface::vdw_radius;
use crate::{CoreError, ParsedAtom, ParsedComplex, StudioCore};

const RAD_TO_DEG: f64 = 180.0 / PI;

#[inline]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
fn norm3(a: [f64; 3]) -> f64 {
    dot3(a, a).sqrt()
}

/// Computes IUPAC signed dihedral angle (degrees in `(-180, 180]`) for quartet `(p0, p1, p2, p3)`.
fn dihedral_deg(p0: [f64; 3], p1: [f64; 3], p2: [f64; 3], p3: [f64; 3]) -> f64 {
    let b0 = sub3(p0, p1);
    let b1 = sub3(p2, p1);
    let b2 = sub3(p3, p2);
    let b1_len = norm3(b1);
    if b1_len < 1e-8 {
        return 0.0;
    }
    let b1_u = [b1[0] / b1_len, b1[1] / b1_len, b1[2] / b1_len];
    let v = [
        b0[0] - dot3(b0, b1_u) * b1_u[0],
        b0[1] - dot3(b0, b1_u) * b1_u[1],
        b0[2] - dot3(b0, b1_u) * b1_u[2],
    ];
    let w = [
        b2[0] - dot3(b2, b1_u) * b1_u[0],
        b2[1] - dot3(b2, b1_u) * b1_u[1],
        b2[2] - dot3(b2, b1_u) * b1_u[2],
    ];
    let x = dot3(v, w);
    let y = dot3(cross3(b1_u, v), w);
    y.atan2(x) * RAD_TO_DEG
}

fn bond_angle_deg(a: [f64; 3], center: [f64; 3], b: [f64; 3]) -> f64 {
    let va = sub3(a, center);
    let vb = sub3(b, center);
    let denom = norm3(va) * norm3(vb);
    if denom < 1e-8 {
        return 109.5;
    }
    (dot3(va, vb) / denom).clamp(-1.0, 1.0).acos() * RAD_TO_DEG
}

/// Checks whether bond `(u, v)` belongs to a simple cycle of length <= 7 (ring bonds are not free torsions).
fn bond_is_in_ring(g: &MolGraph, u: usize, v: usize) -> bool {
    if !g.in_ring[u] || !g.in_ring[v] {
        return false;
    }
    // BFS from u to v skipping direct edge (u, v), depth <= 6
    let mut visited = vec![false; g.elems.len()];
    let mut q = VecDeque::new();
    visited[u] = true;
    q.push_back((u, 0usize));
    while let Some((cur, d)) = q.pop_front() {
        if d >= 6 {
            continue;
        }
        for &(nbr, _) in &g.adj[cur] {
            if cur == u && nbr == v {
                continue;
            }
            if nbr == v {
                return true;
            }
            if !visited[nbr] {
                visited[nbr] = true;
                q.push_back((nbr, d + 1));
            }
        }
    }
    false
}

/// Checks whether atom `u` is a carbonyl carbon (`C=O` or `C=S`).
fn is_carbonyl_carbon(g: &MolGraph, u: usize) -> bool {
    if g.elems[u] != "C" {
        return false;
    }
    g.adj[u]
        .iter()
        .any(|&(nbr, order)| (g.elems[nbr] == "O" || g.elems[nbr] == "S") && order >= 2 && g.adj[nbr].len() == 1)
}

/// Checks whether atom `u` is a sulfonyl sulfur (`S(=O)2`).
fn is_sulfonyl_sulfur(g: &MolGraph, u: usize) -> bool {
    if g.elems[u] != "S" {
        return false;
    }
    let ox_count = g.adj[u]
        .iter()
        .filter(|&&(nbr, _)| g.elems[nbr] == "O" && g.adj[nbr].len() == 1)
        .count();
    ox_count >= 2
}

/// Checks whether atom `u` is a tetrahedral hypervalent center (`S(=O)2`, `S=O`, `P(=O)`),
/// which has `max_order == 2` in `MolGraph` yet physically tetrahedral `sp3` (`109.5°`) geometry.
fn is_tetrahedral_hypervalent(g: &MolGraph, u: usize) -> bool {
    matches!(g.elems[u].as_str(), "S" | "P") && g.adj[u].len() >= 3
}

/// Effective hybridization for conformational strain (`S(=O)2` and `P(=O)` are tetrahedral `3`, not planar `2`).
fn effective_strain_hybrid(g: &MolGraph, u: usize) -> u8 {
    if is_tetrahedral_hypervalent(g, u) {
        3
    } else {
        g.hybrid[u]
    }
}

/// Checks whether atom `u` is a rotationally symmetric terminal cap (e.g. `-CF3`, `-CCl3`, `-C(CH3)3`,
/// `-SO3-`, `-PO3--`) relative to attachment bond `(u, other)` (not counted as a rotatable torsion in RDKit).
fn is_terminal_symmetric_cap(g: &MolGraph, u: usize, other: usize) -> bool {
    if g.adj[u].len() < 3 {
        return false;
    }
    let others: Vec<usize> = g
        .adj[u]
        .iter()
        .map(|&(nbr, _)| nbr)
        .filter(|&nbr| nbr != other)
        .collect();
    if others.len() == 3
        && others.iter().all(|&nbr| g.adj[nbr].len() == 1)
        && others.iter().all(|&nbr| g.elems[nbr] == g.elems[others[0]])
    {
        return true;
    }
    // Primary sulfonamide -SO2NH2 or methylsulfone -SO2CH3 where the non-oxo substituent is terminal (deg==1)
    if is_sulfonyl_sulfur(g, u) {
        let non_oxo_heavy = others
            .iter()
            .filter(|&&nbr| !(g.elems[nbr] == "O" && g.adj[nbr].len() == 1))
            .all(|&nbr| g.adj[nbr].len() == 1);
        if non_oxo_heavy {
            return true;
        }
    }
    false
}

/// Evaluates Fourier torsion energy (kcal/mol above nearest minimum) & ideal dihedral for bond `(j, k)`
/// calibrated against the CSD Torsion Library (Gu et al. 2021) and MMFF94 barrier scales.
fn evaluate_torsion_energy(g: &MolGraph, j: usize, k: usize, phi_deg: f64) -> (&'static str, f64, f64) {
    let rad = phi_deg / RAD_TO_DEG;
    let hj = effective_strain_hybrid(g, j);
    let hk = effective_strain_hybrid(g, k);

    let is_amide = (is_carbonyl_carbon(g, j) && g.elems[k] == "N")
        || (is_carbonyl_carbon(g, k) && g.elems[j] == "N");
    if is_amide {
        // Planar amide bond: minima at 0° (cis) and 180° (trans), barrier ~8.5 kcal/mol
        let energy = 0.5 * 8.5 * (1.0 - (2.0 * rad).cos());
        let ideal = if phi_deg.abs() <= 90.0 { 0.0 } else { 180.0 };
        return ("sp2-sp2-amide", energy, ideal);
    }

    let is_ester = (is_carbonyl_carbon(g, j) && g.elems[k] == "O")
        || (is_carbonyl_carbon(g, k) && g.elems[j] == "O");
    if is_ester {
        // Planar ester/carbamate bond: minima at 0° / 180°, barrier ~4.8 kcal/mol
        let energy = 0.5 * 4.8 * (1.0 - (2.0 * rad).cos());
        let ideal = if phi_deg.abs() <= 90.0 { 0.0 } else { 180.0 };
        return ("sp2-sp2-ester", energy, ideal);
    }

    // Sulfonyl bonds (`aryl-SO2` or `SO2-N/C`): tetrahedral sulfur prefers perpendicular/staggered geometry
    if is_sulfonyl_sulfur(g, j) || is_sulfonyl_sulfur(g, k) {
        let other = if is_sulfonyl_sulfur(g, j) { k } else { j };
        if g.is_aromatic[other] {
            // Aryl-SO2-X: substituent X (N or C) sits near ±90° out of the phenyl plane (CSD/MMFF94)
            let energy = 0.5 * 1.4 * (1.0 + (2.0 * rad).cos());
            let ideal = if phi_deg >= 0.0 { 90.0 } else { -90.0 };
            return ("sulfonyl-aryl", energy, ideal);
        }
        // SO2-NH-R / SO2-C: very shallow staggered torsional potential (~1.0 kcal/mol)
        let energy = 0.5 * 1.0 * (1.0 + (3.0 * rad).cos());
        let candidates = [-180.0_f64, -60.0, 60.0, 180.0];
        let mut best_ideal = 60.0;
        let mut best_diff = 180.0_f64;
        for &c in &candidates {
            let d = ((phi_deg - c + 540.0) % 360.0 - 180.0).abs();
            if d < best_diff {
                best_diff = d;
                best_ideal = c;
            }
        }
        return ("sulfonyl", energy, best_ideal);
    }

    if g.is_aromatic[j] && g.is_aromatic[k] {
        // Biaryl bond: ortho-H / ortho-substituent repulsion governs preferred twist window
        let ortho_sub = g.adj[j].iter().filter(|&&(n, _)| n != k && g.adj[n].len() >= 3).count()
            + g.adj[k].iter().filter(|&&(n, _)| n != j && g.adj[n].len() >= 3).count();
        let (min_ang, max_ang, barrier) = if ortho_sub >= 2 {
            // Hindered biaryls (e.g. Celecoxib diaryl-pyrazole): broad comfortable basin 38°..142°
            (38.0_f64, 142.0_f64, 1.8_f64)
        } else if ortho_sub == 1 {
            (18.0, 162.0, 1.6)
        } else {
            // Unhindered hetero-biaryls (e.g. pyrimidine-pyridine): 0°..40° / 140°..180°
            (0.0, 40.0, 1.7)
        };
        let abs_phi = phi_deg.abs();
        let (excess, ideal) = if ortho_sub == 0 {
            let d0 = abs_phi;
            let d180 = 180.0 - abs_phi;
            if d0 <= d180 {
                ((d0 - max_ang).max(0.0), 0.0)
            } else {
                ((d180 - max_ang).max(0.0), 180.0)
            }
        } else if (min_ang..=max_ang).contains(&abs_phi) {
            (0.0, phi_deg.signum() * abs_phi.clamp(45.0, 135.0))
        } else if abs_phi < min_ang {
            (min_ang - abs_phi, phi_deg.signum() * min_ang)
        } else {
            (abs_phi - max_ang, phi_deg.signum() * max_ang)
        };
        let energy = barrier * (excess / 50.0).powi(2).min(1.5);
        return ("biaryl", energy, ideal);
    }

    // Aryl-O-R (anisole / alkoxy-quinazoline): planar 0°/180° unless ortho-hindered
    let is_aryl_o = (g.is_aromatic[j] && g.elems[k] == "O") || (g.is_aromatic[k] && g.elems[j] == "O");
    if is_aryl_o {
        let ar = if g.is_aromatic[j] { j } else { k };
        let o_atom = if ar == j { k } else { j };
        let ortho_sub = g.adj[ar]
            .iter()
            .filter(|&&(n, _)| n != o_atom && g.adj[n].len() >= 3)
            .count();
        if ortho_sub >= 2 {
            // Di-ortho substituted aryl ether prefers ±90° out of plane
            let energy = 0.5 * 1.4 * (1.0 + (2.0 * rad).cos());
            let ideal = if phi_deg >= 0.0 { 90.0 } else { -90.0 };
            return ("aryl-ether", energy, ideal);
        }
        // Standard unhindered aryl ether (e.g. Gefitinib/Erlotinib): planar 0°/180° (barrier ~1.8 kcal/mol)
        let energy = 0.5 * 1.8 * (1.0 - (2.0 * rad).cos());
        let ideal = if phi_deg.abs() <= 90.0 { 0.0 } else { 180.0 };
        return ("aryl-ether", energy, ideal);
    }

    if hj == 2 && hk == 2 {
        // Conjugated non-amide sp2-sp2 (aryl-NH-aryl, aryl-C(=O)-aryl, aryl-NH-C(=O)):
        // Ortho-H steric clash gives a broad flat basin within ±42° of 0°/180°, peaking at ±90°.
        let abs_phi = phi_deg.abs();
        let dev = abs_phi.min(180.0 - abs_phi);
        let ideal = if abs_phi <= 90.0 { 0.0 } else { 180.0 };
        let energy = if dev <= 38.0 {
            0.25 * (dev / 38.0).powi(2)
        } else {
            0.25 + 2.15 * ((dev - 38.0) / 52.0).powi(2)
        };
        return ("conjugate", energy.min(2.6), ideal);
    }

    if hj == 2 || hk == 2 {
        // sp2-sp3 bond: distinguish branched sp3 carbon, heteroatom sp3, and unbranched aryl-CH2
        let sp3_atom = if hj == 3 { j } else { k };
        let has_hetero = matches!(g.elems[j].as_str(), "N" | "O" | "S")
            || matches!(g.elems[k].as_str(), "N" | "O" | "S");
        if has_hetero {
            // Aryl-S-R, aryl-NH-CH2, C(=O)-C-O, etc.: shallow 2-fold/3-fold basin (~1.1 kcal/mol)
            let energy = 0.5 * 1.1 * (1.0 - (2.0 * rad).cos());
            let ideal = if phi_deg.abs() <= 90.0 { 0.0 } else { 180.0 };
            return ("sp2-sp3", energy, ideal);
        } else if g.adj[sp3_atom].len() >= 3 {
            // Branched aryl-CH(R1)(R2) or C(=O)-CH(R1)(R2): heavy substituents prefer ±60° / ±120°
            let candidates = [-120.0_f64, -60.0, 60.0, 120.0];
            let mut best_ideal = 60.0;
            let mut best_diff = 180.0_f64;
            for &c in &candidates {
                let d = ((phi_deg - c + 540.0) % 360.0 - 180.0).abs();
                if d < best_diff {
                    best_diff = d;
                    best_ideal = c;
                }
            }
            let energy = 1.2 * (best_diff / 60.0).powi(2).min(1.3);
            return ("sp2-sp3", energy, best_ideal);
        } else {
            // Unbranched aryl-CH2-R prefers ~±90° (or shallow ~1.2 kcal/mol)
            let energy = 0.5 * 1.2 * (1.0 + (2.0 * rad).cos());
            let ideal = if phi_deg >= 0.0 { 90.0 } else { -90.0 };
            return ("sp2-sp3", energy, ideal);
        }
    }

    // Default sp3-sp3 aliphatic single bond: staggered minima at ±60°, 180°.
    // Ethane C-C barrier = 2.9 kcal/mol; C-O / C-N / C-S single bonds have lower ~1.2 kcal/mol barrier (MMFF94).
    let barrier = if g.elems[j] == "C" && g.elems[k] == "C" {
        2.9
    } else {
        1.2
    };
    let energy = 0.5 * barrier * (1.0 + (3.0 * rad).cos());
    let candidates = [-180.0_f64, -60.0, 60.0, 180.0];
    let mut best_ideal = 180.0;
    let mut best_diff = 180.0_f64;
    for &c in &candidates {
        let d = ((phi_deg - c + 540.0) % 360.0 - 180.0).abs();
        if d < best_diff {
            best_diff = d;
            best_ideal = c;
        }
    }
    ("sp3-sp3", energy, best_ideal)
}

fn ideal_bond_length(ea: &str, eb: &str, order: u8, aromatic: bool) -> f64 {
    if aromatic && ea == "C" && eb == "C" {
        return 1.395;
    }
    if aromatic && ((ea == "C" && eb == "N") || (ea == "N" && eb == "C")) {
        return 1.345;
    }
    if aromatic && ((ea == "C" && eb == "S") || (ea == "S" && eb == "C")) {
        return 1.72;
    }
    if aromatic && ((ea == "C" && eb == "O") || (ea == "O" && eb == "C")) {
        return 1.36;
    }
    if aromatic && ea == "N" && eb == "N" {
        return 1.35;
    }
    match (ea, eb, order) {
        ("C", "O", 2) | ("O", "C", 2) => 1.23,
        ("C", "N", 2) | ("N", "C", 2) => 1.29,
        ("C", "S", 2) | ("S", "C", 2) => 1.66,
        ("C", "C", 2) => 1.34,
        ("C", "C", 3) => 1.20,
        ("C", "N", 3) | ("N", "C", 3) => 1.16,
        ("C", "C", _) => 1.52,
        ("C", "N", _) | ("N", "C", _) => 1.43,
        ("C", "O", _) | ("O", "C", _) => 1.40,
        ("C", "S", _) | ("S", "C", _) => 1.79,
        ("S", "N", _) | ("N", "S", _) => 1.63,
        ("S", "S", _) => 2.04,
        ("N", "N", _) => 1.39,
        ("N", "O", _) | ("O", "N", _) => 1.39,
        ("P", "N", _) | ("N", "P", _) => 1.65,
        ("C", "F", _) | ("F", "C", _) => 1.35,
        ("C", "CL", _) | ("CL", "C", _) => 1.75,
        ("C", "BR", _) | ("BR", "C", _) => 1.91,
        ("C", "I", _) | ("I", "C", _) => 2.12,
        ("S", "O", _) | ("O", "S", _) => 1.44,
        ("P", "O", _) | ("O", "P", _) => 1.54,
        _ => 1.50,
    }
}

/// Shortest-path graph distance between all heavy atoms up to `max_d = 4` (for 1-4 / non-bonded clash exclusion).
fn compute_topological_distances(g: &MolGraph) -> Vec<Vec<u8>> {
    let n = g.elems.len();
    let mut dists = vec![vec![99u8; n]; n];
    for (start, row) in dists.iter_mut().enumerate() {
        row[start] = 0;
        let mut q = VecDeque::new();
        q.push_back(start);
        while let Some(u) = q.pop_front() {
            let du = row[u];
            if du >= 4 {
                continue;
            }
            for &(v, _) in &g.adj[u] {
                if row[v] == 99 {
                    row[v] = du + 1;
                    q.push_back(v);
                }
            }
        }
    }
    dists
}

fn classify_trust_badge(
    total_strain: f64,
    geom_strain: f64,
    clash_strain: f64,
    strained_torsions: usize,
    n_rot: usize,
) -> (&'static str, String) {
    // Size-calibrated bioactive strain budget (Perola & Charifson 2004; Gu et al. 2021):
    // larger flexible drugs naturally accumulate ~0.35 kcal/mol thermal/pocket strain per rotatable bond.
    let trusted_lim = 2.5 + 0.35 * (n_rot as f64);
    let caution_lim = 5.5 + 0.55 * (n_rot as f64);
    if total_strain < trusted_lim && strained_torsions == 0 && clash_strain < 0.8 && geom_strain < 1.2 {
        (
            "trusted",
            format!("Low internal conformational strain ({total_strain:.2} kcal/mol across {n_rot} rotatable bond(s)). Geometry and torsions are physically well-relaxed."),
        )
    } else if total_strain < caution_lim && strained_torsions <= 2 && clash_strain < 2.5 {
        (
            "caution",
            format!("Moderate conformational strain ({total_strain:.2} kcal/mol, {strained_torsions} strained torsion(s)). Verify dihedral fit before trusting score ranking."),
        )
    } else {
        (
            "high_strain",
            format!("High conformational strain ({total_strain:.2} kcal/mol, {strained_torsions} strained torsion(s)). Pose pays substantial internal energy penalty — inspect red bonds in 3D."),
        )
    }
}

/// Evaluates conformational strain (torsion + bond/angle + intramolecular steric clash) for a ligand atom slice.
fn evaluate_single_pose_strain(
    lig_atoms: &[ParsedAtom],
    centroid: [f64; 3],
) -> (f64, f64, f64, f64, usize, Vec<TorsionDiagnostic>) {
    let g = build_mol_graph(lig_atoms);
    let n = g.elems.len();
    if n < 3 {
        return (0.0, 0.0, 0.0, 0.0, 0, Vec::new());
    }

    // 1. Torsion strain across all non-ring single rotatable bonds
    let mut torsions = Vec::new();
    let mut torsion_strain = 0.0_f64;
    let mut strained_count = 0usize;

    for j in 0..n {
        for &(k, order) in &g.adj[j] {
            if k <= j || order > 1 {
                continue;
            }
            if g.adj[j].len() < 2 || g.adj[k].len() < 2 {
                continue;
            }
            if is_terminal_symmetric_cap(&g, j, k) || is_terminal_symmetric_cap(&g, k, j) {
                continue;
            }
            if bond_is_in_ring(&g, j, k) {
                continue;
            }
            // Pick canonical non-trivial heavy neighbors i != k and l != j (preferring highest degree / heavy Z)
            let i_opt = g.adj[j]
                .iter()
                .map(|&(idx, _)| idx)
                .filter(|&idx| idx != k)
                .max_by_key(|&idx| (g.adj[idx].len(), g.elems[idx].as_str() != "C"));
            let l_opt = g.adj[k]
                .iter()
                .map(|&(idx, _)| idx)
                .filter(|&idx| idx != j)
                .max_by_key(|&idx| (g.adj[idx].len(), g.elems[idx].as_str() != "C"));
            let (Some(i), Some(l)) = (i_opt, l_opt) else {
                continue;
            };
            if i == l {
                continue;
            }

            let phi = dihedral_deg(g.coords[i], g.coords[j], g.coords[k], g.coords[l]);
            let (btype, e_kcal, ideal) = evaluate_torsion_energy(&g, j, k, phi);
            torsion_strain += e_kcal;
            let severity = if e_kcal >= 1.8 {
                strained_count += 1;
                "strained"
            } else if e_kcal >= 0.65 {
                "moderate"
            } else {
                "relaxed"
            };

            let name_j = &lig_atoms[g.heavy_indices[j]].id.atom_name;
            let name_k = &lig_atoms[g.heavy_indices[k]].id.atom_name;
            torsions.push(TorsionDiagnostic {
                bond_label: format!("{name_j}-{name_k}"),
                atom_indices: [g.heavy_indices[i], g.heavy_indices[j], g.heavy_indices[k], g.heavy_indices[l]],
                atom_a_coords: [
                    (g.coords[j][0] + centroid[0]) as f32,
                    (g.coords[j][1] + centroid[1]) as f32,
                    (g.coords[j][2] + centroid[2]) as f32,
                ],
                atom_b_coords: [
                    (g.coords[k][0] + centroid[0]) as f32,
                    (g.coords[k][1] + centroid[1]) as f32,
                    (g.coords[k][2] + centroid[2]) as f32,
                ],
                dihedral_deg: (phi as f32 * 10.0).round() / 10.0,
                nearest_ideal_deg: ideal as f32,
                strain_kcal_mol: (e_kcal as f32 * 100.0).round() / 100.0,
                barrier_type: btype.to_string(),
                severity: severity.to_string(),
            });
        }
    }
    torsions.sort_by(|a, b| b.strain_kcal_mol.total_cmp(&a.strain_kcal_mol));

    // 2. Bond-length & valence-angle distortion strain (grace threshold prevents crystal-noise false alarms)
    let mut geom_strain = 0.0_f64;
    for j in 0..n {
        for &(k, order) in &g.adj[j] {
            if k <= j {
                continue;
            }
            let d = norm3(sub3(g.coords[j], g.coords[k]));
            let ideal = ideal_bond_length(&g.elems[j], &g.elems[k], order, g.is_aromatic[j] && g.is_aromatic[k]);
            let excess = ((d - ideal).abs() - 0.11).max(0.0);
            if excess > 0.0 {
                geom_strain += (excess * excess * 85.0).min(2.5);
            }
        }
        // Valence angles around non-ring atoms (ring angles naturally deviate in 3/4/5-membered rings)
        if !g.in_ring[j] && g.adj[j].len() >= 2 {
            let ideal_ang = match effective_strain_hybrid(&g, j) {
                1 => 180.0,
                2 => 120.0,
                _ => 109.5,
            };
            for a_idx in 0..g.adj[j].len() {
                for b_idx in (a_idx + 1)..g.adj[j].len() {
                    let ang = bond_angle_deg(g.coords[g.adj[j][a_idx].0], g.coords[j], g.coords[g.adj[j][b_idx].0]);
                    let excess_deg = ((ang - ideal_ang).abs() - 12.0).max(0.0);
                    if excess_deg > 0.0 {
                        let rad_ex = excess_deg / RAD_TO_DEG;
                        geom_strain += (rad_ex * rad_ex * 28.0).min(1.8);
                    }
                }
            }
        }
    }

    // 3. Intramolecular non-bonded steric clash (d_top >= 4, plus severe 1-4 clashes)
    let top_d = compute_topological_distances(&g);
    let mut clash_strain = 0.0_f64;
    for i in 0..n {
        let ri = f64::from(vdw_radius(&g.elems[i]));
        for j in (i + 1)..n {
            let td = top_d[i][j];
            if td < 3 {
                continue;
            }
            let rj = f64::from(vdw_radius(&g.elems[j]));
            let d = norm3(sub3(g.coords[i], g.coords[j]));
            let scale = if td == 3 { 0.68 } else { 0.78 };
            let min_ok = (ri + rj) * scale;
            if d < min_ok {
                let ov = min_ok - d;
                clash_strain += (ov * ov * 14.0).min(4.5);
            }
        }
    }

    let total = torsion_strain + geom_strain + clash_strain;
    (total, torsion_strain, geom_strain, clash_strain, strained_count, torsions)
}

/// Evaluates pure-Rust conformational pose strain for the active ligand and optional candidate poses.
pub fn analyze_pose_strain(
    core: &StudioCore,
    req: &PoseStrainRequest,
) -> Result<PoseStrainReport, CoreError> {
    let t0 = Instant::now();
    let complex = core.load_complex(&req.complex_id)?;
    let lig_atoms = resolve_active_ligand_with_mode(
        core,
        &complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
    )?;
    if lig_atoms.is_empty() {
        return Err(CoreError::NoLigandAtoms(req.complex_id.clone()));
    }

    let ligand_name = req
        .ligand_id
        .clone()
        .unwrap_or_else(|| complex.summary.ligand_res.clone());
    let (total, tors_e, geom_e, clash_e, strained_cnt, torsions) =
        evaluate_single_pose_strain(&lig_atoms, complex.centroid);
    let (badge, summary) =
        classify_trust_badge(total, geom_e, clash_e, strained_cnt, torsions.len());

    let mut pose_summaries = Vec::new();
    pose_summaries.push(PoseStrainSummary {
        pose_rank: 0,
        label: "Active Pose".to_string(),
        total_strain_kcal_mol: (total as f32 * 100.0).round() / 100.0,
        torsion_strain_kcal_mol: (tors_e as f32 * 100.0).round() / 100.0,
        bond_angle_strain_kcal_mol: (geom_e as f32 * 100.0).round() / 100.0,
        intramolecular_clash_kcal_mol: (clash_e as f32 * 100.0).round() / 100.0,
        strained_torsion_count: strained_cnt,
        trust_badge: badge.to_string(),
    });

    for cand in req.candidate_poses.iter().take(16) {
        if cand.centered_coords.len() < lig_atoms.len() * 3 {
            continue;
        }
        let mut cloned = lig_atoms.clone();
        for (i, atom) in cloned.iter_mut().enumerate() {
            atom.x = cand.centered_coords[i * 3];
            atom.y = cand.centered_coords[i * 3 + 1];
            atom.z = cand.centered_coords[i * 3 + 2];
        }
        let (ct, cte, cge, cce, csc, ctors) = evaluate_single_pose_strain(&cloned, complex.centroid);
        let (cb, _) = classify_trust_badge(ct, cge, cce, csc, ctors.len());
        pose_summaries.push(PoseStrainSummary {
            pose_rank: cand.pose_rank,
            label: cand.label.clone(),
            total_strain_kcal_mol: (ct as f32 * 100.0).round() / 100.0,
            torsion_strain_kcal_mol: (cte as f32 * 100.0).round() / 100.0,
            bond_angle_strain_kcal_mol: (cge as f32 * 100.0).round() / 100.0,
            intramolecular_clash_kcal_mol: (cce as f32 * 100.0).round() / 100.0,
            strained_torsion_count: csc,
            trust_badge: cb.to_string(),
        });
    }

    Ok(PoseStrainReport {
        complex_id: complex.summary.id.clone(),
        ligand_name,
        total_strain_kcal_mol: (total as f32 * 100.0).round() / 100.0,
        torsion_strain_kcal_mol: (tors_e as f32 * 100.0).round() / 100.0,
        bond_angle_strain_kcal_mol: (geom_e as f32 * 100.0).round() / 100.0,
        intramolecular_clash_kcal_mol: (clash_e as f32 * 100.0).round() / 100.0,
        rotatable_bonds_checked: torsions.len(),
        strained_torsion_count: strained_cnt,
        trust_badge: badge.to_string(),
        summary,
        torsions,
        pose_summaries,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

// ============================================================================
// Part B: Assay-pH Protonation & Tautomer Sensitivity Engine
// ============================================================================

#[derive(Debug, Clone)]
struct DetectedIonizable {
    owner: String,
    site_label: String,
    group_type: String,
    pka: f64,
    is_base: bool,      // true = +1 when protonated, 0 when deprotonated; false = 0 when protonated, -1 when deprotonated
    is_tautomer: bool,  // neutral tautomer pair (e.g. imidazole / lactam / His HID vs HIE)
    ligand_atom_idx: Option<usize>,
    pocket_res_key: Option<(String, i32)>,
    coords: [f64; 3], // crystal Å
}

fn henderson_hasselbalch_fprot(ph: f64, pka: f64) -> f64 {
    1.0 / (1.0 + 10.0_f64.powf(ph - pka))
}

/// Checks whether aromatic atom `u` belongs to a 5-membered aromatic ring containing at least one other aromatic `N`.
fn is_in_5_membered_imidazole_ring(g: &MolGraph, start: usize) -> bool {
    if !g.is_aromatic[start] || g.elems[start] != "N" {
        return false;
    }
    // DFS for simple 5-cycles through `start` made purely of aromatic atoms
    let mut stack: Vec<(usize, Vec<usize>)> = vec![(start, vec![start])];
    while let Some((cur, path)) = stack.pop() {
        let len = path.len();
        for &(nbr, _) in &g.adj[cur] {
            if nbr == start && len == 5 {
                // Must be a 5-membered aromatic ring with 2 aromatic N's separated by 1 C (imidazole/benzimidazole/triazole)
                // and must have an ionizable/tautomeric N-H site (at least one aromatic N with implicit_h >= 1 or 2-atom N-C-N in a 5-ring).
                let arom_ns: Vec<usize> = path
                    .iter()
                    .copied()
                    .filter(|&a| g.elems[a] == "N" && g.is_aromatic[a])
                    .collect();
                let has_nh_tautomer = arom_ns.iter().any(|&a| g.implicit_h[a] >= 1);
                if arom_ns.len() == 2 && has_nh_tautomer {
                    return true;
                }
            } else if len < 5 && g.is_aromatic[nbr] && !path.contains(&nbr) {
                let mut next = path.clone();
                next.push(nbr);
                stack.push((nbr, next));
            }
        }
    }
    false
}

fn detect_ligand_ionizable_sites(
    lig_atoms: &[ParsedAtom],
    g: &MolGraph,
    centroid: [f64; 3],
) -> Vec<DetectedIonizable> {
    let mut sites = Vec::new();
    let n = g.elems.len();

    for i in 0..n {
        let e = g.elems[i].as_str();
        let name = &lig_atoms[g.heavy_indices[i]].id.atom_name;
        let crystal = [
            g.coords[i][0] + centroid[0],
            g.coords[i][1] + centroid[1],
            g.coords[i][2] + centroid[2],
        ];

        // 1. Carboxylic acid: C bonded to two terminal oxygens
        if e == "C" {
            let term_ox: Vec<usize> = g.adj[i]
                .iter()
                .filter(|&&(nbr, _)| g.elems[nbr] == "O" && g.adj[nbr].len() == 1)
                .map(|&(nbr, _)| nbr)
                .collect();
            if term_ox.len() >= 2 {
                sites.push(DetectedIonizable {
                    owner: "ligand".to_string(),
                    site_label: format!("Ligand {name} (Carboxylate)"),
                    group_type: "carboxylic_acid".to_string(),
                    pka: 4.2,
                    is_base: false,
                    is_tautomer: false,
                    ligand_atom_idx: Some(g.heavy_indices[i]),
                    pocket_res_key: None,
                    coords: crystal,
                });
                continue;
            }
            // Amidine / Guanidine: sp2 non-carbonyl C bonded to >=2 non-amide nitrogens (strictly excludes ureas/thioureas!)
            let has_term_o_or_s = g.adj[i]
                .iter()
                .any(|&(nbr, _)| matches!(g.elems[nbr].as_str(), "O" | "S") && g.adj[nbr].len() == 1);
            let n_nbrs: Vec<(usize, u8)> = g.adj[i]
                .iter()
                .copied()
                .filter(|&(nbr, _)| g.elems[nbr] == "N" && !g.is_aromatic[nbr])
                .collect();
            let has_c_dbl_n = n_nbrs.iter().any(|&(_, ord)| ord >= 2);
            if !g.is_aromatic[i]
                && !has_term_o_or_s
                && !is_carbonyl_carbon(g, i)
                && n_nbrs.len() >= 2
                && (has_c_dbl_n || n_nbrs.len() >= 3)
            {
                sites.push(DetectedIonizable {
                    owner: "ligand".to_string(),
                    site_label: format!("Ligand {name} (Amidine/Guanidine)"),
                    group_type: "amidine_guanidine".to_string(),
                    pka: 11.4,
                    is_base: true,
                    is_tautomer: false,
                    ligand_atom_idx: Some(g.heavy_indices[i]),
                    pocket_res_key: None,
                    coords: crystal,
                });
                continue;
            }
        }

        // 2. Nitrogen sites: aliphatic amine, primary/secondary sulfonamide, pyridine, 5-ring imidazole, NH-lactam
        if e == "N" {
            let bonded_carbonyl = g.adj[i].iter().any(|&(nbr, _)| is_carbonyl_carbon(g, nbr));
            let bonded_sulfonyl = g.adj[i].iter().any(|&(nbr, _)| is_sulfonyl_sulfur(g, nbr));
            let has_multiple_bond = g.adj[i].iter().any(|&(_, ord)| ord >= 2);

            if bonded_sulfonyl {
                // Only primary (-SO2NH2, deg=1) and secondary (-SO2NHR, deg=2) sulfonamides have an ionizable N-H proton!
                if g.adj[i].len() <= 2 {
                    let pka = if g.adj[i].len() == 1 { 9.0 } else { 8.2 };
                    sites.push(DetectedIonizable {
                        owner: "ligand".to_string(),
                        site_label: format!("Ligand {name} (Sulfonamide)"),
                        group_type: "sulfonamide".to_string(),
                        pka,
                        is_base: false,
                        is_tautomer: false,
                        ligand_atom_idx: Some(g.heavy_indices[i]),
                        pocket_res_key: None,
                        coords: crystal,
                    });
                }
            } else if bonded_carbonyl && g.in_ring[i] {
                // Lactam/lactim tautomerism requires an NH proton (deg == 2); tertiary cyclic amides (deg == 3) cannot tautomerize.
                if g.adj[i].len() == 2 {
                    sites.push(DetectedIonizable {
                        owner: "ligand".to_string(),
                        site_label: format!("Ligand {name} (Lactam/Lactim Tautomer)"),
                        group_type: "lactam_tautomer".to_string(),
                        pka: 7.4,
                        is_base: false,
                        is_tautomer: true,
                        ligand_atom_idx: Some(g.heavy_indices[i]),
                        pocket_res_key: None,
                        coords: crystal,
                    });
                }
            } else if !bonded_carbonyl
                && !g.is_aromatic[i]
                && !has_multiple_bond
                && g.formal_charge[i] <= 0
            {
                // Must be sp3 single-bonded N (strictly excludes nitriles -C#N, imines C=N, and nitro groups)
                let on_arom = g.adj[i].iter().any(|&(nbr, _)| g.is_aromatic[nbr]);
                let is_imine_like = g.adj[i].len() == 2
                    && g.adj[i].iter().any(|&(nbr, _)| {
                        !g.is_aromatic[nbr]
                            && g.elems[nbr] == "C"
                            && g.hybrid[nbr] == 2
                            && g.adj[nbr].len() == 3
                            && norm3(sub3(g.coords[i], g.coords[nbr])) <= 1.38
                    });
                if on_arom || is_imine_like {
                    sites.push(DetectedIonizable {
                        owner: "ligand".to_string(),
                        site_label: format!(
                            "Ligand {name} ({})",
                            if is_imine_like { "Imine N" } else { "Aniline/Arylamine" }
                        ),
                        group_type: if is_imine_like {
                            "pyridine".to_string()
                        } else {
                            "aniline".to_string()
                        },
                        pka: 4.6,
                        is_base: true,
                        is_tautomer: false,
                        ligand_atom_idx: Some(g.heavy_indices[i]),
                        pocket_res_key: None,
                        coords: crystal,
                    });
                } else {
                    // Piperazine / cyclic tertiary amines typically have pKa ~8.1-8.8 (high pH sensitivity!)
                    let pka = if g.in_ring[i] && g.adj[i].len() >= 3 {
                        8.2
                    } else if g.in_ring[i] {
                        8.8
                    } else {
                        9.6
                    };
                    sites.push(DetectedIonizable {
                        owner: "ligand".to_string(),
                        site_label: format!("Ligand {name} (Aliphatic Amine)"),
                        group_type: "aliphatic_amine".to_string(),
                        pka,
                        is_base: true,
                        is_tautomer: false,
                        ligand_atom_idx: Some(g.heavy_indices[i]),
                        pocket_res_key: None,
                        coords: crystal,
                    });
                }
            } else if g.is_aromatic[i] && g.adj[i].len() == 2 && g.implicit_h[i] == 0 {
                // Only true 5-membered imidazole/benzimidazole rings have pKa ~6.7 & NH tautomerism;
                // 6-membered pyrimidine/quinazoline rings are very weak bases (pKa ~1.5-3.5, neutral at pH 7.4).
                if is_in_5_membered_imidazole_ring(g, i) {
                    sites.push(DetectedIonizable {
                        owner: "ligand".to_string(),
                        site_label: format!("Ligand {name} (Imidazole N)"),
                        group_type: "imidazole".to_string(),
                        pka: 6.7,
                        is_base: true,
                        is_tautomer: true,
                        ligand_atom_idx: Some(g.heavy_indices[i]),
                        pocket_res_key: None,
                        coords: crystal,
                    });
                } else {
                    let shares_c_with_arom_n = g.adj[i].iter().any(|&(c, _)| {
                        g.elems[c] == "C"
                            && g.is_aromatic[c]
                            && g.adj[c]
                                .iter()
                                .any(|&(n2, _)| n2 != i && g.elems[n2] == "N" && g.is_aromatic[n2])
                    });
                    if shares_c_with_arom_n {
                        sites.push(DetectedIonizable {
                            owner: "ligand".to_string(),
                            site_label: format!("Ligand {name} (Pyrimidine/Quinazoline N)"),
                            group_type: "pyrimidine".to_string(),
                            pka: 2.5,
                            is_base: true,
                            is_tautomer: false,
                            ligand_atom_idx: Some(g.heavy_indices[i]),
                            pocket_res_key: None,
                            coords: crystal,
                        });
                    } else {
                        sites.push(DetectedIonizable {
                            owner: "ligand".to_string(),
                            site_label: format!("Ligand {name} (Pyridine N)"),
                            group_type: "pyridine".to_string(),
                            pka: 5.3,
                            is_base: true,
                            is_tautomer: false,
                            ligand_atom_idx: Some(g.heavy_indices[i]),
                            pocket_res_key: None,
                            coords: crystal,
                        });
                    }
                }
            }
        }

        // 3. Phenol OH: terminal SINGLE-bonded O on aromatic C (strictly excludes pyridone/pyrimidone C=O!)
        if e == "O" && g.adj[i].len() == 1 {
            let (nbr, ord) = g.adj[i][0];
            if ord == 1 && g.is_aromatic[nbr] && g.elems[nbr] == "C" {
                sites.push(DetectedIonizable {
                    owner: "ligand".to_string(),
                    site_label: format!("Ligand {name} (Phenol OH)"),
                    group_type: "phenol".to_string(),
                    pka: 9.8,
                    is_base: false,
                    is_tautomer: false,
                    ligand_atom_idx: Some(g.heavy_indices[i]),
                    pocket_res_key: None,
                    coords: crystal,
                });
            }
        }
    }

    // Diprotic diamine (e.g. piperazine N-C-C-N) electrostatic coupling:
    // the second aliphatic amine within graph distance <= 3 drops by ~3.8 pKa units (pKa2 ~ 4.4).
    let top_d = compute_topological_distances(g);
    let aliph_indices: Vec<usize> = sites
        .iter()
        .enumerate()
        .filter(|(_, s)| s.group_type == "aliphatic_amine")
        .map(|(si, _)| si)
        .collect();
    if aliph_indices.len() >= 2 {
        let mut lowered = vec![false; sites.len()];
        for a in 0..aliph_indices.len() {
            for b in (a + 1)..aliph_indices.len() {
                let sa = aliph_indices[a];
                let sb = aliph_indices[b];
                if lowered[sa] || lowered[sb] {
                    continue;
                }
                if let (Some(la), Some(lb)) = (sites[sa].ligand_atom_idx, sites[sb].ligand_atom_idx) {
                    let ga = g.heavy_indices.iter().position(|&h| h == la);
                    let gb = g.heavy_indices.iter().position(|&h| h == lb);
                    if let (Some(ia), Some(ib)) = (ga, gb) {
                        if top_d[ia][ib] <= 3 {
                            // Keep outer / more basic amine protonated; lower the second diamine N to pKa2
                            let second = if sites[sb].pka <= sites[sa].pka { sb } else { sa };
                            sites[second].pka = (sites[second].pka - 3.8).max(4.0);
                            sites[second].site_label = format!("{} [pKa2]", sites[second].site_label);
                            lowered[second] = true;
                        }
                    }
                }
            }
        }
    }

    sites
}

fn detect_pocket_ionizable_sites(
    complex: &ParsedComplex,
    lig_atoms: &[ParsedAtom],
) -> Vec<DetectedIonizable> {
    let mut seen: BTreeSet<(String, i32)> = BTreeSet::new();
    let mut sites = Vec::new();
    let cut2 = 5.2_f64 * 5.2_f64;

    for pa in &complex.protein_atoms {
        let res = pa.id.res_name.trim().to_ascii_uppercase();
        let name = pa.id.atom_name.trim().to_ascii_uppercase();
        let is_target_atom = matches!(
            (res.as_str(), name.as_str()),
            ("HIS" | "HID" | "HIE" | "HIP", "ND1" | "NE2")
                | ("CYS", "SG")
                | ("ASP", "CG")
                | ("GLU", "CD")
        );
        if !is_target_atom {
            continue;
        }
        let near = lig_atoms.iter().any(|la| {
            let dx = f64::from(pa.x - la.x);
            let dy = f64::from(pa.y - la.y);
            let dz = f64::from(pa.z - la.z);
            dx * dx + dy * dy + dz * dz <= cut2
        });
        if !near {
            continue;
        }
        let key = (pa.id.chain.clone(), pa.id.res_seq);
        if !seen.insert(key.clone()) {
            continue;
        }
        let crystal = [
            f64::from(pa.x) + complex.centroid[0],
            f64::from(pa.y) + complex.centroid[1],
            f64::from(pa.z) + complex.centroid[2],
        ];
        match res.as_str() {
            "HIS" | "HID" | "HIE" | "HIP" => {
                sites.push(DetectedIonizable {
                    owner: "pocket".to_string(),
                    site_label: format!("Pocket {}:{}{} (HID/HIE/HIP)", pa.id.chain, res, pa.id.res_seq),
                    group_type: "pocket_his".to_string(),
                    pka: 6.5,
                    is_base: true,
                    is_tautomer: true,
                    ligand_atom_idx: None,
                    pocket_res_key: Some(key),
                    coords: crystal,
                });
            }
            "CYS" => {
                sites.push(DetectedIonizable {
                    owner: "pocket".to_string(),
                    site_label: format!("Pocket {}:CYS{} (Thiol/Thiolate)", pa.id.chain, pa.id.res_seq),
                    group_type: "pocket_cys".to_string(),
                    pka: 8.3,
                    is_base: false,
                    is_tautomer: false,
                    ligand_atom_idx: None,
                    pocket_res_key: Some(key),
                    coords: crystal,
                });
            }
            _ => {
                sites.push(DetectedIonizable {
                    owner: "pocket".to_string(),
                    site_label: format!("Pocket {}:{}{} (Carboxylate)", pa.id.chain, res, pa.id.res_seq),
                    group_type: "pocket_asp_glu".to_string(),
                    pka: 4.3,
                    is_base: false,
                    is_tautomer: false,
                    ligand_atom_idx: None,
                    pocket_res_key: Some(key),
                    coords: crystal,
                });
            }
        }
    }

    sites
}

/// Evaluates electrostatic salt-bridge + H-bond polarity energy shift for a specific microstate assignment.
fn evaluate_microstate_pocket_delta(
    complex: &ParsedComplex,
    lig_atoms: &[ParsedAtom],
    metal_atoms: &[crate::formats::AuxHetAtom],
    site_states: &[(usize, i32, bool)], // (index into detected, formal_charge, toggled_tautomer)
    detected: &[DetectedIonizable],
) -> (f64, usize, usize, Vec<String>) {
    let mut delta_e = 0.0_f64;
    let mut salt_bridges = 0usize;
    let mut hbond_delta = 0isize;
    let mut flipped = Vec::new();

    for &(sidx, charge, toggled_taut) in site_states {
        let site = &detected[sidx];
        if let Some(lig_i) = site.ligand_atom_idx {
            let la = &lig_atoms[lig_i];
            let lpos = [
                f64::from(la.x) + complex.centroid[0],
                f64::from(la.y) + complex.centroid[1],
                f64::from(la.z) + complex.centroid[2],
            ];
            for pa in &complex.protein_atoms {
                let res = pa.id.res_name.trim().to_ascii_uppercase();
                let aname = pa.id.atom_name.trim().to_ascii_uppercase();
                let ppos = [
                    f64::from(pa.x) + complex.centroid[0],
                    f64::from(pa.y) + complex.centroid[1],
                    f64::from(pa.z) + complex.centroid[2],
                ];
                let d = norm3(sub3(lpos, ppos));
                if d > 5.0 {
                    continue;
                }
                let prot_charge = match (res.as_str(), aname.as_str()) {
                    ("ASP", "OD1" | "OD2") | ("GLU", "OE1" | "OE2") => -1,
                    ("LYS", "NZ") | ("ARG", "NH1" | "NH2" | "NE") => 1,
                    _ => 0,
                };
                if charge != 0 && prot_charge != 0 && d <= 4.5 {
                    let decay = (1.0 - ((d - 2.8).max(0.0) / 2.2)).clamp(0.15, 1.0);
                    if charge * prot_charge < 0 {
                        // Favorable ionic salt bridge!
                        salt_bridges += 1;
                        delta_e -= 1.45 * decay;
                        let tag = format!("+ Salt bridge: {} ↔ {}:{}{} ({d:.1} Å)", la.id.atom_name, pa.id.chain, res, pa.id.res_seq);
                        if !flipped.contains(&tag) && flipped.len() < 4 {
                            flipped.push(tag);
                        }
                    } else {
                        // Like-charge electrostatic repulsion!
                        delta_e += 1.35 * decay;
                        let tag = format!("! Repulsion: {} ↔ {}:{}{} ({d:.1} Å)", la.id.atom_name, pa.id.chain, res, pa.id.res_seq);
                        if !flipped.contains(&tag) && flipped.len() < 4 {
                            flipped.push(tag);
                        }
                    }
                } else if d <= 3.45 && matches!(pa.elem.trim().to_ascii_uppercase().as_str(), "N" | "O") {
                    // Donor/acceptor flip on backbone carbonyl O or amide N
                    if toggled_taut || (site.is_base && charge == 0) {
                        if aname == "O" {
                            // Lost H-bond donor to backbone carbonyl oxygen
                            delta_e += 0.65;
                            hbond_delta -= 1;
                            let tag = format!("- H-bond donor lost to {}:{}{}:O ({d:.1} Å)", pa.id.chain, res, pa.id.res_seq);
                            if !flipped.contains(&tag) && flipped.len() < 4 {
                                flipped.push(tag);
                            }
                        } else if aname == "N" {
                            // Gained H-bond acceptor to backbone amide NH
                            delta_e -= 0.55;
                            hbond_delta += 1;
                            let tag = format!("+ H-bond acceptor to {}:{}{}:N ({d:.1} Å)", pa.id.chain, res, pa.id.res_seq);
                            if !flipped.contains(&tag) && flipped.len() < 4 {
                                flipped.push(tag);
                            }
                        }
                    }
                }
            }
            // Metal coordination bonus for deprotonated sulfonamide/carboxylate/thiolate
            if charge < 0 {
                for m in metal_atoms {
                    let mpos = [
                        m.x + complex.centroid[0],
                        m.y + complex.centroid[1],
                        m.z + complex.centroid[2],
                    ];
                    let d = norm3(sub3(lpos, mpos));
                    if d <= 2.9 {
                        delta_e -= 2.2;
                        salt_bridges += 1;
                        let tag = format!("+ Metal coordination: {} ↔ {}:{}{} ({d:.1} Å)", la.id.atom_name, m.chain, m.res_name, m.res_seq);
                        if !flipped.contains(&tag) && flipped.len() < 4 {
                            flipped.push(tag);
                        }
                    }
                }
            }
        } else if let Some((ref chain, res_seq)) = site.pocket_res_key {
            // Pocket His HID/HIE/HIP flip impact on nearby polar ligand atoms
            if site.group_type == "pocket_his" {
                for la in lig_atoms {
                    let le = la.elem.trim().to_ascii_uppercase();
                    if !matches!(le.as_str(), "N" | "O") {
                        continue;
                    }
                    let lpos = [
                        f64::from(la.x) + complex.centroid[0],
                        f64::from(la.y) + complex.centroid[1],
                        f64::from(la.z) + complex.centroid[2],
                    ];
                    let d = norm3(sub3(lpos, site.coords));
                    if d <= 3.8 {
                        if charge > 0 {
                            delta_e -= 0.75;
                            hbond_delta += 1;
                            let tag = format!("+ {chain}:HIS{res_seq} (HIP +1) polar contact with {} ({d:.1} Å)", la.id.atom_name);
                            if !flipped.contains(&tag) && flipped.len() < 4 {
                                flipped.push(tag);
                            }
                        } else if toggled_taut {
                            delta_e += 0.55;
                            hbond_delta -= 1;
                            let tag = format!("⇄ {chain}:HIS{res_seq} HID↔HIE tautomer flips contact with {} ({d:.1} Å)", la.id.atom_name);
                            if !flipped.contains(&tag) && flipped.len() < 4 {
                                flipped.push(tag);
                            }
                        }
                    }
                }
            }
        }
    }

    let hb_adj = hbond_delta.max(0) as usize;
    (delta_e, hb_adj, salt_bridges, flipped)
}

/// Runs assay-pH protonation & tautomer sensitivity analysis on the active ligand and pocket residues.
pub fn analyze_protonation_sensitivity(
    core: &StudioCore,
    req: &ProtonationSensitivityRequest,
) -> Result<ProtonationSensitivityReport, CoreError> {
    let t0 = Instant::now();
    let bundle = core.load_receptor_bundle(&req.complex_id)?;
    let complex = &bundle.complex;
    let lig_atoms = resolve_active_ligand_with_mode(
        core,
        complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
    )?;
    if lig_atoms.is_empty() {
        return Err(CoreError::NoLigandAtoms(req.complex_id.clone()));
    }

    let assay_ph = f64::from(req.assay_ph.clamp(2.0, 12.0));
    let g = build_mol_graph(&lig_atoms);

    let mut detected = detect_ligand_ionizable_sites(&lig_atoms, &g, complex.centroid);
    if req.include_pocket_his {
        detected.extend(detect_pocket_ionizable_sites(complex, &lig_atoms));
    }
    // Sort detected sites so the most chemically sensitive / ambiguous sites near assay_ph are evaluated first!
    detected.sort_by(|a, b| {
        let da = (a.pka - assay_ph).abs() - if a.group_type == "aliphatic_amine" || a.group_type == "pocket_his" { 1.2 } else { 0.0 };
        let db = (b.pka - assay_ph).abs() - if b.group_type == "aliphatic_amine" || b.group_type == "pocket_his" { 1.2 } else { 0.0 };
        da.total_cmp(&db)
    });

    // Convert auxiliary metal atoms into centered ParsedAtom slice for Vina scoring & H-bond baseline
    let parsed_metals: Vec<ParsedAtom> = bundle
        .aux
        .metal_atoms
        .iter()
        .map(|m| ParsedAtom {
            id: crate::CanonicalAtomId {
                model: m.model,
                chain: m.chain.clone(),
                res_seq: m.res_seq,
                ins_code: m.ins_code,
                res_name: m.res_name.clone(),
                atom_name: m.atom_name.clone(),
                alt_loc: ' ',
            },
            serial: m.serial,
            x: m.x as f32,
            y: m.y as f32,
            z: m.z as f32,
            elem: m.elem.clone(),
            is_hetatm: true,
            b_factor: None,
        })
        .collect();

    // Baseline Vina score & H-bond count on current complex
    let base_vina = score_vina_empirical(
        &complex.protein_atoms,
        &parsed_metals,
        &lig_atoms,
        crate::mutation::estimate_ligand_rotatable_bonds(&lig_atoms),
    );
    let base_score = f64::from(base_vina.total_kcal_mol);
    let mut temp_complex = complex.clone();
    temp_complex.ligand_atoms = lig_atoms.clone();
    let base_hbonds = crate::analyze_interactions_on_parsed(&temp_complex, &parsed_metals, None)
        .iter()
        .filter(|r| matches!(r.kind, kite_proto::InteractionKind::HydrogenBond))
        .count();

    // Summarize every detected ionizable site via Henderson-Hasselbalch at assay_ph
    let mut ionizable_sites = Vec::with_capacity(detected.len());
    let mut dominant_charge = 0i32;
    let mut ambiguous_count = 0usize;
    let mut dominant_states: Vec<(usize, i32, bool)> = Vec::with_capacity(detected.len());

    for (idx, d) in detected.iter().enumerate() {
        let f_prot = henderson_hasselbalch_fprot(assay_ph, d.pka);
        let is_ambiguous = d.is_tautomer || (d.pka - assay_ph).abs() <= 1.6;
        if is_ambiguous {
            ambiguous_count += 1;
        }
        let dom_charge = if d.is_tautomer && !d.is_base {
            0
        } else if d.is_base {
            if f_prot >= 0.5 { 1 } else { 0 }
        } else if f_prot >= 0.5 {
            0
        } else {
            -1
        };
        if d.owner == "ligand" {
            dominant_charge += dom_charge;
        }
        dominant_states.push((idx, dom_charge, false));

        let dom_state_str = if d.group_type == "pocket_his" {
            if f_prot >= 0.5 { "protonated HIP (+1)" } else { "neutral HIE/HID (0)" }
        } else if d.is_tautomer && !d.is_base {
            "tautomer A/B (0)"
        } else if dom_charge > 0 {
            "protonated (+1)"
        } else if dom_charge < 0 {
            "deprotonated (-1)"
        } else {
            "neutral (0)"
        };

        ionizable_sites.push(IonizableGroupSite {
            owner: d.owner.clone(),
            site_label: d.site_label.clone(),
            group_type: d.group_type.clone(),
            estimated_pka: (d.pka as f32 * 10.0).round() / 10.0,
            fraction_protonated: (f_prot as f32 * 1000.0).round() / 1000.0,
            dominant_state: dom_state_str.to_string(),
            is_ambiguous_at_ph: is_ambiguous,
            coords: [d.coords[0] as f32, d.coords[1] as f32, d.coords[2] as f32],
        });
    }

    // Build scenario list: Scenario 0 = Dominant pH state, plus single-site protonation/tautomer flips
    // for every detected site (prioritizing ambiguous / high-population sites).
    let (dom_delta, dom_hb_add, dom_sb, dom_contacts) = evaluate_microstate_pocket_delta(
        complex,
        &lig_atoms,
        &bundle.aux.metal_atoms,
        &dominant_states,
        &detected,
    );
    let dom_score = base_score + dom_delta;

    struct RawScenario {
        sid: String,
        label: String,
        net_q: i32,
        w: f64,
        score: f64,
        hb: usize,
        sb: usize,
        contacts: Vec<String>,
    }
    let mut raw_scenarios: Vec<RawScenario> = Vec::new();
    raw_scenarios.push(RawScenario {
        sid: "S0_dominant".to_string(),
        label: format!("Dominant pH {assay_ph:.1} state (q={dominant_charge:+})"),
        net_q: dominant_charge,
        w: 1.0,
        score: dom_score,
        hb: base_hbonds + dom_hb_add,
        sb: dom_sb,
        contacts: dom_contacts,
    });

    for (idx, d) in detected.iter().enumerate() {
        let f_prot = henderson_hasselbalch_fprot(assay_ph, d.pka);
        // 1. Protonation flip scenario
        if !(d.is_tautomer && !d.is_base) {
            let mut alt_states = dominant_states.clone();
            let cur_q = alt_states[idx].1;
            let alt_q = if d.is_base {
                if cur_q == 1 { 0 } else { 1 }
            } else if cur_q == -1 {
                0
            } else {
                -1
            };
            let alt_pop = if (d.is_base && alt_q == 1) || (!d.is_base && alt_q == 0) {
                f_prot
            } else {
                1.0 - f_prot
            };
            let dom_pop = (1.0 - alt_pop).max(1e-4);
            let rel_weight = (alt_pop / dom_pop).clamp(0.005, 1.0);
            alt_states[idx].1 = alt_q;
            let net_q = if d.owner == "ligand" {
                dominant_charge + (alt_q - cur_q)
            } else {
                dominant_charge
            };
            let (de, hb_add, sb, contacts) = evaluate_microstate_pocket_delta(
                complex,
                &lig_atoms,
                &bundle.aux.metal_atoms,
                &alt_states,
                &detected,
            );
            let sc = base_score + de;
            raw_scenarios.push(RawScenario {
                sid: format!("S{}_prot", idx + 1),
                label: format!("Flip {} → q={alt_q:+}", d.site_label),
                net_q,
                w: rel_weight,
                score: sc,
                hb: base_hbonds + hb_add,
                sb,
                contacts,
            });
        }

        // 2. Neutral tautomer flip scenario (Imidazole / Lactam / Pocket His HID<->HIE)
        if d.is_tautomer {
            let mut taut_states = dominant_states.clone();
            taut_states[idx].2 = true;
            let (de, hb_add, sb, contacts) = evaluate_microstate_pocket_delta(
                complex,
                &lig_atoms,
                &bundle.aux.metal_atoms,
                &taut_states,
                &detected,
            );
            let sc = base_score + de;
            raw_scenarios.push(RawScenario {
                sid: format!("S{}_taut", idx + 1),
                label: format!("Tautomer swap: {}", d.site_label),
                net_q: dominant_charge,
                w: 0.55,
                score: sc,
                hb: base_hbonds + hb_add,
                sb,
                contacts,
            });
        }
    }

    // Normalize relative Boltzmann weights across top 8 scenarios
    raw_scenarios.truncate(8);
    let weight_sum: f64 = raw_scenarios.iter().map(|s| s.w).sum::<f64>().max(1e-6);

    let mut max_swing = 0.0_f64;
    let mut scenarios = Vec::with_capacity(raw_scenarios.len());
    for (si, item) in raw_scenarios.into_iter().enumerate() {
        let RawScenario {
            sid,
            label,
            net_q,
            w,
            score,
            hb,
            sb,
            contacts,
        } = item;
        let pct = (w / weight_sum) * 100.0;
        let dscore = score - dom_score;
        if pct >= 4.0 && dscore.abs() > max_swing {
            max_swing = dscore.abs();
        }
        let verdict = if si == 0 {
            "dominant"
        } else if pct >= 4.0 && dscore.abs() >= 0.85 {
            "rank_flip_risk"
        } else if pct >= 8.0 {
            "competitive"
        } else {
            "minor"
        };
        scenarios.push(MicrostateScenarioRow {
            scenario_id: sid,
            label,
            net_ligand_charge: net_q,
            boltzmann_weight_pct: (pct as f32 * 10.0).round() / 10.0,
            vina_score_kcal_mol: (score as f32 * 100.0).round() / 100.0,
            delta_score_kcal_mol: (dscore as f32 * 100.0).round() / 100.0,
            hbond_count: hb,
            salt_bridge_count: sb,
            flipped_contacts: contacts,
            verdict: verdict.to_string(),
        });
    }

    let (risk, summary) = if max_swing >= 1.2 {
        (
            "high",
            format!(
                "High pH/tautomer sensitivity at pH {assay_ph:.1}: populated microstates swing score by {max_swing:.2} kcal/mol across {ambiguous_count} ambiguous site(s). Verify protonation before finalizing lead ranking."
            ),
        )
    } else if max_swing >= 0.45 || ambiguous_count >= 2 {
        (
            "moderate",
            format!(
                "Moderate sensitivity at pH {assay_ph:.1} (max swing {max_swing:.2} kcal/mol across {ambiguous_count} ambiguous site(s)). Inspect alternative protomer/His states."
            ),
        )
    } else {
        (
            "low",
            format!(
                "Low protonation sensitivity at pH {assay_ph:.1} (dominant ligand charge {dominant_charge:+}, max swing {max_swing:.2} kcal/mol). Pose contacts are stable across plausible microstates."
            ),
        )
    };

    Ok(ProtonationSensitivityReport {
        complex_id: complex.summary.id.clone(),
        assay_ph: assay_ph as f32,
        dominant_ligand_charge: dominant_charge,
        ambiguous_site_count: ambiguous_count,
        max_score_swing_kcal_mol: (max_swing as f32 * 100.0).round() / 100.0,
        rank_flip_risk: risk.to_string(),
        summary,
        ionizable_sites,
        scenarios,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    #[test]
    fn strain_engine_separates_relaxed_vs_eclipsed_butane() {
        let mk_atom = |name: &str, serial: i32, x: f32, y: f32, z: f32| ParsedAtom {
            id: crate::CanonicalAtomId {
                model: 1,
                chain: "A".to_string(),
                res_seq: 1,
                ins_code: ' ',
                res_name: "LIG".to_string(),
                atom_name: name.to_string(),
                alt_loc: ' ',
            },
            serial,
            x,
            y,
            z,
            elem: "C".to_string(),
            is_hetatm: true,
            b_factor: None,
        };
        // Anti-staggered butane (physical C-C = 1.53 Å, ∠CCC = 111°, dihedral = 180°)
        let relaxed = vec![
            mk_atom("C1", 1, -1.31, 1.43, 0.0),
            mk_atom("C2", 2, -0.765, 0.0, 0.0),
            mk_atom("C3", 3, 0.765, 0.0, 0.0),
            mk_atom("C4", 4, 1.31, -1.43, 0.0),
        ];
        // Syn-eclipsed butane (physical C-C = 1.53 Å, ∠CCC = 111°, dihedral = 0°)
        let eclipsed = vec![
            mk_atom("C1", 1, -1.31, 1.43, 0.0),
            mk_atom("C2", 2, -0.765, 0.0, 0.0),
            mk_atom("C3", 3, 0.765, 0.0, 0.0),
            mk_atom("C4", 4, 1.31, 1.43, 0.0),
        ];

        let (e_rel, t_rel, _, _, sc_rel, _) = evaluate_single_pose_strain(&relaxed, [0.0; 3]);
        let (e_ecl, t_ecl, _, _, sc_ecl, _) = evaluate_single_pose_strain(&eclipsed, [0.0; 3]);
        assert!(t_rel < 0.2, "anti butane should have ~0 torsion strain, got {t_rel}");
        assert!(t_ecl > 2.5, "syn-eclipsed butane should have high torsion strain, got {t_ecl}");
        assert!(e_ecl > e_rel + 2.0);
        assert_eq!(sc_rel, 0);
        assert_eq!(sc_ecl, 1);
    }

    #[test]
    fn trust_shield_runs_on_2hyy_imatinib_fixture() {
        let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        assert!(fixtures.join("2HYY.pdb").exists(), "expected fixtures/2HYY.pdb");
        let core = StudioCore::new(fixtures);
        let strain = analyze_pose_strain(
            &core,
            &PoseStrainRequest {
                complex_id: "2HYY".to_string(),
                ligand_id: None,
                centered_ligand_coords: None,
                candidate_poses: Vec::new(),
                ligand_target_mode: None,
            },
        )
        .expect("pose strain on 2HYY");
        assert!(strain.rotatable_bonds_checked >= 5, "Imatinib has >=5 rotatable bonds");

        let prot = analyze_protonation_sensitivity(
            &core,
            &ProtonationSensitivityRequest {
                complex_id: "2HYY".to_string(),
                assay_ph: 7.4,
                ligand_id: None,
                centered_ligand_coords: None,
                include_pocket_his: true,
                ligand_target_mode: None,
            },
        )
        .expect("protonation sensitivity on 2HYY");
        assert!(
            !prot.ionizable_sites.is_empty(),
            "Imatinib + Abl pocket should yield ionizable piperazine/pyridine/His sites"
        );
        assert!(!prot.scenarios.is_empty());
    }
}
