// SPDX-License-Identifier: Apache-2.0
//! Stage 5 Gold Benchmark Harness across 30 real X-ray crystal complexes (0.90–3.42 Å):
//! Evaluates Pocket Hunter (apo blind binding-site recovery), Trust Shield (crystal vs
//! distorted-decoy strain & pH 7.4 ionizable chemistry), Mutation Lab (20-AA geometry,
//! clinical gatekeeper resistance controls, and canonical alanine-scan hotspots), and
//! HydroSite (blind apo crystallographic water recovery & structural vs hydrophobic separation).
//!
//! Run explicitly:
//!   cargo test -p kite-studio-core --test discovery_gold_benchmark -- --ignored --nocapture

use std::collections::{BTreeMap, BTreeSet};
use std::fs;
use std::path::PathBuf;

use kite_proto::{
    AlanineScanRequest, HydroSiteRequest, PocketDiscoveryRequest, PointMutationRequest,
    PointMutationSpec, PoseStrainRequest, ProtonationSensitivityRequest, ReceptorFormat,
    UploadReceptorRequest,
};
use kite_studio_core::StudioCore;
use serde::{Deserialize, Serialize};

#[derive(Debug, Deserialize)]
struct ManifestEntry {
    pdb_id: String,
    resolution: f64,
    chain: String,
    resname: String,
    resnum: i32,
    pdb_path: String,
}

#[derive(Debug, Serialize)]
struct PocketBenchRow {
    pdb_id: String,
    resolution: f64,
    protein_span_max_ang: f64,
    total_pockets: usize,
    druggable_count: usize,
    top1_dca_ang: f64,
    top1_overlap: f64,
    top1_druggability: f32,
    best_top3_dca_ang: f64,
    best_top3_overlap: f64,
    best_any_rank: Option<usize>,
    best_any_dca_ang: f64,
    best_any_overlap: f64,
    best_any_druggability: f32,
    mean_decoy_druggability: f32,
    chain_top1_dca_ang: f64,
    chain_top3_dca_ang: f64,
    chain_top3_overlap: f64,
    compute_ms: u32,
}

#[derive(Debug, Serialize)]
struct StrainBenchRow {
    pdb_id: String,
    resolution: f64,
    lig: String,
    rot_bonds: usize,
    cryst_total: f32,
    cryst_torsion: f32,
    cryst_geom: f32,
    cryst_clash: f32,
    cryst_strained_cnt: usize,
    cryst_badge: String,
    twisted_total: f32,
    twisted_badge: String,
    clashed_total: f32,
    clashed_badge: String,
    dominant_charge_ph74: i32,
    ionizable_types: Vec<String>,
    ionizable_labels: Vec<String>,
}

#[derive(Debug, Serialize)]
struct MutationControlRow {
    pdb_id: String,
    mutation: String,
    role: String,
    ddg_kcal_mol: f32,
    delta_hbond: f32,
    delta_hydrophobic: f32,
    delta_repulsion: f32,
    classification: String,
    clash_count: usize,
    lost_contacts: usize,
    gained_contacts: usize,
}

#[derive(Debug, Serialize)]
struct AlanineControlRow {
    pdb_id: String,
    expected_hotspot: String,
    rank: Option<usize>,
    total_pocket_res: usize,
    ddg_kcal_mol: Option<f32>,
    top3_residues: Vec<String>,
}

#[derive(Debug, Serialize)]
struct HydroBenchRow {
    pdb_id: String,
    resolution: f64,
    pocket_hoh_count: usize,
    tight_hoh_count: usize,
    blind_probe_sites: usize,
    blind_recall_1p0_tight: f64,
    blind_recall_1p5_tight: f64,
    blind_recall_2p0_tight: f64,
    blind_recall_2p0_all: f64,
    blind_nearest_tight_mean_ang: f64,
    holo_crystal_happy_frac: f64,
    holo_crystal_mean_score: f64,
    holo_displaced_hydro_mean_score: Option<f64>,
    honesty_ok: bool,
}

#[derive(Debug, Serialize)]
struct DiscoveryBenchOutput {
    pockets: Vec<PocketBenchRow>,
    trust_shield: Vec<StrainBenchRow>,
    mutation_controls: Vec<MutationControlRow>,
    alanine_controls: Vec<AlanineControlRow>,
    hydrosite: Vec<HydroBenchRow>,
    aa20_max_bond_err: f64,
    self_mutation_max_abs_ddg: f32,
}

fn dist3(a: [f64; 3], b: [f64; 3]) -> f64 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

fn strip_pdb_records(pdb_text: &str, keep_lig: bool, keep_hoh: bool, only_chain: Option<&str>) -> String {
    let mut out = String::with_capacity(pdb_text.len());
    for line in pdb_text.lines() {
        if line.starts_with("ATOM  ") {
            if let Some(ch) = only_chain {
                if line.get(21..22).unwrap_or("").trim() != ch {
                    continue;
                }
            }
            out.push_str(line);
            out.push('\n');
        } else if line.starts_with("HETATM") {
            let res = line.get(17..20).unwrap_or("").trim();
            let is_hoh = matches!(res, "HOH" | "WAT" | "DOD");
            let is_metal = matches!(
                res,
                "ZN" | "MG" | "FE" | "MN" | "CA" | "CU" | "CO" | "NI" | "NA" | "K"
            );
            if is_metal || (is_hoh && keep_hoh) || (!is_hoh && !is_metal && keep_lig) {
                if let Some(ch) = only_chain {
                    if line.get(21..22).unwrap_or("").trim() != ch {
                        continue;
                    }
                }
                out.push_str(line);
                out.push('\n');
            }
        } else if line.starts_with("TER") || line.starts_with("END") || line.starts_with("HELIX") || line.starts_with("SHEET") {
            out.push_str(line);
            out.push('\n');
        }
    }
    out
}

/// Rotates one side of a single rotatable bond by `angle_deg` to synthesize a genuinely twisted high-strain conformer.
fn make_twisted_ligand_coords(
    lig_atoms: &[kite_studio_core::ParsedAtom],
    angle_deg: f64,
) -> Option<Vec<f32>> {
    // Build heavy-atom covalent adjacency
    let n = lig_atoms.len();
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    for i in 0..n {
        if matches!(lig_atoms[i].elem.trim().to_ascii_uppercase().as_str(), "H" | "D") {
            continue;
        }
        for j in (i + 1)..n {
            if matches!(lig_atoms[j].elem.trim().to_ascii_uppercase().as_str(), "H" | "D") {
                continue;
            }
            let d = dist3(
                [lig_atoms[i].x as f64, lig_atoms[i].y as f64, lig_atoms[i].z as f64],
                [lig_atoms[j].x as f64, lig_atoms[j].y as f64, lig_atoms[j].z as f64],
            );
            if d > 0.6 && d <= 1.92 {
                adj[i].push(j);
                adj[j].push(i);
            }
        }
    }
    // Find a bridge edge (u, v) whose removal splits the molecule into two substantial halves (>= 3 atoms each)
    let mut best_split: Option<(usize, usize, BTreeSet<usize>)> = None;
    for u in 0..n {
        if adj[u].len() < 2 {
            continue;
        }
        for &v in &adj[u] {
            if v <= u || adj[v].len() < 2 {
                continue;
            }
            // BFS from v skipping (u, v)
            let mut side_v = BTreeSet::new();
            let mut q = std::collections::VecDeque::new();
            side_v.insert(v);
            q.push_back(v);
            let mut reaches_u = false;
            while let Some(cur) = q.pop_front() {
                for &nxt in &adj[cur] {
                    if (cur == v && nxt == u) || (cur == u && nxt == v) {
                        continue;
                    }
                    if nxt == u {
                        reaches_u = true;
                        break;
                    }
                    if side_v.insert(nxt) {
                        q.push_back(nxt);
                    }
                }
                if reaches_u {
                    break;
                }
            }
            if !reaches_u && side_v.len() >= 2 && (n - side_v.len()) >= 2 {
                // Prefer rotating a balanced split (central bond)
                let balance = side_v.len().min(n - side_v.len());
                if best_split
                    .as_ref()
                    .is_none_or(|(_, _, prev)| balance > prev.len().min(n - prev.len()))
                {
                    best_split = Some((u, v, side_v));
                }
            }
        }
    }
    let (u, v, side_v) = best_split?;
    let pu = [lig_atoms[u].x as f64, lig_atoms[u].y as f64, lig_atoms[u].z as f64];
    let pv = [lig_atoms[v].x as f64, lig_atoms[v].y as f64, lig_atoms[v].z as f64];
    let ax = [pv[0] - pu[0], pv[1] - pu[1], pv[2] - pu[2]];
    let len = (ax[0] * ax[0] + ax[1] * ax[1] + ax[2] * ax[2]).sqrt();
    if len < 1e-6 {
        return None;
    }
    let k = [ax[0] / len, ax[1] / len, ax[2] / len];
    let rad = angle_deg.to_radians();
    let (s, c) = rad.sin_cos();

    let mut coords = Vec::with_capacity(n * 3);
    for (idx, a) in lig_atoms.iter().enumerate() {
        let p = [a.x as f64, a.y as f64, a.z as f64];
        let rp = if side_v.contains(&idx) && idx != v {
            let r = [p[0] - pv[0], p[1] - pv[1], p[2] - pv[2]];
            let kxr = [
                k[1] * r[2] - k[2] * r[1],
                k[2] * r[0] - k[0] * r[2],
                k[0] * r[1] - k[1] * r[0],
            ];
            let kdr = k[0] * r[0] + k[1] * r[1] + k[2] * r[2];
            [
                pv[0] + r[0] * c + kxr[0] * s + k[0] * kdr * (1.0 - c),
                pv[1] + r[1] * c + kxr[1] * s + k[1] * kdr * (1.0 - c),
                pv[2] + r[2] * c + kxr[2] * s + k[2] * kdr * (1.0 - c),
            ]
        } else {
            p
        };
        coords.push(rp[0] as f32);
        coords.push(rp[1] as f32);
        coords.push(rp[2] as f32);
    }
    Some(coords)
}

/// Compresses ligand coordinates toward its centroid by 25% to create severe steric/bond-length distortions.
fn make_clashed_ligand_coords(lig_atoms: &[kite_studio_core::ParsedAtom]) -> Vec<f32> {
    let n = lig_atoms.len().max(1) as f64;
    let mut cen = [0.0_f64; 3];
    for a in lig_atoms {
        cen[0] += a.x as f64;
        cen[1] += a.y as f64;
        cen[2] += a.z as f64;
    }
    cen[0] /= n;
    cen[1] /= n;
    cen[2] /= n;
    let mut coords = Vec::with_capacity(lig_atoms.len() * 3);
    for a in lig_atoms {
        coords.push((cen[0] + (a.x as f64 - cen[0]) * 0.72) as f32);
        coords.push((cen[1] + (a.y as f64 - cen[1]) * 0.72) as f32);
        coords.push((cen[2] + (a.z as f64 - cen[2]) * 0.72) as f32);
    }
    coords
}

#[test]
#[ignore]
fn run_discovery_30_complex_gold_benchmark() {
    let scratch_root = PathBuf::from(std::env::var("KITE_DISCOVERY_BENCH_DIR").expect(
        "Set KITE_DISCOVERY_BENCH_DIR to benchmark scratch directory containing density_benchmark/manifest_30.json and sasa_inter_bench/filtered_pdbs",
    ));
    let manifest_path = scratch_root.join("density_benchmark").join("manifest_30.json");
    let filt_dir = scratch_root.join("sasa_inter_bench").join("filtered_pdbs");
    let out_dir = scratch_root.join("discovery_bench");
    fs::create_dir_all(&out_dir).expect("create discovery_bench dir");

    let manifest: Vec<ManifestEntry> =
        serde_json::from_str(&fs::read_to_string(&manifest_path).expect("read manifest"))
            .expect("parse manifest");

    let fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures");
    let core = StudioCore::new(fixtures);

    let mut pocket_rows = Vec::new();
    let mut strain_rows = Vec::new();
    let mut hydro_rows = Vec::new();
    let mut self_mut_max_ddg = 0.0_f32;

    for entry in &manifest {
        let pdb_id = &entry.pdb_id;
        let filt_path = filt_dir.join(format!("{}.pdb", pdb_id.to_ascii_lowercase()));
        let filt_pdb = fs::read_to_string(&filt_path).expect("read filtered pdb");
        let full_pdb = fs::read_to_string(&entry.pdb_path).expect("read raw pdb with waters");

        // 1. Register holo filtered complex (clean single target ligand + metals)
        let holo_id = format!("BENCH_{pdb_id}");
        core.register_receptor(UploadReceptorRequest {
            filename: format!("{holo_id}.pdb"),
            content: filt_pdb.clone(),
            format: Some(ReceptorFormat::Pdb),
            id: Some(holo_id.clone()),
        })
        .expect("register holo");

        let complex = core.load_complex(&holo_id).expect("load complex");
        let lig_crystal: Vec<[f64; 3]> = complex
            .ligand_atoms
            .iter()
            .filter(|a| !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D"))
            .map(|a| {
                [
                    a.x as f64 + complex.centroid[0],
                    a.y as f64 + complex.centroid[1],
                    a.z as f64 + complex.centroid[2],
                ]
            })
            .collect();

        // Protein bounding box span
        let (mut bmin, mut bmax) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
        for a in &complex.protein_atoms {
            let p = [a.x as f64, a.y as f64, a.z as f64];
            for ax in 0..3 {
                bmin[ax] = bmin[ax].min(p[ax]);
                bmax[ax] = bmax[ax].max(p[ax]);
            }
        }
        let span_max = (bmax[0] - bmin[0])
            .max(bmax[1] - bmin[1])
            .max(bmax[2] - bmin[2]);

        // --- A. POCKET HUNTER (strictly APO blind — strip ligand completely!) ---
        let apo_id = format!("APO_{pdb_id}");
        let apo_pdb = strip_pdb_records(&filt_pdb, false, false, None);
        core.register_receptor(UploadReceptorRequest {
            filename: format!("{apo_id}.pdb"),
            content: apo_pdb,
            format: Some(ReceptorFormat::Pdb),
            id: Some(apo_id.clone()),
        })
        .expect("register apo");

        let apo_ch_id = format!("APOCH_{pdb_id}");
        let apo_ch_pdb = strip_pdb_records(&filt_pdb, false, false, Some(&entry.chain));
        let apo_ch_atoms = apo_ch_pdb.lines().filter(|l| l.starts_with("ATOM  ")).count();
        let chain_p_rep = if apo_ch_atoms >= 100 {
            core.register_receptor(UploadReceptorRequest {
                filename: format!("{apo_ch_id}.pdb"),
                content: apo_ch_pdb,
                format: Some(ReceptorFormat::Pdb),
                id: Some(apo_ch_id.clone()),
            })
            .expect("register apo chain");
            Some(
                core.discover_pockets(&PocketDiscoveryRequest {
                    complex_id: apo_ch_id,
                    grid_spacing_angstrom: 1.0,
                    min_volume_angstrom3: 45.0,
                    max_pockets: 12,
                    ligand_id: None,
                    centered_ligand_coords: None,
                    ligand_target_mode: None,
                })
                .expect("discover chain pockets"),
            )
        } else {
            None
        };

        let p_rep = core
            .discover_pockets(&PocketDiscoveryRequest {
                complex_id: apo_id.clone(),
                grid_spacing_angstrom: 1.0,
                min_volume_angstrom3: 45.0,
                max_pockets: 12,
                ligand_id: None,
                centered_ligand_coords: None,
                ligand_target_mode: None,
            })
            .expect("discover pockets");

        let dca_of = |center: [f32; 3]| -> f64 {
            let c = [center[0] as f64, center[1] as f64, center[2] as f64];
            lig_crystal
                .iter()
                .map(|&l| dist3(c, l))
                .fold(f64::INFINITY, f64::min)
        };
        let overlap_of = |spheres: &[kite_proto::PocketAlphaSphere]| -> f64 {
            if lig_crystal.is_empty() {
                return 0.0;
            }
            let hits = lig_crystal
                .iter()
                .filter(|&&l| {
                    spheres.iter().any(|s| {
                        dist3(l, [s.coords[0] as f64, s.coords[1] as f64, s.coords[2] as f64])
                            <= s.radius as f64 + 2.2
                    })
                })
                .count();
            hits as f64 / lig_crystal.len() as f64
        };

        let top1_dca = p_rep.pockets.first().map(|p| dca_of(p.center)).unwrap_or(99.0);
        let top1_ov = p_rep
            .pockets
            .first()
            .map(|p| overlap_of(&p.alpha_spheres))
            .unwrap_or(0.0);
        let top1_drug = p_rep.pockets.first().map(|p| p.druggability_score).unwrap_or(0.0);

        let mut best_top3_dca = 99.0_f64;
        let mut best_top3_ov = 0.0_f64;
        for p in p_rep.pockets.iter().take(3) {
            best_top3_dca = best_top3_dca.min(dca_of(p.center));
            best_top3_ov = best_top3_ov.max(overlap_of(&p.alpha_spheres));
        }

        let mut best_any_rank = None;
        let mut best_any_dca = 99.0_f64;
        let mut best_any_ov = 0.0_f64;
        let mut best_any_drug = 0.0_f32;
        let mut decoy_drugs = Vec::new();
        for p in &p_rep.pockets {
            let d = dca_of(p.center);
            let ov = overlap_of(&p.alpha_spheres);
            if d < best_any_dca {
                best_any_dca = d;
                best_any_ov = ov;
                best_any_rank = Some(p.rank);
                best_any_drug = p.druggability_score;
            }
            if d > 6.0 && ov < 0.1 {
                decoy_drugs.push(p.druggability_score);
            }
        }
        let mean_decoy_drug = if decoy_drugs.is_empty() {
            0.0
        } else {
            decoy_drugs.iter().sum::<f32>() / decoy_drugs.len() as f32
        };

        let (ch_top1_dca, ch_top3_dca, ch_top3_ov) = if let Some(ref cpr) = chain_p_rep {
            let t1 = cpr.pockets.first().map(|p| dca_of(p.center)).unwrap_or(99.0);
            let mut t3 = 99.0_f64;
            let mut t3o = 0.0_f64;
            for p in cpr.pockets.iter().take(3) {
                t3 = t3.min(dca_of(p.center));
                t3o = t3o.max(overlap_of(&p.alpha_spheres));
            }
            (t1, t3, t3o)
        } else {
            (top1_dca, best_top3_dca, best_top3_ov)
        };

        pocket_rows.push(PocketBenchRow {
            pdb_id: pdb_id.clone(),
            resolution: entry.resolution,
            protein_span_max_ang: (span_max * 10.0).round() / 10.0,
            total_pockets: p_rep.total_pockets_found,
            druggable_count: p_rep.druggable_count,
            top1_dca_ang: (top1_dca * 100.0).round() / 100.0,
            top1_overlap: (top1_ov * 1000.0).round() / 1000.0,
            top1_druggability: top1_drug,
            best_top3_dca_ang: (best_top3_dca * 100.0).round() / 100.0,
            best_top3_overlap: (best_top3_ov * 1000.0).round() / 1000.0,
            best_any_rank,
            best_any_dca_ang: (best_any_dca * 100.0).round() / 100.0,
            best_any_overlap: (best_any_ov * 1000.0).round() / 1000.0,
            best_any_druggability: best_any_drug,
            mean_decoy_druggability: (mean_decoy_drug * 1000.0).round() / 1000.0,
            chain_top1_dca_ang: (ch_top1_dca * 100.0).round() / 100.0,
            chain_top3_dca_ang: (ch_top3_dca * 100.0).round() / 100.0,
            chain_top3_overlap: (ch_top3_ov * 1000.0).round() / 1000.0,
            compute_ms: p_rep.compute_ms,
        });

        // --- B. TRUST SHIELD (Crystal vs Twisted & Clashed Decoys + pH 7.4 Protonation) ---
        let s_cryst = core
            .analyze_pose_strain(&PoseStrainRequest {
                complex_id: holo_id.clone(),
                ligand_id: None,
                centered_ligand_coords: None,
                candidate_poses: Vec::new(),
                ligand_target_mode: None,
            })
            .expect("crystal strain");

        let (twisted_total, twisted_badge) = if let Some(tw_coords) =
            make_twisted_ligand_coords(&complex.ligand_atoms, 90.0)
        {
            let tw = core
                .analyze_pose_strain(&PoseStrainRequest {
                    complex_id: holo_id.clone(),
                    ligand_id: None,
                    centered_ligand_coords: Some(tw_coords),
                    candidate_poses: Vec::new(),
                    ligand_target_mode: None,
                })
                .expect("twisted strain");
            (tw.total_strain_kcal_mol, tw.trust_badge)
        } else {
            (s_cryst.total_strain_kcal_mol, s_cryst.trust_badge.clone())
        };

        let cl_coords = make_clashed_ligand_coords(&complex.ligand_atoms);
        let s_clash = core
            .analyze_pose_strain(&PoseStrainRequest {
                complex_id: holo_id.clone(),
                ligand_id: None,
                centered_ligand_coords: Some(cl_coords),
                candidate_poses: Vec::new(),
                ligand_target_mode: None,
            })
            .expect("clashed strain");

        let prot = core
            .analyze_protonation_sensitivity(&ProtonationSensitivityRequest {
                complex_id: holo_id.clone(),
                assay_ph: 7.4,
                ligand_id: None,
                centered_ligand_coords: None,
                include_pocket_his: true,
                ligand_target_mode: None,
            })
            .expect("protonation sensitivity");

        strain_rows.push(StrainBenchRow {
            pdb_id: pdb_id.clone(),
            resolution: entry.resolution,
            lig: format!("{}:{}{}", entry.chain, entry.resname, entry.resnum),
            rot_bonds: s_cryst.rotatable_bonds_checked,
            cryst_total: s_cryst.total_strain_kcal_mol,
            cryst_torsion: s_cryst.torsion_strain_kcal_mol,
            cryst_geom: s_cryst.bond_angle_strain_kcal_mol,
            cryst_clash: s_cryst.intramolecular_clash_kcal_mol,
            cryst_strained_cnt: s_cryst.strained_torsion_count,
            cryst_badge: s_cryst.trust_badge,
            twisted_total,
            twisted_badge,
            clashed_total: s_clash.total_strain_kcal_mol,
            clashed_badge: s_clash.trust_badge,
            dominant_charge_ph74: prot.dominant_ligand_charge,
            ionizable_types: prot
                .ionizable_sites
                .iter()
                .filter(|s| s.owner == "ligand")
                .map(|s| s.group_type.clone())
                .collect(),
            ionizable_labels: prot
                .ionizable_sites
                .iter()
                .filter(|s| s.owner == "ligand")
                .map(|s| format!("{} (pKa {:.1})", s.site_label, s.estimated_pka))
                .collect(),
        });

        // Self-mutation invariant check on first pocket residue
        if let Some(pa) = complex.protein_atoms.first() {
            if let Ok(sm) = kite_studio_core::mutation::run_point_mutation(
                &core,
                &PointMutationRequest {
                    complex_id: holo_id.clone(),
                    mutation: PointMutationSpec {
                        chain: pa.id.chain.clone(),
                        res_seq: pa.id.res_seq,
                        ins_code: String::new(),
                        target_res_name: pa.id.res_name.clone(),
                    },
                    ..Default::default()
                },
            ) {
                self_mut_max_ddg = self_mut_max_ddg.max(sm.ddg_kcal_mol.abs());
            }
        }

        // --- C. HYDROSITE (Blind Apo HOH Recovery + Structural vs Frustrated Separation) ---
        // Build holo+waters PDB by appending raw HOH records onto the clean filtered single-ligand PDB!
        let mut hoh_lines = String::new();
        let mut pocket_hohs: Vec<[f64; 3]> = Vec::new();
        let lig_cen = if !lig_crystal.is_empty() {
            let nl = lig_crystal.len() as f64;
            let mut c = [0.0; 3];
            for l in &lig_crystal {
                c[0] += l[0];
                c[1] += l[1];
                c[2] += l[2];
            }
            [c[0] / nl, c[1] / nl, c[2] / nl]
        } else {
            complex.centroid
        };
        let mut seen_hoh: BTreeSet<(String, i32)> = BTreeSet::new();
        for ln in full_pdb.lines() {
            if ln.starts_with("HETATM") {
                let res = ln.get(17..20).unwrap_or("").trim();
                let alt = ln.get(16..17).unwrap_or(" ");
                if matches!(res, "HOH" | "WAT") && matches!(alt, " " | "A" | "1") {
                    let ch = ln.get(21..22).unwrap_or(" ").to_string();
                    let rseq = ln.get(22..26).unwrap_or("0").trim().parse::<i32>().unwrap_or(0);
                    if !seen_hoh.insert((ch, rseq)) {
                        continue;
                    }
                    if let (Ok(x), Ok(y), Ok(z)) = (
                        ln.get(30..38).unwrap_or("").trim().parse::<f64>(),
                        ln.get(38..46).unwrap_or("").trim().parse::<f64>(),
                        ln.get(46..54).unwrap_or("").trim().parse::<f64>(),
                    ) {
                        if dist3([x, y, z], lig_cen) <= 6.5 {
                            pocket_hohs.push([x, y, z]);
                        }
                        hoh_lines.push_str(ln);
                        hoh_lines.push('\n');
                    }
                }
            }
        }
        // Identify tightly-bound crystallographic pocket waters (>= 2 polar protein/metal H-bond partners within 3.5 A)
        let metal_coords: Vec<[f64; 3]> = filt_pdb
            .lines()
            .filter_map(|ln| {
                if !ln.starts_with("HETATM") {
                    return None;
                }
                let res = ln.get(17..20).unwrap_or("").trim();
                if matches!(res, "ZN" | "MG" | "FE" | "MN" | "CA" | "CU" | "CO" | "NI") {
                    let x = ln.get(30..38)?.trim().parse::<f64>().ok()?;
                    let y = ln.get(38..46)?.trim().parse::<f64>().ok()?;
                    let z = ln.get(46..54)?.trim().parse::<f64>().ok()?;
                    return Some([x, y, z]);
                }
                None
            })
            .collect();
        let prot_polar_crystal: Vec<[f64; 3]> = complex
            .protein_atoms
            .iter()
            .filter(|a| matches!(a.elem.trim().to_ascii_uppercase().as_str(), "N" | "O"))
            .map(|a| {
                [
                    a.x as f64 + complex.centroid[0],
                    a.y as f64 + complex.centroid[1],
                    a.z as f64 + complex.centroid[2],
                ]
            })
            .chain(metal_coords)
            .collect();
        let tight_hohs: Vec<[f64; 3]> = pocket_hohs
            .iter()
            .copied()
            .filter(|&w| {
                prot_polar_crystal
                    .iter()
                    .filter(|&&p| {
                        let d = dist3(w, p);
                        (2.0..=3.5).contains(&d)
                    })
                    .count()
                    >= 2
            })
            .collect();

        if !pocket_hohs.is_empty() {
            // 1. TRUE blind probe grid: explicitly strip ALL HOH/WAT records from input PDB!
            let nohoh_id = format!("NOHOH_{pdb_id}");
            let nohoh_pdb = strip_pdb_records(&filt_pdb, true, false, None);
            core.register_receptor(UploadReceptorRequest {
                filename: format!("{nohoh_id}.pdb"),
                content: nohoh_pdb,
                format: Some(ReceptorFormat::Pdb),
                id: Some(nohoh_id.clone()),
            })
            .expect("register nohoh");
            let hs_blind = core
                .analyze_hydrosite(&HydroSiteRequest {
                    complex_id: nohoh_id,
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
                .expect("blind hydrosite");
            assert_eq!(hs_blind.crystal_waters_found, 0, "blind hydrosite must see 0 crystal waters");

            let hit_rate = |targets: &[[f64; 3]], cut: f64| -> f64 {
                if targets.is_empty() {
                    return f64::NAN;
                }
                let hits = targets
                    .iter()
                    .filter(|&&w| {
                        hs_blind.sites.iter().any(|s| {
                            dist3(w, [s.coords[0] as f64, s.coords[1] as f64, s.coords[2] as f64])
                                <= cut
                        })
                    })
                    .count();
                hits as f64 / targets.len() as f64
            };

            // 2. Holo + crystal HOH mode
            let mut holo_hoh_pdb = filt_pdb.replace("\nEND", "\n");
            holo_hoh_pdb.push_str(&hoh_lines);
            holo_hoh_pdb.push_str("END\n");
            let hh_id = format!("HOH_{pdb_id}");
            core.register_receptor(UploadReceptorRequest {
                filename: format!("{hh_id}.pdb"),
                content: holo_hoh_pdb,
                format: Some(ReceptorFormat::Pdb),
                id: Some(hh_id.clone()),
            })
            .expect("register holo+hoh");

            let hs_holo = core
                .analyze_hydrosite(&HydroSiteRequest {
                    complex_id: hh_id,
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
                .expect("holo+hoh hydrosite");

            let honesty_ok = !hs_holo.is_thermodynamic_estimate
                && hs_holo.displaced_gain_kcal_mol == 0.0
                && hs_holo.remaining_opportunity_kcal_mol == 0.0
                && hs_holo.sites.iter().all(|s| {
                    !s.is_thermodynamic_estimate
                        && s.delta_g_kcal_mol == 0.0
                        && s.minus_t_delta_s_kcal_mol == 0.0
                        && (-1.0..=1.0).contains(&s.site_score)
                });

            let cryst_sites: Vec<_> = hs_holo
                .sites
                .iter()
                .filter(|s| s.is_crystal_water && !s.displaced_by_ligand)
                .collect();
            let cryst_happy_frac = if cryst_sites.is_empty() {
                0.0
            } else {
                cryst_sites
                    .iter()
                    .filter(|s| s.site_score < 0.0)
                    .count() as f64
                    / cryst_sites.len() as f64
            };
            let cryst_mean_score = if cryst_sites.is_empty() {
                0.0
            } else {
                cryst_sites.iter().map(|s| s.site_score as f64).sum::<f64>()
                    / cryst_sites.len() as f64
            };
            let disp_hydro: Vec<f64> = hs_holo
                .sites
                .iter()
                .filter(|s| s.displaced_by_ligand && s.hydrophobic_enclosure >= 0.45)
                .map(|s| s.site_score as f64)
                .collect();
            let disp_hydro_mean = if disp_hydro.is_empty() {
                None
            } else {
                Some(disp_hydro.iter().sum::<f64>() / disp_hydro.len() as f64)
            };

            let nearest_tight_mean = if tight_hohs.is_empty() {
                -1.0
            } else {
                let sum: f64 = tight_hohs
                    .iter()
                    .map(|&w| {
                        hs_blind
                            .sites
                            .iter()
                            .map(|s| dist3(w, [s.coords[0] as f64, s.coords[1] as f64, s.coords[2] as f64]))
                            .fold(f64::INFINITY, f64::min)
                    })
                    .sum();
                (sum / tight_hohs.len() as f64 * 1000.0).round() / 1000.0
            };

            hydro_rows.push(HydroBenchRow {
                pdb_id: pdb_id.clone(),
                resolution: entry.resolution,
                pocket_hoh_count: pocket_hohs.len(),
                tight_hoh_count: tight_hohs.len(),
                blind_probe_sites: hs_blind.sites.len(),
                blind_recall_1p0_tight: if tight_hohs.is_empty() {
                    -1.0
                } else {
                    (hit_rate(&tight_hohs, 1.0) * 1000.0).round() / 1000.0
                },
                blind_recall_1p5_tight: if tight_hohs.is_empty() {
                    -1.0
                } else {
                    (hit_rate(&tight_hohs, 1.5) * 1000.0).round() / 1000.0
                },
                blind_recall_2p0_tight: if tight_hohs.is_empty() {
                    -1.0
                } else {
                    (hit_rate(&tight_hohs, 2.0) * 1000.0).round() / 1000.0
                },
                blind_recall_2p0_all: (hit_rate(&pocket_hohs, 2.0) * 1000.0).round() / 1000.0,
                blind_nearest_tight_mean_ang: nearest_tight_mean,
                holo_crystal_happy_frac: (cryst_happy_frac * 1000.0).round() / 1000.0,
                holo_crystal_mean_score: (cryst_mean_score * 1000.0).round() / 1000.0,
                holo_displaced_hydro_mean_score: disp_hydro_mean.map(|v| (v * 1000.0).round() / 1000.0),
                honesty_ok,
            });
        }
    }

    // --- D. MUTATION LAB: Clinical Resistance Controls + 20-AA Geometry + Alanine Hotspots ---
    // Note (B-7): Clinical controls and 2HYY 20-AA checks are optional so alternate manifests
    // (e.g., held-out PoseBusters sets that omit 2HYY/1T46/4WKQ) run cleanly and still write JSON.
    let mut mut_controls = Vec::new();
    let cases = [
        ("BENCH_2HYY", "A", 315, "ILE", "Abl1 T315I clinical gatekeeper resistance (Imatinib)"),
        ("BENCH_2HYY", "A", 315, "ALA", "Abl1 T315A lost gatekeeper H-bond control"),
        ("BENCH_2HYY", "A", 286, "ALA", "Abl1 E286A catalytic Glu-amide H-bond hotspot"),
        ("BENCH_2HYY", "A", 381, "ALA", "Abl1 D381A DFG Asp H-bond hotspot"),
        ("BENCH_1T46", "A", 670, "ILE", "c-Kit T670I clinical gatekeeper resistance (Imatinib)"),
        ("BENCH_4WKQ", "A", 790, "MET", "EGFR T790M clinical gatekeeper resistance (Gefitinib)"),
        ("BENCH_1M17", "A", 766, "MET", "EGFR T766M (=T790M) gatekeeper resistance (Erlotinib)"),
        ("BENCH_3HS4", "A", 199, "ALA", "hCA II T199A catalytic sulfonamide H-bond hotspot"),
        ("BENCH_1OQ5", "A", 199, "ALA", "hCA II T199A Celecoxib H-bond hotspot"),
        ("BENCH_3MXF", "A", 140, "ALA", "BRD4 N140A conserved Ac-Lys mimetic H-bond hotspot (JQ1)"),
        ("BENCH_1UYG", "A", 93, "ALA", "HSP90 D93A conserved adenine H-bond hotspot (PU2)"),
    ];
    for (cid, ch, rseq, tgt, role) in cases {
        if core.load_complex(cid).is_err() {
            continue;
        }
        let Ok(rep) = kite_studio_core::mutation::run_point_mutation(
            &core,
            &PointMutationRequest {
                complex_id: cid.to_string(),
                mutation: PointMutationSpec {
                    chain: ch.to_string(),
                    res_seq: rseq,
                    ins_code: String::new(),
                    target_res_name: tgt.to_string(),
                },
                ..Default::default()
            },
        ) else {
            continue;
        };
        mut_controls.push(MutationControlRow {
            pdb_id: cid.trim_start_matches("BENCH_").to_string(),
            mutation: rep.short_label,
            role: role.to_string(),
            ddg_kcal_mol: (rep.ddg_kcal_mol * 100.0).round() / 100.0,
            delta_hbond: (rep.delta_hbond * 100.0).round() / 100.0,
            delta_hydrophobic: (rep.delta_hydrophobic * 100.0).round() / 100.0,
            delta_repulsion: (rep.delta_repulsion * 100.0).round() / 100.0,
            classification: rep.classification,
            clash_count: rep.clashes.len(),
            lost_contacts: rep.lost_interactions.len(),
            gained_contacts: rep.gained_interactions.len(),
        });
    }

    // Alanine scan canonical hotspot ranking check (optional when control complex absent)
    let mut ala_controls = Vec::new();
    let ala_cases = [
        ("BENCH_2HYY", "A:E286A"),
        ("BENCH_2HYY", "A:T315A"),
        ("BENCH_1T46", "A:E640A"),
        ("BENCH_3HS4", "A:T199A"),
        ("BENCH_3MXF", "A:N140A"),
        ("BENCH_1UYG", "A:D93A"),
    ];
    let mut scan_cache: BTreeMap<String, kite_proto::AlanineScanReport> = BTreeMap::new();
    for (cid, exp_lbl) in ala_cases {
        if core.load_complex(cid).is_err() {
            continue;
        }
        if !scan_cache.contains_key(cid) {
            if let Ok(scan_res) = core.run_alanine_scan(&AlanineScanRequest {
                complex_id: cid.to_string(),
                pocket_radius_angstrom: 5.0,
                target_res_name: "ALA".to_string(),
                ..Default::default()
            }) {
                scan_cache.insert(cid.to_string(), scan_res);
            }
        }
        let Some(scan) = scan_cache.get(cid) else {
            continue;
        };
        let pos = scan
            .rows
            .iter()
            .position(|r| r.mutation_label == exp_lbl);
        ala_controls.push(AlanineControlRow {
            pdb_id: cid.trim_start_matches("BENCH_").to_string(),
            expected_hotspot: exp_lbl.to_string(),
            rank: pos.map(|i| i + 1),
            total_pocket_res: scan.rows.len(),
            ddg_kcal_mol: pos.map(|i| (scan.rows[i].ddg_kcal_mol * 100.0).round() / 100.0),
            top3_residues: scan
                .rows
                .iter()
                .take(5)
                .map(|r| format!("{}({:+.2})", r.mutation_label, r.ddg_kcal_mol))
                .collect(),
        });
    }

    // 20-AA geometry check (optional: runs on BENCH_2HYY if present in manifest)
    let all_20 = [
        "ALA", "ARG", "ASN", "ASP", "CYS", "GLN", "GLU", "GLY", "HIS", "ILE",
        "LEU", "LYS", "MET", "PHE", "PRO", "SER", "THR", "TRP", "TYR", "VAL",
    ];
    let mut aa20_max_bond_err = 0.0_f64;
    if let Ok(c2hyy) = core.load_complex("BENCH_2HYY") {
        if let Some(ca_315) = c2hyy
            .protein_atoms
            .iter()
            .find(|a| a.id.chain == "A" && a.id.res_seq == 315 && a.id.atom_name == "CA")
            .map(|a| {
                [
                    a.x as f64 + c2hyy.centroid[0],
                    a.y as f64 + c2hyy.centroid[1],
                    a.z as f64 + c2hyy.centroid[2],
                ]
            })
        {
            for aa in all_20 {
                let rep = kite_studio_core::mutation::run_point_mutation(
                    &core,
                    &PointMutationRequest {
                        complex_id: "BENCH_2HYY".to_string(),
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
                if let Some(cb) = rep.mutated_atoms.iter().find(|a| a.atom_name == "CB") {
                    let d = dist3(ca_315, [cb.coords[0] as f64, cb.coords[1] as f64, cb.coords[2] as f64]);
                    aa20_max_bond_err = aa20_max_bond_err.max((d - 1.53).abs());
                }
                assert!(rep.ddg_kcal_mol.is_finite(), "NaN ddG on {aa}");
            }
        }
    }

    let output = DiscoveryBenchOutput {
        pockets: pocket_rows,
        trust_shield: strain_rows,
        mutation_controls: mut_controls,
        alanine_controls: ala_controls,
        hydrosite: hydro_rows,
        aa20_max_bond_err: (aa20_max_bond_err * 10000.0).round() / 10000.0,
        self_mutation_max_abs_ddg: self_mut_max_ddg,
    };

    let out_file = out_dir.join("kite_discovery_bench.json");
    fs::write(&out_file, serde_json::to_string_pretty(&output).unwrap()).expect("write json");

    let summary = format_discovery_bench_summary(&output);
    print!("{summary}");
}

fn clean_zero(v: f64) -> f64 {
    if !v.is_finite() || v.abs() < 1e-12 {
        0.0
    } else {
        v
    }
}

fn format_discovery_bench_summary(output: &DiscoveryBenchOutput) -> String {
    use std::fmt::Write as _;
    let mut out = String::new();

    let p_n = output.pockets.len();
    let _ = writeln!(out, "\n=== 1. POCKET HUNTER (Apo Blind, N={p_n}) ===");
    if p_n == 0 {
        let _ = writeln!(out, "  Full-ASU / TargetCh / Any-Rank: not evaluable (n=0)");
    } else {
        let p_top1_dca = output.pockets.iter().filter(|r| r.top1_dca_ang <= 4.0).count();
        let p_top3_dca = output.pockets.iter().filter(|r| r.best_top3_dca_ang <= 4.0).count();
        let p_any_dca = output.pockets.iter().filter(|r| r.best_any_dca_ang <= 4.0).count();
        let p_top1_ov = output.pockets.iter().filter(|r| r.top1_overlap >= 0.25).count();
        let p_top3_ov = output.pockets.iter().filter(|r| r.best_top3_overlap >= 0.25).count();
        let ch_top1_dca = output.pockets.iter().filter(|r| r.chain_top1_dca_ang <= 4.0).count();
        let ch_top3_dca = output.pockets.iter().filter(|r| r.chain_top3_dca_ang <= 4.0).count();
        let ch_top3_ov = output.pockets.iter().filter(|r| r.chain_top3_overlap >= 0.25).count();
        let denom = p_n as f64;
        let _ = writeln!(
            out,
            "  Full-ASU  Top-1 DCA<=4A: {p_top1_dca}/{p_n} ({:.1}%), Top-1 Ov>=25%: {p_top1_ov}/{p_n}, Top-3 DCA<=4A: {p_top3_dca}/{p_n} ({:.1}%), Top-3 Ov>=25%: {p_top3_ov}/{p_n} ({:.1}%)",
            clean_zero(100.0 * p_top1_dca as f64 / denom),
            clean_zero(100.0 * p_top3_dca as f64 / denom),
            clean_zero(100.0 * p_top3_ov as f64 / denom),
        );
        let _ = writeln!(
            out,
            "  TargetCh  Top-1 DCA<=4A: {ch_top1_dca}/{p_n} ({:.1}%), Top-3 DCA<=4A: {ch_top3_dca}/{p_n} ({:.1}%), Top-3 Ov>=25%: {ch_top3_ov}/{p_n} ({:.1}%)",
            clean_zero(100.0 * ch_top1_dca as f64 / denom),
            clean_zero(100.0 * ch_top3_dca as f64 / denom),
            clean_zero(100.0 * ch_top3_ov as f64 / denom),
        );
        let _ = writeln!(
            out,
            "  Any-Rank  DCA<=4A (ASU): {p_any_dca}/{p_n} ({:.1}%)",
            clean_zero(100.0 * p_any_dca as f64 / denom),
        );
        for r in &output.pockets {
            if r.best_top3_dca_ang > 4.0 {
                let _ = writeln!(
                    out,
                    "    MISS Top-3: {} span={:.1}A top1_dca={:.2}A top3_dca={:.2}A any_rank={:?} any_dca={:.2}A top1_ov={:.2} best_ov={:.2}",
                    r.pdb_id, r.protein_span_max_ang, r.top1_dca_ang, r.best_top3_dca_ang,
                    r.best_any_rank, r.best_any_dca_ang, r.top1_overlap, r.best_any_overlap
                );
            }
        }
    }

    let ts_n = output.trust_shield.len();
    let _ = writeln!(out, "\n=== 2. TRUST SHIELD (N={ts_n}) ===");
    if ts_n == 0 {
        let _ = writeln!(out, "  Crystal badges & decoy triage: not evaluable (n=0)");
    } else {
        let ts_trusted = output.trust_shield.iter().filter(|r| r.cryst_badge == "trusted").count();
        let ts_caution = output.trust_shield.iter().filter(|r| r.cryst_badge == "caution").count();
        let ts_high = output.trust_shield.iter().filter(|r| r.cryst_badge == "high_strain").count();
        let ts_clash_caught = output.trust_shield.iter().filter(|r| r.clashed_total > r.cryst_total + 1.5).count();
        let ts_twist_inc = output.trust_shield.iter().filter(|r| r.twisted_total > r.cryst_total + 0.5).count();
        let _ = writeln!(out, "  Crystal badges: trusted={ts_trusted}, caution={ts_caution}, high_strain={ts_high}");
        let _ = writeln!(out, "  Clashed decoy strain > cryst + 1.5: {ts_clash_caught}/{ts_n}");
        let _ = writeln!(out, "  Twisted decoy strain > cryst + 0.5: {ts_twist_inc}/{ts_n}");
        for r in &output.trust_shield {
            let _ = writeln!(
                out,
                "    {:4} ({:.2}A {:10}): rot={:2} cryst={:5.2} (T={:4.2} G={:4.2} C={:4.2}) [{}] | tw={:5.2} cl={:5.2} | q={:+} {:?}",
                r.pdb_id, r.resolution, r.lig, r.rot_bonds, r.cryst_total, r.cryst_torsion,
                r.cryst_geom, r.cryst_clash, r.cryst_badge, r.twisted_total, r.clashed_total,
                r.dominant_charge_ph74, r.ionizable_types
            );
        }
    }

    let _ = writeln!(out, "\n=== 3. MUTATION LAB (Clinical Controls & Alanine Scan) ===");
    let _ = writeln!(
        out,
        "  20-AA CA-CB max err: {:.4}A | Self-mut max |ddG|: {:.6}",
        clean_zero(output.aa20_max_bond_err),
        clean_zero(f64::from(output.self_mutation_max_abs_ddg))
    );
    if output.mutation_controls.is_empty() {
        let _ = writeln!(out, "  Clinical resistance controls: not evaluable (n=0; optional control complexes absent)");
    } else {
        for m in &output.mutation_controls {
            let _ = writeln!(
                out,
                "    {:4} {:9} ddG={:+6.2} (dHB={:+5.2} dHyd={:+5.2} dRep={:+5.2}) clashes={:2} lost={} [{}] — {}",
                m.pdb_id, m.mutation, m.ddg_kcal_mol, m.delta_hbond, m.delta_hydrophobic, m.delta_repulsion,
                m.clash_count, m.lost_contacts, m.classification, m.role
            );
        }
    }
    if output.alanine_controls.is_empty() {
        let _ = writeln!(out, "  Alanine scan controls: not evaluable (n=0; optional control complexes absent)");
    } else {
        for a in &output.alanine_controls {
            let _ = writeln!(
                out,
                "    AlaScan {:4} {:8} rank={:?}/{} ddG={:?} | top5={:?}",
                a.pdb_id, a.expected_hotspot, a.rank, a.total_pocket_res, a.ddg_kcal_mol, a.top3_residues
            );
        }
    }

    let hs_n = output.hydrosite.len();
    let _ = writeln!(out, "\n=== 4. HYDROSITE (N={hs_n} complexes with pocket HOH) ===");
    if hs_n == 0 {
        let _ = writeln!(out, "  Static honesty guard: not evaluable (n=0)");
        let _ = writeln!(out, "  Blind Apo Tight-HOH recall: not evaluable (n=0)");
        let _ = writeln!(out, "  Mean retained crystal HOH vs displaced hydrophobic site_score: not evaluable (n=0)");
    } else {
        let hs_honest = output.hydrosite.iter().filter(|r| r.honesty_ok).count();
        let _ = writeln!(out, "  Static honesty guard: {hs_honest}/{hs_n}");
        let tight_rows: Vec<_> = output.hydrosite.iter().filter(|r| r.tight_hoh_count > 0).collect();
        if tight_rows.is_empty() {
            let _ = writeln!(out, "  Blind Apo Tight-HOH recall: not evaluable (n=0 structures with tight HOH)");
        } else {
            let tn = tight_rows.len() as f64;
            let mean_r10 = clean_zero(tight_rows.iter().map(|r| r.blind_recall_1p0_tight).sum::<f64>() / tn);
            let mean_r15 = clean_zero(tight_rows.iter().map(|r| r.blind_recall_1p5_tight).sum::<f64>() / tn);
            let mean_r20 = clean_zero(tight_rows.iter().map(|r| r.blind_recall_2p0_tight).sum::<f64>() / tn);
            let mean_near = clean_zero(tight_rows.iter().map(|r| r.blind_nearest_tight_mean_ang).sum::<f64>() / tn);
            let _ = writeln!(
                out,
                "  Blind Apo Tight-HOH recall <=1.0A: {:.1}%, <=1.5A: {:.1}%, <=2.0A: {:.1}% | mean nearest dist: {:.2}A (across {} structures with tight HOH)",
                mean_r10 * 100.0,
                mean_r15 * 100.0,
                mean_r20 * 100.0,
                mean_near,
                tight_rows.len()
            );
        }
        let mean_cryst_s = clean_zero(output.hydrosite.iter().map(|r| r.holo_crystal_mean_score).sum::<f64>() / hs_n as f64);
        let disp_rows: Vec<f64> = output.hydrosite.iter().filter_map(|r| r.holo_displaced_hydro_mean_score).collect();
        if disp_rows.is_empty() {
            let _ = writeln!(
                out,
                "  Mean retained crystal HOH site_score: {:+.3} vs ligand-displaced hydrophobic site_score: not evaluable (n=0)",
                mean_cryst_s
            );
        } else {
            let mean_disp_s = clean_zero(disp_rows.iter().sum::<f64>() / disp_rows.len() as f64);
            let delta = clean_zero(mean_disp_s - mean_cryst_s);
            let _ = writeln!(
                out,
                "  Mean retained crystal HOH site_score: {:+.3} vs ligand-displaced hydrophobic site_score: {:+.3} (delta={:+.3})",
                mean_cryst_s, mean_disp_s, delta
            );
        }
    }

    out
}

#[test]
fn b7_summary_distinguishes_empty_sample_from_measured_zero_and_positive_control() {
    // 1. Empty hydrosite/mutation/alanine sample (e.g., 5S8I_2LY + 5SD5_HWI without HOH or clinical controls)
    let empty_hs = DiscoveryBenchOutput {
        pockets: vec![],
        trust_shield: vec![],
        mutation_controls: vec![],
        alanine_controls: vec![],
        hydrosite: vec![],
        aa20_max_bond_err: 0.0,
        self_mutation_max_abs_ddg: 0.0,
    };
    let s_empty = format_discovery_bench_summary(&empty_hs);
    assert!(s_empty.contains("not evaluable (n=0)"), "empty sample must report not evaluable (n=0):\n{s_empty}");
    assert!(!s_empty.contains("0/0"), "must never emit 0/0:\n{s_empty}");
    assert!(!s_empty.contains("-0.0%"), "must never emit -0.0%:\n{s_empty}");
    assert!(!s_empty.contains("NaN") && !s_empty.contains("inf"));

    // 2. Evaluable water sample with genuine measured 0.0% recall (must show 0.0%, NOT not evaluable!)
    let zero_recall = DiscoveryBenchOutput {
        pockets: vec![],
        trust_shield: vec![],
        mutation_controls: vec![],
        alanine_controls: vec![],
        hydrosite: vec![HydroBenchRow {
            pdb_id: "ZERO_CTRL".to_string(),
            resolution: 1.8,
            pocket_hoh_count: 3,
            tight_hoh_count: 2,
            blind_probe_sites: 8,
            blind_recall_1p0_tight: -0.0,
            blind_recall_1p5_tight: 0.0,
            blind_recall_2p0_tight: 0.0,
            blind_recall_2p0_all: 0.0,
            blind_nearest_tight_mean_ang: 3.12,
            holo_crystal_happy_frac: 0.5,
            holo_crystal_mean_score: -0.25,
            holo_displaced_hydro_mean_score: None,
            honesty_ok: true,
        }],
        aa20_max_bond_err: 0.0,
        self_mutation_max_abs_ddg: 0.0,
    };
    let s_zero = format_discovery_bench_summary(&zero_recall);
    assert!(s_zero.contains("Static honesty guard: 1/1"), "{s_zero}");
    assert!(
        s_zero.contains("Blind Apo Tight-HOH recall <=1.0A: 0.0%, <=1.5A: 0.0%, <=2.0A: 0.0%"),
        "genuine measured 0.0% must be preserved cleanly:\n{s_zero}"
    );
    assert!(!s_zero.contains("-0.0%"), "must sanitize negative zero:\n{s_zero}");
    assert!(s_zero.contains("ligand-displaced hydrophobic site_score: not evaluable (n=0)"), "{s_zero}");

    // 3. Evaluable positive water control
    let pos_ctrl = DiscoveryBenchOutput {
        pockets: vec![],
        trust_shield: vec![],
        mutation_controls: vec![],
        alanine_controls: vec![],
        hydrosite: vec![HydroBenchRow {
            pdb_id: "POS_CTRL".to_string(),
            resolution: 1.5,
            pocket_hoh_count: 5,
            tight_hoh_count: 4,
            blind_probe_sites: 12,
            blind_recall_1p0_tight: 0.25,
            blind_recall_1p5_tight: 0.75,
            blind_recall_2p0_tight: 1.0,
            blind_recall_2p0_all: 0.8,
            blind_nearest_tight_mean_ang: 1.24,
            holo_crystal_happy_frac: 0.75,
            holo_crystal_mean_score: -0.35,
            holo_displaced_hydro_mean_score: Some(0.45),
            honesty_ok: true,
        }],
        aa20_max_bond_err: 0.0,
        self_mutation_max_abs_ddg: 0.0,
    };
    let s_pos = format_discovery_bench_summary(&pos_ctrl);
    assert!(s_pos.contains("<=1.0A: 25.0%, <=1.5A: 75.0%, <=2.0A: 100.0%"), "{s_pos}");
    assert!(s_pos.contains("delta=+0.800"), "{s_pos}");
}
