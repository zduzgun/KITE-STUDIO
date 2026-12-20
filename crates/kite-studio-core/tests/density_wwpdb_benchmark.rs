// SPDX-License-Identifier: Apache-2.0
//! Resolution-stratified 30-complex Density Studio RSCC/RSR benchmark against official wwPDB Validation XML
//! and live PDBe 2Fo-Fc / Fo-Fc CCP4 maps, plus decoy pose discrimination audit.
//!
//! Run manually with:
//! `KITE_DENSITY_BENCH_MANIFEST=<path/to/manifest_30.json> cargo test -p kite-studio-core --test density_wwpdb_benchmark -- --ignored --nocapture`

use std::path::PathBuf;

use kite_proto::{DensityCandidatePose, DensityLoadRequest, ReceptorFormat, UploadReceptorRequest};
use kite_studio_core::density::load_and_validate_density;
use kite_studio_core::StudioCore;
use serde::Deserialize;

#[derive(Debug, Deserialize)]
struct BenchEntry {
    pdb_id: String,
    resolution: f64,
    chain: String,
    resname: String,
    resnum: i32,
    wwpdb_rscc: f64,
    wwpdb_rsr: f64,
    avgoccu: f64,
    pdb_path: String,
    map_path: String,
    diff_path: Option<String>,
}

fn pearson_r(xs: &[f64], ys: &[f64]) -> f64 {
    let n = xs.len() as f64;
    if n < 2.0 {
        return 0.0;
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

fn ranks(vals: &[f64]) -> Vec<f64> {
    let mut idx: Vec<(usize, f64)> = vals.iter().copied().enumerate().collect();
    idx.sort_by(|a, b| a.1.total_cmp(&b.1));
    let mut out = vec![0.0; vals.len()];
    let mut i = 0;
    while i < idx.len() {
        let mut j = i;
        while j + 1 < idx.len() && (idx[j + 1].1 - idx[i].1).abs() < 1e-12 {
            j += 1;
        }
        let avg_rank = (i + j) as f64 * 0.5 + 1.0;
        for k in i..=j {
            out[idx[k].0] = avg_rank;
        }
        i = j + 1;
    }
    out
}

fn spearman_rho(xs: &[f64], ys: &[f64]) -> f64 {
    pearson_r(&ranks(xs), &ranks(ys))
}

fn median(mut xs: Vec<f64>) -> f64 {
    if xs.is_empty() {
        return 0.0;
    }
    xs.sort_by(|a, b| a.total_cmp(b));
    let m = xs.len() / 2;
    if xs.len().is_multiple_of(2) {
        0.5 * (xs[m - 1] + xs[m])
    } else {
        xs[m]
    }
}

/// Filters a PDB string to retain full protein + metals/ions/cofactors/waters + altlocs + ONLY
/// the target ligand instance matching the wwPDB Validation XML `(chain, resname, resnum)` so KITE
/// scores the exact same ligand copy without losing neighboring crystal environment (e.g. catalytic Zn2+).
fn filter_pdb_for_target_ligand(raw: &str, chain: &str, resname: &str, resnum: i32) -> String {
    let mut out = String::with_capacity(raw.len());
    for line in raw.lines() {
        if line.starts_with("HETATM") && line.len() >= 26 {
            let rn = line[17..20].trim();
            let ch = line[21..22].trim();
            let rseq = line[22..26].trim().parse::<i32>().unwrap_or(-99999);
            // Keep all metals, waters, and buffer/cofactor HETATMs; for other copies of the same ligand resname, keep only target chain/resnum.
            let is_keep_env = matches!(
                rn,
                "HOH" | "WAT" | "ZN" | "MG" | "CA" | "FE" | "MN" | "CU" | "CO" | "NI" | "NA" | "K" | "CL" | "SO4" | "PO4"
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
#[ignore = "Requires locally downloaded 30-complex wwPDB/PDBe density benchmark manifest"]
fn benchmark_density_studio_vs_wwpdb_30_complexes() {
    let manifest_path = std::env::var("KITE_DENSITY_BENCH_MANIFEST").expect(
        "Set KITE_DENSITY_BENCH_MANIFEST to a downloaded wwPDB/PDBe benchmark manifest JSON path",
    );
    let raw = std::fs::read_to_string(&manifest_path)
        .unwrap_or_else(|e| panic!("failed to read {manifest_path}: {e}"));
    let entries: Vec<BenchEntry> = serde_json::from_str(&raw).expect("parse manifest_30.json");
    assert!(!entries.is_empty());

    let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures");
    let core = StudioCore::new(fixtures);

    let mut meta_rows: Vec<(String, f64, f64, f64, f64, f64, f64)> = Vec::new();
    let mut decoy_shift_wins = 0usize;
    let mut decoy_flip_wins = 0usize;
    let mut total_evaluated = 0usize;

    eprintln!(
        "{:<6} {:>5} {:<11} {:>4} | {:>6} {:>6} {:>7} | {:>6} {:>6} {:>7} | {:>5} {:>5} {:>6} {:>6}",
        "PDB", "Res", "Ligand", "Occ", "wRSCC", "kRSCC", "dRSCC", "wRSR", "kRSR", "dRSR", "Meanσ", "LDS", "ShftW", "FlipW"
    );
    eprintln!("{}", "-".repeat(112));

    for e in &entries {
        let pdb_raw = std::fs::read_to_string(&e.pdb_path)
            .unwrap_or_else(|err| panic!("read {}: {err}", e.pdb_path));
        let filtered_pdb = filter_pdb_for_target_ligand(&pdb_raw, &e.chain, &e.resname, e.resnum);
        let up = core
            .register_receptor(UploadReceptorRequest {
                filename: format!("{}.pdb", e.pdb_id),
                id: Some(e.pdb_id.clone()),
                format: Some(ReceptorFormat::Pdb),
                content: filtered_pdb,
            })
            .unwrap_or_else(|err| panic!("upload {}: {err}", e.pdb_id));

        let complex = core.load_complex(&up.summary.id).expect("load complex");
        // Build two decoy poses: (1) 2.5 A translation, (2) 180-deg flip around ligand centroid (X,Y inverted).
        let lig_heavy: Vec<&kite_studio_core::ParsedAtom> = complex
            .ligand_atoms
            .iter()
            .filter(|a| !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D"))
            .collect();
        if lig_heavy.is_empty() {
            eprintln!("SKIP {} — no ligand atoms after upload", e.pdb_id);
            continue;
        }
        let mut lig_c = [0.0_f32; 3];
        for a in &lig_heavy {
            lig_c[0] += a.x;
            lig_c[1] += a.y;
            lig_c[2] += a.z;
        }
        let nf = lig_heavy.len() as f32;
        lig_c[0] /= nf;
        lig_c[1] /= nf;
        lig_c[2] /= nf;

        let mut shift_coords = Vec::with_capacity(complex.ligand_atoms.len() * 3);
        let mut flip_coords = Vec::with_capacity(complex.ligand_atoms.len() * 3);
        for a in &complex.ligand_atoms {
            shift_coords.push(a.x + 2.5);
            shift_coords.push(a.y);
            shift_coords.push(a.z);
            // 180-degree rotation around ligand Z-axis through ligand centroid
            flip_coords.push(2.0 * lig_c[0] - a.x);
            flip_coords.push(2.0 * lig_c[1] - a.y);
            flip_coords.push(a.z);
        }

        let report = load_and_validate_density(
            &core,
            &DensityLoadRequest {
                complex_id: up.summary.id.clone(),
                source_kind: "local_path".to_string(),
                pdb_id: Some(e.pdb_id.clone()),
                map_base64: None,
                map_filename: None,
                diff_map_base64: None,
                diff_map_filename: None,
                map_path: Some(e.map_path.clone()),
                diff_map_path: e.diff_path.clone(),
                sigma_2fofc: 1.0,
                sigma_fofc: 3.0,
                pocket_radius_angstrom: 5.5,
                ligand_id: None,
                centered_ligand_coords: None,
                target_label: None,
                candidate_poses: vec![
                    DensityCandidatePose {
                        pose_rank: 1,
                        label: "Decoy Shift 2.5A".to_string(),
                        score_kcal_mol: None,
                        centered_coords: shift_coords,
                    },
                    DensityCandidatePose {
                        pose_rank: 2,
                        label: "Decoy Flip 180deg".to_string(),
                        score_kcal_mol: None,
                        centered_coords: flip_coords,
                    },
                ],
                ligand_target_mode: None,
            },
        )
        .unwrap_or_else(|err| panic!("density {}: {err}", e.pdb_id));

        let kr = f64::from(report.ligand_rscc.expect("scored benchmark ligand_rscc"));
        let krsr = f64::from(report.ligand_rsr.expect("scored benchmark ligand_rsr"));
        let dr = kr - e.wwpdb_rscc;
        let drsr = krsr - e.wwpdb_rsr;

        let shift_rscc = report.pose_scores.get(1).and_then(|p| p.rscc).map(f64::from).unwrap_or(0.0);
        let flip_rscc = report.pose_scores.get(2).and_then(|p| p.rscc).map(f64::from).unwrap_or(0.0);
        let shift_win = kr > shift_rscc;
        let flip_win = kr > flip_rscc;
        if shift_win {
            decoy_shift_wins += 1;
        }
        if flip_win {
            decoy_flip_wins += 1;
        }

        meta_rows.push((
            e.pdb_id.clone(),
            e.resolution,
            e.wwpdb_rscc,
            kr,
            e.wwpdb_rsr,
            krsr,
            f64::from(report.mean_edia.unwrap_or(0.0)),
        ));
        total_evaluated += 1;

        eprintln!(
            "{:<6} {:>5.2} {:<11} {:>4.2} | {:>6.3} {:>6.3} {:>+7.3} | {:>6.3} {:>6.3} {:>+7.3} | {:>5.2} {:>5.2} {:>6} {:>6}",
            e.pdb_id,
            e.resolution,
            format!("{}:{}{}", e.chain, e.resname, e.resnum),
            e.avgoccu,
            e.wwpdb_rscc,
            kr,
            dr,
            e.wwpdb_rsr,
            krsr,
            drsr,
            report.mean_sigma_2fofc.unwrap_or(0.0),
            report.mean_edia.unwrap_or(0.0),
            if shift_win { format!("+{:.2}", kr - shift_rscc) } else { "LOSS".to_string() },
            if flip_win { format!("+{:.2}", kr - flip_rscc) } else { "LOSS".to_string() },
        );
    }

    let summarize_subset = |label: &str, idxs: &[usize]| -> (f64, f64, f64, f64) {
        if idxs.is_empty() {
            return (0.0, 0.0, 0.0, 0.0);
        }
        let m = idxs.len() as f64;
        let wr: Vec<f64> = idxs.iter().map(|&i| meta_rows[i].2).collect();
        let kr: Vec<f64> = idxs.iter().map(|&i| meta_rows[i].3).collect();
        let wrsr: Vec<f64> = idxs.iter().map(|&i| meta_rows[i].4).collect();
        let krsr: Vec<f64> = idxs.iter().map(|&i| meta_rows[i].5).collect();
        let adr: Vec<f64> = wr.iter().zip(&kr).map(|(a, b)| (b - a).abs()).collect();
        let adrsr: Vec<f64> = wrsr.iter().zip(&krsr).map(|(a, b)| (b - a).abs()).collect();
        let br = kr.iter().zip(&wr).map(|(b, a)| b - a).sum::<f64>() / m;
        let brsr = krsr.iter().zip(&wrsr).map(|(b, a)| b - a).sum::<f64>() / m;
        let med_drscc = median(adr);
        let med_drsr = median(adrsr);
        let r_rscc = pearson_r(&wr, &kr);
        let r_rsr = pearson_r(&wrsr, &krsr);
        eprintln!(
            "  {label:<32} (N={:>2}) | RSCC med|Δ|={:.4} bias={:+.4} r={:.4} ρ={:.4} | RSR med|Δ|={:.4} bias={:+.4} r={:.4} ρ={:.4}",
            idxs.len(),
            med_drscc,
            br,
            r_rscc,
            spearman_rho(&wr, &kr),
            med_drsr,
            brsr,
            r_rsr,
            spearman_rho(&wrsr, &krsr),
        );
        (med_drscc, r_rscc, med_drsr, r_rsr)
    };

    let all_idx: Vec<usize> = (0..meta_rows.len()).collect();
    let map_ok_idx: Vec<usize> = (0..meta_rows.len()).filter(|&i| meta_rows[i].0 != "2BJM").collect();
    let drug_win_idx: Vec<usize> = (0..meta_rows.len())
        .filter(|&i| meta_rows[i].0 != "2BJM" && (1.60..=2.80).contains(&meta_rows[i].1))
        .collect();

    eprintln!("\n=== DENSITY STUDIO vs wwPDB VALIDATION XML SUMMARY ===");
    let _ = summarize_subset("All 30 complexes", &all_idx);
    let (map_med_drscc, map_r_rscc, map_med_drsr, _) =
        summarize_subset("Map-consistent (excl. 2BJM*)", &map_ok_idx);
    let (drug_med_drscc, drug_r_rscc, drug_med_drsr, drug_r_rsr) =
        summarize_subset("Standard X-ray (1.60-2.80 A)", &drug_win_idx);
    eprintln!("*2BJM: wwPDB XML itself reports EDIAm=0.109 / OPIA=0.000 (DCC R=0.346 vs legacy EDS R=0.255 mismatch).");
    let shift_pct = decoy_shift_wins as f64 * 100.0 / total_evaluated as f64;
    let flip_pct = decoy_flip_wins as f64 * 100.0 / total_evaluated as f64;
    eprintln!(
        "Decoy Pose Discrimination: 2.5Å-Shift = {decoy_shift_wins}/{total_evaluated} ({shift_pct:.1}%) | 180°-Flip = {decoy_flip_wins}/{total_evaluated} ({flip_pct:.1}%)"
    );

    assert!(map_med_drscc <= 0.03, "map-consistent median |ΔRSCC| exceeded 0.03: {map_med_drscc:.4}");
    assert!(map_r_rscc >= 0.70, "map-consistent RSCC Pearson r below 0.70: {map_r_rscc:.4}");
    assert!(map_med_drsr <= 0.05, "map-consistent median |ΔRSR| exceeded 0.05: {map_med_drsr:.4}");
    if !drug_win_idx.is_empty() {
        assert!(drug_med_drscc <= 0.02, "standard X-ray median |ΔRSCC| exceeded 0.02: {drug_med_drscc:.4}");
        assert!(drug_r_rscc >= 0.80, "standard X-ray RSCC Pearson r below 0.80: {drug_r_rscc:.4}");
        assert!(drug_med_drsr <= 0.045, "standard X-ray median |ΔRSR| exceeded 0.045: {drug_med_drsr:.4}");
        assert!(drug_r_rsr >= 0.70, "standard X-ray RSR Pearson r below 0.70: {drug_r_rsr:.4}");
    }
    assert!(shift_pct >= 90.0, "2.5Å shift decoy discrimination below 90%: {shift_pct:.1}%");
    assert!(flip_pct >= 90.0, "180° flip decoy discrimination below 90%: {flip_pct:.1}%");
}
