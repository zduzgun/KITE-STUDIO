// SPDX-License-Identifier: Apache-2.0
//! Stage 11 Scientific Validation Suite (`v0.8.0` — Screening Scale, Structural Waters,
//! Pharmacophore/Core Constraints, `kite-recipe-v1`, `kite-script-v2` & Append-Only Crash Recovery).
//!
//! Validates all Stage 11 Release Gates:
//! - Gate G1: Streaming 100,000-record SDF library index with O(1) memory overhead & exact random access.
//! - Gate G2: 100/100 forced-interruption crash/torn-tail append-only checkpoint recoveries with
//!   zero lost committed records, zero duplicates, and strict protocol mismatch refusal.
//! - Gate G3: 50/50 canonical `kite-recipe-v1` byte-identical deterministic replays + `kite-script-v2`
//!   variable interpolation & bounded loop compilation.
//! - Gate G4: Structural-water sensitivity analysis (with non-ΔG disclaimer) & 3D pharmacophore /
//!   conserved-core RMSD constraint evaluation.

use std::fs::{self, OpenOptions};
use std::io::{BufWriter, Write};
use std::path::PathBuf;

use kite_proto::{PrepConfig, ProtonationMode};
use kite_studio_core::apex::checkpoint::{
    AppendOnlyCheckpointLog, CheckpointLogEntry, CHECKPOINT_JSONL_FILENAME,
};
use kite_studio_core::apex::pharmacophore_constraints::{
    evaluate_pose_constraints, ConstraintFeatureKind, CoreRestraintSpec, DockingConstraintSpec,
    PharmacophoreFeatureSphere,
};
use kite_studio_core::apex::prep::PreppedAtom;
use kite_studio_core::apex::water_sensitivity::WATER_SENSITIVITY_DISCLAIMER;
use kite_studio_core::recipe_runner::execute_kite_recipe_v1;
use kite_studio_core::script::{compile_script_to_recipe, expand_kite_script_v2};
use kite_studio_core::stream_sdf::{index_sdf_file_streaming, read_sdf_record_at};
use kite_studio_core::StudioCore;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures")
}

#[test]
fn stage11_gate_g1_streaming_100k_sdf_index_and_random_access() {
    let dir = std::env::temp_dir().join(format!("kite_stage11_sdf100k_{}", std::process::id()));
    fs::create_dir_all(&dir).expect("mkdir");
    let sdf_path = dir.join("screen_100k.sdf");

    // Stream-write 100,000 valid minimal SDF records (methane) (~24 MB on disk)
    {
        let file = fs::File::create(&sdf_path).expect("create 100k sdf");
        let mut writer = BufWriter::with_capacity(256 * 1024, file);
        for i in 1..=100_000usize {
            writeln!(writer, "LIG_{i:06}").expect("write");
            writer
                .write_all(
                    b"  KITE\n\n  1  0  0  0  0  0  0  0  0  0999 V2000\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\nM  END\n$$$$\n",
                )
                .expect("write body");
        }
        writer.flush().expect("flush");
    }

    let idx = index_sdf_file_streaming(&sdf_path).expect("stream index 100k SDF");
    assert_eq!(idx.record_count, 100_000);
    assert_eq!(idx.file_sha256.len(), 64);
    assert_eq!(idx.spans[0].title, "LIG_000001");
    assert_eq!(idx.spans[49_999].title, "LIG_050000");
    assert_eq!(idx.spans[99_999].title, "LIG_100000");

    // Verify random-access record retrieval at start, middle, and end without loading full file
    let rec_mid = read_sdf_record_at(&sdf_path, &idx.spans[49_999]).expect("read mid");
    assert!(rec_mid.starts_with("LIG_050000"));
    assert!(rec_mid.trim_end().ends_with("$$$$"));

    let rec_last = read_sdf_record_at(&sdf_path, &idx.spans[99_999]).expect("read last");
    assert!(rec_last.starts_with("LIG_100000"));

    // Blank-title SDF regression test (standard RDKit / OpenBabel untitled molblocks must NEVER shift header lines!)
    let blank_sdf_path = dir.join("blank_titles.sdf");
    let blank_body = concat!(
        "\n",
        "  RDKit          3D\n",
        "\n",
        "  1  0  0  0  0  0  0  0  0  0999 V2000\n",
        "    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\n",
        "M  END\n",
        "$$$$\n",
        "\n",
        "  OpenBabel      3D\n",
        "\n",
        "  1  0  0  0  0  0  0  0  0  0999 V2000\n",
        "    1.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0\n",
        "M  END\n",
        "$$$$\n"
    );
    fs::write(&blank_sdf_path, blank_body).expect("write blank title sdf");
    let blank_idx = index_sdf_file_streaming(&blank_sdf_path).expect("index blank title sdf");
    assert_eq!(blank_idx.record_count, 2);
    assert_eq!(blank_idx.spans[0].title, "compound_1");
    assert_eq!(blank_idx.spans[1].title, "compound_2");
    for sp in &blank_idx.spans {
        let rec = read_sdf_record_at(&blank_sdf_path, sp).expect("read blank title record");
        let counts = rec.lines().nth(3).unwrap_or("");
        assert!(
            counts.contains("V2000"),
            "V2000 counts line must remain at line index 3 (unshifted), got: {rec:?}"
        );
    }

    let _ = fs::remove_dir_all(&dir);
}

#[test]
fn stage11_gate_g2_100_of_100_forced_interruption_checkpoint_recoveries() {
    let base_dir = std::env::temp_dir().join(format!("kite_stage11_cp100_{}", std::process::id()));
    let _ = fs::remove_dir_all(&base_dir);
    fs::create_dir_all(&base_dir).expect("mkdir");

    let fp = "a".repeat(64);
    let rec_sha = "b".repeat(64);
    let bin_sha = "c".repeat(64);

    // Run 100 simulated hard-interruption / torn-tail crash-recovery cycles
    for trial in 0..100usize {
        let dir = base_dir.join(format!("trial_{trial:03}"));
        let (mut log, rec0) =
            AppendOnlyCheckpointLog::open_or_create(&dir, &fp, &rec_sha, &bin_sha, 10)
                .expect("create log");
        assert!(rec0.completed.is_empty());

        let split = (trial % 7) + 2; // interrupt after 2..8 committed records
        for k in 0..split {
            let key = format!("LIG_{k:03}");
            let inserted = log
                .append_item(CheckpointLogEntry::Item {
                    item_key: key.clone(),
                    fnv1a_hex: format!("{k:08x}"),
                    status: "completed".to_string(),
                    top1_kcal: Some(format!("{:.2}", -7.0 - 0.1 * k as f64)),
                    pose_trust_status: Some("valid".to_string()),
                    payload_json: format!(r#"{{"ligand_id":"{key}"}}"#),
                    stage_a_artifacts: None,
                })
                .expect("append committed");
            assert!(inserted);
        }
        // Duplicate append before crash must be ignored
        let dup = log
            .append_item(CheckpointLogEntry::Item {
                item_key: "LIG_000".to_string(),
                fnv1a_hex: "00000000".to_string(),
                status: "completed".to_string(),
                top1_kcal: Some("-7.00".to_string()),
                pose_trust_status: Some("valid".to_string()),
                payload_json: "{}".to_string(),
                stage_a_artifacts: None,
            })
            .expect("dup check");
        assert!(!dup);
        drop(log);

        // Simulate SIGKILL leaving a torn partial JSON line with no trailing newline
        let log_path = dir.join(CHECKPOINT_JSONL_FILENAME);
        {
            let mut f = OpenOptions::new().append(true).open(&log_path).expect("open torn");
            f.write_all(b"{\"record_type\":\"item\",\"item_key\":\"LIG_TORN\",\"status\":\"comp")
                .expect("write torn tail");
            f.sync_data().expect("sync torn");
        }

        // Incompatible protocol, receptor, OR engine binary digest MUST be refused!
        let bad_fp = "f".repeat(64);
        assert!(
            AppendOnlyCheckpointLog::open_or_create(&dir, &bad_fp, &rec_sha, &bin_sha, 10).is_err(),
            "resume with mismatched protocol fingerprint must fail"
        );
        let bad_rec = "d".repeat(64);
        assert!(
            AppendOnlyCheckpointLog::open_or_create(&dir, &fp, &bad_rec, &bin_sha, 10).is_err(),
            "resume with mismatched receptor_sha256 must fail"
        );
        let bad_bin = "e".repeat(64);
        assert!(
            AppendOnlyCheckpointLog::open_or_create(&dir, &fp, &rec_sha, &bad_bin, 10).is_err(),
            "resume with mismatched engine_binary_sha256 must fail"
        );

        // Recover with matching protocol fingerprint: torn tail cleanly truncated, 0 lost items
        let (mut resumed, recovered) =
            AppendOnlyCheckpointLog::open_or_create(&dir, &fp, &rec_sha, &bin_sha, 10)
                .expect("recover after torn tail");
        assert!(recovered.truncated_torn_tail);
        assert_eq!(recovered.completed.len(), split);

        // Finish remaining ligands without re-running already completed keys
        for k in 0..10usize {
            let key = format!("LIG_{k:03}");
            if resumed.is_completed(&key) {
                continue;
            }
            let added = resumed
                .append_item(CheckpointLogEntry::Item {
                    item_key: key.clone(),
                    fnv1a_hex: format!("{k:08x}"),
                    status: "completed".to_string(),
                    top1_kcal: Some(format!("{:.2}", -7.0 - 0.1 * k as f64)),
                    pose_trust_status: Some("valid".to_string()),
                    payload_json: format!(r#"{{"ligand_id":"{key}"}}"#),
                    stage_a_artifacts: None,
                })
                .expect("append remaining");
            assert!(added);
        }
        drop(resumed);

        // Final verification pass: exact 10/10 unique records, clean tail
        let (_final_log, final_rec) =
            AppendOnlyCheckpointLog::open_or_create(&dir, &fp, &rec_sha, &bin_sha, 10)
                .expect("final reopen");
        assert!(!final_rec.truncated_torn_tail);
        assert_eq!(final_rec.completed.len(), 10);
    }

    let _ = fs::remove_dir_all(&base_dir);

    // Interior corruption test: corrupted record followed by subsequent committed records MUST error (never truncate!)
    let corrupt_dir = std::env::temp_dir().join(format!("kite_stage11_corrupt_{}", std::process::id()));
    let _ = fs::remove_dir_all(&corrupt_dir);
    let (mut log, _) = AppendOnlyCheckpointLog::open_or_create(&corrupt_dir, &fp, &rec_sha, &bin_sha, 3)
        .expect("create corrupt test log");
    log.append_item(CheckpointLogEntry::Item {
        item_key: "LIG_A".to_string(),
        fnv1a_hex: "11111111".to_string(),
        status: "completed".to_string(),
        top1_kcal: Some("-7.5".to_string()),
        pose_trust_status: Some("valid".to_string()),
        payload_json: "{}".to_string(),
        stage_a_artifacts: None,
    })
    .unwrap();
    drop(log);
    let log_path = corrupt_dir.join(CHECKPOINT_JSONL_FILENAME);
    {
        let mut f = OpenOptions::new().append(true).open(&log_path).unwrap();
        f.write_all(b"CORRUPT_INTERIOR_RECORD\n").unwrap();
        f.write_all(
            b"{\"record_type\":\"item\",\"item_key\":\"LIG_B\",\"fnv1a_hex\":\"22222222\",\"status\":\"completed\",\"top1_kcal\":\"-8.0\",\"pose_trust_status\":\"valid\",\"payload_json\":\"{}\"}\n",
        )
        .unwrap();
    }
    assert!(
        AppendOnlyCheckpointLog::open_or_create(&corrupt_dir, &fp, &rec_sha, &bin_sha, 3).is_err(),
        "interior corrupted record followed by later lines must fail closed instead of silently truncating"
    );
    let _ = fs::remove_dir_all(&corrupt_dir);

    // Newline-terminated malformed EOF record MUST fail closed (NOT silently truncated as torn write!)
    let nl_corrupt_dir =
        std::env::temp_dir().join(format!("kite_stage11_nlcorrupt_{}", std::process::id()));
    let _ = fs::remove_dir_all(&nl_corrupt_dir);
    let (log_nl, _) =
        AppendOnlyCheckpointLog::open_or_create(&nl_corrupt_dir, &fp, &rec_sha, &bin_sha, 2)
            .expect("create nl corrupt log");
    drop(log_nl);
    {
        let mut f = OpenOptions::new()
            .append(true)
            .open(nl_corrupt_dir.join(CHECKPOINT_JSONL_FILENAME))
            .unwrap();
        f.write_all(b"CORRUPT_COMMITTED_EOF_LINE\n").unwrap();
    }
    assert!(
        AppendOnlyCheckpointLog::open_or_create(&nl_corrupt_dir, &fp, &rec_sha, &bin_sha, 2)
            .is_err(),
        "newline-terminated malformed EOF line must fail closed instead of being silently truncated"
    );
    let _ = fs::remove_dir_all(&nl_corrupt_dir);

    // Failed -> Completed retry transition MUST append and supersede the prior failure on resume!
    let retry_dir =
        std::env::temp_dir().join(format!("kite_stage11_retry_{}", std::process::id()));
    let _ = fs::remove_dir_all(&retry_dir);
    let (mut log_r, _) =
        AppendOnlyCheckpointLog::open_or_create(&retry_dir, &fp, &rec_sha, &bin_sha, 1)
            .expect("create retry log");
    assert!(log_r
        .append_item(CheckpointLogEntry::Item {
            item_key: "LIG_RETRY".to_string(),
            fnv1a_hex: "12345678".to_string(),
            status: "failed".to_string(),
            top1_kcal: None,
            pose_trust_status: None,
            payload_json: r#"{"ligand_id":"LIG_RETRY","status":"failed"}"#.to_string(),
            stage_a_artifacts: None,
        })
        .unwrap());
    assert!(!log_r.is_completed("LIG_RETRY"));
    drop(log_r);
    let (mut log_r2, rec_r2) =
        AppendOnlyCheckpointLog::open_or_create(&retry_dir, &fp, &rec_sha, &bin_sha, 1)
            .expect("reopen retry log");
    assert!(!log_r2.is_completed("LIG_RETRY"));
    assert!(matches!(
        rec_r2.completed.get("LIG_RETRY"),
        Some(CheckpointLogEntry::Item { status, .. }) if status == "failed"
    ));
    let retried_ok = log_r2
        .append_item(CheckpointLogEntry::Item {
            item_key: "LIG_RETRY".to_string(),
            fnv1a_hex: "12345678".to_string(),
            status: "completed".to_string(),
            top1_kcal: Some("-8.10".to_string()),
            pose_trust_status: Some("valid".to_string()),
            payload_json: r#"{"ligand_id":"LIG_RETRY","status":"completed"}"#.to_string(),
            stage_a_artifacts: None,
        })
        .unwrap();
    assert!(retried_ok, "successful retry after failure must be appended");
    assert!(log_r2.is_completed("LIG_RETRY"));
    drop(log_r2);
    let (log_r3, rec_r3) =
        AppendOnlyCheckpointLog::open_or_create(&retry_dir, &fp, &rec_sha, &bin_sha, 1)
            .expect("final reopen retry log");
    assert!(log_r3.is_completed("LIG_RETRY"));
    assert!(matches!(
        rec_r3.completed.get("LIG_RETRY"),
        Some(CheckpointLogEntry::Item { status, .. }) if status == "completed"
    ));
    let _ = fs::remove_dir_all(&retry_dir);
}

#[test]
fn stage11_gate_g3_50_of_50_canonical_recipe_byte_identical_replays_and_script_v2() {
    let core = StudioCore::new(fixtures_dir());

    // Verify KITE Script v2 variables, bounded loops, and recipe compilation
    let script_v2 = r#"
        set seed = 42
        set targets = 2HYY,3HTB
        for cid in $targets do load $cid
        for cid in $targets do prep $cid
        for cid in $targets do analyze $cid
        smiles CC(=O)Oc1ccccc1C(=O)O aspirin_v2
        select protein and chain A
        export json
    "#;
    let (stmts, vars) = expand_kite_script_v2(script_v2).expect("expand v2");
    assert_eq!(vars.get("seed").map(String::as_str), Some("42"));
    assert_eq!(stmts.len(), 9);

    // Loop bound guard: >100 iterations must be rejected
    let huge_list = (0..105).map(|i| format!("x{i}")).collect::<Vec<_>>().join(",");
    let bad_loop = format!("for item in {huge_list} do load $item");
    assert!(expand_kite_script_v2(&bad_loop).is_err());

    let recipe = compile_script_to_recipe(script_v2, "stage11_canonical_replay", Some("2HYY"))
        .expect("compile to kite-recipe-v1");
    assert_eq!(recipe.steps.len(), 9);

    // 50/50 deterministic byte-identical canonical replays!
    let baseline = execute_kite_recipe_v1(&core, &recipe, None).expect("baseline replay");
    assert!(baseline.all_ok);
    assert_eq!(baseline.steps_succeeded, 9);
    let baseline_json = baseline.canonical_json_string().expect("canon json");

    for run in 1..50usize {
        let rep = execute_kite_recipe_v1(&core, &recipe, None).expect("replay");
        let rep_json = rep.canonical_json_string().expect("canon json");
        assert_eq!(
            rep_json, baseline_json,
            "replay {run}/50 diverged from canonical baseline"
        );
    }

    // Export step must have produced a real SHA-256 artifact digest
    let export_out = baseline.outcomes.last().unwrap();
    assert_eq!(export_out.op, "export");
    assert_eq!(
        export_out.metrics.get("artifact_sha256").map(String::len),
        Some(64)
    );

    // Declared input_digests mismatch MUST fail closed before executing step 0!
    let mut bad_digest_recipe = recipe.clone();
    bad_digest_recipe
        .input_digests
        .insert("2HYY".to_string(), "0".repeat(64));
    assert!(
        execute_kite_recipe_v1(&core, &bad_digest_recipe, None).is_err(),
        "recipe with mismatched input_digests SHA-256 must fail closed"
    );

    // Direct KITE Script v2 execution must also expand `set` variables and bounded `for` loops!
    let direct_rep = core.run_kite_script(&kite_proto::KiteScriptRequest {
        complex_id: Some("2HYY".to_string()),
        script: "set ch = A\nfor r in 315,318 do select chain $ch and resi $r".to_string(),
    });
    assert!(direct_rep.ok, "direct Script v2 execution failed: {:?}", direct_rep.lines);
    assert_eq!(direct_rep.statements_executed, 2);

    // P0-01 regression: two different molecules sharing the same conformer name ("dup") MUST
    // allocate distinct registered_ligand_ids with distinct sdf_sha256 digests!
    let dup_recipe = kite_proto::KiteRecipeV1 {
        name: "dup_name_distinct_molecules".to_string(),
        steps: vec![
            kite_proto::RecipeStep::GenerateConformer {
                smiles: "CCO".to_string(),
                name: Some("dup".to_string()),
                conformers: 1,
                seed: 42,
            },
            kite_proto::RecipeStep::GenerateConformer {
                smiles: "CCCC".to_string(),
                name: Some("dup".to_string()),
                conformers: 1,
                seed: 42,
            },
        ],
        ..Default::default()
    };
    let dup_rep = execute_kite_recipe_v1(&core, &dup_recipe, None).expect("dup conformer recipe");
    assert!(dup_rep.all_ok);
    let id1 = dup_rep.outcomes[0].metrics.get("registered_ligand_id").unwrap();
    let id2 = dup_rep.outcomes[1].metrics.get("registered_ligand_id").unwrap();
    let sha1 = dup_rep.outcomes[0].metrics.get("sdf_sha256").unwrap();
    let sha2 = dup_rep.outcomes[1].metrics.get("sdf_sha256").unwrap();
    assert_ne!(sha1, sha2, "CCO and CCCC must have different SDF digests");
    assert_ne!(
        id1, id2,
        "different molecules sharing name 'dup' must NEVER reuse the same ligand_id"
    );

    // P1-04 regression: Export("interactions_json") without prior AnalyzeInteractions MUST fail!
    let missing_ifp_recipe = kite_proto::KiteRecipeV1 {
        name: "missing_interactions_export".to_string(),
        steps: vec![
            kite_proto::RecipeStep::LoadStructure {
                complex_id: "2HYY".to_string(),
                expected_sha256: None,
            },
            kite_proto::RecipeStep::Export {
                kind: "interactions_json".to_string(),
                output_name: None,
            },
        ],
        ..Default::default()
    };
    let miss_rep = execute_kite_recipe_v1(&core, &missing_ifp_recipe, None).expect("missing export");
    assert!(!miss_rep.all_ok);
    assert!(
        !miss_rep.outcomes[1].ok,
        "Export(interactions_json) must fail closed when AnalyzeInteractions has not run"
    );

    // P1-G regression: duplicate Export target filename in a recipe MUST fail closed (no silent overwrite)!
    let dup_export_recipe = kite_proto::KiteRecipeV1 {
        name: "duplicate_export_target".to_string(),
        steps: vec![
            kite_proto::RecipeStep::LoadStructure {
                complex_id: "2HYY".to_string(),
                expected_sha256: None,
            },
            kite_proto::RecipeStep::AnalyzeInteractions {
                complex_id: "2HYY".to_string(),
                pose_index: None,
            },
            kite_proto::RecipeStep::Export {
                kind: "interactions_json".to_string(),
                output_name: Some("report.json".to_string()),
            },
            kite_proto::RecipeStep::Export {
                kind: "json".to_string(),
                output_name: Some("REPORT.JSON".to_string()),
            },
        ],
        ..Default::default()
    };
    let dup_exp_rep = execute_kite_recipe_v1(&core, &dup_export_recipe, None).expect("dup export");
    assert!(!dup_exp_rep.all_ok);
    assert!(dup_exp_rep.outcomes[2].ok);
    assert!(
        !dup_exp_rep.outcomes[3].ok && dup_exp_rep.outcomes[3].summary.contains("Duplicate export target"),
        "duplicate export target must fail closed, got: {:?}",
        dup_exp_rep.outcomes[3]
    );

    // P1-10 regression: ester CC(=O)OC must NOT be deprotonated to invalid [O-], invalid SMILES
    // AND hypervalent input SMILES ([CH5]) must both be rejected cleanly!
    let ester_states = kite_studio_core::chem_graph::enumerate_ligand_microstates("CC(=O)OC", 4);
    assert_eq!(
        ester_states.len(),
        1,
        "ester CC(=O)OC must NOT trigger carboxylic acid deprotonation: {ester_states:?}"
    );
    assert!(
        kite_studio_core::chem_graph::enumerate_ligand_microstates("NOT_A_VALID(((SMILES", 4)
            .is_empty(),
        "invalid SMILES must be rejected cleanly"
    );
    assert!(
        kite_studio_core::chem_graph::enumerate_ligand_microstates("[CH5]", 4).is_empty(),
        "hypervalent input SMILES [CH5] must be rejected by input valence validation"
    );

    // P0-B regression: v4 checkpoint fingerprint MUST change for every scientific execution change:
    // AutoDock-GPU nrun, AutoGrid4 path/digest, calibration config, affinity config, custom search
    // components, explicit waters, and sub-millimeter GridBox coordinates!
    let mut base_batch = kite_proto::BatchDockingSpec {
        complex_id: "2HYY".to_string(),
        pipeline: kite_proto::ApexPipeline::AutoDockGpu,
        ..Default::default()
    };
    let fp_base = kite_studio_core::apex::checkpoint::single_batch_protocol_fingerprint_with_digests(
        &base_batch,
        "r1",
        "e1",
    );
    // 1) AutoDock-GPU nrun 10 -> 100
    let mut mod_nrun = base_batch.clone();
    mod_nrun.runtime.autodock_nrun = Some(100);
    assert_ne!(
        fp_base,
        kite_studio_core::apex::checkpoint::single_batch_protocol_fingerprint_with_digests(&mod_nrun, "r1", "e1")
    );
    // 2) AutoGrid4 / resolved engine digest change
    assert_ne!(
        fp_base,
        kite_studio_core::apex::checkpoint::single_batch_protocol_fingerprint_with_digests(&base_batch, "r1", "e2_autogrid_changed")
    );
    // 3) Calibration configuration change
    let mut mod_cal = base_batch.clone();
    mod_cal.runtime.use_calibration = true;
    assert_ne!(
        fp_base,
        kite_studio_core::apex::checkpoint::single_batch_protocol_fingerprint_with_digests(&mod_cal, "r1", "e1")
    );
    // 4) Affinity configuration change
    let mut mod_aff = base_batch.clone();
    mod_aff.affinity = Some(kite_proto::AffinityConfig {
        enabled: true,
        ..Default::default()
    });
    assert_ne!(
        fp_base,
        kite_studio_core::apex::checkpoint::single_batch_protocol_fingerprint_with_digests(&mod_aff, "r1", "e1")
    );
    // 5) Custom search engine toggle change
    let mut mod_search = base_batch.clone();
    mod_search.search.kite2_diffusion = !mod_search.search.kite2_diffusion;
    assert_ne!(
        fp_base,
        kite_studio_core::apex::checkpoint::single_batch_protocol_fingerprint_with_digests(&mod_search, "r1", "e1")
    );
    // 6) Sub-millimeter GridBox center shift (exact bit-level encoding)
    base_batch.grid_box.center[0] += 0.0001;
    assert_ne!(
        fp_base,
        kite_studio_core::apex::checkpoint::single_batch_protocol_fingerprint_with_digests(&base_batch, "r1", "e1")
    );
}

#[test]
fn stage11_gate_g4_water_sensitivity_disclaimer_and_pharmacophore_constraints() {
    // 1. Verify honest non-ΔG disclaimer string
    assert!(WATER_SENSITIVITY_DISCLAIMER.contains("NOT a hydration free-energy"));

    // 2. Verify receptor prep bridging-water accounting on 2HYY + fail-closed pre-staged receptor PDBQT check
    let core = StudioCore::new(fixtures_dir());
    let prep_bridging = PrepConfig {
        water_retention: kite_proto::WaterRetention::RetainBridging,
        ..Default::default()
    };
    let rep = core
        .inspect_receptor_prep_with_config("2HYY", &prep_bridging)
        .expect("2HYY bridging water inspect");
    assert!(rep.water_count > 0);
    assert!(rep.retained_waters <= rep.water_count);

    let mut prestaged_spec = kite_proto::DockingJobSpec {
        complex_id: "2HYY".to_string(),
        ..Default::default()
    };
    prestaged_spec.prepared_inputs.vina_receptor_pdbqt = Some(kite_proto::InlineFilePayload {
        filename: "prestaged_receptor.pdbqt".to_string(),
        content: "ATOM      1  N   ALA A   1       0.000   0.000   0.000  1.00  0.00     0.000 N\n"
            .to_string(),
    });
    let prestaged_err = kite_studio_core::apex::water_sensitivity::run_water_sensitivity_analysis(
        &core,
        &prestaged_spec,
        &[],
    )
    .expect_err("pre-staged vina_receptor_pdbqt must be rejected by water sensitivity analysis");
    assert!(
        prestaged_err.to_string().contains("vina_receptor_pdbqt"),
        "unexpected water sensitivity error: {prestaged_err}"
    );
    let mut prestaged_ga_spec = kite_proto::DockingJobSpec {
        complex_id: "2HYY".to_string(),
        ..Default::default()
    };
    prestaged_ga_spec.prepared_inputs.ga_receptor_pdbqt = Some(kite_proto::InlineFilePayload {
        filename: "prestaged_ga_receptor.pdbqt".to_string(),
        content: "ATOM      1  N   ALA A   1       0.000   0.000   0.000  1.00  0.00     0.000 N\n"
            .to_string(),
    });
    let prestaged_ga_err =
        kite_studio_core::apex::water_sensitivity::run_water_sensitivity_analysis(
            &core,
            &prestaged_ga_spec,
            &[],
        )
        .expect_err("pre-staged ga_receptor_pdbqt must be rejected by water sensitivity analysis");
    assert!(
        prestaged_ga_err.to_string().contains("ga_receptor_pdbqt"),
        "unexpected ga water sensitivity error: {prestaged_ga_err}"
    );

    // 3. Verify 3D pharmacophore sphere + excluded volume + conserved-core RMSD constraint evaluation
    let mk_lig = |elem: &str, xyz: [f64; 3], donor: bool, acc: bool, arom: bool| PreppedAtom {
        x: xyz[0],
        y: xyz[1],
        z: xyz[2],
        elem: elem.to_string(),
        charge: 0.0,
        formal_charge: 0,
        ad4_type: elem.to_string(),
        polar_h_count: usize::from(donor),
        polar_h_charge: 0.0,
        is_aromatic: arom,
        is_carbonyl_c: false,
        protonation_mode: ProtonationMode::PhysiologicalPh74,
        vdw_radius: 1.7,
        is_donor: donor,
        is_acceptor: acc,
        is_hydrophobic: elem == "C",
        is_metal: false,
        is_hetatm: true,
        metal_coordinating: false,
        residue_key: ("L".to_string(), 1, ' '),
        atom_name: elem.to_string(),
        res_name: "LIG".to_string(),
    };
    let lig = vec![
        mk_lig("N", [0.0, 0.0, 0.0], true, false, false),
        mk_lig("O", [3.0, 0.0, 0.0], false, true, false),
        mk_lig("C", [1.5, 2.0, 0.0], false, false, true),
    ];
    let spec = DockingConstraintSpec {
        spheres: vec![
            PharmacophoreFeatureSphere {
                label: "hinge_donor".to_string(),
                kind: ConstraintFeatureKind::Donor,
                center: [10.0, 0.0, 0.0],
                radius_angstrom: 1.5,
                required: true,
                penalty_kcal: 3.0,
            },
            PharmacophoreFeatureSphere {
                label: "hinge_acceptor".to_string(),
                kind: ConstraintFeatureKind::Acceptor,
                center: [13.0, 0.0, 0.0],
                radius_angstrom: 1.5,
                required: true,
                penalty_kcal: 3.0,
            },
            PharmacophoreFeatureSphere {
                label: "steric_wall".to_string(),
                kind: ConstraintFeatureKind::ExcludedVolume,
                center: [20.0, 0.0, 0.0],
                radius_angstrom: 2.0,
                required: true,
                penalty_kcal: 5.0,
            },
        ],
        core_restraint: Some(CoreRestraintSpec {
            ligand_atom_indices: vec![0, 1],
            target_world_coords: vec![[10.0, 0.0, 0.0], [13.0, 0.0, 0.0]],
            max_rmsd_angstrom: 1.0,
            penalty_per_angstrom_kcal: 2.0,
        }),
    };

    // Matching pose (centroid = [10, 0, 0]) -> 100% satisfied, 0 penalty
    let good_coords = [0.0f32, 0.0, 0.0, 3.0, 0.0, 0.0, 1.5, 2.0, 0.0];
    let eval_good =
        evaluate_pose_constraints(&lig, &good_coords, [10.0, 0.0, 0.0], &spec).expect("valid eval");
    assert!(eval_good.all_required_satisfied);
    assert_eq!(eval_good.spheres_matched, 3);
    assert_eq!(eval_good.excluded_volume_violations, 0);
    assert!((eval_good.total_penalty_kcal).abs() < 1e-9);
    assert!(eval_good.core_rmsd_angstrom.unwrap() < 1e-6);

    // Shifted pose violating excluded volume + pharmacophores + core RMSD -> rejected & penalized
    let bad_coords = [10.0f32, 0.0, 0.0, 13.0, 0.0, 0.0, 11.5, 2.0, 0.0];
    let eval_bad =
        evaluate_pose_constraints(&lig, &bad_coords, [10.0, 0.0, 0.0], &spec).expect("bad eval");
    assert!(!eval_bad.all_required_satisfied);
    assert!(eval_bad.excluded_volume_violations >= 1);
    assert!(eval_bad.total_penalty_kcal > 10.0);
    assert!(eval_bad.core_rmsd_angstrom.unwrap() > 9.0);

    // Truncated coords and out-of-bounds core index MUST be rejected cleanly!
    assert!(evaluate_pose_constraints(&lig, &[0.0f32, 0.0, 0.0], [10.0, 0.0, 0.0], &spec).is_err());
    let mut bad_idx_spec = spec.clone();
    bad_idx_spec.core_restraint.as_mut().unwrap().ligand_atom_indices = vec![0, 99];
    assert!(evaluate_pose_constraints(&lig, &good_coords, [10.0, 0.0, 0.0], &bad_idx_spec).is_err());
}
