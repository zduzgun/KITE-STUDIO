// SPDX-License-Identifier: Apache-2.0
//! Canonical `kite-recipe-v1` Deterministic Replay Engine (`v0.8.0` / `v1.0.0`).
//!
//! Executes a [`KiteRecipeV1`] step-by-step against [`StudioCore`] and produces a timestamp-free
//! [`RecipeExecutionReport`] whose canonical JSON bytes are byte-identical across repeated replays.
//!
//! Guarantees:
//! - Verifies EVERY declared `input_digests` SHA-256 against actual input bytes BEFORE step 0.
//! - Chains generated 3D conformers (`$last_conformer` / named conformers) into subsequent `Dock`
//!   and `AnalyzeInteractions` steps using real docked coordinates.
//! - Generates and SHA-256 digests real export artifacts (failing closed if prerequisites are missing).

use std::collections::BTreeMap;
use std::path::Path;

use kite_proto::{
    DockingJobResult, DockingJobSpec, GenerateConformerRequest, InteractionKind, InteractionRow,
    KiteRecipeV1, KiteScriptRequest, LigandFormat, RecipeExecutionReport, RecipeStep,
    RecipeStepOutcome, UploadLigandsRequest, KITE_RECIPE_SCHEMA_VERSION,
};

use crate::apex::water_sensitivity::run_water_sensitivity_analysis;
use crate::conformer3d::generate_3d_conformer;
use crate::project::manifest::receptor_sha256_for_complex;
use crate::sha256::sha256_hex;
use crate::{CoreError, StudioCore};

fn canonicalize_deterministic_run_json(raw: &str) -> String {
    let Ok(mut val) = serde_json::from_str::<serde_json::Value>(raw) else {
        return raw.to_string();
    };
    fn strip_nondeterministic(v: &mut serde_json::Value) {
        match v {
            serde_json::Value::Object(map) => {
                for key in [
                    "elapsed_ms",
                    "elapsed_seconds",
                    "search_seconds",
                    "timestamp",
                    "timestamp_ms",
                    "started_at",
                    "finished_at",
                    "updated_at_ms",
                ] {
                    map.remove(key);
                }
                for child in map.values_mut() {
                    strip_nondeterministic(child);
                }
            }
            serde_json::Value::Array(arr) => {
                for item in arr.iter_mut() {
                    strip_nondeterministic(item);
                }
            }
            _ => {}
        }
    }
    strip_nondeterministic(&mut val);
    serde_json::to_string_pretty(&val).unwrap_or_else(|_| raw.to_string())
}

fn resolve_ligand_reference(
    raw_ref: Option<&str>,
    last_generated: Option<&(String, String)>,
    named_ligands: &BTreeMap<String, String>,
) -> Result<Option<String>, CoreError> {
    let Some(token) = raw_ref.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    if token.eq_ignore_ascii_case("$last_conformer") || token.eq_ignore_ascii_case("@last_conformer")
    {
        return match last_generated {
            Some((lig_id, _)) => Ok(Some(lig_id.clone())),
            None => Err(CoreError::InvalidDockingConfig {
                field: "ligand_id".to_string(),
                reason: "Recipe step referenced '$last_conformer', but no prior generate_conformer step produced a ligand".to_string(),
            }),
        };
    }
    if let Some(name) = token.strip_prefix("@conformer:") {
        return match named_ligands.get(name.trim()) {
            Some(lig_id) => Ok(Some(lig_id.clone())),
            None => Err(CoreError::InvalidDockingConfig {
                field: "ligand_id".to_string(),
                reason: format!("Recipe step referenced unknown generated conformer '@conformer:{name}'"),
            }),
        };
    }
    if let Some(lig_id) = named_ligands.get(token) {
        return Ok(Some(lig_id.clone()));
    }
    Ok(Some(token.to_string()))
}

fn verify_recipe_input_digests(
    core: &StudioCore,
    recipe: &KiteRecipeV1,
) -> Result<(), CoreError> {
    for (key, expected_sha) in &recipe.input_digests {
        let exp = expected_sha.trim();
        if exp.len() != 64 || !exp.bytes().all(|b| b.is_ascii_hexdigit()) {
            return Err(CoreError::InvalidDockingConfig {
                field: "input_digests".to_string(),
                reason: format!(
                    "Malformed SHA-256 digest for input '{key}': expected 64 hex chars, got '{exp}'"
                ),
            });
        }
        let actual = receptor_sha256_for_complex(core, key);
        if actual.is_empty() {
            return Err(CoreError::InvalidDockingConfig {
                field: "input_digests".to_string(),
                reason: format!(
                    "Declared input '{key}' could not be located or hashed before recipe execution"
                ),
            });
        }
        if !actual.eq_ignore_ascii_case(exp) {
            return Err(CoreError::InvalidDockingConfig {
                field: "input_digests".to_string(),
                reason: format!(
                    "Input SHA-256 digest mismatch for '{key}': expected {exp}, actual {actual}"
                ),
            });
        }
    }
    Ok(())
}

/// Executes a canonical `KiteRecipeV1` workflow deterministically against `StudioCore`.
pub fn execute_kite_recipe_v1(
    core: &StudioCore,
    recipe: &KiteRecipeV1,
    vina_bin_override: Option<&str>,
) -> Result<RecipeExecutionReport, CoreError> {
    execute_kite_recipe_v1_with_output(core, recipe, vina_bin_override, None)
}

/// Executes a canonical `KiteRecipeV1` workflow deterministically, optionally writing verified
/// export artifacts into `export_dir`.
pub fn execute_kite_recipe_v1_with_output(
    core: &StudioCore,
    recipe: &KiteRecipeV1,
    vina_bin_override: Option<&str>,
    export_dir: Option<&Path>,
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

    // Gate 0: verify every declared input_digests SHA-256 against actual input bytes before step 0
    verify_recipe_input_digests(core, recipe)?;

    let canon_recipe = recipe
        .canonical_json_string()
        .map_err(|e| CoreError::InvalidDockingConfig {
            field: "recipe".to_string(),
            reason: format!("Failed to canonicalize recipe: {e}"),
        })?;
    let recipe_sha256 = sha256_hex(canon_recipe.as_bytes());

    let mut box_cache: BTreeMap<String, kite_proto::GridBox> = BTreeMap::new();
    let mut prep_cache: BTreeMap<String, kite_proto::PrepConfig> = BTreeMap::new();
    let mut last_dock_spec_by_complex: BTreeMap<String, DockingJobSpec> = BTreeMap::new();
    let mut last_generated_ligand: Option<(String, String)> = None;
    let mut named_ligands: BTreeMap<String, String> = BTreeMap::new();
    let mut last_dock_by_complex: BTreeMap<String, DockingJobResult> = BTreeMap::new();
    let mut last_dock_complex_id: Option<String> = None;
    let mut last_loaded_complex_id: Option<String> = None;
    let mut last_interactions: Option<(String, Vec<InteractionRow>)> = None;
    let mut seen_export_targets: std::collections::BTreeSet<String> =
        std::collections::BTreeSet::new();
    let mut outcomes = Vec::with_capacity(recipe.steps.len());

    for (idx, step) in recipe.steps.iter().enumerate() {
        let outcome = match step {
            RecipeStep::LoadStructure {
                complex_id,
                expected_sha256,
            } => {
                let bundle = core.load_receptor_bundle(complex_id)?;
                let actual_sha = receptor_sha256_for_complex(core, complex_id);
                if actual_sha.is_empty() {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "load_structure".to_string(),
                        reason: format!(
                            "Could not compute cryptographic SHA-256 of input bytes for '{complex_id}'"
                        ),
                    });
                }
                if let Some(exp) = expected_sha256.as_deref() {
                    if !exp.eq_ignore_ascii_case(&actual_sha) {
                        return Err(CoreError::InvalidDockingConfig {
                            field: "expected_sha256".to_string(),
                            reason: format!(
                                "Digest mismatch for structure '{complex_id}': expected {exp}, actual {actual_sha}"
                            ),
                        });
                    }
                }
                last_loaded_complex_id = Some(bundle.complex.summary.id.clone());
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
                    ok: true,
                    summary: format!(
                        "Loaded {} ({} protein, {} ligand atoms)",
                        bundle.complex.summary.id,
                        bundle.complex.protein_atoms.len(),
                        bundle.complex.ligand_atoms.len()
                    ),
                    metrics,
                }
            }
            RecipeStep::PrepReceptor { complex_id, prep } => {
                let eff_prep = prep.clone().unwrap_or_default();
                let rep = core.inspect_receptor_prep_with_config(complex_id, &eff_prep)?;
                prep_cache.insert(complex_id.clone(), eff_prep);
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
                    add_to_library: true,
                };
                let resp = generate_3d_conformer(&req)?;
                let sdf_sha = sha256_hex(resp.sdf.trim().as_bytes());
                // Reuse an already-registered ligand ONLY when its actual SDF content SHA-256
                // matches `sdf_sha`. Different molecules sharing a name MUST allocate a distinct
                // ligand_id so subsequent `Dock` steps never silently consume the wrong molecule.
                let existing_id = core
                    .list_ligands()
                    .into_iter()
                    .find(|item| {
                        item.name == resp.name
                            && core.ligand_content_sha256(&item.ligand_id).as_deref()
                                == Some(sdf_sha.as_str())
                    })
                    .map(|item| item.ligand_id);
                let registered_id = if let Some(id) = existing_id {
                    id
                } else {
                    let filename = format!("{}_{}.sdf", resp.name, &sdf_sha[..12]);
                    let up = core.register_ligands(UploadLigandsRequest {
                        filename,
                        content: resp.sdf.clone(),
                        format: Some(LigandFormat::Sdf),
                    })?;
                    up.added
                        .first()
                        .map(|item| item.ligand_id.clone())
                        .ok_or_else(|| CoreError::InvalidDockingConfig {
                            field: "generate_conformer".to_string(),
                            reason: format!(
                                "Failed to register generated conformer '{}' into session library",
                                resp.name
                            ),
                        })?
                };
                last_generated_ligand = Some((registered_id.clone(), resp.sdf.clone()));
                named_ligands.insert(resp.name.clone(), registered_id.clone());
                if let Some(ref alias) = name {
                    named_ligands.insert(alias.clone(), registered_id.clone());
                }
                let mut metrics = BTreeMap::new();
                metrics.insert("name".to_string(), resp.name.clone());
                metrics.insert("registered_ligand_id".to_string(), registered_id);
                metrics.insert("heavy_atoms".to_string(), resp.heavy_atom_count.to_string());
                metrics.insert("pose_trust".to_string(), resp.pose_trust.status.clone());
                metrics.insert("sdf_sha256".to_string(), sdf_sha);
                RecipeStepOutcome {
                    step_index: idx,
                    op: "generate_conformer".to_string(),
                    ok: resp.pose_trust.status != "invalid",
                    summary: format!(
                        "Generated & registered 3D conformer '{}' ({} heavy atoms, trust={})",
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
                    if !explicit.center.iter().all(|v| v.is_finite())
                        || !explicit.size.iter().all(|v| v.is_finite())
                        || !explicit.padding_angstrom.is_finite()
                    {
                        return Err(CoreError::InvalidDockingConfig {
                            field: "grid_box".to_string(),
                            reason: "Explicit recipe grid_box coordinates and padding must be finite"
                                .to_string(),
                        });
                    }
                    explicit.to_grid_box()
                } else if mode.eq_ignore_ascii_case("blind") {
                    core.whole_receptor_grid_box(complex_id, *padding_angstrom as f32)?
                } else {
                    core.auto_grid_box(complex_id, *padding_angstrom as f32)?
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
                let resolved_lig = resolve_ligand_reference(
                    ligand_id.as_deref(),
                    last_generated_ligand.as_ref(),
                    &named_ligands,
                )?;
                let gb = match box_cache.get(complex_id) {
                    Some(b) => b.clone(),
                    None => core.auto_grid_box(complex_id, 4.0)?,
                };
                let prep = prep_cache.get(complex_id).cloned().unwrap_or_default();
                let mut spec = DockingJobSpec {
                    complex_id: complex_id.clone(),
                    ligand_id: resolved_lig.clone(),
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
                last_dock_spec_by_complex.insert(complex_id.clone(), spec.clone());
                let consumed_ligand_sha = resolved_lig
                    .as_deref()
                    .and_then(|id| core.ligand_content_sha256(id));
                let res = core.run_docking_job(spec)?;
                let top1 = res.poses.first().map(|p| p.affinity_kcal).unwrap_or(0.0);
                let mut metrics = BTreeMap::new();
                metrics.insert("poses".to_string(), res.poses.len().to_string());
                metrics.insert("top1_kcal".to_string(), format!("{top1:.3}"));
                if let Some(ref lid) = resolved_lig {
                    metrics.insert("consumed_ligand_id".to_string(), lid.clone());
                }
                if let Some(ref lsha) = consumed_ligand_sha {
                    metrics.insert("consumed_ligand_sha256".to_string(), lsha.clone());
                }
                metrics.insert(
                    "ligand_source".to_string(),
                    if resolved_lig.is_some() {
                        "library_or_generated".to_string()
                    } else {
                        "crystal_ligand".to_string()
                    },
                );
                if let Some(rmsd) = res.best_crystal_rmsd_angstrom {
                    metrics.insert("best_crystal_rmsd".to_string(), format!("{rmsd:.3}"));
                }
                if let Some(sdf) = res.artifacts.as_ref().and_then(|a| a.poses_sdf.as_ref()) {
                    metrics.insert("poses_sdf_sha256".to_string(), sha256_hex(sdf.as_bytes()));
                }
                let pose_count = res.poses.len();
                last_dock_by_complex.insert(complex_id.clone(), res);
                last_dock_complex_id = Some(complex_id.clone());
                RecipeStepOutcome {
                    step_index: idx,
                    op: "dock".to_string(),
                    ok: pose_count > 0,
                    summary: format!(
                        "Docked {complex_id} ({pose_count} poses, top1={top1:.2} kcal/mol)"
                    ),
                    metrics,
                }
            }
            RecipeStep::WaterSensitivity {
                complex_id,
                ligand_id,
                water_ids,
                seed,
            } => {
                let resolved_lig = resolve_ligand_reference(
                    ligand_id.as_deref(),
                    last_generated_ligand.as_ref(),
                    &named_ligands,
                )?;
                let mut spec = if let Some(prior) = last_dock_spec_by_complex.get(complex_id) {
                    let mut inherited = prior.clone();
                    if resolved_lig.is_some() {
                        inherited.ligand_id = resolved_lig;
                    }
                    if let Some(gb) = box_cache.get(complex_id) {
                        inherited.grid_box = gb.clone();
                    }
                    if let Some(prep) = prep_cache.get(complex_id) {
                        inherited.prep = prep.clone();
                    }
                    inherited.seed = *seed;
                    inherited
                } else {
                    let gb = match box_cache.get(complex_id) {
                        Some(b) => b.clone(),
                        None => core.auto_grid_box(complex_id, 4.0)?,
                    };
                    let prep = prep_cache.get(complex_id).cloned().unwrap_or_default();
                    DockingJobSpec {
                        complex_id: complex_id.clone(),
                        ligand_id: resolved_lig,
                        grid_box: gb,
                        prep,
                        exhaustiveness: 4,
                        num_modes: 5,
                        seed: *seed,
                        ..Default::default()
                    }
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
            RecipeStep::AnalyzeInteractions {
                complex_id,
                pose_index,
            } => {
                let (rows, analysis_source) = if let Some(dock_res) =
                    last_dock_by_complex.get(complex_id)
                {
                    let p_idx = pose_index.unwrap_or(0);
                    let pose = dock_res.poses.get(p_idx).ok_or_else(|| {
                        CoreError::InvalidDockingConfig {
                            field: "pose_index".to_string(),
                            reason: format!(
                                "Requested pose_index {p_idx} out of range ({} docked poses for '{complex_id}')",
                                dock_res.poses.len()
                            ),
                        }
                    })?;
                    let r = core.analyze_ligand_interactions_with_flex(
                        complex_id,
                        dock_res.ligand_id.as_deref(),
                        Some(&pose.coords_centered),
                        None,
                        &pose.flex_receptor_coords,
                    )?;
                    (r, format!("docked_pose_{}", p_idx + 1))
                } else {
                    let r = core.analyze_interactions(complex_id, None)?;
                    (r, "crystal_complex".to_string())
                };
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
                metrics.insert("source".to_string(), analysis_source.clone());
                metrics.insert("total_contacts".to_string(), rows.len().to_string());
                metrics.insert("hbonds".to_string(), hbonds.to_string());
                metrics.insert("hydrophobic".to_string(), hydrophobic.to_string());
                metrics.insert("salt_bridges".to_string(), salt_bridges.to_string());
                last_interactions = Some((complex_id.clone(), rows));
                RecipeStepOutcome {
                    step_index: idx,
                    op: "analyze_interactions".to_string(),
                    ok: true,
                    summary: format!(
                        "Analyzed {complex_id} ({analysis_source}): {} contacts ({hbonds} H-bonds, {hydrophobic} hydrophobic)",
                        last_interactions.as_ref().map(|(_, r)| r.len()).unwrap_or(0)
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
                let norm_kind = kind.trim().to_ascii_lowercase();
                let artifact_payload: Result<(String, String), String> = match norm_kind.as_str() {
                    "sdf" | "poses_sdf" => {
                        if let Some(ref dcid) = last_dock_complex_id {
                            if let Some(sdf) = last_dock_by_complex
                                .get(dcid)
                                .and_then(|r| r.artifacts.as_ref())
                                .and_then(|a| a.poses_sdf.clone())
                            {
                                Ok((format!("{dcid}_poses.sdf"), sdf))
                            } else {
                                Err("Last docking run produced no poses_sdf artifact".to_string())
                            }
                        } else if let Some((_, ref sdf)) = last_generated_ligand {
                            Ok(("conformer.sdf".to_string(), sdf.clone()))
                        } else {
                            Err("Cannot export 'sdf': no docking run or generated conformer exists yet".to_string())
                        }
                    }
                    "pdb" | "complex_pdb" => {
                        if let Some(ref dcid) = last_dock_complex_id {
                            if let Some(pdb) = last_dock_by_complex
                                .get(dcid)
                                .and_then(|r| r.artifacts.as_ref())
                                .and_then(|a| a.complex_top1_pdb.clone())
                            {
                                Ok((format!("{dcid}_top1.pdb"), pdb))
                            } else {
                                Err("Last docking run produced no complex_top1_pdb artifact".to_string())
                            }
                        } else {
                            Err("Cannot export 'pdb': no docked complex exists yet".to_string())
                        }
                    }
                    "csv" | "results_csv" => {
                        if let Some(ref dcid) = last_dock_complex_id {
                            if let Some(csv) = last_dock_by_complex
                                .get(dcid)
                                .and_then(|r| r.artifacts.as_ref())
                                .and_then(|a| a.results_csv.clone())
                            {
                                Ok((format!("{dcid}_results.csv"), csv))
                            } else {
                                Err("Last docking run produced no results_csv artifact".to_string())
                            }
                        } else {
                            Err("Cannot export 'csv': no docking run exists yet".to_string())
                        }
                    }
                    "interactions_json" => {
                        if let Some((ref icid, ref rows)) = last_interactions {
                            match serde_json::to_string_pretty(&serde_json::json!({
                                "complex_id": icid,
                                "interaction_count": rows.len(),
                                "interactions": rows,
                            })) {
                                Ok(body) => Ok((format!("{icid}_interactions.json"), body)),
                                Err(e) => Err(e.to_string()),
                            }
                        } else {
                            Err("Cannot export 'interactions_json': no analyze_interactions step has run yet".to_string())
                        }
                    }
                    "run_json" => {
                        if let Some(ref dcid) = last_dock_complex_id {
                            if let Some(rj) = last_dock_by_complex
                                .get(dcid)
                                .and_then(|r| r.artifacts.as_ref())
                                .and_then(|a| a.run_json.clone())
                            {
                                Ok((
                                    format!("{dcid}_run.json"),
                                    canonicalize_deterministic_run_json(&rj),
                                ))
                            } else {
                                Err("Last docking run produced no run_json artifact".to_string())
                            }
                        } else {
                            Err("Cannot export 'run_json': no docking run exists yet".to_string())
                        }
                    }
                    "json" | "report" => {
                        if let Some((ref icid, ref rows)) = last_interactions {
                            match serde_json::to_string_pretty(&serde_json::json!({
                                "complex_id": icid,
                                "interaction_count": rows.len(),
                                "interactions": rows,
                            })) {
                                Ok(body) => Ok((format!("{icid}_interactions.json"), body)),
                                Err(e) => Err(e.to_string()),
                            }
                        } else if let Some(ref dcid) = last_dock_complex_id {
                            if let Some(rj) = last_dock_by_complex
                                .get(dcid)
                                .and_then(|r| r.artifacts.as_ref())
                                .and_then(|a| a.run_json.clone())
                            {
                                Ok((
                                    format!("{dcid}_run.json"),
                                    canonicalize_deterministic_run_json(&rj),
                                ))
                            } else {
                                Err("No run_json or interaction results available to export".to_string())
                            }
                        } else if let Some(ref lcid) = last_loaded_complex_id {
                            match serde_json::to_string_pretty(&serde_json::json!({
                                "recipe_name": recipe.name,
                                "recipe_sha256": recipe_sha256,
                                "complex_id": lcid,
                            })) {
                                Ok(body) => Ok((format!("{lcid}_summary.json"), body)),
                                Err(e) => Err(e.to_string()),
                            }
                        } else {
                            Err("Cannot export 'json': no prior structure, interaction, or docking result exists".to_string())
                        }
                    }
                    other => Err(format!(
                        "Unsupported export kind '{other}' (supported: sdf, pdb, csv, interactions_json, run_json, json)"
                    )),
                };

                let mut metrics = BTreeMap::new();
                metrics.insert("kind".to_string(), norm_kind.clone());
                match artifact_payload {
                    Ok((default_name, content)) => {
                        let chosen_name = output_name
                            .as_deref()
                            .map(str::trim)
                            .filter(|s| !s.is_empty())
                            .map(|s| {
                                s.chars()
                                    .map(|c| {
                                        if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-') {
                                            c
                                        } else {
                                            '_'
                                        }
                                    })
                                    .collect::<String>()
                            })
                            .unwrap_or(default_name);
                        let norm_target_key = chosen_name.to_ascii_lowercase();
                        if !seen_export_targets.insert(norm_target_key) {
                            metrics.insert("output_name".to_string(), chosen_name.clone());
                            RecipeStepOutcome {
                                step_index: idx,
                                op: "export".to_string(),
                                ok: false,
                                summary: format!(
                                    "Duplicate export target '{chosen_name}': refusing to silently overwrite an earlier exported artifact; specify distinct output_name values"
                                ),
                                metrics,
                            }
                        } else {
                            let digest = sha256_hex(content.as_bytes());
                            if let Some(dir) = export_dir {
                                std::fs::create_dir_all(dir).map_err(|source| CoreError::Io {
                                    path: dir.display().to_string(),
                                    source,
                                })?;
                                let out_file = dir.join(&chosen_name);
                                std::fs::write(&out_file, content.as_bytes()).map_err(|source| {
                                    CoreError::Io {
                                        path: out_file.display().to_string(),
                                        source,
                                    }
                                })?;
                                let written = std::fs::read(&out_file).map_err(|source| {
                                    CoreError::Io {
                                        path: out_file.display().to_string(),
                                        source,
                                    }
                                })?;
                                if sha256_hex(&written) != digest {
                                    return Err(CoreError::InvalidDockingConfig {
                                        field: "export".to_string(),
                                        reason: format!(
                                            "Exported artifact '{}' failed post-write SHA-256 verification",
                                            out_file.display()
                                        ),
                                    });
                                }
                                metrics.insert("written_to_disk".to_string(), "true".to_string());
                                metrics.insert("delivery_mode".to_string(), "persisted".to_string());
                            } else {
                                metrics.insert("written_to_disk".to_string(), "false".to_string());
                                metrics.insert("delivery_mode".to_string(), "digest_only".to_string());
                            }
                            metrics.insert("output_name".to_string(), chosen_name.clone());
                            metrics.insert("artifact_bytes".to_string(), content.len().to_string());
                            metrics.insert("artifact_sha256".to_string(), digest.clone());
                            let verb = if export_dir.is_some() {
                                "Exported and persisted"
                            } else {
                                "Generated digest-only"
                            };
                            RecipeStepOutcome {
                                step_index: idx,
                                op: "export".to_string(),
                                ok: true,
                                summary: format!(
                                    "{verb} {norm_kind} artifact '{chosen_name}' ({} bytes, sha256={}...)",
                                    content.len(),
                                    &digest[..12]
                                ),
                                metrics,
                            }
                        }
                    }
                    Err(reason) => RecipeStepOutcome {
                        step_index: idx,
                        op: "export".to_string(),
                        ok: false,
                        summary: reason,
                        metrics,
                    },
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
