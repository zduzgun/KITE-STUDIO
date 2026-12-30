// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust GitHub Releases update checker and SHA-256-verified installer downloader.
//!
//! Security & licensing invariants:
//! - Zero external HTTP crate dependencies (uses OS `curl` with `--proto =https --tlsv1.2`).
//! - Strict HTTPS allowlist restricted to `zduzgun/KITE-STUDIO` GitHub Releases API & assets.
//! - Automatic `SHA256SUMS.txt` parsing and streaming FIPS 180-4 SHA-256 verification before
//!   promoting any downloaded installer out of its `.part` staging path.
//! - Runs strictly on demand or politely in the background after UI mount (zero telemetry).

use std::cmp::Ordering;
use std::collections::BTreeMap;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

use kite_proto::{
    AppUpdateAsset, AppUpdateCheckReport, AppUpdateDownloadRequest, AppUpdateDownloadResult,
};
use serde::Deserialize;

use crate::engine_manager::registry::{current_platform_key, is_valid_sha256_hex};
use crate::sha256::sha256_reader;
use crate::{current_epoch_ms, CoreError};

pub const GITHUB_LATEST_RELEASE_API_URL: &str =
    "https://api.github.com/repos/zduzgun/KITE-STUDIO/releases/latest";
pub const GITHUB_RELEASES_LIST_API_URL: &str =
    "https://api.github.com/repos/zduzgun/KITE-STUDIO/releases?per_page=30";
pub const GITHUB_RELEASES_DOWNLOAD_PREFIX: &str =
    "https://github.com/zduzgun/KITE-STUDIO/releases/download/";
pub const GITHUB_RELEASES_TAG_PREFIX: &str =
    "https://github.com/zduzgun/KITE-STUDIO/releases/tag/";

const MAX_API_JSON_BYTES: u64 = 4 * 1024 * 1024; // 4 MiB (accommodates /releases?per_page=30)
const MAX_SHA256SUMS_BYTES: u64 = 256 * 1024; // 256 KiB
const MAX_INSTALLER_DOWNLOAD_BYTES: u64 = 600 * 1024 * 1024; // 600 MiB safety cap
const MAX_RELEASE_NOTES_CHARS: usize = 2000;

#[derive(Debug, Deserialize)]
struct GithubReleasePayload {
    tag_name: String,
    #[serde(default)]
    name: Option<String>,
    #[serde(default)]
    html_url: Option<String>,
    #[serde(default)]
    published_at: Option<String>,
    #[serde(default)]
    body: Option<String>,
    #[serde(default)]
    draft: bool,
    #[serde(default)]
    prerelease: bool,
    #[serde(default)]
    assets: Vec<GithubReleaseAsset>,
}

#[derive(Debug, Deserialize)]
struct GithubReleaseAsset {
    name: String,
    browser_download_url: String,
    #[serde(default)]
    size: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct ParsedSemver {
    major: u64,
    minor: u64,
    patch: u64,
    pre: Option<String>,
}

fn parse_semver_numeric(part: &str) -> Option<u64> {
    if part.is_empty() || !part.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    if part.len() > 1 && part.starts_with('0') {
        return None;
    }
    part.parse::<u64>().ok()
}

fn is_valid_semver_ident_char(b: u8) -> bool {
    b.is_ascii_alphanumeric() || b == b'-'
}

fn validate_prerelease(pre: &str) -> bool {
    if pre.is_empty() {
        return false;
    }
    for ident in pre.split('.') {
        if ident.is_empty() || !ident.bytes().all(is_valid_semver_ident_char) {
            return false;
        }
        if ident.bytes().all(|b| b.is_ascii_digit()) && ident.len() > 1 && ident.starts_with('0') {
            return false;
        }
    }
    true
}

fn validate_build_metadata(build: &str) -> bool {
    if build.is_empty() {
        return false;
    }
    build
        .split('.')
        .all(|ident| !ident.is_empty() && ident.bytes().all(is_valid_semver_ident_char))
}

fn parse_semver(raw: &str) -> Option<ParsedSemver> {
    let trimmed = raw.trim().trim_start_matches(['v', 'V']);
    if trimmed.is_empty() {
        return None;
    }
    let (no_build, build) = match trimmed.split_once('+') {
        Some((left, right)) => (left, Some(right)),
        None => (trimmed, None),
    };
    if let Some(b) = build {
        if !validate_build_metadata(b) {
            return None;
        }
    }
    let (core, pre) = match no_build.split_once('-') {
        Some((left, right)) => {
            if !validate_prerelease(right) {
                return None;
            }
            (left, Some(right.to_string()))
        }
        None => (no_build, None),
    };

    let mut nums = core.split('.');
    let major = parse_semver_numeric(nums.next()?)?;
    let minor = parse_semver_numeric(nums.next()?)?;
    let patch = parse_semver_numeric(nums.next()?)?;
    if nums.next().is_some() {
        return None;
    }
    Some(ParsedSemver {
        major,
        minor,
        patch,
        pre,
    })
}

/// Compares SemVer 2.0.0 dot-separated prerelease identifiers (numeric < alphanumeric, numeric compared numerically).
fn compare_prerelease_str(a: &str, b: &str) -> Ordering {
    let mut ia = a.split('.');
    let mut ib = b.split('.');
    loop {
        match (ia.next(), ib.next()) {
            (None, None) => return Ordering::Equal,
            (None, Some(_)) => return Ordering::Less,
            (Some(_), None) => return Ordering::Greater,
            (Some(pa), Some(pb)) => {
                let na = pa.parse::<u64>().ok();
                let nb = pb.parse::<u64>().ok();
                let ord = match (na, nb) {
                    (Some(x), Some(y)) => x.cmp(&y),
                    (Some(_), None) => Ordering::Less,
                    (None, Some(_)) => Ordering::Greater,
                    (None, None) => pa.cmp(pb),
                };
                if ord != Ordering::Equal {
                    return ord;
                }
            }
        }
    }
}

/// Returns `true` when `raw` is a structurally valid SemVer prerelease (ignores hyphens in `+build` metadata).
pub fn is_prerelease_version(raw: &str) -> bool {
    parse_semver(raw).is_some_and(|v| v.pre.is_some())
}

/// Compares two SemVer 2.0.0 strings (`"0.3.9"`, `"v0.4.0"`, `"1.0.0-beta.10"`).
/// Stable releases rank higher than pre-releases with the same `major.minor.patch`.
pub fn compare_semver(a: &str, b: &str) -> Option<Ordering> {
    let pa = parse_semver(a)?;
    let pb = parse_semver(b)?;
    match (pa.major, pa.minor, pa.patch).cmp(&(pb.major, pb.minor, pb.patch)) {
        Ordering::Equal => match (&pa.pre, &pb.pre) {
            (None, None) => Some(Ordering::Equal),
            (None, Some(_)) => Some(Ordering::Greater),
            (Some(_), None) => Some(Ordering::Less),
            (Some(sa), Some(sb)) => Some(compare_prerelease_str(sa, sb)),
        },
        other => Some(other),
    }
}

/// Returns `true` when `candidate` is strictly newer than `current` under SemVer rules.
pub fn is_newer_version(current: &str, candidate: &str) -> bool {
    matches!(compare_semver(candidate, current), Some(Ordering::Greater))
}

/// Parses a standard `SHA256SUMS.txt` file (`<64-hex>  <filename>` or `<64-hex> *<filename>`).
pub fn parse_sha256sums_txt(text: &str) -> BTreeMap<String, String> {
    let mut map = BTreeMap::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            continue;
        }
        let mut parts = trimmed.splitn(2, char::is_whitespace);
        let Some(hash_raw) = parts.next() else {
            continue;
        };
        let Some(rest) = parts.next() else {
            continue;
        };
        let hash = hash_raw.trim().to_ascii_lowercase();
        if !is_valid_sha256_hex(&hash) {
            continue;
        }
        let name = rest.trim().trim_start_matches('*').trim();
        if !name.is_empty() {
            map.insert(name.to_string(), hash);
        }
    }
    map
}

/// Validates that an update feed or download URL belongs strictly to `zduzgun/KITE-STUDIO`.
pub fn validate_update_url(url: &str, allow_api: bool, allow_loopback: bool) -> Result<(), CoreError> {
    let trimmed = url.trim();
    if trimmed.is_empty() || trimmed.bytes().any(|b| b < 0x20 || b == 0x7F) {
        return Err(CoreError::AccessDenied(
            "App update URL is empty or contains forbidden control characters".to_string(),
        ));
    }
    if allow_loopback && trimmed.starts_with("http://127.0.0.1:") {
        return Ok(());
    }
    if allow_api
        && (trimmed == GITHUB_LATEST_RELEASE_API_URL || trimmed == GITHUB_RELEASES_LIST_API_URL)
    {
        return Ok(());
    }
    if trimmed.starts_with(GITHUB_RELEASES_DOWNLOAD_PREFIX) {
        return Ok(());
    }
    Err(CoreError::AccessDenied(format!(
        "Blocked non-allowlisted KITE Studio update URL: {trimmed}"
    )))
}

/// Validates a single-segment filename to prevent directory traversal when saving installers.
pub fn validate_asset_filename(name: &str) -> Result<String, CoreError> {
    let trimmed = name.trim();
    if trimmed.is_empty()
        || trimmed.len() > 180
        || trimmed == "."
        || trimmed == ".."
        || trimmed.contains('/')
        || trimmed.contains('\\')
        || trimmed.contains("..")
        || trimmed.bytes().any(|b| b < 0x20 || b == 0x7F)
    {
        return Err(CoreError::InvalidDockingConfig {
            field: "asset_name".to_string(),
            reason: format!("Invalid release asset filename: {name}"),
        });
    }
    Ok(trimmed.to_string())
}

/// Returns the canonical per-user directory where verified KITE Studio installers are saved.
pub fn default_updates_dir() -> PathBuf {
    if let Ok(ovr) = std::env::var("KITE_UPDATES_DIR") {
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
            return downloads.join("KITE-STUDIO-Updates");
        }
        return PathBuf::from(home).join("KITE-STUDIO-Updates");
    }
    crate::safe_temp_dir().join("KITE-STUDIO-Updates")
}

/// Verifies that `target` lies strictly inside [`default_updates_dir()`] before OS launch.
pub fn is_path_inside_updates_dir(target: &Path) -> bool {
    let root = default_updates_dir();
    let Ok(canon_root) = fs::canonicalize(&root) else {
        return false;
    };
    let Ok(canon_target) = fs::canonicalize(target) else {
        return false;
    };
    canon_target.starts_with(&canon_root)
}

fn curl_fetch_text(
    url: &str,
    max_bytes: u64,
    accept_github_json: bool,
    allow_loopback: bool,
) -> Result<String, CoreError> {
    validate_update_url(url, accept_github_json, allow_loopback)?;
    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let max_size_str = max_bytes.to_string();
    let mut cmd = Command::new(curl_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    if allow_loopback && url.starts_with("http://127.0.0.1:") {
        cmd.args(["--proto", "=http"]);
    } else {
        cmd.args(["--proto", "=https", "--tlsv1.2"]);
    }
    if accept_github_json {
        cmd.args(["-H", "Accept: application/vnd.github+json"]);
    }
    let output = cmd
        .args([
            "--connect-timeout",
            "8",
            "--max-time",
            "15",
            "--location",
            "--max-redirs",
            "5",
            "--max-filesize",
            &max_size_str,
            "--silent",
            "--show-error",
            "--fail",
            "--user-agent",
            concat!("KITE-Studio/", env!("CARGO_PKG_VERSION"), " (App Updater)"),
            url,
        ])
        .stdin(Stdio::null())
        .output()
        .map_err(|source| CoreError::Io {
            path: url.to_string(),
            source,
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(CoreError::ExternalBinaryFailed {
            message: format!("Failed to check KITE Studio updates from {url}"),
            detail: (!stderr.is_empty()).then_some(stderr),
        });
    }
    if output.stdout.len() as u64 > max_bytes {
        return Err(CoreError::Parse {
            id: url.to_string(),
            reason: "update metadata payload exceeded safety size limit".to_string(),
        });
    }
    String::from_utf8(output.stdout).map_err(|e| CoreError::Parse {
        id: url.to_string(),
        reason: format!("update payload is not valid UTF-8: {e}"),
    })
}

fn classify_platform_asset(name: &str, platform_key: &str) -> Option<(String, u8)> {
    let lower = name.to_ascii_lowercase();
    if platform_key.starts_with("macos-") {
        if lower.ends_with(".dmg") {
            return Some(("macOS Universal Installer (.dmg)".to_string(), 1));
        }
        if lower.ends_with(".app.tar.gz") {
            return Some(("macOS Universal Archive (.app.tar.gz)".to_string(), 2));
        }
        return None;
    }
    if platform_key.starts_with("windows-") {
        if lower.ends_with("-setup.exe") || lower.ends_with("_setup.exe") {
            return Some(("Windows x64 Installer (.exe)".to_string(), 1));
        }
        if lower.ends_with("_portable.zip") || lower.ends_with("-portable.zip") {
            return Some(("Windows x64 Portable ZIP (No Admin)".to_string(), 2));
        }
        if lower.ends_with(".msi") {
            return Some(("Windows x64 MSI Installer (.msi)".to_string(), 3));
        }
        return None;
    }
    if platform_key.starts_with("linux-") {
        if lower.ends_with(".appimage") {
            return Some(("Linux x64 AppImage (Portable)".to_string(), 1));
        }
        if lower.ends_with(".deb") {
            return Some(("Linux x64 Debian / Ubuntu (.deb)".to_string(), 2));
        }
        if lower.ends_with(".rpm") {
            return Some(("Linux x64 Fedora / RHEL (.rpm)".to_string(), 3));
        }
        return None;
    }
    None
}

fn truncate_release_notes(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.chars().count() <= MAX_RELEASE_NOTES_CHARS {
        return trimmed.to_string();
    }
    let prefix: String = trimmed.chars().take(MAX_RELEASE_NOTES_CHARS).collect();
    format!("{prefix}\n...")
}

fn build_update_report_from_payload(
    payload: GithubReleasePayload,
    current_version: &str,
    platform_key: &str,
    sha256_map: &BTreeMap<String, String>,
    allow_prerelease: bool,
) -> Result<AppUpdateCheckReport, CoreError> {
    let latest_tag = payload.tag_name.trim().to_string();
    let latest_version = latest_tag.trim_start_matches(['v', 'V']).to_string();
    if parse_semver(&latest_version).is_none() {
        return Err(CoreError::Parse {
            id: "github-release-latest".to_string(),
            reason: format!("release tag is not valid SemVer: {latest_tag}"),
        });
    }

    let is_pre = payload.prerelease || is_prerelease_version(&latest_version);
    let channel_allows = !is_pre || allow_prerelease;
    let update_available =
        !payload.draft && channel_allows && is_newer_version(current_version, &latest_version);

    let mut ranked: Vec<(u8, AppUpdateAsset)> = Vec::new();
    for asset in &payload.assets {
        let Some((label, priority)) = classify_platform_asset(&asset.name, platform_key) else {
            continue;
        };
        if validate_update_url(&asset.browser_download_url, false, false).is_err() {
            continue;
        }
        ranked.push((
            priority,
            AppUpdateAsset {
                name: asset.name.clone(),
                label,
                download_url: asset.browser_download_url.clone(),
                size_bytes: asset.size,
                sha256: sha256_map.get(&asset.name).cloned(),
                recommended: false,
            },
        ));
    }
    ranked.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.name.cmp(&b.1.name)));

    let mut platform_assets: Vec<AppUpdateAsset> = ranked.into_iter().map(|(_, a)| a).collect();
    if let Some(first) = platform_assets.first_mut() {
        first.recommended = true;
    }
    let recommended_asset = platform_assets.first().cloned();

    let release_url = payload
        .html_url
        .filter(|u| u.starts_with(GITHUB_RELEASES_TAG_PREFIX))
        .unwrap_or_else(|| format!("{GITHUB_RELEASES_TAG_PREFIX}{latest_tag}"));

    Ok(AppUpdateCheckReport {
        current_version: current_version.trim_start_matches(['v', 'V']).to_string(),
        latest_version,
        latest_tag,
        update_available,
        prerelease: is_pre,
        channel: if allow_prerelease {
            "prerelease".to_string()
        } else {
            "stable".to_string()
        },
        release_name: payload
            .name
            .filter(|s| !s.trim().is_empty())
            .unwrap_or_else(|| format!("KITE Studio {}", payload.tag_name)),
        release_url,
        published_at: payload.published_at,
        release_notes: truncate_release_notes(payload.body.as_deref().unwrap_or("")),
        platform_key: platform_key.to_string(),
        recommended_asset,
        platform_assets,
        checked_at_epoch_ms: current_epoch_ms(),
    })
}

/// Parses a GitHub Releases `/latest` JSON payload into an [`AppUpdateCheckReport`].
pub fn build_update_report_from_github_json(
    json_text: &str,
    current_version: &str,
    platform_key: &str,
    sha256_map: &BTreeMap<String, String>,
) -> Result<AppUpdateCheckReport, CoreError> {
    let payload: GithubReleasePayload =
        serde_json::from_str(json_text).map_err(|e| CoreError::Parse {
            id: "github-release-latest".to_string(),
            reason: format!("invalid GitHub release JSON: {e}"),
        })?;
    let allow_pre = is_prerelease_version(current_version);
    build_update_report_from_payload(payload, current_version, platform_key, sha256_map, allow_pre)
}

/// Selects the highest eligible non-draft SemVer release from a GitHub `/releases` JSON array
/// (or falls back to single-object JSON when a custom `/latest` feed is supplied).
fn select_best_release_from_feed(
    json_text: &str,
    allow_prerelease: bool,
) -> Result<GithubReleasePayload, CoreError> {
    if let Ok(list) = serde_json::from_str::<Vec<GithubReleasePayload>>(json_text) {
        let mut best: Option<GithubReleasePayload> = None;
        for rel in list {
            if rel.draft {
                continue;
            }
            if parse_semver(&rel.tag_name).is_none() {
                continue;
            }
            let is_pre = rel.prerelease || is_prerelease_version(&rel.tag_name);
            if is_pre && !allow_prerelease {
                continue;
            }
            let replace = match &best {
                None => true,
                Some(cur) => matches!(
                    compare_semver(&rel.tag_name, &cur.tag_name),
                    Some(Ordering::Greater)
                ),
            };
            if replace {
                best = Some(rel);
            }
        }
        return best.ok_or_else(|| CoreError::Parse {
            id: "github-releases-list".to_string(),
            reason: "no eligible non-draft SemVer release found in GitHub releases feed".to_string(),
        });
    }
    serde_json::from_str::<GithubReleasePayload>(json_text).map_err(|e| CoreError::Parse {
        id: "github-release-latest".to_string(),
        reason: format!("invalid GitHub release JSON: {e}"),
    })
}

/// Builds an [`AppUpdateCheckReport`] from a GitHub `/releases` array (or `/latest` object),
/// honoring prerelease channel eligibility and SemVer 2.0.0 ordering.
pub fn build_update_report_from_github_releases_json(
    json_text: &str,
    current_version: &str,
    platform_key: &str,
    sha256_map: &BTreeMap<String, String>,
    allow_prerelease: bool,
) -> Result<AppUpdateCheckReport, CoreError> {
    let selected = select_best_release_from_feed(json_text, allow_prerelease)?;
    build_update_report_from_payload(
        selected,
        current_version,
        platform_key,
        sha256_map,
        allow_prerelease,
    )
}

/// Queries GitHub Releases (`zduzgun/KITE-STUDIO`) for the newest eligible KITE Studio release
/// and attaches official SHA-256 digests parsed from `SHA256SUMS.txt` when present.
/// Prerelease builds (`alpha`/`beta`/`rc`) automatically check `/releases` for newer prereleases or stable releases.
pub fn check_app_update() -> Result<AppUpdateCheckReport, CoreError> {
    check_app_update_with_channel(is_prerelease_version(env!("CARGO_PKG_VERSION")))
}

/// Queries GitHub Releases with explicit prerelease channel opt-in (`true` queries `/releases`).
pub fn check_app_update_with_channel(
    include_prereleases: bool,
) -> Result<AppUpdateCheckReport, CoreError> {
    crate::offline_policy::ensure_online_allowed("GitHub Releases update check")?;
    let current_ver = env!("CARGO_PKG_VERSION");
    let allow_prerelease = include_prereleases || is_prerelease_version(current_ver);
    let default_feed = if allow_prerelease {
        GITHUB_RELEASES_LIST_API_URL
    } else {
        GITHUB_LATEST_RELEASE_API_URL
    };
    let feed_url = std::env::var("KITE_APP_UPDATE_FEED_URL")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| default_feed.to_string());
    let allow_loopback = feed_url.starts_with("http://127.0.0.1:");

    let json_text = curl_fetch_text(&feed_url, MAX_API_JSON_BYTES, true, allow_loopback)?;
    let selected = select_best_release_from_feed(&json_text, allow_prerelease)?;

    let mut sha_map = BTreeMap::new();
    if let Some(sums_asset) = selected
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("SHA256SUMS.txt"))
    {
        if let Ok(sums_text) = curl_fetch_text(
            &sums_asset.browser_download_url,
            MAX_SHA256SUMS_BYTES,
            false,
            allow_loopback,
        ) {
            sha_map = parse_sha256sums_txt(&sums_text);
        }
    }

    build_update_report_from_payload(
        selected,
        current_ver,
        current_platform_key(),
        &sha_map,
        allow_prerelease,
    )
}

/// Computes the companion sidecar checksum file path stored alongside a verified downloaded installer.
pub fn installer_sha256_sidecar_path(installer_path: &Path) -> PathBuf {
    let mut os = installer_path.as_os_str().to_os_string();
    os.push(".sha256");
    PathBuf::from(os)
}

/// Re-verifies a downloaded installer on disk against its recorded `.sha256` sidecar (and optional
/// caller-supplied expected digest) immediately before OS launch to close TOCTOU replacement windows.
pub fn verify_downloaded_installer_before_launch(
    installer_path: &Path,
    expected_sha256: Option<&str>,
) -> Result<String, CoreError> {
    if !installer_path.is_file() {
        return Err(CoreError::InvalidDockingConfig {
            field: "path".to_string(),
            reason: format!(
                "Downloaded update installer does not exist: {}",
                installer_path.display()
            ),
        });
    }
    if !is_path_inside_updates_dir(installer_path) {
        return Err(CoreError::AccessDenied(
            "Refused to verify or open file outside KITE Studio updates directory.".to_string(),
        ));
    }

    let sidecar_path = installer_sha256_sidecar_path(installer_path);
    let sidecar_hex = fs::read_to_string(&sidecar_path)
        .map_err(|_| {
            CoreError::AccessDenied(
                "Refused to open unverified installer: missing official SHA-256 verification receipt (.sha256). Re-download from GitHub Releases.".to_string(),
            )
        })?
        .trim()
        .to_ascii_lowercase();
    if !is_valid_sha256_hex(&sidecar_hex) {
        return Err(CoreError::AccessDenied(
            "Refused to open installer: invalid SHA-256 verification receipt (.sha256).".to_string(),
        ));
    }

    if let Some(exp) = expected_sha256.map(str::trim).filter(|s| !s.is_empty()) {
        let exp_hex = exp.to_ascii_lowercase();
        if !is_valid_sha256_hex(&exp_hex) || exp_hex != sidecar_hex {
            return Err(CoreError::AccessDenied(
                "Refused to open installer: expected SHA-256 does not match the recorded verification receipt.".to_string(),
            ));
        }
    }

    let file = File::open(installer_path).map_err(|source| CoreError::Io {
        path: installer_path.display().to_string(),
        source,
    })?;
    let (actual_sha256, bytes_read) = sha256_reader(file).map_err(|source| CoreError::Io {
        path: installer_path.display().to_string(),
        source,
    })?;
    if bytes_read == 0 || actual_sha256 != sidecar_hex {
        return Err(CoreError::AccessDenied(format!(
            "Installer SHA-256 integrity check FAILED before launch (expected {sidecar_hex}, got {actual_sha256})."
        )));
    }
    Ok(actual_sha256)
}

/// Downloads the selected KITE Studio release installer to [`default_updates_dir()`], verifies
/// its FIPS 180-4 SHA-256 checksum when provided, and atomically promotes it into place.
pub fn download_app_update(
    req: &AppUpdateDownloadRequest,
) -> Result<AppUpdateDownloadResult, CoreError> {
    let safe_name = validate_asset_filename(&req.asset_name)?;
    let safe_ver = validate_asset_filename(req.version.trim().trim_start_matches(['v', 'V']))?;
    let allow_loopback = req.download_url.trim().starts_with("http://127.0.0.1:")
        && std::env::var("KITE_APP_UPDATE_FEED_URL")
            .ok()
            .is_some_and(|v| v.trim().starts_with("http://127.0.0.1:"));
    crate::offline_policy::ensure_online_allowed("GitHub Releases installer download")?;
    validate_update_url(req.download_url.trim(), false, allow_loopback)?;

    let expected_hex = req
        .expected_sha256
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty())
        .ok_or_else(|| CoreError::InvalidDockingConfig {
            field: "expected_sha256".to_string(),
            reason: "Official SHA-256 checksum from SHA256SUMS.txt is required before downloading an installer (fail-closed verification). Download manually from the official GitHub Releases page if checksums are unavailable.".to_string(),
        })?;
    if !is_valid_sha256_hex(&expected_hex) {
        return Err(CoreError::InvalidDockingConfig {
            field: "expected_sha256".to_string(),
            reason: "expected_sha256 must be a 64-character lowercase hexadecimal digest".to_string(),
        });
    }

    let folder = default_updates_dir().join(format!("v{safe_ver}"));
    fs::create_dir_all(&folder).map_err(|source| CoreError::Io {
        path: folder.display().to_string(),
        source,
    })?;

    let final_path = folder.join(&safe_name);
    let part_path = folder.join(format!("{safe_name}.part"));
    let _ = fs::remove_file(&part_path);

    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let max_size_str = MAX_INSTALLER_DOWNLOAD_BYTES.to_string();
    let mut cmd = Command::new(curl_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    if allow_loopback {
        cmd.args(["--proto", "=http"]);
    } else {
        cmd.args(["--proto", "=https", "--tlsv1.2"]);
    }
    let output = cmd
        .args([
            "--connect-timeout",
            "15",
            "--max-time",
            "600",
            "--location",
            "--max-redirs",
            "5",
            "--max-filesize",
            &max_size_str,
            "--silent",
            "--show-error",
            "--fail",
            "--user-agent",
            concat!("KITE-Studio/", env!("CARGO_PKG_VERSION"), " (App Updater)"),
            "--output",
        ])
        .arg(&part_path)
        .arg(req.download_url.trim())
        .stdin(Stdio::null())
        .output()
        .map_err(|source| CoreError::Io {
            path: part_path.display().to_string(),
            source,
        })?;

    if !output.status.success() {
        let _ = fs::remove_file(&part_path);
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(CoreError::ExternalBinaryFailed {
            message: format!("Failed to download KITE Studio installer ({safe_name})"),
            detail: (!stderr.is_empty()).then_some(stderr),
        });
    }

    let file = File::open(&part_path).map_err(|source| CoreError::Io {
        path: part_path.display().to_string(),
        source,
    })?;
    let (actual_sha256, bytes_written) = sha256_reader(file).map_err(|source| {
        let _ = fs::remove_file(&part_path);
        CoreError::Io {
            path: part_path.display().to_string(),
            source,
        }
    })?;

    if bytes_written == 0 {
        let _ = fs::remove_file(&part_path);
        return Err(CoreError::ExternalBinaryFailed {
            message: format!("Downloaded installer {safe_name} is empty (0 bytes)"),
            detail: None,
        });
    }

    if let Some(exp_size) = req.expected_size_bytes.filter(|&s| s > 0) {
        if bytes_written != exp_size {
            let _ = fs::remove_file(&part_path);
            return Err(CoreError::ExternalBinaryFailed {
                message: format!(
                    "Downloaded size mismatch for {safe_name}: expected {exp_size} bytes, got {bytes_written}"
                ),
                detail: None,
            });
        }
    }

    if actual_sha256 != expected_hex {
        let _ = fs::remove_file(&part_path);
        return Err(CoreError::ExternalBinaryFailed {
            message: format!(
                "SHA-256 verification FAILED for {safe_name} (expected {expected_hex}, got {actual_sha256})"
            ),
            detail: Some("Partial file was removed for safety.".to_string()),
        });
    }
    let sha256_verified = true;

    if final_path.exists() {
        let _ = fs::remove_file(&final_path);
    }
    fs::rename(&part_path, &final_path).map_err(|source| {
        let _ = fs::remove_file(&part_path);
        CoreError::Io {
            path: final_path.display().to_string(),
            source,
        }
    })?;
    let sidecar_path = installer_sha256_sidecar_path(&final_path);
    fs::write(&sidecar_path, format!("{actual_sha256}\n")).map_err(|source| {
        let _ = fs::remove_file(&final_path);
        CoreError::Io {
            path: sidecar_path.display().to_string(),
            source,
        }
    })?;

    Ok(AppUpdateDownloadResult {
        asset_name: safe_name,
        saved_path: final_path.display().to_string(),
        folder_path: folder.display().to_string(),
        bytes_written,
        sha256_actual: actual_sha256,
        sha256_verified,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_ordering_handles_minor_patch_and_prerelease() {
        assert!(is_newer_version("0.3.9", "0.3.10"));
        assert!(is_newer_version("0.3.9", "v0.4.0"));
        assert!(is_newer_version("0.4.0-rc.1", "0.4.0"));
        assert!(is_newer_version("0.9.9", "1.0.0"));
        assert!(!is_newer_version("0.3.9", "0.3.9"));
        assert!(!is_newer_version("0.3.9", "0.3.8"));
        assert!(!is_newer_version("0.4.0", "0.4.0-rc.1"));
        assert!(!is_newer_version("0.3.9", "invalid-tag"));
    }

    #[test]
    fn parses_standard_sha256sums_txt() {
        let sample = "\
# comment
0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef  KITE.Studio_0.4.0_universal.dmg
ABCDEF0123456789abcdef0123456789abcdef0123456789abcdef0123456789 *KITE.Studio_0.4.0_x64-setup.exe
badhash  ignored.bin
";
        let map = parse_sha256sums_txt(sample);
        assert_eq!(map.len(), 2);
        assert_eq!(
            map.get("KITE.Studio_0.4.0_universal.dmg").map(String::as_str),
            Some("0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef")
        );
        assert_eq!(
            map.get("KITE.Studio_0.4.0_x64-setup.exe").map(String::as_str),
            Some("abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789")
        );
    }

    #[test]
    fn enforces_update_url_allowlist_and_filename_safety() {
        assert!(validate_update_url(GITHUB_LATEST_RELEASE_API_URL, true, false).is_ok());
        assert!(validate_update_url(
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.4.0/KITE.Studio_0.4.0_universal.dmg",
            false,
            false
        )
        .is_ok());
        assert!(validate_update_url("https://evil.example.com/file.dmg", false, false).is_err());
        assert!(validate_update_url(
            "http://github.com/zduzgun/KITE-STUDIO/releases/download/v0.4.0/file.dmg",
            false,
            false
        )
        .is_err());
        assert!(validate_asset_filename("../evil.dmg").is_err());
        assert!(validate_asset_filename("dir/file.dmg").is_err());
        assert!(validate_asset_filename("KITE.Studio_0.4.0_universal.dmg").is_ok());
    }

    #[test]
    fn builds_platform_filtered_update_report_from_github_json() {
        let json = r#"{
          "tag_name": "v0.4.0",
          "name": "KITE Studio v0.4.0",
          "html_url": "https://github.com/zduzgun/KITE-STUDIO/releases/tag/v0.4.0",
          "published_at": "2026-12-30T12:00:00Z",
          "body": "Renamed AI Assistant and added built-in updater.",
          "draft": false,
          "prerelease": false,
          "assets": [
            {
              "name": "KITE.Studio_0.4.0_universal.dmg",
              "browser_download_url": "https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.4.0/KITE.Studio_0.4.0_universal.dmg",
              "size": 42000000
            },
            {
              "name": "KITE.Studio_0.4.0_x64-setup.exe",
              "browser_download_url": "https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.4.0/KITE.Studio_0.4.0_x64-setup.exe",
              "size": 38000000
            },
            {
              "name": "KITE-Studio_v0.4.0_x64_portable.zip",
              "browser_download_url": "https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.4.0/KITE-Studio_v0.4.0_x64_portable.zip",
              "size": 45000000
            },
            {
              "name": "KITE.Studio_0.4.0_amd64.AppImage",
              "browser_download_url": "https://github.com/zduzgun/KITE-STUDIO/releases/download/v0.4.0/KITE.Studio_0.4.0_amd64.AppImage",
              "size": 50000000
            }
          ]
        }"#;
        let mut sums = BTreeMap::new();
        sums.insert(
            "KITE.Studio_0.4.0_universal.dmg".to_string(),
            "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa".to_string(),
        );
        let mac = build_update_report_from_github_json(json, "0.3.9", "macos-aarch64", &sums)
            .expect("mac report");
        assert!(mac.update_available);
        assert_eq!(mac.latest_version, "0.4.0");
        assert_eq!(mac.platform_assets.len(), 1);
        assert_eq!(
            mac.recommended_asset.as_ref().map(|a| a.name.as_str()),
            Some("KITE.Studio_0.4.0_universal.dmg")
        );
        assert_eq!(
            mac.recommended_asset
                .as_ref()
                .and_then(|a| a.sha256.as_deref()),
            Some("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
        );

        let win = build_update_report_from_github_json(json, "0.3.9", "windows-x86_64", &sums)
            .expect("win report");
        assert_eq!(win.platform_assets.len(), 2);
        assert_eq!(
            win.recommended_asset.as_ref().map(|a| a.name.as_str()),
            Some("KITE.Studio_0.4.0_x64-setup.exe")
        );

        let same = build_update_report_from_github_json(json, "0.4.0", "linux-x86_64", &sums)
            .expect("same version");
        assert!(!same.update_available);
    }

    #[test]
    fn semver_numeric_prerelease_and_channel_ordering() {
        assert!(is_newer_version("1.0.0-alpha.4", "1.0.0-beta.1"));
        assert!(is_newer_version("1.0.0-beta.1", "1.0.0-beta.2"));
        assert!(is_newer_version("1.0.0-beta.2", "1.0.0-beta.10"));
        assert!(is_newer_version("1.0.0-beta.9", "1.0.0-beta.10"));
        assert!(!is_newer_version("1.0.0-beta.10", "1.0.0-beta.9"));
        assert!(is_newer_version("1.0.0-beta.10", "1.0.0-rc.1"));
        assert!(is_newer_version("1.0.0-rc.1", "1.0.0"));
        assert!(is_prerelease_version("1.0.0-beta.1"));
        assert!(!is_prerelease_version("1.0.0+build-123"));
        assert!(!is_prerelease_version("1.0.0"));

        let list_json = r#"[
          {
            "tag_name": "v1.0.0-beta.9",
            "name": "KITE Studio v1.0.0-beta.9",
            "draft": false,
            "prerelease": true,
            "assets": []
          },
          {
            "tag_name": "v1.0.0-beta.10",
            "name": "KITE Studio v1.0.0-beta.10",
            "draft": false,
            "prerelease": true,
            "assets": []
          },
          {
            "tag_name": "v0.5.0",
            "name": "KITE Studio v0.5.0",
            "draft": false,
            "prerelease": false,
            "assets": []
          }
        ]"#;
        let sums = BTreeMap::new();
        let beta_rep = build_update_report_from_github_releases_json(
            list_json,
            "1.0.0-beta.1",
            "macos-aarch64",
            &sums,
            true,
        )
        .expect("beta list report");
        assert!(beta_rep.update_available);
        assert!(beta_rep.prerelease);
        assert_eq!(beta_rep.latest_version, "1.0.0-beta.10");

        let stable_rep = build_update_report_from_github_releases_json(
            list_json,
            "0.5.0",
            "macos-aarch64",
            &sums,
            false,
        )
        .expect("stable list report");
        assert!(!stable_rep.update_available);
        assert_eq!(stable_rep.latest_version, "0.5.0");
    }

    #[test]
    fn download_and_launch_fail_closed_without_valid_sha256() {
        let req = AppUpdateDownloadRequest {
            version: "1.0.0-beta.1".to_string(),
            asset_name: "KITE.Studio_1.0.0-beta.1_universal.dmg".to_string(),
            download_url: "https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0-beta.1/KITE.Studio_1.0.0-beta.1_universal.dmg".to_string(),
            expected_sha256: None,
            expected_size_bytes: Some(1024),
        };
        let err = download_app_update(&req).expect_err("missing sha256 must fail closed");
        assert!(err.to_string().contains("SHA-256"));

        let tmp = crate::safe_temp_dir().join(format!(
            "kite_updater_verify_test_{}",
            current_epoch_ms()
        ));
        let _ = fs::create_dir_all(&tmp);
        std::env::set_var("KITE_UPDATES_DIR", &tmp);
        let inst = tmp.join("KITE.Studio_1.0.0-beta.1_universal.dmg");
        fs::write(&inst, b"valid-installer-payload").expect("write installer");
        // Missing sidecar must fail closed
        assert!(verify_downloaded_installer_before_launch(&inst, None).is_err());
        let good_sha = crate::sha256::sha256_hex(b"valid-installer-payload");
        fs::write(installer_sha256_sidecar_path(&inst), format!("{good_sha}\n"))
            .expect("write sidecar");
        assert_eq!(
            verify_downloaded_installer_before_launch(&inst, Some(&good_sha)).expect("valid launch"),
            good_sha
        );
        // TOCTOU tampering after download must fail closed
        fs::write(&inst, b"tampered-installer-payload").expect("tamper installer");
        assert!(verify_downloaded_installer_before_launch(&inst, Some(&good_sha)).is_err());
        std::env::remove_var("KITE_UPDATES_DIR");
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn strict_semver_validation_and_stable_channel_tag_rejection() {
        for bad in [
            "01.0.0",
            "1.02.0",
            "1.0.0-",
            "1.0.0-01",
            "1.0.0-bad!pre",
            "1.0.0-beta..1",
            "1.0.0+",
            "1.0.0+bad..meta",
        ] {
            assert!(
                parse_semver(bad).is_none(),
                "invalid SemVer '{bad}' must be rejected"
            );
        }
        assert!(parse_semver("1.0.0-beta.0").is_some());
        assert!(parse_semver("1.0.0-0a.1+build.42").is_some());

        // Stable channel must ignore a prerelease SemVer tag even if GitHub's prerelease boolean is false.
        let misflagged_list = r#"[
          {
            "tag_name": "v1.0.0-beta.1",
            "name": "Misflagged Beta",
            "draft": false,
            "prerelease": false,
            "assets": []
          },
          {
            "tag_name": "v0.5.0",
            "name": "Stable v0.5.0",
            "draft": false,
            "prerelease": false,
            "assets": []
          }
        ]"#;
        let sums = BTreeMap::new();
        let stable = build_update_report_from_github_releases_json(
            misflagged_list,
            "0.5.0",
            "macos-aarch64",
            &sums,
            false,
        )
        .expect("stable channel report");
        assert_eq!(stable.latest_version, "0.5.0");
        assert!(!stable.update_available);

        let single_misflagged = r#"{
          "tag_name": "v1.0.0-beta.1",
          "name": "Misflagged Beta",
          "draft": false,
          "prerelease": false,
          "assets": []
        }"#;
        let single_stable = build_update_report_from_github_releases_json(
            single_misflagged,
            "0.5.0",
            "macos-aarch64",
            &sums,
            false,
        )
        .expect("single fallback report");
        assert!(single_stable.prerelease);
        assert!(
            !single_stable.update_available,
            "stable channel must not offer prerelease SemVer tag as an update even when payload.prerelease is false"
        );
    }
}
