// SPDX-License-Identifier: Apache-2.0
//! Comprehensive validation tests for the pure-Rust `KITE Script` selection language and
//! command console (`kite-script-v1`, `v0.5.0`).

use std::path::PathBuf;

use kite_proto::KiteScriptRequest;
use kite_studio_core::StudioCore;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

#[test]
fn kite_script_boolean_selection_spatial_within_byres_and_named_sets() {
    let core = StudioCore::new(fixtures_dir());
    let rep = core.run_kite_script(&KiteScriptRequest {
        complex_id: Some("2HYY".to_string()),
        script: r#"
            # Define pocket residues within 4.5 A of Imatinib (STI)
            define pocket = byres (around 4.5 of ligand)
            select pocket and protein and chain A
            count ligand
            distance chain A and resn MET and resi 318 and name N, ligand and elem N
            color esp surface
            show sticks pocket
            zoom ligand
            label chain A and resi 318+286+381
            box auto 4.0
            triage DEMO_STI_01 keep Hinge MET318 intact
        "#
        .to_string(),
    });

    assert!(rep.ok, "script failed: {:?}", rep.lines);
    assert_eq!(rep.protocol_version, "kite-script-v1");
    assert_eq!(rep.complex_id.as_deref(), Some("2HYY"));
    assert_eq!(rep.statements_executed, 10);
    assert!(rep.selected_atom_count > 100);
    assert!(
        rep.selected_residue_keys.iter().any(|k| k.contains("MET318")),
        "2HYY pocket selection must include hinge MET318: {:?}",
        rep.selected_residue_keys
    );
    // Verify exact MET318:N — Imatinib:N hinge H-bond distance (~2.94 A)
    let dist_action = rep
        .actions
        .iter()
        .find(|a| a.kind == "measure_distance")
        .expect("distance action");
    assert!(
        (dist_action.numbers[0] - 2.94).abs() < 0.25,
        "Expected MET318:N..STI:N hinge H-bond ~2.94 Å, got {:.3}",
        dist_action.numbers[0]
    );
    assert!(rep.actions.iter().any(|a| a.kind == "color" && a.value.as_deref() == Some("electrostatic")));
    assert!(rep.actions.iter().any(|a| a.kind == "box_auto"));
    assert!(rep.actions.iter().any(|a| a.kind == "triage" && a.value.as_deref() == Some("keep")));
}

#[test]
fn kite_script_smiles_command_generates_3d_conformer_and_adds_to_library() {
    let core = StudioCore::new(fixtures_dir());
    assert_eq!(core.list_ligands().len(), 0);
    let rep = core.run_kite_script(&KiteScriptRequest {
        complex_id: Some("2HYY".to_string()),
        script: "smiles CC(=O)Oc1ccccc1C(=O)O Aspirin_Script\nhelp select".to_string(),
    });
    assert!(rep.ok, "smiles script failed: {:?}", rep.lines);
    assert_eq!(core.list_ligands().len(), 1);
    assert!(rep.actions.iter().any(|a| a.kind == "add_conformer"));
}

#[test]
fn kite_script_reports_clean_syntax_and_unknown_command_errors() {
    let core = StudioCore::new(fixtures_dir());
    let rep = core.run_kite_script(&KiteScriptRequest {
        complex_id: Some("2HYY".to_string()),
        script: "select (chain A and resi 318\nnonexistent_cmd foo".to_string(),
    });
    assert!(!rep.ok);
    assert_eq!(rep.lines.len(), 2);
    assert!(!rep.lines[0].ok);
    assert!(rep.lines[0].message.contains("closing ')'"));
    assert!(!rep.lines[1].ok);
    assert!(rep.lines[1].message.contains("unknown KITE Script command"));
}
