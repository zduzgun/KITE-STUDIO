//! MD trajectory, live workbench UI view patch, rendering, and artifact export agent tools.

use std::sync::Arc;
use std::time::Duration;

use axum::http::StatusCode;
use kite_proto::{
    BatchExportFormat, KiteErrorCode, KiteViewPatch, MdAlignMode, MdAnalysisReport,
    MdAnalyzeRequest, MdExportKind, MdOpenRequest, ProvenanceActor, StructuredError,
};
use kite_studio_core::{decode_base64_standard, CoreError};
use serde_json::{json, Value};
use tokio::sync::oneshot;

use crate::agent::convert::{contains_forbidden_override_keys, forbidden_override_response};
use crate::agent::jobs::{AgentJobPayload, CreateJobOutcome};
use crate::agent::{
    arg_str, bad_req, core_err_pair, req_str, validate_allowed_read_path, write_managed_artifact,
    AgentBroker, MAX_AGENT_TEXT_FILE_BYTES, MAX_AGENT_TRAJECTORY_BYTES,
};

pub(crate) async fn tool_md(
    broker: &AgentBroker,
    args: Value,
) -> Result<Value, (StatusCode, StructuredError)> {
    let action = req_str(&args, "action")?.to_string();
    let roots = broker.allowed_roots();

    match action.as_str() {
        "open" => {
            let top_raw = req_str(&args, "topology_path")?;
            let canon_top = validate_allowed_read_path(
                top_raw,
                &["gro", "pdb", "cif", "mmcif"],
                MAX_AGENT_TEXT_FILE_BYTES,
                &roots,
            )
            .map_err(|e| (StatusCode::FORBIDDEN, e))?;
            let traj_canon = if let Some(traj_raw) = arg_str(&args, "trajectory_path") {
                Some(
                    validate_allowed_read_path(
                        traj_raw,
                        &["xtc", "dcd", "pdb"],
                        MAX_AGENT_TRAJECTORY_BYTES,
                        &roots,
                    )
                    .map_err(|e| (StatusCode::FORBIDDEN, e))?
                    .to_string_lossy()
                    .to_string(),
                )
            } else {
                None
            };
            let req = MdOpenRequest {
                topology_path: canon_top.to_string_lossy().to_string(),
                trajectory_path: traj_canon,
                strip_solvent: args
                    .get("strip_solvent")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true),
                ligand_res: arg_str(&args, "ligand_res").map(|s| s.to_string()),
                keep_pocket_waters_angstrom: args
                    .get("keep_pocket_waters_angstrom")
                    .and_then(|v| v.as_f64())
                    .map(|v| v as f32),
            };
            let core = Arc::clone(&broker.core);
            let summary = tokio::task::spawn_blocking(move || core.open_md_session(req))
                .await
                .map_err(|e| {
                    (
                        StatusCode::INTERNAL_SERVER_ERROR,
                        StructuredError {
                            code: KiteErrorCode::InternalError,
                            message: format!("md open join error: {e}"),
                            field: None,
                            detail: None,
                        },
                    )
                })?
                .map_err(core_err_pair)?;

            broker.core.append_provenance(
                ProvenanceActor::Agent,
                "kite_md_open",
                json!({ "session_id": summary.session_id, "frames": summary.frame_count }),
                None,
                None,
                None,
            );
            broker
                .ui_relay
                .notify_ui("sync_md_session", json!({ "summary": summary }));
            Ok(serde_json::to_value(summary).unwrap_or_else(|_| json!({})))
        }
        "analyze" => {
            let session_id = req_str(&args, "session_id")?.to_string();
            let align_mode = match arg_str(&args, "align_mode").unwrap_or("backbone") {
                "ca" => MdAlignMode::Ca,
                "backbone" => MdAlignMode::Backbone,
                "none" => MdAlignMode::None,
                other => {
                    return Err(bad_req(
                        "align_mode",
                        format!("Unsupported align_mode '{other}'"),
                    ))
                }
            };
            let wait_secs = args
                .get("wait_secs")
                .and_then(|v| v.as_u64())
                .unwrap_or(15)
                .min(25);
            let parse_opt_usize = |key: &str, default_val: Option<usize>| -> Result<Option<usize>, _> {
                match args.get(key) {
                    None | Some(serde_json::Value::Null) => Ok(default_val),
                    Some(v) => v
                        .as_u64()
                        .map(|n| Some(n as usize))
                        .ok_or_else(|| bad_req(key, format!("{key} must be a non-negative integer (got {v})"))),
                }
            };
            let parse_opt_f32 = |key: &str, default_val: f32| -> Result<f32, _> {
                match args.get(key) {
                    None | Some(serde_json::Value::Null) => Ok(default_val),
                    Some(v) => v
                        .as_f64()
                        .filter(|x| x.is_finite())
                        .map(|x| x as f32)
                        .ok_or_else(|| bad_req(key, format!("{key} must be a finite number (got {v})"))),
                }
            };
            let req = MdAnalyzeRequest {
                session_id: session_id.clone(),
                align_mode,
                reference_frame: parse_opt_usize("reference_frame", Some(0))?.unwrap_or(0),
                stride: parse_opt_usize("stride", Some(1))?.unwrap_or(1),
                start_frame: parse_opt_usize("start_frame", Some(0))?.unwrap_or(0),
                end_frame: parse_opt_usize("end_frame", None)?,
                compute_sasa: args
                    .get("compute_sasa")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(true),
                sasa_max_samples: parse_opt_usize("sasa_max_samples", Some(40))?.unwrap_or(40),
                hbond_cutoff_angstrom: parse_opt_f32("hbond_cutoff_angstrom", 3.5)?,
                metal_cutoff_angstrom: parse_opt_f32("metal_cutoff_angstrom", 2.8)?,
                cluster_cutoff_angstrom: parse_opt_f32("cluster_cutoff_angstrom", 1.5)?,
                fel_temperature_k: parse_opt_f32("fel_temperature_k", 300.0)?,
                ..Default::default()
            };

            let job = match broker.create_job("md_analyze", None).await {
                CreateJobOutcome::Created(j) => j,
                CreateJobOutcome::Existing(j) => j,
                CreateJobOutcome::TooManyRunning => return Err(AgentBroker::too_many_jobs_error()),
            };
            let core = Arc::clone(&broker.core);
            let job_bg = Arc::clone(&job);
            let md_reports_arc = Arc::clone(&broker.md_reports);
            let (tx, mut rx) = oneshot::channel::<Result<MdAnalysisReport, CoreError>>();
            tokio::spawn(async move {
                let res = tokio::task::spawn_blocking(move || core.analyze_md_trajectory(req)).await;
                let mapped = match res {
                    Ok(r) => r,
                    Err(e) => Err(CoreError::InvalidMdInput(format!("MD analyze join error: {e}"))),
                };
                let _ = tx.send(mapped);
            });
            if wait_secs > 0 {
                if let Ok(Ok(res)) =
                    tokio::time::timeout(Duration::from_secs(wait_secs), &mut rx).await
                {
                    match res {
                        Ok(report) => {
                            let sid = report.session_id.clone();
                            broker.core.append_provenance(
                                ProvenanceActor::Agent,
                                "kite_md_analyze",
                                json!({ "session_id": sid, "analyzed_frames": report.analyzed_frames }),
                                None,
                                None,
                                Some(json!({ "mean_backbone_rmsd_angstrom": report.mean_backbone_rmsd_angstrom })),
                            );
                            if let Ok(mut g) = md_reports_arc.write() {
                                g.insert(sid.clone(), report);
                            }
                            job.finish_completed(AgentJobPayload::MdAnalyze(sid));
                            return Ok(broker.format_job_response(&job, 0, 10));
                        }
                        Err(err) => {
                            let (status, se) = core_err_pair(err);
                            job.finish_failed(se.clone());
                            return Err((status, se));
                        }
                    }
                }
            }
            let core_fin = Arc::clone(&broker.core);
            tokio::spawn(async move {
                match rx.await {
                    Ok(Ok(report)) => {
                        let sid = report.session_id.clone();
                        core_fin.append_provenance(
                            ProvenanceActor::Agent,
                            "kite_md_analyze",
                            json!({ "session_id": sid, "analyzed_frames": report.analyzed_frames }),
                            None,
                            None,
                            Some(json!({ "mean_backbone_rmsd_angstrom": report.mean_backbone_rmsd_angstrom })),
                        );
                        if let Ok(mut g) = md_reports_arc.write() {
                            g.insert(sid.clone(), report);
                        }
                        job_bg.finish_completed(AgentJobPayload::MdAnalyze(sid));
                    }
                    Ok(Err(err)) => {
                        job_bg.finish_failed(err.to_structured_error());
                    }
                    Err(_) => {
                        job_bg.finish_failed(StructuredError {
                            code: KiteErrorCode::InternalError,
                            message: "MD analyze worker dropped".to_string(),
                            field: None,
                            detail: None,
                        });
                    }
                }
                job_bg.notify.notify_waiters();
            });
            Ok(broker.format_job_response(&job, 0, 10))
        }
        "seek" => {
            let session_id = req_str(&args, "session_id")?.to_string();
            let frame_index = args
                .get("frame_index")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as usize;
            let align_mode = match arg_str(&args, "align_mode").unwrap_or("backbone") {
                "ca" => MdAlignMode::Ca,
                "backbone" => MdAlignMode::Backbone,
                "none" => MdAlignMode::None,
                other => {
                    return Err(bad_req(
                        "align_mode",
                        format!("Unsupported align_mode '{other}'"),
                    ))
                }
            };
            let core = Arc::clone(&broker.core);
            let sid = session_id.clone();
            let pkt = tokio::task::spawn_blocking(move || {
                core.read_md_frame(&sid, frame_index, align_mode, 1)
            })
            .await
            .map_err(|e| {
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    StructuredError {
                        code: KiteErrorCode::InternalError,
                        message: format!("md seek join error: {e}"),
                        field: None,
                        detail: None,
                    },
                )
            })?
            .map_err(core_err_pair)?;
            let synced = broker.ui_relay.notify_ui(
                "seek_md_frame",
                json!({ "session_id": session_id, "frame_index": frame_index }),
            );
            Ok(json!({
                "session_id": session_id,
                "frame_index": frame_index,
                "packet_bytes": pkt.len(),
                "synced_to_ui": synced,
            }))
        }
        "snapshot" => {
            let session_id = req_str(&args, "session_id")?.to_string();
            let frame_index = args
                .get("frame_index")
                .and_then(|v| v.as_u64())
                .unwrap_or(0) as usize;
            let align_mode = match arg_str(&args, "align_mode").unwrap_or("backbone") {
                "ca" => MdAlignMode::Ca,
                "backbone" => MdAlignMode::Backbone,
                "none" => MdAlignMode::None,
                other => {
                    return Err(bad_req(
                        "align_mode",
                        format!("Unsupported align_mode '{other}'"),
                    ))
                }
            };
            let core = Arc::clone(&broker.core);
            let sid = session_id.clone();
            let summary = tokio::task::spawn_blocking(move || {
                core.snapshot_md_frame_to_complex(&sid, frame_index, align_mode)
            })
            .await
            .map_err(|e| {
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    StructuredError {
                        code: KiteErrorCode::InternalError,
                        message: format!("md snapshot join error: {e}"),
                        field: None,
                        detail: None,
                    },
                )
            })?
            .map_err(core_err_pair)?;
            broker.ui_relay.notify_ui(
                "sync_complex",
                json!({ "complex_id": summary.id, "select": false }),
            );
            Ok(json!({
                "session_id": session_id,
                "frame_index": frame_index,
                "complex_id": summary.id,
                "protein_atoms": summary.protein_atom_count,
                "ligand_atoms": summary.ligand_atom_count,
            }))
        }
        "close" => {
            let session_id = req_str(&args, "session_id")?.to_string();
            let closed = broker
                .core
                .close_md_session(&session_id)
                .map_err(core_err_pair)?;
            Ok(json!({ "session_id": session_id, "closed": closed }))
        }
        other => Err(bad_req("action", format!("Unsupported md action '{other}'"))),
    }
}

pub(crate) async fn tool_view(
    broker: &AgentBroker,
    args: Value,
) -> Result<Value, (StatusCode, StructuredError)> {
    let patch: KiteViewPatch = serde_json::from_value(args)
        .map_err(|e| bad_req("patch", format!("Invalid KiteViewPatch: {e}")))?;
    let expected_window = patch.window_id.clone();
    let expected_rev = patch.expected_revision;
    let provenance_payload = serde_json::to_value(&patch).unwrap_or_else(|_| json!({}));
    let mut ui_payload = provenance_payload.clone();

    if let Some(rid) = patch.run_id {
        let stored = broker
            .core
            .get_docking_run(rid)
            .ok_or_else(|| bad_req("run_id", format!("Docking run {rid} not found in RunStore")))?;
        if let Some(obj) = ui_payload.as_object_mut() {
            if let Ok(run_val) = serde_json::to_value(&stored.result) {
                obj.insert("docking_result".to_string(), run_val);
            }
        }
    }

    let (ui_revision, data) = broker
        .ui_relay
        .call_ui(
            expected_window.as_deref(),
            expected_rev,
            "apply_view",
            ui_payload,
            Duration::from_secs(15),
        )
        .await
        .map_err(|err| {
            let status = match err.code {
                KiteErrorCode::RevisionConflict => StatusCode::CONFLICT,
                KiteErrorCode::RequiresLiveWindow => StatusCode::PRECONDITION_REQUIRED,
                KiteErrorCode::SessionLost => StatusCode::GONE,
                _ => StatusCode::BAD_REQUEST,
            };
            (status, err)
        })?;

    broker.core.append_provenance(
        ProvenanceActor::Agent,
        "kite_view",
        provenance_payload,
        None,
        None,
        Some(json!({ "ui_revision": ui_revision })),
    );

    Ok(json!({
        "applied": true,
        "ui_revision": ui_revision,
        "state": data,
    }))
}

// Check the PNG header, not just the frontend's requested canvas size. Old clients
// returned a preview after 16 samples even when the request specified more.
fn verified_studio_export(
    data: &Value,
    png: &[u8],
    width: u32,
    height: u32,
    samples: u32,
) -> bool {
    png.starts_with(b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR")
        && png.get(16..20) == Some(width.to_be_bytes().as_slice())
        && png.get(20..24) == Some(height.to_be_bytes().as_slice())
        && data["render_backend"] == "webgpu"
        && data["width"] == width
        && data["height"] == height
        && data["sample_counts"]["min"] == samples
        && data["sample_counts"]["max"] == samples
}

pub(crate) async fn tool_render(
    broker: &AgentBroker,
    args: Value,
) -> Result<Value, (StatusCode, StructuredError)> {
    if let Some(forbidden) = contains_forbidden_override_keys(&args) {
        return Err(forbidden_override_response(forbidden));
    }
    const ALLOWED_KEYS: &[&str] = &[
        "complex_id",
        "backend",
        "preset",
        "width",
        "height",
        "samples",
        "name",
        "wait_secs",
    ];
    match &args {
        Value::Null => {}
        Value::Object(map) => {
            for key in map.keys() {
                if !ALLOWED_KEYS.contains(&key.as_str()) {
                    let msg = if key == "engine" {
                        "Unknown parameter 'engine'; use 'backend' (studio_webgpu, workbench_capture, blender_cycles, or blender_eevee).".to_string()
                    } else {
                        format!(
                            "Unknown parameter '{key}' for kite_render. Allowed parameters: {}.",
                            ALLOWED_KEYS.join(", ")
                        )
                    };
                    return Err(bad_req(key, msg));
                }
            }
        }
        _ => {
            return Err(bad_req(
                "arguments",
                "kite_render arguments must be a JSON object.",
            ));
        }
    }
    if let Some(raw_backend) = args.get("backend") {
        if !raw_backend.is_null() && raw_backend.as_str().is_none() {
            return Err(bad_req(
                "backend",
                "Expected a string render backend (studio_webgpu, workbench_capture, blender_cycles, or blender_eevee).",
            ));
        }
    }
    let backend = arg_str(&args, "backend")
        .unwrap_or("studio_webgpu")
        .to_string();
    if !matches!(
        backend.as_str(),
        "studio_webgpu" | "workbench_capture" | "blender_cycles" | "blender_eevee"
    ) {
        return Err(bad_req(
            "backend",
            format!("Unsupported render backend '{backend}'"),
        ));
    }
    let dimension = |field: &str, default: u32, min: u32, max: u32| match args.get(field) {
        None => Ok(default),
        Some(value) => value
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .filter(|n| (min..=max).contains(n))
            .ok_or_else(|| bad_req(field, format!("Expected an integer from {min} to {max}."))),
    };
    let width = dimension("width", 1440, 256, 3840)?;
    let height = dimension("height", 1080, 256, 2160)?;
    let samples = dimension("samples", 96, 1, 512)?;
    let complex_id = arg_str(&args, "complex_id").map(|s| s.to_string());
    let preset = arg_str(&args, "preset").map(|s| s.to_string());
    let name = arg_str(&args, "name").map(|s| s.to_string());

    let (_rev, data) = broker
        .ui_relay
        .call_ui(
            None,
            None,
            "render_figure",
            json!({
                "backend": backend,
                "complex_id": complex_id,
                "preset": preset,
                "width": width,
                "height": height,
                "samples": samples,
            }),
            // The WebGPU exporter allows 240 s for tracing, plus scene setup, PNG and IPC.
            Duration::from_secs(if backend == "studio_webgpu" { 300 } else { 24 }),
        )
        .await
        .map_err(|err| {
            let status = match err.code {
                KiteErrorCode::RequiresLiveWindow => StatusCode::PRECONDITION_REQUIRED,
                KiteErrorCode::SessionLost => StatusCode::GONE,
                _ => StatusCode::BAD_REQUEST,
            };
            (status, err)
        })?;

    let b64 = data
        .as_ref()
        .and_then(|d| d.get("png_base64"))
        .and_then(|v| v.as_str())
        .ok_or_else(|| {
            (
                StatusCode::INTERNAL_SERVER_ERROR,
                StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: "Live window render_figure did not return png_base64.".to_string(),
                    field: None,
                    detail: None,
                },
            )
        })?;
    let png_bytes = decode_base64_standard(b64).map_err(core_err_pair)?;
    let studio = backend == "studio_webgpu";
    let details = data.as_ref().expect("render response contains png_base64");
    if studio && !verified_studio_export(details, &png_bytes, width, height, samples) {
        return Err((
            StatusCode::BAD_GATEWAY,
            StructuredError {
                code: KiteErrorCode::InternalError,
                message: format!(
                    "Cannot verify WebGPU PNG at {width}x{height} and {samples} spp. Check the connected Studio version."
                ),
                field: None,
                detail: None,
            },
        ));
    }
    let out_w = data
        .as_ref()
        .and_then(|d| d.get("width"))
        .and_then(|v| v.as_u64())
        .map(|n| n as u32)
        .unwrap_or(width);
    let out_h = data
        .as_ref()
        .and_then(|d| d.get("height"))
        .and_then(|v| v.as_u64())
        .map(|n| n as u32)
        .unwrap_or(height);

    let artifact_dir = broker.artifact_dir();
    let artifact = write_managed_artifact(
        &artifact_dir,
        "render_png",
        name.as_deref().or(Some(&backend)),
        "png",
        "image/png",
        &png_bytes,
        Some((out_w, out_h)),
    )
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    broker.core.append_provenance(
        ProvenanceActor::Agent,
        "kite_render",
        json!({ "backend": backend, "preset": preset, "width": out_w, "height": out_h, "samples": samples }),
        None,
        Some(artifact.sha256.clone()),
        Some(json!({ "bytes": artifact.bytes, "sample_counts": details.get("sample_counts") })),
    );

    let mut response = json!({
        "status": "completed",
        "backend": backend,
        "artifact": artifact,
    });
    if studio {
        for key in ["render_backend", "sample_counts", "render_ms"] {
            response[key] = details[key].clone();
        }
    }
    Ok(response)
}

pub(crate) async fn tool_export(
    broker: &AgentBroker,
    args: Value,
) -> Result<Value, (StatusCode, StructuredError)> {
    let kind = req_str(&args, "kind")?.to_string();
    let name = arg_str(&args, "name").map(|s| s.to_string());
    let complex_id = arg_str(&args, "complex_id").map(|s| s.to_string());
    let run_id = args
        .get("run_id")
        .and_then(|v| v.as_u64())
        .and_then(|n| u32::try_from(n).ok());
    let pose_id = args
        .get("pose_id")
        .and_then(|v| v.as_u64())
        .and_then(|n| u32::try_from(n).ok());
    let batch_id = arg_str(&args, "batch_id").map(|s| s.to_string());
    let matrix_id = arg_str(&args, "matrix_id").map(|s| s.to_string());
    let session_id = arg_str(&args, "session_id").map(|s| s.to_string());
    let theme = arg_str(&args, "theme").map(|s| s.to_string());
    let artifact_dir = broker.artifact_dir();

    let (ext, mime, bytes): (&'static str, &'static str, Vec<u8>) = match kind.as_str() {
        "diagram_2d_svg" => {
            let cid = complex_id
                .clone()
                .ok_or_else(|| bad_req("complex_id", "Missing complex_id"))?;
            let core = Arc::clone(&broker.core);
            let cid_clone = cid.clone();
            let report = tokio::task::spawn_blocking(move || {
                core.interaction_diagram_2d_for_run_pose(&cid_clone, run_id, pose_id)
            })
            .await
            .map_err(|e| {
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    StructuredError {
                        code: KiteErrorCode::InternalError,
                        message: format!("diagram_2d_svg join error: {e}"),
                        field: None,
                        detail: None,
                    },
                )
            })?
            .map_err(core_err_pair)?;
            let (_rev, data) = broker
                .ui_relay
                .call_ui(
                    None,
                    None,
                    "export_diagram_2d_svg",
                    json!({
                        "complex_id": cid,
                        "run_id": run_id,
                        "pose_id": pose_id,
                        "theme": theme,
                        "diagram_report": report,
                    }),
                    Duration::from_secs(15),
                )
                .await
                .map_err(|err| {
                    let status = match err.code {
                        KiteErrorCode::RequiresLiveWindow => StatusCode::PRECONDITION_REQUIRED,
                        _ => StatusCode::BAD_REQUEST,
                    };
                    (status, err)
                })?;
            let svg = data
                .as_ref()
                .and_then(|d| d.get("svg"))
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| s.starts_with("<svg"))
                .ok_or_else(|| bad_req("diagram_2d_svg", "Live UI did not return a valid <svg> document"))?;
            ("svg", "image/svg+xml", svg.as_bytes().to_vec())
        }
        "diagram_2d_json" => {
            let cid = complex_id
                .clone()
                .ok_or_else(|| bad_req("complex_id", "Missing complex_id"))?;
            let core = Arc::clone(&broker.core);
            let report = tokio::task::spawn_blocking(move || {
                core.interaction_diagram_2d_for_run_pose(&cid, run_id, pose_id)
            })
            .await
            .map_err(|e| {
                (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    StructuredError {
                        code: KiteErrorCode::InternalError,
                        message: format!("diagram_2d_json join error: {e}"),
                        field: None,
                        detail: None,
                    },
                )
            })?
            .map_err(core_err_pair)?;
            let txt = serde_json::to_string_pretty(&report).unwrap_or_default();
            ("json", "application/json", txt.into_bytes())
        }
        "poses_sdf" | "poses_pdbqt" => {
            let rid = run_id
                .ok_or_else(|| bad_req("run_id", "Missing run_id for pose artifact export"))?;
            let stored = broker
                .core
                .get_docking_run(rid)
                .ok_or_else(|| bad_req("run_id", format!("Run {rid} not found")))?;
            let arts = stored.result.artifacts.as_ref().ok_or_else(|| {
                bad_req("run_id", "Stored docking run did not record text artifacts")
            })?;
            if kind == "poses_sdf" {
                let txt = arts
                    .poses_sdf
                    .as_ref()
                    .ok_or_else(|| bad_req("kind", "No poses_sdf artifact on this run"))?;
                ("sdf", "chemical/x-mdl-sdfile", txt.as_bytes().to_vec())
            } else {
                let txt = arts
                    .poses_pdbqt
                    .as_ref()
                    .ok_or_else(|| bad_req("kind", "No poses_pdbqt artifact on this run"))?;
                ("pdbqt", "chemical/x-pdbqt", txt.as_bytes().to_vec())
            }
        }
        "batch_csv" | "affinity_csv" | "batch_xlsx" => {
            let bid = batch_id
                .clone()
                .ok_or_else(|| bad_req("batch_id", "Missing batch_id"))?;
            let fmt = match kind.as_str() {
                "batch_xlsx" => BatchExportFormat::Xlsx,
                "affinity_csv" => BatchExportFormat::AffinityCsv,
                _ => BatchExportFormat::Csv,
            };
            let (_, mime_s, data) = broker
                .core
                .export_batch_results(&bid, fmt)
                .map_err(core_err_pair)?;
            let ext = if kind == "batch_xlsx" { "xlsx" } else { "csv" };
            let mime_static = if kind == "batch_xlsx" {
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            } else {
                let _ = mime_s;
                "text/csv; charset=utf-8"
            };
            (ext, mime_static, data)
        }
        "matrix_csv" | "matrix_xlsx" => {
            let mid = matrix_id
                .clone()
                .or_else(|| batch_id.clone())
                .ok_or_else(|| bad_req("matrix_id", "Missing matrix_id"))?;
            let fmt = if kind == "matrix_xlsx" {
                BatchExportFormat::Xlsx
            } else {
                BatchExportFormat::Csv
            };
            let (_, mime_s, data) = broker
                .core
                .export_multi_protein_results(&mid, fmt)
                .map_err(core_err_pair)?;
            let ext = if kind == "matrix_xlsx" { "xlsx" } else { "csv" };
            let mime_static = if kind == "matrix_xlsx" {
                "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            } else {
                let _ = mime_s;
                "text/csv; charset=utf-8"
            };
            (ext, mime_static, data)
        }
        "box_json" | "config_txt" => {
            let cid = complex_id
                .clone()
                .ok_or_else(|| bad_req("complex_id", "Missing complex_id"))?;
            let gbox = match broker.core.get_cached_grid_box(&cid) {
                Some(b) => b,
                None => broker
                    .core
                    .auto_grid_box(&cid, 4.0)
                    .map_err(core_err_pair)?,
            };
            if kind == "box_json" {
                let txt = serde_json::to_string_pretty(&json!({
                    "center_A": gbox.center,
                    "size_A": gbox.size,
                }))
                .unwrap_or_default();
                ("json", "application/json", txt.into_bytes())
            } else {
                let txt = format!(
                    "center_x = {:.3}\ncenter_y = {:.3}\ncenter_z = {:.3}\nsize_x = {:.3}\nsize_y = {:.3}\nsize_z = {:.3}\n",
                    gbox.center[0], gbox.center[1], gbox.center[2],
                    gbox.size[0], gbox.size[1], gbox.size[2]
                );
                ("txt", "text/plain; charset=utf-8", txt.into_bytes())
            }
        }
        "md_timeseries_csv" | "md_rmsf_csv" | "md_contacts_csv" => {
            let sid = session_id
                .clone()
                .ok_or_else(|| bad_req("session_id", "Missing session_id"))?;
            let md_kind = match kind.as_str() {
                "md_timeseries_csv" => MdExportKind::TimeSeries,
                "md_rmsf_csv" => MdExportKind::Rmsf,
                _ => MdExportKind::Contacts,
            };
            let (_, _, data) = broker
                .core
                .export_md_csv(&sid, md_kind)
                .map_err(core_err_pair)?;
            ("csv", "text/csv; charset=utf-8", data)
        }
        "recipe_jsonl" => {
            let jsonl = broker.core.export_provenance_jsonl();
            ("jsonl", "application/x-ndjson", jsonl.into_bytes())
        }
        other => return Err(bad_req("kind", format!("Unsupported export kind '{other}'"))),
    };

    let artifact = write_managed_artifact(
        &artifact_dir,
        &kind,
        name.as_deref(),
        ext,
        mime,
        &bytes,
        None,
    )
    .map_err(|e| (StatusCode::INTERNAL_SERVER_ERROR, e))?;

    if kind != "recipe_jsonl" {
        broker.core.append_provenance(
            ProvenanceActor::Agent,
            "kite_export",
            json!({ "kind": kind, "complex_id": complex_id, "run_id": run_id, "batch_id": batch_id, "session_id": session_id }),
            None,
            Some(artifact.sha256.clone()),
            Some(json!({ "bytes": artifact.bytes })),
        );
    }

    Ok(json!({
        "artifact": artifact,
    }))
}

#[cfg(test)]
mod studio_export_tests {
    use super::*;

    #[test]
    fn reject_preview_wrong_header_or_partial_trace() {
        let png = decode_base64_standard(
            include_str!("../../../tests/studio_1440x1080.png.b64").trim(),
        )
        .unwrap();
        let mut ack = json!({
            "render_backend": "webgpu", "width": 1440, "height": 1080,
            "sample_counts": { "min": 192, "max": 192, "avg": 192 }
        });
        let valid = |data: &Value, bytes: &[u8]| {
            verified_studio_export(data, bytes, 1440, 1080, 192)
        };
        assert!(valid(&ack, &png));
        assert!(!valid(&ack, &png[..19]));
        assert!(!valid(&json!({"width": 1440, "height": 1080}), &png));
        let mut viewport = png.clone();
        viewport[16..20].copy_from_slice(&1352_u32.to_be_bytes());
        assert!(!valid(&ack, &viewport));
        ack["sample_counts"]["min"] = json!(16);
        assert!(!valid(&ack, &png));
        ack["sample_counts"]["min"] = json!(192);
        ack["render_backend"] = json!("webgl2");
        assert!(!valid(&ack, &png));
    }
}
