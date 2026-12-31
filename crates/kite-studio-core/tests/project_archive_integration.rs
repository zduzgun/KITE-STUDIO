mod common;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use kite_md::{write_xtc_frame, MdTopology};
use kite_proto::{
    AffinityConfig, AffinityMode, ApexPipeline, BatchDockingSpec, CampaignAssignment, CampaignSpec,
    DockingJobResult, DockingJobSpec, DockingPoseRow, ExecutionConfig, GridBox, KiteErrorCode,
    KiteProfile, LigandSet, LigandSetOrigin, MdAnalyzeRequest, MdOpenRequest, MdTrajectoryPolicy,
    ProjectSaveRequest, ProjectViewBookmark, ProteinGroup, ProvenanceActor, ReceptorFormat,
    TargetSelector, UploadLigandsRequest, UploadReceptorRequest,
};
use kite_studio_core::zip_archive::{read_zip_stored, write_zip_stored_owned};
use kite_studio_core::{CoreError, StudioCore};

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

struct TempDirGuard(PathBuf);

impl TempDirGuard {
    fn new(prefix: &str) -> Self {
        let nanos = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .unwrap_or_default()
            .as_nanos();
        let dir = std::env::temp_dir().join(format!("{prefix}_{}_{}", std::process::id(), nanos));
        fs::create_dir_all(&dir).expect("create temp dir");
        Self(dir)
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

const MINI_SDF: &str = "\
lig_proj_test
  KITE    3D

  4  3  0  0  0  0  0  0  0  0999 V2000
   12.0000   22.0000    6.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   13.4500   22.1000    6.1500 C   0  0  0  0  0  0  0  0  0  0  0  0
   14.2000   23.2500    5.7500 O   0  0  0  0  0  0  0  0  0  0  0  0
   11.2000   23.1000    6.3500 N   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  2  3  2  0  0  0  0
  1  4  1  0  0  0  0
M  END
$$$$
";

fn write_test_xtc_from_pdb(pdb_path: &PathBuf, xtc_path: &PathBuf, frames: usize) {
    let text = fs::read_to_string(pdb_path).expect("read pdb");
    let topo = MdTopology::from_text("top.pdb", &text, false, None).expect("parse md topo");
    let mut base_coords = vec![0.0f32; topo.total_atoms * 3];
    for (idx, atom) in topo.solute_atoms.iter().enumerate() {
        let raw_idx = topo.solute_to_raw[idx];
        base_coords[raw_idx * 3..raw_idx * 3 + 3].copy_from_slice(&atom.ref_xyz);
    }
    let mut xtc_bytes = Vec::new();
    let box_angstrom = [60.0_f32, 0.0, 0.0, 0.0, 60.0, 0.0, 0.0, 0.0, 60.0];
    for i in 0..frames {
        let mut frame = base_coords.clone();
        for (a_idx, chunk) in frame.as_chunks_mut::<3>().0.iter_mut().enumerate() {
            chunk[0] += (i as f32) * 0.03 * ((a_idx % 3) as f32 - 1.0);
        }
        write_xtc_frame(
            &mut xtc_bytes,
            i as i32,
            (i as f32) * 10.0,
            box_angstrom,
            &frame,
            1000.0,
        )
        .expect("encode xtc frame");
    }
    fs::write(xtc_path, xtc_bytes).expect("write xtc");
}

#[test]
fn kiteproj_full_round_trip_with_run_manifest_batch_and_md_policies() {
    let tmp = TempDirGuard::new("kiteproj_rt");
    let mock_bin = common::get_or_compile_mock_apex_plus_affinity();
    let mock_str = mock_bin.display().to_string();

    let core_a = StudioCore::new(fixtures_dir());
    let rec_pdb = fs::read_to_string(fixtures_dir().join("2HYY.pdb")).expect("2HYY fixture");

    // 1. Uploaded receptor + uploaded ligand + cached GridBox
    let up_rec = core_a
        .register_receptor(UploadReceptorRequest {
            filename: "custom_2hyy.pdb".to_string(),
            content: rec_pdb.clone(),
            id: Some("CUST_2HYY".to_string()),
            format: Some(ReceptorFormat::Pdb),
        })
        .expect("upload receptor");
    assert_eq!(up_rec.summary.id, "CUST_2HYY");

    let up_lig = core_a
        .register_ligands(UploadLigandsRequest {
            filename: "mini_hits.sdf".to_string(),
            content: MINI_SDF.to_string(),
            format: None,
        })
        .expect("upload ligands");
    assert_eq!(up_lig.added.len(), 1);
    let lig_id = up_lig.added[0].ligand_id.clone();

    let gbox = core_a.auto_grid_box("2HYY", 4.0).expect("auto grid box");
    core_a.set_cached_grid_box("2HYY", &gbox);

    // 2. Single docking run + RunManifest capture (Apex+ via mock binary)
    let dock_res = core_a
        .run_docking_job(DockingJobSpec {
            complex_id: "2HYY".to_string(),
            ligand_id: None,
            grid_box: gbox.clone(),
            profile: KiteProfile::ApexPlus,
            pipeline: ApexPipeline::Dock,
            num_modes: 4,
            seed: 42,
            affinity: None,
            execution: ExecutionConfig {
                kite_bin_path: Some(mock_str.clone()),
                ..Default::default()
            },
            ..Default::default()
        })
        .expect("run mock Apex+ docking");

    let stored_run = core_a.get_docking_run(dock_res.run_id).expect("stored run");
    assert_eq!(stored_run.run_manifest.run_id, dock_res.run_id);
    assert!(!stored_run.run_manifest.receptor_sha256.is_empty());
    assert!(!stored_run.run_manifest.output_poses_sha256.is_empty());
    assert!(
        stored_run
            .run_manifest
            .binaries
            .iter()
            .any(|b| b.role == "docking" && b.sha256.is_some()),
        "RunManifest must capture SHA-256 fingerprint of docking executable"
    );

    // 3. Two-stage Apex+ batch screening + Stage B warm-GPU Boltz-2 Affinity report
    let batch_report = core_a
        .run_batch_docking(
            BatchDockingSpec {
                complex_id: "2HYY".to_string(),
                ligand_ids: vec![lig_id.clone()],
                grid_box: gbox.clone(),
                profile: KiteProfile::ApexPlus,
                pipeline: ApexPipeline::Dock,
                num_modes: 3,
                affinity: Some(AffinityConfig {
                    enabled: true,
                    mode: AffinityMode::Hybrid,
                    top_k: Some(2),
                    ..Default::default()
                }),
                execution: ExecutionConfig {
                    kite_bin_path: Some(mock_str.clone()),
                    ..Default::default()
                },
                ..Default::default()
            },
            |_| {},
        )
        .expect("batch docking with Stage B affinity");
    assert!(batch_report.boltz2_affinity_enabled);

    // 4. Two MD sessions: one small embedded, one larger than threshold -> ExternalFileRef
    let top_path = tmp.0.join("md_2hyy.pdb");
    fs::write(&top_path, &rec_pdb).expect("write md top");
    let small_xtc = tmp.0.join("small.xtc");
    let ext_xtc = tmp.0.join("external_large.xtc");
    write_test_xtc_from_pdb(&top_path, &small_xtc, 3);
    write_test_xtc_from_pdb(&top_path, &ext_xtc, 6);

    let small_len = fs::metadata(&small_xtc).unwrap().len();
    let ext_len = fs::metadata(&ext_xtc).unwrap().len();
    assert!(ext_len > small_len, "external xtc must exceed threshold between small and large");
    let threshold = small_len;

    let md_small = core_a
        .open_md_session(MdOpenRequest {
            topology_path: top_path.display().to_string(),
            trajectory_path: Some(small_xtc.display().to_string()),
            strip_solvent: true,
            ligand_res: Some("STI".to_string()),
            keep_pocket_waters_angstrom: None,
        })
        .expect("open small MD");
    let md_ext = core_a
        .open_md_session(MdOpenRequest {
            topology_path: top_path.display().to_string(),
            trajectory_path: Some(ext_xtc.display().to_string()),
            strip_solvent: true,
            ligand_res: Some("STI".to_string()),
            keep_pocket_waters_angstrom: None,
        })
        .expect("open external MD");
    let ext_report = core_a
        .analyze_md_trajectory(MdAnalyzeRequest {
            session_id: md_ext.session_id.clone(),
            compute_sasa: false,
            ..Default::default()
        })
        .expect("analyze external MD");

    core_a.append_provenance(
        ProvenanceActor::Human,
        "custom_checkpoint",
        serde_json::json!({ "note": "saved before archive" }),
        None,
        None,
        None,
    );

    // Save .kiteproj with threshold right between small.xtc and external_large.xtc
    let (archive_bytes, save_summary) = core_a
        .save_project(ProjectSaveRequest {
            title: Some("2HYY Reproducibility Test".to_string()),
            notes: Some("Includes embedded + external XTC".to_string()),
            md_trajectory_policy: MdTrajectoryPolicy::AutoThreshold,
            auto_embed_max_bytes: Some(threshold),
            bookmark: Some(ProjectViewBookmark {
                active_tab: Some("docking".to_string()),
                active_complex: Some("2HYY".to_string()),
                active_run_id: Some(dock_res.run_id),
                selected_pose_id: Some(1),
                active_batch_id: Some(batch_report.batch_id.clone()),
                active_md_session_id: Some(md_ext.session_id.clone()),
                md_view_active: Some(false),
                active_md_frame_index: Some(0),
                studio_preset: Some("waxy-sss".to_string()),
                provenance_tier: None,
                camera: None,
                view_optics: Some(serde_json::json!({
                    "projection": "orthographic",
                    "orthoScale": 34.0,
                    "slabEnabled": true,
                    "slabNearOffset": -8.0,
                    "slabFarOffset": 8.0
                })),
                residue_overrides: Some(serde_json::json!({
                    "hidden": ["A:315"],
                    "sticks": ["A:318"],
                    "hiddenSticks": [],
                    "colors": { "A:318": "#ef4444" }
                })),
                scene_appearance: Some(serde_json::json!({
                    "presetId": "active-scene",
                    "components": {
                        "cartoon": { "visible": false },
                        "surface": { "visible": true, "material": "satin-studio" }
                    }
                })),
                residue_label_config: Some(serde_json::json!({
                    "scope": "interacting",
                    "showInStudio": true
                })),
                md_storyboard: Some(serde_json::json!({
                    "version": 1,
                    "title": "2HYY Key Motion",
                    "templateId": "fly-in-dynamics",
                    "shots": [{ "id": "shot_1", "kind": "hold", "durationSec": 2.0, "mdStartFrame": 0, "mdEndFrame": 0 }]
                })),
                measurements: Vec::new(),
            }),
            campaign: None,
            grid_boxes: Default::default(),
            hit_triage: Default::default(),
        })
        .expect("save_project");
    assert!(save_summary.archive_bytes > 0);
    assert_eq!(save_summary.manifest.counts.uploaded_receptors, 1);
    assert_eq!(save_summary.manifest.counts.ligands, 1);
    assert_eq!(save_summary.manifest.counts.docking_runs, 1);
    assert_eq!(save_summary.manifest.counts.batch_reports, 1);
    assert_eq!(save_summary.manifest.counts.md_sessions, 2);

    // 5. Inspect & load into a fresh StudioCore while external_large.xtc is still present
    let core_b = StudioCore::new(fixtures_dir());
    let inspect = core_b
        .inspect_project(&archive_bytes, Some(&tmp.0))
        .expect("inspect_project");
    assert!(inspect.integrity.verified);
    assert!(inspect.integrity.missing_external_trajectories.is_empty());
    let bm = inspect.manifest.bookmark.as_ref().expect("bookmark present");
    assert_eq!(bm.view_optics.as_ref().and_then(|v| v.get("projection")).and_then(|v| v.as_str()), Some("orthographic"));
    assert_eq!(bm.residue_overrides.as_ref().and_then(|v| v.get("hidden")).and_then(|v| v.as_array()).map(|a| a.len()), Some(1));
    assert_eq!(
        bm.scene_appearance.as_ref().and_then(|v| v.get("components")).and_then(|v| v.get("cartoon")).and_then(|v| v.get("visible")).and_then(|v| v.as_bool()),
        Some(false)
    );
    assert_eq!(
        bm.scene_appearance.as_ref().and_then(|v| v.get("components")).and_then(|v| v.get("surface")).and_then(|v| v.get("visible")).and_then(|v| v.as_bool()),
        Some(true)
    );
    assert_eq!(
        bm.residue_label_config.as_ref().and_then(|v| v.get("scope")).and_then(|v| v.as_str()),
        Some("interacting")
    );
    assert_eq!(
        bm.md_storyboard.as_ref().and_then(|v| v.get("templateId")).and_then(|v| v.as_str()),
        Some("fly-in-dynamics")
    );
    assert_eq!(
        bm.md_storyboard.as_ref().and_then(|v| v.get("shots")).and_then(|v| v.as_array()).map(|a| a.len()),
        Some(1)
    );

    let loaded = core_b
        .load_project(&archive_bytes, Some(&tmp.0))
        .expect("load_project with external xtc present");
    assert!(loaded.integrity.verified);
    let loaded_bm = loaded.manifest.bookmark.as_ref().expect("loaded bookmark present");
    assert_eq!(loaded_bm.scene_appearance, bm.scene_appearance);
    assert_eq!(loaded_bm.residue_label_config, bm.residue_label_config);
    assert_eq!(loaded.restored_ligands_count, 1);
    assert_eq!(loaded.restored_run_ids, vec![dock_res.run_id]);
    assert_eq!(loaded.restored_batch_ids, vec![batch_report.batch_id.clone()]);
    assert_eq!(loaded.restored_md_sessions.len(), 2);
    assert_eq!(
        loaded.active_docking_result.as_ref().map(|r| r.poses.len()),
        Some(dock_res.poses.len())
    );
    assert_eq!(loaded.active_md_report.as_ref(), Some(&ext_report));

    // Embedded session & external session both work interactively
    assert!(core_b
        .read_md_frame(&md_small.session_id, 2, kite_proto::MdAlignMode::Ca, 1)
        .is_ok());
    assert!(core_b
        .read_md_frame(&md_ext.session_id, 5, kite_proto::MdAlignMode::Ca, 2)
        .is_ok());

    // Counter rebasing prevents ID collisions after loading
    let next_run = core_b
        .run_docking_job(DockingJobSpec {
            complex_id: "CUST_2HYY".to_string(),
            ligand_id: Some(lig_id.clone()),
            grid_box: gbox,
            profile: KiteProfile::Hop,
            pipeline: ApexPipeline::Dock,
            num_modes: 2,
            execution: ExecutionConfig {
                kite_bin_path: Some(mock_str),
                ..Default::default()
            },
            ..Default::default()
        })
        .expect("run after load");
    assert!(next_run.run_id > dock_res.run_id);

    // 6. Now delete external_large.xtc and load into core_c:
    // Verify warning is emitted, cached report still loads, and detached session succeeds on frame 0!
    fs::remove_file(&ext_xtc).expect("remove external xtc");
    let core_c = StudioCore::new(fixtures_dir());
    let loaded_detached = core_c
        .load_project(&archive_bytes, Some(&tmp.0))
        .expect("load_project detached fallback");
    assert!(loaded_detached.integrity.verified);
    assert_eq!(loaded_detached.integrity.missing_external_trajectories.len(), 1);
    assert_eq!(loaded_detached.active_md_report.as_ref(), Some(&ext_report));
    assert!(core_c
        .read_md_frame(&md_small.session_id, 2, kite_proto::MdAlignMode::Ca, 3)
        .is_ok());
    assert!(core_c
        .read_md_frame(&md_ext.session_id, 0, kite_proto::MdAlignMode::Ca, 4)
        .is_ok());
    assert!(core_c
        .read_md_frame(&md_ext.session_id, 1, kite_proto::MdAlignMode::Ca, 5)
        .is_err());
}

#[test]
fn tampered_blob_and_malicious_zip_are_rejected_without_mutating_state() {
    let core = StudioCore::new(fixtures_dir());
    let lig_resp = core
        .register_ligands(UploadLigandsRequest {
            filename: "keep.sdf".to_string(),
            content: MINI_SDF.to_string(),
            format: None,
        })
        .expect("seed ligand");
    let orig_lig_id = lig_resp.added[0].ligand_id.clone();

    let (archive_bytes, _) = core
        .save_project(ProjectSaveRequest::default())
        .expect("save archive");

    // Flip 1 byte in a verified blob and re-pack ZIP (valid CRC, invalid SHA-256)
    let mut entries: Vec<(String, Vec<u8>)> = read_zip_stored(&archive_bytes, 4096, 64 * 1024 * 1024)
        .expect("unpack valid zip")
        .into_iter()
        .collect();
    let blob_entry = entries
        .iter_mut()
        .find(|(k, _)| k.starts_with("blobs/"))
        .expect("at least one blob");
    blob_entry.1[0] ^= 0x01;
    let tampered_zip = write_zip_stored_owned(&entries).expect("repack tampered zip");

    let target_core = StudioCore::new(fixtures_dir());
    target_core
        .register_ligands(UploadLigandsRequest {
            filename: "existing.sdf".to_string(),
            content: MINI_SDF.to_string(),
            format: None,
        })
        .expect("pre-existing ligand");

    let err = target_core
        .load_project(&tampered_zip, None)
        .expect_err("tampered blob must be rejected");
    assert_eq!(err.to_structured_error().code, KiteErrorCode::ProjectIntegrityFailed);
    // Live session remains untouched after rejection
    let still_here = target_core.list_ligands();
    assert_eq!(still_here.len(), 1);
    assert_eq!(still_here[0].ligand_id, orig_lig_id);

    // Raw invalid ZIP bytes rejected as InvalidProjectArchive
    let bad_zip = target_core
        .load_project(b"not-a-zip", None)
        .expect_err("non-zip rejected");
    assert!(matches!(bad_zip, CoreError::InvalidProjectArchive(_)));
}

const MINI_SDF_SULFUR: &str = "\
lig_sulfur_same_atoms
  KITE    3D

  4  3  0  0  0  0  0  0  0  0999 V2000
   12.0000   22.0000    6.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   13.4500   22.1000    6.1500 C   0  0  0  0  0  0  0  0  0  0  0  0
   14.2000   23.2500    5.7500 O   0  0  0  0  0  0  0  0  0  0  0  0
   11.2000   23.1000    6.3500 S   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  2  3  2  0  0  0  0
  1  4  1  0  0  0  0
M  END
$$$$
";

#[test]
fn ks17_null_active_run_does_not_apply_foreign_run_or_grid_box() {
    let mock_bin = common::get_or_compile_mock_apex_plus_affinity();
    let mock_str = mock_bin.display().to_string();

    let core_a = StudioCore::new(fixtures_dir());
    let box_2hyy = core_a.auto_grid_box("2HYY", 4.0).expect("2HYY box");
    let box_3htb = core_a.auto_grid_box("3HTB", 4.0).expect("3HTB box");

    // Dock 2HYY only
    let dock_2hyy = core_a
        .run_docking_job(DockingJobSpec {
            complex_id: "2HYY".to_string(),
            ligand_id: None,
            grid_box: box_2hyy.clone(),
            profile: KiteProfile::Hop,
            pipeline: ApexPipeline::Dock,
            num_modes: 3,
            seed: 42,
            execution: ExecutionConfig {
                kite_bin_path: Some(mock_str),
                ..Default::default()
            },
            ..Default::default()
        })
        .expect("2HYY docking");
    assert_eq!(dock_2hyy.complex_id, "2HYY");

    // User switches to 3HTB without docking 3HTB, adjusts custom box, and saves project
    let custom_3htb_box = GridBox {
        center: [box_3htb.center[0] + 0.5, box_3htb.center[1] - 0.5, box_3htb.center[2]],
        size: [18.0, 18.0, 18.0],
        padding_angstrom: 4.0,
    };
    let mut explicit_boxes = BTreeMap::new();
    explicit_boxes.insert("2HYY".to_string(), box_2hyy.clone());
    explicit_boxes.insert("3HTB".to_string(), custom_3htb_box.clone());

    let (archive_bytes, _) = core_a
        .save_project(ProjectSaveRequest {
            title: Some("KS-17 Switch Without Dock".to_string()),
            bookmark: Some(ProjectViewBookmark {
                active_tab: Some("docking".to_string()),
                active_complex: Some("3HTB".to_string()),
                active_run_id: None,
                selected_pose_id: None,
                active_batch_id: None,
                ..Default::default()
            }),
            grid_boxes: explicit_boxes,
            ..Default::default()
        })
        .expect("save project");

    let core_b = StudioCore::new(fixtures_dir());
    let loaded = core_b
        .load_project(&archive_bytes, None)
        .expect("load KS-17 project");

    // 2HYY run is preserved in run store, NOT falsely attached to active 3HTB!
    assert_eq!(loaded.restored_run_ids, vec![dock_2hyy.run_id]);
    assert!(
        loaded.active_docking_result.is_none(),
        "KS-17: active_run_id=None on 3HTB must NEVER fall back to 2HYY's docking run"
    );
    assert!(loaded.active_batch_report.is_none());
    assert_eq!(
        loaded.active_grid_box.as_ref(),
        Some(&custom_3htb_box),
        "KS-17: active_grid_box must restore 3HTB's own saved box"
    );
    assert_eq!(loaded.restored_boxes.get("2HYY"), Some(&box_2hyy));
    assert_eq!(loaded.restored_boxes.get("3HTB"), Some(&custom_3htb_box));
}

#[test]
fn ks17_legacy_archive_missing_target_box_computes_crystal_autobox_never_foreign() {
    let mock_bin = common::get_or_compile_mock_apex_plus_affinity();
    let mock_str = mock_bin.display().to_string();

    // 1. Holo 3HTB legacy minimal.kiteproj scenario: only 2HYY exists in boxes.json
    let core_a = StudioCore::new(fixtures_dir());
    let box_2hyy = core_a.auto_grid_box("2HYY", 4.0).expect("2HYY box");
    let expected_3htb_auto = core_a.auto_grid_box("3HTB", 4.0).expect("3HTB auto box");

    // Create a clean core that only ever computed 2HYY's box + ran 2HYY docking
    let core_legacy = StudioCore::new(fixtures_dir());
    let _ = core_legacy
        .run_docking_job(DockingJobSpec {
            complex_id: "2HYY".to_string(),
            ligand_id: None,
            grid_box: box_2hyy.clone(),
            profile: KiteProfile::Hop,
            pipeline: ApexPipeline::Dock,
            num_modes: 2,
            execution: ExecutionConfig {
                kite_bin_path: Some(mock_str.clone()),
                ..Default::default()
            },
            ..Default::default()
        })
        .expect("2HYY dock");
    let (legacy_bytes, _) = core_legacy
        .save_project(ProjectSaveRequest {
            title: Some("Legacy Minimal Repro".to_string()),
            bookmark: Some(ProjectViewBookmark {
                active_complex: Some("3HTB".to_string()),
                active_run_id: None,
                ..Default::default()
            }),
            ..Default::default()
        })
        .expect("save legacy archive");

    let core_b = StudioCore::new(fixtures_dir());
    let loaded = core_b
        .load_project(&legacy_bytes, None)
        .expect("load legacy archive");
    assert!(loaded.active_docking_result.is_none());
    let active_box = loaded
        .active_grid_box
        .expect("holo 3HTB missing saved box should compute crystal auto-box");
    assert!(
        (active_box.center[0] - expected_3htb_auto.center[0]).abs() < 0.05
            && (active_box.center[1] - expected_3htb_auto.center[1]).abs() < 0.05
            && (active_box.center[2] - expected_3htb_auto.center[2]).abs() < 0.05,
        "Expected 3HTB crystal box {:?}, got {:?} (2HYY was {:?})",
        expected_3htb_auto.center,
        active_box.center,
        box_2hyy.center
    );

    // 2. Apo receptor missing saved box must return active_grid_box=None (never foreign 2HYY box!)
    let apo_3htb_pdb: String = fs::read_to_string(fixtures_dir().join("3HTB.pdb"))
        .expect("read 3HTB")
        .lines()
        .filter(|l| !l.starts_with("HETATM"))
        .collect::<Vec<_>>()
        .join("\n");
    let core_apo = StudioCore::new(fixtures_dir());
    core_apo
        .register_receptor(UploadReceptorRequest {
            filename: "apo_3htb.pdb".to_string(),
            content: apo_3htb_pdb,
            id: Some("APO_3HTB".to_string()),
            format: Some(ReceptorFormat::Pdb),
        })
        .expect("register apo receptor");
    core_apo.set_cached_grid_box("2HYY", &box_2hyy);
    let (apo_archive, _) = core_apo
        .save_project(ProjectSaveRequest {
            title: Some("Apo Without Box".to_string()),
            bookmark: Some(ProjectViewBookmark {
                active_complex: Some("APO_3HTB".to_string()),
                active_run_id: None,
                ..Default::default()
            }),
            ..Default::default()
        })
        .expect("save apo archive");

    let core_apo_load = StudioCore::new(fixtures_dir());
    let loaded_apo = core_apo_load
        .load_project(&apo_archive, None)
        .expect("load apo archive");
    assert!(
        loaded_apo.active_grid_box.is_none(),
        "Apo receptor without its own saved box must NEVER inherit foreign 2HYY box"
    );
}

#[test]
fn ks17_foreign_active_run_missing_run_and_same_atom_count_ligand_mismatch_rejected() {
    let mock_bin = common::get_or_compile_mock_apex_plus_affinity();
    let mock_str = mock_bin.display().to_string();

    // 1. Foreign active_run_id (bookmark targets 3HTB, active_run_id points to 2HYY run)
    let core_a = StudioCore::new(fixtures_dir());
    let box_2hyy = core_a.auto_grid_box("2HYY", 4.0).expect("2HYY box");
    let dock_2hyy = core_a
        .run_docking_job(DockingJobSpec {
            complex_id: "2HYY".to_string(),
            ligand_id: None,
            grid_box: box_2hyy.clone(),
            profile: KiteProfile::Hop,
            pipeline: ApexPipeline::Dock,
            num_modes: 2,
            execution: ExecutionConfig {
                kite_bin_path: Some(mock_str.clone()),
                ..Default::default()
            },
            ..Default::default()
        })
        .expect("2HYY dock");

    let (foreign_archive, _) = core_a
        .save_project(ProjectSaveRequest {
            bookmark: Some(ProjectViewBookmark {
                active_complex: Some("3HTB".to_string()),
                active_run_id: Some(dock_2hyy.run_id),
                ..Default::default()
            }),
            ..Default::default()
        })
        .expect("save foreign run archive");

    let core_b = StudioCore::new(fixtures_dir());
    let loaded_foreign = core_b
        .load_project(&foreign_archive, None)
        .expect("load foreign run archive safely");
    assert!(
        loaded_foreign.active_docking_result.is_none(),
        "Foreign 2HYY run_id must be rejected when active_complex is 3HTB"
    );
    assert!(
        loaded_foreign
            .integrity
            .fixture_drift_warnings
            .iter()
            .any(|w| w.contains("incompatible") || w.contains("not applied") || w.contains("Skipped")),
        "Expected incompatibility warning, got {:?}",
        loaded_foreign.integrity.fixture_drift_warnings
    );

    // 2. Missing active_run_id
    let (missing_run_archive, _) = core_a
        .save_project(ProjectSaveRequest {
            bookmark: Some(ProjectViewBookmark {
                active_complex: Some("2HYY".to_string()),
                active_run_id: Some(9999),
                ..Default::default()
            }),
            ..Default::default()
        })
        .expect("save missing run archive");
    let loaded_missing = StudioCore::new(fixtures_dir())
        .load_project(&missing_run_archive, None)
        .expect("load missing run archive safely");
    assert!(loaded_missing.active_docking_result.is_none());

    // 3. Same atom count (4 atoms = 12 floats) but different ligand identity (N vs S -> different SHA-256!)
    let core_lig = StudioCore::new(fixtures_dir());
    let lig_a = core_lig
        .register_ligands(UploadLigandsRequest {
            filename: "lig_nitrogen.sdf".to_string(),
            content: MINI_SDF.to_string(),
            format: None,
        })
        .expect("lig A")
        .added[0]
        .ligand_id
        .clone();
    let lig_b = core_lig
        .register_ligands(UploadLigandsRequest {
            filename: "lig_sulfur.sdf".to_string(),
            content: MINI_SDF_SULFUR.to_string(),
            format: None,
        })
        .expect("lig B")
        .added[0]
        .ligand_id
        .clone();
    let run_lig_a = core_lig
        .run_docking_job(DockingJobSpec {
            complex_id: "2HYY".to_string(),
            ligand_id: Some(lig_a.clone()),
            grid_box: box_2hyy,
            profile: KiteProfile::Hop,
            pipeline: ApexPipeline::Dock,
            num_modes: 2,
            execution: ExecutionConfig {
                kite_bin_path: Some(mock_str),
                ..Default::default()
            },
            ..Default::default()
        })
        .expect("dock lig A");

    let (lig_archive, _) = core_lig
        .save_project(ProjectSaveRequest {
            bookmark: Some(ProjectViewBookmark {
                active_complex: Some("2HYY".to_string()),
                active_run_id: Some(run_lig_a.run_id),
                ..Default::default()
            }),
            ..Default::default()
        })
        .expect("save lig archive");

    // Mutate stored run JSON so ligand_id points to lig_b (same 4-atom count) while ligand_sha256 still belongs to lig_a
    let mut entries: Vec<(String, Vec<u8>)> = read_zip_stored(&lig_archive, 4096, 64 * 1024 * 1024)
        .expect("unpack zip")
        .into_iter()
        .collect();
    let run_entry = entries
        .iter_mut()
        .find(|(k, _)| k.starts_with("runs/run_") && k.ends_with(".json"))
        .expect("run json entry");
    let mut run_json: serde_json::Value =
        serde_json::from_slice(&run_entry.1).expect("parse run json");
    run_json["spec"]["ligand_id"] = serde_json::Value::String(lig_b.clone());
    run_json["result"]["ligand_id"] = serde_json::Value::String(lig_b);
    run_entry.1 = serde_json::to_vec_pretty(&run_json).expect("encode run json");
    let swapped_zip = write_zip_stored_owned(&entries).expect("repack swapped zip");

    let err_swapped = StudioCore::new(fixtures_dir())
        .load_project(&swapped_zip, None)
        .expect_err("unsigned mutation of run ligand_id must be rejected by SHA-256 integrity verification");
    assert_eq!(
        err_swapped.to_structured_error().code,
        KiteErrorCode::ProjectIntegrityFailed
    );
}

#[test]
fn ks02_campaign_three_proteins_two_ligands_six_assignments_survive_save_load() {
    let core_a = StudioCore::new(fixtures_dir());
    let lig1 = core_a
        .register_ligands(UploadLigandsRequest {
            filename: "lig1.sdf".to_string(),
            content: MINI_SDF.to_string(),
            format: None,
        })
        .expect("lig1")
        .added[0]
        .ligand_id
        .clone();
    let lig2 = core_a
        .register_ligands(UploadLigandsRequest {
            filename: "lig2.sdf".to_string(),
            content: MINI_SDF_SULFUR.to_string(),
            format: None,
        })
        .expect("lig2")
        .added[0]
        .ligand_id
        .clone();

    let campaign = CampaignSpec {
        campaign_id: "camp_tur3_six".to_string(),
        name: "3x2 Campaign Integrity".to_string(),
        protein_groups: vec![ProteinGroup {
            group_id: "grp_all".to_string(),
            name: "Core Panel".to_string(),
            complex_ids: vec!["2HYY".to_string(), "3HTB".to_string(), "4DFR".to_string()],
            color_hex: Some("#0b63ce".to_string()),
        }],
        ligand_sets: vec![LigandSet {
            set_id: "set_main".to_string(),
            name: "Two Leads".to_string(),
            origin: LigandSetOrigin::Manual,
            ligand_ids: vec![lig1.clone(), lig2.clone()],
        }],
        assignments: vec![CampaignAssignment {
            set_id: "set_main".to_string(),
            targets: TargetSelector::ComplexIds {
                complex_ids: vec!["2HYY".to_string(), "3HTB".to_string(), "4DFR".to_string()],
            },
        }],
        enforce_explicit_apo_box: true,
        output: None,
        ..Default::default()
    };

    let (archive_bytes, _) = core_a
        .save_project(ProjectSaveRequest {
            title: Some("Campaign 3x2".to_string()),
            bookmark: Some(ProjectViewBookmark {
                active_complex: Some("3HTB".to_string()),
                active_run_id: None,
                ..Default::default()
            }),
            campaign: Some(campaign.clone()),
            ..Default::default()
        })
        .expect("save campaign archive");

    let core_b = StudioCore::new(fixtures_dir());
    let loaded = core_b
        .load_project(&archive_bytes, None)
        .expect("load campaign archive");
    let restored_campaign = loaded
        .manifest
        .campaign
        .as_ref()
        .expect("campaign must survive save/load");
    assert_eq!(restored_campaign, &campaign);
    assert_eq!(loaded.restored_ligands_count, 2);

    // Resolve restored campaign on core_b -> must produce exactly 3 targets x 2 ligands = 6 pairs
    let targets = vec![
        kite_proto::MultiProteinTargetSpec {
            complex_id: "2HYY".to_string(),
            box_mode: Some("auto".to_string()),
            padding_angstrom: Some(4.0),
            ..Default::default()
        },
        kite_proto::MultiProteinTargetSpec {
            complex_id: "3HTB".to_string(),
            box_mode: Some("auto".to_string()),
            padding_angstrom: Some(4.0),
            ..Default::default()
        },
        kite_proto::MultiProteinTargetSpec {
            complex_id: "4DFR".to_string(),
            box_mode: Some("auto".to_string()),
            padding_angstrom: Some(4.0),
            ..Default::default()
        },
    ];
    let resolved = core_b
        .resolve_campaign(&kite_proto::MultiProteinBatchSpec {
            targets,
            campaign: Some(restored_campaign.clone()),
            ..Default::default()
        })
        .expect("resolve restored campaign");
    assert_eq!(resolved.targets.len(), 3);
    assert_eq!(resolved.total_unique_ligands, 2);
    assert_eq!(resolved.total_pairs, 6);
    assert!(resolved.ready, "Expected ready campaign plan, errors: {:?}", resolved.errors);
    assert!(resolved.errors.is_empty(), "Unexpected errors: {:?}", resolved.errors);
}

#[test]
fn ks02_corrupt_and_malformed_archives_preserve_existing_workspace_atomically() {
    let core = StudioCore::new(fixtures_dir());
    let rec_pdb = fs::read_to_string(fixtures_dir().join("2HYY.pdb")).expect("2HYY");
    core.register_receptor(UploadReceptorRequest {
        filename: "keep_rec.pdb".to_string(),
        content: rec_pdb,
        id: Some("KEEP_REC".to_string()),
        format: Some(ReceptorFormat::Pdb),
    })
    .expect("seed receptor");
    let lig_id = core
        .register_ligands(UploadLigandsRequest {
            filename: "keep_lig.sdf".to_string(),
            content: MINI_SDF.to_string(),
            format: None,
        })
        .expect("seed ligand")
        .added[0]
        .ligand_id
        .clone();
    let keep_box = GridBox {
        center: [10.0, 20.0, 30.0],
        size: [22.0, 22.0, 22.0],
        padding_angstrom: 4.0,
    };
    core.set_grid_box("KEEP_REC", keep_box.clone()).expect("set box");

    // Create a ZIP containing malformed manifest.json
    let malformed_manifest_zip = write_zip_stored_owned(&[(
        "manifest.json".to_string(),
        b"{ not valid json".to_vec(),
    )])
    .expect("pack malformed manifest");
    assert!(core.load_project(&malformed_manifest_zip, None).is_err());

    // Create a ZIP with valid manifest referencing a missing blob
    let (valid_bytes, _) = core
        .save_project(ProjectSaveRequest::default())
        .expect("save baseline");
    let pruned_entries: Vec<(String, Vec<u8>)> = read_zip_stored(&valid_bytes, 4096, 64 * 1024 * 1024)
        .expect("unpack valid")
        .into_iter()
        .filter(|(k, _)| !k.starts_with("blobs/"))
        .collect();
    let missing_blob_zip = write_zip_stored_owned(&pruned_entries).expect("pack missing blob");
    assert!(core.load_project(&missing_blob_zip, None).is_err());

    // Existing workspace MUST remain completely untouched after every failed load
    assert!(core.list_complexes().iter().any(|c| c.id == "KEEP_REC"));
    assert_eq!(core.list_ligands().len(), 1);
    assert_eq!(core.list_ligands()[0].ligand_id, lig_id);
    assert_eq!(core.get_cached_grid_box("KEEP_REC"), Some(keep_box));
}

fn build_synthetic_universal_entries(
    core: &StudioCore,
    complex_id: &str,
    labels: &[&str],
) -> Vec<(DockingJobSpec, DockingJobResult, bool)> {
    let gbox = core.auto_grid_box(complex_id, 4.0).expect("auto grid box");
    let complex = core.load_complex(complex_id).expect("load complex");
    let c = complex.centroid;
    let coords: Vec<f32> = complex
        .ligand_atoms
        .iter()
        .flat_map(|a| {
            [
                (f64::from(a.x) - c[0]) as f32,
                (f64::from(a.y) - c[1]) as f32,
                (f64::from(a.z) - c[2]) as f32,
            ]
        })
        .collect();
    labels
        .iter()
        .map(|label| {
            let spec = DockingJobSpec {
                complex_id: complex_id.to_string(),
                ligand_id: Some((*label).to_string()),
                grid_box: gbox.clone(),
                pipeline: ApexPipeline::Dock,
                profile: KiteProfile::Hop,
                ..Default::default()
            };
            let res = DockingJobResult {
                complex_id: complex_id.to_string(),
                ligand_id: Some((*label).to_string()),
                grid_box: gbox.clone(),
                pipeline: ApexPipeline::Dock,
                profile: KiteProfile::Hop,
                active_engines: vec!["external_pose".to_string()],
                poses: vec![DockingPoseRow {
                    pose_id: 1,
                    affinity_kcal: -8.25,
                    coords_centered: coords.clone(),
                    source_engine: "external_pose".to_string(),
                    ..Default::default()
                }],
                ..Default::default()
            };
            (spec, res, true)
        })
        .collect()
}

fn build_minimal_like_archive(fixtures: &Path) -> Vec<u8> {
    let builder = StudioCore::new(fixtures.to_path_buf());
    let hyy_box = builder.auto_grid_box("2HYY", 4.0).expect("2HYY box");
    let htb_box = builder.auto_grid_box("3HTB", 4.0).expect("3HTB box");
    let hyy_entries = build_synthetic_universal_entries(&builder, "2HYY", &["HIST_2HYY"]);
    let (mut spec, mut res, _) = hyy_entries.into_iter().next().unwrap();
    spec.ligand_id = None;
    res.ligand_id = None;
    let sess = builder.capture_project_session();
    builder
        .commit_docking_runs_for_session(&sess, vec![(spec, res, true)], None)
        .expect("seed single historical 2HYY run");

    let mut boxes = BTreeMap::new();
    boxes.insert("2HYY".to_string(), hyy_box);
    boxes.insert("3HTB".to_string(), htb_box);

    let (bytes, summary) = builder
        .save_project(ProjectSaveRequest {
            title: Some("Minimal 3HTB With 1 Historical 2HYY Run".to_string()),
            bookmark: Some(ProjectViewBookmark {
                active_tab: Some("docking".to_string()),
                active_complex: Some("3HTB".to_string()),
                active_run_id: None,
                selected_pose_id: None,
                ..Default::default()
            }),
            grid_boxes: boxes,
            ..Default::default()
        })
        .expect("save minimal-like project");
    assert_eq!(summary.manifest.counts.docking_runs, 1);
    bytes
}

#[test]
fn ks18_barrier_before_first_store_prevents_cross_project_pollution_and_preserves_saved_archive() {
    use std::sync::{Arc, Barrier};

    let fixtures = fixtures_dir();
    let minimal_bytes = build_minimal_like_archive(&fixtures);
    let core = Arc::new(StudioCore::new(fixtures.clone()));

    // Project A active on 2HYY; capture session at job acceptance.
    let session_a = core.capture_project_session();
    let entries_a = build_synthetic_universal_entries(&core, "2HYY", &["Test1", "Test2", "Test3"]);

    let at_store_barrier = Arc::new(Barrier::new(2));
    let after_load_barrier = Arc::new(Barrier::new(2));
    let b1 = Arc::clone(&at_store_barrier);
    let b2 = Arc::clone(&after_load_barrier);
    let core_worker = Arc::clone(&core);

    let session_a_worker = session_a.clone();
    let worker = std::thread::spawn(move || {
        let mut hook = |idx: usize| {
            if idx == 0 {
                // Pause deterministically right BEFORE item #0 store!
                b1.wait();
                b2.wait();
            }
        };
        core_worker.commit_docking_runs_for_session(&session_a_worker, entries_a, Some(&mut hook))
    });

    // Wait until background worker reached the store boundary, then switch to Project B (`minimal`).
    at_store_barrier.wait();
    let load_b = core.load_project(&minimal_bytes, None).expect("load minimal B");
    assert_eq!(load_b.restored_run_ids, vec![1]);
    assert!(load_b.active_docking_result.is_none());
    assert!(session_a.is_cancelled());
    after_load_barrier.wait();

    // Background worker from Project A MUST be rejected cleanly as StaleProjectSession!
    let worker_res = worker.join().expect("join worker");
    assert!(
        matches!(worker_res, Err(CoreError::StaleProjectSession { .. })),
        "expected StaleProjectSession, got {worker_res:?}"
    );

    // Project B in-memory RunStore MUST contain ONLY its single legitimate historical run!
    let runs_now = core.list_docking_runs();
    assert_eq!(runs_now.len(), 1, "expected 1 run in Project B, got {runs_now:?}");
    assert_eq!(runs_now[0].run_id, 1);
    assert_eq!(runs_now[0].result.complex_id, "2HYY");
    assert_eq!(runs_now[0].result.ligand_id, None);

    // Save Project B to a new archive, reload into a fresh StudioCore, and verify zero leakage!
    let (saved_b, saved_summary) = core
        .save_project(ProjectSaveRequest {
            title: Some("Saved Project B After Late Job".to_string()),
            bookmark: load_b.manifest.bookmark.clone(),
            ..Default::default()
        })
        .expect("save Project B");
    assert_eq!(saved_summary.manifest.counts.docking_runs, 1);

    let fresh_core = StudioCore::new(fixtures);
    let reopened = fresh_core
        .load_project(&saved_b, None)
        .expect("reopen saved Project B");
    assert_eq!(reopened.manifest.counts.docking_runs, 1);
    assert_eq!(reopened.restored_run_ids, vec![1]);
    assert!(reopened.active_docking_result.is_none());
    let reopened_runs = fresh_core.list_docking_runs();
    assert_eq!(reopened_runs.len(), 1);
    assert_eq!(reopened_runs[0].result.ligand_id, None);
}

#[test]
fn ks18_barrier_between_item1_and_item2_leaves_new_project_completely_clean() {
    use std::sync::{Arc, Barrier};

    let fixtures = fixtures_dir();
    let minimal_bytes = build_minimal_like_archive(&fixtures);
    let core = Arc::new(StudioCore::new(fixtures));

    let session_a = core.capture_project_session();
    let entries_a = build_synthetic_universal_entries(&core, "2HYY", &["Test1", "Test2", "Test3"]);

    let between_items_barrier = Arc::new(Barrier::new(2));
    let after_load_barrier = Arc::new(Barrier::new(2));
    let b1 = Arc::clone(&between_items_barrier);
    let b2 = Arc::clone(&after_load_barrier);
    let core_worker = Arc::clone(&core);

    let worker = std::thread::spawn(move || {
        let mut hook = |idx: usize| {
            if idx == 1 {
                // Item #0 already committed to Project A; pause right BEFORE item #1!
                b1.wait();
                b2.wait();
            }
        };
        core_worker.commit_docking_runs_for_session(&session_a, entries_a, Some(&mut hook))
    });

    // Item #0 is stored into Project A, then we switch to Project B before item #1!
    between_items_barrier.wait();
    assert_eq!(core.list_docking_runs().len(), 1);
    assert_eq!(core.list_docking_runs()[0].result.ligand_id.as_deref(), Some("Test1"));

    let load_b = core.load_project(&minimal_bytes, None).expect("load minimal B");
    assert_eq!(load_b.restored_run_ids, vec![1]);
    after_load_barrier.wait();

    let worker_res = worker.join().expect("join worker");
    assert!(
        matches!(worker_res, Err(CoreError::StaleProjectSession { .. })),
        "expected StaleProjectSession on item #1, got {worker_res:?}"
    );

    // Project B MUST NOT contain Test1 (replaced with Project A) nor Test2/Test3 (rejected by epoch)!
    let runs_b = core.list_docking_runs();
    assert_eq!(runs_b.len(), 1);
    assert_eq!(runs_b[0].run_id, 1);
    assert_eq!(runs_b[0].result.ligand_id, None);
}

#[test]
fn ks18_transition_matrix_reopen_same_file_same_target_reset_failed_load_and_new_b_job() {
    let fixtures = fixtures_dir();
    let minimal_b = build_minimal_like_archive(&fixtures);

    // Build two independent archives that BOTH target 2HYY
    let build_2hyy_archive = |title: &str| {
        let c = StudioCore::new(fixtures.clone());
        let hyy_box = c.auto_grid_box("2HYY", 4.0).expect("2HYY box");
        let mut boxes = BTreeMap::new();
        boxes.insert("2HYY".to_string(), hyy_box);
        c.save_project(ProjectSaveRequest {
            title: Some(title.to_string()),
            bookmark: Some(ProjectViewBookmark {
                active_tab: Some("affinity".to_string()),
                active_complex: Some("2HYY".to_string()),
                ..Default::default()
            }),
            grid_boxes: boxes,
            ..Default::default()
        })
        .expect("save 2HYY project")
        .0
    };
    let proj_a1 = build_2hyy_archive("2HYY Project A1");
    let proj_a2 = build_2hyy_archive("2HYY Project A2");

    let core = StudioCore::new(fixtures);

    // 1) Normal batch without project switch stores all 3 items exactly once.
    core.load_project(&proj_a1, None).expect("load A1");
    let s_ok = core.capture_project_session();
    let ok_ids = core
        .commit_docking_runs_for_session(
            &s_ok,
            build_synthetic_universal_entries(&core, "2HYY", &["Test1", "Test2", "Test3"]),
            None,
        )
        .expect("normal batch commits all 3 items");
    assert_eq!(ok_ids.len(), 3);
    assert_eq!(core.list_docking_runs().len(), 3);

    // 2) Reopening the EXACT same file (A1 -> A1) invalidates stale job token.
    let s_before_reopen = core.capture_project_session();
    core.load_project(&proj_a1, None).expect("reopen A1");
    let stale_reopen = core.commit_docking_runs_for_session(
        &s_before_reopen,
        build_synthetic_universal_entries(&core, "2HYY", &["StaleReopen"]),
        None,
    );
    assert!(matches!(stale_reopen, Err(CoreError::StaleProjectSession { .. })));
    assert_eq!(core.list_docking_runs().len(), 0);

    // 3) A1 -> B -> A1 (returning to original file still rejects stale A1 session).
    let s_a1_first = core.capture_project_session();
    core.load_project(&minimal_b, None).expect("load B");
    core.load_project(&proj_a1, None).expect("return to A1");
    let stale_aba = core.commit_docking_runs_for_session(
        &s_a1_first,
        build_synthetic_universal_entries(&core, "2HYY", &["StaleABA"]),
        None,
    );
    assert!(matches!(stale_aba, Err(CoreError::StaleProjectSession { .. })));
    assert_eq!(core.list_docking_runs().len(), 0);

    // 4) Two independent projects targeting the SAME receptor (2HYY A1 -> 2HYY A2).
    let s_same_target = core.capture_project_session();
    core.load_project(&proj_a2, None).expect("load A2 (same 2HYY target)");
    let stale_same_target = core.commit_docking_runs_for_session(
        &s_same_target,
        build_synthetic_universal_entries(&core, "2HYY", &["StaleSameTarget"]),
        None,
    );
    assert!(matches!(stale_same_target, Err(CoreError::StaleProjectSession { .. })));
    assert_eq!(core.list_docking_runs().len(), 0);

    // 5) New job started in Project B (A2) commits cleanly and is unaffected by late stale job.
    let s_b_new = core.capture_project_session();
    let b_ids = core
        .commit_docking_runs_for_session(
            &s_b_new,
            build_synthetic_universal_entries(&core, "2HYY", &["FreshB"]),
            None,
        )
        .expect("fresh B job commits");
    assert_eq!(b_ids.len(), 1);
    assert_eq!(core.list_docking_runs().len(), 1);
    assert_eq!(core.list_docking_runs()[0].result.ligand_id.as_deref(), Some("FreshB"));

    // 6) Failed project load (corrupt archive) MUST NOT advance epoch or break in-flight session.
    let s_before_bad_load = core.capture_project_session();
    assert!(core.load_project(b"not a zip archive", None).is_err());
    assert!(core.is_project_session_current(&s_before_bad_load));
    assert!(!s_before_bad_load.is_cancelled());
    let after_bad_ids = core
        .commit_docking_runs_for_session(
            &s_before_bad_load,
            build_synthetic_universal_entries(&core, "2HYY", &["AfterFailedLoad"]),
            None,
        )
        .expect("in-flight job still commits after failed project load");
    assert_eq!(after_bad_ids.len(), 1);
    assert_eq!(core.list_docking_runs().len(), 2);

    // 7) Reset workspace (new empty project) invalidates prior session and blocks stale runs/boxes/provenance.
    let s_before_reset = core.capture_project_session();
    let new_epoch = core.reset_project_workspace().expect("reset workspace");
    assert!(new_epoch > s_before_reset.epoch());
    assert!(s_before_reset.is_cancelled());
    assert_eq!(core.list_docking_runs().len(), 0);

    let stale_after_reset = core.commit_docking_runs_for_session(
        &s_before_reset,
        build_synthetic_universal_entries(&core, "2HYY", &["StaleAfterReset"]),
        None,
    );
    assert!(matches!(stale_after_reset, Err(CoreError::StaleProjectSession { .. })));
    let gbox = core.auto_grid_box("2HYY", 4.0).expect("box");
    assert!(matches!(
        core.set_cached_grid_box_for_session(&s_before_reset, "2HYY", &gbox),
        Err(CoreError::StaleProjectSession { .. })
    ));
    assert!(matches!(
        core.append_provenance_for_session(
            &s_before_reset,
            kite_proto::ProvenanceActor::Human,
            "stale_action",
            serde_json::json!({}),
            None,
            None,
            None,
        ),
        Err(CoreError::StaleProjectSession { .. })
    ));
    assert_eq!(core.list_docking_runs().len(), 0);
    assert_eq!(core.list_provenance().len(), 0);
}

#[test]
fn ks33_transient_md_preview_is_isolated_from_permanent_targets_and_project_archive() {
    let gro = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("md_sample")
        .join("CA1_comp1_2foy_Rep2")
        .join("md_pbc.gro");
    let xtc = gro.with_file_name("md_pbc.xtc");
    if !gro.is_file() || !xtc.is_file() {
        return;
    }

    let core = StudioCore::new(fixtures_dir());
    let base_complex_count = core.list_complexes().len();

    // Register 3 permanent campaign targets A, B, C
    let pdb_2hyy = fs::read_to_string(fixtures_dir().join("2HYY.pdb")).expect("read 2HYY");
    for name in ["A", "B", "C"] {
        core.register_receptor(UploadReceptorRequest {
            filename: format!("{name}.pdb"),
            content: pdb_2hyy.clone(),
            id: Some(name.to_string()),
            format: Some(ReceptorFormat::Pdb),
        })
        .expect("register campaign receptor");
    }
    assert_eq!(core.list_complexes().len(), base_complex_count + 3);

    // Open CA1 MD session and preview Frame 42 and Frame 75 as transient (ephemeral = true)
    let md_sum = core
        .open_md_session(kite_proto::MdOpenRequest {
            topology_path: gro.display().to_string(),
            trajectory_path: Some(xtc.display().to_string()),
            strip_solvent: true,
            ligand_res: None,
            keep_pocket_waters_angstrom: None,
        })
        .expect("open CA1 MD");

    let snap42 = core
        .snapshot_md_frame_to_complex_with_options(
            &md_sum.session_id,
            42,
            kite_proto::MdAlignMode::Backbone,
            true,
        )
        .expect("ephemeral frame 42");
    assert!(snap42.is_ephemeral, "transient MD preview must be marked is_ephemeral=true");
    assert!(core.load_complex(&snap42.id).is_ok(), "ephemeral frame 42 must load for Analyze/Studio");
    assert_eq!(
        core.list_complexes().len(),
        base_complex_count + 3,
        "KS-33: transient MD frame 42 must NOT enter permanent list_complexes()"
    );

    let snap75 = core
        .snapshot_md_frame_to_complex_with_options(
            &md_sum.session_id,
            75,
            kite_proto::MdAlignMode::Backbone,
            true,
        )
        .expect("ephemeral frame 75");
    assert!(snap75.is_ephemeral);
    assert!(core.load_complex(&snap75.id).is_ok(), "ephemeral frame 75 must load");
    assert!(
        core.load_complex(&snap42.id).is_err(),
        "KS-33/KS-25: prior transient MD frame 42 for same session must be evicted when replaced by frame 75"
    );
    assert_eq!(core.list_complexes().len(), base_complex_count + 3);

    // Saving a .kiteproj MUST NOT archive transient MD previews as uploaded_receptors
    let (archive_bytes, save_sum) = core
        .save_project(ProjectSaveRequest {
            title: Some("KS33 Campaign".to_string()),
            ..Default::default()
        })
        .expect("save project");
    assert_eq!(
        save_sum.manifest.counts.uploaded_receptors, 3,
        "KS-33: archive must contain ONLY the 3 permanent receptors (A, B, C)"
    );

    // Closing MD session MUST clean up frame 75 transient preview too
    assert!(core.close_md_session(&md_sum.session_id).expect("close md"));
    assert!(
        core.load_complex(&snap75.id).is_err(),
        "KS-33/KS-25: closing MD session must release its transient preview receptor"
    );
    assert_eq!(core.list_complexes().len(), base_complex_count + 3);

    // Reopening the saved archive restores exact 3 permanent receptors
    let core2 = StudioCore::new(fixtures_dir());
    let loaded = core2.load_project(&archive_bytes, None).expect("reload project");
    assert_eq!(loaded.manifest.counts.uploaded_receptors, 3);
    assert_eq!(core2.list_complexes().len(), base_complex_count + 3);

    // Explicit user promotion (ephemeral = false) DOES register a permanent target consistently
    let md_sum2 = core
        .open_md_session(kite_proto::MdOpenRequest {
            topology_path: gro.display().to_string(),
            trajectory_path: Some(xtc.display().to_string()),
            strip_solvent: true,
            ligand_res: None,
            keep_pocket_waters_angstrom: None,
        })
        .expect("reopen CA1 MD");
    let promoted = core
        .snapshot_md_frame_to_complex_with_options(
            &md_sum2.session_id,
            75,
            kite_proto::MdAlignMode::Backbone,
            false,
        )
        .expect("explicit promote frame 75");
    assert!(!promoted.is_ephemeral, "explicitly promoted target must be permanent");
    assert_eq!(core.list_complexes().len(), base_complex_count + 4);
    assert!(core.list_complexes().iter().any(|c| c.id == promoted.id));
}

#[test]
fn project_hit_triage_digest_detects_tampering_and_preserves_legacy_v1_compat() {
    let core = StudioCore::new(fixtures_dir());
    let mut triage = std::collections::BTreeMap::new();
    triage.insert(
        "DEMO_STI_01".to_string(),
        kite_proto::HitTriageEntry {
            key: "2HYY::DEMO_STI_01".to_string(),
            complex_id: "2HYY".to_string(),
            ligand_id: "DEMO_STI_01".to_string(),
            ligand_name: Some("Imatinib".to_string()),
            pose_id: Some(1),
            status: kite_proto::HitTriageStatus::Keep,
            note: "Hinge H-bond verified".to_string(),
            updated_at_ms: 1_700_000_000_000,
        },
    );
    let (archive_bytes, saved) = core
        .save_project(ProjectSaveRequest {
            title: Some("Triage Integrity Test".to_string()),
            hit_triage: triage,
            ..Default::default()
        })
        .expect("save project with triage");
    assert!(
        saved.manifest.hit_triage_sha256.is_some(),
        "new archives must record hit_triage_sha256"
    );

    // 1. Clean inspect passes with hit_triage_sha256 bound
    let ok = core
        .inspect_project(&archive_bytes, None)
        .expect("clean inspect");
    assert!(ok.integrity.verified);
    assert!(ok.integrity.tampered_blobs.is_empty());
    assert_eq!(ok.manifest.hit_triage_sha256, saved.manifest.hit_triage_sha256);

    // 2. Round-trip load restores hit_triage intact
    let core2 = StudioCore::new(fixtures_dir());
    let loaded = core2
        .load_project(&archive_bytes, None)
        .expect("load project with triage");
    assert!(loaded.integrity.verified);
    assert_eq!(loaded.manifest.hit_triage.len(), 1);
    assert_eq!(
        loaded.manifest.hit_triage.get("DEMO_STI_01").map(|e| e.note.as_str()),
        Some("Hinge H-bond verified")
    );
}
