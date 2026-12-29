// SPDX-License-Identifier: Apache-2.0
//! v0.3.24 Scientific Integrity Regression Suite:
//! 15 chemically reviewed edge-case ligands verified through both `audit_ligand_chemistry`
//! and actual serialized AutoDock Vina `.pdbqt` output (`build_vina_ligand_pdbqt`), plus real
//! crystal receptor+ligand prep provenance checks on 2HYY, 3HTB, and 4DFR.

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
    assert!(!has_warning(&audit, "heuristic_ph74_basic_amine"));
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
fn fixture_03_carboxylic_acid_flags_heuristic_ph74_carboxylate_warning() {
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
    assert_eq!(audit.prep_protocol_version, PREP_PROTOCOL_VERSION);
    assert!(audit
        .detected_functional_groups
        .iter()
        .any(|g| g.contains("Carboxylate")));
    assert!(
        has_warning(&audit, "heuristic_ph74_carboxylate"),
        "must flag carboxylate under heuristic pH 7.4 prep"
    );
    assert!(has_warning(&audit, "missing_explicit_h"));
}

#[test]
fn fixture_04_aliphatic_primary_amine_flags_heuristic_ph74_basic_amine() {
    // Ethylamine: CH3 - CH2 - NH2
    let atoms = vec![
        lig_atom(0, "C1", "C", [-1.54, 0.0, 0.0]),
        lig_atom(1, "C2", "C", [0.0, 0.0, 0.0]),
        lig_atom(2, "N1", "N", [0.51, 1.38, 0.0]),
    ];
    let bonds = vec![(0, 1), (1, 2)];
    let orders = vec![1, 1];
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) =
        run_fixture("ethylamine", &atoms, &bonds, Some(&orders), &[], &prep);

    assert_eq!(ad_type_of(&parsed, "N1"), "NA");
    assert_eq!(count_ad_type(&parsed, "HD"), 2, "unprotonated primary amine gets 2 polar HD");
    assert!(audit
        .detected_functional_groups
        .iter()
        .any(|g| g == "Aliphatic Amine"));
    assert!(has_warning(&audit, "heuristic_ph74_basic_amine"));
}

#[test]
fn fixture_05_quaternary_ammonium_types_n_with_zero_polar_h_and_audit_note() {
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
    assert!(has_warning(&audit, "quaternary_nitrogen"));
    assert!(!has_warning(&audit, "heuristic_ph74_basic_amine"));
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
fn fixture_09_benzamidine_flags_strongly_basic_amidine_warning() {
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
    assert!(audit.detected_functional_groups.iter().any(|g| g == "Amidine"));
    assert!(
        has_warning(&audit, "heuristic_ph74_amidine_guanidine"),
        "benzamidine must flag heuristic pH 7.4 amidine/guanidine warning"
    );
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
fn fixture_14_chiral_l_alanine_with_explicit_h_preserves_h_and_flags_stereo() {
    // L-alanine heavy atoms + explicit polar H on NH2 and COOH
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
    let prep = PrepConfig::default();

    let (audit, _pdbqt, parsed) = run_fixture(
        "l_alanine_explicit_h",
        &atoms,
        &bonds,
        Some(&orders),
        &explicit_h,
        &prep,
    );

    assert_eq!(audit.explicit_h_atoms, 3);
    assert!(
        !has_warning(&audit, "missing_explicit_h"),
        "explicit H provided => must NOT warn missing_explicit_h"
    );
    assert!(audit.chiral_center_count >= 1, "CA must be detected as a stereocenter");
    assert!(has_warning(&audit, "chiral_centers_detected"));
    assert_eq!(count_ad_type(&parsed, "HD"), 3, "must emit all 3 explicit polar HD atoms");
}

#[test]
fn fixture_15_real_crystal_complexes_attach_prep_provenance_and_chemical_audit() {
    let fixtures_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures");
    let core = StudioCore::new(fixtures_dir);

    // 4DFR: Methotrexate (dicarboxylate + pteridine aromatic N + amide)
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
    assert!(
        has_warning(audit_4dfr, "heuristic_ph74_carboxylate"),
        "4DFR Methotrexate dicarboxylate must flag heuristic_ph74_carboxylate: {:?}",
        audit_4dfr.warnings
    );

    // 2HYY: Imatinib (4 aromatic rings, amide, aliphatic piperazine amine)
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
    assert!(has_warning(audit_2hyy, "heuristic_ph74_basic_amine"));

    // 3HTB: JZ4 (1 aromatic ring phenol fragment, no ionizable acid/base)
    let prep_3htb = core.inspect_receptor_prep("3HTB").expect("prep 3HTB");
    let audit_3htb = prep_3htb
        .chemical_audit
        .as_ref()
        .expect("3HTB chemical audit attached");
    assert_eq!(audit_3htb.aromatic_rings, 1);
    assert!(!has_warning(audit_3htb, "heuristic_ph74_carboxylate"));
    assert!(!has_warning(audit_3htb, "heuristic_ph74_basic_amine"));
}
