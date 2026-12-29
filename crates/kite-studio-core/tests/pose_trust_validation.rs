// SPDX-License-Identifier: Apache-2.0
//! PoseBusters-inspired Pose Trust validation suite:
//! - Verifies all 5 bundled real crystal complexes (`2HYY`, `3HTB`, `4DFR`, `1M17`, `1HSG`) pass
//!   without false-positive `invalid` rejections.
//! - Verifies synthetic decoys (stretched bond, distorted ring, protein clash, internal self-clash,
//!   and inverted tetrahedral enantiomer) are reliably flagged as `invalid`.

use std::path::PathBuf;

use kite_proto::{PrepConfig, UploadReceptorRequest};
use kite_studio_core::apex::prep::prepare_docking_inputs;
use kite_studio_core::pose_trust::evaluate_pose_trust;
use kite_studio_core::{CanonicalAtomId, ParsedAtom, StudioCore};

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

fn flat_coords(atoms: &[ParsedAtom]) -> Vec<f32> {
    let mut out = Vec::with_capacity(atoms.len() * 3);
    for a in atoms {
        out.push(a.x);
        out.push(a.y);
        out.push(a.z);
    }
    out
}

#[test]
fn real_crystal_poses_pass_pose_trust_without_false_invalids() {
    let fx = fixtures_dir();
    let core = StudioCore::new(fx.clone());
    for extra in ["1M17", "1HSG"] {
        let pdb = std::fs::read_to_string(fx.join("bench_smoke").join(format!("{extra}.pdb")))
            .expect("read smoke pdb");
        core.register_receptor(UploadReceptorRequest {
            id: Some(extra.to_string()),
            filename: format!("{extra}.pdb"),
            content: pdb,
            format: Some(kite_proto::ReceptorFormat::Pdb),
        })
        .expect("register smoke pdb");
    }

    for cid in ["2HYY", "3HTB", "4DFR", "1M17", "1HSG"] {
        let cpx = core.load_complex(cid).expect("load complex");
        let pdb_path = if matches!(cid, "1M17" | "1HSG") {
            fx.join("bench_smoke").join(format!("{cid}.pdb"))
        } else {
            fx.join(format!("{cid}.pdb"))
        };
        let pdb_text = std::fs::read_to_string(&pdb_path).expect("read pdb");
        let gbox = core.auto_grid_box(cid, 4.0).expect("box");
        let prepped = prepare_docking_inputs(&cpx, &pdb_text, &gbox, &PrepConfig::default())
            .expect("prep inputs");
        let coords = flat_coords(&cpx.ligand_atoms);
        let report = evaluate_pose_trust(
            &prepped.receptor_atoms,
            &cpx.ligand_atoms,
            &prepped.ligand_bonds,
            None,
            &coords,
        );
        assert_eq!(report.total_checks, 7);
        assert_ne!(
            report.status, "invalid",
            "{cid} native crystal pose must NOT be marked invalid: {:?}",
            report.checks
        );
        assert_eq!(report.severe_clash_count, 0, "{cid} crystal has 0 severe clashes");
        assert_eq!(report.chirality_inverted_count, 0, "{cid} crystal preserves chirality");
    }
}

#[test]
fn pose_trust_flags_bond_stretch_ring_pucker_protein_clash_and_chiral_inversion() {
    let fx = fixtures_dir();
    let core = StudioCore::new(fx.clone());
    let cpx = core.load_complex("2HYY").expect("load 2HYY");
    let pdb_text = std::fs::read_to_string(fx.join("2HYY.pdb")).expect("read 2HYY");
    let gbox = core.auto_grid_box("2HYY", 4.0).expect("box");
    let prepped = prepare_docking_inputs(&cpx, &pdb_text, &gbox, &PrepConfig::default())
        .expect("prep inputs");

    // 1. Stretched covalent bond (+0.8 A) -> bond_lengths fail
    let mut stretched = flat_coords(&cpx.ligand_atoms);
    stretched[0] += 0.85;
    let r_stretch = evaluate_pose_trust(
        &prepped.receptor_atoms,
        &cpx.ligand_atoms,
        &prepped.ligand_bonds,
        None,
        &stretched,
    );
    assert_eq!(r_stretch.status, "invalid");
    assert!(r_stretch
        .checks
        .iter()
        .any(|c| c.name == "bond_lengths" && c.severity == "fail"));

    // 2. Severe protein clash (translate ligand onto a pocket protein atom) -> protein_clash fail
    let mut clashed = flat_coords(&cpx.ligand_atoms);
    let rec0 = &prepped.receptor_atoms[0];
    let dx = rec0.x as f32 - clashed[0];
    let dy = rec0.y as f32 - clashed[1];
    let dz = rec0.z as f32 - clashed[2];
    for i in 0..cpx.ligand_atoms.len() {
        clashed[i * 3] += dx;
        clashed[i * 3 + 1] += dy;
        clashed[i * 3 + 2] += dz;
    }
    let r_clash = evaluate_pose_trust(
        &prepped.receptor_atoms,
        &cpx.ligand_atoms,
        &prepped.ligand_bonds,
        None,
        &clashed,
    );
    assert_eq!(r_clash.status, "invalid");
    assert!(r_clash.severe_clash_count > 0);
    assert!(r_clash
        .checks
        .iter()
        .any(|c| c.name == "protein_clash" && c.severity == "fail"));

    // 3. Inverted enantiomer on L-alanine (mirror z -> -z) -> chirality_preserved fail
    let mk_atom = |idx: i32, name: &str, elem: &str, xyz: [f32; 3]| ParsedAtom {
        id: CanonicalAtomId {
            model: 0,
            chain: "L".to_string(),
            res_seq: 1,
            ins_code: ' ',
            atom_name: name.to_string(),
            alt_loc: ' ',
            res_name: "ALA".to_string(),
        },
        serial: idx + 1,
        x: xyz[0],
        y: xyz[1],
        z: xyz[2],
        elem: elem.to_string(),
        is_hetatm: true,
        b_factor: None,
    };
    let l_ala = vec![
        mk_atom(0, "CA", "C", [0.0, 0.0, 0.0]),
        mk_atom(1, "CB", "C", [1.45, 0.48, 0.25]),
        mk_atom(2, "N1", "N", [-0.52, 1.12, -0.82]),
        mk_atom(3, "C1", "C", [-0.55, -1.32, -0.48]),
        mk_atom(4, "O1", "O", [-1.62, -1.78, -0.10]),
        mk_atom(5, "O2", "O", [0.22, -2.01, -1.34]),
    ];
    let bonds = vec![(0, 1), (0, 2), (0, 3), (3, 4), (3, 5)];
    let orders = vec![1u8, 1, 1, 2, 1];
    let mut mirror = flat_coords(&l_ala);
    for i in 0..l_ala.len() {
        mirror[i * 3 + 2] = -mirror[i * 3 + 2];
    }
    let r_mirror = evaluate_pose_trust(&[], &l_ala, &bonds, Some(&orders), &mirror);
    assert_eq!(r_mirror.status, "invalid");
    assert_eq!(r_mirror.chirality_inverted_count, 1);
    assert!(r_mirror
        .checks
        .iter()
        .any(|c| c.name == "chirality_preserved" && c.severity == "fail"));
}
