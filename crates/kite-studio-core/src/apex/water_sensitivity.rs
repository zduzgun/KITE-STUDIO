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
    // Deduplicate water IDs while preserving caller order; inherit `base_spec.prep.explicit_water_ids`
    // when the direct argument slice is empty so configured explicit waters are never silently cleared.
    let source_water_ids: &[String] = if explicit_water_ids.is_empty() {
        &base_spec.prep.explicit_water_ids
    } else {
        explicit_water_ids
    };
    let mut seen_upper = BTreeSet::new();
    let mut unique_explicit: Vec<String> = Vec::new();
    for raw in source_water_ids {
        let trimmed = raw.trim();
        if trimmed.is_empty() {
            continue;
        }
        let up = trimmed.to_ascii_uppercase();
        if seen_upper.insert(up) {
            unique_explicit.push(trimmed.to_string());
        }
    }

    let bundle = core.load_receptor_bundle(&base_spec.complex_id)?;
    // Fail closed if caller explicitly requested any water ID absent from this receptor
    for wid in &unique_explicit {
        let up = wid.to_ascii_uppercase();
        if !bundle.aux.waters.iter().any(|w| water_matches_token(w, &up)) {
            return Err(CoreError::InvalidDockingConfig {
                field: "explicit_water_ids".to_string(),
                reason: format!(
                    "Requested explicit water '{wid}' was not found in receptor '{}' ({} waters detected)",
                    base_spec.complex_id,
                    bundle.aux.waters.len()
                ),
            });
        }
    }

    let mut spec_stripped = base_spec.clone();
    spec_stripped.prep.water_retention = WaterRetention::StripBulk;
    spec_stripped.prep.explicit_water_ids.clear();

    let mut spec_retained = base_spec.clone();
    spec_retained.prep.water_retention = WaterRetention::RetainBridging;
    spec_retained.prep.explicit_water_ids = unique_explicit.clone();

    let prep_info = core.inspect_receptor_prep_with_config(&base_spec.complex_id, &spec_retained.prep)?;
    if !unique_explicit.is_empty() && prep_info.retained_waters < unique_explicit.len() {
        return Err(CoreError::InvalidDockingConfig {
            field: "explicit_water_ids".to_string(),
            reason: format!(
                "Explicit water retention verification failed on '{}': requested {} water(s), but receptor preparation retained only {}",
                base_spec.complex_id,
                unique_explicit.len(),
                prep_info.retained_waters
            ),
        });
    }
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
