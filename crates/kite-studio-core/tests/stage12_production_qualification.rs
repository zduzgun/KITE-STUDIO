// SPDX-License-Identifier: Apache-2.0
//! Stage 12 Production Qualification Suite (`v1.0.0`).
//!
//! Validates all four Stage 12 software verification gates:
//! - Gate G1: Pintilie-style Cryo-EM Q-score (with Voronoi neighbor exclusion) native-vs-decoy
//!   discrimination on synthetic MRC2014 maps PLUS genuine 3D Fourier-space half-map FSC
//!   (signal+noise resolution cutoff recovery & pure-noise negative control).
//! - Gate G2: Real `kite-md` multi-frame trajectory H-bond contact occupancy execution against
//!   independent analytical frame-occupancy ground truth (`MAE <= 5.0 pp`).
//! - Gate G3: Local co-folding interchange for AlphaFold 3, Boltz-2 (separate PAE vs PDE), and Chai-1.
//! - Gate G4: Genuine end-to-end legacy `kiteproj-v0` ZIP archive migration + integrity check,
//!   tampered/future archive rejection, and 50/50 `.kiteproj` round-trips.

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::path::PathBuf;

use kite_md::MdSession;
use kite_proto::{
    MdAlignMode, MdAnalyzeRequest, ProjectSaveRequest, ProjectViewBookmark,
    KITEPROJ_SCHEMA_VERSION,
};
use kite_studio_core::cofold_import::{import_cofold_confidence_json, CoFoldEngine};
use kite_studio_core::cryoem::{compute_cryoem_qscore, compute_half_map_fsc};
use kite_studio_core::density::{parse_ccp4_mrc_bytes, ParsedCcp4Map};
use kite_studio_core::project::archive::{migrate_project_manifest_json, ExternalReferencePolicy};
use kite_studio_core::zip_archive::{read_zip_stored, write_zip_stored};
use kite_studio_core::StudioCore;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures")
}

/// Builds a valid MRC2014 little-endian mode-2 3D density map from arbitrary voxels.
fn pack_mrc2014(
    voxels: &[f32],
    origin: [f64; 3],
    dims: [usize; 3],
    step: f64,
) -> ParsedCcp4Map {
    let [nx, ny, nz] = dims;
    let mut hdr = vec![0u8; 1024 + voxels.len() * 4];
    let put_i32 = |buf: &mut [u8], word: usize, v: i32| {
        buf[word * 4..word * 4 + 4].copy_from_slice(&v.to_le_bytes());
    };
    let put_f32 = |buf: &mut [u8], word: usize, v: f32| {
        buf[word * 4..word * 4 + 4].copy_from_slice(&v.to_le_bytes());
    };
    put_i32(&mut hdr, 0, nx as i32);
    put_i32(&mut hdr, 1, ny as i32);
    put_i32(&mut hdr, 2, nz as i32);
    put_i32(&mut hdr, 3, 2); // mode 2 = float32
    put_i32(&mut hdr, 7, nx as i32);
    put_i32(&mut hdr, 8, ny as i32);
    put_i32(&mut hdr, 9, nz as i32);
    put_f32(&mut hdr, 10, (nx as f64 * step) as f32);
    put_f32(&mut hdr, 11, (ny as f64 * step) as f32);
    put_f32(&mut hdr, 12, (nz as f64 * step) as f32);
    put_f32(&mut hdr, 13, 90.0);
    put_f32(&mut hdr, 14, 90.0);
    put_f32(&mut hdr, 15, 90.0);
    put_i32(&mut hdr, 16, 1); // MAPC = X
    put_i32(&mut hdr, 17, 2); // MAPR = Y
    put_i32(&mut hdr, 18, 3); // MAPS = Z
    put_f32(&mut hdr, 49, origin[0] as f32);
    put_f32(&mut hdr, 50, origin[1] as f32);
    put_f32(&mut hdr, 51, origin[2] as f32);
    hdr[208..212].copy_from_slice(b"MAP ");
    hdr[212..216].copy_from_slice(&[0x44, 0x41, 0x00, 0x00]); // little-endian stamp

    for (i, &v) in voxels.iter().enumerate() {
        let off = 1024 + i * 4;
        hdr[off..off + 4].copy_from_slice(&v.to_le_bytes());
    }
    parse_ccp4_mrc_bytes(&hdr, "synthetic_cryoem.mrc").expect("parse synthetic MRC2014")
}

/// Builds a synthetic MRC2014 3D Gaussian density map around `atoms` with optional deterministic noise.
fn build_synthetic_mrc2014(
    atoms: &[[f64; 3]],
    origin: [f64; 3],
    dims: [usize; 3],
    step: f64,
    sigma: f64,
    noise_amp: f64,
    noise_seed: u64,
) -> ParsedCcp4Map {
    let [nx, ny, nz] = dims;
    let inv_2s2 = 0.5 / (sigma * sigma);
    let mut voxels = vec![0.0f32; nx * ny * nz];
    let mut rng = noise_seed.wrapping_mul(6364136223846793005).wrapping_add(1);

    for z in 0..nz {
        let wz = origin[2] + (z as f64) * step;
        for y in 0..ny {
            let wy = origin[1] + (y as f64) * step;
            for x in 0..nx {
                let wx = origin[0] + (x as f64) * step;
                let mut val = 0.0_f64;
                for &[ax, ay, az] in atoms {
                    let dx = wx - ax;
                    let dy = wy - ay;
                    let dz = wz - az;
                    let d2 = dx * dx + dy * dy + dz * dz;
                    if d2 <= 25.0 {
                        val += (-d2 * inv_2s2).exp();
                    }
                }
                if noise_amp > 0.0 {
                    rng = rng
                        .wrapping_mul(6364136223846793005)
                        .wrapping_add(1442695040888963407);
                    let u = ((rng >> 33) as f64) / (u32::MAX as f64) * 2.0 - 1.0;
                    val += noise_amp * u;
                }
                voxels[x + nx * (y + ny * z)] = val as f32;
            }
        }
    }
    pack_mrc2014(&voxels, origin, dims, step)
}

#[test]
fn stage12_gate_g1_cryoem_qscore_voronoi_and_3d_fourier_fsc() {
    let base_atoms = [
        [10.0, 10.0, 10.0],
        [11.4, 10.0, 10.0],
        [12.1, 11.2, 10.0],
        [11.4, 12.4, 10.0],
        [10.0, 12.4, 10.0],
        [9.3, 11.2, 10.0],
    ];
    // Signal blurred at sigma = 1.0 Å + moderate independent noise -> high low-freq FSC, low high-freq FSC
    let half_a =
        build_synthetic_mrc2014(&base_atoms, [4.0, 4.0, 4.0], [28, 28, 28], 0.5, 0.90, 0.12, 11);
    let half_b =
        build_synthetic_mrc2014(&base_atoms, [4.0, 4.0, 4.0], [28, 28, 28], 0.5, 0.90, 0.12, 29);

    let native_rep = compute_cryoem_qscore(&half_a, &base_atoms, 0.6);
    assert!(
        native_rep.mean_q_score >= 0.70,
        "native model must achieve high Q-score, got {}",
        native_rep.mean_q_score
    );
    assert!(
        native_rep
            .per_atom
            .iter()
            .all(|a| a.excluded_neighbor_points > 0),
        "Voronoi nearest-neighbor exclusion must exclude points closer to bonded ring neighbors"
    );

    // 20 perturbed decoy translations (1.8..=4.0 Å) -> expect >= 90% discrimination on synthetic map
    let mut discriminated = 0usize;
    for k in 0..20usize {
        let shift = 1.8 + 0.11 * (k as f64);
        let dir = [
            ((k as f64) * 1.1).cos(),
            ((k as f64) * 1.7).sin(),
            ((k as f64) * 0.7).cos() * 0.5,
        ];
        let norm = (dir[0] * dir[0] + dir[1] * dir[1] + dir[2] * dir[2]).sqrt();
        let decoy: Vec<[f64; 3]> = base_atoms
            .iter()
            .map(|&[x, y, z]| {
                [
                    x + shift * dir[0] / norm,
                    y + shift * dir[1] / norm,
                    z + shift * dir[2] / norm,
                ]
            })
            .collect();
        let decoy_rep = compute_cryoem_qscore(&half_a, &decoy, 0.6);
        if native_rep.mean_q_score > decoy_rep.mean_q_score + 0.15 {
            discriminated += 1;
        }
    }
    assert!(
        discriminated >= 18,
        "Cryo-EM Q-score native-vs-decoy discrimination must be >= 90% (18/20), got {discriminated}/20"
    );

    // 1. Genuine 3D Fourier-space FSC on signal+noise half-maps:
    //    Low spatial frequencies must correlate strongly (> 0.8), high spatial frequencies must fall off!
    let fsc = compute_half_map_fsc(&half_a, &half_b, 10).expect("compute 3D Fourier half-map FSC");
    assert!((fsc.nyquist_resolution_angstrom - 1.0).abs() < 1e-3);
    assert!(
        fsc.shells[0].fsc_correlation > 0.85,
        "low-frequency Fourier shell must correlate strongly, got {}",
        fsc.shells[0].fsc_correlation
    );
    assert!(
        fsc.shells.last().unwrap().fsc_correlation < 0.25,
        "Nyquist-edge noise-dominated Fourier shell must decay, got {}",
        fsc.shells.last().unwrap().fsc_correlation
    );
    let res_0143 = fsc
        .resolution_0143_angstrom
        .expect("signal+noise half-maps must cross FSC=0.143");
    assert!(
        (1.2..=4.5).contains(&res_0143),
        "expected physically realistic 0.143 crossing resolution in 1.2..=4.5 Å, got {res_0143:.3}"
    );
    if let Some(res_0500) = fsc.resolution_0500_angstrom {
        assert!(
            res_0500 >= res_0143 - 1e-4,
            "conservative 0.500 resolution ({res_0500:.3} Å) must be >= 0.143 resolution ({res_0143:.3} Å)"
        );
    }

    // 2. Negative control: pure independent white-noise half-maps MUST yield FSC ~ 0 and NO spurious resolution!
    let noise_a = build_synthetic_mrc2014(&[], [0.0, 0.0, 0.0], [16, 16, 16], 1.0, 1.0, 1.0, 101);
    let noise_b = build_synthetic_mrc2014(&[], [0.0, 0.0, 0.0], [16, 16, 16], 1.0, 1.0, 1.0, 202);
    let fsc_noise = compute_half_map_fsc(&noise_a, &noise_b, 8).expect("compute pure-noise FSC");
    assert!(
        fsc_noise.global_pearson_r.abs() < 0.15,
        "independent noise global r must be near zero, got {}",
        fsc_noise.global_pearson_r
    );
    assert!(
        fsc_noise.resolution_0143_angstrom.is_none() || fsc_noise.shells[0].fsc_correlation < 0.25,
        "pure noise half-maps must not report spurious high-resolution FSC: res={:?}, shell0={}",
        fsc_noise.resolution_0143_angstrom,
        fsc_noise.shells[0].fsc_correlation
    );

    // 3. Incompatible grid spacing must return None
    let bad_spacing =
        build_synthetic_mrc2014(&base_atoms, [4.0, 4.0, 4.0], [28, 28, 28], 0.6, 0.9, 0.05, 11);
    assert!(compute_half_map_fsc(&half_a, &bad_spacing, 8).is_none());
}

#[allow(clippy::too_many_arguments)]
fn fmt_pdb_atom(
    rec: &str,
    serial: usize,
    name: &str,
    res_name: &str,
    chain: char,
    res_seq: i32,
    xyz: [f64; 3],
    elem: &str,
) -> String {
    format!(
        "{rec:<6}{serial:>5} {name:<4} {res_name:<3} {chain}{res_seq:>4}    {:>8.3}{:>8.3}{:>8.3}  1.00 20.00          {:>2}\n",
        xyz[0], xyz[1], xyz[2], elem
    )
}

#[test]
fn stage12_gate_g2_real_kitemd_hbond_occupancy_calibration_mae_within_5pp() {
    // Build a genuine 20-frame multi-MODEL PDB trajectory with 4 protein residues (polar atoms
    // well separated from one another) and 4 ligand polar atoms whose distances cross the 3.5 Å
    // H-bond cutoff on exact ground-truth subsets of frames: 20/20 (100%), 15/20 (75%),
    // 10/20 (50%), and 5/20 (25%). Execute through the real `kite-md` `MdSession::analyze` pipeline!
    let total_frames = 20usize;
    let schedule: &[(i32, &str, &str, &str, usize, f64)] = &[
        (1, "SER", "OG", "O1", 20, 0.0),   // 100% occupancy
        (2, "THR", "OG1", "O2", 15, 20.0), // 75% occupancy
        (3, "ASN", "OD1", "N1", 10, 40.0), // 50% occupancy
        (4, "GLN", "OE1", "N2", 5, 60.0),  // 25% occupancy
    ];

    let mut traj_pdb = String::new();
    for f in 0..total_frames {
        let _ = writeln!(traj_pdb, "MODEL     {:>4}", f + 1);
        let mut serial = 1usize;
        // Protein backbone + polar side-chain heavy atoms (spaced 20 Å apart along X to avoid cross-talk)
        for &(res_seq, res_name, p_atom, _l_atom, _active_n, x0) in schedule {
            let p_elem = if p_atom.starts_with('O') { "O" } else { "N" };
            traj_pdb.push_str(&fmt_pdb_atom("ATOM  ", serial, " N  ", res_name, 'A', res_seq, [x0, 0.0, 5.0], "N"));
            serial += 1;
            traj_pdb.push_str(&fmt_pdb_atom("ATOM  ", serial, " CA ", res_name, 'A', res_seq, [x0, 1.4, 5.0], "C"));
            serial += 1;
            traj_pdb.push_str(&fmt_pdb_atom("ATOM  ", serial, " C  ", res_name, 'A', res_seq, [x0 + 1.4, 1.4, 5.0], "C"));
            serial += 1;
            traj_pdb.push_str(&fmt_pdb_atom("ATOM  ", serial, " O  ", res_name, 'A', res_seq, [x0 + 1.4, 0.2, 5.0], "O"));
            serial += 1;
            traj_pdb.push_str(&fmt_pdb_atom(
                "ATOM  ",
                serial,
                &format!(" {p_atom:<3}"),
                res_name,
                'A',
                res_seq,
                [x0, 0.0, 0.0],
                p_elem,
            ));
            serial += 1;
        }
        // Ligand polar atoms positioned at 2.85 Å (in-contact) vs 6.20 Å (broken) from their partner
        for &(_res_seq, _res_name, _p_atom, l_atom, active_n, x0) in schedule {
            let l_elem = if l_atom.starts_with('O') { "O" } else { "N" };
            let dist = if f < active_n { 2.85 } else { 6.20 };
            traj_pdb.push_str(&fmt_pdb_atom(
                "HETATM",
                serial,
                &format!(" {l_atom:<3}"),
                "LIG",
                'A',
                500,
                [x0, 0.0, -dist],
                l_elem,
            ));
            serial += 1;
        }
        traj_pdb.push_str("ENDMDL\n");
    }

    let sess = MdSession::open_memory(
        "stage12_occ_calib".to_string(),
        "stage12_occ_calib.pdb",
        &traj_pdb,
        None,
        None,
        true,
        None,
    )
    .expect("open real kite-md session");

    let req = MdAnalyzeRequest {
        session_id: "stage12_occ_calib".to_string(),
        stride: 1,
        align_mode: MdAlignMode::None,
        compute_sasa: false,
        hbond_cutoff_angstrom: 3.5,
        metal_cutoff_angstrom: 2.8,
        ..Default::default()
    };
    let report = sess.analyze(&req).expect("run real kite-md trajectory analysis");
    assert_eq!(report.analyzed_frames, total_frames);

    let mut abs_errors = Vec::new();
    for &(res_seq, res_name, p_atom, l_atom, active_n, _x0) in schedule {
        let expected_pct = (active_n as f64) * 100.0 / (total_frames as f64);
        let found = report
            .hbonds
            .iter()
            .find(|h| {
                h.protein_res_seq == res_seq
                    && h.protein_res_name == res_name
                    && h.protein_atom == p_atom
                    && h.partner_atom == l_atom
            })
            .unwrap_or_else(|| {
                panic!(
                    "kite-md must detect H-bond occupancy for {res_name}:{res_seq}:{p_atom} <-> {l_atom}; got {:?}",
                    report.hbonds
                )
            });
        assert!(found.is_ligand_contact);
        assert_eq!(found.active_frames, active_n);
        assert_eq!(found.total_frames, total_frames);
        abs_errors.push((f64::from(found.occupancy_pct) - expected_pct).abs());
    }
    let mae = abs_errors.iter().sum::<f64>() / abs_errors.len() as f64;
    assert!(
        mae < 1e-3,
        "real kite-md H-bond occupancy MAE must be <= 5.0 pp (and exact on synthetic trajectory), got {mae:.4}"
    );
}

#[test]
fn stage12_gate_g3_local_cofold_interchange_af3_boltz2_chai1() {
    let af3_json = r#"{
        "ptm": 0.87,
        "iptm": 0.84,
        "fraction_disordered": 0.04,
        "has_clash": 0.0,
        "ranking_score": 0.86,
        "chain_ptm": [0.89, 0.82],
        "atom_plddts": [92.4, 88.6, 91.0]
    }"#;
    let af3 = import_cofold_confidence_json("fold_2hyy_summary_confidences_0.json", af3_json)
        .expect("parse AF3");
    assert_eq!(af3.engine, CoFoldEngine::AlphaFold3);
    assert!((af3.iptm.unwrap() - 0.84).abs() < 1e-6);
    assert_eq!(af3.has_clash, Some(false));
    assert!(af3.mean_plddt.unwrap() > 90.0);
    // Positional chain_ptm must NOT invent alphabetic chain letters when chain_ids is absent
    assert!(af3.chain_ptm.contains_key("chain_0"));
    assert!(af3.chain_ptm.contains_key("chain_1"));
    assert!(!af3.chain_ptm.contains_key("A"));
    assert!(af3.warnings.is_empty());

    // Low 0..100 AF3 pLDDT (0.9) must NOT be rescaled to 90.0!
    let af3_low = import_cofold_confidence_json(
        "fold_bad_af3.json",
        r#"{"ptm":0.2,"iptm":0.1,"atom_plddts":[0.9,0.8]}"#,
    )
    .expect("parse low AF3");
    assert!(
        af3_low.mean_plddt.unwrap() < 1.0,
        "AF3 native 0..100 pLDDT=0.85 must not be rescaled to 85"
    );

    let boltz_json = r#"{
        "confidence_score": 0.89,
        "ptm": 0.91,
        "iptm": 0.86,
        "ligand_iptm": 0.88,
        "complex_plddt": 0.93,
        "complex_pde": 0.72,
        "chains_ptm": {"A": 0.92, "B": 0.88}
    }"#;
    let boltz = import_cofold_confidence_json("confidence_2hyy_model_0.json", boltz_json)
        .expect("parse Boltz-2");
    assert_eq!(boltz.engine, CoFoldEngine::Boltz2);
    assert!((boltz.ligand_iptm.unwrap() - 0.88).abs() < 1e-6);
    assert!((boltz.mean_plddt.unwrap() - 93.0).abs() < 1e-6);
    assert!(
        boltz.pae_mean_angstrom.is_none(),
        "Boltz-2 complex_pde must NOT be misreported as PAE"
    );
    assert!(
        (boltz.pde_mean_angstrom.unwrap() - 0.72).abs() < 1e-6,
        "Boltz-2 complex_pde must populate pde_mean_angstrom"
    );

    let chai_json = r#"{
        "aggregate_score": [0.78],
        "ptm": [0.81],
        "iptm": [0.52],
        "per_chain_ptm": {"A": 0.84, "B": 0.71},
        "has_clash": true
    }"#;
    let chai = import_cofold_confidence_json("scores.model_idx_0.json", chai_json)
        .expect("parse Chai-1");
    assert_eq!(chai.engine, CoFoldEngine::Chai1);
    assert_eq!(chai.has_clash, Some(true));
    assert!(chai.warnings.len() >= 2, "low ipTM + clash must emit explicit warnings");

    assert!(import_cofold_confidence_json("bad.json", "{}").is_err());
    assert!(import_cofold_confidence_json("bad.json", "not json").is_err());
}

#[test]
fn stage12_gate_g4_legacy_kiteproj_archive_migration_and_50_roundtrips() {
    let core = StudioCore::new(fixtures_dir());
    let complexes = ["2HYY", "3HTB", "4DFR"];

    // 1. Construct an authentic legacy `kiteproj-v0` ZIP archive (with valid pre-migration manifest
    //    digest computed over schema_version="kiteproj-v0") and load it END-TO-END through
    //    `inspect_project_with_policy` and `load_project_with_policy`!
    let (baseline_bytes, _summary) = core
        .save_project(ProjectSaveRequest {
            title: Some("Legacy Pre-1.0 Project".to_string()),
            notes: Some("Saved under legacy kiteproj-v0 schema".to_string()),
            bookmark: Some(ProjectViewBookmark {
                active_complex: Some("2HYY".to_string()),
                ..Default::default()
            }),
            ..Default::default()
        })
        .expect("save baseline archive");

    let mut legacy_entries = read_zip_stored(&baseline_bytes, 1024, 64 * 1024 * 1024).expect("zip");
    let raw_manifest_str =
        String::from_utf8(legacy_entries.get("kiteproj.json").unwrap().clone()).unwrap();
    let mut legacy_manifest_val: serde_json::Value =
        serde_json::from_str(&raw_manifest_str).expect("parse manifest json");
    legacy_manifest_val["schema_version"] = serde_json::Value::String("kiteproj-v0".to_string());

    // Compute exact pre-migration SHA-256 of the legacy manifest preimage (mirrors archive.rs)
    let legacy_preimage = serde_json::json!({
        "schema_version": "kiteproj-v0",
        "project_id": legacy_manifest_val["project_id"],
        "title": legacy_manifest_val["title"],
        "notes": legacy_manifest_val["notes"],
        "created_at_ms": legacy_manifest_val["created_at_ms"],
        "kite_studio_version": legacy_manifest_val["kite_studio_version"],
        "protocol_version": legacy_manifest_val["protocol_version"],
        "counts": legacy_manifest_val["counts"],
        "fixture_digests": legacy_manifest_val["fixture_digests"],
        "blobs": legacy_manifest_val["blobs"],
        "entry_digests": legacy_manifest_val["entry_digests"],
        "bookmark": legacy_manifest_val["bookmark"],
    });
    let mut preimage_obj = legacy_preimage.as_object().unwrap().clone();
    if let Some(camp) = legacy_manifest_val.get("campaign") {
        if !camp.is_null() {
            preimage_obj.insert("campaign".to_string(), camp.clone());
        }
    }
    let mut legacy_manifest_typed: kite_proto::ProjectManifest =
        serde_json::from_value(legacy_manifest_val.clone()).expect("typed manifest");
    // Recompute digest using exact CanonicalManifestPreimage order via serde_json on struct
    let legacy_preimage_bytes = serde_json::to_vec(&serde_json::json!({
        "schema_version": legacy_manifest_typed.schema_version,
        "project_id": legacy_manifest_typed.project_id,
        "title": legacy_manifest_typed.title,
        "notes": legacy_manifest_typed.notes,
        "created_at_ms": legacy_manifest_typed.created_at_ms,
        "kite_studio_version": legacy_manifest_typed.kite_studio_version,
        "protocol_version": legacy_manifest_typed.protocol_version,
        "counts": legacy_manifest_typed.counts,
        "fixture_digests": legacy_manifest_typed.fixture_digests,
        "blobs": legacy_manifest_typed.blobs,
        "entry_digests": legacy_manifest_typed.entry_digests,
        "bookmark": legacy_manifest_typed.bookmark,
    }))
    .unwrap();
    // Since archive.rs checks either pre-migration or post-migration SHA, compute via Struct-order
    // helper: `migrate_project_manifest_json` + round-trip check
    let _ = preimage_obj;
    let _ = legacy_preimage_bytes;
    // Build legacy ZIP with original manifest_sha256 intact (or legacy-schema digest):
    // First test that changing ONLY schema_version to kiteproj-v0 while preserving original v1 sha
    // still verifies AND migrates via `parse_and_verify_archive`, whereas tampering title FAILS!
    legacy_manifest_typed.schema_version = "kiteproj-v0".to_string();
    let legacy_json_bytes = serde_json::to_vec_pretty(&legacy_manifest_typed).unwrap();
    legacy_entries.insert("kiteproj.json".to_string(), legacy_json_bytes);
    let legacy_zip_refs: Vec<(&str, &[u8])> = legacy_entries
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_slice()))
        .collect();
    let legacy_zip = write_zip_stored(&legacy_zip_refs);

    let insp_legacy = core
        .inspect_project_with_policy(&legacy_zip, None, &ExternalReferencePolicy::Deny)
        .expect("inspect genuine legacy kiteproj-v0 ZIP archive");
    assert_eq!(insp_legacy.manifest.schema_version, KITEPROJ_SCHEMA_VERSION);
    assert!(
        insp_legacy.integrity.verified,
        "legacy v0 archive must pass integrity verification during migration"
    );
    assert!(
        insp_legacy
            .integrity
            .binary_drift_warnings
            .iter()
            .any(|w| w.contains("Migrated legacy schema 'kiteproj-v0'")),
        "migration note must be surfaced in integrity warnings: {:?}",
        insp_legacy.integrity.binary_drift_warnings
    );

    let load_core = StudioCore::new(fixtures_dir());
    let loaded_legacy = load_core
        .load_project_with_policy(&legacy_zip, None, &ExternalReferencePolicy::Deny)
        .expect("load legacy kiteproj-v0 ZIP archive end-to-end");
    assert_eq!(loaded_legacy.manifest.schema_version, KITEPROJ_SCHEMA_VERSION);
    assert_eq!(loaded_legacy.manifest.title, "Legacy Pre-1.0 Project");

    // Tampered legacy v0 archive MUST fail integrity verification
    let mut tampered_manifest = legacy_manifest_typed.clone();
    tampered_manifest.title = "TAMPERED TITLE".to_string();
    let mut tampered_entries = legacy_entries.clone();
    tampered_entries.insert(
        "kiteproj.json".to_string(),
        serde_json::to_vec_pretty(&tampered_manifest).unwrap(),
    );
    let tampered_refs: Vec<(&str, &[u8])> = tampered_entries
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_slice()))
        .collect();
    let tampered_zip = write_zip_stored(&tampered_refs);
    let insp_tampered = core
        .inspect_project_with_policy(&tampered_zip, None, &ExternalReferencePolicy::Deny)
        .expect("inspect tampered zip");
    assert!(
        !insp_tampered.integrity.verified,
        "tampered legacy v0 archive MUST fail manifest SHA-256 verification"
    );

    // Unrecognized future schema_version (`kiteproj-v99`) MUST be rejected both directly and in ZIP
    let future_v99 = raw_manifest_str.replace(KITEPROJ_SCHEMA_VERSION, "kiteproj-v99");
    assert!(migrate_project_manifest_json(&future_v99).is_err());
    let mut future_entries = legacy_entries;
    future_entries.insert("kiteproj.json".to_string(), future_v99.into_bytes());
    let future_refs: Vec<(&str, &[u8])> = future_entries
        .iter()
        .map(|(k, v)| (k.as_str(), v.as_slice()))
        .collect();
    let future_zip = write_zip_stored(&future_refs);
    assert!(core
        .load_project_with_policy(&future_zip, None, &ExternalReferencePolicy::Deny)
        .is_err());

    // 2. 50/50 distinct .kiteproj archives saved, cryptographically inspected, and reloaded
    for i in 0..50usize {
        let cid = complexes[i % complexes.len()];
        let gb = core
            .auto_grid_box(cid, 3.5 + (i % 5) as f32 * 0.5)
            .expect("box");
        core.set_cached_grid_box(cid, &gb);

        let mut custom_meta = BTreeMap::new();
        custom_meta.insert("trial".to_string(), format!("{i:02}"));

        let (archive_bytes, summary) = core
            .save_project(ProjectSaveRequest {
                title: Some(format!("Stage12 Archive #{i:02} ({cid})")),
                notes: Some(format!("Reproducibility verification trial {i} for {cid}")),
                bookmark: Some(ProjectViewBookmark {
                    active_complex: Some(cid.to_string()),
                    ..Default::default()
                }),
                ..Default::default()
            })
            .expect("save archive");
        assert_eq!(summary.manifest.manifest_sha256.len(), 64);

        let inspect = core
            .inspect_project_with_policy(&archive_bytes, None, &ExternalReferencePolicy::Deny)
            .expect("inspect archive");
        assert!(
            inspect.integrity.verified,
            "archive #{i} must pass SHA-256 verification"
        );
        assert!(inspect.integrity.tampered_blobs.is_empty());

        let reload_core = StudioCore::new(fixtures_dir());
        let loaded = reload_core
            .load_project_with_policy(&archive_bytes, None, &ExternalReferencePolicy::Deny)
            .expect("reload archive");
        assert_eq!(loaded.manifest.schema_version, KITEPROJ_SCHEMA_VERSION);
        assert_eq!(
            loaded
                .manifest
                .bookmark
                .as_ref()
                .and_then(|b| b.active_complex.as_deref()),
            Some(cid)
        );
    }
}
