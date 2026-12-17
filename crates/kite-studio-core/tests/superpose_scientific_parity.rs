// SPDX-License-Identifier: Apache-2.0
//! Permanent offline CI scientific parity suite for `superpose_complexes`
//! verifying exact SO(3) Horn/Kabsch rigid-body recovery, orthogonality,
//! right-handedness (det = +1), Zhang & Skolnick (2004) TM-score, and
//! ChimeraX-style iterative outlier pruning.

use std::fmt::Write as _;
use std::path::PathBuf;

use kite_proto::{ReceptorFormat, SuperposeMode, SuperposeRequest, UploadReceptorRequest};
use kite_studio_core::StudioCore;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

/// Applies an arbitrary proper SO(3) rotation + translation (and optional loop outlier displacement)
/// to a PDB string so exact ground-truth RMSD, R, t, and TM-score are analytically known.
fn transform_pdb(raw: &str, r: [[f64; 3]; 3], t: [f64; 3], outlier_range: Option<(i32, i32)>) -> String {
    let mut out = String::with_capacity(raw.len());
    for line in raw.lines() {
        if (line.starts_with("ATOM  ") || line.starts_with("HETATM")) && line.len() >= 54 {
            let x: f64 = line[30..38].trim().parse().unwrap_or(0.0);
            let y: f64 = line[38..46].trim().parse().unwrap_or(0.0);
            let z: f64 = line[46..54].trim().parse().unwrap_or(0.0);
            let res_seq: i32 = line[22..26].trim().parse().unwrap_or(0);
            let mut sx = x;
            if let Some((lo, hi)) = outlier_range {
                if line.starts_with("ATOM  ") && (lo..=hi).contains(&res_seq) {
                    sx += 12.0; // Large 12 A flexible loop excursion
                }
            }
            let nx = r[0][0] * sx + r[0][1] * y + r[0][2] * z + t[0];
            let ny = r[1][0] * sx + r[1][1] * y + r[1][2] * z + t[1];
            let nz = r[2][0] * sx + r[2][1] * y + r[2][2] * z + t[2];
            let _ = writeln!(
                out,
                "{}{:>8.3}{:>8.3}{:>8.3}{}",
                &line[..30],
                nx,
                ny,
                nz,
                &line[54..]
            );
        } else {
            out.push_str(line);
            out.push('\n');
        }
    }
    out
}

#[test]
fn superpose_recovers_exact_so3_transform_tm_score_and_prunes_loop_outliers() {
    let core = StudioCore::new(fixtures_dir());
    let raw_4dfr = std::fs::read_to_string(fixtures_dir().join("4DFR.pdb")).expect("read 4DFR");

    // Arbitrary proper SO(3) rotation (Euler angles 0.7, -0.5, 1.1 rad) + large translation
    let (ca, sa) = (0.7_f64.cos(), 0.7_f64.sin());
    let (cb, sb) = ((-0.5_f64).cos(), (-0.5_f64).sin());
    let (cg, sg) = (1.1_f64.cos(), 1.1_f64.sin());
    let r_true = [
        [ca * cb, ca * sb * sg - sa * cg, ca * sb * cg + sa * sg],
        [sa * cb, sa * sb * sg + ca * cg, sa * sb * cg - ca * sg],
        [-sb, cb * sg, cb * cg],
    ];
    let t_true = [34.25, -18.75, 11.50];

    // 1. Exact rigid-body recovery test (0 outlier residues)
    let mob_rigid = transform_pdb(&raw_4dfr, r_true, t_true, None);
    let up_rigid = core
        .register_receptor(UploadReceptorRequest {
            filename: "4dfr_rigid.pdb".into(),
            id: Some("SUP_RIGID".into()),
            format: Some(ReceptorFormat::Pdb),
            content: mob_rigid,
        })
        .expect("register rigid");

    let res = core
        .superpose_complexes(&SuperposeRequest {
            reference_id: "4DFR".into(),
            mobile_id: up_rigid.summary.id.clone(),
            mode: SuperposeMode::CaSequence,
            iterative_prune: false,
            ..Default::default()
        })
        .expect("superpose rigid");

    assert!(
        res.rmsd_angstrom < 0.002,
        "rigid recovery RMSD should be ~0 (PDB 3-dec quantization), got {}",
        res.rmsd_angstrom
    );
    assert!(
        (res.tm_score - 1.0).abs() < 1e-4,
        "rigid recovery TM-score should be 1.0, got {}",
        res.tm_score
    );

    // Check orthogonality ||R^T R - I||_F < 1e-13 and proper right-handedness |det(R) - 1| < 1e-13
    let r = res.rotation;
    let mut ortho_sq = 0.0_f64;
    for i in 0..3 {
        for j in 0..3 {
            let dot = r[0][i] * r[0][j] + r[1][i] * r[1][j] + r[2][i] * r[2][j];
            let target = if i == j { 1.0 } else { 0.0 };
            ortho_sq += (dot - target).powi(2);
        }
    }
    assert!(
        ortho_sq.sqrt() < 1e-13,
        "rotation orthogonality error too high: {}",
        ortho_sq.sqrt()
    );
    let det = r[0][0] * (r[1][1] * r[2][2] - r[1][2] * r[2][1])
        - r[0][1] * (r[1][0] * r[2][2] - r[1][2] * r[2][0])
        + r[0][2] * (r[1][0] * r[2][1] - r[1][1] * r[2][0]);
    assert!(
        (det - 1.0).abs() < 1e-13,
        "rotation matrix must be proper SO(3) (det=+1), got {det}"
    );

    // 2. ChimeraX iterative outlier pruning test: displace residues 15..=25 (11-residue loop) by 12 A
    let mob_loop = transform_pdb(&raw_4dfr, r_true, t_true, Some((15, 25)));
    let up_loop = core
        .register_receptor(UploadReceptorRequest {
            filename: "4dfr_loop.pdb".into(),
            id: Some("SUP_LOOP".into()),
            format: Some(ReceptorFormat::Pdb),
            content: mob_loop,
        })
        .expect("register loop");

    let res_all = core
        .superpose_complexes(&SuperposeRequest {
            reference_id: "4DFR".into(),
            mobile_id: up_loop.summary.id.clone(),
            mode: SuperposeMode::CaSequence,
            iterative_prune: false,
            ..Default::default()
        })
        .expect("superpose all");
    let res_pruned = core
        .superpose_complexes(&SuperposeRequest {
            reference_id: "4DFR".into(),
            mobile_id: up_loop.summary.id.clone(),
            mode: SuperposeMode::CaSequence,
            iterative_prune: true,
            prune_cutoff_angstrom: 2.0,
            ..Default::default()
        })
        .expect("superpose pruned");

    assert!(
        res_all.rmsd_angstrom > 2.5,
        "unpruned RMSD should reflect 12 A loop shift, got {}",
        res_all.rmsd_angstrom
    );
    assert!(
        res_pruned.rmsd_angstrom < 0.01,
        "pruned core RMSD must recover rigid fold (< 0.01 A), got {}",
        res_pruned.rmsd_angstrom
    );
    assert!(
        res_pruned.tm_score > res_all.tm_score + 0.03,
        "pruned TM-score ({}) must strictly exceed unpruned ({})",
        res_pruned.tm_score,
        res_all.tm_score
    );
}
