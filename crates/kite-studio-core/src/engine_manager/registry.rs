// SPDX-License-Identifier: Apache-2.0
//! Pinned engine registry loader, allowlisted HTTPS downloader with live progress & cancellation,
//! streaming SHA-256 + size verification, Zip-Slip hardened extraction, and atomic placement.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::io::ErrorKind;
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use kite_proto::{ApexPipeline, EngineId, EngineInstallProgressEvent};
use serde::{Deserialize, Serialize};

use crate::project::archive::write_file_atomically;
use crate::sha256::sha256_reader;
use crate::zip_archive::{
    read_zip_stored, validate_zip_entry_name, MAX_PROJECT_ARCHIVE_BYTES,
    MAX_PROJECT_ARCHIVE_ENTRIES,
};
use crate::{current_epoch_ms, CoreError};

const EMBEDDED_REGISTRY_JSON: &str = include_str!("../../resources/engine-registry.v1.json");
const REGISTRY_CACHE_FILENAME: &str = "registry-cache.v1.json";
const MAX_REMOTE_MANIFEST_BYTES: u64 = 2 * 1024 * 1024;
/// Hard upper bound for a single downloaded docking engine payload (2.5 GiB, supports static GNINA CUDA builds).
pub const MAX_ENGINE_DOWNLOAD_BYTES: u64 = 2_560 * 1024 * 1024;
const DOWNLOAD_TIMEOUT_SECS: u64 = 1800;

/// Supported packaging format for a downloadable engine asset.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ArchiveFormat {
    #[default]
    RawBinary,
    Zip,
    TarGz,
}

/// Platform-specific downloadable artifact pinned by exact SHA-256 and byte length.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct PlatformArtifactSpec {
    pub url: String,
    pub sha256: String,
    pub size_bytes: u64,
    #[serde(default)]
    pub archive_format: ArchiveFormat,
    /// Relative path of the executable inside the archive (or target filename for `raw_binary`).
    pub binary_rel_path: String,
}

/// Static engine manifest metadata loaded from `engine-registry.v1.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ManifestEngineEntry {
    pub id: EngineId,
    pub name: String,
    pub short_label: String,
    #[serde(default)]
    pub pipeline: Option<ApexPipeline>,
    pub category: String,
    pub version: String,
    pub license: String,
    #[serde(default)]
    pub is_permissive_license: bool,
    pub description: String,
    pub homepage_url: String,
    #[serde(default)]
    pub citation: Option<String>,
    #[serde(default)]
    pub binary_stems: Vec<String>,
    #[serde(default)]
    pub windows_wsl2_artifact_key: Option<String>,
    #[serde(default)]
    pub unsupported_os: Vec<String>,
    #[serde(default)]
    pub supports_gpu: bool,
    #[serde(default)]
    pub supports_cnn: bool,
    #[serde(default)]
    pub supports_batch: bool,
    #[serde(default)]
    pub alternative_engines: Vec<EngineId>,
    #[serde(default)]
    pub platform_notes: BTreeMap<String, String>,
    #[serde(default)]
    pub artifacts: BTreeMap<String, PlatformArtifactSpec>,
}

/// Root pinned registry manifest (`engine-registry.v1.json`).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EngineRegistryManifest {
    pub schema_version: u32,
    #[serde(default)]
    pub registry_url: Option<String>,
    #[serde(default)]
    pub allowed_https_prefixes: Vec<String>,
    #[serde(default)]
    pub engines: Vec<ManifestEngineEntry>,
}

/// Persisted record of a user-installed managed engine inside `installed.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstalledEngineRecord {
    pub engine_id: EngineId,
    pub version: String,
    pub binary_path: String,
    pub sha256: String,
    pub size_bytes: u64,
    pub installed_at_ms: u64,
    #[serde(default)]
    pub via_wsl2: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wsl_distro: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source_url: Option<String>,
}

/// Persistent state stored at `<engines_root>/installed.json`.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstalledEnginesFile {
    pub schema_version: u32,
    #[serde(default)]
    pub installed: BTreeMap<EngineId, InstalledEngineRecord>,
    #[serde(default)]
    pub overrides: BTreeMap<EngineId, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kite_apex_cnn_model_dir: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub kite_apex_mmff94_path: Option<String>,
}

impl Default for InstalledEnginesFile {
    fn default() -> Self {
        Self {
            schema_version: 1,
            installed: BTreeMap::new(),
            overrides: BTreeMap::new(),
            kite_apex_cnn_model_dir: None,
            kite_apex_mmff94_path: None,
        }
    }
}

/// Canonical current-host platform key matching manifest `artifacts` keys.
pub fn current_platform_key() -> &'static str {
    match (std::env::consts::OS, std::env::consts::ARCH) {
        ("macos", "aarch64") => "macos-aarch64",
        ("macos", "x86_64") => "macos-x86_64",
        ("linux", "x86_64") => "linux-x86_64",
        ("linux", "aarch64") => "linux-aarch64",
        ("windows", "x86_64") | ("windows", "aarch64") => "windows-x86_64",
        _ => "unknown",
    }
}

/// Canonical OS bucket (`"macos"`, `"linux"`, `"windows"`).
pub fn current_os_key() -> &'static str {
    std::env::consts::OS
}

/// Returns the compiled-in embedded registry manifest (source of truth for HTTPS allowlist).
pub fn load_embedded_registry_manifest() -> Result<EngineRegistryManifest, CoreError> {
    parse_registry_manifest(EMBEDDED_REGISTRY_JSON)
}

/// Validates every artifact in `candidate` against the authoritative embedded HTTPS allowlist,
/// SHA-256 format, positive byte length, and Zip-Slip-safe `binary_rel_path`.
pub fn validate_manifest_against_allowlist(
    candidate: &EngineRegistryManifest,
    authoritative_prefixes: &[String],
    allow_loopback_http: bool,
) -> Result<(), CoreError> {
    if candidate.schema_version != 1 {
        return Err(CoreError::Parse {
            id: "engine-registry.v1.json".to_string(),
            reason: format!(
                "unsupported remote registry schema_version {} (expected 1)",
                candidate.schema_version
            ),
        });
    }
    for eng in &candidate.engines {
        for (plat, art) in &eng.artifacts {
            validate_download_url(&art.url, authoritative_prefixes, allow_loopback_http)?;
            if !is_valid_sha256_hex(&art.sha256.trim().to_ascii_lowercase()) {
                return Err(CoreError::Parse {
                    id: "engine-registry.v1.json".to_string(),
                    reason: format!(
                        "remote artifact {}/{plat} has invalid SHA-256 digest",
                        eng.id.as_str()
                    ),
                });
            }
            if art.size_bytes == 0 || art.size_bytes > MAX_ENGINE_DOWNLOAD_BYTES {
                return Err(CoreError::Parse {
                    id: "engine-registry.v1.json".to_string(),
                    reason: format!(
                        "remote artifact {}/{plat} has invalid size_bytes {}",
                        eng.id.as_str(),
                        art.size_bytes
                    ),
                });
            }
            validate_safe_relative_path(&art.binary_rel_path)?;
        }
    }
    Ok(())
}

/// Merges a verified remote manifest onto the embedded baseline, always preserving the embedded
/// authoritative `allowed_https_prefixes` and any baseline artifacts not superseded remotely.
pub fn merge_remote_manifest(
    embedded: &EngineRegistryManifest,
    remote: EngineRegistryManifest,
) -> EngineRegistryManifest {
    let mut merged = embedded.clone();
    if let Some(url) = remote.registry_url.filter(|u| !u.trim().is_empty()) {
        merged.registry_url = Some(url);
    }
    for rem_eng in remote.engines {
        if let Some(existing) = merged.engines.iter_mut().find(|e| e.id == rem_eng.id) {
            let has_remote_artifacts = !rem_eng.artifacts.is_empty();
            if (has_remote_artifacts || existing.artifacts.is_empty())
                && !rem_eng.version.trim().is_empty()
            {
                existing.version = rem_eng.version;
            }
            let added_platforms: Vec<String> = rem_eng.artifacts.keys().cloned().collect();
            for (plat, art) in rem_eng.artifacts {
                existing.artifacts.insert(plat, art);
            }
            if has_remote_artifacts || existing.artifacts.is_empty() {
                existing.unsupported_os = rem_eng.unsupported_os;
                for (os_k, note) in rem_eng.platform_notes {
                    existing.platform_notes.insert(os_k, note);
                }
            }
            if !added_platforms.is_empty() {
                existing.unsupported_os.retain(|u| {
                    !added_platforms.iter().any(|p| {
                        p.eq_ignore_ascii_case(u)
                            || p.split('-').next().is_some_and(|os_prefix| os_prefix.eq_ignore_ascii_case(u))
                    })
                });
            }
        } else {
            merged.engines.push(rem_eng);
        }
    }
    merged
}

/// Reads `<engines_root>/registry-cache.v1.json` if present and valid against the embedded allowlist.
pub fn load_cached_registry_manifest(
    engines_root: &Path,
    allow_loopback_http: bool,
) -> Option<EngineRegistryManifest> {
    let cache_path = engines_root.join(REGISTRY_CACHE_FILENAME);
    let text = fs::read_to_string(&cache_path).ok()?;
    let parsed = parse_registry_manifest(&text).ok()?;
    let embedded = load_embedded_registry_manifest().ok()?;
    validate_manifest_against_allowlist(
        &parsed,
        &embedded.allowed_https_prefixes,
        allow_loopback_http,
    )
    .ok()?;
    Some(parsed)
}

/// Atomically persists a validated registry manifest to `<engines_root>/registry-cache.v1.json`.
pub fn save_cached_registry_manifest(
    engines_root: &Path,
    manifest: &EngineRegistryManifest,
) -> Result<String, CoreError> {
    fs::create_dir_all(engines_root).map_err(|source| CoreError::Io {
        path: engines_root.display().to_string(),
        source,
    })?;
    let bytes = serde_json::to_vec_pretty(manifest)?;
    let digest = crate::sha256::sha256_hex(&bytes);
    let cache_path = engines_root.join(REGISTRY_CACHE_FILENAME);
    write_file_atomically(&cache_path, &bytes).map_err(|source| CoreError::Io {
        path: cache_path.display().to_string(),
        source,
    })?;
    Ok(digest)
}

/// Fetches a remote `engine-registry.v1.json` document strictly from the allowlisted registry origin.
pub fn fetch_remote_manifest_json(
    url: &str,
    allowed_prefixes: &[String],
    allow_loopback_http: bool,
) -> Result<String, CoreError> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.bytes().any(|b| b < 0x20 || b == 0x7F) {
        return Err(CoreError::AccessDenied(
            "remote registry URL is empty or contains invalid characters".to_string(),
        ));
    }
    let is_loopback = allow_loopback_http && trimmed.starts_with("http://127.0.0.1:");
    if !is_loopback {
        if !trimmed.starts_with("https://") {
            return Err(CoreError::AccessDenied(format!(
                "remote registry URL must use HTTPS: {trimmed}"
            )));
        }
        let allowed_feed = trimmed.starts_with("https://github.com/zduzgun/KITE-STUDIO/releases/")
            || allowed_prefixes
                .iter()
                .any(|p| !p.trim().is_empty() && trimmed.starts_with(p.trim()));
        if !allowed_feed {
            return Err(CoreError::AccessDenied(format!(
                "blocked non-allowlisted remote engine registry URL: {trimmed}"
            )));
        }
    }

    crate::offline_policy::ensure_online_allowed("engine registry refresh")?;
    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let max_size = MAX_REMOTE_MANIFEST_BYTES.to_string();
    let mut cmd = Command::new(curl_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    if is_loopback {
        cmd.args(["--proto", "=http"]);
    } else {
        cmd.args(["--proto", "=https", "--tlsv1.2"]);
    }
    let output = cmd
        .args([
            "--connect-timeout",
            "10",
            "--max-time",
            "20",
            "--location",
            "--max-redirs",
            "5",
            "--max-filesize",
            &max_size,
            "--silent",
            "--show-error",
            "--fail",
            "--user-agent",
            concat!("KITE-Studio/", env!("CARGO_PKG_VERSION"), " (Registry Refresh)"),
            trimmed,
        ])
        .output()
        .map_err(|source| CoreError::Io {
            path: trimmed.to_string(),
            source,
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(CoreError::ExternalBinaryFailed {
            message: format!("Failed to fetch remote engine registry from {trimmed}"),
            detail: (!stderr.is_empty()).then_some(stderr),
        });
    }
    if output.stdout.len() as u64 > MAX_REMOTE_MANIFEST_BYTES {
        return Err(CoreError::Parse {
            id: trimmed.to_string(),
            reason: "remote engine registry exceeds 2 MiB safety cap".to_string(),
        });
    }
    String::from_utf8(output.stdout).map_err(|e| CoreError::Parse {
        id: trimmed.to_string(),
        reason: format!("remote engine registry is not valid UTF-8: {e}"),
    })
}

/// Loads the embedded pinned registry manifest, or an explicit override JSON file when configured.
pub fn load_registry_manifest(override_path: Option<&Path>) -> Result<EngineRegistryManifest, CoreError> {
    if let Some(p) = override_path {
        let text = fs::read_to_string(p).map_err(|source| CoreError::Io {
            path: p.display().to_string(),
            source,
        })?;
        return parse_registry_manifest(&text);
    }
    if let Ok(env_path) = std::env::var("KITE_ENGINE_REGISTRY_PATH") {
        let trimmed = env_path.trim();
        if !trimmed.is_empty() {
            let p = Path::new(trimmed);
            let text = fs::read_to_string(p).map_err(|source| CoreError::Io {
                path: p.display().to_string(),
                source,
            })?;
            return parse_registry_manifest(&text);
        }
    }
    parse_registry_manifest(EMBEDDED_REGISTRY_JSON)
}

/// Parses and validates an `engine-registry.v1.json` document.
pub fn parse_registry_manifest(json_text: &str) -> Result<EngineRegistryManifest, CoreError> {
    let manifest: EngineRegistryManifest =
        serde_json::from_str(json_text).map_err(|e| CoreError::Parse {
            id: "engine-registry.v1.json".to_string(),
            reason: e.to_string(),
        })?;
    if manifest.schema_version != 1 {
        return Err(CoreError::Parse {
            id: "engine-registry.v1.json".to_string(),
            reason: format!(
                "unsupported engine registry schema_version {} (expected 1)",
                manifest.schema_version
            ),
        });
    }
    Ok(manifest)
}

/// Returns `true` when `hex` is a canonical 64-character lowercase hexadecimal SHA-256 digest.
pub fn is_valid_sha256_hex(hex: &str) -> bool {
    hex.len() == 64 && hex.bytes().all(|b| matches!(b, b'0'..=b'9' | b'a'..=b'f'))
}

/// Validates that a download URL belongs strictly to the manifest HTTPS allowlist (or loopback HTTP in tests).
pub fn validate_download_url(
    url: &str,
    allowed_prefixes: &[String],
    allow_loopback_http: bool,
) -> Result<(), CoreError> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.bytes().any(|b| b < 0x20 || b == 0x7F) {
        return Err(CoreError::AccessDenied(
            "engine download URL is empty or contains forbidden control characters".to_string(),
        ));
    }
    if allow_loopback_http && trimmed.starts_with("http://127.0.0.1:") {
        return Ok(());
    }
    if !trimmed.starts_with("https://") {
        return Err(CoreError::AccessDenied(format!(
            "engine download URL must use HTTPS: {trimmed}"
        )));
    }
    let allowed = allowed_prefixes
        .iter()
        .any(|prefix| !prefix.trim().is_empty() && trimmed.starts_with(prefix.trim()));
    if !allowed {
        return Err(CoreError::AccessDenied(format!(
            "blocked non-allowlisted engine download URL: {trimmed}"
        )));
    }
    Ok(())
}

/// Reads `<engines_root>/installed.json` safely, defaulting to an empty state if absent.
pub fn load_installed_state(engines_root: &Path) -> InstalledEnginesFile {
    let path = engines_root.join("installed.json");
    let Ok(text) = fs::read_to_string(&path) else {
        return InstalledEnginesFile::default();
    };
    serde_json::from_str::<InstalledEnginesFile>(&text).unwrap_or_default()
}

/// Atomically persists `<engines_root>/installed.json`.
pub fn save_installed_state(
    engines_root: &Path,
    state: &InstalledEnginesFile,
) -> Result<(), CoreError> {
    fs::create_dir_all(engines_root).map_err(|source| CoreError::Io {
        path: engines_root.display().to_string(),
        source,
    })?;
    let path = engines_root.join("installed.json");
    let bytes = serde_json::to_vec_pretty(state)?;
    write_file_atomically(&path, &bytes).map_err(|source| CoreError::Io {
        path: path.display().to_string(),
        source,
    })
}

/// Downloads `url` to `dest_path` using system `curl` with live progress, max-size cap, and cooperative cancellation.
#[allow(clippy::too_many_arguments)]
pub fn download_artifact_with_progress<F>(
    engine_id: EngineId,
    url: &str,
    dest_path: &Path,
    expected_bytes: Option<u64>,
    max_bytes: u64,
    allow_loopback_http: bool,
    cancel_flag: &Arc<AtomicBool>,
    mut on_progress: F,
) -> Result<u64, CoreError>
where
    F: FnMut(EngineInstallProgressEvent),
{
    crate::offline_policy::ensure_online_allowed("docking engine download")?;
    if cancel_flag.load(Ordering::SeqCst) {
        return Err(CoreError::EngineInstallCancelled(engine_id.as_str().to_string()));
    }
    if let Some(parent) = dest_path.parent() {
        fs::create_dir_all(parent).map_err(|source| CoreError::Io {
            path: parent.display().to_string(),
            source,
        })?;
    }
    let _ = fs::remove_file(dest_path);

    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let cap_bytes = max_bytes.min(MAX_ENGINE_DOWNLOAD_BYTES);
    let max_size_str = cap_bytes.to_string();
    let timeout_str = DOWNLOAD_TIMEOUT_SECS.to_string();

    let mut cmd = Command::new(curl_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    if allow_loopback_http && url.starts_with("http://127.0.0.1:") {
        cmd.args(["--proto", "=http"]);
    } else {
        cmd.args(["--proto", "=https", "--tlsv1.2"]);
    }
    cmd.args([
        "--connect-timeout",
        "15",
        "--location",
        "--max-redirs",
        "5",
        "--max-filesize",
        &max_size_str,
        "--max-time",
        &timeout_str,
        "--silent",
        "--show-error",
        "--fail",
        "--user-agent",
        concat!("KITE-Studio/", env!("CARGO_PKG_VERSION"), " (Modular Engine Installer)"),
        "--output",
    ])
    .arg(dest_path)
    .arg(url)
    .stdin(Stdio::null())
    .stdout(Stdio::null())
    .stderr(Stdio::piped());

    let mut child = cmd.spawn().map_err(|source| CoreError::EngineInstallFailed {
        engine_id: engine_id.as_str().to_string(),
        reason: format!("failed to launch system curl ({curl_bin}): {source}"),
    })?;

    let started = Instant::now();
    let mut last_bytes = 0u64;
    let mut last_emit = Instant::now() - Duration::from_secs(1);

    on_progress(EngineInstallProgressEvent {
        engine_id,
        stage: "downloading".to_string(),
        percent: 5,
        bytes_downloaded: 0,
        total_bytes: expected_bytes,
        message: "Downloading verified engine binary...".to_string(),
    });

    let status = loop {
        if cancel_flag.load(Ordering::SeqCst) {
            crate::runtime::process::kill_and_reap_child(&mut child);
            let _ = fs::remove_file(dest_path);
            on_progress(EngineInstallProgressEvent {
                engine_id,
                stage: "cancelled".to_string(),
                percent: 0,
                bytes_downloaded: last_bytes,
                total_bytes: expected_bytes,
                message: "Installation cancelled by user".to_string(),
            });
            return Err(CoreError::EngineInstallCancelled(
                engine_id.as_str().to_string(),
            ));
        }

        let current_bytes = fs::metadata(dest_path).map(|m| m.len()).unwrap_or(0);
        if current_bytes > cap_bytes {
            crate::runtime::process::kill_and_reap_child(&mut child);
            let _ = fs::remove_file(dest_path);
            return Err(CoreError::EngineInstallFailed {
                engine_id: engine_id.as_str().to_string(),
                reason: format!(
                    "download exceeded maximum allowed size ({current_bytes} > {cap_bytes} bytes)"
                ),
            });
        }

        if current_bytes != last_bytes || last_emit.elapsed() >= Duration::from_millis(250) {
            last_bytes = current_bytes;
            last_emit = Instant::now();
            let pct = match expected_bytes {
                Some(tot) if tot > 0 => {
                    let frac = ((current_bytes.min(tot) as f64) / (tot as f64)) * 75.0;
                    (5 + frac.round() as u8).clamp(5, 80)
                }
                _ => 25,
            };
            let mb = (current_bytes as f64) / (1024.0 * 1024.0);
            let msg = match expected_bytes {
                Some(tot) if tot > 0 => {
                    let tot_mb = (tot as f64) / (1024.0 * 1024.0);
                    format!("Downloading {mb:.2} / {tot_mb:.2} MB...")
                }
                _ => format!("Downloading {mb:.2} MB..."),
            };
            on_progress(EngineInstallProgressEvent {
                engine_id,
                stage: "downloading".to_string(),
                percent: pct,
                bytes_downloaded: current_bytes,
                total_bytes: expected_bytes,
                message: msg,
            });
        }

        match child.try_wait() {
            Ok(Some(st)) => break st,
            Ok(None) => {
                if started.elapsed() > Duration::from_secs(DOWNLOAD_TIMEOUT_SECS + 10) {
                    crate::runtime::process::kill_and_reap_child(&mut child);
                    let _ = fs::remove_file(dest_path);
                    return Err(CoreError::EngineInstallFailed {
                        engine_id: engine_id.as_str().to_string(),
                        reason: "engine download timed out".to_string(),
                    });
                }
                std::thread::sleep(Duration::from_millis(40));
            }
            Err(e) => {
                crate::runtime::process::kill_and_reap_child(&mut child);
                let _ = fs::remove_file(dest_path);
                return Err(CoreError::EngineInstallFailed {
                    engine_id: engine_id.as_str().to_string(),
                    reason: format!("download monitor error: {e}"),
                });
            }
        }
    };

    let stderr_text = child
        .stderr
        .take()
        .map(|mut s| {
            let mut buf = Vec::new();
            let _ = std::io::Read::read_to_end(&mut s, &mut buf);
            String::from_utf8_lossy(&buf).trim().to_string()
        })
        .unwrap_or_default();

    if !status.success() {
        let _ = fs::remove_file(dest_path);
        return Err(CoreError::EngineInstallFailed {
            engine_id: engine_id.as_str().to_string(),
            reason: if stderr_text.is_empty() {
                format!("HTTP download failed with curl exit code {:?}", status.code())
            } else {
                stderr_text
            },
        });
    }

    let final_len = fs::metadata(dest_path).map(|m| m.len()).unwrap_or(0);
    Ok(final_len)
}

/// Verifies exact file byte length and FIPS 180-4 SHA-256 digest via streaming reads.
pub fn verify_file_sha256_and_size(
    engine_id: EngineId,
    file_path: &Path,
    expected_sha256: &str,
    expected_bytes: u64,
) -> Result<(String, u64), CoreError> {
    let expected_norm = expected_sha256.trim().to_ascii_lowercase();
    if !is_valid_sha256_hex(&expected_norm) {
        return Err(CoreError::EngineInstallFailed {
            engine_id: engine_id.as_str().to_string(),
            reason: "manifest artifact is missing a valid 64-character SHA-256 digest".to_string(),
        });
    }

    let file = File::open(file_path).map_err(|source| CoreError::Io {
        path: file_path.display().to_string(),
        source,
    })?;
    let (actual_sha256, actual_bytes) = sha256_reader(file).map_err(|source| CoreError::Io {
        path: file_path.display().to_string(),
        source,
    })?;

    if expected_bytes > 0 && actual_bytes != expected_bytes {
        return Err(CoreError::EngineChecksumMismatch {
            engine_id: engine_id.as_str().to_string(),
            reason: format!(
                "size mismatch: expected {expected_bytes} bytes, downloaded {actual_bytes} bytes"
            ),
        });
    }
    if actual_sha256 != expected_norm {
        return Err(CoreError::EngineChecksumMismatch {
            engine_id: engine_id.as_str().to_string(),
            reason: format!(
                "SHA-256 mismatch: expected {expected_norm}, got {actual_sha256}"
            ),
        });
    }
    Ok((actual_sha256, actual_bytes))
}

/// Validates a relative archive entry path strictly against Zip-Slip traversal or absolute roots.
pub fn validate_safe_relative_path(raw: &str) -> Result<PathBuf, CoreError> {
    let trimmed = raw.trim();
    if trimmed.is_empty()
        || trimmed.starts_with('/')
        || trimmed.starts_with('\\')
        || trimmed.contains('\\')
        || trimmed.contains(':')
        || trimmed.bytes().any(|b| b < 0x20 || b == 0x7F)
    {
        return Err(CoreError::InvalidProjectArchive(format!(
            "unsafe archive path rejected (Zip-Slip guard): {raw:?}"
        )));
    }
    let clean = trimmed.trim_end_matches('/');
    if clean.is_empty() {
        return Err(CoreError::InvalidProjectArchive(format!(
            "empty archive path rejected: {raw:?}"
        )));
    }
    let mut out = PathBuf::new();
    for seg in clean.split('/') {
        if seg.is_empty() || seg == "." || seg == ".." {
            return Err(CoreError::InvalidProjectArchive(format!(
                "path traversal segment rejected (Zip-Slip guard): {raw:?}"
            )));
        }
        out.push(seg);
    }
    for comp in out.components() {
        if !matches!(comp, Component::Normal(_)) {
            return Err(CoreError::InvalidProjectArchive(format!(
                "non-normal path component rejected: {raw:?}"
            )));
        }
    }
    Ok(out)
}

/// Inspects every Central Directory entry in a `.zip` archive for Zip-Slip paths, symlinks, and
/// returns whether all file entries use `STORE` (method `0`).
pub fn audit_zip_central_directory(bytes: &[u8]) -> Result<bool, CoreError> {
    if bytes.len() < 22 {
        return Err(CoreError::InvalidProjectArchive(
            "ZIP archive is truncated (shorter than EOCD)".to_string(),
        ));
    }
    let search_start = bytes.len().saturating_sub(22 + 65_535);
    let mut eocd_off = None;
    for pos in (search_start..=bytes.len() - 22).rev() {
        if &bytes[pos..pos + 4] == b"PK\x05\x06" {
            let comment_len = u16::from_le_bytes([bytes[pos + 20], bytes[pos + 21]]) as usize;
            if pos + 22 + comment_len == bytes.len() {
                eocd_off = Some(pos);
                break;
            }
        }
    }
    let eocd = eocd_off.ok_or_else(|| {
        CoreError::InvalidProjectArchive("ZIP End of Central Directory not found".to_string())
    })?;
    let entry_count = u16::from_le_bytes([bytes[eocd + 10], bytes[eocd + 11]]) as usize;
    let cd_size = u32::from_le_bytes([
        bytes[eocd + 12],
        bytes[eocd + 13],
        bytes[eocd + 14],
        bytes[eocd + 15],
    ]) as usize;
    let cd_offset = u32::from_le_bytes([
        bytes[eocd + 16],
        bytes[eocd + 17],
        bytes[eocd + 18],
        bytes[eocd + 19],
    ]) as usize;
    let cd_end = cd_offset
        .checked_add(cd_size)
        .filter(|&e| e <= eocd)
        .ok_or_else(|| {
            CoreError::InvalidProjectArchive("ZIP central directory out of bounds".to_string())
        })?;

    let mut pos = cd_offset;
    let mut all_stored = true;
    for _ in 0..entry_count {
        if pos + 46 > cd_end || &bytes[pos..pos + 4] != b"PK\x01\x02" {
            return Err(CoreError::InvalidProjectArchive(
                "corrupted ZIP central directory header".to_string(),
            ));
        }
        let version_made_by = u16::from_le_bytes([bytes[pos + 4], bytes[pos + 5]]);
        let method = u16::from_le_bytes([bytes[pos + 10], bytes[pos + 11]]);
        let name_len = u16::from_le_bytes([bytes[pos + 28], bytes[pos + 29]]) as usize;
        let extra_len = u16::from_le_bytes([bytes[pos + 30], bytes[pos + 31]]) as usize;
        let comment_len = u16::from_le_bytes([bytes[pos + 32], bytes[pos + 33]]) as usize;
        let ext_attrs = u32::from_le_bytes([
            bytes[pos + 38],
            bytes[pos + 39],
            bytes[pos + 40],
            bytes[pos + 41],
        ]);
        let name_end = pos + 46 + name_len;
        if name_end > cd_end {
            return Err(CoreError::InvalidProjectArchive(
                "ZIP filename exceeds central directory bounds".to_string(),
            ));
        }
        let name = std::str::from_utf8(&bytes[pos + 46..name_end]).map_err(|_| {
            CoreError::InvalidProjectArchive("non-UTF-8 ZIP entry filename".to_string())
        })?;

        // Reject Unix symlink entries encoded in external attributes (creator host OS == 3).
        let host_os = version_made_by >> 8;
        if host_os == 3 {
            let unix_mode = (ext_attrs >> 16) & 0o170_000;
            if unix_mode == 0o120_000 {
                return Err(CoreError::InvalidProjectArchive(format!(
                    "symlink entry rejected in ZIP archive: {name:?}"
                )));
            }
        }

        if name.ends_with('/') {
            validate_safe_relative_path(name)?;
        } else {
            validate_zip_entry_name(name)?;
            if method != 0 {
                all_stored = false;
            }
        }
        pos = name_end + extra_len + comment_len;
    }

    Ok(all_stored)
}

/// Safely extracts an archive or raw binary into `staging_dir` and returns the resolved executable path.
pub fn extract_artifact_to_staging(
    engine_id: EngineId,
    downloaded_file: &Path,
    format: ArchiveFormat,
    binary_rel_path: &str,
    staging_dir: &Path,
) -> Result<PathBuf, CoreError> {
    let rel_bin = validate_safe_relative_path(binary_rel_path)?;
    fs::create_dir_all(staging_dir).map_err(|source| CoreError::Io {
        path: staging_dir.display().to_string(),
        source,
    })?;

    match format {
        ArchiveFormat::RawBinary => {
            let target = staging_dir.join(&rel_bin);
            if let Some(parent) = target.parent() {
                fs::create_dir_all(parent).map_err(|source| CoreError::Io {
                    path: parent.display().to_string(),
                    source,
                })?;
            }
            fs::copy(downloaded_file, &target).map_err(|source| CoreError::Io {
                path: target.display().to_string(),
                source,
            })?;
        }
        ArchiveFormat::Zip => {
            let zip_bytes = fs::read(downloaded_file).map_err(|source| CoreError::Io {
                path: downloaded_file.display().to_string(),
                source,
            })?;
            let all_stored = audit_zip_central_directory(&zip_bytes)?;
            if all_stored {
                let entries = read_zip_stored(
                    &zip_bytes,
                    MAX_PROJECT_ARCHIVE_ENTRIES,
                    MAX_PROJECT_ARCHIVE_BYTES,
                )?;
                for (name, data) in entries {
                    let safe_rel = validate_safe_relative_path(&name)?;
                    let dest = staging_dir.join(&safe_rel);
                    if let Some(parent) = dest.parent() {
                        fs::create_dir_all(parent).map_err(|source| CoreError::Io {
                            path: parent.display().to_string(),
                            source,
                        })?;
                    }
                    fs::write(&dest, &data).map_err(|source| CoreError::Io {
                        path: dest.display().to_string(),
                        source,
                    })?;
                }
            } else {
                extract_deflate_zip_via_system_tool(engine_id, downloaded_file, staging_dir)?;
            }
        }
        ArchiveFormat::TarGz => {
            extract_targz_safely(engine_id, downloaded_file, staging_dir)?;
        }
    }

    let resolved_bin = staging_dir.join(&rel_bin);
    if !resolved_bin.is_file() {
        return Err(CoreError::EngineInstallFailed {
            engine_id: engine_id.as_str().to_string(),
            reason: format!(
                "expected executable {:?} not found after extraction",
                rel_bin.display()
            ),
        });
    }

    // Verify canonical containment inside staging_dir and reject symlinks.
    let meta = fs::symlink_metadata(&resolved_bin).map_err(|source| CoreError::Io {
        path: resolved_bin.display().to_string(),
        source,
    })?;
    if meta.file_type().is_symlink() {
        return Err(CoreError::InvalidProjectArchive(format!(
            "extracted binary cannot be a symlink: {}",
            resolved_bin.display()
        )));
    }
    let canon_staging = fs::canonicalize(staging_dir).map_err(|source| CoreError::Io {
        path: staging_dir.display().to_string(),
        source,
    })?;
    let canon_bin = fs::canonicalize(&resolved_bin).map_err(|source| CoreError::Io {
        path: resolved_bin.display().to_string(),
        source,
    })?;
    if !canon_bin.starts_with(&canon_staging) {
        return Err(CoreError::InvalidProjectArchive(
            "extracted binary escaped staging directory (Zip-Slip guard)".to_string(),
        ));
    }

    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        fs::set_permissions(&resolved_bin, fs::Permissions::from_mode(0o755)).map_err(
            |source| CoreError::Io {
                path: resolved_bin.display().to_string(),
                source,
            },
        )?;
    }

    Ok(resolved_bin)
}

fn extract_deflate_zip_via_system_tool(
    engine_id: EngineId,
    zip_path: &Path,
    staging_dir: &Path,
) -> Result<(), CoreError> {
    let mut cmd = if cfg!(windows) {
        let mut c = Command::new("tar.exe");
        c.arg("-xf").arg(zip_path).arg("-C").arg(staging_dir);
        c
    } else {
        let mut c = Command::new("unzip");
        c.arg("-o").arg("-qq").arg(zip_path).arg("-d").arg(staging_dir);
        c
    };
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    let output = cmd.output().map_err(|source| CoreError::EngineInstallFailed {
        engine_id: engine_id.as_str().to_string(),
        reason: format!("failed to extract ZIP archive: {source}"),
    })?;
    if !output.status.success() {
        return Err(CoreError::EngineInstallFailed {
            engine_id: engine_id.as_str().to_string(),
            reason: format!(
                "ZIP extraction failed: {}",
                String::from_utf8_lossy(&output.stderr).trim()
            ),
        });
    }
    Ok(())
}

fn extract_targz_safely(
    engine_id: EngineId,
    archive_path: &Path,
    staging_dir: &Path,
) -> Result<(), CoreError> {
    let tar_bin = if cfg!(windows) { "tar.exe" } else { "tar" };
    let mut list_cmd = Command::new(tar_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        list_cmd.creation_flags(0x0800_0000);
    }
    let list_out = list_cmd
        .arg("-tzf")
        .arg(archive_path)
        .output()
        .map_err(|source| CoreError::EngineInstallFailed {
            engine_id: engine_id.as_str().to_string(),
            reason: format!("failed to inspect tar.gz archive: {source}"),
        })?;
    if !list_out.status.success() {
        return Err(CoreError::InvalidProjectArchive(format!(
            "invalid tar.gz archive: {}",
            String::from_utf8_lossy(&list_out.stderr).trim()
        )));
    }
    let listing = String::from_utf8_lossy(&list_out.stdout);
    for line in listing.lines() {
        let entry = line.trim();
        if entry.is_empty() || entry == "." || entry == "./" {
            continue;
        }
        let cleaned = entry.strip_prefix("./").unwrap_or(entry);
        if cleaned.is_empty() {
            continue;
        }
        validate_safe_relative_path(cleaned)?;
    }

    let mut ext_cmd = Command::new(tar_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        ext_cmd.creation_flags(0x0800_0000);
    }
    let ext_out = ext_cmd
        .arg("-xzf")
        .arg(archive_path)
        .arg("-C")
        .arg(staging_dir)
        .output()
        .map_err(|source| CoreError::EngineInstallFailed {
            engine_id: engine_id.as_str().to_string(),
            reason: format!("failed to extract tar.gz archive: {source}"),
        })?;
    if !ext_out.status.success() {
        return Err(CoreError::EngineInstallFailed {
            engine_id: engine_id.as_str().to_string(),
            reason: format!(
                "tar.gz extraction failed: {}",
                String::from_utf8_lossy(&ext_out.stderr).trim()
            ),
        });
    }
    Ok(())
}

/// Atomically swaps `staging_dir` into `target_dir`, rolling back on failure.
pub fn promote_staging_dir_atomically(
    staging_dir: &Path,
    target_dir: &Path,
) -> Result<(), CoreError> {
    if let Some(parent) = target_dir.parent() {
        fs::create_dir_all(parent).map_err(|source| CoreError::Io {
            path: parent.display().to_string(),
            source,
        })?;
    }
    let nonce = current_epoch_ms();
    let backup_dir = target_dir.with_file_name(format!(
        ".{}.backup-{}-{}",
        target_dir
            .file_name()
            .and_then(|s| s.to_str())
            .unwrap_or("engine"),
        std::process::id(),
        nonce
    ));
    let had_existing = target_dir.exists();
    if had_existing {
        fs::rename(target_dir, &backup_dir).map_err(|source| CoreError::Io {
            path: target_dir.display().to_string(),
            source,
        })?;
    }
    if let Err(err) = fs::rename(staging_dir, target_dir) {
        if had_existing {
            let _ = fs::rename(&backup_dir, target_dir);
        }
        return Err(CoreError::Io {
            path: target_dir.display().to_string(),
            source: err,
        });
    }
    if had_existing {
        let _ = fs::remove_dir_all(&backup_dir);
    }
    Ok(())
}

/// Removes a managed engine directory safely (refusing paths outside `engines_root`).
pub fn remove_managed_engine_dir(
    engines_root: &Path,
    engine_id: EngineId,
) -> Result<bool, CoreError> {
    let target = engines_root.join(engine_id.as_str());
    if !target.exists() {
        return Ok(false);
    }
    match fs::remove_dir_all(&target) {
        Ok(()) => Ok(true),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(false),
        Err(source) => Err(CoreError::Io {
            path: target.display().to_string(),
            source,
        }),
    }
}
