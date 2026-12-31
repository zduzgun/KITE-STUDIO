// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust Offline SMILES Parser & 3D Conformer Generator (`v0.5.0`, Zero-GPL).
//!
//! Pipeline:
//! 1. Full SMILES parser (organic subset, bracket atoms, isotopes, formal charges, `@`/`@@`
//!    tetrahedral chirality, `/` & `\` E/Z stereo bonds, multi-digit `%10` ring closures,
//!    disconnected fragments, and aromatic lowercase atoms).
//! 2. Exact MRV-backtracking Kekulizer for aromatic monocyclic & fused heterocycles
//!    (benzene, pyridine, pyrimidine, indole, purine, pteridine, thiazole, quinazoline).
//! 3. Crippen-Havel Distance Geometry: covalent bond/angle/ring/E-Z bounds matrix ->
//!    Floyd-Warshall triangle-inequality smoothing -> seeded `SplitMix64` sampling ->
//!    double-centered metric Gram matrix Jacobi eigendecomposition.
//! 4. Analytical-gradient L-BFGS (`m = 8`) geometric force-field relaxation:
//!    bond stretch, cosine angle bend (ring-size & fusion-bridgehead calibrated),
//!    `sp2`/aromatic out-of-plane & ring-cycle flatness, amide/alkene/E-Z torsions,
//!    tetrahedral chiral-volume enforcement (`@`/`@@`), and soft-core vdW clash removal.
//! 5. Ideal 3D explicit-hydrogen placement, canonical V2000 SDF serialization (`M  CHG`),
//!    and automatic internal Pose Trust verification.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use kite_proto::{GenerateConformerRequest, GenerateConformerResponse, PoseTrustReport};

use crate::pose_trust::evaluate_pose_trust;
use crate::{CanonicalAtomId, CoreError, ParsedAtom};

const PI: f64 = std::f64::consts::PI;
const DEG: f64 = PI / 180.0;

#[derive(Debug, Clone)]
pub(crate) struct SmilesAtom {
    pub(crate) elem: String,
    pub(crate) aromatic: bool,
    pub(crate) formal_charge: i8,
    pub(crate) explicit_h: Option<u8>,
    chiral: i8, // -1 = '@', +1 = '@@', 0 = none
    /// Exact SMILES neighbor ordering for tetrahedral chirality (`usize::MAX` marks bracket H slot).
    smiles_order: Vec<usize>,
    implicit_h: usize,
    pub(crate) hybrid: u8, // 1=sp, 2=sp2, 3=sp3
}

#[derive(Debug, Clone, Copy)]
pub(crate) struct SmilesBond {
    pub(crate) u: usize,
    pub(crate) v: usize,
    pub(crate) order: u8, // 1, 2, 3
    pub(crate) aromatic: bool,
    /// Directional stereo tag along `u -> v`: +1 for '/', -1 for '\', 0 for none.
    ez_dir: i8,
}

#[derive(Debug, Clone)]
pub(crate) struct ParsedSmilesMol {
    pub(crate) atoms: Vec<SmilesAtom>,
    pub(crate) bonds: Vec<SmilesBond>,
    adj: Vec<Vec<(usize, u8, bool)>>, // (neighbor, order, aromatic)
    pub(crate) small_rings: Vec<Vec<usize>>, // cycles of length 3..=20
}

// ---------------------------------------------------------------------------
// Deterministic RNG (SplitMix64)
// ---------------------------------------------------------------------------

struct SplitMix64(u64);

impl SplitMix64 {
    fn new(seed: u64) -> Self {
        Self(seed.wrapping_add(0x9E37_79B9_7F4A_7C15))
    }

    fn next_u64(&mut self) -> u64 {
        self.0 = self.0.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.0;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    fn next_f64(&mut self) -> f64 {
        ((self.next_u64() >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
    }
}

// ---------------------------------------------------------------------------
// 3D Vector Math
// ---------------------------------------------------------------------------

#[inline]
fn add3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

#[inline]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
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
fn normalize3(a: [f64; 3]) -> [f64; 3] {
    let n = norm3(a);
    if n > 1e-12 {
        [a[0] / n, a[1] / n, a[2] / n]
    } else {
        [1.0, 0.0, 0.0]
    }
}

fn any_orthogonal(v: [f64; 3]) -> [f64; 3] {
    let u = normalize3(v);
    let cand = if u[0].abs() < 0.85 {
        [1.0, 0.0, 0.0]
    } else {
        [0.0, 1.0, 0.0]
    };
    normalize3(cross3(u, cand))
}

// ---------------------------------------------------------------------------
// 1. Full SMILES Parser & Kekulizer
// ---------------------------------------------------------------------------

fn parse_err(reason: impl Into<String>) -> CoreError {
    CoreError::Parse {
        id: "smiles".to_string(),
        reason: reason.into(),
    }
}

fn parse_bracket_atom(bytes: &[u8], pos: &mut usize) -> Result<SmilesAtom, CoreError> {
    if bytes.get(*pos) != Some(&b'[') {
        return Err(parse_err("expected '[' in SMILES"));
    }
    *pos += 1;
    // Skip optional isotope digits
    while *pos < bytes.len() && bytes[*pos].is_ascii_digit() {
        *pos += 1;
    }
    if *pos >= bytes.len() {
        return Err(parse_err("unterminated bracket atom in SMILES"));
    }

    let c0 = bytes[*pos] as char;
    let (elem, aromatic) = if c0.is_ascii_lowercase() {
        *pos += 1;
        let mut s = c0.to_ascii_uppercase().to_string();
        if *pos < bytes.len() {
            let c1 = bytes[*pos] as char;
            if (c0 == 's' && c1 == 'e') || (c0 == 'a' && c1 == 's') {
                s.push(c1);
                *pos += 1;
            }
        }
        (s, true)
    } else if c0.is_ascii_uppercase() {
        *pos += 1;
        let mut s = c0.to_string();
        if *pos < bytes.len() && (bytes[*pos] as char).is_ascii_lowercase() {
            s.push(bytes[*pos] as char);
            *pos += 1;
        }
        (s, false)
    } else {
        return Err(parse_err(format!(
            "invalid element start '{c0}' inside SMILES bracket at byte {}",
            *pos
        )));
    };

    // Optional chirality '@' or '@@'
    let mut chiral: i8 = 0;
    if bytes.get(*pos) == Some(&b'@') {
        *pos += 1;
        if bytes.get(*pos) == Some(&b'@') {
            *pos += 1;
            chiral = 1;
        } else {
            chiral = -1;
        }
    }

    // Optional explicit hydrogen count (H, H0..H9)
    let mut explicit_h: Option<u8> = Some(0);
    if bytes.get(*pos) == Some(&b'H') {
        *pos += 1;
        if *pos < bytes.len() && bytes[*pos].is_ascii_digit() {
            let d = bytes[*pos] - b'0';
            *pos += 1;
            explicit_h = Some(d);
        } else {
            explicit_h = Some(1);
        }
    }

    // Optional formal charge (+, ++, +2, -, --, -2)
    let mut formal_charge: i8 = 0;
    while *pos < bytes.len() && (bytes[*pos] == b'+' || bytes[*pos] == b'-') {
        let sign: i8 = if bytes[*pos] == b'+' { 1 } else { -1 };
        *pos += 1;
        if *pos < bytes.len() && bytes[*pos].is_ascii_digit() {
            let mut val: i32 = 0;
            while *pos < bytes.len() && bytes[*pos].is_ascii_digit() {
                val = val * 10 + i32::from(bytes[*pos] - b'0');
                *pos += 1;
            }
            formal_charge = formal_charge.saturating_add((sign as i32 * val).clamp(-4, 4) as i8);
        } else {
            formal_charge = formal_charge.saturating_add(sign);
        }
    }

    // Optional atom class :digits
    if bytes.get(*pos) == Some(&b':') {
        *pos += 1;
        while *pos < bytes.len() && bytes[*pos].is_ascii_digit() {
            *pos += 1;
        }
    }

    if bytes.get(*pos) != Some(&b']') {
        return Err(parse_err(format!(
            "expected ']' closing SMILES bracket at byte {}",
            *pos
        )));
    }
    *pos += 1;

    Ok(SmilesAtom {
        elem,
        aromatic,
        formal_charge,
        explicit_h,
        chiral,
        smiles_order: Vec::new(),
        implicit_h: 0,
        hybrid: 3,
    })
}

pub(crate) fn parse_smiles(raw_smiles: &str) -> Result<ParsedSmilesMol, CoreError> {
    let trimmed = raw_smiles.trim();
    if trimmed.is_empty() {
        return Err(parse_err("SMILES string is empty"));
    }
    // Strip optional whitespace-separated label (Daylight .smi format "<SMILES> <Label>")
    let smiles = trimmed.split_whitespace().next().unwrap_or(trimmed);
    let bytes = smiles.as_bytes();
    let mut pos = 0usize;

    let mut atoms: Vec<SmilesAtom> = Vec::new();
    let mut bonds: Vec<SmilesBond> = Vec::new();
    let mut stack: Vec<Option<usize>> = Vec::new();
    let mut prev_atom: Option<usize> = None;
    type PendingBond = (u8, bool, i8);
    let mut pending_bond: Option<PendingBond> = None; // (order, aromatic, ez_dir)
    // ring_num -> (atom_idx, pending_bond_opt, smiles_order_slot)
    let mut open_rings: BTreeMap<u16, (usize, Option<PendingBond>, usize)> = BTreeMap::new();

    while pos < bytes.len() {
        let ch = bytes[pos] as char;
        match ch {
            '(' => {
                stack.push(prev_atom);
                pos += 1;
            }
            ')' => {
                prev_atom = stack
                    .pop()
                    .ok_or_else(|| parse_err("unmatched ')' in SMILES"))?;
                pending_bond = None;
                pos += 1;
            }
            '.' => {
                prev_atom = None;
                pending_bond = None;
                pos += 1;
            }
            '-' => {
                pending_bond = Some((1, false, 0));
                pos += 1;
            }
            '=' => {
                pending_bond = Some((2, false, 0));
                pos += 1;
            }
            '#' => {
                pending_bond = Some((3, false, 0));
                pos += 1;
            }
            ':' => {
                pending_bond = Some((1, true, 0));
                pos += 1;
            }
            '/' => {
                pending_bond = Some((1, false, 1));
                pos += 1;
            }
            '\\' => {
                pending_bond = Some((1, false, -1));
                pos += 1;
            }
            '0'..='9' | '%' => {
                let cur = prev_atom.ok_or_else(|| {
                    parse_err(format!("ring digit without preceding atom at byte {pos}"))
                })?;
                let ring_id: u16 = if ch == '%' {
                    if pos + 2 >= bytes.len()
                        || !bytes[pos + 1].is_ascii_digit()
                        || !bytes[pos + 2].is_ascii_digit()
                    {
                        return Err(parse_err(format!(
                            "invalid two-digit ring closure at byte {pos}"
                        )));
                    }
                    let d = u16::from(bytes[pos + 1] - b'0') * 10
                        + u16::from(bytes[pos + 2] - b'0');
                    pos += 3;
                    d
                } else {
                    pos += 1;
                    u16::from(ch as u8 - b'0')
                };

                if let Some((open_idx, open_bond, open_slot)) = open_rings.remove(&ring_id) {
                    if open_idx == cur {
                        return Err(parse_err("self-loop ring closure in SMILES"));
                    }
                    // Normalize directional '/' / '\' markers to stored edge orientation `open_idx -> cur`:
                    // `open_bond` was written at `open_idx` (along `open_idx -> cur`), whereas
                    // `pending_bond` was written at `cur` (along `cur -> open_idx`), so its E/Z sign
                    // must be negated when stored as `open_idx -> cur`.
                    let (order, is_arom, ez_dir) = match (open_bond, pending_bond) {
                        (Some((oo, oa, oez)), Some((co, ca, cez))) => {
                            let norm_cez = -cez;
                            if oez != 0 && norm_cez != 0 && oez != norm_cez {
                                return Err(parse_err(
                                    "contradictory E/Z stereo bond directions at SMILES ring closure",
                                ));
                            }
                            if oo != co || oa != ca {
                                return Err(parse_err(
                                    "contradictory bond orders at SMILES ring closure",
                                ));
                            }
                            let ez = if oez != 0 { oez } else { norm_cez };
                            (oo, oa, ez)
                        }
                        (Some((oo, oa, oez)), None) => (oo, oa, oez),
                        (None, Some((co, ca, cez))) => (co, ca, -cez),
                        (None, None) => {
                            let both_arom = atoms[open_idx].aromatic && atoms[cur].aromatic;
                            (1, both_arom, 0)
                        }
                    };
                    bonds.push(SmilesBond {
                        u: open_idx,
                        v: cur,
                        order,
                        aromatic: is_arom,
                        ez_dir,
                    });
                    atoms[open_idx].smiles_order[open_slot] = cur;
                    atoms[cur].smiles_order.push(open_idx);
                } else {
                    let slot = atoms[cur].smiles_order.len();
                    atoms[cur].smiles_order.push(usize::MAX - 1);
                    open_rings.insert(ring_id, (cur, pending_bond, slot));
                }
                pending_bond = None;
            }
            '[' => {
                let mut atom = parse_bracket_atom(bytes, &mut pos)?;
                let idx = atoms.len();
                let h_slot_needed = atom.explicit_h.unwrap_or(0) == 1 && atom.chiral != 0;
                if let Some(p) = prev_atom {
                    atom.smiles_order.push(p);
                }
                if h_slot_needed {
                    atom.smiles_order.push(usize::MAX);
                }
                atoms.push(atom);
                if let Some(p) = prev_atom {
                    let (order, is_arom, ez_dir) = match pending_bond {
                        Some((o, a, ez)) => (o, a, ez),
                        None => {
                            let both_arom = atoms[p].aromatic && atoms[idx].aromatic;
                            (1, both_arom, 0)
                        }
                    };
                    bonds.push(SmilesBond {
                        u: p,
                        v: idx,
                        order,
                        aromatic: is_arom,
                        ez_dir,
                    });
                    atoms[p].smiles_order.push(idx);
                }
                prev_atom = Some(idx);
                pending_bond = None;
            }
            _ => {
                let (elem, aromatic) = if ch == 'C' && bytes.get(pos + 1) == Some(&b'l') {
                    pos += 2;
                    ("Cl".to_string(), false)
                } else if ch == 'B' && bytes.get(pos + 1) == Some(&b'r') {
                    pos += 2;
                    ("Br".to_string(), false)
                } else if matches!(ch, 'B' | 'C' | 'N' | 'O' | 'P' | 'S' | 'F' | 'I') {
                    pos += 1;
                    (ch.to_string(), false)
                } else if matches!(ch, 'b' | 'c' | 'n' | 'o' | 'p' | 's') {
                    pos += 1;
                    (ch.to_ascii_uppercase().to_string(), true)
                } else {
                    return Err(parse_err(format!(
                        "unexpected character '{ch}' in SMILES at byte {pos}"
                    )));
                };

                let mut atom = SmilesAtom {
                    elem,
                    aromatic,
                    formal_charge: 0,
                    explicit_h: None,
                    chiral: 0,
                    smiles_order: Vec::new(),
                    implicit_h: 0,
                    hybrid: 3,
                };
                let idx = atoms.len();
                if let Some(p) = prev_atom {
                    atom.smiles_order.push(p);
                }
                atoms.push(atom);
                if let Some(p) = prev_atom {
                    let (order, is_arom, ez_dir) = match pending_bond {
                        Some((o, a, ez)) => (o, a, ez),
                        None => {
                            let both_arom = atoms[p].aromatic && atoms[idx].aromatic;
                            (1, both_arom, 0)
                        }
                    };
                    bonds.push(SmilesBond {
                        u: p,
                        v: idx,
                        order,
                        aromatic: is_arom,
                        ez_dir,
                    });
                    atoms[p].smiles_order.push(idx);
                }
                prev_atom = Some(idx);
                pending_bond = None;
            }
        }
    }

    if !stack.is_empty() {
        return Err(parse_err("unclosed '(' branch in SMILES"));
    }
    if !open_rings.is_empty() {
        return Err(parse_err(format!(
            "unclosed ring closure(s) in SMILES: {:?}",
            open_rings.keys().collect::<Vec<_>>()
        )));
    }
    if atoms.is_empty() {
        return Err(parse_err("no atoms parsed from SMILES"));
    }

    // Fold explicit [H] atoms bonded to a single heavy atom into explicit_h on that heavy atom
    // while preserving their exact slot in `smiles_order` as `usize::MAX`.
    let has_heavy = atoms.iter().any(|a| a.elem != "H");
    if has_heavy && atoms.iter().any(|a| a.elem == "H") {
        let n_orig = atoms.len();
        let mut h_parent: Vec<Option<usize>> = vec![None; n_orig];
        let mut deg = vec![0usize; n_orig];
        for b in &bonds {
            deg[b.u] += 1;
            deg[b.v] += 1;
        }
        for b in &bonds {
            if atoms[b.u].elem == "H" && deg[b.u] == 1 && atoms[b.v].elem != "H" {
                h_parent[b.u] = Some(b.v);
            } else if atoms[b.v].elem == "H" && deg[b.v] == 1 && atoms[b.u].elem != "H" {
                h_parent[b.v] = Some(b.u);
            }
        }
        let mut remap: Vec<Option<usize>> = vec![None; n_orig];
        let mut new_atoms = Vec::new();
        for i in 0..n_orig {
            if let Some(p) = h_parent[i] {
                let prev_h = atoms[p].explicit_h.unwrap_or(0);
                atoms[p].explicit_h = Some(prev_h.saturating_add(1));
                for slot in &mut atoms[p].smiles_order {
                    if *slot == i {
                        *slot = usize::MAX;
                    }
                }
            } else {
                remap[i] = Some(new_atoms.len());
                new_atoms.push(atoms[i].clone());
            }
        }
        for a in &mut new_atoms {
            a.smiles_order = a
                .smiles_order
                .iter()
                .filter_map(|&idx| {
                    if idx == usize::MAX {
                        Some(usize::MAX)
                    } else {
                        remap.get(idx).copied().flatten()
                    }
                })
                .collect();
        }
        let new_bonds: Vec<SmilesBond> = bonds
            .into_iter()
            .filter_map(|mut b| {
                let nu = remap[b.u]?;
                let nv = remap[b.v]?;
                b.u = nu;
                b.v = nv;
                Some(b)
            })
            .collect();
        atoms = new_atoms;
        bonds = new_bonds;
    }

    // Deduplicate bonds if any
    let mut seen_edges: BTreeSet<(usize, usize)> = BTreeSet::new();
    bonds.retain(|b| {
        let key = if b.u < b.v { (b.u, b.v) } else { (b.v, b.u) };
        seen_edges.insert(key)
    });

    // Kekulize aromatic bonds
    kekulize_smiles_bonds(&atoms, &mut bonds);

    let n = atoms.len();
    let mut adj: Vec<Vec<(usize, u8, bool)>> = vec![Vec::new(); n];
    for b in &bonds {
        adj[b.u].push((b.v, b.order, b.aromatic));
        adj[b.v].push((b.u, b.order, b.aromatic));
    }

    // Compute implicit H & hybridization
    for i in 0..n {
        let bo_sum: usize = adj[i].iter().map(|&(_, o, _)| usize::from(o)).sum();
        let imp_h = if let Some(eh) = atoms[i].explicit_h {
            usize::from(eh)
        } else {
            default_implicit_h(&atoms[i].elem, bo_sum, atoms[i].formal_charge, atoms[i].aromatic)
        };
        atoms[i].implicit_h = imp_h;

        let max_order = adj[i].iter().map(|&(_, o, _)| o).max().unwrap_or(1);
        let double_count = adj[i].iter().filter(|&&(_, o, _)| o == 2).count();
        let is_planar_n = atoms[i].elem == "N"
            && atoms[i].formal_charge == 0
            && adj[i].iter().any(|&(nb, _, _)| {
                atoms[nb].aromatic
                    || (atoms[nb].elem == "C"
                        && adj[nb]
                            .iter()
                            .any(|&(k, o2, _)| o2 == 2 && matches!(atoms[k].elem.as_str(), "O" | "S" | "N")))
            });
        atoms[i].hybrid = if adj[i].len() >= 4 {
            3 // tetrahedral sp3 (including sulfonyl -SO2- and phosphate -PO3-)
        } else if max_order >= 3 || (double_count >= 2 && adj[i].len() <= 2) {
            1 // sp linear (alkyne, nitrile, allene, CO2)
        } else if atoms[i].aromatic || max_order == 2 || is_planar_n {
            2
        } else {
            3
        };
    }

    let small_rings = find_small_rings(n, &adj, 20);

    Ok(ParsedSmilesMol {
        atoms,
        bonds,
        adj,
        small_rings,
    })
}

fn default_implicit_h(elem: &str, bo_sum: usize, fc: i8, _aromatic: bool) -> usize {
    let base_valences: &[usize] = match elem {
        "B" => &[3],
        "C" => &[4],
        "N" => &[3],
        "O" => &[2],
        "P" => &[3, 5],
        "S" => &[2, 4, 6],
        "F" | "Cl" | "Br" | "I" => &[1],
        "Si" => &[4],
        _ => return 0,
    };
    let adj_val = |v: usize| -> usize {
        if elem == "C" {
            v.saturating_sub(usize::from(fc.unsigned_abs()))
        } else {
            (v as i32 + i32::from(fc)).max(0) as usize
        }
    };
    for &v in base_valences {
        let target = adj_val(v);
        if bo_sum <= target {
            return target - bo_sum;
        }
    }
    0
}

fn kekulize_smiles_bonds(atoms: &[SmilesAtom], bonds: &mut [SmilesBond]) {
    let n = atoms.len();
    let mut arom_edges: Vec<usize> = Vec::new();
    let mut exocyclic_double = vec![false; n];
    let mut total_deg = vec![0usize; n];
    let mut arom_deg = vec![0usize; n];

    for (bi, b) in bonds.iter().enumerate() {
        total_deg[b.u] += 1;
        total_deg[b.v] += 1;
        if b.aromatic {
            arom_edges.push(bi);
            arom_deg[b.u] += 1;
            arom_deg[b.v] += 1;
        } else if b.order >= 2 {
            exocyclic_double[b.u] = true;
            exocyclic_double[b.v] = true;
        }
    }
    if arom_edges.is_empty() {
        return;
    }

    // Identify aromatic vertices that require exactly one aromatic double bond.
    let mut needs_dbl = vec![false; n];
    for i in 0..n {
        if !atoms[i].aromatic || arom_deg[i] == 0 {
            continue;
        }
        if exocyclic_double[i] {
            continue;
        }
        let eh = atoms[i].explicit_h.unwrap_or(0);
        match atoms[i].elem.as_str() {
            "C" => {
                // Carbanion [c-] or radical doesn't need double if fc == -1 with 3 bonds; standard aromatic C needs 1 double bond
                if !(atoms[i].formal_charge == -1 && total_deg[i] + usize::from(eh) >= 3) {
                    needs_dbl[i] = true;
                }
            }
            "N" => {
                // Pyridine-like n (deg 2, 0 explicit H, fc 0) or pyridinium [n+] (deg 3, 0 H, fc +1) needs 1 double bond.
                // Pyrrole-like [nH] or tertiary ring n (deg 3, fc 0) contributes lone pair -> NO double bond.
                if (total_deg[i] == 2 && eh == 0 && atoms[i].formal_charge == 0)
                    || (total_deg[i] + usize::from(eh) == 3 && atoms[i].formal_charge == 1)
                {
                    needs_dbl[i] = true;
                }
            }
            "P" | "As" => {
                if total_deg[i] == 2 && eh == 0 {
                    needs_dbl[i] = true;
                }
            }
            "O" | "S" | "Se" if atoms[i].formal_charge == 1 && total_deg[i] == 2 => {
                needs_dbl[i] = true;
            }
            _ => {}
        }
    }

    let mut arom_adj: Vec<Vec<(usize, usize)>> = vec![Vec::new(); n]; // (neighbor, bond_idx)
    for &bi in &arom_edges {
        let u = bonds[bi].u;
        let v = bonds[bi].v;
        if needs_dbl[u] && needs_dbl[v] {
            arom_adj[u].push((v, bi));
            arom_adj[v].push((u, bi));
        }
    }

    // Solve connected components of `needs_dbl` via MRV backtracking
    let mut matched = vec![false; n];
    let mut chosen_bonds: Vec<usize> = Vec::new();
    let mut visited_comp = vec![false; n];

    for start in 0..n {
        if !needs_dbl[start] || visited_comp[start] {
            continue;
        }
        let mut comp = Vec::new();
        let mut q = VecDeque::new();
        visited_comp[start] = true;
        q.push_back(start);
        while let Some(u) = q.pop_front() {
            comp.push(u);
            for &(v, _) in &arom_adj[u] {
                if !visited_comp[v] {
                    visited_comp[v] = true;
                    q.push_back(v);
                }
            }
        }
        let mut local_chosen = Vec::new();
        let mut budget = 20_000usize;
        if !backtrack_kekule(&comp, &arom_adj, &mut matched, &mut local_chosen, &mut budget) {
            // Greedy fallback if unusual radical/tautomer component cannot be perfectly matched
            for &u in &comp {
                matched[u] = false;
            }
            local_chosen.clear();
            for &u in &comp {
                if matched[u] {
                    continue;
                }
                if let Some(&(v, bi)) = arom_adj[u].iter().find(|&&(v, _)| !matched[v]) {
                    matched[u] = true;
                    matched[v] = true;
                    local_chosen.push(bi);
                }
            }
        }
        chosen_bonds.extend(local_chosen);
    }

    let chosen_set: BTreeSet<usize> = chosen_bonds.into_iter().collect();
    for &bi in &arom_edges {
        bonds[bi].order = if chosen_set.contains(&bi) { 2 } else { 1 };
    }
}

fn backtrack_kekule(
    comp: &[usize],
    adj: &[Vec<(usize, usize)>],
    matched: &mut [bool],
    chosen: &mut Vec<usize>,
    budget: &mut usize,
) -> bool {
    if *budget == 0 {
        return false;
    }
    *budget -= 1;

    // Pick unmatched vertex with minimum available neighbors (MRV)
    let mut best_u: Option<usize> = None;
    let mut best_deg = usize::MAX;
    for &u in comp {
        if matched[u] {
            continue;
        }
        let avail = adj[u].iter().filter(|&&(v, _)| !matched[v]).count();
        if avail == 0 {
            return false;
        }
        if avail < best_deg {
            best_deg = avail;
            best_u = Some(u);
            if avail == 1 {
                break;
            }
        }
    }
    let Some(u) = best_u else {
        return true; // all matched!
    };

    matched[u] = true;
    for &(v, bi) in &adj[u] {
        if matched[v] {
            continue;
        }
        matched[v] = true;
        chosen.push(bi);
        if backtrack_kekule(comp, adj, matched, chosen, budget) {
            return true;
        }
        chosen.pop();
        matched[v] = false;
    }
    matched[u] = false;
    false
}

/// Finds elementary small rings (length `3..=max_len`) canonically deduplicated by vertex set.
fn find_small_rings(n: usize, adj: &[Vec<(usize, u8, bool)>], max_len: usize) -> Vec<Vec<usize>> {
    let mut seen: BTreeSet<Vec<usize>> = BTreeSet::new();
    let mut rings: Vec<Vec<usize>> = Vec::new();
    let mut path: Vec<usize> = Vec::new();
    let mut in_path = vec![false; n];

    #[allow(clippy::too_many_arguments)]
    fn dfs(
        start: usize,
        cur: usize,
        max_len: usize,
        adj: &[Vec<(usize, u8, bool)>],
        path: &mut Vec<usize>,
        in_path: &mut [bool],
        seen: &mut BTreeSet<Vec<usize>>,
        rings: &mut Vec<Vec<usize>>,
    ) {
        for &(nb, _, _) in &adj[cur] {
            if nb == start && path.len() >= 3 {
                let mut key = path.clone();
                key.sort_unstable();
                if seen.insert(key) {
                    rings.push(path.clone());
                }
            } else if path.len() < max_len && nb > start && !in_path[nb] {
                in_path[nb] = true;
                path.push(nb);
                dfs(start, nb, max_len, adj, path, in_path, seen, rings);
                path.pop();
                in_path[nb] = false;
            }
        }
    }

    for s in 0..n {
        in_path[s] = true;
        path.push(s);
        dfs(s, s, max_len, adj, &mut path, &mut in_path, &mut seen, &mut rings);
        path.pop();
        in_path[s] = false;
    }

    // Keep chordless / smallest fundamental rings first (sort by length)
    rings.sort_by_key(|r| r.len());
    // Filter out composite rings that are the symmetric union of two smaller rings
    let mut fundamental: Vec<Vec<usize>> = Vec::new();
    for r in rings {
        let r_set: BTreeSet<usize> = r.iter().copied().collect();
        let has_chord = (0..r.len()).any(|i| {
            let u = r[i];
            let prev = r[(i + r.len() - 1) % r.len()];
            let next = r[(i + 1) % r.len()];
            adj[u]
                .iter()
                .any(|&(v, _, _)| v != prev && v != next && r_set.contains(&v))
        });
        if !has_chord {
            fundamental.push(r);
        }
    }
    fundamental
}

// ---------------------------------------------------------------------------
// 2. Ideal Covalent Geometry Calibration
// ---------------------------------------------------------------------------

fn ideal_bond_length(a: &SmilesAtom, b: &SmilesAtom, order: u8, aromatic: bool) -> f64 {
    let (e1, e2) = if a.elem <= b.elem {
        (a.elem.as_str(), b.elem.as_str())
    } else {
        (b.elem.as_str(), a.elem.as_str())
    };
    if aromatic {
        return match (e1, e2) {
            ("C", "C") => 1.395,
            ("C", "N") => 1.345,
            ("N", "N") => 1.335,
            ("C", "O") => 1.365,
            ("C", "S") => 1.720,
            ("N", "O") => 1.380,
            ("N", "S") => 1.640,
            _ => 1.40,
        };
    }
    match order {
        3 => match (e1, e2) {
            ("C", "C") => 1.205,
            ("C", "N") => 1.158,
            ("N", "N") => 1.120,
            _ => 1.20,
        },
        2 => match (e1, e2) {
            ("C", "C") => 1.340,
            ("C", "N") => 1.285,
            ("C", "O") => 1.225,
            ("C", "S") => 1.630,
            ("N", "N") => 1.255,
            ("N", "O") => 1.235,
            ("O", "S") => 1.440,
            ("O", "P") => 1.485,
            _ => 1.34,
        },
        _ => match (e1, e2) {
            ("C", "C") => {
                if a.hybrid <= 2 && b.hybrid <= 2 {
                    1.470
                } else if a.hybrid <= 2 || b.hybrid <= 2 {
                    1.508
                } else {
                    1.532
                }
            }
            ("C", "N") => {
                if a.hybrid <= 2 || b.hybrid <= 2 {
                    1.375
                } else {
                    1.468
                }
            }
            ("C", "O") => {
                if a.hybrid <= 2 || b.hybrid <= 2 {
                    1.360
                } else {
                    1.430
                }
            }
            ("C", "F") => 1.355,
            ("C", "Cl") => 1.765,
            ("Br", "C") => 1.925,
            ("C", "I") => 2.135,
            ("C", "S") => 1.815,
            ("C", "P") => 1.840,
            ("N", "N") => 1.420,
            ("N", "O") => 1.390,
            ("N", "S") => 1.655,
            ("O", "O") => 1.450,
            ("O", "P") => 1.595,
            ("O", "S") => 1.585,
            ("S", "S") => 2.040,
            ("B", "O") => 1.370,
            ("B", "C") => 1.560,
            _ => {
                crate::chem_graph::covalent_radius(&a.elem.to_ascii_uppercase())
                    + crate::chem_graph::covalent_radius(&b.elem.to_ascii_uppercase())
            }
        },
    }
}

fn bondi_vdw(elem: &str) -> f64 {
    match elem.to_ascii_uppercase().as_str() {
        "H" => 1.20,
        "C" => 1.70,
        "N" => 1.55,
        "O" => 1.52,
        "F" => 1.47,
        "P" => 1.80,
        "S" => 1.80,
        "CL" => 1.75,
        "BR" => 1.85,
        "I" => 1.98,
        _ => 1.70,
    }
}

fn ideal_h_bond_length(elem: &str) -> f64 {
    match elem {
        "C" => 1.09,
        "N" => 1.01,
        "O" => 0.96,
        "S" => 1.34,
        "P" => 1.42,
        "B" => 1.19,
        _ => 1.09,
    }
}

// ---------------------------------------------------------------------------
// 3. Distance Geometry + Jacobi Eigendecomposition + Analytical L-BFGS
// ---------------------------------------------------------------------------

struct BondTerm {
    u: usize,
    v: usize,
    r0: f64,
}

struct AngleTerm {
    a: usize,
    c: usize,
    b: usize,
    cos0: f64,
}

struct PlanarCenterTerm {
    c: usize,
    a: usize,
    b: usize,
    d: usize,
}

struct RingPlanarQuad {
    a: usize,
    b: usize,
    c: usize,
    d: usize,
}

#[derive(Clone, Copy)]
enum TorsionKind {
    /// Directional target dihedral `phi0`: `E = w * (1 - cos(phi - phi0))`.
    Target { phi0: f64, is_ez_double: bool },
    /// Planar preference (`0°` or `180°`): `E = w * sin^2(phi)`.
    Planar,
    /// Three-fold staggered `sp3-sp3` preference (`±60°`, `180°`): `E = w * (1 + cos(3*phi))`.
    Staggered3,
}

struct TorsionTerm {
    a: usize,
    b: usize,
    c: usize,
    d: usize,
    kind: TorsionKind,
    weight: f64,
}

struct ChiralTerm {
    c: usize,
    /// Either 4 heavy neighbors `(n0, n1, n2, Some(n3))` or 3 heavy neighbors `(n0, n1, n2, None)`.
    n0: usize,
    n1: usize,
    n2: usize,
    n3: Option<usize>,
    target_sign: f64, // -1.0 or +1.0
}

struct VdwPair {
    i: usize,
    j: usize,
    r_min: f64,
    weight: f64,
}

struct ForceField {
    n: usize,
    bonds: Vec<BondTerm>,
    angles: Vec<AngleTerm>,
    planar_centers: Vec<PlanarCenterTerm>,
    ring_quads: Vec<RingPlanarQuad>,
    torsions: Vec<TorsionTerm>,
    chirals: Vec<ChiralTerm>,
    vdw_pairs: Vec<VdwPair>,
}

struct ComponentGeometryModel {
    ff: ForceField,
    lb: Vec<Vec<f64>>,
    ub: Vec<Vec<f64>>,
}

fn build_component_force_field(
    mol: &ParsedSmilesMol,
    comp_atoms: &[usize],
    global_to_local: &BTreeMap<usize, usize>,
) -> ComponentGeometryModel {
    let m = comp_atoms.len();
    let mut local_adj: Vec<Vec<(usize, u8, bool)>> = vec![Vec::new(); m];
    let mut bonds_ff: Vec<BondTerm> = Vec::new();
    let mut bond_len_map: BTreeMap<(usize, usize), f64> = BTreeMap::new();
    let mut local_bonds_raw: Vec<(usize, usize, u8, bool, i8)> = Vec::new();

    for b in &mol.bonds {
        if let (Some(&lu), Some(&lv)) = (global_to_local.get(&b.u), global_to_local.get(&b.v)) {
            let r0 = ideal_bond_length(&mol.atoms[b.u], &mol.atoms[b.v], b.order, b.aromatic);
            local_adj[lu].push((lv, b.order, b.aromatic));
            local_adj[lv].push((lu, b.order, b.aromatic));
            bonds_ff.push(BondTerm { u: lu, v: lv, r0 });
            let k = if lu < lv { (lu, lv) } else { (lv, lu) };
            bond_len_map.insert(k, r0);
            local_bonds_raw.push((lu, lv, b.order, b.aromatic, b.ez_dir));
        }
    }

    // Collect local small rings
    let mut local_rings: Vec<Vec<usize>> = Vec::new();
    for r in &mol.small_rings {
        if r.iter().all(|g| global_to_local.contains_key(g)) {
            local_rings.push(r.iter().map(|g| global_to_local[g]).collect());
        }
    }

    // Map each triple (min(a,b), c, max(a,b)) -> smallest shared ring size & whether all-sp2
    let mut triple_ring_info: BTreeMap<(usize, usize, usize), (usize, bool)> = BTreeMap::new();
    for r in &local_rings {
        let rlen = r.len();
        let all_sp2 = r.iter().all(|&li| mol.atoms[comp_atoms[li]].hybrid <= 2);
        for k in 0..rlen {
            let prev = r[(k + rlen - 1) % rlen];
            let cur = r[k];
            let next = r[(k + 1) % rlen];
            let key = (prev.min(next), cur, prev.max(next));
            triple_ring_info
                .entry(key)
                .and_modify(|e| {
                    if rlen < e.0 {
                        *e = (rlen, all_sp2);
                    }
                })
                .or_insert((rlen, all_sp2));
        }
    }

    // Build angle terms (handling ring sizes and fused sp2 bridgeheads accurately!)
    let mut angles_ff: Vec<AngleTerm> = Vec::new();
    let mut angle_deg_map: BTreeMap<(usize, usize, usize), f64> = BTreeMap::new();

    for c in 0..m {
        let nbrs = &local_adj[c];
        let deg = nbrs.len();
        if deg < 2 {
            continue;
        }
        let c_atom = &mol.atoms[comp_atoms[c]];
        // First pass: assign raw ideal angles for every pair of neighbors around c
        let mut pairs: Vec<(usize, usize, f64, bool)> = Vec::new();
        for p in 0..deg {
            for q in (p + 1)..deg {
                let a = nbrs[p].0;
                let b = nbrs[q].0;
                let key = (a.min(b), c, a.max(b));
                let (ang_deg, in_ring) = if let Some(&(rlen, all_sp2)) = triple_ring_info.get(&key)
                {
                    let deg_val = match rlen {
                        3 => 60.0,
                        4 => 90.0,
                        5 => if all_sp2 { 108.0 } else { 104.5 },
                        6 => if all_sp2 { 120.0 } else { 109.5 },
                        _ => if all_sp2 { 128.0 } else { 112.0 },
                    };
                    (deg_val, true)
                } else {
                    let deg_val = match c_atom.hybrid {
                        1 => 180.0,
                        2 => 120.0,
                        _ => 109.47,
                    };
                    (deg_val, false)
                };
                pairs.push((a, b, ang_deg, in_ring));
            }
        }
        // For planar 3-coordinate sp2 atoms in a ring (e.g. 5-ring or 5+6 fused bridgehead),
        // enforce sum of the 3 angles == 360 deg so there is zero angular frustration!
        if deg == 3 && c_atom.hybrid == 2 {
            let ring_pairs: Vec<usize> = pairs
                .iter()
                .enumerate()
                .filter_map(|(idx, &(_, _, _, in_r))| if in_r { Some(idx) } else { None })
                .collect();
            if ring_pairs.len() == 1 {
                let r_ang = pairs[ring_pairs[0]].2;
                let ext_ang = (360.0 - r_ang) * 0.5;
                for (idx, item) in pairs.iter_mut().enumerate() {
                    if idx != ring_pairs[0] {
                        item.2 = ext_ang;
                    }
                }
            } else if ring_pairs.len() == 2 {
                let sum_in = pairs[ring_pairs[0]].2 + pairs[ring_pairs[1]].2;
                let ext_ang = (360.0 - sum_in).clamp(100.0, 145.0);
                for (idx, item) in pairs.iter_mut().enumerate() {
                    if !ring_pairs.contains(&idx) {
                        item.2 = ext_ang;
                    }
                }
            }
        }
        for (a, b, ang_deg, _) in pairs {
            let key = (a.min(b), c, a.max(b));
            angle_deg_map.insert(key, ang_deg);
            angles_ff.push(AngleTerm {
                a,
                c,
                b,
                cos0: (ang_deg * DEG).cos(),
            });
        }
    }

    // Out-of-plane planarity at every 3-neighbor sp2 center
    let mut planar_centers: Vec<PlanarCenterTerm> = Vec::new();
    for c in 0..m {
        if mol.atoms[comp_atoms[c]].hybrid == 2 && local_adj[c].len() == 3 {
            planar_centers.push(PlanarCenterTerm {
                c,
                a: local_adj[c][0].0,
                b: local_adj[c][1].0,
                d: local_adj[c][2].0,
            });
        }
    }

    // Ring flatness quadruples for all aromatic or all-sp2 5/6-membered rings
    let mut ring_quads: Vec<RingPlanarQuad> = Vec::new();
    for r in &local_rings {
        if r.len() >= 4
            && r.len() <= 6
            && r.iter().all(|&li| {
                let a = &mol.atoms[comp_atoms[li]];
                a.aromatic || a.hybrid <= 2
            })
        {
            let rlen = r.len();
            for k in 0..rlen {
                ring_quads.push(RingPlanarQuad {
                    a: r[k],
                    b: r[(k + 1) % rlen],
                    c: r[(k + 2) % rlen],
                    d: r[(k + 3) % rlen],
                });
            }
        }
    }

    // Precompute minimum ring size per local bond edge & macrocycle ring-edge membership (`>= 9`)
    let mut bond_min_ring: BTreeMap<(usize, usize), usize> = BTreeMap::new();
    let mut macrocycle_edges: BTreeSet<(usize, usize)> = BTreeSet::new();
    for r in &local_rings {
        let rlen = r.len();
        for k in 0..rlen {
            let u = r[k];
            let v = r[(k + 1) % rlen];
            let key = (u.min(v), u.max(v));
            bond_min_ring
                .entry(key)
                .and_modify(|cur| *cur = (*cur).min(rlen))
                .or_insert(rlen);
            if rlen >= 9 {
                macrocycle_edges.insert(key);
            }
        }
    }

    // Torsions: E/Z stereo double bonds + trans-amide/Z-ester + macrocycle staggered sp3-sp3
    let mut torsions: Vec<TorsionTerm> = Vec::new();
    let mut ez_14_targets: Vec<(usize, usize, usize, usize, bool)> = Vec::new(); // (a, u, v, d, is_trans)
    let mut ez_bonds: BTreeMap<(usize, usize), i8> = BTreeMap::new();
    for &(u, v, _, _, ez) in &local_bonds_raw {
        if ez != 0 {
            ez_bonds.insert((u, v), ez);
            ez_bonds.insert((v, u), -ez);
        }
    }
    for &(u, v, order, arom, _) in &local_bonds_raw {
        if arom {
            continue;
        }
        let edge_key = (u.min(v), u.max(v));
        let in_small_ring = bond_min_ring.get(&edge_key).is_some_and(|&rlen| rlen <= 8);

        // Double bond C=C / C=N
        if order == 2 && local_adj[u].len() >= 2 && local_adj[v].len() >= 2 {
            let u_nbrs: Vec<usize> = local_adj[u]
                .iter()
                .map(|&(x, _, _)| x)
                .filter(|&x| x != v)
                .collect();
            let v_nbrs: Vec<usize> = local_adj[v]
                .iter()
                .map(|&(x, _, _)| x)
                .filter(|&x| x != u)
                .collect();
            for &a in &u_nbrs {
                for &d in &v_nbrs {
                    if a == d {
                        continue;
                    }
                    let ez_u = ez_bonds.get(&(a, u)).copied().unwrap_or(0);
                    let ez_v = ez_bonds.get(&(v, d)).copied().unwrap_or(0);
                    let (kind, weight) = if ez_u != 0 && ez_v != 0 {
                        // In SMILES a/u=v/d is trans (180°), a/u=v\d is cis (0°)
                        let is_trans = ez_u == ez_v;
                        ez_14_targets.push((a, u, v, d, is_trans));
                        (
                            TorsionKind::Target {
                                phi0: if is_trans { PI } else { 0.0 },
                                is_ez_double: true,
                            },
                            110.0,
                        )
                    } else {
                        (TorsionKind::Planar, 25.0)
                    };
                    torsions.push(TorsionTerm {
                        a,
                        b: u,
                        c: v,
                        d,
                        kind,
                        weight,
                    });
                }
            }
        }
        // Amide / ester resonance single bond (C(=O)-N or C(=O)-O)
        if order == 1 {
            let check_amide = |c_idx: usize, n_idx: usize| -> bool {
                mol.atoms[comp_atoms[c_idx]].elem == "C"
                    && matches!(mol.atoms[comp_atoms[n_idx]].elem.as_str(), "N" | "O")
                    && local_adj[c_idx]
                        .iter()
                        .any(|&(k, o2, _)| k != n_idx && o2 == 2 && mol.atoms[comp_atoms[k]].elem == "O")
            };
            let pair = if check_amide(u, v) {
                Some((u, v))
            } else if check_amide(v, u) {
                Some((v, u))
            } else {
                None
            };
            if let Some((c_idx, n_idx)) = pair {
                if let (Some(&(o_idx, _, _)), Some(&(r_idx, _, _))) = (
                    local_adj[c_idx]
                        .iter()
                        .find(|&&(k, o2, _)| k != n_idx && o2 == 2 && mol.atoms[comp_atoms[k]].elem == "O"),
                    local_adj[n_idx].iter().find(|&&(k, _, _)| k != c_idx),
                ) {
                    let x_atom = &mol.atoms[comp_atoms[n_idx]];
                    let is_ester = x_atom.elem == "O" && local_adj[n_idx].len() == 2;
                    let is_secondary_amide = x_atom.elem == "N"
                        && local_adj[n_idx].len() == 2
                        && x_atom.implicit_h == 1;
                    // Always enforce amide/ester planarity (0° or 180°). Outside small 3-8 rings,
                    // add a gentle trans-amide / Z-ester preference (O=C-X-R = 0°, placing the
                    // C-substituent and X-R trans at 180°) while keeping cis accessible when
                    // cyclic strain favors cis-amide / cis-lactone conformations.
                    torsions.push(TorsionTerm {
                        a: o_idx,
                        b: c_idx,
                        c: n_idx,
                        d: r_idx,
                        kind: TorsionKind::Planar,
                        weight: 18.0,
                    });
                    if !in_small_ring && (is_ester || is_secondary_amide) {
                        torsions.push(TorsionTerm {
                            a: o_idx,
                            b: c_idx,
                            c: n_idx,
                            d: r_idx,
                            kind: TorsionKind::Target {
                                phi0: 0.0,
                                is_ez_double: false,
                            },
                            weight: 3.5,
                        });
                    }
                }
            } else if !in_small_ring
                && mol.atoms[comp_atoms[u]].hybrid == 3
                && mol.atoms[comp_atoms[v]].hybrid == 3
                && local_adj[u].len() >= 2
                && local_adj[v].len() >= 2
            {
                // Macrocycle & aliphatic sp3-sp3 staggered torsion preference (±60°, 180°).
                let in_macro = macrocycle_edges.contains(&edge_key);
                let pick_nbr = |center: usize, other: usize| -> Option<usize> {
                    if in_macro {
                        if let Some(&(k, _, _)) = local_adj[center].iter().find(|&&(k, _, _)| {
                            k != other
                                && macrocycle_edges.contains(&(center.min(k), center.max(k)))
                        }) {
                            return Some(k);
                        }
                    }
                    local_adj[center]
                        .iter()
                        .map(|&(k, _, _)| k)
                        .find(|&k| k != other)
                };
                if let (Some(a), Some(d)) = (pick_nbr(u, v), pick_nbr(v, u)) {
                    if a != d {
                        torsions.push(TorsionTerm {
                            a,
                            b: u,
                            c: v,
                            d,
                            kind: TorsionKind::Staggered3,
                            weight: if in_macro { 2.0 } else { 1.0 },
                        });
                    }
                }
            }
        }
    }

    // Tetrahedral chirality constraints from SMILES '@' (-1) / '@@' (+1)
    let mut chirals: Vec<ChiralTerm> = Vec::new();
    for c in 0..m {
        let ga = &mol.atoms[comp_atoms[c]];
        if ga.chiral == 0 || ga.hybrid != 3 {
            continue;
        }
        let mut heavy_in_order: Vec<usize> = Vec::new();
        let mut h_slot: Option<usize> = None;
        for (slot_idx, &g_nbr) in ga.smiles_order.iter().enumerate() {
            if g_nbr == usize::MAX {
                if h_slot.is_none() {
                    h_slot = Some(slot_idx);
                }
            } else if let Some(&ln) = global_to_local.get(&g_nbr) {
                if !heavy_in_order.contains(&ln) {
                    heavy_in_order.push(ln);
                }
            }
        }
        let base_sign = if ga.chiral > 0 { 1.0 } else { -1.0 };
        if heavy_in_order.len() == 4 {
            chirals.push(ChiralTerm {
                c,
                n0: heavy_in_order[0],
                n1: heavy_in_order[1],
                n2: heavy_in_order[2],
                n3: Some(heavy_in_order[3]),
                target_sign: base_sign,
            });
        } else if heavy_in_order.len() == 3 {
            // H sits at slot `hs` (default 1 if preceded by parent, else 0).
            // Transposing H to slot 0 flips parity by (-1)^hs.
            let hs = h_slot.unwrap_or(1);
            let sign = if hs % 2 == 0 { base_sign } else { -base_sign };
            chirals.push(ChiralTerm {
                c,
                n0: heavy_in_order[0],
                n1: heavy_in_order[1],
                n2: heavy_in_order[2],
                n3: None,
                target_sign: sign,
            });
        }
    }

    // Topological shortest-path distances (BFS) for vdW & Distance Geometry bounds
    let mut top_dist = vec![vec![usize::MAX; m]; m];
    let mut q = VecDeque::new();
    for (s, row) in top_dist.iter_mut().enumerate().take(m) {
        row[s] = 0;
        q.clear();
        q.push_back(s);
        while let Some(u) = q.pop_front() {
            let d = row[u];
            for &(v, _, _) in &local_adj[u] {
                if row[v] == usize::MAX {
                    row[v] = d + 1;
                    q.push_back(v);
                }
            }
        }
    }

    let mut vdw_pairs: Vec<VdwPair> = Vec::new();
    for i in 0..m {
        for j in (i + 1)..m {
            let d = top_dist[i][j];
            if d < 3 {
                continue;
            }
            let sum_vdw =
                bondi_vdw(&mol.atoms[comp_atoms[i]].elem) + bondi_vdw(&mol.atoms[comp_atoms[j]].elem);
            let (r_min, weight) = if d == 3 {
                ((0.76 * sum_vdw).min(2.68), 110.0)
            } else {
                ((0.86 * sum_vdw).max(2.70), 180.0)
            };
            vdw_pairs.push(VdwPair {
                i,
                j,
                r_min,
                weight,
            });
        }
    }

    // Distance Geometry Lower/Upper bounds matrix
    let mut lb = vec![vec![0.0_f64; m]; m];
    let mut ub = vec![vec![80.0_f64; m]; m];
    for (i, row) in ub.iter_mut().enumerate().take(m) {
        row[i] = 0.0;
    }
    for i in 0..m {
        for j in (i + 1)..m {
            let d = top_dist[i][j];
            if d == 1 {
                let r = bond_len_map[&(i, j)];
                lb[i][j] = r - 0.01;
                ub[i][j] = r + 0.01;
            } else if d == 2 {
                // Find shared central atom
                let mut d13_opt = None;
                for &(c, _, _) in &local_adj[i] {
                    if top_dist[c][j] == 1 {
                        let r1 = bond_len_map[&(i.min(c), i.max(c))];
                        let r2 = bond_len_map[&(j.min(c), j.max(c))];
                        let ang = angle_deg_map
                            .get(&(i.min(j), c, i.max(j)))
                            .copied()
                            .unwrap_or(109.47);
                        let d13 = (r1 * r1 + r2 * r2 - 2.0 * r1 * r2 * (ang * DEG).cos())
                            .max(0.5)
                            .sqrt();
                        d13_opt = Some(d13);
                        break;
                    }
                }
                let d13 = d13_opt.unwrap_or(2.45);
                lb[i][j] = (d13 - 0.03).max(1.2);
                ub[i][j] = d13 + 0.03;
            } else {
                let sum_vdw = bondi_vdw(&mol.atoms[comp_atoms[i]].elem)
                    + bondi_vdw(&mol.atoms[comp_atoms[j]].elem);
                lb[i][j] = if d == 3 {
                    (0.70 * sum_vdw).min(2.45)
                } else {
                    (0.84 * sum_vdw).max(2.60)
                };
            }
            lb[j][i] = lb[i][j];
            ub[j][i] = ub[i][j];
        }
    }

    // Tighten 1-4 Distance Geometry bounds for explicit E/Z stereo double bonds so initial
    // metric-matrix embeddings respect cis vs trans geometry from iteration 0.
    for &(a, u, v, d, is_trans) in &ez_14_targets {
        let r1 = bond_len_map.get(&(a.min(u), a.max(u))).copied().unwrap_or(1.50);
        let r2 = bond_len_map.get(&(u.min(v), u.max(v))).copied().unwrap_or(1.34);
        let r3 = bond_len_map.get(&(v.min(d), v.max(d))).copied().unwrap_or(1.50);
        let ang1 = angle_deg_map
            .get(&(a.min(v), u, a.max(v)))
            .copied()
            .unwrap_or(120.0)
            * DEG;
        let ang2 = angle_deg_map
            .get(&(u.min(d), v, u.max(d)))
            .copied()
            .unwrap_or(120.0)
            * DEG;
        // Exact planar 1-4 distance in 2D: u=(0,0), v=(r2,0), a=(r1*cos(ang1), r1*sin(ang1))
        let ax = r1 * ang1.cos();
        let ay = r1 * ang1.sin();
        let dx = r2 - r3 * ang2.cos();
        let dy = if is_trans { -r3 * ang2.sin() } else { r3 * ang2.sin() };
        let d14 = ((dx - ax).powi(2) + (dy - ay).powi(2)).sqrt();
        if d14.is_finite() && d14 > 1.8 {
            let new_lb = lb[a][d].max(d14 - 0.14);
            let new_ub = ub[a][d].min(d14 + 0.14);
            if new_lb <= new_ub {
                lb[a][d] = new_lb;
                ub[a][d] = new_ub;
                lb[d][a] = new_lb;
                ub[d][a] = new_ub;
            }
        }
    }

    // Tighten ring 1-4 bounds for planar 5/6-membered rings
    for r in &local_rings {
        let rlen = r.len();
        let planar = r.iter().all(|&li| {
            let a = &mol.atoms[comp_atoms[li]];
            a.aromatic || a.hybrid <= 2
        });
        if planar && rlen == 6 {
            for k in 0..3 {
                let a = r[k];
                let b = r[k + 3];
                let r_avg = 1.39;
                let d_para = 2.0 * r_avg;
                lb[a][b] = lb[a][b].max(d_para - 0.08);
                ub[a][b] = ub[a][b].min(d_para + 0.08);
                lb[b][a] = lb[a][b];
                ub[b][a] = ub[a][b];
            }
        }
    }

    // Floyd-Warshall triangle inequality smoothing (2 passes)
    for _ in 0..2 {
        for k in 0..m {
            for i in 0..m {
                let uik = ub[i][k];
                for j in (i + 1)..m {
                    let cand_u = uik + ub[k][j];
                    if cand_u < ub[i][j] {
                        ub[i][j] = cand_u;
                        ub[j][i] = cand_u;
                    }
                }
            }
        }
        for k in 0..m {
            for i in 0..m {
                for j in (i + 1)..m {
                    let cand_l1 = lb[i][k] - ub[k][j];
                    let cand_l2 = lb[j][k] - ub[i][k];
                    let cand_l = cand_l1.max(cand_l2);
                    if cand_l > lb[i][j] {
                        lb[i][j] = cand_l;
                        lb[j][i] = cand_l;
                    }
                }
            }
        }
    }
    for i in 0..m {
        for j in (i + 1)..m {
            if lb[i][j] > ub[i][j] {
                let mid = 0.5 * (lb[i][j] + ub[i][j]);
                lb[i][j] = mid;
                ub[i][j] = mid;
                lb[j][i] = mid;
                ub[j][i] = mid;
            }
        }
    }

    let ff = ForceField {
        n: m,
        bonds: bonds_ff,
        angles: angles_ff,
        planar_centers,
        ring_quads,
        torsions,
        chirals,
        vdw_pairs,
    };
    ComponentGeometryModel { ff, lb, ub }
}

/// Computes the top 3 eigenpairs of a symmetric `n x n` matrix via Jacobi rotations
/// (exact to `1e-10`, `< 1 ms` for `n <= 60`), or deflated power iteration for `n > 60`.
fn top3_symmetric_eigenpairs(a_in: &[Vec<f64>]) -> (Vec<f64>, Vec<Vec<f64>>) {
    let n = a_in.len();
    if n == 0 {
        return (vec![], vec![]);
    }
    if n <= 72 {
        let mut a = a_in.to_vec();
        let mut v = vec![vec![0.0_f64; n]; n];
        for (i, row) in v.iter_mut().enumerate().take(n) {
            row[i] = 1.0;
        }
        let max_sweeps = 24;
        for _ in 0..max_sweeps {
            let mut max_off = 0.0_f64;
            for p in 0..n {
                for q in (p + 1)..n {
                    let apq = a[p][q];
                    if apq.abs() > max_off {
                        max_off = apq.abs();
                    }
                    if apq.abs() < 1e-11 {
                        continue;
                    }
                    let app = a[p][p];
                    let aqq = a[q][q];
                    let tau = (aqq - app) / (2.0 * apq);
                    let t = if tau >= 0.0 {
                        1.0 / (tau + (1.0 + tau * tau).sqrt())
                    } else {
                        -1.0 / (-tau + (1.0 + tau * tau).sqrt())
                    };
                    let c = 1.0 / (1.0 + t * t).sqrt();
                    let s = t * c;

                    a[p][p] = app - t * apq;
                    a[q][q] = aqq + t * apq;
                    a[p][q] = 0.0;
                    a[q][p] = 0.0;
                    for r in 0..n {
                        if r != p && r != q {
                            let arp = a[r][p];
                            let arq = a[r][q];
                            a[r][p] = c * arp - s * arq;
                            a[p][r] = a[r][p];
                            a[r][q] = s * arp + c * arq;
                            a[q][r] = a[r][q];
                        }
                    }
                    for row in v.iter_mut().take(n) {
                        let vrp = row[p];
                        let vrq = row[q];
                        row[p] = c * vrp - s * vrq;
                        row[q] = s * vrp + c * vrq;
                    }
                }
            }
            if max_off < 1e-9 {
                break;
            }
        }
        let mut order: Vec<usize> = (0..n).collect();
        order.sort_by(|&i, &j| a[j][j].total_cmp(&a[i][i]));
        let mut vals = Vec::with_capacity(3);
        let mut vecs = Vec::with_capacity(3);
        for &col in order.iter().take(3) {
            vals.push(a[col][col]);
            vecs.push((0..n).map(|r| v[r][col]).collect());
        }
        return (vals, vecs);
    }

    // Power iteration with Hotelling deflation for large ligands (>72 heavy atoms)
    let mut mat = a_in.to_vec();
    let mut vals = Vec::with_capacity(3);
    let mut vecs: Vec<Vec<f64>> = Vec::with_capacity(3);
    for comp in 0..3 {
        let mut vec: Vec<f64> = (0..n)
            .map(|i| (((i * 37 + comp * 17 + 13) % 97) as f64) - 48.0)
            .collect();
        for _ in 0..80 {
            let mut next = vec![0.0_f64; n];
            for i in 0..n {
                let mut sum = 0.0;
                for j in 0..n {
                    sum += mat[i][j] * vec[j];
                }
                next[i] = sum;
            }
            for prev in &vecs {
                let proj: f64 = next.iter().zip(prev.iter()).map(|(x, y)| x * y).sum();
                for i in 0..n {
                    next[i] -= proj * prev[i];
                }
            }
            let norm = next.iter().map(|x| x * x).sum::<f64>().sqrt();
            if norm < 1e-12 {
                break;
            }
            for x in &mut next {
                *x /= norm;
            }
            vec = next;
        }
        let mut av = vec![0.0_f64; n];
        for i in 0..n {
            for j in 0..n {
                av[i] += mat[i][j] * vec[j];
            }
        }
        let lam: f64 = vec.iter().zip(av.iter()).map(|(x, y)| x * y).sum();
        vals.push(lam);
        for i in 0..n {
            for j in 0..n {
                mat[i][j] -= lam * vec[i] * vec[j];
            }
        }
        vecs.push(vec);
    }
    (vals, vecs)
}

fn metric_matrix_embed(
    lb: &[Vec<f64>],
    ub: &[Vec<f64>],
    rng: &mut SplitMix64,
    extended_bias: f64,
) -> Vec<[f64; 3]> {
    let n = lb.len();
    let mut d2 = vec![vec![0.0_f64; n]; n];
    for i in 0..n {
        for j in (i + 1)..n {
            let u = rng.next_f64();
            // Slight bias toward extended conformers (reduces initial internal clashes)
            let t = u.powf(1.0 / extended_bias.max(0.5));
            let d = lb[i][j] + t * (ub[i][j] - lb[i][j]);
            d2[i][j] = d * d;
            d2[j][i] = d2[i][j];
        }
    }

    let inv_n = 1.0 / (n as f64);
    let mut row_mean = vec![0.0_f64; n];
    let mut grand_sum = 0.0_f64;
    for i in 0..n {
        let s: f64 = d2[i].iter().sum();
        row_mean[i] = s * inv_n;
        grand_sum += s;
    }
    let grand_mean = grand_sum * inv_n * inv_n;

    let mut gram = vec![vec![0.0_f64; n]; n];
    for i in 0..n {
        for j in 0..n {
            gram[i][j] = -0.5 * (d2[i][j] - row_mean[i] - row_mean[j] + grand_mean);
        }
    }

    let (vals, vecs) = top3_symmetric_eigenpairs(&gram);
    let mut coords = vec![[0.0_f64; 3]; n];
    for k in 0..vals.len().min(3) {
        let scale = vals[k].max(0.02).sqrt();
        for i in 0..n {
            coords[i][k] = scale * vecs[k][i];
        }
    }
    coords
}

fn eval_energy_and_grad(ff: &ForceField, x: &[[f64; 3]], chiral_weight: f64) -> (f64, Vec<[f64; 3]>) {
    let mut e = 0.0_f64;
    let mut g = vec![[0.0_f64; 3]; ff.n];

    // 1. Bond stretch
    const K_BOND: f64 = 480.0;
    for bt in &ff.bonds {
        let d = sub3(x[bt.v], x[bt.u]);
        let r = norm3(d).max(1e-8);
        let diff = r - bt.r0;
        e += K_BOND * diff * diff;
        let coeff = (2.0 * K_BOND * diff) / r;
        let fv = scale3(d, coeff);
        g[bt.v] = add3(g[bt.v], fv);
        g[bt.u] = sub3(g[bt.u], fv);
    }

    // 2. Angle bend (cosine harmonic — smooth even at 180 deg)
    const K_ANGLE: f64 = 220.0;
    for at in &ff.angles {
        let u = sub3(x[at.a], x[at.c]);
        let v = sub3(x[at.b], x[at.c]);
        let nu = norm3(u).max(1e-8);
        let nv = norm3(v).max(1e-8);
        let dot = dot3(u, v);
        let cos_t = (dot / (nu * nv)).clamp(-1.0, 1.0);
        let diff = cos_t - at.cos0;
        e += K_ANGLE * diff * diff;
        let d_e_d_cos = 2.0 * K_ANGLE * diff;
        let inv_nunv = 1.0 / (nu * nv);
        let ga = scale3(sub3(scale3(v, inv_nunv), scale3(u, cos_t / (nu * nu))), d_e_d_cos);
        let gb = scale3(sub3(scale3(u, inv_nunv), scale3(v, cos_t / (nv * nv))), d_e_d_cos);
        g[at.a] = add3(g[at.a], ga);
        g[at.b] = add3(g[at.b], gb);
        g[at.c] = sub3(g[at.c], add3(ga, gb));
    }

    // 3. Out-of-plane planarity at 3-neighbor sp2 centers: E = K_OOP * V^2
    const K_OOP: f64 = 260.0;
    for pt in &ff.planar_centers {
        let ua = sub3(x[pt.a], x[pt.c]);
        let ub = sub3(x[pt.b], x[pt.c]);
        let ud = sub3(x[pt.d], x[pt.c]);
        let c_bd = cross3(ub, ud);
        let vol = dot3(ua, c_bd);
        e += K_OOP * vol * vol;
        let coeff = 2.0 * K_OOP * vol;
        let ga = scale3(c_bd, coeff);
        let gb = scale3(cross3(ud, ua), coeff);
        let gd = scale3(cross3(ua, ub), coeff);
        g[pt.a] = add3(g[pt.a], ga);
        g[pt.b] = add3(g[pt.b], gb);
        g[pt.d] = add3(g[pt.d], gd);
        g[pt.c] = sub3(g[pt.c], add3(add3(ga, gb), gd));
    }

    // 4. Aromatic / planar ring 4-atom improper flatness
    const K_RING_FLAT: f64 = 150.0;
    for rq in &ff.ring_quads {
        let u = sub3(x[rq.b], x[rq.a]);
        let v = sub3(x[rq.c], x[rq.a]);
        let w = sub3(x[rq.d], x[rq.a]);
        let vw = cross3(v, w);
        let vol = dot3(u, vw);
        e += K_RING_FLAT * vol * vol;
        let coeff = 2.0 * K_RING_FLAT * vol;
        let gb = scale3(vw, coeff);
        let gc = scale3(cross3(w, u), coeff);
        let gd = scale3(cross3(u, v), coeff);
        g[rq.b] = add3(g[rq.b], gb);
        g[rq.c] = add3(g[rq.c], gc);
        g[rq.d] = add3(g[rq.d], gd);
        g[rq.a] = sub3(g[rq.a], add3(add3(gb, gc), gd));
    }

    // 5. E/Z & conjugated planar torsions (cos-based analytical gradients)
    for tt in &ff.torsions {
        let b1 = sub3(x[tt.b], x[tt.a]);
        let b2 = sub3(x[tt.c], x[tt.b]);
        let b3 = sub3(x[tt.d], x[tt.c]);
        let n1 = cross3(b1, b2);
        let n2 = cross3(b2, b3);
        let nn1 = norm3(n1);
        let nn2 = norm3(n2);
        let nb2 = norm3(b2);
        if nn1 < 1e-6 || nn2 < 1e-6 || nb2 < 1e-6 {
            continue;
        }
        let cos_phi = (dot3(n1, n2) / (nn1 * nn2)).clamp(-1.0, 1.0);
        let sin_phi = (dot3(cross3(n1, n2), scale3(b2, 1.0 / nb2)) / (nn1 * nn2)).clamp(-1.0, 1.0);
        let (e_term, d_e_d_phi) = match tt.kind {
            TorsionKind::Target { phi0, .. } => {
                // E = w * (1 - cos(phi - phi0)); dE/dphi = w * sin(phi - phi0)
                let c0 = phi0.cos();
                let s0 = phi0.sin();
                let cos_diff = cos_phi * c0 + sin_phi * s0;
                let sin_diff = sin_phi * c0 - cos_phi * s0;
                (tt.weight * (1.0 - cos_diff), tt.weight * sin_diff)
            }
            TorsionKind::Planar => {
                // Planar preference (0° or 180°): E = w * sin^2(phi); dE/dphi = 2 * w * sin(phi) * cos(phi)
                (tt.weight * sin_phi * sin_phi, 2.0 * tt.weight * sin_phi * cos_phi)
            }
            TorsionKind::Staggered3 => {
                // 3-fold staggered preference (minima at ±60°, 180°): E = w * (1 + cos(3*phi)); dE/dphi = -3*w*sin(3*phi)
                let cos3 = 4.0 * cos_phi * cos_phi * cos_phi - 3.0 * cos_phi;
                let sin3 = 3.0 * sin_phi - 4.0 * sin_phi * sin_phi * sin_phi;
                (tt.weight * (1.0 + cos3), -3.0 * tt.weight * sin3)
            }
        };
        e += e_term;
        // Standard Blondel-Karplus analytical dihedral gradient for b1 = B-A, b2 = C-B, b3 = D-C:
        //   gb = -(1 + f1) * ga + f2 * gd
        //   gc =  f1 * ga - (1 + f2) * gd
        let ga = scale3(n1, -d_e_d_phi * nb2 / (nn1 * nn1));
        let gd = scale3(n2, d_e_d_phi * nb2 / (nn2 * nn2));
        let f1 = dot3(b1, b2) / (nb2 * nb2);
        let f2 = dot3(b3, b2) / (nb2 * nb2);
        let gb = add3(scale3(ga, -1.0 - f1), scale3(gd, f2));
        let gc = add3(scale3(gd, -1.0 - f2), scale3(ga, f1));
        g[tt.a] = add3(g[tt.a], ga);
        g[tt.b] = add3(g[tt.b], gb);
        g[tt.c] = add3(g[tt.c], gc);
        g[tt.d] = add3(g[tt.d], gd);
    }

    // 6. Tetrahedral chirality volume barrier
    if chiral_weight > 0.0 {
        for ct in &ff.chirals {
            if let Some(n3) = ct.n3 {
                // 4 heavy neighbors: V = dot(x[n1]-x[n0], cross(x[n2]-x[n0], x[n3]-x[n0]))
                let u = sub3(x[ct.n1], x[ct.n0]);
                let v = sub3(x[ct.n2], x[ct.n0]);
                let w = sub3(x[n3], x[ct.n0]);
                let vw = cross3(v, w);
                let vol = dot3(u, vw);
                let v_min = 1.6_f64;
                let signed = ct.target_sign * vol;
                if signed < v_min {
                    let deficit = v_min - signed;
                    e += chiral_weight * deficit * deficit;
                    let coeff = -2.0 * chiral_weight * deficit * ct.target_sign;
                    let g1 = scale3(vw, coeff);
                    let g2 = scale3(cross3(w, u), coeff);
                    let g3 = scale3(cross3(u, v), coeff);
                    g[ct.n1] = add3(g[ct.n1], g1);
                    g[ct.n2] = add3(g[ct.n2], g2);
                    g[n3] = add3(g[n3], g3);
                    g[ct.n0] = sub3(g[ct.n0], add3(add3(g1, g2), g3));
                }
            } else {
                // 3 heavy neighbors + 1 implicit H: V = dot(x[n0]-x[c], cross(x[n1]-x[c], x[n2]-x[c]))
                let u = sub3(x[ct.n0], x[ct.c]);
                let v = sub3(x[ct.n1], x[ct.c]);
                let w = sub3(x[ct.n2], x[ct.c]);
                let vw = cross3(v, w);
                let vol = dot3(u, vw);
                let v_min = 0.65_f64;
                let signed = ct.target_sign * vol;
                if signed < v_min {
                    let deficit = v_min - signed;
                    e += chiral_weight * deficit * deficit;
                    let coeff = -2.0 * chiral_weight * deficit * ct.target_sign;
                    let g0 = scale3(vw, coeff);
                    let g1 = scale3(cross3(w, u), coeff);
                    let g2 = scale3(cross3(u, v), coeff);
                    g[ct.n0] = add3(g[ct.n0], g0);
                    g[ct.n1] = add3(g[ct.n1], g1);
                    g[ct.n2] = add3(g[ct.n2], g2);
                    g[ct.c] = sub3(g[ct.c], add3(add3(g0, g1), g2));
                }
            }
        }
    }

    // 7. Soft-core vdW steric repulsion
    for vp in &ff.vdw_pairs {
        let d = sub3(x[vp.j], x[vp.i]);
        let r2 = dot3(d, d);
        if r2 < vp.r_min * vp.r_min {
            let r = r2.sqrt().max(1e-6);
            let overlap = vp.r_min - r;
            e += vp.weight * overlap * overlap;
            let coeff = (-2.0 * vp.weight * overlap) / r;
            let fj = scale3(d, coeff);
            g[vp.j] = add3(g[vp.j], fj);
            g[vp.i] = sub3(g[vp.i], fj);
        }
    }

    (e, g)
}

fn count_flipped_ez_bonds(ff: &ForceField, x: &[[f64; 3]]) -> usize {
    let mut violated_edges: BTreeSet<(usize, usize)> = BTreeSet::new();
    for tt in &ff.torsions {
        let TorsionKind::Target {
            phi0,
            is_ez_double: true,
        } = tt.kind
        else {
            continue;
        };
        let edge_key = (tt.b.min(tt.c), tt.b.max(tt.c));
        let b1 = sub3(x[tt.b], x[tt.a]);
        let b2 = sub3(x[tt.c], x[tt.b]);
        let b3 = sub3(x[tt.d], x[tt.c]);
        let n1 = cross3(b1, b2);
        let n2 = cross3(b2, b3);
        let nn1 = norm3(n1);
        let nn2 = norm3(n2);
        let nb2 = norm3(b2);
        // Treat degenerate/collinear geometry around an explicit E/Z bond as unresolved/violated.
        if !nn1.is_finite()
            || !nn2.is_finite()
            || !nb2.is_finite()
            || nn1 < 1e-6
            || nn2 < 1e-6
            || nb2 < 1e-6
        {
            violated_edges.insert(edge_key);
            continue;
        }
        let cos_phi = (dot3(n1, n2) / (nn1 * nn2)).clamp(-1.0, 1.0);
        let sin_phi = (dot3(cross3(n1, n2), scale3(b2, 1.0 / nb2)) / (nn1 * nn2)).clamp(-1.0, 1.0);
        let cos_diff = cos_phi * phi0.cos() + sin_phi * phi0.sin();
        // Require the double bond to stay within +-60 deg of its requested cis (0) or trans (pi) target.
        if !cos_diff.is_finite() || cos_diff < 0.5 {
            violated_edges.insert(edge_key);
        }
    }
    violated_edges.len()
}

fn count_inverted_chirals(ff: &ForceField, x: &[[f64; 3]]) -> usize {
    let mut inv = 0usize;
    for ct in &ff.chirals {
        let vol = if let Some(n3) = ct.n3 {
            let u = sub3(x[ct.n1], x[ct.n0]);
            let v = sub3(x[ct.n2], x[ct.n0]);
            let w = sub3(x[n3], x[ct.n0]);
            dot3(u, cross3(v, w))
        } else {
            let u = sub3(x[ct.n0], x[ct.c]);
            let v = sub3(x[ct.n1], x[ct.c]);
            let w = sub3(x[ct.n2], x[ct.c]);
            dot3(u, cross3(v, w))
        };
        if ct.target_sign * vol <= 0.05 {
            inv += 1;
        }
    }
    inv
}

fn flatten_vec3(v: &[[f64; 3]]) -> Vec<f64> {
    let mut out = Vec::with_capacity(v.len() * 3);
    for p in v {
        out.push(p[0]);
        out.push(p[1]);
        out.push(p[2]);
    }
    out
}

fn unflatten_vec3(flat: &[f64]) -> Vec<[f64; 3]> {
    flat.as_chunks::<3>().0.to_vec()
}

fn lbfgs_minimize(
    ff: &ForceField,
    x_init: &[[f64; 3]],
    chiral_weight: f64,
    max_iters: usize,
) -> (Vec<[f64; 3]>, f64) {
    let dim = ff.n * 3;
    let m_hist = 8usize;
    let mut x = x_init.to_vec();
    let (mut fx, g_vec) = eval_energy_and_grad(ff, &x, chiral_weight);
    let mut g = flatten_vec3(&g_vec);
    let mut s_hist: VecDeque<Vec<f64>> = VecDeque::with_capacity(m_hist);
    let mut y_hist: VecDeque<Vec<f64>> = VecDeque::with_capacity(m_hist);
    let mut rho_hist: VecDeque<f64> = VecDeque::with_capacity(m_hist);

    for _ in 0..max_iters {
        let g_norm = g.iter().map(|v| v * v).sum::<f64>().sqrt();
        if g_norm < 1e-3 || !g_norm.is_finite() {
            break;
        }

        // L-BFGS two-loop recursion
        let mut q = g.clone();
        let k_len = s_hist.len();
        let mut alphas = vec![0.0_f64; k_len];
        for i in (0..k_len).rev() {
            let dot_sq: f64 = s_hist[i].iter().zip(q.iter()).map(|(a, b)| a * b).sum();
            alphas[i] = rho_hist[i] * dot_sq;
            for j in 0..dim {
                q[j] -= alphas[i] * y_hist[i][j];
            }
        }
        let gamma = if let (Some(sl), Some(yl)) = (s_hist.back(), y_hist.back()) {
            let sy: f64 = sl.iter().zip(yl.iter()).map(|(a, b)| a * b).sum();
            let yy: f64 = yl.iter().map(|a| a * a).sum();
            if yy > 1e-18 && sy > 0.0 {
                (sy / yy).clamp(1e-6, 1.0)
            } else {
                1.0 / g_norm.max(1.0)
            }
        } else {
            1.0 / g_norm.max(1.0)
        };
        let mut r: Vec<f64> = q.iter().map(|v| v * gamma).collect();
        for i in 0..k_len {
            let dot_yr: f64 = y_hist[i].iter().zip(r.iter()).map(|(a, b)| a * b).sum();
            let beta = rho_hist[i] * dot_yr;
            for j in 0..dim {
                r[j] += s_hist[i][j] * (alphas[i] - beta);
            }
        }

        // Search direction d = -r; verify descent
        let mut dir: Vec<f64> = r.iter().map(|v| -v).collect();
        let mut g_dot_d: f64 = g.iter().zip(dir.iter()).map(|(a, b)| a * b).sum();
        if g_dot_d >= 0.0 || !g_dot_d.is_finite() {
            s_hist.clear();
            y_hist.clear();
            rho_hist.clear();
            let inv = 1.0 / g_norm.max(1.0);
            dir = g.iter().map(|v| -v * inv).collect();
            g_dot_d = g.iter().zip(dir.iter()).map(|(a, b)| a * b).sum();
        }
        // Cap maximum per-step atom displacement to 0.5 Å for numerical stability
        let max_comp = dir.iter().map(|v| v.abs()).fold(0.0_f64, f64::max);
        let mut step = if max_comp > 0.5 { 0.5 / max_comp } else { 1.0 };

        let x_flat = flatten_vec3(&x);
        let mut accepted = false;
        let mut x_next = x.clone();
        let mut f_next = fx;
        let mut g_next = g.clone();
        for _ in 0..16 {
            let cand_flat: Vec<f64> = (0..dim).map(|j| x_flat[j] + step * dir[j]).collect();
            let cand = unflatten_vec3(&cand_flat);
            let (fc, gc_vec) = eval_energy_and_grad(ff, &cand, chiral_weight);
            if fc.is_finite() && fc <= fx + 1e-4 * step * g_dot_d {
                x_next = cand;
                f_next = fc;
                g_next = flatten_vec3(&gc_vec);
                accepted = true;
                break;
            }
            step *= 0.45;
        }
        if !accepted {
            s_hist.clear();
            y_hist.clear();
            rho_hist.clear();
            // Tiny steepest-descent nudge
            let inv = 1e-3 / g_norm.max(1.0);
            let cand_flat: Vec<f64> = (0..dim).map(|j| x_flat[j] - inv * g[j]).collect();
            let cand = unflatten_vec3(&cand_flat);
            let (fc, gc_vec) = eval_energy_and_grad(ff, &cand, chiral_weight);
            if fc.is_finite() && fc < fx {
                x = cand;
                fx = fc;
                g = flatten_vec3(&gc_vec);
                continue;
            }
            break;
        }

        let x_next_flat = flatten_vec3(&x_next);
        let s: Vec<f64> = (0..dim).map(|j| x_next_flat[j] - x_flat[j]).collect();
        let y: Vec<f64> = (0..dim).map(|j| g_next[j] - g[j]).collect();
        let sy: f64 = s.iter().zip(y.iter()).map(|(a, b)| a * b).sum();
        if sy > 1e-12 {
            if s_hist.len() == m_hist {
                s_hist.pop_front();
                y_hist.pop_front();
                rho_hist.pop_front();
            }
            s_hist.push_back(s);
            y_hist.push_back(y);
            rho_hist.push_back(1.0 / sy);
        }

        let df = (fx - f_next).abs();
        x = x_next;
        fx = f_next;
        g = g_next;
        if df < 1e-6 {
            break;
        }
    }
    (x, fx)
}

fn embed_component(
    mol: &ParsedSmilesMol,
    comp_atoms: &[usize],
    seed: u64,
    num_conformers: usize,
) -> (Vec<[f64; 3]>, f64) {
    let m = comp_atoms.len();
    if m == 0 {
        return (vec![], 0.0);
    }
    if m == 1 {
        return (vec![[0.0, 0.0, 0.0]], 0.0);
    }
    let mut g2l = BTreeMap::new();
    for (li, &gi) in comp_atoms.iter().enumerate() {
        g2l.insert(gi, li);
    }
    let ComponentGeometryModel { ff, lb, ub } = build_component_force_field(mol, comp_atoms, &g2l);

    if m == 2 {
        let r0 = ff.bonds.first().map(|b| b.r0).unwrap_or(1.50);
        return (vec![[0.0, 0.0, 0.0], [r0, 0.0, 0.0]], 0.0);
    }
    if m == 3 && ff.bonds.len() == 2 {
        // Exact analytical 3-atom chain
        let mut deg = [0usize; 3];
        for b in &ff.bonds {
            deg[b.u] += 1;
            deg[b.v] += 1;
        }
        if let Some(center) = (0..3).find(|&i| deg[i] == 2) {
            let others: Vec<usize> = (0..3).filter(|&i| i != center).collect();
            let a = others[0];
            let b = others[1];
            let r1 = ff
                .bonds
                .iter()
                .find(|bt| (bt.u == center && bt.v == a) || (bt.v == center && bt.u == a))
                .map(|bt| bt.r0)
                .unwrap_or(1.5);
            let r2 = ff
                .bonds
                .iter()
                .find(|bt| (bt.u == center && bt.v == b) || (bt.v == center && bt.u == b))
                .map(|bt| bt.r0)
                .unwrap_or(1.5);
            let cos0 = ff.angles.first().map(|at| at.cos0).unwrap_or(-0.333);
            let sin0 = (1.0 - cos0 * cos0).max(0.0).sqrt();
            let mut coords = vec![[0.0, 0.0, 0.0]; 3];
            coords[a] = [r1, 0.0, 0.0];
            coords[b] = [r2 * cos0, r2 * sin0, 0.0];
            return (coords, 0.0);
        }
    }

    let mut rng = SplitMix64::new(seed);
    let trials = num_conformers.clamp(1, 25);
    let mut best_coords = vec![[0.0_f64; 3]; m];
    let mut best_score = f64::INFINITY;
    let mut best_energy = f64::INFINITY;

    const BIAS_SPECTRUM: [f64; 5] = [0.68, 0.88, 1.0, 1.25, 1.50];
    let bias_offset = (seed % (BIAS_SPECTRUM.len() as u64)) as usize;
    let mut found_finite = false;
    for t in 0..trials {
        let bias = BIAS_SPECTRUM[(bias_offset + t) % BIAS_SPECTRUM.len()];
        let mut coords = metric_matrix_embed(&lb, &ub, &mut rng, bias);

        // Chiral pre-reflection: if mirroring z improves chiral parity, reflect immediately
        if !ff.chirals.is_empty() {
            let inv0 = count_inverted_chirals(&ff, &coords);
            if inv0 > 0 {
                let mirrored: Vec<[f64; 3]> = coords.iter().map(|p| [p[0], p[1], -p[2]]).collect();
                if count_inverted_chirals(&ff, &mirrored) < inv0 {
                    coords = mirrored;
                }
            }
        }

        // First stage optimization
        let (mut opt_x, mut opt_e) = lbfgs_minimize(&ff, &coords, 450.0, 220);

        // If any chiral center is still inverted (e.g. multi-chiral drug), mirror or locally invert & polish
        let mut inv_after = count_inverted_chirals(&ff, &opt_x);
        if inv_after > 0 {
            let mirrored: Vec<[f64; 3]> = opt_x.iter().map(|p| [p[0], p[1], -p[2]]).collect();
            if count_inverted_chirals(&ff, &mirrored) < inv_after {
                let (m_x, m_e) = lbfgs_minimize(&ff, &mirrored, 700.0, 140);
                opt_x = m_x;
                opt_e = m_e;
                inv_after = count_inverted_chirals(&ff, &opt_x);
            }
            if inv_after > 0 {
                // Perturb inverted centers along their normal and re-optimize with strong chiral barrier
                for ct in &ff.chirals {
                    let u = sub3(opt_x[ct.n0], opt_x[ct.c]);
                    let v = sub3(opt_x[ct.n1], opt_x[ct.c]);
                    let w = sub3(opt_x[ct.n2], opt_x[ct.c]);
                    let vol = dot3(u, cross3(v, w));
                    if ct.target_sign * vol <= 0.05 {
                        let normal = normalize3(cross3(u, v));
                        opt_x[ct.c] = add3(opt_x[ct.c], scale3(normal, -ct.target_sign * 0.9));
                    }
                }
                let (p_x, p_e) = lbfgs_minimize(&ff, &opt_x, 900.0, 180);
                opt_x = p_x;
                opt_e = p_e;
                inv_after = count_inverted_chirals(&ff, &opt_x);
            }
        }

        // Penalize any remaining chiral inversion or E/Z double-bond flip strongly when ranking trials
        let ez_flipped = count_flipped_ez_bonds(&ff, &opt_x);
        let coords_finite = opt_x
            .iter()
            .all(|p| p[0].is_finite() && p[1].is_finite() && p[2].is_finite());
        let rank_score = opt_e + (inv_after as f64) * 50_000.0 + (ez_flipped as f64) * 20_000.0;
        if coords_finite && opt_e.is_finite() && rank_score.is_finite() && rank_score < best_score {
            found_finite = true;
            best_score = rank_score;
            best_energy = opt_e;
            best_coords = opt_x;
        }
    }

    if !found_finite {
        return (best_coords, f64::INFINITY);
    }

    // Center component at origin
    let inv_m = 1.0 / (m as f64);
    let mut cx = 0.0;
    let mut cy = 0.0;
    let mut cz = 0.0;
    for p in &best_coords {
        cx += p[0];
        cy += p[1];
        cz += p[2];
    }
    cx *= inv_m;
    cy *= inv_m;
    cz *= inv_m;
    for p in &mut best_coords {
        p[0] -= cx;
        p[1] -= cy;
        p[2] -= cz;
    }

    (best_coords, best_energy)
}

// ---------------------------------------------------------------------------
// 4. Ideal 3D Explicit Hydrogen Placement & SDF V2000 Serialization
// ---------------------------------------------------------------------------

type SdfAtomRow = (String, [f64; 3], i8);
type SdfBondRow = (usize, usize, u8);

fn place_explicit_hydrogens(
    mol: &ParsedSmilesMol,
    heavy_coords: &[[f64; 3]],
) -> (Vec<SdfAtomRow>, Vec<SdfBondRow>) {
    let n_heavy = mol.atoms.len();
    let mut all_atoms: Vec<(String, [f64; 3], i8)> = Vec::with_capacity(n_heavy * 2);
    for i in 0..n_heavy {
        all_atoms.push((mol.atoms[i].elem.clone(), heavy_coords[i], mol.atoms[i].formal_charge));
    }
    let mut all_bonds: Vec<(usize, usize, u8)> = mol
        .bonds
        .iter()
        .map(|b| (b.u, b.v, b.order))
        .collect();

    let tet_cos = (109.47 * DEG).cos(); // -0.3333
    let tet_sin = (109.47 * DEG).sin(); //  0.9428

    for i in 0..n_heavy {
        let h_cnt = mol.atoms[i].implicit_h;
        if h_cnt == 0 {
            continue;
        }
        let bl = ideal_h_bond_length(&mol.atoms[i].elem);
        let c = heavy_coords[i];
        let nbr_dirs: Vec<[f64; 3]> = mol.adj[i]
            .iter()
            .map(|&(nb, _, _)| normalize3(sub3(heavy_coords[nb], c)))
            .collect();
        let hybrid = mol.atoms[i].hybrid;
        let mut h_dirs: Vec<[f64; 3]> = Vec::with_capacity(h_cnt);

        match nbr_dirs.len() {
            0 => {
                // Isolated atom (CH4, NH3, H2O, HF, etc.)
                let base_dirs: &[[f64; 3]] = match h_cnt {
                    1 => &[[1.0, 0.0, 0.0]],
                    2 => &[[1.0, 0.0, 0.0], [tet_cos, tet_sin, 0.0]],
                    3 => &[
                        [0.9428, 0.0, -0.3333],
                        [-0.4714, 0.8165, -0.3333],
                        [-0.4714, -0.8165, -0.3333],
                    ],
                    _ => &[
                        [0.0, 0.0, 1.0],
                        [0.9428, 0.0, -0.3333],
                        [-0.4714, 0.8165, -0.3333],
                        [-0.4714, -0.8165, -0.3333],
                    ],
                };
                for &d in base_dirs.iter().take(h_cnt) {
                    h_dirs.push(normalize3(d));
                }
            }
            1 => {
                let axis = nbr_dirs[0]; // points from c -> neighbor
                let e1 = any_orthogonal(axis);
                let e2 = normalize3(cross3(axis, e1));
                if hybrid == 1 {
                    // sp linear (-C#CH)
                    h_dirs.push(scale3(axis, -1.0));
                } else if hybrid == 2 {
                    // sp2 trigonal (=CH2, -NH2 amide, =NH)
                    // Try to align in plane of neighbor's neighbors if available
                    let nb_idx = mol.adj[i][0].0;
                    let ref_plane = mol.adj[nb_idx]
                        .iter()
                        .find(|&&(k, _, _)| k != i)
                        .map(|&(k, _, _)| sub3(heavy_coords[k], heavy_coords[nb_idx]));
                    let in_plane = if let Some(rv) = ref_plane {
                        let proj = sub3(rv, scale3(axis, dot3(rv, axis)));
                        if norm3(proj) > 1e-4 {
                            normalize3(proj)
                        } else {
                            e1
                        }
                    } else {
                        e1
                    };
                    let c120 = -0.5_f64;
                    let s120 = 0.866_025_403_784_f64;
                    if h_cnt == 1 {
                        h_dirs.push(normalize3(add3(scale3(axis, c120), scale3(in_plane, s120))));
                    } else {
                        h_dirs.push(normalize3(add3(scale3(axis, c120), scale3(in_plane, s120))));
                        h_dirs.push(normalize3(add3(scale3(axis, c120), scale3(in_plane, -s120))));
                    }
                } else {
                    // sp3 tetrahedral (-CH3, -NH2, -NH3+, -OH)
                    for k in 0..h_cnt {
                        let phi = (k as f64) * (2.0 * PI / 3.0);
                        let radial = add3(scale3(e1, phi.cos()), scale3(e2, phi.sin()));
                        h_dirs.push(normalize3(add3(scale3(axis, tet_cos), scale3(radial, tet_sin))));
                    }
                }
            }
            2 => {
                let u = nbr_dirs[0];
                let v = nbr_dirs[1];
                let bisector = normalize3(scale3(add3(u, v), -1.0));
                if hybrid == 2 || h_cnt == 1 {
                    if hybrid == 2 {
                        h_dirs.push(bisector);
                    } else {
                        let perp = normalize3(cross3(u, v));
                        let half = (109.47 * 0.5 * DEG).cos();
                        let side = (109.47 * 0.5 * DEG).sin();
                        h_dirs.push(normalize3(add3(scale3(bisector, half), scale3(perp, side))));
                    }
                } else {
                    // sp3 CH2 / NH2+
                    let perp = normalize3(cross3(u, v));
                    let half = (109.47 * 0.5 * DEG).cos();
                    let side = (109.47 * 0.5 * DEG).sin();
                    h_dirs.push(normalize3(add3(scale3(bisector, half), scale3(perp, side))));
                    h_dirs.push(normalize3(add3(scale3(bisector, half), scale3(perp, -side))));
                }
            }
            _ => {
                // 3 heavy neighbors -> single H strictly opposite sum of heavy directions (preserves chirality!)
                let mut sum = [0.0_f64; 3];
                for &d in &nbr_dirs {
                    sum = add3(sum, d);
                }
                let dir = if norm3(sum) > 1e-4 {
                    normalize3(scale3(sum, -1.0))
                } else {
                    any_orthogonal(nbr_dirs[0])
                };
                h_dirs.push(dir);
            }
        }

        for dir in h_dirs.into_iter().take(h_cnt) {
            let h_idx = all_atoms.len();
            all_atoms.push(("H".to_string(), add3(c, scale3(dir, bl)), 0));
            all_bonds.push((i, h_idx, 1));
        }
    }

    (all_atoms, all_bonds)
}

fn serialize_v2000_sdf(
    name: &str,
    smiles: &str,
    energy: f64,
    atoms: &[(String, [f64; 3], i8)],
    bonds: &[(usize, usize, u8)],
) -> String {
    let mut out = String::with_capacity(atoms.len() * 80 + bonds.len() * 24 + 256);
    let clean_name: String = name
        .chars()
        .filter(|c| !c.is_control())
        .take(72)
        .collect();
    out.push_str(if clean_name.is_empty() {
        "KITE_CONFORMER"
    } else {
        &clean_name
    });
    out.push('\n');
    out.push_str("  KITE3D  01012600003D\n");
    out.push_str("Generated offline by KITE Studio pure-Rust 3D Conformer Generator\n");
    out.push_str(&format!(
        "{:>3}{:>3}  0  0  0  0  0  0  0  0999 V2000\n",
        atoms.len(),
        bonds.len()
    ));

    let mut chg_entries: Vec<(usize, i8)> = Vec::new();
    for (idx, (elem, pos, fc)) in atoms.iter().enumerate() {
        let chg_code: u8 = match *fc {
            3 => 1,
            2 => 2,
            1 => 3,
            -1 => 5,
            -2 => 6,
            -3 => 7,
            _ => 0,
        };
        if *fc != 0 {
            chg_entries.push((idx + 1, *fc));
        }
        out.push_str(&format!(
            "{:>10.4}{:>10.4}{:>10.4} {:<3} 0{:>3}  0  0  0  0  0  0  0  0  0  0\n",
            pos[0], pos[1], pos[2], elem, chg_code
        ));
    }

    for &(u, v, order) in bonds {
        out.push_str(&format!(
            "{:>3}{:>3}{:>3}  0  0  0  0\n",
            u + 1,
            v + 1,
            order.clamp(1, 3)
        ));
    }

    for chunk in chg_entries.chunks(8) {
        out.push_str(&format!("M  CHG{:>3}", chunk.len()));
        for &(atom_1based, fc) in chunk {
            out.push_str(&format!("{:>4}{:>4}", atom_1based, fc));
        }
        out.push('\n');
    }
    out.push_str("M  END\n");
    out.push_str(">  <KITE_SMILES>\n");
    out.push_str(smiles.trim());
    out.push_str("\n\n");
    out.push_str(">  <KITE_CONFORMER_ENERGY>\n");
    out.push_str(&format!("{energy:.4}\n\n"));
    out.push_str("$$$$\n");
    out
}

fn count_rotatable_bonds(mol: &ParsedSmilesMol) -> usize {
    let mut ring_edges: BTreeSet<(usize, usize)> = BTreeSet::new();
    for r in &mol.small_rings {
        for k in 0..r.len() {
            let u = r[k];
            let v = r[(k + 1) % r.len()];
            ring_edges.insert((u.min(v), u.max(v)));
        }
    }
    let mut count = 0usize;
    for b in &mol.bonds {
        if b.order != 1 || b.aromatic {
            continue;
        }
        if ring_edges.contains(&(b.u.min(b.v), b.u.max(b.v))) {
            continue;
        }
        if mol.adj[b.u].len() <= 1 || mol.adj[b.v].len() <= 1 {
            continue;
        }
        // Exclude amide C(=O)-N
        let is_amide = |c: usize, n: usize| {
            mol.atoms[c].elem == "C"
                && mol.atoms[n].elem == "N"
                && mol.adj[c]
                    .iter()
                    .any(|&(k, o, _)| k != n && o == 2 && mol.atoms[k].elem == "O")
        };
        if is_amide(b.u, b.v) || is_amide(b.v, b.u) {
            continue;
        }
        count += 1;
    }
    count
}

/// Generates a deterministic, geometry-optimized 3D conformer directly from a SMILES string
/// completely offline in pure Rust (`Zero-GPL`, identical across Desktop, CLI, Daemon & WASM).
pub fn generate_3d_conformer(
    req: &GenerateConformerRequest,
) -> Result<GenerateConformerResponse, CoreError> {
    let t0 = kite_proto::SafeInstant::now();
    let mol = parse_smiles(&req.smiles)?;
    let n = mol.atoms.len();
    if n > 250 {
        return Err(parse_err(format!(
            "SMILES molecule has {n} heavy atoms (max 250 supported for offline 3D conformer generation)"
        )));
    }

    // Partition into connected components (handles salts cleanly without fragment clash)
    let mut visited = vec![false; n];
    let mut components: Vec<Vec<usize>> = Vec::new();
    for s in 0..n {
        if visited[s] {
            continue;
        }
        let mut comp = Vec::new();
        let mut q = VecDeque::new();
        visited[s] = true;
        q.push_back(s);
        while let Some(u) = q.pop_front() {
            comp.push(u);
            for &(v, _, _) in &mol.adj[u] {
                if !visited[v] {
                    visited[v] = true;
                    q.push_back(v);
                }
            }
        }
        components.push(comp);
    }
    // Sort largest component first
    components.sort_by_key(|c| std::cmp::Reverse(c.len()));

    let num_conf = req.num_conformers.clamp(1, 25);
    let mut heavy_coords = vec![[0.0_f64; 3]; n];
    let mut total_energy = 0.0_f64;
    let mut x_cursor = 0.0_f64;

    for (ci, comp) in components.iter().enumerate() {
        let comp_seed = req.seed.wrapping_add((ci as u64).wrapping_mul(1009));
        let (coords, e) = embed_component(&mol, comp, comp_seed, num_conf);
        if !e.is_finite()
            || coords
                .iter()
                .any(|p| !p[0].is_finite() || !p[1].is_finite() || !p[2].is_finite())
        {
            return Err(CoreError::InvalidDockingConfig {
                field: "smiles".to_string(),
                reason: format!(
                    "3D conformer optimization produced non-finite coordinates or energy for '{}'",
                    req.smiles
                ),
            });
        }
        total_energy += e;

        let mut min_x = f64::INFINITY;
        let mut max_x = f64::NEG_INFINITY;
        for p in &coords {
            if p[0] < min_x {
                min_x = p[0];
            }
            if p[0] > max_x {
                max_x = p[0];
            }
        }
        let shift_x = if ci == 0 {
            0.0
        } else {
            x_cursor + 4.5 - min_x
        };
        for (&gi, &p) in comp.iter().zip(coords.iter()) {
            heavy_coords[gi] = [p[0] + shift_x, p[1], p[2]];
        }
        x_cursor = if ci == 0 { max_x } else { max_x + shift_x };
    }

    // Self-verify internal geometry via Pose Trust layer
    let heavy_parsed: Vec<ParsedAtom> = mol
        .atoms
        .iter()
        .enumerate()
        .map(|(i, a)| ParsedAtom {
            id: CanonicalAtomId {
                model: 0,
                chain: "L".to_string(),
                res_seq: 1,
                ins_code: ' ',
                atom_name: format!("{}{}", a.elem.to_ascii_uppercase(), i + 1),
                alt_loc: ' ',
                res_name: "LIG".to_string(),
            },
            serial: (i + 1) as i32,
            x: heavy_coords[i][0] as f32,
            y: heavy_coords[i][1] as f32,
            z: heavy_coords[i][2] as f32,
            elem: a.elem.to_ascii_uppercase(),
            is_hetatm: true,
            b_factor: None,
        })
        .collect();
    let heavy_bonds: Vec<(usize, usize)> = mol.bonds.iter().map(|b| (b.u, b.v)).collect();
    let heavy_orders: Vec<u8> = mol.bonds.iter().map(|b| b.order).collect();
    let mut flat_coords = Vec::with_capacity(n * 3);
    for p in &heavy_coords {
        flat_coords.push(p[0] as f32);
        flat_coords.push(p[1] as f32);
        flat_coords.push(p[2] as f32);
    }
    // Independent non-tautological absolute geometry Pose Trust self-audit:
    // Checks bond lengths vs ideal covalent standards, bond angles vs ideal hybridization/ring angles,
    // aromatic ring planarity, internal Bondi vdW clashes, and SMILES @/@@ chiral handedness!
    let mut pose_trust: PoseTrustReport = evaluate_pose_trust(
        &[],
        &heavy_parsed,
        &heavy_bonds,
        Some(&heavy_orders),
        &flat_coords,
    );
    // Replace relative-to-self bond_lengths, bond_angles, and chirality_preserved checks with
    // genuine absolute ideal-geometry checks so self-auditing a newly generated conformer is never tautological.
    let mut max_bond_dev = 0.0_f64;
    let mut worst_bond_desc = String::new();
    for b in &mol.bonds {
        let r_ideal = ideal_bond_length(&mol.atoms[b.u], &mol.atoms[b.v], b.order, b.aromatic);
        let r_actual = norm3(sub3(heavy_coords[b.v], heavy_coords[b.u]));
        let dev = (r_actual - r_ideal).abs();
        if dev > max_bond_dev {
            max_bond_dev = dev;
            worst_bond_desc = format!(
                "{}{}–{}{}: {:.2} vs {:.2} Å",
                mol.atoms[b.u].elem,
                b.u + 1,
                mol.atoms[b.v].elem,
                b.v + 1,
                r_actual,
                r_ideal
            );
        }
    }
    let bond_sev = if max_bond_dev > 0.25 {
        "fail"
    } else if max_bond_dev > 0.15 {
        "warn"
    } else {
        "pass"
    };

    // Absolute angle, tetrahedral chirality, and E/Z stereochemistry checks across every component
    let mut max_angle_dev = 0.0_f64;
    let mut total_inverted_chirals = 0usize;
    let mut total_ez_specified = 0usize;
    let mut total_flipped_ez = 0usize;
    for comp in &components {
        if comp.len() < 3 {
            continue;
        }
        let mut g2l = BTreeMap::new();
        for (li, &gi) in comp.iter().enumerate() {
            g2l.insert(gi, li);
        }
        let model = build_component_force_field(&mol, comp, &g2l);
        let local_x: Vec<[f64; 3]> = comp.iter().map(|&gi| heavy_coords[gi]).collect();
        for at in &model.ff.angles {
            let u = sub3(local_x[at.a], local_x[at.c]);
            let v = sub3(local_x[at.b], local_x[at.c]);
            let nu = norm3(u);
            let nv = norm3(v);
            if nu > 1e-6 && nv > 1e-6 {
                let actual_deg = (dot3(u, v) / (nu * nv)).clamp(-1.0, 1.0).acos() / DEG;
                let ideal_deg = at.cos0.clamp(-1.0, 1.0).acos() / DEG;
                let dev = (actual_deg - ideal_deg).abs();
                if dev > max_angle_dev {
                    max_angle_dev = dev;
                }
            }
        }
        total_inverted_chirals += count_inverted_chirals(&model.ff, &local_x);
        let ez_edges: BTreeSet<(usize, usize)> = model
            .ff
            .torsions
            .iter()
            .filter_map(|tt| match tt.kind {
                TorsionKind::Target {
                    is_ez_double: true, ..
                } => Some((tt.b.min(tt.c), tt.b.max(tt.c))),
                _ => None,
            })
            .collect();
        total_ez_specified += ez_edges.len();
        total_flipped_ez += count_flipped_ez_bonds(&model.ff, &local_x);
    }
    let angle_sev = if max_angle_dev > 20.0 {
        "fail"
    } else if max_angle_dev > 12.0 {
        "warn"
    } else {
        "pass"
    };
    let chiral_sev = if total_inverted_chirals > 0 || total_flipped_ez > 0 {
        "fail"
    } else {
        "pass"
    };

    for chk in &mut pose_trust.checks {
        match chk.name.as_str() {
            "bond_lengths" => {
                chk.passed = bond_sev != "fail";
                chk.severity = bond_sev.to_string();
                chk.value = ((max_bond_dev * 1000.0).round() / 1000.0) as f32;
                chk.detail = if mol.bonds.is_empty() {
                    "Single-atom molecule (no covalent bonds)".to_string()
                } else {
                    format!("Max Δbond {:.3} Å vs ideal ({worst_bond_desc})", max_bond_dev)
                };
            }
            "bond_angles" => {
                chk.passed = angle_sev != "fail";
                chk.severity = angle_sev.to_string();
                chk.value = ((max_angle_dev * 10.0).round() / 10.0) as f32;
                chk.detail = format!(
                    "Max Δangle {:.1}° vs ideal hybridization/ring geometry (limit ≤ 20.0°)",
                    max_angle_dev
                );
            }
            "chirality_preserved" => {
                let n_chiral = mol.atoms.iter().filter(|a| a.chiral != 0).count();
                chk.passed = total_inverted_chirals == 0 && total_flipped_ez == 0;
                chk.severity = chiral_sev.to_string();
                chk.value = (total_inverted_chirals + total_flipped_ez) as f32;
                chk.detail = if total_inverted_chirals == 0 && total_flipped_ez == 0 {
                    if n_chiral == 0 && total_ez_specified == 0 {
                        "No SMILES @/@@ stereocenters or E/Z double bonds specified".to_string()
                    } else if total_ez_specified == 0 {
                        format!(
                            "All {n_chiral}/{n_chiral} SMILES @/@@ stereocenters match target handedness"
                        )
                    } else {
                        format!(
                            "All {n_chiral}/{n_chiral} @/@@ stereocenters and {total_ez_specified}/{total_ez_specified} E/Z double bonds preserved"
                        )
                    }
                } else {
                    format!(
                        "{total_inverted_chirals}/{n_chiral} @/@@ stereocenter(s) inverted; {total_flipped_ez}/{total_ez_specified} E/Z double bond(s) violated"
                    )
                };
            }
            _ => {}
        }
    }
    let any_fail = pose_trust.checks.iter().any(|c| c.severity == "fail");
    let any_warn = pose_trust.checks.iter().any(|c| c.severity == "warn");
    pose_trust.status = if any_fail {
        "invalid".to_string()
    } else if any_warn {
        "caution".to_string()
    } else {
        "valid".to_string()
    };
    pose_trust.passed_checks = pose_trust.checks.iter().filter(|c| c.passed).count() as u8;
    pose_trust.max_bond_dev_angstrom = ((max_bond_dev * 1000.0).round() / 1000.0) as f32;
    pose_trust.chirality_inverted_count = total_inverted_chirals as u32;

    let (sdf_atoms, sdf_bonds) = if req.add_explicit_hydrogens {
        place_explicit_hydrogens(&mol, &heavy_coords)
    } else {
        let ats = mol
            .atoms
            .iter()
            .enumerate()
            .map(|(i, a)| (a.elem.clone(), heavy_coords[i], a.formal_charge))
            .collect();
        let bds = mol.bonds.iter().map(|b| (b.u, b.v, b.order)).collect();
        (ats, bds)
    };

    let name = req
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| {
            let short: String = req
                .smiles
                .trim()
                .chars()
                .filter(|c| c.is_ascii_alphanumeric())
                .take(16)
                .collect();
            if short.is_empty() {
                "smiles_3d".to_string()
            } else {
                format!("smi_{short}")
            }
        });

    let sdf = serialize_v2000_sdf(&name, &req.smiles, total_energy, &sdf_atoms, &sdf_bonds);
    let chiral_centers = mol.atoms.iter().filter(|a| a.chiral != 0).count();
    let rotatable_bonds = count_rotatable_bonds(&mol);
    let elapsed_ms = t0.elapsed().as_millis() as u64;

    Ok(GenerateConformerResponse {
        name,
        smiles: req.smiles.trim().to_string(),
        sdf,
        heavy_atom_count: n,
        total_atom_count: sdf_atoms.len(),
        rotatable_bonds,
        chiral_centers,
        conformers_evaluated: num_conf,
        best_energy: (total_energy * 1000.0).round() / 1000.0,
        pose_trust,
        elapsed_ms,
        added_ligand_id: None,
    })
}

/// One RMSD-pruned conformer inside a diverse multi-conformer ensemble (`v0.7.0`).
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct ConformerEnsembleMember {
    pub conformer_index: usize,
    pub seed: u64,
    pub energy: f64,
    pub sdf: String,
    pub pose_trust_status: String,
    pub chirality_inverted_count: usize,
}

/// Output of RMSD-pruned diverse conformer ensemble generation (`v0.7.0`).
#[derive(Debug, Clone, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct ConformerEnsembleResponse {
    pub name: String,
    pub smiles: String,
    pub multi_sdf: String,
    pub conformers_requested: usize,
    pub conformers_retained: usize,
    pub rmsd_cutoff_angstrom: f64,
    pub max_ring_size_perceived: usize,
    pub members: Vec<ConformerEnsembleMember>,
}

fn parse_heavy_coords_from_sdf(sdf: &str, heavy_count: usize) -> Vec<[f64; 3]> {
    let lines: Vec<&str> = sdf.lines().collect();
    let mut out = Vec::with_capacity(heavy_count);
    for idx in 0..heavy_count {
        if let Some(ln) = lines.get(4 + idx) {
            let toks: Vec<&str> = ln.split_whitespace().collect();
            if toks.len() >= 3 {
                if let (Ok(x), Ok(y), Ok(z)) = (
                    toks[0].parse::<f64>(),
                    toks[1].parse::<f64>(),
                    toks[2].parse::<f64>(),
                ) {
                    out.push([x, y, z]);
                }
            }
        }
    }
    out
}

fn centroid_aligned_rmsd(a: &[[f64; 3]], b: &[[f64; 3]]) -> f64 {
    let n = a.len().min(b.len());
    if n == 0 {
        return 0.0;
    }
    if n >= 3 {
        if let Ok(sol) = crate::superpose::kabsch_align(a, b) {
            return sol.rmsd;
        }
    }
    let nf = n as f64;
    let mut ca = [0.0; 3];
    let mut cb = [0.0; 3];
    for i in 0..n {
        for k in 0..3 {
            ca[k] += a[i][k] / nf;
            cb[k] += b[i][k] / nf;
        }
    }
    let mut s = 0.0;
    for i in 0..n {
        for k in 0..3 {
            let d = (a[i][k] - ca[k]) - (b[i][k] - cb[k]);
            s += d * d;
        }
    }
    (s / nf).sqrt()
}

/// Generates a Kabsch-aligned heavy-atom RMSD-pruned diverse 3D conformer ensemble (`<= max_out`
/// conformers, preserving all specified SMILES `@`/`@@` stereocenters and supporting 3–20 member
/// ring perception; rejects invalid fallback candidates).
pub fn generate_conformer_ensemble(
    req: &GenerateConformerRequest,
    rmsd_cutoff_angstrom: f64,
    max_out: usize,
) -> Result<ConformerEnsembleResponse, CoreError> {
    let mol = parse_smiles(&req.smiles)?;
    let max_ring_size_perceived = mol.small_rings.iter().map(Vec::len).max().unwrap_or(0);
    let max_keep = max_out.clamp(1, 20);
    let trials = req.num_conformers.clamp(max_keep, 32);
    let cutoff = rmsd_cutoff_angstrom.max(0.0);

    let mut candidates: Vec<(GenerateConformerResponse, u64, Vec<[f64; 3]>)> =
        Vec::with_capacity(trials);
    for t in 0..trials {
        let seed_t = req.seed.wrapping_add((t as u64).wrapping_mul(7919));
        let single_req = GenerateConformerRequest {
            smiles: req.smiles.clone(),
            name: req.name.clone(),
            seed: seed_t,
            num_conformers: 2,
            add_explicit_hydrogens: req.add_explicit_hydrogens,
            add_to_library: false,
        };
        if let Ok(resp) = generate_3d_conformer(&single_req) {
            if resp.pose_trust.chirality_inverted_count == 0
                && resp.pose_trust.status != "invalid"
            {
                let pts = parse_heavy_coords_from_sdf(&resp.sdf, resp.heavy_atom_count);
                candidates.push((resp, seed_t, pts));
            }
        }
    }
    if candidates.is_empty() {
        let fallback = generate_3d_conformer(req)?;
        if fallback.pose_trust.chirality_inverted_count > 0
            || fallback.pose_trust.status == "invalid"
        {
            return Err(CoreError::InvalidDockingConfig {
                field: "smiles".to_string(),
                reason: format!(
                    "Unable to generate a valid stereochemistry-preserving 3D conformer for '{}' (status={}, chirality_inversions={})",
                    req.smiles,
                    fallback.pose_trust.status,
                    fallback.pose_trust.chirality_inverted_count
                ),
            });
        }
        let pts = parse_heavy_coords_from_sdf(&fallback.sdf, fallback.heavy_atom_count);
        candidates.push((fallback, req.seed, pts));
    }

    candidates.sort_by(|a, b| a.0.best_energy.total_cmp(&b.0.best_energy));

    let mut retained_pts: Vec<Vec<[f64; 3]>> = Vec::new();
    let mut members: Vec<ConformerEnsembleMember> = Vec::new();
    let mut multi_sdf = String::new();

    for (resp, seed_t, pts) in candidates {
        if members.len() >= max_keep {
            break;
        }
        let is_distinct = retained_pts
            .iter()
            .all(|prev| centroid_aligned_rmsd(prev, &pts) >= cutoff);
        if !retained_pts.is_empty() && !is_distinct {
            continue;
        }
        let idx = members.len() + 1;
        multi_sdf.push_str(&resp.sdf);
        if !multi_sdf.ends_with('\n') {
            multi_sdf.push('\n');
        }
        retained_pts.push(pts);
        members.push(ConformerEnsembleMember {
            conformer_index: idx,
            seed: seed_t,
            energy: resp.best_energy,
            sdf: resp.sdf,
            pose_trust_status: resp.pose_trust.status,
            chirality_inverted_count: resp.pose_trust.chirality_inverted_count as usize,
        });
    }

    let base_name = req
        .name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("ensemble")
        .to_string();

    Ok(ConformerEnsembleResponse {
        name: base_name,
        smiles: req.smiles.clone(),
        multi_sdf,
        conformers_requested: trials,
        conformers_retained: members.len(),
        rmsd_cutoff_angstrom: cutoff,
        max_ring_size_perceived,
        members,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_and_kekulizes_aromatic_heterocycles() {
        for (name, smi, expected_heavy) in [
            ("benzene", "c1ccccc1", 6),
            ("indole", "c1ccc2[nH]ccc2c1", 9),
            ("caffeine", "Cn1cnc2c1c(=O)n(C)c(=O)n2C", 14),
            ("aspirin", "CC(=O)Oc1ccccc1C(=O)O", 13),
            ("imatinib", "Cc1ccc(NC(=O)c2ccc(CN3CCN(C)CC3)cc2)cc1Nc1nccc(-c2cccnc2)n1", 37),
        ] {
            let mol = parse_smiles(smi).unwrap_or_else(|e| panic!("{name}: {e}"));
            assert_eq!(mol.atoms.len(), expected_heavy, "{name}");
        }
    }

    #[test]
    fn generates_valid_3d_conformers_with_chirality_and_planarity() {
        // L-alanine vs D-alanine must produce opposite chiral signed volumes
        let l_req = GenerateConformerRequest {
            smiles: "N[C@@H](C)C(=O)O".to_string(),
            name: Some("L-Alanine".to_string()),
            seed: 42,
            num_conformers: 3,
            add_explicit_hydrogens: true,
            add_to_library: false,
        };
        let d_req = GenerateConformerRequest {
            smiles: "N[C@H](C)C(=O)O".to_string(),
            name: Some("D-Alanine".to_string()),
            seed: 42,
            num_conformers: 3,
            add_explicit_hydrogens: true,
            add_to_library: false,
        };
        let l_res = generate_3d_conformer(&l_req).expect("L-ala");
        let d_res = generate_3d_conformer(&d_req).expect("D-ala");
        assert_eq!(l_res.heavy_atom_count, 6);
        assert_eq!(l_res.total_atom_count, 13);
        assert_eq!(l_res.chiral_centers, 1);
        assert_ne!(l_res.pose_trust.status, "invalid");
        assert_ne!(d_res.pose_trust.status, "invalid");

        // Parse back SDF heavy atom coords for atoms 0(N), 1(CA), 2(CB), 3(C) and check opposite signed volumes
        let parse_top4 = |sdf: &str| -> [[f64; 3]; 4] {
            let lines: Vec<&str> = sdf.lines().collect();
            let mut pts = [[0.0; 3]; 4];
            for k in 0..4 {
                let parts: Vec<&str> = lines[4 + k].split_whitespace().collect();
                pts[k] = [
                    parts[0].parse().unwrap(),
                    parts[1].parse().unwrap(),
                    parts[2].parse().unwrap(),
                ];
            }
            pts
        };
        let lp = parse_top4(&l_res.sdf);
        let dp = parse_top4(&d_res.sdf);
        let vol = |p: [[f64; 3]; 4]| {
            let u = sub3(p[0], p[1]);
            let v = sub3(p[2], p[1]);
            let w = sub3(p[3], p[1]);
            dot3(u, cross3(v, w))
        };
        assert!(
            vol(lp) * vol(dp) < -0.25,
            "L-ala ({}) and D-ala ({}) must have opposite chiral handedness",
            vol(lp),
            vol(dp)
        );
    }

    #[test]
    fn torsion_analytical_gradients_match_central_finite_differences() {
        // Test all 12 Cartesian gradient components (a,b,c,d x x,y,z) for all TorsionKind variants
        let x0 = [
            [-1.0_f64, 1.0, 0.0],
            [0.0, 0.0, 0.0],
            [1.0, 0.0, 0.0],
            [2.0, 1.0, 1.0],
        ];
        let h = 1e-6_f64;
        for kind in [
            TorsionKind::Target {
                phi0: 0.0,
                is_ez_double: true,
            },
            TorsionKind::Target {
                phi0: PI,
                is_ez_double: true,
            },
            TorsionKind::Planar,
            TorsionKind::Staggered3,
        ] {
            let ff = ForceField {
                n: 4,
                bonds: Vec::new(),
                angles: Vec::new(),
                planar_centers: Vec::new(),
                ring_quads: Vec::new(),
                torsions: vec![TorsionTerm {
                    a: 0,
                    b: 1,
                    c: 2,
                    d: 3,
                    kind,
                    weight: 3.7,
                }],
                chirals: Vec::new(),
                vdw_pairs: Vec::new(),
            };
            let (_e0, g_ana) = eval_energy_and_grad(&ff, &x0, 0.0);
            for atom in 0..4 {
                for axis in 0..3 {
                    let mut xp = x0;
                    let mut xm = x0;
                    xp[atom][axis] += h;
                    xm[atom][axis] -= h;
                    let (ep, _) = eval_energy_and_grad(&ff, &xp, 0.0);
                    let (em, _) = eval_energy_and_grad(&ff, &xm, 0.0);
                    let fd = (ep - em) / (2.0 * h);
                    assert!(
                        (g_ana[atom][axis] - fd).abs() < 1e-7,
                        "torsion grad mismatch atom={atom} axis={axis}: analytical={} fd={}",
                        g_ana[atom][axis],
                        fd
                    );
                }
            }
        }
    }

    #[test]
    fn ring_closure_ez_stereo_and_20_membered_ring_perception() {
        // Equivalent trans-cyclododecene SMILES (closing /1 vs opening \1) must both yield trans (~180 deg)
        let trans_a = "C1CCCCCCCC/C=C/1";
        let trans_b = "C\\1CCCCCCCC/C=C1";
        let cis_a = "C1CCCCCCCC/C=C\\1";
        let cis_b = "C/1CCCCCCCC/C=C1";
        let measure_ez_cos = |smi: &str| -> f64 {
            let req = GenerateConformerRequest {
                smiles: smi.to_string(),
                name: None,
                seed: 42,
                num_conformers: 8,
                add_explicit_hydrogens: false,
                add_to_library: false,
            };
            let resp = generate_3d_conformer(&req).expect("conformer");
            assert_ne!(resp.pose_trust.status, "invalid", "{smi}: {:?}", resp.pose_trust);
            let mol = parse_smiles(smi).unwrap();
            let pts = parse_heavy_coords_from_sdf(&resp.sdf, mol.atoms.len());
            let mut g2l = BTreeMap::new();
            let comp: Vec<usize> = (0..mol.atoms.len()).collect();
            for (i, &gi) in comp.iter().enumerate() {
                g2l.insert(gi, i);
            }
            let model = build_component_force_field(&mol, &comp, &g2l);
            assert_eq!(count_flipped_ez_bonds(&model.ff, &pts), 0, "{smi}");
            let tt = model
                .ff
                .torsions
                .iter()
                .find(|t| matches!(t.kind, TorsionKind::Target { is_ez_double: true, .. }))
                .expect("expected E/Z torsion");
            let b1 = sub3(pts[tt.b], pts[tt.a]);
            let b2 = sub3(pts[tt.c], pts[tt.b]);
            let b3 = sub3(pts[tt.d], pts[tt.c]);
            let n1 = cross3(b1, b2);
            let n2 = cross3(b2, b3);
            dot3(n1, n2) / (norm3(n1) * norm3(n2))
        };
        assert!(measure_ez_cos(trans_a) < -0.8, "trans_a must be trans");
        assert!(measure_ez_cos(trans_b) < -0.8, "trans_b must be trans");
        assert!(measure_ez_cos(cis_a) > 0.8, "cis_a must be cis");
        assert!(measure_ez_cos(cis_b) > 0.8, "cis_b must be cis");
        // Contradictory ring-closure E/Z markers must fail closed
        assert!(parse_smiles("C/1CCCCCCCC/C=C/1").is_err());

        // Exact ring perception boundary: 19 and 20 recorded; 21 outside max_len=20
        let r19 = parse_smiles("C1CCCCCCCCCCCCCCCCCC1").unwrap();
        let r20 = parse_smiles("C1CCCCCCCCCCCCCCCCCCC1").unwrap();
        let r21 = parse_smiles("C1CCCCCCCCCCCCCCCCCCCC1").unwrap();
        assert_eq!(r19.small_rings.iter().map(Vec::len).max().unwrap_or(0), 19);
        assert_eq!(r20.small_rings.iter().map(Vec::len).max().unwrap_or(0), 20);
        assert_eq!(r21.small_rings.iter().map(Vec::len).max().unwrap_or(0), 0);
    }

    #[test]
    fn macrocycle_cis_alkene_and_sterics_are_preserved() {
        // 15-membered cyclic peptide/alkene macrocycle (3SU0/TSV HCV protease inhibitor chemotype)
        let smi = "CC(C)(C)OC(=O)N[C@H]1CCCCC/C=C\\[C@@H]2C[C@@]2(C(=O)NS(=O)(=O)C2CC2)NC(=O)[C@@H]2C[C@@H](OC(=O)n3cc4cccc(F)c4c3)CN2C1=O";
        let req = GenerateConformerRequest {
            smiles: smi.to_string(),
            name: Some("TSV_macrocycle".to_string()),
            seed: 42,
            num_conformers: 8,
            add_explicit_hydrogens: false,
            add_to_library: false,
        };
        let ens = generate_conformer_ensemble(&req, 0.25, 4).expect("macrocycle ensemble");
        assert!(ens.conformers_retained >= 1);
        assert_eq!(ens.max_ring_size_perceived, 15);
        let mol = parse_smiles(smi).unwrap();
        let comp: Vec<usize> = (0..mol.atoms.len()).collect();
        let g2l: BTreeMap<usize, usize> = comp.iter().enumerate().map(|(i, &g)| (g, i)).collect();
        let model = build_component_force_field(&mol, &comp, &g2l);
        // Build shortest path distance matrix to check nonbonded (d >= 4) minimum separation
        let n = mol.atoms.len();
        let mut gdist = vec![vec![99usize; n]; n];
        for (i, row) in gdist.iter_mut().enumerate() {
            row[i] = 0;
            let mut q = VecDeque::new();
            q.push_back(i);
            while let Some(u) = q.pop_front() {
                for &(v, _, _) in &mol.adj[u] {
                    if row[v] > row[u] + 1 {
                        row[v] = row[u] + 1;
                        q.push_back(v);
                    }
                }
            }
        }
        for m in &ens.members {
            assert_eq!(m.chirality_inverted_count, 0);
            assert_ne!(m.pose_trust_status, "invalid");
            let pts = parse_heavy_coords_from_sdf(&m.sdf, n);
            assert_eq!(count_flipped_ez_bonds(&model.ff, &pts), 0);
            // Verify cis alkene dihedral directly (cos(phi) > 0.85 -> |phi| < 32 deg)
            let tt = model
                .ff
                .torsions
                .iter()
                .find(|t| matches!(t.kind, TorsionKind::Target { is_ez_double: true, .. }))
                .expect("cis alkene torsion");
            let b1 = sub3(pts[tt.b], pts[tt.a]);
            let b2 = sub3(pts[tt.c], pts[tt.b]);
            let b3 = sub3(pts[tt.d], pts[tt.c]);
            let n1 = cross3(b1, b2);
            let n2 = cross3(b2, b3);
            let cos_phi = dot3(n1, n2) / (norm3(n1) * norm3(n2));
            assert!(cos_phi > 0.85, "expected cis alkene dihedral ~0 deg, got cos={cos_phi}");
            // Verify no severe nonbonded (d >= 4) heavy-atom steric clashes (< 2.2 A)
            let mut min_nb = f64::INFINITY;
            for i in 0..n {
                for j in (i + 1)..n {
                    if gdist[i][j] >= 4 {
                        let d = norm3(sub3(pts[i], pts[j]));
                        if d < min_nb {
                            min_nb = d;
                        }
                    }
                }
            }
            assert!(min_nb >= 2.2, "nonbonded heavy clash detected: min_nb={min_nb:.3} A");
        }
    }
}
