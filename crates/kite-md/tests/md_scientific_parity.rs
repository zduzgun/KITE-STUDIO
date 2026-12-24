// SPDX-License-Identifier: Apache-2.0
//! Permanent offline CI scientific parity suite for `kite-md` anchored to
//! official MDTraj 1.11.2 (Kabsch-Sander DSSP, mass-weighted Rg, QCP RMSD/RMSF)
//! and exact analytical PCA / DCCM / PBC COM-centering invariants.

use std::fmt::Write as _;
use std::path::PathBuf;

use kite_md::analysis::{
    atomic_mass_amu, compute_mass_weighted_rg_subset, compute_rmsd_subset,
    kabsch_transform_in_place, unwrap_pbc_solute_coords,
};
use kite_md::{MdSession, MdTopology};
use kite_proto::{MdAlignMode, MdAnalyzeRequest};

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

fn dssp_q3(c: u8) -> u8 {
    // DSSP helix codes H (alpha), G (3_10), I (pi) are discrete structural classes, not an ASCII range.
    #[allow(clippy::manual_range_patterns)]
    match c {
        b'H' | b'G' | b'I' => b'H',
        b'E' | b'B' => b'E',
        _ => b'C',
    }
}

#[test]
fn dssp_and_mass_weighted_rg_match_official_mdtraj_on_builtin_fixtures() {
    // Official MDTraj 1.11.2 (`md.compute_dssp(..., simplified=False)` and `md.compute_rg(..., masses=...)`)
    // golden reference values on all 3 workspace crystal structures (α+β kinase, β-sheet DHFR, α-helical T4L).
    let cases: [(&str, f64, &str); 3] = [
        (
            "2HYY.pdb",
            18.72151,
            "CBCCTTSEEEEEEGGGGTTSSEEEEEEGGGTEEEEEEECCSSSCHHHHHHHHHHHHTCCCTTBCCEEEEECSSSSCEEEEECCTTEEHHHHHHHSCTTTSCHHHHHHHHHHHHHHHHHHHHTTCCCSCCSGGGEEECGGGCEEECCCCHHHHCCSSSSEEETTEEECGGGSCHHHHHHCCCCHHHHHHHHHHHHHHHHTTSCCSSTTCCGGGHHHHHHTTCCCCCCTTCCHHHHHHHHHHTCSSGGGSCCHHHHHHHHHHHCC",
        ),
        (
            "4DFR.pdb",
            15.41836,
            "CEEEEEEECGGGEEECSSCCSCCCHHHHHHHHHTTTTSEEEEEHHHHHHHCSCCTTSEEEEECSSCCSCTTSEEESSHHHHHHTTCSCSCEEEEECHHHHHHHGGGEEEEEEEEECCCCCCSEECCCCCGGGEEEEEEEEECCCSSCSSCEEEEEEEEC",
        ),
        (
            "3HTB.pdb",
            16.40356,
            "CCHHHHHHHHHCCEEEEEECTTSCEEEETTEEEESCSCHHHHHHHHHHHHTSCCTTBCCHHHHHHHHHHHHHHHHHHHHHCTTTHHHHHHSCHHHHHHHHHHHHHHHHHHHHTCHHHHHHHHTTCHHHHHHHHHSSHHHHHSHHHHHHHHHHHHHSSSGGGCC",
        ),
    ];

    for (fname, ref_rg, ref_dssp) in cases {
        let pdb_path = fixtures_dir().join(fname);
        let pdb_text = std::fs::read_to_string(&pdb_path).expect("read fixture pdb");

        // Build 3-frame multi-MODEL PDB (identical crystal conformer + tiny 0.01 A jitter) to exercise full analyze() pipeline
        let mut traj_pdb = String::with_capacity(pdb_text.len() * 3 + 64);
        for m in 1..=3 {
            let _ = writeln!(traj_pdb, "MODEL     {m:>4}");
            for line in pdb_text.lines() {
                if line.starts_with("ATOM") || line.starts_with("HETATM") {
                    traj_pdb.push_str(line);
                    traj_pdb.push('\n');
                }
            }
            traj_pdb.push_str("ENDMDL\n");
        }

        let sess = MdSession::open_memory(
            format!("parity_{fname}"),
            fname,
            &traj_pdb,
            None,
            None,
            true,
            None,
        )
        .expect("open md session");

        // 1. Exact mass-weighted Rg parity against MDTraj (gmx gyrate convention)
        let masses: Vec<f64> = sess
            .topology
            .solute_atoms
            .iter()
            .map(|a| atomic_mass_amu(&a.elem))
            .collect();
        let raw0 = sess.trajectory.read_raw_frame(0).expect("frame 0");
        let sol0 = sess
            .topology
            .slice_solute_coords(&raw0.coords_angstrom)
            .expect("slice solute");
        let kite_rg = f64::from(compute_mass_weighted_rg_subset(
            &sol0,
            &sess.topology.protein_indices,
            &masses,
        ));
        assert!(
            (kite_rg - ref_rg).abs() < 0.01,
            "{fname} mass-weighted Rg {kite_rg:.5} A vs MDTraj {ref_rg:.5} A"
        );

        // 2. Kabsch-Sander DSSP Q3 and Q8 parity against official C++ MDTraj DSSP
        let rep = sess
            .analyze(&MdAnalyzeRequest {
                session_id: format!("parity_{fname}"),
                align_mode: MdAlignMode::Backbone,
                compute_sasa: false,
                compute_advanced_dynamics: true,
                ..Default::default()
            })
            .expect("analyze");
        let dssp = rep.dssp_timeline.expect("dssp timeline");
        let ref_bytes = ref_dssp.as_bytes();
        assert_eq!(
            dssp.matrix_codes.len(),
            ref_bytes.len(),
            "{fname} DSSP residue count mismatch"
        );
        let mut q3_ok = 0usize;
        let mut q8_ok = 0usize;
        for (ri, row) in dssp.matrix_codes.iter().enumerate() {
            let kc = row.as_bytes()[0];
            let rc = ref_bytes[ri];
            if kc == rc {
                q8_ok += 1;
            }
            if dssp_q3(kc) == dssp_q3(rc) {
                q3_ok += 1;
            }
        }
        let n = ref_bytes.len() as f64;
        let q3_pct = q3_ok as f64 * 100.0 / n;
        let q8_pct = q8_ok as f64 * 100.0 / n;
        assert!(
            q3_pct >= 98.0,
            "{fname} DSSP Q3={q3_pct:.2}% below 98.0% vs MDTraj"
        );
        assert!(
            q8_pct >= 97.0,
            "{fname} DSSP Q8={q8_pct:.2}% below 97.0% vs MDTraj"
        );
    }
}

#[test]
fn kabsch_pbc_com_pca_and_dccm_satisfy_exact_analytical_identities() {
    // 1. Exact analytical 2-mode harmonic Cα trajectory on 4DFR:
    //    Frame t = 0..24 oscillates cleanly along orthogonal modes u1 (amplitude 2.0 A) and u2 (amplitude 1.0 A)
    //    -> Exact PCA variance split MUST be 80.0% (PC1) and 20.0% (PC2), 0.0% (PC3..5)!
    let pdb_text = std::fs::read_to_string(fixtures_dir().join("4DFR.pdb")).expect("read 4DFR");
    let topo = MdTopology::from_text("4DFR.pdb", &pdb_text, true, None).expect("parse 4DFR");
    let base_coords: Vec<f32> = topo
        .solute_atoms
        .iter()
        .flat_map(|a| a.ref_xyz.iter().copied())
        .collect();

    // Verify exact Kabsch rotation recovery on arbitrary proper SO(3) rotation + translation
    let theta = 1.15_f64;
    let (c, s) = (theta.cos(), theta.sin());
    let mut rotated = base_coords.clone();
    for p in rotated.as_chunks_mut::<3>().0 {
        let (x, y, z) = (f64::from(p[0]), f64::from(p[1]), f64::from(p[2]));
        p[0] = (c * x - s * y + 17.5) as f32;
        p[1] = (s * x + c * y - 9.25) as f32;
        p[2] = (z + 4.75) as f32;
    }
    assert!(kabsch_transform_in_place(
        &base_coords,
        &mut rotated,
        &topo.backbone_indices
    ));
    let rmsd = compute_rmsd_subset(&base_coords, &rotated, &topo.backbone_indices).unwrap();
    assert!(
        rmsd < 1e-4,
        "Kabsch exact rigid transform recovery failed: RMSD={rmsd}"
    );

    // Verify PBC COM-anchor re-centers an across-box shifted ligand right back to its native distance
    let box_mat = [80.0_f32, 0.0, 0.0, 0.0, 80.0, 0.0, 0.0, 0.0, 80.0];
    let mut wrapped = base_coords.clone();
    for &li in &topo.ligand_indices {
        wrapped[li * 3] += 80.0;
        wrapped[li * 3 + 1] -= 80.0;
    }
    unwrap_pbc_solute_coords(&topo, &mut wrapped, Some(box_mat));
    let lig_err = compute_rmsd_subset(&base_coords, &wrapped, &topo.ligand_indices).unwrap();
    assert!(
        lig_err < 1e-4,
        "PBC COM unwrap failed to recover shifted ligand: {lig_err}"
    );

    // 2. Build exact 24-frame orthogonal-mode trajectory for PCA & DCCM analytical verification
    let mut traj_pdb = String::new();
    let n_frames = 24usize;
    let ca_set: std::collections::HashMap<usize, usize> = topo
        .ca_indices
        .iter()
        .enumerate()
        .map(|(k, &si)| (si, k))
        .collect();
    let half = topo.ca_indices.len() / 2;

    for t in 0..n_frames {
        let phase = 2.0 * std::f64::consts::PI * (t as f64) / (n_frames as f64);
        let a1 = 2.0 * phase.cos(); // variance prop to 4
        let a2 = 1.0 * (2.0 * phase).sin(); // orthogonal mode, variance prop to 1
        let _ = writeln!(traj_pdb, "MODEL     {:>4}", t + 1);
        for (si, atom) in topo.solute_atoms.iter().enumerate() {
            let mut x = f64::from(atom.ref_xyz[0]);
            let mut y = f64::from(atom.ref_xyz[1]);
            let z = f64::from(atom.ref_xyz[2]);
            if let Some(&ca_slot) = ca_set.get(&si) {
                // Zero-COM antisymmetric breathing along X (first half +a1, second half -a1) and Y
                let sign = if ca_slot < half { 1.0 } else { -1.0 };
                x += sign * a1;
                y += sign * a2;
            }
            let rec = if atom.is_hetatm { "HETATM" } else { "ATOM  " };
            let _ = writeln!(
                traj_pdb,
                "{rec}{:>5} {:<4} {:>3} {}{:>4}    {:>8.3}{:>8.3}{:>8.3}  1.00 20.00          {:>2}",
                (si + 1).min(99999),
                if atom.name.len() < 4 {
                    format!(" {}", atom.name)
                } else {
                    atom.name.clone()
                },
                atom.res_name,
                atom.chain.chars().next().unwrap_or('A'),
                atom.res_seq,
                x,
                y,
                z,
                atom.elem
            );
        }
        traj_pdb.push_str("ENDMDL\n");
    }

    let sess = MdSession::open_memory(
        "pca_analytical".to_string(),
        "4dfr_modes.pdb",
        &traj_pdb,
        None,
        None,
        true,
        None,
    )
    .expect("open analytical traj");
    let rep = sess
        .analyze(&MdAnalyzeRequest {
            session_id: "pca_analytical".to_string(),
            align_mode: MdAlignMode::None,
            compute_sasa: false,
            compute_advanced_dynamics: true,
            ..Default::default()
        })
        .expect("analyze analytical traj");

    let pca = rep.pca_fel.expect("pca report");
    assert!(
        (pca.explained_variance_pct[0] - 80.0).abs() < 0.25,
        "PC1 expected 80.0%, got {}",
        pca.explained_variance_pct[0]
    );
    assert!(
        (pca.explained_variance_pct[1] - 20.0).abs() < 0.25,
        "PC2 expected 20.0%, got {}",
        pca.explained_variance_pct[1]
    );
    assert!(
        pca.explained_variance_pct[2] < 0.05,
        "PC3 expected ~0.0%, got {}",
        pca.explained_variance_pct[2]
    );

    let dccm = rep.dccm.expect("dccm report");
    let g = dccm.grid_size;
    // First-half vs first-half residues move identically (+1.0); first-half vs second-half move opposite (-1.0)
    let c_same = dccm.matrix[g + 2];
    let c_opp = dccm.matrix[g + (g - 2)];
    assert!(
        (c_same - 1.0).abs() < 1e-3,
        "DCCM in-phase pair expected +1.0, got {c_same}"
    );
    assert!(
        (c_opp + 1.0).abs() < 1e-3,
        "DCCM anti-phase pair expected -1.0, got {c_opp}"
    );
}
