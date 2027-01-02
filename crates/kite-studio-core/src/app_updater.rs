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
use std::sync::{Mutex, OnceLock};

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
pub const GITHUB_RELEASE_BY_TAG_API_PREFIX: &str =
    "https://api.github.com/repos/zduzgun/KITE-STUDIO/releases/tags/";
pub const GITHUB_RELEASES_DOWNLOAD_PREFIX: &str =
    "https://github.com/zduzgun/KITE-STUDIO/releases/download/";
pub const GITHUB_RELEASES_TAG_PREFIX: &str =
    "https://github.com/zduzgun/KITE-STUDIO/releases/tag/";

#[derive(Debug, Clone, PartialEq, Eq)]
struct AuthoritativeReleaseAsset {
    download_url: String,
    sha256: String,
    size_bytes: u64,
}

static AUTHORITATIVE_UPDATE_ASSETS: OnceLock<
    Mutex<BTreeMap<(String, String), AuthoritativeReleaseAsset>>,
> = OnceLock::new();

fn authoritative_assets_cache(
) -> &'static Mutex<BTreeMap<(String, String), AuthoritativeReleaseAsset>> {
    AUTHORITATIVE_UPDATE_ASSETS.get_or_init(|| Mutex::new(BTreeMap::new()))
}

fn cache_authoritative_release_assets(
    version: &str,
    assets: &[AppUpdateAsset],
    allow_loopback: bool,
) {
    let clean_ver = version.trim().trim_start_matches(['v', 'V']).to_string();
    if parse_semver(&clean_ver).is_none() {
        return;
    }
    let Ok(mut guard) = authoritative_assets_cache().lock() else {
        return;
    };
    for asset in assets {
        let Some(sha) = asset
            .sha256
            .as_deref()
            .map(|s| s.trim().to_ascii_lowercase())
            .filter(|s| is_valid_sha256_hex(s))
        else {
            continue;
        };
        if validate_asset_filename(&asset.name).is_err()
            || validate_update_url(&asset.download_url, false, allow_loopback).is_err()
        {
            continue;
        }
        guard.insert(
            (clean_ver.clone(), asset.name.clone()),
            AuthoritativeReleaseAsset {
                download_url: asset.download_url.clone(),
                sha256: sha,
                size_bytes: asset.size_bytes,
            },
        );
    }
}

fn lookup_cached_authoritative_asset(
    version: &str,
    asset_name: &str,
) -> Option<AuthoritativeReleaseAsset> {
    let clean_ver = version.trim().trim_start_matches(['v', 'V']).to_string();
    let guard = authoritative_assets_cache().lock().ok()?;
    guard.get(&(clean_ver, asset_name.to_string())).cloned()
}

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
    if trimmed.is_empty()
        || trimmed
            .bytes()
            .any(|b| b < 0x20 || b == 0x7F || b.is_ascii_whitespace())
    {
        return Err(CoreError::AccessDenied(
            "App update URL is empty or contains forbidden control/whitespace characters"
                .to_string(),
        ));
    }
    // Check exact-match GitHub API allowlist first so `?per_page=30` stays permitted for API feeds.
    if allow_api {
        if trimmed == GITHUB_LATEST_RELEASE_API_URL || trimmed == GITHUB_RELEASES_LIST_API_URL {
            return Ok(());
        }
        if let Some(tag) = trimmed.strip_prefix(GITHUB_RELEASE_BY_TAG_API_PREFIX) {
            if !tag.is_empty()
                && !tag.contains(['/', '\\', '?', '#', '%', '@'])
                && validate_asset_filename(tag).is_ok()
                && parse_semver(tag).is_some()
            {
                return Ok(());
            }
            return Err(CoreError::AccessDenied(format!(
                "Blocked malformed KITE Studio release tag API URL: {trimmed}"
            )));
        }
    }
    if allow_loopback {
        if let Some(after_host) = trimmed.strip_prefix("http://127.0.0.1:") {
            let (port_str, path_part) = match after_host.find('/') {
                Some(idx) => (&after_host[..idx], &after_host[idx..]),
                None => (after_host, ""),
            };
            let valid_port = !port_str.is_empty()
                && port_str.len() <= 5
                && port_str.bytes().all(|b| b.is_ascii_digit());
            let forbidden_in_path = path_part.contains(['@', '\\', '#', '%'])
                || path_part.contains("..")
                || (!allow_api && path_part.contains('?'));
            if valid_port && !forbidden_in_path {
                return Ok(());
            }
            return Err(CoreError::AccessDenied(format!(
                "Blocked malformed loopback update URL: {trimmed}"
            )));
        }
    }
    if let Some(rest) = trimmed.strip_prefix(GITHUB_RELEASES_DOWNLOAD_PREFIX) {
        if rest.contains(['?', '#', '%', '\\', '@']) {
            return Err(CoreError::AccessDenied(format!(
                "Blocked KITE Studio release download URL with forbidden characters: {trimmed}"
            )));
        }
        let mut segments = rest.split('/');
        let tag = segments.next().unwrap_or("");
        let filename = segments.next().unwrap_or("");
        if segments.next().is_none()
            && !tag.is_empty()
            && !filename.is_empty()
            && validate_asset_filename(tag).is_ok()
            && parse_semver(tag).is_some()
            && validate_asset_filename(filename).is_ok()
        {
            return Ok(());
        }
        return Err(CoreError::AccessDenied(format!(
            "Blocked KITE Studio release download URL with invalid tag/filename path: {trimmed}"
        )));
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
        cmd.args(["--proto", "=http", "--proto-redir", "=http"]);
    } else {
        cmd.args(["--proto", "=https", "--proto-redir", "=https", "--tlsv1.2"]);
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
    allow_loopback: bool,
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
        if validate_update_url(&asset.browser_download_url, false, allow_loopback).is_err() {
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
    build_update_report_from_payload(
        payload,
        current_version,
        platform_key,
        sha256_map,
        allow_pre,
        false,
    )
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
        false,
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

    let report = build_update_report_from_payload(
        selected,
        current_ver,
        current_platform_key(),
        &sha_map,
        allow_prerelease,
        allow_loopback,
    )?;
    cache_authoritative_release_assets(&report.latest_version, &report.platform_assets, allow_loopback);
    Ok(report)
}

fn fetch_authoritative_release_asset(
    safe_ver: &str,
    safe_name: &str,
    allow_loopback: bool,
) -> Result<AuthoritativeReleaseAsset, CoreError> {
    let feed_url = if allow_loopback {
        std::env::var("KITE_APP_UPDATE_FEED_URL")
            .ok()
            .map(|s| s.trim().to_string())
            .filter(|s| s.starts_with("http://127.0.0.1:"))
            .ok_or_else(|| {
                CoreError::AccessDenied("Loopback update feed URL is not configured".to_string())
            })?
    } else {
        format!("{GITHUB_RELEASE_BY_TAG_API_PREFIX}v{safe_ver}")
    };

    let json_text = curl_fetch_text(&feed_url, MAX_API_JSON_BYTES, true, allow_loopback)?;
    let release = if let Ok(list) = serde_json::from_str::<Vec<GithubReleasePayload>>(&json_text) {
        list.into_iter()
            .find(|r| {
                !r.draft
                    && r.tag_name
                        .trim()
                        .trim_start_matches(['v', 'V'])
                        .eq_ignore_ascii_case(safe_ver)
            })
            .ok_or_else(|| {
                CoreError::AccessDenied(format!(
                    "Release v{safe_ver} was not found in official GitHub Releases metadata."
                ))
            })?
    } else {
        let single: GithubReleasePayload =
            serde_json::from_str(&json_text).map_err(|e| CoreError::Parse {
                id: "github-release-by-tag".to_string(),
                reason: format!("invalid GitHub release JSON: {e}"),
            })?;
        if single.draft
            || !single
                .tag_name
                .trim()
                .trim_start_matches(['v', 'V'])
                .eq_ignore_ascii_case(safe_ver)
        {
            return Err(CoreError::AccessDenied(format!(
                "Release v{safe_ver} does not match official GitHub Releases metadata."
            )));
        }
        single
    };

    let sums_asset = release
        .assets
        .iter()
        .find(|a| a.name.eq_ignore_ascii_case("SHA256SUMS.txt"))
        .ok_or_else(|| {
            CoreError::AccessDenied(format!(
                "Official SHA256SUMS.txt is missing from release v{safe_ver} (fail-closed)."
            ))
        })?;
    let sums_text = curl_fetch_text(
        &sums_asset.browser_download_url,
        MAX_SHA256SUMS_BYTES,
        false,
        allow_loopback,
    )?;
    let sha_map = parse_sha256sums_txt(&sums_text);

    let asset = release
        .assets
        .iter()
        .find(|a| a.name == safe_name)
        .ok_or_else(|| {
            CoreError::AccessDenied(format!(
                "Requested asset '{safe_name}' is not listed in official release v{safe_ver}."
            ))
        })?;
    validate_update_url(&asset.browser_download_url, false, allow_loopback)?;

    let official_sha = sha_map
        .get(&asset.name)
        .filter(|s| is_valid_sha256_hex(s))
        .cloned()
        .ok_or_else(|| {
            CoreError::AccessDenied(format!(
                "Official SHA-256 digest for '{safe_name}' is missing from release v{safe_ver} SHA256SUMS.txt."
            ))
        })?;

    let authoritative = AuthoritativeReleaseAsset {
        download_url: asset.browser_download_url.clone(),
        sha256: official_sha,
        size_bytes: asset.size,
    };
    if let Ok(mut guard) = authoritative_assets_cache().lock() {
        guard.insert(
            (safe_ver.to_string(), safe_name.to_string()),
            authoritative.clone(),
        );
    }
    Ok(authoritative)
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

/// Downloads the selected KITE Studio release installer to [`default_updates_dir()`], binding the
/// download URL and expected FIPS 180-4 SHA-256 strictly to Rust-verified GitHub Releases metadata
/// (`SHA256SUMS.txt`), and atomically promotes it into place.
pub fn download_app_update(
    req: &AppUpdateDownloadRequest,
) -> Result<AppUpdateDownloadResult, CoreError> {
    let safe_name = validate_asset_filename(&req.asset_name)?;
    let safe_ver = validate_asset_filename(req.version.trim().trim_start_matches(['v', 'V']))?;
    if parse_semver(&safe_ver).is_none() {
        return Err(CoreError::InvalidDockingConfig {
            field: "version".to_string(),
            reason: format!("Invalid release SemVer version: {}", req.version),
        });
    }
    let allow_loopback = std::env::var("KITE_APP_UPDATE_FEED_URL")
        .ok()
        .is_some_and(|v| v.trim().starts_with("http://127.0.0.1:"));
    crate::offline_policy::ensure_online_allowed("GitHub Releases installer download")?;

    let req_url = req.download_url.trim();
    if !req_url.is_empty() {
        validate_update_url(req_url, false, allow_loopback)?;
    }

    let cached_auth = lookup_cached_authoritative_asset(&safe_ver, &safe_name);
    let req_sha = req
        .expected_sha256
        .as_deref()
        .map(|s| s.trim().to_ascii_lowercase())
        .filter(|s| !s.is_empty());
    if let Some(ref s) = req_sha {
        if !is_valid_sha256_hex(s) {
            return Err(CoreError::InvalidDockingConfig {
                field: "expected_sha256".to_string(),
                reason: "expected_sha256 must be a 64-character lowercase hexadecimal digest"
                    .to_string(),
            });
        }
    } else if cached_auth.is_none() {
        return Err(CoreError::InvalidDockingConfig {
            field: "expected_sha256".to_string(),
            reason: "Official SHA-256 checksum from SHA256SUMS.txt is required before downloading an installer (fail-closed verification). Download manually from the official GitHub Releases page if checksums are unavailable.".to_string(),
        });
    }

    let authoritative = match cached_auth {
        Some(a) => a,
        None => fetch_authoritative_release_asset(&safe_ver, &safe_name, allow_loopback)?,
    };
    validate_update_url(&authoritative.download_url, false, allow_loopback)?;

    if !req_url.is_empty() && req_url != authoritative.download_url {
        return Err(CoreError::AccessDenied(
            "Requested download URL does not match official Rust-verified GitHub Release asset."
                .to_string(),
        ));
    }
    if let Some(ref caller_sha) = req_sha {
        if caller_sha != &authoritative.sha256 {
            return Err(CoreError::AccessDenied(
                "Requested SHA-256 digest does not match official Rust-verified SHA256SUMS.txt."
                    .to_string(),
            ));
        }
    }
    let expected_hex = authoritative.sha256.clone();
    let authoritative_url = authoritative.download_url.clone();
    let authoritative_size = (authoritative.size_bytes > 0).then_some(authoritative.size_bytes);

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
        cmd.args(["--proto", "=http", "--proto-redir", "=http"]);
    } else {
        cmd.args(["--proto", "=https", "--proto-redir", "=https", "--tlsv1.2"]);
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
        .arg(&authoritative_url)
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

    if let Some(exp_size) = authoritative_size.or_else(|| req.expected_size_bytes.filter(|&s| s > 0)) {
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
    use std::sync::Mutex as TestMutex;

    static UPDATER_ENV_TEST_LOCK: TestMutex<()> = TestMutex::new(());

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
        assert!(validate_update_url(GITHUB_RELEASES_LIST_API_URL, true, false).is_ok());
        assert!(validate_update_url(GITHUB_RELEASES_LIST_API_URL, false, false).is_err());
        assert!(validate_update_url(
            "https://api.github.com/repos/zduzgun/KITE-STUDIO/releases/tags/v1.0.0-rc.1",
            true,
            false
        )
        .is_ok());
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
        // Path traversal, percent-encoding, backslash, query/fragment, userinfo, and extra segments must all be rejected
        for bad_url in [
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/../../../../evil/repo/releases/download/v1.0.0/file.dmg",
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0/..%2f..%2fevil.dmg",
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0/sub/file.dmg",
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/not-semver/file.dmg",
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0/file.dmg?raw=1",
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0/file.dmg#frag",
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0\\file.dmg",
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0/file.dmg ",
            "https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0/user@evil.dmg",
            "https://api.github.com/repos/zduzgun/KITE-STUDIO/releases/tags/../../other/repo",
            "http://127.0.0.1:@evil.example/file.dmg",
            "http://127.0.0.1:8080/../../evil.dmg",
        ] {
            let trimmed_only_whitespace_ok = bad_url.ends_with(' ');
            if trimmed_only_whitespace_ok {
                // Embedded whitespace must fail; trailing whitespace is trimmed by validate_update_url
                assert!(validate_update_url(
                    "https://github.com/zduzgun/KITE-STUDIO/releases/download/v1.0.0/file name.dmg",
                    false,
                    false
                )
                .is_err());
            } else {
                assert!(
                    validate_update_url(bad_url, true, true).is_err(),
                    "malicious update URL must be rejected: {bad_url}"
                );
            }
        }
        assert!(validate_asset_filename("../evil.dmg").is_err());
        assert!(validate_asset_filename("dir/file.dmg").is_err());
        assert!(validate_asset_filename("KITE.Studio_0.4.0_universal.dmg").is_ok());
    }

    #[test]
    fn authoritative_binding_rejects_spoofed_ipc_url_and_hash_and_downloads_verified_asset() {
        use std::io::{Read, Write};
        use std::net::TcpListener;

        let _env_guard = UPDATER_ENV_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
        let payload_bytes = b"KITE-STUDIO-VERIFIED-INSTALLER-PAYLOAD-V99".to_vec();
        let good_sha = crate::sha256::sha256_hex(&payload_bytes);
        let asset_name = match current_platform_key() {
            k if k.starts_with("macos-") => "KITE.Studio_99.0.0_universal.dmg",
            k if k.starts_with("windows-") => "KITE.Studio_99.0.0_x64-setup.exe",
            _ => "KITE.Studio_99.0.0_amd64.AppImage",
        }
        .to_string();

        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback updater server");
        let port = listener.local_addr().expect("local addr").port();
        let base = format!("http://127.0.0.1:{port}");
        let feed_url = format!("{base}/releases");
        let sums_url = format!("{base}/releases/download/v99.0.0/SHA256SUMS.txt");
        let dl_url = format!("{base}/releases/download/v99.0.0/{asset_name}");
        let spoof_url = format!("{base}/releases/download/v99.0.0/spoofed.dmg");

        let feed_json = format!(
            r#"[{{"tag_name":"v99.0.0","name":"KITE Studio v99.0.0","draft":false,"prerelease":false,"assets":[{{"name":"{asset_name}","browser_download_url":"{dl_url}","size":{size}}},{{"name":"SHA256SUMS.txt","browser_download_url":"{sums_url}","size":{sums_len}}}]}}]"#,
            size = payload_bytes.len(),
            sums_len = good_sha.len() + 2 + asset_name.len() + 1,
        );
        let sums_body = format!("{good_sha}  {asset_name}\n");

        let payload_clone = payload_bytes.clone();
        let asset_path = format!("/releases/download/v99.0.0/{asset_name}");
        let server = std::thread::spawn(move || {
            for _ in 0..3 {
                let Ok((mut stream, _)) = listener.accept() else {
                    break;
                };
                let mut buf = [0u8; 2048];
                let n = stream.read(&mut buf).unwrap_or(0);
                let req_str = String::from_utf8_lossy(&buf[..n]);
                let first_line = req_str.lines().next().unwrap_or("");
                let path = first_line.split_whitespace().nth(1).unwrap_or("");
                let (status, content_type, body): (&str, &str, Vec<u8>) = if path == "/releases" {
                    ("200 OK", "application/json", feed_json.as_bytes().to_vec())
                } else if path == "/releases/download/v99.0.0/SHA256SUMS.txt" {
                    ("200 OK", "text/plain", sums_body.as_bytes().to_vec())
                } else if path == asset_path {
                    ("200 OK", "application/octet-stream", payload_clone.clone())
                } else {
                    ("404 Not Found", "text/plain", b"not found".to_vec())
                };
                let header = format!(
                    "HTTP/1.1 {status}\r\nContent-Type: {content_type}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    body.len()
                );
                let _ = stream.write_all(header.as_bytes());
                let _ = stream.write_all(&body);
                let _ = stream.flush();
            }
        });

        let tmp = crate::safe_temp_dir().join(format!(
            "kite_updater_auth_test_{}",
            current_epoch_ms()
        ));
        let _ = fs::create_dir_all(&tmp);
        std::env::set_var("KITE_UPDATES_DIR", &tmp);
        std::env::set_var("KITE_APP_UPDATE_FEED_URL", &feed_url);

        let report = check_app_update_with_channel(false).expect("check loopback update");
        assert_eq!(report.latest_version, "99.0.0");

        // Spoofed SHA-256 from IPC must be rejected even if URL matches
        let spoof_sha_req = AppUpdateDownloadRequest {
            version: "99.0.0".to_string(),
            asset_name: asset_name.clone(),
            download_url: dl_url.clone(),
            expected_sha256: Some(
                "0000000000000000000000000000000000000000000000000000000000000000".to_string(),
            ),
            expected_size_bytes: Some(payload_bytes.len() as u64),
        };
        assert!(download_app_update(&spoof_sha_req).is_err());

        // Spoofed URL from IPC must be rejected even if SHA matches
        let spoof_url_req = AppUpdateDownloadRequest {
            version: "99.0.0".to_string(),
            asset_name: asset_name.clone(),
            download_url: spoof_url,
            expected_sha256: Some(good_sha.clone()),
            expected_size_bytes: Some(payload_bytes.len() as u64),
        };
        assert!(download_app_update(&spoof_url_req).is_err());

        // Valid request downloads from Rust-authoritative URL, verifies SHA-256, and passes pre-launch check
        let valid_req = AppUpdateDownloadRequest {
            version: "99.0.0".to_string(),
            asset_name: asset_name.clone(),
            download_url: dl_url,
            expected_sha256: Some(good_sha.clone()),
            expected_size_bytes: Some(payload_bytes.len() as u64),
        };
        let dl = download_app_update(&valid_req).expect("verified loopback download");
        assert!(dl.sha256_verified);
        assert_eq!(dl.sha256_actual, good_sha);
        assert_eq!(
            verify_downloaded_installer_before_launch(Path::new(&dl.saved_path), Some(&good_sha))
                .expect("pre-launch check"),
            good_sha
        );

        std::env::remove_var("KITE_APP_UPDATE_FEED_URL");
        std::env::remove_var("KITE_UPDATES_DIR");
        let _ = fs::remove_dir_all(&tmp);
        let _ = server.join();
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
        let _env_guard = UPDATER_ENV_TEST_LOCK.lock().unwrap_or_else(|e| e.into_inner());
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
