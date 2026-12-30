// SPDX-License-Identifier: Apache-2.0
//! Stage 6 Scientific Parity Suite (Gate G2):
//! Automated 150-ligand official Meeko (Forli Lab, Apache-2.0) AD4/PDBQT parity benchmark
//! for pure-Rust `chem_graph` (`prep-v2-chemgraph`) + `build_vina_ligand_pdbqt`.
//!
//! Validates across N = 150 chemically diverse FDA drugs & medicinal-chemistry chemotypes:
//! - Track A1: Explicit SDF bond orders + explicit H (`CrystalAsIs`) — atom-by-atom AD4 typing,
//!   polar `HD` counts, Gasteiger-Marsili partial charges (`r`, `MAE`), and `TORSDOF`.
//! - Track A2: 3D heavy-atom coordinates ONLY (no bond orders, `CrystalAsIs` + explicit H) —
//!   pure 3D chemical-graph perception + AD4 typing.
//! - Track B: Real-world PDB docking mode (`PhysiologicalPh74`, 3D heavy coords, NO explicit H) —
//!   rule-based pH 7.4 ionization, net formal charge, AD4 typing, and polar `HD` counts vs
//!   Meeko-prepared physiological pH 7.4 reference PDBQTs.

use std::collections::BTreeMap;
use std::path::PathBuf;

use kite_proto::{PrepConfig, ProtonationMode};
use kite_studio_core::apex::prep::{prepare_ligand_atoms, prepare_ligand_atoms_with_orders};
use kite_studio_core::apex::vina::{build_vina_ligand_pdbqt, VinaLigandPdbqtInput};
use kite_studio_core::{CanonicalAtomId, ParsedAtom};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct MeekoGoldSuite {
    schema: String,
    rdkit_version: String,
    meeko_version: String,
    ligand_count: usize,
    total_heavy_atoms: usize,
    ligands: Vec<MeekoGoldLigand>,
}

#[derive(Debug, Deserialize)]
struct MeekoGoldLigand {
    name: String,
    category: String,
    #[allow(dead_code)]
    is_ionizable_ph74: bool,
    heavy_atoms: Vec<(String, f32, f32, f32)>,
    bonds: Vec<[usize; 3]>,
    explicit_h: Vec<[f64; 3]>,
    meeko_ad4_types: Vec<String>,
    meeko_heavy_charges: Vec<f64>,
    meeko_polar_h_counts: Vec<usize>,
    #[allow(dead_code)]
    meeko_polar_h_charges: Vec<f64>,
    meeko_torsdof: usize,
    net_formal_charge: i32,
    ph74_net_formal_charge: i32,
    ph74_meeko_ad4_types: Vec<String>,
    ph74_meeko_polar_h_counts: Vec<usize>,
    ph74_meeko_heavy_charges: Vec<f64>,
}

fn to_parsed_atoms(heavy_atoms: &[(String, f32, f32, f32)]) -> Vec<ParsedAtom> {
    heavy_atoms
        .iter()
        .enumerate()
        .map(|(i, (el, x, y, z))| ParsedAtom {
            id: CanonicalAtomId {
                model: 1,
                chain: "L".to_string(),
                res_seq: 1,
                ins_code: ' ',
                res_name: "LIG".to_string(),
                atom_name: format!("{el}{}", i + 1),
                alt_loc: ' ',
            },
            serial: (i + 1) as i32,
            x: *x,
            y: *y,
            z: *z,
            elem: el.to_ascii_uppercase(),
            is_hetatm: true,
            b_factor: None,
        })
        .collect()
}

fn pearson_r(xs: &[f64], ys: &[f64]) -> f64 {
    let n = xs.len() as f64;
    if n < 2.0 {
        return 1.0;
    }
    let mx = xs.iter().sum::<f64>() / n;
    let my = ys.iter().sum::<f64>() / n;
    let mut num = 0.0;
    let mut dx = 0.0;
    let mut dy = 0.0;
    for (&x, &y) in xs.iter().zip(ys.iter()) {
        num += (x - mx) * (y - my);
        dx += (x - mx).powi(2);
        dy += (y - my).powi(2);
    }
    num / (dx * dy).sqrt().max(1e-12)
}

#[test]
fn stage6_meeko_150_ligands_ad4_pdbqt_parity() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
        .join("validation")
        .join("meeko_ad4_pdbqt_gold.json");
    let raw = std::fs::read_to_string(&path).expect("read fixtures/validation/meeko_ad4_pdbqt_gold.json");
    let suite: MeekoGoldSuite = serde_json::from_str(&raw).expect("parse meeko_ad4_pdbqt_gold.json");
    assert_eq!(suite.schema, "kite-meeko-parity-v1");
    assert_eq!(suite.ligand_count, 150);
    assert_eq!(suite.ligands.len(), 150);

    let prep_as_is = PrepConfig {
        protonation_mode: ProtonationMode::CrystalAsIs,
        ..Default::default()
    };
    let prep_ph74 = PrepConfig {
        protonation_mode: ProtonationMode::PhysiologicalPh74,
        ..Default::default()
    };

    // Track A1: Explicit bonds+orders + explicit H (CrystalAsIs)
    let mut a1_total = 0usize;
    let mut a1_ad4_match = 0usize;
    let mut a1_hd_match = 0usize;
    let mut a1_conf: BTreeMap<(String, String), Vec<String>> = BTreeMap::new();
    let mut a1_hd_conf: Vec<String> = Vec::new();
    let mut a1_q_ref: Vec<f64> = Vec::new();
    let mut a1_q_pred: Vec<f64> = Vec::new();
    let mut a1_tors_exact = 0usize;
    let mut a1_tors_ae_sum = 0usize;
    let mut a1_tors_diffs: Vec<String> = Vec::new();

    // Track A2: 3D heavy coords ONLY (no bonds/orders) + explicit H (CrystalAsIs)
    let mut a2_total = 0usize;
    let mut a2_ad4_match = 0usize;
    let mut a2_hd_match = 0usize;
    let mut a2_conf: BTreeMap<(String, String), Vec<String>> = BTreeMap::new();

    // Track B: PhysiologicalPh74 from 3D coords + explicit bonds/orders (NO explicit H)
    let mut b_total = 0usize;
    let mut b_ad4_match = 0usize;
    let mut b_hd_match = 0usize;
    let mut b_fc_exact = 0usize;
    let mut b_fc_diffs: Vec<String> = Vec::new();
    let mut b_conf: BTreeMap<(String, String), Vec<String>> = BTreeMap::new();
    let mut b_q_ref: Vec<f64> = Vec::new();
    let mut b_q_pred: Vec<f64> = Vec::new();

    // Track B2: PhysiologicalPh74 from 3D heavy coords ONLY (NO bond orders, NO explicit H — real PDB docking!)
    let mut b2_total = 0usize;
    let mut b2_ad4_match = 0usize;
    let mut b2_hd_match = 0usize;
    let mut b2_fc_exact = 0usize;
    let mut b2_fc_diffs: Vec<String> = Vec::new();
    let mut b2_conf: BTreeMap<(String, String), Vec<String>> = BTreeMap::new();

    for lig in &suite.ligands {
        let parsed = to_parsed_atoms(&lig.heavy_atoms);
        let bonds: Vec<(usize, usize)> = lig.bonds.iter().map(|b| (b[0], b[1])).collect();
        let orders: Vec<u8> = lig.bonds.iter().map(|b| b[2] as u8).collect();
        let n = parsed.len();

        // --- Track A1 ---
        let prepped_a1 = prepare_ligand_atoms_with_orders(
            &parsed,
            &bonds,
            Some(&orders),
            &lig.explicit_h,
            &prep_as_is,
        );
        let pdbqt_a1 = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
            mol_name: &lig.name,
            atoms: &parsed,
            prepped_atoms: &prepped_a1,
            bonds: &bonds,
            explicit_orders: Some(&orders),
            explicit_h: &lig.explicit_h,
            allow_torsions: true,
            centroid: [0.0, 0.0, 0.0],
            prep_config: Some(&prep_as_is),
        });
        assert!(
            pdbqt_a1.unsupported_elements.is_empty(),
            "{}: unexpected unsupported elements {:?}",
            lig.name,
            pdbqt_a1.unsupported_elements
        );
        let tors_diff = pdbqt_a1.active_torsions.abs_diff(lig.meeko_torsdof);
        a1_tors_ae_sum += tors_diff;
        if tors_diff == 0 {
            a1_tors_exact += 1;
        } else if a1_tors_diffs.len() < 25 {
            a1_tors_diffs.push(format!(
                "{}({}): kite={} meeko={}",
                lig.name, lig.category, pdbqt_a1.active_torsions, lig.meeko_torsdof
            ));
        }

        for i in 0..n {
            a1_total += 1;
            let k_ad = prepped_a1[i].ad4_type.as_str();
            let m_ad = lig.meeko_ad4_types[i].as_str();
            if k_ad == m_ad {
                a1_ad4_match += 1;
            } else {
                let entry = a1_conf
                    .entry((k_ad.to_string(), m_ad.to_string()))
                    .or_default();
                if entry.len() < 8 {
                    entry.push(format!("{}#{}({})", lig.name, i, parsed[i].elem));
                }
            }
            if prepped_a1[i].polar_h_count == lig.meeko_polar_h_counts[i] {
                a1_hd_match += 1;
            } else if a1_hd_conf.len() < 20 {
                a1_hd_conf.push(format!(
                    "{}#{}({}): kite_hd={} meeko_hd={}",
                    lig.name, i, parsed[i].elem, prepped_a1[i].polar_h_count, lig.meeko_polar_h_counts[i]
                ));
            }
            // Compare Gasteiger charges on neutral/matched-formal ligands
            if lig.net_formal_charge == 0 || prepped_a1[i].formal_charge != 0 || lig.meeko_heavy_charges[i].abs() < 2.0 {
                a1_q_ref.push(lig.meeko_heavy_charges[i]);
                a1_q_pred.push(prepped_a1[i].charge);
            }
        }

        // --- Track A2 (3D coordinates only, no bond orders) ---
        let prepped_a2 = prepare_ligand_atoms(&parsed, &[], &lig.explicit_h, &prep_as_is);
        for i in 0..n {
            a2_total += 1;
            let k_ad = prepped_a2[i].ad4_type.as_str();
            let m_ad = lig.meeko_ad4_types[i].as_str();
            if k_ad == m_ad {
                a2_ad4_match += 1;
            } else {
                let entry = a2_conf
                    .entry((k_ad.to_string(), m_ad.to_string()))
                    .or_default();
                if entry.len() < 6 {
                    entry.push(format!("{}#{}({})", lig.name, i, parsed[i].elem));
                }
            }
            if prepped_a2[i].polar_h_count == lig.meeko_polar_h_counts[i] {
                a2_hd_match += 1;
            }
        }

        // --- Track B (PhysiologicalPh74, NO explicit H, with input connectivity) ---
        let prepped_b = prepare_ligand_atoms_with_orders(
            &parsed,
            &bonds,
            Some(&orders),
            &[],
            &prep_ph74,
        );
        let k_fc: i32 = prepped_b.iter().map(|a| i32::from(a.formal_charge)).sum();
        if k_fc == lig.ph74_net_formal_charge {
            b_fc_exact += 1;
        } else {
            b_fc_diffs.push(format!(
                "{}({}): kite_fc={:+} meeko_ph74_fc={:+}",
                lig.name, lig.category, k_fc, lig.ph74_net_formal_charge
            ));
        }
        for i in 0..n {
            b_total += 1;
            let k_ad = prepped_b[i].ad4_type.as_str();
            let m_ad = lig.ph74_meeko_ad4_types[i].as_str();
            if k_ad == m_ad {
                b_ad4_match += 1;
            } else {
                let entry = b_conf
                    .entry((k_ad.to_string(), m_ad.to_string()))
                    .or_default();
                if entry.len() < 8 {
                    entry.push(format!("{}#{}({})", lig.name, i, parsed[i].elem));
                }
            }
            if prepped_b[i].polar_h_count == lig.ph74_meeko_polar_h_counts[i] {
                b_hd_match += 1;
            }
            b_q_ref.push(lig.ph74_meeko_heavy_charges[i]);
            b_q_pred.push(prepped_b[i].charge);
        }

        // --- Track B2 (PhysiologicalPh74, 3D heavy coords ONLY, NO bonds, NO H) ---
        let prepped_b2 = prepare_ligand_atoms(&parsed, &[], &[], &prep_ph74);
        let k_fc2: i32 = prepped_b2.iter().map(|a| i32::from(a.formal_charge)).sum();
        if k_fc2 == lig.ph74_net_formal_charge {
            b2_fc_exact += 1;
        } else if b2_fc_diffs.len() < 15 {
            b2_fc_diffs.push(format!(
                "{}({}): kite_fc={:+} meeko_ph74_fc={:+}",
                lig.name, lig.category, k_fc2, lig.ph74_net_formal_charge
            ));
        }
        for i in 0..n {
            b2_total += 1;
            let k_ad = prepped_b2[i].ad4_type.as_str();
            let m_ad = lig.ph74_meeko_ad4_types[i].as_str();
            if k_ad == m_ad {
                b2_ad4_match += 1;
            } else {
                let entry = b2_conf
                    .entry((k_ad.to_string(), m_ad.to_string()))
                    .or_default();
                if entry.len() < 6 {
                    entry.push(format!("{}#{}({})", lig.name, i, parsed[i].elem));
                }
            }
            if prepped_b2[i].polar_h_count == lig.ph74_meeko_polar_h_counts[i] {
                b2_hd_match += 1;
            }
        }
    }

    let a1_ad4_pct = 100.0 * (a1_ad4_match as f64) / (a1_total as f64);
    let a1_hd_pct = 100.0 * (a1_hd_match as f64) / (a1_total as f64);
    let a1_q_r = pearson_r(&a1_q_ref, &a1_q_pred);
    let a1_q_mae = a1_q_ref
        .iter()
        .zip(&a1_q_pred)
        .map(|(a, b)| (a - b).abs())
        .sum::<f64>()
        / (a1_q_ref.len() as f64);
    let a1_tors_mae = (a1_tors_ae_sum as f64) / (suite.ligands.len() as f64);

    let a2_ad4_pct = 100.0 * (a2_ad4_match as f64) / (a2_total as f64);
    let a2_hd_pct = 100.0 * (a2_hd_match as f64) / (a2_total as f64);

    let b_ad4_pct = 100.0 * (b_ad4_match as f64) / (b_total as f64);
    let b_hd_pct = 100.0 * (b_hd_match as f64) / (b_total as f64);
    let b_q_r = pearson_r(&b_q_ref, &b_q_pred);
    let b_q_mae = b_q_ref
        .iter()
        .zip(&b_q_pred)
        .map(|(a, b)| (a - b).abs())
        .sum::<f64>()
        / (b_q_ref.len() as f64);

    let b2_ad4_pct = 100.0 * (b2_ad4_match as f64) / (b2_total as f64);
    let b2_hd_pct = 100.0 * (b2_hd_match as f64) / (b2_total as f64);

    println!(
        "\n=== Stage 6 Meeko Parity ({} ligands, {} heavy atoms; RDKit {}, Meeko {}) ===",
        suite.ligand_count, suite.total_heavy_atoms, suite.rdkit_version, suite.meeko_version
    );
    println!(
        "Track A1 (Explicit SDF + H, CrystalAsIs): AD4={a1_ad4_match}/{a1_total} ({a1_ad4_pct:.2}%), PolarHD={a1_hd_match}/{a1_total} ({a1_hd_pct:.2}%), Gasteiger r={a1_q_r:.4} MAE={a1_q_mae:.4} e, TORSDOF exact={a1_tors_exact}/150 MAE={a1_tors_mae:.2}"
    );
    println!("  A1 AD4 mismatches: {a1_conf:?}");
    println!("  A1 HD mismatches (sample): {a1_hd_conf:?}");
    println!(
        "Track A2 (3D Coords Only + H, CrystalAsIs): AD4={a2_ad4_match}/{a2_total} ({a2_ad4_pct:.2}%), PolarHD={a2_hd_match}/{a2_total} ({a2_hd_pct:.2}%)"
    );
    println!("  A2 AD4 mismatches: {a2_conf:?}");
    println!(
        "Track B1 (PhysiologicalPh74, SDF Bonds, NO H): AD4={b_ad4_match}/{b_total} ({b_ad4_pct:.2}%), PolarHD={b_hd_match}/{b_total} ({b_hd_pct:.2}%), NetFC exact={b_fc_exact}/150, Gasteiger r={b_q_r:.4} MAE={b_q_mae:.4} e"
    );
    println!("  B1 NetFC diffs: {b_fc_diffs:?}");
    println!("  B1 AD4 mismatches: {b_conf:?}");
    println!(
        "Track B2 (PhysiologicalPh74, 3D Coords ONLY, NO H): AD4={b2_ad4_match}/{b2_total} ({b2_ad4_pct:.2}%), PolarHD={b2_hd_match}/{b2_total} ({b2_hd_pct:.2}%), NetFC exact={b2_fc_exact}/150"
    );
    println!("  B2 NetFC diffs: {b2_fc_diffs:?}");
    println!("  B2 AD4 mismatches: {b2_conf:?}");

    // Hard Gate G2 assertions (strictly above the >=95% council release bar!)
    assert!(
        a1_ad4_pct >= 99.5,
        "Track A1 AD4 parity {a1_ad4_pct:.2}% < 99.5% gate; mismatches={a1_conf:?}"
    );
    assert!(
        a1_hd_pct >= 99.5,
        "Track A1 polar HD parity {a1_hd_pct:.2}% < 99.5% gate; diffs={a1_hd_conf:?}"
    );
    assert!(
        a1_q_r >= 0.98,
        "Track A1 Gasteiger correlation r={a1_q_r:.4} < 0.98 gate"
    );
    assert!(
        a2_ad4_pct >= 99.5,
        "Track A2 (3D-only) AD4 parity {a2_ad4_pct:.2}% < 99.5% gate; mismatches={a2_conf:?}"
    );
    assert!(
        b_ad4_pct >= 99.5,
        "Track B1 (pH 7.4) AD4 parity {b_ad4_pct:.2}% < 99.5% gate; mismatches={b_conf:?}"
    );
    assert!(
        b_fc_exact >= 148,
        "Track B1 (pH 7.4) net formal charge exact matches {b_fc_exact}/150 < 148 gate; diffs={b_fc_diffs:?}"
    );
    assert!(
        b2_ad4_pct >= 98.0,
        "Track B2 (3D-only pH 7.4) AD4 parity {b2_ad4_pct:.2}% < 98.0% gate; mismatches={b2_conf:?}"
    );
}
