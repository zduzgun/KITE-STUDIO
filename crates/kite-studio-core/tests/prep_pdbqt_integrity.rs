// SPDX-License-Identifier: Apache-2.0
//! v0.4.0 Unified Chemical Graph (`prep-v2-chemgraph`) Integrity Regression Suite:
//! 18 chemically reviewed edge-case ligands verified through `prepare_ligand_atoms`,
//! `audit_ligand_chemistry`, Gasteiger-Marsili PEOE charge conservation, and serialized
//! AutoDock Vina `.pdbqt` output (`build_vina_ligand_pdbqt`), plus real crystal receptor+ligand
//! provenance and net-charge checks on 2HYY, 3HTB, and 4DFR.

use std::path::PathBuf;

use kite_proto::{PrepConfig, ProtonationMode};
use kite_studio_core::apex::prep::{
    audit_ligand_chemistry, prepare_ligand_atoms, PREP_PROTOCOL_VERSION,
};
use kite_studio_core::apex::vina::{build_vina_ligand_pdbqt, VinaLigandPdbqtInput};
use kite_studio_core::{CanonicalAtomId, ParsedAtom, StudioCore};

fn lig_atom(idx: i32, name: &str, elem: &str, xyz: [f32; 3]) -> ParsedAtom {
    ParsedAtom {
        id: CanonicalAtomId {
            model: 0,
            chain: "L".to_string(),
            res_seq: 1,
            ins_code: ' ',
            atom_name: name.to_string(),
            alt_loc: ' ',
            res_name: "LIG".to_string(),
        },
        serial: idx + 1,
        x: xyz[0],
        y: xyz[1],
        z: xyz[2],
        elem: elem.to_string(),
        is_hetatm: true,
        b_factor: Some(20.0),
    }
}

/// Parses PDBQT `ATOM`/`HETATM` lines into `(atom_name, ad4_type, partial_charge)`.
fn parse_pdbqt_atoms(pdbqt: &str) -> Vec<(String, String, f64)> {
    let mut out = Vec::new();
    for line in pdbqt.lines() {
        if line.starts_with("ATOM  ") || line.starts_with("HETATM") {
            let name = line.get(12..16).unwrap_or("").trim().to_string();
            let tokens: Vec<&str> = line.split_whitespace().collect();
            let ad_type = tokens.last().copied().unwrap_or("").to_string();
            let charge = tokens
                .len()
                .checked_sub(2)
                .and_then(|i| tokens[i].parse::<f64>().ok())
                .unwrap_or(0.0);
            out.push((name, ad_type, charge));
        }
    }
    out
}

/// Parses PDBQT `ATOM`/`HETATM` coordinates for a given AD4 type (e.g. `"HD"`).
fn parse_pdbqt_coords_of_type(pdbqt: &str, target_ad: &str) -> Vec<[f64; 3]> {
    let mut out = Vec::new();
    for line in pdbqt.lines() {
        if (line.starts_with("ATOM  ") || line.starts_with("HETATM")) && line.len() >= 54 {
            let ad_type = line.split_whitespace().last().unwrap_or("");
            if ad_type == target_ad {
                let x = line[30..38].trim().parse::<f64>().unwrap_or(0.0);
                let y = line[38..46].trim().parse::<f64>().unwrap_or(0.0);
                let z = line[46..54].trim().parse::<f64>().unwrap_or(0.0);
                out.push([x, y, z]);
            }
        }
    }
    out
}

fn net_pdbqt_charge(parsed: &[(String, String, f64)]) -> f64 {
    parsed.iter().map(|(_, _, q)| *q).sum()
}

fn run_fixture(
    name: &str,
    atoms: &[ParsedAtom],
    bonds: &[(usize, usize)],
    explicit_orders: Option<&[u8]>,
    explicit_h: &[[f64; 3]],
    prep: &PrepConfig,
) -> (
    kite_proto::ChemicalPrepAudit,
    kite_studio_core::apex::vina::GeneratedLigandPdbqt,
    Vec<(String, String, f64)>,
) {
    let prepped = prepare_ligand_atoms(atoms, bonds, explicit_h, prep);
    let audit = audit_ligand_chemistry(atoms, bonds, explicit_h, prep);
    let pdbqt = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
        mol_name: name,
        atoms,
        prepped_atoms: &prepped,
        bonds,
        explicit_orders,
        explicit_h,
        allow_torsions: true,
        centroid: [0.0, 0.0, 0.0],
        prep_config: Some(prep),
    });
    let parsed = parse_pdbqt_atoms(&pdbqt.pdbqt_text);
    if pdbqt.unsupported_elements.is_empty() {
        assert!(
            pdbqt.pdbqt_text.contains("ROOT")
                && pdbqt.pdbqt_text.contains("ENDROOT")
                && pdbqt.pdbqt_text.contains("TORSDOF"),
            "{name}: PDBQT must contain ROOT/ENDROOT/TORSDOF"
        );
    } else {
        assert!(
            pdbqt.pdbqt_text.is_empty(),
            "{name}: PDBQT builder must refuse emitting text when unsupported elements exist"
        );
    }
    (audit, pdbqt, parsed)
}

fn ad_type_of(parsed: &[(String, String, f64)], atom_name: &str) -> String {
    parsed
        .iter()
        .find(|(n, _, _)| n == atom_name)
        .map(|(_, t, _)| t.clone())
        .unwrap_or_else(|| panic!("atom {atom_name} not found in PDBQT: {parsed:?}"))
}

fn count_ad_type(parsed: &[(String, String, f64)], ad: &str) -> usize {
    parsed.iter().filter(|(_, t, _)| t == ad).count()
}

fn has_warning(audit: &kite_proto::ChemicalPrepAudit, code: &str) -> bool {
    audit.warnings.iter().any(|w| w.code == code)
}

fn planar_ring_coords(sides: usize, radius: f32) -> Vec<[f32; 3]> {
    (0..sides)
        .map(|i| {
            let theta = (i as f32) * std::f32::consts::TAU / (sides as f32);
            [radius * theta.cos(), radius * theta.sin(), 0.0]
        })
        .collect()
}

#[test]
fn fixture_01_secondary_amide_pdbqt_types_n_not_na_with_one_polar_h() {
    // N-methylacetamide: CH3 - C(=O) - NH - CH3
    let atoms = vec![
        lig_atom(0, "C1", "C", [-1.52, 0.0, 0.0]),
        lig_atom(1, "C2", "C", [0.0, 0.0, 0.0]),
        lig_atom(2, "O1", "O", [0.62, 1.07, 0.0]),
        lig_atom(3, "N1", "N", [0.68, -1.16, 0.0]),
        lig_atom(4, "C3", "C", [2.14, -1.16, 0.0]),
    ];
    let bonds = vec![(0, 1), (1, 2), (1, 3), (3, 4)];
    let orders = vec![1, 2, 1, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) =
        run_fixture("secondary_amide", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(ad_type_of(&parsed, "O1"), "OA");
    assert_eq!(
        ad_type_of(&parsed, "N1"),
        "N",
        "amide nitrogen must be AD4 'N' (non-acceptor), not 'NA'"
    );
    assert_eq!(count_ad_type(&parsed, "HD"), 1, "secondary amide has 1 polar NH");
    assert!(audit.detected_functional_groups.iter().any(|g| g == "Amide"));
    assert!(has_warning(&audit, "missing_explicit_h"));
    assert!(!has_warning(&audit, "ph_ionization_applied"));
    assert!(
        net_pdbqt_charge(&parsed).abs() < 0.015,
        "neutral secondary amide must conserve 0.00 net charge, got {}",
        net_pdbqt_charge(&parsed)
    );
}

#[test]
fn fixture_02_tertiary_amide_has_zero_polar_h_and_n_type() {
    // N,N-dimethylacetamide: CH3 - C(=O) - N(CH3)2
    let atoms = vec![
        lig_atom(0, "C1", "C", [-1.52, 0.0, 0.0]),
        lig_atom(1, "C2", "C", [0.0, 0.0, 0.0]),
        lig_atom(2, "O1", "O", [0.62, 1.07, 0.0]),
        lig_atom(3, "N1", "N", [0.68, -1.16, 0.0]),
        lig_atom(4, "C3", "C", [2.14, -1.16, 0.0]),
        lig_atom(5, "C4", "C", [0.0, -2.45, 0.0]),
    ];
    let bonds = vec![(0, 1), (1, 2), (1, 3), (3, 4), (3, 5)];
    let orders = vec![1, 2, 1, 1, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) =
        run_fixture("tertiary_amide", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(ad_type_of(&parsed, "N1"), "N");
    assert_eq!(count_ad_type(&parsed, "HD"), 0, "tertiary amide has 0 polar H");
    assert!(audit.detected_functional_groups.iter().any(|g| g == "Amide"));
}

#[test]
fn fixture_03_carboxylic_acid_deprotonates_at_ph74_and_preserves_neutral_under_crystal_as_is() {
    // Acetic acid: CH3 - C(=O) - OH
    let atoms = vec![
        lig_atom(0, "C1", "C", [-1.51, 0.0, 0.0]),
        lig_atom(1, "C2", "C", [0.0, 0.0, 0.0]),
        lig_atom(2, "O1", "O", [0.62, 1.06, 0.0]),
        lig_atom(3, "O2", "O", [0.68, -1.17, 0.0]),
    ];
    let bonds = vec![(0, 1), (1, 2), (1, 3)];
    let orders = vec![1, 2, 1];
    let prep = PrepConfig {
        protonation_mode: ProtonationMode::PhysiologicalPh74,
        ..Default::default()
    };

    let (audit, _pdbqt, parsed) =
        run_fixture("acetic_acid", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(ad_type_of(&parsed, "O1"), "OA");
    assert_eq!(ad_type_of(&parsed, "O2"), "OA");
    assert_eq!(
        count_ad_type(&parsed, "HD"),
        0,
        "carboxylate at pH 7.4 must be deprotonated (-COO-) with 0 polar HD"
    );
    let net_q = net_pdbqt_charge(&parsed);
    assert!(
        (net_q - (-1.0)).abs() < 0.015,
        "deprotonated acetate must conserve net charge -1.00, got {net_q:.4}"
    );
    assert_eq!(audit.prep_protocol_version, PREP_PROTOCOL_VERSION);
    assert_eq!(audit.protonation_engine, "rule_based_ph74_chemgraph");
    assert_eq!(audit.charge_model, "gasteiger_marsili_peoe_6iter");
    assert!(audit
        .detected_functional_groups
        .iter()
        .any(|g| g.contains("Carboxylate")));
    assert!(
        has_warning(&audit, "ph_ionization_applied"),
        "must record carboxylate deprotonation in audit info"
    );
    assert!(has_warning(&audit, "missing_explicit_h"));

    // CrystalAsIs must keep neutral -COOH (1 HD, net charge ~ 0)
    let prep_as_is = PrepConfig {
        protonation_mode: ProtonationMode::CrystalAsIs,
        ..Default::default()
    };
    let (audit_as_is, _, parsed_as_is) = run_fixture(
        "acetic_acid_as_is",
        &atoms,
        &bonds,
        Some(&orders),
        &[],
        &prep_as_is,
    );
    assert_eq!(count_ad_type(&parsed_as_is, "HD"), 1);
    assert!(net_pdbqt_charge(&parsed_as_is).abs() < 0.015);
    assert!(has_warning(&audit_as_is, "crystal_as_is_ionizable_groups"));
}

#[test]
fn fixture_04_aliphatic_primary_amine_protonates_to_nh3_plus_cone_at_ph74() {
    // Ethylamine: CH3 - CH2 - NH2
    let atoms = vec![
        lig_atom(0, "C1", "C", [-1.54, 0.0, 0.0]),
        lig_atom(1, "C2", "C", [0.0, 0.0, 0.0]),
        lig_atom(2, "N1", "N", [0.51, 1.38, 0.0]),
    ];
    let bonds = vec![(0, 1), (1, 2)];
    let orders = vec![1, 1];
    let prep = PrepConfig::default();

    let (audit, pdbqt, parsed) =
        run_fixture("ethylamine", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(
        ad_type_of(&parsed, "N1"),
        "N",
        "protonated -NH3+ loses lone pair and must be AD4 'N', not 'NA'"
    );
    assert_eq!(
        count_ad_type(&parsed, "HD"),
        3,
        "protonated ethylammonium (-NH3+) must emit 3 polar HD atoms"
    );
    let hd_coords = parse_pdbqt_coords_of_type(&pdbqt.pdbqt_text, "HD");
    assert_eq!(hd_coords.len(), 3);
    // Verify 3-H tetrahedral cone has non-overlapping geometry (~1.65 A H-H separation)
    for i in 0..3 {
        for j in (i + 1)..3 {
            let d = ((hd_coords[i][0] - hd_coords[j][0]).powi(2)
                + (hd_coords[i][1] - hd_coords[j][1]).powi(2)
                + (hd_coords[i][2] - hd_coords[j][2]).powi(2))
            .sqrt();
            assert!(d > 1.45 && d < 1.85, "expected tetrahedral H-H ~1.65 A, got {d:.3}");
        }
    }
    let net_q = net_pdbqt_charge(&parsed);
    assert!(
        (net_q - 1.0).abs() < 0.015,
        "protonated ethylammonium must conserve +1.00 charge, got {net_q:.4}"
    );
    assert!(audit
        .detected_functional_groups
        .iter()
        .any(|g| g == "Aliphatic Amine"));
    assert!(has_warning(&audit, "ph_ionization_applied"));

    // CrystalAsIs keeps neutral primary amine (NA, 2 HD, net charge 0)
    let prep_as_is = PrepConfig {
        protonation_mode: ProtonationMode::CrystalAsIs,
        ..Default::default()
    };
    let (_, _, parsed_as_is) = run_fixture(
        "ethylamine_as_is",
        &atoms,
        &bonds,
        Some(&orders),
        &[],
        &prep_as_is,
    );
    assert_eq!(ad_type_of(&parsed_as_is, "N1"), "NA");
    assert_eq!(count_ad_type(&parsed_as_is, "HD"), 2);
    assert!(net_pdbqt_charge(&parsed_as_is).abs() < 0.015);
}

#[test]
fn fixture_05_quaternary_ammonium_types_n_with_zero_polar_h_and_plus_one_charge() {
    // Tetramethylammonium: N(CH3)4+
    let d = 0.85_f32;
    let atoms = vec![
        lig_atom(0, "N1", "N", [0.0, 0.0, 0.0]),
        lig_atom(1, "C1", "C", [d, d, d]),
        lig_atom(2, "C2", "C", [d, -d, -d]),
        lig_atom(3, "C3", "C", [-d, d, -d]),
        lig_atom(4, "C4", "C", [-d, -d, d]),
    ];
    let bonds = vec![(0, 1), (0, 2), (0, 3), (0, 4)];
    let orders = vec![1, 1, 1, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) =
        run_fixture("tetramethylammonium", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(ad_type_of(&parsed, "N1"), "N");
    assert_eq!(count_ad_type(&parsed, "HD"), 0, "quaternary N has 0 polar H");
    let net_q = net_pdbqt_charge(&parsed);
    assert!(
        (net_q - 1.0).abs() < 0.015,
        "tetramethylammonium must conserve +1.00 charge, got {net_q:.4}"
    );
    assert!(has_warning(&audit, "quaternary_nitrogen"));
    assert!(!has_warning(&audit, "ph_ionization_applied"));
}

#[test]
fn fixture_06_pyridine_aromatic_six_ring_types_a_and_na_with_zero_hd() {
    let pts = planar_ring_coords(6, 1.39);
    let atoms = vec![
        lig_atom(0, "N1", "N", pts[0]),
        lig_atom(1, "C2", "C", pts[1]),
        lig_atom(2, "C3", "C", pts[2]),
        lig_atom(3, "C4", "C", pts[3]),
        lig_atom(4, "C5", "C", pts[4]),
        lig_atom(5, "C6", "C", pts[5]),
    ];
    let bonds = vec![(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0)];
    let orders = vec![2, 1, 2, 1, 2, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) =
        run_fixture("pyridine", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(audit.aromatic_rings, 1);
    assert_eq!(ad_type_of(&parsed, "N1"), "NA");
    assert_eq!(count_ad_type(&parsed, "A"), 5);
    assert_eq!(count_ad_type(&parsed, "HD"), 0, "pyridine imine N has 0 polar H");
    assert!(audit
        .detected_functional_groups
        .iter()
        .any(|g| g.contains("Pyridine")));
}

#[test]
fn fixture_07_pyrrole_aromatic_five_ring_nh_types_n_with_one_hd() {
    let pts = planar_ring_coords(5, 1.18);
    let atoms = vec![
        lig_atom(0, "N1", "N", pts[0]),
        lig_atom(1, "C2", "C", pts[1]),
        lig_atom(2, "C3", "C", pts[2]),
        lig_atom(3, "C4", "C", pts[3]),
        lig_atom(4, "C5", "C", pts[4]),
    ];
    let bonds = vec![(0, 1), (1, 2), (2, 3), (3, 4), (4, 0)];
    let orders = vec![1, 2, 1, 2, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) =
        run_fixture("pyrrole", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(audit.aromatic_rings, 1);
    assert_eq!(ad_type_of(&parsed, "N1"), "N", "pyrrole NH must be AD4 'N', not 'NA'");
    assert_eq!(count_ad_type(&parsed, "A"), 4);
    assert_eq!(count_ad_type(&parsed, "HD"), 1, "pyrrole NH has 1 polar H");
    assert!(audit
        .detected_functional_groups
        .iter()
        .any(|g| g.contains("Pyrrole")));
}

#[test]
fn fixture_08_imidazole_distinguishes_na_acceptor_and_nh_donor_in_one_ring() {
    let pts = planar_ring_coords(5, 1.18);
    // N1(NH) - C2 = N3 - C4 = C5 - N1
    let atoms = vec![
        lig_atom(0, "N1", "N", pts[0]),
        lig_atom(1, "C2", "C", pts[1]),
        lig_atom(2, "N3", "N", pts[2]),
        lig_atom(3, "C4", "C", pts[3]),
        lig_atom(4, "C5", "C", pts[4]),
    ];
    let bonds = vec![(0, 1), (1, 2), (2, 3), (3, 4), (4, 0)];
    let orders = vec![1, 2, 1, 2, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) =
        run_fixture("imidazole", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(audit.aromatic_rings, 1);
    assert_eq!(ad_type_of(&parsed, "N1"), "N", "imidazole NH is non-acceptor 'N'");
    assert_eq!(ad_type_of(&parsed, "N3"), "NA", "imidazole imine N is acceptor 'NA'");
    assert_eq!(count_ad_type(&parsed, "HD"), 1, "imidazole has 1 polar NH");
}

#[test]
fn fixture_09_benzamidine_protonates_at_ph74_with_both_n_non_acceptor_and_plus_one_charge() {
    let pts = planar_ring_coords(6, 1.39);
    let atoms = vec![
        lig_atom(0, "C1", "C", pts[0]),
        lig_atom(1, "C2", "C", pts[1]),
        lig_atom(2, "C3", "C", pts[2]),
        lig_atom(3, "C4", "C", pts[3]),
        lig_atom(4, "C5", "C", pts[4]),
        lig_atom(5, "C6", "C", pts[5]),
        // Amidine carbon attached at C1 (+x)
        lig_atom(6, "C7", "C", [2.87, 0.0, 0.0]),
        lig_atom(7, "N1", "N", [3.52, 1.11, 0.0]),  // C=N (1.29 A)
        lig_atom(8, "N2", "N", [3.56, -1.16, 0.0]), // C-NH2 (1.35 A)
    ];
    let bonds = vec![
        (0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0),
        (0, 6), (6, 7), (6, 8),
    ];
    let orders = vec![2, 1, 2, 1, 2, 1, 1, 2, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) =
        run_fixture("benzamidine", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(audit.aromatic_rings, 1);
    assert_eq!(count_ad_type(&parsed, "A"), 6);
    assert_eq!(ad_type_of(&parsed, "N1"), "N", "protonated amidinium N1 must be 'N'");
    assert_eq!(ad_type_of(&parsed, "N2"), "N", "resonance-delocalized amidinium N2 must be 'N'");
    assert_eq!(count_ad_type(&parsed, "HD"), 4, "benzamidinium C(=NH2+)-NH2 has 4 polar HD");
    let net_q = net_pdbqt_charge(&parsed);
    assert!(
        (net_q - 1.0).abs() < 0.015,
        "benzamidinium must conserve +1.00 charge, got {net_q:.4}"
    );
    assert!(audit.detected_functional_groups.iter().any(|g| g == "Amidine"));
    assert!(has_warning(&audit, "ph_ionization_applied"));
}

#[test]
fn fixture_10_benzenesulfonamide_types_sulfonyl_sulfur_not_sa_and_detects_group() {
    let pts = planar_ring_coords(6, 1.39);
    let atoms = vec![
        lig_atom(0, "C1", "C", pts[0]),
        lig_atom(1, "C2", "C", pts[1]),
        lig_atom(2, "C3", "C", pts[2]),
        lig_atom(3, "C4", "C", pts[3]),
        lig_atom(4, "C5", "C", pts[4]),
        lig_atom(5, "C6", "C", pts[5]),
        lig_atom(6, "S1", "S", [3.16, 0.0, 0.0]),
        lig_atom(7, "O1", "O", [3.64, 1.17, 0.68]),
        lig_atom(8, "O2", "O", [3.64, -1.17, 0.68]),
        lig_atom(9, "N1", "N", [3.70, 0.0, -1.55]),
    ];
    let bonds = vec![
        (0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0),
        (0, 6), (6, 7), (6, 8), (6, 9),
    ];
    let orders = vec![2, 1, 2, 1, 2, 1, 1, 2, 2, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) =
        run_fixture("benzenesulfonamide", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(ad_type_of(&parsed, "S1"), "S", "tetrahedral sulfonyl S must be 'S', not 'SA'");
    assert_eq!(ad_type_of(&parsed, "O1"), "OA");
    assert_eq!(ad_type_of(&parsed, "O2"), "OA");
    assert!(audit
        .detected_functional_groups
        .iter()
        .any(|g| g == "Sulfonamide"));
}

#[test]
fn fixture_11_halogenated_aromatic_distinguishes_f_and_cl_ad4_and_hba() {
    let pts = planar_ring_coords(6, 1.39);
    let atoms = vec![
        lig_atom(0, "C1", "C", pts[0]),
        lig_atom(1, "C2", "C", pts[1]),
        lig_atom(2, "C3", "C", pts[2]),
        lig_atom(3, "C4", "C", pts[3]),
        lig_atom(4, "C5", "C", pts[4]),
        lig_atom(5, "C6", "C", pts[5]),
        lig_atom(6, "F1", "F", [2.74, 0.0, 0.0]),
        lig_atom(7, "CL1", "CL", [-3.13, 0.0, 0.0]),
    ];
    let bonds = vec![
        (0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0),
        (0, 6), (3, 7),
    ];
    let orders = vec![2, 1, 2, 1, 2, 1, 1, 1];
    let prep = PrepConfig::default();

    let prepped = prepare_ligand_atoms(&atoms, &bonds, &[], &prep);
    assert!(prepped[6].is_acceptor, "organic F is H-bond acceptor");
    assert!(!prepped[7].is_acceptor, "covalent C-Cl is not a generic HBA");

    let (audit, _pdbqt, parsed) =
        run_fixture("chloro_fluorobenzene", &atoms, &bonds, Some(&orders), &[], &prep);
    assert_eq!(ad_type_of(&parsed, "F1"), "F");
    assert_eq!(ad_type_of(&parsed, "CL1"), "Cl");
    assert_eq!(count_ad_type(&parsed, "A"), 6);
    assert!(audit.detected_functional_groups.iter().any(|g| g == "Halogen (F)"));
    assert!(audit.detected_functional_groups.iter().any(|g| g == "Halogen (CL)"));
}

#[test]
fn fixture_12_disconnected_salt_fragment_triggers_disconnected_warning() {
    // Ethanol + detached Cl- counterion 4.5 A away
    let atoms = vec![
        lig_atom(0, "C1", "C", [0.0, 0.0, 0.0]),
        lig_atom(1, "C2", "C", [1.53, 0.0, 0.0]),
        lig_atom(2, "O1", "O", [2.10, 1.31, 0.0]),
        lig_atom(3, "CL1", "CL", [6.80, 0.0, 0.0]),
    ];
    let bonds = vec![(0, 1), (1, 2)];
    let orders = vec![1, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, _parsed) =
        run_fixture("ethanol_salt", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(audit.connected_components, 2);
    assert!(has_warning(&audit, "disconnected_fragments"));
}

#[test]
fn fixture_13_unsupported_ad4_ruthenium_organometallic_is_flagged_in_audit_and_pdbqt() {
    // Organometallic Ruthenium complex (Ru is unsupported in standard AD4 parameter set)
    let atoms = vec![
        lig_atom(0, "RU1", "RU", [0.0, 0.0, 0.0]),
        lig_atom(1, "N1", "N", [2.05, 0.0, 0.0]),
        lig_atom(2, "N2", "N", [0.0, 2.05, 0.0]),
        lig_atom(3, "CL1", "CL", [-2.38, 0.0, 0.0]),
        lig_atom(4, "CL2", "CL", [0.0, -2.38, 0.0]),
    ];
    let bonds = vec![(0, 1), (0, 2), (0, 3), (0, 4)];
    let orders = vec![1, 1, 1, 1];
    let prep = PrepConfig::default();

    let (audit, pdbqt, _parsed) =
        run_fixture("ruthenium_complex", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(audit.unsupported_ad4_elements, vec!["RU".to_string()]);
    assert!(has_warning(&audit, "unsupported_ad4_element"));
    assert_eq!(
        pdbqt.unsupported_elements,
        vec!["RU".to_string()],
        "PDBQT builder must explicitly record unsupported AD4 element RU"
    );
}

#[test]
fn fixture_14_chiral_l_alanine_zwitterion_at_ph74_and_explicit_h_preserved_under_crystal_as_is() {
    // L-alanine heavy atoms + explicit polar H on neutral NH2 and COOH
    let atoms = vec![
        lig_atom(0, "CA", "C", [0.0, 0.0, 0.0]),
        lig_atom(1, "CB", "C", [1.45, 0.48, 0.25]),
        lig_atom(2, "N1", "N", [-0.52, 1.12, -0.82]),
        lig_atom(3, "C1", "C", [-0.55, -1.32, -0.48]),
        lig_atom(4, "O1", "O", [-1.62, -1.78, -0.10]),
        lig_atom(5, "O2", "O", [0.22, -2.01, -1.34]),
    ];
    let bonds = vec![(0, 1), (0, 2), (0, 3), (3, 4), (3, 5)];
    let orders = vec![1, 1, 1, 2, 1];
    // Explicit polar hydrogens: 2 on N1, 1 on O2
    let explicit_h = vec![
        [-0.98, 1.80, -0.22],
        [-1.18, 0.80, -1.52],
        [-0.12, -2.84, -1.68],
    ];

    // 1. CrystalAsIs preserves supplied explicit H verbatim (neutral L-alanine)
    let prep_as_is = PrepConfig {
        protonation_mode: ProtonationMode::CrystalAsIs,
        ..Default::default()
    };
    let (audit_as_is, pdbqt_as_is, parsed_as_is) = run_fixture(
        "l_alanine_crystal_as_is",
        &atoms,
        &bonds,
        Some(&orders),
        &explicit_h,
        &prep_as_is,
    );
    assert_eq!(audit_as_is.explicit_h_atoms, 3);
    assert!(!has_warning(&audit_as_is, "missing_explicit_h"));
    assert!(audit_as_is.chiral_center_count >= 1, "CA must be detected as a stereocenter");
    assert!(has_warning(&audit_as_is, "chiral_centers_detected"));
    assert_eq!(ad_type_of(&parsed_as_is, "N1"), "NA");
    assert_eq!(count_ad_type(&parsed_as_is, "HD"), 3);
    assert!(net_pdbqt_charge(&parsed_as_is).abs() < 0.015);
    let h_as_is = parse_pdbqt_coords_of_type(&pdbqt_as_is.pdbqt_text, "HD");
    // One explicit H must sit near O2 [0.22, -2.01, -1.34]
    assert!(
        h_as_is.iter().any(|p| ((p[0] - 0.22).powi(2) + (p[1] + 2.01).powi(2) + (p[2] + 1.34).powi(2)).sqrt() < 1.2),
        "CrystalAsIs must retain the explicit -COOH hydrogen near O2"
    );

    // 2. PhysiologicalPh74 forms the true zwitterion H3N+-CH(CH3)-COO- (3 HD on N1, 0 on O1/O2, net charge 0)
    let prep_ph74 = PrepConfig::default();
    let (audit_ph74, pdbqt_ph74, parsed_ph74) = run_fixture(
        "l_alanine_zwitterion",
        &atoms,
        &bonds,
        Some(&orders),
        &explicit_h,
        &prep_ph74,
    );
    assert_eq!(ad_type_of(&parsed_ph74, "N1"), "N", "zwitterionic -NH3+ must be 'N'");
    assert_eq!(count_ad_type(&parsed_ph74, "HD"), 3, "zwitterionic L-alanine has 3 HD all on N1");
    let h_zwit = parse_pdbqt_coords_of_type(&pdbqt_ph74.pdbqt_text, "HD");
    for hp in &h_zwit {
        let d_n = ((hp[0] + 0.52).powi(2) + (hp[1] - 1.12).powi(2) + (hp[2] + 0.82).powi(2)).sqrt();
        assert!(d_n < 1.20, "all 3 zwitterion HD atoms must be bonded to N1, got d={d_n:.3}");
    }
    assert!(
        net_pdbqt_charge(&parsed_ph74).abs() < 0.015,
        "zwitterion (+1 - 1) must conserve 0.00 net charge, got {}",
        net_pdbqt_charge(&parsed_ph74)
    );
    assert!(has_warning(&audit_ph74, "ph_ionization_applied"));
}

#[test]
fn fixture_15_real_crystal_complexes_attach_prep_provenance_and_chemical_audit() {
    let fixtures_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures");
    let core = StudioCore::new(fixtures_dir);

    // 4DFR: Methotrexate (dicarboxylate -> net formal -2 at pH 7.4; pteridine anilines stay neutral)
    let prep_4dfr = core.inspect_receptor_prep("4DFR").expect("prep 4DFR");
    assert_eq!(
        prep_4dfr.prep_protocol_version.as_deref(),
        Some(PREP_PROTOCOL_VERSION)
    );
    let audit_4dfr = prep_4dfr
        .chemical_audit
        .as_ref()
        .expect("4DFR chemical audit attached");
    assert!(audit_4dfr.heavy_atoms >= 30);
    assert_eq!(audit_4dfr.protonation_engine, "rule_based_ph74_chemgraph");
    assert_eq!(audit_4dfr.charge_model, "gasteiger_marsili_peoe_6iter");
    assert_eq!(audit_4dfr.net_formal_charge, -2);
    assert!((audit_4dfr.net_partial_charge - (-2.0)).abs() < 0.02);
    assert_eq!(audit_4dfr.atom_inspector.len(), audit_4dfr.heavy_atoms);
    assert!(audit_4dfr.ad4_type_counts.get("OA").copied().unwrap_or(0) >= 5);
    assert!(
        has_warning(audit_4dfr, "ph_ionization_applied"),
        "4DFR Methotrexate dicarboxylate must apply pH 7.4 ionization: {:?}",
        audit_4dfr.warnings
    );
    let cpx_4dfr = core.load_complex("4DFR").expect("load 4DFR");
    let prepped_4dfr = prepare_ligand_atoms(
        &cpx_4dfr.ligand_atoms,
        &[],
        &[],
        &PrepConfig::default(),
    );
    let pdbqt_4dfr = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
        mol_name: "MTX",
        atoms: &cpx_4dfr.ligand_atoms,
        prepped_atoms: &prepped_4dfr,
        bonds: &[],
        explicit_orders: None,
        explicit_h: &[],
        allow_torsions: true,
        centroid: cpx_4dfr.centroid,
        prep_config: None,
    });
    let q_4dfr = net_pdbqt_charge(&parse_pdbqt_atoms(&pdbqt_4dfr.pdbqt_text));
    assert!(
        (q_4dfr - (-2.0)).abs() < 0.03,
        "4DFR Methotrexate must have net charge -2.00 at pH 7.4 (both glutamyl -COO-), got {q_4dfr:.4}"
    );

    // 2HYY: Imatinib (4 aromatic rings, amide, N-methylpiperazine -> mono-protonated +1 at pH 7.4)
    let prep_2hyy = core.inspect_receptor_prep("2HYY").expect("prep 2HYY");
    let audit_2hyy = prep_2hyy
        .chemical_audit
        .as_ref()
        .expect("2HYY chemical audit attached");
    assert_eq!(audit_2hyy.aromatic_rings, 4);
    assert!(audit_2hyy
        .detected_functional_groups
        .iter()
        .any(|g| g == "Amide"));
    assert!(has_warning(audit_2hyy, "ph_ionization_applied"));
    let cpx_2hyy = core.load_complex("2HYY").expect("load 2HYY");
    let prepped_2hyy = prepare_ligand_atoms(
        &cpx_2hyy.ligand_atoms,
        &[],
        &[],
        &PrepConfig::default(),
    );
    let pdbqt_2hyy = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
        mol_name: "STI",
        atoms: &cpx_2hyy.ligand_atoms,
        prepped_atoms: &prepped_2hyy,
        bonds: &[],
        explicit_orders: None,
        explicit_h: &[],
        allow_torsions: true,
        centroid: cpx_2hyy.centroid,
        prep_config: None,
    });
    let q_2hyy = net_pdbqt_charge(&parse_pdbqt_atoms(&pdbqt_2hyy.pdbqt_text));
    assert!(
        (q_2hyy - 1.0).abs() < 0.03,
        "2HYY Imatinib must be mono-protonated (+1.00) on piperazine at pH 7.4 (diamine pKa2 suppression), got {q_2hyy:.4}"
    );

    // 3HTB: JZ4 (1 aromatic ring phenol fragment -> neutral 0.00 at pH 7.4)
    let prep_3htb = core.inspect_receptor_prep("3HTB").expect("prep 3HTB");
    let audit_3htb = prep_3htb
        .chemical_audit
        .as_ref()
        .expect("3HTB chemical audit attached");
    assert_eq!(audit_3htb.aromatic_rings, 1);
    assert!(!has_warning(audit_3htb, "ph_ionization_applied"));
}

#[test]
fn fixture_16_piperazine_diamine_suppresses_double_protonation() {
    // N-methylpiperazine: 6-membered saturated chair ring with N1 (NH) and N4 (N-CH3) 3 bonds apart
    let atoms = vec![
        lig_atom(0, "N1", "N", [-1.42, 0.00, 0.25]),
        lig_atom(1, "C2", "C", [-0.73, 1.21, -0.25]),
        lig_atom(2, "C3", "C", [0.73, 1.21, 0.25]),
        lig_atom(3, "N4", "N", [1.42, 0.00, -0.25]),
        lig_atom(4, "C5", "C", [0.73, -1.21, 0.25]),
        lig_atom(5, "C6", "C", [-0.73, -1.21, -0.25]),
        lig_atom(6, "C7", "C", [2.87, 0.00, 0.05]),
    ];
    let bonds = vec![(0, 1), (1, 2), (2, 3), (3, 4), (4, 5), (5, 0), (3, 6)];
    let orders = vec![1, 1, 1, 1, 1, 1, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) = run_fixture(
        "n_methylpiperazine",
        &atoms,
        &bonds,
        Some(&orders),
        &[],
        &prep,
    );

    assert!(has_warning(&audit, "ph_ionization_applied"));
    let net_q = net_pdbqt_charge(&parsed);
    assert!(
        (net_q - 1.0).abs() < 0.015,
        "piperazine diamine must suppress pKa2 double protonation and carry +1.00 (not +2.00), got {net_q:.4}"
    );
    // One N becomes protonated 'N', the other stays unprotonated 'NA'
    assert_eq!(count_ad_type(&parsed, "N"), 1);
    assert_eq!(count_ad_type(&parsed, "NA"), 1);
}

#[test]
fn fixture_17_gasteiger_zero_charge_toggle_zeros_heavy_and_hd_charges() {
    // Secondary amide with assign_partial_charges = false must emit 0.000 on ALL atoms including HD
    let atoms = vec![
        lig_atom(0, "C1", "C", [-1.52, 0.0, 0.0]),
        lig_atom(1, "C2", "C", [0.0, 0.0, 0.0]),
        lig_atom(2, "O1", "O", [0.62, 1.07, 0.0]),
        lig_atom(3, "N1", "N", [0.68, -1.16, 0.0]),
        lig_atom(4, "C3", "C", [2.14, -1.16, 0.0]),
    ];
    let bonds = vec![(0, 1), (1, 2), (1, 3), (3, 4)];
    let orders = vec![1, 2, 1, 1];
    let mut prep = PrepConfig::default();
    prep.ligand.assign_partial_charges = false;

    let (audit, _pdbqt, parsed) =
        run_fixture("zero_charge_amide", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(audit.charge_model, "zero_charges");
    assert_eq!(count_ad_type(&parsed, "HD"), 1);
    for (name, ad, q) in &parsed {
        assert!(
            q.abs() < 1e-6,
            "expected 0.000 charge on {name} ({ad}) when assign_partial_charges=false, got {q}"
        );
    }
}

#[test]
fn fixture_18_imidazole_ph55_protonates_symmetrically_conserving_plus_one_charge() {
    let pts = planar_ring_coords(5, 1.18);
    let atoms = vec![
        lig_atom(0, "N1", "N", pts[0]),
        lig_atom(1, "C2", "C", pts[1]),
        lig_atom(2, "N3", "N", pts[2]),
        lig_atom(3, "C4", "C", pts[3]),
        lig_atom(4, "C5", "C", pts[4]),
    ];
    let bonds = vec![(0, 1), (1, 2), (2, 3), (3, 4), (4, 0)];
    let orders = vec![1, 2, 1, 2, 1];
    let prep = PrepConfig {
        protonation_mode: ProtonationMode::AcidicPh55,
        ..Default::default()
    };

    let (audit, _pdbqt, parsed) =
        run_fixture("imidazole_ph55", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(audit.protonation_engine, "rule_based_ph55_chemgraph");
    assert!(has_warning(&audit, "ph_ionization_applied"));
    assert_eq!(ad_type_of(&parsed, "N1"), "N");
    assert_eq!(ad_type_of(&parsed, "N3"), "N");
    assert_eq!(count_ad_type(&parsed, "HD"), 2, "imidazolium at pH 5.5 has 2 polar NH");
    let net_q = net_pdbqt_charge(&parsed);
    assert!(
        (net_q - 1.0).abs() < 0.015,
        "imidazolium at pH 5.5 must conserve +1.00 charge, got {net_q:.4}"
    );
}

#[test]
fn fixture_19_explicit_bond_order_sdf_mol2_preserves_user_atom_charge_overrides() {
    // Acetic acid with EXPLICIT bond orders (SDF/MOL2 path where explicit_orders.is_some()).
    // At pH 7.4 deprotonated carboxylate has net charge -1.00; overriding O2 (idx 2) to 0
    // MUST propagate into emitted PDBQT partial charges (net 0.00) and polar HD count (1 HD).
    let atoms = vec![
        lig_atom(0, "C1", "C", [0.0, 0.0, 0.0]),
        lig_atom(1, "C2", "C", [1.51, 0.0, 0.0]),
        lig_atom(2, "O1", "O", [2.15, 1.08, 0.0]),
        lig_atom(3, "O2", "O", [2.15, -1.08, 0.0]),
    ];
    let bonds = vec![(0, 1), (1, 2), (1, 3)];
    let orders = vec![1, 2, 1];

    let base_prep = PrepConfig::default();
    let (_audit_base, _pdbqt_base, parsed_base) =
        run_fixture("acetate_sdf_base", &atoms, &bonds, Some(&orders), &[], &base_prep);
    let q_base = net_pdbqt_charge(&parsed_base);
    assert!(
        (q_base - (-1.0)).abs() < 0.02,
        "default pH 7.4 acetate SDF must have net -1.00, got {q_base:.4}"
    );

    let mut ov_prep = PrepConfig::default();
    ov_prep.ligand.atom_charge_overrides.insert(3, 0);
    let (_audit_ov, _pdbqt_ov, parsed_ov) =
        run_fixture("acetate_sdf_override", &atoms, &bonds, Some(&orders), &[], &ov_prep);
    let q_ov = net_pdbqt_charge(&parsed_ov);
    assert!(
        q_ov.abs() < 0.02,
        "user formal-charge override (O2 -> 0) MUST survive explicit_orders SDF/MOL2 PDBQT generation (expected 0.00, got {q_ov:.4})"
    );
    assert!(
        count_ad_type(&parsed_ov, "HD") >= 1,
        "overriding carboxylate O2 to neutral 0 must restore polar HD in SDF/MOL2 PDBQT"
    );
}

#[test]
fn fixture_20_wasm_vina_explicitly_rejects_boron_without_silent_carbon_fallback() {
    let fdir = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../fixtures");
    let core = StudioCore::new(fdir);
    let boronic_sdf = "\
boronic_acid
  KITE3D

  2  1  0  0  0  0  0  0  0  0999 V2000
   15.0000   16.0000   17.0000 B   0  0  0  0  0  0  0  0  0  0  0  0
   16.4000   16.0000   17.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
M  END
$$$$
";
    let up = core
        .register_ligands(kite_proto::UploadLigandsRequest {
            filename: "boronic_acid.sdf".to_string(),
            content: boronic_sdf.to_string(),
            format: Some(kite_proto::LigandFormat::Sdf),
        })
        .expect("register boronic ligand");
    let lid = up.added[0].ligand_id.clone();
    let grid_box = core.auto_grid_box("2HYY", 4.0).expect("autobox");
    let spec = kite_proto::DockingJobSpec {
        complex_id: "2HYY".to_string(),
        ligand_id: Some(lid),
        grid_box,
        pipeline: kite_proto::ApexPipeline::AutoDockVina,
        exhaustiveness: 1,
        num_modes: 1,
        seed: 42,
        ..Default::default()
    };
    let err = kite_studio_core::apex::vina_wasm::run_wasm_vina_docking(&core, spec)
        .expect_err("WASM Vina must fail closed on unsupported boron atom type");
    let msg = err.to_string();
    assert!(
        msg.contains("Unsupported") || msg.contains("boron") || msg.contains("'B'"),
        "unexpected error message: {msg}"
    );
}
