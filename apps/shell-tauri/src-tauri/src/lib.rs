mod single_instance;

use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::Arc;
use std::time::Duration;

use kite_proto::{
    AffinityValidationReport, AffinityValidationRequest, AlanineScanReport, AlanineScanRequest,
    ApexCalibrateRequest,
    ApexCalibrationReport, ApexCiteRequest, ApexCiteResponse, ApexDoctorReport, ApexDoctorRequest,
    ApexLicensesRequest, ApexLicensesResponse, ApexRescoreReport, ApexRescoreRequest,
    ApexScoreReport, ApexScoreRequest, ApexSupportReport, ApexSupportRequest, ApexTypeRawReport,
    ApexTypeRawRequest, ApexVerifyScoresReport, ApexVerifyScoresRequest, AppUpdateCheckReport,
    AppUpdateDownloadRequest, AppUpdateDownloadResult, BatchDockingReport,
    BatchDockingSpec, BatchExportFormat, BatchProgressEvent, BatchRescoreTopRequest,
    BlenderBridgeScriptInfo, BlenderCapabilities, BlenderRenderProgress, BlenderRenderResult,
    BlenderSceneManifest, BugReportRequest, BugReportSubmitResult, ChemblBioactivityReport,
    ChemblTargetSearchRequest, ComplexSequenceReport, ComplexSummary, CopilotChatMessage,
    CopilotConfig, CopilotConfigView, CopilotModelListReport, CopilotProviderKind,
    CopilotProviderTestReport, CopilotStreamEvent, DensityContourRequest, DensityLoadRequest,
    DensityValidationReport, DiagnosticsPreviewRequest, DockingCapabilities, DockingJobResult,
    DockingJobSpec, DockingProgressEvent, EngineCatalogEntry, EngineId,
    EngineInstallProgressEvent, EngineInstallResult, EngineRegistryRefreshResult, GridBox,
    HydroSiteReport, HydroSiteRequest,
    InstallEngineRequest, InteractionDiagram2dReport, InteractionRow,
    KiteErrorCode, LigandLibraryItem, LocalCliFlavor, MdAlignMode, MdAnalysisReport,
    MdAnalyzeRequest, MdBindingEnergyReport, MdBindingEnergyRequest, MdComparisonReport,
    MdComparisonRequest, MdCrypticPocketReport, MdCrypticPocketRequest, MdEnsembleExportReport,
    MdEnsembleExportRequest, MdExportKind, MdGeometrySeriesReport, MdGeometrySeriesRequest,
    MdOpenRequest, MdSessionSummary, MdThermodynamicsReport, MdThermodynamicsRequest,
    MdUploadRequest, MeasureGeometryRequest, MeasurementResult, MedChemAnalyzeReport,
    MedChemAnalyzeRequest, MolecularSurfaceRequest,
    MultiProteinBatchProgressEvent, MultiProteinBatchReport, MultiProteinBatchSpec,
    OfflineDiagnosticsExportResult, OfflinePolicyStatus, OnlineLigandFetchReport,
    OnlineLigandFetchRequest, OnlineStructureFetchReport, OnlineStructureFetchRequest,
    PendingApprovalSummary, PharmacophoreExtractRequest, PharmacophoreModel,
    PharmacophoreScreenReport, PharmacophoreScreenRequest, PocketDiscoveryReport, PocketDiscoveryRequest, PointMutationReport,
    PointMutationRequest, PoseComparisonReport,
    PoseComparisonRequest, PoseStrainReport, PoseStrainRequest, PrepConfig,
    ProtonationSensitivityReport, ProtonationSensitivityRequest,
    ProjectAuditSnapshot, ProjectInspectReport, ProjectSaveRequest, ReceptorPrepReport,
    ResolvedMatrixPlan, RGroupDesignReport, RGroupMutateRequest,
    RunExternalDockerAffinityReport, RunExternalDockerAffinityRequest,
    RuntimeManifest, SanitizedDiagnostics, SetEngineBinaryOverrideRequest, SetKiteApexModelsRequest,
    StagedBlenderScene, StructuredError, SuperposeRequest, SuperposeResult, UiRelayClientMsg,
    UninstallEngineRequest, UniversalScoreBatchReport, UniversalScoreBatchRequest, UploadLigandsRequest,
    UploadLigandsResponse, UploadReceptorRequest, UploadedReceptorResponse, UsageSurveyRequest,
    UsageSurveySubmitResult, WorkbenchUiState,
};
use kite_studio_core::{ExternalReferencePolicy, StudioCore};
use single_instance::{
    acquire_single_instance_lock, desktop_instance_file_path,
    forward_to_running_instance_with_retry, non_default_desktop_scope_hash, percent_decode_header,
    remove_desktop_instance_file_if_owned, resolve_cli_startup_paths,
    spawn_single_instance_server, strip_windows_verbatim_path, AcquireOutcome, OpenRequestEvent,
    SingleInstanceGuard,
};
use tauri::ipc::{Channel, InvokeBody, InvokeResponseBody, Request, Response};
use tauri::{Emitter, Manager};

#[cfg(target_os = "macos")]
mod macos_app_nap {
    use objc2::rc::Retained;
    use objc2::runtime::{NSObjectProtocol, ProtocolObject};
    use objc2_foundation::{ns_string, NSActivityOptions, NSProcessInfo};

    /// RAII guard holding an NSProcessInfo activity assertion so macOS App Nap does not
    /// throttle background WKWebView timers or WebGPU rendering while AI Bridge is ON.
    pub(crate) struct AppNapGuard {
        token: Retained<ProtocolObject<dyn NSObjectProtocol>>,
    }

    // SAFETY: Apple documents that the opaque activity token returned by
    // `-[NSProcessInfo beginActivityWithOptions:reason:]` is safe to retain
    // and end via `-[NSProcessInfo endActivity:]` from any thread.
    unsafe impl Send for AppNapGuard {}

    impl AppNapGuard {
        pub(crate) fn begin_ai_bridge() -> Self {
            let info = NSProcessInfo::processInfo();
            let options = NSActivityOptions::UserInitiatedAllowingIdleSystemSleep
                | NSActivityOptions::LatencyCritical;
            let token = info.beginActivityWithOptions_reason(
                options,
                ns_string!("KITE Studio AI Bridge active"),
            );
            Self { token }
        }
    }

    impl Drop for AppNapGuard {
        fn drop(&mut self) {
            let info = NSProcessInfo::processInfo();
            // SAFETY: `self.token` was obtained from `beginActivityWithOptions_reason`
            // on the shared `NSProcessInfo` instance and is ended once on Drop.
            unsafe {
                info.endActivity(&self.token);
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod macos_app_nap {
    pub(crate) struct AppNapGuard;

    impl AppNapGuard {
        pub(crate) fn begin_ai_bridge() -> Self {
            Self
        }
    }
}

struct AppState {
    core: StudioCore,
    agent_broker: Arc<kite_studiod::agent::AgentBroker>,
    copilot_broker: Arc<kite_studiod::copilot::CopilotBroker>,
    active_stream_id: Arc<AtomicU32>,
    browser_daemon: tokio::sync::Mutex<Option<kite_studiod::RunningDaemon>>,
    blender_viewer_state: std::sync::RwLock<serde_json::Value>,
    ai_bridge_enabled: std::sync::atomic::AtomicBool,
    ai_bridge_record: tokio::sync::Mutex<Option<kite_proto::AgentSessionRecord>>,
    ai_bridge_app_nap_guard: std::sync::Mutex<Option<macos_app_nap::AppNapGuard>>,
    startup_files: std::sync::Mutex<Vec<PathBuf>>,
    frontend_ready: AtomicBool,
    previous_crash_detected: bool,
    previous_crash_version: Option<String>,
    _single_instance_guard: Option<SingleInstanceGuard>,
}

const MAX_STARTUP_FILE_BYTES: u64 = 256 * 1024 * 1024;

#[derive(Debug, Clone, serde::Serialize)]
struct AiBridgeStatusInfo {
    enabled: bool,
    ui_connected: bool,
    mode: Option<String>,
    base_url: Option<String>,
    ws_url: Option<String>,
    ui_token: Option<String>,
    agent_token: Option<String>,
    artifact_dir: Option<String>,
    status: Option<serde_json::Value>,
}

#[derive(Debug, Clone, serde::Serialize)]
struct BrowserStudioLaunchInfo {
    url: String,
    base_url: String,
    token: String,
    launched: bool,
    launched_browser: Option<String>,
    note: Option<String>,
}

fn try_spawn_browser(program: &str, args: &[&str]) -> bool {
    std::process::Command::new(program)
        .args(args)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .is_ok()
}

fn launch_url_in_webgpu_browser(url: &str) -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        let is_wsl = std::env::var_os("WSL_DISTRO_NAME").is_some()
            || std::fs::read_to_string("/proc/version")
                .map(|s| {
                    let lower = s.to_ascii_lowercase();
                    lower.contains("microsoft") || lower.contains("wsl")
                })
                .unwrap_or(false);

        if is_wsl {
            for (path, label) in [
                (
                    "/mnt/c/Program Files/Google/Chrome/Application/chrome.exe",
                    "Google Chrome (Windows)",
                ),
                (
                    "/mnt/c/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
                    "Microsoft Edge (Windows)",
                ),
                (
                    "/mnt/c/Program Files/Microsoft/Edge/Application/msedge.exe",
                    "Microsoft Edge (Windows)",
                ),
            ] {
                if Path::new(path).is_file() && try_spawn_browser(path, &[url]) {
                    return Some(label.to_string());
                }
            }
            if try_spawn_browser("wslview", &[url]) {
                return Some("Windows Browser (wslview)".to_string());
            }
            let rundll = "/mnt/c/Windows/System32/rundll32.exe";
            if Path::new(rundll).is_file()
                && try_spawn_browser(rundll, &["url.dll,FileProtocolHandler", url])
            {
                return Some("Windows Default Browser".to_string());
            }
        }

        for (bin, label) in [
            ("google-chrome", "Google Chrome"),
            ("google-chrome-stable", "Google Chrome"),
            ("chromium", "Chromium"),
            ("chromium-browser", "Chromium"),
            ("microsoft-edge", "Microsoft Edge"),
            ("microsoft-edge-stable", "Microsoft Edge"),
            ("brave-browser", "Brave"),
            ("xdg-open", "System Browser"),
        ] {
            if try_spawn_browser(bin, &[url]) {
                return Some(label.to_string());
            }
        }
        None
    }

    #[cfg(target_os = "windows")]
    {
        for (path, label) in [
            (
                r"C:\Program Files\Google\Chrome\Application\chrome.exe",
                "Google Chrome",
            ),
            (
                r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
                "Microsoft Edge",
            ),
            (
                r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
                "Microsoft Edge",
            ),
        ] {
            if Path::new(path).is_file() && try_spawn_browser(path, &[url]) {
                return Some(label.to_string());
            }
        }
        if try_spawn_browser("rundll32.exe", &["url.dll,FileProtocolHandler", url]) {
            return Some("Windows Default Browser".to_string());
        }
        None
    }

    #[cfg(target_os = "macos")]
    {
        for app_name in ["Google Chrome", "Microsoft Edge"] {
            if try_spawn_browser("open", &["-a", app_name, url]) {
                return Some(app_name.to_string());
            }
        }
        if try_spawn_browser("open", &[url]) {
            return Some("System Browser".to_string());
        }
        None
    }

    #[cfg(not(any(target_os = "linux", target_os = "windows", target_os = "macos")))]
    {
        let _ = url;
        None
    }
}

fn open_os_external_url(url: &str) -> bool {
    #[cfg(target_os = "windows")]
    {
        try_spawn_browser("rundll32.exe", &["url.dll,FileProtocolHandler", url])
    }
    #[cfg(target_os = "macos")]
    {
        try_spawn_browser("open", &[url])
    }
    #[cfg(target_os = "linux")]
    {
        let is_wsl = std::env::var_os("WSL_DISTRO_NAME").is_some()
            || std::fs::read_to_string("/proc/version")
                .map(|s| {
                    let lower = s.to_ascii_lowercase();
                    lower.contains("microsoft") || lower.contains("wsl")
                })
                .unwrap_or(false);
        if is_wsl {
            if try_spawn_browser("wslview", &[url]) {
                return true;
            }
            let rundll = "/mnt/c/Windows/System32/rundll32.exe";
            if Path::new(rundll).is_file()
                && try_spawn_browser(rundll, &["url.dll,FileProtocolHandler", url])
            {
                return true;
            }
        }
        try_spawn_browser("xdg-open", &[url])
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos", target_os = "linux")))]
    {
        let _ = url;
        false
    }
}

const ALLOWED_EXTERNAL_URL_PREFIXES: &[&str] = &[
    "https://fund.blender.org",
    "https://www.blender.org",
    "https://blender.org",
    "https://docs.blender.org",
    "https://github.com/zduzgun/KITE-STUDIO",
    "https://www.openimagedenoise.org",
    // Curated peer-reviewed reference DOIs cited in Welcome Citation Guide & Methods Writer
    "https://doi.org/10.26434/chemrxiv.15015297/v1",
    "https://doi.org/10.1093/nar/28.1.235",
    "https://doi.org/10.1038/s41586-021-03819-2",
    "https://doi.org/10.1093/nar/gkad1011",
    "https://doi.org/10.1093/nar/gkac956",
    "https://doi.org/10.1093/nar/gkad1004",
    "https://doi.org/10.1002/jcc.21334",
    "https://doi.org/10.1016/0040-4020(80)80168-2",
    "https://doi.org/10.1039/D3SC04185A",
    "https://doi.org/10.1021/jm061277y",
    "https://doi.org/10.1021/acs.jcim.1c00203",
    "https://doi.org/10.1371/journal.pone.0155183",
    "https://doi.org/10.1093/bioinformatics/btv082",
    "https://doi.org/10.1038/s41598-017-15571-7",
    "https://doi.org/10.1021/ci300604z",
    "https://doi.org/10.1186/s13321-021-00522-2",
    "https://doi.org/10.1021/ci800298z",
    "https://doi.org/10.1021/acs.jctc.0c01006",
    "https://doi.org/10.1101/2025.06.14.659707",
    "https://doi.org/10.1093/nar/gkab314",
    "https://doi.org/10.1093/nar/gkab294",
    "https://doi.org/10.12688/f1000research.7931.1",
    "https://doi.org/10.1016/0022-2836(73)90011-9",
    "https://doi.org/10.1371/journal.pone.0008140",
    "https://doi.org/10.1021/j100785a001",
    "https://doi.org/10.1021/jp8111556",
    "https://doi.org/10.1107/S0567739476001873",
    "https://doi.org/10.1364/JOSAA.4.000629",
    "https://doi.org/10.1016/0022-2836(70)90057-4",
    "https://doi.org/10.1073/pnas.89.22.10915",
    "https://doi.org/10.1021/ci990307l",
    "https://doi.org/10.1021/jm000942e",
    "https://doi.org/10.1107/S0567739468000550",
    "https://doi.org/10.1038/s41592-020-0731-1",
    "https://doi.org/10.1002/bip.360221211",
    "https://doi.org/10.1002/(SICI)1521-3773(19990115)38:1/2%3C236::AID-ANIE236%3E3.0.CO;2-M",
    "https://doi.org/10.1016/j.softx.2015.06.001",
    "https://duzgunlab.com",
    "https://www.duzgunlab.com",
    "https://kitestudio.duzgunlab.com",
    "https://duzgunlab.org",
    "https://www.duzgunlab.org",
    "https://duzgunlab.net",
    "https://duzgunlab.com.tr",
    "https://duzgunlab.io",
];

fn is_allowed_external_url(url: &str) -> bool {
    let trimmed = url.trim();
    if !trimmed.starts_with("https://")
        || trimmed.chars().any(|c| c.is_whitespace() || c.is_control())
        || trimmed.contains('@')
    {
        return false;
    }
    ALLOWED_EXTERNAL_URL_PREFIXES.iter().any(|prefix| {
        trimmed
            .strip_prefix(prefix)
            .is_some_and(|rest| rest.is_empty() || rest.starts_with(['/', '?', '#']))
    })
}

#[tauri::command]
fn open_external_url(url: String) -> Result<bool, StructuredError> {
    kite_studio_core::offline_policy::ensure_online_allowed("opening external browser URL")
        .map_err(|e| e.to_structured_error())?;
    let trimmed = url.trim();
    if !is_allowed_external_url(trimmed) {
        return Err(StructuredError {
            code: KiteErrorCode::InvalidDockingConfig,
            message: "External URL must target an approved Blender Foundation, Düzgün Lab, or KITE Studio https:// domain.".to_string(),
            field: Some("url".to_string()),
            detail: Some(trimmed.to_string()),
        });
    }
    Ok(open_os_external_url(trimmed))
}

async fn ensure_browser_daemon_locked(
    app: &tauri::AppHandle,
    state: &AppState,
    daemon_guard: &mut Option<kite_studiod::RunningDaemon>,
) -> Result<(), StructuredError> {
    if daemon_guard.is_none() {
        let app_handle = app.clone();
        let resolver: kite_studiod::StaticAssetResolver = Arc::new(move |rel_path: &str| {
            let clean = rel_path.trim_start_matches('/');
            let lookup = if clean.is_empty() { "index.html" } else { clean };
            let asset = app_handle.asset_resolver().get(lookup.to_string())?;
            let mime = kite_studiod::infer_mime_type(lookup, Some(asset.mime_type.as_str()));
            Some((asset.bytes, mime))
        });
        let daemon = kite_studiod::bind_and_serve_with_broker(
            state.core.clone(),
            Arc::clone(&state.agent_broker),
            0,
            Some(resolver),
        )
        .await
        .map_err(|e| join_err_to_structured("Failed to start local browser daemon", e))?;
        *daemon_guard = Some(daemon);
    }
    Ok(())
}

fn build_ai_bridge_status_info(
    enabled: bool,
    record: Option<&kite_proto::AgentSessionRecord>,
    daemon: Option<&kite_studiod::RunningDaemon>,
) -> AiBridgeStatusInfo {
    let agent_status = if enabled {
        daemon.map(|d| d.agent_status())
    } else {
        None
    };
    let ui_connected = agent_status
        .as_ref()
        .and_then(|s| s.get("ui_connected"))
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    AiBridgeStatusInfo {
        enabled,
        ui_connected,
        mode: record.map(|r| r.mode.clone()),
        base_url: record.map(|r| r.base_url.clone()),
        ws_url: if enabled {
            daemon.map(|d| d.agent_ui_ws_url())
        } else {
            None
        },
        ui_token: if enabled {
            daemon.map(|d| d.token.clone())
        } else {
            None
        },
        agent_token: None,
        artifact_dir: record.map(|r| r.artifact_dir.clone()),
        status: agent_status,
    }
}

#[tauri::command]
async fn get_ai_bridge_status(
    state: tauri::State<'_, AppState>,
) -> Result<AiBridgeStatusInfo, StructuredError> {
    let enabled = state.ai_bridge_enabled.load(Ordering::SeqCst);
    let daemon_guard = state.browser_daemon.lock().await;
    let rec_guard = state.ai_bridge_record.lock().await;
    Ok(build_ai_bridge_status_info(
        enabled,
        rec_guard.as_ref(),
        daemon_guard.as_ref(),
    ))
}

#[tauri::command]
fn list_pending_agent_approvals(
    state: tauri::State<'_, AppState>,
) -> Vec<PendingApprovalSummary> {
    state.agent_broker.list_pending_approvals()
}

#[tauri::command]
fn resolve_agent_approval(
    approval_id: String,
    approved: bool,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<PendingApprovalSummary, StructuredError> {
    let summary = state
        .agent_broker
        .resolve_approval_from_ui(&approval_id, approved)?;
    let _ = app.emit("kite-agent-approval-resolved", &summary);
    Ok(summary)
}

fn extract_loopback_port(raw_url: &str) -> Option<u16> {
    let trimmed = raw_url.trim();
    let after_scheme = trimmed.split_once("://").map(|(_, r)| r).unwrap_or(trimmed);
    let authority = after_scheme.split(['/', '?']).next()?;
    let port_str = if let Some((_, after_bracket)) = authority.rsplit_once("]:") {
        after_bracket
    } else if authority.starts_with('[') {
        return None;
    } else {
        authority.rsplit_once(':')?.1
    };
    port_str.parse::<u16>().ok().filter(|&p| p > 0)
}

async fn active_local_daemon_ports(state: &AppState) -> Vec<u16> {
    let mut ports = Vec::new();
    {
        let daemon_guard = state.browser_daemon.lock().await;
        if let Some(d) = daemon_guard.as_ref() {
            if let Some(p) = extract_loopback_port(&d.base_url()) {
                ports.push(p);
            }
        }
    }
    {
        let rec_guard = state.ai_bridge_record.lock().await;
        if let Some(rec) = rec_guard.as_ref() {
            if let Some(p) = extract_loopback_port(&rec.base_url) {
                if !ports.contains(&p) {
                    ports.push(p);
                }
            }
        }
    }
    ports
}

#[tauri::command]
async fn get_copilot_config(
    state: tauri::State<'_, AppState>,
) -> Result<CopilotConfigView, StructuredError> {
    let forbidden = active_local_daemon_ports(&state).await;
    Ok(state.copilot_broker.config_view(&forbidden))
}

#[tauri::command]
async fn save_copilot_config(
    config: CopilotConfig,
    state: tauri::State<'_, AppState>,
) -> Result<CopilotConfigView, StructuredError> {
    let forbidden = active_local_daemon_ports(&state).await;
    state.copilot_broker.save_config(config, &forbidden)
}

#[tauri::command]
async fn set_copilot_api_key(
    provider: CopilotProviderKind,
    api_key: String,
    base_url: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<CopilotConfigView, StructuredError> {
    let forbidden = active_local_daemon_ports(&state).await;
    state
        .copilot_broker
        .set_api_key(provider, &api_key, base_url.as_deref(), &forbidden)
}

#[tauri::command]
async fn clear_copilot_api_key(
    provider: CopilotProviderKind,
    state: tauri::State<'_, AppState>,
) -> Result<CopilotConfigView, StructuredError> {
    let forbidden = active_local_daemon_ports(&state).await;
    state.copilot_broker.clear_api_key(provider, &forbidden)
}

#[tauri::command]
async fn test_copilot_provider(
    config: Option<CopilotConfig>,
    state: tauri::State<'_, AppState>,
) -> Result<CopilotProviderTestReport, StructuredError> {
    let forbidden = active_local_daemon_ports(&state).await;
    state
        .copilot_broker
        .test_provider(config, &forbidden)
        .await
}

#[tauri::command]
async fn list_copilot_models(
    provider: CopilotProviderKind,
    base_url: Option<String>,
    cli_flavor: Option<LocalCliFlavor>,
    state: tauri::State<'_, AppState>,
) -> Result<CopilotModelListReport, StructuredError> {
    let forbidden = active_local_daemon_ports(&state).await;
    state
        .copilot_broker
        .list_models(provider, base_url.as_deref(), cli_flavor, &forbidden)
        .await
}

#[tauri::command]
fn get_copilot_history(state: tauri::State<'_, AppState>) -> Vec<CopilotChatMessage> {
    state.copilot_broker.history_snapshot()
}

#[tauri::command]
fn clear_copilot_history(state: tauri::State<'_, AppState>) -> bool {
    state.copilot_broker.clear_history();
    true
}

#[tauri::command]
async fn send_copilot_message(
    prompt: String,
    on_event: Channel<CopilotStreamEvent>,
    state: tauri::State<'_, AppState>,
) -> Result<CopilotChatMessage, StructuredError> {
    let forbidden = active_local_daemon_ports(&state).await;
    state
        .copilot_broker
        .run_turn(&prompt, &forbidden, move |evt| {
            let _ = on_event.send(evt);
        })
        .await
}

#[tauri::command]
fn cancel_copilot_turn(state: tauri::State<'_, AppState>) -> bool {
    state.copilot_broker.cancel_active_turn()
}

#[tauri::command]
async fn pick_copilot_path(
    mode: Option<String>,
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
) -> Result<Option<String>, StructuredError> {
    let pick_file = mode
        .as_deref()
        .map(str::trim)
        .is_some_and(|m| m.eq_ignore_ascii_case("file"));

    let chosen = if pick_file {
        rfd::AsyncFileDialog::new()
            .set_parent(&window)
            .set_title("KITE AI Sohbet için Moleküler Dosya Seç")
            .add_filter(
                "Moleküler & Bilimsel Dosyalar",
                &[
                    "pdb", "cif", "mmcif", "sdf", "mol2", "pdbqt", "csv", "tsv", "gro", "xtc",
                    "dcd", "a3m", "kiteproj",
                ],
            )
            .pick_file()
            .await
    } else {
        rfd::AsyncFileDialog::new()
            .set_parent(&window)
            .set_title("Ligand / Yapı Klasörü Seç")
            .pick_folder()
            .await
    };

    let Some(handle) = chosen else {
        return Ok(None);
    };
    let clean_path = strip_windows_verbatim_path(handle.path().to_path_buf());
    let grant_dir = if clean_path.is_file() {
        clean_path.parent().map(Path::to_path_buf)
    } else {
        Some(clean_path.clone())
    };
    if let Some(dir) = grant_dir {
        state.agent_broker.add_allowed_roots(&[dir]);
    }
    Ok(Some(clean_path.display().to_string()))
}

#[tauri::command]
async fn enroll_in_app_ui_relay(
    initial_state: WorkbenchUiState,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<u64, StructuredError> {
    let (epoch, mut cmd_rx) = state
        .agent_broker
        .ui_relay
        .enroll_direct_window("main", initial_state)
        .await;
    tauri::async_runtime::spawn(async move {
        while let Some(msg) = cmd_rx.recv().await {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.emit("kite-in-app-ui-cmd", &msg);
            }
        }
    });
    Ok(epoch)
}

#[tauri::command]
async fn send_in_app_ui_relay_msg(
    connection_epoch: u64,
    msg: UiRelayClientMsg,
    state: tauri::State<'_, AppState>,
) -> Result<bool, StructuredError> {
    state
        .agent_broker
        .ui_relay
        .handle_direct_client_msg(&state.agent_broker, "main", connection_epoch, msg)
        .await;
    Ok(true)
}

#[tauri::command]
async fn disconnect_in_app_ui_relay(
    connection_epoch: Option<u64>,
    state: tauri::State<'_, AppState>,
) -> Result<bool, StructuredError> {
    state
        .agent_broker
        .ui_relay
        .disconnect_direct_window("main", connection_epoch)
        .await;
    Ok(true)
}

#[tauri::command]
async fn set_ai_bridge_enabled(
    enabled: bool,
    extra_roots: Option<Vec<String>>,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<AiBridgeStatusInfo, StructuredError> {
    let live_path = kite_studiod::agent::live_session_file_path();
    let mut daemon_guard = state.browser_daemon.lock().await;
    let mut rec_guard = state.ai_bridge_record.lock().await;

    if enabled {
        ensure_browser_daemon_locked(&app, &state, &mut daemon_guard).await?;
        let daemon = daemon_guard.as_ref().ok_or_else(|| StructuredError {
            code: KiteErrorCode::InternalError,
            message: "Embedded daemon unavailable".to_string(),
            field: None,
            detail: None,
        })?;
        let mut granted_roots: Vec<PathBuf> = Vec::new();
        if let Some(paths) = extra_roots {
            for raw in paths {
                let p = PathBuf::from(raw.trim());
                if p.is_dir() {
                    if let Ok(canon) = std::fs::canonicalize(&p) {
                        if !granted_roots.contains(&canon) {
                            granted_roots.push(canon);
                        }
                    }
                }
            }
        }
        let record = daemon.enable_agent_bridge("live-desktop", None, &granted_roots);
        if let Err(err) = kite_studiod::agent::write_agent_session_file(&live_path, &record) {
            daemon.disable_agent_bridge();
            return Err(StructuredError {
                code: KiteErrorCode::IoError,
                message: format!("Failed writing live AI session descriptor: {err}"),
                field: None,
                detail: None,
            });
        }
        state.ai_bridge_enabled.store(true, Ordering::SeqCst);
        if let Ok(mut app_nap) = state.ai_bridge_app_nap_guard.lock() {
            if app_nap.is_none() {
                *app_nap = Some(macos_app_nap::AppNapGuard::begin_ai_bridge());
            }
        }
        *rec_guard = Some(record);
        Ok(build_ai_bridge_status_info(
            true,
            rec_guard.as_ref(),
            daemon_guard.as_ref(),
        ))
    } else {
        state.ai_bridge_enabled.store(false, Ordering::SeqCst);
        if let Ok(mut app_nap) = state.ai_bridge_app_nap_guard.lock() {
            *app_nap = None;
        }
        *rec_guard = None;
        if let Some(daemon) = daemon_guard.as_ref() {
            daemon.disable_agent_bridge();
        }
        kite_studiod::agent::remove_agent_session_file_if_owned(&live_path);
        Ok(build_ai_bridge_status_info(
            false,
            None,
            daemon_guard.as_ref(),
        ))
    }
}

#[tauri::command]
async fn open_studio_in_browser(
    handoff: Option<serde_json::Value>,
    open_browser: Option<bool>,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<BrowserStudioLaunchInfo, StructuredError> {
    let mut daemon_guard = state.browser_daemon.lock().await;
    ensure_browser_daemon_locked(&app, &state, &mut daemon_guard).await?;

    let daemon = daemon_guard.as_ref().ok_or_else(|| StructuredError {
        code: KiteErrorCode::InternalError,
        message: "Browser daemon unavailable".to_string(),
        field: None,
        detail: None,
    })?;

    let complex_id = handoff
        .as_ref()
        .and_then(|v| v.get("complexId"))
        .and_then(|v| v.as_str())
        .map(|s| s.to_string());

    daemon.set_studio_handoff(handoff.clone());
    let url = daemon.browser_studio_url(complex_id.as_deref(), handoff.is_some());
    let base_url = daemon.base_url();
    let token = daemon.token.clone();
    drop(daemon_guard);

    let launched_browser = if open_browser.unwrap_or(true) {
        launch_url_in_webgpu_browser(&url)
    } else {
        None
    };
    let launched = launched_browser.is_some();
    let note = if open_browser.unwrap_or(true) && !launched {
        Some(
            "No Chromium/Edge executable found on PATH; copy the URL below into Chrome or Edge with WebGPU enabled."
                .to_string(),
        )
    } else {
        None
    };

    Ok(BrowserStudioLaunchInfo {
        url,
        base_url,
        token,
        launched,
        launched_browser,
        note,
    })
}

#[tauri::command]
async fn get_blender_capabilities(
    blender_bin_path: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<BlenderCapabilities, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.discover_blender_capabilities(blender_bin_path.as_deref())
    })
    .await
    .map_err(|e| join_err_to_structured("Blender discovery worker join error", e))
}

#[tauri::command]
async fn probe_blender_bridge(
    blender_bin_path: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<BlenderCapabilities, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.probe_blender_bridge(blender_bin_path.as_deref())
    })
    .await
    .map_err(|e| join_err_to_structured("Blender bridge probe worker join error", e))
}

#[tauri::command]
async fn stage_blender_scene(
    request: Request<'_>,
    state: tauri::State<'_, AppState>,
) -> Result<StagedBlenderScene, StructuredError> {
    let InvokeBody::Raw(bytes_ref) = request.body() else {
        return Err(StructuredError {
            code: KiteErrorCode::UnsupportedFormat,
            message: "Expected raw binary glTF (.glb) scene payload".to_string(),
            field: None,
            detail: None,
        });
    };
    let bytes = bytes_ref.clone();
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.stage_blender_glb(&bytes))
        .await
        .map_err(|e| join_err_to_structured("Blender stage worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn get_staged_blender_glb(
    stage_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    let bytes = state
        .core
        .get_staged_blender_glb(&stage_id)
        .map_err(|e| e.to_structured_error())?;
    Ok(Response::new(InvokeResponseBody::Raw(bytes)))
}

#[tauri::command]
async fn run_blender_render(
    stage_id: String,
    manifest: BlenderSceneManifest,
    on_progress: Channel<BlenderRenderProgress>,
    state: tauri::State<'_, AppState>,
) -> Result<BlenderRenderResult, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.run_blender_render(&stage_id, manifest, move |evt| {
            let _ = on_progress.send(evt);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("Blender render worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn get_blender_render_png(
    render_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    let (_filename, bytes) = state
        .core
        .get_blender_render_png(&render_id)
        .map_err(|e| e.to_structured_error())?;
    Ok(Response::new(InvokeResponseBody::Raw(bytes)))
}

#[tauri::command]
fn get_blender_render_output(
    render_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    let (_filename, _mime, bytes) = state
        .core
        .get_blender_render_output(&render_id)
        .map_err(|e| e.to_structured_error())?;
    Ok(Response::new(InvokeResponseBody::Raw(bytes)))
}

#[tauri::command]
fn cancel_blender_render(state: tauri::State<'_, AppState>) -> bool {
    state.core.cancel_blender_render()
}

#[tauri::command]
async fn render_live_blender_frame(
    stage_id: String,
    manifest: BlenderSceneManifest,
    state: tauri::State<'_, AppState>,
) -> Result<BlenderRenderResult, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.render_live_blender_frame(&stage_id, manifest))
        .await
        .map_err(|e| join_err_to_structured("Blender live worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn stop_live_blender_worker(state: tauri::State<'_, AppState>) -> bool {
    state.core.stop_live_blender_worker()
}

#[tauri::command]
fn acknowledge_blender_intro(
    version: Option<u32>,
    state: tauri::State<'_, AppState>,
) -> Result<u32, StructuredError> {
    state
        .core
        .acknowledge_blender_intro(version.unwrap_or(1))
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn get_blender_bridge_script(
    state: tauri::State<'_, AppState>,
) -> Result<BlenderBridgeScriptInfo, StructuredError> {
    state
        .core
        .get_blender_bridge_script_info()
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn open_blender_render_window(
    initial_state: Option<serde_json::Value>,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<bool, StructuredError> {
    let payload_to_send = {
        let mut guard = state
            .blender_viewer_state
            .write()
            .map_err(|_| StructuredError {
                code: KiteErrorCode::InternalError,
                message: "Blender viewer state lock poisoned".to_string(),
                field: None,
                detail: None,
            })?;
        if let Some(next_state) = initial_state {
            *guard = next_state;
        }
        guard.clone()
    };

    if let Some(win) = app.get_webview_window("blender-render") {
        let _ = win.unminimize();
        let _ = win.show();
        let _ = win.set_focus();
        let _ = win.emit("blender-viewer-state", &payload_to_send);
        return Ok(true);
    }

    let mut target_w = 1440.0_f64;
    let mut target_h = 900.0_f64;
    if let Ok(Some(mon)) = app.primary_monitor() {
        let sf = mon.scale_factor().max(1.0);
        let lw = (mon.size().width as f64 / sf) * 0.94;
        let lh = (mon.size().height as f64 / sf) * 0.90;
        target_w = target_w.min(lw).max(960.0);
        target_h = target_h.min(lh).max(640.0);
    }
    let min_w = 1100.0_f64.min(target_w);
    let min_h = 700.0_f64.min(target_h);

    tauri::WebviewWindowBuilder::new(
        &app,
        "blender-render",
        tauri::WebviewUrl::App("index.html?view=blender-render".into()),
    )
    .title("KITE Studio — Render with Blender")
    .inner_size(target_w, target_h)
    .min_inner_size(min_w, min_h)
    .resizable(true)
    .build()
    .map_err(|e| StructuredError {
        code: KiteErrorCode::InternalError,
        message: format!("Failed to open Render with Blender window: {e}"),
        field: None,
        detail: None,
    })?;

    Ok(true)
}

#[tauri::command]
fn update_blender_render_window(
    payload: serde_json::Value,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<(), StructuredError> {
    if let Ok(mut guard) = state.blender_viewer_state.write() {
        *guard = payload.clone();
    }
    if let Some(win) = app.get_webview_window("blender-render") {
        let _ = win.emit("blender-viewer-state", &payload);
    }
    Ok(())
}

#[tauri::command]
fn request_blender_studio_action(
    payload: serde_json::Value,
    app: tauri::AppHandle,
) -> Result<bool, StructuredError> {
    if let Some(main_win) = app.get_webview_window("main") {
        let _ = main_win.emit("blender-studio-request", &payload);
        return Ok(true);
    }
    Ok(false)
}

#[tauri::command]
fn get_blender_viewer_state(state: tauri::State<'_, AppState>) -> serde_json::Value {
    state
        .blender_viewer_state
        .read()
        .map(|g| g.clone())
        .unwrap_or_else(|_| serde_json::json!({ "status": "idle" }))
}

#[tauri::command]
async fn open_blender_blend_file(
    blend_path: String,
    blender_bin_path: Option<String>,
    state: tauri::State<'_, AppState>,
) -> Result<String, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.open_blender_blend_file(&blend_path, blender_bin_path.as_deref())
    })
    .await
    .map_err(|e| join_err_to_structured("Open Blender .blend worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

fn is_valid_fixtures_dir(dir: &Path) -> bool {
    dir.is_dir()
        && (dir.join("2HYY.pdb").is_file()
            || dir.join("3HTB.pdb").is_file()
            || dir.join("4DFR.pdb").is_file())
}

fn resolve_fixtures_dir(app: &tauri::App) -> PathBuf {
    if let Ok(env_dir) = std::env::var("KITE_FIXTURES_DIR") {
        let p = PathBuf::from(env_dir);
        if is_valid_fixtures_dir(&p) {
            return strip_windows_verbatim_path(p);
        }
    }

    if let Ok(res_dir) = app.path().resource_dir() {
        for candidate in [
            res_dir.join("fixtures"),
            res_dir.join("resources").join("fixtures"),
        ] {
            if is_valid_fixtures_dir(&candidate) {
                return strip_windows_verbatim_path(candidate);
            }
        }
    }

    let manifest_fixtures = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("..")
        .join("fixtures");
    if is_valid_fixtures_dir(&manifest_fixtures) {
        return manifest_fixtures;
    }

    if let Ok(exe_path) = std::env::current_exe() {
        for ancestor in exe_path.ancestors().skip(1).take(6) {
            let candidate = ancestor.join("fixtures");
            if is_valid_fixtures_dir(&candidate) {
                return strip_windows_verbatim_path(candidate);
            }
        }
    }

    if let Ok(cwd) = std::env::current_dir() {
        for ancestor in cwd.ancestors().take(5) {
            let candidate = ancestor.join("fixtures");
            if is_valid_fixtures_dir(&candidate) {
                return candidate;
            }
        }
    }

    manifest_fixtures
}

fn join_err_to_structured(context: &str, err: impl std::fmt::Display) -> StructuredError {
    StructuredError {
        code: KiteErrorCode::InternalError,
        message: format!("{context}: {err}"),
        field: None,
        detail: None,
    }
}

fn process_startup_file_paths(core: &StudioCore, paths: Vec<PathBuf>) -> serde_json::Value {
    let mut loaded_project: Option<kite_proto::ProjectLoadResponse> = None;
    let mut selected_complex_id: Option<String> = None;
    let mut added_ligands_count: usize = 0;
    let mut opened_paths: Vec<String> = Vec::new();
    let mut errors: Vec<String> = Vec::new();

    for p in paths {
        let disp = strip_windows_verbatim_path(p.clone()).display().to_string();
        let meta = match std::fs::metadata(&p) {
            Ok(m) => m,
            Err(e) => {
                errors.push(format!("Failed to inspect {disp}: {e}"));
                continue;
            }
        };
        if meta.len() > MAX_STARTUP_FILE_BYTES {
            errors.push(format!(
                "Startup file {disp} exceeds 256 MiB safety limit ({} bytes)",
                meta.len()
            ));
            continue;
        }
        let bytes = match std::fs::read(&p) {
            Ok(b) => b,
            Err(e) => {
                errors.push(format!("Failed to read {disp}: {e}"));
                continue;
            }
        };
        let ext = p
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        let filename = p
            .file_name()
            .and_then(|s| s.to_str())
            .filter(|s| !s.is_empty())
            .unwrap_or("startup_input")
            .to_string();

        match ext.as_str() {
            "kiteproj" => match core.load_project(&bytes, p.parent()) {
                Ok(resp) => {
                    loaded_project = Some(resp);
                    opened_paths.push(disp);
                }
                Err(e) => errors.push(format!("{disp}: {}", e.to_structured_error().message)),
            },
            "pdb" | "ent" | "cif" | "mmcif" => {
                let content = String::from_utf8_lossy(&bytes).into_owned();
                let req = UploadReceptorRequest {
                    filename,
                    content,
                    id: None,
                    format: None,
                };
                match core.register_receptor(req) {
                    Ok(uploaded) => {
                        selected_complex_id = Some(uploaded.summary.id);
                        opened_paths.push(disp);
                    }
                    Err(e) => errors.push(format!("{disp}: {}", e.to_structured_error().message)),
                }
            }
            "sdf" | "mol2" => {
                let content = String::from_utf8_lossy(&bytes).into_owned();
                let req = UploadLigandsRequest {
                    filename,
                    content,
                    format: None,
                };
                match core.register_ligands(req) {
                    Ok(resp) => {
                        added_ligands_count += resp.added.len();
                        opened_paths.push(disp);
                    }
                    Err(e) => errors.push(format!("{disp}: {}", e.to_structured_error().message)),
                }
            }
            _ => errors.push(format!("Unsupported startup file extension: {disp}")),
        }
    }

    serde_json::json!({
        "opened": !opened_paths.is_empty(),
        "opened_paths": opened_paths,
        "loaded_project": loaded_project,
        "selected_complex_id": selected_complex_id,
        "added_ligands_count": added_ligands_count,
        "errors": errors,
    })
}

#[tauri::command]
async fn consume_startup_files(
    state: tauri::State<'_, AppState>,
) -> Result<serde_json::Value, StructuredError> {
    let paths = state
        .startup_files
        .lock()
        .map(|mut g| {
            state.frontend_ready.store(true, Ordering::SeqCst);
            std::mem::take(&mut *g)
        })
        .unwrap_or_else(|_| {
            state.frontend_ready.store(true, Ordering::SeqCst);
            Vec::new()
        });
    if paths.is_empty() {
        return Ok(serde_json::json!({ "opened": false }));
    }

    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || process_startup_file_paths(&core, paths))
        .await
        .map_err(|e| join_err_to_structured("Consume startup files join error", e))
}

#[tauri::command]
fn get_runtime_manifest(state: tauri::State<'_, AppState>) -> RuntimeManifest {
    state.core.runtime_manifest()
}

#[tauri::command]
fn list_complexes(state: tauri::State<'_, AppState>) -> Vec<ComplexSummary> {
    state.core.list_complexes()
}

#[tauri::command]
async fn get_docking_capabilities(
    state: tauri::State<'_, AppState>,
) -> Result<DockingCapabilities, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.docking_capabilities())
        .await
        .map_err(|e| join_err_to_structured("Docking capabilities worker join error", e))
}

#[tauri::command]
async fn list_docking_engines(
    state: tauri::State<'_, AppState>,
) -> Result<Vec<EngineCatalogEntry>, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.list_docking_engines())
        .await
        .map_err(|e| join_err_to_structured("Engine catalog worker join error", e))
}

#[tauri::command]
async fn install_docking_engine(
    req: InstallEngineRequest,
    on_progress: Channel<EngineInstallProgressEvent>,
    state: tauri::State<'_, AppState>,
) -> Result<EngineInstallResult, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.install_docking_engine(req, move |event| {
            let _ = on_progress.send(event);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("Engine installer worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn cancel_engine_install(
    engine_id: EngineId,
    state: tauri::State<'_, AppState>,
) -> bool {
    state.core.cancel_engine_install(engine_id)
}

#[tauri::command]
async fn uninstall_docking_engine(
    req: UninstallEngineRequest,
    state: tauri::State<'_, AppState>,
) -> Result<EngineCatalogEntry, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.uninstall_docking_engine(req.engine_id))
        .await
        .map_err(|e| join_err_to_structured("Engine uninstaller worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn set_engine_binary_override(
    req: SetEngineBinaryOverrideRequest,
    state: tauri::State<'_, AppState>,
) -> Result<EngineCatalogEntry, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.set_engine_binary_override(req.engine_id, req.binary_path.as_deref())
    })
    .await
    .map_err(|e| join_err_to_structured("Engine binary override worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn refresh_docking_engine_registry(
    state: tauri::State<'_, AppState>,
) -> Result<EngineRegistryRefreshResult, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.refresh_docking_engine_registry())
        .await
        .map_err(|e| join_err_to_structured("Engine registry refresh worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn prepare_kite_apex_mmff94(
    state: tauri::State<'_, AppState>,
) -> Result<EngineCatalogEntry, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.prepare_kite_apex_mmff94())
        .await
        .map_err(|e| join_err_to_structured("KITE Apex MMFF94 prep worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn set_kite_apex_models_dir(
    req: SetKiteApexModelsRequest,
    state: tauri::State<'_, AppState>,
) -> Result<EngineCatalogEntry, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.set_kite_apex_models_dir(req.models_dir.as_deref())
    })
    .await
    .map_err(|e| join_err_to_structured("KITE Apex models link worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn check_app_update(
    include_prereleases: Option<bool>,
) -> Result<AppUpdateCheckReport, StructuredError> {
    tauri::async_runtime::spawn_blocking(move || match include_prereleases {
        Some(flag) => kite_studio_core::app_updater::check_app_update_with_channel(flag),
        None => kite_studio_core::app_updater::check_app_update(),
    })
    .await
    .map_err(|e| join_err_to_structured("App update check worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn get_offline_policy_status(
    state: tauri::State<'_, AppState>,
) -> Result<OfflinePolicyStatus, StructuredError> {
    Ok(kite_studio_core::feedback::build_offline_policy_status(
        state.previous_crash_detected,
        state.previous_crash_version.clone(),
    ))
}

#[tauri::command]
async fn preview_sanitized_diagnostics(
    req: DiagnosticsPreviewRequest,
    state: tauri::State<'_, AppState>,
) -> Result<SanitizedDiagnostics, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        kite_studio_core::feedback::build_sanitized_diagnostics(Some(&core), &req)
    })
    .await
    .map_err(|e| join_err_to_structured("Diagnostics preview worker join error", e))
}

#[tauri::command]
async fn export_diagnostics_zip(
    req: BugReportRequest,
    state: tauri::State<'_, AppState>,
) -> Result<OfflineDiagnosticsExportResult, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        kite_studio_core::feedback::export_diagnostics_zip(Some(&core), &req)
    })
    .await
    .map_err(|e| join_err_to_structured("Diagnostics export worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn submit_bug_report(
    req: BugReportRequest,
    state: tauri::State<'_, AppState>,
) -> Result<BugReportSubmitResult, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        kite_studio_core::feedback::submit_bug_report(Some(&core), &req)
    })
    .await
    .map_err(|e| join_err_to_structured("Bug report submit worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn submit_usage_survey(
    req: UsageSurveyRequest,
) -> Result<UsageSurveySubmitResult, StructuredError> {
    tauri::async_runtime::spawn_blocking(move || {
        kite_studio_core::feedback::submit_usage_survey(&req)
    })
    .await
    .map_err(|e| join_err_to_structured("Usage survey submit worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn download_app_update(
    req: AppUpdateDownloadRequest,
) -> Result<AppUpdateDownloadResult, StructuredError> {
    tauri::async_runtime::spawn_blocking(move || {
        kite_studio_core::app_updater::download_app_update(&req)
    })
    .await
    .map_err(|e| join_err_to_structured("App update download worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn open_downloaded_update(
    path: String,
    expected_sha256: Option<String>,
) -> Result<bool, StructuredError> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Ok(false);
    }
    let file_path = PathBuf::from(trimmed);
    kite_studio_core::app_updater::verify_downloaded_installer_before_launch(
        &file_path,
        expected_sha256.as_deref(),
    )
    .map_err(|e| e.to_structured_error())?;
    let clean = strip_windows_verbatim_path(file_path);

    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(&clean);
        c
    };
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("explorer");
        c.arg(&clean);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        use std::os::unix::fs::PermissionsExt;
        let is_appimage = clean
            .file_name()
            .and_then(|s| s.to_str())
            .is_some_and(|n| n.to_ascii_lowercase().ends_with(".appimage"));
        if is_appimage {
            if let Ok(meta) = std::fs::metadata(&clean) {
                let mut perms = meta.permissions();
                perms.set_mode(perms.mode() | 0o755);
                let _ = std::fs::set_permissions(&clean, perms);
            }
        }
        let target = if is_appimage {
            clean.parent().unwrap_or(&clean).to_path_buf()
        } else {
            clean.clone()
        };
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&target);
        c
    };

    cmd.stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|source| {
            kite_studio_core::CoreError::Io {
                path: clean.display().to_string(),
                source,
            }
            .to_structured_error()
        })?;
    Ok(true)
}

#[tauri::command]
fn inspect_receptor_prep(
    id: String,
    state: tauri::State<'_, AppState>,
) -> Result<ReceptorPrepReport, StructuredError> {
    state
        .core
        .inspect_receptor_prep(&id)
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn inspect_receptor_prep_with_config(
    id: String,
    prep: PrepConfig,
    grid_box: Option<GridBox>,
    state: tauri::State<'_, AppState>,
) -> Result<ReceptorPrepReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.inspect_receptor_prep_with_config_and_box(&id, &prep, grid_box.as_ref())
    })
        .await
        .map_err(|e| StructuredError {
            code: KiteErrorCode::InternalError,
            message: format!("Prep worker join error: {e}"),
            field: None,
            detail: None,
        })?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn auto_grid_box(
    id: String,
    padding_angstrom: f32,
    state: tauri::State<'_, AppState>,
) -> Result<GridBox, StructuredError> {
    state
        .core
        .auto_grid_box(&id, padding_angstrom)
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn whole_receptor_grid_box(
    id: String,
    padding_angstrom: Option<f32>,
    state: tauri::State<'_, AppState>,
) -> Result<GridBox, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.whole_receptor_grid_box(&id, padding_angstrom.unwrap_or(4.0))
    })
        .await
        .map_err(|e| join_err_to_structured("Blind grid box worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn set_grid_box(
    id: String,
    grid_box: GridBox,
    state: tauri::State<'_, AppState>,
) -> Result<GridBox, StructuredError> {
    state
        .core
        .set_grid_box(&id, grid_box)
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_apex_doctor(
    req: ApexDoctorRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ApexDoctorReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.run_apex_doctor(req))
        .await
        .map_err(|e| join_err_to_structured("Apex doctor worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_apex_calibrate(
    req: ApexCalibrateRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ApexCalibrationReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.run_apex_calibrate(req))
        .await
        .map_err(|e| join_err_to_structured("Apex calibrate worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_apex_score(
    req: ApexScoreRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ApexScoreReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.run_apex_score(req))
        .await
        .map_err(|e| join_err_to_structured("Apex score worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_apex_rescore(
    req: ApexRescoreRequest,
    on_progress: Channel<DockingProgressEvent>,
    state: tauri::State<'_, AppState>,
) -> Result<ApexRescoreReport, StructuredError> {
    let core = state.core.clone();
    let session = core.capture_project_session();
    tauri::async_runtime::spawn_blocking(move || {
        core.run_apex_rescore_with_progress_for_session(req, session, None, move |event| {
            let _ = on_progress.send(event);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("Apex rescore worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn compare_poses(
    req: PoseComparisonRequest,
    state: tauri::State<'_, AppState>,
) -> Result<PoseComparisonReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.compare_poses(req))
        .await
        .map_err(|e| join_err_to_structured("Pose comparison worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_apex_type_raw(
    req: ApexTypeRawRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ApexTypeRawReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.run_apex_type_raw(req))
        .await
        .map_err(|e| join_err_to_structured("Apex type-raw worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_apex_verify_scores(
    req: ApexVerifyScoresRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ApexVerifyScoresReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.run_apex_verify_scores(req))
        .await
        .map_err(|e| join_err_to_structured("Apex verify-scores worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn get_apex_citations(
    req: ApexCiteRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ApexCiteResponse, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.get_apex_citations(req))
        .await
        .map_err(|e| join_err_to_structured("Apex cite worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn get_apex_licenses(
    req: ApexLicensesRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ApexLicensesResponse, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.get_apex_licenses(req))
        .await
        .map_err(|e| join_err_to_structured("Apex licenses worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn analyze_interactions(
    id: String,
    centered_ligand_coords: Option<Vec<f32>>,
    ligand_id: Option<String>,
    ligand_target_mode: Option<kite_proto::LigandTargetMode>,
    state: tauri::State<'_, AppState>,
) -> Result<Vec<InteractionRow>, StructuredError> {
    state
        .core
        .analyze_ligand_interactions_with_mode(
            &id,
            ligand_id.as_deref(),
            centered_ligand_coords.as_deref(),
            ligand_target_mode,
        )
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn get_complex_sequence(
    id: String,
    ligand_id: Option<String>,
    centered_ligand_coords: Option<Vec<f32>>,
    ligand_target_mode: Option<kite_proto::LigandTargetMode>,
    state: tauri::State<'_, AppState>,
) -> Result<ComplexSequenceReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.get_complex_sequence_with_mode(
            &id,
            ligand_id.as_deref(),
            centered_ligand_coords.as_deref(),
            ligand_target_mode,
        )
    })
    .await
    .map_err(|e| join_err_to_structured("Sequence extraction worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn measure_geometry(
    req: MeasureGeometryRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MeasurementResult, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.measure_geometry(req))
        .await
        .map_err(|e| join_err_to_structured("Geometry measurement worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn superpose_complexes(
    request: SuperposeRequest,
    state: tauri::State<'_, AppState>,
) -> Result<SuperposeResult, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.superpose_complexes(&request))
        .await
        .map_err(|e| join_err_to_structured("Superpose worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn mutate_residue(
    request: PointMutationRequest,
    state: tauri::State<'_, AppState>,
) -> Result<PointMutationReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.mutate_residue(&request))
        .await
        .map_err(|e| join_err_to_structured("Point mutation worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_alanine_scan(
    request: AlanineScanRequest,
    state: tauri::State<'_, AppState>,
) -> Result<AlanineScanReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.run_alanine_scan(&request))
        .await
        .map_err(|e| join_err_to_structured("Alanine scan worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn discover_pockets(
    request: PocketDiscoveryRequest,
    state: tauri::State<'_, AppState>,
) -> Result<PocketDiscoveryReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.discover_pockets(&request))
        .await
        .map_err(|e| join_err_to_structured("Pocket discovery worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn track_md_cryptic_pockets(
    request: MdCrypticPocketRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MdCrypticPocketReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.track_md_cryptic_pockets(&request))
        .await
        .map_err(|e| join_err_to_structured("MD cryptic pocket worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn analyze_medchem(
    request: MedChemAnalyzeRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MedChemAnalyzeReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.analyze_medchem(&request))
        .await
        .map_err(|e| join_err_to_structured("MedChem worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn mutate_ligand_rgroup(
    request: RGroupMutateRequest,
    state: tauri::State<'_, AppState>,
) -> Result<RGroupDesignReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.mutate_ligand_rgroup(&request))
        .await
        .map_err(|e| join_err_to_structured("R-Group worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn export_md_medoids_to_ensemble(
    request: MdEnsembleExportRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MdEnsembleExportReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.export_md_medoids_to_ensemble(&request))
        .await
        .map_err(|e| join_err_to_structured("MD ensemble export worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn extract_pharmacophore(
    request: PharmacophoreExtractRequest,
    state: tauri::State<'_, AppState>,
) -> Result<PharmacophoreModel, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.extract_pharmacophore(&request))
        .await
        .map_err(|e| join_err_to_structured("Pharmacophore extract worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn screen_pharmacophore_library(
    request: PharmacophoreScreenRequest,
    state: tauri::State<'_, AppState>,
) -> Result<PharmacophoreScreenReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.screen_pharmacophore_library(&request))
        .await
        .map_err(|e| join_err_to_structured("Pharmacophore screen worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn fetch_online_structure(
    request: OnlineStructureFetchRequest,
    state: tauri::State<'_, AppState>,
) -> Result<OnlineStructureFetchReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.fetch_online_structure(&request))
        .await
        .map_err(|e| join_err_to_structured("Online structure fetch worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn fetch_online_ligand(
    request: OnlineLigandFetchRequest,
    state: tauri::State<'_, AppState>,
) -> Result<OnlineLigandFetchReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.fetch_online_ligand(&request))
        .await
        .map_err(|e| join_err_to_structured("Online ligand fetch worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn search_chembl_target_actives(
    request: ChemblTargetSearchRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ChemblBioactivityReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.search_chembl_target_actives(&request))
        .await
        .map_err(|e| join_err_to_structured("ChEMBL search worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn load_and_validate_density(
    request: DensityLoadRequest,
    state: tauri::State<'_, AppState>,
) -> Result<DensityValidationReport, StructuredError> {
    let core = state.core.clone();
    let session = core.capture_project_session();
    tauri::async_runtime::spawn_blocking(move || {
        core.load_and_validate_density_for_session(&request, &session)
    })
        .await
        .map_err(|e| join_err_to_structured("Density validation worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn recontour_cached_density(
    request: DensityContourRequest,
    state: tauri::State<'_, AppState>,
) -> Result<DensityValidationReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.recontour_cached_density(&request))
        .await
        .map_err(|e| join_err_to_structured("Density contour worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn analyze_hydrosite(
    request: HydroSiteRequest,
    state: tauri::State<'_, AppState>,
) -> Result<HydroSiteReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.analyze_hydrosite(&request))
        .await
        .map_err(|e| join_err_to_structured("HydroSite GIST worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn analyze_pose_strain(
    request: PoseStrainRequest,
    state: tauri::State<'_, AppState>,
) -> Result<PoseStrainReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.analyze_pose_strain(&request))
        .await
        .map_err(|e| join_err_to_structured("Pose strain worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn analyze_protonation_sensitivity(
    request: ProtonationSensitivityRequest,
    state: tauri::State<'_, AppState>,
) -> Result<ProtonationSensitivityReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.analyze_protonation_sensitivity(&request))
        .await
        .map_err(|e| join_err_to_structured("Protonation sensitivity worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn compute_molecular_surface(
    req: MolecularSurfaceRequest,
    request_id: Option<u64>,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    let core = state.core.clone();
    let req_id = request_id.unwrap_or(1);
    let (frame_bytes, _metrics) =
        tauri::async_runtime::spawn_blocking(move || core.compute_molecular_surface(&req, req_id))
            .await
            .map_err(|e| join_err_to_structured("Molecular surface worker join error", e))?
            .map_err(|e| e.to_structured_error())?;
    Ok(Response::new(InvokeResponseBody::Raw(frame_bytes)))
}

#[tauri::command]
async fn get_interaction_diagram_2d(
    id: String,
    ligand_id: Option<String>,
    centered_ligand_coords: Option<Vec<f32>>,
    ligand_target_mode: Option<kite_proto::LigandTargetMode>,
    state: tauri::State<'_, AppState>,
) -> Result<InteractionDiagram2dReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.generate_interaction_diagram_2d_with_mode(
            &id,
            ligand_id.as_deref(),
            centered_ligand_coords.as_deref(),
            ligand_target_mode,
        )
    })
    .await
    .map_err(|e| join_err_to_structured("2D interaction diagram worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_docking_job(
    spec: DockingJobSpec,
    on_progress: Channel<DockingProgressEvent>,
    state: tauri::State<'_, AppState>,
) -> Result<DockingJobResult, StructuredError> {
    let core = state.core.clone();
    let session = core.capture_project_session();
    tauri::async_runtime::spawn_blocking(move || {
        core.run_docking_job_with_progress_for_session(spec, session, move |event| {
            let _ = on_progress.send(event);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("Docking worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn upload_receptor(
    req: UploadReceptorRequest,
    state: tauri::State<'_, AppState>,
) -> Result<UploadedReceptorResponse, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.register_receptor(req))
        .await
        .map_err(|e| join_err_to_structured("Receptor upload worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn upload_ligands(
    req: UploadLigandsRequest,
    state: tauri::State<'_, AppState>,
) -> Result<UploadLigandsResponse, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.register_ligands(req))
        .await
        .map_err(|e| join_err_to_structured("Ligand upload worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn list_ligands(state: tauri::State<'_, AppState>) -> Vec<LigandLibraryItem> {
    state.core.list_ligands()
}

#[tauri::command]
fn remove_ligand(
    ligand_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<bool, StructuredError> {
    state
        .core
        .remove_ligand(&ligand_id)
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn clear_ligands(state: tauri::State<'_, AppState>) -> usize {
    state.core.clear_ligands()
}

#[tauri::command]
fn reset_workspace(state: tauri::State<'_, AppState>) -> Result<u64, StructuredError> {
    state
        .core
        .reset_project_workspace()
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_universal_score_batch(
    req: UniversalScoreBatchRequest,
    on_progress: Channel<DockingProgressEvent>,
    state: tauri::State<'_, AppState>,
) -> Result<UniversalScoreBatchReport, StructuredError> {
    let core = state.core.clone();
    let session = core.capture_project_session();
    tauri::async_runtime::spawn_blocking(move || {
        core.run_universal_score_batch_with_progress_for_session(req, session, move |event| {
            let _ = on_progress.send(event);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("Universal score-batch worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_external_docker_affinity(
    req: RunExternalDockerAffinityRequest,
    on_progress: Channel<DockingProgressEvent>,
    state: tauri::State<'_, AppState>,
) -> Result<RunExternalDockerAffinityReport, StructuredError> {
    let core = state.core.clone();
    let session = core.capture_project_session();
    tauri::async_runtime::spawn_blocking(move || {
        core.run_external_docker_affinity_with_progress_for_session(req, session, move |event| {
            let _ = on_progress.send(event);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("External docker affinity worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_apex_support(
    req: ApexSupportRequest,
    on_progress: Channel<DockingProgressEvent>,
    state: tauri::State<'_, AppState>,
) -> Result<ApexSupportReport, StructuredError> {
    let core = state.core.clone();
    let session = core.capture_project_session();
    tauri::async_runtime::spawn_blocking(move || {
        core.run_apex_support_with_progress_for_session(req, session, move |event| {
            let _ = on_progress.send(event);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("Apex-support worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn evaluate_affinity_benchmark(
    req: AffinityValidationRequest,
    state: tauri::State<'_, AppState>,
) -> Result<AffinityValidationReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.evaluate_affinity_benchmark(req))
        .await
        .map_err(|e| join_err_to_structured("Affinity benchmark validation join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn pick_affinity_path(
    kind: String,
    window: tauri::WebviewWindow,
) -> Result<Option<String>, StructuredError> {
    let trimmed = kind.trim();
    if trimmed.eq_ignore_ascii_case("msa_cache_dir") {
        let dialog = rfd::AsyncFileDialog::new()
            .set_parent(&window)
            .set_title("Select Persistent MSA Cache Directory (--msa-cache)");
        return Ok(dialog
            .pick_folder()
            .await
            .map(|h| strip_windows_verbatim_path(h.path().to_path_buf()).display().to_string()));
    }
    let mut dialog = rfd::AsyncFileDialog::new().set_parent(&window);
    if trimmed.eq_ignore_ascii_case("kaff_weights") {
        dialog = dialog
            .set_title("Select Boltz-2 Affinity Weight Bundle (.kaff / .kaff2)")
            .add_filter("KITE Affinity Weights", &["kaff", "kaff2"]);
    } else if trimmed.eq_ignore_ascii_case("pose_file") {
        dialog = dialog
            .set_title("Select Docking Pose File (.sdf / .pdbqt / .mol2 / .pdb)")
            .add_filter("Docking Pose Files", &["sdf", "pdbqt", "mol2", "pdb"]);
    } else if trimmed.eq_ignore_ascii_case("experimental_csv") {
        dialog = dialog
            .set_title("Select Experimental Bioactivity Table (.csv / .tsv / .sdf)")
            .add_filter("Experimental Activities", &["csv", "tsv", "txt", "sdf"]);
    } else {
        dialog = dialog
            .set_title("Select Local MSA Alignment (.a3m / .a3m.gz)")
            .add_filter("MSA Alignments", &["a3m", "gz"]);
    }
    Ok(dialog
        .pick_file()
        .await
        .map(|h| strip_windows_verbatim_path(h.path().to_path_buf()).display().to_string()))
}

#[tauri::command]
async fn pick_binary_file(
    kind: String,
    window: tauri::WebviewWindow,
) -> Result<Option<String>, StructuredError> {
    let trimmed = kind.trim().to_ascii_lowercase();
    if trimmed == "kite_models_dir" {
        return Ok(rfd::AsyncFileDialog::new()
            .set_parent(&window)
            .set_title("Select KITE Apex ONNX Models Folder")
            .pick_folder()
            .await
            .map(|h| strip_windows_verbatim_path(h.path().to_path_buf()).display().to_string()));
    }
    let is_msa = trimmed == "msa_a3m";
    let title = match trimmed.as_str() {
        "msa_a3m" => "Select Local MSA Alignment (.a3m / .a3m.gz)",
        "vina" => "Select AutoDock Vina Executable (vina)",
        "qvina2" => "Select QuickVina 2 Executable (qvina2)",
        "qvina_w" => "Select QuickVina-W Executable (qvina-w)",
        "smina" => "Select smina Executable (smina)",
        "gnina_standalone" | "gnina" => "Select GNINA Executable (gnina)",
        "boltz2_affinity" => "Select Boltz-2 Affinity Executable (kite-affinity / kite-apex-plus-aff)",
        "autodock_gpu" => "Select AutoDock-GPU Executable (autodock_gpu)",
        "autogrid4" => "Select AutoGrid4 Executable (autogrid4)",
        "blender" => "Select Blender Executable (blender)",
        _ => "Select KITE Apex Executable (kite)",
    };
    let dialog = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title(title);
    #[cfg(windows)]
    let dialog = if is_msa {
        dialog.add_filter("MSA Alignments", &["a3m", "gz"])
    } else {
        dialog.add_filter("Executables", &["exe"])
    };
    #[cfg(not(windows))]
    let dialog = if is_msa {
        dialog.add_filter("MSA Alignments", &["a3m", "gz"])
    } else {
        dialog
    };
    Ok(dialog
        .pick_file()
        .await
        .map(|h| strip_windows_verbatim_path(h.path().to_path_buf()).display().to_string()))
}

#[tauri::command]
async fn pick_md_file(
    kind: String,
    window: tauri::WebviewWindow,
) -> Result<Option<String>, StructuredError> {
    let k = kind.trim().to_ascii_lowercase();
    let is_traj = k == "trajectory";
    let is_thermo = k == "thermodynamics" || k == "edr" || k == "xvg";
    let mut dialog = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title(if is_traj {
            "Select MD Trajectory File"
        } else if is_thermo {
            "Select GROMACS Energy File (.edr / .xvg)"
        } else {
            "Select MD Topology File"
        });
    if is_traj {
        dialog = dialog.add_filter("MD Trajectories", &["xtc", "dcd", "pdb"]);
    } else if is_thermo {
        dialog = dialog.add_filter("GROMACS Energy / Grace", &["edr", "xvg"]);
    } else {
        dialog = dialog.add_filter("MD Topologies", &["gro", "pdb", "cif", "mmcif"]);
    }
    Ok(dialog
        .pick_file()
        .await
        .map(|h| strip_windows_verbatim_path(h.path().to_path_buf()).display().to_string()))
}

#[tauri::command]
async fn md_open_session(
    req: MdOpenRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MdSessionSummary, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.open_md_session(req))
        .await
        .map_err(|e| join_err_to_structured("MD open worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn md_upload_session(
    req: MdUploadRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MdSessionSummary, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.upload_md_session(req))
        .await
        .map_err(|e| join_err_to_structured("MD upload worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn md_list_sessions(state: tauri::State<'_, AppState>) -> Vec<MdSessionSummary> {
    state.core.list_md_sessions()
}

#[tauri::command]
fn md_close_session(
    session_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<bool, StructuredError> {
    state
        .core
        .close_md_session(&session_id)
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn md_get_topology_pdb(
    session_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<String, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.get_md_topology_pdb(&session_id))
        .await
        .map_err(|e| join_err_to_structured("MD topology worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn md_get_frame(
    session_id: String,
    frame_index: usize,
    align_mode: Option<MdAlignMode>,
    smooth_window: Option<usize>,
    reference_frame: Option<usize>,
    request_id: Option<u64>,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    let core = state.core.clone();
    let mode = align_mode.unwrap_or(MdAlignMode::Ca);
    let smooth = smooth_window.unwrap_or(0).min(15);
    let req_id = request_id.unwrap_or(1);
    let packet = tauri::async_runtime::spawn_blocking(move || {
        core.read_md_frame_smoothed_for_ref(
            &session_id,
            frame_index,
            mode,
            smooth,
            reference_frame,
            req_id,
        )
    })
    .await
    .map_err(|e| join_err_to_structured("MD frame worker join error", e))?
    .map_err(|e| e.to_structured_error())?;
    Ok(Response::new(packet))
}

#[tauri::command]
async fn md_analyze_trajectory(
    app: tauri::AppHandle,
    req: MdAnalyzeRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MdAnalysisReport, StructuredError> {
    let core = state.core.clone();
    let sid = req.session_id.clone();
    let res = tauri::async_runtime::spawn_blocking(move || core.analyze_md_trajectory(req))
        .await
        .map_err(|e| join_err_to_structured("MD analyze worker join error", e))?;
    match res {
        Ok(report) => {
            let _ = app.emit(
                "md-report-updated",
                serde_json::json!({
                    "session_id": report.session_id,
                    "report_revision": report.report_revision,
                    "reference_frame": report.reference_frame,
                    "analyzed_frames": report.analyzed_frames,
                }),
            );
            Ok(report)
        }
        Err(err) => {
            let structured = err.to_structured_error();
            let _ = app.emit(
                "md-report-invalidated",
                serde_json::json!({
                    "session_id": sid,
                    "code": structured.code,
                    "reason": structured.message,
                }),
            );
            Err(structured)
        }
    }
}

#[tauri::command]
async fn md_geometry_series(
    req: MdGeometrySeriesRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MdGeometrySeriesReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.compute_md_geometry_series(req))
        .await
        .map_err(|e| join_err_to_structured("MD geometry worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn md_score_binding_energy(
    req: MdBindingEnergyRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MdBindingEnergyReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.score_md_binding_energy(req))
        .await
        .map_err(|e| join_err_to_structured("MD binding energy worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn md_parse_thermodynamics(
    req: MdThermodynamicsRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MdThermodynamicsReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.parse_md_thermodynamics(req))
        .await
        .map_err(|e| join_err_to_structured("MD thermodynamics worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn md_compare_reports(
    req: MdComparisonRequest,
    state: tauri::State<'_, AppState>,
) -> Result<MdComparisonReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.compare_md_reports(req))
        .await
        .map_err(|e| join_err_to_structured("MD comparison worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn md_export_csv(
    session_id: String,
    kind: MdExportKind,
    expected_report_revision: Option<u64>,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    let core = state.core.clone();
    let (_fname, _mime, bytes) = tauri::async_runtime::spawn_blocking(move || {
        core.export_md_csv_checked(&session_id, kind, expected_report_revision)
    })
    .await
    .map_err(|e| join_err_to_structured("MD export worker join error", e))?
    .map_err(|e| e.to_structured_error())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
async fn md_snapshot_to_complex(
    session_id: String,
    frame_index: usize,
    align_mode: Option<MdAlignMode>,
    ephemeral: Option<bool>,
    state: tauri::State<'_, AppState>,
) -> Result<ComplexSummary, StructuredError> {
    let core = state.core.clone();
    let mode = align_mode.unwrap_or(MdAlignMode::Ca);
    let is_ephemeral = ephemeral.unwrap_or(false);
    tauri::async_runtime::spawn_blocking(move || {
        core.snapshot_md_frame_to_complex_with_options(&session_id, frame_index, mode, is_ephemeral)
    })
    .await
    .map_err(|e| join_err_to_structured("MD snapshot worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn inspect_campaign_checkpoint(
    req: kite_proto::InspectCampaignCheckpointRequest,
    state: tauri::State<'_, AppState>,
) -> Result<Option<kite_proto::CampaignCheckpointSummary>, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.inspect_campaign_checkpoint(&req.checkpoint_dir)
    })
    .await
    .map_err(|e| join_err_to_structured("Checkpoint inspect worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn generate_3d_conformer(
    req: kite_proto::GenerateConformerRequest,
    state: tauri::State<'_, AppState>,
) -> Result<kite_proto::GenerateConformerResponse, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.generate_3d_conformer(&req))
        .await
        .map_err(|e| join_err_to_structured("3D conformer worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_kite_script(
    req: kite_proto::KiteScriptRequest,
    state: tauri::State<'_, AppState>,
) -> Result<kite_proto::KiteScriptReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.run_kite_script(&req))
        .await
        .map_err(|e| join_err_to_structured("KITE Script worker join error", e))
}

#[tauri::command]
async fn run_batch_docking(
    spec: BatchDockingSpec,
    on_progress: Channel<BatchProgressEvent>,
    state: tauri::State<'_, AppState>,
) -> Result<BatchDockingReport, StructuredError> {
    let core = state.core.clone();
    let session = core.capture_project_session();
    tauri::async_runtime::spawn_blocking(move || {
        core.run_batch_docking_for_session(spec, &session, move |event| {
            let _ = on_progress.send(event);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("Batch docking worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_batch_rescore_top(
    req: BatchRescoreTopRequest,
    on_progress: Channel<BatchProgressEvent>,
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> Result<BatchDockingReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.run_batch_rescore_top(req, move |event| {
            let _ = app.emit("kite://batch-progress", &event);
            let _ = on_progress.send(event);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("Batch rescore worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn cancel_docking_job(state: tauri::State<'_, AppState>) -> bool {
    state.core.cancel_docking_job()
}

#[tauri::command]
fn cancel_batch_docking(batch_id: Option<String>, state: tauri::State<'_, AppState>) -> bool {
    state.core.cancel_batch_docking(batch_id.as_deref())
}

#[tauri::command]
fn get_batch_report(
    batch_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<BatchDockingReport, StructuredError> {
    state
        .core
        .get_batch_report(&batch_id)
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn export_batch_results(
    batch_id: String,
    format: BatchExportFormat,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    let (_filename, _mime, bytes) = state
        .core
        .export_batch_results(&batch_id, format)
        .map_err(|e| e.to_structured_error())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn export_run_affinity_results(
    run_id: u32,
    format: BatchExportFormat,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    let (_filename, _mime, bytes) = state
        .core
        .export_run_affinity_results(run_id, format)
        .map_err(|e| e.to_structured_error())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn resolve_campaign(
    spec: MultiProteinBatchSpec,
    state: tauri::State<'_, AppState>,
) -> Result<ResolvedMatrixPlan, StructuredError> {
    state
        .core
        .resolve_campaign(&spec)
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn pick_campaign_output_dir(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
) -> Result<Option<String>, StructuredError> {
    let chosen = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Select Campaign Output Folder")
        .pick_folder()
        .await;
    let Some(handle) = chosen else {
        return Ok(None);
    };
    let clean_path = strip_windows_verbatim_path(handle.path().to_path_buf());
    state
        .agent_broker
        .add_allowed_roots(std::slice::from_ref(&clean_path));
    Ok(Some(clean_path.display().to_string()))
}

#[tauri::command]
fn open_output_folder(path: String) -> Result<bool, StructuredError> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Ok(false);
    }
    let dir = std::path::PathBuf::from(trimmed);
    if !dir.is_dir() {
        return Err(kite_studio_core::CoreError::InvalidDockingConfig {
            field: "path".to_string(),
            reason: format!("Output folder does not exist: {trimmed}"),
        }
        .to_structured_error());
    }
    let clean = strip_windows_verbatim_path(dir);
    #[cfg(target_os = "windows")]
    let mut cmd = {
        let mut c = std::process::Command::new("explorer");
        c.arg(&clean);
        c
    };
    #[cfg(target_os = "macos")]
    let mut cmd = {
        let mut c = std::process::Command::new("open");
        c.arg(&clean);
        c
    };
    #[cfg(all(unix, not(target_os = "macos")))]
    let mut cmd = {
        let mut c = std::process::Command::new("xdg-open");
        c.arg(&clean);
        c
    };
    cmd.spawn().map_err(|source| {
        kite_studio_core::CoreError::Io {
            path: clean.display().to_string(),
            source,
        }
        .to_structured_error()
    })?;
    Ok(true)
}

#[tauri::command]
async fn export_campaign_bundle(
    req: kite_proto::CampaignBundleExportRequest,
    state: tauri::State<'_, AppState>,
) -> Result<kite_proto::CampaignBundleExportReport, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.export_multi_protein_bundle(&req))
        .await
        .map_err(|e| join_err_to_structured("Campaign bundle export worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn write_campaign_bundle_artifact(
    req: kite_proto::CampaignBundleArtifactWriteRequest,
    state: tauri::State<'_, AppState>,
) -> Result<kite_proto::CampaignBundleFileEntry, StructuredError> {
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || core.write_bundle_visual_artifact(&req))
        .await
        .map_err(|e| join_err_to_structured("Campaign bundle artifact worker join error", e))?
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
async fn run_multi_protein_batch_docking(
    spec: MultiProteinBatchSpec,
    on_progress: Channel<MultiProteinBatchProgressEvent>,
    state: tauri::State<'_, AppState>,
) -> Result<MultiProteinBatchReport, StructuredError> {
    let core = state.core.clone();
    let session = core.capture_project_session();
    tauri::async_runtime::spawn_blocking(move || {
        core.run_multi_protein_batch_docking_for_session(spec, &session, move |event| {
            let _ = on_progress.send(event);
        })
    })
    .await
    .map_err(|e| join_err_to_structured("Multi-protein batch docking worker join error", e))?
    .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn get_multi_protein_report(
    matrix_id: String,
    state: tauri::State<'_, AppState>,
) -> Result<MultiProteinBatchReport, StructuredError> {
    state
        .core
        .get_multi_protein_report(&matrix_id)
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn export_multi_protein_results(
    matrix_id: String,
    format: BatchExportFormat,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    let (_filename, _mime, bytes) = state
        .core
        .export_multi_protein_results(&matrix_id, format)
        .map_err(|e| e.to_structured_error())?;
    Ok(Response::new(bytes))
}

#[tauri::command]
fn load_complex_frame(
    id: String,
    request_id: u64,
    state: tauri::State<'_, AppState>,
) -> Result<Response, StructuredError> {
    state
        .core
        .load_complex_frame(&id, request_id)
        .map(Response::new)
        .map_err(|e| e.to_structured_error())
}

#[tauri::command]
fn bench_binary_roundtrip(
    size_bytes: usize,
    request_id: u64,
    state: tauri::State<'_, AppState>,
) -> Response {
    let frame = state.core.generate_bench_frame(size_bytes, request_id);
    Response::new(frame)
}

#[tauri::command]
async fn start_pose_stream(
    id: String,
    run_id: u32,
    count: u32,
    on_frame: Channel<InvokeResponseBody>,
    state: tauri::State<'_, AppState>,
) -> Result<u32, StructuredError> {
    let frames = state
        .core
        .generate_pose_frames(&id, run_id, count)
        .map_err(|e| e.to_structured_error())?;

    state.active_stream_id.store(run_id, Ordering::SeqCst);
    let active_stream_id = Arc::clone(&state.active_stream_id);

    tauri::async_runtime::spawn(async move {
        for frame in frames {
            if active_stream_id.load(Ordering::Relaxed) != run_id {
                break;
            }
            if on_frame.send(InvokeResponseBody::Raw(frame)).is_err() {
                break;
            }
            tokio::time::sleep(Duration::from_millis(33)).await;
        }
    });

    Ok(run_id)
}

#[tauri::command]
fn stop_pose_stream(run_id: u32, state: tauri::State<'_, AppState>) {
    let _ = state
        .active_stream_id
        .compare_exchange(run_id, 0, Ordering::SeqCst, Ordering::Relaxed);
}

#[derive(serde::Serialize)]
struct SaveExportedFileResponse {
    saved: bool,
    cancelled: bool,
    path: Option<String>,
    bytes_written: usize,
}

#[tauri::command]
async fn inspect_kite_project(
    request: Request<'_>,
    state: tauri::State<'_, AppState>,
) -> Result<ProjectInspectReport, StructuredError> {
    let InvokeBody::Raw(bytes_ref) = request.body() else {
        return Err(StructuredError {
            code: KiteErrorCode::InvalidProjectArchive,
            message: "Expected raw .kiteproj binary payload".to_string(),
            field: None,
            detail: None,
        });
    };
    let bytes = bytes_ref.clone();
    let core = state.core.clone();
    tauri::async_runtime::spawn_blocking(move || {
        core.inspect_project_with_policy(&bytes, None, &ExternalReferencePolicy::Deny)
            .map_err(|e| e.to_structured_error())
    })
    .await
    .map_err(|e| join_err_to_structured("Inspect project worker join error", e))?
}

fn sanitize_export_filename(raw: &str) -> String {
    let decoded = percent_decode_header(raw.trim());
    let leaf = decoded.rsplit(['/', '\\']).next().unwrap_or("").trim();
    let cleaned: String = leaf
        .chars()
        .map(|c| match c {
            '<' | '>' | ':' | '"' | '|' | '?' | '*' | '\0'..='\x1f' => '_',
            _ => c,
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.');
    if trimmed.is_empty() || trimmed == "." || trimmed == ".." {
        "kite_export.bin".to_string()
    } else {
        trimmed.to_string()
    }
}

#[tauri::command]
fn get_project_audit(state: tauri::State<'_, AppState>) -> Result<ProjectAuditSnapshot, StructuredError> {
    Ok(state.core.project_audit_snapshot())
}

#[tauri::command]
async fn save_kite_project(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
    req: ProjectSaveRequest,
) -> Result<serde_json::Value, StructuredError> {
    let stem = kite_studio_core::sanitize_artifact_stem(
        req.title.as_deref().unwrap_or("kite_project"),
        "kite_project",
        64,
    );
    let default_name = format!("{stem}.kiteproj");

    let handle = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save Signed KITE Project")
        .set_file_name(&default_name)
        .add_filter("KITE Signed Project", &["kiteproj"])
        .save_file()
        .await;

    let Some(handle) = handle else {
        return Ok(serde_json::json!({
            "saved": false,
            "cancelled": true,
            "path": serde_json::Value::Null,
            "summary": serde_json::Value::Null,
        }));
    };

    let chosen_path = strip_windows_verbatim_path(handle.path().to_path_buf());
    let write_path = chosen_path.clone();
    let core = state.core.clone();
    let summary = tauri::async_runtime::spawn_blocking(move || -> Result<_, StructuredError> {
        let (bytes, summary) = core
            .save_project(req)
            .map_err(|e| e.to_structured_error())?;
        kite_studio_core::write_file_atomically(&write_path, &bytes).map_err(|e| {
            StructuredError {
                code: KiteErrorCode::IoError,
                message: format!("Failed to write {}: {e}", write_path.display()),
                field: None,
                detail: None,
            }
        })?;
        Ok(summary)
    })
    .await
    .map_err(|e| join_err_to_structured("Save project worker join error", e))??;

    Ok(serde_json::json!({
        "saved": true,
        "cancelled": false,
        "path": chosen_path.display().to_string(),
        "summary": summary,
    }))
}

#[tauri::command]
async fn open_kite_project(
    window: tauri::WebviewWindow,
    state: tauri::State<'_, AppState>,
) -> Result<serde_json::Value, StructuredError> {
    let handle = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Open Signed KITE Project")
        .add_filter("KITE Signed Project", &["kiteproj"])
        .pick_file()
        .await;

    let Some(handle) = handle else {
        return Ok(serde_json::json!({
            "loaded": false,
            "cancelled": true,
            "path": serde_json::Value::Null,
            "response": serde_json::Value::Null,
        }));
    };

    let chosen_path = strip_windows_verbatim_path(handle.path().to_path_buf());
    let read_path = chosen_path.clone();
    let core = state.core.clone();
    let response = tauri::async_runtime::spawn_blocking(move || -> Result<_, StructuredError> {
        let bytes = std::fs::read(&read_path).map_err(|e| StructuredError {
            code: KiteErrorCode::IoError,
            message: format!("Failed to read {}: {e}", read_path.display()),
            field: None,
            detail: None,
        })?;
        core.load_project(&bytes, read_path.parent())
            .map_err(|e| e.to_structured_error())
    })
    .await
    .map_err(|e| join_err_to_structured("Open project worker join error", e))??;

    Ok(serde_json::json!({
        "loaded": true,
        "cancelled": false,
        "path": chosen_path.display().to_string(),
        "response": response,
    }))
}

#[tauri::command]
async fn load_kite_project_bytes(
    request: Request<'_>,
    state: tauri::State<'_, AppState>,
) -> Result<serde_json::Value, StructuredError> {
    let InvokeBody::Raw(bytes_ref) = request.body() else {
        return Err(StructuredError {
            code: KiteErrorCode::InvalidProjectArchive,
            message: "Expected raw .kiteproj binary payload".to_string(),
            field: None,
            detail: None,
        });
    };
    let bytes = bytes_ref.clone();
    let filename = request
        .headers()
        .get("x-kite-filename")
        .and_then(|v| v.to_str().ok())
        .map(sanitize_export_filename)
        .unwrap_or_else(|| "project.kiteproj".to_string());

    let core = state.core.clone();
    let response = tauri::async_runtime::spawn_blocking(move || {
        core.load_project(&bytes, None)
            .map_err(|e| e.to_structured_error())
    })
    .await
    .map_err(|e| join_err_to_structured("Load project worker join error", e))??;

    Ok(serde_json::json!({
        "loaded": true,
        "cancelled": false,
        "path": filename,
        "response": response,
    }))
}

#[tauri::command]
async fn save_exported_file(
    window: tauri::WebviewWindow,
    request: Request<'_>,
) -> Result<SaveExportedFileResponse, StructuredError> {
    let InvokeBody::Raw(bytes_ref) = request.body() else {
        return Err(StructuredError {
            code: KiteErrorCode::UnsupportedFormat,
            message: "Expected raw binary file payload".to_string(),
            field: None,
            detail: None,
        });
    };
    let bytes = bytes_ref.clone();

    let header_str = |name: &str| -> Option<String> {
        request
            .headers()
            .get(name)
            .and_then(|v| v.to_str().ok())
            .map(percent_decode_header)
    };

    let safe_filename = header_str("x-kite-filename")
        .map(|s| sanitize_export_filename(&s))
        .unwrap_or_else(|| "kite_export.bin".to_string());

    let filter_name = header_str("x-kite-filter-name")
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| "Exported File".to_string());

    let extensions: Vec<String> = header_str("x-kite-extensions")
        .map(|raw| {
            raw.split(',')
                .map(|part| part.trim().trim_start_matches('.').to_ascii_lowercase())
                .filter(|ext| !ext.is_empty() && ext.chars().all(|c| c.is_ascii_alphanumeric()))
                .collect()
        })
        .unwrap_or_default();

    let mut dialog = rfd::AsyncFileDialog::new()
        .set_parent(&window)
        .set_title("Save Exported File")
        .set_file_name(&safe_filename);

    if !extensions.is_empty() {
        let ext_refs: Vec<&str> = extensions.iter().map(String::as_str).collect();
        dialog = dialog.add_filter(&filter_name, &ext_refs);
    }

    let Some(handle) = dialog.save_file().await else {
        return Ok(SaveExportedFileResponse {
            saved: false,
            cancelled: true,
            path: None,
            bytes_written: 0,
        });
    };

    let chosen_path = handle.path().to_path_buf();
    let write_path = chosen_path.clone();
    let bytes_written = bytes.len();
    tokio::task::spawn_blocking(move || std::fs::write(&write_path, &bytes))
        .await
        .map_err(|e| join_err_to_structured("Save export file worker join error", e))?
        .map_err(|e| StructuredError {
            code: KiteErrorCode::IoError,
            message: format!("Failed to write {}: {e}", chosen_path.display()),
            field: None,
            detail: None,
        })?;

    Ok(SaveExportedFileResponse {
        saved: true,
        cancelled: false,
        path: Some(chosen_path.display().to_string()),
        bytes_written,
    })
}

#[tauri::command]
fn get_week1_self_test_mode() -> bool {
    std::env::var("KITE_WEEK1_REPORT_PATH").is_ok()
}

#[tauri::command]
fn log_week1_stage(msg: String) {
    if let Ok(out_path) = std::env::var("KITE_WEEK1_REPORT_PATH") {
        let log_path = format!("{out_path}.log");
        if let Some(parent) = Path::new(&log_path).parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        use std::io::Write;
        if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&log_path) {
            let _ = writeln!(f, "{msg}");
        }
    }
}

#[tauri::command]
fn save_week1_png(request: Request<'_>) -> Result<usize, String> {
    let Ok(out_path) = std::env::var("KITE_WEEK1_SCREENSHOT_PATH") else {
        return Ok(0);
    };
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("Expected raw PNG bytes".to_string());
    };
    if let Some(parent) = Path::new(&out_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&out_path, bytes).map_err(|e| format!("Failed writing PNG: {e}"))?;
    Ok(bytes.len())
}

#[tauri::command]
fn finish_week1_self_test(app: tauri::AppHandle, report_json: String) -> Result<(), String> {
    let out_path = std::env::var("KITE_WEEK1_REPORT_PATH")
        .map_err(|_| "KITE_WEEK1_REPORT_PATH not set".to_string())?;
    if let Some(parent) = Path::new(&out_path).parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    std::fs::write(&out_path, report_json.as_bytes())
        .map_err(|e| format!("Failed writing report: {e}"))?;
    app.exit(0);
    Ok(())
}

fn dir_has_vina_bin(dir: &Path) -> bool {
    if !dir.is_dir() {
        return false;
    }
    #[cfg(windows)]
    {
        dir.join("vina.exe").is_file() || dir.join("vina").is_file()
    }
    #[cfg(not(windows))]
    {
        dir.join("vina").is_file()
    }
}

fn resolve_bundled_bin_dir(app: &tauri::App) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources").join("bin"));
        candidates.push(res_dir.join("bin"));
    }
    let manifest_bin = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("resources")
        .join("bin");
    candidates.push(manifest_bin);
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(dir) = exe_path.parent() {
            candidates.push(dir.to_path_buf());
            candidates.push(dir.join("bin"));
            candidates.push(dir.join("resources").join("bin"));
        }
    }

    for cand in &candidates {
        if dir_has_vina_bin(cand) {
            return Some(strip_windows_verbatim_path(cand.clone()));
        }
    }
    candidates
        .into_iter()
        .find(|c| c.is_dir())
        .map(strip_windows_verbatim_path)
}

fn resolve_bundled_bridge_script(app: &tauri::App) -> Option<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(res_dir) = app.path().resource_dir() {
        candidates.push(res_dir.join("resources").join("scripts").join("kite_blender_bridge.py"));
        candidates.push(res_dir.join("scripts").join("kite_blender_bridge.py"));
    }
    candidates.push(
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("../../../crates/kite-studio-core/scripts/kite_blender_bridge.py"),
    );
    if let Ok(exe_path) = std::env::current_exe() {
        if let Some(dir) = exe_path.parent() {
            candidates.push(dir.join("resources").join("scripts").join("kite_blender_bridge.py"));
            candidates.push(dir.join("scripts").join("kite_blender_bridge.py"));
        }
    }
    candidates
        .into_iter()
        .find(|c| c.is_file())
        .map(strip_windows_verbatim_path)
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    if let Some(dh) = non_default_desktop_scope_hash() {
        if std::env::var_os("WEBVIEW2_USER_DATA_FOLDER").is_none() {
            let sandbox_wv = kite_studio_core::agent_state_dir()
                .join("webview-sandbox")
                .join(&dh);
            let _ = std::fs::create_dir_all(&sandbox_wv);
            std::env::set_var("WEBVIEW2_USER_DATA_FOLDER", &sandbox_wv);
        }
    }
    let initial_startup_files = resolve_cli_startup_paths(std::env::args_os().skip(1));
    let single_instance_guard = match acquire_single_instance_lock() {
        AcquireOutcome::Primary(guard) => Some(guard),
        AcquireOutcome::Secondary => {
            if forward_to_running_instance_with_retry(&initial_startup_files) {
                return;
            }
            match acquire_single_instance_lock() {
                AcquireOutcome::Primary(guard) => Some(guard),
                AcquireOutcome::Secondary => return,
                AcquireOutcome::Disabled => None,
            }
        }
        AcquireOutcome::Disabled => None,
    };

    tauri::Builder::default()
        .setup(move |app| {
            let startup_files = initial_startup_files;
            let fixtures_dir = resolve_fixtures_dir(app);
            let mut core = StudioCore::new(fixtures_dir);
            if let Some(bin_dir) = resolve_bundled_bin_dir(app) {
                core = core.with_bundled_bin_dir(bin_dir);
            }
            if let Some(script_path) = resolve_bundled_bridge_script(app) {
                core = core.with_bundled_bridge_script(script_path);
            }
            let agent_broker = Arc::new(kite_studiod::agent::AgentBroker::new(Arc::new(core.clone())));
            let copilot_broker = Arc::new(kite_studiod::copilot::CopilotBroker::new(Arc::clone(
                &agent_broker,
            )));
            let has_lock = single_instance_guard.is_some();
            let (previous_crash_detected, previous_crash_version) =
                kite_studio_core::feedback::init_session_crash_marker();
            app.manage(AppState {
                core,
                agent_broker,
                copilot_broker,
                active_stream_id: Arc::new(AtomicU32::new(0)),
                browser_daemon: tokio::sync::Mutex::new(None),
                blender_viewer_state: std::sync::RwLock::new(serde_json::json!({ "status": "idle" })),
                ai_bridge_enabled: AtomicBool::new(false),
                ai_bridge_record: tokio::sync::Mutex::new(None),
                ai_bridge_app_nap_guard: std::sync::Mutex::new(None),
                startup_files: std::sync::Mutex::new(startup_files),
                frontend_ready: AtomicBool::new(false),
                previous_crash_detected,
                previous_crash_version,
                _single_instance_guard: single_instance_guard,
            });
            if has_lock {
                let app_handle = app.handle().clone();
                let _ = spawn_single_instance_server(
                    desktop_instance_file_path(),
                    std::process::id(),
                    move |evt| {
                        if let Some(win) = app_handle.get_webview_window("main") {
                            let _ = win.unminimize();
                            let _ = win.show();
                            let _ = win.set_focus();
                        }
                        if let OpenRequestEvent::OpenFiles(valid_paths) = evt {
                            if valid_paths.is_empty() {
                                return;
                            }
                            let state = app_handle.state::<AppState>();
                            let immediate_paths = {
                                let Ok(mut queued) = state.startup_files.lock() else {
                                    return;
                                };
                                if !state.frontend_ready.load(Ordering::SeqCst) {
                                    queued.extend(valid_paths);
                                    None
                                } else {
                                    Some(valid_paths)
                                }
                            };
                            if let Some(paths_to_load) = immediate_paths {
                                let payload = process_startup_file_paths(&state.core, paths_to_load);
                                let _ = app_handle.emit("kite-open-files", payload);
                            }
                        }
                    },
                );
            }
            Ok(())
        })
        .on_window_event(|window, event| {
            if window.label() == "blender-render" {
                if let tauri::WindowEvent::CloseRequested { .. } = event {
                    let core = &window.app_handle().state::<AppState>().core;
                    core.cancel_blender_render();
                    core.stop_live_blender_worker();
                }
            } else if window.label() == "main"
                && matches!(
                    event,
                    tauri::WindowEvent::CloseRequested { .. } | tauri::WindowEvent::Destroyed
                )
            {
                let state = window.app_handle().state::<AppState>();
                state.ai_bridge_enabled.store(false, Ordering::SeqCst);
                if let Ok(mut app_nap) = state.ai_bridge_app_nap_guard.lock() {
                    *app_nap = None;
                }
                let _ = state.copilot_broker.cancel_active_turn();
                state.agent_broker.disable();
                kite_studiod::agent::remove_agent_session_file_if_owned(
                    &kite_studiod::agent::live_session_file_path(),
                );
                remove_desktop_instance_file_if_owned(&desktop_instance_file_path());
                kite_studio_core::feedback::clear_session_crash_marker();
            }
        })
        .invoke_handler(tauri::generate_handler![
            consume_startup_files,
            get_runtime_manifest,
            get_ai_bridge_status,
            set_ai_bridge_enabled,
            list_pending_agent_approvals,
            resolve_agent_approval,
            get_copilot_config,
            save_copilot_config,
            set_copilot_api_key,
            clear_copilot_api_key,
            test_copilot_provider,
            list_copilot_models,
            get_copilot_history,
            clear_copilot_history,
            send_copilot_message,
            cancel_copilot_turn,
            pick_copilot_path,
            enroll_in_app_ui_relay,
            send_in_app_ui_relay_msg,
            disconnect_in_app_ui_relay,
            open_studio_in_browser,
            open_external_url,
            get_blender_capabilities,
            probe_blender_bridge,
            stage_blender_scene,
            get_staged_blender_glb,
            run_blender_render,
            render_live_blender_frame,
            stop_live_blender_worker,
            acknowledge_blender_intro,
            get_blender_bridge_script,
            get_blender_render_png,
            get_blender_render_output,
            cancel_blender_render,
            open_blender_render_window,
            update_blender_render_window,
            get_blender_viewer_state,
            request_blender_studio_action,
            open_blender_blend_file,
            get_docking_capabilities,
            list_docking_engines,
            install_docking_engine,
            cancel_engine_install,
            uninstall_docking_engine,
            set_engine_binary_override,
            refresh_docking_engine_registry,
            prepare_kite_apex_mmff94,
            set_kite_apex_models_dir,
            check_app_update,
            download_app_update,
            open_downloaded_update,
            get_offline_policy_status,
            preview_sanitized_diagnostics,
            export_diagnostics_zip,
            submit_bug_report,
            submit_usage_survey,
            list_complexes,
            load_complex_frame,
            inspect_receptor_prep,
            inspect_receptor_prep_with_config,
            auto_grid_box,
            whole_receptor_grid_box,
            set_grid_box,
            run_apex_doctor,
            run_apex_calibrate,
            run_apex_score,
            run_apex_rescore,
            run_universal_score_batch,
            run_external_docker_affinity,
            run_apex_support,
            evaluate_affinity_benchmark,
            compare_poses,
            run_apex_type_raw,
            run_apex_verify_scores,
            get_apex_citations,
            get_apex_licenses,
            analyze_interactions,
            get_complex_sequence,
            measure_geometry,
            superpose_complexes,
            mutate_residue,
            run_alanine_scan,
            discover_pockets,
            track_md_cryptic_pockets,
            analyze_medchem,
            mutate_ligand_rgroup,
            export_md_medoids_to_ensemble,
            extract_pharmacophore,
            screen_pharmacophore_library,
            fetch_online_structure,
            fetch_online_ligand,
            search_chembl_target_actives,
            load_and_validate_density,
            recontour_cached_density,
            analyze_hydrosite,
            analyze_pose_strain,
            analyze_protonation_sensitivity,
            compute_molecular_surface,
            pick_binary_file,
            pick_affinity_path,
            pick_md_file,
            md_open_session,
            md_upload_session,
            md_list_sessions,
            md_close_session,
            md_get_topology_pdb,
            md_get_frame,
            md_analyze_trajectory,
            md_geometry_series,
            md_score_binding_energy,
            md_parse_thermodynamics,
            md_compare_reports,
            md_export_csv,
            md_snapshot_to_complex,
            get_interaction_diagram_2d,
            run_docking_job,
            cancel_docking_job,
            upload_receptor,
            upload_ligands,
            list_ligands,
            remove_ligand,
            clear_ligands,
            reset_workspace,
            run_batch_docking,
            inspect_campaign_checkpoint,
            generate_3d_conformer,
            run_kite_script,
            run_batch_rescore_top,
            cancel_batch_docking,
            get_batch_report,
            export_batch_results,
            export_run_affinity_results,
            resolve_campaign,
            pick_campaign_output_dir,
            open_output_folder,
            export_campaign_bundle,
            write_campaign_bundle_artifact,
            run_multi_protein_batch_docking,
            get_multi_protein_report,
            export_multi_protein_results,
            bench_binary_roundtrip,
            start_pose_stream,
            stop_pose_stream,
            save_exported_file,
            get_project_audit,
            save_kite_project,
            open_kite_project,
            load_kite_project_bytes,
            inspect_kite_project,
            get_week1_self_test_mode,
            log_week1_stage,
            save_week1_png,
            finish_week1_self_test
        ])
        .run(tauri::generate_context!())
        .expect("error while running KITE Studio Tauri application");
}

#[cfg(test)]
mod tests {
    use super::sanitize_export_filename;
    use super::single_instance::{
        collect_startup_file_paths, parse_cli_file_arg, percent_decode_header,
        resolve_cli_startup_paths, SingleInstanceForwardPayload,
    };
    use std::path::PathBuf;

    #[test]
    fn parses_cli_file_args_and_ignores_flags() {
        assert_eq!(parse_cli_file_arg(""), None);
        assert_eq!(parse_cli_file_arg("   "), None);
        assert_eq!(parse_cli_file_arg("--devtools"), None);
        assert_eq!(parse_cli_file_arg("-v"), None);
        assert_eq!(
            parse_cli_file_arg("\"C:\\Users\\Demo\\6w3k_updated.cif\""),
            Some(PathBuf::from("C:\\Users\\Demo\\6w3k_updated.cif"))
        );
        #[cfg(windows)]
        assert_eq!(
            parse_cli_file_arg("file:///C:/Users/My%20Files/6w3k.cif"),
            Some(PathBuf::from("C:/Users/My Files/6w3k.cif"))
        );
    }

    #[test]
    fn collects_only_existing_startup_files() {
        let tmp = std::env::temp_dir().join("kite_startup_arg_test.cif");
        std::fs::write(&tmp, "data_test\n").expect("write temp file");
        let missing = std::env::temp_dir().join("kite_startup_arg_missing_999.cif");
        let args = vec![
            "--self-test".to_string(),
            missing.display().to_string(),
            tmp.display().to_string(),
        ];
        let found = collect_startup_file_paths(args);
        let _ = std::fs::remove_file(&tmp);
        assert_eq!(found, vec![tmp]);
    }

    #[test]
    fn percent_decodes_utf8_and_spaces() {
        assert_eq!(percent_decode_header("my%20file%2B1.svg"), "my file+1.svg");
        assert_eq!(percent_decode_header("2HYY_2d.png"), "2HYY_2d.png");
    }

    #[test]
    fn sanitizes_export_filenames_and_rejects_traversal() {
        assert_eq!(
            sanitize_export_filename("../../evil/path/2HYY%20pose.png"),
            "2HYY pose.png"
        );
        assert_eq!(
            sanitize_export_filename("..\\bad:name?.svg"),
            "bad_name_.svg"
        );
        assert_eq!(sanitize_export_filename(".."), "kite_export.bin");
        assert_eq!(sanitize_export_filename("   "), "kite_export.bin");
    }

    #[test]
    fn parses_single_instance_forward_payload_round_trip() {
        let payload = SingleInstanceForwardPayload {
            instance_id: "inst_1".to_string(),
            client_proof: "proof_1".to_string(),
            files: vec!["C:\\Users\\Demo\\6w3k_slice_fog_demo.kiteproj".to_string()],
        };
        let encoded = serde_json::to_string(&payload).expect("serialize forward payload");
        let decoded: SingleInstanceForwardPayload =
            serde_json::from_str(&encoded).expect("deserialize forward payload");
        assert_eq!(decoded, payload);
    }

    #[test]
    fn resolve_cli_startup_paths_canonicalizes_existing_file() {
        let tmp = std::env::temp_dir().join("kite_resolve_startup_test.kiteproj");
        std::fs::write(&tmp, "PKtest\n").expect("write temp file");
        let resolved = resolve_cli_startup_paths([
            "--flag".to_string(),
            tmp.display().to_string(),
            "C:\\nonexistent\\missing_999.kiteproj".to_string(),
        ]);
        let _ = std::fs::remove_file(&tmp);
        assert_eq!(resolved.len(), 1);
        assert!(resolved[0].ends_with("kite_resolve_startup_test.kiteproj"));
        #[cfg(windows)]
        assert!(!resolved[0].display().to_string().starts_with(r"\\?\"));
    }

    #[test]
    fn ai_bridge_app_nap_guard_begins_and_drops_cleanly_across_threads() {
        let guard = super::macos_app_nap::AppNapGuard::begin_ai_bridge();
        let handle = std::thread::spawn(move || {
            let _guard = guard;
        });
        handle.join().expect("AppNapGuard drop thread must not panic");
    }

    #[test]
    fn external_url_allowlist_permits_chemrxiv_and_portal_and_blocks_arbitrary_dois() {
        assert!(super::is_allowed_external_url(
            "https://doi.org/10.26434/chemrxiv.15015297/v1"
        ));
        assert!(super::is_allowed_external_url(
            "https://doi.org/10.1021/acs.jcim.1c00203"
        ));
        assert!(super::is_allowed_external_url(
            "https://doi.org/10.1038/s41592-020-0731-1"
        ));
        assert!(super::is_allowed_external_url(
            "https://www.openimagedenoise.org/"
        ));
        assert!(super::is_allowed_external_url(
            "https://kitestudio.duzgunlab.com/#download"
        ));
        assert!(super::is_allowed_external_url(
            "https://github.com/zduzgun/KITE-STUDIO/blob/main/CITATION.cff"
        ));
        assert!(!super::is_allowed_external_url(
            "https://doi.org/10.26434/chemrxiv.99999999/v1"
        ));
        assert!(!super::is_allowed_external_url(
            "https://doi.org/10.26434/chemrxiv.15015297/v1evil"
        ));
        assert!(!super::is_allowed_external_url(
            "http://doi.org/10.26434/chemrxiv.15015297/v1"
        ));
        assert!(!super::is_allowed_external_url(
            "https://evil.example.com/phish"
        ));
    }
}
