// SPDX-License-Identifier: Apache-2.0
//! IP-safe allowlisted diagnostics, offline `.zip` diagnostic export, crash-on-last-run
//! session marker, and zero-dependency HTTPS submission for KITE Studio bug reports and
//! Chimera-style post-usage surveys.
//!
//! Security & privacy invariants:
//! - Zero external HTTP crates: uses OS `curl` (`--proto =https --tlsv1.2 --max-redirs 0`).
//! - Outgoing JSON is piped exclusively through `stdin` (`--data-binary @-`), never CLI args.
//! - Zero embedded client secrets or API keys.
//! - `SanitizedDiagnostics` is constructed strictly from static enum allowlists (never copies
//!   raw error banner text, filenames, paths, SMILES, PDB records, scores, or env vars).
//! - All outbound submissions respect `offline_policy::ensure_online_allowed(...)`.

use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};

use kite_proto::{
    BugReportRequest, BugReportSubmitResult, DiagnosticsPreviewRequest, KiteErrorCode,
    OfflineDiagnosticsExportResult, OfflinePolicyStatus, SanitizedDiagnostics, UsageSurveyRequest,
    UsageSurveySubmitResult,
};
use serde::{Deserialize, Serialize};

use crate::offline_policy::{ensure_online_allowed, evaluate_offline_policy};
use crate::sha256::sha256_bytes;
use crate::zip_archive::write_zip_stored_owned;
use crate::{current_epoch_ms, CoreError, StudioCore};

/// Default first-party feedback endpoint hosted on Cloudflare (`duzgunlab.com`).
///
/// Override at runtime with `KITE_FEEDBACK_ENDPOINT` (e.g. for loopback automated testing).
pub const DEFAULT_FEEDBACK_ENDPOINT: Option<&str> = Some("https://kite-feedback.duzgunlab.com");

pub const MAX_SURVEY_PAYLOAD_BYTES: usize = 4 * 1024;
pub const MAX_BUG_PAYLOAD_BYTES: usize = 16 * 1024;
pub const MAX_BUG_DESCRIPTION_CHARS: usize = 4000;
pub const MAX_CONTACT_EMAIL_CHARS: usize = 160;
pub const MAX_INSTITUTION_CHARS: usize = 160;
pub const MAX_COUNTRY_CHARS: usize = 80;

static NONCE_COUNTER: AtomicU64 = AtomicU64::new(1);

const ALLOWED_RENDERERS: &[&str] = &["webgpu", "webgl2", "unknown"];
const ALLOWED_TABS: &[&str] = &[
    "docking", "analyze", "studio", "md", "affinity", "welcome", "unknown",
];
const ALLOWED_OPERATIONS: &[&str] = &[
    "startup",
    "dock",
    "batch_dock",
    "analyze",
    "render",
    "md",
    "affinity",
    "project",
    "engine_install",
    "update",
    "online_fetch",
    "unknown",
];
const ALLOWED_ENGINES: &[&str] = &[
    "vina",
    "qvina2",
    "qvina_w",
    "smina",
    "gnina",
    "gnina_standalone",
    "autodock_gpu",
    "kite_apex",
    "kite_apex_plus",
    "kite_affinity",
    "boltz2",
    "boltz2_affinity",
    "blender",
];
const ALLOWED_USAGE_CATEGORIES: &[&str] = &[
    "academic",
    "commercial",
    "both",
    "education_personal",
];
const ALLOWED_WORKFLOWS: &[&str] = &["docking", "analysis", "studio", "md", "affinity"];
const ALLOWED_EXTRA_ERROR_CODES: &[&str] = &[
    "UNEXPECTED_EXIT",
    "RENDER_DEVICE_LOST",
    "WEBGPU_INIT_FAILED",
    "VINA_PDBQT_PARSE",
    "NETWORK_TIMEOUT",
    "OFFLINE_BLOCKED",
    "UNCLASSIFIED",
];

#[derive(Debug, Clone, Serialize, Deserialize)]
struct SessionMarker {
    version: String,
    started_at_epoch_ms: u64,
}

#[derive(Debug, Serialize)]
struct WireSurveyPayload<'a> {
    schema: u32,
    app_version: &'a str,
    usage_category: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    institution: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    country: Option<&'a str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    primary_workflows: Vec<String>,
    idempotency_key: &'a str,
}

#[derive(Debug, Serialize)]
struct WireBugPayload<'a> {
    schema: u32,
    app_version: &'a str,
    description: &'a str,
    #[serde(skip_serializing_if = "Option::is_none")]
    contact_email: Option<&'a str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    diagnostics: Option<&'a SanitizedDiagnostics>,
    idempotency_key: &'a str,
}

#[derive(Debug, Deserialize)]
struct WorkerAckPayload {
    #[serde(default)]
    ok: bool,
    #[serde(default)]
    receipt_id: Option<String>,
    #[serde(default)]
    error: Option<String>,
}

fn generate_idempotency_key() -> String {
    let seq = NONCE_COUNTER.fetch_add(1, Ordering::Relaxed);
    let now = current_epoch_ms();
    let pid = std::process::id();
    let seed = format!("kite-idemp-{now}-{pid}-{seq}");
    let digest = sha256_bytes(seed.as_bytes());
    let mut hex = String::with_capacity(32);
    for b in &digest[..16] {
        hex.push_str(&format!("{b:02x}"));
    }
    hex
}

fn fallback_receipt_id(idempotency_key: &str) -> String {
    let digest = sha256_bytes(idempotency_key.as_bytes());
    let mut code = String::with_capacity(13);
    code.push_str("KITE-");
    for b in &digest[..4] {
        code.push_str(&format!("{b:02X}"));
    }
    code
}

fn sanitize_idempotency_key(raw: Option<&str>) -> String {
    if let Some(s) = raw.map(str::trim) {
        if (12..=64).contains(&s.len())
            && s.bytes()
                .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
        {
            return s.to_string();
        }
    }
    generate_idempotency_key()
}

fn sanitize_optional_text(raw: Option<&str>, max_chars: usize) -> Option<String> {
    let cleaned: String = raw?
        .chars()
        .filter(|&c| !c.is_control() || c == '\n' || c == '\t')
        .collect();
    let trimmed = cleaned.trim();
    if trimmed.is_empty() {
        return None;
    }
    let truncated: String = trimmed.chars().take(max_chars).collect();
    let final_s = truncated.trim().to_string();
    (!final_s.is_empty()).then_some(final_s)
}

fn sanitize_single_line(raw: Option<&str>, max_chars: usize) -> Option<String> {
    let cleaned: String = raw?
        .chars()
        .map(|c| if c.is_control() { ' ' } else { c })
        .collect();
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() {
        return None;
    }
    let truncated: String = collapsed.chars().take(max_chars).collect();
    let final_s = truncated.trim().to_string();
    (!final_s.is_empty()).then_some(final_s)
}

fn sanitize_enum_value<'a>(raw: Option<&str>, allowed: &[&'a str], fallback: &'a str) -> String {
    let Some(val) = raw.map(str::trim) else {
        return fallback.to_string();
    };
    let low = val.to_ascii_lowercase();
    for &entry in allowed {
        if low == entry {
            return entry.to_string();
        }
    }
    fallback.to_string()
}

fn sanitize_optional_engine(raw: Option<&str>) -> Option<String> {
    let val = raw?.trim().to_ascii_lowercase();
    ALLOWED_ENGINES
        .iter()
        .find(|&&e| e == val)
        .map(|&e| e.to_string())
}

/// Coerces any GPU vendor/renderer hint strictly into one of 6 coarse non-fingerprinting buckets.
pub fn sanitize_gpu_vendor(raw: Option<&str>) -> String {
    let Some(s) = raw.map(str::trim).filter(|s| !s.is_empty()) else {
        return "Unknown".to_string();
    };
    let low = s.to_ascii_lowercase();
    if low.contains("apple") {
        "Apple".to_string()
    } else if low.contains("nvidia") || low.contains("geforce") || low.contains("rtx") || low.contains("quadro") {
        "NVIDIA".to_string()
    } else if low.contains("amd") || low.contains("radeon") {
        "AMD".to_string()
    } else if low.contains("intel") {
        "Intel".to_string()
    } else if low == "other" {
        "Other".to_string()
    } else {
        "Unknown".to_string()
    }
}

/// Validates an error code against the closed `KiteErrorCode` and known UI runtime code allowlist.
///
/// Any unknown or free-form string (which might accidentally contain filenames or SMILES) is
/// coerced to `"UNCLASSIFIED"`.
pub fn sanitize_error_code(raw: Option<&str>) -> Option<String> {
    let trimmed = raw?.trim();
    if trimmed.is_empty() {
        return None;
    }
    let upper = trimmed.to_ascii_uppercase();
    if ALLOWED_EXTRA_ERROR_CODES.contains(&upper.as_str()) {
        return Some(upper);
    }
    let quoted = format!("\"{upper}\"");
    if serde_json::from_str::<KiteErrorCode>(&quoted).is_ok() {
        return Some(upper);
    }
    Some("UNCLASSIFIED".to_string())
}

fn detect_os_label() -> &'static str {
    match std::env::consts::OS {
        "macos" => "macOS",
        "windows" => "Windows",
        "linux" => "Linux",
        _ => "Other",
    }
}

fn detect_arch_label() -> &'static str {
    match std::env::consts::ARCH {
        "aarch64" => "arm64",
        "x86_64" => "x86_64",
        _ => "other",
    }
}

/// Returns only a coarse numeric OS major version bucket (never full build numbers or hostnames).
fn detect_os_major() -> String {
    #[cfg(target_os = "macos")]
    {
        if let Ok(out) = Command::new("sw_vers").arg("-productVersion").output() {
            if out.status.success() {
                if let Ok(s) = String::from_utf8(out.stdout) {
                    if let Some(major) = s.trim().split('.').next() {
                        if !major.is_empty() && major.bytes().all(|b| b.is_ascii_digit()) {
                            return major.to_string();
                        }
                    }
                }
            }
        }
        "unknown".to_string()
    }
    #[cfg(not(target_os = "macos"))]
    {
        "unknown".to_string()
    }
}

/// Builds a strictly allowlisted, IP-safe [`SanitizedDiagnostics`] snapshot.
pub fn build_sanitized_diagnostics(
    core: Option<&StudioCore>,
    req: &DiagnosticsPreviewRequest,
) -> SanitizedDiagnostics {
    let installed_engines = if req.include_installed_engines {
        let mut slugs: Vec<String> = core
            .map(|c| {
                c.list_docking_engines()
                    .into_iter()
                    .filter(|entry| entry.state.is_ready())
                    .filter_map(|entry| sanitize_optional_engine(Some(entry.id.as_str())))
                    .collect()
            })
            .unwrap_or_default();
        slugs.sort();
        slugs.dedup();
        Some(slugs)
    } else {
        None
    };

    SanitizedDiagnostics {
        schema: 1,
        app_version: env!("CARGO_PKG_VERSION").to_string(),
        os: detect_os_label().to_string(),
        os_major: detect_os_major(),
        arch: detect_arch_label().to_string(),
        renderer: sanitize_enum_value(req.renderer.as_deref(), ALLOWED_RENDERERS, "unknown"),
        gpu_vendor: sanitize_gpu_vendor(req.gpu_vendor.as_deref()),
        active_tab: sanitize_enum_value(req.active_tab.as_deref(), ALLOWED_TABS, "unknown"),
        operation: sanitize_enum_value(req.operation.as_deref(), ALLOWED_OPERATIONS, "unknown"),
        engine: sanitize_optional_engine(req.engine.as_deref()),
        error_code: sanitize_error_code(req.error_code.as_deref()),
        installed_engines,
    }
}

/// Resolves the per-user state directory for local session markers.
pub fn default_state_dir() -> PathBuf {
    if let Ok(ovr) = std::env::var("KITE_STATE_DIR") {
        let trimmed = ovr.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    #[cfg(target_os = "macos")]
    {
        if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(home)
                .join("Library")
                .join("Application Support")
                .join("KITE-STUDIO");
        }
    }
    #[cfg(target_os = "windows")]
    {
        if let Some(local) = std::env::var_os("LOCALAPPDATA").filter(|v| !v.is_empty()) {
            return PathBuf::from(local).join("KITE-STUDIO");
        }
    }
    if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
        return PathBuf::from(home).join(".local").join("share").join("kite-studio");
    }
    crate::safe_temp_dir().join("KITE-STUDIO-State")
}

fn session_marker_path() -> PathBuf {
    default_state_dir().join("session_active.json")
}

/// Checks whether the previous desktop session left an unclean-exit marker, then writes a fresh
/// marker for the current session. Returns `(previous_crash_detected, previous_crash_version)`.
pub fn init_session_crash_marker() -> (bool, Option<String>) {
    let path = session_marker_path();
    let previous = fs::read_to_string(&path)
        .ok()
        .and_then(|raw| serde_json::from_str::<SessionMarker>(&raw).ok());

    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let current = SessionMarker {
        version: env!("CARGO_PKG_VERSION").to_string(),
        started_at_epoch_ms: current_epoch_ms(),
    };
    if let Ok(bytes) = serde_json::to_vec(&current) {
        let _ = fs::write(&path, bytes);
    }

    match previous {
        Some(prev) => (true, Some(prev.version)),
        None => (false, None),
    }
}

/// Removes the session marker on clean shutdown so the next launch knows exit was orderly.
pub fn clear_session_crash_marker() {
    let path = session_marker_path();
    let _ = fs::remove_file(path);
}

/// Resolves the directory where reviewable offline diagnostic `.zip` bundles are saved.
pub fn default_diagnostics_dir() -> PathBuf {
    if let Ok(ovr) = std::env::var("KITE_DIAGNOSTICS_DIR") {
        let trimmed = ovr.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    if let Some(home) = std::env::var_os("HOME")
        .or_else(|| std::env::var_os("USERPROFILE"))
        .filter(|v| !v.is_empty())
    {
        let downloads = PathBuf::from(&home).join("Downloads");
        if downloads.is_dir() {
            return downloads.join("KITE-STUDIO-Diagnostics");
        }
        return PathBuf::from(home).join("KITE-STUDIO-Diagnostics");
    }
    crate::safe_temp_dir().join("KITE-STUDIO-Diagnostics")
}

/// Verifies that an exported diagnostic archive path stays strictly inside [`default_diagnostics_dir()`].
pub fn is_path_inside_diagnostics_dir(target: &Path) -> bool {
    let root = default_diagnostics_dir();
    let Ok(canon_root) = fs::canonicalize(&root) else {
        return false;
    };
    let Ok(canon_target) = fs::canonicalize(target) else {
        return false;
    };
    canon_target.starts_with(&canon_root)
}

/// Extracts and validates the host of a feedback endpoint URL against first-party allowlists.
pub fn validate_feedback_endpoint(url: &str, allow_loopback: bool) -> Result<String, CoreError> {
    let trimmed = url.trim().trim_end_matches('/');
    if trimmed.is_empty()
        || trimmed.bytes().any(|b| b <= 0x20 || b == 0x7F)
        || trimmed.contains('@')
        || trimmed.contains('?')
        || trimmed.contains('#')
    {
        return Err(CoreError::AccessDenied(
            "Feedback endpoint URL is malformed or contains forbidden characters".to_string(),
        ));
    }

    if allow_loopback && trimmed.starts_with("http://127.0.0.1:") {
        let after = &trimmed["http://".len()..];
        let host_port = after.split('/').next().unwrap_or("");
        let port = host_port.strip_prefix("127.0.0.1:").unwrap_or("");
        if port.is_empty() || !port.bytes().all(|b| b.is_ascii_digit()) {
            return Err(CoreError::AccessDenied(
                "Invalid loopback feedback endpoint port".to_string(),
            ));
        }
        return Ok(host_port.to_string());
    }

    let Some(rest) = trimmed.strip_prefix("https://") else {
        return Err(CoreError::AccessDenied(
            "Feedback endpoint must use https://".to_string(),
        ));
    };
    let host_port = rest.split('/').next().unwrap_or("");
    let host = host_port.split(':').next().unwrap_or("").to_ascii_lowercase();
    if host.is_empty() {
        return Err(CoreError::AccessDenied(
            "Feedback endpoint host is empty".to_string(),
        ));
    }

    let is_first_party = host == "duzgunlab.com"
        || host.ends_with(".duzgunlab.com")
        || host == "duzgunlab.org"
        || host.ends_with(".duzgunlab.org")
        || host == "duzgunlab.net"
        || host.ends_with(".duzgunlab.net")
        || host == "duzgunlab.com.tr"
        || host.ends_with(".duzgunlab.com.tr")
        || host == "duzgunlab.io"
        || host.ends_with(".duzgunlab.io")
        || host.ends_with(".giresun.edu.tr")
        || ((host.starts_with("kite-feedback") || host.starts_with("kite-studio-feedback"))
            && host.ends_with(".workers.dev"));

    if !is_first_party {
        return Err(CoreError::AccessDenied(format!(
            "Blocked non-allowlisted feedback endpoint host: {host}"
        )));
    }
    Ok(host)
}

/// Resolves the active feedback base URL (`(base_url, host, allow_loopback)`), if configured.
pub fn resolve_feedback_endpoint() -> Option<(String, String, bool)> {
    if let Ok(raw) = std::env::var("KITE_FEEDBACK_ENDPOINT") {
        let trimmed = raw.trim().trim_end_matches('/');
        if !trimmed.is_empty() {
            if let Ok(host) = validate_feedback_endpoint(trimmed, true) {
                return Some((trimmed.to_string(), host, true));
            }
            return None;
        }
    }
    if let Some(default_url) = DEFAULT_FEEDBACK_ENDPOINT {
        let trimmed = default_url.trim().trim_end_matches('/');
        if let Ok(host) = validate_feedback_endpoint(trimmed, false) {
            return Some((trimmed.to_string(), host, false));
        }
    }
    None
}

/// Builds the combined offline policy, feedback configuration, and previous-crash status snapshot.
pub fn build_offline_policy_status(
    previous_crash_detected: bool,
    previous_crash_version: Option<String>,
) -> OfflinePolicyStatus {
    let policy = evaluate_offline_policy();
    let endpoint = resolve_feedback_endpoint();
    OfflinePolicyStatus {
        offline_enforced: policy.offline_enforced,
        source: policy.source,
        policy_path: policy.policy_path,
        feedback_endpoint_configured: endpoint.is_some(),
        feedback_endpoint_host: endpoint.map(|(_, host, _)| host),
        previous_crash_detected,
        previous_crash_version,
    }
}

fn curl_post_json(
    endpoint_url: &str,
    body_json: &str,
    max_bytes: usize,
    allow_loopback: bool,
    action_label: &str,
) -> Result<String, CoreError> {
    ensure_online_allowed(action_label)?;
    validate_feedback_endpoint(endpoint_url, allow_loopback)?;

    if body_json.len() > max_bytes {
        return Err(CoreError::InvalidDockingConfig {
            field: "payload".to_string(),
            reason: format!(
                "Submission payload ({} bytes) exceeds maximum limit ({max_bytes} bytes).",
                body_json.len()
            ),
        });
    }

    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let mut cmd = Command::new(curl_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    if allow_loopback && endpoint_url.starts_with("http://127.0.0.1:") {
        cmd.args(["--proto", "=http"]);
    } else {
        cmd.args(["--proto", "=https", "--tlsv1.2"]);
    }
    let ua = format!("KITE-Studio/{} (Feedback)", env!("CARGO_PKG_VERSION"));
    cmd.args([
        "--connect-timeout",
        "8",
        "--max-time",
        "15",
        "--max-redirs",
        "0",
        "--silent",
        "--show-error",
        "--fail-with-body",
        "-X",
        "POST",
        "-H",
        "Content-Type: application/json",
        "-H",
        "Accept: application/json",
        "-A",
        &ua,
        "--data-binary",
        "@-",
        endpoint_url,
    ])
    .stdin(Stdio::piped())
    .stdout(Stdio::piped())
    .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|source| CoreError::Io {
        path: curl_bin.to_string(),
        source,
    })?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(body_json.as_bytes())
            .map_err(|source| CoreError::Io {
                path: "curl stdin".to_string(),
                source,
            })?;
    }

    let output = child.wait_with_output().map_err(|source| CoreError::Io {
        path: curl_bin.to_string(),
        source,
    })?;

    let stdout_str = String::from_utf8_lossy(&output.stdout).trim().to_string();
    if !output.status.success() {
        let stderr_str = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let server_err = serde_json::from_str::<WorkerAckPayload>(&stdout_str)
            .ok()
            .and_then(|ack| ack.error);
        let detail = server_err
            .or_else(|| (!stderr_str.is_empty()).then_some(stderr_str))
            .unwrap_or_else(|| format!("HTTP POST exited with status {}", output.status));
        return Err(CoreError::InvalidDockingConfig {
            field: "feedback_submit".to_string(),
            reason: format!("Could not deliver {action_label}: {detail}"),
        });
    }
    Ok(stdout_str)
}

/// Exports a human-reviewable offline diagnostic `.zip` bundle to disk (works 100% offline).
pub fn export_diagnostics_zip(
    core: Option<&StudioCore>,
    req: &BugReportRequest,
) -> Result<OfflineDiagnosticsExportResult, CoreError> {
    let preview_req = DiagnosticsPreviewRequest {
        renderer: req.renderer.clone(),
        gpu_vendor: req.gpu_vendor.clone(),
        active_tab: req.active_tab.clone(),
        operation: req.operation.clone(),
        engine: req.engine.clone(),
        error_code: req.error_code.clone(),
        include_installed_engines: req.include_installed_engines,
    };
    let diagnostics = build_sanitized_diagnostics(core, &preview_req);

    let diag_json = if req.include_diagnostics {
        serde_json::to_string_pretty(&diagnostics).unwrap_or_else(|_| "{}".to_string())
    } else {
        serde_json::json!({
            "schema": 1,
            "diagnostics_omitted_by_user": true
        })
        .to_string()
    };

    let description = sanitize_optional_text(Some(&req.description), MAX_BUG_DESCRIPTION_CHARS)
        .unwrap_or_else(|| "(No description entered)".to_string());
    let contact = sanitize_single_line(req.contact_email.as_deref(), MAX_CONTACT_EMAIL_CHARS)
        .unwrap_or_else(|| "(Not provided)".to_string());

    let user_report_txt = format!(
        "KITE Studio Offline Bug Report\n\
         ==============================\n\
         App Version: v{}\n\
         Diagnostics Included: {}\n\
         Optional Contact: {}\n\n\
         Description (user-authored):\n\
         {}\n\n\
         Reproduction Steps (optional — edit before sharing):\n\
         1. \n\
         2. \n\
         3. \n",
        env!("CARGO_PKG_VERSION"),
        if req.include_diagnostics { "yes" } else { "no" },
        contact,
        description
    );

    let readme_txt = "KITE Studio Offline Diagnostics Bundle\n\
        ======================================\n\
        Review every file in this archive before sending it outside your organization.\n\n\
        Automatic diagnostics (diagnostics.json) use a strict typed allowlist:\n\
        - Included: KITE Studio version, OS/arch, renderer/GPU vendor bucket, active tab,\n\
          operation category, selected engine ID, structured error code, and (only if opted in)\n\
          installed engine slugs.\n\
        - Never auto-collected: molecular coordinates, SMILES, PDB/CIF/SDF files, filenames,\n\
          directory paths, usernames, hostnames, raw stdout/stderr logs, docking scores, or keys.\n\n\
        Do NOT add confidential compound names, sequences, or proprietary structures to user_report.txt.\n";

    let entries = vec![
        ("diagnostics.json".to_string(), diag_json.into_bytes()),
        ("user_report.txt".to_string(), user_report_txt.into_bytes()),
        (
            "README_REVIEW_BEFORE_SENDING.txt".to_string(),
            readme_txt.as_bytes().to_vec(),
        ),
    ];
    let zip_bytes = write_zip_stored_owned(&entries)?;

    let out_dir = default_diagnostics_dir();
    fs::create_dir_all(&out_dir).map_err(|source| CoreError::Io {
        path: out_dir.display().to_string(),
        source,
    })?;
    let stamp = current_epoch_ms();
    let filename = format!("KITE-Studio-diagnostics-{stamp}.zip");
    let dest = out_dir.join(filename);
    fs::write(&dest, &zip_bytes).map_err(|source| CoreError::Io {
        path: dest.display().to_string(),
        source,
    })?;

    Ok(OfflineDiagnosticsExportResult {
        saved_path: dest.display().to_string(),
        folder_path: out_dir.display().to_string(),
        bytes_written: zip_bytes.len() as u64,
        diagnostics,
    })
}

/// Submits a private bug report directly to the configured first-party feedback endpoint.
pub fn submit_bug_report(
    core: Option<&StudioCore>,
    req: &BugReportRequest,
) -> Result<BugReportSubmitResult, CoreError> {
    ensure_online_allowed("private bug report submission")?;
    let Some((base_url, host, allow_loopback)) = resolve_feedback_endpoint() else {
        return Err(CoreError::InvalidDockingConfig {
            field: "feedback_endpoint".to_string(),
            reason: "Direct private bug submission endpoint is not configured in this build. Use Save Offline .zip, Copy Summary, or Open Public GitHub Issue.".to_string(),
        });
    };

    let description = sanitize_optional_text(Some(&req.description), MAX_BUG_DESCRIPTION_CHARS)
        .unwrap_or_default();
    let has_code = sanitize_error_code(req.error_code.as_deref()).is_some();
    if description.is_empty() && !has_code {
        return Err(CoreError::InvalidDockingConfig {
            field: "description".to_string(),
            reason: "Please briefly describe what happened before submitting.".to_string(),
        });
    }

    let contact_email = sanitize_single_line(req.contact_email.as_deref(), MAX_CONTACT_EMAIL_CHARS);
    let diagnostics = if req.include_diagnostics {
        let preview_req = DiagnosticsPreviewRequest {
            renderer: req.renderer.clone(),
            gpu_vendor: req.gpu_vendor.clone(),
            active_tab: req.active_tab.clone(),
            operation: req.operation.clone(),
            engine: req.engine.clone(),
            error_code: req.error_code.clone(),
            include_installed_engines: req.include_installed_engines,
        };
        Some(build_sanitized_diagnostics(core, &preview_req))
    } else {
        None
    };

    let idempotency_key = sanitize_idempotency_key(req.idempotency_key.as_deref());
    let wire = WireBugPayload {
        schema: 1,
        app_version: env!("CARGO_PKG_VERSION"),
        description: &description,
        contact_email: contact_email.as_deref(),
        diagnostics: diagnostics.as_ref(),
        idempotency_key: &idempotency_key,
    };
    let body_json = serde_json::to_string(&wire).map_err(|e| CoreError::Parse {
        id: "bug_report".to_string(),
        reason: e.to_string(),
    })?;

    let url = format!("{base_url}/v1/bug");
    let response_text = curl_post_json(
        &url,
        &body_json,
        MAX_BUG_PAYLOAD_BYTES,
        allow_loopback,
        "private bug report submission",
    )?;
    let receipt_id = serde_json::from_str::<WorkerAckPayload>(&response_text)
        .ok()
        .filter(|a| a.ok)
        .and_then(|a| a.receipt_id)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| fallback_receipt_id(&idempotency_key));

    Ok(BugReportSubmitResult {
        submitted: true,
        receipt_id,
        endpoint_host: host,
        diagnostics_included: diagnostics.is_some(),
    })
}

/// Submits a user-initiated Chimera-style post-usage survey response to the private survey endpoint.
pub fn submit_usage_survey(req: &UsageSurveyRequest) -> Result<UsageSurveySubmitResult, CoreError> {
    ensure_online_allowed("usage survey submission")?;
    let Some((base_url, host, allow_loopback)) = resolve_feedback_endpoint() else {
        return Err(CoreError::InvalidDockingConfig {
            field: "feedback_endpoint".to_string(),
            reason: "Feedback survey endpoint is not configured in this build yet.".to_string(),
        });
    };

    let category = req.usage_category.trim().to_ascii_lowercase();
    if !ALLOWED_USAGE_CATEGORIES.contains(&category.as_str()) {
        return Err(CoreError::InvalidDockingConfig {
            field: "usage_category".to_string(),
            reason: format!(
                "Usage category must be one of {:?} (got {:?}).",
                ALLOWED_USAGE_CATEGORIES, req.usage_category
            ),
        });
    }

    let institution = sanitize_single_line(req.institution.as_deref(), MAX_INSTITUTION_CHARS);
    let country = sanitize_single_line(req.country.as_deref(), MAX_COUNTRY_CHARS);
    let mut workflows: Vec<String> = req
        .primary_workflows
        .iter()
        .map(|w| w.trim().to_ascii_lowercase())
        .filter(|w| ALLOWED_WORKFLOWS.contains(&w.as_str()))
        .collect();
    workflows.sort();
    workflows.dedup();

    let idempotency_key = sanitize_idempotency_key(req.idempotency_key.as_deref());
    let wire = WireSurveyPayload {
        schema: 1,
        app_version: env!("CARGO_PKG_VERSION"),
        usage_category: &category,
        institution: institution.as_deref(),
        country: country.as_deref(),
        primary_workflows: workflows,
        idempotency_key: &idempotency_key,
    };
    let body_json = serde_json::to_string(&wire).map_err(|e| CoreError::Parse {
        id: "usage_survey".to_string(),
        reason: e.to_string(),
    })?;

    let url = format!("{base_url}/v1/survey");
    let response_text = curl_post_json(
        &url,
        &body_json,
        MAX_SURVEY_PAYLOAD_BYTES,
        allow_loopback,
        "usage survey submission",
    )?;
    let receipt_id = serde_json::from_str::<WorkerAckPayload>(&response_text)
        .ok()
        .filter(|a| a.ok)
        .and_then(|a| a.receipt_id)
        .filter(|s| !s.trim().is_empty())
        .unwrap_or_else(|| fallback_receipt_id(&idempotency_key));

    Ok(UsageSurveySubmitResult {
        submitted: true,
        receipt_id,
        endpoint_host: host,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::{Read, Write};
    use std::net::TcpListener;
    use std::sync::{Arc, Mutex};
    use std::thread;

    static FEEDBACK_ENV_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn canary_secrets_never_appear_in_diagnostics_or_zip() {
        let _guard = FEEDBACK_ENV_LOCK.lock().unwrap();
        let canary_smiles = "CC(=O)Oc1ccccc1C(=O)O";
        let canary_receptor = "SECRET_KINASE_TARGET_42.pdb";
        let canary_path = "/Users/secret_chemist/pharma_confidential/lead_series.sdf";
        let canary_key = "sk-live-canary-999999";

        let preview_req = DiagnosticsPreviewRequest {
            renderer: Some(format!("webgpu {canary_smiles}")),
            gpu_vendor: Some(format!("NVIDIA GeForce RTX 4070 {canary_path}")),
            active_tab: Some(format!("docking/{canary_receptor}")),
            operation: Some(format!("dock --api-key={canary_key}")),
            engine: Some(format!("vina {canary_receptor}")),
            error_code: Some(format!("Skipped ligand records: {canary_smiles} at {canary_path}")),
            include_installed_engines: false,
        };

        let diag = build_sanitized_diagnostics(None, &preview_req);
        let serialized = serde_json::to_string(&diag).expect("serialize diagnostics");

        assert_eq!(diag.renderer, "unknown");
        assert_eq!(diag.gpu_vendor, "NVIDIA");
        assert_eq!(diag.active_tab, "unknown");
        assert_eq!(diag.operation, "unknown");
        assert_eq!(diag.engine, None);
        assert_eq!(diag.error_code.as_deref(), Some("UNCLASSIFIED"));

        for canary in [canary_smiles, canary_receptor, canary_path, canary_key] {
            assert!(
                !serialized.contains(canary),
                "Canary leaked into SanitizedDiagnostics: {canary}"
            );
        }

        // Also test offline ZIP archive export
        let tmp_dir = std::env::temp_dir().join(format!(
            "kite_diag_canary_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp_dir);
        let prev_diag_dir = std::env::var_os("KITE_DIAGNOSTICS_DIR");
        unsafe {
            std::env::set_var("KITE_DIAGNOSTICS_DIR", &tmp_dir);
        }
        let zip_res = export_diagnostics_zip(
            None,
            &BugReportRequest {
                description: "Docking button froze on Tab 1.".to_string(),
                contact_email: None,
                include_diagnostics: true,
                include_installed_engines: false,
                renderer: preview_req.renderer,
                gpu_vendor: preview_req.gpu_vendor,
                active_tab: preview_req.active_tab,
                operation: preview_req.operation,
                engine: preview_req.engine,
                error_code: preview_req.error_code,
                idempotency_key: None,
            },
        )
        .expect("export diagnostics zip");

        let zip_raw = fs::read(&zip_res.saved_path).expect("read exported zip");
        let zip_text = String::from_utf8_lossy(&zip_raw);
        assert!(zip_text.contains("diagnostics.json"));
        assert!(zip_text.contains("UNCLASSIFIED"));
        for canary in [canary_smiles, canary_receptor, canary_path, canary_key] {
            assert!(
                !zip_text.contains(canary),
                "Canary leaked into offline diagnostics ZIP: {canary}"
            );
        }

        let _ = fs::remove_dir_all(&tmp_dir);
        unsafe {
            match prev_diag_dir {
                Some(v) => std::env::set_var("KITE_DIAGNOSTICS_DIR", v),
                None => std::env::remove_var("KITE_DIAGNOSTICS_DIR"),
            }
        }
    }

    #[test]
    fn allowlists_valid_error_codes_and_endpoints() {
        assert_eq!(
            sanitize_error_code(Some("external_binary_failed")).as_deref(),
            Some("EXTERNAL_BINARY_FAILED")
        );
        assert_eq!(
            sanitize_error_code(Some("VINA_PDBQT_PARSE")).as_deref(),
            Some("VINA_PDBQT_PARSE")
        );
        assert_eq!(
            sanitize_error_code(Some("UNEXPECTED_EXIT")).as_deref(),
            Some("UNEXPECTED_EXIT")
        );
        assert_eq!(
            sanitize_error_code(Some("raw error with /Users/alice/secret.pdb")).as_deref(),
            Some("UNCLASSIFIED")
        );

        assert!(validate_feedback_endpoint("https://kite-feedback.duzgunlab.com", false).is_ok());
        assert!(validate_feedback_endpoint("https://kite-feedback.duzgunlab.org", false).is_ok());
        assert!(validate_feedback_endpoint("https://feedback.duzgunlab.com.tr", false).is_ok());
        assert!(validate_feedback_endpoint("https://kite.giresun.edu.tr", false).is_ok());
        assert!(validate_feedback_endpoint("https://evil.example.com", false).is_err());
        assert!(validate_feedback_endpoint("http://kite-feedback.duzgunlab.com", false).is_err());
        assert!(validate_feedback_endpoint("http://127.0.0.1:8787", false).is_err());
        assert!(validate_feedback_endpoint("http://127.0.0.1:8787", true).is_ok());
    }

    #[test]
    fn crash_marker_detects_unclean_exit_and_clears_on_clean_shutdown() {
        let _guard = FEEDBACK_ENV_LOCK.lock().unwrap();
        let tmp_state = std::env::temp_dir().join(format!(
            "kite_state_crash_test_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp_state);
        let prev_state = std::env::var_os("KITE_STATE_DIR");
        unsafe {
            std::env::set_var("KITE_STATE_DIR", &tmp_state);
        }

        // First launch: no previous marker
        let (crashed1, ver1) = init_session_crash_marker();
        assert!(!crashed1);
        assert_eq!(ver1, None);

        // Simulate crash: do NOT call clear_session_crash_marker(), relaunch directly
        let (crashed2, ver2) = init_session_crash_marker();
        assert!(crashed2);
        assert_eq!(ver2.as_deref(), Some(env!("CARGO_PKG_VERSION")));

        // Clean shutdown clears marker
        clear_session_crash_marker();
        let (crashed3, ver3) = init_session_crash_marker();
        assert!(!crashed3);
        assert_eq!(ver3, None);
        clear_session_crash_marker();

        let _ = fs::remove_dir_all(&tmp_state);
        unsafe {
            match prev_state {
                Some(v) => std::env::set_var("KITE_STATE_DIR", v),
                None => std::env::remove_var("KITE_STATE_DIR"),
            }
        }
    }

    #[test]
    fn loopback_submit_survey_and_bug_and_offline_block() {
        let _guard = FEEDBACK_ENV_LOCK.lock().unwrap();
        let prev_ep = std::env::var_os("KITE_FEEDBACK_ENDPOINT");
        let prev_off = std::env::var_os("KITE_OFFLINE");

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let port = listener.local_addr().unwrap().port();
        let captured = Arc::new(Mutex::new(Vec::<(String, String)>::new()));
        let captured_srv = Arc::clone(&captured);

        let srv = thread::spawn(move || {
            for idx in 0..2 {
                let (mut stream, _) = listener.accept().expect("accept");
                let mut buf = [0u8; 8192];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req = String::from_utf8_lossy(&buf[..n]).to_string();
                let first_line = req.lines().next().unwrap_or("").to_string();
                let body = req
                    .split("\r\n\r\n")
                    .nth(1)
                    .unwrap_or("")
                    .trim()
                    .to_string();
                captured_srv.lock().unwrap().push((first_line, body));

                let receipt = if idx == 0 {
                    "KITE-SURV0001"
                } else {
                    "KITE-BUG00001"
                };
                let resp_body = format!(r#"{{"ok":true,"receipt_id":"{receipt}"}}"#);
                let resp = format!(
                    "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{}",
                    resp_body.len(),
                    resp_body
                );
                let _ = stream.write_all(resp.as_bytes());
            }
        });

        unsafe {
            std::env::remove_var("KITE_OFFLINE");
            std::env::set_var("KITE_FEEDBACK_ENDPOINT", format!("http://127.0.0.1:{port}"));
        }

        let surv = submit_usage_survey(&UsageSurveyRequest {
            usage_category: "academic".to_string(),
            institution: Some("Giresun University".to_string()),
            country: Some("TR".to_string()),
            primary_workflows: vec!["docking".to_string(), "invalid_wf".to_string()],
            idempotency_key: Some("idem_survey_123456".to_string()),
        })
        .expect("submit survey");
        assert!(surv.submitted);
        assert_eq!(surv.receipt_id, "KITE-SURV0001");

        let bug = submit_bug_report(
            None,
            &BugReportRequest {
                description: "Studio render flickered on resize.".to_string(),
                contact_email: None,
                include_diagnostics: true,
                include_installed_engines: false,
                renderer: Some("webgpu".to_string()),
                gpu_vendor: Some("Apple M5 Max".to_string()),
                active_tab: Some("studio".to_string()),
                operation: Some("render".to_string()),
                engine: Some("vina".to_string()),
                error_code: Some("RENDER_DEVICE_LOST".to_string()),
                idempotency_key: Some("idem_bug_123456".to_string()),
            },
        )
        .expect("submit bug");
        assert!(bug.submitted);
        assert_eq!(bug.receipt_id, "KITE-BUG00001");
        assert!(bug.diagnostics_included);

        srv.join().expect("join loopback server");
        let calls = captured.lock().unwrap();
        assert_eq!(calls.len(), 2);
        assert!(calls[0].0.starts_with("POST /v1/survey "));
        assert!(calls[0].1.contains("\"Giresun University\""));
        assert!(!calls[0].1.contains("invalid_wf"));
        assert!(calls[1].0.starts_with("POST /v1/bug "));
        assert!(calls[1].1.contains("\"Apple\""));
        assert!(!calls[1].1.contains("M5 Max"));

        // Verify KITE_OFFLINE=1 blocks outbound submission before any network call
        unsafe {
            std::env::set_var("KITE_OFFLINE", "1");
        }
        let blocked = submit_usage_survey(&UsageSurveyRequest {
            usage_category: "commercial".to_string(),
            institution: None,
            country: None,
            primary_workflows: vec![],
            idempotency_key: None,
        });
        assert!(blocked.is_err());

        unsafe {
            match prev_ep {
                Some(v) => std::env::set_var("KITE_FEEDBACK_ENDPOINT", v),
                None => std::env::remove_var("KITE_FEEDBACK_ENDPOINT"),
            }
            match prev_off {
                Some(v) => std::env::set_var("KITE_OFFLINE", v),
                None => std::env::remove_var("KITE_OFFLINE"),
            }
        }
    }
}
