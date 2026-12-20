use std::fmt::Write as _;
use std::fs::File;
use std::io::BufWriter;
use std::path::PathBuf;

use kite_md::{export_md_csv, write_dcd, write_xtc_frame, MdSession, MdTopology};
use kite_proto::{
    decode_trajectory_frame, FrameKind, MdAlignMode, MdAnalyzeRequest, MdExportKind, MdFormat,
};

fn make_temp_dir(name: &str) -> PathBuf {
    let dir = std::env::temp_dir().join(format!(
        "kite_md_test_{name}_{}_{}",
        std::process::id(),
        std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .unwrap()
            .as_nanos()
    ));
    let _ = std::fs::remove_dir_all(&dir);
    std::fs::create_dir_all(&dir).unwrap();
    dir
}

fn load_2hyy_gro_and_coords() -> (String, MdTopology, Vec<f32>) {
    let pdb_path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures/2HYY.pdb");
    let pdb_text = std::fs::read_to_string(&pdb_path).expect("2HYY.pdb");
    let full_topo = MdTopology::from_text("2HYY.pdb", &pdb_text, false, Some("STI")).unwrap();
    let raw_coords = full_topo.reference_solute_coords();

    // Format a genuine GROMACS .gro file (coords in nm) preserving protein + STI + waters
    let mut gro = String::new();
    let _ = writeln!(gro, "2HYY Human ABL1 Kinase + STI in water");
    let _ = writeln!(gro, "{}", full_topo.solute_atoms.len());
    for (i, a) in full_topo.solute_atoms.iter().enumerate() {
        let _ = writeln!(
            gro,
            "{:>5}{:<5}{:>5}{:>5}{:>8.3}{:>8.3}{:>8.3}",
            a.res_seq,
            a.res_name,
            a.name,
            (i + 1) % 100_000,
            raw_coords[i * 3] * 0.1,
            raw_coords[i * 3 + 1] * 0.1,
            raw_coords[i * 3 + 2] * 0.1,
        );
    }
    let _ = writeln!(gro, "   8.00000   8.00000   8.00000");

    (gro, full_topo, raw_coords)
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

#[test]
fn gro_plus_xtc_streaming_pbc_kabsch_rmsd_rmsf_sasa_hbonds_and_proto_packet() {
    let dir = make_temp_dir("gro_xtc");
    let (gro_text, full_topo, ref_raw) = load_2hyy_gro_and_coords();
    let gro_path = dir.join("2hyy.gro");
    std::fs::write(&gro_path, &gro_text).unwrap();

    // Build 5-frame XTC:
    // Frame 0: original coords
    // Frame 1: rotated 45 deg + shifted [14, -9, 6] + ligand shifted by +2.0 A along X
    // Frame 2: ligand wrapped across 80 A periodic box (+80 A) + rotated -30 deg
    // Frame 3: rotated 90 deg, ligand back near 0 with slight pocket perturbation
    // Frame 4: identical to frame 0 + shifted +10 A along Z
    let box_mat = [80.0f32, 0.0, 0.0, 0.0, 80.0, 0.0, 0.0, 0.0, 80.0];
    let f0 = ref_raw.clone();

    let mut f1 = rotate_about_z_and_translate(&ref_raw, std::f32::consts::FRAC_PI_4, [14.0, -9.0, 6.0]);
    // Compute shift of +2.0 A in original frame and apply rotated shift to STI atoms in f1
    for (i, a) in full_topo.solute_atoms.iter().enumerate() {
        if a.res_name == "STI" {
            let (s, c) = std::f32::consts::FRAC_PI_4.sin_cos();
            f1[i * 3] += c * 2.0;
            f1[i * 3 + 1] += s * 2.0;
        }
    }

    let mut f2 = rotate_about_z_and_translate(&ref_raw, -std::f32::consts::FRAC_PI_6, [-6.0, 11.0, 3.0]);
    for (i, a) in full_topo.solute_atoms.iter().enumerate() {
        if a.res_name == "STI" {
            f2[i * 3] += 80.0; // PBC periodic image wrap!
        }
    }

    let mut f3 = rotate_about_z_and_translate(&ref_raw, std::f32::consts::FRAC_PI_2, [2.0, 2.0, -5.0]);
    for (i, a) in full_topo.solute_atoms.iter().enumerate() {
        if a.res_seq == 318 && a.name == "CA" {
            f3[i * 3 + 2] += 1.5; // local residue fluctuation for RMSF check
        }
    }

    let f4 = rotate_about_z_and_translate(&ref_raw, 0.0, [0.0, 0.0, 10.0]);

    let xtc_path = dir.join("traj.xtc");
    {
        let mut w = BufWriter::new(File::create(&xtc_path).unwrap());
        for (idx, frame) in [&f0, &f1, &f2, &f3, &f4].iter().enumerate() {
            write_xtc_frame(
                &mut w,
                (idx as i32) * 1000,
                (idx as f32) * 10.0,
                box_mat,
                frame,
                1000.0,
            )
            .unwrap();
        }
    }

    let session = MdSession::open_files(
        "md_2hyy_xtc".to_string(),
        &gro_path,
        Some(&xtc_path),
        true,
        Some("STI"),
    )
    .unwrap();
    let summary = session.summary();
    assert_eq!(summary.topology_format, MdFormat::Gro);
    assert_eq!(summary.trajectory_format, MdFormat::Xtc);
    assert_eq!(summary.frame_count, 5);
    assert!(summary.solvent_stripped);
    assert_eq!(summary.ligand_res.as_deref(), Some("STI"));
    assert!(summary.ligand_atoms >= 37);
    assert!(summary.solute_atoms < summary.total_atoms);
    assert_eq!(summary.dt_ps, 10.0);

    // O(1) seek to frame 4 -> Kabsch alignment recovers frame 0 within XTC quantization (0.02 A)
    let packet = session
        .read_frame_packet(4, MdAlignMode::Ca, 707)
        .unwrap();
    let decoded = decode_trajectory_frame(&packet).unwrap();
    assert_eq!(decoded.header.kind, FrameKind::TrajectoryFrame);
    assert_eq!(decoded.header.request_id, 707);
    assert_eq!(decoded.frame_index, 4);
    assert_eq!(decoded.total_frames, 5);
    assert_eq!(decoded.step, 4000);
    assert_eq!(decoded.time_ps, 40.0);
    assert_eq!(decoded.atom_count as usize, summary.solute_atoms);
    assert!(decoded.rmsd_angstrom.unwrap() < 0.03);
    assert!(decoded.rg_angstrom.unwrap() > 14.0);

    // Canonical PDB emission keeps 1:1 solute atom count
    let top_pdb = session.topology_pdb().unwrap();
    let atom_lines = top_pdb
        .lines()
        .filter(|l| l.starts_with("ATOM  ") || l.starts_with("HETATM"))
        .count();
    assert_eq!(atom_lines, summary.solute_atoms);

    // Run full MD analytics
    let req = MdAnalyzeRequest {
        session_id: "md_2hyy_xtc".to_string(),
        align_mode: MdAlignMode::Ca,
        reference_frame: 0,
        stride: 1,
        start_frame: 0,
        end_frame: None,
        compute_sasa: true,
        sasa_max_samples: 10,
        hbond_cutoff_angstrom: 3.5,
        metal_cutoff_angstrom: 2.8,
        ..Default::default()
    };
    let report = session.analyze(&req).unwrap();
    assert_eq!(report.analyzed_frames, 5);
    // Frame 1 rotated receptor has near-zero backbone RMSD, while ligand RMSD reflects the +2.0 A displacement!
    assert!(report.frames[1].backbone_rmsd_angstrom < 0.04);
    let lig_rmsd_1 = report.frames[1].ligand_rmsd_angstrom.unwrap();
    assert!((lig_rmsd_1 - 2.0).abs() < 0.1, "got {lig_rmsd_1}");

    // Frame 2 wrapped ligand by +80 A box -> PBC unwrapping brings ligand back to pocket (~0 A RMSD)
    assert!(report.frames[2].backbone_rmsd_angstrom < 0.04);
    let lig_rmsd_2 = report.frames[2].ligand_rmsd_angstrom.unwrap();
    assert!(lig_rmsd_2 < 0.1, "PBC unwrap failed, got {lig_rmsd_2}");

    // Frame 3 perturbed residue 318 CA should stand out in RMSF vs zero-motion residues
    let met318 = report
        .rmsf
        .iter()
        .find(|r| r.res_seq == 318)
        .expect("MET 318 RMSF");
    assert!(met318.rmsf_angstrom > 0.3, "expected >0.3 A RMSF at perturbed MET 318, got {}", met318.rmsf_angstrom);
    assert!(met318.is_pocket);

    // SASA & buried SASA populated and positive
    assert!(report.mean_sasa_angstrom2.unwrap() > 4000.0);
    assert!(report.mean_buried_sasa_angstrom2.unwrap() > 200.0);
    // H-bond occupancies populated (MET318 / THR315 / GLU286 / ASP381 with STI)
    assert!(!report.hbonds.is_empty());
    assert!(report.hbonds[0].occupancy_pct >= 60.0);

    // Verify all 3 CSV exports
    for kind in [MdExportKind::TimeSeries, MdExportKind::Rmsf, MdExportKind::Contacts] {
        let (fname, mime, bytes) = export_md_csv(&report, kind);
        assert!(fname.ends_with(".csv"));
        assert_eq!(mime, "text/csv; charset=utf-8");
        assert!(bytes.len() > 64);
    }

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn dcd_little_and_big_endian_and_multi_model_pdb_with_metal_coordination() {
    let dir = make_temp_dir("dcd_metal");
    // Synthetic metalloprotein: 3 residues (Chain A HIS 10, CYS 11, ASP 12) + 1 ligand LIG + ZN ion
    let model0 = "\
ATOM      1  N   HIS A  10       0.000   0.000   0.000  1.00  0.00           N
ATOM      2  CA  HIS A  10       1.450   0.000   0.000  1.00  0.00           C
ATOM      3  C   HIS A  10       2.050   1.380   0.000  1.00  0.00           C
ATOM      4  O   HIS A  10       1.400   2.400   0.000  1.00  0.00           O
ATOM      5  NE2 HIS A  10       4.200   0.200   0.000  1.00  0.00           N
ATOM      6  N   CYS A  11       3.350   1.420   0.000  1.00  0.00           N
ATOM      7  CA  CYS A  11       4.100   2.660   0.000  1.00  0.00           C
ATOM      8  C   CYS A  11       5.580   3.650   0.000  1.00  0.00           C
ATOM      9  O   CYS A  11       6.050   4.720   0.000  1.00  0.00           O
ATOM     10  SG  CYS A  11       6.200   2.050   0.100  1.00  0.00           S
ATOM     11  N   ASP A  12       6.300   3.550   0.000  1.00  0.00           N
ATOM     12  CA  ASP A  12       7.750   3.500   0.000  1.00  0.00           C
ATOM     13  C   ASP A  12       8.350   4.880   0.000  1.00  0.00           C
ATOM     14  O   ASP A  12       7.700   5.900   0.000  1.00  0.00           O
ATOM     15  OD1 ASP A  12       6.200   0.100   1.900  1.00  0.00           O
HETATM   16 ZN    ZN A 201       6.100   0.200   0.050  1.00  0.00          ZN
HETATM   17  C1  LIG L   1       9.200   0.200   0.100  1.00  0.00           C
HETATM   18  N1  LIG L   1       8.100   0.200   0.100  1.00  0.00           N
HETATM   19  O1  LIG L   1      10.400   0.200   0.100  1.00  0.00           O
HETATM   20  C2  LIG L   1       9.200   1.500   0.100  1.00  0.00           C
";
    let top_path = dir.join("metal.pdb");
    std::fs::write(&top_path, model0).unwrap();

    let topo = MdTopology::from_file(&top_path, true, Some("LIG")).unwrap();
    assert_eq!(topo.metal_indices.len(), 1);
    let base = topo.reference_solute_coords();

    // Frame 1 rotated rigidly + ligand N1 coordinated to ZN in frame 1 (6.1+1.9 = 8.0 -> dist 2.0 A -> coordinated!), moved far in frame 2
    let f0 = base.clone();
    let f1 = rotate_about_z_and_translate(&base, 0.5, [5.0, -3.0, 2.0]);
    let mut f2 = base.clone();
    // Move LIG.N1 away from ZN in frame 2 so LIG.N1 has ~66.7% occupancy while HIS/CYS/ASP stay 100%
    f2[17 * 3] = 12.0;

    for (tag, le) in [("le", true), ("be", false)] {
        let dcd_path = dir.join(format!("traj_{tag}.dcd"));
        {
            let mut w = BufWriter::new(File::create(&dcd_path).unwrap());
            let cell = Some([50.0f32, 90.0, 50.0, 90.0, 90.0, 50.0]);
            write_dcd(
                &mut w,
                le,
                2.0,
                &[&f0, &f1, &f2],
                &[cell, cell, cell],
            )
            .unwrap();
        }
        let session = MdSession::open_files(
            format!("md_dcd_{tag}"),
            &top_path,
            Some(&dcd_path),
            true,
            Some("LIG"),
        )
        .unwrap();
        let report = session
            .analyze(&MdAnalyzeRequest {
                session_id: format!("md_dcd_{tag}"),
                align_mode: MdAlignMode::Backbone,
                compute_sasa: false,
                ..Default::default()
            })
            .unwrap();
        assert_eq!(report.analyzed_frames, 3);
        assert!(report.frames[1].backbone_rmsd_angstrom < 1.0e-3);
        assert_eq!(report.metals.len(), 1);
        let zn = &report.metals[0];
        assert_eq!(zn.coord_numbers, vec![4, 4, 3]);
        assert!(zn.donors.iter().any(|d| d.donor_atom == "NE2" && (d.occupancy_pct - 100.0).abs() < 0.1));
        assert!(zn.donors.iter().any(|d| d.donor_atom == "N1" && (d.occupancy_pct - 66.666).abs() < 1.0));
    }

    // Multi-MODEL PDB trajectory test
    let mut multi_pdb = String::new();
    for (idx, coords) in [&f0, &f1, &f2].iter().enumerate() {
        let _ = writeln!(multi_pdb, "MODEL     {:>4}", idx + 1);
        let body = topo.emit_solute_pdb(coords).unwrap();
        for l in body.lines() {
            if l.starts_with("ATOM  ") || l.starts_with("HETATM") {
                let _ = writeln!(multi_pdb, "{l}");
            }
        }
        multi_pdb.push_str("ENDMDL\n");
    }
    let multi_path = dir.join("multi.pdb");
    std::fs::write(&multi_path, &multi_pdb).unwrap();

    let pdb_session =
        MdSession::open_files("md_multi_pdb".to_string(), &multi_path, None, true, Some("LIG"))
            .unwrap();
    assert_eq!(pdb_session.summary().frame_count, 3);
    assert_eq!(pdb_session.summary().trajectory_format, MdFormat::Pdb);
    let pdb_rep = pdb_session
        .analyze(&MdAnalyzeRequest {
            session_id: "md_multi_pdb".to_string(),
            compute_sasa: false,
            ..Default::default()
        })
        .unwrap();
    assert!(pdb_rep.frames[1].backbone_rmsd_angstrom < 0.02);

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn smoothed_frame_reduces_oscillation_jitter_and_preserves_metadata() {
    let dir = make_temp_dir("smooth_xtc");
    let (gro_text, full_topo, ref_raw) = load_2hyy_gro_and_coords();
    let gro_path = dir.join("2hyy.gro");
    std::fs::write(&gro_path, &gro_text).unwrap();

    let lig_idx = full_topo
        .solute_atoms
        .iter()
        .position(|a| a.res_name == "STI")
        .expect("STI ligand atom");

    // 7 frames with rapid +1.0 / -1.0 A ligand X oscillation around reference
    let box_mat = [80.0f32, 0.0, 0.0, 0.0, 80.0, 0.0, 0.0, 0.0, 80.0];
    let deltas = [0.0f32, 1.0, -1.0, 1.0, -1.0, 1.0, -1.0];
    let xtc_path = dir.join("smooth_osc.xtc");
    {
        let mut w = BufWriter::new(File::create(&xtc_path).unwrap());
        for (idx, &delta) in deltas.iter().enumerate() {
            let mut coords = ref_raw.clone();
            for (i, a) in full_topo.solute_atoms.iter().enumerate() {
                if a.res_name == "STI" {
                    coords[i * 3] += delta;
                }
            }
            write_xtc_frame(
                &mut w,
                (idx as i32) * 1000,
                (idx as f32) * 10.0,
                box_mat,
                &coords,
                1000.0,
            )
            .unwrap();
        }
    }

    let session = MdSession::open_files(
        "md_smooth_test".to_string(),
        &gro_path,
        Some(&xtc_path),
        true,
        Some("STI"),
    )
    .unwrap();

    // Window 0 matches unsmoothed read_frame_packet
    let p_raw = session.read_frame_packet(3, MdAlignMode::Backbone, 11).unwrap();
    let p_w0 = session
        .read_frame_packet_smoothed(3, MdAlignMode::Backbone, 0, 11)
        .unwrap();
    let d_raw = decode_trajectory_frame(&p_raw).unwrap();
    let d_w0 = decode_trajectory_frame(&p_w0).unwrap();
    assert_eq!(d_w0.coords, d_raw.coords);

    // Window 2 averages frames [1..=5] -> (+1 -1 +1 -1 +1)/5 = +0.20 A amplitude (down from 1.00 A)
    let p_w2 = session
        .read_frame_packet_smoothed(3, MdAlignMode::Backbone, 2, 22)
        .unwrap();
    let d_w2 = decode_trajectory_frame(&p_w2).unwrap();
    assert_eq!(d_w2.header.request_id, 22);
    assert_eq!(d_w2.frame_index, 3);
    assert_eq!(d_w2.total_frames, 7);
    assert_eq!(d_w2.step, 3000);
    assert!((d_w2.time_ps - 30.0).abs() < 1.0e-3);
    assert_eq!(d_w2.atom_count as usize, session.summary().solute_atoms);

    let unsmoothed_dev = (d_w0.coords[lig_idx * 3] - ref_raw[lig_idx * 3]).abs();
    let smoothed_dev = (d_w2.coords[lig_idx * 3] - ref_raw[lig_idx * 3]).abs();
    assert!(
        unsmoothed_dev > 0.85,
        "expected ~1.0 A unsmoothed deviation, got {unsmoothed_dev}"
    );
    assert!(
        smoothed_dev < 0.45,
        "expected smoothed window=2 deviation < 0.45 A, got {smoothed_dev}"
    );

    // Adjacent reads exercise PreparedFrameCache cleanly
    for idx in [2usize, 3, 4] {
        let pkt = session
            .read_frame_packet_smoothed(idx, MdAlignMode::Backbone, 2, 99)
            .unwrap();
        let dec = decode_trajectory_frame(&pkt).unwrap();
        assert_eq!(dec.frame_index as usize, idx);
        assert!(dec.coords.iter().all(|v| v.is_finite()));
    }

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn local_md_samples_when_present() {
    let sample_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../md_sample");
    if !sample_root.is_dir() {
        return;
    }

    let mut sample_dirs: Vec<PathBuf> = std::fs::read_dir(&sample_root)
        .expect("read md_sample directory")
        .filter_map(|entry| entry.ok().map(|e| e.path()))
        .filter(|dir| dir.is_dir() && dir.join("md_pbc.gro").is_file() && dir.join("md_pbc.xtc").is_file())
        .collect();
    sample_dirs.sort();
    if sample_dirs.is_empty() {
        return;
    }

    for dir in sample_dirs {
        let name = dir
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("sample")
            .to_string();
        let gro = dir.join("md_pbc.gro");
        let xtc = dir.join("md_pbc.xtc");

        let session = MdSession::open_files(name.clone(), &gro, Some(&xtc), true, None)
            .unwrap_or_else(|e| panic!("failed opening {name}: {e}"));
        let summary = session.summary();
        assert!(
            summary.frame_count >= 10,
            "{name} expected >= 10 frames, got {}",
            summary.frame_count
        );
        assert!(
            summary.solute_atoms > 100,
            "{name} expected > 100 solute atoms, got {}",
            summary.solute_atoms
        );
        let duration_ps = summary.end_time_ps - summary.start_time_ps;

        let raw0 = session
            .trajectory
            .read_raw_frame(0)
            .expect("raw frame 0 should decode");
        assert!(raw0.coords_angstrom.iter().all(|v| v.is_finite()));

        let probe_indices = [0usize, summary.frame_count / 2, summary.frame_count - 1];
        for (req_offset, &idx) in probe_indices.iter().enumerate() {
            let bytes = session
                .read_frame_packet(idx, MdAlignMode::Backbone, (req_offset + 1) as u64)
                .unwrap_or_else(|e| panic!("{name} frame {idx} read failed: {e}"));
            let decoded = decode_trajectory_frame(&bytes)
                .unwrap_or_else(|e| panic!("{name} frame {idx} decode failed: {e}"));
            assert_eq!(decoded.header.kind, FrameKind::TrajectoryFrame);
            assert_eq!(decoded.atom_count as usize, summary.solute_atoms);
            assert_eq!(decoded.coords.len(), summary.solute_atoms * 3);
            assert!(
                decoded.coords.iter().all(|v| v.is_finite()),
                "{name} frame {idx} had non-finite coords"
            );
        }

        let report = session
            .analyze(&MdAnalyzeRequest {
                session_id: name.clone(),
                align_mode: MdAlignMode::Backbone,
                reference_frame: 0,
                stride: 10,
                start_frame: 0,
                end_frame: None,
                compute_sasa: true,
                sasa_max_samples: 20,
                hbond_cutoff_angstrom: 3.5,
                metal_cutoff_angstrom: 2.8,
                ..Default::default()
            })
            .unwrap_or_else(|e| panic!("{name} analyze failed: {e}"));

        assert!(
            report.analyzed_frames >= 2,
            "{name} expected >= 2 analyzed frames, got {}",
            report.analyzed_frames
        );
        assert!(
            report.mean_backbone_rmsd_angstrom.is_finite()
                && report.mean_backbone_rmsd_angstrom >= 0.0
        );
        assert!(report.mean_rg_angstrom.is_finite() && report.mean_rg_angstrom > 5.0);
        if let Some(lig_rmsd) = report.mean_ligand_rmsd_angstrom {
            assert!(lig_rmsd.is_finite() && lig_rmsd >= 0.0);
        }
        assert!(!report.rmsf.is_empty());
        let mean_sasa = report
            .mean_sasa_angstrom2
            .unwrap_or_else(|| panic!("{name} expected mean_sasa_angstrom2"));
        assert!(
            mean_sasa.is_finite() && mean_sasa > 500.0,
            "{name} expected > 500 A^2 SASA, got {mean_sasa}"
        );

        let metal_donors: Vec<String> = report
            .metals
            .first()
            .map(|m| {
                m.donors
                    .iter()
                    .map(|d| format!("{}.{}({:.0}%)", d.donor_label, d.donor_atom, d.occupancy_pct))
                    .collect()
            })
            .unwrap_or_default();

        if summary.frame_count >= 25 {
            let smooth_t0 = std::time::Instant::now();
            for idx in 10usize..20usize {
                let pkt = session
                    .read_frame_packet_smoothed(idx, MdAlignMode::Backbone, 5, (idx + 100) as u64)
                    .unwrap_or_else(|e| panic!("{name} smoothed frame {idx} failed: {e}"));
                let dec = decode_trajectory_frame(&pkt)
                    .unwrap_or_else(|e| panic!("{name} smoothed decode {idx} failed: {e}"));
                assert_eq!(dec.frame_index as usize, idx);
                assert_eq!(dec.atom_count as usize, summary.solute_atoms);
                assert!(dec.coords.iter().all(|v| v.is_finite()));
            }
            let smooth_ms = smooth_t0.elapsed().as_secs_f64() * 1000.0;
            println!(
                "[LOCAL MD SMOOTH] {name}: 10 frames @ smooth=5 took {smooth_ms:.1} ms ({:.2} ms/frame)",
                smooth_ms / 10.0
            );
        }

        println!(
            "[LOCAL MD] {name}: frames={} ({:.1} ns), solute_atoms={}, metal={:?}, mean_bb_rmsd={:.2} A, mean_rg={:.2} A, mean_sasa={:.0} A^2, hbonds={}, metal_donors={:?}, analyze={} ms",
            summary.frame_count,
            duration_ps / 1000.0,
            summary.solute_atoms,
            summary.metal_labels,
            report.mean_backbone_rmsd_angstrom,
            report.mean_rg_angstrom,
            mean_sasa,
            report.hbonds.len(),
            metal_donors,
            report.compute_ms
        );

        let tl = report
            .interaction_timeline
            .as_ref()
            .unwrap_or_else(|| panic!("{name} expected Maestro SID interaction_timeline"));
        assert!(
            !tl.residues.is_empty(),
            "{name} expected non-empty SID interacting residues"
        );
        assert_eq!(tl.per_frame_total_contacts.len(), report.analyzed_frames);
        let top_sid: Vec<String> = tl
            .residues
            .iter()
            .take(5)
            .map(|r| format!("{}({:.0}%:{:?})", r.residue_key, r.any_contact_pct, r.dominant_kind))
            .collect();
        println!(
            "[LOCAL MD SID] {name}: residues={}, presets={}, top={:?}",
            tl.residues.len(),
            summary.geometry_presets.len(),
            top_sid
        );

        if let Some(first_preset) = summary.geometry_presets.first() {
            let geo = session
                .compute_geometry_series(&kite_proto::MdGeometrySeriesRequest {
                    session_id: summary.session_id.clone(),
                    kind: first_preset.kind,
                    atoms: first_preset.atoms.clone(),
                    label: Some(first_preset.label.clone()),
                    align_mode: MdAlignMode::Backbone,
                    start_frame: 0,
                    end_frame: None,
                    stride: 5,
                })
                .unwrap_or_else(|e| panic!("{name} geometry series failed: {e}"));
            assert!(geo.points.len() >= 100);
            assert_eq!(geo.histogram.len(), 24);
            assert!(geo.mean.is_finite() && geo.std_dev.is_finite());
        }

        // Faz B assertions on real 100 ns trajectories: PCA/FEL, GROMOS Clustering, DCCM, DSSP
        let pca = report.pca_fel.as_ref().expect("pca_fel");
        assert!(pca.explained_variance_pct.len() >= 2);
        assert_eq!(pca.frames.len(), report.analyzed_frames);
        assert!(!pca.basins.is_empty(), "{name} expected >= 1 FEL basin");

        let cl = report.clustering.as_ref().expect("clustering");
        assert!(!cl.clusters.is_empty(), "{name} expected >= 1 GROMOS cluster");
        assert_eq!(cl.frame_cluster_ids.len(), report.analyzed_frames);

        let dccm = report.dccm.as_ref().expect("dccm");
        assert!(dccm.grid_size >= 16);
        assert_eq!(dccm.matrix.len(), dccm.grid_size * dccm.grid_size);

        let dssp = report.dssp_timeline.as_ref().expect("dssp_timeline");
        assert!(!dssp.frame_summaries.is_empty());
        assert!(
            dssp.mean_sheet_pct > 15.0,
            "{name} carbonic anhydrase β-barrel expected >15% β-sheet, got {:.1}%",
            dssp.mean_sheet_pct
        );

        // Faz C assertions: Built-in Vina Empirical binding energy & Multi-MODEL medoids PDB
        let energy = session
            .compute_binding_energy_builtin(&kite_proto::MdBindingEnergyRequest {
                session_id: summary.session_id.clone(),
                engine: kite_proto::MdBindingScoreEngine::BuiltInVinaEmpirical,
                sample_count: 10,
                use_cluster_medoids: false,
                align_mode: MdAlignMode::Backbone,
            })
            .unwrap_or_else(|e| panic!("{name} binding energy failed: {e}"));
        assert_eq!(energy.points.len(), 10);
        assert!(energy.mean_kcal_mol.is_finite());

        let (mpdb_name, _mime, mpdb_bytes) = session
            .export_cluster_medoids_pdb(MdAlignMode::Backbone, 3)
            .expect("cluster medoids pdb");
        assert!(mpdb_name.ends_with("_cluster_medoids.pdb"));
        let mpdb_str = String::from_utf8(mpdb_bytes).unwrap();
        assert!(mpdb_str.contains("MODEL") && mpdb_str.contains("ENDMDL"));

        println!(
            "[LOCAL MD FAZ B+C] {name}: PC1={:.1}%, PC2={:.1}%, basins={}, clusters={} (top={:.1}%), DSSP(H={:.1}%/E={:.1}%), Vina={:.2}±{:.2} kcal/mol ({} ms)",
            pca.explained_variance_pct[0],
            pca.explained_variance_pct[1],
            pca.basins.len(),
            cl.clusters.len(),
            cl.clusters[0].population_pct,
            dssp.mean_helix_pct,
            dssp.mean_sheet_pct,
            energy.mean_kcal_mol,
            energy.std_kcal_mol,
            energy.compute_ms
        );
    }
}

#[test]
fn faz_b_and_c_pca_clustering_dccm_dssp_edr_xvg_compare_and_pocket_waters() {
    // 1. Test GROMACS .xvg parser
    let xvg = "\
# GROMACS energy output
@ xaxis label \"Time (ps)\"
@ yaxis label \"kJ/mol\"
@ s0 legend \"Potential\"
@ s1 legend \"Temperature\"
0.0   -450120.5  298.2
10.0  -451010.2  300.4
20.0  -450500.0  301.1
";
    let thermo = kite_md::parse_gromacs_xvg("energy.xvg", xvg).expect("parse xvg");
    assert_eq!(thermo.format, "xvg");
    assert_eq!(thermo.frame_count, 3);
    assert_eq!(thermo.series.len(), 2);
    assert_eq!(thermo.series[0].name, "Potential");
    assert!((thermo.series[1].mean - 299.9).abs() < 0.2);

    // 2. Test multi-replica / Apo-vs-Holo comparison + ΔRMSF
    let make_report = |sid: &str, rmsd_off: f32, rmsf_vals: [f32; 3]| kite_proto::MdAnalysisReport {
        session_id: sid.to_string(),
        align_mode: MdAlignMode::Ca,
        reference_frame: 0,
        analyzed_frames: 3,
        total_frames: 3,
        stride: 1,
        mean_backbone_rmsd_angstrom: 1.0 + rmsd_off,
        max_backbone_rmsd_angstrom: 1.5 + rmsd_off,
        mean_ligand_rmsd_angstrom: None,
        max_ligand_rmsd_angstrom: None,
        mean_rg_angstrom: 16.0,
        mean_sasa_angstrom2: Some(12000.0),
        mean_buried_sasa_angstrom2: None,
        compute_ms: 10,
        frames: vec![
            kite_proto::MdFrameMetricPoint {
                frame_index: 0,
                step: 0,
                time_ps: 0.0,
                backbone_rmsd_angstrom: 0.5 + rmsd_off,
                ligand_rmsd_angstrom: None,
                rg_angstrom: 15.8,
                total_sasa_angstrom2: None,
                buried_sasa_angstrom2: None,
                hbond_count: 1,
                metal_coord_count: 0,
            },
            kite_proto::MdFrameMetricPoint {
                frame_index: 1,
                step: 100,
                time_ps: 50.0,
                backbone_rmsd_angstrom: 1.0 + rmsd_off,
                ligand_rmsd_angstrom: None,
                rg_angstrom: 16.0,
                total_sasa_angstrom2: None,
                buried_sasa_angstrom2: None,
                hbond_count: 2,
                metal_coord_count: 0,
            },
            kite_proto::MdFrameMetricPoint {
                frame_index: 2,
                step: 200,
                time_ps: 100.0,
                backbone_rmsd_angstrom: 1.5 + rmsd_off,
                ligand_rmsd_angstrom: None,
                rg_angstrom: 16.2,
                total_sasa_angstrom2: None,
                buried_sasa_angstrom2: None,
                hbond_count: 2,
                metal_coord_count: 0,
            },
        ],
        rmsf: (0..3)
            .map(|i| kite_proto::MdRmsfPoint {
                chain: "A".to_string(),
                res_seq: (i as i32) + 10,
                res_name: "ALA".to_string(),
                code1: "A".to_string(),
                rmsf_angstrom: rmsf_vals[i],
                is_pocket: i == 1,
            })
            .collect(),
        hbonds: Vec::new(),
        metals: Vec::new(),
        interaction_timeline: None,
        pca_fel: None,
        clustering: None,
        dccm: None,
        dssp_timeline: None,
        start_frame: None,
        end_frame: None,
        compute_sasa: None,
        sasa_max_samples: None,
        hbond_cutoff_angstrom: None,
        metal_cutoff_angstrom: None,
        cluster_cutoff_angstrom: None,
        fel_temperature_k: None,
        report_revision: None,
    };

    let cmp = kite_md::compare_md_reports(&kite_proto::MdComparisonRequest {
        runs: vec![
            kite_proto::MdCompareRunInput {
                run_id: "apo".to_string(),
                label: "Apo".to_string(),
                role: "apo".to_string(),
                report: make_report("apo", 0.0, [1.2, 2.0, 0.9]),
            },
            kite_proto::MdCompareRunInput {
                run_id: "holo".to_string(),
                label: "Holo".to_string(),
                role: "holo".to_string(),
                report: make_report("holo", 0.4, [1.1, 0.8, 1.3]),
            },
        ],
        base_run_id: Some("apo".to_string()),
        target_run_id: Some("holo".to_string()),
    })
    .expect("compare_md_reports");
    assert_eq!(cmp.runs.len(), 2);
    assert!(!cmp.rmsd_ensemble.is_empty());
    assert_eq!(cmp.delta_rmsf.len(), 3);
    // Pocket residue A:11 stabilized by -1.2 A upon ligand binding (0.8 - 2.0)
    assert!((cmp.delta_rmsf[1].delta_rmsf - (-1.2)).abs() < 1e-4);
    assert!(cmp.delta_rmsf[1].is_pocket);

    // 3. Test Pocket Water Retention (keep_pocket_waters_angstrom = Some(5.0))
    let pdb = "\
ATOM      1  CA  THR A 199       0.000   0.000   0.000  1.00  0.00           C
HETATM    2  C1  LIG L   1       2.000   0.000   0.000  1.00  0.00           C
HETATM    3  C2  LIG L   1       3.400   0.000   0.000  1.00  0.00           C
HETATM    4  C3  LIG L   1       4.100   1.200   0.000  1.00  0.00           C
HETATM    5  O1  LIG L   1       2.000   1.400   0.000  1.00  0.00           O
HETATM    6  O   HOH W   1       2.000   3.800   0.000  1.00  0.00           O
HETATM    7  O   HOH W   2      30.000  30.000  30.000  1.00  0.00           O
END
";
    let topo_strip = kite_md::MdTopology::from_text_with_options("w.pdb", pdb, true, Some("LIG"), None).unwrap();
    let topo_keep5 = kite_md::MdTopology::from_text_with_options("w.pdb", pdb, true, Some("LIG"), Some(5.0)).unwrap();
    assert_eq!(topo_strip.solute_atoms.len(), 5);
    assert_eq!(topo_keep5.solute_atoms.len(), 6, "near pocket water W:1 retained while bulk water W:2 stripped");
}

#[test]
fn sid_timeline_water_bridges_and_custom_geometry_cv_series() {
    // 2-frame multi-MODEL PDB with:
    //   - THR A:199 (polar OG1 -> H-bond & Water Bridge)
    //   - VAL A:121 (hydrophobic CG1 -> Hydrophobic contact with LIG C1)
    //   - LIG L:1 (4 atoms N1-C1-C2-O1 for Distance, Angle & Dihedral wraparound + polar O1)
    //   - HOH W:1 (bridging water at 2.8 A from both THR199.OG1 and LIG.O1 in Frame 1, moved far in Frame 2)
    let pdb = "\
MODEL        1
ATOM      1  N   THR A 199       0.000   0.000   0.000  1.00  0.00           N
ATOM      2  CA  THR A 199       1.450   0.000   0.000  1.00  0.00           C
ATOM      3  C   THR A 199       2.000   1.400   0.000  1.00  0.00           C
ATOM      4  O   THR A 199       1.300   2.400   0.000  1.00  0.00           O
ATOM      5  OG1 THR A 199       2.000  -1.000   0.000  1.00  0.00           O
ATOM      6  CA  VAL A 121       8.000   0.000   0.000  1.00  0.00           C
ATOM      7  CG1 VAL A 121       6.500   0.000   0.000  1.00  0.00           C
HETATM    8  N1  LIG L   1       2.000  -3.800   0.000  1.00  0.00           N
HETATM    9  C1  LIG L   1       3.400  -3.800   0.000  1.00  0.00           C
HETATM   10  C2  LIG L   1       4.100  -2.500   0.000  1.00  0.00           C
HETATM   11  C3  LIG L   1       5.500  -2.200   0.000  1.00  0.00           C
HETATM   12  O1  LIG L   1       4.100  -2.500   1.400  1.00  0.00           O
HETATM   13  O   HOH W   1       3.400  -0.500   1.400  1.00  0.00           O
ENDMDL
MODEL        2
ATOM      1  N   THR A 199       0.000   0.000   0.000  1.00  0.00           N
ATOM      2  CA  THR A 199       1.450   0.000   0.000  1.00  0.00           C
ATOM      3  C   THR A 199       2.000   1.400   0.000  1.00  0.00           C
ATOM      4  O   THR A 199       1.300   2.400   0.000  1.00  0.00           O
ATOM      5  OG1 THR A 199       2.000  -1.000   0.000  1.00  0.00           O
ATOM      6  CA  VAL A 121       8.000   0.000   0.000  1.00  0.00           C
ATOM      7  CG1 VAL A 121       6.500   0.000   0.000  1.00  0.00           C
HETATM    8  N1  LIG L   1       2.000  -3.800   0.000  1.00  0.00           N
HETATM    9  C1  LIG L   1       3.400  -3.800   0.000  1.00  0.00           C
HETATM   10  C2  LIG L   1       4.100  -2.500   0.000  1.00  0.00           C
HETATM   11  C3  LIG L   1       5.500  -2.200   0.000  1.00  0.00           C
HETATM   12  O1  LIG L   1       4.100  -2.500  -1.400  1.00  0.00           O
HETATM   13  O   HOH W   1      25.000  25.000  25.000  1.00  0.00           O
ENDMDL
";
    // Note strip_solvent=true STILL tracks water bridges from raw frame water oxygens!
    let sess = MdSession::open_memory(
        "md_sid_cv".to_string(),
        "bridge.pdb",
        pdb,
        None,
        None,
        true,
        Some("LIG"),
    )
    .expect("open_memory");
    let summary = sess.summary();
    assert!(summary.has_solvent_waters);
    assert!(!summary.geometry_presets.is_empty());

    let report = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "md_sid_cv".to_string(),
            align_mode: MdAlignMode::None,
            compute_sasa: false,
            ..Default::default()
        })
        .expect("analyze");
    let tl = report.interaction_timeline.as_ref().expect("SID timeline");
    assert!(tl.water_bridge_enabled);
    let thr = tl
        .residues
        .iter()
        .find(|r| r.residue_key == "A:199")
        .expect("THR199 in SID");
    assert!((thr.hbond_pct - 100.0).abs() < 1e-3, "THR199 H-bond 100%");
    assert!(
        (thr.water_bridge_pct - 50.0).abs() < 1e-3,
        "THR199 water bridge active in 1/2 frames (50%), got {}",
        thr.water_bridge_pct
    );
    let val = tl
        .residues
        .iter()
        .find(|r| r.residue_key == "A:121")
        .expect("VAL121 hydrophobic in SID");
    assert!((val.hydrophobic_pct - 100.0).abs() < 1e-3);

    // Export InteractionTimeline CSV
    let (fname, _mime, csv_bytes) = export_md_csv(&report, MdExportKind::InteractionTimeline);
    assert!(fname.ends_with("_interaction_timeline.csv"));
    let csv_txt = String::from_utf8(csv_bytes).unwrap();
    assert!(csv_txt.contains("A:199") && csv_txt.contains("water_bridge_pct"));

    // Custom Distance series: THR199:OG1 <-> LIG:N1 = exact 2.80 A in both frames
    let dist_rep = sess
        .compute_geometry_series(&kite_proto::MdGeometrySeriesRequest {
            session_id: "md_sid_cv".to_string(),
            kind: kite_proto::MdGeometryKind::Distance,
            atoms: vec![
                kite_proto::MdAtomSelector {
                    chain: Some("A".to_string()),
                    res_seq: Some(199),
                    atom_name: Some("OG1".to_string()),
                    ..Default::default()
                },
                kite_proto::MdAtomSelector {
                    res_name: Some("LIG".to_string()),
                    atom_name: Some("N1".to_string()),
                    ..Default::default()
                },
            ],
            label: Some("THR199-LIG".to_string()),
            align_mode: MdAlignMode::None,
            start_frame: 0,
            end_frame: None,
            stride: 1,
        })
        .expect("distance series");
    assert_eq!(dist_rep.points.len(), 2);
    assert!((dist_rep.mean - 2.8).abs() < 1e-3, "got {}", dist_rep.mean);
    assert_eq!(dist_rep.histogram.len(), 24);

    // Custom Dihedral series: LIG N1-C1-C2-O1 flips from +90 deg to -90 deg
    let dih_rep = sess
        .compute_geometry_series(&kite_proto::MdGeometrySeriesRequest {
            session_id: "md_sid_cv".to_string(),
            kind: kite_proto::MdGeometryKind::Dihedral,
            atoms: ["N1", "C1", "C2", "O1"]
                .into_iter()
                .map(|a| kite_proto::MdAtomSelector {
                    res_name: Some("LIG".to_string()),
                    atom_name: Some(a.to_string()),
                    ..Default::default()
                })
                .collect(),
            label: None,
            align_mode: MdAlignMode::None,
            start_frame: 0,
            end_frame: None,
            stride: 1,
        })
        .expect("dihedral series");
    assert_eq!(dih_rep.points.len(), 2);
    assert!((dih_rep.points[0].value.abs() - 90.0).abs() < 2.0);
    assert!((dih_rep.points[0].value + dih_rep.points[1].value).abs() < 2.0);
}

#[test]
fn ks08_ca1_triclinic_ligand_rmsd_eliminates_98a_imaging_artifact() {
    let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    let root = manifest_dir.parent().unwrap().parent().unwrap();
    let sample_dir = root.join("md_sample").join("CA1_comp1_2foy_Rep2");
    let gro = sample_dir.join("md_pbc.gro");
    let xtc = sample_dir.join("md_pbc.xtc");
    if !gro.is_file() || !xtc.is_file() {
        return;
    }

    let sess = MdSession::open_files(
        "ks08_ca1".to_string(),
        &gro,
        Some(&xtc),
        true,
        None,
    )
    .expect("open CA1 sample");
    let report = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "ks08_ca1".to_string(),
            align_mode: MdAlignMode::Backbone,
            reference_frame: 0,
            stride: 1,
            start_frame: 0,
            end_frame: None,
            compute_sasa: false,
            compute_advanced_dynamics: false,
            ..Default::default()
        })
        .expect("analyze CA1");

    assert_eq!(report.analyzed_frames, 1001);
    let f682 = report.frames[682]
        .ligand_rmsd_angstrom
        .expect("frame 682 ligand RMSD");
    let f784 = report.frames[784]
        .ligand_rmsd_angstrom
        .expect("frame 784 ligand RMSD");
    let max_lig = report
        .frames
        .iter()
        .filter_map(|f| f.ligand_rmsd_angstrom)
        .fold(0.0_f32, f32::max);
    let mean_lig = report.mean_ligand_rmsd_angstrom.expect("mean ligand RMSD");

    println!(
        "[KS-08 CA1] frame682={f682:.4} A (was 98.4889 A artifact), frame784={f784:.4} A, max={max_lig:.4} A, mean={mean_lig:.4} A"
    );

    // Frame 682 must match Wigner-Seitz nearest image (~47.68 A), NOT the naive-rounding 98.49 A jump!
    assert!(
        (f682 - 47.68).abs() < 0.5,
        "expected frame 682 ligand RMSD ~47.68 A, got {f682:.4} A"
    );
    // Genuine ligand unbinding into solvent (~56.91 A peak at frame 784, mean ~19.73 A) must be preserved un-clamped!
    assert!(
        (f784 - 56.91).abs() < 0.5,
        "expected genuine unbinding peak at frame 784 ~56.91 A, got {f784:.4} A"
    );
    assert!(
        (max_lig - 56.91).abs() < 0.5,
        "expected true max ligand RMSD ~56.91 A, got {max_lig:.4} A"
    );
    assert!(
        (mean_lig - 19.73).abs() < 0.5,
        "expected mean ligand RMSD ~19.73 A, got {mean_lig:.4} A"
    );
}

#[test]
fn ks26_ca1_player_analysis_csv_and_independent_reference_rg_match_across_all_1001_frames() {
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

    let sess = MdSession::open_files(
        "ks26_ca1".to_string(),
        &gro,
        Some(&xtc),
        true,
        None,
    )
    .expect("open CA1 sample");

    // 1) Read player frames BEFORE running analysis (verifies playback Rg is mass-weighted even pre-analysis!)
    let key_frames = [0usize, 242, 682, 784];
    let mut pre_analysis_player_rg = Vec::with_capacity(key_frames.len());
    for &idx in &key_frames {
        let pf = sess
            .read_prepared_frame(idx, MdAlignMode::Backbone)
            .expect("read pre-analysis frame");
        let rg = pf.rg_angstrom.expect("pre-analysis player Rg must be Some");
        pre_analysis_player_rg.push((idx, rg));
    }

    // 2) Run full 1001-frame analysis
    let report = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "ks26_ca1".to_string(),
            align_mode: MdAlignMode::Backbone,
            reference_frame: 0,
            stride: 1,
            start_frame: 0,
            end_frame: None,
            compute_sasa: false,
            compute_advanced_dynamics: false,
            ..Default::default()
        })
        .expect("analyze CA1");
    assert_eq!(report.frames.len(), 1001);

    // 3) Compare ALL 1001 raw frames between MdSession::read_prepared_frame and analyze_trajectory!
    let mut max_abs_diff = 0.0_f64;
    for (idx, frame_row) in report.frames.iter().enumerate() {
        let pf = sess
            .read_prepared_frame(idx, MdAlignMode::Backbone)
            .expect("read frame");
        let player_rg = pf.rg_angstrom.expect("player Rg");
        let analysis_rg = frame_row.rg_angstrom;
        let diff = (f64::from(player_rg) - f64::from(analysis_rg)).abs();
        if diff > max_abs_diff {
            max_abs_diff = diff;
        }
        assert!(
            diff < 1e-4,
            "frame {idx}: player Rg ({player_rg:.6}) vs analysis Rg ({analysis_rg:.6}) diff={diff:.6e}"
        );
    }

    // 4) Independent mass-weighted Rg calculation from raw unwrapped protein coordinates + CSV check
    let (_csv_name, _mime, csv_bytes) =
        kite_md::export_md_csv(&report, kite_proto::MdExportKind::TimeSeries);
    let csv_text = String::from_utf8(csv_bytes).expect("utf8 csv");
    let csv_lines: Vec<&str> = csv_text.lines().collect();
    assert_eq!(csv_lines.len(), 1002); // header + 1001 frames
    let rg_col_idx = csv_lines[0]
        .split(',')
        .position(|h| h.trim().eq_ignore_ascii_case("rg_angstrom"))
        .expect("rg_angstrom header column in time-series CSV");

    for &(idx, pre_rg) in &pre_analysis_player_rg {
        let pf = sess
            .read_prepared_frame(idx, MdAlignMode::Backbone)
            .expect("read key frame");
        let analysis_rg = report.frames[idx].rg_angstrom;
        assert!((f64::from(pre_rg) - f64::from(analysis_rg)).abs() < 1e-6);

        // Independent mass-weighted Rg recomputed directly here without calling compute_mass_weighted_rg_subset
        let mut com = [0.0_f64; 3];
        let mut total_m = 0.0_f64;
        for &ai in &sess.topology.protein_indices {
            let m = kite_md::analysis::atomic_mass_amu(&sess.topology.solute_atoms[ai].elem);
            let o = ai * 3;
            com[0] += m * f64::from(pf.coords_angstrom[o]);
            com[1] += m * f64::from(pf.coords_angstrom[o + 1]);
            com[2] += m * f64::from(pf.coords_angstrom[o + 2]);
            total_m += m;
        }
        com[0] /= total_m;
        com[1] /= total_m;
        com[2] /= total_m;
        let mut mr2 = 0.0_f64;
        for &ai in &sess.topology.protein_indices {
            let m = kite_md::analysis::atomic_mass_amu(&sess.topology.solute_atoms[ai].elem);
            let o = ai * 3;
            let dx = f64::from(pf.coords_angstrom[o]) - com[0];
            let dy = f64::from(pf.coords_angstrom[o + 1]) - com[1];
            let dz = f64::from(pf.coords_angstrom[o + 2]) - com[2];
            mr2 += m * (dx * dx + dy * dy + dz * dz);
        }
        let indep_rg = (mr2 / total_m).sqrt();
        assert!(
            (f64::from(pre_rg) - indep_rg).abs() < 1e-5,
            "frame {idx}: player={pre_rg:.6} vs independent={indep_rg:.6}"
        );

        // Verify CSV column matches to full exported precision
        let cols: Vec<&str> = csv_lines[idx + 1].split(',').collect();
        let csv_rg: f64 = cols[rg_col_idx].parse().expect("parse CSV rg column");
        assert!(
            (csv_rg - indep_rg).abs() < 1e-4,
            "frame {idx}: CSV={csv_rg:.6} vs independent={indep_rg:.6}"
        );
        println!(
            "[KS-26 CA1] frame={} (display {}) pre_player={:.6} analysis={:.6} indep={:.6} csv={:.6} disp={:.2}",
            idx,
            idx + 1,
            pre_rg,
            analysis_rg,
            indep_rg,
            csv_rg,
            pre_rg
        );
    }
    println!("[KS-26 CA1] ALL 1001 frames max_abs_diff={max_abs_diff:.8} A");
}

#[test]
fn ks27_ks28_ks29_md_reference_frame_sparse_stride_and_range_validation() {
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

    let sess = MdSession::open_files("ks27_ca1".to_string(), &gro, Some(&xtc), true, None)
        .expect("open CA1 sample");

    // 1) KS-29: Invalid ranges & parameters MUST be rejected with explicit errors and MUST clear stale report
    let invalid_cases = [
        ("inverted 300..200", MdAnalyzeRequest { session_id: "ks27_ca1".into(), start_frame: 300, end_frame: Some(200), stride: 1, ..Default::default() }),
        ("empty 0..0", MdAnalyzeRequest { session_id: "ks27_ca1".into(), start_frame: 0, end_frame: Some(0), stride: 1, ..Default::default() }),
        ("out-of-range 1250..2000", MdAnalyzeRequest { session_id: "ks27_ca1".into(), start_frame: 1250, end_frame: Some(2000), stride: 1, ..Default::default() }),
        ("end > frame_count", MdAnalyzeRequest { session_id: "ks27_ca1".into(), start_frame: 0, end_frame: Some(1002), stride: 1, ..Default::default() }),
        ("ref out of bounds 5000", MdAnalyzeRequest { session_id: "ks27_ca1".into(), reference_frame: 5000, start_frame: 0, end_frame: Some(10), stride: 1, ..Default::default() }),
        ("stride 0", MdAnalyzeRequest { session_id: "ks27_ca1".into(), start_frame: 0, end_frame: Some(10), stride: 0, ..Default::default() }),
    ];
    for (label, req) in invalid_cases {
        let err = sess.analyze(&req).expect_err(&format!("KS-29 must reject {label}"));
        assert!(
            !err.to_string().is_empty(),
            "empty error message for {label}"
        );
        assert!(
            sess.last_report().is_none(),
            "KS-29 stale report must be cleared after failed {label}"
        );
    }

    // Valid boundary cases: [0, 1) -> 1 frame, [1000, 1001) -> 1 frame
    let b0 = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "ks27_ca1".into(),
            align_mode: MdAlignMode::Backbone,
            reference_frame: 0,
            start_frame: 0,
            end_frame: Some(1),
            stride: 1,
            compute_sasa: false,
            compute_advanced_dynamics: false,
            ..Default::default()
        })
        .expect("[0, 1) valid");
    assert_eq!(b0.frames.len(), 1);
    assert_eq!(b0.frames[0].frame_index, 0);
    assert!(b0.frames[0].backbone_rmsd_angstrom.abs() < 1e-5);

    let b_last = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "ks27_ca1".into(),
            align_mode: MdAlignMode::Backbone,
            reference_frame: 1000,
            start_frame: 1000,
            end_frame: Some(1001),
            stride: 1,
            compute_sasa: false,
            compute_advanced_dynamics: false,
            ..Default::default()
        })
        .expect("[1000, 1001) valid");
    assert_eq!(b_last.frames.len(), 1);
    assert_eq!(b_last.frames[0].frame_index, 1000);
    assert!(b_last.frames[0].backbone_rmsd_angstrom.abs() < 1e-5);

    // 2) KS-27 + KS-28: Analyze [200, 300) with Ref 242 under Stride 1 and Stride 2
    let rep_s1 = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "ks27_ca1".into(),
            align_mode: MdAlignMode::Backbone,
            reference_frame: 242,
            start_frame: 200,
            end_frame: Some(300),
            stride: 1,
            compute_sasa: false,
            compute_advanced_dynamics: false,
            ..Default::default()
        })
        .expect("Ref 242 Stride 1");
    assert_eq!(rep_s1.frames.len(), 100);
    assert_eq!(sess.active_reference_frame(), 242);

    let rep_s2 = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "ks27_ca1".into(),
            align_mode: MdAlignMode::Backbone,
            reference_frame: 242,
            start_frame: 200,
            end_frame: Some(300),
            stride: 2,
            compute_sasa: false,
            compute_advanced_dynamics: false,
            ..Default::default()
        })
        .expect("Ref 242 Stride 2");
    assert_eq!(rep_s2.frames.len(), 50);

    // Independent coordinate RMSD check (WITHOUT calling production compute_rmsd_subset)
    let f_ref = sess
        .read_prepared_frame(242, MdAlignMode::Backbone)
        .expect("read ref frame 242");
    assert_eq!(f_ref.reference_frame, 242);
    assert!(
        f_ref.rmsd_angstrom.unwrap().abs() < 1e-5,
        "KS-27: player RMSD at selected reference frame 242 must be 0.0000 A, got {:?}",
        f_ref.rmsd_angstrom
    );
    assert!(
        f_ref.ligand_rmsd_angstrom.unwrap().abs() < 1e-5,
        "KS-28: player ligand RMSD at ref 242 must be 0.0000 A, got {:?}",
        f_ref.ligand_rmsd_angstrom
    );

    // Compare skipped Stride-2 frames (241, 243) and sampled frames (240, 242, 244) against Stride-1 truth & independent RMSD!
    for idx in 240usize..=244 {
        let s1_row = rep_s1
            .frames
            .iter()
            .find(|r| r.frame_index == idx)
            .expect("stride 1 row");
        let pkt = sess
            .read_frame_packet_smoothed_for_ref(idx, MdAlignMode::Backbone, 0, Some(242), 77)
            .expect("encode frame packet");
        let dec = kite_proto::decode_trajectory_frame(&pkt).expect("decode frame packet");
        assert_eq!(dec.reference_frame, 242);
        let bb_pkt = dec.rmsd_angstrom.expect("packet bb rmsd");
        let lig_pkt = dec.ligand_rmsd_angstrom.expect("packet lig rmsd");
        assert!(
            (bb_pkt - s1_row.backbone_rmsd_angstrom).abs() < 1e-4,
            "frame {idx}: packet bb={bb_pkt:.5} vs Stride-1={:.5}",
            s1_row.backbone_rmsd_angstrom
        );
        assert!(
            (lig_pkt - s1_row.ligand_rmsd_angstrom.unwrap()).abs() < 1e-4,
            "frame {idx}: packet lig={lig_pkt:.5} vs Stride-1={:.5}",
            s1_row.ligand_rmsd_angstrom.unwrap()
        );

        // Independent Euclidean RMSD from aligned coordinates against reference frame 242 coordinates
        let mut bb_sq = 0.0_f64;
        for &ai in &sess.topology.backbone_indices {
            let o = ai * 3;
            let dx = f64::from(dec.coords[o]) - f64::from(f_ref.coords_angstrom[o]);
            let dy = f64::from(dec.coords[o + 1]) - f64::from(f_ref.coords_angstrom[o + 1]);
            let dz = f64::from(dec.coords[o + 2]) - f64::from(f_ref.coords_angstrom[o + 2]);
            bb_sq += dx * dx + dy * dy + dz * dz;
        }
        let indep_bb = (bb_sq / sess.topology.backbone_indices.len() as f64).sqrt();
        assert!(
            (f64::from(bb_pkt) - indep_bb).abs() < 1e-4,
            "frame {idx}: indep bb={indep_bb:.5} vs packet bb={bb_pkt:.5}"
        );

        let mut lig_sq = 0.0_f64;
        for &ai in &sess.topology.ligand_indices {
            let o = ai * 3;
            let dx = f64::from(dec.coords[o]) - f64::from(f_ref.coords_angstrom[o]);
            let dy = f64::from(dec.coords[o + 1]) - f64::from(f_ref.coords_angstrom[o + 1]);
            let dz = f64::from(dec.coords[o + 2]) - f64::from(f_ref.coords_angstrom[o + 2]);
            lig_sq += dx * dx + dy * dy + dz * dz;
        }
        let indep_lig = (lig_sq / sess.topology.ligand_indices.len() as f64).sqrt();
        assert!(
            (f64::from(lig_pkt) - indep_lig).abs() < 1e-4,
            "frame {idx}: indep lig={indep_lig:.5} vs packet lig={lig_pkt:.5}"
        );
    }

    // 3) KS-27: Switching reference back 242 -> 0 AND checking Ca / None align modes + out-of-range valid reference
    let rep_out_ref = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "ks27_ca1".into(),
            align_mode: MdAlignMode::Ca,
            reference_frame: 242,
            start_frame: 0,
            end_frame: Some(20),
            stride: 5,
            compute_sasa: false,
            compute_advanced_dynamics: false,
            ..Default::default()
        })
        .expect("Ref 242 outside [0, 20) valid");
    assert_eq!(rep_out_ref.reference_frame, 242);
    assert_eq!(rep_out_ref.frames.len(), 4);
    let f0_ca = sess
        .read_prepared_frame_for_ref(0, MdAlignMode::Ca, Some(242))
        .expect("frame 0 Ca ref 242");
    assert!((f0_ca.rmsd_angstrom.unwrap() - rep_out_ref.frames[0].backbone_rmsd_angstrom).abs() < 1e-4);

    // Unaligned mode matches analysis unaligned mode
    let rep_none = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "ks27_ca1".into(),
            align_mode: MdAlignMode::None,
            reference_frame: 0,
            start_frame: 0,
            end_frame: Some(5),
            stride: 1,
            compute_sasa: false,
            compute_advanced_dynamics: false,
            ..Default::default()
        })
        .expect("Ref 0 Unaligned");
    assert_eq!(sess.active_reference_frame(), 0);
    let f0_back = sess
        .read_prepared_frame(0, MdAlignMode::None)
        .expect("frame 0 ref 0");
    assert!(f0_back.rmsd_angstrom.unwrap().abs() < 1e-5);
    let f4_none = sess
        .read_prepared_frame(4, MdAlignMode::None)
        .expect("frame 4 unaligned ref 0");
    assert!((f4_none.rmsd_angstrom.unwrap() - rep_none.frames[4].backbone_rmsd_angstrom).abs() < 1e-4);
}

#[test]
fn ks36_md_analysis_rejects_out_of_range_and_nonfinite_params() {
    let base = || MdAnalyzeRequest {
        session_id: "ks36_test".into(),
        align_mode: MdAlignMode::Backbone,
        reference_frame: 242,
        start_frame: 200,
        end_frame: Some(300),
        stride: 2,
        compute_sasa: true,
        sasa_max_samples: 40,
        hbond_cutoff_angstrom: 3.5,
        metal_cutoff_angstrom: 2.8,
        compute_advanced_dynamics: true,
        cluster_cutoff_angstrom: 1.5,
        fel_temperature_k: 300.0,
    };

    // Exact inclusive lower & upper bounds AND scientific intermediate (298 K) must pass
    let mut low = base();
    low.hbond_cutoff_angstrom = 2.0;
    low.metal_cutoff_angstrom = 1.8;
    low.fel_temperature_k = 50.0;
    low.cluster_cutoff_angstrom = 0.2;
    low.sasa_max_samples = 5;
    assert!(kite_md::analysis::validate_analysis_request(1001, &low).is_ok());

    let mut high = base();
    high.hbond_cutoff_angstrom = 6.0;
    high.metal_cutoff_angstrom = 4.5;
    high.fel_temperature_k = 1000.0;
    high.cluster_cutoff_angstrom = 10.0;
    high.sasa_max_samples = 500;
    assert!(kite_md::analysis::validate_analysis_request(1001, &high).is_ok());

    let mut mid298 = base();
    mid298.fel_temperature_k = 298.0;
    assert!(kite_md::analysis::validate_analysis_request(1001, &mid298).is_ok());

    // Out-of-bounds, zero, negative, and NaN/Infinity values MUST fail with field name in error
    let cases: Vec<(&str, MdAnalyzeRequest)> = vec![
        ("hbond_cutoff_angstrom", { let mut r = base(); r.hbond_cutoff_angstrom = -1.0; r }),
        ("hbond_cutoff_angstrom", { let mut r = base(); r.hbond_cutoff_angstrom = 0.0; r }),
        ("hbond_cutoff_angstrom", { let mut r = base(); r.hbond_cutoff_angstrom = 1.99; r }),
        ("hbond_cutoff_angstrom", { let mut r = base(); r.hbond_cutoff_angstrom = 6.01; r }),
        ("hbond_cutoff_angstrom", { let mut r = base(); r.hbond_cutoff_angstrom = f32::NAN; r }),
        ("metal_cutoff_angstrom", { let mut r = base(); r.metal_cutoff_angstrom = -2.0; r }),
        ("metal_cutoff_angstrom", { let mut r = base(); r.metal_cutoff_angstrom = 1.79; r }),
        ("metal_cutoff_angstrom", { let mut r = base(); r.metal_cutoff_angstrom = 4.51; r }),
        ("metal_cutoff_angstrom", { let mut r = base(); r.metal_cutoff_angstrom = f32::INFINITY; r }),
        ("fel_temperature_k", { let mut r = base(); r.fel_temperature_k = -5.0; r }),
        ("fel_temperature_k", { let mut r = base(); r.fel_temperature_k = 0.0; r }),
        ("fel_temperature_k", { let mut r = base(); r.fel_temperature_k = 49.9; r }),
        ("fel_temperature_k", { let mut r = base(); r.fel_temperature_k = 1000.1; r }),
        ("fel_temperature_k", { let mut r = base(); r.fel_temperature_k = f32::NAN; r }),
        ("cluster_cutoff_angstrom", { let mut r = base(); r.cluster_cutoff_angstrom = -3.0; r }),
        ("cluster_cutoff_angstrom", { let mut r = base(); r.cluster_cutoff_angstrom = 0.19; r }),
        ("cluster_cutoff_angstrom", { let mut r = base(); r.cluster_cutoff_angstrom = 10.01; r }),
        ("cluster_cutoff_angstrom", { let mut r = base(); r.cluster_cutoff_angstrom = f32::NEG_INFINITY; r }),
        ("sasa_max_samples", { let mut r = base(); r.sasa_max_samples = 0; r }),
        ("sasa_max_samples", { let mut r = base(); r.sasa_max_samples = 4; r }),
        ("sasa_max_samples", { let mut r = base(); r.sasa_max_samples = 501; r }),
    ];
    for (field, req) in cases {
        let err = kite_md::analysis::validate_analysis_request(1001, &req)
            .expect_err(&format!("KS-36: expected validation error for {field}: {req:?}"));
        assert!(
            err.to_string().contains(field),
            "KS-36: error message must name field {field}, got: {err}"
        );
    }

    // Real CA1 trajectory check: FEL -5 K must be rejected BEFORE expensive work and clear last_report!
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../../md_sample/CA1_comp1_2foy_Rep2");
    if dir.join("md_pbc.gro").exists() && dir.join("md_pbc.xtc").exists() {
        let sess = MdSession::open_files(
            "ks36_ca1".into(),
            &dir.join("md_pbc.gro"),
            Some(&dir.join("md_pbc.xtc")),
            true,
            None,
        )
        .expect("open CA1");

        let ok_rep = sess.analyze(&base()).expect("valid CA1 defaults");
        assert_eq!(ok_rep.analyzed_frames, 50);
        assert_eq!(ok_rep.pca_fel.as_ref().unwrap().temperature_k, 300.0);
        assert_eq!(ok_rep.fel_temperature_k, Some(300.0));
        assert_eq!(ok_rep.hbond_cutoff_angstrom, Some(3.5));
        assert_eq!(ok_rep.metal_cutoff_angstrom, Some(2.8));
        assert_eq!(ok_rep.cluster_cutoff_angstrom, Some(1.5));
        assert_eq!(ok_rep.sasa_max_samples, Some(40));

        let mut phys_298 = base();
        phys_298.fel_temperature_k = 298.0;
        let rep_298 = sess.analyze(&phys_298).expect("298 K physiological temperature must pass");
        assert_eq!(rep_298.fel_temperature_k, Some(298.0));
        assert_eq!(rep_298.pca_fel.as_ref().unwrap().temperature_k, 298.0);

        let mut bad_temp = base();
        bad_temp.fel_temperature_k = -5.0;
        let err = sess.analyze(&bad_temp).expect_err("FEL -5 K must be rejected by Rust");
        assert!(err.to_string().contains("fel_temperature_k"));
        assert!(sess.last_report().is_none(), "failed analysis clears stale cached report");
    }
}
