//! Pure-Rust molecular file format detection and parsing (`.pdb`, `.cif`, `.sdf`, `.mol2`).

pub mod cif;
pub mod mol2;
pub mod sdf;

use std::collections::{BTreeMap, BTreeSet};

use kite_proto::{LigandFormat, ReceptorFormat};
use serde::{Deserialize, Serialize};

use crate::{
    byte_char_or_space, canonical_organic_cofactor, detect_cofactor_symbol_from_het, fnv1a32,
    is_solvent_or_buffer_res, parse_pdb_text_with_preferred, primary_ligand_instance_of,
    resolve_het_metal_element, slice_ascii, CanonicalAtomId, CoreError, HetMetalResolution,
    LigandInstanceKey, ParsedAtom, ParsedComplex,
};

/// Crystallographic water atom in receptor-centered coordinates.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AuxWaterAtom {
    pub model: u16,
    pub chain: String,
    pub res_seq: i32,
    pub ins_code: char,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub atom_name: String,
}

/// Non-polymer HETATM (metal or cofactor) in receptor-centered coordinates.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct AuxHetAtom {
    pub model: u16,
    pub chain: String,
    pub res_seq: i32,
    pub ins_code: char,
    pub serial: i32,
    pub res_name: String,
    pub atom_name: String,
    pub elem: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
}

/// Per-residue HETATM summary extracted during PDB/mmCIF parsing for pre-run transparency (`T-6a`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AuxHetGroupSummary {
    pub model: u16,
    pub chain: String,
    pub res_seq: i32,
    pub ins_code: char,
    pub res_name: String,
    pub atom_count: usize,
    /// `"cofactor" | "metal" | "unsupported_metal" | "bound_ligand" | "other_hetatm" | "solvent_buffer"`
    pub role: String,
}

/// Auxiliary receptor records needed for prep, metal coordination, and interaction checks.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ReceptorAuxData {
    pub waters: Vec<AuxWaterAtom>,
    pub cofactor_atoms: Vec<AuxHetAtom>,
    pub metal_atoms: Vec<AuxHetAtom>,
    pub metal_cofactor_labels: Vec<String>,
    pub explicit_ligand_h: Vec<[f64; 3]>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub metal_warnings: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub het_groups: Vec<AuxHetGroupSummary>,
    #[serde(default)]
    pub receptor_explicit_h_count: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub altloc_decisions: Vec<kite_proto::AltlocDecision>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub ssbond_pairs: Vec<crate::receptor_prep::DisulfideResPair>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub modres_records: Vec<String>,
}

/// Explicit hydrogen attachment record linking an explicit H to its parent heavy atom (`T-4 / R-6`).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ExplicitHBond {
    pub heavy_idx: usize,
    pub h_coords: [f64; 3],
    #[serde(default)]
    pub bond_stereo: u8,
    #[serde(default)]
    pub orig_h_index: usize,
}

/// Stereochemical warning produced when stripping explicit hydrogens would destroy stereochemistry.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct StereoDefiningHWarning {
    pub kind: String,
    pub bond_atoms_zero_based: Option<(usize, usize)>,
    pub h_anchor_zero_based: usize,
    pub bond_label: String,
    pub detail: String,
}

/// Parsed small-molecule ligand entry from `.sdf` or `.mol2`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ParsedLigand {
    pub name: String,
    pub format: LigandFormat,
    pub atoms: Vec<ParsedAtom>,
    pub bonds: Vec<(usize, usize)>,
    #[serde(default)]
    pub bond_orders: Vec<u8>,
    #[serde(default)]
    pub bond_stereos: Vec<u8>,
    #[serde(default)]
    pub formal_charges: Vec<i8>,
    #[serde(default)]
    pub atom_parities: Vec<u8>,
    pub explicit_h: Vec<[f64; 3]>,
    #[serde(default)]
    pub explicit_h_bonds: Vec<ExplicitHBond>,
    #[serde(default)]
    pub raw_coords: Vec<[f64; 3]>,
    #[serde(default)]
    pub source_dim_code: String,
    #[serde(default)]
    pub raw_source_text: String,
    pub total_atom_count: usize,
    pub rotatable_bonds: usize,
    pub molecular_weight: f32,
    pub formula: String,
    pub has_3d_coords: bool,
    pub fnv1a_hex: String,
    pub properties: BTreeMap<String, String>,
}

fn is_edge_in_small_ring(adj: &[Vec<(usize, usize, u8, u8)>], u: usize, v: usize, max_len: usize) -> bool {
    if max_len < 3 {
        return false;
    }
    let n = adj.len();
    let mut dist = vec![usize::MAX; n];
    let mut q = std::collections::VecDeque::new();
    dist[u] = 0;
    q.push_back(u);
    while let Some(curr) = q.pop_front() {
        let d = dist[curr];
        if d + 1 >= max_len {
            continue;
        }
        for &(nb, _, _, _) in &adj[curr] {
            if (curr == u && nb == v) || (curr == v && nb == u) {
                continue;
            }
            if nb == v {
                return true;
            }
            if dist[nb] == usize::MAX {
                dist[nb] = d + 1;
                q.push_back(nb);
            }
        }
    }
    false
}

fn substituent_signature(
    atoms: &[ParsedAtom],
    formal_charges: &[i8],
    adj: &[Vec<(usize, usize, u8, u8)>],
    h_counts: &[usize],
    start: usize,
    forbid: usize,
    depth: usize,
) -> String {
    let elem = atoms.get(start).map(|a| a.elem.as_str()).unwrap_or("?");
    let chg = formal_charges.get(start).copied().unwrap_or(0);
    let deg = adj.get(start).map(|v| v.len()).unwrap_or(0);
    let hc = h_counts.get(start).copied().unwrap_or(0);
    let head = format!("{elem}({chg},{deg},{hc})");
    if depth == 0 {
        return head;
    }
    let mut subs: Vec<String> = adj[start]
        .iter()
        .filter(|&&(nb, _, _, _)| nb != forbid)
        .map(|&(nb, _, ord, _)| {
            format!(
                "{}:{}",
                ord,
                substituent_signature(atoms, formal_charges, adj, h_counts, nb, start, depth - 1)
            )
        })
        .collect();
    subs.sort();
    format!("{head}[{}]", subs.join(","))
}

/// Detects explicit hydrogens whose removal destroys stereochemical definition in a heavy-atom SDF
/// (e.g., terminal `C=N-H` E/Z double bonds like `7ZYS_KNR` bond `0-14`, or wedged/hashed chiral H) (`T-4 / R-6`).
pub fn detect_stereo_defining_explicit_h(lig: &ParsedLigand) -> Vec<StereoDefiningHWarning> {
    let n = lig.atoms.len();
    if n == 0 || lig.explicit_h_bonds.is_empty() {
        return Vec::new();
    }

    let mut adj: Vec<Vec<(usize, usize, u8, u8)>> = vec![Vec::new(); n];
    for (bi, &(u, v)) in lig.bonds.iter().enumerate() {
        if u < n && v < n && u != v {
            let ord = lig.bond_orders.get(bi).copied().unwrap_or(1);
            let st = lig.bond_stereos.get(bi).copied().unwrap_or(0);
            adj[u].push((v, bi, ord, st));
            adj[v].push((u, bi, ord, st));
        }
    }

    let mut h_on: Vec<Vec<&ExplicitHBond>> = vec![Vec::new(); n];
    for hb in &lig.explicit_h_bonds {
        if hb.heavy_idx < n {
            h_on[hb.heavy_idx].push(hb);
        }
    }
    let h_counts: Vec<usize> = h_on.iter().map(Vec::len).collect();

    let atom_coord = |idx: usize| -> [f64; 3] {
        lig.raw_coords
            .get(idx)
            .copied()
            .unwrap_or_else(|| [f64::from(lig.atoms[idx].x), f64::from(lig.atoms[idx].y), f64::from(lig.atoms[idx].z)])
    };

    let mut warnings = Vec::new();

    // 1. Double-bond E/Z stereo-defining explicit H (e.g., HN=C(R1)(R2) where removing H leaves N terminal)
    for (bi, &(u, v)) in lig.bonds.iter().enumerate() {
        if u >= n || v >= n || u == v {
            continue;
        }
        let ord = lig.bond_orders.get(bi).copied().unwrap_or(1);
        let st = lig.bond_stereos.get(bi).copied().unwrap_or(0);
        if ord != 2 || st == 3 {
            // st == 3 means explicitly CIS/TRANS EITHER (undefined) in MDL V2000; never invent stereo.
            continue;
        }
        // Only C=C, C=N, and N=N double bonds support configurationally stable Z/E stereochemistry.
        // Protonated terminal chalcogen double bonds (e.g. R2S=O-H in 3dx2 or R2C=O-H in 3g2z)
        // carry a labile oxonium/sulfonium proton and are never Z/E stereocenters, while imine /
        // guanidine HN=C(R1)(R2) bonds (e.g. 3bv9, 7ZYS_KNR) remain strictly protected.
        let eu = normalize_element_symbol(&lig.atoms[u].elem);
        let ev = normalize_element_symbol(&lig.atoms[v].elem);
        if !matches!(eu.as_str(), "C" | "N") || !matches!(ev.as_str(), "C" | "N") {
            continue;
        }
        if is_edge_in_small_ring(&adj, u, v, 7) {
            continue;
        }

        for (end_a, end_b) in [(u, v), (v, u)] {
            // Endpoint `end_a` has no other heavy neighbors (degree 1 in heavy graph) and exactly 1 explicit H.
            if adj[end_a].len() != 1 || h_on[end_a].len() != 1 {
                continue;
            }
            // Check non-collinear H-end_a=end_b geometry so planar/3D directional information is genuinely present.
            let pa = atom_coord(end_a);
            let pb = atom_coord(end_b);
            let ph = h_on[end_a][0].h_coords;
            let v1 = [ph[0] - pa[0], ph[1] - pa[1], ph[2] - pa[2]];
            let v2 = [pb[0] - pa[0], pb[1] - pa[1], pb[2] - pa[2]];
            let l1 = (v1[0] * v1[0] + v1[1] * v1[1] + v1[2] * v1[2]).sqrt();
            let l2 = (v2[0] * v2[0] + v2[1] * v2[1] + v2[2] * v2[2]).sqrt();
            if l1 < 1e-3 || l2 < 1e-3 {
                continue;
            }
            let cross = [
                v1[1] * v2[2] - v1[2] * v2[1],
                v1[2] * v2[0] - v1[0] * v2[2],
                v1[0] * v2[1] - v1[1] * v2[0],
            ];
            let sin_theta =
                (cross[0] * cross[0] + cross[1] * cross[1] + cross[2] * cross[2]).sqrt() / (l1 * l2);
            if sin_theta <= 0.15 {
                continue;
            }

            // Check that `end_b` has two distinct substituents:
            // - 2 topologically distinct heavy neighbors, OR
            // - 1 heavy neighbor + 1 explicit H, OR
            // - 1 heavy neighbor on sp2 C (implicit H, e.g. aldimine R-CH=NH) or sp2 N (lone pair, e.g. diazene R-N=NH).
            let other_b: Vec<usize> = adj[end_b]
                .iter()
                .map(|&(nb, _, _, _)| nb)
                .filter(|&nb| nb != end_a)
                .collect();
            let eb = normalize_element_symbol(&lig.atoms[end_b].elem);
            let b_is_stereogenic = if other_b.len() == 2 {
                let s1 = substituent_signature(
                    &lig.atoms,
                    &lig.formal_charges,
                    &adj,
                    &h_counts,
                    other_b[0],
                    end_b,
                    4,
                );
                let s2 = substituent_signature(
                    &lig.atoms,
                    &lig.formal_charges,
                    &adj,
                    &h_counts,
                    other_b[1],
                    end_b,
                    4,
                );
                s1 != s2
            } else {
                other_b.len() == 1 && (h_on[end_b].len() == 1 || matches!(eb.as_str(), "C" | "N"))
            };

            if b_is_stereogenic {
                let name_u = &lig.atoms[u].id.atom_name;
                let name_v = &lig.atoms[v].id.atom_name;
                let anchor_name = &lig.atoms[end_a].id.atom_name;
                let bond_label = format!("{name_u}={name_v} (0-based {u}-{v})");
                warnings.push(StereoDefiningHWarning {
                    kind: "double_bond_ez".to_string(),
                    bond_atoms_zero_based: Some((u, v)),
                    h_anchor_zero_based: end_a,
                    bond_label: bond_label.clone(),
                    detail: format!(
                        "Explicit H on {anchor_name} (0-based atom {end_a}) defines Z/E stereochemistry of double bond {bond_label}; stripping H leaves {anchor_name} terminal (STEREONONE)."
                    ),
                });
                break;
            }
        }
    }

    // 2. Wedged or hashed explicit H on a stereocenter (especially critical in 2D SDFs)
    for hb in &lig.explicit_h_bonds {
        if !matches!(hb.bond_stereo, 1 | 6) || hb.heavy_idx >= n {
            continue;
        }
        let anchor = hb.heavy_idx;
        let has_other_heavy_wedge = adj[anchor]
            .iter()
            .any(|&(_, _, _, st)| matches!(st, 1 | 6));
        if !lig.has_3d_coords || !has_other_heavy_wedge {
            let anchor_name = &lig.atoms[anchor].id.atom_name;
            let wedge_lbl = if hb.bond_stereo == 1 { "up-wedge" } else { "down-hash" };
            let bond_label = format!("{anchor_name}-H (0-based atom {anchor})");
            warnings.push(StereoDefiningHWarning {
                kind: "wedged_chiral_h".to_string(),
                bond_atoms_zero_based: None,
                h_anchor_zero_based: anchor,
                bond_label: bond_label.clone(),
                detail: format!(
                    "Explicit {wedge_lbl} H bond on {bond_label} encodes tetrahedral stereochemistry; stripping H drops this stereo bond marker."
                ),
            });
        }
    }

    warnings
}

/// Converts raw bond orders (`1..=3` explicit, `4` aromatic) into valid Kekule `1..=3` bond orders.
pub fn kekulize_bond_orders(
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
    raw_orders: &[u8],
) -> Vec<u8> {
    let n = atoms.len();
    let mut deg = vec![0i32; n];
    for &(u, v) in bonds {
        if u < n && v < n {
            deg[u] += 1;
            deg[v] += 1;
        }
    }

    let mut orders = vec![1u8; bonds.len()];
    let mut aromatic_edges = Vec::new();
    for (bi, &(u, v)) in bonds.iter().enumerate() {
        let raw = raw_orders.get(bi).copied().unwrap_or(1);
        if raw == 4 {
            orders[bi] = 1;
            if u < n && v < n && u != v {
                aromatic_edges.push((bi, u, v));
            }
        } else {
            orders[bi] = raw.clamp(1, 3);
        }
    }

    if aromatic_edges.is_empty() {
        return orders;
    }

    let mut max_val = vec![4i32; n];
    for (i, atom) in atoms.iter().enumerate() {
        max_val[i] = match atom.elem.as_str() {
            "C" => 4,
            "N" => 3,
            "O" => 2,
            "S" => if deg[i] > 2 { 6 } else { 2 },
            "P" => if deg[i] > 3 { 5 } else { 3 },
            "F" | "CL" | "BR" | "I" => 1,
            _ => 4,
        };
    }

    let mut used_val = vec![0i32; n];
    for (bi, &(u, v)) in bonds.iter().enumerate() {
        if u < n && v < n {
            let ord = i32::from(orders[bi]);
            used_val[u] += ord;
            used_val[v] += ord;
        }
    }

    // Build adjacency over aromatic candidate vertices that still have spare valence >= 1.
    let mut eligible: Vec<bool> = (0..n).map(|i| used_val[i] < max_val[i]).collect();
    // Prefer carbon-carbon / C-N aromatic bonds first via greedy + augmenting-path matching.
    let mut adj: Vec<Vec<(usize, usize)>> = vec![Vec::new(); n];
    for &(bi, u, v) in &aromatic_edges {
        if eligible[u] && eligible[v] {
            adj[u].push((v, bi));
            adj[v].push((u, bi));
        }
    }

    let mut mate: Vec<Option<(usize, usize)>> = vec![None; n];
    for u in 0..n {
        if !eligible[u] || mate[u].is_some() {
            continue;
        }
        // BFS/DFS alternating path to maximize matched aromatic double bonds (handles odd cycles cleanly too via simple alternating paths).
        let mut visited = vec![false; n];
        fn try_augment(
            u: usize,
            adj: &[Vec<(usize, usize)>],
            mate: &mut [Option<(usize, usize)>],
            visited: &mut [bool],
        ) -> bool {
            visited[u] = true;
            for &(v, bi) in &adj[u] {
                if let Some((w, _)) = mate[v] {
                    if !visited[w] && try_augment(w, adj, mate, visited) {
                        mate[u] = Some((v, bi));
                        mate[v] = Some((u, bi));
                        return true;
                    }
                } else {
                    mate[u] = Some((v, bi));
                    mate[v] = Some((u, bi));
                    return true;
                }
            }
            false
        }
        let _ = try_augment(u, &adj, &mut mate, &mut visited);
        if mate[u].is_none() {
            eligible[u] = false;
        }
    }

    for &(bi, u, v) in &aromatic_edges {
        if matches!(mate[u], Some((mv, mbi)) if mv == v && mbi == bi)
            && used_val[u] < max_val[u]
            && used_val[v] < max_val[v]
        {
            orders[bi] = 2;
            used_val[u] += 1;
            used_val[v] += 1;
        }
    }

    orders
}

/// Converts [`ReceptorAuxData`] metal atoms into [`ParsedAtom`] entries for interaction analysis.
pub fn aux_metals_to_parsed_atoms(aux: &ReceptorAuxData) -> Vec<ParsedAtom> {
    aux.metal_atoms
        .iter()
        .map(|m| ParsedAtom {
            id: CanonicalAtomId {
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
        .collect()
}

/// Detects receptor format from filename extension or text markers.
pub fn detect_receptor_format(
    filename: &str,
    content: &str,
    explicit: Option<ReceptorFormat>,
) -> Result<ReceptorFormat, CoreError> {
    if let Some(fmt) = explicit {
        return Ok(fmt);
    }
    let lower = filename.trim().to_ascii_lowercase();
    if lower.ends_with(".cif") || lower.ends_with(".mmcif") {
        return Ok(ReceptorFormat::Mmcif);
    }
    if lower.ends_with(".pdb") || lower.ends_with(".ent") {
        return Ok(ReceptorFormat::Pdb);
    }
    if let Some((_, ext)) = lower.rsplit_once('.') {
        if !ext.is_empty() && !matches!(ext, "txt") {
            let safe_name = crate::safe_display_filename(filename, "structure file");
            return Err(CoreError::UnsupportedFormat(format!(
                "unsupported receptor file extension '.{ext}' in {safe_name:?}; expected .pdb, .cif, or .mmcif"
            )));
        }
    }
    let trimmed = content.trim_start();
    if trimmed.starts_with("data_") || content.contains("_atom_site.") {
        return Ok(ReceptorFormat::Mmcif);
    }
    if content.lines().any(|l| {
        let rec = l.get(0..6).unwrap_or("").trim();
        matches!(rec, "ATOM" | "HETATM" | "HEADER" | "TITLE")
    }) {
        return Ok(ReceptorFormat::Pdb);
    }
    Err(CoreError::UnsupportedFormat(format!(
        "could not determine receptor format for {filename:?}; expected .pdb or .cif/.mmcif"
    )))
}

/// Detects ligand library format from filename extension or content markers.
pub fn detect_ligand_format(
    filename: &str,
    content: &str,
    explicit: Option<LigandFormat>,
) -> Result<LigandFormat, CoreError> {
    if let Some(fmt) = explicit {
        return Ok(fmt);
    }
    let lower = filename.trim().to_ascii_lowercase();
    if lower.ends_with(".sdf") || lower.ends_with(".sd") || lower.ends_with(".mol") {
        return Ok(LigandFormat::Sdf);
    }
    if lower.ends_with(".mol2") {
        return Ok(LigandFormat::Mol2);
    }
    if let Some((_, ext)) = lower.rsplit_once('.') {
        if !ext.is_empty() && !matches!(ext, "txt") {
            let safe_name = crate::safe_display_filename(filename, "ligand file");
            return Err(CoreError::UnsupportedFormat(format!(
                "unsupported ligand file extension '.{ext}' in {safe_name:?}; expected .sdf or .mol2"
            )));
        }
    }
    if content.contains("@<TRIPOS>MOLECULE") {
        return Ok(LigandFormat::Mol2);
    }
    if content.contains("V2000") || content.contains("V3000") || content.contains("$$$$") {
        return Ok(LigandFormat::Sdf);
    }
    Err(CoreError::UnsupportedFormat(format!(
        "could not determine ligand format for {filename:?}; expected .sdf or .mol2"
    )))
}

/// Extracts [`ReceptorAuxData`] from raw PDB text centered at `centroid`.
pub fn parse_pdb_aux_records(
    pdb_text: &str,
    ligand_res: &str,
    centroid: [f64; 3],
) -> ReceptorAuxData {
    parse_pdb_aux_records_with_instance(pdb_text, None, ligand_res, centroid)
}

/// Extracts [`ReceptorAuxData`] from raw PDB text matching the exact primary ligand residue instance
/// `(model, chain, res_seq, ins_code, res_name)` so duplicate residue names at other sites are preserved (`T-6a`).
pub fn parse_pdb_aux_records_with_instance(
    pdb_text: &str,
    primary_instance: Option<&LigandInstanceKey>,
    fallback_ligand_res: &str,
    centroid: [f64; 3],
) -> ReceptorAuxData {
    let mut current_model: u16 = 1;
    let mut waters = Vec::new();
    let mut cofactor_atoms = Vec::new();
    let mut metal_atoms = Vec::new();
    let mut cofactors_map: BTreeMap<LigandInstanceKey, String> = BTreeMap::new();
    let mut explicit_ligand_h = Vec::new();
    let mut metal_warnings = Vec::new();
    let mut het_group_map: BTreeMap<LigandInstanceKey, (usize, String)> = BTreeMap::new();
    let mut receptor_explicit_h_count: usize = 0;
    let (altloc_winners, altloc_decisions) =
        crate::receptor_prep::resolve_pdb_altloc_winners(pdb_text);
    let mut ssbond_pairs: Vec<crate::receptor_prep::DisulfideResPair> = Vec::new();
    let mut modres_records: Vec<String> = Vec::new();

    for line in pdb_text.lines() {
        let bytes = line.as_bytes();
        let rec = slice_ascii(bytes, 0, 6).trim();
        match rec {
            "SSBOND" => {
                let c1 = slice_ascii(bytes, 15, 16).trim();
                let c2 = slice_ascii(bytes, 29, 30).trim();
                if let (Ok(s1), Ok(s2)) = (
                    slice_ascii(bytes, 17, 21).trim().parse::<i32>(),
                    slice_ascii(bytes, 31, 35).trim().parse::<i32>(),
                ) {
                    let ch1 = if c1.is_empty() { "A" } else { c1 }.to_string();
                    let ch2 = if c2.is_empty() { "A" } else { c2 }.to_string();
                    let ic1 = byte_char_or_space(bytes, 21);
                    let ic2 = byte_char_or_space(bytes, 35);
                    ssbond_pairs.push(((ch1, s1, ic1), (ch2, s2, ic2)));
                }
            }
            "MODRES" => {
                let rname = slice_ascii(bytes, 12, 15).trim().to_ascii_uppercase();
                let ch = slice_ascii(bytes, 16, 17).trim();
                let ch_s = if ch.is_empty() { "A" } else { ch };
                let seq = slice_ascii(bytes, 18, 22).trim();
                let std_r = slice_ascii(bytes, 24, 27).trim().to_ascii_uppercase();
                if !rname.is_empty() {
                    let label = if std_r.is_empty() {
                        format!("{rname} {ch_s}:{seq}")
                    } else {
                        format!("{rname} {ch_s}:{seq} (std:{std_r})")
                    };
                    if !modres_records.contains(&label) {
                        modres_records.push(label);
                    }
                }
            }
            "MODEL" => {
                if let Ok(m) = slice_ascii(bytes, 6, 14).trim().parse::<u16>() {
                    current_model = m;
                }
            }
            "ATOM" => {
                let alt_loc = byte_char_or_space(bytes, 16);
                if alt_loc != ' ' {
                    let ch_raw = slice_ascii(bytes, 21, 22).trim();
                    let ch = if ch_raw.is_empty() { "A" } else { ch_raw };
                    let rs = slice_ascii(bytes, 22, 26).trim().parse::<i32>().unwrap_or(0);
                    let ic = byte_char_or_space(bytes, 26);
                    let winner = altloc_winners
                        .get(&(current_model, ch.to_string(), rs, ic))
                        .copied()
                        .unwrap_or('A');
                    if alt_loc != winner {
                        continue;
                    }
                }
                let atom_name = slice_ascii(bytes, 12, 16).trim();
                let raw_elem = slice_ascii(bytes, 76, 78).trim().to_ascii_uppercase();
                let elem = if !raw_elem.is_empty() {
                    raw_elem
                } else {
                    atom_name
                        .chars()
                        .find(|c| c.is_ascii_alphabetic())
                        .map(|c| c.to_ascii_uppercase().to_string())
                        .unwrap_or_default()
                };
                if elem == "H" || elem == "D" {
                    receptor_explicit_h_count += 1;
                }
            }
            "HETATM" => {
                let alt_loc = byte_char_or_space(bytes, 16);
                if alt_loc != ' ' {
                    let ch_raw = slice_ascii(bytes, 21, 22).trim();
                    let ch = if ch_raw.is_empty() { "A" } else { ch_raw };
                    let rs = slice_ascii(bytes, 22, 26).trim().parse::<i32>().unwrap_or(0);
                    let ic = byte_char_or_space(bytes, 26);
                    let winner = altloc_winners
                        .get(&(current_model, ch.to_string(), rs, ic))
                        .copied()
                        .unwrap_or('A');
                    if alt_loc != winner {
                        continue;
                    }
                }
                let serial = slice_ascii(bytes, 6, 11).trim().parse::<i32>().unwrap_or(0);
                let atom_name = slice_ascii(bytes, 12, 16).trim().to_string();
                let res_name = slice_ascii(bytes, 17, 20).trim().to_ascii_uppercase();
                let chain_raw = slice_ascii(bytes, 21, 22).trim();
                let chain = if chain_raw.is_empty() {
                    "A".to_string()
                } else {
                    chain_raw.to_string()
                };
                let Ok(res_seq) = slice_ascii(bytes, 22, 26).trim().parse::<i32>() else {
                    continue;
                };
                let ins_code = byte_char_or_space(bytes, 26);
                let (Ok(rx), Ok(ry), Ok(rz)) = (
                    slice_ascii(bytes, 30, 38).trim().parse::<f64>(),
                    slice_ascii(bytes, 38, 46).trim().parse::<f64>(),
                    slice_ascii(bytes, 46, 54).trim().parse::<f64>(),
                ) else {
                    continue;
                };
                if !rx.is_finite() || !ry.is_finite() || !rz.is_finite() {
                    continue;
                }
                let x = rx - centroid[0];
                let y = ry - centroid[1];
                let z = rz - centroid[2];

                let raw_elem = slice_ascii(bytes, 76, 78).trim().to_ascii_uppercase();
                let elem = if !raw_elem.is_empty() {
                    raw_elem.clone()
                } else {
                    atom_name
                        .chars()
                        .find(|c| c.is_ascii_alphabetic())
                        .map(|c| c.to_ascii_uppercase().to_string())
                        .unwrap_or_else(|| "C".to_string())
                };

                let is_primary_ligand = match primary_instance {
                    Some(pk) => {
                        current_model == pk.0
                            && chain == pk.1
                            && res_seq == pk.2
                            && ins_code == pk.3
                            && res_name == pk.4
                    }
                    None => !fallback_ligand_res.is_empty() && res_name == fallback_ligand_res,
                };
                if is_primary_ligand {
                    if elem == "H" || elem == "D" {
                        explicit_ligand_h.push([x, y, z]);
                    } else {
                        let key = (current_model, chain.clone(), res_seq, ins_code, res_name.clone());
                        let entry = het_group_map
                            .entry(key)
                            .or_insert_with(|| (0, "bound_ligand".to_string()));
                        entry.0 += 1;
                    }
                    continue;
                }

                if matches!(res_name.as_str(), "HOH" | "WAT" | "DOD") {
                    if elem == "H" || elem == "D" {
                        receptor_explicit_h_count += 1;
                    } else {
                        waters.push(AuxWaterAtom {
                            model: current_model,
                            chain,
                            res_seq,
                            ins_code,
                            x,
                            y,
                            z,
                            atom_name,
                        });
                    }
                    continue;
                }

                if elem == "H" || elem == "D" {
                    receptor_explicit_h_count += 1;
                    continue;
                }

                if let Some(sym) = detect_cofactor_symbol_from_het(&res_name, &atom_name, &raw_elem) {
                    let ins_suffix = if ins_code == ' ' {
                        String::new()
                    } else {
                        ins_code.to_string()
                    };
                    let label = format!("{sym} {chain}:{res_seq}{ins_suffix}");
                    cofactors_map.insert((current_model, chain.clone(), res_seq, ins_code, sym.to_string()), label);
                }

                let mut is_unsupported_metal = false;
                let (is_metal, norm_elem) = match resolve_het_metal_element(&res_name, &atom_name, &raw_elem) {
                    HetMetalResolution::Metal(sym) => (true, sym.to_string()),
                    HetMetalResolution::UnsupportedMetal { element, .. } => {
                        is_unsupported_metal = true;
                        let msg = crate::format_unsupported_metal_warning(
                            element, &res_name, &chain, res_seq,
                        );
                        if !metal_warnings.contains(&msg) {
                            metal_warnings.push(msg);
                        }
                        (false, elem)
                    }
                    HetMetalResolution::Conflict {
                        res_name: rn,
                        atom_name: an,
                        explicit_elem,
                        expected_metal,
                    } => {
                        let msg = if explicit_elem.is_empty() || explicit_elem == "<blank>" {
                            format!(
                                "Ambiguous metal residue {rn} {chain}:{res_seq} atom '{an}' (blank element; expected {expected_metal}) — excluded from metal ions."
                            )
                        } else {
                            format!(
                                "Conflicting metal element on {rn} {chain}:{res_seq} atom '{an}' (explicit element '{explicit_elem}' disagrees with {expected_metal}) — excluded from metal ions."
                            )
                        };
                        if !metal_warnings.contains(&msg) {
                            metal_warnings.push(msg);
                        }
                        (false, elem)
                    }
                    HetMetalResolution::NotMetal => (false, elem),
                };

                let role = if is_metal && canonical_organic_cofactor(&res_name).is_none() {
                    "metal"
                } else if canonical_organic_cofactor(&res_name).is_some() {
                    "cofactor"
                } else if is_unsupported_metal {
                    "unsupported_metal"
                } else if is_solvent_or_buffer_res(&res_name) {
                    "solvent_buffer"
                } else {
                    "other_hetatm"
                };
                let grp_key = (current_model, chain.clone(), res_seq, ins_code, res_name.clone());
                let grp_entry = het_group_map
                    .entry(grp_key)
                    .or_insert_with(|| (0, role.to_string()));
                grp_entry.0 += 1;
                if role == "cofactor" {
                    grp_entry.1 = "cofactor".to_string();
                }

                let rec_atom = AuxHetAtom {
                    model: current_model,
                    chain,
                    res_seq,
                    ins_code,
                    serial,
                    res_name: res_name.clone(),
                    atom_name,
                    elem: norm_elem,
                    x,
                    y,
                    z,
                };

                if is_metal {
                    metal_atoms.push(rec_atom);
                } else if canonical_organic_cofactor(&res_name).is_some()
                    || !is_solvent_or_buffer_res(&res_name)
                {
                    cofactor_atoms.push(rec_atom);
                }
            }
            _ => {}
        }
    }

    let het_groups = het_group_map
        .into_iter()
        .map(|((model, chain, res_seq, ins_code, res_name), (atom_count, role))| AuxHetGroupSummary {
            model,
            chain,
            res_seq,
            ins_code,
            res_name,
            atom_count,
            role,
        })
        .collect();

    ReceptorAuxData {
        waters,
        cofactor_atoms,
        metal_atoms,
        metal_cofactor_labels: cofactors_map.into_values().collect(),
        explicit_ligand_h,
        metal_warnings,
        het_groups,
        receptor_explicit_h_count,
        altloc_decisions,
        ssbond_pairs,
        modres_records,
    }
}

/// Parses PDB or mmCIF receptor text into [`ParsedComplex`] and [`ReceptorAuxData`].
pub fn parse_receptor_text(
    id: &str,
    content: &str,
    format: ReceptorFormat,
    fnv1a_hex: String,
) -> Result<(ParsedComplex, ReceptorAuxData), CoreError> {
    parse_receptor_text_with_preferred(id, content, format, fnv1a_hex, None)
}

/// Parses PDB or mmCIF receptor text with an optional caller-designated primary ligand residue name.
pub fn parse_receptor_text_with_preferred(
    id: &str,
    content: &str,
    format: ReceptorFormat,
    fnv1a_hex: String,
    preferred_ligand_res: Option<&str>,
) -> Result<(ParsedComplex, ReceptorAuxData), CoreError> {
    match format {
        ReceptorFormat::Pdb => {
            let complex = parse_pdb_text_with_preferred(id, content, fnv1a_hex, preferred_ligand_res)?;
            if complex.protein_atoms.is_empty() && complex.ligand_atoms.is_empty() {
                return Err(CoreError::Parse {
                    id: id.to_ascii_uppercase(),
                    reason: "PDB file contains no ATOM or HETATM coordinates".to_string(),
                });
            }
            let primary_key = primary_ligand_instance_of(&complex);
            let aux = parse_pdb_aux_records_with_instance(
                content,
                primary_key.as_ref(),
                &complex.summary.ligand_res,
                complex.centroid,
            );
            Ok((complex, aux))
        }
        ReceptorFormat::Mmcif => cif::parse_cif_text_with_preferred(
            id,
            content,
            fnv1a_hex,
            preferred_ligand_res,
        ),
    }
}

/// Parses one or more small-molecule ligands from `.sdf` or `.mol2` content.
pub fn parse_ligands_text(
    source_file: &str,
    content: &str,
    format: LigandFormat,
) -> Result<(Vec<ParsedLigand>, Vec<String>), CoreError> {
    match format {
        LigandFormat::Sdf => sdf::parse_sdf_library(source_file, content),
        LigandFormat::Mol2 => mol2::parse_mol2_library(source_file, content),
    }
}

/// Standard IUPAC atomic weights (g/mol) for common organic/cofactor elements.
pub fn atomic_weight(elem: &str) -> f64 {
    match elem.to_ascii_uppercase().as_str() {
        "H" | "D" => 1.008,
        "B" => 10.81,
        "C" => 12.011,
        "N" => 14.007,
        "O" => 15.999,
        "F" => 18.998,
        "NA" => 22.99,
        "MG" => 24.305,
        "P" => 30.974,
        "S" => 32.06,
        "CL" => 35.45,
        "K" => 39.098,
        "CA" => 40.078,
        "MN" => 54.938,
        "FE" => 55.845,
        "CO" => 58.933,
        "NI" => 58.693,
        "CU" => 63.546,
        "ZN" => 65.38,
        "BR" => 79.904,
        "CD" => 112.414,
        "I" => 126.904,
        _ => 12.011,
    }
}

/// Normalizes an element symbol (`C`, `N`, `CL`, `BR`, ...).
pub fn normalize_element_symbol(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "C".to_string();
    }
    let up = trimmed.to_ascii_uppercase();
    if matches!(
        up.as_str(),
        "H" | "D" | "C" | "N" | "O" | "S" | "P" | "F" | "CL" | "BR" | "I" | "B" | "ZN" | "MG"
            | "FE" | "CU" | "CA" | "MN" | "NA" | "K" | "SI" | "SE" | "CO" | "NI" | "AS" | "CD"
            | "HG" | "PT" | "AU" | "PB" | "LI" | "AL" | "SR" | "BA" | "SN" | "SB" | "TE"
    ) {
        if up == "D" {
            return "H".to_string();
        }
        return up;
    }
    // Check two-letter halogens/metals first
    let alpha: String = trimmed
        .chars()
        .filter(|c| c.is_ascii_alphabetic())
        .collect::<String>()
        .to_ascii_uppercase();
    if alpha.starts_with("CL") {
        "CL".to_string()
    } else if alpha.starts_with("BR") {
        "BR".to_string()
    } else if let Some(ch) = alpha.chars().next() {
        ch.to_string()
    } else {
        "C".to_string()
    }
}

/// Formats an element symbol into canonical IUPAC / MDL SDF / PDBQT TitleCase (`"CL"` -> `"Cl"`).
pub fn titlecase_element_symbol(raw: &str) -> String {
    let sym = normalize_element_symbol(raw);
    match sym.len() {
        0 => "C".to_string(),
        1 => sym,
        _ => {
            let mut chars = sym.chars();
            let first = chars.next().unwrap_or('C');
            let rest: String = chars.map(|c| c.to_ascii_lowercase()).collect();
            format!("{first}{rest}")
        }
    }
}

/// Computes Hill-system molecular formula and molecular weight from heavy atoms + explicit H count.
pub fn compute_formula_and_mw(heavy_atoms: &[ParsedAtom], explicit_h_count: usize) -> (String, f32) {
    let mut counts: BTreeMap<String, usize> = BTreeMap::new();
    let mut mw = (explicit_h_count as f64) * atomic_weight("H");
    if explicit_h_count > 0 {
        counts.insert("H".to_string(), explicit_h_count);
    }

    for atom in heavy_atoms {
        let sym = normalize_element_symbol(&atom.elem);
        mw += atomic_weight(&sym);
        let title_case = titlecase_element_symbol(&sym);
        *counts.entry(title_case).or_insert(0) += 1;
    }

    let mut formula = String::new();
    let mut append_el = |sym: &str, cnt: usize| {
        formula.push_str(sym);
        if cnt > 1 {
            formula.push_str(&cnt.to_string());
        }
    };

    let has_c = counts.contains_key("C");
    if let Some(c) = counts.remove("C") {
        append_el("C", c);
        if let Some(h) = counts.remove("H") {
            append_el("H", h);
        }
    } else if !has_c {
        // Without carbon, Hill order is purely alphabetical (including H)
    }

    let mut keys: Vec<String> = counts.keys().cloned().collect();
    keys.sort();
    for k in keys {
        if let Some(cnt) = counts.get(&k).copied() {
            append_el(&k, cnt);
        }
    }

    let mw_rounded = ((mw * 100.0).round() / 100.0) as f32;
    (formula, mw_rounded)
}

/// Checks whether coordinates contain non-zero 3D spread (at least two non-coincident atoms or non-zero Z).
pub fn has_non_planar_3d_coords(atoms: &[ParsedAtom]) -> bool {
    if atoms.is_empty() {
        return false;
    }
    let mut min_z = f32::INFINITY;
    let mut max_z = f32::NEG_INFINITY;
    let mut spread = 0.0_f32;
    let p0 = [atoms[0].x, atoms[0].y, atoms[0].z];
    for a in atoms {
        if !a.x.is_finite() || !a.y.is_finite() || !a.z.is_finite() {
            return false;
        }
        min_z = min_z.min(a.z);
        max_z = max_z.max(a.z);
        spread = spread.max((a.x - p0[0]).abs() + (a.y - p0[1]).abs() + (a.z - p0[2]).abs());
    }
    let has_z = (max_z - min_z) > 1e-3 || atoms.iter().any(|a| a.z.abs() > 1e-3);
    atoms.len() == 1 || (spread > 1e-3 && has_z)
}

/// Computes deterministic FNV-1a hex digest for arbitrary bytes.
pub fn fnv1a_hex_bytes(bytes: &[u8]) -> String {
    format!("{:08x}", fnv1a32(bytes))
}

/// Normalizes a raw file stem into a valid alphanumeric/underscore/hyphen ID.
pub fn sanitize_identifier(raw: &str, fallback: &str, max_len: usize) -> String {
    let mut out = String::new();
    for ch in raw.trim().chars() {
        if ch.is_ascii_alphanumeric() || ch == '_' || ch == '-' {
            out.push(ch);
        } else if !out.ends_with('_') && !out.is_empty() {
            out.push('_');
        }
        if out.len() >= max_len {
            break;
        }
    }
    let trimmed = out.trim_matches('_').to_string();
    if trimmed.is_empty() {
        let mut set_check: BTreeSet<char> = BTreeSet::new();
        set_check.insert('_');
        fallback.to_string()
    } else {
        trimmed
    }
}
