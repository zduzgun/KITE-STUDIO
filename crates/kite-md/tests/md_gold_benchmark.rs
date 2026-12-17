// SPDX-License-Identifier: Apache-2.0
//! Real GROMACS production `.gro + .xtc` trajectory benchmark for `kite-md` against
//! official MDTraj 1.11.2 (XTC decode, RMSD, RMSF, mass-weighted Rg, Kabsch-Sander DSSP, SASA)
//! and exact NumPy/SciPy SVD (PCA, DCCM).
//!
//! Run manually with:
//! `KITE_MD_BENCH_OUT=<path/to/kite_md_bench.json> cargo test --release -p kite-md --test md_gold_benchmark -- --ignored --nocapture`

use std::path::PathBuf;

use kite_md::MdSession;
use kite_proto::{MdAlignMode, MdAnalysisReport, MdAnalyzeRequest};
use serde::Serialize;

#[derive(Debug, Serialize)]
struct ExportMdBench {
    name: String,
    gro_path: String,
    xtc_path: String,
    solute_raw_indices: Vec<usize>,
    backbone_indices: Vec<usize>,
    ca_indices: Vec<usize>,
    protein_indices: Vec<usize>,
    ligand_indices: Vec<usize>,
    mid_frame_index: usize,
    raw_frame0_solute_coords: Vec<f32>,
    raw_mid_solute_coords: Vec<f32>,
    report: MdAnalysisReport,
}

#[test]
#[ignore = "Requires local md_sample GROMACS .gro/.xtc trajectories and KITE_MD_BENCH_OUT"]
fn benchmark_kite_md_on_real_gromacs_trajectories() {
    let out_path = PathBuf::from(
        std::env::var("KITE_MD_BENCH_OUT").expect("Set KITE_MD_BENCH_OUT to output JSON path"),
    );
    if let Some(parent) = out_path.parent() {
        std::fs::create_dir_all(parent).expect("create output parent dir");
    }

    let sample_root = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../md_sample");
    assert!(
        sample_root.is_dir(),
        "expected md_sample directory at {}",
        sample_root.display()
    );

    let mut sample_dirs: Vec<PathBuf> = std::fs::read_dir(&sample_root)
        .expect("read md_sample")
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|d| d.is_dir() && d.join("md_pbc.gro").is_file() && d.join("md_pbc.xtc").is_file())
        .collect();
    sample_dirs.sort();
    assert!(!sample_dirs.is_empty(), "no md_sample trajectories found");

    let mut out = Vec::new();
    for dir in sample_dirs {
        let name = dir
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("sample")
            .to_string();
        let gro = dir.join("md_pbc.gro");
        let xtc = dir.join("md_pbc.xtc");

        let sess = MdSession::open_files(name.clone(), &gro, Some(&xtc), true, None)
            .unwrap_or_else(|e| panic!("open {name}: {e}"));
        let summary = sess.summary();
        let mid_idx = summary.frame_count / 2;

        let raw0 = sess.trajectory.read_raw_frame(0).expect("raw frame 0");
        let raw_mid = sess
            .trajectory
            .read_raw_frame(mid_idx)
            .expect("raw frame mid");
        let raw_f0_sol = sess
            .topology
            .slice_solute_coords(&raw0.coords_angstrom)
            .expect("slice frame 0");
        let raw_mid_sol = sess
            .topology
            .slice_solute_coords(&raw_mid.coords_angstrom)
            .expect("slice frame mid");

        let report = sess
            .analyze(&MdAnalyzeRequest {
                session_id: name.clone(),
                align_mode: MdAlignMode::Backbone,
                reference_frame: 0,
                stride: 5,
                start_frame: 0,
                end_frame: None,
                compute_sasa: true,
                sasa_max_samples: 25,
                compute_advanced_dynamics: true,
                cluster_cutoff_angstrom: 1.5,
                fel_temperature_k: 300.0,
                ..Default::default()
            })
            .unwrap_or_else(|e| panic!("analyze {name}: {e}"));

        eprintln!(
            "{:<34} frames={:>3}/{:<4} bbRMSD={:.3} ligRMSD={:?} Rg={:.3} SASA={:?} compute={}ms",
            name,
            report.analyzed_frames,
            report.total_frames,
            report.mean_backbone_rmsd_angstrom,
            report.mean_ligand_rmsd_angstrom,
            report.mean_rg_angstrom,
            report.mean_sasa_angstrom2,
            report.compute_ms,
        );

        out.push(ExportMdBench {
            name,
            gro_path: gro.to_string_lossy().to_string(),
            xtc_path: xtc.to_string_lossy().to_string(),
            solute_raw_indices: sess.topology.solute_to_raw.clone(),
            backbone_indices: sess.topology.backbone_indices.clone(),
            ca_indices: sess.topology.ca_indices.clone(),
            protein_indices: sess.topology.protein_indices.clone(),
            ligand_indices: sess.topology.ligand_indices.clone(),
            mid_frame_index: mid_idx,
            raw_frame0_solute_coords: raw_f0_sol,
            raw_mid_solute_coords: raw_mid_sol,
            report,
        });
    }

    std::fs::write(
        &out_path,
        serde_json::to_string(&out).expect("serialize md bench"),
    )
    .expect("write md bench json");
    eprintln!("Wrote {} trajectories to {}", out.len(), out_path.display());
}
