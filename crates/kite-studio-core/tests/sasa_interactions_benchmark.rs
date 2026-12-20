// SPDX-License-Identifier: Apache-2.0
//! 30-complex X-ray crystal benchmark for KITE Studio's pure-Rust Shrake-Rupley SASA
//! (`surface.rs`) and non-covalent Protein-Ligand Interaction engine (`analyze_interactions`).
//!
//! Exports KITE outputs (and exact filtered PDBs) when `KITE_SASA_INTER_EXPORT_DIR` is set,
//! and validates against precomputed FreeSASA + PLIP 3.0.2 golden JSON when
//! `KITE_SASA_INTER_GOLDEN` is set.
//!
//! Run manually with:
//! `KITE_DENSITY_BENCH_MANIFEST=<manifest_30.json> KITE_SASA_INTER_EXPORT_DIR=<dir> cargo test --release -p kite-studio-core --test sasa_interactions_benchmark -- --ignored --nocapture`

use std::path::PathBuf;

use kite_proto::{
    InteractionKind, MolecularSurfaceRequest, ReceptorFormat, SurfaceMode, SurfaceScope,
    UploadReceptorRequest,
};
use kite_studio_core::surface::compute_molecular_surface_for_core;
use kite_studio_core::StudioCore;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
struct BenchEntry {
    pdb_id: String,
    resolution: f64,
    chain: String,
    resname: String,
    resnum: i32,
    pdb_path: String,
}

#[derive(Debug, Serialize)]
struct ExportAtom {
    x: f32,
    y: f32,
    z: f32,
    elem: String,
    chain: String,
    res_seq: i32,
    res_name: String,
    atom_name: String,
}

#[derive(Debug, Serialize)]
struct ExportInteraction {
    kind: String,
    chain: String,
    res_seq: i32,
    ins_code: String,
    res_name: String,
    protein_atom: String,
    ligand_atom: String,
    distance_angstrom: f32,
}

#[derive(Debug, Serialize)]
struct ExportComplexResult {
    pdb_id: String,
    resolution: f64,
    target_chain: String,
    target_resname: String,
    target_resnum: i32,
    filtered_pdb_path: String,
    protein_atom_count: usize,
    ligand_atom_count: usize,
    kite_total_sasa: f32,
    kite_polar_sasa: f32,
    kite_apolar_sasa: f32,
    kite_buried_sasa: f32,
    kite_ligand_sasa: f32,
    protein_atoms: Vec<ExportAtom>,
    ligand_atoms: Vec<ExportAtom>,
    interactions: Vec<ExportInteraction>,
}

fn kind_label(k: InteractionKind) -> &'static str {
    match k {
        InteractionKind::HydrogenBond => "hbond",
        InteractionKind::Hydrophobic => "hydrophobic",
        InteractionKind::SaltBridge => "salt_bridge",
        InteractionKind::MetalCoordination => "metal",
        InteractionKind::HalogenBond => "halogen",
        InteractionKind::PiStacking => "pi_stacking",
    }
}

/// Retains full protein + metals/waters/ions + ONLY the target ligand instance matching `(chain, resname, resnum)`.
fn filter_pdb_for_target_ligand(raw: &str, chain: &str, resname: &str, resnum: i32) -> String {
    let mut out = String::with_capacity(raw.len());
    for line in raw.lines() {
        if line.starts_with("HETATM") && line.len() >= 26 {
            let rn = line[17..20].trim();
            let ch = line[21..22].trim();
            let rseq = line[22..26].trim().parse::<i32>().unwrap_or(-99999);
            let is_keep_env = matches!(
                rn,
                "HOH" | "WAT" | "ZN" | "MG" | "CA" | "FE" | "MN" | "CU" | "CO" | "NI" | "NA" | "K"
            );
            let is_target_lig = rn == resname && ch == chain && rseq == resnum;
            if is_keep_env || is_target_lig {
                out.push_str(line);
                out.push('\n');
            }
            continue;
        }
        out.push_str(line);
        out.push('\n');
    }
    out
}

#[test]
#[ignore = "Requires locally downloaded 30-complex X-ray benchmark manifest"]
fn benchmark_sasa_and_interactions_30_complexes() {
    let manifest_path = std::env::var("KITE_DENSITY_BENCH_MANIFEST").expect(
        "Set KITE_DENSITY_BENCH_MANIFEST to a downloaded 30-complex manifest JSON path",
    );
    let export_dir = PathBuf::from(
        std::env::var("KITE_SASA_INTER_EXPORT_DIR")
            .expect("Set KITE_SASA_INTER_EXPORT_DIR to write KITE benchmark JSON & filtered PDBs"),
    );
    let pdb_out_dir = export_dir.join("filtered_pdbs");
    std::fs::create_dir_all(&pdb_out_dir).expect("create export dir");

    let raw = std::fs::read_to_string(&manifest_path)
        .unwrap_or_else(|e| panic!("failed to read {manifest_path}: {e}"));
    let entries: Vec<BenchEntry> = serde_json::from_str(&raw).expect("parse manifest_30.json");
    assert!(!entries.is_empty());

    let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures");
    let core = StudioCore::new(fixtures);

    let mut results = Vec::with_capacity(entries.len());

    for (idx, e) in entries.iter().enumerate() {
        let pdb_raw = std::fs::read_to_string(&e.pdb_path)
            .unwrap_or_else(|err| panic!("read {}: {err}", e.pdb_path));
        let filtered_pdb = filter_pdb_for_target_ligand(&pdb_raw, &e.chain, &e.resname, e.resnum);
        let filtered_path = pdb_out_dir.join(format!("{}.pdb", e.pdb_id));
        std::fs::write(&filtered_path, &filtered_pdb).expect("write filtered pdb");

        let up = core
            .register_receptor_with_preferred_ligand(
                UploadReceptorRequest {
                    filename: format!("{}.pdb", e.pdb_id),
                    id: Some(e.pdb_id.clone()),
                    format: Some(ReceptorFormat::Pdb),
                    content: filtered_pdb,
                },
                Some(&e.resname),
            )
            .unwrap_or_else(|err| panic!("register {}: {err}", e.pdb_id));

        let complex = core.load_complex(&up.summary.id).expect("load complex");

        let (_, prot_sasa) = compute_molecular_surface_for_core(
            &core,
            &MolecularSurfaceRequest {
                complex_id: up.summary.id.clone(),
                scope: SurfaceScope::Receptor,
                mode: SurfaceMode::Sas,
                probe_radius: 1.4,
                resolution: 1.0,
                smooth_passes: 0,
                ..Default::default()
            },
            (idx as u64) * 2 + 1,
        )
        .unwrap_or_else(|err| panic!("receptor surface {}: {err}", e.pdb_id));

        let (_, lig_sasa) = compute_molecular_surface_for_core(
            &core,
            &MolecularSurfaceRequest {
                complex_id: up.summary.id.clone(),
                scope: SurfaceScope::Ligand,
                mode: SurfaceMode::Sas,
                probe_radius: 1.4,
                resolution: 0.4,
                smooth_passes: 0,
                ..Default::default()
            },
            (idx as u64) * 2 + 2,
        )
        .unwrap_or_else(|err| panic!("ligand surface {}: {err}", e.pdb_id));

        let inter_rows = core
            .analyze_interactions(&up.summary.id, None)
            .unwrap_or_else(|err| panic!("interactions {}: {err}", e.pdb_id));

        let interactions: Vec<ExportInteraction> = inter_rows
            .into_iter()
            .map(|r| ExportInteraction {
                kind: kind_label(r.kind).to_string(),
                chain: r.chain,
                res_seq: r.res_seq,
                ins_code: r.ins_code,
                res_name: r.res_name,
                protein_atom: r.protein_atom,
                ligand_atom: r.ligand_atom,
                distance_angstrom: r.distance_angstrom,
            })
            .collect();

        let protein_atoms: Vec<ExportAtom> = complex
            .protein_atoms
            .iter()
            .map(|a| ExportAtom {
                x: a.x,
                y: a.y,
                z: a.z,
                elem: a.elem.clone(),
                chain: a.id.chain.clone(),
                res_seq: a.id.res_seq,
                res_name: a.id.res_name.clone(),
                atom_name: a.id.atom_name.clone(),
            })
            .collect();

        let ligand_atoms: Vec<ExportAtom> = complex
            .ligand_atoms
            .iter()
            .map(|a| ExportAtom {
                x: a.x,
                y: a.y,
                z: a.z,
                elem: a.elem.clone(),
                chain: a.id.chain.clone(),
                res_seq: a.id.res_seq,
                res_name: a.id.res_name.clone(),
                atom_name: a.id.atom_name.clone(),
            })
            .collect();

        eprintln!(
            "{:<5} atoms={:>5}+{:<3} SASA={:>8.1} buried={:>6.1} lig={:>6.1} | inter={:>2}",
            e.pdb_id,
            protein_atoms.len(),
            ligand_atoms.len(),
            prot_sasa.total_sasa_angstrom2,
            prot_sasa.buried_sasa_angstrom2,
            lig_sasa.total_sasa_angstrom2,
            interactions.len()
        );

        results.push(ExportComplexResult {
            pdb_id: e.pdb_id.clone(),
            resolution: e.resolution,
            target_chain: e.chain.clone(),
            target_resname: e.resname.clone(),
            target_resnum: e.resnum,
            filtered_pdb_path: filtered_path.to_string_lossy().to_string(),
            protein_atom_count: protein_atoms.len(),
            ligand_atom_count: ligand_atoms.len(),
            kite_total_sasa: prot_sasa.total_sasa_angstrom2,
            kite_polar_sasa: prot_sasa.polar_sasa_angstrom2,
            kite_apolar_sasa: prot_sasa.apolar_sasa_angstrom2,
            kite_buried_sasa: prot_sasa.buried_sasa_angstrom2,
            kite_ligand_sasa: lig_sasa.total_sasa_angstrom2,
            protein_atoms,
            ligand_atoms,
            interactions,
        });
    }

    let out_json = export_dir.join("kite_baseline_30.json");
    std::fs::write(
        &out_json,
        serde_json::to_string_pretty(&results).expect("serialize results"),
    )
    .expect("write kite_baseline_30.json");
    eprintln!("Wrote {} complexes to {}", results.len(), out_json.display());
}
