// SPDX-License-Identifier: Apache-2.0
//! Permanent regression tests for post-Claude Codex audit findings (`T-6a`, `T-6b`, `T-4 / R-6`,
//! `T-5 / R-5`, and `C-05` metal/cofactor consistency).

mod common;

use std::path::PathBuf;

use kite_proto::{
    ApexPipeline, CofactorRetention, DockingJobSpec, ExecutionConfig, ExecutionProfile,
    ExternalBinaryProtocol, GridBox, KiteErrorCode, KiteProfile, LigandCoordinateMode,
    LigandFormat, LigandPrepConfig, MetalRetention, PrepConfig, ReceptorFormat,
    UploadLigandsRequest, UploadReceptorRequest,
};
use kite_studio_core::formats::detect_stereo_defining_explicit_h;
use kite_studio_core::{parse_pdb_file, StudioCore};

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

/// Minimal synthetic PDB with protein, biological cofactors (`NAP` near pocket + `FAD` far),
/// buffers (`EDO`, `IMD`), supported metal (`ZN`), unsupported heavy metal (`PT`),
/// and optional duplicate drug instances (`DRG A:501` + `DRG B:502`) + unknown HETATM (`UNK A:601`).
fn build_t6a_pdb(include_bound_drugs: bool) -> String {
    let mut s = String::from(
        "\
ATOM      1  N   ALA A  10      10.000  10.000  10.000  1.00 10.00           N  
ATOM      2  CA  ALA A  10      11.458  10.000  10.000  1.00 10.00           C  
ATOM      3  C   ALA A  10      12.000  11.420  10.000  1.00 10.00           C  
ATOM      4  O   ALA A  10      11.300  12.400  10.000  1.00 10.00           O  
ATOM      5  H   ALA A  10       9.500   9.200  10.000  1.00 10.00           H  
HETATM   10  PA  NAP A 201      14.000  10.000  10.000  1.00 10.00           P  
HETATM   11  O1A NAP A 201      15.200  10.500  10.000  1.00 10.00           O  
HETATM   12  C5B NAP A 201      14.000   8.600  10.000  1.00 10.00           C  
HETATM   13  N9A NAP A 201      15.100   7.900  10.000  1.00 10.00           N  
HETATM   20  P   FAD B 301      60.000  60.000  60.000  1.00 10.00           P  
HETATM   21  O1P FAD B 301      61.200  60.000  60.000  1.00 10.00           O  
HETATM   30  C1  EDO A 203      16.000  12.000  10.000  1.00 10.00           C  
HETATM   31  O1  EDO A 203      17.200  12.000  10.000  1.00 10.00           O  
HETATM   32  N1  IMD A 207      18.000  14.000  10.000  1.00 10.00           N  
HETATM   33  C2  IMD A 207      19.200  14.000  10.000  1.00 10.00           C  
HETATM   40 ZN   ZN  A 401      12.500   9.500  11.500  1.00 10.00          ZN  
HETATM   41 PT   PT  A 402      25.000  25.000  25.000  1.00 10.00          PT  
",
    );
    if include_bound_drugs {
        s.push_str(
            "\
HETATM   50  C1  DRG A 501      13.000  11.000  12.000  1.00 10.00           C  
HETATM   51  C2  DRG A 501      14.200  11.400  12.000  1.00 10.00           C  
HETATM   52  N1  DRG A 501      14.900  12.500  12.000  1.00 10.00           N  
HETATM   53  O1  DRG A 501      12.200  11.900  12.000  1.00 10.00           O  
HETATM   54  C3  DRG A 501      13.000   9.800  12.800  1.00 10.00           C  
HETATM   60  C1  DRG B 502      40.000  40.000  40.000  1.00 10.00           C  
HETATM   61  C2  DRG B 502      41.200  40.000  40.000  1.00 10.00           C  
HETATM   70  C1  UNK A 601      16.500   9.000  11.000  1.00 10.00           C  
",
        );
    }
    s.push_str("END\n");
    s
}

fn build_t6a_mmcif(include_bound_drugs: bool) -> String {
    let mut s = String::from(
        "\
data_T6A_CIF
_entry.id T6A_CIF
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.auth_atom_id
_atom_site.label_alt_id
_atom_site.auth_comp_id
_atom_site.auth_asym_id
_atom_site.auth_seq_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
ATOM 1 N N . ALA A 10 10.0 10.0 10.0
ATOM 2 C CA . ALA A 10 11.458 10.0 10.0
ATOM 3 C C . ALA A 10 12.0 11.42 10.0
ATOM 4 O O . ALA A 10 11.3 12.4 10.0
ATOM 5 H H . ALA A 10 9.5 9.2 10.0
HETATM 10 P PA . NAP A 201 14.0 10.0 10.0
HETATM 11 O O1A . NAP A 201 15.2 10.5 10.0
HETATM 12 C C5B . NAP A 201 14.0 8.6 10.0
HETATM 13 N N9A . NAP A 201 15.1 7.9 10.0
HETATM 20 P P . FAD B 301 60.0 60.0 60.0
HETATM 21 O O1P . FAD B 301 61.2 60.0 60.0
HETATM 30 C C1 . EDO A 203 16.0 12.0 10.0
HETATM 31 O O1 . EDO A 203 17.2 12.0 10.0
HETATM 32 N N1 . IMD A 207 18.0 14.0 10.0
HETATM 33 C C2 . IMD A 207 19.2 14.0 10.0
HETATM 40 ZN ZN . ZN A 401 12.5 9.5 11.5
HETATM 41 PT PT . PT A 402 25.0 25.0 25.0
",
    );
    if include_bound_drugs {
        s.push_str(
            "\
HETATM 50 C C1 . DRG A 501 13.0 11.0 12.0
HETATM 51 C C2 . DRG A 501 14.2 11.4 12.0
HETATM 52 N N1 . DRG A 501 14.9 12.5 12.0
HETATM 53 O O1 . DRG A 501 12.2 11.9 12.0
HETATM 54 C C3 . DRG A 501 13.0 9.8 12.8
HETATM 60 C C1 . DRG B 502 40.0 40.0 40.0
HETATM 61 C C2 . DRG B 502 41.2 40.0 40.0
HETATM 70 C C1 . UNK A 601 16.5 9.0 11.0
",
        );
    }
    s
}

#[test]
fn t6a_cofactors_buffers_metals_and_duplicate_resnames_in_pdb_and_mmcif() {
    let core = StudioCore::new(fixtures_dir());

    for (tag, fmt, content_apo, content_holo) in [
        ("PDB", ReceptorFormat::Pdb, build_t6a_pdb(false), build_t6a_pdb(true)),
        ("CIF", ReceptorFormat::Mmcif, build_t6a_mmcif(false), build_t6a_mmcif(true)),
    ] {
        // 1. Apo receptor with NAP + FAD + EDO + IMD + ZN + PT (5SD5_HWI motif!)
        let up_apo = core
            .register_receptor(UploadReceptorRequest {
                filename: format!("t6a_apo_{tag}.{}", if fmt == ReceptorFormat::Pdb { "pdb" } else { "cif" }),
                id: Some(format!("T6A_APO_{tag}")),
                format: Some(fmt),
                content: content_apo,
            })
            .expect("register apo");

        assert_eq!(up_apo.summary.ligand_atom_count, 0, "{tag}: NAP/FAD must NEVER be stolen as bound ligand");
        assert!(up_apo.prep_report.metal_cofactors.iter().any(|l| l.contains("NAP A:201")), "{tag}: {:?}", up_apo.prep_report.metal_cofactors);
        assert!(up_apo.prep_report.metal_cofactors.iter().any(|l| l.contains("FAD B:301")), "{tag}: {:?}", up_apo.prep_report.metal_cofactors);
        assert!(up_apo.prep_report.metal_cofactors.iter().any(|l| l.contains("ZN A:401")), "{tag}: {:?}", up_apo.prep_report.metal_cofactors);
        assert!(up_apo.prep_report.warnings.iter().any(|w| w.contains("Unsupported metal ion PT")), "{tag}: {:?}", up_apo.prep_report.warnings);
        assert!(!up_apo.prep_report.warnings.iter().any(|w| w.contains("Clean receptor confirmed")), "{tag}: {:?}", up_apo.prep_report.warnings);
        assert_eq!(up_apo.prep_report.stripped_buffer_atoms, 4, "{tag}: EDO(2)+IMD(2)=4");

        // RetainAll keeps NAP + FAD; buffers EDO/IMD are removed
        let nap_all = up_apo.prep_report.het_group_decisions.iter().find(|d| d.res_name == "NAP").expect("NAP decision");
        assert_eq!(nap_all.role, "cofactor");
        assert_eq!(nap_all.action, "retained");
        assert_eq!(nap_all.atom_count, 4);
        let edo_dec = up_apo.prep_report.het_group_decisions.iter().find(|d| d.res_name == "EDO").expect("EDO decision");
        assert_eq!(edo_dec.role, "solvent_buffer");
        assert_eq!(edo_dec.action, "removed");
        let imd_dec = up_apo.prep_report.het_group_decisions.iter().find(|d| d.res_name == "IMD").expect("IMD decision");
        assert_eq!(imd_dec.role, "solvent_buffer");
        assert_eq!(imd_dec.action, "removed");

        // RetainPocketOnly with GridBox near NAP keeps NAP A:201, removes distant FAD B:301
        let pocket_box = GridBox {
            center: [14.0, 10.0, 10.0],
            size: [14.0, 14.0, 14.0],
            padding_angstrom: 4.0,
        };
        let prep_pocket = PrepConfig {
            cofactor_retention: CofactorRetention::RetainPocketOnly,
            ..Default::default()
        };
        let rep_pocket = core
            .inspect_receptor_prep_with_config_and_box(&up_apo.summary.id, &prep_pocket, Some(&pocket_box))
            .expect("pocket prep");
        let nap_pk = rep_pocket.het_group_decisions.iter().find(|d| d.res_name == "NAP").unwrap();
        let fad_pk = rep_pocket.het_group_decisions.iter().find(|d| d.res_name == "FAD").unwrap();
        assert_eq!(nap_pk.action, "retained", "{tag}: pocket NAP retained");
        assert_eq!(fad_pk.action, "removed", "{tag}: distant FAD removed under PocketOnly");

        // StripAll removes both NAP & FAD; metal StripAll removes ZN
        let prep_strip = PrepConfig {
            cofactor_retention: CofactorRetention::StripAll,
            metal_retention: MetalRetention::StripAll,
            ..Default::default()
        };
        let rep_strip = core
            .inspect_receptor_prep_with_config_and_box(&up_apo.summary.id, &prep_strip, Some(&pocket_box))
            .expect("strip prep");
        assert_eq!(rep_strip.het_group_decisions.iter().find(|d| d.res_name == "NAP").unwrap().action, "removed");
        assert_eq!(rep_strip.het_group_decisions.iter().find(|d| d.res_name == "FAD").unwrap().action, "removed");
        assert_eq!(rep_strip.het_group_decisions.iter().find(|d| d.res_name == "ZN").unwrap().action, "removed");
        assert!(rep_strip.retained_cofactors.is_empty());

        // 2. Holo receptor with duplicate resname DRG A:501 (primary bound ligand) + DRG B:502 (secondary copy) + UNK A:601
        let up_holo = core
            .register_receptor(UploadReceptorRequest {
                filename: format!("t6a_holo_{tag}.{}", if fmt == ReceptorFormat::Pdb { "pdb" } else { "cif" }),
                id: Some(format!("T6A_HOLO_{tag}")),
                format: Some(fmt),
                content: content_holo,
            })
            .expect("register holo");
        assert_eq!(up_holo.summary.ligand_res, "DRG");
        assert_eq!(up_holo.summary.ligand_atom_count, 5, "{tag}: only primary DRG A:501 (5 atoms) extracted");
        let drg_a = up_holo.prep_report.het_group_decisions.iter().find(|d| d.res_name == "DRG" && d.chain == "A" && d.res_seq == 501).expect("DRG A:501");
        let drg_b = up_holo.prep_report.het_group_decisions.iter().find(|d| d.res_name == "DRG" && d.chain == "B" && d.res_seq == 502).expect("DRG B:502 must not be silently dropped");
        let unk_a = up_holo.prep_report.het_group_decisions.iter().find(|d| d.res_name == "UNK").expect("UNK A:601");
        assert_eq!(drg_a.role, "bound_ligand");
        assert_eq!(drg_b.role, "other_hetatm");
        assert_eq!(drg_b.atom_count, 2);
        assert_eq!(unk_a.role, "other_hetatm");
    }
}

/// Z-imine (`HN=C(NH2)(NH-CH3)`): exact chemical motif of `7ZYS_KNR` bond `0-14`.
fn sdf_z_imine_with_explicit_h(bond_stereo_flag: u8) -> String {
    format!(
        "\
Z_IMINE_EXPLICIT
     RDKit          3D

  6  5  0  0  0  0  0  0  0  0999 V2000
    0.0000    1.2800    0.1000 N   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.1500   -0.7000    0.0500 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.1500   -0.7000   -0.0500 N   0  0  0  0  0  0  0  0  0  0  0  0
    2.4000   -0.1000    0.1500 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.8500    1.8000    0.2000 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2{:>3}  0  0  0
  2  3  1  0  0  0  0
  2  4  1  0  0  0  0
  4  5  1  0  0  0  0
  1  6  1  0  0  0  0
M  END
$$$$
",
        bond_stereo_flag
    )
}

/// E-imine (`HN=C(NH2)(NH-CH3)` trans).
fn sdf_e_imine_with_explicit_h() -> String {
    "\
E_IMINE_EXPLICIT
     RDKit          3D

  6  5  0  0  0  0  0  0  0  0999 V2000
    0.0000    1.2800    0.1000 N   0  0  0  0  0  0  0  0  0  0  0  0
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -1.1500   -0.7000    0.0500 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.1500   -0.7000   -0.0500 N   0  0  0  0  0  0  0  0  0  0  0  0
    2.4000   -0.1000    0.1500 C   0  0  0  0  0  0  0  0  0  0  0  0
    0.8500    1.8000    0.2000 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2  0  0  0  0
  2  3  1  0  0  0  0
  2  4  1  0  0  0  0
  4  5  1  0  0  0  0
  1  6  1  0  0  0  0
M  END
$$$$
"
    .to_string()
}

/// Ordinary aliphatic amine with explicit H (no stereogenic H loss on stripping).
fn sdf_ordinary_explicit_h() -> String {
    "\
ORDINARY_H
     RDKit          3D

  3  2  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.4600    0.0000    0.2000 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.9500    0.8500    0.4000 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  2  3  1  0  0  0  0
M  END
$$$$
"
    .to_string()
}

/// 2D chiral center with wedged explicit H (`bond_stereo = 1`, all `Z = 0`).
fn sdf_2d_wedged_chiral_h() -> String {
    "\
CHIRAL_2D_WEDGE_H
     RDKit          2D

  5  4  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.4000    0.0000    0.0000 F   0  0  0  0  0  0  0  0  0  0  0  0
   -0.7000    1.2000    0.0000 Cl  0  0  0  0  0  0  0  0  0  0  0  0
   -0.7000   -1.2000    0.0000 Br  0  0  0  0  0  0  0  0  0  0  0  0
    0.0000   -1.0000    0.0000 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  1  3  1  0  0  0  0
  1  4  1  0  0  0  0
  1  5  1  1  0  0  0
M  END
$$$$
"
    .to_string()
}

#[test]
fn t4_r6_detects_stereo_defining_h_accurately_across_z_e_undefined_ordinary_and_2d() {
    // Z-imine -> detected on 0-based bond 0-1
    let (z_ligs, _) = kite_studio_core::formats::sdf::parse_sdf_library("z.sdf", &sdf_z_imine_with_explicit_h(0)).unwrap();
    let z_warns = detect_stereo_defining_explicit_h(&z_ligs[0]);
    assert_eq!(z_warns.len(), 1, "Z-imine must be flagged: {z_warns:?}");
    assert_eq!(z_warns[0].bond_atoms_zero_based, Some((0, 1)));

    // E-imine -> detected on 0-based bond 0-1
    let (e_ligs, _) = kite_studio_core::formats::sdf::parse_sdf_library("e.sdf", &sdf_e_imine_with_explicit_h()).unwrap();
    let e_warns = detect_stereo_defining_explicit_h(&e_ligs[0]);
    assert_eq!(e_warns.len(), 1, "E-imine must be flagged: {e_warns:?}");

    // Explicitly undefined double bond (MDL stereo=3) -> NEVER invent stereo!
    let (u_ligs, _) = kite_studio_core::formats::sdf::parse_sdf_library("u.sdf", &sdf_z_imine_with_explicit_h(3)).unwrap();
    let u_warns = detect_stereo_defining_explicit_h(&u_ligs[0]);
    assert!(u_warns.is_empty(), "undefined stereo=3 bond must not be flagged: {u_warns:?}");

    // Ordinary aliphatic/amine explicit H -> NOT flagged
    let (ord_ligs, _) = kite_studio_core::formats::sdf::parse_sdf_library("ord.sdf", &sdf_ordinary_explicit_h()).unwrap();
    let ord_warns = detect_stereo_defining_explicit_h(&ord_ligs[0]);
    assert!(ord_warns.is_empty(), "ordinary C-H/N-H must not be flagged: {ord_warns:?}");

    // 2D wedged chiral H -> detected
    let (c2d_ligs, _) = kite_studio_core::formats::sdf::parse_sdf_library("c2d.sdf", &sdf_2d_wedged_chiral_h()).unwrap();
    let c2d_warns = detect_stereo_defining_explicit_h(&c2d_ligs[0]);
    assert_eq!(c2d_warns.len(), 1, "2D wedged chiral H must be flagged: {c2d_warns:?}");
    assert_eq!(c2d_warns[0].kind, "wedged_chiral_h");
}

#[test]
fn t4_r6_apex_blocks_strip_off_and_lossy_stereo_h_before_spawning_motor() {
    let core = StudioCore::new(fixtures_dir());
    let up_rec = core
        .register_receptor(UploadReceptorRequest {
            filename: "t4_rec.pdb".to_string(),
            id: Some("T4_REC".to_string()),
            format: Some(ReceptorFormat::Pdb),
            content: build_t6a_pdb(false),
        })
        .expect("register rec");
    let up_lig = core
        .register_ligands(UploadLigandsRequest {
            filename: "z_imine.sdf".to_string(),
            format: Some(LigandFormat::Sdf),
            content: sdf_z_imine_with_explicit_h(0),
        })
        .expect("register lig");
    let lig_id = up_lig.added[0].ligand_id.clone();

    let mock_bin = common::get_or_compile_mock_kite();
    let base_spec = |strip_h: bool, allow_lossy: bool| DockingJobSpec {
        complex_id: up_rec.summary.id.clone(),
        ligand_id: Some(lig_id.clone()),
        grid_box: GridBox {
            center: [14.0, 10.0, 10.0],
            size: [20.0, 20.0, 20.0],
            padding_angstrom: 4.0,
        },
        pipeline: ApexPipeline::Dock,
        profile: KiteProfile::Cruise,
        prep: PrepConfig {
            ligand: LigandPrepConfig {
                strip_explicit_h: strip_h,
                assign_partial_charges: true,
                allow_torsion_sampling: true,
                coordinate_mode: LigandCoordinateMode::PreserveOriginal,
                allow_lossy_stereo_h_strip: allow_lossy,
                ..Default::default()
            },
            ..Default::default()
        },
        execution: ExecutionConfig {
            profile: ExecutionProfile::ExternalBinary,
            kite_bin_path: Some(mock_bin.display().to_string()),
            protocol: ExternalBinaryProtocol::KiteCli,
            ..Default::default()
        },
        ..Default::default()
    };

    // 1. Strip H OFF on External KITE Apex with explicit-H ligand -> blocked honestly (INVALID_DOCKING_CONFIG)
    let err_off = core
        .run_docking_job(base_spec(false, false))
        .expect_err("Apex must reject strip_explicit_h=false when explicit H present");
    assert_eq!(err_off.to_structured_error().code, KiteErrorCode::InvalidDockingConfig);

    // 2. Strip H ON, allow_lossy=false on Z-imine -> blocked BEFORE motor call (STEREO_DEFINING_H_LOSS)
    let err_block = core
        .run_docking_job(base_spec(true, false))
        .expect_err("Z-imine must block by default before calling motor");
    let se_block = err_block.to_structured_error();
    assert_eq!(se_block.code, KiteErrorCode::StereoDefiningHLoss);
    assert!(se_block.message.contains("0-1"), "must report exact bond indices: {}", se_block.message);

    // 3. Strip H ON, allow_lossy=true -> explicitly opted in, succeeds and records in InputPrepAudit + RunManifest
    let res_ok = core
        .run_docking_job(base_spec(true, true))
        .expect("explicit opt-in must succeed");
    let audit = res_ok.input_prep_audit.as_ref().expect("input_prep_audit present");
    assert!(audit.lossy_stereo_h_stripped);
    assert_eq!(audit.ligand_dim_tag, "3D");
    assert_eq!(audit.coordinate_mode, LigandCoordinateMode::PreserveOriginal);
    assert_eq!(audit.translation_vector_angstrom, [0.0, 0.0, 0.0]);
    assert!(audit.het_group_decisions.iter().any(|d| d.res_name == "NAP" && d.action == "retained"));
    assert!(audit.het_group_decisions.iter().any(|d| d.res_name == "EDO" && d.action == "removed"));
}

#[test]
fn t5_r5_real_unreadable_input_file_keeps_io_error_code() {
    let missing = fixtures_dir().join("definitely_nonexistent_t5_input.pdb");
    let err = parse_pdb_file("NOPE", &missing).expect_err("missing input PDB must fail");
    let se = err.to_structured_error();
    assert_eq!(se.code, KiteErrorCode::IoError);
    assert!(se.message.to_ascii_lowercase().contains("failed to read"), "msg={}", se.message);
}

/// Protonated sulfoxide (`R1-S(=O-H)-R2`, modeling CASF-2016 `3dx2`): terminal chalcogen `S=O-H`
/// is a labile protonation tautomer, NEVER a Z/E double-bond stereocenter.
fn sdf_protonated_sulfoxide_explicit_h() -> String {
    "\
PROTONATED_SULFOXIDE
     RDKit          3D

  6  5  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 S   0  0  0  0  0  0  0  0  0  0  0  0
    1.5200    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
   -0.9000    1.5000    0.3000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.9000   -1.5000   -0.3000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -2.3000   -1.5000   -0.3000 N   0  0  0  0  0  0  0  0  0  0  0  0
    2.0500    0.8200    0.1500 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2  0  0  0  0
  1  3  1  0  0  0  0
  1  4  1  0  0  0  0
  4  5  1  0  0  0  0
  2  6  1  0  0  0  0
M  END
$$$$
"
    .to_string()
}

/// Protonated carbonyl (`R1-C(=O-H)-R2`, modeling CASF-2016 `3g2z`): terminal `C=O-H` oxonium
/// proton is never a configurationally stable Z/E stereocenter.
fn sdf_protonated_carbonyl_explicit_h() -> String {
    "\
PROTONATED_CARBONYL
     RDKit          3D

  6  5  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
    1.2600    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.9500    1.3000    0.1000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.9500   -1.3000   -0.1000 C   0  0  0  0  0  0  0  0  0  0  0  0
    3.3500   -1.3000   -0.1000 O   0  0  0  0  0  0  0  0  0  0  0  0
   -0.5500    0.8000    0.1000 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2  0  0  0  0
  2  3  1  0  0  0  0
  2  4  1  0  0  0  0
  4  5  1  0  0  0  0
  1  6  1  0  0  0  0
M  END
$$$$
"
    .to_string()
}

/// Asymmetric guanidine (`HN=C(NH2)(NHR)`, modeling CASF-2016 `3bv9`): genuine `N=C` E/Z
/// stereo-defining explicit H that MUST remain blocked when stripping H without opt-in.
fn sdf_asymmetric_guanidine_explicit_h() -> String {
    "\
ASYM_GUANIDINE
     RDKit          3D

  6  5  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.2900    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    1.9800    1.1500    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.9800   -1.1500    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0
    3.4200   -1.1500    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.5200    0.8600    0.0500 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2  0  0  0  0
  2  3  1  0  0  0  0
  2  4  1  0  0  0  0
  4  5  1  0  0  0  0
  1  6  1  0  0  0  0
M  END
$$$$
"
    .to_string()
}

#[test]
fn beta3_stereo_h_guard_unblocks_chalcogen_double_bonds_while_preserving_imine_guanidine() {
    let (so_ligs, _) = kite_studio_core::formats::sdf::parse_sdf_library(
        "so.sdf",
        &sdf_protonated_sulfoxide_explicit_h(),
    )
    .unwrap();
    let so_warns = detect_stereo_defining_explicit_h(&so_ligs[0]);
    assert!(
        so_warns.is_empty(),
        "R2S=O-H (3dx2 pattern) must not trigger E/Z stereo-H block: {so_warns:?}"
    );

    let (co_ligs, _) = kite_studio_core::formats::sdf::parse_sdf_library(
        "co.sdf",
        &sdf_protonated_carbonyl_explicit_h(),
    )
    .unwrap();
    let co_warns = detect_stereo_defining_explicit_h(&co_ligs[0]);
    assert!(
        co_warns.is_empty(),
        "R2C=O-H (3g2z pattern) must not trigger E/Z stereo-H block: {co_warns:?}"
    );

    let (gn_ligs, _) = kite_studio_core::formats::sdf::parse_sdf_library(
        "gn.sdf",
        &sdf_asymmetric_guanidine_explicit_h(),
    )
    .unwrap();
    let gn_warns = detect_stereo_defining_explicit_h(&gn_ligs[0]);
    assert_eq!(
        gn_warns.len(),
        1,
        "Asymmetric guanidine HN=C(N)(NR) (3bv9 pattern) must remain strictly blocked: {gn_warns:?}"
    );
    assert_eq!(gn_warns[0].kind, "double_bond_ez");
    assert_eq!(gn_warns[0].bond_atoms_zero_based, Some((0, 1)));

    // Aldimine R-CH=NH with explicit N-H and implicit C-H -> MUST still be flagged (P1-7)
    let aldimine_sdf = "\
ALDIMINE_IMPLICIT_CH
     RDKit          3D

  4  3  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.2800    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
    2.0200    1.2600    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.5200    0.8500    0.0500 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2  0  0  0  0
  2  3  1  0  0  0  0
  1  4  1  0  0  0  0
M  END
$$$$
";
    let (ald_ligs, _) =
        kite_studio_core::formats::sdf::parse_sdf_library("ald.sdf", aldimine_sdf).unwrap();
    let ald_warns = detect_stereo_defining_explicit_h(&ald_ligs[0]);
    assert_eq!(
        ald_warns.len(),
        1,
        "Aldimine R-CH=NH with implicit C-H must still flag E/Z stereo-defining N-H: {ald_warns:?}"
    );

    // Diazene R-N=NH -> MUST still be flagged (P1-7)
    let diazene_sdf = "\
DIAZENE_NH
     RDKit          3D

  4  3  0  0  0  0  0  0  0  0999 V2000
    0.0000    0.0000    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.2500    0.0000    0.0000 N   0  0  0  0  0  0  0  0  0  0  0  0
    1.9800    1.2200    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   -0.5200    0.8500    0.0500 H   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  2  0  0  0  0
  2  3  1  0  0  0  0
  1  4  1  0  0  0  0
M  END
$$$$
";
    let (dz_ligs, _) =
        kite_studio_core::formats::sdf::parse_sdf_library("dz.sdf", diazene_sdf).unwrap();
    let dz_warns = detect_stereo_defining_explicit_h(&dz_ligs[0]);
    assert_eq!(
        dz_warns.len(),
        1,
        "Diazene R-N=NH must still flag E/Z stereo-defining N-H: {dz_warns:?}"
    );
}
