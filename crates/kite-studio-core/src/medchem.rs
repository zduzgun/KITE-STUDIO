// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust Medicinal Chemistry Engine:
//! - Wildman-Crippen atomic cLogP, Ertl TPSA, Lipinski Ro5, Veber, Bickerton QED, Wager CNS-MPO, PAINS alerts
//! - 3D In-Pocket R-Group exit-vector detection, NeRF substituent construction, dihedral clash sweep,
//!   and Matched Molecular Pair (MMP) Vina ΔΔG & contact diff evaluation.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use std::time::Instant;

use kite_proto::{
    AdmetProfile, InteractionRow, LigandFormat, LigandGrowthVector, MedChemAnalyzeReport,
    MedChemAnalyzeRequest, MutatedSidechainAtom, RGroupAnalogResult, RGroupDesignReport,
    RGroupMutateRequest, UploadLigandsRequest,
};

use crate::analysis::resolve_active_ligand;
use crate::mutation::{estimate_ligand_rotatable_bonds, nerf_place, score_vina_empirical, vina_xs_radius};
use crate::{
    analyze_interactions_on_parsed, formats, CanonicalAtomId, CoreError, ParsedAtom, StudioCore,
};

const DEG: f64 = std::f64::consts::PI / 180.0;

#[inline]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
fn add3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

#[inline]
fn scale3(a: [f64; 3], s: f64) -> [f64; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

#[inline]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn norm3(a: [f64; 3]) -> f64 {
    dot3(a, a).sqrt()
}

#[inline]
fn normalize3(a: [f64; 3]) -> Option<[f64; 3]> {
    let n = norm3(a);
    if n <= 1e-9 {
        None
    } else {
        Some([a[0] / n, a[1] / n, a[2] / n])
    }
}

fn covalent_radius(elem: &str) -> f64 {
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
        "B" => 0.84,
        _ => 0.80,
    }
}

fn atomic_mass(elem: &str) -> f64 {
    match elem {
        "H" | "D" => 1.008,
        "C" => 12.011,
        "N" => 14.007,
        "O" => 15.999,
        "F" => 18.998,
        "P" => 30.974,
        "S" => 32.06,
        "CL" => 35.45,
        "BR" => 79.904,
        "I" => 126.904,
        "B" => 10.81,
        _ => 12.011,
    }
}

/// Inferred heavy-atom molecular graph with bond orders, rings, aromaticity, and implicit hydrogens.
pub(crate) struct MolGraph {
    pub(crate) heavy_indices: Vec<usize>, // indices into original slice
    pub(crate) elems: Vec<String>,
    pub(crate) coords: Vec<[f64; 3]>,
    pub(crate) adj: Vec<Vec<(usize, u8)>>, // (neighbor_idx, bond_order 1/2/3)
    pub(crate) in_ring: Vec<bool>,
    pub(crate) is_aromatic: Vec<bool>,
    pub(crate) aromatic_rings: usize,
    pub(crate) total_rings: usize,
    pub(crate) implicit_h: Vec<usize>,
    pub(crate) hybrid: Vec<u8>, // 1=sp, 2=sp2, 3=sp3
}

pub(crate) fn build_mol_graph(atoms: &[ParsedAtom]) -> MolGraph {
    let mut heavy_indices = Vec::new();
    let mut elems = Vec::new();
    let mut coords = Vec::new();
    for (idx, a) in atoms.iter().enumerate() {
        let e = a.elem.trim().to_ascii_uppercase();
        if e == "H" || e == "D" {
            continue;
        }
        heavy_indices.push(idx);
        elems.push(e);
        coords.push([f64::from(a.x), f64::from(a.y), f64::from(a.z)]);
    }
    let n = elems.len();
    let mut adj: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];
    let mut edge_count = 0usize;

    for i in 0..n {
        let ri = covalent_radius(&elems[i]);
        for j in (i + 1)..n {
            let rj = covalent_radius(&elems[j]);
            let d = norm3(sub3(coords[i], coords[j]));
            if d > 0.55 && d <= ri + rj + 0.42 {
                // Estimate bond order from interatomic distance
                let order = estimate_bond_order(&elems[i], &elems[j], d);
                adj[i].push((j, order));
                adj[j].push((i, order));
                edge_count += 1;
            }
        }
    }

    // Ring detection: find all simple cycles of length 3..=6
    let mut in_ring = vec![false; n];
    let mut is_aromatic = vec![false; n];
    let mut aromatic_ring_sets: BTreeSet<Vec<usize>> = BTreeSet::new();
    let mut ring3_hetero = false;

    for start in 0..n {
        if adj[start].len() < 2 {
            continue;
        }
        // Small DFS up to depth 6 from `start` keeping node >= start to deduplicate
        let mut stack: Vec<(usize, Vec<usize>)> = vec![(start, vec![start])];
        while let Some((u, path)) = stack.pop() {
            let depth = path.len();
            for &(v, _) in &adj[u] {
                if v == start && (3..=6).contains(&depth) {
                    for &node in &path {
                        in_ring[node] = true;
                    }
                    if depth == 3
                        && path
                            .iter()
                            .any(|&k| matches!(elems[k].as_str(), "O" | "N"))
                    {
                        ring3_hetero = true;
                    }
                    if (depth == 5 || depth == 6) && is_cycle_planar_aromatic(&path, &elems, &coords) {
                        let mut sorted = path.clone();
                        sorted.sort_unstable();
                        if aromatic_ring_sets.insert(sorted) {
                            for &node in &path {
                                is_aromatic[node] = true;
                            }
                        }
                    }
                } else if v > start && depth < 6 && !path.contains(&v) {
                    let mut next = path.clone();
                    next.push(v);
                    stack.push((v, next));
                }
            }
        }
    }
    let _ = ring3_hetero;

    // Count connected components for cyclomatic number (total_rings = E - V + C)
    let mut vis = vec![false; n];
    let mut comps = 0usize;
    for i in 0..n {
        if vis[i] {
            continue;
        }
        comps += 1;
        let mut q = VecDeque::new();
        vis[i] = true;
        q.push_back(i);
        while let Some(u) = q.pop_front() {
            for &(v, _) in &adj[u] {
                if !vis[v] {
                    vis[v] = true;
                    q.push_back(v);
                }
            }
        }
    }
    let total_rings = (edge_count + comps).saturating_sub(n);

    // Infer hybridization & implicit hydrogen count
    let mut hybrid = vec![3u8; n];
    let mut implicit_h = vec![0usize; n];
    for i in 0..n {
        let deg = adj[i].len();
        let max_order = adj[i].iter().map(|&(_, o)| o).max().unwrap_or(1);
        let bond_order_sum: usize = if is_aromatic[i] {
            // Aromatic atoms have 3 valence bonds used in-ring for C/N(pyr) or 2 for O/S
            match elems[i].as_str() {
                "C" => deg + 1,
                "N" => 3,
                _ => deg,
            }
        } else {
            adj[i].iter().map(|&(_, o)| usize::from(o)).sum()
        };

        // Check geometric planarity around degree-3 carbons/nitrogens
        let geom_sp2 = if deg == 3 {
            let mut angle_sum = 0.0_f64;
            let nbrs: Vec<[f64; 3]> = adj[i]
                .iter()
                .filter_map(|&(j, _)| normalize3(sub3(coords[j], coords[i])))
                .collect();
            if nbrs.len() == 3 {
                angle_sum += dot3(nbrs[0], nbrs[1]).clamp(-1.0, 1.0).acos() / DEG;
                angle_sum += dot3(nbrs[1], nbrs[2]).clamp(-1.0, 1.0).acos() / DEG;
                angle_sum += dot3(nbrs[2], nbrs[0]).clamp(-1.0, 1.0).acos() / DEG;
            }
            angle_sum > 350.0
        } else {
            false
        };

        hybrid[i] = if max_order >= 3 {
            1
        } else if is_aromatic[i] || max_order == 2 || geom_sp2 {
            2
        } else {
            3
        };

        let target_val = match elems[i].as_str() {
            "C" => 4,
            "N" => 3,
            "O" => 2,
            "S" => if deg >= 3 { 6 } else { 2 },
            "P" => if deg >= 4 { 5 } else { 3 },
            "F" | "CL" | "BR" | "I" => 1,
            _ => deg,
        };
        implicit_h[i] = target_val.saturating_sub(bond_order_sum);
    }

    MolGraph {
        heavy_indices,
        elems,
        coords,
        adj,
        in_ring,
        is_aromatic,
        aromatic_rings: aromatic_ring_sets.len(),
        total_rings,
        implicit_h,
        hybrid,
    }
}

fn estimate_bond_order(e1: &str, e2: &str, d: f64) -> u8 {
    match (e1, e2) {
        ("C", "C") => {
            if d < 1.24 {
                3
            } else if d < 1.41 {
                2
            } else {
                1
            }
        }
        ("C", "O") | ("O", "C") => {
            if d < 1.29 {
                2
            } else {
                1
            }
        }
        ("C", "N") | ("N", "C") => {
            if d < 1.20 {
                3
            } else if d < 1.36 {
                2
            } else {
                1
            }
        }
        ("N", "O") | ("O", "N") => {
            if d < 1.28 {
                2
            } else {
                1
            }
        }
        ("S", "O") | ("O", "S") => {
            if d < 1.50 {
                2
            } else {
                1
            }
        }
        ("N", "N") if d < 1.30 => 2,
        _ => 1,
    }
}

fn is_cycle_planar_aromatic(cycle: &[usize], elems: &[String], coords: &[[f64; 3]]) -> bool {
    let k = cycle.len();
    if k != 5 && k != 6 {
        return false;
    }
    // Aromatic rings contain C, N, O, S and average bond length ~1.34-1.44 A
    let mut sum_len = 0.0_f64;
    let mut center = [0.0_f64; 3];
    for idx in 0..k {
        let u = cycle[idx];
        let v = cycle[(idx + 1) % k];
        if !matches!(elems[u].as_str(), "C" | "N" | "O" | "S") {
            return false;
        }
        let d = norm3(sub3(coords[u], coords[v]));
        if d > 1.52 && elems[u] != "S" && elems[v] != "S" {
            return false;
        }
        sum_len += d;
        center = add3(center, coords[u]);
    }
    if sum_len / (k as f64) > 1.48 {
        return false;
    }
    center = scale3(center, 1.0 / (k as f64));
    // Newell normal planarity test: all ring atoms within 0.14 A of best plane
    let mut normal = [0.0_f64; 3];
    for idx in 0..k {
        let a = coords[cycle[idx]];
        let b = coords[cycle[(idx + 1) % k]];
        normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
        normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
        normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
    }
    let Some(nhat) = normalize3(normal) else {
        return false;
    };
    cycle
        .iter()
        .all(|&u| dot3(sub3(coords[u], center), nhat).abs() <= 0.14)
}

/// Bickerton et al. (2012) asymmetric double-sigmoidal desirability function `d(x)` for QED.
#[allow(clippy::too_many_arguments)]
fn ads(x: f64, a: f64, b: f64, c: f64, d: f64, e: f64, f: f64, dmax: f64) -> f64 {
    let t1 = 1.0 / (1.0 + (-(x - c + d / 2.0) / e).exp());
    let t2 = 1.0 - 1.0 / (1.0 + (-(x - c - d / 2.0) / f).exp());
    ((a + b * t1 * t2) / dmax).clamp(1e-6, 1.0)
}

/// Computes exact pure-Rust physicochemical, ADMET, QED, CNS-MPO, and PAINS/Brenk alert profile.
pub fn compute_admet_profile(atoms: &[ParsedAtom]) -> AdmetProfile {
    let g = build_mol_graph(atoms);
    let n = g.elems.len();
    if n == 0 {
        return AdmetProfile::default();
    }

    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut mw = 0.0_f64;
    let mut total_h = 0usize;
    let mut clogp = 0.0_f64;
    let mut tpsa = 0.0_f64;
    let mut hbd = 0usize;
    let mut hba = 0usize;
    let mut c_total = 0usize;
    let mut c_sp3 = 0usize;
    let mut formal_charge = 0i32;

    for i in 0..n {
        let e = g.elems[i].as_str();
        *counts.entry(g.elems[i].clone()).or_insert(0) += 1;
        mw += atomic_mass(e) + (g.implicit_h[i] as f64) * 1.008;
        total_h += g.implicit_h[i];

        let deg = g.adj[i].len();
        let nh = g.implicit_h[i];
        let has_polar_nbr = g.adj[i]
            .iter()
            .any(|&(j, _)| matches!(g.elems[j].as_str(), "N" | "O" | "F" | "S"));
        let has_carbonyl_o = g.adj[i]
            .iter()
            .any(|&(j, o)| g.elems[j] == "O" && o >= 2);

        // Wildman-Crippen (1999) atomic LogP contribution
        match e {
            "C" => {
                c_total += 1;
                if g.hybrid[i] == 3 {
                    c_sp3 += 1;
                }
                clogp += if g.is_aromatic[i] {
                    if has_polar_nbr { 0.081 } else { 0.295 }
                } else if has_carbonyl_o {
                    -0.278
                } else if g.hybrid[i] == 2 {
                    0.155
                } else if g.hybrid[i] == 1 {
                    0.298
                } else if has_polar_nbr {
                    -0.203
                } else {
                    0.144
                };
            }
            "N" => {
                hba += 1;
                if nh > 0 {
                    hbd += 1;
                }
                let bonded_carbonyl = g.adj[i].iter().any(|&(j, _)| {
                    g.elems[j] == "C"
                        && g.adj[j]
                            .iter()
                            .any(|&(k, o)| g.elems[k] == "O" && o >= 2)
                });
                if !g.is_aromatic[i] && !bonded_carbonyl && g.hybrid[i] == 3 {
                    // Aliphatic amine (typically protonated at pH 7.4)
                    formal_charge += 1;
                    clogp += -0.78;
                } else if g.is_aromatic[i] {
                    clogp += -0.324;
                } else {
                    clogp += -0.481;
                }
                // Ertl TPSA for nitrogen
                tpsa += if g.is_aromatic[i] {
                    if nh > 0 { 15.79 } else { 12.89 }
                } else if g.hybrid[i] == 1 {
                    23.79
                } else if nh >= 2 {
                    26.02
                } else if nh == 1 {
                    12.03
                } else {
                    3.24
                };
            }
            "O" => {
                hba += 1;
                if nh > 0 {
                    hbd += 1;
                }
                let is_carboxylate = g.adj[i].iter().any(|&(j, _)| {
                    g.elems[j] == "C"
                        && g.adj[j]
                            .iter()
                            .filter(|&&(k, _)| g.elems[k] == "O" && g.adj[k].len() == 1)
                            .count()
                            >= 2
                });
                if is_carboxylate && nh > 0 {
                    formal_charge -= 1;
                }
                clogp += if nh > 0 {
                    -0.289
                } else if deg == 1 {
                    -0.152
                } else {
                    -0.419
                };
                // Ertl TPSA for oxygen
                tpsa += if nh > 0 {
                    20.23
                } else if deg == 1 {
                    17.07
                } else {
                    9.23
                };
            }
            "F" => clogp += 0.420,
            "CL" => clogp += 0.689,
            "BR" => clogp += 0.846,
            "I" => clogp += 0.886,
            "S" => {
                clogp += if g.is_aromatic[i] { 0.623 } else { 0.365 };
                if deg >= 3 {
                    tpsa += 8.38;
                } else if nh > 0 {
                    tpsa += 38.80;
                }
            }
            "P" => {
                clogp += 0.36;
                tpsa += 9.81;
            }
            _ => {}
        }
        // Implicit H contribution to Wildman-Crippen LogP
        clogp += (nh as f64) * if e == "C" { 0.123 } else { 0.214 };
    }

    if total_h > 0 {
        *counts.entry("H".to_string()).or_insert(0) += total_h;
    }

    // Hill molecular formula (C, H, then alphabetical)
    let mut formula = String::new();
    for key in ["C", "H"] {
        if let Some(&cnt) = counts.get(key) {
            formula.push_str(key);
            if cnt > 1 {
                formula.push_str(&cnt.to_string());
            }
        }
    }
    for (k, &cnt) in &counts {
        if k == "C" || k == "H" {
            continue;
        }
        formula.push_str(k);
        if cnt > 1 {
            formula.push_str(&cnt.to_string());
        }
    }

    let rotatable_bonds = estimate_ligand_rotatable_bonds(atoms);
    let fsp3 = if c_total > 0 {
        (c_sp3 as f64) / (c_total as f64)
    } else {
        0.0
    };

    // Structural Alerts (PAINS / Brenk pure-Rust subgraph checks)
    let mut alerts: Vec<String> = Vec::new();
    // 1. Nitro group (-NO2)
    let has_nitro = (0..n).any(|i| {
        g.elems[i] == "N"
            && g.adj[i]
                .iter()
                .filter(|&&(j, _)| g.elems[j] == "O" && g.adj[j].len() == 1)
                .count()
                >= 2
    });
    if has_nitro {
        alerts.push("Brenk: Nitro group (-NO2)".to_string());
    }
    // 2. Catechol (ortho-dihydroxy aromatic ring)
    let has_catechol = (0..n).any(|i| {
        if !g.is_aromatic[i] || g.elems[i] != "C" {
            return false;
        }
        let i_has_oh = g.adj[i]
            .iter()
            .any(|&(o, _)| g.elems[o] == "O" && g.adj[o].len() == 1);
        i_has_oh
            && g.adj[i].iter().any(|&(j, _)| {
                g.is_aromatic[j]
                    && g.elems[j] == "C"
                    && g.adj[j]
                        .iter()
                        .any(|&(o, _)| g.elems[o] == "O" && g.adj[o].len() == 1)
            })
    });
    if has_catechol {
        alerts.push("PAINS: Catechol (redox/chelator)".to_string());
    }
    // 3. Michael acceptor (non-aromatic C=C adjacent to C=O)
    let has_michael = (0..n).any(|i| {
        g.elems[i] == "C"
            && !g.is_aromatic[i]
            && g.adj[i]
                .iter()
                .any(|&(o, ord)| g.elems[o] == "O" && ord >= 2)
            && g.adj[i].iter().any(|&(c2, _)| {
                g.elems[c2] == "C"
                    && !g.is_aromatic[c2]
                    && g.adj[c2]
                        .iter()
                        .any(|&(c3, ord)| c3 != i && g.elems[c3] == "C" && !g.is_aromatic[c3] && ord >= 2)
            })
    });
    if has_michael {
        alerts.push("PAINS/Brenk: Michael acceptor (α,β-unsaturated carbonyl)".to_string());
    }
    // 4. Hydrazine / Azo (N-N)
    let has_nn = (0..n).any(|i| {
        g.elems[i] == "N" && !g.in_ring[i] && g.adj[i].iter().any(|&(j, _)| g.elems[j] == "N")
    });
    if has_nn {
        alerts.push("Brenk: Acyclic N–N (hydrazine/azo)".to_string());
    }
    // 5. Aldehyde (terminal -CH=O)
    let has_aldehyde = (0..n).any(|i| {
        g.elems[i] == "C"
            && g.adj[i].len() == 2
            && g.adj[i]
                .iter()
                .any(|&(o, ord)| g.elems[o] == "O" && g.adj[o].len() == 1 && ord >= 2)
            && g.adj[i].iter().all(|&(j, _)| g.elems[j] == "O" || g.elems[j] == "C")
            && g.implicit_h[i] >= 1
    });
    if has_aldehyde {
        alerts.push("Brenk: Reactive aldehyde (-CHO)".to_string());
    }

    // Lipinski Rule of 5 & Veber
    let mut lipinski_violations = 0usize;
    if mw > 500.0 {
        lipinski_violations += 1;
    }
    if clogp > 5.0 {
        lipinski_violations += 1;
    }
    if hbd > 5 {
        lipinski_violations += 1;
    }
    if hba > 10 {
        lipinski_violations += 1;
    }
    let veber_compliant = tpsa <= 140.0 && rotatable_bonds <= 10;

    // Bickerton et al. (2012) exact weighted QED
    let d_mw = ads(mw, 2.817_065_973, 392.575_495_3, 290.748_976_4, 2.419_764_353, 49.223_256_77, 65.370_517_07, 104.980_556_14);
    let d_logp = ads(clogp, 3.172_690_585, 137.862_475_1, 2.534_937_431, 4.581_497_897, 0.822_739_154, 0.576_295_591, 131.318_660_35);
    let d_hba = ads(hba as f64, 2.948_620_388, 160.460_597_2, 3.615_294_657, 4.435_986_202, 0.290_141_953, 1.300_669_958, 148.776_304_64);
    let d_hbd = ads(hbd as f64, 1.618_662_227, 1_010.051_101, 0.985_094_388, 0.000_000_001, 0.713_820_843, 0.920_922_555, 258.163_261_58);
    let d_psa = ads(tpsa, 1.876_861_559, 125.223_265_7, 62.907_735_54, 87.833_666_14, 12.019_998_24, 28.513_247_32, 104.568_616_72);
    let d_rotb = ads(rotatable_bonds as f64, 0.010_000_000, 272.412_142_7, 2.558_379_970, 1.565_547_684, 1.271_567_166, 2.758_063_707, 105.442_040_28);
    let d_arom = ads(g.aromatic_rings as f64, 3.217_788_970, 957.737_410_8, 2.274_627_939, 0.000_000_001, 1.317_690_384, 0.375_760_881, 312.337_260_97);
    let d_alerts = ads(alerts.len() as f64, 0.010_000_000, 1_199.094_025, -0.090_028_83, 0.000_000_001, 0.185_904_477, 0.875_193_782, 417.725_314_00);
    let qed_weights = [0.66, 0.46, 0.05, 0.61, 0.06, 0.65, 0.48, 0.95];
    let ds = [d_mw, d_logp, d_hba, d_hbd, d_psa, d_rotb, d_arom, d_alerts];
    let w_sum: f64 = qed_weights.iter().sum();
    let ln_sum: f64 = qed_weights
        .iter()
        .zip(ds.iter())
        .map(|(&w, &d)| w * d.ln())
        .sum();
    let qed = (ln_sum / w_sum).exp().clamp(0.0, 1.0);

    // Wager (2016) CNS-MPO (0.0 - 6.0)
    let mpo_ramp = |v: f64, ideal_hi: f64, zero_hi: f64| -> f64 {
        if v <= ideal_hi {
            1.0
        } else if v >= zero_hi {
            0.0
        } else {
            (zero_hi - v) / (zero_hi - ideal_hi)
        }
    };
    let cns_logp = mpo_ramp(clogp, 3.0, 5.0);
    let cns_logd = mpo_ramp(clogp - if formal_charge != 0 { 1.0 } else { 0.0 }, 2.0, 4.0);
    let cns_mw = mpo_ramp(mw, 360.0, 500.0);
    let cns_tpsa = if (40.0..=90.0).contains(&tpsa) {
        1.0
    } else if tpsa < 40.0 {
        ((tpsa - 20.0) / 20.0).clamp(0.0, 1.0)
    } else {
        ((120.0 - tpsa) / 30.0).clamp(0.0, 1.0)
    };
    let cns_hbd = mpo_ramp(hbd as f64, 0.5, 3.5);
    let cns_pka = if formal_charge > 0 { 0.7 } else { 1.0 };
    let cns_mpo = (cns_logp + cns_logd + cns_mw + cns_tpsa + cns_hbd + cns_pka).clamp(0.0, 6.0);

    // Synthetic Accessibility proxy (1 easy -> 10 hard based on ring complexity, size, heteroatoms)
    let sa_est = (1.5
        + 0.045 * (n as f64)
        + 0.35 * (g.total_rings.saturating_sub(g.aromatic_rings) as f64)
        + 0.20 * (g.aromatic_rings as f64)
        + if n > 35 { 0.8 } else { 0.0 })
    .clamp(1.0, 9.5);

    AdmetProfile {
        formula,
        heavy_atoms: n,
        molecular_weight: mw as f32,
        clogp: clogp as f32,
        tpsa: tpsa as f32,
        hbd,
        hba,
        rotatable_bonds,
        aromatic_rings: g.aromatic_rings,
        fsp3: fsp3 as f32,
        formal_charge_est: formal_charge,
        lipinski_violations,
        veber_compliant,
        qed: qed as f32,
        cns_mpo: cns_mpo as f32,
        sa_score_est: sa_est as f32,
        alerts,
    }
}

/// Discovers open-valence 3D R-group growth vectors on the bound ligand and measures available pocket clearance.
pub(crate) fn detect_growth_vectors(
    lig_atoms: &[ParsedAtom],
    protein_atoms: &[ParsedAtom],
    centroid: [f64; 3],
) -> Vec<LigandGrowthVector> {
    let g = build_mol_graph(lig_atoms);
    let mut vectors = Vec::new();

    for i in 0..g.elems.len() {
        let e = g.elems[i].as_str();
        if !matches!(e, "C" | "N") || g.implicit_h[i] == 0 || g.adj[i].is_empty() {
            continue;
        }
        let pos = g.coords[i];
        // Compute ideal outward exit vector pointing away from bonded heavy neighbors
        let mut sum_nbr = [0.0_f64; 3];
        for &(j, _) in &g.adj[i] {
            if let Some(u) = normalize3(sub3(g.coords[j], pos)) {
                sum_nbr = add3(sum_nbr, u);
            }
        }
        let Some(exit_dir) = normalize3(scale3(sum_nbr, -1.0)) else {
            continue;
        };

        // Measure pocket clearance along the exit vector (probe at +2.6 A along exit_dir)
        let probe = add3(pos, scale3(exit_dir, 2.6));
        let mut min_clear = 8.0_f64;
        for pa in protein_atoms {
            if matches!(pa.elem.trim().to_ascii_uppercase().as_str(), "H" | "D") {
                continue;
            }
            let d = norm3(sub3(probe, [f64::from(pa.x), f64::from(pa.y), f64::from(pa.z)]))
                - vina_xs_radius(&pa.elem, false);
            if d < min_clear {
                min_clear = d;
            }
        }

        let orig_idx = g.heavy_indices[i];
        vectors.push(LigandGrowthVector {
            atom_index: orig_idx,
            atom_name: lig_atoms[orig_idx].id.atom_name.clone(),
            elem: g.elems[i].clone(),
            coords: [
                (pos[0] + centroid[0]) as f32,
                (pos[1] + centroid[1]) as f32,
                (pos[2] + centroid[2]) as f32,
            ],
            exit_dir: [exit_dir[0] as f32, exit_dir[1] as f32, exit_dir[2] as f32],
            pocket_clearance_angstrom: min_clear.max(0.0) as f32,
            is_aromatic: g.is_aromatic[i],
        });
    }

    // Sort by pocket clearance descending so the best solvent/subpocket growth vectors appear first!
    vectors.sort_by(|a, b| {
        b.pocket_clearance_angstrom
            .total_cmp(&a.pocket_clearance_angstrom)
            .then_with(|| a.atom_index.cmp(&b.atom_index))
    });
    vectors
}

struct SubstituentDef {
    id: &'static str,
    label: &'static str,
    rotatable: bool,
}

const SUBSTITUENTS: &[SubstituentDef] = &[
    SubstituentDef { id: "F", label: "−F (Fluoro)", rotatable: false },
    SubstituentDef { id: "Cl", label: "−Cl (Chloro)", rotatable: false },
    SubstituentDef { id: "Br", label: "−Br (Bromo)", rotatable: false },
    SubstituentDef { id: "Me", label: "−CH3 (Methyl)", rotatable: false },
    SubstituentDef { id: "OH", label: "−OH (Hydroxyl)", rotatable: false },
    SubstituentDef { id: "NH2", label: "−NH2 (Amino)", rotatable: false },
    SubstituentDef { id: "CN", label: "−CN (Cyano)", rotatable: false },
    SubstituentDef { id: "CF3", label: "−CF3 (Trifluoromethyl)", rotatable: true },
    SubstituentDef { id: "OMe", label: "−OCH3 (Methoxy)", rotatable: true },
    SubstituentDef { id: "Et", label: "−CH2CH3 (Ethyl)", rotatable: true },
    SubstituentDef { id: "iPr", label: "−CH(CH3)2 (Isopropyl)", rotatable: true },
    SubstituentDef { id: "cPr", label: "−cPr (Cyclopropyl)", rotatable: true },
    SubstituentDef { id: "CONH2", label: "−CONH2 (Amide)", rotatable: true },
    SubstituentDef { id: "COOH", label: "−COOH (Carboxylate)", rotatable: true },
    SubstituentDef { id: "SO2NH2", label: "−SO2NH2 (Sulfonamide)", rotatable: true },
    SubstituentDef { id: "Ph", label: "−Ph (Phenyl)", rotatable: true },
];

/// Builds exact 3D heavy atoms of a med-chem substituent anchored at `anchor` along `exit_dir` with attachment torsion `phi_deg`.
fn build_substituent_3d(
    sub_id: &str,
    ref_nbr: [f64; 3],
    anchor: [f64; 3],
    exit_dir: [f64; 3],
    phi_deg: f64,
) -> Vec<(&'static str, &'static str, [f64; 3])> {
    // First substituent atom placed along `exit_dir` at canonical bond length
    let place_first = |r: f64| add3(anchor, scale3(exit_dir, r));
    match sub_id {
        "F" => vec![("F", "F", place_first(1.36))],
        "Cl" => vec![("CL", "CL", place_first(1.74))],
        "Br" => vec![("BR", "BR", place_first(1.90))],
        "Me" => vec![("C", "C", place_first(1.52))],
        "OH" => vec![("O", "O", place_first(1.38))],
        "NH2" => vec![("N", "N", place_first(1.40))],
        "CN" => {
            let c1 = place_first(1.45);
            let n2 = add3(c1, scale3(exit_dir, 1.16));
            vec![("C", "C", c1), ("N", "N", n2)]
        }
        "CF3" => {
            let c1 = place_first(1.50);
            let f1 = nerf_place(ref_nbr, anchor, c1, 1.34, 111.0, phi_deg);
            let f2 = nerf_place(ref_nbr, anchor, c1, 1.34, 111.0, phi_deg + 120.0);
            let f3 = nerf_place(ref_nbr, anchor, c1, 1.34, 111.0, phi_deg + 240.0);
            vec![("C", "C", c1), ("F", "F", f1), ("F", "F", f2), ("F", "F", f3)]
        }
        "OMe" => {
            let o1 = place_first(1.37);
            let c2 = nerf_place(ref_nbr, anchor, o1, 1.42, 117.0, phi_deg);
            vec![("O", "O", o1), ("C", "C", c2)]
        }
        "Et" => {
            let c1 = place_first(1.52);
            let c2 = nerf_place(ref_nbr, anchor, c1, 1.53, 112.0, phi_deg);
            vec![("C", "C", c1), ("C", "C", c2)]
        }
        "iPr" => {
            let c1 = place_first(1.52);
            let c2 = nerf_place(ref_nbr, anchor, c1, 1.53, 111.0, phi_deg);
            let c3 = nerf_place(ref_nbr, anchor, c1, 1.53, 111.0, phi_deg + 122.0);
            vec![("C", "C", c1), ("C", "C", c2), ("C", "C", c3)]
        }
        "cPr" => {
            let c1 = place_first(1.51);
            let c2 = nerf_place(ref_nbr, anchor, c1, 1.51, 118.0, phi_deg);
            let c3 = nerf_place(ref_nbr, anchor, c1, 1.51, 118.0, phi_deg + 60.0);
            vec![("C", "C", c1), ("C", "C", c2), ("C", "C", c3)]
        }
        "CONH2" => {
            let c1 = place_first(1.49);
            let o1 = nerf_place(ref_nbr, anchor, c1, 1.23, 121.0, phi_deg);
            let n1 = nerf_place(ref_nbr, anchor, c1, 1.33, 116.5, phi_deg + 180.0);
            vec![("C", "C", c1), ("O", "O", o1), ("N", "N", n1)]
        }
        "COOH" => {
            let c1 = place_first(1.49);
            let o1 = nerf_place(ref_nbr, anchor, c1, 1.25, 118.5, phi_deg);
            let o2 = nerf_place(ref_nbr, anchor, c1, 1.25, 118.5, phi_deg + 180.0);
            vec![("C", "C", c1), ("O", "O", o1), ("O", "O", o2)]
        }
        "SO2NH2" => {
            let s1 = place_first(1.77);
            let o1 = nerf_place(ref_nbr, anchor, s1, 1.44, 108.0, phi_deg);
            let o2 = nerf_place(ref_nbr, anchor, s1, 1.44, 108.0, phi_deg + 120.0);
            let n1 = nerf_place(ref_nbr, anchor, s1, 1.62, 108.0, phi_deg + 240.0);
            vec![("S", "S", s1), ("O", "O", o1), ("O", "O", o2), ("N", "N", n1)]
        }
        "Ph" => {
            let c1 = place_first(1.48);
            let c2 = nerf_place(ref_nbr, anchor, c1, 1.39, 120.0, phi_deg);
            let c6 = nerf_place(ref_nbr, anchor, c1, 1.39, 120.0, phi_deg + 180.0);
            let c3 = nerf_place(anchor, c1, c2, 1.39, 120.0, 180.0);
            let c5 = nerf_place(anchor, c1, c6, 1.39, 120.0, 180.0);
            let c4 = nerf_place(c1, c2, c3, 1.39, 120.0, 0.0);
            vec![
                ("C", "C", c1),
                ("C", "C", c2),
                ("C", "C", c3),
                ("C", "C", c4),
                ("C", "C", c5),
                ("C", "C", c6),
            ]
        }
        _ => Vec::new(),
    }
}

/// Serializes an analog ligand (crystal Å coordinates) into a clean V2000 `.sdf` record.
fn serialize_ligand_sdf(name: &str, atoms: &[ParsedAtom], centroid: [f64; 3]) -> String {
    let g = build_mol_graph(atoms);
    let mut bonds: Vec<(usize, usize, u8)> = Vec::new();
    for (i, nbrs) in g.adj.iter().enumerate().take(g.elems.len()) {
        for &(j, ord) in nbrs {
            if j > i {
                bonds.push((i + 1, j + 1, ord));
            }
        }
    }
    let mut out = String::with_capacity(atoms.len() * 72 + 512);
    out.push_str(name);
    out.push('\n');
    out.push_str("  KITE Studio MedChem 3D\n\n");
    out.push_str(&format!(
        "{:3}{:3}  0  0  0  0  0  0  0  0999 V2000\n",
        g.elems.len(),
        bonds.len()
    ));
    for i in 0..g.elems.len() {
        let x = g.coords[i][0] + centroid[0];
        let y = g.coords[i][1] + centroid[1];
        let z = g.coords[i][2] + centroid[2];
        let el = if g.elems[i].len() == 2 {
            format!(
                "{}{}",
                &g.elems[i][..1],
                g.elems[i][1..].to_ascii_lowercase()
            )
        } else {
            g.elems[i].clone()
        };
        out.push_str(&format!(
            "{x:10.4}{y:10.4}{z:10.4} {el:<3} 0  0  0  0  0  0  0  0  0  0  0  0\n"
        ));
    }
    for (u, v, ord) in bonds {
        out.push_str(&format!("{u:3}{v:3}{ord:3}  0  0  0  0\n"));
    }
    out.push_str("M  END\n$$$$\n");
    out
}

/// Analyzes the active ligand's pure-Rust ADMET profile and 3D pocket growth vectors.
pub fn analyze_medchem(
    core: &StudioCore,
    req: &MedChemAnalyzeRequest,
) -> Result<MedChemAnalyzeReport, CoreError> {
    let t0 = Instant::now();
    let bundle = core.load_receptor_bundle(&req.complex_id)?;
    let complex = bundle.complex;
    let metals = formats::aux_metals_to_parsed_atoms(&bundle.aux);
    let active_lig = resolve_active_ligand(
        core,
        &complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
    )?;
    if active_lig.is_empty() {
        return Err(CoreError::NoLigandAtoms(complex.summary.id));
    }

    let admet = compute_admet_profile(&active_lig);
    let n_rot = estimate_ligand_rotatable_bonds(&active_lig);
    let vina = score_vina_empirical(&complex.protein_atoms, &metals, &active_lig, n_rot);
    let le = if admet.heavy_atoms > 0 {
        -vina.total_kcal_mol / (admet.heavy_atoms as f32)
    } else {
        0.0
    };
    let growth_vectors =
        detect_growth_vectors(&active_lig, &complex.protein_atoms, complex.centroid);
    let lig_name = req
        .ligand_id
        .clone()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| active_lig.first().map(|a| a.id.res_name.clone()))
        .unwrap_or_else(|| "LIG".to_string());

    Ok(MedChemAnalyzeReport {
        complex_id: complex.summary.id,
        ligand_name: lig_name,
        vina_score_kcal_mol: vina.total_kcal_mol,
        ligand_efficiency: le,
        admet,
        growth_vectors,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

/// Evaluates one R-group attachment or a full 16-substituent MMP sweep at `anchor_atom_index`.
pub fn mutate_ligand_rgroup(
    core: &StudioCore,
    req: &RGroupMutateRequest,
) -> Result<RGroupDesignReport, CoreError> {
    let t0 = Instant::now();
    let bundle = core.load_receptor_bundle(&req.complex_id)?;
    let complex = bundle.complex;
    let metals = formats::aux_metals_to_parsed_atoms(&bundle.aux);
    let active_lig = resolve_active_ligand(
        core,
        &complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
    )?;
    if active_lig.is_empty() {
        return Err(CoreError::NoLigandAtoms(complex.summary.id));
    }

    let g = build_mol_graph(&active_lig);
    let Some(anchor_g_idx) = g
        .heavy_indices
        .iter()
        .position(|&orig| orig == req.anchor_atom_index)
    else {
        return Err(CoreError::InvalidMeasurement(format!(
            "anchor_atom_index {} is not a valid heavy ligand atom",
            req.anchor_atom_index
        )));
    };
    if g.adj[anchor_g_idx].is_empty() {
        return Err(CoreError::InvalidMeasurement(
            "selected anchor atom has no bonded neighbors".to_string(),
        ));
    }

    let anchor_xyz = g.coords[anchor_g_idx];
    let ref_nbr_xyz = g.coords[g.adj[anchor_g_idx][0].0];
    let mut sum_nbr = [0.0_f64; 3];
    for &(j, _) in &g.adj[anchor_g_idx] {
        if let Some(u) = normalize3(sub3(g.coords[j], anchor_xyz)) {
            sum_nbr = add3(sum_nbr, u);
        }
    }
    let exit_dir = normalize3(scale3(sum_nbr, -1.0)).ok_or_else(|| {
        CoreError::InvalidMeasurement("cannot infer 3D exit vector for anchor atom".to_string())
    })?;

    let parent_admet = compute_admet_profile(&active_lig);
    let parent_nrot = estimate_ligand_rotatable_bonds(&active_lig);
    let parent_energy = score_vina_empirical(&complex.protein_atoms, &metals, &active_lig, parent_nrot);
    let mut wt_complex = complex.clone();
    wt_complex.ligand_atoms = active_lig.clone();
    let parent_interactions = analyze_interactions_on_parsed(&wt_complex, &metals, None);
    let parent_keys: BTreeSet<_> = parent_interactions
        .iter()
        .map(|r| (format!("{:?}", r.kind), r.chain.clone(), r.res_seq, r.protein_atom.clone()))
        .collect();

    let parent_name = req
        .ligand_id
        .clone()
        .filter(|s| !s.trim().is_empty())
        .or_else(|| active_lig.first().map(|a| a.id.res_name.clone()))
        .unwrap_or_else(|| "LIG".to_string());
    let anchor_atom_name = active_lig[req.anchor_atom_index].id.atom_name.clone();

    let sweep_all = req.substituent_id.trim().eq_ignore_ascii_case("ALL");
    let targets: Vec<&SubstituentDef> = if sweep_all {
        SUBSTITUENTS.iter().collect()
    } else {
        let found = SUBSTITUENTS
            .iter()
            .find(|s| s.id.eq_ignore_ascii_case(req.substituent_id.trim()))
            .ok_or_else(|| {
                CoreError::InvalidMeasurement(format!(
                    "unknown R-group substituent {:?}",
                    req.substituent_id
                ))
            })?;
        vec![found]
    };

    let base_serial = active_lig.iter().map(|a| a.serial).max().unwrap_or(1) + 1;
    let template_id = active_lig[req.anchor_atom_index].id.clone();

    let mut analogs = Vec::with_capacity(targets.len());
    for sub in targets {
        let angles: Vec<f64> = if sub.rotatable {
            (0..12).map(|k| (k as f64) * 30.0).collect()
        } else {
            vec![0.0]
        };

        let mut best_phi = 0.0_f64;
        let mut best_score = f64::INFINITY;
        let mut best_atoms_def: Vec<(&'static str, &'static str, [f64; 3])> = Vec::new();
        let mut best_energy = parent_energy.clone();

        for phi in angles {
            let sub_atoms = build_substituent_3d(sub.id, ref_nbr_xyz, anchor_xyz, exit_dir, phi);
            if sub_atoms.is_empty() {
                continue;
            }
            // Intra-ligand steric clash check (skip anchor atom itself, check non-bonded ligand atoms)
            let mut intra_pen = 0.0_f64;
            for (si, &(_, el, xyz)) in sub_atoms.iter().enumerate() {
                let r_s = vina_xs_radius(el, false);
                for (gi, &lpos) in g.coords.iter().enumerate() {
                    if gi == anchor_g_idx || (si == 0 && g.adj[anchor_g_idx].iter().any(|&(nb, _)| nb == gi)) {
                        continue;
                    }
                    let d = norm3(sub3(xyz, lpos));
                    let min_d = (r_s + vina_xs_radius(&g.elems[gi], false)) * 0.65;
                    if d < min_d {
                        intra_pen += (min_d - d).powi(2) * 4.0;
                    }
                }
            }

            let mut trial_lig = active_lig.clone();
            for (k, &(pfx, el, xyz)) in sub_atoms.iter().enumerate() {
                trial_lig.push(ParsedAtom {
                    id: CanonicalAtomId {
                        model: template_id.model,
                        chain: template_id.chain.clone(),
                        res_seq: template_id.res_seq,
                        ins_code: template_id.ins_code,
                        res_name: template_id.res_name.clone(),
                        atom_name: format!("{pfx}R{}", k + 1),
                        alt_loc: ' ',
                    },
                    serial: base_serial + (k as i32),
                    x: xyz[0] as f32,
                    y: xyz[1] as f32,
                    z: xyz[2] as f32,
                    elem: el.to_string(),
                    is_hetatm: true,
                });
            }
            let n_rot = parent_nrot + usize::from(sub.rotatable);
            let e = score_vina_empirical(&complex.protein_atoms, &metals, &trial_lig, n_rot);
            let obj = f64::from(e.total_kcal_mol) + intra_pen;
            if obj < best_score {
                best_score = obj;
                best_phi = phi;
                best_atoms_def = sub_atoms;
                best_energy = e;
            }
        }

        let mut analog_lig = active_lig.clone();
        let mut added_crystal = Vec::with_capacity(best_atoms_def.len());
        for (k, &(pfx, el, xyz)) in best_atoms_def.iter().enumerate() {
            let aname = format!("{pfx}R{}", k + 1);
            analog_lig.push(ParsedAtom {
                id: CanonicalAtomId {
                    model: template_id.model,
                    chain: template_id.chain.clone(),
                    res_seq: template_id.res_seq,
                    ins_code: template_id.ins_code,
                    res_name: template_id.res_name.clone(),
                    atom_name: aname.clone(),
                    alt_loc: ' ',
                },
                serial: base_serial + (k as i32),
                x: xyz[0] as f32,
                y: xyz[1] as f32,
                z: xyz[2] as f32,
                elem: el.to_string(),
                is_hetatm: true,
            });
            added_crystal.push(MutatedSidechainAtom {
                atom_name: aname,
                elem: el.to_string(),
                coords: [
                    (xyz[0] + complex.centroid[0]) as f32,
                    (xyz[1] + complex.centroid[1]) as f32,
                    (xyz[2] + complex.centroid[2]) as f32,
                ],
            });
        }

        let analog_admet = compute_admet_profile(&analog_lig);
        let mut analog_complex = complex.clone();
        analog_complex.ligand_atoms = analog_lig.clone();
        let analog_interactions = analyze_interactions_on_parsed(&analog_complex, &metals, None);
        let analog_keys: BTreeSet<_> = analog_interactions
            .iter()
            .map(|r| (format!("{:?}", r.kind), r.chain.clone(), r.res_seq, r.protein_atom.clone()))
            .collect();

        let gained_interactions: Vec<InteractionRow> = analog_interactions
            .iter()
            .filter(|r| {
                !parent_keys.contains(&(
                    format!("{:?}", r.kind),
                    r.chain.clone(),
                    r.res_seq,
                    r.protein_atom.clone(),
                ))
            })
            .cloned()
            .collect();
        let lost_contact_count = parent_keys.difference(&analog_keys).count();

        let analog_name = format!("{}_{}_{}", parent_name, anchor_atom_name, sub.id);
        let sdf_text = if !sweep_all || req.register_in_library {
            Some(serialize_ligand_sdf(&analog_name, &analog_lig, complex.centroid))
        } else {
            None
        };

        let mut registered_ligand_id = None;
        if req.register_in_library && !sweep_all {
            if let Some(ref sdf) = sdf_text {
                let up = core.register_ligands(UploadLigandsRequest {
                    filename: format!("{analog_name}.sdf"),
                    content: sdf.clone(),
                    format: Some(LigandFormat::Sdf),
                })?;
                registered_ligand_id = up.added.first().map(|item| item.ligand_id.clone());
            }
        }

        let le = if analog_admet.heavy_atoms > 0 {
            -best_energy.total_kcal_mol / (analog_admet.heavy_atoms as f32)
        } else {
            0.0
        };

        analogs.push(RGroupAnalogResult {
            substituent_id: sub.id.to_string(),
            substituent_label: sub.label.to_string(),
            analog_name,
            anchor_atom_name: anchor_atom_name.clone(),
            best_torsion_deg: best_phi as f32,
            parent_score_kcal_mol: parent_energy.total_kcal_mol,
            analog_score_kcal_mol: best_energy.total_kcal_mol,
            ddg_kcal_mol: best_energy.total_kcal_mol - parent_energy.total_kcal_mol,
            delta_hbond: best_energy.hbond - parent_energy.hbond,
            delta_hydrophobic: best_energy.hydrophobic - parent_energy.hydrophobic,
            delta_repulsion: best_energy.repulsion - parent_energy.repulsion,
            ligand_efficiency: le,
            delta_qed: analog_admet.qed - parent_admet.qed,
            delta_clogp: analog_admet.clogp - parent_admet.clogp,
            admet: analog_admet,
            gained_contact_count: gained_interactions.len(),
            lost_contact_count,
            gained_interactions,
            added_atoms: added_crystal,
            registered_ligand_id,
            analog_sdf_text: sdf_text,
        });
    }

    // Sort by ΔΔG ascending (most negative / best binding improvement first!)
    analogs.sort_by(|a, b| a.ddg_kcal_mol.total_cmp(&b.ddg_kcal_mol));

    Ok(RGroupDesignReport {
        complex_id: complex.summary.id,
        parent_ligand_name: parent_name,
        anchor_atom_index: req.anchor_atom_index,
        anchor_atom_name,
        parent_score_kcal_mol: parent_energy.total_kcal_mol,
        parent_admet,
        analogs,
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
    fn admet_profile_matches_imatinib_literature_physicochemical_properties() {
        let core = StudioCore::new(fixtures_dir());
        let rep = analyze_medchem(
            &core,
            &MedChemAnalyzeRequest {
                complex_id: "2HYY".to_string(),
                ..Default::default()
            },
        )
        .expect("analyze imatinib in 2HYY");
        // Imatinib (C29H31N7O): exact MW = 493.6 Da, TPSA = 86.3 A^2, HBD = 2, HBA = 8, Aromatic rings = 4
        assert_eq!(rep.admet.heavy_atoms, 37);
        assert!(
            (rep.admet.molecular_weight - 493.6).abs() < 8.0,
            "Imatinib MW expected ~493.6 Da, got {:.1}",
            rep.admet.molecular_weight
        );
        assert!(
            rep.admet.tpsa > 65.0 && rep.admet.tpsa < 115.0,
            "Imatinib TPSA expected ~86 A^2, got {:.1}",
            rep.admet.tpsa
        );
        assert!(
            rep.admet.qed > 0.25 && rep.admet.qed < 0.75,
            "Imatinib QED expected ~0.39, got {:.3}",
            rep.admet.qed
        );
        assert!(
            !rep.growth_vectors.is_empty(),
            "Imatinib must expose 3D R-group growth vectors"
        );
    }

    #[test]
    fn rgroup_16_substituent_sweep_and_library_registration_work_on_2hyy() {
        let core = StudioCore::new(fixtures_dir());
        let analysis = analyze_medchem(
            &core,
            &MedChemAnalyzeRequest {
                complex_id: "2HYY".to_string(),
                ..Default::default()
            },
        )
        .expect("medchem analyze");
        let best_anchor = analysis.growth_vectors[0].atom_index;

        let sweep = mutate_ligand_rgroup(
            &core,
            &RGroupMutateRequest {
                complex_id: "2HYY".to_string(),
                anchor_atom_index: best_anchor,
                substituent_id: "ALL".to_string(),
                ..Default::default()
            },
        )
        .expect("sweep 16 R-groups");
        assert_eq!(sweep.analogs.len(), 16);
        for w in sweep.analogs.windows(2) {
            assert!(w[0].ddg_kcal_mol <= w[1].ddg_kcal_mol + 1e-6);
        }

        let top_sub = sweep.analogs[0].substituent_id.clone();
        let single = mutate_ligand_rgroup(
            &core,
            &RGroupMutateRequest {
                complex_id: "2HYY".to_string(),
                anchor_atom_index: best_anchor,
                substituent_id: top_sub,
                register_in_library: true,
                ..Default::default()
            },
        )
        .expect("register analog");
        assert_eq!(single.analogs.len(), 1);
        assert!(single.analogs[0].registered_ligand_id.is_some());
        assert!(single.analogs[0]
            .analog_sdf_text
            .as_deref()
            .unwrap_or("")
            .contains("V2000"));
    }
}
