// SPDX-License-Identifier: Apache-2.0
//! Protocol contracts for KITE Studio enterprise offline policy, crash-on-last-run detection,
//! IP-safe allowlisted bug reporting, offline diagnostics `.zip` export, and post-usage survey.

use serde::{Deserialize, Serialize};

/// Snapshot of enterprise/offline policy, feedback endpoint configuration, and previous-run crash state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OfflinePolicyStatus {
    pub offline_enforced: bool,
    /// `"none"`, `"env"`, `"machine_policy"`, or `"both"`.
    pub source: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub policy_path: Option<String>,
    pub feedback_endpoint_configured: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub feedback_endpoint_host: Option<String>,
    pub previous_crash_detected: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_crash_version: Option<String>,
}

/// Strictly allowlisted, IP-safe diagnostic snapshot.
///
/// Security invariant:
/// - Contains NO raw error text, NO filenames/paths, NO usernames/hostnames, NO SMILES/PDB/sequences,
///   NO docking scores/box coordinates, NO stdout/stderr, and NO API keys/environment variables.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SanitizedDiagnostics {
    pub schema: u32,
    pub app_version: String,
    pub os: String,
    pub os_major: String,
    pub arch: String,
    pub renderer: String,
    pub gpu_vendor: String,
    pub active_tab: String,
    pub operation: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub engine: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error_code: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub installed_engines: Option<Vec<String>>,
}

/// Request to preview allowlisted diagnostics for the Bug Reporter UI before submission/export.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct DiagnosticsPreviewRequest {
    #[serde(default)]
    pub renderer: Option<String>,
    #[serde(default)]
    pub gpu_vendor: Option<String>,
    #[serde(default)]
    pub active_tab: Option<String>,
    #[serde(default)]
    pub operation: Option<String>,
    #[serde(default)]
    pub engine: Option<String>,
    #[serde(default)]
    pub error_code: Option<String>,
    #[serde(default)]
    pub include_installed_engines: bool,
}

/// User-initiated bug report submission request (sent privately over HTTPS or exported offline).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct BugReportRequest {
    pub description: String,
    #[serde(default)]
    pub contact_email: Option<String>,
    #[serde(default)]
    pub include_diagnostics: bool,
    #[serde(default)]
    pub include_installed_engines: bool,
    #[serde(default)]
    pub renderer: Option<String>,
    #[serde(default)]
    pub gpu_vendor: Option<String>,
    #[serde(default)]
    pub active_tab: Option<String>,
    #[serde(default)]
    pub operation: Option<String>,
    #[serde(default)]
    pub engine: Option<String>,
    #[serde(default)]
    pub error_code: Option<String>,
    #[serde(default)]
    pub idempotency_key: Option<String>,
}

/// Result returned when a private bug report is accepted by the feedback backend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct BugReportSubmitResult {
    pub submitted: bool,
    pub receipt_id: String,
    pub endpoint_host: String,
    pub diagnostics_included: bool,
}

/// Result returned when a reviewable offline diagnostic `.zip` bundle is written to disk.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct OfflineDiagnosticsExportResult {
    pub saved_path: String,
    pub folder_path: String,
    pub bytes_written: u64,
    pub diagnostics: SanitizedDiagnostics,
}

/// User-initiated Chimera-style post-usage survey submission (zero forced name/email).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct UsageSurveyRequest {
    /// Allowlisted category: `"academic"`, `"commercial"`, `"both"`, `"education_personal"`.
    pub usage_category: String,
    #[serde(default)]
    pub institution: Option<String>,
    #[serde(default)]
    pub country: Option<String>,
    #[serde(default)]
    pub primary_workflows: Vec<String>,
    #[serde(default)]
    pub idempotency_key: Option<String>,
}

/// Result returned when a post-usage survey submission is recorded by the feedback backend.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UsageSurveySubmitResult {
    pub submitted: bool,
    pub receipt_id: String,
    pub endpoint_host: String,
}
