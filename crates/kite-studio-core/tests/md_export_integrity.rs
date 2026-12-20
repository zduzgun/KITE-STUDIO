use std::path::PathBuf;

use kite_proto::{MdAlignMode, MdAnalyzeRequest, MdExportKind, MdOpenRequest};
use kite_studio_core::StudioCore;

fn ca1_paths() -> Option<(PathBuf, PathBuf)> {
    let dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("md_sample")
        .join("CA1_comp1_2foy_Rep2");
    let gro = dir.join("md_pbc.gro");
    let xtc = dir.join("md_pbc.xtc");
    if gro.is_file() && xtc.is_file() {
        Some((gro, xtc))
    } else {
        None
    }
}

#[test]
fn ks39_md_export_never_silently_reanalyzes_after_empty_or_failed_analysis() {
    let Some((gro, xtc)) = ca1_paths() else {
        panic!("required CA1 md_sample fixture missing");
    };
    let core = StudioCore::new(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures"));
    let summary = core
        .open_md_session(MdOpenRequest {
            topology_path: gro.to_string_lossy().into_owned(),
            trajectory_path: Some(xtc.to_string_lossy().into_owned()),
            strip_solvent: true,
            ligand_res: None,
            keep_pocket_waters_angstrom: None,
        })
        .expect("open CA1 MD session");
    let sid = summary.session_id.clone();

    // 1. Freshly opened session with NO analysis yet: export MUST fail cleanly, NOT silently analyze 1001 frames!
    let empty_err = core
        .export_md_csv(&sid, MdExportKind::TimeSeries)
        .expect_err("KS-39: export on unanalyzed session must fail instead of silently launching default analysis");
    assert!(
        empty_err.to_string().to_ascii_lowercase().contains("report")
            || empty_err.to_string().to_ascii_lowercase().contains("analy"),
        "unexpected error: {empty_err}"
    );

    // 2. Valid analysis: Backbone, Ref 242, [200, 300), stride 2 -> 50 frames, index 242 == 0.0000 / 0.0000
    let valid_req = MdAnalyzeRequest {
        session_id: sid.clone(),
        align_mode: MdAlignMode::Backbone,
        reference_frame: 242,
        stride: 2,
        start_frame: 200,
        end_frame: Some(300),
        compute_sasa: true,
        sasa_max_samples: 40,
        hbond_cutoff_angstrom: 3.5,
        metal_cutoff_angstrom: 2.8,
        compute_advanced_dynamics: true,
        cluster_cutoff_angstrom: 1.5,
        fel_temperature_k: 300.0,
    };
    let rep1 = core
        .analyze_md_trajectory(valid_req.clone())
        .expect("valid Ref 242 analysis");
    assert_eq!(rep1.analyzed_frames, 50);
    assert_eq!(rep1.reference_frame, 242);

    let (_fname, _mime, bytes1) = core
        .export_md_csv(&sid, MdExportKind::TimeSeries)
        .expect("export valid report");
    let csv1 = String::from_utf8(bytes1).expect("utf8 csv");
    let data_lines1: Vec<&str> = csv1.lines().skip(1).collect();
    assert_eq!(data_lines1.len(), 50);
    let row242 = data_lines1
        .iter()
        .find(|l| l.starts_with("242,"))
        .expect("frame 242 present in 50-row CSV");
    let cols242: Vec<&str> = row242.split(',').collect();
    assert_eq!(cols242[3], "0.0000", "frame 242 backbone RMSD must be 0.0000");
    assert_eq!(cols242[4], "0.0000", "frame 242 ligand RMSD must be 0.0000");

    // 3. Direct failed analysis with fel_temperature_k = -5 on the SAME session_id
    let mut bad_req = valid_req.clone();
    bad_req.fel_temperature_k = -5.0;
    let bad_err = core
        .analyze_md_trajectory(bad_req)
        .expect_err("FEL -5 K must be rejected");
    assert!(bad_err.to_string().contains("fel_temperature_k"));

    // 4. KS-39 CORE ASSERTION: Export after failed analysis MUST FAIL cleanly for ALL export kinds,
    //    NEVER silently running a 1001-frame Ref 0 default analysis!
    for kind in [
        MdExportKind::TimeSeries,
        MdExportKind::Rmsf,
        MdExportKind::Contacts,
        MdExportKind::InteractionTimeline,
        MdExportKind::Pca,
        MdExportKind::Clusters,
        MdExportKind::ClusterMedoidsPdb,
        MdExportKind::Dssp,
        MdExportKind::Dccm,
    ] {
        let err = core.export_md_csv(&sid, kind).expect_err(&format!(
            "KS-39: export ({kind:?}) after failed analysis must fail instead of silently re-analyzing"
        ));
        assert!(
            !err.to_string().is_empty(),
            "KS-39: error message for {kind:?} must be non-empty"
        );
    }

    // Active player reference frame must NOT have been silently mutated back to 0!
    let pkt = core
        .read_md_frame(&sid, 242, MdAlignMode::Backbone, 1)
        .expect("read frame 242");
    let decoded = kite_proto::decode_trajectory_frame(&pkt).expect("decode frame 242 packet");
    assert!(
        decoded.rmsd_angstrom.unwrap_or(99.0).abs() < 1e-4,
        "KS-39: failed analysis + rejected export must keep active reference frame 242 (rmsd=0.0), got {:?}",
        decoded.rmsd_angstrom
    );

    // 5. Re-running valid analysis restores export cleanly with a strictly newer report_revision
    let rep2 = core
        .analyze_md_trajectory(valid_req.clone())
        .expect("re-run valid Ref 242 analysis");
    assert_eq!(rep2.analyzed_frames, 50);
    let rev1 = rep1.report_revision.expect("rep1 has revision");
    let rev2 = rep2.report_revision.expect("rep2 has revision");
    assert!(rev2 > rev1, "report_revision must advance monotonically across failure: {rev1} -> {rev2}");

    // Stale expected_report_revision (rev1) MUST be rejected even when a newer report (rev2) exists
    core.export_md_csv_checked(&sid, MdExportKind::TimeSeries, Some(rev1))
        .expect_err("KS-39: stale report_revision must be rejected");

    let (_f2, _m2, bytes2) = core
        .export_md_csv_checked(&sid, MdExportKind::TimeSeries, Some(rev2))
        .expect("export with matching rev2 succeeds");
    assert_eq!(bytes2.len(), csv1.len());
    let csv2 = String::from_utf8(bytes2).expect("utf8 csv2");
    assert_eq!(csv2.lines().skip(1).count(), 50);

    // 6. Valid A -> Valid Different B (Ref 0, [0, 40), stride 2 -> 20 frames):
    //    checking with rev2 MUST fail, checking with rev3 MUST return 20 rows (Ref 0).
    let mut diff_req = valid_req;
    diff_req.reference_frame = 0;
    diff_req.start_frame = 0;
    diff_req.end_frame = Some(40);
    let rep3 = core
        .analyze_md_trajectory(diff_req)
        .expect("valid different B analysis");
    let rev3 = rep3.report_revision.expect("rep3 has revision");
    assert!(rev3 > rev2);
    core.export_md_csv_checked(&sid, MdExportKind::TimeSeries, Some(rev2))
        .expect_err("KS-39: exporting with previous valid revision rev2 after B replaced A must fail");
    let (_f3, _m3, bytes3) = core
        .export_md_csv_checked(&sid, MdExportKind::TimeSeries, Some(rev3))
        .expect("export matching rev3 succeeds");
    let csv3 = String::from_utf8(bytes3).expect("utf8 csv3");
    assert_eq!(csv3.lines().skip(1).count(), 20);

    // 7. Closing session prevents further exports cleanly
    assert!(core.close_md_session(&sid).expect("close session"));
    core.export_md_csv(&sid, MdExportKind::TimeSeries)
        .expect_err("closed MD session must reject export");
}
