// SPDX-License-Identifier: Apache-2.0
//! Structural-Water Sensitivity Analysis (`v0.8.0`).
//!
//! Runs paired docking/contact comparisons with crystallographic bridging waters retained vs
//! stripped, quantifying pose shift (RMSD), affinity shift, and gained/lost contacts.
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

/// Runs paired structural-water sensitivity docking (retained bridging waters vs stripped waters)
/// using the exact same GridBox, engine, exhaustiveness, and seed.
pub fn run_water_sensitivity_analysis(
    core: &StudioCore,
    base_spec: &DockingJobSpec,
    explicit_water_ids: &[String],
) -> Result<WaterSensitivityReport, CoreError> {
    let mut spec_stripped = base_spec.clone();
    spec_stripped.prep.water_retention = WaterRetention::StripBulk;

    let mut spec_retained = base_spec.clone();
    spec_retained.prep.water_retention = if explicit_water_ids.is_empty() {
        WaterRetention::RetainBridging
    } else {
        WaterRetention::RetainAll
    };

    let prep_info = core.inspect_receptor_prep_with_config(&base_spec.complex_id, &spec_retained.prep)?;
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
            let bundle = core.load_receptor_bundle(&base_spec.complex_id)?;
            let (sym_rmsd, _raw) = compute_crystal_redocking_rmsd(
                &p_s.coords_centered,
                &p_r.coords_centered,
                &bundle.complex.ligand_atoms,
                &[],
            );
            Some(sym_rmsd)
        }
        _ => None,
    };

    let unique_explicit: Vec<String> = explicit_water_ids
        .iter()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .collect::<BTreeSet<_>>()
        .into_iter()
        .collect();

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
