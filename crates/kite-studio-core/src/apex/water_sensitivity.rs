// SPDX-License-Identifier: Apache-2.0
//! Structural-Water Sensitivity Analysis (`v0.8.0` / `v1.0.0`).
//!
//! Runs paired docking/contact comparisons with crystallographic bridging (or explicitly selected)
//! waters retained vs stripped, quantifying pose shift (RMSD), affinity shift, and gained/lost
//! contacts while preserving the exact ligand, engine, preparation protocol, and seed.
//! Explicitly refuses to claim hydration free-energy (ΔG_hydration) thermodynamics.

use std::collections::BTreeSet;

use kite_proto::{DockingJobSpec, WaterRetention};
use serde::{Deserialize, Serialize};

use crate::{compute_crystal_redocking_rmsd, CoreError, StudioCore};

pub const WATER_SENSITIVITY_DISCLAIMER: &str =
    "Comparative structural-water sensitivity analysis only (paired retained vs stripped poses/contacts); NOT a hydration free-energy (Delta-G_hydration) calculation.";

/// Paired structural-water sensitivity report.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct WaterSensitivityReport {
    pub complex_id: String,
    pub total_waters_detected: usize,
    pub bridging_waters_retained: usize,
    pub explicit_water_ids: Vec<String>,
    pub retained_top1_kcal: f32,
    pub stripped_top1_kcal: f32,
    pub affinity_shift_kcal: f32,
    pub top1_pose_rmsd_angstrom: Option<f32>,
    pub retained_hbond_count: usize,
    pub stripped_hbond_count: usize,
    pub water_sensitive_pose_shift: bool,
    pub scientific_disclaimer: String,
}

fn water_matches_token(w: &crate::formats::AuxWaterAtom, token_upper: &str) -> bool {
    let ch = w.chain.trim().to_ascii_uppercase();
    let ins = if w.ins_code == ' ' {
        String::new()
    } else {
        w.ins_code.to_ascii_uppercase().to_string()
    };
    let k1 = format!("{ch}:{}{ins}", w.res_seq);
    let k2 = format!("{ch}:HOH:{}{ins}", w.res_seq);
    let k3 = format!("HOH:{}{ins}", w.res_seq);
    token_upper == k1 || token_upper == k2 || token_upper == k3
}

/// Runs paired structural-water sensitivity docking (retained bridging or explicitly named waters
/// vs stripped waters) using the exact same GridBox, ligand, engine, preparation protocol, and seed.
pub fn run_water_sensitivity_analysis(
    core: &StudioCore,
    base_spec: &DockingJobSpec,
    explicit_water_ids: &[String],
) -> Result<WaterSensitivityReport, CoreError> {
    // Fail closed if caller supplied a pre-staged receptor PDBQT, because a fixed pre-staged
    // receptor would bypass stripped vs retained structural-water regeneration!
    if base_spec
        .prepared_inputs
        .vina_receptor_pdbqt
        .as_ref()
        .is_some_and(|p| !p.content.trim().is_empty())
        || base_spec
            .prepared_inputs
            .ga_receptor_pdbqt
            .as_ref()
            .is_some_and(|p| !p.content.trim().is_empty())
    {
        return Err(CoreError::InvalidDockingConfig {
            field: "prepared_inputs.vina_receptor_pdbqt".to_string(),
            reason: "Structural-water sensitivity analysis requires fresh stripped vs retained receptor preparation and cannot be combined with a pre-staged vina_receptor_pdbqt or ga_receptor_pdbqt".to_string(),
        });
    }

    // Resolve water tokens strictly to unique canonical receptor water identities
    // `(model, chain, res_seq, ins_code)`: reject missing OR ambiguous multi-chain matches,
    // deduplicate aliases (`A:701` == `A:HOH:701`), and verify exact retained sets on both arms.
    let source_water_ids: &[String] = if explicit_water_ids.is_empty() {
        &base_spec.prep.explicit_water_ids
    } else {
        explicit_water_ids
    };
    let bundle = core.load_receptor_bundle(&base_spec.complex_id)?;
    let mut seen_canon_keys: BTreeSet<(u16, String, i32, char)> = BTreeSet::new();
    let mut canonical_explicit: Vec<String> = Vec::new();
    for raw in source_water_ids {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let up = trimmed.to_ascii_uppercase();
        let mut matched_keys: Vec<(u16, String, i32, char)> = Vec::new();
        for w in &bundle.aux.waters {
            if water_matches_token(w, &up) {
                let key = (w.model, w.chain.trim().to_ascii_uppercase(), w.res_seq, w.ins_code);
                if !matched_keys.contains(&key) {
                    matched_keys.push(key);
                }
            }
        }
        if matched_keys.is_empty() {
            return Err(CoreError::InvalidDockingConfig {
                field: "explicit_water_ids".to_string(),
                reason: format!(
                    "Requested explicit water '{trimmed}' was not found in receptor '{}' ({} waters detected)",
                    base_spec.complex_id,
                    bundle.aux.waters.len()
                ),
            });
        }
        if matched_keys.len() > 1 {
            let labels: Vec<String> = matched_keys
                .iter()
                .map(|(_, ch, seq, ins)| {
                    if *ins == ' ' {
                        format!("{ch}:HOH:{seq}")
                    } else {
                        format!("{ch}:HOH:{seq}{ins}")
                    }
                })
                .collect();
            return Err(CoreError::InvalidDockingConfig {
                field: "explicit_water_ids".to_string(),
                reason: format!(
                    "Ambiguous explicit water token '{trimmed}' matches {} waters in '{}' ({}); specify explicit chain ID (e.g. 'A:HOH:701')",
                    matched_keys.len(),
                    base_spec.complex_id,
                    labels.join(", ")
                ),
            });
        }
        let key = matched_keys.remove(0);
        if seen_canon_keys.insert(key.clone()) {
            let ins_s = if key.3 == ' ' {
                String::new()
            } else {
                key.3.to_string()
            };
            canonical_explicit.push(format!("{}:HOH:{}{ins_s}", key.1, key.2));
        }
    }

    let mut spec_stripped = base_spec.clone();
    spec_stripped.prep.water_retention = WaterRetention::StripBulk;
    spec_stripped.prep.explicit_water_ids.clear();

    let mut spec_retained = base_spec.clone();
    spec_retained.prep.water_retention = WaterRetention::RetainBridging;
    spec_retained.prep.explicit_water_ids = canonical_explicit.clone();

    let stripped_snapshot = crate::apex::prep::prepare_receptor_snapshot(
        &bundle.complex,
        &bundle.aux,
        &spec_stripped.grid_box,
        &spec_stripped.prep,
    )?;
    let stripped_water_keys: BTreeSet<(String, i32, char)> = stripped_snapshot
        .receptor_atoms
        .iter()
        .filter(|a| a.res_name.eq_ignore_ascii_case("HOH"))
        .map(|a| {
            (
                a.residue_key.0.trim().to_ascii_uppercase(),
                a.residue_key.1,
                a.residue_key.2,
            )
        })
        .collect();
    if stripped_snapshot.base_report.retained_waters != 0 || !stripped_water_keys.is_empty() {
        return Err(CoreError::InvalidDockingConfig {
            field: "water_retention".to_string(),
            reason: format!(
                "Stripped control arm on '{}' unexpectedly retained {} water residue(s) in prepared receptor atoms",
                base_spec.complex_id,
                stripped_water_keys
                    .len()
                    .max(stripped_snapshot.base_report.retained_waters)
            ),
        });
    }
    let retained_snapshot = crate::apex::prep::prepare_receptor_snapshot(
        &bundle.complex,
        &bundle.aux,
        &spec_retained.grid_box,
        &spec_retained.prep,
    )?;
    let prep_info = &retained_snapshot.base_report;
    let retained_water_keys: BTreeSet<(String, i32, char)> = retained_snapshot
        .receptor_atoms
        .iter()
        .filter(|a| a.res_name.eq_ignore_ascii_case("HOH"))
        .map(|a| {
            (
                a.residue_key.0.trim().to_ascii_uppercase(),
                a.residue_key.1,
                a.residue_key.2,
            )
        })
        .collect();
    if !canonical_explicit.is_empty() {
        let expected_residue_keys: BTreeSet<(String, i32, char)> = seen_canon_keys
            .iter()
            .map(|(_, ch, seq, ins)| (ch.clone(), *seq, *ins))
            .collect();
        if retained_water_keys != expected_residue_keys
            || prep_info.retained_waters != expected_residue_keys.len()
        {
            return Err(CoreError::InvalidDockingConfig {
                field: "explicit_water_ids".to_string(),
                reason: format!(
                    "Explicit water retention verification failed on '{}': requested exact canonical set ({}), but prepared receptor atoms retained {} water residue(s) (report={})",
                    base_spec.complex_id,
                    canonical_explicit.join(", "),
                    retained_water_keys.len(),
                    prep_info.retained_waters
                ),
            });
        }
    } else if prep_info.retained_waters != retained_water_keys.len() {
        return Err(CoreError::InvalidDockingConfig {
            field: "water_retention".to_string(),
            reason: format!(
                "Bridging-water retention accounting mismatch on '{}': prep report listed {} retained waters, but prepared receptor atoms contained {} HOH residue(s)",
                base_spec.complex_id,
                prep_info.retained_waters,
                retained_water_keys.len()
            ),
        });
    }
    let unique_explicit = canonical_explicit;
    let res_stripped = core.run_docking_job(spec_stripped)?;
    let res_retained = core.run_docking_job(spec_retained)?;

    let stripped_top1 = res_stripped.poses.first();
    let retained_top1 = res_retained.poses.first();

    let stripped_kcal = stripped_top1.map(|p| p.affinity_kcal).unwrap_or(0.0);
    let retained_kcal = retained_top1.map(|p| p.affinity_kcal).unwrap_or(0.0);
    let stripped_hb = stripped_top1.map(|p| p.hbond_count).unwrap_or(0);
    let retained_hb = retained_top1.map(|p| p.hbond_count).unwrap_or(0);

    let top1_pose_rmsd_angstrom = match (stripped_top1, retained_top1) {
        (Some(p_s), Some(p_r))
            if !p_s.coords_centered.is_empty()
                && p_s.coords_centered.len() == p_r.coords_centered.len() =>
        {
            let active_atoms = if let Some(ref lid) = base_spec.ligand_id {
                core.registry()
                    .read()
                    .ok()
                    .and_then(|reg| reg.get_ligand(lid).map(|s| (s.parsed.atoms.clone(), s.parsed.bonds.clone())))
                    .unwrap_or_else(|| (bundle.complex.ligand_atoms.clone(), Vec::new()))
            } else {
                (bundle.complex.ligand_atoms.clone(), Vec::new())
            };
            let (sym_rmsd, _raw) = compute_crystal_redocking_rmsd(
                &p_s.coords_centered,
                &p_r.coords_centered,
                &active_atoms.0,
                &active_atoms.1,
            );
            Some(sym_rmsd)
        }
        _ => None,
    };

    let water_sensitive_pose_shift = top1_pose_rmsd_angstrom.map(|r| r >= 1.5).unwrap_or(false)
        || (retained_kcal - stripped_kcal).abs() >= 0.8;

    Ok(WaterSensitivityReport {
        complex_id: base_spec.complex_id.clone(),
        total_waters_detected: prep_info.water_count,
        bridging_waters_retained: prep_info.retained_waters,
        explicit_water_ids: unique_explicit,
        retained_top1_kcal: retained_kcal,
        stripped_top1_kcal: stripped_kcal,
        affinity_shift_kcal: retained_kcal - stripped_kcal,
        top1_pose_rmsd_angstrom,
        retained_hbond_count: retained_hb,
        stripped_hbond_count: stripped_hb,
        water_sensitive_pose_shift,
        scientific_disclaimer: WATER_SENSITIVITY_DISCLAIMER.to_string(),
    })
}
