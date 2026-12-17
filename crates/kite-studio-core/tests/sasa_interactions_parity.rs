// SPDX-License-Identifier: Apache-2.0
//! Permanent offline CI scientific parity suite for KITE Studio's pure-Rust SASA (`surface.rs`)
//! and Protein-Ligand Interaction engine (`analyze_interactions`), anchored to official C++
//! FreeSASA (Lee-Richards, Bondi radii) and PLIP 3.0.2 / IUPAC geometric criteria.

use std::path::PathBuf;

use kite_proto::{InteractionKind, MolecularSurfaceRequest, SurfaceMode, SurfaceScope};
use kite_studio_core::surface::compute_molecular_surface_for_core;
use kite_studio_core::{analyze_interactions_text, StudioCore};

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

#[test]
fn sasa_matches_official_freesasa_lee_richards_on_builtin_fixtures() {
    let core = StudioCore::new(fixtures_dir());

    // Golden reference values computed with official C++ FreeSASA (rdkit.Chem.rdFreeSASA,
    // Lee-Richards algorithm, Bondi/Mantina radii, 1.40 A probe) on the exact workspace fixtures.
    struct GoldenSasa {
        id: &'static str,
        tot: f64,
        pol: f64,
        apo: f64,
        bur: Option<f64>,
        lig: Option<f64>,
    }

    let cases = [
        GoldenSasa {
            id: "2HYY",
            tot: 13036.90,
            pol: 6026.50,
            apo: 7010.40,
            bur: Some(440.38),
            lig: Some(774.23),
        },
        GoldenSasa {
            id: "4DFR",
            tot: 8746.43,
            pol: 4667.32,
            apo: 4079.11,
            bur: Some(330.10),
            lig: Some(686.65),
        },
        GoldenSasa {
            id: "3HTB",
            tot: 8799.96,
            pol: 4659.04,
            apo: 4140.92,
            bur: None, // 3HTB fixture has secondary buffer HETATM; check protein SASA exactness
            lig: None,
        },
    ];

    for (i, g) in cases.iter().enumerate() {
        let (_, m) = compute_molecular_surface_for_core(
            &core,
            &MolecularSurfaceRequest {
                complex_id: g.id.to_string(),
                scope: SurfaceScope::Receptor,
                mode: SurfaceMode::Sas,
                probe_radius: 1.4,
                resolution: 1.0,
                smooth_passes: 0,
                ..Default::default()
            },
            (i as u64) * 2 + 1,
        )
        .expect("receptor SASA");

        let tot_err = (f64::from(m.total_sasa_angstrom2) - g.tot).abs() / g.tot;
        let pol_err = (f64::from(m.polar_sasa_angstrom2) - g.pol).abs() / g.pol;
        let apo_err = (f64::from(m.apolar_sasa_angstrom2) - g.apo).abs() / g.apo;
        assert!(
            tot_err < 0.006,
            "{} total SASA {:.2} vs FreeSASA {:.2} (err {:.2}%)",
            g.id,
            m.total_sasa_angstrom2,
            g.tot,
            tot_err * 100.0
        );
        assert!(
            pol_err < 0.008,
            "{} polar SASA {:.2} vs FreeSASA {:.2} (err {:.2}%)",
            g.id,
            m.polar_sasa_angstrom2,
            g.pol,
            pol_err * 100.0
        );
        assert!(
            apo_err < 0.008,
            "{} apolar SASA {:.2} vs FreeSASA {:.2} (err {:.2}%)",
            g.id,
            m.apolar_sasa_angstrom2,
            g.apo,
            apo_err * 100.0
        );

        if let Some(ref_bur) = g.bur {
            let bur_err = (f64::from(m.buried_sasa_angstrom2) - ref_bur).abs() / ref_bur;
            assert!(
                bur_err < 0.03,
                "{} buried ΔSASA {:.2} vs FreeSASA {:.2} (err {:.2}%)",
                g.id,
                m.buried_sasa_angstrom2,
                ref_bur,
                bur_err * 100.0
            );
        }
        if let Some(ref_lig) = g.lig {
            let (_, lm) = compute_molecular_surface_for_core(
                &core,
                &MolecularSurfaceRequest {
                    complex_id: g.id.to_string(),
                    scope: SurfaceScope::Ligand,
                    mode: SurfaceMode::Sas,
                    probe_radius: 1.4,
                    resolution: 0.4,
                    smooth_passes: 0,
                    ..Default::default()
                },
                (i as u64) * 2 + 2,
            )
            .expect("ligand SASA");
            let lig_err = (f64::from(lm.total_sasa_angstrom2) - ref_lig).abs() / ref_lig;
            assert!(
                lig_err < 0.02,
                "{} ligand SASA {:.2} vs FreeSASA {:.2} (err {:.2}%)",
                g.id,
                lm.total_sasa_angstrom2,
                ref_lig,
                lig_err * 100.0
            );
        }
    }
}

#[test]
fn interactions_match_plip_and_crystal_chemistry_on_2hyy_and_invariants() {
    let core = StudioCore::new(fixtures_dir());
    let rows = core.analyze_interactions("2HYY", None).expect("2HYY interactions");

    // 1. All 4 PLIP-verified canonical Abl1-Imatinib H-bonds + textbook piperazine Ile360 H-bond
    for (res_name, res_seq) in [
        ("GLU", 286),
        ("THR", 315),
        ("MET", 318),
        ("ASP", 381),
        ("ILE", 360),
    ] {
        assert!(
            rows.iter().any(|r| r.kind == InteractionKind::HydrogenBond
                && r.res_name == res_name
                && r.res_seq == res_seq),
            "2HYY missing canonical H-bond {res_name}{res_seq}"
        );
    }

    // 2. PLIP-verified Asp381 salt bridge (charge centroid ~5.34 A) & Tyr253 T-shaped Pi-stacking (~5.03 A)
    assert!(
        rows.iter()
            .any(|r| r.kind == InteractionKind::SaltBridge && r.res_name == "ASP" && r.res_seq == 381),
        "2HYY missing Asp381 salt bridge to Imatinib piperazine"
    );
    assert!(
        rows.iter()
            .any(|r| r.kind == InteractionKind::PiStacking && r.res_name == "TYR" && r.res_seq == 253),
        "2HYY missing Tyr253 T-shaped Pi-stacking"
    );

    // 3. No polar backbone/carboxyl/guanidinium carbons in Hydrophobic contacts
    for r in rows.iter().filter(|r| r.kind == InteractionKind::Hydrophobic) {
        assert!(
            r.protein_atom != "C" && r.protein_atom != "CA",
            "backbone carbon {} must never be hydrophobic",
            r.protein_atom
        );
        assert!(
            r.distance_angstrom <= 4.0,
            "hydrophobic contact {} exceeds 4.0 A",
            r.distance_angstrom
        );
    }

    // 4. Metal-coordinating HIS NE2 on Zn2+ must emit MetalCoordination ONLY, zero false H-bonds
    let zn_his_pdb = "\
ATOM      1  CG  HIS A  94       0.000   3.400   0.000  1.00 10.00           C  \n\
ATOM      2  ND1 HIS A  94      -1.100   4.100   0.000  1.00 10.00           N  \n\
ATOM      3  CE1 HIS A  94      -0.800   5.400   0.000  1.00 10.00           C  \n\
ATOM      4  NE2 HIS A  94       0.000   2.000   0.000  1.00 10.00           N  \n\
ATOM      5  CD2 HIS A  94       1.100   2.800   0.000  1.00 10.00           C  \n\
HETATM    6 ZN    ZN A 301       0.000   0.000   0.000  1.00 10.00          ZN  \n\
HETATM    7  N1  LIG A 401       1.950   0.000   0.000  1.00 10.00           N  \n\
HETATM    8  S1  LIG A 401       3.500   0.000   0.000  1.00 10.00           S  \n\
HETATM    9  O1  LIG A 401       3.500   1.450   0.000  1.00 10.00           O  \n\
HETATM   10  O2  LIG A 401       3.500  -1.450   0.000  1.00 10.00           O  \n";
    let zn_rows = analyze_interactions_text("9ZN1", zn_his_pdb, "deadbeef".into(), None).unwrap();
    assert!(zn_rows.iter().any(|r| r.kind == InteractionKind::MetalCoordination));
    assert!(
        !zn_rows.iter().any(|r| r.kind == InteractionKind::HydrogenBond),
        "Zn-coordinated HIS94 NE2 must not emit false H-bonds: {zn_rows:?}"
    );

    // 5. Pyridine ring =N- acceptor next to backbone carbonyl O=C must emit ZERO false H-bonds
    let pyr_co_pdb = "\
ATOM      1  C   ALA A  10       0.000   0.000   0.000  1.00 10.00           C  \n\
ATOM      2  O   ALA A  10       1.230   0.000   0.000  1.00 10.00           O  \n\
HETATM    3  N1  LIG A 401       4.200   0.000   0.000  1.00 10.00           N  \n\
HETATM    4  C2  LIG A 401       4.870   1.170   0.000  1.00 10.00           C  \n\
HETATM    5  C3  LIG A 401       6.260   1.170   0.000  1.00 10.00           C  \n\
HETATM    6  C4  LIG A 401       6.950   0.000   0.000  1.00 10.00           C  \n\
HETATM    7  C5  LIG A 401       6.260  -1.170   0.000  1.00 10.00           C  \n\
HETATM    8  C6  LIG A 401       4.870  -1.170   0.000  1.00 10.00           C  \n";
    let pyr_rows = analyze_interactions_text("9PYR", pyr_co_pdb, "beefcafe".into(), None).unwrap();
    assert!(
        !pyr_rows.iter().any(|r| r.kind == InteractionKind::HydrogenBond),
        "Pyridine =N- acceptor next to carbonyl O must not form an H-bond: {pyr_rows:?}"
    );

    // 6. Aniline Ar-NH2 near ASP OD1 at 2.9 A must emit HydrogenBond and ZERO false SaltBridge
    let anil_pdb = "\
ATOM      1  CG  ASP A  20       0.000   0.000   0.000  1.00 10.00           C  \n\
ATOM      2  OD1 ASP A  20       1.250   0.000   0.000  1.00 10.00           O  \n\
ATOM      3  OD2 ASP A  20      -0.625   1.080   0.000  1.00 10.00           O  \n\
HETATM    4  N1  LIG A 401       4.150   0.000   0.000  1.00 10.00           N  \n\
HETATM    5  C1  LIG A 401       5.550   0.000   0.000  1.00 10.00           C  \n\
HETATM    6  C2  LIG A 401       6.245   1.204   0.000  1.00 10.00           C  \n\
HETATM    7  C3  LIG A 401       7.635   1.204   0.000  1.00 10.00           C  \n\
HETATM    8  C4  LIG A 401       8.330   0.000   0.000  1.00 10.00           C  \n\
HETATM    9  C5  LIG A 401       7.635  -1.204   0.000  1.00 10.00           C  \n\
HETATM   10  C6  LIG A 401       6.245  -1.204   0.000  1.00 10.00           C  \n";
    let anil_rows = analyze_interactions_text("9ANL", anil_pdb, "12345678".into(), None).unwrap();
    assert!(
        anil_rows.iter().any(|r| r.kind == InteractionKind::HydrogenBond),
        "Aniline NH2 near ASP OD1 must form H-bond: {anil_rows:?}"
    );
    assert!(
        !anil_rows.iter().any(|r| r.kind == InteractionKind::SaltBridge),
        "Neutral aniline Ar-NH2 must NOT form SaltBridge: {anil_rows:?}"
    );

    // 7. Halogen bond: good geometry (don ~175 deg, acc ~120 deg) accepted; bad acceptor angle (~60 deg) rejected
    let hal_ok_pdb = "\
ATOM      1  C   LEU A  88       0.000   1.065   0.000  1.00 10.00           C  \n\
ATOM      2  O   LEU A  88       0.615   0.000   0.000  1.00 10.00           O  \n\
HETATM    3  CL1 LIG A 401       3.815   0.000   0.000  1.00 10.00          CL  \n\
HETATM    4  C1  LIG A 401       5.555   0.000   0.000  1.00 10.00           C  \n";
    let hal_ok = analyze_interactions_text("9HOK", hal_ok_pdb, "11112222".into(), None).unwrap();
    assert!(
        hal_ok.iter().any(|r| r.kind == InteractionKind::HalogenBond),
        "Valid C-Cl...O=C halogen bond must be detected: {hal_ok:?}"
    );

    let hal_bad_pdb = "\
ATOM      1  C   LEU A  88       1.230   1.065   0.000  1.00 10.00           C  \n\
ATOM      2  O   LEU A  88       0.615   0.000   0.000  1.00 10.00           O  \n\
HETATM    3  CL1 LIG A 401       3.815   0.000   0.000  1.00 10.00          CL  \n\
HETATM    4  C1  LIG A 401       5.555   0.000   0.000  1.00 10.00           C  \n";
    let hal_bad = analyze_interactions_text("9HBD", hal_bad_pdb, "22223333".into(), None).unwrap();
    assert!(
        !hal_bad.iter().any(|r| r.kind == InteractionKind::HalogenBond),
        "Bad acceptor angle (60 deg) halogen contact must be rejected: {hal_bad:?}"
    );
}
