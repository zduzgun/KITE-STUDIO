//! Sequence extraction (3->1, secondary structure, 5 A pocket) and deterministic geometry measurements.

use std::collections::BTreeMap;

use kite_proto::{
    fnv1a32, AtomSelector, AtomSourceKind, ComplexSequenceReport, MeasureGeometryRequest,
    MeasurementKind, MeasurementResult, ResolvedMeasurementAtom, SecondaryStructureKind,
    SelectableAtom, SequenceChain, SequenceResidue,
};

use crate::{formats, CoreError, ParsedAtom, ParsedComplex, StudioCore};

const POCKET_RADIUS_SQ: f64 = 25.0; // 5.0 A squared

/// Converts a 3-letter residue code (standard AA, modified/protonation variants, nucleotides)
/// into its 1-letter sequence symbol (`X` fallback).
pub fn res3_to_code1(res_name: &str) -> &'static str {
    match res_name.trim().to_ascii_uppercase().as_str() {
        "ALA" => "A",
        "ARG" => "R",
        "ASN" => "N",
        "ASP" => "D",
        "CYS" => "C",
        "GLN" => "Q",
        "GLU" => "E",
        "GLY" => "G",
        "HIS" => "H",
        "ILE" => "I",
        "LEU" => "L",
        "LYS" => "K",
        "MET" => "M",
        "PHE" => "F",
        "PRO" => "P",
        "SER" => "S",
        "THR" => "T",
        "TRP" => "W",
        "TYR" => "Y",
        "VAL" => "V",
        // Modified / protonation variants
        "MSE" => "M",
        "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP" => "H",
        "CYX" | "CYM" | "CSO" => "C",
        "ASH" => "D",
        "GLH" => "E",
        "LYN" => "K",
        "SEP" => "S",
        "TPO" => "T",
        "PTR" => "Y",
        // Nucleotides
        "DA" | "A" => "A",
        "DT" | "T" => "T",
        "DU" | "U" => "U",
        "DG" | "G" => "G",
        "DC" | "C" => "C",
        _ => "X",
    }
}

#[inline]
fn to_crystal_coords(centered: [f32; 3], centroid: [f64; 3]) -> [f32; 3] {
    [
        (f64::from(centered[0]) + centroid[0]) as f32,
        (f64::from(centered[1]) + centroid[1]) as f32,
        (f64::from(centered[2]) + centroid[2]) as f32,
    ]
}

fn format_atom_label(
    res_name: &str,
    chain: &str,
    res_seq: i32,
    ins_code: char,
    atom_name: &str,
) -> String {
    if ins_code == ' ' {
        format!("{res_name} {chain}:{res_seq}.{atom_name}")
    } else {
        format!("{res_name} {chain}:{res_seq}{ins_code}.{atom_name}")
    }
}

pub(crate) fn resolve_active_ligand(
    core: &StudioCore,
    complex: &ParsedComplex,
    ligand_id: Option<&str>,
    centered_ligand_coords: Option<&[f32]>,
) -> Result<Vec<ParsedAtom>, CoreError> {
    resolve_active_ligand_with_mode(core, complex, ligand_id, centered_ligand_coords, None)
}

/// Converts an explicit organic cofactor instance from [`crate::formats::ReceptorAuxData`] into
/// receptor-centered [`ParsedAtom`] records when the caller intentionally requests
/// [`kite_proto::LigandTargetMode::Cofactor`] (`S22-1`).
///
/// Optional `selector` may be `"RES"` (e.g. `"ACO"`), `"RES CHAIN:SEQ"` (e.g. `"ACO A:266"`),
/// `"RES:CHAIN:SEQ"`, or `"CHAIN:SEQ"` (e.g. `"A:266"`). When omitted, selects the largest
/// retained organic cofactor instance deterministically.
pub(crate) fn resolve_cofactor_ligand_atoms(
    aux: &crate::formats::ReceptorAuxData,
    selector: Option<&str>,
) -> Vec<ParsedAtom> {
    if aux.cofactor_atoms.is_empty() {
        return Vec::new();
    }
    type CofKey = (u16, String, i32, char, String);
    let mut grouped: BTreeMap<CofKey, Vec<&crate::formats::AuxHetAtom>> = BTreeMap::new();
    for atom in &aux.cofactor_atoms {
        let key = (
            atom.model,
            atom.chain.clone(),
            atom.res_seq,
            atom.ins_code,
            atom.res_name.to_ascii_uppercase(),
        );
        grouped.entry(key).or_default().push(atom);
    }

    let filter = selector
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_ascii_uppercase);

    let matches_filter = |k: &CofKey, f: &str| -> bool {
        let ins_s = if k.3 == ' ' {
            String::new()
        } else {
            k.3.to_string()
        };
        let label_space = format!("{} {}:{}{}", k.4, k.1, k.2, ins_s);
        let label_colon = format!("{}:{}:{}{}", k.4, k.1, k.2, ins_s);
        let chain_seq = format!("{}:{}{}", k.1, k.2, ins_s);
        k.4 == f || label_space == f || label_colon == f || chain_seq == f
    };

    let chosen = grouped
        .into_iter()
        .filter(|(k, _)| match &filter {
            Some(f) => matches_filter(k, f),
            None => true,
        })
        .max_by(|(ka, va), (kb, vb)| va.len().cmp(&vb.len()).then_with(|| kb.cmp(ka)));

    let Some((_, atoms)) = chosen else {
        return Vec::new();
    };
    atoms
        .into_iter()
        .map(|a| ParsedAtom {
            id: crate::CanonicalAtomId {
                model: a.model,
                chain: a.chain.clone(),
                res_seq: a.res_seq,
                ins_code: a.ins_code,
                res_name: a.res_name.clone(),
                atom_name: a.atom_name.clone(),
                alt_loc: ' ',
            },
            serial: a.serial,
            x: a.x as f32,
            y: a.y as f32,
            z: a.z as f32,
            elem: a.elem.clone(),
            is_hetatm: true,
            b_factor: None,
        })
        .collect()
}

/// Resolves the active ligand atoms for any structural analysis request while honoring an explicit
/// [`kite_proto::LigandTargetMode`] (`KS-92`, `S22-1`).
///
/// - `None` / `Some(LigandTargetMode::Auto)`: preserves legacy API behavior (library ligand if `ligand_id`
///   is set, else bound `complex.ligand_atoms`, plus optional `centered_ligand_coords` override).
/// - `Some(LigandTargetMode::None)` / `Some(LigandTargetMode::Apo)`: explicitly NO active ligand target;
///   NEVER falls back to `complex.ligand_atoms`, even on crystal-bearing complexes like `2HYY`.
/// - `Some(LigandTargetMode::Crystal)`: explicitly targets `complex.ligand_atoms` (rejects conflicting
///   external `ligand_id` or `centered_ligand_coords`).
/// - `Some(LigandTargetMode::Cofactor)`: explicitly targets an organic cofactor from `ReceptorAuxData`
///   (optional `ligand_id` selects a specific cofactor residue such as `"ACO"` or `"ACO A:266"`).
/// - `Some(LigandTargetMode::Pose)`: explicitly requires `centered_ligand_coords` (never silently falls
///   back to bound crystal atoms when pose coordinates are absent).
/// - `Some(LigandTargetMode::Library)`: explicitly requires a non-empty `ligand_id`.
pub(crate) fn resolve_active_ligand_with_mode(
    core: &StudioCore,
    complex: &ParsedComplex,
    ligand_id: Option<&str>,
    centered_ligand_coords: Option<&[f32]>,
    target_mode: Option<kite_proto::LigandTargetMode>,
) -> Result<Vec<ParsedAtom>, CoreError> {
    resolve_active_ligand_with_mode_and_aux(
        core,
        complex,
        None,
        ligand_id,
        centered_ligand_coords,
        target_mode,
    )
}

/// Like [`resolve_active_ligand_with_mode`], reusing already-loaded [`crate::formats::ReceptorAuxData`]
/// when available (needed by [`kite_proto::LigandTargetMode::Cofactor`]).
pub(crate) fn resolve_active_ligand_with_mode_and_aux(
    core: &StudioCore,
    complex: &ParsedComplex,
    aux: Option<&crate::formats::ReceptorAuxData>,
    ligand_id: Option<&str>,
    centered_ligand_coords: Option<&[f32]>,
    target_mode: Option<kite_proto::LigandTargetMode>,
) -> Result<Vec<ParsedAtom>, CoreError> {
    use kite_proto::LigandTargetMode;

    let trimmed_lid = ligand_id.map(str::trim).filter(|s| !s.is_empty());
    let mode = target_mode.unwrap_or(LigandTargetMode::Auto);

    match mode {
        LigandTargetMode::None | LigandTargetMode::Apo => {
            if let Some(lid) = trimmed_lid {
                return Err(CoreError::InvalidDockingConfig {
                    field: "ligand_id".to_string(),
                    reason: format!(
                        "ligand_id {lid:?} cannot be supplied when ligand_target_mode is {:?}",
                        mode
                    ),
                });
            }
            if let Some(coords) = centered_ligand_coords {
                return Err(CoreError::NoActiveLigandForCoords {
                    id: complex.summary.id.clone(),
                    field: "centered_ligand_coords".to_string(),
                    actual: coords.len(),
                });
            }
            return Ok(Vec::new());
        }
        LigandTargetMode::Crystal => {
            if let Some(lid) = trimmed_lid {
                return Err(CoreError::InvalidDockingConfig {
                    field: "ligand_id".to_string(),
                    reason: format!(
                        "ligand_id {lid:?} conflicts with explicit ligand_target_mode=crystal"
                    ),
                });
            }
            if centered_ligand_coords.is_some() {
                return Err(CoreError::InvalidDockingConfig {
                    field: "centered_ligand_coords".to_string(),
                    reason: "centered_ligand_coords conflicts with explicit ligand_target_mode=crystal"
                        .to_string(),
                });
            }
            return Ok(complex.ligand_atoms.clone());
        }
        LigandTargetMode::Cofactor => {
            if centered_ligand_coords.is_some() {
                return Err(CoreError::InvalidDockingConfig {
                    field: "centered_ligand_coords".to_string(),
                    reason:
                        "centered_ligand_coords conflicts with explicit ligand_target_mode=cofactor"
                            .to_string(),
                });
            }
            let atoms = if let Some(a) = aux {
                resolve_cofactor_ligand_atoms(a, trimmed_lid)
            } else {
                let loaded = core.load_receptor_bundle(&complex.summary.id)?;
                resolve_cofactor_ligand_atoms(&loaded.aux, trimmed_lid)
            };
            if atoms.is_empty() {
                let selector_note = trimmed_lid
                    .map(|s| format!(" matching {s:?}"))
                    .unwrap_or_default();
                return Err(CoreError::NoLigandAtoms(format!(
                    "{} (no retained organic cofactor atoms{} found for ligand_target_mode=cofactor)",
                    complex.summary.id, selector_note
                )));
            }
            return Ok(atoms);
        }
        LigandTargetMode::Pose => {
            if centered_ligand_coords.is_none() {
                return Err(CoreError::NoLigandAtoms(format!(
                    "{} (ligand_target_mode=pose requires centered_ligand_coords)",
                    complex.summary.id
                )));
            }
        }
        LigandTargetMode::Library => {
            if trimmed_lid.is_none() {
                return Err(CoreError::NoLigandAtoms(format!(
                    "{} (ligand_target_mode=library requires ligand_id)",
                    complex.summary.id
                )));
            }
        }
        LigandTargetMode::Auto => {}
    }

    let mut active_lig_atoms = if let Some(lid) = trimmed_lid {
        let stored = {
            let reg = core.registry().read().map_err(|_| {
                CoreError::LigandNotFound(format!("session registry lock poisoned ({lid})"))
            })?;
            reg.get_ligand(lid)
                .cloned()
                .ok_or_else(|| CoreError::LigandNotFound(lid.to_string()))?
        };
        let mut atoms = stored.parsed.atoms;
        if centered_ligand_coords.is_none() {
            for atom in &mut atoms {
                atom.x = (f64::from(atom.x) - complex.centroid[0]) as f32;
                atom.y = (f64::from(atom.y) - complex.centroid[1]) as f32;
                atom.z = (f64::from(atom.z) - complex.centroid[2]) as f32;
            }
        }
        atoms
    } else {
        complex.ligand_atoms.clone()
    };

    if let Some(coords) = centered_ligand_coords {
        if active_lig_atoms.is_empty() {
            return Err(CoreError::NoActiveLigandForCoords {
                id: complex.summary.id.clone(),
                field: "centered_ligand_coords".to_string(),
                actual: coords.len(),
            });
        }
        let expected = active_lig_atoms.len() * 3;
        if coords.len() != expected || !coords.iter().all(|v| v.is_finite()) {
            return Err(CoreError::InvalidLigandCoords {
                id: complex.summary.id.clone(),
                field: "centered_ligand_coords",
                atoms: active_lig_atoms.len(),
                expected,
                actual: coords.len(),
            });
        }
        for (idx, atom) in active_lig_atoms.iter_mut().enumerate() {
            atom.x = coords[idx * 3];
            atom.y = coords[idx * 3 + 1];
            atom.z = coords[idx * 3 + 2];
        }
    }

    Ok(active_lig_atoms)
}

fn secondary_structure_for_residue(
    complex: &ParsedComplex,
    chain: &str,
    res_seq: i32,
) -> SecondaryStructureKind {
    if complex.helices.iter().any(|h| {
        h.chain == chain && res_seq >= h.start.min(h.end) && res_seq <= h.start.max(h.end)
    }) {
        return SecondaryStructureKind::Helix;
    }
    if complex.sheets.iter().any(|s| {
        s.chain == chain && res_seq >= s.start.min(s.end) && res_seq <= s.start.max(s.end)
    }) {
        return SecondaryStructureKind::Sheet;
    }
    SecondaryStructureKind::Coil
}

fn representative_atom<'a>(atoms: &[&'a ParsedAtom]) -> Option<&'a ParsedAtom> {
    atoms
        .iter()
        .copied()
        .find(|a| a.id.atom_name == "CA")
        .or_else(|| atoms.iter().copied().find(|a| a.id.atom_name == "C1'"))
        .or_else(|| atoms.iter().copied().find(|a| a.id.atom_name == "P"))
        .or_else(|| atoms.first().copied())
}

/// Extracts chain-level sequence, secondary structure, 5 A pocket flags, and selectable crystal atoms.
pub fn extract_complex_sequence(
    core: &StudioCore,
    id: &str,
    ligand_id: Option<&str>,
    centered_ligand_coords: Option<&[f32]>,
) -> Result<ComplexSequenceReport, CoreError> {
    extract_complex_sequence_with_mode(core, id, ligand_id, centered_ligand_coords, None)
}

/// Extracts chain-level sequence with explicit [`kite_proto::LigandTargetMode`] control (`KS-92`).
pub fn extract_complex_sequence_with_mode(
    core: &StudioCore,
    id: &str,
    ligand_id: Option<&str>,
    centered_ligand_coords: Option<&[f32]>,
    target_mode: Option<kite_proto::LigandTargetMode>,
) -> Result<ComplexSequenceReport, CoreError> {
    let bundle = core.load_receptor_bundle(id)?;
    let complex = bundle.complex;
    let metals = formats::aux_metals_to_parsed_atoms(&bundle.aux);
    let active_lig_atoms = resolve_active_ligand_with_mode(
        core,
        &complex,
        ligand_id,
        centered_ligand_coords,
        target_mode,
    )?;

    // Reference targets for 5.0 A pocket detection: active ligand atoms, else metals (apo metallo; empty when explicitly No Pose).
    let ref_coords: Vec<[f64; 3]> = if !active_lig_atoms.is_empty() {
        active_lig_atoms
            .iter()
            .map(|a| [f64::from(a.x), f64::from(a.y), f64::from(a.z)])
            .collect()
    } else if target_mode == Some(kite_proto::LigandTargetMode::None) {
        Vec::new()
    } else if !metals.is_empty() {
        metals
            .iter()
            .map(|m| [f64::from(m.x), f64::from(m.y), f64::from(m.z)])
            .collect()
    } else {
        Vec::new()
    };

    // Group protein atoms by chain (preserving first appearance order) and (res_seq, ins_code).
    let primary_model = complex.protein_atoms.first().map(|a| a.id.model).unwrap_or(1);
    let mut chain_order: Vec<String> = Vec::new();
    let mut chain_map: BTreeMap<String, BTreeMap<(i32, char), Vec<&ParsedAtom>>> = BTreeMap::new();

    for atom in &complex.protein_atoms {
        if atom.id.model != primary_model {
            continue;
        }
        if !chain_map.contains_key(&atom.id.chain) {
            chain_order.push(atom.id.chain.clone());
        }
        chain_map
            .entry(atom.id.chain.clone())
            .or_default()
            .entry((atom.id.res_seq, atom.id.ins_code))
            .or_default()
            .push(atom);
    }

    let mut chains = Vec::with_capacity(chain_order.len());
    let mut total_residues = 0usize;
    let mut pocket_residue_count = 0usize;
    let mut pocket_receptor_atoms: Vec<SelectableAtom> = Vec::new();
    let mut non_pocket_rep_atoms: Vec<SelectableAtom> = Vec::new();
    let mut receptor_idx = 0usize;

    for chain_id in chain_order {
        let Some(residues_map) = chain_map.remove(&chain_id) else {
            continue;
        };
        let mut residues = Vec::with_capacity(residues_map.len());

        for ((res_seq, ins_code), res_atoms) in residues_map {
            let res_name = res_atoms
                .first()
                .map(|a| a.id.res_name.trim().to_ascii_uppercase())
                .unwrap_or_default();
            let code1 = res3_to_code1(&res_name).to_string();
            let ss = secondary_structure_for_residue(&complex, &chain_id, res_seq);

            let is_pocket = if ref_coords.is_empty() {
                false
            } else {
                res_atoms.iter().any(|atom| {
                    let ax = f64::from(atom.x);
                    let ay = f64::from(atom.y);
                    let az = f64::from(atom.z);
                    ref_coords.iter().any(|&[rx, ry, rz]| {
                        let dx = ax - rx;
                        let dy = ay - ry;
                        let dz = az - rz;
                        dx.abs() <= 5.0
                            && dy.abs() <= 5.0
                            && dz.abs() <= 5.0
                            && (dx * dx + dy * dy + dz * dz) <= POCKET_RADIUS_SQ
                    })
                })
            };

            if is_pocket {
                pocket_residue_count += 1;
            }
            total_residues += 1;

            let rep = representative_atom(&res_atoms);
            let ca_coords = rep.map(|a| to_crystal_coords([a.x, a.y, a.z], complex.centroid));

            if is_pocket {
                for atom in &res_atoms {
                    let idx = receptor_idx;
                    receptor_idx += 1;
                    pocket_receptor_atoms.push(SelectableAtom {
                        atom_key: format!(
                            "receptor:{}:{}:{}:{idx}",
                            atom.id.chain, atom.id.res_seq, atom.id.atom_name
                        ),
                        label: format_atom_label(
                            &atom.id.res_name,
                            &atom.id.chain,
                            atom.id.res_seq,
                            atom.id.ins_code,
                            &atom.id.atom_name,
                        ),
                        source: AtomSourceKind::Receptor,
                        chain: atom.id.chain.clone(),
                        res_seq: atom.id.res_seq,
                        res_name: atom.id.res_name.clone(),
                        atom_name: atom.id.atom_name.clone(),
                        elem: atom.elem.clone(),
                        coords: to_crystal_coords([atom.x, atom.y, atom.z], complex.centroid),
                    });
                }
            } else if let Some(atom) = rep {
                let idx = receptor_idx;
                receptor_idx += 1;
                non_pocket_rep_atoms.push(SelectableAtom {
                    atom_key: format!(
                        "receptor:{}:{}:{}:{idx}",
                        atom.id.chain, atom.id.res_seq, atom.id.atom_name
                    ),
                    label: format_atom_label(
                        &atom.id.res_name,
                        &atom.id.chain,
                        atom.id.res_seq,
                        atom.id.ins_code,
                        &atom.id.atom_name,
                    ),
                    source: AtomSourceKind::Receptor,
                    chain: atom.id.chain.clone(),
                    res_seq: atom.id.res_seq,
                    res_name: atom.id.res_name.clone(),
                    atom_name: atom.id.atom_name.clone(),
                    elem: atom.elem.clone(),
                    coords: to_crystal_coords([atom.x, atom.y, atom.z], complex.centroid),
                });
            }

            let ins_code_str = if ins_code == ' ' {
                String::new()
            } else {
                ins_code.to_string()
            };

            residues.push(SequenceResidue {
                chain: chain_id.clone(),
                res_seq,
                ins_code: ins_code_str,
                res_name,
                code1,
                ss,
                is_pocket,
                atom_count: res_atoms.len(),
                ca_coords,
            });
        }

        chains.push(SequenceChain {
            chain_id,
            residue_count: residues.len(),
            residues,
        });
    }

    let mut selectable_atoms = Vec::with_capacity(
        active_lig_atoms.len()
            + complex.ligand_atoms.len()
            + metals.len()
            + pocket_receptor_atoms.len()
            + non_pocket_rep_atoms.len(),
    );

    for (idx, atom) in active_lig_atoms.iter().enumerate() {
        selectable_atoms.push(SelectableAtom {
            atom_key: format!(
                "ligand:{}:{}:{}:{idx}",
                atom.id.chain, atom.id.res_seq, atom.id.atom_name
            ),
            label: format_atom_label(
                &atom.id.res_name,
                &atom.id.chain,
                atom.id.res_seq,
                atom.id.ins_code,
                &atom.id.atom_name,
            ),
            source: AtomSourceKind::Ligand,
            chain: atom.id.chain.clone(),
            res_seq: atom.id.res_seq,
            res_name: atom.id.res_name.clone(),
            atom_name: atom.id.atom_name.clone(),
            elem: atom.elem.clone(),
            coords: to_crystal_coords([atom.x, atom.y, atom.z], complex.centroid),
        });
    }

    for (idx, atom) in complex.ligand_atoms.iter().enumerate() {
        selectable_atoms.push(SelectableAtom {
            atom_key: format!(
                "crystal_ligand:{}:{}:{}:{idx}",
                atom.id.chain, atom.id.res_seq, atom.id.atom_name
            ),
            label: format!(
                "Crystal · {}",
                format_atom_label(
                    &atom.id.res_name,
                    &atom.id.chain,
                    atom.id.res_seq,
                    atom.id.ins_code,
                    &atom.id.atom_name,
                )
            ),
            source: AtomSourceKind::CrystalLigand,
            chain: atom.id.chain.clone(),
            res_seq: atom.id.res_seq,
            res_name: atom.id.res_name.clone(),
            atom_name: atom.id.atom_name.clone(),
            elem: atom.elem.clone(),
            coords: to_crystal_coords([atom.x, atom.y, atom.z], complex.centroid),
        });
    }

    for (idx, metal) in metals.iter().enumerate() {
        selectable_atoms.push(SelectableAtom {
            atom_key: format!(
                "metal:{}:{}:{}:{idx}",
                metal.id.chain, metal.id.res_seq, metal.id.atom_name
            ),
            label: format_atom_label(
                &metal.id.res_name,
                &metal.id.chain,
                metal.id.res_seq,
                metal.id.ins_code,
                &metal.id.atom_name,
            ),
            source: AtomSourceKind::Metal,
            chain: metal.id.chain.clone(),
            res_seq: metal.id.res_seq,
            res_name: metal.id.res_name.clone(),
            atom_name: metal.id.atom_name.clone(),
            elem: metal.elem.clone(),
            coords: to_crystal_coords([metal.x, metal.y, metal.z], complex.centroid),
        });
    }

    selectable_atoms.extend(pocket_receptor_atoms);
    selectable_atoms.extend(non_pocket_rep_atoms);

    Ok(ComplexSequenceReport {
        complex_id: complex.summary.id,
        total_residues,
        pocket_residue_count,
        chains,
        selectable_atoms,
    })
}

fn infer_elem_for_override(selector: &AtomSelector) -> String {
    let atom_upper = selector.atom_name.trim().to_ascii_uppercase();
    if selector.source == AtomSourceKind::Metal {
        if let Some(sym) = crate::canonical_metal_element(&atom_upper) {
            return sym.to_string();
        }
        if let Some(rn) = selector
            .res_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if let Some(sym) = crate::metal_residue_alias(rn).or_else(|| crate::canonical_metal_element(rn)) {
                return sym.to_string();
            }
        }
        return "ZN".to_string();
    }

    if selector.source == AtomSourceKind::Ligand {
        if atom_upper.starts_with("CL") {
            return "CL".to_string();
        }
        if atom_upper.starts_with("BR") {
            return "BR".to_string();
        }
    }

    atom_upper
        .chars()
        .find(|c| c.is_ascii_alphabetic())
        .map(|c| c.to_string())
        .unwrap_or_else(|| "C".to_string())
}

fn resolve_receptor_atom<'a>(
    protein_atoms: &'a [ParsedAtom],
    selector: &AtomSelector,
) -> Result<&'a ParsedAtom, CoreError> {
    let target_chain = selector.chain.trim();
    let target_atom = selector.atom_name.trim();
    let target_res = selector
        .res_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if target_atom.is_empty() {
        if let Some(idx) = selector.atom_index {
            if let Some(atom) = protein_atoms.get(idx) {
                return Ok(atom);
            }
        }
        return Err(CoreError::InvalidMeasurement(
            "receptor atom selector requires atom_name or valid atom_index".to_string(),
        ));
    }

    let matches_fields = |atom: &ParsedAtom| -> bool {
        if !target_chain.is_empty() && !atom.id.chain.eq_ignore_ascii_case(target_chain) {
            return false;
        }
        if selector.res_seq == 0 || atom.id.res_seq != selector.res_seq {
            return false;
        }
        if !atom.id.atom_name.eq_ignore_ascii_case(target_atom) {
            return false;
        }
        if let Some(rn) = target_res {
            if !atom.id.res_name.eq_ignore_ascii_case(rn) {
                return false;
            }
        }
        true
    };

    if let Some(idx) = selector.atom_index {
        if let Some(atom) = protein_atoms.get(idx) {
            if matches_fields(atom) {
                return Ok(atom);
            }
        }
    }

    let matches: Vec<&ParsedAtom> = protein_atoms
        .iter()
        .filter(|a| matches_fields(a))
        .collect();
    if matches.len() == 1 {
        return Ok(matches[0]);
    }
    if matches.len() > 1 {
        let mut chains: Vec<&str> = matches.iter().map(|a| a.id.chain.as_str()).collect();
        chains.sort_unstable();
        chains.dedup();
        return Err(CoreError::InvalidMeasurement(format!(
            "ambiguous receptor atom {}:{} .{} matches multiple chains [{}]; specify 'chain'",
            target_chain,
            selector.res_seq,
            target_atom,
            chains.join(", ")
        )));
    }

    let residue_atoms: Vec<&ParsedAtom> = if selector.res_seq != 0 {
        protein_atoms
            .iter()
            .filter(|atom| {
                (target_chain.is_empty() || atom.id.chain.eq_ignore_ascii_case(target_chain))
                    && atom.id.res_seq == selector.res_seq
                    && target_res
                        .map(|rn| atom.id.res_name.eq_ignore_ascii_case(rn))
                        .unwrap_or(true)
            })
            .collect()
    } else {
        Vec::new()
    };

    if !residue_atoms.is_empty() {
        let first = residue_atoms[0];
        let mut names: Vec<&str> = residue_atoms
            .iter()
            .filter(|a| a.id.chain == first.id.chain)
            .map(|a| a.id.atom_name.as_str())
            .collect();
        names.truncate(20);
        return Err(CoreError::InvalidMeasurement(format!(
            "receptor atom not found: {}:{} .{} (available atoms on {} {}:{}: {})",
            target_chain,
            selector.res_seq,
            target_atom,
            first.id.res_name,
            first.id.chain,
            first.id.res_seq,
            names.join(", ")
        )));
    }

    Err(CoreError::InvalidMeasurement(format!(
        "receptor atom not found: {}:{} .{}",
        target_chain, selector.res_seq, target_atom
    )))
}

fn resolve_metal_atom<'a>(
    metals: &'a [ParsedAtom],
    selector: &AtomSelector,
) -> Result<&'a ParsedAtom, CoreError> {
    let target_chain = selector.chain.trim();
    let target_atom = selector.atom_name.trim();
    let target_res = selector
        .res_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if target_atom.is_empty() && target_res.is_none() {
        if let Some(idx) = selector.atom_index {
            if let Some(atom) = metals.get(idx) {
                return Ok(atom);
            }
        }
        return Err(CoreError::InvalidMeasurement(
            "metal atom selector requires atom_name, res_name, or valid atom_index".to_string(),
        ));
    }

    let matches_fields = |atom: &ParsedAtom| -> bool {
        if !target_chain.is_empty() && !atom.id.chain.eq_ignore_ascii_case(target_chain) {
            return false;
        }
        if (!target_chain.is_empty() || selector.res_seq != 0) && atom.id.res_seq != selector.res_seq
        {
            return false;
        }
        if !target_atom.is_empty() && !atom.id.atom_name.eq_ignore_ascii_case(target_atom) {
            return false;
        }
        if let Some(rn) = target_res {
            if !atom.id.res_name.eq_ignore_ascii_case(rn) {
                return false;
            }
        }
        true
    };

    if let Some(idx) = selector.atom_index {
        if let Some(atom) = metals.get(idx) {
            if matches_fields(atom) {
                return Ok(atom);
            }
        }
    }

    metals.iter().find(|a| matches_fields(a)).ok_or_else(|| {
        let avail: Vec<String> = metals
            .iter()
            .take(12)
            .map(|m| format!("{} {}:{} .{}", m.id.res_name, m.id.chain, m.id.res_seq, m.id.atom_name))
            .collect();
        if avail.is_empty() {
            CoreError::InvalidMeasurement(format!(
                "metal atom not found: {}:{} .{} (no metals present)",
                target_chain, selector.res_seq, target_atom
            ))
        } else {
            CoreError::InvalidMeasurement(format!(
                "metal atom not found: {}:{} .{} (available metals: {})",
                target_chain,
                selector.res_seq,
                target_atom,
                avail.join(", ")
            ))
        }
    })
}

fn resolve_ligand_atom<'a>(
    active_lig_atoms: &'a [ParsedAtom],
    selector: &AtomSelector,
) -> Result<&'a ParsedAtom, CoreError> {
    let target_chain = selector.chain.trim();
    let target_atom = selector.atom_name.trim();
    let target_res = selector
        .res_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    if let Some(idx) = selector.atom_index {
        let Some(atom) = active_lig_atoms.get(idx) else {
            return Err(CoreError::InvalidMeasurement(format!(
                "ligand atom_index {idx} out of bounds ({} atoms)",
                active_lig_atoms.len()
            )));
        };
        if !target_atom.is_empty() && !atom.id.atom_name.eq_ignore_ascii_case(target_atom) {
            return Err(CoreError::InvalidMeasurement(format!(
                "ligand atom_index {idx} is {}, expected {}",
                atom.id.atom_name, target_atom
            )));
        }
        return Ok(atom);
    }

    if target_atom.is_empty() {
        return Err(CoreError::InvalidMeasurement(
            "ligand atom selector requires atom_name or atom_index".to_string(),
        ));
    }

    active_lig_atoms
        .iter()
        .find(|atom| {
            if !atom.id.atom_name.eq_ignore_ascii_case(target_atom) {
                return false;
            }
            if !target_chain.is_empty() && !atom.id.chain.eq_ignore_ascii_case(target_chain) {
                return false;
            }
            if selector.res_seq != 0 && atom.id.res_seq != selector.res_seq {
                return false;
            }
            if let Some(rn) = target_res {
                if !atom.id.res_name.eq_ignore_ascii_case(rn) {
                    return false;
                }
            }
            true
        })
        .ok_or_else(|| {
            if let Some(first) = active_lig_atoms.first() {
                let mut names: Vec<&str> = active_lig_atoms
                    .iter()
                    .map(|a| a.id.atom_name.as_str())
                    .collect();
                names.truncate(24);
                CoreError::InvalidMeasurement(format!(
                    "ligand atom not found: {}:{} .{} (available atoms on {} {}:{}: {})",
                    target_chain,
                    selector.res_seq,
                    target_atom,
                    first.id.res_name,
                    first.id.chain,
                    first.id.res_seq,
                    names.join(", ")
                ))
            } else {
                CoreError::InvalidMeasurement(format!(
                    "ligand atom not found: {}:{} .{} (no ligand atoms present)",
                    target_chain, selector.res_seq, target_atom
                ))
            }
        })
}

fn receptor_residue_exists(protein_atoms: &[ParsedAtom], selector: &AtomSelector) -> bool {
    if selector.res_seq == 0 {
        return false;
    }
    let target_chain = selector.chain.trim();
    let target_res = selector
        .res_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());
    protein_atoms.iter().any(|atom| {
        (target_chain.is_empty() || atom.id.chain.eq_ignore_ascii_case(target_chain))
            && atom.id.res_seq == selector.res_seq
            && target_res
                .map(|rn| atom.id.res_name.eq_ignore_ascii_case(rn))
                .unwrap_or(true)
    })
}

fn resolve_selector_atom(
    selector: &AtomSelector,
    complex: &ParsedComplex,
    metals: &[ParsedAtom],
    active_lig_atoms: &[ParsedAtom],
) -> Result<ResolvedMeasurementAtom, CoreError> {
    if let Some(coords) = selector.coords_override {
        if !coords.iter().all(|v| v.is_finite()) {
            return Err(CoreError::InvalidMeasurement(
                "coords_override contains non-finite coordinate".to_string(),
            ));
        }
        let chain = selector.chain.trim().to_string();
        let atom_name = selector.atom_name.trim().to_string();
        let res_name = selector
            .res_name
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .unwrap_or_else(|| match selector.source {
                AtomSourceKind::Ligand => "LIG".to_string(),
                AtomSourceKind::CrystalLigand => "XTAL".to_string(),
                AtomSourceKind::Metal => "MET".to_string(),
                AtomSourceKind::Receptor => "RES".to_string(),
            });
        let elem = infer_elem_for_override(selector);
        let label = format_atom_label(&res_name, &chain, selector.res_seq, ' ', &atom_name);
        return Ok(ResolvedMeasurementAtom {
            label,
            source: selector.source,
            chain,
            res_seq: selector.res_seq,
            res_name,
            atom_name,
            elem,
            coords,
        });
    }

    let (resolved_source, atom): (AtomSourceKind, &ParsedAtom) = match selector.source {
        AtomSourceKind::Receptor => {
            if selector.chain.trim().is_empty()
                && selector.res_seq == 0
                && selector.atom_index.is_none()
            {
                if let Ok(a) = resolve_ligand_atom(active_lig_atoms, selector) {
                    (AtomSourceKind::Ligand, a)
                } else if let Ok(a) = resolve_metal_atom(metals, selector) {
                    (AtomSourceKind::Metal, a)
                } else {
                    (
                        AtomSourceKind::Receptor,
                        resolve_receptor_atom(&complex.protein_atoms, selector)?,
                    )
                }
            } else {
                match resolve_receptor_atom(&complex.protein_atoms, selector) {
                    Ok(a) => (AtomSourceKind::Receptor, a),
                    Err(rec_err) => {
                        if receptor_residue_exists(&complex.protein_atoms, selector) {
                            return Err(rec_err);
                        }
                        if let Ok(a) = resolve_ligand_atom(active_lig_atoms, selector) {
                            (AtomSourceKind::Ligand, a)
                        } else if let Ok(a) = resolve_metal_atom(metals, selector) {
                            (AtomSourceKind::Metal, a)
                        } else {
                            return Err(rec_err);
                        }
                    }
                }
            }
        }
        AtomSourceKind::Metal => (
            AtomSourceKind::Metal,
            resolve_metal_atom(metals, selector)?,
        ),
        AtomSourceKind::Ligand => (
            AtomSourceKind::Ligand,
            resolve_ligand_atom(active_lig_atoms, selector)?,
        ),
        AtomSourceKind::CrystalLigand => (
            AtomSourceKind::CrystalLigand,
            resolve_ligand_atom(&complex.ligand_atoms, selector)?,
        ),
    };

    let coords = to_crystal_coords([atom.x, atom.y, atom.z], complex.centroid);
    let label = format_atom_label(
        &atom.id.res_name,
        &atom.id.chain,
        atom.id.res_seq,
        atom.id.ins_code,
        &atom.id.atom_name,
    );
    Ok(ResolvedMeasurementAtom {
        label,
        source: resolved_source,
        chain: atom.id.chain.clone(),
        res_seq: atom.id.res_seq,
        res_name: atom.id.res_name.clone(),
        atom_name: atom.id.atom_name.clone(),
        elem: atom.elem.clone(),
        coords,
    })
}

/// Computes deterministic Euclidean distance (A), vertex angle (deg), or IUPAC signed dihedral torsion (deg) from resolved crystal atom coordinates.
pub fn measure_geometry(
    core: &StudioCore,
    req: MeasureGeometryRequest,
) -> Result<MeasurementResult, CoreError> {
    let bundle = core.load_receptor_bundle(&req.complex_id)?;
    let complex = bundle.complex;
    let metals = formats::aux_metals_to_parsed_atoms(&bundle.aux);

    let expected_atoms = match req.kind {
        MeasurementKind::Distance => 2,
        MeasurementKind::Angle => 3,
        MeasurementKind::Dihedral => 4,
    };
    if req.atoms.len() != expected_atoms {
        return Err(CoreError::InvalidMeasurement(format!(
            "{:?} measurement requires {} atoms, got {}",
            req.kind,
            expected_atoms,
            req.atoms.len()
        )));
    }

    let active_lig_atoms = resolve_active_ligand(
        core,
        &complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
    )?;

    let mut resolved_atoms = Vec::with_capacity(expected_atoms);
    for selector in &req.atoms {
        resolved_atoms.push(resolve_selector_atom(
            selector,
            &complex,
            &metals,
            &active_lig_atoms,
        )?);
    }

    let (value, unit, label, prefix) = match req.kind {
        MeasurementKind::Distance => {
            let p0 = resolved_atoms[0].coords;
            let p1 = resolved_atoms[1].coords;
            let dx = f64::from(p1[0]) - f64::from(p0[0]);
            let dy = f64::from(p1[1]) - f64::from(p0[1]);
            let dz = f64::from(p1[2]) - f64::from(p0[2]);
            let d = (dx * dx + dy * dy + dz * dz).sqrt();
            if !d.is_finite() {
                return Err(CoreError::InvalidMeasurement(
                    "non-finite distance measurement".to_string(),
                ));
            }
            let value = ((d * 1000.0).round() / 1000.0) as f32;
            let unit = "Å".to_string();
            let label = format!("{value:.2} Å");
            (value, unit, label, "dist")
        }
        MeasurementKind::Angle => {
            let p0 = resolved_atoms[0].coords;
            let p1 = resolved_atoms[1].coords; // vertex
            let p2 = resolved_atoms[2].coords;

            let v1 = [
                f64::from(p0[0]) - f64::from(p1[0]),
                f64::from(p0[1]) - f64::from(p1[1]),
                f64::from(p0[2]) - f64::from(p1[2]),
            ];
            let v2 = [
                f64::from(p2[0]) - f64::from(p1[0]),
                f64::from(p2[1]) - f64::from(p1[1]),
                f64::from(p2[2]) - f64::from(p1[2]),
            ];
            let len1 = (v1[0] * v1[0] + v1[1] * v1[1] + v1[2] * v1[2]).sqrt();
            let len2 = (v2[0] * v2[0] + v2[1] * v2[1] + v2[2] * v2[2]).sqrt();
            if !len1.is_finite() || !len2.is_finite() || len1 < 1e-6 || len2 < 1e-6 {
                return Err(CoreError::InvalidMeasurement(
                    "degenerate zero-length bond vector for angle measurement".to_string(),
                ));
            }
            let dot = v1[0] * v2[0] + v1[1] * v2[1] + v1[2] * v2[2];
            let cos_t = (dot / (len1 * len2)).clamp(-1.0, 1.0);
            let deg = cos_t.acos().to_degrees();
            if !deg.is_finite() {
                return Err(CoreError::InvalidMeasurement(
                    "non-finite angle measurement".to_string(),
                ));
            }
            let value = ((deg * 100.0).round() / 100.0) as f32;
            let unit = "°".to_string();
            let label = format!("{value:.1}°");
            (value, unit, label, "ang")
        }
        MeasurementKind::Dihedral => {
            let p0 = resolved_atoms[0].coords;
            let p1 = resolved_atoms[1].coords;
            let p2 = resolved_atoms[2].coords;
            let p3 = resolved_atoms[3].coords;

            // Praxeolitic IUPAC right-handed signed dihedral torsion (-180°, +180°]
            let b0 = [
                f64::from(p0[0]) - f64::from(p1[0]),
                f64::from(p0[1]) - f64::from(p1[1]),
                f64::from(p0[2]) - f64::from(p1[2]),
            ];
            let b1 = [
                f64::from(p2[0]) - f64::from(p1[0]),
                f64::from(p2[1]) - f64::from(p1[1]),
                f64::from(p2[2]) - f64::from(p1[2]),
            ];
            let b2 = [
                f64::from(p3[0]) - f64::from(p2[0]),
                f64::from(p3[1]) - f64::from(p2[1]),
                f64::from(p3[2]) - f64::from(p2[2]),
            ];
            let b1_len = (b1[0] * b1[0] + b1[1] * b1[1] + b1[2] * b1[2]).sqrt();
            if !b1_len.is_finite() || b1_len < 1e-6 {
                return Err(CoreError::InvalidMeasurement(
                    "degenerate central bond vector for dihedral measurement".to_string(),
                ));
            }
            let b1u = [b1[0] / b1_len, b1[1] / b1_len, b1[2] / b1_len];
            let dot = |a: [f64; 3], b: [f64; 3]| a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
            let cross = |a: [f64; 3], b: [f64; 3]| {
                [
                    a[1] * b[2] - a[2] * b[1],
                    a[2] * b[0] - a[0] * b[2],
                    a[0] * b[1] - a[1] * b[0],
                ]
            };
            let d0 = dot(b0, b1u);
            let d2 = dot(b2, b1u);
            let v = [b0[0] - d0 * b1u[0], b0[1] - d0 * b1u[1], b0[2] - d0 * b1u[2]];
            let w = [b2[0] - d2 * b1u[0], b2[1] - d2 * b1u[1], b2[2] - d2 * b1u[2]];
            let v_len = dot(v, v).sqrt();
            let w_len = dot(w, w).sqrt();
            if !v_len.is_finite() || !w_len.is_finite() || v_len < 1e-6 || w_len < 1e-6 {
                return Err(CoreError::InvalidMeasurement(
                    "degenerate collinear atoms for dihedral measurement".to_string(),
                ));
            }
            let x = dot(v, w);
            let y = dot(cross(b1u, v), w);
            let mut deg = y.atan2(x).to_degrees();
            if !deg.is_finite() {
                return Err(CoreError::InvalidMeasurement(
                    "non-finite dihedral measurement".to_string(),
                ));
            }
            if deg <= -180.0 {
                deg = 180.0;
            }
            let mut rounded = (deg * 100.0).round() / 100.0;
            if rounded == 0.0 {
                rounded = 0.0;
            } else if rounded <= -180.0 {
                rounded = 180.0;
            }
            let value = rounded as f32;
            let unit = "°".to_string();
            let label = if value.abs() < 0.05 {
                "0.0°".to_string()
            } else {
                format!("{value:+.1}°")
            };
            (value, unit, label, "dih")
        }
    };

    let mut hash_input = format!("{prefix}|{}", complex.summary.id);
    for atom in &resolved_atoms {
        hash_input.push('|');
        hash_input.push_str(&atom.label);
        hash_input.push('@');
        hash_input.push_str(&format!(
            "{:.4},{:.4},{:.4}",
            atom.coords[0], atom.coords[1], atom.coords[2]
        ));
    }
    let measurement_id = format!("{prefix}_{:08x}", fnv1a32(hash_input.as_bytes()));

    Ok(MeasurementResult {
        measurement_id,
        kind: req.kind,
        value,
        unit,
        label,
        atoms: resolved_atoms,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use kite_proto::{AtomSelector, MeasureGeometryRequest, MeasurementKind};
    use std::path::PathBuf;

    fn workspace_fixtures_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures")
    }

    #[test]
    fn sequence_report_includes_native_crystal_ligand_atoms_and_measures_distance() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let complexes = core.list_complexes();
        let first = complexes
            .into_iter()
            .find(|c| c.ligand_atom_count > 0)
            .expect("2HYY or 3HTB fixture present");
        let seq = extract_complex_sequence(&core, &first.id, None, None).expect("sequence report");
        let lig_atom = seq
            .selectable_atoms
            .iter()
            .find(|a| a.source == AtomSourceKind::Ligand)
            .expect("active ligand atom")
            .clone();
        let xtal_atom = seq
            .selectable_atoms
            .iter()
            .find(|a| a.source == AtomSourceKind::CrystalLigand)
            .expect("native CrystalLigand atom")
            .clone();
        assert_eq!(lig_atom.atom_name, xtal_atom.atom_name);

        let meas = measure_geometry(
            &core,
            MeasureGeometryRequest {
                complex_id: first.id,
                kind: MeasurementKind::Distance,
                atoms: vec![
                    AtomSelector {
                        source: AtomSourceKind::Ligand,
                        chain: lig_atom.chain,
                        res_seq: lig_atom.res_seq,
                        res_name: Some(lig_atom.res_name),
                        atom_name: lig_atom.atom_name,
                        atom_index: None,
                        coords_override: Some(lig_atom.coords),
                    },
                    AtomSelector {
                        source: AtomSourceKind::CrystalLigand,
                        chain: xtal_atom.chain,
                        res_seq: xtal_atom.res_seq,
                        res_name: Some(xtal_atom.res_name),
                        atom_name: xtal_atom.atom_name,
                        atom_index: None,
                        coords_override: None,
                    },
                ],
                ligand_id: None,
                centered_ligand_coords: None,
            },
        )
        .expect("distance measurement between Ligand and CrystalLigand");
        assert!(meas.value < 1e-3);
        assert_eq!(meas.atoms[1].source, AtomSourceKind::CrystalLigand);
    }
}
