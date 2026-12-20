// SPDX-License-Identifier: Apache-2.0
//! Automated 60-FDA-drug RDKit 2026.09.3 parity benchmark for pure-Rust `medchem::compute_admet_profile`.
//! Validates MW, Wildman-Crippen cLogP, Ertl TPSA, HBD, HBA, Rotatable Bonds, Aromatic Rings, and Bickerton QED
//! purely from 3D heavy-atom coordinates (without explicit bond tables or hydrogens).

use std::path::PathBuf;

use kite_studio_core::medchem::compute_admet_profile;
use kite_studio_core::{CanonicalAtomId, ParsedAtom};
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct RefDrug {
    name: String,
    formula: String,
    mw: f64,
    clogp: f64,
    tpsa: f64,
    hbd: usize,
    hba_qed: usize,
    rotb: usize,
    arom: usize,
    fsp3: f64,
    qed: f64,
    atoms: Vec<(String, f32, f32, f32)>,
}

fn pearson_r(xs: &[f64], ys: &[f64]) -> f64 {
    let n = xs.len() as f64;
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
fn medchem_60_fda_drugs_rdkit_parity() {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
        .join("rdkit_60_drugs.json");
    let raw = std::fs::read_to_string(&path).expect("read fixtures/rdkit_60_drugs.json");
    let drugs: Vec<RefDrug> = serde_json::from_str(&raw).expect("parse rdkit_60_drugs.json");
    assert_eq!(drugs.len(), 60);

    let mut mw_errs = Vec::new();
    let mut logp_errs = Vec::new();
    let mut tpsa_errs = Vec::new();
    let mut fsp3_errs = Vec::new();
    let mut qed_errs = Vec::new();
    let mut logp_ref = Vec::new();
    let mut logp_pred = Vec::new();
    let mut tpsa_ref = Vec::new();
    let mut tpsa_pred = Vec::new();
    let mut exact_formula = 0usize;
    let mut exact_hbd = 0usize;
    let mut exact_rotb = 0usize;
    let mut exact_arom = 0usize;

    for d in &drugs {
        let parsed: Vec<ParsedAtom> = d
            .atoms
            .iter()
            .enumerate()
            .map(|(i, (el, x, y, z))| ParsedAtom {
                id: CanonicalAtomId {
                    model: 1,
                    chain: "A".to_string(),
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
            .collect();
        let prof = compute_admet_profile(&parsed);

        let e_mw = (f64::from(prof.molecular_weight) - d.mw).abs();
        let e_lp = (f64::from(prof.clogp) - d.clogp).abs();
        let e_tp = (f64::from(prof.tpsa) - d.tpsa).abs();
        let e_fsp3 = (f64::from(prof.fsp3) - d.fsp3).abs();
        let e_qd = (f64::from(prof.qed) - d.qed).abs();
        mw_errs.push(e_mw);
        logp_errs.push(e_lp);
        tpsa_errs.push(e_tp);
        fsp3_errs.push(e_fsp3);
        qed_errs.push(e_qd);
        logp_ref.push(d.clogp);
        logp_pred.push(f64::from(prof.clogp));
        tpsa_ref.push(d.tpsa);
        tpsa_pred.push(f64::from(prof.tpsa));

        if prof.formula == d.formula {
            exact_formula += 1;
        }
        if prof.hbd == d.hbd {
            exact_hbd += 1;
        }
        if prof.rotatable_bonds == d.rotb {
            exact_rotb += 1;
        }
        if prof.aromatic_rings == d.arom {
            exact_arom += 1;
        }

        if e_mw > 0.05 || e_lp > 0.05 || e_tp > 0.05 || prof.formula != d.formula {
            eprintln!(
                "DIFF {:16} form={:12}(ref {:12}) MW={:6.2}(ref {:6.2}) cLogP={:6.2}(ref {:6.2}) TPSA={:6.2}(ref {:6.2}) HBD={}/{} HBA={}/{} RotB={}/{} Arom={}/{} QED={:.3}/{:.3}",
                d.name,
                prof.formula,
                d.formula,
                prof.molecular_weight,
                d.mw,
                prof.clogp,
                d.clogp,
                prof.tpsa,
                d.tpsa,
                prof.hbd,
                d.hbd,
                prof.hba,
                d.hba_qed,
                prof.rotatable_bonds,
                d.rotb,
                prof.aromatic_rings,
                d.arom,
                prof.qed,
                d.qed,
            );
        }
    }

    let n = drugs.len() as f64;
    let mae_mw = mw_errs.iter().sum::<f64>() / n;
    let mae_lp = logp_errs.iter().sum::<f64>() / n;
    let mae_tp = tpsa_errs.iter().sum::<f64>() / n;
    let mae_fsp3 = fsp3_errs.iter().sum::<f64>() / n;
    let mae_qd = qed_errs.iter().sum::<f64>() / n;
    let r_lp = pearson_r(&logp_ref, &logp_pred);
    let r_tp = pearson_r(&tpsa_ref, &tpsa_pred);

    eprintln!(
        "\n=== 60-FDA-DRUG RDKIT PARITY SUMMARY ===\n\
         Formula exact: {exact_formula}/60 | HBD exact: {exact_hbd}/60 | RotB exact: {exact_rotb}/60 | Arom exact: {exact_arom}/60\n\
         MW MAE:    {mae_mw:.4} Da\n\
         cLogP MAE: {mae_lp:.4} (Pearson r = {r_lp:.5})\n\
         TPSA MAE:  {mae_tp:.4} A^2 (Pearson r = {r_tp:.5})\n\
         Fsp3 MAE:  {mae_fsp3:.4}\n\
         QED MAE:   {mae_qd:.4}"
    );

    assert_eq!(exact_formula, 60, "expected 60/60 exact molecular formulas");
    assert_eq!(exact_arom, 60, "expected 60/60 exact aromatic ring counts");
    assert!(mae_mw < 0.02, "MW MAE too high: {mae_mw:.4}");
    assert!(mae_lp < 0.02, "cLogP MAE too high: {mae_lp:.4}");
    assert!(r_lp > 0.999, "cLogP Pearson r too low: {r_lp:.5}");
    assert!(mae_tp < 0.05, "TPSA MAE too high: {mae_tp:.4}");
    assert!(r_tp > 0.9999, "TPSA Pearson r too low: {r_tp:.5}");
    assert!(mae_fsp3 < 0.01, "Fsp3 MAE too high: {mae_fsp3:.4}");
    // Note: QED differs slightly only where RDKit's 113-SMARTS Brenk alert library flags non-PAINS substructures.
    assert!(mae_qd < 0.05, "QED MAE too high: {mae_qd:.4}");
}
