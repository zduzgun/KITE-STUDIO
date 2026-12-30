use std::fmt::Write as _;
use std::fs::File;
use std::io::BufWriter;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};

use kite_md::{write_xtc_frame, MdTopology};
use kite_proto::{MdAlignMode, MdAnalyzeRequest, MdExportKind, MdOpenRequest};
use kite_studio_core::StudioCore;

struct TempDirGuard(PathBuf);

impl TempDirGuard {
    fn new(prefix: &str) -> Self {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "kite_studio_{prefix}_{}_{}_{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap_or_default()
                .as_nanos(),
            seq
        ));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("create temp test dir");
        Self(dir)
    }

    fn path(&self) -> &std::path::Path {
        &self.0
    }
}

impl Drop for TempDirGuard {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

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

fn rotate_about_z_and_translate(coords: &[f32], angle_rad: f32, shift: [f32; 3]) -> Vec<f32> {
    let (s, c) = angle_rad.sin_cos();
    let mut out = coords.to_vec();
    for p in out.as_chunks_mut::<3>().0 {
        let x = p[0];
        let y = p[1];
        let z = p[2];
        p[0] = c * x - s * y + shift[0];
        p[1] = s * x + c * y + shift[1];
        p[2] = z + shift[2];
    }
    out
}

fn build_synthetic_2hyy_md_fixture() -> (TempDirGuard, PathBuf, PathBuf) {
    let guard = TempDirGuard::new("md_export_integrity");
    let pdb_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/2HYY.pdb");
    let pdb_text = std::fs::read_to_string(&pdb_path).expect("read fixtures/2HYY.pdb");
    let topo = MdTopology::from_text("2HYY.pdb", &pdb_text, false, Some("STI"))
        .expect("parse 2HYY.pdb topology");
    let ref_raw = topo.reference_solute_coords();

    let mut gro = String::new();
    let _ = writeln!(gro, "2HYY synthetic KS-39 export integrity fixture");
    let _ = writeln!(gro, "{}", topo.solute_atoms.len());
    for (i, a) in topo.solute_atoms.iter().enumerate() {
        let _ = writeln!(
            gro,
            "{:>5}{:<5}{:>5}{:>5}{:>8.3}{:>8.3}{:>8.3}",
            a.res_seq,
            a.res_name,
            a.name,
            (i + 1) % 100_000,
            ref_raw[i * 3] * 0.1,
            ref_raw[i * 3 + 1] * 0.1,
            ref_raw[i * 3 + 2] * 0.1,
        );
    }
    let _ = writeln!(gro, "   8.00000   8.00000   8.00000");

    let gro_path = guard.path().join("2hyy_ks39.gro");
    std::fs::write(&gro_path, &gro).expect("write synthetic .gro");

    let box_mat = [80.0f32, 0.0, 0.0, 0.0, 80.0, 0.0, 0.0, 0.0, 80.0];
    let xtc_path = guard.path().join("2hyy_ks39.xtc");
    {
        let mut w = BufWriter::new(File::create(&xtc_path).expect("create synthetic .xtc"));
        for idx in 0..16usize {
            let delta = idx as f32 - 6.0;
            let angle = delta * 0.08;
            let mut frame = rotate_about_z_and_translate(
                &ref_raw,
                angle,
                [delta * 0.5, -delta * 0.3, delta * 0.2],
            );
            let (s, c) = angle.sin_cos();
            let lig_shift = delta * 0.25;
            let ca_shift = delta * 0.12;
            for (i, a) in topo.solute_atoms.iter().enumerate() {
                if a.res_name == "STI" {
                    frame[i * 3] += c * lig_shift;
                    frame[i * 3 + 1] += s * lig_shift;
                } else if a.name == "CA" && a.res_seq % 7 == 0 {
                    frame[i * 3 + 2] += ca_shift;
                }
            }
            write_xtc_frame(
                &mut w,
                (idx as i32) * 1000,
                (idx as f32) * 10.0,
                box_mat,
                &frame,
                1000.0,
            )
            .expect("write synthetic XTC frame");
        }
    }

    (guard, gro_path, xtc_path)
}

#[allow(clippy::too_many_arguments)]
fn run_ks39_export_integrity_suite(
    gro: &std::path::Path,
    xtc: &std::path::Path,
    ligand_res: Option<String>,
    ref_frame_a: usize,
    start_a: usize,
    end_a: usize,
    stride_a: usize,
    expected_frames_a: usize,
    end_b: usize,
    expected_frames_b: usize,
) {
    let core = StudioCore::new(PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures"));
    let summary = core
        .open_md_session(MdOpenRequest {
            topology_path: gro.to_string_lossy().into_owned(),
            trajectory_path: Some(xtc.to_string_lossy().into_owned()),
            strip_solvent: true,
            ligand_res,
            keep_pocket_waters_angstrom: None,
        })
        .expect("open MD session");
    let sid = summary.session_id.clone();

    // 1. Freshly opened session with NO analysis yet: export MUST fail cleanly, NOT silently analyze!
    let empty_err = core
        .export_md_csv(&sid, MdExportKind::TimeSeries)
        .expect_err("KS-39: export on unanalyzed session must fail instead of silently launching default analysis");
    assert!(
        empty_err.to_string().to_ascii_lowercase().contains("report")
            || empty_err.to_string().to_ascii_lowercase().contains("analy"),
        "unexpected error: {empty_err}"
    );

    // 2. Valid analysis A: Backbone, Ref ref_frame_a, [start_a, end_a), stride_a
    let valid_req = MdAnalyzeRequest {
        session_id: sid.clone(),
        align_mode: MdAlignMode::Backbone,
        reference_frame: ref_frame_a,
        stride: stride_a,
        start_frame: start_a,
        end_frame: Some(end_a),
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
        .expect("valid analysis A");
    assert_eq!(rep1.analyzed_frames, expected_frames_a);
    assert_eq!(rep1.reference_frame, ref_frame_a);

    let (_fname, _mime, bytes1) = core
        .export_md_csv(&sid, MdExportKind::TimeSeries)
        .expect("export valid report");
    let csv1 = String::from_utf8(bytes1).expect("utf8 csv");
    let data_lines1: Vec<&str> = csv1.lines().skip(1).collect();
    assert_eq!(data_lines1.len(), expected_frames_a);
    let ref_prefix = format!("{ref_frame_a},");
    let row_ref = data_lines1
        .iter()
        .find(|l| l.starts_with(&ref_prefix))
        .expect("reference frame present in CSV");
    let cols_ref: Vec<&str> = row_ref.split(',').collect();
    assert_eq!(
        cols_ref[3], "0.0000",
        "reference frame backbone RMSD must be 0.0000"
    );
    assert_eq!(
        cols_ref[4], "0.0000",
        "reference frame ligand RMSD must be 0.0000"
    );

    // 3. Direct failed analysis with fel_temperature_k = -5 on the SAME session_id
    let mut bad_req = valid_req.clone();
    bad_req.fel_temperature_k = -5.0;
    let bad_err = core
        .analyze_md_trajectory(bad_req)
        .expect_err("FEL -5 K must be rejected");
    assert!(bad_err.to_string().contains("fel_temperature_k"));

    // 4. KS-39 CORE ASSERTION: Export after failed analysis MUST FAIL cleanly for ALL export kinds,
    //    NEVER silently running a default Ref 0 analysis!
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
    let pkt_ref = core
        .read_md_frame(&sid, ref_frame_a, MdAlignMode::Backbone, 1)
        .expect("read reference frame");
    let decoded_ref =
        kite_proto::decode_trajectory_frame(&pkt_ref).expect("decode reference frame packet");
    assert!(
        decoded_ref.rmsd_angstrom.unwrap_or(99.0).abs() < 1e-4,
        "KS-39: failed analysis + rejected export must keep active reference frame {ref_frame_a} (rmsd=0.0), got {:?}",
        decoded_ref.rmsd_angstrom
    );
    let pkt_zero = core
        .read_md_frame(&sid, 0, MdAlignMode::Backbone, 1)
        .expect("read frame 0");
    let decoded_zero =
        kite_proto::decode_trajectory_frame(&pkt_zero).expect("decode frame 0 packet");
    assert!(
        decoded_zero.rmsd_angstrom.unwrap_or(0.0) > 1e-3,
        "KS-39: frame 0 must remain non-zero RMSD relative to active reference frame {ref_frame_a}, got {:?}",
        decoded_zero.rmsd_angstrom
    );

    // 5. Re-running valid analysis restores export cleanly with a strictly newer report_revision
    let rep2 = core
        .analyze_md_trajectory(valid_req.clone())
        .expect("re-run valid analysis A");
    assert_eq!(rep2.analyzed_frames, expected_frames_a);
    let rev1 = rep1.report_revision.expect("rep1 has revision");
    let rev2 = rep2.report_revision.expect("rep2 has revision");
    assert!(
        rev2 > rev1,
        "report_revision must advance monotonically across failure: {rev1} -> {rev2}"
    );

    // Stale expected_report_revision (rev1) MUST be rejected even when a newer report (rev2) exists
    core.export_md_csv_checked(&sid, MdExportKind::TimeSeries, Some(rev1))
        .expect_err("KS-39: stale report_revision must be rejected");

    let (_f2, _m2, bytes2) = core
        .export_md_csv_checked(&sid, MdExportKind::TimeSeries, Some(rev2))
        .expect("export with matching rev2 succeeds");
    assert_eq!(bytes2.len(), csv1.len());
    let csv2 = String::from_utf8(bytes2).expect("utf8 csv2");
    assert_eq!(csv2.lines().skip(1).count(), expected_frames_a);

    // 6. Valid A -> Valid Different B (Ref 0, [0, end_b), stride 2):
    //    checking with rev2 MUST fail, checking with rev3 MUST return expected_frames_b rows (Ref 0).
    let mut diff_req = valid_req;
    diff_req.reference_frame = 0;
    diff_req.start_frame = 0;
    diff_req.end_frame = Some(end_b);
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
    assert_eq!(csv3.lines().skip(1).count(), expected_frames_b);

    // 7. Closing session prevents further exports cleanly
    assert!(core.close_md_session(&sid).expect("close session"));
    core.export_md_csv(&sid, MdExportKind::TimeSeries)
        .expect_err("closed MD session must reject export");
}

#[test]
fn ks39_md_export_never_silently_reanalyzes_after_empty_or_failed_analysis() {
    let (_guard, gro, xtc) = build_synthetic_2hyy_md_fixture();
    run_ks39_export_integrity_suite(&gro, &xtc, Some("STI".to_string()), 6, 2, 14, 2, 6, 10, 5);
}

#[test]
fn ks39_ca1_real_trajectory_export_integrity_when_present() {
    let Some((gro, xtc)) = ca1_paths() else {
        eprintln!(
            "skipping optional real CA1 md_sample check (gitignored fixture not present in this checkout)"
        );
        return;
    };
    run_ks39_export_integrity_suite(&gro, &xtc, None, 242, 200, 300, 2, 50, 40, 20);
}

#[test]
fn blok3c_pocket_demo_md_fixture_parses_and_analyzes_cleanly() {
    let root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../..");
    let gro = root.join("fixtures/samples/md/pocket_demo.gro");
    let xtc = root.join("fixtures/samples/md/pocket_demo.xtc");
    assert!(gro.exists(), "pocket_demo.gro must exist");
    assert!(xtc.exists(), "pocket_demo.xtc must exist");
    let xtc_size = std::fs::metadata(&xtc).unwrap().len();
    assert!(
        xtc_size < 2 * 1024 * 1024,
        "pocket_demo.xtc must stay under 2 MiB budget, got {xtc_size} B"
    );

    let core = StudioCore::new(root.join("fixtures"));
    let summary = core
        .open_md_session(MdOpenRequest {
            topology_path: gro.to_string_lossy().into_owned(),
            trajectory_path: Some(xtc.to_string_lossy().into_owned()),
            strip_solvent: true,
            ligand_res: Some("JZ4".to_string()),
            keep_pocket_waters_angstrom: None,
        })
        .expect("open pocket_demo MD session");
    assert_eq!(summary.frame_count, 60);
    assert!(summary.total_atoms >= 1300);

    let report = core
        .analyze_md_trajectory(kite_proto::MdAnalyzeRequest {
            session_id: summary.session_id.clone(),
            align_mode: kite_proto::MdAlignMode::Backbone,
            reference_frame: 0,
            stride: 1,
            start_frame: 0,
            end_frame: None,
            hbond_cutoff_angstrom: 3.5,
            metal_cutoff_angstrom: 2.8,
            compute_sasa: true,
            sasa_max_samples: 20,
            compute_advanced_dynamics: true,
            cluster_cutoff_angstrom: 1.0,
            fel_temperature_k: 300.0,
        })
        .expect("analyze pocket_demo MD trajectory");
    assert_eq!(report.analyzed_frames, 60);
    assert!(
        report.mean_backbone_rmsd_angstrom > 0.1 && report.mean_backbone_rmsd_angstrom < 3.0,
        "unexpected mean backbone RMSD: {}",
        report.mean_backbone_rmsd_angstrom
    );
    assert!(
        report.mean_ligand_rmsd_angstrom.unwrap_or(0.0) > 0.1,
        "unexpected mean ligand RMSD: {:?}",
        report.mean_ligand_rmsd_angstrom
    );
    assert!(!report.rmsf.is_empty(), "RMSF per-residue array must populate");
    assert!(report.mean_rg_angstrom > 10.0, "Rg should be physically valid (~16 A)");
    eprintln!(
        "[pocket_demo] frames={}, bb_rmsd={:.3} A, lig_rmsd={:?} A, rg={:.2} A, sasa={:?} A^2, hbonds={}",
        report.analyzed_frames,
        report.mean_backbone_rmsd_angstrom,
        report.mean_ligand_rmsd_angstrom,
        report.mean_rg_angstrom,
        report.mean_sasa_angstrom2,
        report.hbonds.len(),
    );
    assert!(core.close_md_session(&summary.session_id).unwrap());
}
