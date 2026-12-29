// SPDX-License-Identifier: Apache-2.0
//! Zero-dependency WebAssembly bridge exposing KITE Studio's compiled Rust scientific core
//! (`kite-proto`, `kite-md`, `kite-studio-core`) directly inside any modern web browser.
//!
//! Architecture:
//! - Molecules, trajectories, density maps, and `.kiteproj` archives stay 100% in browser memory.
//! - Uses a minimal `extern "C"` linear-memory ABI (`kite_alloc` / `kite_dealloc` / `kite_rpc`)
//!   with zero external WASM crates or codegen CLIs, guaranteeing Zero-GPL compliance.

use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

use kite_proto::{
    AffinityValidationRequest, AlanineScanRequest, DensityContourRequest, DensityLoadRequest,
    DockingJobSpec, GridBox, HydroSiteRequest, KiteErrorCode, LigandTargetMode, MdAlignMode,
    MdAnalyzeRequest, MdBindingEnergyRequest, MdComparisonRequest, MdCrypticPocketRequest,
    MdEnsembleExportRequest, MdExportKind, MdGeometrySeriesRequest, MdThermodynamicsRequest,
    MdUploadRequest, MeasureGeometryRequest, MedChemAnalyzeRequest, MolecularSurfaceRequest,
    MultiProteinBatchSpec, PharmacophoreExtractRequest, PharmacophoreScreenRequest,
    PocketDiscoveryRequest, PointMutationRequest, PoseComparisonRequest, PoseStrainRequest,
    PrepConfig, ProjectSaveRequest, ProtonationSensitivityRequest, RGroupMutateRequest,
    StructuredError, SuperposeRequest, UploadLigandsRequest, UploadReceptorRequest,
};
use kite_studio_core::apex::vina_wasm::{run_wasm_vina_docking, WasmVinaSession};
use kite_studio_core::{CoreError, StudioCore};
use serde::Deserialize;
use serde_json::json;

static CORE: OnceLock<StudioCore> = OnceLock::new();
static LAST_RESULT: OnceLock<Mutex<RpcOutput>> = OnceLock::new();
static ACTIVE_DOCK: OnceLock<Mutex<Option<WasmVinaSession>>> = OnceLock::new();
static NEXT_DOCK_JOB_ID: AtomicU64 = AtomicU64::new(1);

fn active_dock() -> &'static Mutex<Option<WasmVinaSession>> {
    ACTIVE_DOCK.get_or_init(|| Mutex::new(None))
}

#[derive(Default)]
struct RpcOutput {
    json: Vec<u8>,
    bin: Vec<u8>,
}

fn core() -> &'static StudioCore {
    CORE.get_or_init(|| StudioCore::new(PathBuf::from("/virtual-fixtures")))
}

fn last_result() -> &'static Mutex<RpcOutput> {
    LAST_RESULT.get_or_init(|| Mutex::new(RpcOutput::default()))
}

fn err_payload(code: KiteErrorCode, msg: impl Into<String>) -> StructuredError {
    StructuredError {
        code,
        message: msg.into(),
        field: None,
        detail: None,
    }
}

fn parse_req<T: for<'de> Deserialize<'de>>(bytes: &[u8]) -> Result<T, StructuredError> {
    let slice = if bytes.is_empty() { b"{}" } else { bytes };
    serde_json::from_slice(slice).map_err(|e| {
        err_payload(
            KiteErrorCode::InvalidDockingConfig,
            format!("Invalid WASM JSON request payload: {e}"),
        )
    })
}

fn ok_json<T: serde::Serialize>(val: &T) -> Result<(Vec<u8>, Vec<u8>), StructuredError> {
    let json = serde_json::to_vec(val)
        .map_err(|e| err_payload(KiteErrorCode::InternalError, format!("JSON encode error: {e}")))?;
    Ok((json, Vec::new()))
}

fn ok_json_and_bin<T: serde::Serialize>(
    val: &T,
    bin: Vec<u8>,
) -> Result<(Vec<u8>, Vec<u8>), StructuredError> {
    let json = serde_json::to_vec(val)
        .map_err(|e| err_payload(KiteErrorCode::InternalError, format!("JSON encode error: {e}")))?;
    Ok((json, bin))
}

fn map_core(err: CoreError) -> StructuredError {
    err.to_structured_error()
}

#[derive(Deserialize)]
struct ComplexIdReq {
    id: String,
    #[serde(default)]
    request_id: Option<u64>,
}

#[derive(Deserialize)]
struct PrepReq {
    id: String,
    #[serde(default)]
    prep_config: Option<PrepConfig>,
    #[serde(default)]
    grid_box: Option<GridBox>,
}

#[derive(Deserialize)]
struct GridPaddingReq {
    id: String,
    #[serde(default = "default_padding")]
    padding: f32,
}

fn default_padding() -> f32 {
    4.0
}

#[derive(Deserialize)]
struct SetGridBoxReq {
    id: String,
    grid_box: GridBox,
}

#[derive(Deserialize)]
struct AnalyzeWithModeReq {
    id: String,
    #[serde(default)]
    ligand_id: Option<String>,
    #[serde(default)]
    centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default)]
    ligand_target_mode: Option<LigandTargetMode>,
}

#[derive(Deserialize)]
struct RemoveLigandReq {
    ligand_id: String,
}

#[derive(Deserialize)]
struct UploadReceptorRpcReq {
    #[serde(flatten)]
    base: UploadReceptorRequest,
    #[serde(default)]
    preferred_ligand_res: Option<String>,
}

#[derive(Deserialize)]
struct SurfaceRpcReq {
    request: MolecularSurfaceRequest,
    #[serde(default)]
    request_id: Option<u64>,
}

#[derive(Deserialize)]
struct SessionIdReq {
    session_id: String,
}

#[derive(Deserialize)]
struct MdFrameReq {
    session_id: String,
    #[serde(default)]
    frame_index: usize,
    #[serde(default)]
    align_mode: MdAlignMode,
    #[serde(default)]
    smooth_window: usize,
    #[serde(default)]
    reference_frame: Option<usize>,
    #[serde(default)]
    request_id: Option<u64>,
}

#[derive(Deserialize)]
struct MdExportCsvReq {
    session_id: String,
    #[serde(default)]
    kind: MdExportKind,
    #[serde(default)]
    expected_report_revision: Option<u64>,
}

#[derive(Deserialize)]
struct MdSnapshotReq {
    session_id: String,
    #[serde(default)]
    frame_index: usize,
    #[serde(default)]
    align_mode: MdAlignMode,
    #[serde(default)]
    ephemeral: bool,
}

#[derive(Deserialize)]
struct BenchBinaryReq {
    #[serde(default = "default_bench_size")]
    size_bytes: usize,
    #[serde(default)]
    request_id: Option<u64>,
}

#[derive(Deserialize, Default)]
struct DockJobIdReq {
    #[serde(default)]
    job_id: u64,
}

fn default_bench_size() -> usize {
    4 * 1024 * 1024
}

/// Core RPC dispatcher shared between browser WASM exports and native Rust integration tests.
pub fn dispatch_rpc(
    studio: &StudioCore,
    cmd: &str,
    req_json: &[u8],
    bin_bytes: &[u8],
) -> Result<(Vec<u8>, Vec<u8>), StructuredError> {
    match cmd {
        // ── Manifest & Complex Registry ──────────────────────────────────────
        "get_manifest" => ok_json(&studio.runtime_manifest()),
        "list_complexes" => ok_json(&studio.list_complexes()),
        "load_complex_frame" => {
            let r: ComplexIdReq = parse_req(req_json)?;
            let frame = studio
                .load_complex_frame(&r.id, r.request_id.unwrap_or(1))
                .map_err(map_core)?;
            ok_json_and_bin(&json!({ "ok": true, "bytes": frame.len() }), frame)
        }
        "get_raw_pdb_text" => {
            let r: ComplexIdReq = parse_req(req_json)?;
            let text = studio.get_raw_receptor_text(&r.id);
            ok_json(&json!({ "text": text }))
        }
        "upload_receptor" => {
            let r: UploadReceptorRpcReq = parse_req(req_json)?;
            let resp = studio
                .register_receptor_with_preferred_ligand(r.base, r.preferred_ligand_res.as_deref())
                .map_err(map_core)?;
            ok_json(&resp)
        }
        "upload_ligands" => {
            let r: UploadLigandsRequest = parse_req(req_json)?;
            let resp = studio.register_ligands(r).map_err(map_core)?;
            ok_json(&resp)
        }
        "list_ligands" => ok_json(&studio.list_ligands()),
        "remove_ligand" => {
            let r: RemoveLigandReq = parse_req(req_json)?;
            let removed = studio.remove_ligand(&r.ligand_id).map_err(map_core)?;
            ok_json(&json!({ "removed": removed }))
        }
        "clear_ligands" => {
            let cleared = studio.clear_ligands();
            ok_json(&json!({ "cleared": cleared }))
        }
        "reset_workspace" => {
            let epoch = studio.reset_project_workspace().map_err(map_core)?;
            ok_json(&json!({ "epoch": epoch }))
        }
        "generate_3d_conformer" => {
            let r: kite_proto::GenerateConformerRequest = parse_req(req_json)?;
            let resp = studio.generate_3d_conformer(&r).map_err(map_core)?;
            ok_json(&resp)
        }
        "run_kite_script" => {
            let r: kite_proto::KiteScriptRequest = parse_req(req_json)?;
            let rep = studio.run_kite_script(&r);
            ok_json(&rep)
        }

        // ── Receptor Prep & Interactive 3D GridBox ───────────────────────────
        "get_receptor_prep" => {
            let r: PrepReq = parse_req(req_json)?;
            let prep = r.prep_config.unwrap_or_default();
            let rep = studio
                .inspect_receptor_prep_with_config_and_box(&r.id, &prep, r.grid_box.as_ref())
                .map_err(map_core)?;
            ok_json(&rep)
        }
        "auto_grid_box" => {
            let r: GridPaddingReq = parse_req(req_json)?;
            let gb = studio.auto_grid_box(&r.id, r.padding).map_err(map_core)?;
            ok_json(&gb)
        }
        "whole_receptor_grid_box" => {
            let r: GridPaddingReq = parse_req(req_json)?;
            let gb = studio
                .whole_receptor_grid_box(&r.id, r.padding)
                .map_err(map_core)?;
            ok_json(&gb)
        }
        "set_grid_box" => {
            let r: SetGridBoxReq = parse_req(req_json)?;
            let gb = studio.set_grid_box(&r.id, r.grid_box).map_err(map_core)?;
            ok_json(&gb)
        }
        "resolve_campaign" => {
            let r: MultiProteinBatchSpec = parse_req(req_json)?;
            let resp = studio.resolve_campaign(&r).map_err(map_core)?;
            ok_json(&resp)
        }

        // ── Tab 1: Pure-Rust Browser WASM AutoDock Vina / Vinardo Docking ────
        "wasm_dock_start" => {
            let spec: DockingJobSpec = parse_req(req_json)?;
            let job_id = NEXT_DOCK_JOB_ID.fetch_add(1, Ordering::Relaxed);
            let session = WasmVinaSession::start(studio, spec, job_id).map_err(map_core)?;
            let report = session.start_report();
            let mut slot = active_dock()
                .lock()
                .map_err(|_| err_payload(KiteErrorCode::InternalError, "Docking session lock poisoned"))?;
            *slot = Some(session);
            ok_json(&report)
        }
        "wasm_dock_step" => {
            let r: DockJobIdReq = parse_req(req_json).unwrap_or_default();
            let mut slot = active_dock()
                .lock()
                .map_err(|_| err_payload(KiteErrorCode::InternalError, "Docking session lock poisoned"))?;
            let Some(session) = slot.as_mut() else {
                return Err(err_payload(
                    KiteErrorCode::InvalidDockingConfig,
                    format!("No active WASM docking session for job_id {}", r.job_id),
                ));
            };
            let step = session.step_one_run();
            ok_json(&step)
        }
        "wasm_dock_finish" => {
            let r: DockJobIdReq = parse_req(req_json).unwrap_or_default();
            let session = {
                let mut slot = active_dock().lock().map_err(|_| {
                    err_payload(KiteErrorCode::InternalError, "Docking session lock poisoned")
                })?;
                slot.take()
            };
            let Some(session) = session else {
                return Err(err_payload(
                    KiteErrorCode::InvalidDockingConfig,
                    format!("No active WASM docking session to finish (job_id {})", r.job_id),
                ));
            };
            let result = session.finish().map_err(map_core)?;
            ok_json(&result)
        }
        "wasm_dock_cancel" => {
            let mut slot = active_dock()
                .lock()
                .map_err(|_| err_payload(KiteErrorCode::InternalError, "Docking session lock poisoned"))?;
            let cancelled = slot.take().is_some();
            ok_json(&json!({ "cancelled": cancelled }))
        }
        "run_docking" => {
            let spec: DockingJobSpec = parse_req(req_json)?;
            let result = run_wasm_vina_docking(studio, spec).map_err(map_core)?;
            ok_json(&result)
        }

        // ── Tab 2: Analyze & 3D (All 12 Rust Scientific Engines) ─────────────
        "analyze_interactions" => {
            let r: AnalyzeWithModeReq = parse_req(req_json)?;
            let rows = studio
                .analyze_ligand_interactions_with_mode(
                    &r.id,
                    r.ligand_id.as_deref(),
                    r.centered_ligand_coords.as_deref(),
                    r.ligand_target_mode,
                )
                .map_err(map_core)?;
            ok_json(&rows)
        }
        "get_complex_sequence" => {
            let r: AnalyzeWithModeReq = parse_req(req_json)?;
            let seq = studio
                .get_complex_sequence_with_mode(
                    &r.id,
                    r.ligand_id.as_deref(),
                    r.centered_ligand_coords.as_deref(),
                    r.ligand_target_mode,
                )
                .map_err(map_core)?;
            ok_json(&seq)
        }
        "get_interaction_diagram_2d" => {
            let r: AnalyzeWithModeReq = parse_req(req_json)?;
            let diag = studio
                .generate_interaction_diagram_2d_with_mode(
                    &r.id,
                    r.ligand_id.as_deref(),
                    r.centered_ligand_coords.as_deref(),
                    r.ligand_target_mode,
                )
                .map_err(map_core)?;
            ok_json(&diag)
        }
        "measure_geometry" => {
            let r: MeasureGeometryRequest = parse_req(req_json)?;
            let res = studio.measure_geometry(r).map_err(map_core)?;
            ok_json(&res)
        }
        "superpose_complexes" => {
            let r: SuperposeRequest = parse_req(req_json)?;
            let res = studio.superpose_complexes(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "mutate_residue" => {
            let r: PointMutationRequest = parse_req(req_json)?;
            let res = studio.mutate_residue(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "run_alanine_scan" => {
            let r: AlanineScanRequest = parse_req(req_json)?;
            let res = studio.run_alanine_scan(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "discover_pockets" => {
            let r: PocketDiscoveryRequest = parse_req(req_json)?;
            let res = studio.discover_pockets(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "track_md_cryptic_pockets" => {
            let r: MdCrypticPocketRequest = parse_req(req_json)?;
            let res = studio.track_md_cryptic_pockets(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "analyze_medchem" => {
            let r: MedChemAnalyzeRequest = parse_req(req_json)?;
            let res = studio.analyze_medchem(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "mutate_ligand_rgroup" => {
            let r: RGroupMutateRequest = parse_req(req_json)?;
            let res = studio.mutate_ligand_rgroup(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "extract_pharmacophore" => {
            let r: PharmacophoreExtractRequest = parse_req(req_json)?;
            let res = studio.extract_pharmacophore(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "screen_pharmacophore_library" => {
            let r: PharmacophoreScreenRequest = parse_req(req_json)?;
            let res = studio.screen_pharmacophore_library(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "load_density_map" => {
            let r: DensityLoadRequest = parse_req(req_json)?;
            let res = studio.load_and_validate_density(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "recontour_density_map" => {
            let r: DensityContourRequest = parse_req(req_json)?;
            let res = studio.recontour_cached_density(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "analyze_hydrosite" => {
            let r: HydroSiteRequest = parse_req(req_json)?;
            let res = studio.analyze_hydrosite(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "analyze_pose_strain" => {
            let r: PoseStrainRequest = parse_req(req_json)?;
            let res = studio.analyze_pose_strain(&r).map_err(map_core)?;
            ok_json(&res)
        }
        "analyze_protonation_sensitivity" => {
            let r: ProtonationSensitivityRequest = parse_req(req_json)?;
            let res = studio
                .analyze_protonation_sensitivity(&r)
                .map_err(map_core)?;
            ok_json(&res)
        }
        "compute_molecular_surface" => {
            let r: SurfaceRpcReq = parse_req(req_json)?;
            let (frame, metrics) = studio
                .compute_molecular_surface(&r.request, r.request_id.unwrap_or(1))
                .map_err(map_core)?;
            ok_json_and_bin(&metrics, frame)
        }
        "compare_poses" => {
            let r: PoseComparisonRequest = parse_req(req_json)?;
            let res = studio.compare_poses(r).map_err(map_core)?;
            ok_json(&res)
        }

        // ── Tab 4: In-Memory Rust Streaming MD Analysis ──────────────────────
        "upload_md_session" => {
            let r: MdUploadRequest = parse_req(req_json)?;
            let summary = if !bin_bytes.is_empty() {
                studio
                    .upload_md_session_with_bytes(r, Some(bin_bytes.to_vec()))
                    .map_err(map_core)?
            } else {
                studio.upload_md_session(r).map_err(map_core)?
            };
            ok_json(&summary)
        }
        "list_md_sessions" => ok_json(&studio.list_md_sessions()),
        "close_md_session" => {
            let r: SessionIdReq = parse_req(req_json)?;
            let closed = studio.close_md_session(&r.session_id).map_err(map_core)?;
            ok_json(&json!({ "closed": closed }))
        }
        "get_md_topology_pdb" => {
            let r: SessionIdReq = parse_req(req_json)?;
            let pdb = studio
                .get_md_topology_pdb(&r.session_id)
                .map_err(map_core)?;
            ok_json(&json!({ "pdb": pdb }))
        }
        "get_md_frame" => {
            let r: MdFrameReq = parse_req(req_json)?;
            let frame = studio
                .read_md_frame_smoothed_for_ref(
                    &r.session_id,
                    r.frame_index,
                    r.align_mode,
                    r.smooth_window,
                    r.reference_frame,
                    r.request_id.unwrap_or(1),
                )
                .map_err(map_core)?;
            ok_json_and_bin(&json!({ "ok": true, "bytes": frame.len() }), frame)
        }
        "analyze_md_trajectory" => {
            let r: MdAnalyzeRequest = parse_req(req_json)?;
            let rep = studio.analyze_md_trajectory(r).map_err(map_core)?;
            ok_json(&rep)
        }
        "compute_md_geometry_series" => {
            let r: MdGeometrySeriesRequest = parse_req(req_json)?;
            let rep = studio.compute_md_geometry_series(r).map_err(map_core)?;
            ok_json(&rep)
        }
        "score_md_binding_energy" => {
            let r: MdBindingEnergyRequest = parse_req(req_json)?;
            let rep = studio.score_md_binding_energy(r).map_err(map_core)?;
            ok_json(&rep)
        }
        "parse_md_thermodynamics" => {
            let r: MdThermodynamicsRequest = parse_req(req_json)?;
            let rep = studio.parse_md_thermodynamics(r).map_err(map_core)?;
            ok_json(&rep)
        }
        "compare_md_reports" => {
            let r: MdComparisonRequest = parse_req(req_json)?;
            let rep = studio.compare_md_reports(r).map_err(map_core)?;
            ok_json(&rep)
        }
        "export_md_csv" => {
            let r: MdExportCsvReq = parse_req(req_json)?;
            let (filename, mime, bytes) = studio
                .export_md_csv_checked(&r.session_id, r.kind, r.expected_report_revision)
                .map_err(map_core)?;
            ok_json_and_bin(&json!({ "filename": filename, "mime": mime }), bytes)
        }
        "snapshot_md_frame_to_complex" => {
            let r: MdSnapshotReq = parse_req(req_json)?;
            let summary = studio
                .snapshot_md_frame_to_complex_with_options(
                    &r.session_id,
                    r.frame_index,
                    r.align_mode,
                    r.ephemeral,
                )
                .map_err(map_core)?;
            ok_json(&summary)
        }
        "export_md_medoids_to_ensemble" => {
            let r: MdEnsembleExportRequest = parse_req(req_json)?;
            let rep = studio
                .export_md_medoids_to_ensemble(&r)
                .map_err(map_core)?;
            ok_json(&rep)
        }

        // ── Tab 5: Affinity Benchmark Stats ──────────────────────────────────
        "evaluate_affinity_benchmark" => {
            let r: AffinityValidationRequest = parse_req(req_json)?;
            let rep = studio.evaluate_affinity_benchmark(r).map_err(map_core)?;
            ok_json(&rep)
        }

        // ── .kiteproj Archives in Browser Memory ─────────────────────────────
        "get_project_audit" => ok_json(&studio.project_audit_snapshot()),
        "save_project" => {
            let r: ProjectSaveRequest = parse_req(req_json)?;
            let (zip_bytes, summary) = studio.save_project(r).map_err(map_core)?;
            ok_json_and_bin(&summary, zip_bytes)
        }
        "inspect_project" => {
            let report = studio.inspect_project(bin_bytes, None).map_err(map_core)?;
            ok_json(&report)
        }
        "load_project" => {
            let resp = studio.load_project(bin_bytes, None).map_err(map_core)?;
            ok_json(&resp)
        }

        // ── Bench ────────────────────────────────────────────────────────────
        "bench_binary" => {
            let r: BenchBinaryReq = parse_req(req_json)?;
            let frame = studio.generate_bench_frame(r.size_bytes, r.request_id.unwrap_or(1));
            ok_json_and_bin(&json!({ "bytes": frame.len() }), frame)
        }

        other => Err(err_payload(
            KiteErrorCode::InternalError,
            format!("Unsupported kite-wasm RPC command: {other}"),
        )),
    }
}

// ── Minimal Zero-Dependency C/WASM Linear Memory ABI ─────────────────────────

#[no_mangle]
pub extern "C" fn kite_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::NonNull::<u8>::dangling().as_ptr();
    }
    let mut buf = Vec::<u8>::with_capacity(len);
    let ptr = buf.as_mut_ptr();
    std::mem::forget(buf);
    ptr
}

/// # Safety
/// `ptr` must have been returned by `kite_alloc(len)` and not yet deallocated.
#[no_mangle]
pub unsafe extern "C" fn kite_dealloc(ptr: *mut u8, len: usize) {
    if len == 0 || ptr.is_null() {
        return;
    }
    let _ = Vec::from_raw_parts(ptr, 0, len);
}

#[no_mangle]
pub extern "C" fn kite_set_epoch_ms(ms: f64) {
    if ms.is_finite() && ms >= 0.0 {
        kite_proto::set_wasm_epoch_ms(ms as u64);
    }
}

/// Executes a KITE Studio scientific RPC call and stores JSON + optional binary output.
/// Returns `0` on success, `1` on structured error.
///
/// # Safety
/// Pointer/length pairs must reference valid initialized memory inside the WASM linear heap.
#[no_mangle]
pub unsafe extern "C" fn kite_rpc(
    cmd_ptr: *const u8,
    cmd_len: usize,
    json_ptr: *const u8,
    json_len: usize,
    bin_ptr: *const u8,
    bin_len: usize,
) -> i32 {
    let cmd_bytes = if cmd_len == 0 || cmd_ptr.is_null() {
        &[][..]
    } else {
        std::slice::from_raw_parts(cmd_ptr, cmd_len)
    };
    let req_json = if json_len == 0 || json_ptr.is_null() {
        &[][..]
    } else {
        std::slice::from_raw_parts(json_ptr, json_len)
    };
    let bin_bytes = if bin_len == 0 || bin_ptr.is_null() {
        &[][..]
    } else {
        std::slice::from_raw_parts(bin_ptr, bin_len)
    };

    let cmd = match std::str::from_utf8(cmd_bytes) {
        Ok(s) => s,
        Err(_) => {
            store_result(
                serde_json::to_vec(&err_payload(
                    KiteErrorCode::InvalidDockingConfig,
                    "WASM RPC command name is not valid UTF-8",
                ))
                .unwrap_or_default(),
                Vec::new(),
            );
            return 1;
        }
    };

    match dispatch_rpc(core(), cmd, req_json, bin_bytes) {
        Ok((json, bin)) => {
            store_result(json, bin);
            0
        }
        Err(err) => {
            let encoded = serde_json::to_vec(&err).unwrap_or_else(|_| {
                b"{\"code\":\"INTERNAL_ERROR\",\"message\":\"Failed to serialize error\"}".to_vec()
            });
            store_result(encoded, Vec::new());
            1
        }
    }
}

fn store_result(json: Vec<u8>, bin: Vec<u8>) {
    if let Ok(mut guard) = last_result().lock() {
        guard.json = json;
        guard.bin = bin;
    }
}

#[no_mangle]
pub extern "C" fn kite_res_json_ptr() -> *const u8 {
    last_result()
        .lock()
        .map(|g| g.json.as_ptr())
        .unwrap_or(std::ptr::null())
}

#[no_mangle]
pub extern "C" fn kite_res_json_len() -> usize {
    last_result().lock().map(|g| g.json.len()).unwrap_or(0)
}

#[no_mangle]
pub extern "C" fn kite_res_bin_ptr() -> *const u8 {
    last_result()
        .lock()
        .map(|g| g.bin.as_ptr())
        .unwrap_or(std::ptr::null())
}

#[no_mangle]
pub extern "C" fn kite_res_bin_len() -> usize {
    last_result().lock().map(|g| g.bin.len()).unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn fixtures_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
    }

    #[test]
    fn wasm_rpc_end_to_end_covers_upload_prep_2d_surface_mutation_pockets_medchem_and_project() {
        let studio = StudioCore::new(PathBuf::from("/virtual-fixtures"));
        let pdb_2hyy = std::fs::read_to_string(fixtures_dir().join("2HYY.pdb")).expect("2HYY.pdb");

        // 1. Upload receptor into in-memory registry (same path as browser fetch -> WASM)
        let upload_req = serde_json::to_vec(&json!({
            "filename": "2HYY.pdb",
            "content": pdb_2hyy,
            "id": "2HYY",
            "format": "pdb"
        }))
        .unwrap();
        let (up_json, _) = dispatch_rpc(&studio, "upload_receptor", &upload_req, &[]).expect("upload");
        let up_val: Value = serde_json::from_slice(&up_json).unwrap();
        assert_eq!(up_val["summary"]["id"], "2HYY");

        // 2. Binary topology frame
        let (_, topo_bin) = dispatch_rpc(&studio, "load_complex_frame", br#"{"id":"2HYY"}"#, &[])
            .expect("load_complex_frame");
        assert!(topo_bin.len() > 32);

        // 3. 2D pocket diagram + MedChem + Pockets + Mutation Lab + EDT Surface
        let (diag_json, _) =
            dispatch_rpc(&studio, "get_interaction_diagram_2d", br#"{"id":"2HYY"}"#, &[])
                .expect("2d diagram");
        let diag_val: Value = serde_json::from_slice(&diag_json).unwrap();
        assert!(diag_val["ligand_atoms"].as_array().map(|a| a.len()).unwrap_or(0) > 10);

        let (mc_json, _) =
            dispatch_rpc(&studio, "analyze_medchem", br#"{"complex_id":"2HYY"}"#, &[])
                .expect("medchem");
        let mc_val: Value = serde_json::from_slice(&mc_json).unwrap();
        assert!(mc_val["admet"]["molecular_weight"].as_f64().unwrap_or(0.0) > 400.0);

        let (pkt_json, _) =
            dispatch_rpc(&studio, "discover_pockets", br#"{"complex_id":"2HYY"}"#, &[])
                .expect("pockets");
        let pkt_val: Value = serde_json::from_slice(&pkt_json).unwrap();
        assert!(!pkt_val["pockets"].as_array().unwrap().is_empty());

        let (mut_json, _) = dispatch_rpc(
            &studio,
            "mutate_residue",
            br#"{"complex_id":"2HYY","mutation":{"chain":"A","res_seq":315,"target_res_name":"ILE"}}"#,
            &[],
        )
        .expect("T315I mutation");
        let mut_val: Value = serde_json::from_slice(&mut_json).unwrap();
        assert!(mut_val["ddg_kcal_mol"].as_f64().unwrap_or(0.0) > 1.0);

        let (surf_json, surf_bin) = dispatch_rpc(
            &studio,
            "compute_molecular_surface",
            br#"{"request":{"complex_id":"2HYY","scope":"ligand","mode":"sas","grid_spacing_angstrom":0.7}}"#,
            &[],
        )
        .expect("molecular surface");
        let surf_val: Value = serde_json::from_slice(&surf_json).unwrap();
        assert!(surf_val["total_sasa_angstrom2"].as_f64().unwrap_or(0.0) > 100.0);
        assert!(surf_bin.len() > 32);

        // 4. .kiteproj in-memory save & inspect round-trip
        let (_, zip_bytes) =
            dispatch_rpc(&studio, "save_project", br#"{"title":"Web Test"}"#, &[]).expect("save");
        assert!(zip_bytes.starts_with(b"PK"));
        let (insp_json, _) =
            dispatch_rpc(&studio, "inspect_project", b"{}", &zip_bytes).expect("inspect");
        let insp_val: Value = serde_json::from_slice(&insp_json).unwrap();
        assert_eq!(insp_val["manifest"]["title"], "Web Test");

        // 5. Chunked pure-Rust WASM AutoDock Vina docking flow (`start -> step -> finish`)
        let pdb_3htb = std::fs::read_to_string(fixtures_dir().join("3HTB.pdb")).expect("3HTB.pdb");
        let up_3htb = serde_json::to_vec(&json!({
            "filename": "3HTB.pdb",
            "content": pdb_3htb,
            "id": "3HTB",
            "format": "pdb"
        }))
        .unwrap();
        dispatch_rpc(&studio, "upload_receptor", &up_3htb, &[]).expect("upload 3HTB");
        let (box_json, _) =
            dispatch_rpc(&studio, "auto_grid_box", br#"{"id":"3HTB","padding":4.0}"#, &[])
                .expect("3HTB box");
        let box_val: Value = serde_json::from_slice(&box_json).unwrap();
        let dock_req = serde_json::to_vec(&json!({
            "complex_id": "3HTB",
            "grid_box": box_val,
            "pipeline": "vina",
            "exhaustiveness": 4,
            "num_modes": 5,
            "seed": 42
        }))
        .unwrap();
        let (start_json, _) = dispatch_rpc(&studio, "wasm_dock_start", &dock_req, &[])
            .expect("wasm_dock_start");
        let start_val: Value = serde_json::from_slice(&start_json).unwrap();
        let job_id = start_val["job_id"].as_u64().unwrap();
        assert_eq!(start_val["total_runs"], 4);

        let mut done = false;
        while !done {
            let step_req = serde_json::to_vec(&json!({ "job_id": job_id })).unwrap();
            let (step_json, _) =
                dispatch_rpc(&studio, "wasm_dock_step", &step_req, &[]).expect("wasm_dock_step");
            let step_val: Value = serde_json::from_slice(&step_json).unwrap();
            done = step_val["done"].as_bool().unwrap_or(true);
        }
        let fin_req = serde_json::to_vec(&json!({ "job_id": job_id })).unwrap();
        let (fin_json, _) =
            dispatch_rpc(&studio, "wasm_dock_finish", &fin_req, &[]).expect("wasm_dock_finish");
        let fin_val: Value = serde_json::from_slice(&fin_json).unwrap();
        assert!(fin_val["poses"].as_array().map(|a| a.len()).unwrap_or(0) >= 1);
        assert!(
            fin_val["poses"][0]["affinity_kcal"].as_f64().unwrap_or(0.0) < -5.5,
            "Expected favorable 3HTB WASM affinity, got {:?}",
            fin_val["poses"][0]["affinity_kcal"]
        );

        // Reset workspace clears all uploaded receptors, ligands, and docking runs
        let (reset_json, _) =
            dispatch_rpc(&studio, "reset_workspace", b"{}", &[]).expect("reset_workspace");
        let reset_val: Value = serde_json::from_slice(&reset_json).unwrap();
        assert!(reset_val["epoch"].as_u64().unwrap_or(0) >= 2);
        let (list_after_json, _) =
            dispatch_rpc(&studio, "list_complexes", b"{}", &[]).expect("list_complexes");
        let list_after: Vec<Value> = serde_json::from_slice(&list_after_json).unwrap();
        assert!(list_after.is_empty());
        let (ligs_after_json, _) =
            dispatch_rpc(&studio, "list_ligands", b"{}", &[]).expect("list_ligands");
        let ligs_after: Vec<Value> = serde_json::from_slice(&ligs_after_json).unwrap();
        assert!(ligs_after.is_empty());
    }
}
