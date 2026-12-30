// SPDX-License-Identifier: Apache-2.0
//! Stage 10 Scientific Validation Suite (`v0.7.0` — Ensemble Discovery, Real `--flex`,
//! Diverse Conformer/Macrocycle Ensembles, Microstates & Transparent `pose_rank.rs`).

use std::path::PathBuf;

use kite_proto::{
    ApexPipeline, DockingJobSpec, FlexibleSideChainConfig, FlexibleSideChainMode,
    GenerateConformerRequest, PrepConfig,
};
use kite_studio_core::apex::ensemble_dock::{
    compute_boltzmann_ensemble_energy, run_receptor_ensemble_docking,
};
use kite_studio_core::apex::pose_rank::rerank_docking_poses;
use kite_studio_core::apex::prep::prepare_docking_inputs;
use kite_studio_core::apex::vina::{
    discover_vina_binaries, parse_vina_output_pdbqt, write_vina_split_rigid_and_flex_pdbqt,
};
use kite_studio_core::chem_graph::enumerate_ligand_microstates;
use kite_studio_core::conformer3d::generate_conformer_ensemble;
use kite_studio_core::{parse_pdb_text, StudioCore};

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures")
}

fn find_local_vina() -> Option<String> {
    if let Some(found) = discover_vina_binaries(None).into_iter().next() {
        return Some(found.path);
    }
    if let Ok(home) = std::env::var("HOME") {
        let p = PathBuf::from(home).join("Library/Application Support/KITE-STUDIO/engines/vina/vina");
        if p.is_file() {
            return Some(p.display().to_string());
        }
    }
    None
}

#[test]
fn stage10_real_vina_flex_sidechain_pdbqt_and_live_execution() {
    let core = StudioCore::new(fixtures_dir());
    let pdb_text = std::fs::read_to_string(fixtures_dir().join("2HYY.pdb")).expect("read 2HYY.pdb");
    let complex = parse_pdb_text("2HYY", &pdb_text, "test".to_string()).expect("parse 2HYY");
    let gb = core.auto_grid_box("2HYY", 4.0).expect("autobox");
    let prep = PrepConfig {
        flexible_side_chains: FlexibleSideChainConfig {
            mode: FlexibleSideChainMode::ExplicitResidues,
            residues: vec!["A:315".to_string()],
            max_residues: 2,
        },
        ..Default::default()
    };

    let inputs = prepare_docking_inputs(&complex, &pdb_text, &gb, &prep).expect("prep");
    assert_eq!(inputs.flexible_hinges.len(), 1);

    let tmp_dir = std::env::temp_dir().join(format!("kite_stage10_flex_{}", std::process::id()));
    std::fs::create_dir_all(&tmp_dir).expect("mkdir");
    let rigid_p = tmp_dir.join("rec_rigid.pdbqt");
    let flex_p = tmp_dir.join("rec_flex.pdbqt");

    let emitted = write_vina_split_rigid_and_flex_pdbqt(
        &rigid_p,
        &flex_p,
        &inputs,
        complex.centroid,
    )
    .expect("split rigid & flex pdbqt");
    assert_eq!(emitted, vec!["THR A:315".to_string()]);

    let flex_txt = std::fs::read_to_string(&flex_p).expect("read flex");
    assert!(flex_txt.contains("BEGIN_RES THR A 315"));
    assert!(flex_txt.contains("ROOT"));
    assert!(flex_txt.contains("BRANCH"));
    assert!(flex_txt.contains("END_RES THR A 315"));

    // Verify BEGIN_RES blocks in Vina --flex output are cleanly skipped during ligand pose parsing
    let sample_flex_out = "\
MODEL 1
REMARK VINA RESULT:    -9.250      0.000      0.000
ROOT
HETATM    1  C1  LIG     1      10.000  20.000  30.000  1.00  0.00    +0.000 C
HETATM    2  O2  LIG     1      11.400  20.000  30.000  1.00  0.00    -0.300 OA
ENDROOT
TORSDOF 0
BEGIN_RES THR A 315
ROOT
ATOM      1  CA  THR A 315      15.000  25.000  35.000  1.00  0.00    +0.000 C
ENDROOT
END_RES THR A 315
ENDMDL
";
    let parsed_flex = parse_vina_output_pdbqt(sample_flex_out, 2, None, [10.0, 20.0, 30.0])
        .expect("parse flex output capturing BEGIN_RES atoms");
    assert_eq!(parsed_flex.len(), 1);
    assert_eq!(parsed_flex[0].coords_centered.len(), 6);
    assert_eq!(parsed_flex[0].flex_receptor_coords.len(), 1);
    assert_eq!(parsed_flex[0].flex_receptor_coords[0].atom_name, "CA");
    assert_eq!(parsed_flex[0].flex_receptor_coords[0].res_seq, 315);
    assert!((parsed_flex[0].flex_receptor_coords[0].xyz_centered[0] - 5.0).abs() < 1e-4);

    // If local AutoDock Vina v1.2.7 is installed, run a REAL live --flex docking on 2HYY!
    if let Some(vina_bin) = find_local_vina() {
        let gb = core.auto_grid_box("2HYY", 4.0).expect("autobox");
        let mut spec = DockingJobSpec {
            complex_id: "2HYY".to_string(),
            grid_box: gb,
            pipeline: ApexPipeline::AutoDockVina,
            exhaustiveness: 2,
            num_modes: 3,
            seed: 42,
            prep,
            ..Default::default()
        };
        spec.execution.vina_bin_path = Some(vina_bin);
        let res = core.run_docking_job(spec).expect("live Vina --flex docking on 2HYY");
        assert!(!res.poses.is_empty(), "live Vina --flex must produce poses");
        assert!(
            !res.poses[0].flex_receptor_coords.is_empty(),
            "live Vina --flex must preserve per-pose moved flexible side-chain coordinates"
        );
        assert!(
            res.poses[0].affinity_kcal < -6.0,
            "expected strong affinity with flexible Thr315, got {}",
            res.poses[0].affinity_kcal
        );
    }
    let _ = std::fs::remove_dir_all(&tmp_dir);
}

#[test]
fn stage10_gate_g3_diverse_conformer_ensembles_rings_macrocycles_and_microstates() {
    // Ring, bridged, chiral & macrocycle cohort (verifying >= 90% valid recovery & 0 stereo inversions)
    let cases = [
        ("Cyclohexane", "C1CCCCC1", 6usize),
        ("Decalin", "C1CCC2CCCCC2C1", 6usize),
        ("Cyclooctane_8ring", "C1CCCCCCC1", 8usize),
        ("Cyclodecane_10ring", "C1CCCCCCCCC1", 10usize),
        ("Cyclododecane_12ring", "C1CCCCCCCCCCC1", 12usize),
        ("Macrolactone_14ring", "O=C1CCCCCCCCCCCCO1", 14usize),
        ("Norbornane_bridged", "C1CC2CCC1C2", 5usize),
        ("S_Ibuprofen_chiral", "CC(C)Cc1ccc(cc1)[C@@H](C)C(=O)O", 6usize),
        ("R_Ibuprofen_chiral", "CC(C)Cc1ccc(cc1)[C@H](C)C(=O)O", 6usize),
        ("Aspirin_flex", "CC(=O)Oc1ccccc1C(=O)O", 6usize),
    ];

    let mut valid_count = 0usize;
    let mut total_stereo_inversions = 0usize;

    for (name, smi, expected_min_ring) in cases {
        let req = GenerateConformerRequest {
            smiles: smi.to_string(),
            name: Some(name.to_string()),
            seed: 42,
            num_conformers: 8,
            add_explicit_hydrogens: true,
            add_to_library: false,
        };
        let ens = generate_conformer_ensemble(&req, 0.25, 6).expect("generate ensemble");
        assert!(
            ens.max_ring_size_perceived >= expected_min_ring,
            "{name}: expected ring size >= {expected_min_ring}, got {}",
            ens.max_ring_size_perceived
        );
        assert!(ens.conformers_retained >= 1 && ens.conformers_retained <= 6);
        assert!(!ens.multi_sdf.is_empty());
        let all_ok = ens
            .members
            .iter()
            .all(|m| m.pose_trust_status != "invalid" && m.chirality_inverted_count == 0);
        for m in &ens.members {
            total_stereo_inversions += m.chirality_inverted_count;
        }
        if all_ok {
            valid_count += 1;
        }
    }

    assert_eq!(total_stereo_inversions, 0, "zero stereochemical inversions allowed");
    assert!(
        valid_count * 10 >= cases.len() * 9,
        "Stage 10 Gate G3 requires >= 90% ring/macrocycle recovery, got {valid_count}/{}",
        cases.len()
    );

    // Bounded tautomer / microstate enumeration verification
    let pyr = enumerate_ligand_microstates("O=c1cccc[nH]1", 3);
    assert_eq!(pyr.len(), 2);
    assert!(pyr.iter().any(|m| m.smiles == "Oc1ccccn1"));

    let dik = enumerate_ligand_microstates("CC(=O)CC(=O)C", 3);
    assert_eq!(dik.len(), 2);
    assert!(dik.iter().any(|m| m.smiles == "CC(O)=CC(=O)C"));

    let imi = enumerate_ligand_microstates("c1cnc[nH]1", 4);
    assert_eq!(imi.len(), 3);
    assert!(imi.iter().any(|m| m.net_formal_charge == 1));
}

#[test]
fn stage10_boltzmann_ensemble_docking_and_transparent_pose_reranker() {
    // 1. Exact Boltzmann free-energy aggregation check
    let (dg, weights) = compute_boltzmann_ensemble_energy(&[-10.0, -8.0], 298.15);
    assert!(dg < -9.4 && dg > -10.0, "Boltzmann average of -10 & -8 should sit near -9.6 kcal/mol, got {dg:.3}");
    assert!((weights.iter().sum::<f64>() - 1.0).abs() < 1e-9);
    assert!(weights[0] > 0.95);

    // 2. Live Boltzmann Receptor Ensemble Docking across 3HTB & 2HYY (when Vina is available)
    let core = StudioCore::new(fixtures_dir());
    let conf = core
        .generate_3d_conformer(&GenerateConformerRequest {
            smiles: "CC(=O)Oc1ccccc1C(=O)O".to_string(),
            name: Some("Aspirin_Ens".to_string()),
            seed: 42,
            num_conformers: 3,
            add_explicit_hydrogens: true,
            add_to_library: true,
        })
        .expect("gen aspirin");
    let lid = conf.added_ligand_id.expect("added_ligand_id");

    if let Some(vina_bin) = find_local_vina() {
        let mut base_spec = DockingJobSpec {
            complex_id: "3HTB".to_string(),
            ligand_id: Some(lid),
            pipeline: ApexPipeline::AutoDockVina,
            exhaustiveness: 2,
            num_modes: 3,
            seed: 42,
            ..Default::default()
        };
        base_spec.execution.vina_bin_path = Some(vina_bin);
        let ens_rep = run_receptor_ensemble_docking(
            &core,
            &["3HTB".to_string(), "2HYY".to_string()],
            &base_spec,
            298.15,
        )
        .expect("ensemble docking");
        assert_eq!(ens_rep.member_count, 2);
        assert!(ens_rep.boltzmann_weighted_kcal <= ens_rep.mean_affinity_kcal + 1e-3);
        let sum_w: f64 = ens_rep.members.iter().map(|m| m.boltzmann_weight).sum();
        assert!((sum_w - 1.0).abs() < 0.01);
    }

    // 3. Transparent pose_rank.rs check: Pose Trust invalid pose is demoted below clean native pose
    let pdb_text = std::fs::read_to_string(fixtures_dir().join("2HYY.pdb")).expect("read 2HYY.pdb");
    let complex = parse_pdb_text("2HYY", &pdb_text, "test".to_string()).expect("parse 2HYY");
    let gb = core.auto_grid_box("2HYY", 4.0).expect("autobox");
    let inputs = prepare_docking_inputs(&complex, &pdb_text, &gb, &PrepConfig::default())
        .expect("prep 2HYY");
    let native_coords: Vec<f32> = complex
        .ligand_atoms
        .iter()
        .flat_map(|a| [a.x, a.y, a.z])
        .collect();
    let shifted_coords: Vec<f32> = complex
        .ligand_atoms
        .iter()
        .flat_map(|a| [a.x + 8.0, a.y + 8.0, a.z + 8.0])
        .collect();

    let invalid_trust = kite_proto::PoseTrustReport {
        status: "invalid".to_string(),
        severe_clash_count: 2,
        ..Default::default()
    };

    let valid_trust = kite_proto::PoseTrustReport {
        status: "valid".to_string(),
        passed_checks: 7,
        total_checks: 7,
        ..Default::default()
    };

    let poses = vec![
        kite_proto::DockingPoseRow {
            pose_id: 1,
            affinity_kcal: -10.2,
            pose_trust: Some(invalid_trust),
            ..Default::default()
        },
        kite_proto::DockingPoseRow {
            pose_id: 2,
            affinity_kcal: -9.8,
            pose_trust: Some(valid_trust),
            ..Default::default()
        },
    ];
    let ranked = rerank_docking_poses(
        &complex,
        &inputs.receptor_atoms,
        &poses,
        &[shifted_coords, native_coords],
    );
    assert_eq!(ranked[0].pose_id, 2, "clean native pose must outrank severely clashing pose");
    assert!(ranked[0].directional_interaction_bonus < 0.0);
    assert!(ranked[1].pose_trust_penalty >= 4.0);
}
