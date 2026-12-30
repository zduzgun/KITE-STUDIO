// SPDX-License-Identifier: Apache-2.0
//! Canonical `kite-recipe-v1` Deterministic Replay Engine (`v0.8.0`).
//!
//! Executes a [`KiteRecipeV1`] step-by-step against [`StudioCore`] and produces a timestamp-free
//! [`RecipeExecutionReport`] whose canonical JSON bytes are byte-identical across repeated replays.

use std::collections::BTreeMap;

use kite_proto::{
    DockingJobSpec, GenerateConformerRequest, InteractionKind, KiteRecipeV1, KiteScriptRequest,
    RecipeExecutionReport, RecipeStep, RecipeStepOutcome, KITE_RECIPE_SCHEMA_VERSION,
};

use crate::apex::water_sensitivity::run_water_sensitivity_analysis;
use crate::conformer3d::generate_3d_conformer;
use crate::sha256::sha256_hex;
use crate::{CoreError, StudioCore};

/// Executes a canonical `KiteRecipeV1` workflow deterministically against `StudioCore`.
pub fn execute_kite_recipe_v1(
    core: &StudioCore,
    recipe: &KiteRecipeV1,
    vina_bin_override: Option<&str>,
) -> Result<RecipeExecutionReport, CoreError> {
    if recipe.schema_version != KITE_RECIPE_SCHEMA_VERSION {
        return Err(CoreError::InvalidDockingConfig {
            field: "schema_version".to_string(),
            reason: format!(
                "Unsupported recipe schema '{}'; expected '{KITE_RECIPE_SCHEMA_VERSION}'",
                recipe.schema_version
            ),
        });
    }

    let canon_recipe = recipe
        .canonical_json_string()
        .map_err(|e| CoreError::InvalidDockingConfig {
            field: "recipe".to_string(),
            reason: format!("Failed to canonicalize recipe: {e}"),
        })?;
    let recipe_sha256 = sha256_hex(canon_recipe.as_bytes());

    let mut box_cache: BTreeMap<String, kite_proto::GridBox> = BTreeMap::new();
    let mut prep_cache: BTreeMap<String, kite_proto::PrepConfig> = BTreeMap::new();
    let mut outcomes = Vec::with_capacity(recipe.steps.len());

    for (idx, step) in recipe.steps.iter().enumerate() {
        let outcome = match step {
            RecipeStep::LoadStructure {
                complex_id,
                expected_sha256,
            } => {
                let bundle = core.load_receptor_bundle(complex_id)?;
                let actual_sha = if let Some(ref p) = bundle.raw_pdb_path {
                    std::fs::read(p)
                        .map(|bytes| sha256_hex(&bytes))
                        .unwrap_or_else(|_| sha256_hex(bundle.complex.summary.id.as_bytes()))
                } else {
                    sha256_hex(bundle.complex.summary.id.as_bytes())
                };
                let digest_ok = expected_sha256
                    .as_deref()
                    .map(|exp| exp.eq_ignore_ascii_case(&actual_sha))
                    .unwrap_or(true);
                let mut metrics = BTreeMap::new();
                metrics.insert("complex_id".to_string(), bundle.complex.summary.id.clone());
                metrics.insert("sha256".to_string(), actual_sha);
                metrics.insert(
                    "protein_atoms".to_string(),
                    bundle.complex.protein_atoms.len().to_string(),
                );
                metrics.insert(
                    "ligand_atoms".to_string(),
                    bundle.complex.ligand_atoms.len().to_string(),
                );
                RecipeStepOutcome {
                    step_index: idx,
                    op: "load_structure".to_string(),
                    ok: digest_ok,
                    summary: if digest_ok {
                        format!(
                            "Loaded {} ({} protein, {} ligand atoms)",
                            bundle.complex.summary.id,
                            bundle.complex.protein_atoms.len(),
                            bundle.complex.ligand_atoms.len()
                        )
                    } else {
                        format!("Digest mismatch for structure {complex_id}")
                    },
                    metrics,
                }
            }
            RecipeStep::PrepReceptor { complex_id, prep } => {
                let rep = core.inspect_receptor_prep_with_config(complex_id, prep)?;
                prep_cache.insert(complex_id.clone(), prep.clone());
                let proto = rep
                    .prep_protocol_version
                    .clone()
                    .unwrap_or_else(|| "prep-v2-chemgraph".to_string());
                let mut metrics = BTreeMap::new();
                metrics.insert("complex_id".to_string(), complex_id.clone());
                metrics.insert("protocol".to_string(), proto.clone());
                metrics.insert("waters".to_string(), rep.water_count.to_string());
                metrics.insert("metals".to_string(), rep.metal_cofactors.len().to_string());
                if let Some(ra) = &rep.receptor_audit {
                    metrics.insert(
                        "empty_ad4_types".to_string(),
                        ra.empty_ad4_type_count.to_string(),
                    );
                    metrics.insert("histidines".to_string(), ra.his_states.len().to_string());
                }
                RecipeStepOutcome {
                    step_index: idx,
                    op: "prep_receptor".to_string(),
                    ok: true,
                    summary: format!(
                        "Prepped {complex_id} ({proto}, {} waters, {} metals)",
                        rep.water_count,
                        rep.metal_cofactors.len()
                    ),
                    metrics,
                }
            }
            RecipeStep::GenerateConformer {
                smiles,
                name,
                conformers,
                seed,
            } => {
                let req = GenerateConformerRequest {
                    smiles: smiles.clone(),
                    name: name.clone(),
                    num_conformers: (*conformers).clamp(1, 32),
                    seed: *seed,
                    add_explicit_hydrogens: true,
                    add_to_library: false,
                };
                let resp = generate_3d_conformer(&req)?;
                let sdf_sha = sha256_hex(resp.sdf.as_bytes());
                let mut metrics = BTreeMap::new();
                metrics.insert("name".to_string(), resp.name.clone());
                metrics.insert("heavy_atoms".to_string(), resp.heavy_atom_count.to_string());
                metrics.insert("pose_trust".to_string(), resp.pose_trust.status.clone());
                metrics.insert("sdf_sha256".to_string(), sdf_sha);
                RecipeStepOutcome {
                    step_index: idx,
                    op: "generate_conformer".to_string(),
                    ok: resp.pose_trust.status != "invalid",
                    summary: format!(
                        "Generated 3D conformer '{}' ({} heavy atoms, trust={})",
                        resp.name, resp.heavy_atom_count, resp.pose_trust.status
                    ),
                    metrics,
                }
            }
            RecipeStep::SetBox {
                complex_id,
                mode,
                padding_angstrom,
                grid_box,
            } => {
                let gb = if let Some(explicit) = grid_box {
                    explicit.clone()
                } else if mode.eq_ignore_ascii_case("blind") {
                    core.whole_receptor_grid_box(complex_id, *padding_angstrom)?
                } else {
                    core.auto_grid_box(complex_id, *padding_angstrom)?
                };
                box_cache.insert(complex_id.clone(), gb.clone());
                let mut metrics = BTreeMap::new();
                metrics.insert(
                    "center".to_string(),
                    format!("{:.3},{:.3},{:.3}", gb.center[0], gb.center[1], gb.center[2]),
                );
                metrics.insert(
                    "size".to_string(),
                    format!("{:.3},{:.3},{:.3}", gb.size[0], gb.size[1], gb.size[2]),
                );
                RecipeStepOutcome {
                    step_index: idx,
                    op: "set_box".to_string(),
                    ok: true,
                    summary: format!(
                        "Box set for {complex_id} ({mode}, {:.1}x{:.1}x{:.1} A)",
                        gb.size[0], gb.size[1], gb.size[2]
                    ),
                    metrics,
                }
            }
            RecipeStep::Dock {
                complex_id,
                ligand_id,
                pipeline,
                exhaustiveness,
                num_modes,
                seed,
            } => {
                let gb = match box_cache.get(complex_id) {
                    Some(b) => b.clone(),
                    None => core.auto_grid_box(complex_id, 4.0)?,
                };
                let prep = prep_cache.get(complex_id).cloned().unwrap_or_default();
                let mut spec = DockingJobSpec {
                    complex_id: complex_id.clone(),
                    ligand_id: ligand_id.clone(),
                    grid_box: gb,
                    prep,
                    pipeline: *pipeline,
                    exhaustiveness: *exhaustiveness,
                    num_modes: *num_modes,
                    seed: *seed,
                    ..Default::default()
                };
                if let Some(bin) = vina_bin_override {
                    spec.execution.vina_bin_path = Some(bin.to_string());
                }
                let res = core.run_docking_job(spec)?;
                let top1 = res.poses.first().map(|p| p.affinity_kcal).unwrap_or(0.0);
                let mut metrics = BTreeMap::new();
                metrics.insert("poses".to_string(), res.poses.len().to_string());
                metrics.insert("top1_kcal".to_string(), format!("{top1:.3}"));
                if let Some(rmsd) = res.best_crystal_rmsd_angstrom {
                    metrics.insert("best_crystal_rmsd".to_string(), format!("{rmsd:.3}"));
                }
                RecipeStepOutcome {
                    step_index: idx,
                    op: "dock".to_string(),
                    ok: !res.poses.is_empty(),
                    summary: format!(
                        "Docked {complex_id} ({} poses, top1={top1:.2} kcal/mol)",
                        res.poses.len()
                    ),
                    metrics,
                }
            }
            RecipeStep::WaterSensitivity {
                complex_id,
                water_ids,
                seed,
            } => {
                let gb = match box_cache.get(complex_id) {
                    Some(b) => b.clone(),
                    None => core.auto_grid_box(complex_id, 4.0)?,
                };
                let mut spec = DockingJobSpec {
                    complex_id: complex_id.clone(),
                    grid_box: gb,
                    exhaustiveness: 2,
                    num_modes: 3,
                    seed: *seed,
                    ..Default::default()
                };
                if let Some(bin) = vina_bin_override {
                    spec.execution.vina_bin_path = Some(bin.to_string());
                }
                let rep = run_water_sensitivity_analysis(core, &spec, water_ids)?;
                let mut metrics = BTreeMap::new();
                metrics.insert(
                    "bridging_waters".to_string(),
                    rep.bridging_waters_retained.to_string(),
                );
                metrics.insert(
                    "affinity_shift_kcal".to_string(),
                    format!("{:.3}", rep.affinity_shift_kcal),
                );
                if let Some(r) = rep.top1_pose_rmsd_angstrom {
                    metrics.insert("pose_rmsd_shift".to_string(), format!("{r:.3}"));
                }
                RecipeStepOutcome {
                    step_index: idx,
                    op: "water_sensitivity".to_string(),
                    ok: true,
                    summary: format!(
                        "Water sensitivity on {complex_id}: {} bridging waters, dE={:.2} kcal/mol",
                        rep.bridging_waters_retained, rep.affinity_shift_kcal
                    ),
                    metrics,
                }
            }
            RecipeStep::AnalyzeInteractions { complex_id } => {
                let rows = core.analyze_interactions(complex_id, None)?;
                let hbonds = rows
                    .iter()
                    .filter(|r| r.kind == InteractionKind::HydrogenBond)
                    .count();
                let hydrophobic = rows
                    .iter()
                    .filter(|r| r.kind == InteractionKind::Hydrophobic)
                    .count();
                let salt_bridges = rows
                    .iter()
                    .filter(|r| r.kind == InteractionKind::SaltBridge)
                    .count();
                let mut metrics = BTreeMap::new();
                metrics.insert("total_contacts".to_string(), rows.len().to_string());
                metrics.insert("hbonds".to_string(), hbonds.to_string());
                metrics.insert("hydrophobic".to_string(), hydrophobic.to_string());
                metrics.insert("salt_bridges".to_string(), salt_bridges.to_string());
                RecipeStepOutcome {
                    step_index: idx,
                    op: "analyze_interactions".to_string(),
                    ok: true,
                    summary: format!(
                        "Analyzed {complex_id}: {} contacts ({hbonds} H-bonds, {hydrophobic} hydrophobic)",
                        rows.len()
                    ),
                    metrics,
                }
            }
            RecipeStep::RunScript { complex_id, script } => {
                let req = KiteScriptRequest {
                    script: script.clone(),
                    complex_id: complex_id.clone(),
                };
                let rep = core.run_kite_script(&req);
                let failed = rep.lines.iter().filter(|l| !l.ok).count();
                let succeeded = rep.lines.iter().filter(|l| l.ok).count();
                let mut metrics = BTreeMap::new();
                metrics.insert(
                    "statements_executed".to_string(),
                    rep.statements_executed.to_string(),
                );
                metrics.insert("succeeded".to_string(), succeeded.to_string());
                metrics.insert("failed".to_string(), failed.to_string());
                metrics.insert(
                    "selected_atoms".to_string(),
                    rep.selected_atom_count.to_string(),
                );
                RecipeStepOutcome {
                    step_index: idx,
                    op: "run_script".to_string(),
                    ok: rep.ok,
                    summary: format!(
                        "Executed {} script statements ({succeeded} ok, {failed} failed)",
                        rep.statements_executed
                    ),
                    metrics,
                }
            }
            RecipeStep::Export { kind, output_name } => {
                let mut metrics = BTreeMap::new();
                metrics.insert("kind".to_string(), kind.clone());
                if let Some(n) = output_name {
                    metrics.insert("output_name".to_string(), n.clone());
                }
                RecipeStepOutcome {
                    step_index: idx,
                    op: "export".to_string(),
                    ok: true,
                    summary: format!("Recorded export directive ({kind})"),
                    metrics,
                }
            }
        };
        outcomes.push(outcome);
    }

    let steps_succeeded = outcomes.iter().filter(|o| o.ok).count();
    let all_ok = steps_succeeded == outcomes.len();

    Ok(RecipeExecutionReport {
        schema_version: KITE_RECIPE_SCHEMA_VERSION.to_string(),
        recipe_name: recipe.name.clone(),
        recipe_sha256,
        steps_total: outcomes.len(),
        steps_succeeded,
        all_ok,
        outcomes,
    })
}
