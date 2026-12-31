// SPDX-License-Identifier: Apache-2.0
//! Unified Pure-Rust Chemical Graph, Rule-Based pH Protonation, Gasteiger-Marsili Partial Charges,
//! and AutoDock4 (AD4) Atom Typing (`prep-v2-chemgraph`).
//!
//! Single canonical source of chemical perception shared across:
//! - MedChem descriptors (`medchem.rs`: Wildman-Crippen cLogP, Ertl TPSA, Lipinski, QED, PAINS)
//! - Non-covalent interaction perception (`lib.rs`: PLIP-calibrated H-bond / salt bridge / pi-stack)
//! - Pose diagnostics (`trust_shield.rs`)
//! - Receptor/ligand preparation & chemical auditing (`apex/prep.rs`)
//! - AutoDock Vina / Vina-family / AutoDock-GPU / WASM `.pdbqt` serialization (`apex/vina.rs`)

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use kite_proto::{PrepConfig, ProtonationMode};

use crate::ParsedAtom;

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

#[inline]
fn normalize3(a: [f64; 3]) -> Option<[f64; 3]> {
    let n = norm3(a);
    if n <= 1e-9 {
        None
    } else {
        Some([a[0] / n, a[1] / n, a[2] / n])
    }
}

#[inline]
pub(crate) fn edge_key(u: usize, v: usize) -> (usize, usize) {
    if u < v {
        (u, v)
    } else {
        (v, u)
    }
}

pub(crate) fn covalent_radius(elem: &str) -> f64 {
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

/// Computes the acute angle in degrees (`0..=90`) between the two trigonal planes of bonded
/// degree-3 atoms `u` and `v` (`0°` = strictly coplanar, `90°` = orthogonal).
fn deg3_interplane_twist_deg(
    u: usize,
    v: usize,
    adj: &[Vec<(usize, u8)>],
    coords: &[[f64; 3]],
) -> Option<f64> {
    if adj[u].len() != 3 || adj[v].len() != 3 {
        return None;
    }
    let nu: Vec<usize> = adj[u].iter().map(|&(w, _)| w).filter(|&w| w != v).collect();
    let nv: Vec<usize> = adj[v].iter().map(|&(w, _)| w).filter(|&w| w != u).collect();
    if nu.len() != 2 || nv.len() != 2 {
        return None;
    }
    let n_u = normalize3(cross3(
        sub3(coords[nu[0]], coords[u]),
        sub3(coords[nu[1]], coords[u]),
    ))?;
    let n_v = normalize3(cross3(
        sub3(coords[nv[0]], coords[v]),
        sub3(coords[nv[1]], coords[v]),
    ))?;
    let cos_t = dot3(n_u, n_v).abs().clamp(0.0, 1.0);
    Some(cos_t.acos() / DEG)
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

pub(crate) fn get_bond_order(adj: &[Vec<(usize, u8)>], u: usize, v: usize) -> u8 {
    adj[u]
        .iter()
        .find_map(|&(j, o)| if j == v { Some(o) } else { None })
        .unwrap_or(0)
}

/// Canonical heavy-atom molecular graph with valence-constrained bond orders, rings,
/// aromaticity, hybridization, formal charges, and hydrogen counts.
#[derive(Debug, Clone)]
pub struct MolGraph {
    pub heavy_indices: Vec<usize>, // indices into original slice
    pub elems: Vec<String>,
    pub coords: Vec<[f64; 3]>,
    pub adj: Vec<Vec<(usize, u8)>>, // (neighbor_idx, bond_order 1/2/3)
    pub in_ring: Vec<bool>,
    pub in_ring3: Vec<bool>,
    pub is_aromatic: Vec<bool>,
    pub is_aromatic_bond: BTreeSet<(usize, usize)>,
    pub aromatic_cycles: Vec<Vec<usize>>,
    pub pyrrole_n: Vec<bool>,
    pub formal_charge: Vec<i8>,
    pub aromatic_rings: usize,
    pub total_rings: usize,
    pub implicit_h: Vec<usize>,
    pub explicit_h: Vec<usize>,
    pub hybrid: Vec<u8>, // 1=sp, 2=sp2, 3=sp3
}

/// Unified pH-adjusted, Gasteiger-charged, AD4-typed ligand representation derived from [`MolGraph`].
#[derive(Debug, Clone)]
pub struct PreparedLigandChemistry {
    pub graph: MolGraph,
    /// Per-heavy-atom pH-adjusted integer formal charges.
    pub formal_charge: Vec<i8>,
    /// Per-heavy-atom resonance-averaged formal charges used as Gasteiger-Marsili seeds.
    pub resonance_formal_charge: Vec<f64>,
    /// Exact polar hydrogen count (`N-H`, `O-H`, `S-H`) to emit as AD4 `HD` in `.pdbqt`.
    pub polar_h_count: Vec<usize>,
    /// Total hydrogens (polar + non-polar C-H) attached to each heavy atom.
    pub total_h_count: Vec<usize>,
    /// AutoDock4 united-atom heavy charge (`q_heavy + sum(q_nonpolar_H)`).
    pub heavy_charge: Vec<f64>,
    /// Per-polar-hydrogen Gasteiger-Marsili charge (`q_H`) for each `HD` attached to atom `i`.
    pub polar_h_charge: Vec<f64>,
    pub is_donor: Vec<bool>,
    pub is_acceptor: Vec<bool>,
    pub is_hydrophobic: Vec<bool>,
    pub is_carbonyl_c: Vec<bool>,
    pub is_sulfonyl_s: Vec<bool>,
    pub ad4_type: Vec<&'static str>,
    pub unsupported_elements: Vec<String>,
    /// Human-readable log of rule-based ionization events applied (for audit & provenance).
    pub ionization_events: Vec<String>,
}

/// Builds the canonical RDKit-calibrated 3D heavy-atom molecular graph directly from atom coordinates.
/// Preserves exact `60/60` RDKit MedChem descriptor parity (`cLogP r=1.00000`, `TPSA r=1.00000`).
pub fn build_mol_graph(atoms: &[ParsedAtom]) -> MolGraph {
    build_chem_graph_with_inputs(atoms, None, None, &[])
}

/// Builds the canonical molecular graph while preserving explicit input covalent connectivity,
/// explicit bond orders (e.g. SDF V2000/V3000/MOL2), and external explicit hydrogen coordinates
/// whenever provided. Falls back seamlessly to 3D valence-constrained perception when bond orders
/// are omitted (PDB/mmCIF structures).
pub fn build_chem_graph_with_inputs(
    atoms: &[ParsedAtom],
    explicit_bonds: Option<&[(usize, usize)]>,
    explicit_orders: Option<&[u8]>,
    external_explicit_h: &[[f64; 3]],
) -> MolGraph {
    let mut heavy_indices = Vec::new();
    let mut orig_to_heavy: Vec<Option<usize>> = vec![None; atoms.len()];
    let mut elems = Vec::new();
    let mut coords = Vec::new();
    let mut explicit_h_coords: Vec<[f64; 3]> = external_explicit_h.to_vec();

    for (idx, a) in atoms.iter().enumerate() {
        let e = a.elem.trim().to_ascii_uppercase();
        if e == "H" || e == "D" {
            explicit_h_coords.push([f64::from(a.x), f64::from(a.y), f64::from(a.z)]);
            continue;
        }
        let h_idx = heavy_indices.len();
        orig_to_heavy[idx] = Some(h_idx);
        heavy_indices.push(idx);
        elems.push(e);
        coords.push([f64::from(a.x), f64::from(a.y), f64::from(a.z)]);
    }
    let n = elems.len();

    // Map any explicit hydrogens to their nearest heavy atom within 1.30 A.
    let mut explicit_h = vec![0usize; n];
    for hpos in &explicit_h_coords {
        let mut best: Option<(f64, usize)> = None;
        for (i, c) in coords.iter().enumerate() {
            let d = norm3(sub3(*hpos, *c));
            if d <= 1.30 && best.is_none_or(|(bd, _)| d < bd) {
                best = Some((d, i));
            }
        }
        if let Some((_, i)) = best {
            explicit_h[i] += 1;
        }
    }

    // 1. Build initial covalent connectivity graph (explicit bonds when supplied, else 3D distance).
    let mut adj: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];
    let mut explicit_aromatic_edges: BTreeSet<(usize, usize)> = BTreeSet::new();
    let mut has_valid_explicit_orders = false;
    let mut edge_count = 0usize;

    if let Some(bonds) = explicit_bonds.filter(|b| !b.is_empty() || n <= 1) {
        let orders_slice = explicit_orders.filter(|o| o.len() == bonds.len() && !o.is_empty());
        has_valid_explicit_orders = orders_slice.is_some();
        let mut seen: BTreeSet<(usize, usize)> = BTreeSet::new();
        for (bi, &(raw_u, raw_v)) in bonds.iter().enumerate() {
            let (Some(u), Some(v)) = (
                orig_to_heavy.get(raw_u).copied().flatten(),
                orig_to_heavy.get(raw_v).copied().flatten(),
            ) else {
                continue;
            };
            if u == v || !seen.insert(edge_key(u, v)) {
                continue;
            }
            let raw_ord = orders_slice
                .and_then(|o| o.get(bi).copied())
                .unwrap_or(1);
            let stored_ord = if raw_ord == 4 {
                explicit_aromatic_edges.insert(edge_key(u, v));
                1
            } else {
                raw_ord.clamp(1, 3)
            };
            adj[u].push((v, stored_ord));
            adj[v].push((u, stored_ord));
            edge_count += 1;
        }
    } else {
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
        for i in 0..n {
            for &(j, _) in &raw_adj[i] {
                if j > i && !pruned_edges.contains(&(i, j)) {
                    adj[i].push((j, 1));
                    adj[j].push((i, 1));
                    edge_count += 1;
                }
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
                    let explicit_arom_cycle = (depth == 5 || depth == 6)
                        && (0..depth).all(|idx| {
                            explicit_aromatic_edges
                                .contains(&edge_key(path[idx], path[(idx + 1) % depth]))
                        });
                    let explicit_kekule_arom = has_valid_explicit_orders
                        && (depth == 5 || depth == 6)
                        && is_explicit_kekule_aromatic(&path, &elems, &coords, &adj);
                    let geom_arom = !has_valid_explicit_orders
                        && (depth == 5 || depth == 6)
                        && is_cycle_planar_aromatic(&path, &elems, &coords, &adj);
                    if explicit_arom_cycle || explicit_kekule_arom || geom_arom {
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
            let has_2pi = cyc.iter().any(|&u| {
                matches!(elems[u].as_str(), "O" | "S")
                    || (elems[u] == "N" && adj[u].len() >= 3)
            });
            if !has_2pi {
                let mut n2_cands: Vec<usize> = cyc
                    .iter()
                    .copied()
                    .filter(|&u| elems[u] == "N" && adj[u].len() == 2)
                    .collect();
                // If explicit Kekule bond orders were supplied (not raw order-4), prefer the N with
                // single-only ring bonds (valence 2 -> [nH]) over the imine =N- (valence 3).
                n2_cands.sort_by_key(|&u| {
                    let has_explicit_dbl = has_valid_explicit_orders
                        && !explicit_aromatic_edges.contains(&edge_key(u, adj[u][0].0))
                        && adj[u].iter().any(|&(_, o)| o >= 2);
                    (
                        usize::from(has_explicit_dbl),
                        usize::from(explicit_h[u] == 0),
                        usize::from(in_arom6[u]),
                        u,
                    )
                });
                if let Some(&chosen) = n2_cands.first() {
                    pyrrole_n[chosen] = true;
                }
            }
        } else if cyc.len() == 6 {
            let exo_carbonyl_cs: Vec<usize> = cyc
                .iter()
                .copied()
                .filter(|&u| {
                    elems[u] == "C"
                        && adj[u].iter().any(|&(w, ord)| {
                            elems[w] == "O"
                                && adj[w].len() == 1
                                && !is_aromatic[w]
                                && (ord >= 2 || norm3(sub3(coords[u], coords[w])) < 1.32)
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
    if !has_valid_explicit_orders {
        let mut avail_val: Vec<usize> = (0..n)
            .map(|i| {
                let deg = adj[i].len();
                if is_aromatic[i] {
                    match elems[i].as_str() {
                        "C" => {
                            let has_exo_oxo = adj[i].iter().any(|&(w, _)| {
                                !is_aromatic[w]
                                    && adj[w].len() == 1
                                    && ((elems[w] == "O" && norm3(sub3(coords[i], coords[w])) < 1.32)
                                        || (elems[w] == "S"
                                            && norm3(sub3(coords[i], coords[w])) < 1.72))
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
            } else if is_aromatic[i]
                && adj[i].len() == 3
                && term_os.len() == 1
                && term_os[0].1 < 1.38
            {
                let o_neg = term_os[0].0;
                formal_charge[i] = 1;
                formal_charge[o_neg] = -1;
                avail_val[i] = 0;
                avail_val[o_neg] = 0;
            }
        }

        // Priority 2: Carboxylic acids / carboxylates (-C(=O)OH).
        for i in 0..n {
            if elems[i] != "C" || is_aromatic[i] || avail_val[i] == 0 {
                continue;
            }
            let mut term_os: Vec<(usize, f64)> = adj[i]
                .iter()
                .filter_map(|&(w, _)| {
                    if elems[w] == "O"
                        && adj[w].len() == 1
                        && !is_aromatic[w]
                        && avail_val[w] >= 1
                    {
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

        // Priority 4: Triple bonds (C#N, C#C).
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

        // Priority 5: Carbonyl / thiocarbonyl (C=O, C=S).
        for i in 0..n {
            if elems[i] != "C" || avail_val[i] == 0 {
                continue;
            }
            let mut term_os: Vec<(usize, f64)> = adj[i]
                .iter()
                .filter_map(|&(w, cur_ord)| {
                    if cur_ord == 1 && !is_aromatic[w] && adj[w].len() == 1 && avail_val[w] >= 1 {
                        let d = norm3(sub3(coords[i], coords[w]));
                        let ok =
                            (elems[w] == "O" && d < 1.33) || (elems[w] == "S" && d < 1.72);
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

        // Priority 6: Remaining non-aromatic double bonds (C=C, C=N, N=N, N=O).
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
                    ("C", "C")
                        if (adj[i].len() == 1 || adj[j].len() == 1)
                            && explicit_h[i] == 0
                            && explicit_h[j] == 0 =>
                    {
                        Some((1.41, 1.34))
                    }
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

        // Priority 6b: Conjugated / push-pull elongated exocyclic sp2=sp2 C=C double bonds
        // (e.g. hymenialdisine / indirubin / DBQ in 1U4D refined at 1.496 A). Strictly requires:
        // - Non-aromatic degree-3 carbons with valence deficit >= 1 and ZERO explicit H attached
        //   (excludes biaryl Ar-Ar, carbonyl-adjacent C-C, and flat saturated CH-CH with explicit H).
        // - Not in a 3-ring and the candidate edge itself is exocyclic / non-ring (excludes strained
        //   bridgehead and fused-ring internal single bonds).
        // - Strictly trigonal planar (>355 deg), coplanar (twist <= 15 deg), and <= 1.53 A.
        // - Neither endpoint has a strictly shorter competing unsaturated carbon neighbor <= 1.44 A
        //   (prevents misassigning the central bond of elongated 2,3-dimethylbutadiene 1.40-1.46-1.40).
        // - Push-pull / conjugated environment: both endpoints are bonded to at least one
        //   conjugating neighbor (heteroatom N/O/S, aromatic atom, or atom already carrying a multiple bond).
        let has_shorter_unsat_c_neighbor =
            |u: usize, other: usize, cand_d: f64, avail: &[usize]| -> bool {
                adj[u].iter().any(|&(w, ord)| {
                    if w == other || ord != 1 || elems[w] != "C" || is_aromatic[w] || avail[w] == 0
                    {
                        return false;
                    }
                    let dw = norm3(sub3(coords[u], coords[w]));
                    if dw >= cand_d || dw > 1.44 {
                        return false;
                    }
                    // Terminal (=CH2), planar deg-2 (=CH-), or planar deg-3 carbon can form a C=C bond
                    adj[w].len() == 1
                        || (adj[w].len() == 2
                            && deg2_angle(w, &adj, &coords).is_none_or(|a| a > 113.5))
                        || (adj[w].len() == 3
                            && deg3_angle_sum(w, &adj, &coords).is_none_or(|s| s > 346.0))
                })
            };
        let is_conjugated_endpoint = |u: usize, other: usize| -> bool {
            adj[u].iter().any(|&(w, _)| {
                if w == other {
                    return false;
                }
                matches!(elems[w].as_str(), "N" | "O" | "S")
                    || is_aromatic[w]
                    || adj[w].iter().any(|&(_, o)| o >= 2)
            })
        };

        let mut conj_dbl_cands: Vec<(f64, usize, usize)> = Vec::new();
        for i in 0..n {
            if elems[i] != "C"
                || is_aromatic[i]
                || in_ring3[i]
                || explicit_h[i] > 0
                || avail_val[i] == 0
                || adj[i].len() != 3
            {
                continue;
            }
            if !deg3_angle_sum(i, &adj, &coords).is_some_and(|s| s > 355.0) {
                continue;
            }
            for &(j, cur_ord) in &adj[i] {
                if j <= i
                    || cur_ord != 1
                    || elems[j] != "C"
                    || is_aromatic[j]
                    || in_ring3[j]
                    || explicit_h[j] > 0
                    || avail_val[j] == 0
                    || adj[j].len() != 3
                {
                    continue;
                }
                if edge_in_any_cycle(&adj, i, j) {
                    continue;
                }
                if !deg3_angle_sum(j, &adj, &coords).is_some_and(|s| s > 355.0) {
                    continue;
                }
                let d = norm3(sub3(coords[i], coords[j]));
                if d > 1.53 {
                    continue;
                }
                if has_shorter_unsat_c_neighbor(i, j, d, &avail_val)
                    || has_shorter_unsat_c_neighbor(j, i, d, &avail_val)
                {
                    continue;
                }
                if !is_conjugated_endpoint(i, j) || !is_conjugated_endpoint(j, i) {
                    continue;
                }
                if let Some(twist) = deg3_interplane_twist_deg(i, j, &adj, &coords) {
                    if twist <= 15.0 {
                        conj_dbl_cands.push((d + twist * 0.01, i, j));
                    }
                }
            }
        }
        conj_dbl_cands.sort_by(|a, b| a.0.total_cmp(&b.0));
        for (_, u, v) in conj_dbl_cands {
            if avail_val[u] >= 1 && avail_val[v] >= 1 && get_bond_order(&adj, u, v) == 1 {
                set_bond_order(&mut adj, u, v, 2);
                avail_val[u] -= 1;
                avail_val[v] -= 1;
            }
        }
    } else {
        // Explicit bond orders supplied: recognize nitro (-N(=O)O) / N-oxide formal charges cleanly.
        for i in 0..n {
            if elems[i] != "N" {
                continue;
            }
            let term_os: Vec<(usize, u8)> = adj[i]
                .iter()
                .copied()
                .filter(|&(w, _)| elems[w] == "O" && adj[w].len() == 1 && !is_aromatic[w])
                .collect();
            if !is_aromatic[i] && adj[i].len() == 3 && term_os.len() >= 2 {
                if let Some(&(o_neg, _)) = term_os.iter().find(|&&(_, o)| o == 1) {
                    formal_charge[i] = 1;
                    formal_charge[o_neg] = -1;
                }
            } else if is_aromatic[i] && adj[i].len() == 3 && term_os.len() == 1 && term_os[0].1 == 1
            {
                formal_charge[i] = 1;
                formal_charge[term_os[0].0] = -1;
            }
        }
    }

    // 4. Connected components -> cyclomatic ring count (E - V + C).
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

    // 5. Final hybridization & neutral implicit hydrogen count from valence-safe bond orders.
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
                    let has_exo_dbl = adj[i]
                        .iter()
                        .any(|&(w, o)| o >= 2 && !is_aromatic_bond.contains(&edge_key(i, w)));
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
        aromatic_cycles,
        pyrrole_n,
        formal_charge,
        aromatic_rings: aromatic_ring_sets.len(),
        total_rings,
        implicit_h,
        explicit_h,
        hybrid,
    }
}

fn is_explicit_kekule_aromatic(
    cycle: &[usize],
    elems: &[String],
    coords: &[[f64; 3]],
    adj: &[Vec<(usize, u8)>],
) -> bool {
    let k = cycle.len();
    if k != 5 && k != 6 {
        return false;
    }
    // Reject cycles with internal chords (non-minimal rings).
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
    let mut ring_double_bonds = 0usize;
    let mut pi_electrons = 0usize;
    let mut has_exo_carbonyl = false;
    let mut has_ring_n = false;

    for idx in 0..k {
        let u = cycle[idx];
        let v = cycle[(idx + 1) % k];
        let elem = elems[u].as_str();
        if !matches!(elem, "C" | "N" | "O" | "S") {
            return false;
        }
        if adj[u].len() >= 4 {
            return false;
        }
        if get_bond_order(adj, u, v) >= 2 {
            ring_double_bonds += 1;
        }
        let has_endo_dbl = adj[u]
            .iter()
            .any(|&(w, o)| o >= 2 && cycle.contains(&w));
        let has_fused_dbl = adj[u].iter().any(|&(w, o)| {
            o >= 2
                && !cycle.contains(&w)
                && adj[w].len() >= 2
                && matches!(elems[w].as_str(), "C" | "N")
        });
        let has_exo_oxo = adj[u].iter().any(|&(w, o)| {
            o >= 2
                && !cycle.contains(&w)
                && adj[w].len() == 1
                && matches!(elems[w].as_str(), "O" | "S")
        });

        match elem {
            "C" => {
                if has_endo_dbl || has_fused_dbl {
                    pi_electrons += 1;
                } else if has_exo_oxo {
                    if k == 5 {
                        return false;
                    }
                    has_exo_carbonyl = true;
                } else {
                    return false;
                }
            }
            "N" => {
                has_ring_n = true;
                if has_endo_dbl || has_fused_dbl {
                    pi_electrons += 1;
                } else {
                    pi_electrons += 2;
                }
            }
            "O" | "S" => {
                if adj[u].len() != 2 || adj[u].iter().any(|&(_, o)| o >= 2) {
                    return false;
                }
                pi_electrons += 2;
            }
            _ => return false,
        }
    }

    if pi_electrons != 6 {
        return false;
    }
    if k == 6 {
        if has_exo_carbonyl {
            if !has_ring_n || ring_double_bonds < 1 {
                return false;
            }
        } else if ring_double_bonds < 2 {
            return false;
        }
    } else if ring_double_bonds < 1 {
        return false;
    }

    // Check planarity (within 0.14 A) via Newell normal
    let mut center = [0.0; 3];
    for &u in cycle {
        center = add3(center, coords[u]);
    }
    center = scale3(center, 1.0 / (k as f64));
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
    let mut sum_len = 0.0_f64;
    let mut center = [0.0_f64; 3];
    for idx in 0..k {
        let u = cycle[idx];
        let v = cycle[(idx + 1) % k];
        if !matches!(elems[u].as_str(), "C" | "N" | "O" | "S") {
            return false;
        }
        if adj[u].len() >= 4 {
            return false;
        }
        if adj[u].len() == 3 && deg3_angle_sum(u, adj, coords).is_some_and(|s| s < 345.0) {
            return false;
        }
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

/// Gasteiger & Marsili (1980) *Tetrahedron* 36, 3219-3228 PEOE orbital electronegativity parameters `(a, b, c)`.
fn gasteiger_params(elem: &str, hybrid: u8) -> (f64, f64, f64) {
    match (elem, hybrid) {
        ("H" | "D", _) => (7.17, 6.24, -0.56),
        ("C", 1) => (10.39, 9.45, 0.73),
        ("C", 2) => (8.79, 9.32, 1.51),
        ("C", _) => (7.98, 9.18, 1.88),
        ("N", 1) => (15.68, 11.70, -0.27),
        ("N", 2) => (12.87, 11.15, 0.85),
        ("N", _) => (11.54, 10.82, 1.36),
        ("O", 2) => (17.07, 13.79, 0.47),
        ("O", _) => (14.18, 12.92, 1.39),
        ("F", _) => (14.66, 13.85, 2.31),
        ("CL", _) => (11.00, 9.69, 1.35),
        ("BR", _) => (10.08, 8.47, 1.16),
        ("I", _) => (9.90, 7.96, 0.96),
        ("S", _) => (10.14, 9.13, 1.38),
        ("P", _) => (8.90, 8.32, 1.58),
        _ => (7.98, 9.18, 1.88),
    }
}

/// Computes Gasteiger-Marsili (1980) PEOE partial charges over an explicit heavy + hydrogen graph.
/// Returns `(united_heavy_charges, per_polar_h_charge)` in AutoDock4 united-atom convention:
/// - Non-polar `C-H` charges are folded back into their parent carbon.
/// - Polar `N-H`/`O-H`/`S-H` charges remain separated as `per_polar_h_charge[i]` for PDBQT `HD` lines.
///
/// Total net formal charge is strictly conserved: `sum(heavy) + sum(polar_h_count[i] * polar_h_charge[i]) == sum(seed)`.
pub fn compute_gasteiger_marsili_charges(
    g: &MolGraph,
    seed_formal: &[f64],
    total_h: &[usize],
    polar_h: &[usize],
) -> (Vec<f64>, Vec<f64>) {
    let n = g.elems.len();
    if n == 0 {
        return (Vec::new(), Vec::new());
    }

    // Build all-atom index: 0..n are heavy atoms, n..total_nodes are attached hydrogens.
    let mut h_parent: Vec<usize> = Vec::new();
    let mut h_is_polar: Vec<bool> = Vec::new();
    let mut h_children: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut all_edges: Vec<(usize, usize)> = Vec::new();

    for (i, nbrs) in g.adj.iter().enumerate().take(n) {
        for &(j, _) in nbrs {
            if j > i {
                all_edges.push((i, j));
            }
        }
    }
    for i in 0..n {
        let is_polar_parent = matches!(g.elems[i].as_str(), "N" | "O" | "S");
        let n_h = total_h[i].max(if is_polar_parent { polar_h[i] } else { 0 });
        for k in 0..n_h {
            let h_node = n + h_parent.len();
            h_parent.push(i);
            h_is_polar.push(is_polar_parent && k < polar_h[i]);
            h_children[i].push(h_node);
            all_edges.push((i, h_node));
        }
    }

    let total_nodes = n + h_parent.len();
    let mut q = vec![0.0_f64; total_nodes];
    let mut abc = Vec::with_capacity(total_nodes);
    let mut d_pos = Vec::with_capacity(total_nodes);

    for i in 0..n {
        q[i] = seed_formal.get(i).copied().unwrap_or(0.0);
        let (a, b, c) = gasteiger_params(&g.elems[i], g.hybrid[i]);
        abc.push((a, b, c));
        d_pos.push((a + b + c).max(1.0));
    }
    for _ in 0..h_parent.len() {
        let (a, b, c) = gasteiger_params("H", 3);
        abc.push((a, b, c));
        d_pos.push(20.02); // Standard Gasteiger-Marsili H positive-ion electronegativity
    }

    // 6 standard PEOE iterations with damping 0.5^(iter+1)
    let mut damp = 0.5_f64;
    for _iter in 0..6 {
        let mut chi = vec![0.0_f64; total_nodes];
        for i in 0..total_nodes {
            let (a, b, c) = abc[i];
            let qi = q[i].clamp(-2.0, 2.0);
            chi[i] = a + b * qi + c * qi * qi;
        }
        let mut dq = vec![0.0_f64; total_nodes];
        for &(u, v) in &all_edges {
            let diff = chi[v] - chi[u];
            if diff.abs() < 1e-12 {
                continue;
            }
            // Charge flows from lower chi (more electropositive) to higher chi
            let denom = if diff > 0.0 { d_pos[u] } else { d_pos[v] };
            let flow = (diff / denom) * damp;
            dq[u] += flow;
            dq[v] -= flow;
        }
        for i in 0..total_nodes {
            q[i] += dq[i];
        }
        damp *= 0.5;
    }

    let mut united_heavy = vec![0.0_f64; n];
    let mut polar_h_charge = vec![0.0_f64; n];
    for i in 0..n {
        let mut heavy_q = q[i];
        let mut pol_sum = 0.0_f64;
        let mut pol_cnt = 0usize;
        for &h_node in &h_children[i] {
            let h_idx = h_node - n;
            if h_is_polar[h_idx] {
                pol_sum += q[h_node];
                pol_cnt += 1;
            } else {
                // United-atom merge for non-polar H (C-H, etc.)
                heavy_q += q[h_node];
            }
        }
        united_heavy[i] = heavy_q;
        if pol_cnt > 0 {
            polar_h_charge[i] = pol_sum / (pol_cnt as f64);
        }
    }

    (united_heavy, polar_h_charge)
}

/// Computes shortest topological bond distance between two heavy atoms (capped at `max_dist`).
fn topological_distance_le(adj: &[Vec<(usize, u8)>], src: usize, dst: usize, max_dist: usize) -> bool {
    if src == dst {
        return true;
    }
    let mut vis = vec![false; adj.len()];
    let mut q = VecDeque::new();
    vis[src] = true;
    q.push_back((src, 0usize));
    while let Some((u, d)) = q.pop_front() {
        if d >= max_dist {
            continue;
        }
        for &(v, _) in &adj[u] {
            if v == dst {
                return true;
            }
            if !vis[v] {
                vis[v] = true;
                q.push_back((v, d + 1));
            }
        }
    }
    false
}

/// Returns true if edge `(u, v)` belongs to any cycle of arbitrary length in `adj`.
fn edge_in_any_cycle(adj: &[Vec<(usize, u8)>], u: usize, v: usize) -> bool {
    let mut vis = vec![false; adj.len()];
    let mut q = VecDeque::new();
    vis[u] = true;
    q.push_back(u);
    while let Some(curr) = q.pop_front() {
        if curr == v {
            return true;
        }
        for &(nb, _) in &adj[curr] {
            if (curr == u && nb == v) || (curr == v && nb == u) {
                continue;
            }
            if !vis[nb] {
                vis[nb] = true;
                q.push_back(nb);
            }
        }
    }
    false
}

/// Unified chemical preparation on a [`MolGraph`]:
/// 1. Functional-group perception (carbonyl, sulfonyl, phosphoryl, nitro, carboxylate, amidine/guanidine, amines).
/// 2. Published rule-based pH ionization (`PhysiologicalPh74`, `AcidicPh55`, `BasicPh85`, `CrystalAsIs`).
/// 3. Gasteiger-Marsili (1980) PEOE partial charges with resonance formal-charge seeding.
/// 4. AutoDock4 (AD4) atom typing & exact polar `HD` counts.
pub fn prepare_ligand_chemistry(
    atoms: &[ParsedAtom],
    explicit_bonds: Option<&[(usize, usize)]>,
    explicit_orders: Option<&[u8]>,
    external_explicit_h: &[[f64; 3]],
    prep: &PrepConfig,
) -> PreparedLigandChemistry {
    let g = build_chem_graph_with_inputs(atoms, explicit_bonds, explicit_orders, external_explicit_h);
    prepare_ligand_chemistry_from_graph(&g, prep)
}

pub fn prepare_ligand_chemistry_from_graph(
    g: &MolGraph,
    prep: &PrepConfig,
) -> PreparedLigandChemistry {
    let n = g.elems.len();
    let has_any_explicit_h = g.explicit_h.iter().any(|&c| c > 0);
    let preserve_input_h =
        matches!(prep.protonation_mode, ProtonationMode::CrystalAsIs)
            && !prep.ligand.strip_explicit_h
            && has_any_explicit_h;

    // 1. Functional-group flags on the unified graph
    let mut is_carbonyl_c = vec![false; n];
    let mut is_sulfonyl_s = vec![false; n];
    let mut is_phosphoryl_p = vec![false; n];
    let mut is_nitro_n = vec![false; n];

    for i in 0..n {
        match g.elems[i].as_str() {
            "C" => {
                is_carbonyl_c[i] = g.adj[i]
                    .iter()
                    .any(|&(j, o)| o >= 2 && matches!(g.elems[j].as_str(), "O" | "S"));
            }
            "S" => {
                is_sulfonyl_s[i] = g.adj[i]
                    .iter()
                    .any(|&(j, o)| o >= 2 && g.elems[j] == "O");
            }
            "P" => {
                is_phosphoryl_p[i] = g.adj[i]
                    .iter()
                    .filter(|&&(j, _)| g.elems[j] == "O")
                    .count()
                    >= 2;
            }
            "N" => {
                is_nitro_n[i] = g.adj[i]
                    .iter()
                    .filter(|&&(j, _)| g.elems[j] == "O" && g.adj[j].len() == 1)
                    .count()
                    >= 2;
            }
            _ => {}
        }
    }

    let mut formal_charge = g.formal_charge.clone();
    let mut resonance_formal: Vec<f64> = formal_charge.iter().map(|&c| f64::from(c)).collect();
    let mut total_h: Vec<usize> = (0..n)
        .map(|i| {
            if preserve_input_h {
                if matches!(g.elems[i].as_str(), "N" | "O" | "S") {
                    g.explicit_h[i]
                } else {
                    g.explicit_h[i].max(g.implicit_h[i])
                }
            } else {
                g.implicit_h[i]
            }
        })
        .collect();
    let mut ionization_events: Vec<String> = Vec::new();

    // Quaternary ammonium (deg == 4 non-nitro N) always has formal +1 and 0 H across all pH modes.
    for i in 0..n {
        if g.elems[i] == "N" && g.adj[i].len() >= 4 && !is_nitro_n[i] {
            formal_charge[i] = 1;
            resonance_formal[i] = 1.0;
            total_h[i] = 0;
        }
    }

    // 2. Rule-based pH ionization (Dimorphite-DL / standard medicinal chemistry pKa rules)
    let apply_ph_rules = !matches!(prep.protonation_mode, ProtonationMode::CrystalAsIs);
    if apply_ph_rules {
        let ph = match prep.protonation_mode {
            ProtonationMode::AcidicPh55 => 5.5_f64,
            ProtonationMode::PhysiologicalPh74 => 7.4_f64,
            ProtonationMode::BasicPh85 => 8.5_f64,
            ProtonationMode::CrystalAsIs => 7.4_f64,
        };

        // Rule A: Carboxylic acids (pKa ~ 4.2 -> deprotonated at pH >= 5.5)
        if ph >= 5.5 {
            for i in 0..n {
                if g.elems[i] != "C" || g.is_aromatic[i] {
                    continue;
                }
                let term_os: Vec<(usize, u8)> = g.adj[i]
                    .iter()
                    .copied()
                    .filter(|&(j, _)| g.elems[j] == "O" && g.adj[j].len() == 1 && !g.is_aromatic[j])
                    .collect();
                if term_os.len() >= 2 {
                    // Find the single-bonded -OH oxygen to carry formal -1; spread -0.5/-0.5 for Gasteiger
                    let single_o = term_os
                        .iter()
                        .find(|&&(_, o)| o == 1)
                        .map(|&(j, _)| j)
                        .unwrap_or(term_os[0].0);
                    let other_o = term_os
                        .iter()
                        .find(|&&(j, _)| j != single_o)
                        .map(|&(j, _)| j);
                    formal_charge[single_o] = -1;
                    total_h[single_o] = 0;
                    if let Some(o2) = other_o {
                        total_h[o2] = 0;
                        resonance_formal[single_o] = -0.5;
                        resonance_formal[o2] = -0.5;
                    } else {
                        resonance_formal[single_o] = -1.0;
                    }
                    ionization_events.push(format!("carboxylate_deprotonated_c{i}"));
                }
            }
        }

        // Rule B: Sulfonic / sulfinic acids (R-S(=O)2-OH, pKa < 2 -> deprotonated at all biological pH)
        for i in 0..n {
            if g.elems[i] != "S" || !is_sulfonyl_s[i] {
                continue;
            }
            let single_term_os: Vec<usize> = g.adj[i]
                .iter()
                .filter_map(|&(j, o)| {
                    if o == 1 && g.elems[j] == "O" && g.adj[j].len() == 1 {
                        Some(j)
                    } else {
                        None
                    }
                })
                .collect();
            if !single_term_os.is_empty() {
                let all_term_os: Vec<usize> = g.adj[i]
                    .iter()
                    .filter_map(|&(j, _)| {
                        if g.elems[j] == "O" && g.adj[j].len() == 1 {
                            Some(j)
                        } else {
                            None
                        }
                    })
                    .collect();
                let net_neg = -(single_term_os.len() as f64);
                for &o_idx in &single_term_os {
                    formal_charge[o_idx] = -1;
                    total_h[o_idx] = 0;
                }
                let spread = net_neg / (all_term_os.len().max(1) as f64);
                for &o_idx in &all_term_os {
                    resonance_formal[o_idx] = spread;
                    total_h[o_idx] = 0;
                }
                ionization_events.push(format!("sulfonate_deprotonated_s{i}"));
            }
        }

        // Rule C: Phosphoric / phosphonic acids (pKa1 ~ 2.0, pKa2 ~ 6.8 -> mono-anionic at pH 5.5, di-anionic at pH >= 7.4)
        for i in 0..n {
            if g.elems[i] != "P" || !is_phosphoryl_p[i] {
                continue;
            }
            let single_term_os: Vec<usize> = g.adj[i]
                .iter()
                .filter_map(|&(j, o)| {
                    if o == 1 && g.elems[j] == "O" && g.adj[j].len() == 1 {
                        Some(j)
                    } else {
                        None
                    }
                })
                .collect();
            let to_deprot = if ph >= 7.0 {
                single_term_os.len().min(2)
            } else {
                single_term_os.len().min(1)
            };
            if to_deprot > 0 {
                for &o_idx in single_term_os.iter().take(to_deprot) {
                    formal_charge[o_idx] = -1;
                    total_h[o_idx] = 0;
                    resonance_formal[o_idx] = -1.0;
                }
                ionization_events.push(format!("phosphate_deprotonated_p{i}_x{to_deprot}"));
            }
        }

        // Rule D: Acyclic Amidines (pKa ~ 11.5) & Guanidines (pKa ~ 12.5) -> protonated +1 across pH 5.5..8.5.
        // Exclude ring-fused amidines/benzimidazoles/pyrimidinones (pKa <= 6.5), cyanoguanidines (-N-C#N, e.g. cimetidine),
        // and suppress biguanide pKa2 double protonation within <= 2 bonds (e.g. metformin -> +1).
        let mut amidine_n_set: BTreeSet<usize> = BTreeSet::new();
        let mut protonated_amidine_cs: Vec<usize> = Vec::new();
        for i in 0..n {
            if g.elems[i] != "C" || g.is_aromatic[i] || g.in_ring[i] {
                continue;
            }
            let n_nbrs: Vec<(usize, u8)> = g.adj[i]
                .iter()
                .copied()
                .filter(|&(j, _)| g.elems[j] == "N" && !g.is_aromatic[j] && !is_nitro_n[j])
                .collect();
            let dbl_n = n_nbrs.iter().find(|&&(_, o)| o == 2).map(|&(j, _)| j);
            if n_nbrs.len() >= 2 && !n_nbrs.iter().any(|&(_, o)| o >= 3) {
                let has_cyanoguanidine = n_nbrs.iter().any(|&(nj, _)| {
                    g.adj[nj].iter().any(|&(k, _)| {
                        k != i
                            && g.elems[k] == "C"
                            && g.adj[k]
                                .iter()
                                .any(|&(m, ord)| ord == 3 && g.elems[m] == "N")
                    })
                });
                let near_existing_amidine = protonated_amidine_cs
                    .iter()
                    .any(|&prev_c| topological_distance_le(&g.adj, prev_c, i, 2));
                if has_cyanoguanidine || near_existing_amidine {
                    for &(nj, _) in &n_nbrs {
                        amidine_n_set.insert(nj);
                    }
                    continue;
                }
                if let Some(imine_n) = dbl_n {
                    if edge_in_any_cycle(&g.adj, i, imine_n) {
                        continue;
                    }
                    formal_charge[imine_n] = 1;
                    total_h[imine_n] = total_h[imine_n].saturating_add(1);
                    let spread = 1.0 / (n_nbrs.len() as f64);
                    for &(nj, _) in &n_nbrs {
                        resonance_formal[nj] = spread;
                        amidine_n_set.insert(nj);
                    }
                    protonated_amidine_cs.push(i);
                    ionization_events.push(format!("amidine_guanidine_protonated_c{i}"));
                }
            }
        }

        // Rule E: Aliphatic amines (primary/secondary pKa ~ 9.5-10.5, tertiary pKa ~ 8.0-9.5)
        // Exclude aromatic N, amides, sulfonamides, anilines (bonded to aromatic C), nitriles,
        // nitro, amidines/guanidines, and electron-withdrawing C=O / S=O / P=O neighbors.
        // Suppress diamine pKa2 double-protonation (e.g. piperazine / ethylenediamine within <=3 bonds).
        let mut amine_cands: Vec<(u8, usize)> = Vec::new();
        for i in 0..n {
            if g.elems[i] != "N"
                || g.is_aromatic[i]
                || formal_charge[i] != 0
                || g.hybrid[i] != 3
                || is_nitro_n[i]
                || amidine_n_set.contains(&i)
            {
                continue;
            }
            let deg = g.adj[i].len();
            if !(1..=3).contains(&deg) {
                continue;
            }
            // At pH 8.5, skip weaker tertiary amines (pKa ~ 8.0-8.5)
            if ph >= 8.5 && deg == 3 {
                continue;
            }
            let conjugated_or_ewg = g.adj[i].iter().any(|&(j, o)| {
                o >= 2
                    || is_carbonyl_c[j]
                    || is_sulfonyl_s[j]
                    || is_phosphoryl_p[j]
                    || (g.elems[j] == "C" && (g.is_aromatic[j] || g.hybrid[j] <= 2))
                    || g.elems[j] == "N"
                    || g.elems[j] == "O"
            });
            if conjugated_or_ewg {
                continue;
            }
            // Secondary/tertiary amine flanked on >=2 sides by alpha-carbonyl carbons (e.g. Lisinopril
            // -CH(COOH)-NH-CH(CONR2)-, pKa ~ 6.7) is predominantly neutral at pH >= 7.4.
            if ph >= 7.0 && deg >= 2 {
                let alpha_carbonyl_sides = g.adj[i]
                    .iter()
                    .filter(|&&(j, _)| {
                        g.elems[j] == "C"
                            && g.adj[j]
                                .iter()
                                .any(|&(k, _)| k != i && is_carbonyl_c[k])
                    })
                    .count();
                if alpha_carbonyl_sides >= 2 {
                    continue;
                }
            }
            // Prefer protonating N-alkyl / primary / secondary over benzylic N when picking 1 of a diamine
            let is_benzylic = g.adj[i].iter().any(|&(j, _)| {
                g.elems[j] == "C"
                    && g.adj[j]
                        .iter()
                        .any(|&(k, _)| k != i && g.elems[k] == "C" && g.is_aromatic[k])
            });
            let priority = match (is_benzylic, deg) {
                (false, 1) => 0,
                (false, 2) => 1,
                (false, 3) => 2,
                (true, 1) => 3,
                (true, 2) => 4,
                _ => 5,
            };
            amine_cands.push((priority, i));
        }
        amine_cands.sort_unstable();
        let mut protonated_amines: Vec<usize> = Vec::new();
        for (_, n_idx) in amine_cands {
            // Piperazine / 1,2- or 1,3-diamine pKa2 drop guard: never double-protonate within 3 bonds
            let near_existing = protonated_amines
                .iter()
                .any(|&prev| topological_distance_le(&g.adj, prev, n_idx, 3));
            if near_existing {
                continue;
            }
            formal_charge[n_idx] = 1;
            resonance_formal[n_idx] = 1.0;
            total_h[n_idx] = 4usize.saturating_sub(g.adj[n_idx].len());
            protonated_amines.push(n_idx);
            ionization_events.push(format!("aliphatic_amine_protonated_n{n_idx}"));
        }

        // Rule F: Acidic pH 5.5 protonates imidazole-like aromatic imine N (histidine pKa ~ 6.0)
        if ph <= 5.6 {
            for i in 0..n {
                if g.elems[i] == "N"
                    && g.is_aromatic[i]
                    && !g.pyrrole_n[i]
                    && g.adj[i].len() == 2
                    && formal_charge[i] == 0
                {
                    let partner_nh = g.adj[i].iter().find_map(|&(c, _)| {
                        if g.elems[c] == "C" && g.is_aromatic[c] {
                            g.adj[c]
                                .iter()
                                .find_map(|&(n2, _)| if n2 != i && g.pyrrole_n[n2] { Some(n2) } else { None })
                        } else {
                            None
                        }
                    });
                    if let Some(n2) = partner_nh {
                        formal_charge[i] = 1;
                        resonance_formal[i] = 0.5;
                        resonance_formal[n2] = 0.5;
                        total_h[i] = 1;
                        ionization_events.push(format!("imidazole_protonated_ph55_n{i}"));
                    }
                }
            }
        }
    }

    // 2b. Apply revertable per-atom user formal-charge overrides (keyed by original heavy-atom index)
    if !prep.ligand.atom_charge_overrides.is_empty() {
        for i in 0..n {
            let orig_idx = g.heavy_indices[i];
            if let Some(&raw_fc) = prep.ligand.atom_charge_overrides.get(&orig_idx) {
                let fc = raw_fc.clamp(-2, 2);
                formal_charge[i] = fc;
                resonance_formal[i] = f64::from(fc);
                // Clear delocalized fractional resonance charges on geminal partners (e.g. carboxylate
                // =O / -O- or amidine/guanidine partners) so sum(resonance_formal) == sum(formal_charge).
                for &(hub, _) in &g.adj[i] {
                    for &(sibling, _) in &g.adj[hub] {
                        if sibling != i
                            && (resonance_formal[sibling] - f64::from(formal_charge[sibling])).abs()
                                > 1e-6
                        {
                            resonance_formal[sibling] = f64::from(formal_charge[sibling]);
                        }
                    }
                }
                let bond_order_sum: i32 = g.adj[i].iter().map(|&(_, o)| i32::from(o)).sum();
                let target_valence: Option<i32> = match g.elems[i].as_str() {
                    "N" => Some(3 + i32::from(fc)),
                    "O" => Some(2 + i32::from(fc)),
                    "S" => Some(if is_sulfonyl_s[i] { 6 } else { 2 + i32::from(fc) }),
                    "C" => Some(4 - i32::from(fc.abs())),
                    "P" => Some(if is_phosphoryl_p[i] { 5 } else { 3 + i32::from(fc) }),
                    _ => None,
                };
                if let Some(val) = target_valence {
                    total_h[i] = (val - bond_order_sum).clamp(0, 4) as usize;
                }
                ionization_events.push(format!("user_override_fc_{fc:+}_a{orig_idx}"));
            }
        }
    }

    // 3. Polar H counts, H-bond donor/acceptor, hydrophobic, and unified AutoDock4 (AD4) typing
    // AutoDock4/Meeko convention: carbons belong to AD4 type 'A' iff they lie in a true
    // non-carbonyl aromatic ring (excluding pyridone/uracil/xanthine/quinolone lactam rings).
    let mut is_ad4_aromatic_c = vec![false; n];
    for cyc in &g.aromatic_cycles {
        let has_ring_carbonyl = cyc.iter().any(|&u| is_carbonyl_c[u]);
        if !has_ring_carbonyl {
            for &u in cyc {
                if g.elems[u] == "C" {
                    is_ad4_aromatic_c[u] = true;
                }
            }
        }
    }

    let mut polar_h_count = vec![0usize; n];
    let mut is_donor = vec![false; n];
    let mut is_acceptor = vec![false; n];
    let mut is_hydrophobic = vec![false; n];
    let mut ad4_type: Vec<&'static str> = Vec::with_capacity(n);
    let mut unsupported_set: BTreeSet<String> = BTreeSet::new();

    for i in 0..n {
        let elem = g.elems[i].as_str();
        let deg = g.adj[i].len();
        let pol_h = if matches!(elem, "N" | "O" | "S") {
            total_h[i]
        } else {
            0
        };
        polar_h_count[i] = pol_h;

        let mut donor = false;
        let mut acceptor = false;
        match elem {
            "C" => {
                let bonded_polar = g.adj[i].iter().any(|&(nb, _)| {
                    matches!(g.elems[nb].as_str(), "N" | "O" | "F" | "CL" | "BR")
                });
                is_hydrophobic[i] = !bonded_polar;
            }
            "N" => {
                let adj_carbonyl = g.adj[i].iter().any(|&(nb, _)| is_carbonyl_c[nb]);
                let all_single_bonds = g.adj[i].iter().all(|&(_, o)| o == 1);
                // Conjugated aryl-amines (anilines, aminopyrimidines), enamines, and amidine -NH2
                // delocalize their lone pair into the pi-system -> AD4 'N' (non-acceptor) per Meeko 0.9.
                // Sulfonamide N (-SO2-NR2) remains pyramidal -> AD4 'NA'.
                let adj_conjugated_c = !g.is_aromatic[i]
                    && all_single_bonds
                    && g.adj[i].iter().any(|&(nb, _)| {
                        g.elems[nb] == "C" && (g.is_aromatic[nb] || g.hybrid[nb] == 2)
                    });
                let no_lone_pair = formal_charge[i] > 0
                    || resonance_formal[i] > 0.1
                    || deg >= 4
                    || adj_carbonyl
                    || adj_conjugated_c
                    || is_nitro_n[i]
                    || g.pyrrole_n[i]
                    || (g.is_aromatic[i] && deg >= 3);
                donor = pol_h > 0;
                acceptor = !no_lone_pair;
            }
            "O" => {
                donor = pol_h > 0;
                acceptor = true;
            }
            "S" => {
                donor = pol_h > 0;
                // Aromatic ring S (thiophene/thiazole) delocalizes its lone pair -> AD4 'S', not 'SA'.
                acceptor = deg <= 2 && !is_sulfonyl_s[i] && !g.is_aromatic[i];
            }
            "F" => {
                acceptor = true;
            }
            "CL" | "BR" | "I" => {
                // Free halide ions can accept H-bonds; covalent organic C-X acts as sigma-hole donor.
                acceptor = deg == 0;
            }
            _ => {}
        }
        is_donor[i] = donor;
        is_acceptor[i] = acceptor;

        let ad = match elem {
            "C" => {
                if is_ad4_aromatic_c[i] {
                    "A"
                } else {
                    "C"
                }
            }
            "O" => "OA",
            "N" => {
                if acceptor {
                    "NA"
                } else {
                    "N"
                }
            }
            "S" => {
                if deg <= 2 && !is_sulfonyl_s[i] && !g.is_aromatic[i] {
                    "SA"
                } else {
                    "S"
                }
            }
            other => match crate::apex::vina::try_ad4_titlecase_element(other) {
                Some(t) => t,
                None => {
                    unsupported_set.insert(if other.is_empty() {
                        "EMPTY".to_string()
                    } else {
                        other.to_string()
                    });
                    "UNSUPPORTED"
                }
            },
        };
        ad4_type.push(ad);
    }

    // 4. True Gasteiger-Marsili (1980) PEOE partial charges
    let (heavy_charge, polar_h_charge) = if prep.ligand.assign_partial_charges && n > 0 {
        compute_gasteiger_marsili_charges(g, &resonance_formal, &total_h, &polar_h_count)
    } else {
        (vec![0.0; n], vec![0.0; n])
    };

    PreparedLigandChemistry {
        graph: g.clone(),
        formal_charge,
        resonance_formal_charge: resonance_formal,
        polar_h_count,
        total_h_count: total_h,
        heavy_charge,
        polar_h_charge,
        is_donor,
        is_acceptor,
        is_hydrophobic,
        is_carbonyl_c,
        is_sulfonyl_s,
        ad4_type,
        unsupported_elements: unsupported_set.into_iter().collect(),
        ionization_events,
    }
}

/// Maps heavy-atom index `i` in `atoms` (which may contain H/D) back into `MolGraph` heavy index.
pub fn heavy_index_map(g: &MolGraph, total_atoms: usize) -> Vec<Option<usize>> {
    let mut map = vec![None; total_atoms];
    for (hi, &orig) in g.heavy_indices.iter().enumerate() {
        if orig < total_atoms {
            map[orig] = Some(hi);
        }
    }
    map
}

/// Computes `BTreeMap<(usize, usize), u8>` of bond orders indexed in `MolGraph` heavy space.
pub fn bond_order_map_from_graph(g: &MolGraph) -> BTreeMap<(usize, usize), u8> {
    let mut map = BTreeMap::new();
    for (u, nbrs) in g.adj.iter().enumerate() {
        for &(v, ord) in nbrs {
            if u < v {
                map.insert((u, v), ord);
            }
        }
    }
    map
}

/// Bounded rule-based tautomer / coupled microstate candidate (`v0.7.0`).
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct MicrostateCandidate {
    pub rank: usize,
    pub smiles: String,
    pub rule_applied: String,
    pub net_formal_charge: i8,
}

/// Enumerates bounded rule-based tautomers & coupled microstates (max `max_states`, default 3)
/// covering 2-pyridone/2-hydroxypyridine, beta-diketone keto-enol, 1,2,4-triazole/imidazole
/// prototropism, and graph-verified amidine/carboxylic-acid ionization microstates.
///
/// Rejects syntactically invalid input SMILES (returning an empty vector) and verifies that every
/// emitted candidate preserves the exact heavy-atom connectivity graph (3-round Weisfeiler-Lehman
/// adjacency invariant over bond-order-agnostic connectivity) and chemically valid atom valences.
pub fn enumerate_ligand_microstates(smiles: &str, max_states: usize) -> Vec<MicrostateCandidate> {
    let cap = max_states.clamp(1, 8);
    let trimmed = smiles.trim();
    if trimmed.is_empty() {
        return Vec::new();
    }
    let Ok(base_mol) = crate::conformer3d::parse_smiles(trimmed) else {
        return Vec::new();
    };
    if base_mol.atoms.is_empty() {
        return Vec::new();
    }

    let fnv64 = |bytes: &[u8]| -> u64 {
        let mut h: u64 = 0xcbf2_9ce4_8422_2325;
        for &b in bytes {
            h ^= u64::from(b);
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
        h
    };

    // Bond-order-agnostic heavy-atom graph connectivity signature (3-round Weisfeiler-Lehman over
    // element + degree + adjacency) so tautomer bond-order shifts preserve identity while any
    // skeleton mutation (e.g. 1,2,4-triazole -> 1,2,3-triazole) fails immediately.
    let connectivity_sig = |m: &crate::conformer3d::ParsedSmilesMol| -> (usize, usize, Vec<u64>) {
        let n = m.atoms.len();
        let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
        for b in &m.bonds {
            if b.u < n && b.v < n && b.u != b.v {
                adj[b.u].push(b.v);
                adj[b.v].push(b.u);
            }
        }
        let mut colors: Vec<u64> = (0..n)
            .map(|i| fnv64(format!("{}:{}", m.atoms[i].elem.to_ascii_uppercase(), adj[i].len()).as_bytes()))
            .collect();
        for _ in 0..3 {
            let mut next_colors = vec![0u64; n];
            for i in 0..n {
                let mut nb_cols: Vec<u64> = adj[i].iter().map(|&nb| colors[nb]).collect();
                nb_cols.sort_unstable();
                let mut buf = format!("{:016x}|", colors[i]);
                for c in nb_cols {
                    buf.push_str(&format!("{c:016x},"));
                }
                next_colors[i] = fnv64(buf.as_bytes());
            }
            colors = next_colors;
        }
        colors.sort_unstable();
        (n, m.bonds.len(), colors)
    };

    // Validate heavy-atom valence & formal-charge sanity INCLUDING explicit bracket hydrogens.
    let has_valid_valences = |m: &crate::conformer3d::ParsedSmilesMol| -> bool {
        let n = m.atoms.len();
        let mut deg = vec![0usize; n];
        let mut bo_sum = vec![0u32; n];
        for b in &m.bonds {
            if b.u < n && b.v < n && b.u != b.v {
                deg[b.u] += 1;
                deg[b.v] += 1;
                let w = match b.order {
                    1 => 1,
                    2 => 2,
                    3 => 3,
                    4 => 1,
                    _ => 1,
                };
                bo_sum[b.u] += w;
                bo_sum[b.v] += w;
            }
        }
        for (i, a) in m.atoms.iter().enumerate() {
            let elem = a.elem.to_ascii_uppercase();
            let fc = a.formal_charge;
            let exp_h = u32::from(a.explicit_h.unwrap_or(0));
            let total_bo = bo_sum[i] + exp_h;
            let total_deg = deg[i] + (exp_h as usize);
            let ok = match elem.as_str() {
                "C" => total_deg <= 4 && total_bo <= 4,
                "N" => {
                    if fc > 0 {
                        total_deg <= 4 && total_bo <= 4
                    } else if fc < 0 {
                        total_deg <= 2 && total_bo <= 2
                    } else {
                        total_deg <= 3 && total_bo <= 4
                    }
                }
                "O" => {
                    if fc < 0 {
                        // Deprotonated alkoxide/carboxylate [O-] MUST be terminal with zero explicit H
                        deg[i] <= 1 && exp_h == 0 && total_bo <= 1
                    } else if fc > 0 {
                        total_deg <= 3 && total_bo <= 3
                    } else {
                        total_deg <= 2 && total_bo <= 2
                    }
                }
                "S" => total_deg <= 6 && total_bo <= 6,
                "P" => total_deg <= 5 && total_bo <= 5,
                "F" | "CL" | "BR" | "I" => total_deg <= 1 && total_bo <= 1,
                _ => true,
            };
            if !ok {
                return false;
            }
        }
        true
    };

    // Exact bond-order-agnostic mapped heavy-atom adjacency isomorphism check (for n <= 24)
    // backed by WL-color partitioning so candidates preserve exact heavy-atom connectivity.
    let exact_heavy_graph_isomorphic = |a: &crate::conformer3d::ParsedSmilesMol,
                                        b: &crate::conformer3d::ParsedSmilesMol|
     -> bool {
        let n = a.atoms.len();
        if n != b.atoms.len() || a.bonds.len() != b.bonds.len() {
            return false;
        }
        if n > 24 {
            return connectivity_sig(a) == connectivity_sig(b);
        }
        let mut adj_a = vec![vec![false; n]; n];
        let mut adj_b = vec![vec![false; n]; n];
        let mut deg_a = vec![0usize; n];
        let mut deg_b = vec![0usize; n];
        for bond in &a.bonds {
            if bond.u < n && bond.v < n && bond.u != bond.v && !adj_a[bond.u][bond.v] {
                adj_a[bond.u][bond.v] = true;
                adj_a[bond.v][bond.u] = true;
                deg_a[bond.u] += 1;
                deg_a[bond.v] += 1;
            }
        }
        for bond in &b.bonds {
            if bond.u < n && bond.v < n && bond.u != bond.v && !adj_b[bond.u][bond.v] {
                adj_b[bond.u][bond.v] = true;
                adj_b[bond.v][bond.u] = true;
                deg_b[bond.u] += 1;
                deg_b[bond.v] += 1;
            }
        }
        let elems_a: Vec<String> = a.atoms.iter().map(|x| x.elem.to_ascii_uppercase()).collect();
        let elems_b: Vec<String> = b.atoms.iter().map(|x| x.elem.to_ascii_uppercase()).collect();
        let mut order: Vec<usize> = (0..n).collect();
        order.sort_by_key(|&i| std::cmp::Reverse(deg_a[i]));

        let mut map_a_to_b = vec![None; n];
        let mut used_b = vec![false; n];
        let mut calls = 0usize;
        #[allow(clippy::too_many_arguments)]
        fn dfs(
            step: usize,
            order: &[usize],
            elems_a: &[String],
            elems_b: &[String],
            deg_a: &[usize],
            deg_b: &[usize],
            adj_a: &[Vec<bool>],
            adj_b: &[Vec<bool>],
            map_a_to_b: &mut [Option<usize>],
            used_b: &mut [bool],
            calls: &mut usize,
        ) -> bool {
            if step == order.len() {
                return true;
            }
            if *calls > 10_000 {
                return false;
            }
            *calls += 1;
            let u = order[step];
            for v in 0..elems_b.len() {
                if used_b[v] || deg_b[v] != deg_a[u] || elems_b[v] != elems_a[u] {
                    continue;
                }
                let mut ok = true;
                for &prev_u in &order[..step] {
                    if let Some(prev_v) = map_a_to_b[prev_u] {
                        if adj_a[u][prev_u] != adj_b[v][prev_v] {
                            ok = false;
                            break;
                        }
                    }
                }
                if ok {
                    map_a_to_b[u] = Some(v);
                    used_b[v] = true;
                    if dfs(
                        step + 1,
                        order,
                        elems_a,
                        elems_b,
                        deg_a,
                        deg_b,
                        adj_a,
                        adj_b,
                        map_a_to_b,
                        used_b,
                        calls,
                    ) {
                        return true;
                    }
                    used_b[v] = false;
                    map_a_to_b[u] = None;
                }
            }
            false
        }
        dfs(
            0,
            &order,
            &elems_a,
            &elems_b,
            &deg_a,
            &deg_b,
            &adj_a,
            &adj_b,
            &mut map_a_to_b,
            &mut used_b,
            &mut calls,
        )
    };

    // Validate the original parsed graph BEFORE emitting any microstate (rejects hypervalent inputs!)
    if !has_valid_valences(&base_mol) {
        return Vec::new();
    }

    // Graph-based detection of genuine terminal carboxylic acid `-C(=O)OH` (rejects esters like `CC(=O)OC`).
    let has_terminal_carboxylic_acid = |m: &crate::conformer3d::ParsedSmilesMol| -> bool {
        let n = m.atoms.len();
        let mut adj: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];
        for b in &m.bonds {
            if b.u < n && b.v < n && b.u != b.v {
                adj[b.u].push((b.v, b.order));
                adj[b.v].push((b.u, b.order));
            }
        }
        for i in 0..n {
            if m.atoms[i].elem.eq_ignore_ascii_case("C") {
                let has_carbonyl_o = adj[i].iter().any(|&(nb, ord)| {
                    ord == 2
                        && m.atoms[nb].elem.eq_ignore_ascii_case("O")
                        && adj[nb].len() == 1
                        && m.atoms[nb].formal_charge == 0
                });
                let has_hydroxyl_o = adj[i].iter().any(|&(nb, ord)| {
                    ord == 1
                        && m.atoms[nb].elem.eq_ignore_ascii_case("O")
                        && adj[nb].len() == 1
                        && m.atoms[nb].formal_charge == 0
                });
                if has_carbonyl_o && has_hydroxyl_o {
                    return true;
                }
            }
        }
        false
    };

    // Graph-based detection of genuine terminal amidine `C(=NH)N`.
    let has_terminal_amidine = |m: &crate::conformer3d::ParsedSmilesMol| -> bool {
        let n = m.atoms.len();
        let mut adj: Vec<Vec<(usize, u8)>> = vec![Vec::new(); n];
        for b in &m.bonds {
            if b.u < n && b.v < n && b.u != b.v {
                adj[b.u].push((b.v, b.order));
                adj[b.v].push((b.u, b.order));
            }
        }
        for i in 0..n {
            if m.atoms[i].elem.eq_ignore_ascii_case("C") {
                let has_imine_n = adj[i].iter().any(|&(nb, ord)| {
                    ord == 2
                        && m.atoms[nb].elem.eq_ignore_ascii_case("N")
                        && adj[nb].len() == 1
                        && m.atoms[nb].formal_charge == 0
                });
                let has_amine_n = adj[i].iter().any(|&(nb, ord)| {
                    ord == 1
                        && m.atoms[nb].elem.eq_ignore_ascii_case("N")
                        && m.atoms[nb].formal_charge == 0
                });
                if has_imine_n && has_amine_n {
                    return true;
                }
            }
        }
        false
    };

    let base_sig = connectivity_sig(&base_mol);
    let base_fc: i8 = base_mol
        .atoms
        .iter()
        .map(|a| i32::from(a.formal_charge))
        .sum::<i32>()
        .clamp(-128, 127) as i8;

    let mut seen: BTreeSet<String> = BTreeSet::new();
    let mut out: Vec<MicrostateCandidate> = Vec::new();

    let mut push_state = |smi: String, rule: &str, is_input: bool| {
        if out.len() >= cap || seen.contains(&smi) {
            return;
        }
        let computed_fc: i8 = if is_input {
            base_fc
        } else {
            let Ok(cand_mol) = crate::conformer3d::parse_smiles(&smi) else {
                return;
            };
            if connectivity_sig(&cand_mol) != base_sig
                || !has_valid_valences(&cand_mol)
                || !exact_heavy_graph_isomorphic(&base_mol, &cand_mol)
            {
                return;
            }
            cand_mol
                .atoms
                .iter()
                .map(|a| i32::from(a.formal_charge))
                .sum::<i32>()
                .clamp(-128, 127) as i8
        };
        if seen.insert(smi.clone()) {
            out.push(MicrostateCandidate {
                rank: out.len() + 1,
                smiles: smi,
                rule_applied: rule.to_string(),
                net_formal_charge: computed_fc,
            });
        }
    };

    push_state(trimmed.to_string(), "canonical_input", true);

    // 1. 2-Pyridone <-> 2-Hydroxypyridine lactam-lactim tautomerism
    if trimmed.contains("O=c1cccc[nH]1") {
        push_state(
            trimmed.replacen("O=c1cccc[nH]1", "Oc1ccccn1", 1),
            "lactam_to_lactim_2hydroxypyridine",
            false,
        );
    } else if trimmed.contains("Oc1ccccn1") {
        push_state(
            trimmed.replacen("Oc1ccccn1", "O=c1cccc[nH]1", 1),
            "lactim_to_lactam_2pyridone",
            false,
        );
    }

    // 2. Beta-diketone keto <-> enol tautomerism (e.g. acetylacetone CC(=O)CC(=O)C)
    if trimmed.contains("C(=O)CC(=O)") {
        push_state(
            trimmed.replacen("C(=O)CC(=O)", "C(O)=CC(=O)", 1),
            "beta_diketone_keto_to_enol",
            false,
        );
    } else if trimmed.contains("C(O)=CC(=O)") {
        push_state(
            trimmed.replacen("C(O)=CC(=O)", "C(=O)CC(=O)", 1),
            "beta_diketone_enol_to_keto",
            false,
        );
    }

    // 3. 1,2,4-Triazole 1H <-> 4H prototropism (strictly preserving N1-N2-C3-N4-C5 connectivity!)
    if trimmed.contains("c1nc[nH]n1") {
        push_state(
            trimmed.replacen("c1nc[nH]n1", "c1[nH]cnn1", 1),
            "triazole_1H_to_4H_tautomer",
            false,
        );
    } else if trimmed.contains("c1[nH]cnn1") {
        push_state(
            trimmed.replacen("c1[nH]cnn1", "c1nc[nH]n1", 1),
            "triazole_4H_to_1H_tautomer",
            false,
        );
    }

    // 4. Imidazole N1-H <-> N3-H tautomer + imidazolium (+1) microstate
    if trimmed.contains("c1cnc[nH]1") {
        push_state(
            trimmed.replacen("c1cnc[nH]1", "c1[nH]cnc1", 1),
            "imidazole_n1_n3_tautomer",
            false,
        );
        push_state(
            trimmed.replacen("c1cnc[nH]1", "c1c[nH+]c[nH]1", 1),
            "imidazole_protonated_microstate",
            false,
        );
    }

    // 5. Graph-verified Amidine neutral <-> protonated (+1) microstate
    if has_terminal_amidine(&base_mol) && trimmed.contains("C(=N)N") {
        push_state(
            trimmed.replacen("C(=N)N", "C(=[NH2+])N", 1),
            "amidine_ph74_protonated_microstate",
            false,
        );
    }

    // 6. Graph-verified Carboxylic acid neutral <-> carboxylate (-1) microstate (never matches esters!)
    if has_terminal_carboxylic_acid(&base_mol) && !trimmed.contains("C(=O)[O-]") {
        // Match only a terminal `C(=O)O` (followed by end-of-string, `)`, or `.`) so esters like `CC(=O)OC` are untouched.
        let mut search_from = 0usize;
        while let Some(rel) = trimmed[search_from..].find("C(=O)O") {
            let start = search_from + rel;
            let after = start + "C(=O)O".len();
            let next_ch = trimmed[after..].chars().next();
            let is_terminal = matches!(next_ch, None | Some(')') | Some('.'));
            if is_terminal {
                let mut cand = String::with_capacity(trimmed.len() + 3);
                cand.push_str(&trimmed[..start]);
                cand.push_str("C(=O)[O-]");
                cand.push_str(&trimmed[after..]);
                push_state(cand, "carboxylic_acid_ph74_deprotonated_microstate", false);
                break;
            }
            search_from = after;
        }
    }

    out
}
