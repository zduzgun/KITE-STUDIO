//! Dedicated `kite_affinity` AI agent tool exposing Tab 5 Affinity workflows:
//! `validate`, `score_batch`, `apex_support` (standalone `kite2`), `run_docker` (presets), and `doctor`.

use std::fs;
use std::path::PathBuf;
use std::sync::Arc;

use axum::http::StatusCode;
use kite_proto::{
    AffinityConfig, AffinityValidationRequest, ApexDoctorRequest, ApexSupportRequest,
    ExperimentalActivityUnit, ExperimentalAffinityEntry, ExternalDockerDriver,
    PredictedAffinityEntry, ProvenanceActor, RunExternalDockerAffinityRequest, StructuredError,
    UniversalPoseFilePayload, UniversalScoreBatchRequest,
};
use serde_json::{json, Value};

use crate::agent::convert::{
    contains_forbidden_override_keys, forbidden_override_response, parse_and_validate_affinity,
    resolve_box_or_auto,
};
use crate::agent::jobs::{AgentJobPayload, CreateJobOutcome};
use crate::agent::{
    arg_str, bad_req, core_err_pair, req_str, strip_windows_verbatim_local_drive,
    validate_allowed_read_path, write_managed_artifact, AgentBroker, MAX_AGENT_TEXT_FILE_BYTES,
};

const MAX_AGENT_WEIGHTS_BYTES: u64 = 4 * 1024 * 1024 * 1024;

fn parse_unit_opt(raw: Option<&str>) -> Result<ExperimentalActivityUnit, (StatusCode, StructuredError)> {
    match raw
        .unwrap_or("pk")
        .trim()
        .to_ascii_lowercase()
        .replace('-', "_")
        .as_str()
    {
        "" | "pk" | "pki" | "pkd" | "pic50" | "pec50" | "pchembl" => Ok(ExperimentalActivityUnit::Pk),
        "pm" | "ki_pm" | "kd_pm" | "ic50_pm" => Ok(ExperimentalActivityUnit::Pm),
        "ki_nm" => Ok(ExperimentalActivityUnit::KiNm),
        "kd_nm" => Ok(ExperimentalActivityUnit::KdNm),
        "ic50_nm" => Ok(ExperimentalActivityUnit::Ic50Nm),
        "ki_um" => Ok(ExperimentalActivityUnit::KiUm),
        "kd_um" => Ok(ExperimentalActivityUnit::KdUm),
        "ic50_um" => Ok(ExperimentalActivityUnit::Ic50Um),
        "mm" | "ki_mm" | "kd_mm" | "ic50_mm" => Ok(ExperimentalActivityUnit::Mm),
        "molar" | "ki_m" | "kd_m" | "ic50_m" => Ok(ExperimentalActivityUnit::Molar),
        "delta_g_kcal_mol" | "dg_kcal_mol" => Ok(ExperimentalActivityUnit::DeltaGKcalMol),
        other => Err(bad_req(
            "default_unit",
            format!("Unsupported experimental unit '{other}'"),
        )),
    }
}

fn validate_agent_weights(
    raw_weights: Option<&str>,
    roots: &[PathBuf],
) -> Result<Option<String>, (StatusCode, StructuredError)> {
    let Some(w) = raw_weights.map(str::trim).filter(|s| !s.is_empty()) else {
        return Ok(None);
    };
    let canon = validate_allowed_read_path(w, &["kaff", "kaff2"], MAX_AGENT_WEIGHTS_BYTES, roots)
        .map_err(|e| (StatusCode::FORBIDDEN, e))?;
    Ok(Some(strip_windows_verbatim_local_drive(
        &canon.to_string_lossy(),
    )))
}

pub(crate) async fn tool_affinity(
    broker: &AgentBroker,
    args: Value,
) -> Result<Value, (StatusCode, StructuredError)> {
    if let Some(forbidden) = contains_forbidden_override_keys(&args) {
        return Err(forbidden_override_response(forbidden));
    }
    let action = req_str(&args, "action")?.to_string();
    let roots = broker.allowed_roots();

    match action.as_str() {
        "doctor" => {
            let affinity = parse_and_validate_affinity(args.get("affinity"), &roots)?;
            let mut weights_path = validate_agent_weights(arg_str(&args, "weights_path"), &roots)?;
            if weights_path.is_none() {
                weights_path = affinity.and_then(|a| a.weights_path);
            }
            let req = ApexDoctorRequest {
                weights_path,
                ..Default::default()
            };
            let core = Arc::clone(&broker.core);
            let report = tokio::task::spawn_blocking(move || core.run_apex_doctor(req))
                .await
                .map_err(|e| bad_req("doctor", format!("Affinity doctor join error: {e}")))?
                .map_err(core_err_pair)?;
            Ok(serde_json::to_value(report).unwrap_or_else(|_| json!({})))
        }
        "validate" => {
            let batch_id = arg_str(&args, "batch_id").map(str::to_string);
            let run_ids: Vec<u32> = args
                .get("run_ids")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_u64().and_then(|n| u32::try_from(n).ok()))
                        .collect()
                })
                .unwrap_or_default();
            let mut experimental_csv = arg_str(&args, "experimental_csv").map(str::to_string);
            if experimental_csv.is_none() {
                if let Some(csv_path) = arg_str(&args, "experimental_csv_path") {
                    let canon = validate_allowed_read_path(
                        csv_path,
                        &["csv", "tsv", "txt"],
                        MAX_AGENT_TEXT_FILE_BYTES,
                        &roots,
                    )
                    .map_err(|e| (StatusCode::FORBIDDEN, e))?;
                    experimental_csv = Some(fs::read_to_string(&canon).map_err(|e| {
                        bad_req(
                            "experimental_csv_path",
                            format!("Failed reading experimental CSV: {e}"),
                        )
                    })?);
                }
            }
            let mut experimental_sdf = arg_str(&args, "experimental_sdf").map(str::to_string);
            if experimental_sdf.is_none() {
                if let Some(sdf_path) = arg_str(&args, "experimental_sdf_path") {
                    let canon = validate_allowed_read_path(
                        sdf_path,
                        &["sdf"],
                        MAX_AGENT_TEXT_FILE_BYTES,
                        &roots,
                    )
                    .map_err(|e| (StatusCode::FORBIDDEN, e))?;
                    experimental_sdf = Some(fs::read_to_string(&canon).map_err(|e| {
                        bad_req(
                            "experimental_sdf_path",
                            format!("Failed reading experimental SDF: {e}"),
                        )
                    })?);
                }
            }
            let default_unit = parse_unit_opt(arg_str(&args, "default_unit"))?;
            let active_cutoff_pk = match args.get("active_cutoff_pk") {
                None => 7.0,
                Some(v) => match v.as_f64() {
                    Some(n) if n.is_finite() => n,
                    _ => {
                        return Err(bad_req(
                            "active_cutoff_pk",
                            "active_cutoff_pk must be a finite number (omit the field for default 7.0; empty/null/non-numeric values are not coerced to 0)",
                        ));
                    }
                },
            };

            let endpoint_family = arg_str(&args, "endpoint_family")
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());
            let allow_mixed_endpoints = args
                .get("allow_mixed_endpoints")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let paired_common_only = args
                .get("paired_common_only")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let provenance_tier = arg_str(&args, "provenance_tier")
                .map(|s| s.trim().to_ascii_uppercase())
                .filter(|s| matches!(s.as_str(), "LIVE" | "REFERENCE" | "ILLUSTRATIVE"));

            const MAX_INLINE_AFFINITY_ENTRIES: usize = 5_000;
            let predicted_entries: Vec<PredictedAffinityEntry> = match args.get("predicted_entries")
            {
                None => Vec::new(),
                Some(Value::Null) => {
                    return Err(bad_req(
                        "predicted_entries",
                        "predicted_entries cannot be null when explicitly provided; omit it to evaluate stored batches/runs, or provide >= 1 scored compound.",
                    ));
                }
                Some(raw) => {
                    let parsed: Vec<PredictedAffinityEntry> =
                        serde_json::from_value(raw.clone()).map_err(|e| {
                            bad_req(
                                "predicted_entries",
                                format!("Invalid predicted_entries array: {e}"),
                            )
                        })?;
                    if parsed.is_empty() {
                        return Err(bad_req(
                            "predicted_entries",
                            "predicted_entries was explicitly supplied as empty; omit it to evaluate stored batches/runs, or provide >= 1 scored compound.",
                        ));
                    }
                    if parsed.len() > MAX_INLINE_AFFINITY_ENTRIES {
                        return Err(bad_req(
                            "predicted_entries",
                            format!(
                                "predicted_entries exceeds maximum of {MAX_INLINE_AFFINITY_ENTRIES} compounds"
                            ),
                        ));
                    }
                    parsed
                }
            };
            let experimental_entries: Vec<ExperimentalAffinityEntry> =
                match args.get("experimental_entries") {
                    None | Some(Value::Null) => Vec::new(),
                    Some(raw) => {
                        let parsed: Vec<ExperimentalAffinityEntry> =
                            serde_json::from_value(raw.clone()).map_err(|e| {
                                bad_req(
                                    "experimental_entries",
                                    format!("Invalid experimental_entries array: {e}"),
                                )
                            })?;
                        if parsed.len() > MAX_INLINE_AFFINITY_ENTRIES {
                            return Err(bad_req(
                                "experimental_entries",
                                format!(
                                    "experimental_entries exceeds maximum of {MAX_INLINE_AFFINITY_ENTRIES} compounds"
                                ),
                            ));
                        }
                        parsed
                    }
                };

            let req = AffinityValidationRequest {
                batch_id,
                run_ids,
                predicted_entries,
                experimental_csv,
                experimental_sdf,
                experimental_entries,
                default_unit,
                active_cutoff_pk,
                paired_common_only,
                endpoint_family,
                allow_mixed_endpoints,
                provenance_tier,
            };
            let core = Arc::clone(&broker.core);
            let report = tokio::task::spawn_blocking(move || core.evaluate_affinity_benchmark(req))
                .await
                .map_err(|e| bad_req("validate", format!("Validation join error: {e}")))?
                .map_err(core_err_pair)?;

            let artifact_dir = broker.artifact_dir();
            let full_bytes = serde_json::to_vec_pretty(&report).unwrap_or_default();
            let artifact = write_managed_artifact(
                &artifact_dir,
                "affinity_benchmark",
                Some(&report.source_label),
                "json",
                "application/json",
                &full_bytes,
                None,
            )
            .ok();

            broker.core.append_provenance(
                ProvenanceActor::Agent,
                "kite_affinity_validate",
                json!({
                    "source_label": report.source_label,
                    "matched_count": report.matched_count,
                    "active_cutoff_pk": report.active_cutoff_pk,
                }),
                None,
                artifact.as_ref().map(|a| a.sha256.clone()),
                None,
            );
            broker
                .ui_relay
                .notify_ui("sync_affinity_validation", json!({ "report": report }));

            Ok(json!({
                "source_label": report.source_label,
                "provenance_tier": report.provenance_tier,
                "total_predictions": report.total_predictions,
                "total_experimental": report.total_experimental,
                "matched_count": report.matched_count,
                "common_n_matched": report.common_n_matched,
                "unmatched_count": report.unmatched_compounds.len(),
                "active_cutoff_pk": report.active_cutoff_pk,
                "primary_method_id": report.primary_method_id,
                "warnings": report.warnings,
                "methods": report.methods,
                "artifact": artifact,
            }))
        }
        "score_batch" => {
            let complex_id = req_str(&args, "complex_id")?.to_string();
            let poses_paths: Vec<String> = args
                .get("poses_paths")
                .and_then(|v| v.as_array())
                .map(|arr| {
                    arr.iter()
                        .filter_map(|x| x.as_str().map(|s| s.trim().to_string()))
                        .filter(|s| !s.is_empty())
                        .collect()
                })
                .unwrap_or_default();
            if poses_paths.is_empty() {
                return Err(bad_req(
                    "poses_paths",
                    "score_batch requires a non-empty poses_paths array",
                ));
            }
            let ligand_resname = arg_str(&args, "ligand_resname").map(str::to_string);
            let mut items = Vec::with_capacity(poses_paths.len());
            for raw_p in poses_paths {
                let canon = validate_allowed_read_path(
                    &raw_p,
                    &["sdf", "pdbqt", "mol2", "pdb"],
                    MAX_AGENT_TEXT_FILE_BYTES,
                    &roots,
                )
                .map_err(|e| (StatusCode::FORBIDDEN, e))?;
                let content = fs::read_to_string(&canon).map_err(|e| {
                    bad_req("poses_paths", format!("Failed reading {}: {e}", canon.display()))
                })?;
                let filename = canon
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("poses.sdf")
                    .to_string();
                let case_id = canon
                    .file_stem()
                    .and_then(|s| s.to_str())
                    .unwrap_or("case")
                    .to_string();
                items.push(UniversalPoseFilePayload {
                    case_id,
                    filename,
                    content,
                    ligand_id: None,
                    ligand_resname: ligand_resname.clone(),
                    top_k: None,
                    ligand_ref: None,
                });
            }

            let mut affinity = parse_and_validate_affinity(args.get("affinity"), &roots)?
                .unwrap_or(AffinityConfig {
                    enabled: true,
                    ..AffinityConfig::default()
                });
            if let Some(w) = validate_agent_weights(arg_str(&args, "weights_path"), &roots)? {
                affinity.weights_path = Some(w);
            }
            let wait_secs = args
                .get("wait_secs")
                .and_then(|v| v.as_u64())
                .unwrap_or(20)
                .min(25);
            let req = UniversalScoreBatchRequest {
                complex_id,
                items,
                affinity,
                ..Default::default()
            };

            let job = match broker.create_job("score_batch", None).await {
                CreateJobOutcome::Created(j) => j,
                CreateJobOutcome::Existing(existing) => {
                    return Ok(broker.format_job_response(&existing, 0, 10))
                }
                CreateJobOutcome::TooManyRunning => return Err(AgentBroker::too_many_jobs_error()),
            };
            let core = Arc::clone(&broker.core);
            let job_bg = Arc::clone(&job);
            let ui_relay = Arc::clone(&broker.ui_relay);
            tokio::spawn(async move {
                let core_run = Arc::clone(&core);
                let res = tokio::task::spawn_blocking(move || core_run.run_universal_score_batch(req)).await;
                match res {
                    Ok(Ok(report)) => {
                        core.append_provenance(
                            ProvenanceActor::Agent,
                            "kite_affinity_score_batch",
                            json!({
                                "batch_id": report.batch_id,
                                "completed_items": report.completed_items,
                                "failed_items": report.failed_items,
                            }),
                            None,
                            None,
                            None,
                        );
                        ui_relay.notify_ui("sync_universal_score_batch", json!({ "report": &report }));
                        job_bg.finish_completed(AgentJobPayload::UniversalBatch(Box::new(report)));
                    }
                    Ok(Err(err)) => {
                        job_bg.finish_failed(err.to_structured_error());
                    }
                    Err(je) => {
                        job_bg.finish_failed(StructuredError {
                            code: kite_proto::KiteErrorCode::InternalError,
                            message: format!("Universal score-batch worker failed: {je}"),
                            field: None,
                            detail: None,
                        });
                    }
                }
                job_bg.notify.notify_waiters();
            });
            broker.wait_for_job(&job, wait_secs).await;
            Ok(broker.format_job_response(&job, 0, 10))
        }
        "apex_support" => {
            let complex_id = req_str(&args, "complex_id")?.to_string();
            let ligand_id = arg_str(&args, "ligand_id").map(str::to_string);
            let gbox = resolve_box_or_auto(broker, &args, &complex_id)?;
            let affinity = parse_and_validate_affinity(args.get("affinity"), &roots)?
                .unwrap_or(AffinityConfig {
                    enabled: true,
                    ..AffinityConfig::default()
                });
            let mut weights_path = validate_agent_weights(arg_str(&args, "weights_path"), &roots)?;
            if weights_path.is_none() {
                weights_path = affinity.weights_path.clone();
            }
            let seed = args.get("seed").and_then(|v| v.as_u64());
            let rescore_with_affinity = args
                .get("rescore_with_affinity")
                .and_then(|v| v.as_bool())
                .unwrap_or(true);
            let wait_secs = args
                .get("wait_secs")
                .and_then(|v| v.as_u64())
                .unwrap_or(20)
                .min(25);
            let req = ApexSupportRequest {
                complex_id,
                ligand_id,
                grid_box: gbox,
                seed,
                weights_path,
                rescore_with_affinity,
                affinity,
                prep: Default::default(),
                kite_bin_path: None,
                runtime: None,
            };

            let job = match broker.create_job("apex_support", None).await {
                CreateJobOutcome::Created(j) => j,
                CreateJobOutcome::Existing(existing) => {
                    return Ok(broker.format_job_response(&existing, 0, 5))
                }
                CreateJobOutcome::TooManyRunning => return Err(AgentBroker::too_many_jobs_error()),
            };
            let core = Arc::clone(&broker.core);
            let job_bg = Arc::clone(&job);
            let ui_relay = Arc::clone(&broker.ui_relay);
            tokio::spawn(async move {
                let core_run = Arc::clone(&core);
                let res = tokio::task::spawn_blocking(move || core_run.run_apex_support(req)).await;
                match res {
                    Ok(Ok(report)) => {
                        core.append_provenance(
                            ProvenanceActor::Agent,
                            "kite_affinity_apex_support",
                            json!({
                                "run_id": report.updated_run.run_id,
                                "exported_pose_count": report.exported_pose_count,
                                "wall_s": report.wall_s_in_process,
                            }),
                            None,
                            None,
                            None,
                        );
                        ui_relay.notify_ui(
                            "sync_docking_result",
                            json!({ "result": &report.updated_run, "select_best_pose": true }),
                        );
                        job_bg.finish_completed(AgentJobPayload::Dock(Box::new(report.updated_run)));
                    }
                    Ok(Err(err)) => {
                        job_bg.finish_failed(err.to_structured_error());
                    }
                    Err(je) => {
                        job_bg.finish_failed(StructuredError {
                            code: kite_proto::KiteErrorCode::InternalError,
                            message: format!("Apex-support worker failed: {je}"),
                            field: None,
                            detail: None,
                        });
                    }
                }
                job_bg.notify.notify_waiters();
            });
            broker.wait_for_job(&job, wait_secs).await;
            Ok(broker.format_job_response(&job, 0, 5))
        }
        "run_docker" => {
            let complex_id = req_str(&args, "complex_id")?.to_string();
            let ligand_id = arg_str(&args, "ligand_id").map(str::to_string);
            let gbox = resolve_box_or_auto(broker, &args, &complex_id)?;
            let driver = match arg_str(&args, "driver").unwrap_or("vina") {
                "vina" => ExternalDockerDriver::Vina,
                "qvina2" => ExternalDockerDriver::Qvina2,
                "smina" => ExternalDockerDriver::Smina,
                "gnina" => ExternalDockerDriver::Gnina,
                "kite" => ExternalDockerDriver::Kite,
                other => {
                    return Err(bad_req(
                        "driver",
                        format!("Agent tokens only permit preset drivers (vina|qvina2|smina|gnina|kite), got '{other}'"),
                    ))
                }
            };
            let mut affinity = parse_and_validate_affinity(args.get("affinity"), &roots)?
                .unwrap_or(AffinityConfig {
                    enabled: true,
                    ..AffinityConfig::default()
                });
            if let Some(w) = validate_agent_weights(arg_str(&args, "weights_path"), &roots)? {
                affinity.weights_path = Some(w);
            }
            let wait_secs = args
                .get("wait_secs")
                .and_then(|v| v.as_u64())
                .unwrap_or(20)
                .min(25);
            let req = RunExternalDockerAffinityRequest {
                complex_id,
                ligand_id,
                grid_box: gbox,
                driver,
                custom_template: None,
                docker_bin_path: None,
                extra_docker_args: Vec::new(),
                affinity,
                prep: Default::default(),
                kite_bin_path: None,
                runtime: None,
            };

            let job = match broker.create_job("run_docker", None).await {
                CreateJobOutcome::Created(j) => j,
                CreateJobOutcome::Existing(existing) => {
                    return Ok(broker.format_job_response(&existing, 0, 5))
                }
                CreateJobOutcome::TooManyRunning => return Err(AgentBroker::too_many_jobs_error()),
            };
            let core = Arc::clone(&broker.core);
            let job_bg = Arc::clone(&job);
            let ui_relay = Arc::clone(&broker.ui_relay);
            tokio::spawn(async move {
                let core_run = Arc::clone(&core);
                let res = tokio::task::spawn_blocking(move || {
                    core_run.run_external_docker_affinity(req)
                })
                .await;
                match res {
                    Ok(Ok(report)) => {
                        core.append_provenance(
                            ProvenanceActor::Agent,
                            "kite_affinity_run_docker",
                            json!({
                                "run_id": report.updated_run.run_id,
                                "docker_command": report.docker_command,
                                "docker_elapsed_s": report.docker_elapsed_s,
                            }),
                            None,
                            None,
                            None,
                        );
                        ui_relay.notify_ui(
                            "sync_docking_result",
                            json!({ "result": &report.updated_run, "select_best_pose": true }),
                        );
                        job_bg.finish_completed(AgentJobPayload::Dock(Box::new(report.updated_run)));
                    }
                    Ok(Err(err)) => {
                        job_bg.finish_failed(err.to_structured_error());
                    }
                    Err(je) => {
                        job_bg.finish_failed(StructuredError {
                            code: kite_proto::KiteErrorCode::InternalError,
                            message: format!("External docker affinity worker failed: {je}"),
                            field: None,
                            detail: None,
                        });
                    }
                }
                job_bg.notify.notify_waiters();
            });
            broker.wait_for_job(&job, wait_secs).await;
            Ok(broker.format_job_response(&job, 0, 5))
        }
        other => Err(bad_req(
            "action",
            format!("Unsupported kite_affinity action '{other}'"),
        )),
    }
}
