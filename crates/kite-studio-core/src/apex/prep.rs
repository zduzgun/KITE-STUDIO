//! Clean-room receptor and ligand preparation for KITE Apex.

use std::collections::{BTreeMap, BTreeSet, VecDeque};

use kite_proto::{
    ChemicalPrepAudit, CofactorRetention, FlexibleSideChainMode, GridBox, MetalRetention,
    PrepAuditWarning, PrepConfig, PrepHetGroupDecision, ProtonationMode, ReceptorPrepReport,
    WaterRetention,
};

/// Canonical preparation protocol version stamped into `ReceptorPrepReport` and `.kiteproj` provenance.
pub const PREP_PROTOCOL_VERSION: &str = "prep-v1-heuristic";

use crate::formats::{aux_metals_to_parsed_atoms, parse_pdb_aux_records_with_instance, ReceptorAuxData};
use crate::{primary_ligand_instance_of, CoreError, ParsedAtom, ParsedComplex};

/// Typed atom ready for KITE Apex pocket scoring and grid construction.
#[derive(Debug, Clone)]
pub struct PreppedAtom {
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub elem: String,
    pub charge: f64,
    pub vdw_radius: f64,
    pub is_donor: bool,
    pub is_acceptor: bool,
    pub is_hydrophobic: bool,
    pub is_metal: bool,
    pub is_hetatm: bool,
    pub metal_coordinating: bool,
    pub residue_key: (String, i32, char),
    pub atom_name: String,
    pub res_name: String,
}

/// A rotatable single-bond subtree on the ligand (or receptor side chain).
#[derive(Debug, Clone)]
pub struct RotamerSubtree {
    pub pivot_idx: usize,
    pub axis_idx: usize,
    pub moving_atoms: Vec<usize>,
}

/// Flexible receptor side-chain hinge definition.
#[derive(Debug, Clone)]
pub struct FlexibleSideChainHinge {
    pub label: String,
    pub anchor_idx: usize,
    pub axis_idx: usize,
    pub moving_receptor_atoms: Vec<usize>,
}

/// Complete prepared docking inputs derived from a `ParsedComplex`, raw PDB text, and `PrepConfig`.
#[derive(Debug, Clone)]
pub struct PreppedDockingInputs {
    pub complex_id: String,
    pub ligand_atoms: Vec<PreppedAtom>,
    pub ligand_bonds: Vec<(usize, usize)>,
    pub ligand_torsions: Vec<RotamerSubtree>,
    pub receptor_atoms: Vec<PreppedAtom>,
    pub flexible_hinges: Vec<FlexibleSideChainHinge>,
    pub prep_report: ReceptorPrepReport,
}

pub fn covalent_radius(elem: &str) -> f64 {
    match elem {
        "H" => 0.31,
        "C" => 0.76,
        "N" => 0.71,
        "O" => 0.66,
        "F" => 0.57,
        "P" => 1.07,
        "S" => 1.05,
        "CL" => 1.02,
        "BR" => 1.20,
        "I" => 1.39,
        _ => 0.77,
    }
}

pub fn vdw_radius(elem: &str) -> f64 {
    match elem {
        "H" => 1.20,
        "C" => 1.90,
        "N" => 1.75,
        "O" => 1.60,
        "S" => 2.00,
        "P" => 2.10,
        "F" => 1.50,
        "CL" => 1.90,
        "BR" => 2.05,
        "I" => 2.20,
        "ZN" => 1.39,
        "MG" => 1.30,
        "FE" => 1.40,
        "CU" => 1.40,
        "CA" => 1.74,
        "MN" => 1.40,
        "CO" => 1.52,
        "NI" => 1.63,
        "CD" => 1.58,
        _ => 1.80,
    }
}

fn electronegativity(elem: &str) -> f64 {
    match elem {
        "H" => 2.20,
        "C" => 2.55,
        "N" => 3.04,
        "O" => 3.44,
        "F" => 3.98,
        "P" => 2.19,
        "S" => 2.58,
        "CL" => 3.16,
        "BR" => 2.96,
        "I" => 2.66,
        _ => 2.50,
    }
}

fn default_ligand_box(complex: &ParsedComplex) -> GridBox {
    let mut min_xyz = [f64::INFINITY; 3];
    let mut max_xyz = [f64::NEG_INFINITY; 3];
    for atom in &complex.ligand_atoms {
        let cx = f64::from(atom.x) + complex.centroid[0];
        let cy = f64::from(atom.y) + complex.centroid[1];
        let cz = f64::from(atom.z) + complex.centroid[2];
        min_xyz[0] = min_xyz[0].min(cx);
        min_xyz[1] = min_xyz[1].min(cy);
        min_xyz[2] = min_xyz[2].min(cz);
        max_xyz[0] = max_xyz[0].max(cx);
        max_xyz[1] = max_xyz[1].max(cy);
        max_xyz[2] = max_xyz[2].max(cz);
    }
    if !min_xyz[0].is_finite() {
        return GridBox::default();
    }
    let pad2 = 8.0;
    GridBox {
        center: [
            ((min_xyz[0] + max_xyz[0]) * 0.5) as f32,
            ((min_xyz[1] + max_xyz[1]) * 0.5) as f32,
            ((min_xyz[2] + max_xyz[2]) * 0.5) as f32,
        ],
        size: [
            (max_xyz[0] - min_xyz[0] + pad2).max(12.0) as f32,
            (max_xyz[1] - min_xyz[1] + pad2).max(12.0) as f32,
            (max_xyz[2] - min_xyz[2] + pad2).max(12.0) as f32,
        ],
        padding_angstrom: 4.0,
    }
}

fn dist2(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    dx * dx + dy * dy + dz * dz
}

fn point_in_expanded_box(p: [f64; 3], box_centered_center: [f64; 3], half: [f64; 3], margin: f64) -> bool {
    (p[0] - box_centered_center[0]).abs() <= half[0] + margin
        && (p[1] - box_centered_center[1]).abs() <= half[1] + margin
        && (p[2] - box_centered_center[2]).abs() <= half[2] + margin
}

fn type_protein_atom(atom: &ParsedAtom, mode: ProtonationMode) -> PreppedAtom {
    let res = atom.id.res_name.as_str();
    let name = atom.id.atom_name.as_str();
    let elem = atom.elem.as_str();

    let mut charge = 0.0;
    let mut is_donor = false;
    let mut is_acceptor = false;
    let is_hydrophobic = elem == "C"
        && matches!(
            res,
            "ALA" | "VAL" | "LEU" | "ILE" | "MET" | "PHE" | "TRP" | "PRO" | "TYR"
        );

    if name == "N" && res != "PRO" {
        is_donor = true;
        charge = -0.15;
    } else if name == "O" || name == "OXT" {
        is_acceptor = true;
        charge = -0.35;
    } else {
        match (res, name) {
            ("ASP", "OD1" | "OD2") | ("GLU", "OE1" | "OE2") => {
                is_acceptor = true;
                match mode {
                    ProtonationMode::PhysiologicalPh74 => charge = -0.5,
                    ProtonationMode::BasicPh85 => charge = -0.55,
                    ProtonationMode::AcidicPh55 => {
                        charge = -0.15;
                        is_donor = true;
                    }
                    ProtonationMode::CrystalAsIs => charge = -0.4,
                }
            }
            ("LYS", "NZ") => match mode {
                ProtonationMode::BasicPh85 => {
                    charge = 0.35;
                    is_donor = true;
                    is_acceptor = true;
                }
                ProtonationMode::AcidicPh55 => {
                    charge = 1.0;
                    is_donor = true;
                }
                ProtonationMode::PhysiologicalPh74 | ProtonationMode::CrystalAsIs => {
                    charge = 0.9;
                    is_donor = true;
                }
            },
            ("ARG", "NH1" | "NH2" | "NE") => {
                charge = 0.33;
                is_donor = true;
            }
            ("HIS", "ND1" | "NE2") => match mode {
                ProtonationMode::AcidicPh55 => {
                    charge = 0.5;
                    is_donor = true;
                }
                ProtonationMode::BasicPh85 => {
                    charge = -0.05;
                    is_acceptor = true;
                }
                ProtonationMode::PhysiologicalPh74 | ProtonationMode::CrystalAsIs => {
                    charge = 0.15;
                    is_donor = true;
                    is_acceptor = true;
                }
            },
            ("CYS", "SG") => match mode {
                ProtonationMode::BasicPh85 => {
                    charge = -0.55;
                    is_acceptor = true;
                }
                _ => {
                    charge = -0.10;
                    is_donor = true;
                    is_acceptor = true;
                }
            },
            ("SER", "OG") | ("THR", "OG1") | ("TYR", "OH") => {
                charge = -0.25;
                is_donor = true;
                is_acceptor = true;
            }
            ("ASN", "ND2") | ("GLN", "NE2") | ("TRP", "NE1") => {
                charge = 0.12;
                is_donor = true;
            }
            ("ASN", "OD1") | ("GLN", "OE1") => {
                charge = -0.35;
                is_acceptor = true;
            }
            _ => {
                if matches!(elem, "N" | "O") {
                    is_acceptor = true;
                    is_donor = elem == "N";
                    charge = if elem == "O" { -0.25 } else { 0.1 };
                }
            }
        }
    }

    PreppedAtom {
        x: f64::from(atom.x),
        y: f64::from(atom.y),
        z: f64::from(atom.z),
        elem: atom.elem.clone(),
        charge,
        vdw_radius: vdw_radius(elem),
        is_donor,
        is_acceptor,
        is_hydrophobic,
        is_metal: false,
        is_hetatm: false,
        metal_coordinating: false,
        residue_key: (atom.id.chain.clone(), atom.id.res_seq, atom.id.ins_code),
        atom_name: atom.id.atom_name.clone(),
        res_name: atom.id.res_name.clone(),
    }
}

pub(crate) fn build_ligand_bonds(atoms: &[ParsedAtom]) -> Vec<(usize, usize)> {
    let mut bonds = Vec::new();
    for i in 0..atoms.len() {
        let ri = covalent_radius(&atoms[i].elem);
        let pi = [f64::from(atoms[i].x), f64::from(atoms[i].y), f64::from(atoms[i].z)];
        for (j, atom_j) in atoms.iter().enumerate().skip(i + 1) {
            let rj = covalent_radius(&atom_j.elem);
            let pj = [f64::from(atom_j.x), f64::from(atom_j.y), f64::from(atom_j.z)];
            let max_d = 1.25 * (ri + rj);
            let d2 = dist2(pi, pj);
            if d2 >= 0.16 && d2 <= max_d * max_d {
                bonds.push((i, j));
            }
        }
    }
    bonds
}

fn is_edge_in_ring(n: usize, adj: &[Vec<usize>], u: usize, v: usize) -> bool {
    let mut visited = vec![false; n];
    let mut queue = VecDeque::new();
    visited[u] = true;
    queue.push_back(u);
    while let Some(curr) = queue.pop_front() {
        if curr == v {
            return true;
        }
        for &nb in &adj[curr] {
            if (curr == u && nb == v) || (curr == v && nb == u) {
                continue;
            }
            if !visited[nb] {
                visited[nb] = true;
                queue.push_back(nb);
            }
        }
    }
    false
}

pub(crate) fn build_ligand_torsion_tree(atoms: &[ParsedAtom], bonds: &[(usize, usize)]) -> Vec<RotamerSubtree> {
    let n = atoms.len();
    if n < 4 || bonds.is_empty() {
        return Vec::new();
    }

    let mut adj = vec![Vec::new(); n];
    for &(u, v) in bonds {
        adj[u].push(v);
        adj[v].push(u);
    }

    // Identify carbonyl/amide carbons to avoid twisting rigid peptide-like bonds
    let mut is_carbonyl_c = vec![false; n];
    for i in 0..n {
        if atoms[i].elem == "C" {
            let pi = [f64::from(atoms[i].x), f64::from(atoms[i].y), f64::from(atoms[i].z)];
            for &nb in &adj[i] {
                if atoms[nb].elem == "O" {
                    let pn = [
                        f64::from(atoms[nb].x),
                        f64::from(atoms[nb].y),
                        f64::from(atoms[nb].z),
                    ];
                    if dist2(pi, pn) <= 1.29 * 1.29 {
                        is_carbonyl_c[i] = true;
                        break;
                    }
                }
            }
        }
    }

    // Choose root atom closest to center of mass with highest degree
    let mut com = [0.0_f64; 3];
    for a in atoms {
        com[0] += f64::from(a.x);
        com[1] += f64::from(a.y);
        com[2] += f64::from(a.z);
    }
    com[0] /= n as f64;
    com[1] /= n as f64;
    com[2] /= n as f64;

    let root = (0..n)
        .min_by(|&a, &b| {
            let da = dist2([f64::from(atoms[a].x), f64::from(atoms[a].y), f64::from(atoms[a].z)], com);
            let db = dist2([f64::from(atoms[b].x), f64::from(atoms[b].y), f64::from(atoms[b].z)], com);
            adj[b].len().cmp(&adj[a].len()).then_with(|| da.total_cmp(&db))
        })
        .unwrap_or(0);

    // BFS order from root so parent torsions precede child torsions
    let mut parent = vec![usize::MAX; n];
    let mut order = Vec::with_capacity(n);
    let mut visited = vec![false; n];
    let mut q = VecDeque::new();
    visited[root] = true;
    q.push_back(root);
    while let Some(u) = q.pop_front() {
        order.push(u);
        for &v in &adj[u] {
            if !visited[v] {
                visited[v] = true;
                parent[v] = u;
                q.push_back(v);
            }
        }
    }

    let mut subtrees = Vec::new();
    for &v in &order {
        let u = parent[v];
        if u == usize::MAX {
            continue;
        }
        // Non-terminal check
        if adj[u].len() < 2 || adj[v].len() < 2 {
            continue;
        }
        // Non-ring check
        if is_edge_in_ring(n, &adj, u, v) {
            continue;
        }
        // Avoid double/triple or rigid amide bonds
        let pu = [f64::from(atoms[u].x), f64::from(atoms[u].y), f64::from(atoms[u].z)];
        let pv = [f64::from(atoms[v].x), f64::from(atoms[v].y), f64::from(atoms[v].z)];
        let d = dist2(pu, pv).sqrt();
        let (ea, eb) = (atoms[u].elem.as_str(), atoms[v].elem.as_str());
        let is_short_double = match (ea, eb) {
            ("C", "C") => d < 1.39,
            ("C", "N") | ("N", "C") => {
                d < 1.37 || ((is_carbonyl_c[u] && eb == "N") || (is_carbonyl_c[v] && ea == "N")) && d < 1.40
            }
            ("C", "O") | ("O", "C") => d < 1.34,
            _ => false,
        };
        if is_short_double {
            continue;
        }

        // Collect all atoms in the downstream component on the `v` side
        let mut comp_vis = vec![false; n];
        let mut comp_q = VecDeque::new();
        let mut moving_atoms = Vec::new();
        comp_vis[v] = true;
        comp_q.push_back(v);
        while let Some(curr) = comp_q.pop_front() {
            if curr != v {
                moving_atoms.push(curr);
            }
            for &nb in &adj[curr] {
                if (curr == v && nb == u) || (curr == u && nb == v) {
                    continue;
                }
                if !comp_vis[nb] {
                    comp_vis[nb] = true;
                    comp_q.push_back(nb);
                }
            }
        }
        if !moving_atoms.is_empty() {
            subtrees.push(RotamerSubtree {
                pivot_idx: u,
                axis_idx: v,
                moving_atoms,
            });
        }
    }

    subtrees
}

pub fn prepare_ligand_atoms(
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
    explicit_h: &[[f64; 3]],
    prep: &PrepConfig,
) -> Vec<PreppedAtom> {
    let n = atoms.len();
    let mut adj = vec![Vec::new(); n];
    for &(u, v) in bonds {
        adj[u].push(v);
        adj[v].push(u);
    }

    // Count explicit hydrogens attached to each heavy atom if strip_explicit_h == false
    let mut attached_h = vec![0usize; n];
    if !prep.ligand.strip_explicit_h && !explicit_h.is_empty() {
        for &hp in explicit_h {
            let mut best_idx = None;
            let mut best_d2 = 1.30 * 1.30;
            for (idx, atom) in atoms.iter().enumerate() {
                let ap = [f64::from(atom.x), f64::from(atom.y), f64::from(atom.z)];
                let d2 = dist2(ap, hp);
                if d2 < best_d2 {
                    best_d2 = d2;
                    best_idx = Some(idx);
                }
            }
            if let Some(i) = best_idx {
                attached_h[i] += 1;
            }
        }
    }

    let mut charges = vec![0.0_f64; n];
    let mut donors = vec![false; n];
    let mut acceptors = vec![false; n];
    let mut hydrophobics = vec![false; n];

    for (i, atom) in atoms.iter().enumerate() {
        let elem = atom.elem.as_str();
        let deg = adj[i].len();
        let mut is_donor = false;
        let mut is_acceptor = false;
        let mut formal = 0.0;

        match elem {
            "N" => {
                is_acceptor = true;
                if !prep.ligand.strip_explicit_h && !explicit_h.is_empty() {
                    is_donor = attached_h[i] > 0;
                } else {
                    is_donor = deg < 3;
                }
                if deg <= 3 && matches!(prep.protonation_mode, ProtonationMode::AcidicPh55) {
                    formal = 0.35;
                    is_donor = true;
                } else if deg == 4 {
                    formal = 0.8;
                    is_donor = attached_h[i] > 0 || prep.ligand.strip_explicit_h;
                }
            }
            "O" => {
                is_acceptor = true;
                if !prep.ligand.strip_explicit_h && !explicit_h.is_empty() {
                    is_donor = attached_h[i] > 0;
                } else {
                    is_donor = deg == 1;
                }
                if deg == 1 && matches!(prep.protonation_mode, ProtonationMode::BasicPh85) {
                    formal = -0.45;
                    is_donor = false;
                }
            }
            "S" => {
                is_acceptor = true;
                if !prep.ligand.strip_explicit_h && !explicit_h.is_empty() {
                    is_donor = attached_h[i] > 0;
                }
            }
            "C" => {
                let bonded_polar = adj[i]
                    .iter()
                    .any(|&nb| matches!(atoms[nb].elem.as_str(), "N" | "O" | "F" | "CL" | "BR"));
                hydrophobics[i] = !bonded_polar;
            }
            "F" => {
                is_acceptor = true;
            }
            "CL" | "BR" | "I" => {
                // Free halide ions can accept H-bonds; covalent organic C-X acts as a sigma-hole halogen-bond donor rather than a generic HBA.
                is_acceptor = deg == 0;
            }
            _ => {}
        }

        charges[i] = formal;
        donors[i] = is_donor;
        acceptors[i] = is_acceptor;
    }

    if prep.ligand.assign_partial_charges && n > 0 {
        // Electronegativity equalization over covalent bonds
        for _iter in 0..6 {
            let mut delta = vec![0.0_f64; n];
            for &(u, v) in bonds {
                let chi_u = electronegativity(&atoms[u].elem) + charges[u] * 1.5;
                let chi_v = electronegativity(&atoms[v].elem) + charges[v] * 1.5;
                let flow = ((chi_u - chi_v) * 0.06).clamp(-0.18, 0.18);
                delta[u] -= flow;
                delta[v] += flow;
            }
            for i in 0..n {
                charges[i] = (charges[i] + delta[i]).clamp(-1.0, 1.0);
            }
        }
    } else {
        charges.fill(0.0);
    }

    atoms
        .iter()
        .enumerate()
        .map(|(i, atom)| PreppedAtom {
            x: f64::from(atom.x),
            y: f64::from(atom.y),
            z: f64::from(atom.z),
            elem: atom.elem.clone(),
            charge: charges[i],
            vdw_radius: vdw_radius(&atom.elem),
            is_donor: donors[i],
            is_acceptor: acceptors[i],
            is_hydrophobic: hydrophobics[i],
            is_metal: false,
            is_hetatm: true,
            metal_coordinating: false,
            residue_key: (atom.id.chain.clone(), atom.id.res_seq, atom.id.ins_code),
            atom_name: atom.id.atom_name.clone(),
            res_name: atom.id.res_name.clone(),
        })
        .collect()
}

fn is_polar_flex_residue(res_name: &str) -> bool {
    matches!(
        res_name,
        "SER" | "THR" | "TYR" | "ASN" | "GLN" | "ASP" | "GLU" | "LYS" | "ARG" | "HIS" | "CYS"
    )
}

fn build_sidechain_hinge(
    receptor_atoms: &[PreppedAtom],
    chain: &str,
    res_seq: i32,
) -> Option<FlexibleSideChainHinge> {
    let mut ca_idx = None;
    let mut cb_idx = None;
    let mut distal = Vec::new();
    let mut res_name = String::new();

    for (idx, a) in receptor_atoms.iter().enumerate() {
        if a.is_metal || a.residue_key.0 != chain || a.residue_key.1 != res_seq {
            continue;
        }
        if res_name.is_empty() {
            res_name = a.res_name.clone();
        }
        match a.atom_name.as_str() {
            "N" | "C" | "O" | "OXT" => {}
            "CA" => ca_idx = Some(idx),
            "CB" => cb_idx = Some(idx),
            _ => distal.push(idx),
        }
    }

    if matches!(res_name.as_str(), "GLY" | "ALA" | "PRO") || distal.is_empty() {
        return None;
    }

    let anchor_idx = ca_idx?;
    let axis_idx = cb_idx?;
    Some(FlexibleSideChainHinge {
        label: format!("{res_name} {chain}:{res_seq}"),
        anchor_idx,
        axis_idx,
        moving_receptor_atoms: distal,
    })
}

/// Counts rotatable single bonds on a ligand molecule given its heavy atoms and bonds.
pub fn count_rotatable_bonds(atoms: &[ParsedAtom], bonds: &[(usize, usize)]) -> usize {
    build_ligand_torsion_tree(atoms, bonds).len()
}

/// Prepared receptor-side atoms and hinges reusable across an entire batch screening queue.
#[derive(Debug, Clone)]
pub struct PreppedReceptorSnapshot {
    pub receptor_atoms: Vec<PreppedAtom>,
    pub flexible_hinges: Vec<FlexibleSideChainHinge>,
    pub metals: Vec<ParsedAtom>,
    pub base_report: ReceptorPrepReport,
}

pub fn inspect_receptor_prep_with_config_text(
    id: &str,
    pdb_text: &str,
    fnv1a_hex: String,
    prep: &PrepConfig,
) -> Result<ReceptorPrepReport, CoreError> {
    let complex = crate::parse_pdb_text(id, pdb_text, fnv1a_hex)?;
    let box_hint = default_ligand_box(&complex);
    let prepped = prepare_docking_inputs(&complex, pdb_text, &box_hint, prep)?;
    Ok(prepped.prep_report)
}

pub fn inspect_receptor_prep_with_aux(
    complex: &ParsedComplex,
    aux: &ReceptorAuxData,
    prep: &PrepConfig,
) -> Result<ReceptorPrepReport, CoreError> {
    inspect_receptor_prep_with_aux_and_box(complex, aux, prep, None)
}

pub fn inspect_receptor_prep_with_aux_and_box(
    complex: &ParsedComplex,
    aux: &ReceptorAuxData,
    prep: &PrepConfig,
    grid_box: Option<&GridBox>,
) -> Result<ReceptorPrepReport, CoreError> {
    let owned_default = default_ligand_box(complex);
    let box_hint = grid_box.unwrap_or(&owned_default);
    let prepped = prepare_docking_inputs_from_parts(complex, aux, None, None, None, box_hint, prep)?;
    Ok(prepped.prep_report)
}

pub fn prepare_docking_inputs(
    complex: &ParsedComplex,
    pdb_text: &str,
    grid_box: &GridBox,
    prep: &PrepConfig,
) -> Result<PreppedDockingInputs, CoreError> {
    let primary_key = primary_ligand_instance_of(complex);
    let aux = parse_pdb_aux_records_with_instance(
        pdb_text,
        primary_key.as_ref(),
        &complex.summary.ligand_res,
        complex.centroid,
    );
    prepare_docking_inputs_from_parts(complex, &aux, None, None, None, grid_box, prep)
}

pub fn prepare_receptor_snapshot(
    complex: &ParsedComplex,
    aux: &ReceptorAuxData,
    grid_box: &GridBox,
    prep: &PrepConfig,
) -> Result<PreppedReceptorSnapshot, CoreError> {
    let box_center = [
        f64::from(grid_box.center[0]) - complex.centroid[0],
        f64::from(grid_box.center[1]) - complex.centroid[1],
        f64::from(grid_box.center[2]) - complex.centroid[2],
    ];
    let half = [
        0.5 * f64::from(grid_box.size[0]),
        0.5 * f64::from(grid_box.size[1]),
        0.5 * f64::from(grid_box.size[2]),
    ];

    let mut receptor_atoms: Vec<PreppedAtom> = complex
        .protein_atoms
        .iter()
        .map(|a| type_protein_atom(a, prep.protonation_mode))
        .collect();

    // Metals
    let mut active_metal_coords = Vec::new();
    for m in &aux.metal_atoms {
        let mp = [m.x, m.y, m.z];
        match prep.metal_retention {
            MetalRetention::StripAll => {}
            MetalRetention::RetainPassive => {
                active_metal_coords.push(mp);
                receptor_atoms.push(PreppedAtom {
                    x: m.x,
                    y: m.y,
                    z: m.z,
                    elem: m.elem.clone(),
                    charge: 0.0,
                    vdw_radius: vdw_radius(&m.elem),
                    is_donor: false,
                    is_acceptor: false,
                    is_hydrophobic: false,
                    is_metal: true,
                    is_hetatm: true,
                    metal_coordinating: false,
                    residue_key: (m.chain.clone(), m.res_seq, m.ins_code),
                    atom_name: m.atom_name.clone(),
                    res_name: m.res_name.clone(),
                });
            }
            MetalRetention::RetainAndCoordinate => {
                active_metal_coords.push(mp);
                receptor_atoms.push(PreppedAtom {
                    x: m.x,
                    y: m.y,
                    z: m.z,
                    elem: m.elem.clone(),
                    charge: 2.0,
                    vdw_radius: vdw_radius(&m.elem),
                    is_donor: true,
                    is_acceptor: false,
                    is_hydrophobic: false,
                    is_metal: true,
                    is_hetatm: true,
                    metal_coordinating: true,
                    residue_key: (m.chain.clone(), m.res_seq, m.ins_code),
                    atom_name: m.atom_name.clone(),
                    res_name: m.res_name.clone(),
                });
            }
        }
    }

    // Cofactors & non-buffer HETATMs keyed by full residue instance (model, chain, res_seq, ins_code, res_name)
    let mut pocket_cofactor_res: BTreeSet<(u16, String, i32, char, String)> = BTreeSet::new();
    for c in &aux.cofactor_atoms {
        if point_in_expanded_box([c.x, c.y, c.z], box_center, half, 6.0) {
            pocket_cofactor_res.insert((
                c.model,
                c.chain.clone(),
                c.res_seq,
                c.ins_code,
                c.res_name.clone(),
            ));
        }
    }

    let mut retained_cofactors_set: BTreeSet<String> = BTreeSet::new();
    if prep.metal_retention != MetalRetention::StripAll {
        for m in &aux.metal_atoms {
            let ins_s = if m.ins_code == ' ' {
                String::new()
            } else {
                m.ins_code.to_string()
            };
            retained_cofactors_set.insert(format!("{} {}:{}{ins_s}", m.res_name, m.chain, m.res_seq));
        }
    }

    for c in &aux.cofactor_atoms {
        let key = (
            c.model,
            c.chain.clone(),
            c.res_seq,
            c.ins_code,
            c.res_name.clone(),
        );
        let keep = match prep.cofactor_retention {
            CofactorRetention::RetainAll => true,
            CofactorRetention::RetainPocketOnly => pocket_cofactor_res.contains(&key),
            CofactorRetention::StripAll => false,
        };
        if keep {
            let ins_s = if c.ins_code == ' ' {
                String::new()
            } else {
                c.ins_code.to_string()
            };
            retained_cofactors_set.insert(format!("{} {}:{}{ins_s}", c.res_name, c.chain, c.res_seq));
            let is_polar = matches!(c.elem.as_str(), "N" | "O" | "S");
            receptor_atoms.push(PreppedAtom {
                x: c.x,
                y: c.y,
                z: c.z,
                elem: c.elem.clone(),
                charge: if c.elem == "O" { -0.3 } else { 0.05 },
                vdw_radius: vdw_radius(&c.elem),
                is_donor: c.elem == "N",
                is_acceptor: is_polar,
                is_hydrophobic: c.elem == "C",
                is_metal: false,
                is_hetatm: true,
                metal_coordinating: false,
                residue_key: (c.chain.clone(), c.res_seq, c.ins_code),
                atom_name: c.atom_name.clone(),
                res_name: c.res_name.clone(),
            });
        }
    }

    // Waters
    let mut unique_water_residues: BTreeSet<(u16, String, i32, char)> = BTreeSet::new();
    let mut retained_water_residues: BTreeSet<(u16, String, i32, char)> = BTreeSet::new();
    for w in &aux.waters {
        unique_water_residues.insert((w.model, w.chain.clone(), w.res_seq, w.ins_code));
        let wp = [w.x, w.y, w.z];
        let keep = match prep.water_retention {
            WaterRetention::StripBulk => false,
            WaterRetention::RetainAll => true,
            WaterRetention::RetainBridging => {
                let near_ligand = complex.ligand_atoms.iter().any(|la| {
                    dist2(wp, [f64::from(la.x), f64::from(la.y), f64::from(la.z)]) <= 3.5 * 3.5
                });
                let near_metal = active_metal_coords
                    .iter()
                    .any(|&mp| dist2(wp, mp) <= 3.5 * 3.5);
                near_ligand || near_metal
            }
        };
        if keep {
            retained_water_residues.insert((w.model, w.chain.clone(), w.res_seq, w.ins_code));
            receptor_atoms.push(PreppedAtom {
                x: w.x,
                y: w.y,
                z: w.z,
                elem: "O".to_string(),
                charge: -0.4,
                vdw_radius: vdw_radius("O"),
                is_donor: true,
                is_acceptor: true,
                is_hydrophobic: false,
                is_metal: false,
                is_hetatm: true,
                metal_coordinating: false,
                residue_key: (w.chain.clone(), w.res_seq, w.ins_code),
                atom_name: w.atom_name.clone(),
                res_name: "HOH".to_string(),
            });
        }
    }

    // Flexible side chains
    let mut warnings = Vec::new();
    let mut flexible_hinges = Vec::new();
    let max_flex = prep.flexible_side_chains.max_residues as usize;

    match prep.flexible_side_chains.mode {
        FlexibleSideChainMode::Rigid => {}
        FlexibleSideChainMode::PocketPolarAuto => {
            if max_flex > 0 {
                let mut candidates: BTreeMap<(String, i32), f64> = BTreeMap::new();
                for atom in &complex.protein_atoms {
                    if !is_polar_flex_residue(&atom.id.res_name) {
                        continue;
                    }
                    let ap = [f64::from(atom.x), f64::from(atom.y), f64::from(atom.z)];
                    if !point_in_expanded_box(ap, box_center, half, 4.5) {
                        continue;
                    }
                    let mut min_d2 = f64::INFINITY;
                    for la in &complex.ligand_atoms {
                        let d2 = dist2(ap, [f64::from(la.x), f64::from(la.y), f64::from(la.z)]);
                        if d2 < min_d2 {
                            min_d2 = d2;
                        }
                    }
                    if min_d2 <= 4.5 * 4.5 || point_in_expanded_box(ap, box_center, half, 0.0) {
                        let key = (atom.id.chain.clone(), atom.id.res_seq);
                        candidates
                            .entry(key)
                            .and_modify(|d| *d = d.min(min_d2))
                            .or_insert(min_d2);
                    }
                }
                let mut sorted: Vec<((String, i32), f64)> = candidates.into_iter().collect();
                sorted.sort_by(|a, b| a.1.total_cmp(&b.1).then_with(|| a.0.cmp(&b.0)));
                for ((chain, res_seq), _) in sorted {
                    if flexible_hinges.len() >= max_flex {
                        break;
                    }
                    if let Some(hinge) = build_sidechain_hinge(&receptor_atoms, &chain, res_seq) {
                        flexible_hinges.push(hinge);
                    }
                }
            }
        }
        FlexibleSideChainMode::ExplicitResidues => {
            for spec_str in &prep.flexible_side_chains.residues {
                let trimmed = spec_str.trim();
                let Some((chain_part, seq_part)) = trimmed.split_once(':') else {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "prep.flexible_side_chains.residues".to_string(),
                        reason: format!("invalid residue specifier {trimmed:?}; expected CHAIN:RESSEQ"),
                    });
                };
                let chain = chain_part.trim();
                let Ok(res_seq) = seq_part.trim().parse::<i32>() else {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "prep.flexible_side_chains.residues".to_string(),
                        reason: format!("invalid residue number in {trimmed:?}"),
                    });
                };
                let exists = complex
                    .protein_atoms
                    .iter()
                    .any(|a| a.id.chain == chain && a.id.res_seq == res_seq);
                if !exists {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "prep.flexible_side_chains.residues".to_string(),
                        reason: format!("residue {chain}:{res_seq} not found in receptor"),
                    });
                }
                if let Some(hinge) = build_sidechain_hinge(&receptor_atoms, chain, res_seq) {
                    flexible_hinges.push(hinge);
                } else {
                    warnings.push(format!(
                        "Explicit flexible residue {chain}:{res_seq} lacks a rotatable side-chain bond and remains rigid."
                    ));
                }
            }
        }
    }

    // Build complete pre-run HETATM group decision ledger (T-6a)
    let mut het_group_decisions: Vec<PrepHetGroupDecision> = Vec::new();
    let mut stripped_buffer_atoms: usize = 0;
    let mut stripped_buffer_labels: Vec<String> = Vec::new();
    let mut other_het_labels: Vec<String> = Vec::new();

    for grp in &aux.het_groups {
        let key = (
            grp.model,
            grp.chain.clone(),
            grp.res_seq,
            grp.ins_code,
            grp.res_name.clone(),
        );
        let ins_str = if grp.ins_code == ' ' {
            String::new()
        } else {
            grp.ins_code.to_string()
        };
        let label = format!("{} {}:{}{ins_str} ({})", grp.res_name, grp.chain, grp.res_seq, grp.atom_count);

        let (action, reason) = match grp.role.as_str() {
            "cofactor" => match prep.cofactor_retention {
                CofactorRetention::RetainAll => (
                    "retained".to_string(),
                    "Retained in receptor (Cofactor policy: Retain All)".to_string(),
                ),
                CofactorRetention::RetainPocketOnly => {
                    if pocket_cofactor_res.contains(&key) {
                        (
                            "retained".to_string(),
                            "Retained in receptor (within 6 Å of docking box under Pocket Only policy)".to_string(),
                        )
                    } else {
                        (
                            "removed".to_string(),
                            "Removed (outside 6 Å of docking box under Pocket Only policy)".to_string(),
                        )
                    }
                }
                CofactorRetention::StripAll => (
                    "removed".to_string(),
                    "Removed by user Cofactor policy (Strip All)".to_string(),
                ),
            },
            "other_hetatm" => {
                other_het_labels.push(label.clone());
                match prep.cofactor_retention {
                    CofactorRetention::RetainAll => (
                        "retained".to_string(),
                        "Non-buffer HETATM retained under Cofactor policy (Retain All) — review if unintended".to_string(),
                    ),
                    CofactorRetention::RetainPocketOnly => {
                        if pocket_cofactor_res.contains(&key) {
                            (
                                "retained".to_string(),
                                "Non-buffer HETATM retained (within 6 Å of docking box under Pocket Only policy)".to_string(),
                            )
                        } else {
                            (
                                "removed".to_string(),
                                "Non-buffer HETATM removed (outside 6 Å of docking box under Pocket Only policy)".to_string(),
                            )
                        }
                    }
                    CofactorRetention::StripAll => (
                        "removed".to_string(),
                        "Non-buffer HETATM removed by Cofactor policy (Strip All)".to_string(),
                    ),
                }
            }
            "metal" => match prep.metal_retention {
                MetalRetention::RetainAndCoordinate => (
                    "retained".to_string(),
                    "Retained in receptor with coordination typing (Retain & Coordinate)".to_string(),
                ),
                MetalRetention::RetainPassive => (
                    "retained".to_string(),
                    "Retained in receptor as passive steric ion (Retain Passive)".to_string(),
                ),
                MetalRetention::StripAll => (
                    "removed".to_string(),
                    "Removed by user Metal policy (Strip All)".to_string(),
                ),
            },
            "unsupported_metal" => match prep.cofactor_retention {
                CofactorRetention::RetainAll => (
                    "retained".to_string(),
                    "Retained as non-coordinating HETATM; excluded from automatic metal coordination".to_string(),
                ),
                CofactorRetention::RetainPocketOnly => {
                    if pocket_cofactor_res.contains(&key) {
                        (
                            "retained".to_string(),
                            "Retained in pocket as non-coordinating HETATM; excluded from metal coordination".to_string(),
                        )
                    } else {
                        (
                            "removed".to_string(),
                            "Outside pocket (Pocket Only policy); excluded from metal coordination".to_string(),
                        )
                    }
                }
                CofactorRetention::StripAll => (
                    "removed".to_string(),
                    "Removed by Cofactor policy (Strip All); excluded from metal coordination".to_string(),
                ),
            },
            "bound_ligand" => (
                "extracted_as_ligand".to_string(),
                "Identified as receptor bound ligand (excluded from receptor atoms; replaced if an external library ligand is selected)".to_string(),
            ),
            "solvent_buffer" => {
                stripped_buffer_atoms += grp.atom_count;
                stripped_buffer_labels.push(label);
                (
                    "removed".to_string(),
                    "Stripped as crystallographic solvent/buffer/excipient".to_string(),
                )
            }
            _ => (
                "removed".to_string(),
                "Excluded during receptor preparation".to_string(),
            ),
        };

        het_group_decisions.push(PrepHetGroupDecision {
            model: grp.model,
            chain: grp.chain.clone(),
            res_seq: grp.res_seq,
            ins_code: ins_str,
            res_name: grp.res_name.clone(),
            atom_count: grp.atom_count,
            role: grp.role.clone(),
            action,
            reason,
        });
    }

    let water_count = unique_water_residues.len();
    let retained_waters = retained_water_residues.len();
    if water_count > 0 {
        let (w_action, w_reason) = match prep.water_retention {
            WaterRetention::StripBulk => (
                "removed".to_string(),
                format!("All {water_count} crystallographic HOH water(s) stripped (Strip Bulk)"),
            ),
            WaterRetention::RetainAll => (
                "retained".to_string(),
                format!("All {retained_waters}/{water_count} crystallographic HOH water(s) retained (Retain All)"),
            ),
            WaterRetention::RetainBridging => {
                let act = if retained_waters == 0 {
                    "removed"
                } else if retained_waters == water_count {
                    "retained"
                } else {
                    "partially_retained"
                };
                (
                    act.to_string(),
                    format!("Retained {retained_waters}/{water_count} bridging HOH water(s) within 3.5 Å of ligand/metal"),
                )
            }
        };
        het_group_decisions.push(PrepHetGroupDecision {
            model: 1,
            chain: "*".to_string(),
            res_seq: 0,
            ins_code: String::new(),
            res_name: "HOH".to_string(),
            atom_count: water_count,
            role: "water".to_string(),
            action: w_action,
            reason: w_reason,
        });
    }

    let metal_cofactors = aux.metal_cofactor_labels.clone();
    for mw in &aux.metal_warnings {
        warnings.push(mw.clone());
    }
    let retained_cofactors: Vec<String> = retained_cofactors_set.into_iter().collect();
    let flexible_residues: Vec<String> = flexible_hinges.iter().map(|h| h.label.clone()).collect();

    if !metal_cofactors.is_empty() {
        warnings.push(format!(
            "Cofactor preservation required: detected {} metal/organic cofactor(s) ({}) — retained in receptor: {}.",
            metal_cofactors.len(),
            metal_cofactors.join(", "),
            if retained_cofactors.is_empty() {
                "none (stripped by current policy)".to_string()
            } else {
                retained_cofactors.join(", ")
            }
        ));
        if water_count > 0 {
            warnings.push(format!(
                "{water_count} crystallographic HOH water(s) present ({retained_waters} retained); inspect metal/cofactor-bridging waters before stripping bulk solvent."
            ));
        }
    } else if !other_het_labels.is_empty() {
        warnings.push(format!(
            "Additional non-buffer HETATM group(s) detected ({}) — review Cofactors policy before docking.",
            other_het_labels.join(", ")
        ));
    } else if !stripped_buffer_labels.is_empty() {
        warnings.push(format!(
            "No catalytic metals or biological cofactors detected; {} buffer/excipient group(s) ({stripped_buffer_atoms} atoms) flagged for removal.",
            stripped_buffer_labels.len()
        ));
    } else if water_count > 0 {
        warnings.push(format!(
            "Clean receptor confirmed: no metal/organic cofactors detected ({water_count} crystallographic HOH waters flagged for standard stripping)."
        ));
    } else {
        warnings.push(
            "Clean receptor confirmed: no metal/organic cofactors, crystallographic waters, or buffers detected."
                .to_string(),
        );
    }

    if !stripped_buffer_labels.is_empty() {
        warnings.push(format!(
            "Stripped crystallographic solvent/buffer group(s) ({stripped_buffer_atoms} atoms): {}.",
            stripped_buffer_labels.join(", ")
        ));
    }
    if aux.receptor_explicit_h_count > 0 {
        warnings.push(format!(
            "Stripped {} explicit hydrogen record(s) from receptor coordinates during heavy-atom staging.",
            aux.receptor_explicit_h_count
        ));
    }

    let mut unsupported_rec_elems: BTreeMap<String, usize> = BTreeMap::new();
    for a in &receptor_atoms {
        let up = a.elem.trim().to_ascii_uppercase();
        if crate::apex::vina::try_ad4_titlecase_element(&up).is_none() {
            *unsupported_rec_elems.entry(if up.is_empty() { "EMPTY".to_string() } else { up }).or_insert(0) += 1;
        }
    }
    if !unsupported_rec_elems.is_empty() {
        let summary: Vec<String> = unsupported_rec_elems
            .iter()
            .map(|(e, c)| format!("{e} x{c}"))
            .collect();
        warnings.push(format!(
            "Unsupported AD4 receptor element(s) detected ({}) — PDBQT export rejects silent fallback typing.",
            summary.join(", ")
        ));
    }

    let base_report = ReceptorPrepReport {
        complex_id: complex.summary.id.clone(),
        protein_atoms: complex.protein_atoms.len(),
        ligand_atoms: complex.ligand_atoms.len(),
        water_count,
        metal_cofactors,
        warnings,
        retained_waters,
        retained_cofactors,
        protonation_mode: prep.protonation_mode,
        flexible_residues,
        ligand_rotatable_bonds: 0,
        stripped_buffer_atoms,
        het_group_decisions,
        prep_protocol_version: Some(PREP_PROTOCOL_VERSION.to_string()),
        chemical_audit: None,
    };

    Ok(PreppedReceptorSnapshot {
        receptor_atoms,
        flexible_hinges,
        metals: aux_metals_to_parsed_atoms(aux),
        base_report,
    })
}

/// Computes a non-blocking, read-only pre-docking chemical audit for a ligand without altering
/// `prepare_ligand_atoms` or PDBQT serialization chemistry.
pub fn audit_ligand_chemistry(
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
    explicit_h: &[[f64; 3]],
    prep: &PrepConfig,
) -> ChemicalPrepAudit {
    let n = atoms.len();
    let protonation_engine = match prep.protonation_mode {
        ProtonationMode::PhysiologicalPh74 => "input_preserved_degree_heuristic_no_pka",
        ProtonationMode::AcidicPh55 => "heuristic_acidic_ph55_formal_shift_no_pka",
        ProtonationMode::BasicPh85 => "heuristic_basic_ph85_formal_shift_no_pka",
        ProtonationMode::CrystalAsIs => "input_preserved_as_is",
    }
    .to_string();
    let charge_model = if prep.ligand.assign_partial_charges {
        "electronegativity_equalization_6iter"
    } else {
        "zero_charges"
    }
    .to_string();

    if n == 0 {
        return ChemicalPrepAudit {
            prep_protocol_version: PREP_PROTOCOL_VERSION.to_string(),
            protonation_engine,
            charge_model,
            ..Default::default()
        };
    }

    // 1. Connected components on the active heavy-atom bond graph
    let mut bond_adj = vec![Vec::<usize>::new(); n];
    for &(u, v) in bonds {
        if u < n && v < n && u != v {
            bond_adj[u].push(v);
            bond_adj[v].push(u);
        }
    }
    let mut visited = vec![false; n];
    let mut connected_components = 0usize;
    for start in 0..n {
        if visited[start] {
            continue;
        }
        connected_components += 1;
        let mut q = VecDeque::new();
        visited[start] = true;
        q.push_back(start);
        while let Some(u) = q.pop_front() {
            for &v in &bond_adj[u] {
                if !visited[v] {
                    visited[v] = true;
                    q.push_back(v);
                }
            }
        }
    }

    // 2. Unsupported AutoDock4 elements
    let mut unsupported_set: BTreeSet<String> = BTreeSet::new();
    let mut unsupported_indices: Vec<usize> = Vec::new();
    for (idx, a) in atoms.iter().enumerate() {
        let up = a.elem.trim().to_ascii_uppercase();
        if crate::apex::vina::try_ad4_titlecase_element(&up).is_none() {
            unsupported_set.insert(if up.is_empty() {
                "EMPTY".to_string()
            } else {
                up
            });
            unsupported_indices.push(idx);
        }
    }
    let unsupported_ad4_elements: Vec<String> = unsupported_set.into_iter().collect();

    // 3. RDKit-calibrated MolGraph perception for read-only functional-group & valence auditing
    let mg = crate::medchem::build_mol_graph(atoms);
    let m = mg.elems.len();

    let mut groups: BTreeSet<String> = BTreeSet::new();
    let mut warnings: Vec<PrepAuditWarning> = Vec::new();

    if !unsupported_ad4_elements.is_empty() {
        warnings.push(PrepAuditWarning {
            code: "unsupported_ad4_element".to_string(),
            severity: "warn".to_string(),
            message: format!(
                "Unsupported AutoDock4 element(s): {} — Vina/PDBQT export refuses silent Carbon fallback.",
                unsupported_ad4_elements.join(", ")
            ),
            atom_indices: unsupported_indices,
        });
    }

    if connected_components > 1 {
        warnings.push(PrepAuditWarning {
            code: "disconnected_fragments".to_string(),
            severity: "warn".to_string(),
            message: format!(
                "Ligand contains {connected_components} disconnected covalent fragments (possible retained salt/counterion)."
            ),
            atom_indices: Vec::new(),
        });
    }

    // Classify carbonyl, sulfonyl, phosphoryl, nitro centers in MolGraph
    let mut is_carbonyl_c = vec![false; m];
    let mut is_sulfonyl_s = vec![false; m];
    let mut is_phosphoryl_p = vec![false; m];
    let mut is_nitro_n = vec![false; m];
    for i in 0..m {
        match mg.elems[i].as_str() {
            "C" => {
                is_carbonyl_c[i] = mg.adj[i]
                    .iter()
                    .any(|&(j, o)| o >= 2 && matches!(mg.elems[j].as_str(), "O" | "S"));
            }
            "S" => {
                let db_o = mg.adj[i]
                    .iter()
                    .filter(|&&(j, o)| o >= 2 && mg.elems[j] == "O")
                    .count();
                is_sulfonyl_s[i] = db_o >= 1;
            }
            "P" => {
                let o_nbrs = mg.adj[i]
                    .iter()
                    .filter(|&&(j, _)| mg.elems[j] == "O")
                    .count();
                is_phosphoryl_p[i] = o_nbrs >= 2;
            }
            "N" => {
                let term_o = mg.adj[i]
                    .iter()
                    .filter(|&&(j, _)| mg.elems[j] == "O" && mg.adj[j].len() == 1)
                    .count();
                is_nitro_n[i] = term_o >= 2;
            }
            _ => {}
        }
    }

    let mut carboxylate_atoms: Vec<usize> = Vec::new();
    let mut basic_amine_atoms: Vec<usize> = Vec::new();
    let mut amidine_guanidine_atoms: Vec<usize> = Vec::new();
    let mut quat_n_atoms: Vec<usize> = Vec::new();
    let mut suspect_valence_atoms: Vec<usize> = Vec::new();
    let mut polar_heavy_count = 0usize;

    for i in 0..m {
        let orig_idx = mg.heavy_indices[i];
        let elem = mg.elems[i].as_str();
        let deg = mg.adj[i].len();
        let bo_sum: usize = mg.adj[i].iter().map(|&(_, o)| usize::from(o)).sum();

        if matches!(elem, "N" | "O" | "S") {
            polar_heavy_count += 1;
        }

        // Suspect heavy-atom valence check (using both inferred graph and explicit bond degrees)
        let explicit_deg = bond_adj.get(orig_idx).map(|v| v.len()).unwrap_or(0);
        let max_val = match elem {
            "C" => 4,
            "N" => 4,
            "O" => 2,
            "F" | "CL" | "BR" | "I" => 1,
            "P" => 5,
            "S" => 6,
            _ => 8,
        };
        if bo_sum > max_val || explicit_deg > max_val {
            suspect_valence_atoms.push(orig_idx);
        }

        match elem {
            "C" => {
                // Carboxylic acid / carboxylate: C(=O)-O(terminal)
                let term_o: Vec<(usize, u8)> = mg.adj[i]
                    .iter()
                    .copied()
                    .filter(|&(j, _)| mg.elems[j] == "O" && mg.adj[j].len() == 1)
                    .collect();
                if term_o.len() >= 2 {
                    groups.insert("Carboxylate / Carboxylic Acid".to_string());
                    carboxylate_atoms.push(orig_idx);
                }
                // Amidine / guanidine: non-aromatic C bonded to >=2 N with at least one C=N
                if !mg.is_aromatic[i] {
                    let n_nbrs: Vec<(usize, u8)> = mg.adj[i]
                        .iter()
                        .copied()
                        .filter(|&(j, _)| mg.elems[j] == "N" && !mg.is_aromatic[j])
                        .collect();
                    let has_double_n = n_nbrs.iter().any(|&(_, o)| o >= 2);
                    if n_nbrs.len() >= 2 && has_double_n {
                        groups.insert(if n_nbrs.len() >= 3 {
                            "Guanidine".to_string()
                        } else {
                            "Amidine".to_string()
                        });
                        amidine_guanidine_atoms.push(orig_idx);
                    }
                }
            }
            "N" => {
                let adj_carbonyl = mg.adj[i].iter().any(|&(j, _)| is_carbonyl_c[j]);
                let adj_sulfonyl = mg.adj[i].iter().any(|&(j, _)| is_sulfonyl_s[j]);
                let adj_aromatic_c = mg.adj[i]
                    .iter()
                    .any(|&(j, _)| mg.elems[j] == "C" && mg.is_aromatic[j]);
                let adj_amidine_c = mg.adj[i].iter().any(|&(j, _)| {
                    mg.elems[j] == "C"
                        && !mg.is_aromatic[j]
                        && mg.adj[j]
                            .iter()
                            .filter(|&&(k, _)| mg.elems[k] == "N")
                            .count()
                            >= 2
                });

                if deg >= 4 || explicit_deg >= 4 {
                    groups.insert("Quaternary Ammonium".to_string());
                    quat_n_atoms.push(orig_idx);
                } else if is_nitro_n[i] {
                    groups.insert("Nitro".to_string());
                } else if adj_sulfonyl {
                    groups.insert("Sulfonamide".to_string());
                } else if adj_carbonyl {
                    groups.insert("Amide".to_string());
                } else if mg.is_aromatic[i] {
                    if mg.pyrrole_n[i] {
                        groups.insert("Aromatic NH (Pyrrole/Indole)".to_string());
                    } else {
                        groups.insert("Aromatic Imine N (Pyridine/Imidazole)".to_string());
                    }
                } else if !adj_aromatic_c && !adj_amidine_c && mg.hybrid[i] == 3 && deg <= 3 {
                    groups.insert("Aliphatic Amine".to_string());
                    basic_amine_atoms.push(orig_idx);
                }
            }
            "P" if is_phosphoryl_p[i] => {
                groups.insert("Phosphate / Phosphonate".to_string());
            }
            "F" | "CL" | "BR" | "I" => {
                groups.insert(format!("Halogen ({elem})"));
            }
            _ => {}
        }
    }

    // 4. Tetrahedral stereocenter detection (sp3 carbon with 4 heavy neighbors or 3 heavy + 1 H with distinct neighbor signatures)
    let mut chiral_atoms: Vec<usize> = Vec::new();
    let atom_sig = |idx: usize| -> String {
        let mut nbr_tags: Vec<String> = mg.adj[idx]
            .iter()
            .map(|&(k, o)| format!("{}:{}:{}", mg.elems[k], o, mg.adj[k].len()))
            .collect();
        nbr_tags.sort();
        format!(
            "{}:{}:{}:{}",
            mg.elems[idx],
            if mg.is_aromatic[idx] { 1 } else { 0 },
            mg.implicit_h[idx],
            nbr_tags.join(",")
        )
    };
    for i in 0..m {
        if mg.elems[i] != "C" || mg.hybrid[i] != 3 || mg.is_aromatic[i] {
            continue;
        }
        let deg = mg.adj[i].len();
        if !(3..=4).contains(&deg) {
            continue;
        }
        if deg == 3 && mg.implicit_h[i] != 1 {
            continue;
        }
        let mut sigs: BTreeSet<String> = BTreeSet::new();
        for &(nb, _) in &mg.adj[i] {
            sigs.insert(atom_sig(nb));
        }
        if sigs.len() == deg {
            // Confirm non-coplanar 3D geometry (signed tetrahedron volume > 0.08 A^3)
            let p0 = mg.coords[i];
            let v1 = [
                mg.coords[mg.adj[i][0].0][0] - p0[0],
                mg.coords[mg.adj[i][0].0][1] - p0[1],
                mg.coords[mg.adj[i][0].0][2] - p0[2],
            ];
            let v2 = [
                mg.coords[mg.adj[i][1].0][0] - p0[0],
                mg.coords[mg.adj[i][1].0][1] - p0[1],
                mg.coords[mg.adj[i][1].0][2] - p0[2],
            ];
            let v3 = [
                mg.coords[mg.adj[i][2].0][0] - p0[0],
                mg.coords[mg.adj[i][2].0][1] - p0[1],
                mg.coords[mg.adj[i][2].0][2] - p0[2],
            ];
            let cross = [
                v1[1] * v2[2] - v1[2] * v2[1],
                v1[2] * v2[0] - v1[0] * v2[2],
                v1[0] * v2[1] - v1[1] * v2[0],
            ];
            let det = (cross[0] * v3[0] + cross[1] * v3[1] + cross[2] * v3[2]).abs();
            if det > 0.08 {
                chiral_atoms.push(mg.heavy_indices[i]);
            }
        }
    }

    if !suspect_valence_atoms.is_empty() {
        warnings.push(PrepAuditWarning {
            code: "suspect_valence".to_string(),
            severity: "warn".to_string(),
            message: format!(
                "{} heavy atom(s) exceed standard covalent valence — inspect input bond orders or geometry.",
                suspect_valence_atoms.len()
            ),
            atom_indices: suspect_valence_atoms,
        });
    }

    if explicit_h.is_empty() && polar_heavy_count > 0 {
        warnings.push(PrepAuditWarning {
            code: "missing_explicit_h".to_string(),
            severity: "warn".to_string(),
            message: format!(
                "No explicit ligand hydrogens supplied ({polar_heavy_count} polar N/O/S atom(s)); polar HD placement will rely on heuristic valence rules."
            ),
            atom_indices: Vec::new(),
        });
    }

    if matches!(prep.protonation_mode, ProtonationMode::PhysiologicalPh74) {
        if !carboxylate_atoms.is_empty() {
            warnings.push(PrepAuditWarning {
                code: "heuristic_ph74_carboxylate".to_string(),
                severity: "warn".to_string(),
                message: format!(
                    "Detected {} carboxylic acid/carboxylate group(s); prep-v1-heuristic does not auto-deprotonate at pH 7.4 (verify input protonation/formal charges).",
                    carboxylate_atoms.len()
                ),
                atom_indices: carboxylate_atoms,
            });
        }
        if !basic_amine_atoms.is_empty() {
            warnings.push(PrepAuditWarning {
                code: "heuristic_ph74_basic_amine".to_string(),
                severity: "warn".to_string(),
                message: format!(
                    "Detected {} aliphatic amine(s); prep-v1-heuristic does not auto-protonate to -NH3+/-NH2+ at pH 7.4 (supply explicit H for charged states).",
                    basic_amine_atoms.len()
                ),
                atom_indices: basic_amine_atoms,
            });
        }
        if !amidine_guanidine_atoms.is_empty() {
            warnings.push(PrepAuditWarning {
                code: "heuristic_ph74_amidine_guanidine".to_string(),
                severity: "warn".to_string(),
                message: format!(
                    "Detected {} strongly basic amidine/guanidine center(s); verify protonated state before docking (no automated pKa enumeration in prep-v1-heuristic).",
                    amidine_guanidine_atoms.len()
                ),
                atom_indices: amidine_guanidine_atoms,
            });
        }
    }

    if !quat_n_atoms.is_empty() {
        warnings.push(PrepAuditWarning {
            code: "quaternary_nitrogen".to_string(),
            severity: "info".to_string(),
            message: format!(
                "Detected {} quaternary nitrogen(s) (deg >= 4); typed as non-acceptor AD4 'N' with heuristic +0.80 formal seed.",
                quat_n_atoms.len()
            ),
            atom_indices: quat_n_atoms,
        });
    }

    if !chiral_atoms.is_empty() {
        warnings.push(PrepAuditWarning {
            code: "chiral_centers_detected".to_string(),
            severity: "info".to_string(),
            message: format!(
                "Detected {} tetrahedral stereocenter(s); input 3D enantiomer coordinates are preserved without stereoisomer enumeration.",
                chiral_atoms.len()
            ),
            atom_indices: chiral_atoms.clone(),
        });
    }

    ChemicalPrepAudit {
        prep_protocol_version: PREP_PROTOCOL_VERSION.to_string(),
        protonation_engine,
        charge_model,
        heavy_atoms: n,
        explicit_h_atoms: explicit_h.len(),
        connected_components,
        aromatic_rings: mg.aromatic_rings,
        detected_functional_groups: groups.into_iter().collect(),
        chiral_center_count: chiral_atoms.len(),
        unsupported_ad4_elements,
        warnings,
    }
}

pub fn prepare_batch_ligand_inputs_from_snapshot(
    snapshot: &PreppedReceptorSnapshot,
    ligand_atoms_raw: &[ParsedAtom],
    ligand_bonds_override: Option<&[(usize, usize)]>,
    explicit_ligand_h: &[[f64; 3]],
    prep: &PrepConfig,
) -> PreppedDockingInputs {
    let ligand_bonds = match ligand_bonds_override {
        Some(bonds) if !bonds.is_empty() || ligand_atoms_raw.len() <= 1 => bonds.to_vec(),
        _ => build_ligand_bonds(ligand_atoms_raw),
    };
    let ligand_torsions = if prep.ligand.allow_torsion_sampling {
        build_ligand_torsion_tree(ligand_atoms_raw, &ligand_bonds)
    } else {
        Vec::new()
    };
    let ligand_atoms =
        prepare_ligand_atoms(ligand_atoms_raw, &ligand_bonds, explicit_ligand_h, prep);
    let chem_audit = audit_ligand_chemistry(ligand_atoms_raw, &ligand_bonds, explicit_ligand_h, prep);

    let mut prep_report = snapshot.base_report.clone();
    prep_report.ligand_atoms = ligand_atoms.len();
    prep_report.ligand_rotatable_bonds = ligand_torsions.len();
    prep_report.prep_protocol_version = Some(PREP_PROTOCOL_VERSION.to_string());
    prep_report.chemical_audit = Some(chem_audit);

    let mut unsupported_lig_elems: BTreeMap<String, usize> = BTreeMap::new();
    for a in ligand_atoms_raw {
        let up = a.elem.trim().to_ascii_uppercase();
        if crate::apex::vina::try_ad4_titlecase_element(&up).is_none() {
            *unsupported_lig_elems.entry(if up.is_empty() { "EMPTY".to_string() } else { up }).or_insert(0) += 1;
        }
    }
    if !unsupported_lig_elems.is_empty() {
        let summary: Vec<String> = unsupported_lig_elems
            .iter()
            .map(|(e, c)| format!("{e} x{c}"))
            .collect();
        prep_report.warnings.push(format!(
            "Unsupported AD4 ligand element(s) detected ({}) — PDBQT generation will refuse silent Carbon coercion.",
            summary.join(", ")
        ));
    }

    PreppedDockingInputs {
        complex_id: prep_report.complex_id.clone(),
        ligand_atoms,
        ligand_bonds,
        ligand_torsions,
        receptor_atoms: snapshot.receptor_atoms.clone(),
        flexible_hinges: snapshot.flexible_hinges.clone(),
        prep_report,
    }
}

pub fn prepare_docking_inputs_from_parts(
    complex: &ParsedComplex,
    aux: &ReceptorAuxData,
    ligand_atoms_override: Option<&[ParsedAtom]>,
    ligand_bonds_override: Option<&[(usize, usize)]>,
    explicit_ligand_h_override: Option<&[[f64; 3]]>,
    grid_box: &GridBox,
    prep: &PrepConfig,
) -> Result<PreppedDockingInputs, CoreError> {
    let snapshot = prepare_receptor_snapshot(complex, aux, grid_box, prep)?;
    let lig_slice = ligand_atoms_override.unwrap_or(&complex.ligand_atoms);
    let h_slice = explicit_ligand_h_override.unwrap_or(&aux.explicit_ligand_h);
    let mut inputs = prepare_batch_ligand_inputs_from_snapshot(
        &snapshot,
        lig_slice,
        ligand_bonds_override,
        h_slice,
        prep,
    );
    if ligand_atoms_override.is_some() {
        for dec in &mut inputs.prep_report.het_group_decisions {
            if dec.role == "bound_ligand" {
                dec.action = "removed".to_string();
                dec.reason =
                    "Replaced by selected external library ligand for docking".to_string();
            }
        }
    }
    Ok(inputs)
}
