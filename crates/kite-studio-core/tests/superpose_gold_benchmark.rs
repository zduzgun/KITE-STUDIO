// SPDX-License-Identifier: Apache-2.0
//! 12-pair X-ray crystal structural alignment benchmark for `superpose_complexes`
//! (BLOSUM62 sequence alignment + Horn/Kabsch + ChimeraX iterative outlier pruning + TM-score)
//! against Biopython 1.89 (`Bio.PDB.Superimposer`) and exact Zhang & Skolnick (2004) TM-score.
//!
//! Run manually with:
//! `KITE_DENSITY_BENCH_MANIFEST=<manifest_30.json> KITE_SUPERPOSE_BENCH_OUT=<out.json> cargo test --release -p kite-studio-core --test superpose_gold_benchmark -- --ignored --nocapture`

use std::collections::HashMap;
use std::path::PathBuf;

use kite_proto::{
    ReceptorFormat, SuperposeMode, SuperposeRequest, SuperposeResult, UploadReceptorRequest,
};
use kite_studio_core::StudioCore;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
struct BenchEntry {
    pdb_id: String,
    pdb_path: String,
}

#[derive(Debug, Serialize)]
struct PairCoordExport {
    ref_ca: [f64; 3],
    mob_ca: [f64; 3],
    included_in_fit: bool,
}

#[derive(Debug, Serialize)]
struct SuperposeExport {
    label: String,
    mode_tag: String,
    ref_chain_len: usize,
    pair_coords: Vec<PairCoordExport>,
    result: SuperposeResult,
}

#[test]
#[ignore = "Requires locally downloaded 30-complex manifest and KITE_SUPERPOSE_BENCH_OUT"]
fn benchmark_superpose_12_crystal_pairs() {
    let manifest_path = std::env::var("KITE_DENSITY_BENCH_MANIFEST")
        .expect("Set KITE_DENSITY_BENCH_MANIFEST to manifest_30.json");
    let out_path = PathBuf::from(
        std::env::var("KITE_SUPERPOSE_BENCH_OUT")
            .expect("Set KITE_SUPERPOSE_BENCH_OUT to output JSON path"),
    );
    if let Some(parent) = out_path.parent() {
        std::fs::create_dir_all(parent).expect("create output parent dir");
    }

    let entries: Vec<BenchEntry> =
        serde_json::from_str(&std::fs::read_to_string(&manifest_path).expect("read manifest"))
            .expect("parse manifest");
    let pdb_map: HashMap<String, String> = entries
        .into_iter()
        .map(|e| (e.pdb_id.to_ascii_uppercase(), e.pdb_path))
        .collect();

    let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures");
    let core = StudioCore::new(fixtures);

    // 12 diverse real X-ray crystal pairs spanning 27% to 100% sequence identity:
    // 6 same-target conformation/ligand pairs + 6 cross-family homologous kinase pairs
    let pairs: &[(&str, &str)] = &[
        ("3K34", "3HS4"), // hCA II (~100% seqid)
        ("3HS4", "1OQ5"), // hCA II (~100% seqid)
        ("1M17", "4WKQ"), // EGFR (~99% seqid)
        ("4WKQ", "3UG2"), // EGFR WT vs L858R/T790M (~99% seqid)
        ("1UYG", "2VCI"), // HSP90 (~99% seqid)
        ("2W26", "1F0R"), // Factor Xa (~99% seqid)
        ("2HYY", "3LZB"), // Abl1 vs Src kinase (~47% seqid)
        ("2HYY", "1T46"), // Abl1 vs c-Kit kinase (~38% seqid)
        ("2HYY", "4AG8"), // Abl1 vs VEGFR2 kinase (~36% seqid)
        ("2HYY", "1M17"), // Abl1 vs EGFR kinase (~35% seqid)
        ("2HYY", "3OG7"), // Abl1 vs B-Raf kinase (~27% seqid)
        ("1T46", "4AG8"), // c-Kit vs VEGFR2 (~56% seqid)
    ];

    let mut registered = HashMap::new();
    for &(a, b) in pairs {
        for id in [a, b] {
            if registered.contains_key(id) {
                continue;
            }
            let path = pdb_map
                .get(id)
                .unwrap_or_else(|| panic!("missing {id} in manifest"));
            let content = std::fs::read_to_string(path).expect("read pdb");
            let up = core
                .register_receptor(UploadReceptorRequest {
                    filename: format!("{id}.pdb"),
                    id: Some(format!("SUP_{id}")),
                    format: Some(ReceptorFormat::Pdb),
                    content,
                })
                .unwrap_or_else(|e| panic!("register {id}: {e}"));
            registered.insert(id, up.summary.id);
        }
    }

    let mut exports = Vec::new();
    for &(r_id, m_id) in pairs {
        let ref_cid = &registered[r_id];
        let mob_cid = &registered[m_id];
        let ref_cx = core.load_complex(ref_cid).expect("load ref");
        let mob_cx = core.load_complex(mob_cid).expect("load mob");

        // Lookup crystal-frame Cα coordinates by (chain, res_seq, ins_code)
        let build_ca_lut = |cx: &kite_studio_core::ParsedComplex| {
            let mut m = HashMap::new();
            for a in &cx.protein_atoms {
                if a.id.atom_name == "CA" {
                    let ins = if a.id.ins_code == ' ' {
                        String::new()
                    } else {
                        a.id.ins_code.to_string()
                    };
                    m.insert(
                        (a.id.chain.clone(), a.id.res_seq, ins),
                        [
                            f64::from(a.x) + cx.centroid[0],
                            f64::from(a.y) + cx.centroid[1],
                            f64::from(a.z) + cx.centroid[2],
                        ],
                    );
                }
            }
            m
        };
        let ref_lut = build_ca_lut(&ref_cx);
        let mob_lut = build_ca_lut(&mob_cx);

        for (prune, tag) in [(false, "all"), (true, "pruned")] {
            let res = core
                .superpose_complexes(&SuperposeRequest {
                    reference_id: ref_cid.clone(),
                    mobile_id: mob_cid.clone(),
                    reference_chain: Some("A".to_string()),
                    mobile_chain: Some("A".to_string()),
                    mode: SuperposeMode::CaSequence,
                    iterative_prune: prune,
                    prune_cutoff_angstrom: 2.0,
                    ..Default::default()
                })
                .unwrap_or_else(|e| panic!("superpose {r_id}<-{m_id} ({tag}): {e}"));

            let ref_chain_len = ref_lut
                .keys()
                .filter(|(ch, _, _)| ch == &res.reference_chain)
                .count();

            let pair_coords: Vec<PairCoordExport> = res
                .pairs
                .iter()
                .filter_map(|p| {
                    let r_ca = *ref_lut.get(&(
                        p.ref_chain.clone(),
                        p.ref_res_seq,
                        p.ref_ins_code.trim().to_string(),
                    ))?;
                    let m_ca = *mob_lut.get(&(
                        p.mob_chain.clone(),
                        p.mob_res_seq,
                        p.mob_ins_code.trim().to_string(),
                    ))?;
                    Some(PairCoordExport {
                        ref_ca: r_ca,
                        mob_ca: m_ca,
                        included_in_fit: p.included_in_fit,
                    })
                })
                .collect();

            let fitted_n = res.pairs.iter().filter(|p| p.included_in_fit).count();
            eprintln!(
                "{r_id}<-{m_id} [{tag:<6}] pairs={:>3}/{:<3} seqID={:>5.1}% RMSD={:.4} allRMSD={:.4} TM={:.4}",
                fitted_n,
                res.pairs.len(),
                res.seq_identity_pct,
                res.rmsd_angstrom,
                res.all_pairs_rmsd_angstrom,
                res.tm_score,
            );

            exports.push(SuperposeExport {
                label: format!("{r_id}<-{m_id}"),
                mode_tag: tag.to_string(),
                ref_chain_len,
                pair_coords,
                result: res,
            });
        }
    }

    std::fs::write(
        &out_path,
        serde_json::to_string(&exports).expect("serialize superpose"),
    )
    .expect("write superpose json");
    eprintln!("Wrote {} superpose runs to {}", exports.len(), out_path.display());
}
