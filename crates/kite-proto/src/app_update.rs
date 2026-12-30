//! Protocol contracts for KITE Studio's pure-Rust GitHub Releases update checker
//! and SHA-256-verified installer downloader.

use serde::{Deserialize, Serialize};

/// Single downloadable installer or archive attached to a KITE Studio GitHub release.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppUpdateAsset {
    pub name: String,
    pub label: String,
    pub download_url: String,
    pub size_bytes: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    pub recommended: bool,
}

/// Result of checking GitHub Releases for a newer KITE Studio desktop build.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppUpdateCheckReport {
    pub current_version: String,
    pub latest_version: String,
    pub latest_tag: String,
    pub update_available: bool,
    #[serde(default)]
    pub prerelease: bool,
    #[serde(default)]
    pub channel: String,
    pub release_name: String,
    pub release_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub published_at: Option<String>,
    pub release_notes: String,
    pub platform_key: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub recommended_asset: Option<AppUpdateAsset>,
    #[serde(default)]
    pub platform_assets: Vec<AppUpdateAsset>,
    pub checked_at_epoch_ms: u64,
}

/// Request to download and SHA-256-verify a specific KITE Studio release asset.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppUpdateDownloadRequest {
    pub version: String,
    pub asset_name: String,
    pub download_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_sha256: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expected_size_bytes: Option<u64>,
}

/// Outcome returned once a release installer has been downloaded and verified on disk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct AppUpdateDownloadResult {
    pub asset_name: String,
    pub saved_path: String,
    pub folder_path: String,
    pub bytes_written: u64,
    pub sha256_actual: String,
    pub sha256_verified: bool,
}
