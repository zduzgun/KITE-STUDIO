// SPDX-License-Identifier: Apache-2.0
//! Module 4 Pure-Rust Engine:
//! 1. MD GROMOS Cluster Medoids -> Aligned Receptor Conformations for Tab 1 Ensemble Docking Matrix
//! 2. 3D Static & MD-Dynamic Pharmacophore Extractor + Fast 3D Feature-Distance Library Pre-Screener

use std::collections::{BTreeMap, BTreeSet};
use kite_proto::SafeInstant as Instant;

use kite_proto::{
    GridBox, InteractionKind, MdAlignMode, MdEnsembleConformation, MdEnsembleExportReport,
    MdEnsembleExportRequest, MdInteractionKind, PharmacophoreExtractRequest, PharmacophoreFeature,
    PharmacophoreHitRow, PharmacophoreModel, PharmacophoreScreenReport, PharmacophoreScreenRequest,
    ReceptorFormat, UploadReceptorRequest,
};

use crate::analysis::resolve_active_ligand_with_mode;
use crate::{analyze_interactions_on_parsed, formats, CoreError, ParsedAtom, StudioCore};

/// Exports top-K GROMOS cluster medoids (or uniform MD frames) into `SessionRegistry` as aligned
/// conformations ready for Tab 1 Multi-Protein Matrix Ensemble Docking, plus shared pocket GridBox.
pub fn export_md_medoids_to_ensemble(
    core: &StudioCore,
    req: &MdEnsembleExportRequest,
) -> Result<MdEnsembleExportReport, CoreError> {
    let t0 = Instant::now();
    let session = core.get_md_session(&req.session_id)?;
    let n_frames = session.trajectory.frame_count;
    if n_frames == 0 {
        return Err(CoreError::InvalidMdInput(
            "MD trajectory contains zero frames".to_string(),
        ));
    }

    let max_k = req.max_conformations.clamp(1, 8).min(n_frames);
    // Prefer GROMOS clustering medoids from last MD report; fall back to uniform representative snapshots
    let mut selected: Vec<(u16, usize, f32, f32)> = Vec::new(); // (cluster_id, frame_idx, time_ps, pop_frac)
    if let Some(report) = session.last_report() {
        if let Some(cl) = &report.clustering {
            for c in cl.clusters.iter().take(max_k) {
                selected.push((
                    c.cluster_id,
                    c.medoid_frame_index.min(n_frames - 1),
                    c.medoid_time_ps,
                    (c.population_pct / 100.0).clamp(0.0, 1.0),
                ));
            }
        }
    }
    if selected.is_empty() {
        let weight = 1.0 / (max_k as f32);
        for s in 0..max_k {
            let fi = if max_k == 1 {
                0
            } else {
                (s * (n_frames - 1)) / (max_k - 1)
            };
            let prep = session
                .read_prepared_frame(fi, MdAlignMode::Ca)
                .map_err(|e| CoreError::InvalidMdInput(e.to_string()))?;
            selected.push(((s + 1) as u16, fi, prep.time_ps, weight));
        }
    }

    // Normalize population weights so they sum to 1.0 across exported ensemble
    let w_sum: f32 = selected.iter().map(|x| x.3).sum();
    if w_sum > 1e-6 {
        for item in &mut selected {
            item.3 /= w_sum;
        }
    }

    // Compute shared binding-pocket GridBox from Frame-0/medoid ligand heavy atoms (in Ca-aligned frame)
    let shared_grid_box = if !session.topology.ligand_indices.is_empty() {
        let first_fi = selected[0].1;
        if let Ok(prep) = session.read_prepared_frame(first_fi, MdAlignMode::Ca) {
            let mut lmin = [f32::INFINITY; 3];
            let mut lmax = [f32::NEG_INFINITY; 3];
            let mut count = 0usize;
            for &idx in &session.topology.ligand_indices {
                let a = &session.topology.solute_atoms[idx];
                if matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D") {
                    continue;
                }
                let o = idx * 3;
                for ax in 0..3 {
                    let v = prep.coords_angstrom[o + ax];
                    lmin[ax] = lmin[ax].min(v);
                    lmax[ax] = lmax[ax].max(v);
                }
                count += 1;
            }
            if count > 0 {
                let pad = 6.0_f32;
                Some(GridBox {
                    center: [
                        (lmin[0] + lmax[0]) * 0.5,
                        (lmin[1] + lmax[1]) * 0.5,
                        (lmin[2] + lmax[2]) * 0.5,
                    ],
                    size: [
                        (lmax[0] - lmin[0] + pad * 2.0).clamp(16.0, 36.0),
                        (lmax[1] - lmin[1] + pad * 2.0).clamp(16.0, 36.0),
                        (lmax[2] - lmin[2] + pad * 2.0).clamp(16.0, 36.0),
                    ],
                    padding_angstrom: pad,
                })
            } else {
                None
            }
        } else {
            None
        }
    } else {
        None
    };

    let mut conformations = Vec::with_capacity(selected.len());
    for (cluster_id, frame_index, time_ps, pop_frac) in selected {
        let mut pdb_text = session
            .snapshot_pdb(frame_index, MdAlignMode::Ca)
            .map_err(|e| CoreError::InvalidMdInput(e.to_string()))?;
        if !req.include_ligand_in_snapshot {
            // Strip ligand HETATM lines if caller wants apo ensemble conformations for docking
            let lig_res = session.topology.ligand_res.as_deref();
            if let Some(lres) = lig_res {
                pdb_text = pdb_text
                    .lines()
                    .filter(|line| {
                        !(line.starts_with("HETATM")
                            && line.len() >= 20
                            && line[17..20].trim().eq_ignore_ascii_case(lres))
                    })
                    .collect::<Vec<_>>()
                    .join("\n")
                    + "\n";
            }
        }
        let pct = (pop_frac * 100.0).round() as u32;
        let desired_id = format!("MD_C{}_F{}_{}PCT", cluster_id, frame_index, pct);
        let uploaded = core.register_receptor(UploadReceptorRequest {
            filename: format!("{desired_id}.pdb"),
            content: pdb_text,
            format: Some(ReceptorFormat::Pdb),
            id: Some(desired_id),
        })?;
        conformations.push(MdEnsembleConformation {
            complex_id: uploaded.summary.id,
            cluster_id,
            frame_index,
            time_ps,
            population_fraction: pop_frac,
        });
    }

    Ok(MdEnsembleExportReport {
        session_id: req.session_id.clone(),
        conformations,
        shared_grid_box,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

fn kind_from_interaction(kind: InteractionKind, lig_elem: &str) -> &'static str {
    match kind {
        InteractionKind::HydrogenBond => {
            if lig_elem == "N" {
                "hbd"
            } else {
                "hba"
            }
        }
        InteractionKind::Hydrophobic => "hydrophobic",
        InteractionKind::PiStacking => "aromatic",
        InteractionKind::SaltBridge => {
            if lig_elem == "O" {
                "anionic"
            } else {
                "cationic"
            }
        }
        InteractionKind::HalogenBond => "halogen",
        InteractionKind::MetalCoordination => "metal",
    }
}

fn tolerance_for_kind(kind: &str) -> f32 {
    match kind {
        "hydrophobic" => 1.6,
        "aromatic" => 1.5,
        "metal" => 1.1,
        _ => 1.25,
    }
}

/// Deduplicates closely spaced same-kind features by merging into weighted centroids.
fn deduplicate_features(mut raw: Vec<PharmacophoreFeature>) -> Vec<PharmacophoreFeature> {
    raw.sort_by(|a, b| b.weight.total_cmp(&a.weight));
    let mut kept: Vec<PharmacophoreFeature> = Vec::new();
    for feat in raw {
        let merged = kept.iter_mut().find(|k| {
            k.kind == feat.kind && {
                let d2 = (k.coords[0] - feat.coords[0]).powi(2)
                    + (k.coords[1] - feat.coords[1]).powi(2)
                    + (k.coords[2] - feat.coords[2]).powi(2);
                d2 <= 2.2 * 2.2
            }
        });
        if let Some(k) = merged {
            if feat.weight > k.weight {
                k.weight = feat.weight;
            }
        } else {
            kept.push(feat);
        }
        if kept.len() >= 14 {
            break;
        }
    }
    for (idx, f) in kept.iter_mut().enumerate() {
        f.id = format!("PH{}", idx + 1);
    }
    kept
}

/// Extracts a 3D pharmacophore model from either a static protein-ligand complex OR an active MD trajectory's
/// persistent high-occupancy SID contacts (`>= min_occupancy_pct`).
pub fn extract_pharmacophore(
    core: &StudioCore,
    req: &PharmacophoreExtractRequest,
) -> Result<PharmacophoreModel, CoreError> {
    let t0 = Instant::now();

    // Mode 1: Dynamic MD Pharmacophore from high-occupancy SID residues
    if let Some(sid) = req.md_session_id.as_deref().filter(|s| !s.trim().is_empty()) {
        let session = core.get_md_session(sid)?;
        let min_occ = req.min_occupancy_pct.unwrap_or(45.0).clamp(10.0, 99.0);
        let prep0 = session
            .read_prepared_frame(0, MdAlignMode::Ca)
            .map_err(|e| CoreError::InvalidMdInput(e.to_string()))?;
        let lig_indices = &session.topology.ligand_indices;
        if lig_indices.is_empty() {
            return Err(CoreError::NoLigandAtoms(sid.to_string()));
        }

        let mut features = Vec::new();
        if let Some(rep) = session.last_report() {
            if let Some(tl) = &rep.interaction_timeline {
                for res in &tl.residues {
                    if res.any_contact_pct < min_occ {
                        continue;
                    }
                    // Find closest heavy ligand atom to this contacting receptor residue in Frame 0
                    let mut best_lig_xyz: Option<([f32; 3], String, String)> = None;
                    let mut best_d2 = f32::INFINITY;
                    for &pidx in &session.topology.protein_indices {
                        let pa = &session.topology.solute_atoms[pidx];
                        if pa.chain != res.chain || pa.res_seq != res.res_seq {
                            continue;
                        }
                        let po = pidx * 3;
                        for &lidx in lig_indices {
                            let la = &session.topology.solute_atoms[lidx];
                            if matches!(la.elem.trim().to_ascii_uppercase().as_str(), "H" | "D") {
                                continue;
                            }
                            let lo = lidx * 3;
                            let dx = prep0.coords_angstrom[po] - prep0.coords_angstrom[lo];
                            let dy = prep0.coords_angstrom[po + 1] - prep0.coords_angstrom[lo + 1];
                            let dz = prep0.coords_angstrom[po + 2] - prep0.coords_angstrom[lo + 2];
                            let d2 = dx * dx + dy * dy + dz * dz;
                            if d2 < best_d2 {
                                best_d2 = d2;
                                best_lig_xyz = Some((
                                    [
                                        prep0.coords_angstrom[lo],
                                        prep0.coords_angstrom[lo + 1],
                                        prep0.coords_angstrom[lo + 2],
                                    ],
                                    la.elem.trim().to_ascii_uppercase(),
                                    la.name.clone(),
                                ));
                            }
                        }
                    }
                    if let Some((coords, elem, aname)) = best_lig_xyz {
                        let kind = match res.dominant_kind {
                            MdInteractionKind::Hbond | MdInteractionKind::WaterBridge => {
                                if elem == "N" { "hbd" } else { "hba" }
                            }
                            MdInteractionKind::PiStacking => "aromatic",
                            MdInteractionKind::SaltBridge => {
                                if elem == "O" { "anionic" } else { "cationic" }
                            }
                            MdInteractionKind::HalogenBond => "halogen",
                            MdInteractionKind::Metal => "metal",
                            MdInteractionKind::Hydrophobic => "hydrophobic",
                        };
                        features.push(PharmacophoreFeature {
                            id: String::new(),
                            kind: kind.to_string(),
                            label: format!("{} ({:.0}% {})", aname, res.any_contact_pct, res.residue_key),
                            coords,
                            tolerance_angstrom: tolerance_for_kind(kind),
                            weight: (res.any_contact_pct / 100.0).clamp(0.1, 1.0),
                            source_residue: Some(res.residue_key.clone()),
                        });
                    }
                }
            }
        }

        let deduped = deduplicate_features(features);
        return Ok(PharmacophoreModel {
            source_label: format!("MD Dynamic Pharmacophore ({sid} · ≥{min_occ:.0}%)"),
            is_dynamic_md: true,
            features: deduped,
            compute_ms: t0.elapsed().as_millis() as u32,
        });
    }

    // Mode 2: Complex Interaction-Weighted 3D Pharmacophore
    let cid = req.complex_id.as_deref().ok_or_else(|| {
        CoreError::InvalidMeasurement("complex_id or md_session_id is required".to_string())
    })?;
    let bundle = core.load_receptor_bundle(cid)?;
    let complex = bundle.complex;
    let metals = formats::aux_metals_to_parsed_atoms(&bundle.aux);
    let active_lig = resolve_active_ligand_with_mode(
        core,
        &complex,
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
    )?;
    if active_lig.is_empty() {
        return Err(CoreError::NoLigandAtoms(complex.summary.id));
    }

    let mut eval_complex = complex.clone();
    eval_complex.ligand_atoms = active_lig.clone();
    let contacts = analyze_interactions_on_parsed(&eval_complex, &metals, None);

    let lig_by_name: BTreeMap<String, &ParsedAtom> = active_lig
        .iter()
        .map(|a| (a.id.atom_name.clone(), a))
        .collect();

    let mut features = Vec::new();
    for row in &contacts {
        if let Some(la) = lig_by_name.get(&row.ligand_atom) {
            let elem = la.elem.trim().to_ascii_uppercase();
            let kind = kind_from_interaction(row.kind, &elem);
            let coords = [
                (f64::from(la.x) + complex.centroid[0]) as f32,
                (f64::from(la.y) + complex.centroid[1]) as f32,
                (f64::from(la.z) + complex.centroid[2]) as f32,
            ];
            let res_lbl = format!("{}:{}{}", row.chain, row.res_name, row.res_seq);
            features.push(PharmacophoreFeature {
                id: String::new(),
                kind: kind.to_string(),
                label: format!("{} ↔ {}", la.id.atom_name, res_lbl),
                coords,
                tolerance_angstrom: tolerance_for_kind(kind),
                weight: match row.kind {
                    InteractionKind::HydrogenBond | InteractionKind::MetalCoordination | InteractionKind::SaltBridge => 1.0,
                    InteractionKind::PiStacking | InteractionKind::HalogenBond => 0.85,
                    InteractionKind::Hydrophobic => 0.65,
                },
                source_residue: Some(res_lbl),
            });
        }
    }

    // Fallback: if no contacts (e.g. apo/unaligned ligand), extract intrinsic ligand features
    if features.is_empty() {
        for (kind, coords, lbl) in extract_ligand_intrinsic_features(&active_lig, complex.centroid) {
            features.push(PharmacophoreFeature {
                id: String::new(),
                kind: kind.to_string(),
                label: lbl,
                coords,
                tolerance_angstrom: tolerance_for_kind(kind),
                weight: 0.7,
                source_residue: None,
            });
        }
    }

    let deduped = deduplicate_features(features);
    Ok(PharmacophoreModel {
        source_label: format!("{} 3D Pharmacophore", complex.summary.id),
        is_dynamic_md: false,
        features: deduped,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

/// Extracts intrinsic 3D pharmacophore feature points directly from a candidate ligand's heavy atoms.
fn extract_ligand_intrinsic_features(
    atoms: &[ParsedAtom],
    offset: [f64; 3],
) -> Vec<(&'static str, [f32; 3], String)> {
    let mut out = Vec::new();
    let heavy: Vec<&ParsedAtom> = atoms
        .iter()
        .filter(|a| !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D"))
        .collect();
    let n = heavy.len();
    let mut deg = vec![0usize; n];
    for i in 0..n {
        for j in (i + 1)..n {
            let d2 = (heavy[i].x - heavy[j].x).powi(2)
                + (heavy[i].y - heavy[j].y).powi(2)
                + (heavy[i].z - heavy[j].z).powi(2);
            if d2 <= 1.92 * 1.92 {
                deg[i] += 1;
                deg[j] += 1;
            }
        }
    }
    for (i, a) in heavy.iter().enumerate() {
        let e = a.elem.trim().to_ascii_uppercase();
        let xyz = [
            (f64::from(a.x) + offset[0]) as f32,
            (f64::from(a.y) + offset[1]) as f32,
            (f64::from(a.z) + offset[2]) as f32,
        ];
        match e.as_str() {
            "N" => {
                out.push(("hba", xyz, a.id.atom_name.clone()));
                if deg[i] <= 2 {
                    out.push(("hbd", xyz, a.id.atom_name.clone()));
                    out.push(("cationic", xyz, a.id.atom_name.clone()));
                }
                out.push(("metal", xyz, a.id.atom_name.clone()));
            }
            "O" => {
                out.push(("hba", xyz, a.id.atom_name.clone()));
                out.push(("metal", xyz, a.id.atom_name.clone()));
                if deg[i] == 1 {
                    out.push(("hbd", xyz, a.id.atom_name.clone()));
                    out.push(("anionic", xyz, a.id.atom_name.clone()));
                }
            }
            "F" | "CL" | "BR" | "I" => {
                out.push(("halogen", xyz, a.id.atom_name.clone()));
                out.push(("hydrophobic", xyz, a.id.atom_name.clone()));
            }
            "C" | "S" => {
                out.push(("hydrophobic", xyz, a.id.atom_name.clone()));
                if deg[i] == 2 {
                    out.push(("aromatic", xyz, a.id.atom_name.clone()));
                }
            }
            _ => {}
        }
    }
    out
}

fn feature_dist(a: [f32; 3], b: [f32; 3]) -> f32 {
    ((a[0] - b[0]).powi(2) + (a[1] - b[1]).powi(2) + (a[2] - b[2]).powi(2)).sqrt()
}

/// Screens all ligands in the session screening library against a 3D pharmacophore query
/// using fast 3D pairwise distance-compatibility clique scoring (rotation/translation invariant!).
pub fn screen_pharmacophore_library(
    core: &StudioCore,
    req: &PharmacophoreScreenRequest,
) -> Result<PharmacophoreScreenReport, CoreError> {
    let t0 = Instant::now();
    if req.features.is_empty() {
        return Err(CoreError::InvalidMeasurement(
            "pharmacophore query must contain at least 1 feature".to_string(),
        ));
    }

    let stored_ligands: Vec<(String, String, Vec<ParsedAtom>)> = {
        let reg = core.registry().read().map_err(|_| {
            CoreError::EmptyLigandLibrary("session registry lock poisoned".to_string())
        })?;
        reg.list_ligands()
            .into_iter()
            .filter_map(|item| {
                reg.get_ligand(&item.ligand_id)
                    .map(|sl| (item.ligand_id, item.name, sl.parsed.atoms.clone()))
            })
            .collect()
    };

    if stored_ligands.is_empty() {
        return Err(CoreError::EmptyLigandLibrary(
            "upload .sdf or .mol2 ligands to the screening library before pharmacophore screening"
                .to_string(),
        ));
    }

    let q_feats = &req.features;
    let m = q_feats.len();
    let total_w: f32 = q_feats.iter().map(|f| f.weight.max(0.1)).sum();
    let min_matched = req.min_matched_features.clamp(1, m);

    // Precompute query pairwise distances
    let mut q_dist = vec![vec![0.0_f32; m]; m];
    for i in 0..m {
        for j in (i + 1)..m {
            let d = feature_dist(q_feats[i].coords, q_feats[j].coords);
            q_dist[i][j] = d;
            q_dist[j][i] = d;
        }
    }

    let mut hits = Vec::with_capacity(stored_ligands.len());

    for (lig_id, lig_name, atoms) in &stored_ligands {
        let cand_feats = extract_ligand_intrinsic_features(atoms, [0.0, 0.0, 0.0]);
        // Map each query feature i -> candidate indices with compatible kind
        let mut by_q: Vec<Vec<usize>> = vec![Vec::new(); m];
        for i in 0..m {
            let qk = q_feats[i].kind.to_ascii_lowercase();
            for (ci, &(ck, _, _)) in cand_feats.iter().enumerate() {
                if ck == qk {
                    by_q[i].push(ci);
                }
            }
        }

        // Greedy maximal distance-compatible feature assignment seeded from each anchor match
        let mut best_weight = 0.0_f32;
        let mut best_matched = 0usize;
        let mut best_err_sq = 0.0_f32;
        let mut best_kinds: BTreeSet<String> = BTreeSet::new();

        for anchor_q in 0..m {
            for &anchor_c in by_q[anchor_q].iter().take(24) {
                let mut assigned: Vec<(usize, usize)> = vec![(anchor_q, anchor_c)];
                let mut w_acc = q_feats[anchor_q].weight.max(0.1);
                let mut err_acc = 0.0_f32;

                for qi in 0..m {
                    if qi == anchor_q || by_q[qi].is_empty() {
                        continue;
                    }
                    let mut best_ci: Option<(usize, f32)> = None;
                    for &ci in &by_q[qi] {
                        let mut ok = true;
                        let mut err_sum = 0.0_f32;
                        for &(aq, ac) in &assigned {
                            let target_d = q_dist[qi][aq];
                            let tol = (q_feats[qi].tolerance_angstrom
                                + q_feats[aq].tolerance_angstrom)
                                * 0.85;
                            let cand_d = feature_dist(cand_feats[ci].1, cand_feats[ac].1);
                            let diff = (cand_d - target_d).abs();
                            if diff > tol {
                                ok = false;
                                break;
                            }
                            err_sum += diff * diff;
                        }
                        if ok {
                            let mean_err = err_sum / (assigned.len() as f32);
                            if best_ci.map(|(_, be)| mean_err < be).unwrap_or(true) {
                                best_ci = Some((ci, mean_err));
                            }
                        }
                    }
                    if let Some((ci, err)) = best_ci {
                        assigned.push((qi, ci));
                        w_acc += q_feats[qi].weight.max(0.1);
                        err_acc += err;
                    }
                }

                if w_acc > best_weight + 1e-4
                    || ((w_acc - best_weight).abs() <= 1e-4 && assigned.len() > best_matched)
                {
                    best_weight = w_acc;
                    best_matched = assigned.len();
                    best_err_sq = err_acc;
                    best_kinds = assigned
                        .iter()
                        .map(|&(qi, _)| q_feats[qi].kind.clone())
                        .collect();
                }
            }
        }

        if best_matched >= min_matched {
            let rmsd = if best_matched > 1 {
                (best_err_sq / ((best_matched - 1) as f32)).sqrt()
            } else {
                0.0
            };
            let coverage = (best_weight / total_w.max(1e-6)).clamp(0.0, 1.0);
            let geom_bonus = (1.0 - (rmsd / 2.8)).clamp(0.4, 1.0);
            let fitness = (coverage * 0.82 + coverage * geom_bonus * 0.18).clamp(0.0, 1.0);
            hits.push(PharmacophoreHitRow {
                rank: 0,
                ligand_id: lig_id.clone(),
                ligand_name: lig_name.clone(),
                fitness_score: fitness,
                matched_features: best_matched,
                total_features: m,
                rmsd_angstrom: rmsd,
                matched_kinds: best_kinds.into_iter().collect(),
            });
        }
    }

    hits.sort_by(|a, b| {
        b.fitness_score
            .total_cmp(&a.fitness_score)
            .then_with(|| b.matched_features.cmp(&a.matched_features))
            .then_with(|| a.rmsd_angstrom.total_cmp(&b.rmsd_angstrom))
    });
    for (idx, h) in hits.iter_mut().enumerate() {
        h.rank = idx + 1;
    }

    Ok(PharmacophoreScreenReport {
        query_feature_count: m,
        screened_ligands: stored_ligands.len(),
        hits,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fixtures_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
    }

    #[test]
    fn extract_pharmacophore_and_screen_self_analog_achieves_high_fitness() {
        let core = StudioCore::new(fixtures_dir());
        let model = extract_pharmacophore(
            &core,
            &PharmacophoreExtractRequest {
                complex_id: Some("2HYY".to_string()),
                ..Default::default()
            },
        )
        .expect("extract 2HYY pharmacophore");
        assert!(
            model.features.len() >= 4,
            "2HYY Imatinib pharmacophore should have >=4 contact features, got {}",
            model.features.len()
        );

        // Register an analog of Imatinib via MedChem and screen it against the pharmacophore!
        let mc = core
            .analyze_medchem(&kite_proto::MedChemAnalyzeRequest {
                complex_id: "2HYY".to_string(),
                ..Default::default()
            })
            .expect("medchem");
        let _ = core
            .mutate_ligand_rgroup(&kite_proto::RGroupMutateRequest {
                complex_id: "2HYY".to_string(),
                anchor_atom_index: mc.growth_vectors[0].atom_index,
                substituent_id: "F".to_string(),
                register_in_library: true,
                ..Default::default()
            })
            .expect("register fluorinated analog");

        let screen = screen_pharmacophore_library(
            &core,
            &PharmacophoreScreenRequest {
                features: model.features.clone(),
                min_matched_features: 3,
            },
        )
        .expect("screen library");
        assert_eq!(screen.hits.len(), 1);
        assert!(
            screen.hits[0].fitness_score >= 0.70,
            "Imatinib-F analog should score >= 0.70 fitness against Imatinib pharmacophore, got {:.2}",
            screen.hits[0].fitness_score
        );
    }
}
