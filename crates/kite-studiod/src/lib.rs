//! Localhost-only HTTP & WebSocket daemon serving `kite-proto` binary frames with token & Origin checks.

pub mod agent;
pub mod copilot;

use std::collections::hash_map::RandomState;
use std::hash::{BuildHasher, Hasher};
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use std::path::{Component, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, RwLock};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use axum::body::{Body, Bytes};
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::{DefaultBodyLimit, Path as AxumPath, RawQuery, Request, State};
use axum::http::header::{
    ACCESS_CONTROL_ALLOW_HEADERS, ACCESS_CONTROL_ALLOW_METHODS, ACCESS_CONTROL_ALLOW_ORIGIN,
    ACCESS_CONTROL_EXPOSE_HEADERS, AUTHORIZATION, CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_TYPE,
    ORIGIN, VARY,
};
use axum::http::{HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{IntoResponse, Response};
use axum::routing::{delete, get, post};
use axum::{Json, Router};
use kite_proto::{
    AffinityValidationReport, AffinityValidationRequest, AlanineScanReport, AlanineScanRequest,
    ApexCalibrateRequest,
    ApexCalibrationReport, ApexCiteRequest, ApexCiteResponse, ApexDoctorReport, ApexDoctorRequest,
    ApexLicensesRequest, ApexLicensesResponse, ApexRescoreReport, ApexRescoreRequest,
    ApexScoreReport, ApexScoreRequest, ApexSupportReport, ApexSupportRequest, ApexTypeRawReport,
    ApexTypeRawRequest, ApexVerifyScoresReport, ApexVerifyScoresRequest, BatchDockingReport,
    BatchDockingSpec, BatchExportFormat, BatchProgressEvent, BatchRescoreTopRequest,
    BlenderBridgeScriptInfo, BlenderRenderResult, BlenderSceneManifest, ChemblBioactivityReport,
    ChemblTargetSearchRequest, ComplexSequenceReport,
    ComplexSummary, DensityContourRequest, DensityLoadRequest, DensityValidationReport,
    DockingCapabilities, DockingJobResult, DockingJobSpec, DockingProgressEvent,
    EngineCatalogEntry, EngineId, EngineInstallResult, EngineRegistryRefreshResult,
    GridBox, HydroSiteReport, HydroSiteRequest, InstallEngineRequest,
    InteractionDiagram2dReport, InteractionRow, KiteErrorCode, LigandLibraryItem,
    MdAlignMode, MdAnalysisReport, MdAnalyzeRequest, MdBindingEnergyReport, MdBindingEnergyRequest,
    MdComparisonReport, MdComparisonRequest, MdCrypticPocketReport, MdCrypticPocketRequest,
    MdEnsembleExportReport, MdEnsembleExportRequest, MdExportKind, MdGeometrySeriesReport,
    MdGeometrySeriesRequest, MdOpenRequest, MdSessionSummary, MdThermodynamicsReport,
    MdThermodynamicsRequest,
    MdUploadRequest, MeasureGeometryRequest, MeasurementResult, MedChemAnalyzeReport,
    MedChemAnalyzeRequest, MolecularSurfaceRequest,
    MultiProteinBatchProgressEvent, MultiProteinBatchReport, MultiProteinBatchSpec,
    OnlineLigandFetchReport, OnlineLigandFetchRequest, OnlineStructureFetchReport,
    OnlineStructureFetchRequest, PharmacophoreExtractRequest, PharmacophoreModel, PharmacophoreScreenReport,
    PharmacophoreScreenRequest, PocketDiscoveryReport, PocketDiscoveryRequest, PoseComparisonReport, PoseComparisonRequest,
    PointMutationReport, PointMutationRequest, PoseStrainReport, PoseStrainRequest, PrepConfig,
    ProjectAuditSnapshot, ProtonationSensitivityReport, ProtonationSensitivityRequest,
    ProjectInspectReport, ProjectLoadResponse, ProjectSaveRequest, ReceptorPrepReport,
    ResolvedMatrixPlan, RGroupDesignReport, RGroupMutateRequest,
    RunExternalDockerAffinityReport, RunExternalDockerAffinityRequest,
    RuntimeManifest, SetEngineBinaryOverrideRequest, SetKiteApexModelsRequest,
    StagedBlenderScene, StructuredError, SuperposeRequest, SuperposeResult,
    UninstallEngineRequest,
    UniversalScoreBatchReport, UniversalScoreBatchRequest, UploadLigandsRequest,
    UploadLigandsResponse, UploadReceptorRequest, UploadedReceptorResponse,
    WholeReceptorBoxRequest,
};
use kite_studio_core::{CoreError, StudioCore};
use serde::{Deserialize, Serialize};
use tokio::net::TcpListener;
use tokio::sync::oneshot;
use tokio::task::JoinHandle;

/// Maximum single benchmark blob size accepted by HTTP/WS endpoints (64 MiB).
pub const MAX_BENCH_BYTES: usize = 64 * 1024 * 1024;

/// Maximum number of pose frames streamed per `stream_poses` request.
pub const MAX_POSE_STREAM_COUNT: u32 = 1000;

/// Resolves a relative frontend asset path (e.g. `"index.html"` or `"assets/index.js"`)
/// into raw bytes and its HTTP `Content-Type` header.
pub type StaticAssetResolver = Arc<dyn Fn(&str) -> Option<(Vec<u8>, String)> + Send + Sync>;

/// Infers a web MIME type from a path's file extension, preferring known web extensions
/// so module scripts and WASM assets never fail strict browser MIME checks.
pub fn infer_mime_type(path: &str, fallback: Option<&str>) -> String {
    let clean = path.split(['?', '#']).next().unwrap_or(path);
    let ext = clean
        .rsplit_once('.')
        .map(|(_, e)| e.to_ascii_lowercase())
        .unwrap_or_default();
    match ext.as_str() {
        "html" | "htm" => "text/html; charset=utf-8".to_string(),
        "js" | "mjs" => "application/javascript; charset=utf-8".to_string(),
        "css" => "text/css; charset=utf-8".to_string(),
        "json" => "application/json; charset=utf-8".to_string(),
        "svg" => "image/svg+xml".to_string(),
        "png" => "image/png".to_string(),
        "jpg" | "jpeg" => "image/jpeg".to_string(),
        "wasm" => "application/wasm".to_string(),
        "tza" | "bin" | "glb" => "application/octet-stream".to_string(),
        "pdb" | "cif" | "mmcif" | "sdf" | "mol2" | "txt" => "text/plain; charset=utf-8".to_string(),
        "ico" => "image/x-icon".to_string(),
        _ => fallback
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("application/octet-stream")
            .to_string(),
    }
}

/// Builds a [`StaticAssetResolver`] that safely serves files from a built frontend directory (`dist/`).
pub fn dir_asset_resolver(root: PathBuf) -> StaticAssetResolver {
    let Ok(canon_root) = std::fs::canonicalize(&root) else {
        return Arc::new(|_| None);
    };
    Arc::new(move |raw_path: &str| {
        if raw_path.contains('\\') || raw_path.contains('\0') {
            return None;
        }
        let clean = raw_path.trim_start_matches('/');
        let rel = if clean.is_empty() { "index.html" } else { clean };
        let rel_path = Path::new(rel);
        for comp in rel_path.components() {
            match comp {
                Component::Normal(_) | Component::CurDir => {}
                Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
            }
        }
        let candidate = canon_root.join(rel_path);
        let canon_file = std::fs::canonicalize(&candidate).ok()?;
        if !canon_file.starts_with(&canon_root) || !canon_file.is_file() {
            return None;
        }
        let bytes = std::fs::read(&canon_file).ok()?;
        let mime = infer_mime_type(rel, None);
        Some((bytes, mime))
    })
}

fn encode_uri_component_ascii(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

/// Shared daemon state.
#[derive(Clone)]
pub struct DaemonState {
    pub core: Arc<StudioCore>,
    pub token: Arc<String>,
    pub static_assets: Option<StaticAssetResolver>,
    pub studio_handoff: Arc<RwLock<Option<serde_json::Value>>>,
    pub agent_broker: Arc<agent::AgentBroker>,
}

/// Handle to a running `kite-studiod` instance bound strictly to `127.0.0.1`.
pub struct RunningDaemon {
    pub addr: SocketAddr,
    pub token: String,
    pub core: Arc<StudioCore>,
    pub agent_broker: Arc<agent::AgentBroker>,
    studio_handoff: Arc<RwLock<Option<serde_json::Value>>>,
    shutdown_tx: Option<oneshot::Sender<()>>,
    join_handle: JoinHandle<Result<(), std::io::Error>>,
}

impl RunningDaemon {
    /// Returns the base HTTP URL (`http://127.0.0.1:<port>`).
    pub fn base_url(&self) -> String {
        format!("http://{}", self.addr)
    }

    /// Returns the authenticated WebSocket URL (`ws://127.0.0.1:<port>/ws?token=...`).
    pub fn ws_url(&self) -> String {
        format!("ws://{}/ws?token={}", self.addr, self.token)
    }

    /// Returns the `/api/agent/ui-ws` WebSocket URL for live window enrollment (authenticates via first message).
    pub fn agent_ui_ws_url(&self) -> String {
        format!("ws://{}/api/agent/ui-ws", self.addr)
    }

    /// Enables the scoped AI Agent Bridge (`live-desktop`, `live-browser`, or `headless-daemon`)
    /// and returns a fresh CSPRNG [`kite_proto::AgentSessionRecord`].
    pub fn enable_agent_bridge(
        &self,
        mode: &str,
        artifact_dir: Option<PathBuf>,
        extra_roots: &[PathBuf],
    ) -> kite_proto::AgentSessionRecord {
        self.agent_broker
            .enable(&self.base_url(), mode, artifact_dir, extra_roots)
    }

    /// Disables the scoped AI Agent Bridge and revokes its bearer token immediately.
    pub fn disable_agent_bridge(&self) {
        self.agent_broker.disable();
    }

    /// Returns lightweight agent bridge & UI connection telemetry.
    pub fn agent_status(&self) -> serde_json::Value {
        self.agent_broker.status_snapshot()
    }

    /// Returns the last Unix timestamp (ms) when any agent route or UI relay event ran.
    pub fn last_agent_activity_ms(&self) -> u64 {
        self.agent_broker.last_activity_ms()
    }

    /// Stores the latest desktop -> browser handoff state (camera, appearance, pose, labels).
    pub fn set_studio_handoff(&self, payload: Option<serde_json::Value>) {
        if let Ok(mut guard) = self.studio_handoff.write() {
            *guard = payload;
        }
    }

    /// Returns an authenticated browser URL targeting Tab 3 Studio Render (WebGPU + OIDN).
    pub fn browser_studio_url(&self, complex_id: Option<&str>, handoff: bool) -> String {
        let base = self.base_url();
        let mut qs = vec!["tab=studio".to_string()];
        if handoff {
            qs.push("handoff=1".to_string());
        }
        if let Some(cid) = complex_id.map(str::trim).filter(|s| !s.is_empty()) {
            qs.push(format!("complex={}", encode_uri_component_ascii(cid)));
        }
        qs.push(format!("daemon={}", encode_uri_component_ascii(&base)));
        qs.push(format!("token={}", encode_uri_component_ascii(&self.token)));
        format!("{base}/?{}", qs.join("&"))
    }

    /// Signals graceful shutdown and awaits server completion.
    pub async fn shutdown(mut self) -> Result<(), std::io::Error> {
        if let Some(tx) = self.shutdown_tx.take() {
            let _ = tx.send(());
        }
        match self.join_handle.await {
            Ok(res) => res,
            Err(join_err) => Err(std::io::Error::other(join_err.to_string())),
        }
    }

    /// Awaits server completion (until external shutdown or error).
    pub async fn wait(self) -> Result<(), std::io::Error> {
        match self.join_handle.await {
            Ok(res) => res,
            Err(join_err) => Err(std::io::Error::other(join_err.to_string())),
        }
    }
}

/// Generates an unpredictable CSPRNG session token using `getrandom` (with mixed fallback).
pub fn generate_session_token() -> String {
    let mut buf = [0u8; 16];
    if getrandom::fill(&mut buf).is_ok() {
        let mut out = String::with_capacity(32);
        for byte in buf {
            use std::fmt::Write as _;
            let _ = write!(out, "{byte:02x}");
        }
        return out;
    }
    static COUNTER: AtomicU64 = AtomicU64::new(1);
    let seq = COUNTER.fetch_add(1, Ordering::Relaxed);
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos() as u64)
        .unwrap_or(0);
    let pid = u64::from(std::process::id());

    let mut h1 = RandomState::new().build_hasher();
    h1.write_u64(nanos);
    h1.write_u64(seq);

    let mut h2 = RandomState::new().build_hasher();
    h2.write_u64(pid);
    h2.write_u64(nanos.rotate_left(19) ^ seq.wrapping_mul(0x9E37_79B9_7F4A_7C15));

    format!("{:016x}{:016x}", h1.finish(), h2.finish())
}

/// Validates whether a request `Origin` header belongs to an approved local/Tauri origin.
pub fn is_allowed_origin(origin: &str) -> bool {
    if origin == "tauri://localhost" || origin == "http://tauri.localhost" {
        return true;
    }

    for prefix in ["http://localhost", "http://127.0.0.1"] {
        if let Some(rest) = origin.strip_prefix(prefix) {
            if rest.is_empty() {
                return true;
            }
            if let Some(port_str) = rest.strip_prefix(':') {
                return !port_str.is_empty()
                    && port_str.bytes().all(|b| b.is_ascii_digit())
                    && port_str.parse::<u16>().is_ok();
            }
        }
    }

    false
}

/// Builds the Axum router with token and `Origin` validation middleware.
pub fn build_router(core: StudioCore, token: String) -> Router {
    build_router_with_assets(core, token, None).0
}

/// Builds the Axum router with optional static frontend serving (`GET`/`HEAD` fallback)
/// alongside token-protected `/api/*`, `/ws`, and scoped `/api/agent/*` endpoints.
pub fn build_router_with_assets(
    core: StudioCore,
    token: String,
    static_assets: Option<StaticAssetResolver>,
) -> (Router, Arc<RwLock<Option<serde_json::Value>>>) {
    let (router, studio_handoff, _core_arc, _broker) =
        build_router_full(core, token, static_assets, None);
    (router, studio_handoff)
}

type BuiltRouter = (
    Router,
    Arc<RwLock<Option<serde_json::Value>>>,
    Arc<StudioCore>,
    Arc<agent::AgentBroker>,
);

fn build_router_full(
    core: StudioCore,
    token: String,
    static_assets: Option<StaticAssetResolver>,
    agent_broker_override: Option<Arc<agent::AgentBroker>>,
) -> BuiltRouter {
    let studio_handoff = Arc::new(RwLock::new(None));
    let (core_arc, agent_broker) = match agent_broker_override {
        Some(broker) => (Arc::clone(&broker.core), broker),
        None => {
            let core_arc = Arc::new(core);
            let broker = Arc::new(agent::AgentBroker::new(Arc::clone(&core_arc)));
            (core_arc, broker)
        }
    };
    let state = DaemonState {
        core: Arc::clone(&core_arc),
        token: Arc::new(token),
        static_assets,
        studio_handoff: Arc::clone(&studio_handoff),
        agent_broker: Arc::clone(&agent_broker),
    };

    let router = Router::new()
        .route("/api/manifest", get(handle_manifest))
        .route(
            "/api/studio/handoff",
            get(handle_get_studio_handoff).post(handle_set_studio_handoff),
        )
        .route("/api/complexes", get(handle_complexes))
        .route("/api/complex/{id}", get(handle_complex_frame))
        .route("/api/receptors/upload", post(handle_upload_receptor))
        .route("/api/ligands/upload", post(handle_upload_ligands))
        .route("/api/ligands", get(handle_list_ligands))
        .route("/api/ligands/remove", post(handle_remove_ligand))
        .route("/api/ligands/clear", post(handle_clear_ligands))
        .route("/api/workspace/reset", post(handle_reset_workspace))
        .route("/api/prep/{id}", get(handle_receptor_prep))
        .route("/api/prep/inspect", post(handle_receptor_prep_inspect))
        .route("/api/grid-box/auto", post(handle_auto_grid_box))
        .route("/api/grid-box/blind", post(handle_blind_grid_box))
        .route("/api/grid-box/set", post(handle_set_grid_box))
        .route("/api/apex/doctor", post(handle_apex_doctor))
        .route("/api/apex/calibrate", post(handle_apex_calibrate))
        .route("/api/apex/score", post(handle_apex_score))
        .route("/api/apex/rescore", post(handle_apex_rescore))
        .route("/api/apex/score-batch", post(handle_apex_score_batch))
        .route("/api/apex/run-docker", post(handle_apex_run_docker))
        .route("/api/apex/support", post(handle_apex_support))
        .route("/api/affinity/validate", post(handle_affinity_validate))
        .route("/api/apex/type-raw", post(handle_apex_type_raw))
        .route("/api/apex/verify-scores", post(handle_apex_verify_scores))
        .route("/api/apex/cite", post(handle_apex_cite))
        .route("/api/apex/licenses", post(handle_apex_licenses))
        .route("/api/interactions", post(handle_interactions))
        .route("/api/diagram-2d/{id}", get(handle_get_diagram_2d))
        .route("/api/diagram-2d", post(handle_post_diagram_2d))
        .route("/api/sequence/{id}", get(handle_get_sequence))
        .route("/api/sequence", post(handle_post_sequence))
        .route("/api/measure", post(handle_measure_geometry))
        .route("/api/analyze/superpose", post(handle_analyze_superpose))
        .route("/api/analyze/mutate-residue", post(handle_mutate_residue))
        .route("/api/analyze/alanine-scan", post(handle_alanine_scan))
        .route("/api/analyze/pockets", post(handle_discover_pockets))
        .route("/api/analyze/medchem", post(handle_analyze_medchem))
        .route("/api/analyze/rgroup", post(handle_mutate_ligand_rgroup))
        .route("/api/analyze/pharmacophore/extract", post(handle_extract_pharmacophore))
        .route("/api/analyze/pharmacophore/screen", post(handle_screen_pharmacophore))
        .route("/api/online/structure", post(handle_fetch_online_structure))
        .route("/api/online/ligand", post(handle_fetch_online_ligand))
        .route("/api/online/chembl", post(handle_search_chembl_actives))
        .route("/api/analyze/density/load", post(handle_density_load))
        .route("/api/analyze/density/contour", post(handle_density_contour))
        .route("/api/analyze/hydrosite", post(handle_hydrosite))
        .route("/api/analyze/strain", post(handle_pose_strain))
        .route("/api/analyze/protonation", post(handle_protonation_sensitivity))
        .route("/api/md/cryptic-pockets", post(handle_md_cryptic_pockets))
        .route("/api/md/ensemble-export", post(handle_md_ensemble_export))
        .route("/api/analyze/compare-poses", post(handle_analyze_compare_poses))
        .route("/api/surface/mesh", post(handle_surface_mesh))
        .route("/api/md/open", post(handle_md_open))
        .route("/api/md/upload", post(handle_md_upload))
        .route("/api/md/sessions", get(handle_md_list))
        .route("/api/md/sessions/{id}", delete(handle_md_close))
        .route("/api/md/sessions/{id}/topology", get(handle_md_topology))
        .route("/api/md/sessions/{id}/frame/{index}", get(handle_md_frame))
        .route("/api/md/analyze", post(handle_md_analyze))
        .route("/api/md/geometry", post(handle_md_geometry))
        .route("/api/md/score-frames", post(handle_md_score_frames))
        .route("/api/md/thermodynamics", post(handle_md_thermodynamics))
        .route("/api/md/compare", post(handle_md_compare))
        .route("/api/md/sessions/{id}/export/{kind}", get(handle_md_export))
        .route("/api/md/sessions/{id}/snapshot/{index}", post(handle_md_snapshot))
        .route("/api/dock/capabilities", get(handle_dock_capabilities))
        .route("/api/engines/list", get(handle_engines_list))
        .route("/api/engines/install", post(handle_engines_install))
        .route("/api/engines/cancel", post(handle_engines_cancel))
        .route("/api/engines/uninstall", post(handle_engines_uninstall))
        .route("/api/engines/override", post(handle_engines_override))
        .route("/api/engines/refresh", post(handle_engines_refresh))
        .route("/api/engines/kite-mmff94", post(handle_engines_prepare_mmff94))
        .route("/api/engines/kite-models", post(handle_engines_set_kite_models))
        .route("/api/dock/run", post(handle_dock_run))
        .route("/api/dock/batch/run", post(handle_batch_dock_run))
        .route("/api/dock/batch/rescore", post(handle_batch_dock_rescore))
        .route("/api/dock/batch/cancel", post(handle_batch_dock_cancel))
        .route(
            "/api/dock/batch/checkpoint/inspect",
            post(handle_inspect_campaign_checkpoint),
        )
        .route("/api/conformer/smiles", post(handle_generate_3d_conformer))
        .route("/api/script/run", post(handle_run_kite_script))
        .route("/api/dock/batch/{batch_id}", get(handle_get_batch_report))
        .route(
            "/api/dock/batch/{batch_id}/export/{format}",
            get(handle_export_batch),
        )
        .route(
            "/api/dock/runs/{run_id}/export/{format}",
            get(handle_export_run_affinity),
        )
        .route(
            "/api/dock/multi-batch/resolve",
            post(handle_resolve_campaign),
        )
        .route(
            "/api/dock/multi-batch/bundle",
            post(handle_export_campaign_bundle),
        )
        .route(
            "/api/dock/multi-batch/bundle/artifact",
            post(handle_write_campaign_bundle_artifact),
        )
        .route(
            "/api/dock/multi-batch/run",
            post(handle_multi_protein_batch_run),
        )
        .route(
            "/api/dock/multi-batch/{matrix_id}",
            get(handle_get_multi_protein_report),
        )
        .route(
            "/api/dock/multi-batch/{matrix_id}/export/{format}",
            get(handle_export_multi_protein),
        )
        .route("/api/bench/{size}", get(handle_bench_frame))
        .route("/api/blender/capabilities", get(handle_blender_capabilities))
        .route("/api/blender/probe", get(handle_blender_probe))
        .route("/api/blender/stage", post(handle_blender_stage))
        .route("/api/blender/stage/{stage_id}/glb", get(handle_blender_stage_glb))
        .route("/api/blender/stage/{stage_id}/live", post(handle_blender_live_frame))
        .route("/api/blender/live/stop", post(handle_blender_live_stop))
        .route("/api/blender/intro/ack", post(handle_blender_intro_ack))
        .route("/api/blender/bridge-script", get(handle_blender_bridge_script))
        .route("/api/blender/render", post(handle_blender_render))
        .route("/api/blender/render/{render_id}/png", get(handle_blender_render_png))
        .route("/api/blender/render/{render_id}/output", get(handle_blender_render_output))
        .route("/api/blender/cancel", post(handle_blender_cancel))
        .route("/api/project/audit", get(handle_project_audit))
        .route("/api/project/save", post(handle_project_save))
        .route(
            "/api/project/inspect",
            post(handle_project_inspect).layer(DefaultBodyLimit::max(512 * 1024 * 1024)),
        )
        .route(
            "/api/project/load",
            post(handle_project_load).layer(DefaultBodyLimit::max(512 * 1024 * 1024)),
        )
        .route("/api/agent/ping", get(agent::handle_agent_ping))
        .route("/api/agent/tools", get(agent::handle_agent_tools))
        .route("/api/agent/call", post(agent::handle_agent_call))
        .route("/api/agent/ui-ws", get(handle_agent_ui_ws_upgrade))
        .route("/ws", get(handle_ws_upgrade))
        .fallback(handle_static_asset)
        .layer(DefaultBodyLimit::max(256 * 1024 * 1024))
        .layer(middleware::from_fn_with_state(
            state.clone(),
            auth_and_origin_middleware,
        ))
        .with_state(state);

    (router, studio_handoff, core_arc, agent_broker)
}

/// Binds strictly to `127.0.0.1:<port>`, generates a session token, and spawns the server.
pub async fn bind_and_serve(core: StudioCore, port: u16) -> Result<RunningDaemon, std::io::Error> {
    bind_and_serve_with_assets(core, port, None).await
}

/// Binds strictly to `127.0.0.1:<port>` with optional static frontend serving (`static_assets`).
pub async fn bind_and_serve_with_assets(
    core: StudioCore,
    port: u16,
    static_assets: Option<StaticAssetResolver>,
) -> Result<RunningDaemon, std::io::Error> {
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
    let listener = TcpListener::bind(addr).await?;
    let bound_addr = listener.local_addr()?;
    let token = generate_session_token();
    let (app, studio_handoff, core_arc, agent_broker) =
        build_router_full(core, token.clone(), static_assets, None);

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let join_handle = tokio::spawn(async move {
        axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            })
            .await
    });

    Ok(RunningDaemon {
        addr: bound_addr,
        token,
        core: core_arc,
        agent_broker,
        studio_handoff,
        shutdown_tx: Some(shutdown_tx),
        join_handle,
    })
}

/// Binds strictly to `127.0.0.1:<port>` reusing a caller-owned persistent [`agent::AgentBroker`].
pub async fn bind_and_serve_with_broker(
    core: StudioCore,
    agent_broker: Arc<agent::AgentBroker>,
    port: u16,
    static_assets: Option<StaticAssetResolver>,
) -> Result<RunningDaemon, std::io::Error> {
    let addr = SocketAddr::new(IpAddr::V4(Ipv4Addr::LOCALHOST), port);
    let listener = TcpListener::bind(addr).await?;
    let bound_addr = listener.local_addr()?;
    let token = generate_session_token();
    let (app, studio_handoff, core_arc, agent_broker) =
        build_router_full(core, token.clone(), static_assets, Some(agent_broker));

    let (shutdown_tx, shutdown_rx) = oneshot::channel::<()>();
    let join_handle = tokio::spawn(async move {
        axum::serve(listener, app)
            .with_graceful_shutdown(async move {
                let _ = shutdown_rx.await;
            })
            .await
    });

    Ok(RunningDaemon {
        addr: bound_addr,
        token,
        core: core_arc,
        agent_broker,
        studio_handoff,
        shutdown_tx: Some(shutdown_tx),
        join_handle,
    })
}

fn constant_time_eq(a: &str, b: &str) -> bool {
    let ab = a.as_bytes();
    let bb = b.as_bytes();
    if ab.len() != bb.len() {
        return false;
    }
    let mut diff = 0u8;
    for (&x, &y) in ab.iter().zip(bb.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

fn extract_query_param<'a>(query: &'a str, key: &str) -> Option<&'a str> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return Some(v);
            }
        }
    }
    None
}

async fn auth_and_origin_middleware(
    State(state): State<DaemonState>,
    req: Request,
    next: Next,
) -> Response {
    let allowed_origin = match req.headers().get(ORIGIN) {
        Some(raw) => {
            let Ok(origin_str) = raw.to_str() else {
                return (StatusCode::FORBIDDEN, "Invalid Origin header").into_response();
            };
            if !is_allowed_origin(origin_str) {
                return (StatusCode::FORBIDDEN, "Origin not allowed").into_response();
            }
            Some(origin_str.to_string())
        }
        None => None,
    };

    if req.method() == Method::OPTIONS {
        let mut resp = StatusCode::NO_CONTENT.into_response();
        apply_cors_headers(&mut resp, allowed_origin.as_deref());
        return resp;
    }

    let path = req.uri().path();
    let is_static_get = state.static_assets.is_some()
        && !path.starts_with("/api/")
        && path != "/ws"
        && matches!(*req.method(), Method::GET | Method::HEAD);

    if !is_static_get {
        if path == "/api/agent/ui-ws" {
            // Live UI WebSocket authenticates via first UiRelayClientMsg::Hello message (never query URL token).
        } else if path.starts_with("/api/agent/") {
            let bearer_token = req
                .headers()
                .get(AUTHORIZATION)
                .and_then(|h| h.to_str().ok())
                .and_then(|s| s.strip_prefix("Bearer "));
            if !state.agent_broker.is_authorized_agent_token(bearer_token) {
                let mut resp = (
                    StatusCode::UNAUTHORIZED,
                    "Missing, disabled, or invalid AI agent bearer token",
                )
                    .into_response();
                apply_cors_headers(&mut resp, allowed_origin.as_deref());
                return resp;
            }
        } else {
            let query_token = req
                .uri()
                .query()
                .and_then(|q| extract_query_param(q, "token"));
            let bearer_token = req
                .headers()
                .get(AUTHORIZATION)
                .and_then(|h| h.to_str().ok())
                .and_then(|s| s.strip_prefix("Bearer "));

            let provided = query_token.or(bearer_token);
            let authorized = provided.is_some_and(|tok| constant_time_eq(tok, &state.token));
            if !authorized {
                let mut resp =
                    (StatusCode::UNAUTHORIZED, "Missing or invalid session token").into_response();
                apply_cors_headers(&mut resp, allowed_origin.as_deref());
                return resp;
            }
        }
    }

    let mut resp = next.run(req).await;
    apply_cors_headers(&mut resp, allowed_origin.as_deref());
    resp
}

fn apply_cors_headers(resp: &mut Response, allowed_origin: Option<&str>) {
    let Some(origin) = allowed_origin else {
        return;
    };
    if let Ok(val) = HeaderValue::from_str(origin) {
        let headers = resp.headers_mut();
        headers.insert(ACCESS_CONTROL_ALLOW_ORIGIN, val);
        headers.insert(VARY, HeaderValue::from_static("Origin"));
        headers.insert(
            ACCESS_CONTROL_ALLOW_METHODS,
            HeaderValue::from_static("GET, POST, DELETE, OPTIONS"),
        );
        headers.insert(
            ACCESS_CONTROL_ALLOW_HEADERS,
            HeaderValue::from_static("Authorization, Content-Type"),
        );
        headers.insert(
            ACCESS_CONTROL_EXPOSE_HEADERS,
            HeaderValue::from_static(
                "X-Kite-Filename, X-Kite-Archive-Sha256, X-Kite-Summary-Json",
            ),
        );
    }
}

async fn handle_get_studio_handoff(State(state): State<DaemonState>) -> Json<serde_json::Value> {
    let val = state
        .studio_handoff
        .read()
        .ok()
        .and_then(|g| g.clone())
        .unwrap_or(serde_json::Value::Null);
    Json(val)
}

async fn handle_set_studio_handoff(
    State(state): State<DaemonState>,
    Json(payload): Json<serde_json::Value>,
) -> Json<serde_json::Value> {
    if let Ok(mut guard) = state.studio_handoff.write() {
        *guard = if payload.is_null() { None } else { Some(payload) };
    }
    Json(serde_json::json!({ "ok": true }))
}

fn decode_query_component(raw: &str) -> String {
    let bytes = raw.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let h1 = (bytes[i + 1] as char).to_digit(16);
            let h2 = (bytes[i + 2] as char).to_digit(16);
            if let (Some(a), Some(b)) = (h1, h2) {
                out.push(((a << 4) | b) as u8);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

#[derive(Debug, Deserialize)]
struct BlenderRenderHttpRequest {
    stage_id: String,
    manifest: BlenderSceneManifest,
}

async fn handle_blender_capabilities(
    State(state): State<DaemonState>,
    RawQuery(raw_q): RawQuery,
) -> Response {
    let bin_override = raw_q
        .as_deref()
        .and_then(|q| extract_query_param(q, "bin"))
        .map(decode_query_component)
        .filter(|s| !s.trim().is_empty());
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.discover_blender_capabilities(bin_override.as_deref())
    })
    .await
    {
        Ok(caps) => Json(caps).into_response(),
        Err(err) => internal_join_error("Blender discovery worker join error", err),
    }
}

async fn handle_blender_probe(
    State(state): State<DaemonState>,
    RawQuery(raw_q): RawQuery,
) -> Response {
    let bin_override = raw_q
        .as_deref()
        .and_then(|q| extract_query_param(q, "bin"))
        .map(decode_query_component)
        .filter(|s| !s.trim().is_empty());
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.probe_blender_bridge(bin_override.as_deref()))
        .await
    {
        Ok(caps) => Json(caps).into_response(),
        Err(err) => internal_join_error("Blender probe worker join error", err),
    }
}

async fn handle_blender_stage(State(state): State<DaemonState>, body: Bytes) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.stage_blender_glb(&body)).await {
        Ok(Ok(staged)) => Json::<StagedBlenderScene>(staged).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => internal_join_error("Blender stage worker join error", err),
    }
}

async fn handle_blender_stage_glb(
    State(state): State<DaemonState>,
    AxumPath(stage_id): AxumPath<String>,
) -> Response {
    match state.core.get_staged_blender_glb(&stage_id) {
        Ok(bytes) => {
            let mut resp = (StatusCode::OK, Bytes::from(bytes)).into_response();
            resp.headers_mut()
                .insert(CONTENT_TYPE, HeaderValue::from_static("model/gltf-binary"));
            resp
        }
        Err(err) => core_error_response(err),
    }
}

async fn handle_blender_render(
    State(state): State<DaemonState>,
    Json(req): Json<BlenderRenderHttpRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.run_blender_render(&req.stage_id, req.manifest, |_| {})
    })
    .await
    {
        Ok(Ok(res)) => Json::<BlenderRenderResult>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => internal_join_error("Blender render worker join error", err),
    }
}

async fn handle_blender_render_output(
    State(state): State<DaemonState>,
    AxumPath(render_id): AxumPath<String>,
) -> Response {
    match state.core.get_blender_render_output(&render_id) {
        Ok((filename, mime, bytes)) => {
            let safe_filename: String = filename
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
                .collect();
            let disp = format!("attachment; filename=\"{safe_filename}\"");
            let mut resp = (StatusCode::OK, Bytes::from(bytes)).into_response();
            if let Ok(ct) = HeaderValue::from_str(&mime) {
                resp.headers_mut().insert(CONTENT_TYPE, ct);
            }
            if let Ok(cd) = HeaderValue::from_str(&disp) {
                resp.headers_mut().insert(CONTENT_DISPOSITION, cd);
            }
            resp
        }
        Err(err) => core_error_response(err),
    }
}

async fn handle_blender_render_png(
    State(state): State<DaemonState>,
    AxumPath(render_id): AxumPath<String>,
) -> Response {
    handle_blender_render_output(State(state), AxumPath(render_id)).await
}

async fn handle_blender_cancel(State(state): State<DaemonState>) -> Json<serde_json::Value> {
    Json(serde_json::json!({ "cancelled": state.core.cancel_blender_render() }))
}

async fn handle_blender_live_frame(
    State(state): State<DaemonState>,
    AxumPath(stage_id): AxumPath<String>,
    Json(manifest): Json<BlenderSceneManifest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.render_live_blender_frame(&stage_id, manifest))
        .await
    {
        Ok(Ok(res)) => Json::<BlenderRenderResult>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => internal_join_error("Blender live worker join error", err),
    }
}

async fn handle_blender_live_stop(State(state): State<DaemonState>) -> Json<serde_json::Value> {
    Json(serde_json::json!({ "stopped": state.core.stop_live_blender_worker() }))
}

#[derive(Debug, Default, Deserialize)]
struct BlenderIntroAckHttpRequest {
    #[serde(default)]
    version: Option<u32>,
}

async fn handle_blender_intro_ack(
    State(state): State<DaemonState>,
    body: Bytes,
) -> Response {
    let req: BlenderIntroAckHttpRequest = if body.is_empty() {
        BlenderIntroAckHttpRequest::default()
    } else {
        serde_json::from_slice(&body).unwrap_or_default()
    };
    match state
        .core
        .acknowledge_blender_intro(req.version.unwrap_or(1))
    {
        Ok(ver) => Json(serde_json::json!({ "intro_ack_version": ver })).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_blender_bridge_script(State(state): State<DaemonState>) -> Response {
    match state.core.get_blender_bridge_script_info() {
        Ok(info) => Json::<BlenderBridgeScriptInfo>(info).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_static_asset(State(state): State<DaemonState>, req: Request) -> Response {
    let Some(resolver) = &state.static_assets else {
        return (StatusCode::NOT_FOUND, "Not Found").into_response();
    };
    if !matches!(*req.method(), Method::GET | Method::HEAD) {
        return (StatusCode::METHOD_NOT_ALLOWED, "Method Not Allowed").into_response();
    }
    let path = req.uri().path();
    if path.contains("..") || path.contains('\\') {
        return (StatusCode::BAD_REQUEST, "Invalid asset path").into_response();
    }
    let Some((bytes, mime)) = (resolver)(path) else {
        return (StatusCode::NOT_FOUND, "Asset not found").into_response();
    };
    let cache = if path == "/" || path.ends_with(".html") {
        "no-store"
    } else {
        "public, max-age=3600"
    };
    let body = if *req.method() == Method::HEAD {
        Body::empty()
    } else {
        Body::from(bytes)
    };
    Response::builder()
        .status(StatusCode::OK)
        .header(CONTENT_TYPE, mime)
        .header(CACHE_CONTROL, cache)
        .body(body)
        .unwrap_or_else(|_| (StatusCode::INTERNAL_SERVER_ERROR, "Response build error").into_response())
}

async fn handle_manifest(State(state): State<DaemonState>) -> Json<RuntimeManifest> {
    Json(state.core.runtime_manifest())
}

async fn handle_complexes(State(state): State<DaemonState>) -> Json<Vec<ComplexSummary>> {
    Json(state.core.list_complexes())
}

async fn handle_complex_frame(
    State(state): State<DaemonState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    match state.core.load_complex_frame(&id, 1) {
        Ok(frame) => (
            StatusCode::OK,
            [(CONTENT_TYPE, "application/octet-stream")],
            Bytes::from(frame),
        )
            .into_response(),
        Err(err) => core_error_response(err),
    }
}

#[derive(Debug, Serialize)]
struct ErrorResponseBody {
    error: StructuredError,
}

fn core_error_response(err: CoreError) -> Response {
    let status = match &err {
        CoreError::InvalidComplexId(_)
        | CoreError::InvalidLigandCoords { .. }
        | CoreError::NoActiveLigandForCoords { .. }
        | CoreError::InvalidGridBox(_)
        | CoreError::InvalidDockingConfig { .. }
        | CoreError::NoSearchEnginesSelected
        | CoreError::UnsupportedFormat(_)
        | CoreError::EmptyLigandLibrary(_)
        | CoreError::InvalidMeasurement(_)
        | CoreError::InvalidSuperpose(_)
        | CoreError::InvalidMdInput(_)
        | CoreError::InvalidProjectArchive(_)
        | CoreError::CampaignEmptyTarget(_)
        | CoreError::CampaignApoBlindUnconfirmed(_)
        | CoreError::CampaignUnresolvedSet(_)
        | CoreError::InvalidDensityInput { .. } => StatusCode::BAD_REQUEST,
        CoreError::ComplexNotFound { .. }
        | CoreError::LigandNotFound(_)
        | CoreError::BatchNotFound(_)
        | CoreError::MdSessionNotFound(_)
        | CoreError::DensityMapNotFound { .. } => StatusCode::NOT_FOUND,
        CoreError::BatchCancelled(_)
        | CoreError::EngineInstallCancelled(_)
        | CoreError::RevisionConflict(_)
        | CoreError::StaleProjectSession { .. } => StatusCode::CONFLICT,
        CoreError::RequiresLiveWindow(_) => StatusCode::PRECONDITION_REQUIRED,
        CoreError::AccessDenied(_) => StatusCode::FORBIDDEN,
        CoreError::SessionLost(_) => StatusCode::GONE,
        CoreError::NoLigandAtoms(_)
        | CoreError::UnsupportedComputeDevice(_)
        | CoreError::EngineUnsupportedPlatform { .. }
        | CoreError::EngineChecksumMismatch { .. }
        | CoreError::ProjectIntegrityFailed(_)
        | CoreError::StereoDefiningHydrogenLoss { .. } => {
            StatusCode::UNPROCESSABLE_ENTITY
        }
        CoreError::ExternalBinaryFailed { .. }
        | CoreError::EngineInstallFailed { .. } => StatusCode::BAD_GATEWAY,
        CoreError::UnavailableKiteBinary(_) => StatusCode::SERVICE_UNAVAILABLE,
        CoreError::Io { .. }
        | CoreError::WorkingDirIo { .. }
        | CoreError::Parse { .. }
        | CoreError::Serialize(_) => {
            StatusCode::INTERNAL_SERVER_ERROR
        }
    };
    let error = err.to_structured_error();
    (status, Json(ErrorResponseBody { error })).into_response()
}

async fn handle_analyze_superpose(
    State(state): State<DaemonState>,
    Json(req): Json<SuperposeRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.superpose_complexes(&req)).await {
        Ok(Ok(res)) => Json::<SuperposeResult>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Superpose worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_mutate_residue(
    State(state): State<DaemonState>,
    Json(req): Json<PointMutationRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.mutate_residue(&req)).await {
        Ok(Ok(res)) => Json::<PointMutationReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Point mutation worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_alanine_scan(
    State(state): State<DaemonState>,
    Json(req): Json<AlanineScanRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.run_alanine_scan(&req)).await {
        Ok(Ok(res)) => Json::<AlanineScanReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Alanine scan worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_discover_pockets(
    State(state): State<DaemonState>,
    Json(req): Json<PocketDiscoveryRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.discover_pockets(&req)).await {
        Ok(Ok(res)) => Json::<PocketDiscoveryReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Pocket discovery worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_analyze_medchem(
    State(state): State<DaemonState>,
    Json(req): Json<MedChemAnalyzeRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.analyze_medchem(&req)).await {
        Ok(Ok(res)) => Json::<MedChemAnalyzeReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("MedChem worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_mutate_ligand_rgroup(
    State(state): State<DaemonState>,
    Json(req): Json<RGroupMutateRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.mutate_ligand_rgroup(&req)).await {
        Ok(Ok(res)) => Json::<RGroupDesignReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("R-Group worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_md_cryptic_pockets(
    State(state): State<DaemonState>,
    Json(req): Json<MdCrypticPocketRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.track_md_cryptic_pockets(&req)).await {
        Ok(Ok(res)) => Json::<MdCrypticPocketReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("MD cryptic pocket worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_md_ensemble_export(
    State(state): State<DaemonState>,
    Json(req): Json<MdEnsembleExportRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.export_md_medoids_to_ensemble(&req)).await {
        Ok(Ok(res)) => Json::<MdEnsembleExportReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("MD ensemble export worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_extract_pharmacophore(
    State(state): State<DaemonState>,
    Json(req): Json<PharmacophoreExtractRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.extract_pharmacophore(&req)).await {
        Ok(Ok(res)) => Json::<PharmacophoreModel>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Pharmacophore extract worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_screen_pharmacophore(
    State(state): State<DaemonState>,
    Json(req): Json<PharmacophoreScreenRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.screen_pharmacophore_library(&req)).await {
        Ok(Ok(res)) => Json::<PharmacophoreScreenReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Pharmacophore screen worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_fetch_online_structure(
    State(state): State<DaemonState>,
    Json(req): Json<OnlineStructureFetchRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.fetch_online_structure(&req)).await {
        Ok(Ok(res)) => Json::<OnlineStructureFetchReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Online structure fetch worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_fetch_online_ligand(
    State(state): State<DaemonState>,
    Json(req): Json<OnlineLigandFetchRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.fetch_online_ligand(&req)).await {
        Ok(Ok(res)) => Json::<OnlineLigandFetchReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Online ligand fetch worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_search_chembl_actives(
    State(state): State<DaemonState>,
    Json(req): Json<ChemblTargetSearchRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.search_chembl_target_actives(&req)).await {
        Ok(Ok(res)) => Json::<ChemblBioactivityReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("ChEMBL search worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

fn density_json_rejection_response(
    rej: axum::extract::rejection::JsonRejection,
    op_label: &str,
) -> Response {
    let detail = rej.body_text();
    let field = [
        "candidate_poses",
        "centered_coords",
        "centered_ligand_coords",
        "ligand_id",
        "complex_id",
        "map_key",
        "map_base64",
        "sigma_2fofc",
        "sigma_fofc",
        "pocket_radius_angstrom",
        "target_label",
    ]
    .into_iter()
    .find(|name| detail.contains(name))
    .map(str::to_string);
    (
        StatusCode::UNPROCESSABLE_ENTITY,
        Json(ErrorResponseBody {
            error: StructuredError {
                code: KiteErrorCode::InvalidDockingConfig,
                message: format!("Invalid {op_label} request payload: {detail}"),
                field,
                detail: Some(detail),
            },
        }),
    )
        .into_response()
}

async fn handle_density_load(
    State(state): State<DaemonState>,
    payload: Result<Json<DensityLoadRequest>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Json(req) = match payload {
        Ok(json) => json,
        Err(rej) => return density_json_rejection_response(rej, "Density load"),
    };
    let core = Arc::clone(&state.core);
    let session = core.capture_project_session();
    match tokio::task::spawn_blocking(move || {
        core.load_and_validate_density_for_session(&req, &session)
    })
    .await
    {
        Ok(Ok(res)) => Json::<DensityValidationReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Density load worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_density_contour(
    State(state): State<DaemonState>,
    payload: Result<Json<DensityContourRequest>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Json(req) = match payload {
        Ok(json) => json,
        Err(rej) => return density_json_rejection_response(rej, "Density contour"),
    };
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.recontour_cached_density(&req)).await {
        Ok(Ok(res)) => Json::<DensityValidationReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Density contour worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_hydrosite(
    State(state): State<DaemonState>,
    payload: Result<Json<HydroSiteRequest>, axum::extract::rejection::JsonRejection>,
) -> Response {
    let Json(req) = match payload {
        Ok(json) => json,
        Err(rej) => {
            let detail = rej.body_text();
            let field = [
                "pocket_radius_angstrom",
                "temperature_k",
                "grid_spacing_angstrom",
                "max_frames",
                "complex_id",
                "ligand_id",
                "md_session_id",
                "centered_ligand_coords",
                "center_angstrom",
            ]
            .into_iter()
            .find(|name| detail.contains(name))
            .map(str::to_string);
            return (
                StatusCode::UNPROCESSABLE_ENTITY,
                Json(ErrorResponseBody {
                    error: StructuredError {
                        code: KiteErrorCode::InvalidDockingConfig,
                        message: format!("Invalid HydroSite request payload: {detail}"),
                        field,
                        detail: Some(detail),
                    },
                }),
            )
                .into_response();
        }
    };
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.analyze_hydrosite(&req)).await {
        Ok(Ok(res)) => Json::<HydroSiteReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("HydroSite worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_pose_strain(
    State(state): State<DaemonState>,
    Json(req): Json<PoseStrainRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.analyze_pose_strain(&req)).await {
        Ok(Ok(res)) => Json::<PoseStrainReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Pose strain worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

async fn handle_protonation_sensitivity(
    State(state): State<DaemonState>,
    Json(req): Json<ProtonationSensitivityRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.analyze_protonation_sensitivity(&req)).await {
        Ok(Ok(res)) => Json::<ProtonationSensitivityReport>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ErrorResponseBody {
                error: StructuredError {
                    code: KiteErrorCode::InternalError,
                    message: format!("Protonation sensitivity worker join error: {err}"),
                    field: None,
                    detail: None,
                },
            }),
        )
            .into_response(),
    }
}

#[derive(Debug, Deserialize)]
struct PrepInspectRequest {
    id: String,
    #[serde(default)]
    prep: PrepConfig,
    #[serde(default)]
    grid_box: Option<GridBox>,
}

#[derive(Debug, Deserialize)]
struct AutoGridBoxRequest {
    id: String,
    #[serde(default = "default_padding_angstrom")]
    padding_angstrom: f32,
}

fn default_padding_angstrom() -> f32 {
    4.0
}

#[derive(Debug, Deserialize)]
struct InteractionsRequest {
    id: String,
    #[serde(default)]
    centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default)]
    ligand_id: Option<String>,
    #[serde(default)]
    ligand_target_mode: Option<kite_proto::LigandTargetMode>,
}

#[derive(Debug, Deserialize)]
struct SequenceRequest {
    id: String,
    #[serde(default)]
    ligand_id: Option<String>,
    #[serde(default)]
    centered_ligand_coords: Option<Vec<f32>>,
    #[serde(default)]
    ligand_target_mode: Option<kite_proto::LigandTargetMode>,
}

#[derive(Debug, Deserialize)]
struct RemoveLigandRequest {
    ligand_id: String,
}

#[derive(Debug, Serialize)]
struct RemoveLigandResponse {
    removed: bool,
}

#[derive(Debug, Serialize)]
struct ClearLigandsResponse {
    cleared: usize,
}

#[derive(Debug, Deserialize)]
struct BatchCancelRequest {
    #[serde(default)]
    batch_id: Option<String>,
}

#[derive(Debug, Serialize)]
struct BatchCancelResponse {
    cancelled: bool,
}

fn internal_join_error(context: &str, join_err: tokio::task::JoinError) -> Response {
    (
        StatusCode::INTERNAL_SERVER_ERROR,
        Json(ErrorResponseBody {
            error: StructuredError {
                code: KiteErrorCode::InternalError,
                message: format!("{context}: {join_err}"),
                field: None,
                detail: None,
            },
        }),
    )
        .into_response()
}

async fn handle_upload_receptor(
    State(state): State<DaemonState>,
    Json(payload): Json<UploadReceptorRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.register_receptor(payload)).await {
        Ok(Ok(resp)) => Json::<UploadedReceptorResponse>(resp).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Receptor upload worker join error", join_err),
    }
}

async fn handle_upload_ligands(
    State(state): State<DaemonState>,
    Json(payload): Json<UploadLigandsRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.register_ligands(payload)).await {
        Ok(Ok(resp)) => Json::<UploadLigandsResponse>(resp).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Ligand upload worker join error", join_err),
    }
}

async fn handle_list_ligands(State(state): State<DaemonState>) -> Json<Vec<LigandLibraryItem>> {
    Json(state.core.list_ligands())
}

async fn handle_remove_ligand(
    State(state): State<DaemonState>,
    Json(payload): Json<RemoveLigandRequest>,
) -> Response {
    match state.core.remove_ligand(&payload.ligand_id) {
        Ok(removed) => Json(RemoveLigandResponse { removed }).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_clear_ligands(State(state): State<DaemonState>) -> Json<ClearLigandsResponse> {
    Json(ClearLigandsResponse {
        cleared: state.core.clear_ligands(),
    })
}

async fn handle_reset_workspace(State(state): State<DaemonState>) -> Response {
    match state.core.reset_project_workspace() {
        Ok(epoch) => Json(serde_json::json!({ "epoch": epoch })).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_receptor_prep(
    State(state): State<DaemonState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    match state.core.inspect_receptor_prep(&id) {
        Ok(report) => Json::<ReceptorPrepReport>(report).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_receptor_prep_inspect(
    State(state): State<DaemonState>,
    Json(payload): Json<PrepInspectRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.inspect_receptor_prep_with_config_and_box(
            &payload.id,
            &payload.prep,
            payload.grid_box.as_ref(),
        )
    })
    .await
    {
        Ok(Ok(report)) => Json::<ReceptorPrepReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Prep worker join error", join_err),
    }
}

async fn handle_dock_capabilities(State(state): State<DaemonState>) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.docking_capabilities()).await {
        Ok(caps) => Json::<DockingCapabilities>(caps).into_response(),
        Err(join_err) => internal_join_error("Docking capabilities worker join error", join_err),
    }
}

async fn handle_auto_grid_box(
    State(state): State<DaemonState>,
    Json(payload): Json<AutoGridBoxRequest>,
) -> Response {
    match state
        .core
        .auto_grid_box(&payload.id, payload.padding_angstrom)
    {
        Ok(grid_box) => Json::<GridBox>(grid_box).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_blind_grid_box(
    State(state): State<DaemonState>,
    Json(payload): Json<WholeReceptorBoxRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.whole_receptor_grid_box(&payload.id, payload.padding_angstrom.unwrap_or(4.0))
    })
    .await
    {
        Ok(Ok(grid_box)) => Json::<GridBox>(grid_box).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Blind grid box worker join error", join_err),
    }
}

#[derive(Debug, Deserialize)]
struct SetGridBoxRequest {
    id: String,
    grid_box: GridBox,
}

async fn handle_set_grid_box(
    State(state): State<DaemonState>,
    Json(payload): Json<SetGridBoxRequest>,
) -> Response {
    match state.core.set_grid_box(&payload.id, payload.grid_box) {
        Ok(grid_box) => Json::<GridBox>(grid_box).into_response(),
        Err(err) => core_error_response(err),
    }
}

#[derive(Deserialize)]
struct CancelEngineInstallPayload {
    engine_id: EngineId,
}

async fn handle_engines_list(State(state): State<DaemonState>) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.list_docking_engines()).await {
        Ok(list) => Json::<Vec<EngineCatalogEntry>>(list).into_response(),
        Err(join_err) => internal_join_error("Engine list worker join error", join_err),
    }
}

async fn handle_engines_install(
    State(state): State<DaemonState>,
    Json(req): Json<InstallEngineRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.install_docking_engine(req, |_| {})).await {
        Ok(Ok(res)) => Json::<EngineInstallResult>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Engine install worker join error", join_err),
    }
}

async fn handle_engines_cancel(
    State(state): State<DaemonState>,
    Json(req): Json<CancelEngineInstallPayload>,
) -> Response {
    let cancelled = state.core.cancel_engine_install(req.engine_id);
    Json(serde_json::json!({ "cancelled": cancelled })).into_response()
}

async fn handle_engines_uninstall(
    State(state): State<DaemonState>,
    Json(req): Json<UninstallEngineRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.uninstall_docking_engine(req.engine_id)).await {
        Ok(Ok(entry)) => Json::<EngineCatalogEntry>(entry).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Engine uninstall worker join error", join_err),
    }
}

async fn handle_engines_override(
    State(state): State<DaemonState>,
    Json(req): Json<SetEngineBinaryOverrideRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.set_engine_binary_override(req.engine_id, req.binary_path.as_deref())
    })
    .await
    {
        Ok(Ok(entry)) => Json::<EngineCatalogEntry>(entry).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Engine override worker join error", join_err),
    }
}

async fn handle_engines_refresh(State(state): State<DaemonState>) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.refresh_docking_engine_registry()).await {
        Ok(Ok(res)) => Json::<EngineRegistryRefreshResult>(res).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Engine refresh worker join error", join_err),
    }
}

async fn handle_engines_prepare_mmff94(State(state): State<DaemonState>) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.prepare_kite_apex_mmff94()).await {
        Ok(Ok(entry)) => Json::<EngineCatalogEntry>(entry).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("KITE MMFF94 prep worker join error", join_err),
    }
}

async fn handle_engines_set_kite_models(
    State(state): State<DaemonState>,
    Json(req): Json<SetKiteApexModelsRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.set_kite_apex_models_dir(req.models_dir.as_deref())
    })
    .await
    {
        Ok(Ok(entry)) => Json::<EngineCatalogEntry>(entry).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("KITE models link worker join error", join_err),
    }
}

async fn handle_apex_doctor(
    State(state): State<DaemonState>,
    Json(req): Json<ApexDoctorRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.run_apex_doctor(req)).await {
        Ok(Ok(report)) => Json::<ApexDoctorReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Apex doctor worker join error", join_err),
    }
}

async fn handle_apex_calibrate(
    State(state): State<DaemonState>,
    Json(req): Json<ApexCalibrateRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.run_apex_calibrate(req)).await {
        Ok(Ok(report)) => Json::<ApexCalibrationReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Apex calibrate worker join error", join_err),
    }
}

async fn handle_apex_score(
    State(state): State<DaemonState>,
    Json(req): Json<ApexScoreRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.run_apex_score(req)).await {
        Ok(Ok(report)) => Json::<ApexScoreReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Apex score worker join error", join_err),
    }
}

async fn handle_apex_rescore(
    State(state): State<DaemonState>,
    Json(req): Json<ApexRescoreRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    let session = core.capture_project_session();
    match tokio::task::spawn_blocking(move || {
        core.run_apex_rescore_with_progress_for_session(req, session, None, |_| {})
    })
    .await
    {
        Ok(Ok(report)) => Json::<ApexRescoreReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Apex rescore worker join error", join_err),
    }
}

async fn handle_apex_score_batch(
    State(state): State<DaemonState>,
    Json(req): Json<UniversalScoreBatchRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    let session = core.capture_project_session();
    match tokio::task::spawn_blocking(move || {
        core.run_universal_score_batch_with_progress_for_session(req, session, |_| {})
    })
    .await
    {
        Ok(Ok(report)) => Json::<UniversalScoreBatchReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Universal score-batch worker join error", join_err),
    }
}

async fn handle_apex_run_docker(
    State(state): State<DaemonState>,
    Json(req): Json<RunExternalDockerAffinityRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    let session = core.capture_project_session();
    match tokio::task::spawn_blocking(move || {
        core.run_external_docker_affinity_with_progress_for_session(req, session, |_| {})
    })
    .await
    {
        Ok(Ok(report)) => Json::<RunExternalDockerAffinityReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("External docker affinity worker join error", join_err),
    }
}

async fn handle_apex_support(
    State(state): State<DaemonState>,
    Json(req): Json<ApexSupportRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    let session = core.capture_project_session();
    match tokio::task::spawn_blocking(move || {
        core.run_apex_support_with_progress_for_session(req, session, |_| {})
    })
    .await
    {
        Ok(Ok(report)) => Json::<ApexSupportReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Apex-support worker join error", join_err),
    }
}

async fn handle_affinity_validate(
    State(state): State<DaemonState>,
    Json(req): Json<AffinityValidationRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.evaluate_affinity_benchmark(req)).await {
        Ok(Ok(report)) => Json::<AffinityValidationReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Affinity benchmark validation worker join error", join_err),
    }
}

async fn handle_apex_type_raw(
    State(state): State<DaemonState>,
    Json(req): Json<ApexTypeRawRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.run_apex_type_raw(req)).await {
        Ok(Ok(report)) => Json::<ApexTypeRawReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Apex type-raw worker join error", join_err),
    }
}

async fn handle_apex_verify_scores(
    State(state): State<DaemonState>,
    Json(req): Json<ApexVerifyScoresRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.run_apex_verify_scores(req)).await {
        Ok(Ok(report)) => Json::<ApexVerifyScoresReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Apex verify-scores worker join error", join_err),
    }
}

async fn handle_apex_cite(
    State(state): State<DaemonState>,
    Json(req): Json<ApexCiteRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.get_apex_citations(req)).await {
        Ok(Ok(resp)) => Json::<ApexCiteResponse>(resp).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Apex cite worker join error", join_err),
    }
}

async fn handle_apex_licenses(
    State(state): State<DaemonState>,
    Json(req): Json<ApexLicensesRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.get_apex_licenses(req)).await {
        Ok(Ok(resp)) => Json::<ApexLicensesResponse>(resp).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Apex licenses worker join error", join_err),
    }
}

async fn handle_interactions(
    State(state): State<DaemonState>,
    Json(payload): Json<InteractionsRequest>,
) -> Response {
    match state.core.analyze_ligand_interactions_with_mode(
        &payload.id,
        payload.ligand_id.as_deref(),
        payload.centered_ligand_coords.as_deref(),
        payload.ligand_target_mode,
    ) {
        Ok(rows) => Json::<Vec<InteractionRow>>(rows).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_get_sequence(
    State(state): State<DaemonState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.get_complex_sequence(&id, None, None)).await {
        Ok(Ok(report)) => Json::<ComplexSequenceReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Sequence extraction worker join error", join_err),
    }
}

async fn handle_post_sequence(
    State(state): State<DaemonState>,
    Json(payload): Json<SequenceRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.get_complex_sequence_with_mode(
            &payload.id,
            payload.ligand_id.as_deref(),
            payload.centered_ligand_coords.as_deref(),
            payload.ligand_target_mode,
        )
    })
    .await
    {
        Ok(Ok(report)) => Json::<ComplexSequenceReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Sequence extraction worker join error", join_err),
    }
}

async fn handle_measure_geometry(
    State(state): State<DaemonState>,
    Json(req): Json<MeasureGeometryRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.measure_geometry(req)).await {
        Ok(Ok(result)) => Json::<MeasurementResult>(result).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Geometry measurement worker join error", join_err),
    }
}

async fn handle_get_diagram_2d(
    State(state): State<DaemonState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.generate_interaction_diagram_2d(&id, None, None))
        .await
    {
        Ok(Ok(report)) => Json::<InteractionDiagram2dReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("2D diagram worker join error", join_err),
    }
}

async fn handle_post_diagram_2d(
    State(state): State<DaemonState>,
    Json(payload): Json<SequenceRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.generate_interaction_diagram_2d_with_mode(
            &payload.id,
            payload.ligand_id.as_deref(),
            payload.centered_ligand_coords.as_deref(),
            payload.ligand_target_mode,
        )
    })
    .await
    {
        Ok(Ok(report)) => Json::<InteractionDiagram2dReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("2D diagram worker join error", join_err),
    }
}

async fn handle_surface_mesh(
    State(state): State<DaemonState>,
    Json(req): Json<MolecularSurfaceRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.compute_molecular_surface(&req, 1)).await {
        Ok(Ok((frame, _metrics))) => (
            StatusCode::OK,
            [(CONTENT_TYPE, "application/octet-stream")],
            Bytes::from(frame),
        )
            .into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Surface mesh worker join error", join_err),
    }
}

async fn handle_analyze_compare_poses(
    State(state): State<DaemonState>,
    Json(req): Json<PoseComparisonRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.compare_poses(req)).await {
        Ok(Ok(report)) => Json::<PoseComparisonReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Pose comparison worker join error", join_err),
    }
}

fn parse_md_align_query(raw_query: Option<&str>) -> MdAlignMode {
    match raw_query.and_then(|q| extract_query_param(q, "align")) {
        Some("backbone") | Some("Backbone") => MdAlignMode::Backbone,
        Some("none") | Some("None") => MdAlignMode::None,
        _ => MdAlignMode::Ca,
    }
}

fn parse_md_smooth_query(raw_query: Option<&str>) -> usize {
    raw_query
        .and_then(|q| extract_query_param(q, "smooth"))
        .and_then(|v| v.parse::<usize>().ok())
        .map(|w| w.min(15))
        .unwrap_or(0)
}

fn parse_md_ref_query(raw_query: Option<&str>) -> Option<usize> {
    raw_query
        .and_then(|q| {
            extract_query_param(q, "reference_frame").or_else(|| extract_query_param(q, "ref"))
        })
        .and_then(|v| v.parse::<usize>().ok())
}

async fn handle_md_open(
    State(state): State<DaemonState>,
    Json(req): Json<MdOpenRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.open_md_session(req)).await {
        Ok(Ok(summary)) => Json::<MdSessionSummary>(summary).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD open worker join error", join_err),
    }
}

async fn handle_md_upload(
    State(state): State<DaemonState>,
    Json(req): Json<MdUploadRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.upload_md_session(req)).await {
        Ok(Ok(summary)) => Json::<MdSessionSummary>(summary).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD upload worker join error", join_err),
    }
}

async fn handle_md_list(State(state): State<DaemonState>) -> Json<Vec<MdSessionSummary>> {
    Json(state.core.list_md_sessions())
}

#[derive(Debug, Serialize)]
struct MdCloseResponse {
    closed: bool,
}

async fn handle_md_close(
    State(state): State<DaemonState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    match state.core.close_md_session(&id) {
        Ok(closed) => Json(MdCloseResponse { closed }).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_md_topology(
    State(state): State<DaemonState>,
    AxumPath(id): AxumPath<String>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.get_md_topology_pdb(&id)).await {
        Ok(Ok(pdb)) => (
            StatusCode::OK,
            [(CONTENT_TYPE, "text/plain; charset=utf-8")],
            pdb,
        )
            .into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD topology worker join error", join_err),
    }
}

async fn handle_md_frame(
    State(state): State<DaemonState>,
    AxumPath((id, index)): AxumPath<(String, usize)>,
    RawQuery(raw_q): RawQuery,
) -> Response {
    let align_mode = parse_md_align_query(raw_q.as_deref());
    let smooth_window = parse_md_smooth_query(raw_q.as_deref());
    let reference_frame = parse_md_ref_query(raw_q.as_deref());
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.read_md_frame_smoothed_for_ref(&id, index, align_mode, smooth_window, reference_frame, 1)
    })
    .await
    {
        Ok(Ok(frame)) => (
            StatusCode::OK,
            [(CONTENT_TYPE, "application/octet-stream")],
            Bytes::from(frame),
        )
            .into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD frame worker join error", join_err),
    }
}

async fn handle_md_analyze(
    State(state): State<DaemonState>,
    Json(req): Json<MdAnalyzeRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.analyze_md_trajectory(req)).await {
        Ok(Ok(report)) => Json::<MdAnalysisReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD analyze worker join error", join_err),
    }
}

async fn handle_md_geometry(
    State(state): State<DaemonState>,
    Json(req): Json<MdGeometrySeriesRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.compute_md_geometry_series(req)).await {
        Ok(Ok(report)) => Json::<MdGeometrySeriesReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD geometry worker join error", join_err),
    }
}

async fn handle_md_score_frames(
    State(state): State<DaemonState>,
    Json(req): Json<MdBindingEnergyRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.score_md_binding_energy(req)).await {
        Ok(Ok(report)) => Json::<MdBindingEnergyReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD binding energy worker join error", join_err),
    }
}

async fn handle_md_thermodynamics(
    State(state): State<DaemonState>,
    Json(req): Json<MdThermodynamicsRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.parse_md_thermodynamics(req)).await {
        Ok(Ok(report)) => Json::<MdThermodynamicsReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD thermodynamics worker join error", join_err),
    }
}

async fn handle_md_compare(
    State(state): State<DaemonState>,
    Json(req): Json<MdComparisonRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.compare_md_reports(req)).await {
        Ok(Ok(report)) => Json::<MdComparisonReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD comparison worker join error", join_err),
    }
}

async fn handle_md_export(
    State(state): State<DaemonState>,
    AxumPath((id, kind_str)): AxumPath<(String, String)>,
    RawQuery(raw_q): RawQuery,
) -> Response {
    let kind = match kind_str.trim().to_ascii_lowercase().as_str() {
        "time_series" | "timeseries" => MdExportKind::TimeSeries,
        "rmsf" => MdExportKind::Rmsf,
        "contacts" | "hbonds" => MdExportKind::Contacts,
        "interaction_timeline" | "sid" => MdExportKind::InteractionTimeline,
        "pca" | "pca_fel" => MdExportKind::Pca,
        "clusters" => MdExportKind::Clusters,
        "cluster_medoids_pdb" | "medoids_pdb" => MdExportKind::ClusterMedoidsPdb,
        "dssp" | "dssp_timeline" => MdExportKind::Dssp,
        "dccm" => MdExportKind::Dccm,
        "binding_energy" | "energy" => MdExportKind::BindingEnergy,
        other => {
            return core_error_response(CoreError::InvalidMdInput(format!(
                "unsupported MD export kind {other:?}"
            )));
        }
    };
    let expected_report_revision = match raw_q
        .as_deref()
        .and_then(|q| extract_query_param(q, "expected_report_revision"))
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(v) => match v.parse::<u64>() {
            Ok(rev) => Some(rev),
            Err(_) => {
                return core_error_response(CoreError::InvalidMdInput(format!(
                    "invalid expected_report_revision {v:?}"
                )));
            }
        },
        None => None,
    };
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.export_md_csv_checked(&id, kind, expected_report_revision)
    })
    .await
    {
        Ok(Ok((filename, mime, bytes))) => {
            let disp = format!("attachment; filename=\"{filename}\"");
            (
                StatusCode::OK,
                [
                    (CONTENT_TYPE, mime.as_str()),
                    (CONTENT_DISPOSITION, disp.as_str()),
                ],
                Bytes::from(bytes),
            )
                .into_response()
        }
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD export worker join error", join_err),
    }
}

async fn handle_md_snapshot(
    State(state): State<DaemonState>,
    AxumPath((id, index)): AxumPath<(String, usize)>,
    RawQuery(raw_q): RawQuery,
) -> Response {
    let align_mode = parse_md_align_query(raw_q.as_deref());
    let is_ephemeral = raw_q
        .as_deref()
        .and_then(|q| extract_query_param(q, "ephemeral"))
        .is_some_and(|v| matches!(v, "1" | "true" | "yes"));
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.snapshot_md_frame_to_complex_with_options(&id, index, align_mode, is_ephemeral)
    })
    .await
    {
        Ok(Ok(summary)) => Json::<ComplexSummary>(summary).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("MD snapshot worker join error", join_err),
    }
}

async fn handle_dock_run(
    State(state): State<DaemonState>,
    Json(spec): Json<DockingJobSpec>,
) -> Response {
    let core = Arc::clone(&state.core);
    let session = core.capture_project_session();
    match tokio::task::spawn_blocking(move || {
        core.run_docking_job_with_progress_for_session(spec, session, |_| {})
    })
    .await
    {
        Ok(Ok(result)) => Json::<DockingJobResult>(result).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Docking worker join error", join_err),
    }
}

async fn handle_batch_dock_run(
    State(state): State<DaemonState>,
    Json(spec): Json<BatchDockingSpec>,
) -> Response {
    let core = Arc::clone(&state.core);
    let session = core.capture_project_session();
    match tokio::task::spawn_blocking(move || {
        core.run_batch_docking_for_session(spec, &session, |_| {})
    })
    .await
    {
        Ok(Ok(report)) => Json::<BatchDockingReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Batch docking worker join error", join_err),
    }
}

async fn handle_batch_dock_rescore(
    State(state): State<DaemonState>,
    Json(req): Json<BatchRescoreTopRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.run_batch_rescore_top(req, |_| {})).await {
        Ok(Ok(report)) => Json::<BatchDockingReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Batch rescore worker join error", join_err),
    }
}

async fn handle_batch_dock_cancel(
    State(state): State<DaemonState>,
    Json(payload): Json<BatchCancelRequest>,
) -> Json<BatchCancelResponse> {
    Json(BatchCancelResponse {
        cancelled: state.core.cancel_batch_docking(payload.batch_id.as_deref()),
    })
}

async fn handle_inspect_campaign_checkpoint(
    State(state): State<DaemonState>,
    Json(payload): Json<kite_proto::InspectCampaignCheckpointRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.inspect_campaign_checkpoint(&payload.checkpoint_dir)
    })
    .await
    {
        Ok(Ok(summary)) => Json(summary).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Checkpoint inspect worker join error", join_err),
    }
}

async fn handle_generate_3d_conformer(
    State(state): State<DaemonState>,
    Json(payload): Json<kite_proto::GenerateConformerRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.generate_3d_conformer(&payload)).await {
        Ok(Ok(resp)) => Json(resp).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("3D conformer worker join error", join_err),
    }
}

async fn handle_run_kite_script(
    State(state): State<DaemonState>,
    Json(payload): Json<kite_proto::KiteScriptRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.run_kite_script(&payload)).await {
        Ok(rep) => Json(rep).into_response(),
        Err(join_err) => internal_join_error("KITE Script worker join error", join_err),
    }
}

async fn handle_get_batch_report(
    State(state): State<DaemonState>,
    AxumPath(batch_id): AxumPath<String>,
) -> Response {
    match state.core.get_batch_report(&batch_id) {
        Ok(report) => Json::<BatchDockingReport>(report).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_export_batch(
    State(state): State<DaemonState>,
    AxumPath((batch_id, format_str)): AxumPath<(String, String)>,
) -> Response {
    let format = match format_str.trim().to_ascii_lowercase().as_str() {
        "csv" => BatchExportFormat::Csv,
        "affinity_csv" | "affinity-csv" => BatchExportFormat::AffinityCsv,
        "xlsx" => BatchExportFormat::Xlsx,
        other => {
            return core_error_response(CoreError::UnsupportedFormat(format!(
                "unsupported batch export format {other:?}; expected csv, affinity_csv, or xlsx"
            )));
        }
    };
    match state.core.export_batch_results(&batch_id, format) {
        Ok((filename, mime_type, bytes)) => {
            let safe_filename: String = filename
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
                .collect();
            let disp = format!("attachment; filename=\"{safe_filename}\"");
            let mut resp = (StatusCode::OK, Bytes::from(bytes)).into_response();
            if let Ok(ct) = HeaderValue::from_str(&mime_type) {
                resp.headers_mut().insert(CONTENT_TYPE, ct);
            }
            if let Ok(cd) = HeaderValue::from_str(&disp) {
                resp.headers_mut().insert(CONTENT_DISPOSITION, cd);
            }
            resp
        }
        Err(err) => core_error_response(err),
    }
}

async fn handle_export_run_affinity(
    State(state): State<DaemonState>,
    AxumPath((run_id, format_str)): AxumPath<(u32, String)>,
) -> Response {
    let format = match format_str.trim().to_ascii_lowercase().as_str() {
        "csv" => BatchExportFormat::Csv,
        "affinity_csv" | "affinity-csv" => BatchExportFormat::AffinityCsv,
        "xlsx" => BatchExportFormat::Xlsx,
        other => {
            return core_error_response(CoreError::UnsupportedFormat(format!(
                "unsupported run export format {other:?}; expected csv, affinity_csv, or xlsx"
            )));
        }
    };
    match state.core.export_run_affinity_results(run_id, format) {
        Ok((filename, mime_type, bytes)) => {
            let safe_filename: String = filename
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
                .collect();
            let disp = format!("attachment; filename=\"{safe_filename}\"");
            let mut resp = (StatusCode::OK, Bytes::from(bytes)).into_response();
            if let Ok(ct) = HeaderValue::from_str(&mime_type) {
                resp.headers_mut().insert(CONTENT_TYPE, ct);
            }
            if let Ok(cd) = HeaderValue::from_str(&disp) {
                resp.headers_mut().insert(CONTENT_DISPOSITION, cd);
            }
            resp
        }
        Err(err) => core_error_response(err),
    }
}

async fn handle_resolve_campaign(
    State(state): State<DaemonState>,
    Json(spec): Json<MultiProteinBatchSpec>,
) -> Response {
    match state.core.resolve_campaign(&spec) {
        Ok(plan) => Json::<ResolvedMatrixPlan>(plan).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_export_campaign_bundle(
    State(state): State<DaemonState>,
    Json(req): Json<kite_proto::CampaignBundleExportRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.export_multi_protein_bundle(&req)).await {
        Ok(Ok(report)) => Json(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => core_error_response(CoreError::Io {
            path: "campaign_bundle".to_string(),
            source: std::io::Error::other(err.to_string()),
        }),
    }
}

async fn handle_write_campaign_bundle_artifact(
    State(state): State<DaemonState>,
    Json(req): Json<kite_proto::CampaignBundleArtifactWriteRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.write_bundle_visual_artifact(&req)).await {
        Ok(Ok(entry)) => Json(entry).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(err) => core_error_response(CoreError::Io {
            path: "campaign_bundle_artifact".to_string(),
            source: std::io::Error::other(err.to_string()),
        }),
    }
}

async fn handle_multi_protein_batch_run(
    State(state): State<DaemonState>,
    Json(spec): Json<MultiProteinBatchSpec>,
) -> Response {
    let core = Arc::clone(&state.core);
    let session = core.capture_project_session();
    match tokio::task::spawn_blocking(move || {
        core.run_multi_protein_batch_docking_for_session(spec, &session, |_| {})
    })
    .await
    {
        Ok(Ok(report)) => Json::<MultiProteinBatchReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => {
            internal_join_error("Multi-protein batch docking worker join error", join_err)
        }
    }
}

async fn handle_get_multi_protein_report(
    State(state): State<DaemonState>,
    AxumPath(matrix_id): AxumPath<String>,
) -> Response {
    match state.core.get_multi_protein_report(&matrix_id) {
        Ok(report) => Json::<MultiProteinBatchReport>(report).into_response(),
        Err(err) => core_error_response(err),
    }
}

async fn handle_export_multi_protein(
    State(state): State<DaemonState>,
    AxumPath((matrix_id, format_str)): AxumPath<(String, String)>,
) -> Response {
    let format = match format_str.trim().to_ascii_lowercase().as_str() {
        "csv" => BatchExportFormat::Csv,
        "xlsx" => BatchExportFormat::Xlsx,
        other => {
            return core_error_response(CoreError::UnsupportedFormat(format!(
                "unsupported multi-protein export format {other:?}; expected csv or xlsx"
            )));
        }
    };
    match state.core.export_multi_protein_results(&matrix_id, format) {
        Ok((filename, mime_type, bytes)) => {
            let safe_filename: String = filename
                .chars()
                .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '_' | '-' | '.'))
                .collect();
            let disp = format!("attachment; filename=\"{safe_filename}\"");
            let mut resp = (StatusCode::OK, Bytes::from(bytes)).into_response();
            if let Ok(ct) = HeaderValue::from_str(&mime_type) {
                resp.headers_mut().insert(CONTENT_TYPE, ct);
            }
            if let Ok(cd) = HeaderValue::from_str(&disp) {
                resp.headers_mut().insert(CONTENT_DISPOSITION, cd);
            }
            resp
        }
        Err(err) => core_error_response(err),
    }
}

async fn handle_project_audit(State(state): State<DaemonState>) -> Json<ProjectAuditSnapshot> {
    Json(state.core.project_audit_snapshot())
}

async fn handle_project_save(
    State(state): State<DaemonState>,
    Json(req): Json<ProjectSaveRequest>,
) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.save_project(req)).await {
        Ok(Ok((bytes, summary))) => {
            let safe_stem = kite_studio_core::sanitize_artifact_stem(
                &summary.manifest.title,
                "kite_project",
                64,
            );
            let filename = format!("{safe_stem}.kiteproj");
            let disp = format!("attachment; filename=\"{filename}\"");
            let summary_json = serde_json::to_string(&summary).unwrap_or_else(|_| "{}".to_string());
            let mut resp = (StatusCode::OK, Bytes::from(bytes)).into_response();
            let headers = resp.headers_mut();
            headers.insert(
                CONTENT_TYPE,
                HeaderValue::from_static("application/vnd.kite-studio.project+zip"),
            );
            if let Ok(cd) = HeaderValue::from_str(&disp) {
                headers.insert(CONTENT_DISPOSITION, cd);
            }
            if let Ok(xf) = HeaderValue::from_str(&encode_uri_component_ascii(&filename)) {
                headers.insert("x-kite-filename", xf);
            }
            if let Ok(xs) = HeaderValue::from_str(&summary.archive_sha256) {
                headers.insert("x-kite-archive-sha256", xs);
            }
            if let Ok(xm) = HeaderValue::from_str(&encode_uri_component_ascii(&summary_json)) {
                headers.insert("x-kite-summary-json", xm);
            }
            resp
        }
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Project save worker join error", join_err),
    }
}

async fn handle_project_inspect(State(state): State<DaemonState>, body: Bytes) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || {
        core.inspect_project_with_policy(&body, None, &kite_studio_core::ExternalReferencePolicy::Deny)
    })
    .await
    {
        Ok(Ok(report)) => Json::<ProjectInspectReport>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Project inspect worker join error", join_err),
    }
}

async fn handle_project_load(State(state): State<DaemonState>, body: Bytes) -> Response {
    let core = Arc::clone(&state.core);
    match tokio::task::spawn_blocking(move || core.load_project(&body, None)).await {
        Ok(Ok(report)) => Json::<ProjectLoadResponse>(report).into_response(),
        Ok(Err(err)) => core_error_response(err),
        Err(join_err) => internal_join_error("Project load worker join error", join_err),
    }
}

async fn handle_bench_frame(
    State(state): State<DaemonState>,
    AxumPath(size): AxumPath<usize>,
) -> Response {
    if size > MAX_BENCH_BYTES {
        return (
            StatusCode::BAD_REQUEST,
            format!("Benchmark size {size} exceeds limit {MAX_BENCH_BYTES}"),
        )
            .into_response();
    }
    let frame = state.core.generate_bench_frame(size, 1);
    (
        StatusCode::OK,
        [(CONTENT_TYPE, "application/octet-stream")],
        Bytes::from(frame),
    )
        .into_response()
}

async fn handle_agent_ui_ws_upgrade(
    ws: WebSocketUpgrade,
    State(state): State<DaemonState>,
) -> Response {
    ws.on_upgrade(move |socket| agent::handle_agent_ui_ws(socket, state))
}

async fn handle_ws_upgrade(ws: WebSocketUpgrade, State(state): State<DaemonState>) -> Response {
    ws.on_upgrade(move |socket| handle_ws_session(socket, state))
}

#[derive(Debug, Deserialize)]
#[serde(tag = "cmd", rename_all = "snake_case")]
enum WsCommand {
    LoadComplex {
        id: String,
        #[serde(default = "default_request_id")]
        request_id: u64,
    },
    Bench {
        size: usize,
        #[serde(default = "default_request_id")]
        request_id: u64,
    },
    StreamPoses {
        id: String,
        #[serde(default = "default_run_id")]
        run_id: u32,
        #[serde(default = "default_pose_count")]
        count: u32,
        #[serde(default = "default_interval_ms")]
        interval_ms: u64,
    },
    BatchDock {
        spec: Box<BatchDockingSpec>,
    },
    MultiProteinBatchDock {
        spec: Box<MultiProteinBatchSpec>,
    },
    BatchCancel {
        #[serde(default)]
        batch_id: Option<String>,
    },
    Dock {
        spec: Box<DockingJobSpec>,
        #[serde(default = "default_request_id")]
        request_id: u64,
    },
}

#[derive(Debug, Serialize)]
struct WsErrorMessage {
    error: String,
}

fn default_request_id() -> u64 {
    1
}

fn default_run_id() -> u32 {
    1
}

fn default_pose_count() -> u32 {
    60
}

fn default_interval_ms() -> u64 {
    33
}

async fn send_ws_error(socket: &mut WebSocket, msg: impl Into<String>) -> bool {
    let payload = serde_json::to_string(&WsErrorMessage { error: msg.into() })
        .unwrap_or_else(|_| "{\"error\":\"serialization error\"}".to_string());
    socket.send(Message::Text(payload.into())).await.is_ok()
}

async fn handle_ws_session(mut socket: WebSocket, state: DaemonState) {
    while let Some(Ok(msg)) = socket.recv().await {
        let text = match msg {
            Message::Text(t) => t,
            Message::Close(_) => break,
            Message::Ping(payload) => {
                if socket.send(Message::Pong(payload)).await.is_err() {
                    break;
                }
                continue;
            }
            Message::Pong(_) | Message::Binary(_) => continue,
        };

        let cmd: WsCommand = match serde_json::from_str(&text) {
            Ok(cmd) => cmd,
            Err(err) => {
                if !send_ws_error(&mut socket, format!("Invalid command JSON: {err}")).await {
                    break;
                }
                continue;
            }
        };

        match cmd {
            WsCommand::LoadComplex { id, request_id } => {
                match state.core.load_complex_frame(&id, request_id) {
                    Ok(frame) => {
                        if socket.send(Message::Binary(Bytes::from(frame))).await.is_err() {
                            break;
                        }
                    }
                    Err(err) => {
                        if !send_ws_error(&mut socket, err.to_string()).await {
                            break;
                        }
                    }
                }
            }
            WsCommand::Bench { size, request_id } => {
                if size > MAX_BENCH_BYTES {
                    if !send_ws_error(
                        &mut socket,
                        format!("Benchmark size {size} exceeds limit {MAX_BENCH_BYTES}"),
                    )
                    .await
                    {
                        break;
                    }
                    continue;
                }
                let frame = state.core.generate_bench_frame(size, request_id);
                if socket.send(Message::Binary(Bytes::from(frame))).await.is_err() {
                    break;
                }
            }
            WsCommand::StreamPoses {
                id,
                run_id,
                count,
                interval_ms,
            } => {
                if count > MAX_POSE_STREAM_COUNT {
                    if !send_ws_error(
                        &mut socket,
                        format!("Pose count {count} exceeds limit {MAX_POSE_STREAM_COUNT}"),
                    )
                    .await
                    {
                        break;
                    }
                    continue;
                }
                let frames = match state.core.generate_pose_frames(&id, run_id, count) {
                    Ok(frames) => frames,
                    Err(err) => {
                        if !send_ws_error(&mut socket, err.to_string()).await {
                            break;
                        }
                        continue;
                    }
                };

                let delay = Duration::from_millis(interval_ms.min(1000));
                let mut client_closed = false;
                for (idx, frame) in frames.into_iter().enumerate() {
                    if idx > 0 && !delay.is_zero() {
                        tokio::select! {
                            biased;
                            incoming = socket.recv() => {
                                match incoming {
                                    Some(Ok(Message::Close(_))) | None => {
                                        client_closed = true;
                                        break;
                                    }
                                    Some(Ok(Message::Ping(p))) => {
                                        if socket.send(Message::Pong(p)).await.is_err() {
                                            client_closed = true;
                                            break;
                                        }
                                    }
                                    Some(Err(_)) => {
                                        client_closed = true;
                                        break;
                                    }
                                    _ => {}
                                }
                            }
                            _ = tokio::time::sleep(delay) => {}
                        }
                    }

                    if socket.send(Message::Binary(Bytes::from(frame))).await.is_err() {
                        client_closed = true;
                        break;
                    }
                }
                if client_closed {
                    break;
                }
            }
            WsCommand::BatchDock { spec } => {
                let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<BatchProgressEvent>();
                let core = Arc::clone(&state.core);
                let session = core.capture_project_session();
                let join = tokio::task::spawn_blocking(move || {
                    core.run_batch_docking_for_session(*spec, &session, move |event| {
                        let _ = tx.send(event);
                    })
                });

                let mut client_closed = false;
                loop {
                    tokio::select! {
                        maybe_ev = rx.recv() => {
                            match maybe_ev {
                                Some(event) => {
                                    let msg = serde_json::json!({
                                        "type": "batch_progress",
                                        "event": event,
                                    });
                                    let payload = serde_json::to_string(&msg).unwrap_or_default();
                                    if socket.send(Message::Text(payload.into())).await.is_err() {
                                        client_closed = true;
                                        break;
                                    }
                                }
                                None => break,
                            }
                        }
                        incoming = socket.recv() => {
                            match incoming {
                                Some(Ok(Message::Close(_))) | None => {
                                    client_closed = true;
                                    break;
                                }
                                Some(Ok(Message::Ping(p))) => {
                                    if socket.send(Message::Pong(p)).await.is_err() {
                                        client_closed = true;
                                        break;
                                    }
                                }
                                Some(Ok(Message::Text(t))) => {
                                    if let Ok(WsCommand::BatchCancel { batch_id }) =
                                        serde_json::from_str::<WsCommand>(&t)
                                    {
                                        state.core.cancel_batch_docking(batch_id.as_deref());
                                    }
                                }
                                Some(Err(_)) => {
                                    client_closed = true;
                                    break;
                                }
                                _ => {}
                            }
                        }
                    }
                }

                if client_closed {
                    break;
                }

                let final_json = match join.await {
                    Ok(Ok(report)) => serde_json::to_string(&serde_json::json!({
                        "type": "batch_complete",
                        "report": report,
                    }))
                    .ok(),
                    Ok(Err(err)) => serde_json::to_string(&ErrorResponseBody {
                        error: err.to_structured_error(),
                    })
                    .ok(),
                    Err(join_err) => serde_json::to_string(&ErrorResponseBody {
                        error: StructuredError {
                            code: KiteErrorCode::InternalError,
                            message: format!("Batch docking worker join error: {join_err}"),
                            field: None,
                            detail: None,
                        },
                    })
                    .ok(),
                };
                if let Some(payload) = final_json {
                    if socket.send(Message::Text(payload.into())).await.is_err() {
                        break;
                    }
                }
            }
            WsCommand::MultiProteinBatchDock { spec } => {
                let (tx, mut rx) =
                    tokio::sync::mpsc::unbounded_channel::<MultiProteinBatchProgressEvent>();
                let core = Arc::clone(&state.core);
                let session = core.capture_project_session();
                let join = tokio::task::spawn_blocking(move || {
                    core.run_multi_protein_batch_docking_for_session(*spec, &session, move |event| {
                        let _ = tx.send(event);
                    })
                });

                let mut client_closed = false;
                loop {
                    tokio::select! {
                        maybe_ev = rx.recv() => {
                            match maybe_ev {
                                Some(event) => {
                                    let msg = serde_json::json!({
                                        "type": "multi_batch_progress",
                                        "event": event,
                                    });
                                    let payload = serde_json::to_string(&msg).unwrap_or_default();
                                    if socket.send(Message::Text(payload.into())).await.is_err() {
                                        client_closed = true;
                                        break;
                                    }
                                }
                                None => break,
                            }
                        }
                        incoming = socket.recv() => {
                            match incoming {
                                Some(Ok(Message::Close(_))) | None => {
                                    client_closed = true;
                                    break;
                                }
                                Some(Ok(Message::Ping(p))) => {
                                    if socket.send(Message::Pong(p)).await.is_err() {
                                        client_closed = true;
                                        break;
                                    }
                                }
                                Some(Ok(Message::Text(t))) => {
                                    if let Ok(WsCommand::BatchCancel { batch_id }) =
                                        serde_json::from_str::<WsCommand>(&t)
                                    {
                                        state.core.cancel_batch_docking(batch_id.as_deref());
                                    }
                                }
                                Some(Err(_)) => {
                                    client_closed = true;
                                    break;
                                }
                                _ => {}
                            }
                        }
                    }
                }

                if client_closed {
                    break;
                }

                let final_json = match join.await {
                    Ok(Ok(report)) => serde_json::to_string(&serde_json::json!({
                        "type": "multi_batch_complete",
                        "report": report,
                    }))
                    .ok(),
                    Ok(Err(err)) => serde_json::to_string(&ErrorResponseBody {
                        error: err.to_structured_error(),
                    })
                    .ok(),
                    Err(join_err) => serde_json::to_string(&ErrorResponseBody {
                        error: StructuredError {
                            code: KiteErrorCode::InternalError,
                            message: format!(
                                "Multi-protein batch docking worker join error: {join_err}"
                            ),
                            field: None,
                            detail: None,
                        },
                    })
                    .ok(),
                };
                if let Some(payload) = final_json {
                    if socket.send(Message::Text(payload.into())).await.is_err() {
                        break;
                    }
                }
            }
            WsCommand::BatchCancel { batch_id } => {
                let cancelled = state.core.cancel_batch_docking(batch_id.as_deref());
                let payload = serde_json::to_string(&serde_json::json!({
                    "type": "batch_cancelled",
                    "cancelled": cancelled,
                }))
                .unwrap_or_default();
                if socket.send(Message::Text(payload.into())).await.is_err() {
                    break;
                }
            }
            WsCommand::Dock { spec, request_id } => {
                let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel::<DockingProgressEvent>();
                let core = Arc::clone(&state.core);
                let session = core.capture_project_session();
                let join = tokio::task::spawn_blocking(move || {
                    core.run_docking_job_with_progress_for_session(*spec, session, move |event| {
                        let _ = tx.send(event);
                    })
                });

                let mut client_closed = false;
                loop {
                    tokio::select! {
                        maybe_ev = rx.recv() => {
                            match maybe_ev {
                                Some(event) => {
                                    let msg = serde_json::json!({
                                        "type": "docking:progress",
                                        "request_id": request_id,
                                        "event": event,
                                    });
                                    let payload = serde_json::to_string(&msg).unwrap_or_default();
                                    if socket.send(Message::Text(payload.into())).await.is_err() {
                                        client_closed = true;
                                        break;
                                    }
                                }
                                None => break,
                            }
                        }
                        incoming = socket.recv() => {
                            match incoming {
                                Some(Ok(Message::Close(_))) | None => {
                                    client_closed = true;
                                    break;
                                }
                                Some(Ok(Message::Ping(p))) => {
                                    if socket.send(Message::Pong(p)).await.is_err() {
                                        client_closed = true;
                                        break;
                                    }
                                }
                                Some(Err(_)) => {
                                    client_closed = true;
                                    break;
                                }
                                _ => {}
                            }
                        }
                    }
                }
                if client_closed {
                    break;
                }
                let final_json = match join.await {
                    Ok(Ok(result)) => serde_json::to_string(&serde_json::json!({
                        "type": "docking:complete",
                        "request_id": request_id,
                        "result": result,
                    }))
                    .ok(),
                    Ok(Err(err)) => serde_json::to_string(&serde_json::json!({
                        "type": "docking:error",
                        "request_id": request_id,
                        "error": err.to_structured_error(),
                    }))
                    .ok(),
                    Err(join_err) => serde_json::to_string(&serde_json::json!({
                        "type": "docking:error",
                        "request_id": request_id,
                        "error": StructuredError {
                            code: KiteErrorCode::InternalError,
                            message: format!("Docking worker join error: {join_err}"),
                            field: None,
                            detail: None,
                        },
                    }))
                    .ok(),
                };
                if let Some(payload) = final_json {
                    if socket.send(Message::Text(payload.into())).await.is_err() {
                        break;
                    }
                }
            }
        }
    }
}

#[cfg(test)]
#[path = "../../kite-studio-core/tests/common/mod.rs"]
mod mock_common;

#[cfg(test)]
mod tests {
    use super::*;
    use super::mock_common;
    use kite_proto::{decode_frame, FrameKind};
    use std::path::PathBuf;
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    fn workspace_fixtures_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
    }

    async fn raw_http_get(
        addr: SocketAddr,
        path_and_query: &str,
        origin: Option<&str>,
    ) -> (u16, String, Vec<u8>) {
        let mut stream = TcpStream::connect(addr)
            .await
            .expect("should connect to daemon");
        let origin_line = origin
            .map(|o| format!("Origin: {o}\r\n"))
            .unwrap_or_default();
        let req = format!(
            "GET {path_and_query} HTTP/1.1\r\nHost: {addr}\r\n{origin_line}Connection: close\r\n\r\n"
        );
        stream
            .write_all(req.as_bytes())
            .await
            .expect("write request");

        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.expect("read response");

        let split = buf
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .expect("valid HTTP response");
        let head = String::from_utf8_lossy(&buf[..split]).to_string();
        let body = buf[split + 4..].to_vec();

        let status = head
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|code| code.parse::<u16>().ok())
            .expect("HTTP status code");

        (status, head, body)
    }

    #[test]
    fn origin_allowlist_checks_exact_local_and_tauri_origins() {
        assert!(is_allowed_origin("http://localhost"));
        assert!(is_allowed_origin("http://localhost:5173"));
        assert!(is_allowed_origin("http://127.0.0.1:1420"));
        assert!(is_allowed_origin("http://127.0.0.1"));
        assert!(is_allowed_origin("tauri://localhost"));
        assert!(is_allowed_origin("http://tauri.localhost"));

        assert!(!is_allowed_origin("https://evil.example"));
        assert!(!is_allowed_origin("http://localhost.evil.com"));
        assert!(!is_allowed_origin("http://127.0.0.1.evil.com:5173"));
        assert!(!is_allowed_origin("http://192.168.1.10:3000"));
        assert!(!is_allowed_origin("http://localhost:notaport"));
    }

    #[tokio::test]
    async fn enforces_token_and_origin_and_serves_binary_frames() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let daemon = bind_and_serve(core, 0)
            .await
            .expect("daemon should bind ephemeral localhost port");
        assert!(daemon.addr.ip().is_loopback());

        let addr = daemon.addr;
        let token = daemon.token.clone();

        // 1. Missing token -> 401
        let (status, _, _) = raw_http_get(addr, "/api/manifest", Some("http://localhost:5173")).await;
        assert_eq!(status, 401);

        // 2. Wrong token -> 401
        let (status, _, _) =
            raw_http_get(addr, "/api/manifest?token=wrong", Some("http://localhost:5173")).await;
        assert_eq!(status, 401);

        // 3. Valid token but disallowed Origin -> 403
        let (status, _, _) = raw_http_get(
            addr,
            &format!("/api/manifest?token={token}"),
            Some("https://evil.example"),
        )
        .await;
        assert_eq!(status, 403);

        // 4. Valid token + allowed Tauri Origin -> 200 JSON manifest
        let (status, head, body) = raw_http_get(
            addr,
            &format!("/api/manifest?token={token}"),
            Some("tauri://localhost"),
        )
        .await;
        assert_eq!(status, 200);
        assert!(head.contains("access-control-allow-origin: tauri://localhost"));
        let manifest: RuntimeManifest =
            serde_json::from_slice(&body).expect("manifest JSON should parse");
        assert_eq!(manifest.protocol_version, 1);
        assert!(manifest.zero_gpl);
        assert_eq!(manifest.fixtures_count, 3);

        // 5. Complexes list
        let (status, _, body) = raw_http_get(
            addr,
            &format!("/api/complexes?token={token}"),
            Some("http://tauri.localhost"),
        )
        .await;
        assert_eq!(status, 200);
        let complexes: Vec<ComplexSummary> =
            serde_json::from_slice(&body).expect("complexes JSON should parse");
        assert_eq!(complexes.len(), 3);

        // 6. Binary complex frame
        let (status, _, body) = raw_http_get(
            addr,
            &format!("/api/complex/2HYY?token={token}"),
            Some("http://127.0.0.1:5173"),
        )
        .await;
        assert_eq!(status, 200);
        let (header, _) = decode_frame(&body).expect("HTTP binary complex frame must decode");
        assert_eq!(header.kind, FrameKind::TopologyBytes);
        assert_eq!(header.element_count, 2073 + 37);

        // 7. Binary bench frame
        let (status, _, body) = raw_http_get(
            addr,
            &format!("/api/bench/65536?token={token}"),
            None,
        )
        .await;
        assert_eq!(status, 200);
        let (header, payload) = decode_frame(&body).expect("HTTP binary bench frame must decode");
        assert_eq!(header.kind, FrameKind::BenchBlob);
        assert_eq!(payload.len(), 65536);

        // 8. WebSocket endpoint rejects unauthorized token before upgrade
        let (status, _, _) = raw_http_get(addr, "/ws?token=bad", Some("http://localhost:5173")).await;
        assert_eq!(status, 401);

        // 6. GET /api/diagram-2d/2HYY
        let (status, _, body) = raw_http_request(
            addr,
            "GET",
            &format!("/api/diagram-2d/2HYY?token={token}"),
            Some("http://localhost:5173"),
            None,
        )
        .await;
        assert_eq!(status, 200);
        let diagram_2d: InteractionDiagram2dReport =
            serde_json::from_slice(&body).expect("2D diagram JSON");
        assert_eq!(diagram_2d.complex_id, "2HYY");
        assert_eq!(diagram_2d.ligand_res, "STI");
        assert_eq!(diagram_2d.ligand_atoms.len(), 37);
        assert!(!diagram_2d.residues.is_empty());

        daemon.shutdown().await.expect("clean shutdown");
    }

    #[tokio::test]
    async fn websocket_streams_topology_bench_and_pose_frames() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let daemon = bind_and_serve(core, 0)
            .await
            .expect("daemon should bind ephemeral port");
        let addr = daemon.addr;
        let token = daemon.token.clone();

        let mut stream = TcpStream::connect(addr)
            .await
            .expect("connect for WS upgrade");

        let upgrade_req = format!(
            "GET /ws?token={token} HTTP/1.1\r\n\
             Host: {addr}\r\n\
             Origin: http://localhost:5173\r\n\
             Upgrade: websocket\r\n\
             Connection: Upgrade\r\n\
             Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n\
             Sec-WebSocket-Version: 13\r\n\r\n"
        );
        stream
            .write_all(upgrade_req.as_bytes())
            .await
            .expect("send upgrade");

        // Read HTTP 101 response headers
        let mut resp_buf = Vec::new();
        let mut temp = [0u8; 1024];
        let header_end = loop {
            let n = stream.read(&mut temp).await.expect("read upgrade response");
            assert!(n > 0, "unexpected EOF waiting for WS 101");
            resp_buf.extend_from_slice(&temp[..n]);
            if let Some(pos) = resp_buf.windows(4).position(|w| w == b"\r\n\r\n") {
                break pos + 4;
            }
        };
        let head = String::from_utf8_lossy(&resp_buf[..header_end]);
        assert!(head.starts_with("HTTP/1.1 101"), "expected 101, got: {head}");

        let mut leftover = resp_buf[header_end..].to_vec();

        // Send masked client WS text frame helper (RFC 6455)
        async fn send_ws_text(stream: &mut TcpStream, text: &str) {
            let payload = text.as_bytes();
            let mask = [0x12u8, 0x34, 0x56, 0x78];
            let mut frame = Vec::new();
            frame.push(0x81); // FIN + Text
            if payload.len() < 126 {
                frame.push(0x80 | (payload.len() as u8));
            } else {
                frame.push(0x80 | 126);
                frame.extend_from_slice(&(payload.len() as u16).to_be_bytes());
            }
            frame.extend_from_slice(&mask);
            for (i, &b) in payload.iter().enumerate() {
                frame.push(b ^ mask[i % 4]);
            }
            stream.write_all(&frame).await.expect("write ws text");
        }

        // Read one server WS frame helper (RFC 6455)
        async fn read_ws_frame(stream: &mut TcpStream, buf: &mut Vec<u8>) -> (u8, Vec<u8>) {
            async fn ensure_bytes(stream: &mut TcpStream, buf: &mut Vec<u8>, need: usize) {
                while buf.len() < need {
                    let mut tmp = [0u8; 8192];
                    let n = stream.read(&mut tmp).await.expect("read ws bytes");
                    assert!(n > 0, "unexpected WS EOF");
                    buf.extend_from_slice(&tmp[..n]);
                }
            }

            ensure_bytes(stream, buf, 2).await;
            let opcode = buf[0] & 0x0F;
            let len7 = buf[1] & 0x7F;
            let mut offset = 2usize;
            let payload_len = if len7 < 126 {
                len7 as usize
            } else if len7 == 126 {
                ensure_bytes(stream, buf, 4).await;
                offset = 4;
                u16::from_be_bytes([buf[2], buf[3]]) as usize
            } else {
                ensure_bytes(stream, buf, 10).await;
                offset = 10;
                u64::from_be_bytes(buf[2..10].try_into().unwrap()) as usize
            };

            ensure_bytes(stream, buf, offset + payload_len).await;
            let payload = buf[offset..offset + payload_len].to_vec();
            buf.drain(..offset + payload_len);
            (opcode, payload)
        }

        // 1. load_complex
        send_ws_text(
            &mut stream,
            r#"{"cmd":"load_complex","id":"3HTB","request_id":11}"#,
        )
        .await;
        let (op, bin) = read_ws_frame(&mut stream, &mut leftover).await;
        assert_eq!(op, 2); // Binary
        let (hdr, _) = decode_frame(&bin).expect("WS topology frame should decode");
        assert_eq!(hdr.kind, FrameKind::TopologyBytes);
        assert_eq!(hdr.request_id, 11);
        assert_eq!(hdr.element_count, 1310);

        // 2. bench
        send_ws_text(&mut stream, r#"{"cmd":"bench","size":4096,"request_id":22}"#).await;
        let (op, bin) = read_ws_frame(&mut stream, &mut leftover).await;
        assert_eq!(op, 2);
        let (hdr, payload) = decode_frame(&bin).expect("WS bench frame should decode");
        assert_eq!(hdr.kind, FrameKind::BenchBlob);
        assert_eq!(hdr.request_id, 22);
        assert_eq!(payload.len(), 4096);

        // 3. stream_poses (3 poses with interval_ms: 0 for fast test)
        send_ws_text(
            &mut stream,
            r#"{"cmd":"stream_poses","id":"2HYY","run_id":5,"count":3,"interval_ms":0}"#,
        )
        .await;
        for expected_pose in 1..=3 {
            let (op, bin) = read_ws_frame(&mut stream, &mut leftover).await;
            assert_eq!(op, 2);
            let (hdr, payload) = decode_frame(&bin).expect("WS pose frame should decode");
            assert_eq!(hdr.kind, FrameKind::PoseFrame);
            assert_eq!(hdr.element_count, 37);
            let pose = kite_proto::decode_pose_payload(payload).expect("pose payload");
            assert_eq!(pose.run_id, 5);
            assert_eq!(pose.pose_id, expected_pose);
        }

        drop(stream);
        // 6. GET /api/diagram-2d/2HYY
        let (status, _, body) = raw_http_request(
            addr,
            "GET",
            &format!("/api/diagram-2d/2HYY?token={token}"),
            Some("http://localhost:5173"),
            None,
        )
        .await;
        assert_eq!(status, 200);
        let diagram_2d: InteractionDiagram2dReport =
            serde_json::from_slice(&body).expect("2D diagram JSON");
        assert_eq!(diagram_2d.complex_id, "2HYY");
        assert_eq!(diagram_2d.ligand_res, "STI");
        assert_eq!(diagram_2d.ligand_atoms.len(), 37);
        assert!(!diagram_2d.residues.is_empty());

        daemon.shutdown().await.expect("clean shutdown");
    }

    async fn raw_http_request(
        addr: SocketAddr,
        method: &str,
        path_and_query: &str,
        origin: Option<&str>,
        json_body: Option<&str>,
    ) -> (u16, String, Vec<u8>) {
        let mut stream = TcpStream::connect(addr)
            .await
            .expect("should connect to daemon");
        let origin_line = origin
            .map(|o| format!("Origin: {o}\r\n"))
            .unwrap_or_default();
        let body_bytes = json_body.map(str::as_bytes).unwrap_or(&[]);
        let content_headers = if json_body.is_some() {
            format!(
                "Content-Type: application/json\r\nContent-Length: {}\r\n",
                body_bytes.len()
            )
        } else {
            String::new()
        };
        let req = format!(
            "{method} {path_and_query} HTTP/1.1\r\nHost: {addr}\r\n{origin_line}{content_headers}Connection: close\r\n\r\n"
        );
        stream
            .write_all(req.as_bytes())
            .await
            .expect("write request headers");
        if !body_bytes.is_empty() {
            stream
                .write_all(body_bytes)
                .await
                .expect("write request body");
        }

        let mut buf = Vec::new();
        stream.read_to_end(&mut buf).await.expect("read response");

        let split = buf
            .windows(4)
            .position(|w| w == b"\r\n\r\n")
            .expect("valid HTTP response");
        let head = String::from_utf8_lossy(&buf[..split]).to_string();
        let body = buf[split + 4..].to_vec();

        let status = head
            .lines()
            .next()
            .and_then(|l| l.split_whitespace().nth(1))
            .and_then(|code| code.parse::<u16>().ok())
            .expect("HTTP status code");

        (status, head, body)
    }

    #[tokio::test]
    async fn prep_grid_interactions_and_dock_endpoints_enforce_auth_and_round_trip() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let daemon = bind_and_serve(core, 0)
            .await
            .expect("daemon should bind ephemeral port");
        let addr = daemon.addr;
        let token = daemon.token.clone();

        // CORS OPTIONS preflight advertises POST
        let (status, head, _) = raw_http_request(
            addr,
            "OPTIONS",
            "/api/dock/run",
            Some("http://localhost:5173"),
            None,
        )
        .await;
        assert_eq!(status, 204);
        assert!(head.to_ascii_lowercase().contains("post"));

        // Unauthorized POST rejected with 401
        let (status, _, _) = raw_http_request(
            addr,
            "POST",
            "/api/grid-box/auto",
            Some("http://localhost:5173"),
            Some(r#"{"id":"2HYY","padding_angstrom":4.0}"#),
        )
        .await;
        assert_eq!(status, 401);

        // Evil origin POST rejected with 403
        let (status, _, _) = raw_http_request(
            addr,
            "POST",
            &format!("/api/grid-box/auto?token={token}"),
            Some("https://attacker.invalid"),
            Some(r#"{"id":"2HYY","padding_angstrom":4.0}"#),
        )
        .await;
        assert_eq!(status, 403);

        // 1. GET /api/prep/{id}
        for (id, expected_waters) in [("2HYY", 51usize), ("4DFR", 189usize), ("3HTB", 220usize)] {
            let (status, _, body) = raw_http_request(
                addr,
                "GET",
                &format!("/api/prep/{id}?token={token}"),
                Some("http://localhost:5173"),
                None,
            )
            .await;
            assert_eq!(status, 200);
            let prep: ReceptorPrepReport =
                serde_json::from_slice(&body).expect("prep report JSON");
            assert_eq!(prep.complex_id, id);
            assert_eq!(prep.water_count, expected_waters);
        }

        // 2. POST /api/grid-box/auto
        let (status, _, body) = raw_http_request(
            addr,
            "POST",
            &format!("/api/grid-box/auto?token={token}"),
            Some("http://localhost:5173"),
            Some(r#"{"id":"2HYY","padding_angstrom":4.0}"#),
        )
        .await;
        assert_eq!(status, 200);
        let grid_box: GridBox = serde_json::from_slice(&body).expect("grid box JSON");
        assert_eq!(grid_box.padding_angstrom, 4.0);
        assert!(grid_box.size.iter().all(|&s| s >= 12.0));

        // 3. POST /api/interactions (crystal pose)
        let (status, _, body) = raw_http_request(
            addr,
            "POST",
            &format!("/api/interactions?token={token}"),
            Some("http://localhost:5173"),
            Some(r#"{"id":"2HYY","centered_ligand_coords":null}"#),
        )
        .await;
        assert_eq!(status, 200);
        let interactions: Vec<InteractionRow> =
            serde_json::from_slice(&body).expect("interactions JSON");
        assert!(!interactions.is_empty());

        // 4. POST /api/dock/run
        let mock_bin = mock_common::get_or_compile_mock_kite();
        let mut spec = DockingJobSpec {
            complex_id: "2HYY".to_string(),
            grid_box,
            num_modes: 5,
            exhaustiveness: 8,
            seed: 42,
            ..Default::default()
        };
        spec.execution.kite_bin_path = Some(mock_bin.display().to_string());
        let spec_json = serde_json::to_string(&spec).expect("serialize spec");
        let (status, _, body) = raw_http_request(
            addr,
            "POST",
            &format!("/api/dock/run?token={token}"),
            Some("http://localhost:5173"),
            Some(&spec_json),
        )
        .await;
        assert_eq!(status, 200);
        let dock_res: DockingJobResult =
            serde_json::from_slice(&body).expect("docking result JSON");
        assert_eq!(dock_res.complex_id, "2HYY");
        assert_eq!(dock_res.engine_mode, "kite-apex:apex");
        assert_eq!(dock_res.poses.len(), 5);

        // 5. POST /api/interactions with Pose #2 coords_centered
        let pose2_req = serde_json::json!({
            "id": "2HYY",
            "centered_ligand_coords": dock_res.poses[1].coords_centered,
        })
        .to_string();
        let (status, _, body) = raw_http_request(
            addr,
            "POST",
            &format!("/api/interactions?token={token}"),
            Some("http://localhost:5173"),
            Some(&pose2_req),
        )
        .await;
        assert_eq!(status, 200);
        let pose2_interactions: Vec<InteractionRow> =
            serde_json::from_slice(&body).expect("pose 2 interactions JSON");
        let hb_count = pose2_interactions
            .iter()
            .filter(|r| r.kind == kite_proto::InteractionKind::HydrogenBond)
            .count();
        assert_eq!(hb_count, dock_res.poses[1].hbond_count);

        // 6. GET /api/diagram-2d/2HYY
        let (status, _, body) = raw_http_request(
            addr,
            "GET",
            &format!("/api/diagram-2d/2HYY?token={token}"),
            Some("http://localhost:5173"),
            None,
        )
        .await;
        assert_eq!(status, 200);
        let diagram_2d: InteractionDiagram2dReport =
            serde_json::from_slice(&body).expect("2D diagram JSON");
        assert_eq!(diagram_2d.complex_id, "2HYY");
        assert_eq!(diagram_2d.ligand_res, "STI");
        assert_eq!(diagram_2d.ligand_atoms.len(), 37);
        assert!(!diagram_2d.residues.is_empty());

        daemon.shutdown().await.expect("clean shutdown");
    }

    #[tokio::test]
    async fn static_assets_and_studio_handoff_round_trip() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let resolver: StaticAssetResolver = Arc::new(|path: &str| match path {
            "/" | "/index.html" => Some((
                b"<!doctype html><html><body>KITE Studio</body></html>".to_vec(),
                infer_mime_type("index.html", None),
            )),
            "/assets/app.js" => Some((
                b"console.log('kite');".to_vec(),
                infer_mime_type(path, Some("application/octet-stream")),
            )),
            "/weights/rt_hdr_alb_nrm.tza" => Some((
                vec![1u8, 2, 3, 4],
                infer_mime_type(path, None),
            )),
            _ => None,
        });

        let daemon = bind_and_serve_with_assets(core, 0, Some(resolver))
            .await
            .expect("daemon with static assets should bind");
        let addr = daemon.addr;
        let token = daemon.token.clone();

        // Static frontend GET routes succeed without token and preserve web MIME types
        let (status, head, body) = raw_http_get(addr, "/", None).await;
        assert_eq!(status, 200);
        assert!(head.to_ascii_lowercase().contains("content-type: text/html"));
        assert!(String::from_utf8_lossy(&body).contains("KITE Studio"));

        let (status, head, _) = raw_http_get(addr, "/assets/app.js", None).await;
        assert_eq!(status, 200);
        assert!(head.to_ascii_lowercase().contains("application/javascript"));

        let (status, head, body) =
            raw_http_get(addr, "/weights/rt_hdr_alb_nrm.tza", None).await;
        assert_eq!(status, 200);
        assert!(head.to_ascii_lowercase().contains("application/octet-stream"));
        assert_eq!(body, vec![1u8, 2, 3, 4]);

        // Traversal rejected even on static path
        let (status, _, _) = raw_http_get(addr, "/../../etc/passwd", None).await;
        assert_eq!(status, 400);

        // Protected API routes still require token + allowed Origin
        let (status, _, _) = raw_http_get(addr, "/api/manifest", Some("http://localhost")).await;
        assert_eq!(status, 401);
        let (status, _, _) = raw_http_get(addr, "/api/studio/handoff", None).await;
        assert_eq!(status, 401);
        let (status, _, _) = raw_http_get(
            addr,
            &format!("/?token={token}"),
            Some("https://evil.example"),
        )
        .await;
        assert_eq!(status, 403);

        // Handoff state round-trip via authenticated POST/GET
        let handoff_payload = serde_json::json!({
            "complexId": "2HYY",
            "presetId": "waxy-sss",
            "cameraSnapshot": { "position": [0, 0, 42], "target": [0, 0, 0], "up": [0, 1, 0], "fovDeg": 36 }
        });
        let (status, _, _) = raw_http_request(
            addr,
            "POST",
            &format!("/api/studio/handoff?token={token}"),
            Some(&daemon.base_url()),
            Some(&handoff_payload.to_string()),
        )
        .await;
        assert_eq!(status, 200);

        let (status, _, body) = raw_http_get(
            addr,
            &format!("/api/studio/handoff?token={token}"),
            Some(&daemon.base_url()),
        )
        .await;
        assert_eq!(status, 200);
        let roundtrip: serde_json::Value =
            serde_json::from_slice(&body).expect("handoff JSON should parse");
        assert_eq!(roundtrip["complexId"], "2HYY");
        assert_eq!(roundtrip["presetId"], "waxy-sss");

        let browser_url = daemon.browser_studio_url(Some("2HYY"), true);
        assert!(browser_url.contains("tab=studio"));
        assert!(browser_url.contains("handoff=1"));
        assert!(browser_url.contains("complex=2HYY"));
        assert!(browser_url.contains(&format!("token={token}")));

        // dir_asset_resolver rejects parent traversal cleanly
        let fixtures_resolver = dir_asset_resolver(workspace_fixtures_dir());
        assert!(fixtures_resolver("/2HYY.pdb").is_some());
        assert!(fixtures_resolver("/../Cargo.toml").is_none());

        daemon.shutdown().await.expect("clean shutdown");
    }

    #[tokio::test]
    async fn ks63_http_hydrosite_enforces_parameter_bounds_and_rejects_null_or_empty() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let daemon = bind_and_serve_with_assets(core, 0, None)
            .await
            .expect("embedded daemon starts");
        let addr = daemon.addr;
        let token = daemon.token.clone();
        let origin = daemon.base_url();
        let path = format!("/api/analyze/hydrosite?token={token}");

        // 1) Omitted optional fields use defaults (6.5 A, 300 K) -> 200 OK
        let (status, _, body) = raw_http_request(
            addr,
            "POST",
            &path,
            Some(&origin),
            Some(r#"{"complex_id":"2HYY"}"#),
        )
        .await;
        assert_eq!(status, 200, "omitted defaults must succeed, got: {}", String::from_utf8_lossy(&body));
        let rep: HydroSiteReport = serde_json::from_slice(&body).expect("parse HydroSiteReport");
        assert!((rep.pocket_radius_angstrom - 6.5).abs() < 1e-4);
        assert!((rep.temperature_k - 300.0).abs() < 1e-3);

        // 2) Inclusive boundaries -> 200 OK
        for payload in [
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":4.0,"temperature_k":250.0}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":10.0,"temperature_k":350.0}"#,
        ] {
            let (status, _, body) = raw_http_request(addr, "POST", &path, Some(&origin), Some(payload)).await;
            assert_eq!(status, 200, "valid boundary {payload} must succeed: {}", String::from_utf8_lossy(&body));
        }

        // 3) Out-of-range numeric values -> 400 BAD_REQUEST with structured JSON error
        for (payload, expected_field) in [
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":6.5,"temperature_k":-5.0}"#, "temperature_k"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":6.5,"temperature_k":200.0}"#, "temperature_k"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":0.0,"temperature_k":300.0}"#, "pocket_radius_angstrom"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":99.0,"temperature_k":990.0}"#, "pocket_radius_angstrom"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":3.99,"temperature_k":300.0}"#, "pocket_radius_angstrom"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":10.01,"temperature_k":300.0}"#, "pocket_radius_angstrom"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":6.5,"temperature_k":249.9}"#, "temperature_k"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":6.5,"temperature_k":350.1}"#, "temperature_k"),
        ] {
            let (status, _, body) = raw_http_request(addr, "POST", &path, Some(&origin), Some(payload)).await;
            assert_eq!(status, 400, "invalid {payload} must return 400, got {status}: {}", String::from_utf8_lossy(&body));
            let text = String::from_utf8_lossy(&body);
            assert!(text.contains(expected_field), "400 response must identify {expected_field}, got: {text}");
        }

        // 4) Explicit null or empty string -> 4xx structured JSON error (never silently defaulted!)
        for (payload, expected_field) in [
            (r#"{"complex_id":"2HYY","temperature_k":null}"#, "temperature_k"),
            (r#"{"complex_id":"2HYY","temperature_k":""}"#, "temperature_k"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":null}"#, "pocket_radius_angstrom"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":""}"#, "pocket_radius_angstrom"),
        ] {
            let (status, _, body) = raw_http_request(addr, "POST", &path, Some(&origin), Some(payload)).await;
            assert!(
                status == 400 || status == 422,
                "explicit null/empty {payload} must return 400/422, got {status}: {}",
                String::from_utf8_lossy(&body)
            );
            let parsed: serde_json::Value = serde_json::from_slice(&body)
                .unwrap_or_else(|_| panic!("expected structured JSON error for {payload}, got: {}", String::from_utf8_lossy(&body)));
            let msg = parsed["error"]["message"].as_str().unwrap_or("");
            assert!(
                msg.contains(expected_field) || parsed["error"]["field"].as_str() == Some(expected_field),
                "structured 4xx error for {payload} must mention {expected_field}, got: {parsed}"
            );
        }

        daemon.shutdown().await.expect("clean shutdown");
    }

    #[tokio::test]
    async fn ks66_ks69_ks70_ks71_http_hydrosite_strict_contracts() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let daemon = bind_and_serve_with_assets(core, 0, None)
            .await
            .expect("embedded daemon starts");
        let addr = daemon.addr;
        let token = daemon.token.clone();
        let origin = daemon.base_url();
        let path = format!("/api/analyze/hydrosite?token={token}");

        // KS-66: Missing ligand_id -> 404, blank ligand_id -> 400, invalid centered_ligand_coords -> 400
        let (st, _, body) = raw_http_request(
            addr,
            "POST",
            &path,
            Some(&origin),
            Some(r#"{"complex_id":"2HYY","ligand_id":"Missing13"}"#),
        )
        .await;
        assert_eq!(st, 404, "Missing13 ligand_id must return 404, got: {}", String::from_utf8_lossy(&body));

        for payload in [
            r#"{"complex_id":"2HYY","ligand_id":"   "}"#,
            r#"{"complex_id":"2HYY","centered_ligand_coords":[]}"#,
            r#"{"complex_id":"2HYY","centered_ligand_coords":[0.0,0.0]}"#,
            r#"{"complex_id":"2HYY","centered_ligand_coords":[0.0,0.0,0.0]}"#,
        ] {
            let (st, _, body) = raw_http_request(addr, "POST", &path, Some(&origin), Some(payload)).await;
            assert_eq!(st, 400, "KS-66 invalid payload {payload} must return 400, got: {}", String::from_utf8_lossy(&body));
        }

        // KS-70: Nonexistent / closed md_session_id -> 404; blank md_session_id -> 400
        let (st, _, body) = raw_http_request(
            addr,
            "POST",
            &path,
            Some(&origin),
            Some(r#"{"complex_id":"2HYY","md_session_id":"closed13"}"#),
        )
        .await;
        assert_eq!(st, 404, "unknown md_session_id must return 404, got: {}", String::from_utf8_lossy(&body));

        let (st, _, body) = raw_http_request(
            addr,
            "POST",
            &path,
            Some(&origin),
            Some(r#"{"complex_id":"2HYY","md_session_id":"   "}"#),
        )
        .await;
        assert_eq!(st, 400, "blank md_session_id must return 400, got: {}", String::from_utf8_lossy(&body));

        // KS-71: Tiny f64 boundary overruns MUST return 400, while just-inside & exact boundaries return 200
        for (payload, field) in [
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":10.0000001,"temperature_k":350.000001}"#, "pocket_radius_angstrom"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":3.99999999,"temperature_k":300.0}"#, "pocket_radius_angstrom"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":6.5,"temperature_k":249.999999}"#, "temperature_k"),
            (r#"{"complex_id":"2HYY","pocket_radius_angstrom":6.5,"temperature_k":350.000001}"#, "temperature_k"),
            (r#"{"complex_id":"2HYY","grid_spacing_angstrom":0.49999999}"#, "grid_spacing_angstrom"),
            (r#"{"complex_id":"2HYY","grid_spacing_angstrom":1.25000001}"#, "grid_spacing_angstrom"),
            (r#"{"complex_id":"2HYY","max_frames":0}"#, "max_frames"),
            (r#"{"complex_id":"2HYY","max_frames":5001}"#, "max_frames"),
        ] {
            let (st, _, body) = raw_http_request(addr, "POST", &path, Some(&origin), Some(payload)).await;
            assert_eq!(st, 400, "KS-71/KS-69 invalid {payload} must return 400, got: {}", String::from_utf8_lossy(&body));
            let text = String::from_utf8_lossy(&body);
            assert!(text.contains(field), "400 body must mention {field}: {text}");
        }

        for payload in [
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":4.00000001,"temperature_k":250.000001,"grid_spacing_angstrom":0.50000001}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":9.99999999,"temperature_k":349.999999,"grid_spacing_angstrom":1.24999999}"#,
            r#"{"complex_id":"2HYY","pocket_radius_angstrom":4.25,"temperature_k":298.15}"#,
        ] {
            let (st, _, body) = raw_http_request(addr, "POST", &path, Some(&origin), Some(payload)).await;
            assert_eq!(st, 200, "KS-71 valid inside-bound {payload} must return 200, got: {}", String::from_utf8_lossy(&body));
        }
        // Verify exact f64 precision roundtrip (no f32 drift like 298.1499938964844)
        let (st, _, body) = raw_http_request(
            addr,
            "POST",
            &path,
            Some(&origin),
            Some(r#"{"complex_id":"2HYY","pocket_radius_angstrom":4.25,"temperature_k":298.15}"#),
        )
        .await;
        assert_eq!(st, 200);
        let rep: HydroSiteReport = serde_json::from_slice(&body).expect("parse f64 report");
        assert_eq!(rep.pocket_radius_angstrom, 4.25);
        assert_eq!(rep.temperature_k, 298.15);

        daemon.shutdown().await.expect("clean shutdown");
    }

    #[tokio::test]
    async fn ks72_ks78_http_density_and_apo_error_contracts() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let apo_pdb = "\
ATOM      1  CA  ALA A   1      10.000  10.000  10.000  1.00 20.00           C\n\
ATOM      2  CA  ALA A   2      12.000  10.000  10.000  1.00 20.00           C\n\
ATOM      3  CA  ALA A   3      10.000  12.000  10.000  1.00 20.00           C\n\
END\n";
        core.register_receptor(kite_proto::UploadReceptorRequest {
            filename: "apo_http_ks78.pdb".to_string(),
            content: apo_pdb.to_string(),
            format: Some(kite_proto::ReceptorFormat::Pdb),
            id: Some("APO_HTTP_KS78".to_string()),
        })
        .expect("register apo");

        let daemon = bind_and_serve_with_assets(core, 0, None)
            .await
            .expect("embedded daemon starts");
        let addr = daemon.addr;
        let token = daemon.token.clone();
        let origin = daemon.base_url();

        // KS-78: Apo + explicit [] on HydroSite -> HTTP 400, INVALID_LIGAND_COORDS, field="centered_ligand_coords", actionable text
        let hs_path = format!("/api/analyze/hydrosite?token={token}");
        let (st, _, body) = raw_http_request(
            addr,
            "POST",
            &hs_path,
            Some(&origin),
            Some(r#"{"complex_id":"APO_HTTP_KS78","centered_ligand_coords":[]}"#),
        )
        .await;
        assert_eq!(st, 400, "KS-78 apo [] must return 400, got: {}", String::from_utf8_lossy(&body));
        let parsed: serde_json::Value = serde_json::from_slice(&body).expect("json error");
        assert_eq!(parsed["error"]["code"], "INVALID_LIGAND_COORDS");
        assert_eq!(parsed["error"]["field"], "centered_ligand_coords");
        let msg = parsed["error"]["message"].as_str().unwrap_or("");
        assert!(msg.contains("No active ligand is available"), "KS-78 msg: {msg}");
        assert!(!msg.contains("expected 0 floats"), "KS-78 msg must not say expected 0 floats: {msg}");

        // KS-72: Density load JSON rejection (wrong type / null centered_coords) -> structured 422 JSON
        let dl_path = format!("/api/analyze/density/load?token={token}");
        let (st, _, body) = raw_http_request(
            addr,
            "POST",
            &dl_path,
            Some(&origin),
            Some(r#"{"complex_id":"2HYY","candidate_poses":[{"pose_rank":1,"label":"bad","centered_coords":null}]}"#),
        )
        .await;
        assert_eq!(st, 422, "invalid candidate_poses null must return 422, got: {}", String::from_utf8_lossy(&body));
        let parsed: serde_json::Value = serde_json::from_slice(&body).expect("422 json");
        assert_eq!(parsed["error"]["code"], "INVALID_DOCKING_CONFIG");

        // Helper: encode a tiny synthetic CCP4 map as base64 without external crates
        fn make_ccp4_bytes(
            dims: [i32; 3],
            m_cell: [i32; 3],
            origin: [f32; 3],
            cell_len: [f32; 3],
            vals: &[f32],
        ) -> Vec<u8> {
            let [nx, ny, nz] = dims;
            let [mx, my, mz] = m_cell;
            let mut hdr = vec![0u8; 1024];
            let put_i32 = |buf: &mut [u8], word: usize, v: i32| {
                buf[(word - 1) * 4..word * 4].copy_from_slice(&v.to_le_bytes());
            };
            let put_f32 = |buf: &mut [u8], word: usize, v: f32| {
                buf[(word - 1) * 4..word * 4].copy_from_slice(&v.to_le_bytes());
            };
            put_i32(&mut hdr, 1, nx);
            put_i32(&mut hdr, 2, ny);
            put_i32(&mut hdr, 3, nz);
            put_i32(&mut hdr, 4, 2);
            put_i32(&mut hdr, 8, mx);
            put_i32(&mut hdr, 9, my);
            put_i32(&mut hdr, 10, mz);
            put_f32(&mut hdr, 11, cell_len[0]);
            put_f32(&mut hdr, 12, cell_len[1]);
            put_f32(&mut hdr, 13, cell_len[2]);
            put_f32(&mut hdr, 14, 90.0);
            put_f32(&mut hdr, 15, 90.0);
            put_f32(&mut hdr, 16, 90.0);
            put_i32(&mut hdr, 17, 1);
            put_i32(&mut hdr, 18, 2);
            put_i32(&mut hdr, 19, 3);
            let mut min_v = f32::INFINITY;
            let mut max_v = f32::NEG_INFINITY;
            let mut sum = 0.0f64;
            for &v in vals {
                min_v = min_v.min(v);
                max_v = max_v.max(v);
                sum += f64::from(v);
            }
            let mean = (sum / vals.len().max(1) as f64) as f32;
            let rms = (vals
                .iter()
                .map(|&v| {
                    let d = f64::from(v - mean);
                    d * d
                })
                .sum::<f64>()
                / vals.len().max(1) as f64)
                .sqrt() as f32;
            put_f32(&mut hdr, 20, min_v);
            put_f32(&mut hdr, 21, max_v);
            put_f32(&mut hdr, 22, mean);
            put_f32(&mut hdr, 50, origin[0]);
            put_f32(&mut hdr, 51, origin[1]);
            put_f32(&mut hdr, 52, origin[2]);
            hdr[52 * 4..53 * 4].copy_from_slice(b"MAP ");
            put_f32(&mut hdr, 55, rms);
            let mut out = Vec::with_capacity(1024 + vals.len() * 4);
            out.extend_from_slice(&hdr);
            for &v in vals {
                out.extend_from_slice(&v.to_le_bytes());
            }
            out
        }

        fn b64_encode(bytes: &[u8]) -> String {
            const TAB: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
            let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
            for chunk in bytes.chunks(3) {
                let b0 = chunk[0] as u32;
                let b1 = *chunk.get(1).unwrap_or(&0) as u32;
                let b2 = *chunk.get(2).unwrap_or(&0) as u32;
                let n = (b0 << 16) | (b1 << 8) | b2;
                out.push(TAB[((n >> 18) & 63) as usize] as char);
                out.push(TAB[((n >> 12) & 63) as usize] as char);
                out.push(if chunk.len() > 1 { TAB[((n >> 6) & 63) as usize] as char } else { '=' });
                out.push(if chunk.len() > 2 { TAB[(n & 63) as usize] as char } else { '=' });
            }
            out
        }

        // KS-83 / KS-84 over HTTP: flat map & apo complex return null metrics + explicit scoring_status
        let flat_vals = vec![1.0f32; 8 * 8 * 8];
        let flat_b64 = b64_encode(&make_ccp4_bytes([8, 8, 8], [8, 8, 8], [0.0, 0.0, 0.0], [8.0, 8.0, 8.0], &flat_vals));
        let flat_req = serde_json::json!({
            "complex_id": "2HYY",
            "source_kind": "local_ccp4",
            "map_base64": flat_b64,
            "map_filename": "flat_http.mrc"
        });
        let (st, _, body) = raw_http_request(
            addr,
            "POST",
            &dl_path,
            Some(&origin),
            Some(&flat_req.to_string()),
        )
        .await;
        assert_eq!(st, 200, "KS-83 flat map HTTP 200 expected: {}", String::from_utf8_lossy(&body));
        let flat_rep: serde_json::Value = serde_json::from_slice(&body).expect("flat json");
        assert_eq!(flat_rep["scoring_status"], "unscorable");
        assert_eq!(flat_rep["verdict"], "unscorable");
        assert!(flat_rep["ligand_rscc"].is_null());
        assert!(flat_rep["ligand_rsr"].is_null());
        assert!(flat_rep["unsupported_atom_count"].is_null());

        // KS-84 over HTTP: Apo receptor with valid varying map -> not_applicable + null metrics (never fake Good / 0.00 / 1.00)
        let mut vary_vals = vec![0.0f32; 8 * 8 * 8];
        for z in 0..8 {
            for y in 0..8 {
                for x in 0..8 {
                    let dx = x as f32 - 4.0;
                    let dy = y as f32 - 4.0;
                    let dz = z as f32 - 4.0;
                    vary_vals[z * 64 + y * 8 + x] = (-0.5 * (dx * dx + dy * dy + dz * dz)).exp();
                }
            }
        }
        let vary_b64 = b64_encode(&make_ccp4_bytes([8, 8, 8], [8, 8, 8], [6.0, 6.0, 6.0], [8.0, 8.0, 8.0], &vary_vals));
        let apo_req = serde_json::json!({
            "complex_id": "APO_HTTP_KS78",
            "source_kind": "local_ccp4",
            "map_base64": vary_b64,
            "map_filename": "vary_apo.mrc"
        });
        let (st, _, body) = raw_http_request(
            addr,
            "POST",
            &dl_path,
            Some(&origin),
            Some(&apo_req.to_string()),
        )
        .await;
        assert_eq!(st, 200, "KS-84 apo HTTP 200 expected: {}", String::from_utf8_lossy(&body));
        let apo_rep: serde_json::Value = serde_json::from_slice(&body).expect("apo json");
        assert_eq!(apo_rep["scoring_status"], "not_applicable");
        assert_eq!(apo_rep["verdict"], "not_applicable");
        assert!(apo_rep["ligand_rscc"].is_null());
        assert!(apo_rep["ligand_rsr"].is_null());

        // KS-81 / KS-82 over HTTP: Two valid maps with same filename but different diff payload get distinct map_key;
        // failed 400 load MUST NOT evict the valid cached entry!
        let rec_path = format!("/api/analyze/density/contour?token={token}");
        let pair_a_req = serde_json::json!({
            "complex_id": "APO_HTTP_KS78",
            "source_kind": "local_ccp4",
            "map_base64": vary_b64,
            "map_filename": "same_name.mrc",
            "diff_map_base64": vary_b64,
            "diff_map_filename": "diff_v1.mrc"
        });
        let (st_a, _, body_a) = raw_http_request(addr, "POST", &dl_path, Some(&origin), Some(&pair_a_req.to_string())).await;
        assert_eq!(st_a, 200, "pair_a: {}", String::from_utf8_lossy(&body_a));
        let rep_a: serde_json::Value = serde_json::from_slice(&body_a).unwrap();
        let key_a = rep_a["map_key"].as_str().expect("key_a").to_string();

        let single_b_req = serde_json::json!({
            "complex_id": "APO_HTTP_KS78",
            "source_kind": "local_ccp4",
            "map_base64": vary_b64,
            "map_filename": "same_name.mrc"
        });
        let (st_b, _, body_b) = raw_http_request(addr, "POST", &dl_path, Some(&origin), Some(&single_b_req.to_string())).await;
        assert_eq!(st_b, 200, "single_b: {}", String::from_utf8_lossy(&body_b));
        let rep_b: serde_json::Value = serde_json::from_slice(&body_b).unwrap();
        let key_b = rep_b["map_key"].as_str().expect("key_b").to_string();
        assert_ne!(key_a, key_b, "KS-81: same primary + absent diff MUST get distinct map_key");

        // Trigger rejected loads (404 missing complex, 400 invalid coords, 500 corrupt map) -> MUST NOT evict key_a!
        let missing_complex_req = serde_json::json!({
            "complex_id": "NO_SUCH_COMPLEX_KS82",
            "source_kind": "local_ccp4",
            "map_base64": vary_b64,
            "map_filename": "missing_complex.mrc"
        });
        let (st_404, _, _) = raw_http_request(addr, "POST", &dl_path, Some(&origin), Some(&missing_complex_req.to_string())).await;
        assert_eq!(st_404, 404, "KS-82: missing complex must fail with 404");

        let bad_coords_req = serde_json::json!({
            "complex_id": "APO_HTTP_KS78",
            "source_kind": "local_ccp4",
            "map_base64": vary_b64,
            "map_filename": "bad_coords.mrc",
            "centered_ligand_coords": []
        });
        let (st_400, _, _) = raw_http_request(addr, "POST", &dl_path, Some(&origin), Some(&bad_coords_req.to_string())).await;
        assert_eq!(st_400, 400, "KS-82: invalid centered_ligand_coords must fail with 400");

        let bad_map_req = serde_json::json!({
            "complex_id": "APO_HTTP_KS78",
            "source_kind": "local_ccp4",
            "map_base64": b64_encode(b"not_a_valid_ccp4_map"),
            "map_filename": "broken.mrc"
        });
        let (st_bad, _, _) = raw_http_request(addr, "POST", &dl_path, Some(&origin), Some(&bad_map_req.to_string())).await;
        assert!(st_bad >= 400, "KS-82: broken map must fail with 4xx/5xx, got {st_bad}");

        let recontour_a = serde_json::json!({
            "complex_id": "APO_HTTP_KS78",
            "map_key": key_a,
            "sigma_2fofc": 1.3
        });
        let (st_rc, _, body_rc) = raw_http_request(addr, "POST", &rec_path, Some(&origin), Some(&recontour_a.to_string())).await;
        assert_eq!(st_rc, 200, "KS-82: key_a must survive rejected 404/400/500 loads, got: {}", String::from_utf8_lossy(&body_rc));

        daemon.shutdown().await.expect("clean shutdown");
    }

    #[tokio::test]
    async fn ks87_ks88_ks89_http_density_lru_rank_validation_and_error_contracts() {
        let core = StudioCore::new(workspace_fixtures_dir());
        let complex = core.load_complex("2HYY").expect("load 2HYY");
        let base_xyz: Vec<f32> = complex
            .ligand_atoms
            .iter()
            .flat_map(|a| [a.x, a.y, a.z])
            .collect();
        let shift_xyz = |dx: f32| -> Vec<f32> {
            base_xyz
                .as_chunks::<3>()
                .0
                .iter()
                .flat_map(|c| [c[0] + dx, c[1], c[2]])
                .collect()
        };

        let make_shifted_mrc = |shift: i32, scale: f32| -> Vec<u8> {
            let n = 36usize;
            let mut buf = vec![0u8; 1024];
            let wi = |b: &mut [u8], w: usize, v: i32| b[w * 4..w * 4 + 4].copy_from_slice(&v.to_le_bytes());
            let wf = |b: &mut [u8], w: usize, v: f32| b[w * 4..w * 4 + 4].copy_from_slice(&v.to_le_bytes());
            wi(&mut buf, 0, n as i32);
            wi(&mut buf, 1, n as i32);
            wi(&mut buf, 2, n as i32);
            wi(&mut buf, 3, 2);
            wi(&mut buf, 4, shift);
            wi(&mut buf, 7, n as i32);
            wi(&mut buf, 8, n as i32);
            wi(&mut buf, 9, n as i32);
            wf(&mut buf, 10, n as f32);
            wf(&mut buf, 11, n as f32);
            wf(&mut buf, 12, n as f32);
            wf(&mut buf, 13, 90.0);
            wf(&mut buf, 14, 90.0);
            wf(&mut buf, 15, 90.0);
            wi(&mut buf, 16, 1);
            wi(&mut buf, 17, 2);
            wi(&mut buf, 18, 3);
            wf(&mut buf, 19, -3.0 * scale);
            wf(&mut buf, 20, 3.0 * scale);
            wf(&mut buf, 21, 0.0);
            wi(&mut buf, 22, 1);
            buf[208..216].copy_from_slice(b"MAP DA\0\0");
            wf(&mut buf, 54, scale);
            for s in 0..n {
                for r in 0..n {
                    for c in 0..n {
                        let x = (c as i32 + shift).rem_euclid(n as i32) as f64;
                        let val = scale * ((x - 15.0).cos() + (r as f64 - 14.0).cos() + (s as f64 - 18.0).cos()) as f32;
                        buf.extend_from_slice(&val.to_le_bytes());
                    }
                }
            }
            buf
        };

        let daemon = bind_and_serve_with_assets(core, 0, None)
            .await
            .expect("daemon starts");
        let addr = daemon.addr;
        let token = daemon.token.clone();
        let origin = daemon.base_url();
        let dl_path = format!("/api/analyze/density/load?token={token}");
        let rc_path = format!("/api/analyze/density/contour?token={token}");

        // KS-87 HTTP: A B C D -> recontour A (1.2σ) -> load E -> B evicted (404), A survives (200)
        let b64_a = kite_studio_core::encode_base64_standard(&make_shifted_mrc(0, 1.0));
        let b64_b = kite_studio_core::encode_base64_standard(&make_shifted_mrc(1, 1.1));
        let b64_c = kite_studio_core::encode_base64_standard(&make_shifted_mrc(2, 1.2));
        let b64_d = kite_studio_core::encode_base64_standard(&make_shifted_mrc(3, 1.3));
        let b64_e = kite_studio_core::encode_base64_standard(&make_shifted_mrc(4, 1.4));

        let mut keys = Vec::new();
        for (name, b64) in [("A.mrc", &b64_a), ("B.mrc", &b64_b), ("C.mrc", &b64_c), ("D.mrc", &b64_d)] {
            let body_req = serde_json::json!({
                "complex_id": "2HYY",
                "source_kind": "local_ccp4",
                "map_base64": b64,
                "map_filename": name
            });
            let (st, _, resp) = raw_http_request(addr, "POST", &dl_path, Some(&origin), Some(&body_req.to_string())).await;
            assert_eq!(st, 200, "load {name}: {}", String::from_utf8_lossy(&resp));
            let val: serde_json::Value = serde_json::from_slice(&resp).unwrap();
            keys.push(val["map_key"].as_str().unwrap().to_string());
        }
        let (key_a, key_b) = (keys[0].clone(), keys[1].clone());

        // Touch A at 1.2σ
        let (st, _, resp) = raw_http_request(
            addr,
            "POST",
            &rc_path,
            Some(&origin),
            Some(&serde_json::json!({"complex_id":"2HYY","map_key":key_a,"sigma_2fofc":1.2}).to_string()),
        ).await;
        assert_eq!(st, 200, "recontour A: {}", String::from_utf8_lossy(&resp));

        // Load E
        let (st, _, resp) = raw_http_request(
            addr,
            "POST",
            &dl_path,
            Some(&origin),
            Some(&serde_json::json!({"complex_id":"2HYY","source_kind":"local_ccp4","map_base64":b64_e,"map_filename":"E.mrc"}).to_string()),
        ).await;
        assert_eq!(st, 200, "load E: {}", String::from_utf8_lossy(&resp));

        // A must survive (200), B must be evicted (404 DENSITY_MAP_NOT_FOUND, field map_key)
        let (st_a, _, body_a) = raw_http_request(
            addr,
            "POST",
            &rc_path,
            Some(&origin),
            Some(&serde_json::json!({"complex_id":"2HYY","map_key":key_a,"sigma_2fofc":1.9}).to_string()),
        ).await;
        assert_eq!(st_a, 200, "KS-87: A must still be cached: {}", String::from_utf8_lossy(&body_a));

        let (st_b, _, body_b) = raw_http_request(
            addr,
            "POST",
            &rc_path,
            Some(&origin),
            Some(&serde_json::json!({"complex_id":"2HYY","map_key":key_b,"sigma_2fofc":1.5}).to_string()),
        ).await;
        assert_eq!(st_b, 404, "KS-87/KS-89: evicted B must return 404: {}", String::from_utf8_lossy(&body_b));
        let pb: serde_json::Value = serde_json::from_slice(&body_b).unwrap();
        assert_eq!(pb["error"]["code"], "DENSITY_MAP_NOT_FOUND");
        assert_eq!(pb["error"]["field"], "map_key");

        // KS-88 HTTP: [0], [1,1], 13th duplicate -> 400 INVALID_DENSITY_INPUT with exact field
        let zero_req = serde_json::json!({
            "complex_id": "2HYY",
            "map_key": key_a,
            "sigma_2fofc": 1.0,
            "candidate_poses": [{"pose_rank": 0, "label": "z", "centered_coords": shift_xyz(0.5)}]
        });
        let (st0, _, b0) = raw_http_request(addr, "POST", &rc_path, Some(&origin), Some(&zero_req.to_string())).await;
        assert_eq!(st0, 400, "KS-88 [0]: {}", String::from_utf8_lossy(&b0));
        let p0: serde_json::Value = serde_json::from_slice(&b0).unwrap();
        assert_eq!(p0["error"]["code"], "INVALID_DENSITY_INPUT");
        assert_eq!(p0["error"]["field"], "candidate_poses[0].pose_rank");

        let dup_req = serde_json::json!({
            "complex_id": "2HYY",
            "map_key": key_a,
            "sigma_2fofc": 1.0,
            "candidate_poses": [
                {"pose_rank": 1, "label": "a", "centered_coords": shift_xyz(0.5)},
                {"pose_rank": 1, "label": "b", "centered_coords": shift_xyz(1.0)}
            ]
        });
        let (st_dup, _, b_dup) = raw_http_request(addr, "POST", &rc_path, Some(&origin), Some(&dup_req.to_string())).await;
        assert_eq!(st_dup, 400, "KS-88 [1,1]: {}", String::from_utf8_lossy(&b_dup));
        let p_dup: serde_json::Value = serde_json::from_slice(&b_dup).unwrap();
        assert_eq!(p_dup["error"]["field"], "candidate_poses[1].pose_rank");

        // KS-89 HTTP: missing map_base64, bad base64 (primary & diff), empty/corrupt/truncated MRC -> 400 INVALID_DENSITY_INPUT
        let mrc_bytes = make_shifted_mrc(0, 1.0);
        let trunc_b64 = kite_studio_core::encode_base64_standard(&mrc_bytes[..1100]);
        let bad_cases = vec![
            ("missing_map_base64", serde_json::json!({"complex_id":"2HYY","source_kind":"local_ccp4"}), "map_base64"),
            ("bad_b64", serde_json::json!({"complex_id":"2HYY","source_kind":"local_ccp4","map_base64":"!!!bad!!!"}), "map_base64"),
            ("bad_diff_b64", serde_json::json!({"complex_id":"2HYY","source_kind":"local_ccp4","map_base64":b64_a,"diff_map_base64":"!!!bad!!!"}), "diff_map_base64"),
            ("empty_mrc", serde_json::json!({"complex_id":"2HYY","source_kind":"local_ccp4","map_base64":""}), "map_base64"),
            ("bad_hdr", serde_json::json!({"complex_id":"2HYY","source_kind":"local_ccp4","map_base64":kite_studio_core::encode_base64_standard(b"not_mrc")}), "map_base64"),
            ("trunc_mrc", serde_json::json!({"complex_id":"2HYY","source_kind":"local_ccp4","map_base64":trunc_b64}), "map_base64"),
        ];
        for (name, payload, exp_field) in bad_cases {
            let (st_e, _, body_e) = raw_http_request(addr, "POST", &dl_path, Some(&origin), Some(&payload.to_string())).await;
            assert_eq!(st_e, 400, "KS-89 HTTP {name} expected 400, got {st_e}: {}", String::from_utf8_lossy(&body_e));
            let pe: serde_json::Value = serde_json::from_slice(&body_e).unwrap();
            assert_eq!(pe["error"]["code"], "INVALID_DENSITY_INPUT", "KS-89 {name}: {pe}");
            assert_eq!(pe["error"]["field"], exp_field, "KS-89 {name}: {pe}");
            let msg_lc = pe["error"]["message"].as_str().unwrap_or("").to_ascii_lowercase();
            assert!(!msg_lc.contains("trajectory") && !msg_lc.contains("measurement"), "KS-89 leak in {name}: {msg_lc}");
        }

        // Recovery of existing key_a after errors
        let (st_rec, _, body_rec) = raw_http_request(
            addr,
            "POST",
            &rc_path,
            Some(&origin),
            Some(&serde_json::json!({"complex_id":"2HYY","map_key":key_a,"sigma_2fofc":1.0}).to_string()),
        ).await;
        assert_eq!(st_rec, 200, "KS-89 recovery: {}", String::from_utf8_lossy(&body_rec));
        let rec_json: serde_json::Value = serde_json::from_slice(&body_rec).unwrap();
        let rscc = rec_json["ligand_rscc"].as_f64().expect("numeric rscc");
        assert!((rscc - 0.155).abs() < 0.005, "expected ~0.155 RSCC on qa14 map, got {rscc}");

        // KS-92 HTTP: explicit ligand_target_mode="none" on crystal-bearing 2HYY MUST NEVER score Crystal STI
        let (st_np, _, body_np) = raw_http_request(
            addr,
            "POST",
            &rc_path,
            Some(&origin),
            Some(
                &serde_json::json!({
                    "complex_id": "2HYY",
                    "map_key": key_a,
                    "sigma_2fofc": 1.9,
                    "ligand_target_mode": "none",
                    "target_label": "No Pose (7ZYS · Failed)"
                })
                .to_string(),
            ),
        )
        .await;
        assert_eq!(st_np, 200, "KS-92 HTTP map-only recontour: {}", String::from_utf8_lossy(&body_np));
        let np_json: serde_json::Value = serde_json::from_slice(&body_np).unwrap();
        assert_eq!(np_json["scoring_status"], "not_applicable");
        assert_eq!(np_json["scoring_reason"], "no_active_ligand_target");
        assert!(np_json["ligand_rscc"].is_null());
        assert!(np_json["ligand_rsr"].is_null());
        assert_eq!(np_json["total_heavy_atoms"], 0);
        assert_eq!(np_json["valid_sample_count"], 0);
        assert_eq!(np_json["atom_supports"].as_array().map(|a| a.len()), Some(0));

        for (ep, payload) in [
            (format!("/api/analyze/strain?token={token}"), serde_json::json!({"complex_id":"2HYY","ligand_target_mode":"none"})),
            (format!("/api/analyze/protonation?token={token}"), serde_json::json!({"complex_id":"2HYY","assay_ph":7.4,"ligand_target_mode":"none"})),
            (format!("/api/analyze/alanine-scan?token={token}"), serde_json::json!({"complex_id":"2HYY","ligand_target_mode":"none"})),
            (format!("/api/analyze/hydrosite?token={token}"), serde_json::json!({"complex_id":"2HYY","ligand_target_mode":"none"})),
            (format!("/api/analyze/medchem?token={token}"), serde_json::json!({"complex_id":"2HYY","ligand_target_mode":"none"})),
            (format!("/api/analyze/pharmacophore/extract?token={token}"), serde_json::json!({"complex_id":"2HYY","ligand_target_mode":"none"})),
            (format!("/api/interactions?token={token}"), serde_json::json!({"id":"2HYY","ligand_target_mode":"none"})),
        ] {
            let (st_blk, _, body_blk) = raw_http_request(addr, "POST", &ep, Some(&origin), Some(&payload.to_string())).await;
            assert_eq!(st_blk, 422, "KS-92 HTTP {ep} expected 422 NoLigandAtoms, got {st_blk}: {}", String::from_utf8_lossy(&body_blk));
            let pb: serde_json::Value = serde_json::from_slice(&body_blk).unwrap();
            assert_eq!(pb["error"]["code"], "NO_LIGAND_ATOMS", "KS-92 HTTP {ep}: {pb}");
        }

        // Sequence remains open under ligand_target_mode="none" with 0 crystal pocket highlights
        let (st_sq, _, body_sq) = raw_http_request(
            addr,
            "POST",
            &format!("/api/sequence?token={token}"),
            Some(&origin),
            Some(&serde_json::json!({"id":"2HYY","ligand_target_mode":"none"}).to_string()),
        )
        .await;
        assert_eq!(st_sq, 200, "KS-92 HTTP sequence: {}", String::from_utf8_lossy(&body_sq));
        let sq_json: serde_json::Value = serde_json::from_slice(&body_sq).unwrap();
        assert_eq!(sq_json["pocket_residue_count"], 0);

        daemon.shutdown().await.expect("clean shutdown");
    }
}
