// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust Medicinal Chemistry Engine:
//! - Wildman-Crippen atomic cLogP, Ertl TPSA, Lipinski Ro5, Veber, Bickerton QED, Wager CNS-MPO, PAINS alerts
//! - 3D In-Pocket R-Group exit-vector detection, NeRF substituent construction, dihedral clash sweep,
//!   and Matched Molecular Pair (MMP) Vina ΔΔG & contact diff evaluation.

use std::collections::{BTreeMap, BTreeSet, VecDeque};
use kite_proto::SafeInstant as Instant;

use kite_proto::{
    AdmetProfile, InteractionRow, LigandFormat, LigandGrowthVector, MedChemAnalyzeReport,
    MedChemAnalyzeRequest, MutatedSidechainAtom, RGroupAnalogResult, RGroupDesignReport,
    RGroupMutateRequest, UploadLigandsRequest,
};

use crate::analysis::resolve_active_ligand_with_mode;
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
    // Standard IUPAC average atomic weights matching RDKit PeriodicTable.
    match elem {
        "H" | "D" => 1.007_94,
        "C" => 12.011,
        "N" => 14.007,
        "O" => 15.999,
        "F" => 18.998_4,
        "P" => 30.973_76,
        "S" => 32.067,
        "CL" => 35.453,
        "BR" => 79.904,
        "I" => 126.904_47,
        "B" => 10.811,
        "SI" => 28.085_5,
        "SE" => 78.971,
        _ => 12.011,
    }
}

#[inline]
fn edge_key(u: usize, v: usize) -> (usize, usize) {
    if u < v {
        (u, v)
    } else {
        (v, u)
    }
}

/// Inferred heavy-atom molecular graph with valence-constrained bond orders, rings, aromaticity, and implicit hydrogens.
pub(crate) struct MolGraph {
    pub(crate) heavy_indices: Vec<usize>, // indices into original slice
    pub(crate) elems: Vec<String>,
    pub(crate) coords: Vec<[f64; 3]>,
    pub(crate) adj: Vec<Vec<(usize, u8)>>, // (neighbor_idx, bond_order 1/2/3)
    pub(crate) in_ring: Vec<bool>,
    pub(crate) in_ring3: Vec<bool>,
    pub(crate) is_aromatic: Vec<bool>,
    pub(crate) is_aromatic_bond: BTreeSet<(usize, usize)>,
    pub(crate) pyrrole_n: Vec<bool>,
    pub(crate) formal_charge: Vec<i8>,
    pub(crate) aromatic_rings: usize,
    pub(crate) total_rings: usize,
    pub(crate) implicit_h: Vec<usize>,
    pub(crate) hybrid: Vec<u8>, // 1=sp, 2=sp2, 3=sp3
}

fn max_coordination(elem: &str) -> usize {
    match elem {
        "C" => 4,
        "N" => 4,
        "O" => 2,
        "F" | "CL" | "BR" | "I" => 1,
        "S" => 6,
        "P" => 5,
        "B" => 4,
        "SI" => 4,
        _ => 6,
    }
}

fn deg3_angle_sum(i: usize, adj: &[Vec<(usize, u8)>], coords: &[[f64; 3]]) -> Option<f64> {
    if adj[i].len() != 3 {
        return None;
    }
    let nbrs: Vec<[f64; 3]> = adj[i]
        .iter()
        .filter_map(|&(j, _)| normalize3(sub3(coords[j], coords[i])))
        .collect();
    if nbrs.len() != 3 {
        return None;
    }
    let a01 = dot3(nbrs[0], nbrs[1]).clamp(-1.0, 1.0).acos() / DEG;
    let a12 = dot3(nbrs[1], nbrs[2]).clamp(-1.0, 1.0).acos() / DEG;
    let a20 = dot3(nbrs[2], nbrs[0]).clamp(-1.0, 1.0).acos() / DEG;
    Some(a01 + a12 + a20)
}

fn deg2_angle(i: usize, adj: &[Vec<(usize, u8)>], coords: &[[f64; 3]]) -> Option<f64> {
    if adj[i].len() != 2 {
        return None;
    }
    let u = normalize3(sub3(coords[adj[i][0].0], coords[i]))?;
    let v = normalize3(sub3(coords[adj[i][1].0], coords[i]))?;
    Some(dot3(u, v).clamp(-1.0, 1.0).acos() / DEG)
}

fn set_bond_order(adj: &mut [Vec<(usize, u8)>], u: usize, v: usize, order: u8) {
    for e in &mut adj[u] {
        if e.0 == v {
            e.1 = order;
            break;
        }
    }
    for e in &mut adj[v] {
        if e.0 == u {
            e.1 = order;
            break;
        }
    }
}

fn get_bond_order(adj: &[Vec<(usize, u8)>], u: usize, v: usize) -> u8 {
    adj[u]
        .iter()
        .find_map(|&(j, o)| if j == v { Some(o) } else { None })
        .unwrap_or(0)
}

pub(crate) fn build_mol_graph(atoms: &[ParsedAtom]) -> MolGraph {
    let mut heavy_indices = Vec::new();
    let mut elems = Vec::new();
    let mut coords = Vec::new();
    let mut explicit_h_coords = Vec::new();
    for (idx, a) in atoms.iter().enumerate() {
        let e = a.elem.trim().to_ascii_uppercase();
        if e == "H" || e == "D" {
            explicit_h_coords.push([f64::from(a.x), f64::from(a.y), f64::from(a.z)]);
            continue;
        }
        heavy_indices.push(idx);
        elems.push(e);
        coords.push([f64::from(a.x), f64::from(a.y), f64::from(a.z)]);
    }
    let n = elems.len();

    // Map any explicit hydrogens to their nearest heavy atom within 1.28 A (used to disambiguate tautomers / 5-rings).
    let mut explicit_h = vec![0usize; n];
    for hpos in &explicit_h_coords {
        let mut best: Option<(f64, usize)> = None;
        for (i, c) in coords.iter().enumerate() {
            let d = norm3(sub3(*hpos, *c));
            if d <= 1.28 && best.is_none_or(|(bd, _)| d < bd) {
                best = Some((d, i));
            }
        }
        if let Some((_, i)) = best {
            explicit_h[i] += 1;
        }
    }

    // 1. Build initial single-bond covalent connectivity graph with coordination pruning.
    let mut raw_adj: Vec<Vec<(usize, f64)>> = vec![Vec::new(); n];
    for i in 0..n {
        let ri = covalent_radius(&elems[i]);
        for j in (i + 1)..n {
            let rj = covalent_radius(&elems[j]);
            let d = norm3(sub3(coords[i], coords[j]));
            let tol = if matches!(elems[i].as_str(), "S" | "P" | "BR" | "I")
                || matches!(elems[j].as_str(), "S" | "P" | "BR" | "I")
            {
                0.38
            } else {
                0.42
            };
            if d > 0.55 && d <= ri + rj + tol {
                raw_adj[i].push((j, d));
                raw_adj[j].push((i, d));
            }
        }
    }
    // Prune any atom exceeding its maximum steric coordination by keeping shortest bonds.
    let mut pruned_edges: BTreeSet<(usize, usize)> = BTreeSet::new();
    for i in 0..n {
        let max_c = max_coordination(&elems[i]);
        if raw_adj[i].len() > max_c {
            raw_adj[i].sort_by(|a, b| a.1.total_cmp(&b.1));
            for &(j, _) in raw_adj[i].iter().skip(max_c) {
                pruned_edges.insert(edge_key(i, j));
            }
        }
    }

    let mut adj: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];
    let mut edge_count = 0usize;
    for i in 0..n {
        for &(j, _) in &raw_adj[i] {
            if j > i && !pruned_edges.contains(&(i, j)) {
                adj[i].push((j, 1));
                adj[j].push((i, 1));
                edge_count += 1;
            }
        }
    }

    // 2. Ring detection: find all simple cycles of length 3..=6 and planar aromatic 5/6-rings.
    let mut in_ring = vec![false; n];
    let mut in_ring3 = vec![false; n];
    let mut is_aromatic = vec![false; n];
    let mut is_aromatic_bond: BTreeSet<(usize, usize)> = BTreeSet::new();
    let mut aromatic_ring_sets: BTreeSet<Vec<usize>> = BTreeSet::new();
    let mut aromatic_cycles: Vec<Vec<usize>> = Vec::new();
    let mut in_arom6 = vec![false; n];

    for start in 0..n {
        if adj[start].len() < 2 {
            continue;
        }
        let mut stack: Vec<(usize, Vec<usize>)> = vec![(start, vec![start])];
        while let Some((u, path)) = stack.pop() {
            let depth = path.len();
            for &(v, _) in &adj[u] {
                if v == start && (3..=6).contains(&depth) {
                    for &node in &path {
                        in_ring[node] = true;
                        if depth == 3 {
                            in_ring3[node] = true;
                        }
                    }
                    if (depth == 5 || depth == 6)
                        && is_cycle_planar_aromatic(&path, &elems, &coords, &adj)
                    {
                        let mut sorted = path.clone();
                        sorted.sort_unstable();
                        if aromatic_ring_sets.insert(sorted) {
                            for idx in 0..depth {
                                let a = path[idx];
                                let b = path[(idx + 1) % depth];
                                is_aromatic[a] = true;
                                if depth == 6 {
                                    in_arom6[a] = true;
                                }
                                is_aromatic_bond.insert(edge_key(a, b));
                            }
                            aromatic_cycles.push(path.clone());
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

    // 2b. Disambiguate pyrrole-like [nH] nitrogens in 5-membered aromatic rings and 6-membered pyridones/uracils.
    let mut pyrrole_n = vec![false; n];
    for cyc in &aromatic_cycles {
        if cyc.len() == 5 {
            // Check if the 5-ring already has a 2-pi heteroatom (O, S, or deg==3 N).
            let has_2pi = cyc.iter().any(|&u| {
                matches!(elems[u].as_str(), "O" | "S")
                    || (elems[u] == "N" && adj[u].len() >= 3)
            });
            if !has_2pi {
                // Pick exactly one deg==2 N in this 5-ring to be [nH].
                let mut n2_cands: Vec<usize> = cyc
                    .iter()
                    .copied()
                    .filter(|&u| elems[u] == "N" && adj[u].len() == 2)
                    .collect();
                n2_cands.sort_by_key(|&u| {
                    (
                        usize::from(explicit_h[u] == 0), // prefer explicit H if present
                        usize::from(in_arom6[u]),        // prefer non-bridgehead N
                        u,
                    )
                });
                if let Some(&chosen) = n2_cands.first() {
                    pyrrole_n[chosen] = true;
                }
            }
        } else if cyc.len() == 6 {
            // Pyridone / pyrimidinone / uracil: ring C with exocyclic terminal =O (d < 1.32 A)
            // pairs with a deg==2 ring N acting as [nH].
            let exo_carbonyl_cs: Vec<usize> = cyc
                .iter()
                .copied()
                .filter(|&u| {
                    elems[u] == "C"
                        && adj[u].iter().any(|&(w, _)| {
                            elems[w] == "O"
                                && adj[w].len() == 1
                                && !is_aromatic[w]
                                && norm3(sub3(coords[u], coords[w])) < 1.32
                        })
                })
                .collect();
            for &c_oxo in &exo_carbonyl_cs {
                let mut adj_n: Vec<usize> = cyc
                    .iter()
                    .copied()
                    .filter(|&u| {
                        elems[u] == "N"
                            && adj[u].len() == 2
                            && !pyrrole_n[u]
                            && adj[c_oxo].iter().any(|&(w, _)| w == u)
                    })
                    .collect();
                adj_n.sort_by_key(|&u| (usize::from(explicit_h[u] == 0), u));
                if let Some(&chosen) = adj_n.first() {
                    pyrrole_n[chosen] = true;
                }
            }
        }
    }

    // 3. Valence-constrained functional-group & multiple-bond assignment.
    let mut formal_charge = vec![0i8; n];
    // Remaining valence available for upgrading single bonds to double/triple bonds.
    let mut avail_val: Vec<usize> = (0..n)
        .map(|i| {
            let deg = adj[i].len();
            if is_aromatic[i] {
                match elems[i].as_str() {
                    "C" => {
                        // Exocyclic C=O / C=S on pyridone/uracil uses 1 extra valence.
                        let has_exo_oxo = adj[i].iter().any(|&(w, _)| {
                            !is_aromatic[w]
                                && adj[w].len() == 1
                                && ((elems[w] == "O" && norm3(sub3(coords[i], coords[w])) < 1.32)
                                    || (elems[w] == "S" && norm3(sub3(coords[i], coords[w])) < 1.72))
                        });
                        if has_exo_oxo { 1 } else { 0 }
                    }
                    _ => 0,
                }
            } else {
                let max_v = match elems[i].as_str() {
                    "C" => 4,
                    "N" => 3,
                    "O" => 2,
                    "S" => {
                        let term_o = adj[i]
                            .iter()
                            .filter(|&&(w, _)| {
                                elems[w] == "O"
                                    && adj[w].len() == 1
                                    && norm3(sub3(coords[i], coords[w])) < 1.58
                            })
                            .count();
                        if term_o >= 2 || deg >= 4 {
                            6
                        } else if term_o == 1 && deg >= 3 {
                            4
                        } else {
                            2
                        }
                    }
                    "P" => if deg >= 4 { 5 } else { 3 },
                    "F" | "CL" | "BR" | "I" => 1,
                    "B" => 3,
                    "SI" => 4,
                    _ => deg,
                };
                max_v.saturating_sub(deg)
            }
        })
        .collect();

    // Priority 1: Nitro groups (-N(=O)O -> [N+](=O)[O-]) and N-oxides.
    for i in 0..n {
        if elems[i] != "N" {
            continue;
        }
        let mut term_os: Vec<(usize, f64)> = adj[i]
            .iter()
            .filter_map(|&(w, _)| {
                if elems[w] == "O" && adj[w].len() == 1 && !is_aromatic[w] {
                    let d = norm3(sub3(coords[i], coords[w]));
                    if d < 1.42 {
                        return Some((w, d));
                    }
                }
                None
            })
            .collect();
        if !is_aromatic[i] && adj[i].len() == 3 && term_os.len() >= 2 {
            term_os.sort_by(|a, b| a.1.total_cmp(&b.1));
            let o_dbl = term_os[0].0;
            let o_neg = term_os[1].0;
            set_bond_order(&mut adj, i, o_dbl, 2);
            formal_charge[i] = 1;
            formal_charge[o_neg] = -1;
            avail_val[i] = 0;
            avail_val[o_dbl] = 0;
            avail_val[o_neg] = 0;
        } else if is_aromatic[i] && adj[i].len() == 3 && term_os.len() == 1 && term_os[0].1 < 1.38 {
            // Aromatic N-oxide: [n+][O-]
            let o_neg = term_os[0].0;
            formal_charge[i] = 1;
            formal_charge[o_neg] = -1;
            avail_val[i] = 0;
            avail_val[o_neg] = 0;
        }
    }

    // Priority 2: Carboxylic acids / carboxylates (-C(=O)OH) — assign shorter C-O to order 2
    // even when crystal X-ray bonds are both ~1.28-1.36 A.
    for i in 0..n {
        if elems[i] != "C" || is_aromatic[i] || avail_val[i] == 0 {
            continue;
        }
        let mut term_os: Vec<(usize, f64)> = adj[i]
            .iter()
            .filter_map(|&(w, _)| {
                if elems[w] == "O" && adj[w].len() == 1 && !is_aromatic[w] && avail_val[w] >= 1 {
                    let d = norm3(sub3(coords[i], coords[w]));
                    if d < 1.48 {
                        return Some((w, d));
                    }
                }
                None
            })
            .collect();
        let is_planar = adj[i].len() == 2
            || deg3_angle_sum(i, &adj, &coords).is_some_and(|s| s > 344.0);
        if term_os.len() >= 2 && is_planar {
            term_os.sort_by(|a, b| a.1.total_cmp(&b.1));
            let o_dbl = term_os[0].0;
            set_bond_order(&mut adj, i, o_dbl, 2);
            avail_val[i] = avail_val[i].saturating_sub(1);
            avail_val[o_dbl] = 0;
        }
    }

    // Priority 3: Sulfonyl / sulfoxide (S=O) and phosphate / phosphonate (P=O).
    for i in 0..n {
        if is_aromatic[i] || avail_val[i] == 0 {
            continue;
        }
        if elems[i] == "S" || elems[i] == "P" {
            let cut = if elems[i] == "S" { 1.58 } else { 1.62 };
            let mut term_os: Vec<(usize, f64)> = adj[i]
                .iter()
                .filter_map(|&(w, _)| {
                    if elems[w] == "O" && adj[w].len() == 1 && avail_val[w] >= 1 {
                        let d = norm3(sub3(coords[i], coords[w]));
                        if d < cut {
                            return Some((w, d));
                        }
                    }
                    None
                })
                .collect();
            term_os.sort_by(|a, b| a.1.total_cmp(&b.1));
            let max_dbl = if elems[i] == "S" { 2 } else { 1 };
            for (o_idx, _) in term_os.into_iter().take(max_dbl) {
                if avail_val[i] == 0 {
                    break;
                }
                set_bond_order(&mut adj, i, o_idx, 2);
                avail_val[i] -= 1;
                avail_val[o_idx] = 0;
            }
        }
    }

    // Priority 4: Triple bonds (C#N, C#C) requiring short bond length and linear geometry.
    for i in 0..n {
        if is_aromatic[i] || avail_val[i] < 2 {
            continue;
        }
        for &(j, cur_ord) in &adj[i].clone() {
            if j <= i || cur_ord != 1 || is_aromatic[j] || avail_val[j] < 2 {
                continue;
            }
            let d = norm3(sub3(coords[i], coords[j]));
            let lin_i = adj[i].len() == 1
                || deg2_angle(i, &adj, &coords).is_some_and(|a| a > 160.0);
            let lin_j = adj[j].len() == 1
                || deg2_angle(j, &adj, &coords).is_some_and(|a| a > 160.0);
            let is_cn = ((elems[i] == "C" && elems[j] == "N" && adj[j].len() == 1)
                || (elems[i] == "N" && elems[j] == "C" && adj[i].len() == 1))
                && d < 1.22;
            let is_cc = elems[i] == "C" && elems[j] == "C" && d < 1.25;
            if (is_cn || is_cc) && lin_i && lin_j {
                set_bond_order(&mut adj, i, j, 3);
                avail_val[i] -= 2;
                avail_val[j] -= 2;
            }
        }
    }

    // Priority 5: Carbonyl / thiocarbonyl (C=O, C=S) in amides, esters, ketones, aldehydes, ureas, pyridones.
    // Assigning C=O BEFORE C-N ensures amide C has avail_val == 0 so amide C-N (1.30-1.36 A) stays order 1!
    for i in 0..n {
        if elems[i] != "C" || avail_val[i] == 0 {
            continue;
        }
        let mut term_os: Vec<(usize, f64)> = adj[i]
            .iter()
            .filter_map(|&(w, cur_ord)| {
                if cur_ord == 1 && !is_aromatic[w] && adj[w].len() == 1 && avail_val[w] >= 1 {
                    let d = norm3(sub3(coords[i], coords[w]));
                    let ok = (elems[w] == "O" && d < 1.33) || (elems[w] == "S" && d < 1.72);
                    if ok {
                        return Some((w, d));
                    }
                }
                None
            })
            .collect();
        if term_os.is_empty() {
            continue;
        }
        let geom_ok = if adj[i].len() == 3 {
            deg3_angle_sum(i, &adj, &coords).is_none_or(|s| s > 342.0)
        } else {
            true
        };
        if geom_ok {
            term_os.sort_by(|a, b| a.1.total_cmp(&b.1));
            for (o_idx, _) in term_os {
                if avail_val[i] == 0 {
                    break;
                }
                set_bond_order(&mut adj, i, o_idx, 2);
                avail_val[i] -= 1;
                avail_val[o_idx] = 0;
            }
        }
    }

    // Priority 6: Remaining non-aromatic double bonds (C=C, C=N, N=N, N=O), shortest-first & valence-safe.
    let mut dbl_cands: Vec<(f64, usize, usize)> = Vec::new();
    for i in 0..n {
        if is_aromatic[i] || avail_val[i] == 0 {
            continue;
        }
        for &(j, cur_ord) in &adj[i] {
            if j <= i || cur_ord != 1 || is_aromatic[j] || avail_val[j] == 0 {
                continue;
            }
            let d = norm3(sub3(coords[i], coords[j]));
            let (e1, e2) = (elems[i].as_str(), elems[j].as_str());
            let thresh_ideal: Option<(f64, f64)> = match (e1, e2) {
                ("C", "C") => Some((1.39, 1.34)),
                ("C", "N") | ("N", "C") => Some((1.33, 1.28)),
                ("N", "N") => Some((1.30, 1.25)),
                ("N", "O") | ("O", "N") if adj[i].len() == 1 || adj[j].len() == 1 => {
                    Some((1.28, 1.22))
                }
                _ => None,
            };
            let Some((cut, ideal)) = thresh_ideal else {
                continue;
            };
            if d >= cut {
                continue;
            }
            // Reject tetrahedral sp3 centers.
            let planar_ok = |u: usize| -> bool {
                if adj[u].len() == 3 {
                    deg3_angle_sum(u, &adj, &coords).is_none_or(|s| s > 346.0)
                } else if adj[u].len() == 2 && elems[u] == "C" {
                    deg2_angle(u, &adj, &coords).is_none_or(|a| a > 113.5)
                } else {
                    true
                }
            };
            if planar_ok(i) && planar_ok(j) {
                dbl_cands.push((d - ideal, i, j));
            }
        }
    }
    dbl_cands.sort_by(|a, b| a.0.total_cmp(&b.0));
    for (_, u, v) in dbl_cands {
        if avail_val[u] >= 1 && avail_val[v] >= 1 && get_bond_order(&adj, u, v) == 1 {
            set_bond_order(&mut adj, u, v, 2);
            avail_val[u] -= 1;
            avail_val[v] -= 1;
        }
    }

    // 4. Count connected components for cyclomatic number (total_rings = E - V + C).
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

    // 5. Final hybridization & implicit hydrogen count from valence-safe bond orders.
    let mut hybrid = vec![3u8; n];
    let mut implicit_h = vec![0usize; n];
    for i in 0..n {
        let deg = adj[i].len();
        let max_order = adj[i].iter().map(|&(_, o)| o).max().unwrap_or(1);
        let geom_sp2 = deg3_angle_sum(i, &adj, &coords).is_some_and(|s| s > 350.0);

        hybrid[i] = if max_order >= 3 {
            1
        } else if is_aromatic[i] || max_order == 2 || geom_sp2 {
            2
        } else {
            3
        };

        if is_aromatic[i] {
            implicit_h[i] = match elems[i].as_str() {
                "C" => {
                    let has_exo_dbl = adj[i].iter().any(|&(_, o)| o >= 2);
                    if has_exo_dbl || deg >= 3 {
                        0
                    } else {
                        1
                    }
                }
                "N" => {
                    if formal_charge[i] > 0 || deg >= 3 {
                        0
                    } else if pyrrole_n[i] {
                        1
                    } else {
                        0
                    }
                }
                _ => 0,
            };
        } else {
            let bond_order_sum: usize = adj[i].iter().map(|&(_, o)| usize::from(o)).sum();
            let target_val = match elems[i].as_str() {
                "C" => 4,
                "N" => {
                    if formal_charge[i] > 0 {
                        4
                    } else {
                        3
                    }
                }
                "O" => {
                    if formal_charge[i] < 0 {
                        1
                    } else {
                        2
                    }
                }
                "S" => {
                    if bond_order_sum > 4 {
                        6
                    } else if bond_order_sum > 2 {
                        4
                    } else {
                        2
                    }
                }
                "P" => {
                    if bond_order_sum > 3 {
                        5
                    } else {
                        3
                    }
                }
                "F" | "CL" | "BR" | "I" => 1,
                "B" => 3,
                "SI" => 4,
                _ => bond_order_sum,
            };
            implicit_h[i] = target_val.saturating_sub(bond_order_sum);
        }
    }

    MolGraph {
        heavy_indices,
        elems,
        coords,
        adj,
        in_ring,
        in_ring3,
        is_aromatic,
        is_aromatic_bond,
        pyrrole_n,
        formal_charge,
        aromatic_rings: aromatic_ring_sets.len(),
        total_rings,
        implicit_h,
        hybrid,
    }
}

fn is_cycle_planar_aromatic(
    cycle: &[usize],
    elems: &[String],
    coords: &[[f64; 3]],
    adj: &[Vec<(usize, u8)>],
) -> bool {
    let k = cycle.len();
    if k != 5 && k != 6 {
        return false;
    }
    // Reject cycles with an internal chord (not minimal ring).
    for a in 0..k {
        for b in (a + 2)..k {
            if a == 0 && b == k - 1 {
                continue;
            }
            if adj[cycle[a]].iter().any(|&(w, _)| w == cycle[b]) {
                return false;
            }
        }
    }
    // Aromatic rings contain C, N, O, S, no tetrahedral sp3 atoms, and conjugated bond lengths.
    let mut sum_len = 0.0_f64;
    let mut center = [0.0_f64; 3];
    for idx in 0..k {
        let u = cycle[idx];
        let v = cycle[(idx + 1) % k];
        if !matches!(elems[u].as_str(), "C" | "N" | "O" | "S") {
            return false;
        }
        // Quaternary / tetrahedral heavy atoms cannot be aromatic.
        if adj[u].len() >= 4 {
            return false;
        }
        if adj[u].len() == 3 && deg3_angle_sum(u, adj, coords).is_some_and(|s| s < 345.0) {
            return false;
        }
        // In 5-membered rings (phthalimide, isoindolinone, oxindole, succinimide),
        // an exocyclic C=O carbonyl or sp3 CH2 (two long single bonds >1.45 A) breaks 6-pi aromaticity.
        if k == 5 && elems[u] == "C" {
            let has_exo_oxo = adj[u].iter().any(|&(w, _)| {
                !cycle.contains(&w)
                    && adj[w].len() == 1
                    && ((elems[w] == "O" && norm3(sub3(coords[u], coords[w])) < 1.32)
                        || (elems[w] == "S" && norm3(sub3(coords[u], coords[w])) < 1.72))
            });
            if has_exo_oxo {
                return false;
            }
            if adj[u].len() == 2 {
                let prev = cycle[(idx + k - 1) % k];
                let d_prev = norm3(sub3(coords[u], coords[prev]));
                let d_next = norm3(sub3(coords[u], coords[v]));
                let non_s = elems[prev] != "S" && elems[v] != "S";
                if non_s && d_prev > 1.445 && d_next > 1.445 {
                    return false;
                }
            }
        }
        let d = norm3(sub3(coords[u], coords[v]));
        let has_s = elems[u] == "S" || elems[v] == "S";
        if (!has_s && d > 1.50) || (has_s && d > 1.80) {
            return false;
        }
        sum_len += d;
        center = add3(center, coords[u]);
    }
    let has_any_s = cycle.iter().any(|&u| elems[u] == "S");
    let avg_cut = if has_any_s { 1.56 } else { 1.46 };
    if sum_len / (k as f64) > avg_cut {
        return false;
    }
    center = scale3(center, 1.0 / (k as f64));
    // Newell normal planarity test: all ring atoms within 0.14 A of best plane.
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

/// Wildman & Crippen (1999) *J. Chem. Inf. Comput. Sci.* 39, 868-873 atomic LogP contribution
/// (full 68-type first-match topological table, matching RDKit `Crippen.MolLogP`).
fn wildman_crippen_atom_logp(g: &MolGraph, i: usize) -> f64 {
    let e = g.elems[i].as_str();
    let nh = g.implicit_h[i];
    let deg = g.adj[i].len();
    let fc = g.formal_charge[i];
    let total_conn = deg + nh;
    let all_single = g.adj[i].iter().all(|&(_, o)| o == 1);
    let is_cx4 = !g.is_aromatic[i] && total_conn == 4 && all_single;

    let is_crippen_hetero = |j: usize| -> bool {
        matches!(
            g.elems[j].as_str(),
            "N" | "O" | "P" | "S" | "F" | "CL" | "BR" | "I"
        )
    };
    let is_aliph = |j: usize| -> bool { !g.is_aromatic[j] };

    let heavy_contrib = match e {
        "C" => {
            if !g.is_aromatic[i] {
                let all_aliph_nbrs = g.adj[i].iter().all(|&(j, _)| is_aliph(j));
                let all_aliph_c = g.adj[i]
                    .iter()
                    .all(|&(j, _)| is_aliph(j) && g.elems[j] == "C");
                let has_aliph_hetero = g.adj[i]
                    .iter()
                    .any(|&(j, _)| is_aliph(j) && is_crippen_hetero(j));
                let has_arom_nbr = g.adj[i].iter().any(|&(j, _)| g.is_aromatic[j]);
                let has_dbl_aliph_non_c = g.adj[i]
                    .iter()
                    .any(|&(j, o)| o == 2 && is_aliph(j) && g.elems[j] != "C");
                let has_dbl_aliph_c = g.adj[i]
                    .iter()
                    .any(|&(j, o)| o == 2 && is_aliph(j) && g.elems[j] == "C");
                let has_dbl_arom_c = g.adj[i]
                    .iter()
                    .any(|&(j, o)| o == 2 && g.is_aromatic[j] && g.elems[j] == "C");
                let has_triple_aliph = g.adj[i].iter().any(|&(j, o)| o == 3 && is_aliph(j));

                if is_cx4 && all_aliph_c && (nh == 4 || (nh == 3 && deg == 1) || (nh == 2 && deg == 2))
                {
                    0.1441 // C1
                } else if is_cx4 && all_aliph_c && ((nh == 1 && deg == 3) || (nh == 0 && deg == 4))
                {
                    0.0 // C2
                } else if is_cx4
                    && all_aliph_nbrs
                    && has_aliph_hetero
                    && ((nh == 3 && deg == 1) || (nh == 2 && deg == 2))
                {
                    -0.2035 // C3
                } else if is_cx4 && all_aliph_nbrs && has_aliph_hetero && nh <= 1 {
                    -0.2051 // C4
                } else if has_dbl_aliph_non_c {
                    -0.2783 // C5
                } else if has_dbl_aliph_c && all_aliph_nbrs {
                    0.1551 // C6
                } else if total_conn == 2 && has_triple_aliph {
                    0.0017 // C7
                } else if nh == 3 && deg == 1 && g.is_aromatic[g.adj[i][0].0] {
                    if g.elems[g.adj[i][0].0] == "C" {
                        0.08452 // C8: [CH3]c
                    } else {
                        -0.1444 // C9: [CH3]a
                    }
                } else if is_cx4 && has_arom_nbr {
                    match nh {
                        2 => -0.0516, // C10
                        1 => 0.1193,  // C11
                        _ => -0.0967, // C12
                    }
                } else if has_dbl_arom_c || (has_dbl_aliph_c && has_arom_nbr) {
                    0.2640 // C26
                } else if is_cx4
                    && g.adj[i].iter().any(|&(j, _)| {
                        is_aliph(j) && g.elems[j] != "C" && !is_crippen_hetero(j)
                    })
                {
                    0.2148 // C27
                } else {
                    0.08129 // CS
                }
            } else {
                // Aromatic carbon (C13..C25, CS)
                let arom_bonds = g.adj[i]
                    .iter()
                    .filter(|&&(j, _)| g.is_aromatic_bond.contains(&edge_key(i, j)))
                    .count();
                let exo_nbrs: Vec<(usize, u8)> = g.adj[i]
                    .iter()
                    .copied()
                    .filter(|&(j, _)| !g.is_aromatic_bond.contains(&edge_key(i, j)))
                    .collect();

                if nh == 0
                    && exo_nbrs.iter().any(|&(j, o)| {
                        o == 1
                            && is_aliph(j)
                            && !matches!(
                                g.elems[j].as_str(),
                                "C" | "N" | "O" | "S" | "F" | "CL" | "BR" | "I"
                            )
                    })
                {
                    -0.5443 // C13
                } else if g.adj[i].iter().any(|&(j, _)| g.elems[j] == "F") {
                    0.0 // C14
                } else if g.adj[i].iter().any(|&(j, _)| g.elems[j] == "CL") {
                    0.2450 // C15
                } else if g.adj[i].iter().any(|&(j, _)| g.elems[j] == "BR") {
                    0.1980 // C16
                } else if g.adj[i].iter().any(|&(j, _)| g.elems[j] == "I") {
                    0.0 // C17
                } else if nh >= 1 {
                    0.1581 // C18: [cH]
                } else if arom_bonds >= 3 {
                    0.2955 // C19: [c](:a)(:a):a (fused aromatic bridgehead)
                } else if arom_bonds >= 2 && exo_nbrs.iter().any(|&(j, o)| o == 1 && g.is_aromatic[j]) {
                    0.2713 // C20: [c](:a)(:a)-a (biaryl)
                } else if arom_bonds >= 2
                    && exo_nbrs
                        .iter()
                        .any(|&(j, o)| o == 1 && is_aliph(j) && g.elems[j] == "C")
                {
                    0.1360 // C21: [c](:a)(:a)-C
                } else if arom_bonds >= 2
                    && exo_nbrs
                        .iter()
                        .any(|&(j, o)| o == 1 && is_aliph(j) && g.elems[j] == "N")
                {
                    0.4619 // C22: [c](:a)(:a)-N
                } else if arom_bonds >= 2
                    && exo_nbrs
                        .iter()
                        .any(|&(j, o)| o == 1 && is_aliph(j) && g.elems[j] == "O")
                {
                    0.5437 // C23: [c](:a)(:a)-O
                } else if arom_bonds >= 2
                    && exo_nbrs
                        .iter()
                        .any(|&(j, o)| o == 1 && is_aliph(j) && g.elems[j] == "S")
                {
                    0.1893 // C24: [c](:a)(:a)-S
                } else if arom_bonds >= 2
                    && exo_nbrs
                        .iter()
                        .any(|&(j, o)| o == 2 && matches!(g.elems[j].as_str(), "C" | "N" | "O"))
                {
                    -0.8186 // C25: [c](:a)(:a)=[C,N,O]
                } else {
                    0.08129 // CS
                }
            }
        }
        "N" => {
            if g.is_aromatic[i] {
                if fc > 0 {
                    -1.1190 // N12
                } else {
                    -0.3239 // N11
                }
            } else if fc > 0 {
                if nh >= 1 {
                    -1.9500 // N10
                } else if g.adj[i].iter().any(|&(_, o)| o == 3) {
                    0.2887 // N14
                } else {
                    -0.3396 // N13 (nitro [N+](=O)[O-], quaternary [N+])
                }
            } else if fc < 0 {
                0.2887 // N14
            } else {
                let has_dbl = g.adj[i].iter().any(|&(_, o)| o == 2);
                let has_triple = g.adj[i].iter().any(|&(_, o)| o == 3);
                let all_aliph = g.adj[i].iter().all(|&(j, _)| is_aliph(j));
                let has_arom = g.adj[i].iter().any(|&(j, _)| g.is_aromatic[j]);
                if nh == 2 && deg == 1 && all_aliph {
                    -1.0190 // N1
                } else if nh == 1 && deg == 2 && all_single && all_aliph {
                    -0.7096 // N2
                } else if nh == 2 && deg == 1 && has_arom {
                    -1.0270 // N3
                } else if nh == 1 && deg == 2 && all_single && has_arom {
                    -0.5188 // N4
                } else if nh == 1 && has_dbl {
                    0.08387 // N5
                } else if nh == 0 && deg == 2 && has_dbl {
                    0.1836 // N6
                } else if nh == 0 && deg == 3 && all_single && all_aliph {
                    -0.3187 // N7
                } else if nh == 0 && deg == 3 && all_single && has_arom {
                    -0.4458 // N8
                } else if nh == 0 && has_triple {
                    0.01508 // N9
                } else {
                    -0.4806 // NS
                }
            }
        }
        "O" => {
            if g.is_aromatic[i] {
                0.1552 // O1
            } else if nh >= 1 {
                -0.2893 // O2: [OH,OH2]
            } else if deg == 2 && all_single {
                if g.adj[i].iter().any(|&(j, _)| g.is_aromatic[j]) {
                    -0.4195 // O4: [O](a)[A,a]
                } else {
                    -0.0684 // O3: [O](A)(A)
                }
            } else if deg == 1 {
                let (nbr, ord) = g.adj[i][0];
                let ne = g.elems[nbr].as_str();
                if (ord == 2 && matches!(ne, "N" | "O")) || (fc < 0 && ne == "N") {
                    0.0335 // O5: nitro / nitroso
                } else if ne == "S" && (ord == 2 || fc < 0) {
                    -0.3339 // O6: sulfonyl / sulfoxide
                } else if fc < 0
                    && ne == "C"
                    && g.adj[nbr]
                        .iter()
                        .any(|&(k, o2)| k != i && g.elems[k] == "O" && o2 == 2)
                {
                    -1.3260 // O12: [O-]C(=O)
                } else if fc < 0 {
                    -1.1890 // O7
                } else if ord == 2 && g.is_aromatic[nbr] && ne == "C" {
                    0.1788 // O8: [O]=c
                } else if ord == 2 && !g.is_aromatic[nbr] && ne == "C" {
                    let others: Vec<usize> = g.adj[nbr]
                        .iter()
                        .map(|&(k, _)| k)
                        .filter(|&k| k != i)
                        .collect();
                    let c_nh = g.implicit_h[nbr];
                    let has_arom_other = others.iter().any(|&k| g.is_aromatic[k]);
                    let has_aliph_c_other = others
                        .iter()
                        .any(|&k| !g.is_aromatic[k] && g.elems[k] == "C");
                    let all_aliph_others = others.iter().all(|&k| !g.is_aromatic[k]);
                    let all_non_c_others = !others.is_empty()
                        && others.iter().all(|&k| g.elems[k] != "C");
                    // O9 vs O10 vs O11 matching Crippen.txt exact priority:
                    if (c_nh == 1 && others.len() == 1 && has_aliph_c_other)
                        || (others.len() == 2 && has_aliph_c_other && all_aliph_others)
                        || (c_nh == 1
                            && others.len() == 1
                            && all_aliph_others
                            && matches!(g.elems[others[0]].as_str(), "N" | "O"))
                        || c_nh == 2
                        || (others.len() == 1
                            && g.elems[others[0]] == "O"
                            && get_bond_order(&g.adj, nbr, others[0]) == 2)
                    {
                        -0.1526 // O9
                    } else if has_arom_other {
                        0.1129 // O10
                    } else if others.len() == 2 && all_non_c_others {
                        0.4833 // O11: urea, carbamate, carbonate
                    } else {
                        -0.1188 // OS
                    }
                } else {
                    -0.1188 // OS
                }
            } else {
                -0.1188 // OS
            }
        }
        "F" => if fc < 0 { -2.996 } else { 0.4202 },
        "CL" => if fc < 0 { -2.996 } else { 0.6895 },
        "BR" => if fc < 0 { -2.996 } else { 0.8456 },
        "I" => if fc < 0 { -2.996 } else { 0.8857 },
        "P" => 0.8612,
        "S" => {
            if g.is_aromatic[i] {
                0.6237 // S3
            } else if fc != 0
                || g.adj[i].iter().any(|&(j, o)| {
                    o == 2 && matches!(g.elems[j].as_str(), "N" | "O" | "P" | "S")
                })
            {
                -0.0024 // S2
            } else {
                0.6482 // S1
            }
        }
        "B" | "SI" | "SE" => -0.3808, // Me1
        _ => 0.0,
    };

    // Implicit H contributions matching Crippen.txt exact priority (H1 -> H2 -> H3 -> H4 -> HS):
    let h_per = if nh == 0 {
        0.0
    } else {
        match e {
            "C" => 0.1230, // H1
            "N" => 0.2142, // H3
            "O" => {
                if let Some(&(nbr, _)) = g.adj[i].first() {
                    let ne = g.elems[nbr].as_str();
                    let nbr_total = g.adj[nbr].len() + g.implicit_h[nbr];
                    let nbr_all_single = g.adj[nbr].iter().all(|&(_, o)| o == 1);
                    let nbr_is_cx4 = !g.is_aromatic[nbr] && ne == "C" && nbr_total == 4 && nbr_all_single;
                    let nbr_is_c_dbl = !g.is_aromatic[nbr]
                        && ne == "C"
                        && g.adj[nbr].iter().any(|&(k, o)| {
                            o == 2 && matches!(g.elems[k].as_str(), "C" | "N" | "O" | "S")
                        });
                    if nbr_is_cx4
                        || (g.is_aromatic[nbr] && ne == "C")
                        || !matches!(ne, "C" | "N" | "O" | "S")
                    {
                        -0.2677 // H2: alcohol, phenol, P-OH, B-OH
                    } else if ne == "N" {
                        0.2142 // H3: oxime / hydroxamic N-OH
                    } else if nbr_is_c_dbl || matches!(ne, "O" | "S") {
                        0.2980 // H4: carboxylic acid C(=O)-OH, enol, sulfonic acid S-OH
                    } else {
                        0.1125 // HS
                    }
                } else {
                    0.1125 // water HS
                }
            }
            _ => -0.2677, // H2: thiol S-H, etc.
        }
    };

    heavy_contrib + (nh as f64) * h_per
}

/// Ertl, Rohde & Selzer (2000) exact TPSA contribution for N and O (RDKit default `includeSandP=False`).
fn ertl_tpsa_atom(g: &MolGraph, i: usize) -> f64 {
    let e = g.elems[i].as_str();
    let nh = g.implicit_h[i];
    let deg = g.adj[i].len();
    let fc = g.formal_charge[i];
    let has_dbl = g.adj[i].iter().any(|&(_, o)| o == 2);
    let has_triple = g.adj[i].iter().any(|&(_, o)| o == 3);

    match e {
        "N" => {
            if fc > 0 {
                if g.is_aromatic[i] {
                    if nh >= 1 { 14.14 } else { 3.88 }
                } else if has_triple {
                    4.36
                } else if has_dbl {
                    match nh {
                        0 => 3.01,
                        1 => 13.97,
                        _ => 25.59,
                    }
                } else {
                    match nh {
                        0 => 0.0,
                        1 => 4.44,
                        2 => 16.61,
                        _ => 27.64,
                    }
                }
            } else if g.is_aromatic[i] {
                if nh >= 1 {
                    15.79 // [nH]
                } else if deg >= 3 {
                    4.93 // aromatic ring-fusion / N-substituted pyrrole
                } else {
                    12.89 // pyridine-like n
                }
            } else if has_triple {
                23.79 // -C#N
            } else if has_dbl {
                if nh >= 1 { 23.85 } else { 12.36 }
            } else if g.in_ring3[i] {
                if nh >= 1 { 21.94 } else { 3.01 }
            } else {
                match nh {
                    0 => 3.24,
                    1 => 12.03,
                    _ => 26.02,
                }
            }
        }
        "O" => {
            if fc < 0 {
                23.06 // [O-]
            } else if g.is_aromatic[i] {
                13.14 // aromatic o (furan, oxazole)
            } else if nh >= 1 {
                20.23 // -OH
            } else if deg == 1 {
                17.07 // =O
            } else if g.in_ring3[i] {
                12.53 // epoxide
            } else {
                9.23 // -O- ether / ester
            }
        }
        _ => 0.0,
    }
}

/// Checks if bond `(u, v)` belongs to any simple cycle in `g`.
fn bond_in_cycle(g: &MolGraph, u: usize, v: usize) -> bool {
    let n = g.elems.len();
    let mut vis = vec![false; n];
    let mut q = VecDeque::new();
    vis[u] = true;
    q.push_back(u);
    while let Some(cur) = q.pop_front() {
        for &(w, _) in &g.adj[cur] {
            if (cur == u && w == v) || (cur == v && w == u) {
                continue;
            }
            if w == v {
                return true;
            }
            if !vis[w] {
                vis[w] = true;
                q.push_back(w);
            }
        }
    }
    false
}

/// RDKit-matching strict rotatable bond count (excludes ring bonds, terminal heavy bonds,
/// triple bonds, amides C(=O)-N, esters C(=O)-O, thioamides, and symmetric terminal -CF3/-tBu).
fn count_strict_rotatable_bonds(g: &MolGraph) -> usize {
    let is_symmetric_terminal_cap = |u: usize, other_end: usize| -> bool {
        let others: Vec<usize> = g.adj[u]
            .iter()
            .map(|&(k, _)| k)
            .filter(|&k| k != other_end)
            .collect();
        if others.len() < 3 || g.implicit_h[u] > 0 {
            return false;
        }
        let first_e = g.elems[others[0]].as_str();
        others
            .iter()
            .all(|&k| g.adj[k].len() == 1 && g.elems[k].as_str() == first_e)
    };
    let is_amide_or_ester_bond = |a: usize, b: usize| -> bool {
        let check = |c: usize, het: usize| -> bool {
            g.elems[c] == "C"
                && !g.is_aromatic[c]
                && matches!(g.elems[het].as_str(), "N" | "O")
                && !g.is_aromatic[het]
                && g.adj[c].iter().any(|&(w, o)| {
                    w != het && o == 2 && matches!(g.elems[w].as_str(), "O" | "S")
                })
        };
        check(a, b) || check(b, a)
    };

    let mut rot = 0usize;
    for i in 0..g.elems.len() {
        if g.adj[i].len() < 2 || g.hybrid[i] == 1 {
            continue;
        }
        for &(j, ord) in &g.adj[i] {
            if j <= i || ord != 1 || g.adj[j].len() < 2 || g.hybrid[j] == 1 {
                continue;
            }
            if g.is_aromatic_bond.contains(&edge_key(i, j)) || bond_in_cycle(g, i, j) {
                continue;
            }
            if is_amide_or_ester_bond(i, j) {
                continue;
            }
            if is_symmetric_terminal_cap(i, j) || is_symmetric_terminal_cap(j, i) {
                continue;
            }
            rot += 1;
        }
    }
    rot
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
    let mut formal_charge_ph74 = 0i32;

    for i in 0..n {
        let e = g.elems[i].as_str();
        *counts.entry(g.elems[i].clone()).or_insert(0) += 1;
        mw += atomic_mass(e) + (g.implicit_h[i] as f64) * atomic_mass("H");
        total_h += g.implicit_h[i];

        clogp += wildman_crippen_atom_logp(&g, i);
        tpsa += ertl_tpsa_atom(&g, i);

        let nh = g.implicit_h[i];
        let deg = g.adj[i].len();
        let fc = g.formal_charge[i];

        match e {
            "C" => {
                c_total += 1;
                if g.hybrid[i] == 3 {
                    c_sp3 += 1;
                }
            }
            "N" => {
                if nh > 0 {
                    hbd += 1;
                }
                let bonded_carbonyl = g.adj[i].iter().any(|&(j, _)| {
                    g.elems[j] == "C"
                        && !g.is_aromatic[j]
                        && g.adj[j]
                            .iter()
                            .any(|&(k, o)| matches!(g.elems[k].as_str(), "O" | "S") && o >= 2)
                });
                let bonded_sulfonyl = g.adj[i].iter().any(|&(j, _)| {
                    g.elems[j] == "S"
                        && g.adj[j]
                            .iter()
                            .any(|&(k, o)| g.elems[k] == "O" && o >= 2)
                });
                let bonded_aromatic = g.adj[i].iter().any(|&(j, _)| g.is_aromatic[j]);
                let is_acceptor_n = fc <= 0
                    && !g.pyrrole_n[i]
                    && !(g.is_aromatic[i] && deg >= 3)
                    && !bonded_carbonyl
                    && !bonded_sulfonyl;
                if is_acceptor_n {
                    hba += 1;
                }
                if !g.is_aromatic[i]
                    && !bonded_carbonyl
                    && !bonded_sulfonyl
                    && !bonded_aromatic
                    && g.hybrid[i] == 3
                    && fc == 0
                {
                    // Aliphatic amine (typically protonated at pH 7.4; piperazine diprotic correction handled in Trust Shield)
                    formal_charge_ph74 += 1;
                }
            }
            "O" => {
                if fc <= 0 {
                    hba += 1;
                }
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
                    formal_charge_ph74 -= 1;
                }
            }
            _ => {}
        }
    }

    if total_h > 0 {
        *counts.entry("H".to_string()).or_insert(0) += total_h;
    }

    // Hill molecular formula (C, H, then alphabetical with standard IUPAC casing: Cl, Br, Si, Se)
    let format_elem_symbol = |sym: &str| -> String {
        if sym.len() == 2 {
            format!("{}{}", &sym[..1], sym[1..].to_ascii_lowercase())
        } else {
            sym.to_string()
        }
    };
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
        formula.push_str(&format_elem_symbol(k));
        if cnt > 1 {
            formula.push_str(&cnt.to_string());
        }
    }

    let rotatable_bonds = count_strict_rotatable_bonds(&g);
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
    let cns_logd = mpo_ramp(clogp - if formal_charge_ph74 != 0 { 1.0 } else { 0.0 }, 2.0, 4.0);
    let cns_mw = mpo_ramp(mw, 360.0, 500.0);
    let cns_tpsa = if (40.0..=90.0).contains(&tpsa) {
        1.0
    } else if tpsa < 40.0 {
        ((tpsa - 20.0) / 20.0).clamp(0.0, 1.0)
    } else {
        ((120.0 - tpsa) / 30.0).clamp(0.0, 1.0)
    };
    let cns_hbd = mpo_ramp(hbd as f64, 0.5, 3.5);
    let cns_pka = if formal_charge_ph74 > 0 { 0.7 } else { 1.0 };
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
        formal_charge_est: formal_charge_ph74,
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
    let active_lig = resolve_active_ligand_with_mode(
        core,
        &complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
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
    let active_lig = resolve_active_ligand_with_mode(
        core,
        &complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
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
                    b_factor: None,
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
                b_factor: None,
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
    fn admet_profile_matches_rdkit_on_crystal_fixtures() {
        let core = StudioCore::new(fixtures_dir());

        // 1. 2HYY Imatinib (C29H31N7O): RDKit MW=493.62, cLogP=4.59, TPSA=86.28, HBD=2, HBA=7, RotB=7, Arom=4, QED=0.389
        let imat = analyze_medchem(
            &core,
            &MedChemAnalyzeRequest {
                complex_id: "2HYY".to_string(),
                ..Default::default()
            },
        )
        .expect("analyze imatinib in 2HYY");
        assert_eq!(imat.admet.formula, "C29H31N7O");
        assert_eq!(imat.admet.heavy_atoms, 37);
        assert!(
            (imat.admet.molecular_weight - 493.62).abs() < 0.05,
            "Imatinib MW expected 493.62, got {:.2}",
            imat.admet.molecular_weight
        );
        assert!(
            (imat.admet.clogp - 4.59).abs() < 0.05,
            "Imatinib cLogP expected 4.59, got {:.2}",
            imat.admet.clogp
        );
        assert!(
            (imat.admet.tpsa - 86.28).abs() < 0.05,
            "Imatinib TPSA expected 86.28, got {:.2}",
            imat.admet.tpsa
        );
        assert_eq!(imat.admet.hbd, 2);
        assert_eq!(imat.admet.hba, 7);
        assert_eq!(imat.admet.rotatable_bonds, 7);
        assert_eq!(imat.admet.aromatic_rings, 4);
        assert!(
            (imat.admet.qed - 0.389).abs() < 0.01,
            "Imatinib QED expected 0.389, got {:.3}",
            imat.admet.qed
        );
        assert!(
            !imat.growth_vectors.is_empty(),
            "Imatinib must expose 3D R-group growth vectors"
        );

        // 2. 3HTB JZ4 (C9H12O): RDKit MW=136.19, cLogP=2.34, TPSA=20.23, HBD=1, HBA=1, RotB=2, Arom=1, QED=0.661
        let jz4 = analyze_medchem(
            &core,
            &MedChemAnalyzeRequest {
                complex_id: "3HTB".to_string(),
                ..Default::default()
            },
        )
        .expect("analyze JZ4 in 3HTB");
        assert_eq!(jz4.admet.formula, "C9H12O");
        assert!((jz4.admet.molecular_weight - 136.19).abs() < 0.05, "JZ4 MW got {:.2}", jz4.admet.molecular_weight);
        assert!((jz4.admet.clogp - 2.34).abs() < 0.05, "JZ4 cLogP got {:.2}", jz4.admet.clogp);
        assert!((jz4.admet.tpsa - 20.23).abs() < 0.05, "JZ4 TPSA got {:.2}", jz4.admet.tpsa);
        assert_eq!(jz4.admet.hbd, 1);
        assert_eq!(jz4.admet.hba, 1);
        assert_eq!(jz4.admet.rotatable_bonds, 2);
        assert_eq!(jz4.admet.aromatic_rings, 1);

        // 3. 4DFR Methotrexate (C20H22N8O5): RDKit MW=454.45, cLogP=0.27, TPSA=210.54, HBD=5, QED_HBA=12, RotB=9, Arom=3, QED=0.295
        let mtx = analyze_medchem(
            &core,
            &MedChemAnalyzeRequest {
                complex_id: "4DFR".to_string(),
                ..Default::default()
            },
        )
        .expect("analyze MTX in 4DFR");
        assert_eq!(mtx.admet.formula, "C20H22N8O5");
        assert!((mtx.admet.molecular_weight - 454.45).abs() < 0.05, "MTX MW got {:.2}", mtx.admet.molecular_weight);
        assert!((mtx.admet.clogp - 0.27).abs() < 0.08, "MTX cLogP got {:.2}", mtx.admet.clogp);
        assert!((mtx.admet.tpsa - 210.54).abs() < 0.05, "MTX TPSA got {:.2}", mtx.admet.tpsa);
        assert_eq!(mtx.admet.hbd, 5);
        assert_eq!(mtx.admet.rotatable_bonds, 9);
        assert_eq!(mtx.admet.aromatic_rings, 3);
        assert!((mtx.admet.qed - 0.295).abs() < 0.015, "MTX QED got {:.3}", mtx.admet.qed);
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
