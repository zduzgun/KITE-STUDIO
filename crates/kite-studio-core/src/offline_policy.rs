// SPDX-License-Identifier: Apache-2.0
//! Enterprise offline policy enforcement (`KITE_OFFLINE=1` + machine-wide `policy.json`).
//!
//! When offline mode is enforced via environment variable or an administrator-managed
//! machine-wide policy file, KITE Studio refuses all outbound network operations:
//! - GitHub Releases startup/manual update checks and installer downloads
//! - Online database structure/ligand fetches (RCSB PDB, PDBe, AlphaFold DB, PubChem, ChEMBL)
//! - Upstream docking engine downloads and registry refreshes
//! - Remote MMseqs2 MSA lookups in Boltz-2 GPU Affinity child processes
//! - Direct feedback / survey HTTPS submissions and external browser URL launches

use std::fs;
use std::path::PathBuf;

use serde::Deserialize;

use crate::CoreError;

#[derive(Debug, Deserialize)]
struct MachinePolicyFile {
    #[serde(default)]
    offline_mode: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct EvaluatedOfflinePolicy {
    pub offline_enforced: bool,
    pub source: String,
    pub policy_path: Option<String>,
}

fn env_flag_truthy(name: &str) -> bool {
    let Ok(val) = std::env::var(name) else {
        return false;
    };
    matches!(
        val.trim().to_ascii_lowercase().as_str(),
        "1" | "true" | "yes" | "on"
    )
}

/// Returns the canonical machine-wide policy file path for the current operating system.
///
/// Honors `KITE_POLICY_FILE` when explicitly set (useful for controlled deployments and tests).
pub fn machine_policy_path() -> PathBuf {
    if let Ok(ovr) = std::env::var("KITE_POLICY_FILE") {
        let trimmed = ovr.trim();
        if !trimmed.is_empty() {
            return PathBuf::from(trimmed);
        }
    }
    #[cfg(target_os = "macos")]
    {
        PathBuf::from("/Library/Application Support/KITE-STUDIO/policy.json")
    }
    #[cfg(target_os = "windows")]
    {
        let root = std::env::var_os("ProgramData")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"));
        root.join("KITE-STUDIO").join("policy.json")
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        PathBuf::from("/etc/kite-studio/policy.json")
    }
}

fn read_machine_offline_flag(path: &PathBuf) -> bool {
    let Ok(raw) = fs::read_to_string(path) else {
        return false;
    };
    serde_json::from_str::<MachinePolicyFile>(&raw)
        .map(|p| p.offline_mode)
        .unwrap_or(false)
}

/// Evaluates whether enterprise offline mode is currently enforced.
pub fn evaluate_offline_policy() -> EvaluatedOfflinePolicy {
    let env_on = env_flag_truthy("KITE_OFFLINE");
    let path = machine_policy_path();
    let file_exists = path.is_file();
    let file_on = file_exists && read_machine_offline_flag(&path);

    let (offline_enforced, source) = match (env_on, file_on) {
        (true, true) => (true, "both"),
        (true, false) => (true, "env"),
        (false, true) => (true, "machine_policy"),
        (false, false) => (false, "none"),
    };

    EvaluatedOfflinePolicy {
        offline_enforced,
        source: source.to_string(),
        policy_path: file_exists.then(|| path.display().to_string()),
    }
}

/// Returns `true` when any offline policy source enforces zero outbound network activity.
pub fn is_offline_enforced() -> bool {
    evaluate_offline_policy().offline_enforced
}

/// Blocks an outbound network operation with a clear structured `AccessDenied` error when
/// enterprise offline mode is active.
pub fn ensure_online_allowed(action: &str) -> Result<(), CoreError> {
    let policy = evaluate_offline_policy();
    if policy.offline_enforced {
        return Err(CoreError::AccessDenied(format!(
            "Offline mode is enforced ({}); outbound network request blocked for {action}.",
            policy.source
        )));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;

    static POLICY_TEST_LOCK: Mutex<()> = Mutex::new(());

    #[test]
    fn env_and_machine_policy_file_enforce_offline_mode() {
        let _guard = POLICY_TEST_LOCK.lock().unwrap();
        let prev_offline = std::env::var_os("KITE_OFFLINE");
        let prev_policy = std::env::var_os("KITE_POLICY_FILE");

        let tmp = std::env::temp_dir().join(format!(
            "kite_policy_test_{}.json",
            std::process::id()
        ));
        let _ = fs::remove_file(&tmp);

        unsafe {
            std::env::remove_var("KITE_OFFLINE");
            std::env::set_var("KITE_POLICY_FILE", &tmp);
        }
        assert!(!is_offline_enforced());
        assert!(ensure_online_allowed("unit test").is_ok());

        fs::write(&tmp, r#"{"offline_mode": true}"#).expect("write policy file");
        let eval = evaluate_offline_policy();
        assert!(eval.offline_enforced);
        assert_eq!(eval.source, "machine_policy");
        assert!(ensure_online_allowed("update check").is_err());

        unsafe {
            std::env::set_var("KITE_OFFLINE", "1");
        }
        let eval_both = evaluate_offline_policy();
        assert!(eval_both.offline_enforced);
        assert_eq!(eval_both.source, "both");

        let _ = fs::remove_file(&tmp);
        let eval_env = evaluate_offline_policy();
        assert!(eval_env.offline_enforced);
        assert_eq!(eval_env.source, "env");

        unsafe {
            match prev_offline {
                Some(v) => std::env::set_var("KITE_OFFLINE", v),
                None => std::env::remove_var("KITE_OFFLINE"),
            }
            match prev_policy {
                Some(v) => std::env::set_var("KITE_POLICY_FILE", v),
                None => std::env::remove_var("KITE_POLICY_FILE"),
            }
        }
    }
}
