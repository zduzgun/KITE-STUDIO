// SPDX-License-Identifier: Apache-2.0
//! Unified Receptor Chemistry & Hydrogen-Bond Network Optimizer (`receptor-prep-v3-hnet`, `v0.6.0`).
//!
//! Brings receptor preparation to parity with KITE Studio's `chem_graph.rs` ligand preparation:
//! 1. Populates unified AutoDock4 atom types (`C`/`A`/`N`/`NA`/`OA`/`S`/`SA`), aromaticity,
//!    polar `HD` counts, and partial charges on every protein atom (eliminating empty `ad4_type`).
//! 2. Detects disulfide bridges (`CYX`, `SSBOND` or `SG-SG <= 2.35 Å`) and suppresses thiol `HD`.
//! 3. Optimizes discrete Histidine tautomer/protonation states (`HID`, `HIE`, `HIP`) from local
//!    H-bond donor/acceptor geometry, catalytic metal coordination, and acidic salt bridges.
//! 4. Optimizes 180-degree `ASN`/`GLN` amide flips (Reduce-style H-bond + clash network energy).
//! 5. Audits missing heavy side-chain atoms against canonical 20-amino-acid templates and flags
//!    modified residues (`MSE`, `SEP`, `TPO`, `PTR`, `CSO`, `KCX`, etc.).
//! 6. Assigns element-specific metal formal charges and coordination-sphere geometries.

use std::collections::{BTreeMap, BTreeSet, HashMap};

use kite_proto::{
    AltlocDecision, DisulfideBondRecord, EngineCapabilityEntry, HistidineStateDecision,
    MetalCoordinationAudit, MissingSidechainFinding, ProtonationMode, ReceptorChemicalAudit,
    ResidueFlipDecision,
};

use crate::apex::prep::PreppedAtom;
use crate::apex::vina::vina_receptor_ad4_type;

/// Canonical `(chain, res_seq, ins_code)` residue key.
pub type ResidueKey = (String, i32, char);
/// Canonical `(model, chain, res_seq, ins_code)` residue key for altloc resolution.
pub type ModelResidueKey = (u16, String, i32, char);
/// Mapping from residue key to highest-occupancy altloc identifier.
pub type AltlocWinnerMap = BTreeMap<ModelResidueKey, char>;
/// Pair of disulfide-bonded residue keys.
pub type DisulfideResPair = (ResidueKey, ResidueKey);
type AltlocOccupancyMap = BTreeMap<ModelResidueKey, (String, BTreeMap<char, (f64, usize)>)>;

/// Occupancy-aware PDB altloc pre-pass: selects the highest mean-occupancy alternate conformer
/// per `(model, chain, res_seq, ins_code)` (tie-break: alphabetical `'A' < 'B'`), never silently
/// discarding a higher-occupancy conformer `B` in favor of lower-occupancy `A`.
pub fn resolve_pdb_altloc_winners(pdb_text: &str) -> (AltlocWinnerMap, Vec<AltlocDecision>) {
    let mut current_model: u16 = 1;
    let mut occ_map: AltlocOccupancyMap = BTreeMap::new();

    for line in pdb_text.lines() {
        let bytes = line.as_bytes();
        let rec = std::str::from_utf8(bytes.get(0..6).unwrap_or(b""))
            .unwrap_or("")
            .trim();
        if rec == "MODEL" {
            if let Ok(m) = std::str::from_utf8(bytes.get(6..14).unwrap_or(b""))
                .unwrap_or("")
                .trim()
                .parse::<u16>()
            {
                current_model = m;
            }
            continue;
        }
        if rec != "ATOM" && rec != "HETATM" {
            continue;
        }
        let alt_loc = bytes.get(16).map(|&b| b as char).unwrap_or(' ');
        if alt_loc == ' ' {
            continue;
        }
        let res_name = std::str::from_utf8(bytes.get(17..20).unwrap_or(b""))
            .unwrap_or("UNK")
            .trim()
            .to_ascii_uppercase();
        let chain_raw = std::str::from_utf8(bytes.get(21..22).unwrap_or(b""))
            .unwrap_or("")
            .trim();
        let chain = if chain_raw.is_empty() {
            "A".to_string()
        } else {
            chain_raw.to_string()
        };
        let Ok(res_seq) = std::str::from_utf8(bytes.get(22..26).unwrap_or(b""))
            .unwrap_or("")
            .trim()
            .parse::<i32>()
        else {
            continue;
        };
        let ins_code = bytes.get(26).map(|&b| b as char).unwrap_or(' ');
        let occ = std::str::from_utf8(bytes.get(54..60).unwrap_or(b""))
            .unwrap_or("")
            .trim()
            .parse::<f64>()
            .ok()
            .filter(|v| v.is_finite() && *v >= 0.0)
            .unwrap_or(1.0);
        let entry = occ_map
            .entry((current_model, chain, res_seq, ins_code))
            .or_insert_with(|| (res_name, BTreeMap::new()));
        let acc = entry.1.entry(alt_loc).or_insert((0.0, 0));
        acc.0 += occ;
        acc.1 += 1;
    }

    let mut winners: BTreeMap<(u16, String, i32, char), char> = BTreeMap::new();
    let mut decisions: Vec<AltlocDecision> = Vec::new();
    for (key, (res_name, alts)) in occ_map {
        let mut best_alt = 'A';
        let mut best_occ = -1.0_f64;
        for (&alt, &(sum_occ, cnt)) in &alts {
            let mean_occ = sum_occ / (cnt.max(1) as f64);
            if mean_occ > best_occ + 1e-6 || ((mean_occ - best_occ).abs() <= 1e-6 && alt < best_alt)
            {
                best_occ = mean_occ;
                best_alt = alt;
            }
        }
        winners.insert(key.clone(), best_alt);
        if alts.len() > 1 || best_alt != 'A' {
            let discarded: Vec<String> = alts
                .iter()
                .filter(|(&a, _)| a != best_alt)
                .map(|(&a, &(s, c))| format!("{a} (occ={:.2})", s / (c.max(1) as f64)))
                .collect();
            decisions.push(AltlocDecision {
                residue_key: fmt_res_key(&key.1, key.2, key.3, &res_name),
                res_name,
                selected_altloc: best_alt.to_string(),
                selected_occupancy: ((best_occ * 100.0).round() / 100.0) as f32,
                discarded_altlocs: discarded,
            });
        }
    }
    (winners, decisions)
}

/// Canonical receptor preparation protocol identifier (`v0.6.0`).
pub const RECEPTOR_PREP_PROTOCOL_VERSION: &str = "receptor-prep-v3-hnet";

/// Canonical engine capability matrix preventing UI/Methods vs execution mismatches.
pub fn engine_capability_matrix() -> Vec<EngineCapabilityEntry> {
    vec![
        EngineCapabilityEntry {
            pipeline: "vina".to_string(),
            supports_flexible_side_chains: true, // Real _flex.pdbqt + --flex enabled in v0.7.0
            supports_charge_overrides: true,
            supports_water_sensitivity: true,
            supports_pharmacophore_constraints: true,
            supports_ensemble_docking: true,
            runs_in_browser_wasm: true,
        },
        EngineCapabilityEntry {
            pipeline: "qvina2".to_string(),
            supports_flexible_side_chains: false,
            supports_charge_overrides: true,
            supports_water_sensitivity: true,
            supports_pharmacophore_constraints: false,
            supports_ensemble_docking: false,
            runs_in_browser_wasm: false,
        },
        EngineCapabilityEntry {
            pipeline: "smina".to_string(),
            supports_flexible_side_chains: false,
            supports_charge_overrides: true,
            supports_water_sensitivity: true,
            supports_pharmacophore_constraints: false,
            supports_ensemble_docking: false,
            runs_in_browser_wasm: false,
        },
        EngineCapabilityEntry {
            pipeline: "gnina".to_string(),
            supports_flexible_side_chains: false,
            supports_charge_overrides: true,
            supports_water_sensitivity: true,
            supports_pharmacophore_constraints: false,
            supports_ensemble_docking: false,
            runs_in_browser_wasm: false,
        },
        EngineCapabilityEntry {
            pipeline: "autodock_gpu".to_string(),
            supports_flexible_side_chains: false,
            supports_charge_overrides: true,
            supports_water_sensitivity: true,
            supports_pharmacophore_constraints: false,
            supports_ensemble_docking: false,
            runs_in_browser_wasm: false,
        },
        EngineCapabilityEntry {
            pipeline: "dock".to_string(),
            supports_flexible_side_chains: false,
            supports_charge_overrides: true,
            supports_water_sensitivity: true,
            supports_pharmacophore_constraints: false,
            supports_ensemble_docking: false,
            runs_in_browser_wasm: false,
        },
    ]
}

fn fmt_res_key(chain: &str, res_seq: i32, ins_code: char, res_name: &str) -> String {
    if ins_code == ' ' {
        format!("{res_name} {chain}:{res_seq}")
    } else {
        format!("{res_name} {chain}:{res_seq}{ins_code}")
    }
}

fn dist3(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    (dx * dx + dy * dy + dz * dz).sqrt()
}

/// Element-specific physiological formal charge for catalytic / structural metals.
pub fn element_specific_metal_charge(elem: &str) -> f32 {
    match elem.trim().to_ascii_uppercase().as_str() {
        "NA" | "K" | "LI" | "RB" | "CS" | "AG" | "TL" => 1.0,
        "AL" | "GA" | "IN" | "CR" | "FE3" | "RU" | "LA" | "GD" => 3.0,
        "ZN" | "MG" | "CA" | "MN" | "FE" | "CU" | "NI" | "CO" | "CD" | "BA" | "SR" | "HG"
        | "PB" | "PT" => 2.0,
        _ => 2.0,
    }
}

/// Expected heavy-atom names for the 20 standard L-amino acids (excluding optional C-term `OXT`).
fn expected_heavy_atoms(res_name: &str) -> Option<&'static [&'static str]> {
    Some(match res_name {
        "GLY" => &["N", "CA", "C", "O"],
        "ALA" => &["N", "CA", "C", "O", "CB"],
        "VAL" => &["N", "CA", "C", "O", "CB", "CG1", "CG2"],
        "LEU" => &["N", "CA", "C", "O", "CB", "CG", "CD1", "CD2"],
        "ILE" => &["N", "CA", "C", "O", "CB", "CG1", "CG2", "CD1"],
        "PRO" => &["N", "CA", "C", "O", "CB", "CG", "CD"],
        "SER" => &["N", "CA", "C", "O", "CB", "OG"],
        "THR" => &["N", "CA", "C", "O", "CB", "OG1", "CG2"],
        "CYS" | "CYX" | "CYM" => &["N", "CA", "C", "O", "CB", "SG"],
        "MET" => &["N", "CA", "C", "O", "CB", "CG", "SD", "CE"],
        "ASP" | "ASH" => &["N", "CA", "C", "O", "CB", "CG", "OD1", "OD2"],
        "ASN" => &["N", "CA", "C", "O", "CB", "CG", "OD1", "ND2"],
        "GLU" | "GLH" => &["N", "CA", "C", "O", "CB", "CG", "CD", "OE1", "OE2"],
        "GLN" => &["N", "CA", "C", "O", "CB", "CG", "CD", "OE1", "NE2"],
        "LYS" | "LYN" => &["N", "CA", "C", "O", "CB", "CG", "CD", "CE", "NZ"],
        "ARG" => &["N", "CA", "C", "O", "CB", "CG", "CD", "NE", "CZ", "NH1", "NH2"],
        "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP" => {
            &["N", "CA", "C", "O", "CB", "CG", "ND1", "CD2", "CE1", "NE2"]
        }
        "PHE" => &["N", "CA", "C", "O", "CB", "CG", "CD1", "CD2", "CE1", "CE2", "CZ"],
        "TYR" => &[
            "N", "CA", "C", "O", "CB", "CG", "CD1", "CD2", "CE1", "CE2", "CZ", "OH",
        ],
        "TRP" => &[
            "N", "CA", "C", "O", "CB", "CG", "CD1", "CD2", "NE1", "CE2", "CE3", "CZ2", "CZ3",
            "CH2",
        ],
        _ => return None,
    })
}

/// Known post-translational / non-standard protein residues flagged explicitly in Receptor Audit.
pub fn is_known_modified_residue(res_name: &str) -> bool {
    matches!(
        res_name,
        "MSE" | "SEP" | "TPO" | "PTR" | "CSO" | "CSD" | "CME" | "KCX" | "MLY" | "M3L" | "HYP"
            | "PCA" | "LLP" | "OCS" | "CSS" | "ALY" | "SMC"
    )
}

/// Checks whether a protein heavy atom belongs to an aromatic ring system.
fn is_protein_aromatic_atom(res_name: &str, atom_name: &str) -> bool {
    match res_name {
        "PHE" | "TYR" => matches!(atom_name, "CG" | "CD1" | "CD2" | "CE1" | "CE2" | "CZ"),
        "TRP" => matches!(
            atom_name,
            "CG" | "CD1" | "CD2" | "NE1" | "CE2" | "CE3" | "CZ2" | "CZ3" | "CH2"
        ),
        "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP" => {
            matches!(atom_name, "CG" | "ND1" | "CD2" | "CE1" | "NE2")
        }
        _ => false,
    }
}

/// Checks whether a protein atom is a carbonyl carbon (`C`, `ASP/ASH/ASN CG`, `GLU/GLH/GLN CD`).
fn is_protein_carbonyl_c(res_name: &str, atom_name: &str) -> bool {
    atom_name == "C"
        || (matches!(res_name, "ASP" | "ASH" | "ASN") && atom_name == "CG")
        || (matches!(res_name, "GLU" | "GLH" | "GLN") && atom_name == "CD")
}

/// Returns `(polar_h_count, polar_h_charge, formal_charge)` for a typed standard protein heavy atom.
fn protein_polar_h_profile(
    res_name: &str,
    atom_name: &str,
    mode: ProtonationMode,
    is_disulfide: bool,
    his_state: Option<&str>,
) -> (usize, f64, i8) {
    if atom_name == "N" {
        if res_name == "PRO" {
            return (0, 0.0, 0);
        }
        return (1, 0.25, 0);
    }
    match (res_name, atom_name) {
        ("ASH", "OD2") | ("GLH", "OE2") => (1, 0.35, 0),
        ("ASH", "OD1") | ("GLH", "OE1") => (0, 0.0, 0),
        ("ASP", "OD1" | "OD2") | ("GLU", "OE1" | "OE2") => match mode {
            ProtonationMode::AcidicPh55 if atom_name == "OD2" || atom_name == "OE2" => {
                (1, 0.35, 0)
            }
            ProtonationMode::AcidicPh55 => (0, 0.0, 0),
            _ => (0, 0.0, if atom_name == "OD2" || atom_name == "OE2" { -1 } else { 0 }),
        },
        ("LYN", "NZ") => (2, 0.20, 0),
        ("LYS", "NZ") => match mode {
            ProtonationMode::BasicPh85 => (2, 0.20, 0),
            _ => (3, 0.33, 1),
        },
        ("ARG", "NE") => (1, 0.28, 0),
        ("ARG", "NH1") => (2, 0.30, 1),
        ("ARG", "NH2") => (2, 0.30, 0),
        ("HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP", "ND1") => {
            match his_state.unwrap_or("HIE") {
                "HID" => (1, 0.26, 0),
                "HIP" => (1, 0.35, 1),
                _ => (0, 0.0, 0),
            }
        }
        ("HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP", "NE2") => {
            match his_state.unwrap_or("HIE") {
                "HIE" => (1, 0.26, 0),
                "HIP" => (1, 0.35, 0),
                _ => (0, 0.0, 0),
            }
        }
        ("CYM", "SG") => (0, 0.0, -1),
        ("CYS" | "CYX", "SG") => {
            if is_disulfide || mode == ProtonationMode::BasicPh85 {
                (0, 0.0, if is_disulfide { 0 } else { -1 })
            } else {
                (1, 0.16, 0)
            }
        }
        ("SER", "OG") | ("THR", "OG1") | ("TYR", "OH") => (1, 0.32, 0),
        ("ASN", "ND2") | ("GLN", "NE2") => (2, 0.24, 0),
        ("TRP", "NE1") => (1, 0.25, 0),
        _ => (0, 0.0, 0),
    }
}

/// Evaluates local H-bond complementarity score for placing a donor or acceptor at `pos`.
/// Negative score = favorable interaction; positive score = donor-donor / acceptor-acceptor clash.
fn eval_polar_site_energy(
    pos: [f64; 3],
    as_donor: bool,
    as_acceptor: bool,
    skip_res: &(String, i32, char),
    atoms: &[PreppedAtom],
) -> f64 {
    let mut score = 0.0_f64;
    for nb in atoms {
        if &nb.residue_key == skip_res {
            continue;
        }
        let d = dist3(pos, [nb.x, nb.y, nb.z]);
        if !(1.8..=3.65).contains(&d) {
            continue;
        }
        // Smooth radial weight peaking at ~2.85 Å
        let w = (1.0 - ((d - 2.85).abs() / 0.95)).clamp(0.15, 1.0);
        if nb.is_metal {
            // Metals strongly favor unprotonated lone-pair acceptors (e.g., His N coordinating Zn2+)
            if d <= 2.65 {
                if as_acceptor && !as_donor {
                    score -= 3.2 * w;
                } else if as_donor {
                    score += 2.5 * w;
                }
            }
            continue;
        }
        let nb_is_pure_acc = nb.is_acceptor && !nb.is_donor;
        let nb_is_pure_don = nb.is_donor && !nb.is_acceptor;
        let nb_is_both = nb.is_donor && nb.is_acceptor;

        if as_donor && !as_acceptor {
            if nb_is_pure_acc {
                score -= 1.5 * w;
                // Extra bonus for anionic carboxylate salt-bridge
                if matches!(nb.res_name.as_str(), "ASP" | "GLU")
                    && matches!(nb.atom_name.as_str(), "OD1" | "OD2" | "OE1" | "OE2")
                {
                    score -= 0.7 * w;
                }
            } else if nb_is_both {
                score -= 0.6 * w;
            } else if nb_is_pure_don {
                score += 1.3 * w;
            }
        } else if as_acceptor && !as_donor {
            if nb_is_pure_don {
                score -= 1.5 * w;
            } else if nb_is_both {
                score -= 0.6 * w;
            } else if nb_is_pure_acc {
                score += 1.2 * w;
            }
        }
    }
    score
}

/// Classifies metal coordination sphere geometry from coordination number and ligand angles.
fn classify_metal_geometry(center: [f64; 3], lig_pts: &[[f64; 3]]) -> &'static str {
    let cn = lig_pts.len();
    match cn {
        0 | 1 => "monocoordinate",
        2 => {
            let v1 = [
                lig_pts[0][0] - center[0],
                lig_pts[0][1] - center[1],
                lig_pts[0][2] - center[2],
            ];
            let v2 = [
                lig_pts[1][0] - center[0],
                lig_pts[1][1] - center[1],
                lig_pts[1][2] - center[2],
            ];
            let n1 = (v1[0] * v1[0] + v1[1] * v1[1] + v1[2] * v1[2]).sqrt().max(1e-6);
            let n2 = (v2[0] * v2[0] + v2[1] * v2[1] + v2[2] * v2[2]).sqrt().max(1e-6);
            let cos_a = ((v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (n1 * n2)).clamp(-1.0, 1.0);
            if cos_a.acos().to_degrees() >= 150.0 {
                "linear"
            } else {
                "bent"
            }
        }
        3 => "trigonal",
        4 => {
            // Distinguish tetrahedral (~109.5 deg) vs square planar (two ~180 deg trans angles)
            let mut max_angle = 0.0_f64;
            for i in 0..4 {
                for j in (i + 1)..4 {
                    let v1 = [
                        lig_pts[i][0] - center[0],
                        lig_pts[i][1] - center[1],
                        lig_pts[i][2] - center[2],
                    ];
                    let v2 = [
                        lig_pts[j][0] - center[0],
                        lig_pts[j][1] - center[1],
                        lig_pts[j][2] - center[2],
                    ];
                    let n1 = (v1[0] * v1[0] + v1[1] * v1[1] + v1[2] * v1[2]).sqrt().max(1e-6);
                    let n2 = (v2[0] * v2[0] + v2[1] * v2[1] + v2[2] * v2[2]).sqrt().max(1e-6);
                    let ang = ((v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2]) / (n1 * n2))
                        .clamp(-1.0, 1.0)
                        .acos()
                        .to_degrees();
                    if ang > max_angle {
                        max_angle = ang;
                    }
                }
            }
            if max_angle >= 155.0 {
                "square_planar"
            } else {
                "tetrahedral"
            }
        }
        5 => "trigonal_bipyramidal",
        6 => "octahedral",
        _ => "high_coordinate",
    }
}

/// Applies full `receptor-prep-v3-hnet` optimization and typing to prepared receptor atoms in-place,
/// returning a complete [`ReceptorChemicalAudit`].
pub fn optimize_and_audit_receptor_atoms(
    receptor_atoms: &mut [PreppedAtom],
    mode: ProtonationMode,
    altloc_decisions: Vec<AltlocDecision>,
    ssbond_header_pairs: &[DisulfideResPair],
    modres_records: &[String],
) -> ReceptorChemicalAudit {
    // 1. Group protein atoms by residue_key
    let mut res_indices: BTreeMap<ResidueKey, Vec<usize>> = BTreeMap::new();
    for (idx, a) in receptor_atoms.iter().enumerate() {
        if !a.is_hetatm && !a.is_metal {
            res_indices.entry(a.residue_key.clone()).or_default().push(idx);
        }
    }

    // 2. Detect disulfide bonds (`SSBOND` header + geometric `CYS SG-SG <= 2.35 Å`)
    let mut disulfide_res: BTreeSet<ResidueKey> = BTreeSet::new();
    let mut disulfide_bonds: Vec<DisulfideBondRecord> = Vec::new();
    let mut recorded_pairs: BTreeSet<DisulfideResPair> = BTreeSet::new();

    // Pre-index CYS SG atoms so SSBOND header pairs record actual observed SG-SG distances
    let cys_sg_by_res: BTreeMap<ResidueKey, [f64; 3]> = receptor_atoms
        .iter()
        .filter(|a| !a.is_hetatm && matches!(a.res_name.as_str(), "CYS" | "CYX") && a.atom_name == "SG")
        .map(|a| (a.residue_key.clone(), [a.x, a.y, a.z]))
        .collect();

    for (ka, kb) in ssbond_header_pairs {
        let pair = if ka <= kb {
            (ka.clone(), kb.clone())
        } else {
            (kb.clone(), ka.clone())
        };
        if recorded_pairs.insert(pair) {
            disulfide_res.insert(ka.clone());
            disulfide_res.insert(kb.clone());
            let (obs_dist, src) = match (cys_sg_by_res.get(ka), cys_sg_by_res.get(kb)) {
                (Some(&pa), Some(&pb)) => ((dist3(pa, pb) * 1000.0).round() / 1000.0, "ssbond_header"),
                _ => (0.0, "ssbond_header_sg_unavailable"),
            };
            disulfide_bonds.push(DisulfideBondRecord {
                residue_a: fmt_res_key(&ka.0, ka.1, ka.2, "CYS"),
                residue_b: fmt_res_key(&kb.0, kb.1, kb.2, "CYS"),
                distance_angstrom: obs_dist as f32,
                source: src.to_string(),
            });
        }
    }

    let cys_sg_atoms: Vec<usize> = receptor_atoms
        .iter()
        .enumerate()
        .filter(|(_, a)| !a.is_hetatm && a.res_name == "CYS" && a.atom_name == "SG")
        .map(|(i, _)| i)
        .collect();
    for i in 0..cys_sg_atoms.len() {
        for j in (i + 1)..cys_sg_atoms.len() {
            let a = &receptor_atoms[cys_sg_atoms[i]];
            let b = &receptor_atoms[cys_sg_atoms[j]];
            let d = dist3([a.x, a.y, a.z], [b.x, b.y, b.z]);
            if (1.60..=2.35).contains(&d) {
                let pair = if a.residue_key <= b.residue_key {
                    (a.residue_key.clone(), b.residue_key.clone())
                } else {
                    (b.residue_key.clone(), a.residue_key.clone())
                };
                if recorded_pairs.insert(pair) {
                    disulfide_res.insert(a.residue_key.clone());
                    disulfide_res.insert(b.residue_key.clone());
                    disulfide_bonds.push(DisulfideBondRecord {
                        residue_a: fmt_res_key(
                            &a.residue_key.0,
                            a.residue_key.1,
                            a.residue_key.2,
                            "CYS",
                        ),
                        residue_b: fmt_res_key(
                            &b.residue_key.0,
                            b.residue_key.1,
                            b.residue_key.2,
                            "CYS",
                        ),
                        distance_angstrom: ((d * 100.0).round() / 100.0) as f32,
                        source: "geometric_sg".to_string(),
                    });
                }
            }
        }
    }

    // 3. Assign element-specific formal charges & coordination spheres for metals
    let mut metal_spheres: Vec<MetalCoordinationAudit> = Vec::new();
    let metal_indices: Vec<usize> = receptor_atoms
        .iter()
        .enumerate()
        .filter(|(_, a)| a.is_metal)
        .map(|(i, _)| i)
        .collect();
    for &mi in &metal_indices {
        let m_pos = [receptor_atoms[mi].x, receptor_atoms[mi].y, receptor_atoms[mi].z];
        let elem = receptor_atoms[mi].elem.clone();
        let fc = element_specific_metal_charge(&elem);
        let cutoff = match elem.as_str() {
            "NA" | "K" | "CA" | "BA" | "SR" => 2.90,
            _ => 2.65,
        };
        let mut lig_pts = Vec::new();
        let mut lig_labels = Vec::new();
        for (j, nb) in receptor_atoms.iter().enumerate() {
            if j == mi || nb.is_metal {
                continue;
            }
            if !matches!(nb.elem.as_str(), "N" | "O" | "S") {
                continue;
            }
            let d = dist3(m_pos, [nb.x, nb.y, nb.z]);
            if d <= cutoff {
                lig_pts.push([nb.x, nb.y, nb.z]);
                lig_labels.push(format!(
                    "{}:{}:{}:{} ({:.2}Å)",
                    nb.residue_key.0, nb.res_name, nb.residue_key.1, nb.atom_name, d
                ));
            }
        }
        let geom = classify_metal_geometry(m_pos, &lig_pts).to_string();
        receptor_atoms[mi].charge = f64::from(fc);
        receptor_atoms[mi].formal_charge = fc.round() as i8;
        receptor_atoms[mi].ad4_type = vina_receptor_ad4_type(&receptor_atoms[mi])
            .unwrap_or("UNSUPPORTED")
            .to_string();
        metal_spheres.push(MetalCoordinationAudit {
            metal_key: fmt_res_key(
                &receptor_atoms[mi].residue_key.0,
                receptor_atoms[mi].residue_key.1,
                receptor_atoms[mi].residue_key.2,
                &receptor_atoms[mi].res_name,
            ),
            element: elem,
            formal_charge: fc,
            coordination_number: lig_pts.len(),
            geometry: geom,
            coordinating_ligands: lig_labels,
        });
    }

    // Snapshot before discrete H-bond optimization so all decisions evaluate a consistent environment
    let snapshot: Vec<PreppedAtom> = receptor_atoms.to_vec();

    // 4. Discrete Histidine tautomer/protonation optimizer (`HID` / `HIE` / `HIP`)
    let mut his_states: Vec<HistidineStateDecision> = Vec::new();
    let mut his_state_map: HashMap<(String, i32, char), &'static str> = HashMap::new();

    for (rkey, idxs) in &res_indices {
        let Some(&first_i) = idxs.first() else {
            continue;
        };
        let rname = snapshot[first_i].res_name.as_str();
        if !matches!(
            rname,
            "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP"
        ) {
            continue;
        }
        let nd1_idx = idxs.iter().copied().find(|&i| snapshot[i].atom_name == "ND1");
        let ne2_idx = idxs.iter().copied().find(|&i| snapshot[i].atom_name == "NE2");

        // Explicit Amber/CHARMM tautomer & protonation residue labels (`HID`/`HSD`, `HIE`/`HSE`,
        // `HIP`/`HSP`) preserve the author's assigned microstate across both `CrystalAsIs` and
        // `PhysiologicalPh74` (matching explicit `ASH`/`GLH`/`CYM`/`LYN` preservation), while
        // `AcidicPh55` promotes all histidines to `HIP`.
        let (state, reason) = if mode == ProtonationMode::AcidicPh55
            || matches!(rname, "HIP" | "HSP")
        {
            ("HIP", "Acidic pH 5.5 / explicit HIP/HSP doubly protonated".to_string())
        } else if matches!(rname, "HID" | "HSD") {
            ("HID", format!("Preserved explicit {rname} residue label"))
        } else if matches!(rname, "HIE" | "HSE") {
            ("HIE", format!("Preserved explicit {rname} residue label"))
        } else if let (Some(i_nd1), Some(i_ne2)) = (nd1_idx, ne2_idx) {
            let p_nd1 = [snapshot[i_nd1].x, snapshot[i_nd1].y, snapshot[i_nd1].z];
            let p_ne2 = [snapshot[i_ne2].x, snapshot[i_ne2].y, snapshot[i_ne2].z];

            // HID: ND1=donor, NE2=acceptor
            let e_hid = eval_polar_site_energy(p_nd1, true, false, rkey, &snapshot)
                + eval_polar_site_energy(p_ne2, false, true, rkey, &snapshot);
            // HIE: ND1=acceptor, NE2=donor (slight intrinsic tautomer preference ~ -0.15)
            let e_hie = eval_polar_site_energy(p_nd1, false, true, rkey, &snapshot)
                + eval_polar_site_energy(p_ne2, true, false, rkey, &snapshot)
                - 0.15;
            // HIP: both donors (preferred only when BOTH ND1 & NE2 make strong H-bonds / salt bridge without metal clash)
            let e_hip = eval_polar_site_energy(p_nd1, true, false, rkey, &snapshot)
                + eval_polar_site_energy(p_ne2, true, false, rkey, &snapshot)
                + 0.90; // pKa penalty at pH 7.4 (~1.4 pH units above 6.0)

            if e_hip < e_hid && e_hip < e_hie {
                (
                    "HIP",
                    format!("Stabilized dual-donor salt bridge (E_HIP={e_hip:.2} < E_HID={e_hid:.2}, E_HIE={e_hie:.2})"),
                )
            } else if e_hid < e_hie {
                (
                    "HID",
                    format!("ND1-H donor / NE2 acceptor H-bond network optimal (E_HID={e_hid:.2} vs E_HIE={e_hie:.2})"),
                )
            } else {
                (
                    "HIE",
                    format!("NE2-H donor / ND1 acceptor H-bond network optimal (E_HIE={e_hie:.2} vs E_HID={e_hid:.2})"),
                )
            }
        } else {
            ("HIE", "Default physiological tautomer (incomplete imidazole ring)".to_string())
        };

        his_state_map.insert(rkey.clone(), state);
        his_states.push(HistidineStateDecision {
            residue_key: fmt_res_key(&rkey.0, rkey.1, rkey.2, rname),
            state: state.to_string(),
            reason,
        });
    }

    // 5. Discrete 180-degree ASN / GLN terminal amide flip optimizer (Reduce-style)
    let mut amide_flips: Vec<ResidueFlipDecision> = Vec::new();
    if mode != ProtonationMode::CrystalAsIs {
        for (rkey, idxs) in &res_indices {
            let Some(&first_i) = idxs.first() else {
                continue;
            };
            let rname = snapshot[first_i].res_name.as_str();
            let pair_names = match rname {
                "ASN" => Some(("OD1", "ND2")),
                "GLN" => Some(("OE1", "NE2")),
                _ => None,
            };
            let Some((o_name, n_name)) = pair_names else {
                continue;
            };
            let Some(i_o) = idxs.iter().copied().find(|&i| snapshot[i].atom_name == o_name) else {
                continue;
            };
            let Some(i_n) = idxs.iter().copied().find(|&i| snapshot[i].atom_name == n_name) else {
                continue;
            };
            let p_o = [snapshot[i_o].x, snapshot[i_o].y, snapshot[i_o].z];
            let p_n = [snapshot[i_n].x, snapshot[i_n].y, snapshot[i_n].z];

            let e_orig = eval_polar_site_energy(p_o, false, true, rkey, &snapshot)
                + eval_polar_site_energy(p_n, true, false, rkey, &snapshot);
            let e_flip = eval_polar_site_energy(p_n, false, true, rkey, &snapshot)
                + eval_polar_site_energy(p_o, true, false, rkey, &snapshot);
            let delta = e_flip - e_orig;

            if delta <= -0.45 {
                // Swap coordinates of O and N (equivalent to 180-deg chi2/chi3 amide flip)
                receptor_atoms[i_o].x = p_n[0];
                receptor_atoms[i_o].y = p_n[1];
                receptor_atoms[i_o].z = p_n[2];
                receptor_atoms[i_n].x = p_o[0];
                receptor_atoms[i_n].y = p_o[1];
                receptor_atoms[i_n].z = p_o[2];
                amide_flips.push(ResidueFlipDecision {
                    residue_key: fmt_res_key(&rkey.0, rkey.1, rkey.2, rname),
                    res_name: rname.to_string(),
                    flipped: true,
                    delta_score: ((delta * 100.0).round() / 100.0) as f32,
                    reason: format!(
                        "180° {o_name}/{n_name} flip improved H-bond network (ΔE={delta:.2})"
                    ),
                });
            }
        }
    }

    // 6. Populate unified AD4 types, polar H counts, formal charges & His/CYX roles on EVERY protein atom
    let mut protein_atoms_typed = 0usize;
    let mut empty_ad4_type_count = 0usize;
    let mut modified_residues: BTreeSet<String> = modres_records.iter().cloned().collect();
    let mut missing_sidechains: Vec<MissingSidechainFinding> = Vec::new();

    for (rkey, idxs) in &res_indices {
        let Some(&first_i) = idxs.first() else {
            continue;
        };
        let rname = receptor_atoms[first_i].res_name.clone();
        let is_disulfide = disulfide_res.contains(rkey);
        let his_st = his_state_map.get(rkey).copied();

        if is_known_modified_residue(&rname) {
            modified_residues.insert(fmt_res_key(&rkey.0, rkey.1, rkey.2, &rname));
        }

        // Check missing heavy side-chain atoms against 20-AA canonical templates
        if let Some(expected) = expected_heavy_atoms(&rname) {
            let present: BTreeSet<&str> = idxs
                .iter()
                .map(|&i| receptor_atoms[i].atom_name.as_str())
                .collect();
            let missing: Vec<String> = expected
                .iter()
                .filter(|&&req| !present.contains(req))
                .map(|s| (*s).to_string())
                .collect();
            if !missing.is_empty() {
                missing_sidechains.push(MissingSidechainFinding {
                    residue_key: fmt_res_key(&rkey.0, rkey.1, rkey.2, &rname),
                    res_name: rname.clone(),
                    missing_atoms: missing,
                    reconstructed: false,
                });
            }
        }

        for &i in idxs {
            let aname = receptor_atoms[i].atom_name.clone();
            let (ph_cnt, ph_q, fc) =
                protein_polar_h_profile(&rname, &aname, mode, is_disulfide, his_st);

            // Apply discrete His tautomer donor/acceptor roles (kills blended HIS bug!)
            if matches!(
                rname.as_str(),
                "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP"
            ) {
                match (his_st.unwrap_or("HIE"), aname.as_str()) {
                    ("HID", "ND1") | ("HIE", "NE2") => {
                        receptor_atoms[i].is_donor = true;
                        receptor_atoms[i].is_acceptor = false;
                        receptor_atoms[i].charge = -0.25;
                    }
                    ("HID", "NE2") | ("HIE", "ND1") => {
                        receptor_atoms[i].is_donor = false;
                        receptor_atoms[i].is_acceptor = true;
                        receptor_atoms[i].charge = -0.35;
                    }
                    ("HIP", "ND1" | "NE2") => {
                        receptor_atoms[i].is_donor = true;
                        receptor_atoms[i].is_acceptor = false;
                        receptor_atoms[i].charge = 0.50;
                    }
                    _ => {}
                }
            }

            // Apply explicit protonated acidic (ASH/GLH), deprotonated thiolate (CYM) & neutral
            // lysine (LYN) overrides so donor/acceptor flags, partial charges, and AD4 types agree.
            // Protonated hydroxyl OD2/OE2 remain both donor and acceptor (consistent with AD4 `OA`
            // and SER/THR/TYR hydroxyls) with charge -0.35 balancing the +0.35 polar H.
            if matches!((rname.as_str(), aname.as_str()), ("ASH", "OD2") | ("GLH", "OE2")) {
                receptor_atoms[i].is_donor = true;
                receptor_atoms[i].is_acceptor = true;
                receptor_atoms[i].charge = -0.35;
            } else if matches!((rname.as_str(), aname.as_str()), ("ASH", "OD1") | ("GLH", "OE1")) {
                receptor_atoms[i].is_donor = false;
                receptor_atoms[i].is_acceptor = true;
                receptor_atoms[i].charge = -0.50;
            } else if rname == "CYM" && aname == "SG" {
                receptor_atoms[i].is_donor = false;
                receptor_atoms[i].is_acceptor = true;
                receptor_atoms[i].charge = -0.80;
            } else if rname == "LYN" && aname == "NZ" {
                receptor_atoms[i].is_donor = true;
                receptor_atoms[i].is_acceptor = true;
                receptor_atoms[i].charge = -0.40;
            }

            // Apply disulfide CYX thiol suppression
            if is_disulfide && matches!(rname.as_str(), "CYS" | "CYX") && aname == "SG" {
                receptor_atoms[i].is_donor = false;
                receptor_atoms[i].is_acceptor = false;
                receptor_atoms[i].charge = 0.0;
            }

            receptor_atoms[i].polar_h_count = ph_cnt;
            receptor_atoms[i].polar_h_charge = ph_q;
            receptor_atoms[i].formal_charge = fc;
            receptor_atoms[i].is_aromatic = is_protein_aromatic_atom(&rname, &aname);
            receptor_atoms[i].is_carbonyl_c = is_protein_carbonyl_c(&rname, &aname);

            let ad4 = if is_disulfide && matches!(rname.as_str(), "CYS" | "CYX") && aname == "SG" {
                "S"
            } else if matches!(
                rname.as_str(),
                "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP"
            ) {
                match (his_st.unwrap_or("HIE"), aname.as_str()) {
                    ("HID", "ND1") | ("HIE", "NE2") | ("HIP", "ND1" | "NE2") => "N",
                    ("HID", "NE2") | ("HIE", "ND1") => "NA",
                    _ => vina_receptor_ad4_type(&receptor_atoms[i]).unwrap_or("UNSUPPORTED"),
                }
            } else {
                vina_receptor_ad4_type(&receptor_atoms[i]).unwrap_or("UNSUPPORTED")
            };
            receptor_atoms[i].ad4_type = ad4.to_string();
            protein_atoms_typed += 1;
            if receptor_atoms[i].ad4_type.is_empty() {
                empty_ad4_type_count += 1;
            }
        }
    }

    ReceptorChemicalAudit {
        receptor_protocol_version: RECEPTOR_PREP_PROTOCOL_VERSION.to_string(),
        protein_atoms_typed,
        empty_ad4_type_count,
        his_states,
        amide_flips,
        disulfide_bonds,
        altloc_decisions,
        modified_residues: modified_residues.into_iter().collect(),
        missing_sidechains,
        metal_spheres,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::apex::prep::prepare_docking_inputs_from_parts_with_orders;
    use crate::formats::parse_receptor_text;
    use kite_proto::{GridBox, PrepConfig, ReceptorFormat};

    #[test]
    fn explicit_amber_and_charmm_protonation_labels_are_honored() {
        let pdb = "\
ATOM      1  N   ASH A  25       0.000   0.000   0.000  1.00 20.00           N
ATOM      2  CA  ASH A  25       1.458   0.000   0.000  1.00 20.00           C
ATOM      3  C   ASH A  25       2.009   1.420   0.000  1.00 20.00           C
ATOM      4  O   ASH A  25       1.251   2.390   0.000  1.00 20.00           O
ATOM      5  CB  ASH A  25       1.986  -0.773  -1.213  1.00 20.00           C
ATOM      6  CG  ASH A  25       3.498  -0.773  -1.213  1.00 20.00           C
ATOM      7  OD1 ASH A  25       4.100  -1.850  -1.213  1.00 20.00           O
ATOM      8  OD2 ASH A  25       4.100   0.320  -1.213  1.00 20.00           O
ATOM      9  N   HSD A  50      10.000   0.000   0.000  1.00 20.00           N
ATOM     10  CA  HSD A  50      11.458   0.000   0.000  1.00 20.00           C
ATOM     11  C   HSD A  50      12.009   1.420   0.000  1.00 20.00           C
ATOM     12  O   HSD A  50      11.251   2.390   0.000  1.00 20.00           O
ATOM     13  CB  HSD A  50      11.986  -0.773  -1.213  1.00 20.00           C
ATOM     14  CG  HSD A  50      13.498  -0.773  -1.213  1.00 20.00           C
ATOM     15  ND1 HSD A  50      14.200  -1.950  -1.213  1.00 20.00           N
ATOM     16  CD2 HSD A  50      14.400   0.250  -1.213  1.00 20.00           C
ATOM     17  CE1 HSD A  50      15.480  -1.640  -1.213  1.00 20.00           C
ATOM     18  NE2 HSD A  50      15.630  -0.310  -1.213  1.00 20.00           N
ATOM     19  N   LYN A  60      25.000   0.000   0.000  1.00 20.00           N
ATOM     20  CA  LYN A  60      26.458   0.000   0.000  1.00 20.00           C
ATOM     21  NZ  LYN A  60      30.000   0.000   0.000  1.00 20.00           N
END
";
        let (complex, aux) =
            parse_receptor_text("ASH_HSD", pdb, ReceptorFormat::Pdb, "ASH_HSD.pdb".to_string())
                .expect("parse");
        let gbox = GridBox {
            center: [5.0, 0.0, 0.0],
            size: [30.0, 30.0, 30.0],
            padding_angstrom: 4.0,
        };
        for mode in [ProtonationMode::CrystalAsIs, ProtonationMode::PhysiologicalPh74] {
            let prep = PrepConfig {
                protonation_mode: mode,
                ..Default::default()
            };
            let inputs = prepare_docking_inputs_from_parts_with_orders(
                &complex, &aux, None, None, None, None, &gbox, &prep,
            )
            .expect("prep");
            let od2 = inputs
                .receptor_atoms
                .iter()
                .find(|a| a.res_name == "ASH" && a.atom_name == "OD2")
                .expect("ASH OD2");
            assert_eq!(od2.polar_h_count, 1, "mode={mode:?}");
            assert_eq!(od2.formal_charge, 0, "mode={mode:?}");
            assert!(od2.is_donor && od2.is_acceptor, "mode={mode:?}");
            assert_eq!(od2.ad4_type, "OA", "mode={mode:?}");

            let lyn_nz = inputs
                .receptor_atoms
                .iter()
                .find(|a| a.res_name == "LYN" && a.atom_name == "NZ")
                .expect("LYN NZ");
            assert_eq!(lyn_nz.polar_h_count, 2, "mode={mode:?}");
            assert_eq!(lyn_nz.formal_charge, 0, "mode={mode:?}");
            assert!(lyn_nz.is_donor && lyn_nz.is_acceptor, "mode={mode:?}");
            assert_eq!(lyn_nz.ad4_type, "NA", "mode={mode:?}");

            let nd1 = inputs
                .receptor_atoms
                .iter()
                .find(|a| a.res_name == "HSD" && a.atom_name == "ND1")
                .expect("HSD ND1");
            let ne2 = inputs
                .receptor_atoms
                .iter()
                .find(|a| a.res_name == "HSD" && a.atom_name == "NE2")
                .expect("HSD NE2");
            assert_eq!(nd1.polar_h_count, 1, "mode={mode:?}");
            assert_eq!(nd1.ad4_type, "N", "mode={mode:?}");
            assert_eq!(ne2.polar_h_count, 0, "mode={mode:?}");
            assert_eq!(ne2.ad4_type, "NA", "mode={mode:?}");
            for ring_c in ["CG", "CD2", "CE1"] {
                let c = inputs
                    .receptor_atoms
                    .iter()
                    .find(|a| a.res_name == "HSD" && a.atom_name == ring_c)
                    .expect("HSD ring carbon");
                assert_eq!(c.ad4_type, "A", "HSD {ring_c} must be aromatic AD4 'A' (mode={mode:?})");
            }
        }
    }
}
