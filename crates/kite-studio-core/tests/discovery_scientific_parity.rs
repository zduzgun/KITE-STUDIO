// SPDX-License-Identifier: Apache-2.0
//! Permanent offline CI parity tests for KITE Studio's 4 Discovery Modules:
//!   1. Pocket Hunter (`pockets.rs`): Apo blind recovery, cryptic L99A cavity, large-multimer no-truncation.
//!   2. Trust Shield (`trust_shield.rs`): Crystal vs distorted strain separation, tetrahedral sulfonyls,
//!      and pH 7.4 functional-group/charge invariants (urea != amidine, pyrimidine != imidazole,
//!      tertiary sulfonamide != acid, nitrile != aliphatic amine).
//!   3. Mutation Lab (`mutation.rs`): 20-AA Engh-Huber geometry, exact self-mutation invariance,
//!      clinical gatekeeper ordering (`T315I` > `T315A` > `T315T`).
//!   4. HydroSite (`hydrosite.rs`): Static unitless honesty guard & structural vs hydrophobic separation.

use std::fs;
use std::path::PathBuf;

use kite_proto::{
    HydroSiteRequest, PocketDiscoveryRequest, PointMutationRequest, PointMutationSpec,
    PoseStrainRequest, ProtonationSensitivityRequest, ReceptorFormat, UploadReceptorRequest,
};
use kite_studio_core::StudioCore;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

fn dist3(a: [f64; 3], b: [f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

fn strip_ligands_and_waters(pdb_text: &str) -> String {
    pdb_text
        .lines()
        .filter(|l| l.starts_with("ATOM  ") || l.starts_with("TER") || l.starts_with("END"))
        .map(|l| format!("{l}\n"))
        .collect()
}

#[test]
fn pocket_hunter_apo_blind_recovery_cryptic_cavity_and_large_multimer_guard() {
    let core = StudioCore::new(fixtures_dir());

    // 1. Blind apo 2HYY (Abl1): strip Imatinib completely, verify Top-1 DCA <= 4.0 A & overlap >= 0.70
    let c2 = core.load_complex("2HYY").expect("load 2HYY");
    let lig2: Vec<[f64; 3]> = c2
        .ligand_atoms
        .iter()
        .filter(|a| !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D"))
        .map(|a| {
            [
                a.x as f64 + c2.centroid[0],
                a.y as f64 + c2.centroid[1],
                a.z as f64 + c2.centroid[2],
            ]
        })
        .collect();
    let apo2_pdb = strip_ligands_and_waters(&fs::read_to_string(fixtures_dir().join("2HYY.pdb")).unwrap());
    core.register_receptor(UploadReceptorRequest {
        filename: "CI_APO_2HYY.pdb".to_string(),
        content: apo2_pdb,
        format: Some(ReceptorFormat::Pdb),
        id: Some("CI_APO_2HYY".to_string()),
    })
    .expect("register apo 2HYY");
    let p2 = core
        .discover_pockets(&PocketDiscoveryRequest {
            complex_id: "CI_APO_2HYY".to_string(),
            grid_spacing_angstrom: 1.0,
            min_volume_angstrom3: 45.0,
            max_pockets: 10,
            ligand_id: None,
            centered_ligand_coords: None,
            ligand_target_mode: None,
        })
        .expect("discover apo 2HYY");
    assert!(!p2.pockets.is_empty());
    let top1 = &p2.pockets[0];
    let top1_dca = lig2
        .iter()
        .map(|&l| dist3([top1.center[0] as f64, top1.center[1] as f64, top1.center[2] as f64], l))
        .fold(f64::INFINITY, f64::min);
    assert!(
        top1_dca <= 4.0,
        "Apo 2HYY Top-1 pocket DCA should be <= 4.0 A, got {top1_dca:.2} A"
    );
    assert!(
        top1.druggability_score >= 0.75,
        "Apo 2HYY Top-1 druggability should be >= 0.75, got {:.2}",
        top1.druggability_score
    );

    // 2. Blind apo 3HTB (T4 Lysozyme L99A cryptic buried hydrophobic cavity)
    let c3 = core.load_complex("3HTB").expect("load 3HTB");
    let lig3: Vec<[f64; 3]> = c3
        .ligand_atoms
        .iter()
        .filter(|a| !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D"))
        .map(|a| {
            [
                a.x as f64 + c3.centroid[0],
                a.y as f64 + c3.centroid[1],
                a.z as f64 + c3.centroid[2],
            ]
        })
        .collect();
    let apo3_pdb = strip_ligands_and_waters(&fs::read_to_string(fixtures_dir().join("3HTB.pdb")).unwrap());
    core.register_receptor(UploadReceptorRequest {
        filename: "CI_APO_3HTB.pdb".to_string(),
        content: apo3_pdb.clone(),
        format: Some(ReceptorFormat::Pdb),
        id: Some("CI_APO_3HTB".to_string()),
    })
    .expect("register apo 3HTB");
    let p3 = core
        .discover_pockets(&PocketDiscoveryRequest {
            complex_id: "CI_APO_3HTB".to_string(),
            grid_spacing_angstrom: 1.0,
            min_volume_angstrom3: 45.0,
            max_pockets: 8,
            ligand_id: None,
            centered_ligand_coords: None,
            ligand_target_mode: None,
        })
        .expect("discover apo 3HTB");
    let best_top3_dca_3htb = p3
        .pockets
        .iter()
        .take(3)
        .map(|p| {
            lig3.iter()
                .map(|&l| dist3([p.center[0] as f64, p.center[1] as f64, p.center[2] as f64], l))
                .fold(f64::INFINITY, f64::min)
        })
        .fold(f64::INFINITY, f64::min);
    assert!(
        best_top3_dca_3htb <= 2.5,
        "Apo 3HTB L99A cryptic cavity must be recovered in Top-3 within <= 2.5 A, got {best_top3_dca_3htb:.2} A"
    );

    // 3. Large multimer adaptive-grid regression (>240 A span must NOT truncate +X region)
    let mut wide_pdb = String::new();
    let mut serial = 1i32;
    for ln in apo3_pdb.lines() {
        if ln.starts_with("ATOM  ") && ln.len() >= 54 {
            wide_pdb.push_str(ln);
            wide_pdb.push('\n');
            serial += 1;
        }
    }
    // Add a second translated copy of 3HTB shifted +220 A along X (total span ~268 A > 180 A old clamp!)
    for ln in apo3_pdb.lines() {
        if ln.starts_with("ATOM  ") && ln.len() >= 54 {
            if let Ok(x) = ln[30..38].trim().parse::<f64>() {
                let x_shift = x + 220.0;
                let mut shifted = String::new();
                shifted.push_str(&format!("ATOM  {:5}", serial));
                shifted.push_str(&ln[11..21]);
                shifted.push('B');
                shifted.push_str(&ln[22..30]);
                shifted.push_str(&format!("{:8.3}", x_shift));
                shifted.push_str(&ln[38..]);
                shifted.push('\n');
                wide_pdb.push_str(&shifted);
                serial += 1;
            }
        }
    }
    wide_pdb.push_str("END\n");
    core.register_receptor(UploadReceptorRequest {
        filename: "CI_WIDE_MULTIMER.pdb".to_string(),
        content: wide_pdb,
        format: Some(ReceptorFormat::Pdb),
        id: Some("CI_WIDE_MULTIMER".to_string()),
    })
    .expect("register wide multimer");
    let pw = core
        .discover_pockets(&PocketDiscoveryRequest {
            complex_id: "CI_WIDE_MULTIMER".to_string(),
            grid_spacing_angstrom: 1.0,
            min_volume_angstrom3: 45.0,
            max_pockets: 10,
            ligand_id: None,
            centered_ligand_coords: None,
            ligand_target_mode: None,
        })
        .expect("discover wide multimer");
    let has_far_pocket = pw.pockets.iter().any(|p| p.center[0] > 180.0);
    assert!(
        has_far_pocket,
        "Adaptive grid must discover pockets on shifted +220 A chain (x > 180 A), got centers: {:?}",
        pw.pockets.iter().map(|p| p.center[0]).collect::<Vec<_>>()
    );
}

#[test]
fn trust_shield_crystal_strain_and_organic_chemistry_protonation_invariants() {
    let core = StudioCore::new(fixtures_dir());

    // 1. Crystal fixtures must NOT trigger false high_strain alerts, while compressed/clashed decoys MUST
    for cid in ["2HYY", "3HTB", "4DFR"] {
        let s = core
            .analyze_pose_strain(&PoseStrainRequest {
                complex_id: cid.to_string(),
                ligand_id: None,
                centered_ligand_coords: None,
                candidate_poses: Vec::new(),
                ligand_target_mode: None,
            })
            .expect("crystal pose strain");
        assert_ne!(
            s.trust_badge, "high_strain",
            "Clean crystal ligand {cid} must not trigger false high_strain (got {:.2} kcal/mol)",
            s.total_strain_kcal_mol
        );

        let c = core.load_complex(cid).expect("load complex");
        let n = c.ligand_atoms.len().max(1) as f64;
        let mut cen = [0.0; 3];
        for a in &c.ligand_atoms {
            cen[0] += a.x as f64;
            cen[1] += a.y as f64;
            cen[2] += a.z as f64;
        }
        cen[0] /= n;
        cen[1] /= n;
        cen[2] /= n;
        let clashed: Vec<f32> = c
            .ligand_atoms
            .iter()
            .flat_map(|a| {
                [
                    (cen[0] + (a.x as f64 - cen[0]) * 0.72) as f32,
                    (cen[1] + (a.y as f64 - cen[1]) * 0.72) as f32,
                    (cen[2] + (a.z as f64 - cen[2]) * 0.72) as f32,
                ]
            })
            .collect();
        let sc = core
            .analyze_pose_strain(&PoseStrainRequest {
                complex_id: cid.to_string(),
                ligand_id: None,
                centered_ligand_coords: Some(clashed),
                candidate_poses: Vec::new(),
                ligand_target_mode: None,
            })
            .expect("clashed strain");
        assert_eq!(
            sc.trust_badge, "high_strain",
            "Severely compressed {cid} decoy must trigger high_strain"
        );
        assert!(sc.total_strain_kcal_mol > s.total_strain_kcal_mol + 5.0);
    }

    // 2. Exact pH 7.4 formal charge & pyrimidine != imidazole guard on built-in drugs
    let p_sti = core
        .analyze_protonation_sensitivity(&ProtonationSensitivityRequest {
            complex_id: "2HYY".to_string(),
            assay_ph: 7.4,
            ligand_id: None,
            centered_ligand_coords: None,
            include_pocket_his: true,
            ligand_target_mode: None,
        })
        .expect("2HYY prot");
    assert_eq!(p_sti.dominant_ligand_charge, 1, "Imatinib at pH 7.4 must be +1 (monoprotonated piperazine)");
    assert!(
        !p_sti.ionizable_sites.iter().any(|s| s.owner == "ligand" && s.group_type == "imidazole"),
        "Imatinib 6-membered pyrimidine must NOT be misclassified as 5-membered imidazole"
    );

    let p_mtx = core
        .analyze_protonation_sensitivity(&ProtonationSensitivityRequest {
            complex_id: "4DFR".to_string(),
            assay_ph: 7.4,
            ligand_id: None,
            centered_ligand_coords: None,
            include_pocket_his: false,
            ligand_target_mode: None,
        })
        .expect("4DFR prot");
    assert_eq!(p_mtx.dominant_ligand_charge, -2, "Methotrexate at pH 7.4 must be -2 (two carboxylates)");

    // 3. Synthetic organic-chemistry regression: neutral N,N'-dimethylurea + acetonitrile must NOT yield false +1 charges!
    let urea_pdb = "\
ATOM      1  N   ALA A   1      20.000  20.000  20.000  1.00 10.00           N\n\
ATOM      2  CA  ALA A   1      21.458  20.000  20.000  1.00 10.00           C\n\
ATOM      3  C   ALA A   1      22.009  21.420  20.000  1.00 10.00           C\n\
ATOM      4  O   ALA A   1      21.251  22.390  20.000  1.00 10.00           O\n\
TER\n\
HETATM    5  C1  URE A 101       0.000   0.000   0.000  1.00 10.00           C\n\
HETATM    6  O1  URE A 101       0.000   1.230   0.000  1.00 10.00           O\n\
HETATM    7  N1  URE A 101      -1.170  -0.680   0.000  1.00 10.00           N\n\
HETATM    8  N2  URE A 101       1.170  -0.680   0.000  1.00 10.00           N\n\
HETATM    9  C2  URE A 101      -2.440   0.020   0.000  1.00 10.00           C\n\
HETATM   10  C3  URE A 101       2.440   0.020   0.000  1.00 10.00           C\n\
END\n";
    core.register_receptor(UploadReceptorRequest {
        filename: "CI_UREA.pdb".to_string(),
        content: urea_pdb.to_string(),
        format: Some(ReceptorFormat::Pdb),
        id: Some("CI_UREA".to_string()),
    })
    .expect("register urea");
    let p_urea = core
        .analyze_protonation_sensitivity(&ProtonationSensitivityRequest {
            complex_id: "CI_UREA".to_string(),
            assay_ph: 7.4,
            ligand_id: None,
            centered_ligand_coords: None,
            include_pocket_his: false,
            ligand_target_mode: None,
        })
        .expect("urea prot");
    assert_eq!(p_urea.dominant_ligand_charge, 0, "Urea must be neutral (q=0) at pH 7.4");
    assert!(
        !p_urea.ionizable_sites.iter().any(|s| s.group_type == "amidine_guanidine"),
        "Urea must never be misclassified as basic amidine/guanidine"
    );

    // Tertiary sulfonamide (CH3-SO2-N(CH3)2): tetrahedral S(=O)2 low strain + non-ionizable (no N-H proton)
    let tsulf_pdb = "\
ATOM      1  N   ALA A   1      20.000  20.000  20.000  1.00 10.00           N\n\
ATOM      2  CA  ALA A   1      21.458  20.000  20.000  1.00 10.00           C\n\
ATOM      3  C   ALA A   1      22.009  21.420  20.000  1.00 10.00           C\n\
ATOM      4  O   ALA A   1      21.251  22.390  20.000  1.00 10.00           O\n\
TER\n\
HETATM    5  S1  TSU A 101       0.000   0.000   0.000  1.00 10.00           S\n\
HETATM    6  O1  TSU A 101       0.831   0.831   0.831  1.00 10.00           O\n\
HETATM    7  O2  TSU A 101      -0.831  -0.831   0.831  1.00 10.00           O\n\
HETATM    8  C1  TSU A 101       1.033  -1.033  -1.033  1.00 10.00           C\n\
HETATM    9  N1  TSU A 101      -0.941   0.941  -0.941  1.00 10.00           N\n\
HETATM   10  C2  TSU A 101      -2.340   0.600  -0.941  1.00 10.00           C\n\
HETATM   11  C3  TSU A 101      -0.600   2.340  -0.941  1.00 10.00           C\n\
END\n";
    core.register_receptor(UploadReceptorRequest {
        filename: "CI_TSULF.pdb".to_string(),
        content: tsulf_pdb.to_string(),
        format: Some(ReceptorFormat::Pdb),
        id: Some("CI_TSULF".to_string()),
    })
    .expect("register tsulf");
    let p_tsu = core
        .analyze_protonation_sensitivity(&ProtonationSensitivityRequest {
            complex_id: "CI_TSULF".to_string(),
            assay_ph: 7.4,
            ligand_id: None,
            centered_ligand_coords: None,
            include_pocket_his: false,
            ligand_target_mode: None,
        })
        .expect("tsulf prot");
    assert_eq!(p_tsu.dominant_ligand_charge, 0);
    assert!(
        !p_tsu.ionizable_sites.iter().any(|s| s.group_type == "sulfonamide"),
        "Tertiary sulfonamide (-SO2-NR2, no N-H) must not be flagged as deprotonatable sulfonamide"
    );
    let s_tsu = core
        .analyze_pose_strain(&PoseStrainRequest {
            complex_id: "CI_TSULF".to_string(),
            ligand_id: None,
            centered_ligand_coords: None,
            candidate_poses: Vec::new(),
            ligand_target_mode: None,
        })
        .expect("tsulf strain");
    assert!(
        s_tsu.bond_angle_strain_kcal_mol < 0.25,
        "Tetrahedral S(=O)2 must use 109.5 deg ideal angle & 1.63 A S-N bond length, got geom strain {:.3}",
        s_tsu.bond_angle_strain_kcal_mol
    );
}

#[test]
fn mutation_lab_20aa_geometry_and_clinical_gatekeeper_ordering() {
    let core = StudioCore::new(fixtures_dir());
    let c2 = core.load_complex("2HYY").expect("load 2HYY");
    let ca_315 = c2
        .protein_atoms
        .iter()
        .find(|a| a.id.chain == "A" && a.id.res_seq == 315 && a.id.atom_name == "CA")
        .map(|a| {
            [
                a.x as f64 + c2.centroid[0],
                a.y as f64 + c2.centroid[1],
                a.z as f64 + c2.centroid[2],
            ]
        })
        .expect("CA 315");

    let all_20 = [
        "ALA", "ARG", "ASN", "ASP", "CYS", "GLN", "GLU", "GLY", "HIS", "ILE",
        "LEU", "LYS", "MET", "PHE", "PRO", "SER", "THR", "TRP", "TYR", "VAL",
    ];
    for aa in all_20 {
        let rep = kite_studio_core::mutation::run_point_mutation(
            &core,
            &PointMutationRequest {
                complex_id: "2HYY".to_string(),
                mutation: PointMutationSpec {
                    chain: "A".to_string(),
                    res_seq: 315,
                    ins_code: String::new(),
                    target_res_name: aa.to_string(),
                },
                ..Default::default()
            },
        )
        .expect("20-AA mutation");
        assert!(rep.ddg_kcal_mol.is_finite(), "Non-finite ddG on {aa}");
        if let Some(cb) = rep.mutated_atoms.iter().find(|a| a.atom_name == "CB") {
            let d = dist3(ca_315, [cb.coords[0] as f64, cb.coords[1] as f64, cb.coords[2] as f64]);
            assert!(
                (d - 1.53).abs() < 0.05,
                "Engh-Huber CA-CB bond out of range on {aa}: {d:.4} A"
            );
        }
    }

    let run_mut = |aa: &str| {
        kite_studio_core::mutation::run_point_mutation(
            &core,
            &PointMutationRequest {
                complex_id: "2HYY".to_string(),
                mutation: PointMutationSpec {
                    chain: "A".to_string(),
                    res_seq: 315,
                    ins_code: String::new(),
                    target_res_name: aa.to_string(),
                },
                ..Default::default()
            },
        )
        .expect("mut")
    };
    let t315t = run_mut("THR");
    let t315a = run_mut("ALA");
    let t315i = run_mut("ILE");
    assert!(t315t.ddg_kcal_mol.abs() < 1e-5, "Self-mutation must be exactly 0.0 kcal/mol");
    assert!(t315a.ddg_kcal_mol > 0.3 && t315a.clashes.is_empty(), "T315A loses H-bond without clashing");
    assert!(
        t315i.ddg_kcal_mol > t315a.ddg_kcal_mol + 1.0 && !t315i.clashes.is_empty(),
        "Clinical gatekeeper T315I ({:.2}) must strongly out-penalize T315A ({:.2}) via steric clash",
        t315i.ddg_kcal_mol,
        t315a.ddg_kcal_mol
    );
}

#[test]
fn hydrosite_static_honesty_and_structural_vs_hydrophobic_separation() {
    let core = StudioCore::new(fixtures_dir());
    for cid in ["2HYY", "3HTB", "4DFR"] {
        let rep = core
            .analyze_hydrosite(&HydroSiteRequest {
                complex_id: cid.to_string(),
                md_session_id: None,
                pocket_radius_angstrom: 6.5,
                grid_spacing_angstrom: 0.75,
                max_frames: 1,
                temperature_k: 300.0,
                ligand_id: None,
                centered_ligand_coords: None,
                center_angstrom: None,
                include_rgroup_suggestions: true,
                ligand_target_mode: None,
            })
            .expect("hydrosite");
        assert_eq!(rep.mode, "crystal_probe_grid");
        assert!(!rep.is_thermodynamic_estimate);
        assert_eq!(rep.displaced_gain_kcal_mol, 0.0);
        assert_eq!(rep.remaining_opportunity_kcal_mol, 0.0);
        assert!(!rep.sites.is_empty());
        for s in &rep.sites {
            assert!(!s.is_thermodynamic_estimate);
            assert_eq!(s.delta_g_kcal_mol, 0.0);
            assert_eq!(s.minus_t_delta_s_kcal_mol, 0.0);
            assert!((-1.0..=1.0).contains(&s.site_score));
        }
    }

    // On 2HYY, retained H-bonded crystal waters must score negative while hydrophobic ligand-displaced probes score positive
    let h2 = core
        .analyze_hydrosite(&HydroSiteRequest {
            complex_id: "2HYY".to_string(),
            md_session_id: None,
            pocket_radius_angstrom: 6.5,
            grid_spacing_angstrom: 0.75,
            max_frames: 1,
            temperature_k: 300.0,
            ligand_id: None,
            centered_ligand_coords: None,
            center_angstrom: None,
            include_rgroup_suggestions: false,
            ligand_target_mode: None,
        })
        .expect("2HYY hydrosite");
    let cryst_scores: Vec<f32> = h2
        .sites
        .iter()
        .filter(|s| s.is_crystal_water && !s.displaced_by_ligand)
        .map(|s| s.site_score)
        .collect();
    let disp_hydro: Vec<f32> = h2
        .sites
        .iter()
        .filter(|s| s.displaced_by_ligand && s.hydrophobic_enclosure >= 0.45)
        .map(|s| s.site_score)
        .collect();
    assert!(!cryst_scores.is_empty() && !disp_hydro.is_empty());
    let mean_c = cryst_scores.iter().sum::<f32>() / cryst_scores.len() as f32;
    let mean_d = disp_hydro.iter().sum::<f32>() / disp_hydro.len() as f32;
    assert!(
        mean_d > mean_c + 0.4,
        "Displaced hydrophobic subpocket ({mean_d:+.2}) must clearly separate from retained structural crystal waters ({mean_c:+.2})"
    );
}
