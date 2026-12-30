// SPDX-License-Identifier: Apache-2.0
//! Modular docking engine manager: cross-platform catalog resolution, user-space managed
//! installation (`~/Library/Application Support/KITE-STUDIO/engines/`, `%LOCALAPPDATA%\KITE-STUDIO\engines\`,
//! `~/.local/share/kite-studio/engines/`), cancellation, uninstall, binary overrides, and WSL2 bridging.

pub mod kite_models;
pub mod registry;
pub mod wsl_bridge;

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;

use kite_proto::{
    ApexBinaryTier, EngineCatalogEntry, EngineExecutionMode, EngineId,
    EngineInstallProgressEvent, EngineInstallResult, EngineInstallState,
    EngineRegistryRefreshResult, InstallEngineRequest,
};

use crate::apex::discovery::{discover_affinity_binaries, discover_kite_binaries, probe_binary_tier};
use crate::apex::external::{clean_display_path, run_command_with_timeout};
use crate::apex::vina::discover_vina_binaries;
use crate::{current_epoch_ms, CoreError};

use self::registry::{
    current_os_key, current_platform_key, download_artifact_with_progress,
    extract_artifact_to_staging, fetch_remote_manifest_json, is_valid_sha256_hex,
    load_cached_registry_manifest, load_embedded_registry_manifest, load_installed_state,
    load_registry_manifest, merge_remote_manifest, parse_registry_manifest,
    promote_staging_dir_atomically, remove_managed_engine_dir, save_cached_registry_manifest,
    save_installed_state, validate_download_url, validate_manifest_against_allowlist,
    validate_safe_relative_path, verify_file_sha256_and_size, EngineRegistryManifest,
    InstalledEngineRecord, ManifestEngineEntry, PlatformArtifactSpec, MAX_ENGINE_DOWNLOAD_BYTES,
};
use self::wsl_bridge::{detect_wsl2, win_to_wsl_path, WslStatus};

/// Resolved executable ready for invocation (either natively or through Windows WSL2).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ResolvedManagedEngine {
    pub engine_id: EngineId,
    pub binary_path: PathBuf,
    pub version: String,
    pub execution_mode: EngineExecutionMode,
    pub wsl_distro: Option<String>,
    pub source: String,
}

/// Returns the canonical per-user managed engines root directory (no admin privileges required).
pub fn default_engines_root_dir() -> PathBuf {
    if let Ok(ovr) = std::env::var("KITE_ENGINES_DIR") {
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
                .join("KITE-STUDIO")
                .join("engines");
        }
    }
    #[cfg(windows)]
    {
        for key in ["LOCALAPPDATA", "APPDATA"] {
            if let Some(base) = std::env::var_os(key).filter(|v| !v.is_empty()) {
                return PathBuf::from(base).join("KITE-STUDIO").join("engines");
            }
        }
    }
    #[cfg(all(not(target_os = "macos"), not(windows)))]
    {
        if let Some(xdg) = std::env::var_os("XDG_DATA_HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(xdg).join("kite-studio").join("engines");
        }
        if let Some(home) = std::env::var_os("HOME").filter(|v| !v.is_empty()) {
            return PathBuf::from(home)
                .join(".local")
                .join("share")
                .join("kite-studio")
                .join("engines");
        }
    }
    crate::safe_temp_dir().join("kite-studio-engines")
}

/// Returns the managed engine subdirectory `<engines_root>/<engine_id>/` for discovery integration.
pub fn managed_engine_dir(engine_id: EngineId) -> PathBuf {
    default_engines_root_dir().join(engine_id.as_str())
}

/// Resolves persisted or adjacent KITE Apex runtime asset paths (`cnn_model_dir`, `mmff94_path`)
/// from the default per-user engines root so external `kite` invocations pick up linked models.
pub fn resolve_default_kite_apex_asset_paths(
    kite_binary_path: Option<&Path>,
) -> (Option<PathBuf>, Option<PathBuf>) {
    let root = default_engines_root_dir();
    let state = load_installed_state(&root);
    let assets = kite_models::inspect_kite_apex_assets(
        true,
        kite_binary_path,
        &root,
        state.kite_apex_cnn_model_dir.as_deref(),
        state.kite_apex_mmff94_path.as_deref(),
    );
    (
        assets.cnn_model_dir.map(PathBuf::from),
        assets.mmff94_path.map(PathBuf::from),
    )
}

/// Thread-safe docking engine manager owned by [`crate::StudioCore`].
#[derive(Debug)]
pub struct EngineManager {
    engines_root: PathBuf,
    registry_override_path: Option<PathBuf>,
    allow_loopback_http: bool,
    active_installs: Mutex<BTreeMap<EngineId, Arc<AtomicBool>>>,
    state_lock: Mutex<()>,
}

impl Default for EngineManager {
    fn default() -> Self {
        Self::new()
    }
}

impl EngineManager {
    /// Creates an [`EngineManager`] bound to the OS-standard per-user engines directory.
    pub fn new() -> Self {
        Self {
            engines_root: default_engines_root_dir(),
            registry_override_path: None,
            allow_loopback_http: false,
            active_installs: Mutex::new(BTreeMap::new()),
            state_lock: Mutex::new(()),
        }
    }

    /// Creates an isolated [`EngineManager`] rooted at `engines_root` with optional custom registry.
    pub fn with_paths(
        engines_root: PathBuf,
        registry_override_path: Option<PathBuf>,
        allow_loopback_http: bool,
    ) -> Self {
        Self {
            engines_root,
            registry_override_path,
            allow_loopback_http,
            active_installs: Mutex::new(BTreeMap::new()),
            state_lock: Mutex::new(()),
        }
    }

    pub fn engines_root(&self) -> &Path {
        &self.engines_root
    }

    fn load_manifest(&self) -> Result<EngineRegistryManifest, CoreError> {
        if self.registry_override_path.is_some()
            || std::env::var("KITE_ENGINE_REGISTRY_PATH")
                .map(|v| !v.trim().is_empty())
                .unwrap_or(false)
        {
            return load_registry_manifest(self.registry_override_path.as_deref());
        }
        if let Some(cached) =
            load_cached_registry_manifest(&self.engines_root, self.allow_loopback_http)
        {
            if let Ok(embedded) = load_embedded_registry_manifest() {
                return Ok(merge_remote_manifest(&embedded, cached));
            }
            return Ok(cached);
        }
        load_embedded_registry_manifest()
    }

    /// Fetches and validates the latest `engine-registry.v1.json` from the allowlisted remote
    /// release feed (`zduzgun/KITE-STUDIO`), merges it onto the embedded baseline, caches it
    /// atomically under `<engines_root>/registry-cache.v1.json`, and returns the refreshed catalog.
    pub fn refresh_registry_from_remote(
        &self,
        bundled_bin_dir: Option<&Path>,
        custom_url: Option<&str>,
    ) -> Result<EngineRegistryRefreshResult, CoreError> {
        let embedded = load_embedded_registry_manifest()?;
        let feed_url = custom_url
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_string)
            .or_else(|| embedded.registry_url.clone())
            .ok_or_else(|| CoreError::InvalidDockingConfig {
                field: "registry_url".to_string(),
                reason: "embedded engine registry does not define a remote registry_url"
                    .to_string(),
            })?;

        let raw_json = fetch_remote_manifest_json(
            &feed_url,
            &embedded.allowed_https_prefixes,
            self.allow_loopback_http,
        )?;
        let remote = parse_registry_manifest(&raw_json)?;
        // Authoritative check: remote manifests can NEVER widen the compiled-in HTTPS allowlist.
        validate_manifest_against_allowlist(
            &remote,
            &embedded.allowed_https_prefixes,
            self.allow_loopback_http,
        )?;
        let merged = merge_remote_manifest(&embedded, remote);

        let manifest_sha256 = {
            let _guard = self.state_lock.lock().map_err(|_| CoreError::EngineInstallFailed {
                engine_id: "registry".to_string(),
                reason: "engine state lock poisoned".to_string(),
            })?;
            save_cached_registry_manifest(&self.engines_root, &merged)?
        };

        let engines = self.list_engines(bundled_bin_dir);
        let installable_count = engines.iter().filter(|e| e.can_install).count();
        Ok(EngineRegistryRefreshResult {
            source_url: feed_url,
            manifest_sha256,
            updated_at_ms: current_epoch_ms(),
            engine_count: engines.len(),
            installable_count,
            engines,
        })
    }

    /// Lists all catalog engines merged with live host discovery, managed installs, and WSL2 state.
    pub fn list_engines(&self, bundled_bin_dir: Option<&Path>) -> Vec<EngineCatalogEntry> {
        let manifest = match self.load_manifest() {
            Ok(m) => m,
            Err(_) => return Vec::new(),
        };
        let installed_state = load_installed_state(&self.engines_root);
        let wsl = detect_wsl2();
        manifest
            .engines
            .iter()
            .map(|entry| {
                self.build_catalog_entry(entry, &installed_state, &wsl, bundled_bin_dir)
            })
            .collect()
    }

    /// Returns a single catalog entry by [`EngineId`].
    pub fn get_engine_entry(
        &self,
        engine_id: EngineId,
        bundled_bin_dir: Option<&Path>,
    ) -> Result<EngineCatalogEntry, CoreError> {
        self.list_engines(bundled_bin_dir)
            .into_iter()
            .find(|e| e.id == engine_id)
            .ok_or_else(|| CoreError::InvalidDockingConfig {
                field: "engine_id".to_string(),
                reason: format!("unknown docking engine id: {}", engine_id.as_str()),
            })
    }

    /// Resolves the best runnable executable for `engine_id`, checking in priority order:
    /// 1) Explicit per-job `explicit_override`
    /// 2) User saved override (`installed.json` overrides)
    /// 3) User-managed installed engine (`<engines_root>/<id>/`)
    /// 4) Bundled / discovered / PATH executables
    pub fn resolve_engine_binary(
        &self,
        engine_id: EngineId,
        explicit_override: Option<&str>,
        bundled_bin_dir: Option<&Path>,
    ) -> Result<ResolvedManagedEngine, CoreError> {
        let manifest = self.load_manifest()?;
        let entry = manifest
            .engines
            .iter()
            .find(|e| e.id == engine_id)
            .ok_or_else(|| CoreError::InvalidDockingConfig {
                field: "engine_id".to_string(),
                reason: format!("unknown docking engine id: {}", engine_id.as_str()),
            })?;
        let installed_state = load_installed_state(&self.engines_root);
        let wsl = detect_wsl2();

        // 1) Explicit per-request override
        if let Some(raw) = explicit_override.map(str::trim).filter(|s| !s.is_empty()) {
            let p = expand_engine_candidate(Path::new(raw), &entry.binary_stems).ok_or_else(
                || {
                    CoreError::UnavailableKiteBinary(format!(
                        "configured {} binary path does not resolve to an executable file: {raw}",
                        entry.name
                    ))
                },
            )?;
            let exec_mode = infer_execution_mode_for_binary(entry, &p, &wsl, false);
            let ver = probe_generic_engine_version(&p, exec_mode, wsl.default_distro.as_deref())
                .unwrap_or_else(|| entry.version.clone());
            return Ok(ResolvedManagedEngine {
                engine_id,
                binary_path: p,
                version: ver,
                execution_mode: exec_mode,
                wsl_distro: (exec_mode == EngineExecutionMode::Wsl2)
                    .then(|| wsl.default_distro.clone())
                    .flatten(),
                source: "explicit_override".to_string(),
            });
        }

        // 2) Saved override in installed.json
        if let Some(raw) = installed_state
            .overrides
            .get(&engine_id)
            .map(String::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if let Some(p) = expand_engine_candidate(Path::new(raw), &entry.binary_stems) {
                let exec_mode = infer_execution_mode_for_binary(entry, &p, &wsl, false);
                let ver =
                    probe_generic_engine_version(&p, exec_mode, wsl.default_distro.as_deref())
                        .unwrap_or_else(|| entry.version.clone());
                return Ok(ResolvedManagedEngine {
                    engine_id,
                    binary_path: p,
                    version: ver,
                    execution_mode: exec_mode,
                    wsl_distro: (exec_mode == EngineExecutionMode::Wsl2)
                        .then(|| wsl.default_distro.clone())
                        .flatten(),
                    source: "custom_override".to_string(),
                });
            }
        }

        // 3) Managed installation record
        if let Some(rec) = installed_state.installed.get(&engine_id) {
            let p = PathBuf::from(&rec.binary_path);
            if p.is_file() {
                let exec_mode = if rec.via_wsl2 && cfg!(windows) {
                    if wsl.available {
                        EngineExecutionMode::Wsl2
                    } else {
                        return Err(CoreError::UnavailableKiteBinary(format!(
                            "{} is installed for WSL2 but WSL2 is currently unavailable. Run `wsl --install` or configure a native binary.",
                            entry.name
                        )));
                    }
                } else {
                    EngineExecutionMode::Native
                };
                return Ok(ResolvedManagedEngine {
                    engine_id,
                    binary_path: p,
                    version: rec.version.clone(),
                    execution_mode: exec_mode,
                    wsl_distro: rec.wsl_distro.clone().or_else(|| wsl.default_distro.clone()),
                    source: "managed".to_string(),
                });
            }
        }

        // 4) Managed folder scan (even if installed.json was manually populated)
        let managed_dir = self.engines_root.join(engine_id.as_str());
        if let Some(p) = expand_engine_candidate(&managed_dir, &entry.binary_stems) {
            let exec_mode = infer_execution_mode_for_binary(entry, &p, &wsl, false);
            let ver = probe_generic_engine_version(&p, exec_mode, wsl.default_distro.as_deref())
                .unwrap_or_else(|| entry.version.clone());
            return Ok(ResolvedManagedEngine {
                engine_id,
                binary_path: p,
                version: ver,
                execution_mode: exec_mode,
                wsl_distro: (exec_mode == EngineExecutionMode::Wsl2)
                    .then(|| wsl.default_distro.clone())
                    .flatten(),
                source: "managed_dir".to_string(),
            });
        }

        // 5) Bundled / system discovery
        if let Some((p, ver, src)) = discover_host_engine_binary(entry, bundled_bin_dir) {
            let exec_mode = infer_execution_mode_for_binary(entry, &p, &wsl, false);
            return Ok(ResolvedManagedEngine {
                engine_id,
                binary_path: p,
                version: ver.unwrap_or_else(|| entry.version.clone()),
                execution_mode: exec_mode,
                wsl_distro: (exec_mode == EngineExecutionMode::Wsl2)
                    .then(|| wsl.default_distro.clone())
                    .flatten(),
                source: src,
            });
        }

        Err(CoreError::UnavailableKiteBinary(format!(
            "{} ({}) is not installed. Click Install in Tab 1 Docking Engine or configure a local executable path via Browse Existing.",
            entry.name,
            engine_id.as_str()
        )))
    }

    /// Cancels an in-flight installation for `engine_id`. Returns `true` if a task was signalled.
    pub fn cancel_install(&self, engine_id: EngineId) -> bool {
        if let Ok(guard) = self.active_installs.lock() {
            if let Some(flag) = guard.get(&engine_id) {
                flag.store(true, Ordering::SeqCst);
                return true;
            }
        }
        false
    }

    /// Downloads, SHA-256 verifies, safely extracts, atomically installs, and registers `req.engine_id`.
    pub fn install_engine<F>(
        &self,
        req: InstallEngineRequest,
        bundled_bin_dir: Option<&Path>,
        mut on_progress: F,
    ) -> Result<EngineInstallResult, CoreError>
    where
        F: FnMut(EngineInstallProgressEvent),
    {
        let start = Instant::now();
        let manifest = self.load_manifest()?;
        let entry = manifest
            .engines
            .iter()
            .find(|e| e.id == req.engine_id)
            .ok_or_else(|| CoreError::InvalidDockingConfig {
                field: "engine_id".to_string(),
                reason: format!("unknown engine_id: {}", req.engine_id.as_str()),
            })?
            .clone();

        let wsl = detect_wsl2();
        let (artifact, via_wsl2) =
            select_install_artifact(&entry, req.use_wsl2, &wsl)?;

        validate_download_url(
            &artifact.url,
            &manifest.allowed_https_prefixes,
            self.allow_loopback_http,
        )?;
        if !is_valid_sha256_hex(&artifact.sha256.trim().to_ascii_lowercase()) {
            return Err(CoreError::EngineInstallFailed {
                engine_id: req.engine_id.as_str().to_string(),
                reason: format!(
                    "{} does not have a pinned SHA-256 release artifact for this platform yet. Use Browse Existing to link a local binary.",
                    entry.name
                ),
            });
        }

        // Register cooperative cancellation flag & prevent duplicate concurrent installs of same engine.
        let cancel_flag = Arc::new(AtomicBool::new(false));
        {
            let mut active = self
                .active_installs
                .lock()
                .map_err(|_| CoreError::EngineInstallFailed {
                    engine_id: req.engine_id.as_str().to_string(),
                    reason: "engine installer lock poisoned".to_string(),
                })?;
            if active.contains_key(&req.engine_id) {
                return Err(CoreError::EngineInstallFailed {
                    engine_id: req.engine_id.as_str().to_string(),
                    reason: format!("{} is already being installed", entry.name),
                });
            }
            active.insert(req.engine_id, Arc::clone(&cancel_flag));
        }

        struct ActiveInstallGuard<'a> {
            mgr: &'a EngineManager,
            id: EngineId,
        }
        impl Drop for ActiveInstallGuard<'_> {
            fn drop(&mut self) {
                if let Ok(mut guard) = self.mgr.active_installs.lock() {
                    guard.remove(&self.id);
                }
            }
        }
        let _active_guard = ActiveInstallGuard {
            mgr: self,
            id: req.engine_id,
        };

        on_progress(EngineInstallProgressEvent {
            engine_id: req.engine_id,
            stage: "preparing".to_string(),
            percent: 2,
            bytes_downloaded: 0,
            total_bytes: (artifact.size_bytes > 0).then_some(artifact.size_bytes),
            message: format!("Preparing installation for {} v{}...", entry.name, entry.version),
        });

        fs::create_dir_all(&self.engines_root).map_err(|source| CoreError::Io {
            path: self.engines_root.display().to_string(),
            source,
        })?;

        let nonce = current_epoch_ms();
        let work_dir = self.engines_root.join(format!(
            ".staging-{}-{}-{}",
            req.engine_id.as_str(),
            std::process::id(),
            nonce
        ));
        let staging_out_dir = work_dir.join("payload");
        let download_part = work_dir.join("artifact.part");

        struct WorkDirCleanup(PathBuf);
        impl Drop for WorkDirCleanup {
            fn drop(&mut self) {
                let _ = fs::remove_dir_all(&self.0);
            }
        }
        let _cleanup = WorkDirCleanup(work_dir.clone());

        let expected_bytes_opt = (artifact.size_bytes > 0).then_some(artifact.size_bytes);
        let max_bytes = if artifact.size_bytes > 0 {
            artifact
                .size_bytes
                .saturating_add(1024 * 1024)
                .min(MAX_ENGINE_DOWNLOAD_BYTES)
        } else {
            MAX_ENGINE_DOWNLOAD_BYTES
        };

        let _downloaded_bytes = download_artifact_with_progress(
            req.engine_id,
            &artifact.url,
            &download_part,
            expected_bytes_opt,
            max_bytes,
            self.allow_loopback_http,
            &cancel_flag,
            &mut on_progress,
        )?;

        if cancel_flag.load(Ordering::SeqCst) {
            return Err(CoreError::EngineInstallCancelled(
                req.engine_id.as_str().to_string(),
            ));
        }

        on_progress(EngineInstallProgressEvent {
            engine_id: req.engine_id,
            stage: "verifying_sha256".to_string(),
            percent: 84,
            bytes_downloaded: artifact.size_bytes,
            total_bytes: expected_bytes_opt,
            message: "Verifying SHA-256 digest & file integrity...".to_string(),
        });

        let (verified_sha256, verified_bytes) = verify_file_sha256_and_size(
            req.engine_id,
            &download_part,
            &artifact.sha256,
            artifact.size_bytes,
        )?;

        if cancel_flag.load(Ordering::SeqCst) {
            return Err(CoreError::EngineInstallCancelled(
                req.engine_id.as_str().to_string(),
            ));
        }

        on_progress(EngineInstallProgressEvent {
            engine_id: req.engine_id,
            stage: "extracting".to_string(),
            percent: 90,
            bytes_downloaded: verified_bytes,
            total_bytes: expected_bytes_opt,
            message: "Extracting & applying executable permissions...".to_string(),
        });

        let _staged_bin = extract_artifact_to_staging(
            req.engine_id,
            &download_part,
            artifact.archive_format,
            &artifact.binary_rel_path,
            &staging_out_dir,
        )?;

        on_progress(EngineInstallProgressEvent {
            engine_id: req.engine_id,
            stage: "installing".to_string(),
            percent: 95,
            bytes_downloaded: verified_bytes,
            total_bytes: expected_bytes_opt,
            message: "Promoting engine atomically...".to_string(),
        });

        let final_engine_dir = self.engines_root.join(req.engine_id.as_str());
        let rel_bin = validate_safe_relative_path(&artifact.binary_rel_path)?;
        let final_binary_path = final_engine_dir.join(&rel_bin);

        {
            let _guard = self.state_lock.lock().map_err(|_| CoreError::EngineInstallFailed {
                engine_id: req.engine_id.as_str().to_string(),
                reason: "engine state lock poisoned".to_string(),
            })?;
            promote_staging_dir_atomically(&staging_out_dir, &final_engine_dir)?;

            let mut state = load_installed_state(&self.engines_root);
            state.installed.insert(
                req.engine_id,
                InstalledEngineRecord {
                    engine_id: req.engine_id,
                    version: entry.version.clone(),
                    binary_path: clean_display_path(&final_binary_path),
                    sha256: verified_sha256.clone(),
                    size_bytes: verified_bytes,
                    installed_at_ms: current_epoch_ms(),
                    via_wsl2,
                    wsl_distro: via_wsl2
                        .then(|| req.wsl_distro.clone().or_else(|| wsl.default_distro.clone()))
                        .flatten(),
                    source_url: Some(artifact.url.clone()),
                },
            );
            // Clear any stale manual override so the newly installed managed engine takes effect immediately.
            state.overrides.remove(&req.engine_id);
            save_installed_state(&self.engines_root, &state)?;
        }

        let exec_mode = if via_wsl2 {
            EngineExecutionMode::Wsl2
        } else {
            EngineExecutionMode::Native
        };

        // For Classic KITE Apex, automatically generate the local RDKit MMFF94 data file on the
        // user's machine (pure Rust, zero redistribution) so it is ready immediately after install.
        if req.engine_id == EngineId::KiteApex {
            on_progress(EngineInstallProgressEvent {
                engine_id: req.engine_id,
                stage: "preparing_mmff94".to_string(),
                percent: 97,
                bytes_downloaded: verified_bytes,
                total_bytes: expected_bytes_opt,
                message: "Preparing local MMFF94 parameter table (RDKit Params.cpp)...".to_string(),
            });
            let models_dir = final_engine_dir.join("models");
            let _ = kite_models::prepare_mmff94_in_dir(
                &models_dir,
                self.allow_loopback_http,
                None,
            );
        }

        let probed_version = probe_generic_engine_version(
            &final_binary_path,
            exec_mode,
            req.wsl_distro
                .as_deref()
                .or(wsl.default_distro.as_deref()),
        )
        .unwrap_or_else(|| entry.version.clone());

        let catalog_entry = self.get_engine_entry(req.engine_id, bundled_bin_dir)?;
        let elapsed_ms = start.elapsed().as_millis() as u64;

        on_progress(EngineInstallProgressEvent {
            engine_id: req.engine_id,
            stage: "complete".to_string(),
            percent: 100,
            bytes_downloaded: verified_bytes,
            total_bytes: expected_bytes_opt,
            message: format!("{} ready ({})", entry.name, probed_version),
        });

        Ok(EngineInstallResult {
            engine_id: req.engine_id,
            installed: true,
            version: Some(probed_version),
            binary_path: Some(clean_display_path(&final_binary_path)),
            sha256: Some(verified_sha256),
            execution_mode: exec_mode,
            elapsed_ms,
            catalog_entry,
        })
    }

    /// Removes a user-managed engine installation and its `installed.json` record.
    /// Never modifies bundled or system PATH executables.
    pub fn uninstall_engine(
        &self,
        engine_id: EngineId,
        bundled_bin_dir: Option<&Path>,
    ) -> Result<EngineCatalogEntry, CoreError> {
        let _guard = self.state_lock.lock().map_err(|_| CoreError::EngineInstallFailed {
            engine_id: engine_id.as_str().to_string(),
            reason: "engine state lock poisoned".to_string(),
        })?;
        let _ = remove_managed_engine_dir(&self.engines_root, engine_id)?;
        let mut state = load_installed_state(&self.engines_root);
        state.installed.remove(&engine_id);
        save_installed_state(&self.engines_root, &state)?;
        drop(_guard);
        self.get_engine_entry(engine_id, bundled_bin_dir)
    }

    /// Persists or clears a user-chosen local executable path override for `engine_id`.
    pub fn set_binary_override(
        &self,
        engine_id: EngineId,
        binary_path: Option<&str>,
        bundled_bin_dir: Option<&Path>,
    ) -> Result<EngineCatalogEntry, CoreError> {
        let manifest = self.load_manifest()?;
        let entry = manifest
            .engines
            .iter()
            .find(|e| e.id == engine_id)
            .ok_or_else(|| CoreError::InvalidDockingConfig {
                field: "engine_id".to_string(),
                reason: format!("unknown engine_id: {}", engine_id.as_str()),
            })?;

        let cleaned = binary_path.map(str::trim).filter(|s| !s.is_empty());
        let resolved_override = if let Some(raw) = cleaned {
            let p = expand_engine_candidate(Path::new(raw), &entry.binary_stems).ok_or_else(
                || {
                    CoreError::UnavailableKiteBinary(format!(
                        "selected path for {} does not point to an existing executable: {raw}",
                        entry.name
                    ))
                },
            )?;
            Some(clean_display_path(&p))
        } else {
            None
        };

        {
            let _guard = self.state_lock.lock().map_err(|_| CoreError::EngineInstallFailed {
                engine_id: engine_id.as_str().to_string(),
                reason: "engine state lock poisoned".to_string(),
            })?;
            let mut state = load_installed_state(&self.engines_root);
            if let Some(path_str) = resolved_override {
                state.overrides.insert(engine_id, path_str);
            } else {
                state.overrides.remove(&engine_id);
            }
            save_installed_state(&self.engines_root, &state)?;
        }

        self.get_engine_entry(engine_id, bundled_bin_dir)
    }

    /// Downloads the pinned upstream RDKit `Params.cpp` and compiles `mmff94-rdkit-2025.09.4.json`
    /// locally into `<engines_root>/kite_apex/models/`, returning the refreshed `kite_apex` entry.
    pub fn prepare_kite_apex_mmff94(
        &self,
        bundled_bin_dir: Option<&Path>,
    ) -> Result<EngineCatalogEntry, CoreError> {
        let target_dir = self.engines_root.join(EngineId::KiteApex.as_str()).join("models");
        let mmff_path =
            kite_models::prepare_mmff94_in_dir(&target_dir, self.allow_loopback_http, None)?;
        {
            let _guard = self
                .state_lock
                .lock()
                .map_err(|_| CoreError::EngineInstallFailed {
                    engine_id: EngineId::KiteApex.as_str().to_string(),
                    reason: "engine state lock poisoned".to_string(),
                })?;
            let mut state = load_installed_state(&self.engines_root);
            state.kite_apex_mmff94_path = Some(clean_display_path(&mmff_path));
            save_installed_state(&self.engines_root, &state)?;
        }
        self.get_engine_entry(EngineId::KiteApex, bundled_bin_dir)
    }

    /// Validates and persists (or clears) a local folder containing the three SHA-256 verified
    /// GNINA v1.3.3 ONNX logits models for Classic KITE Apex, also preparing MMFF94 if needed.
    pub fn set_kite_apex_models_dir(
        &self,
        models_dir: Option<&str>,
        bundled_bin_dir: Option<&Path>,
    ) -> Result<EngineCatalogEntry, CoreError> {
        let cleaned = models_dir.map(str::trim).filter(|s| !s.is_empty());
        let resolved_pair = if let Some(raw) = cleaned {
            let (cnn_dir, sibling_mmff) =
                kite_models::validate_and_resolve_models_dir(Path::new(raw))?;
            let final_mmff = if let Some(m) = sibling_mmff {
                Some(m)
            } else {
                let target_dir = self
                    .engines_root
                    .join(EngineId::KiteApex.as_str())
                    .join("models");
                kite_models::prepare_mmff94_in_dir(&target_dir, self.allow_loopback_http, None).ok()
            };
            Some((
                clean_display_path(&cnn_dir),
                final_mmff.as_deref().map(clean_display_path),
            ))
        } else {
            None
        };

        {
            let _guard = self
                .state_lock
                .lock()
                .map_err(|_| CoreError::EngineInstallFailed {
                    engine_id: EngineId::KiteApex.as_str().to_string(),
                    reason: "engine state lock poisoned".to_string(),
                })?;
            let mut state = load_installed_state(&self.engines_root);
            if let Some((cnn_dir, maybe_mmff)) = resolved_pair {
                state.kite_apex_cnn_model_dir = Some(cnn_dir);
                if let Some(mmff) = maybe_mmff {
                    state.kite_apex_mmff94_path = Some(mmff);
                }
            } else {
                state.kite_apex_cnn_model_dir = None;
            }
            save_installed_state(&self.engines_root, &state)?;
        }

        self.get_engine_entry(EngineId::KiteApex, bundled_bin_dir)
    }

    fn build_catalog_entry(
        &self,
        entry: &ManifestEngineEntry,
        installed_state: &registry::InstalledEnginesFile,
        wsl: &WslStatus,
        bundled_bin_dir: Option<&Path>,
    ) -> EngineCatalogEntry {
        let os_key = current_os_key();
        let platform_key = current_platform_key();
        let native_artifact = entry.artifacts.get(platform_key);
        let is_unsupported_os = native_artifact.is_none()
            && entry
                .unsupported_os
                .iter()
                .any(|o| o.eq_ignore_ascii_case(os_key) || o.eq_ignore_ascii_case(platform_key));
        let wsl2_artifact = if cfg!(windows) && native_artifact.is_none() {
            entry
                .windows_wsl2_artifact_key
                .as_deref()
                .and_then(|k| entry.artifacts.get(k))
        } else {
            None
        };
        let requires_wsl2 =
            cfg!(windows) && native_artifact.is_none() && entry.windows_wsl2_artifact_key.is_some();

        let active_artifact = native_artifact.or(wsl2_artifact);
        let artifact_downloadable = active_artifact.is_some_and(|a| {
            !a.url.trim().is_empty() && is_valid_sha256_hex(&a.sha256.trim().to_ascii_lowercase())
        });

        let mut resolved_binary_path: Option<String> = None;
        let mut installed_version: Option<String> = None;
        let mut source: Option<String> = None;
        let mut can_uninstall = false;
        let mut execution_mode = EngineExecutionMode::Unavailable;
        let mut state = EngineInstallState::ManualDownloadOnly;

        // Priority 1: explicit override
        if let Some(ovr) = installed_state
            .overrides
            .get(&entry.id)
            .map(String::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty())
        {
            if let Some(p) = expand_engine_candidate(Path::new(ovr), &entry.binary_stems) {
                resolved_binary_path = Some(clean_display_path(&p));
                execution_mode = infer_execution_mode_for_binary(entry, &p, wsl, false);
                installed_version = Some(entry.version.clone());
                source = Some("override".to_string());
                state = EngineInstallState::CustomPath;
            }
        }

        // Priority 2: managed installation record
        if resolved_binary_path.is_none() {
            if let Some(rec) = installed_state.installed.get(&entry.id) {
                let p = PathBuf::from(&rec.binary_path);
                if p.is_file() {
                    resolved_binary_path = Some(clean_display_path(&p));
                    installed_version = Some(rec.version.clone());
                    source = Some(if rec.via_wsl2 {
                        "managed_wsl2".to_string()
                    } else {
                        "managed".to_string()
                    });
                    can_uninstall = true;
                    execution_mode = if rec.via_wsl2 && cfg!(windows) {
                        if wsl.available {
                            EngineExecutionMode::Wsl2
                        } else {
                            EngineExecutionMode::Unavailable
                        }
                    } else {
                        EngineExecutionMode::Native
                    };
                    let has_update = active_artifact.is_some_and(|a| {
                        artifact_downloadable
                            && !a.sha256.eq_ignore_ascii_case(&rec.sha256)
                    });
                    state = if has_update {
                        EngineInstallState::UpdateAvailable
                    } else {
                        EngineInstallState::Installed
                    };
                }
            }
        }

        // Priority 3: host bundled / discovered / PATH
        if resolved_binary_path.is_none() {
            if let Some((p, ver, src)) = discover_host_engine_binary(entry, bundled_bin_dir) {
                resolved_binary_path = Some(clean_display_path(&p));
                installed_version = ver.or_else(|| Some(entry.version.clone()));
                execution_mode = infer_execution_mode_for_binary(entry, &p, wsl, false);
                state = if src.contains("bundled") {
                    EngineInstallState::Bundled
                } else {
                    EngineInstallState::SystemPath
                };
                source = Some(src);
            }
        }

        // Fallback availability state when not currently installed
        if resolved_binary_path.is_none() {
            if is_unsupported_os {
                state = EngineInstallState::UnsupportedPlatform;
            } else if requires_wsl2 {
                if !wsl.available {
                    state = EngineInstallState::Wsl2Required;
                } else if artifact_downloadable {
                    state = EngineInstallState::AvailableViaWsl2;
                } else {
                    state = EngineInstallState::ManualDownloadOnly;
                }
            } else if artifact_downloadable {
                state = EngineInstallState::AvailableToInstall;
            } else {
                state = EngineInstallState::ManualDownloadOnly;
            }
        }

        let can_install = !is_unsupported_os
            && artifact_downloadable
            && (!requires_wsl2 || wsl.available)
            && matches!(
                state,
                EngineInstallState::AvailableToInstall
                    | EngineInstallState::AvailableViaWsl2
                    | EngineInstallState::UpdateAvailable
            );

        let platform_note = if requires_wsl2 && !wsl.available {
            wsl.note
                .clone()
                .or_else(|| entry.platform_notes.get(os_key).cloned())
        } else {
            entry.platform_notes.get(os_key).cloned()
        };

        let runtime_assets = if entry.id == EngineId::KiteApex {
            resolved_binary_path.as_deref().map(|bin_str| {
                let bin_path = Path::new(bin_str);
                let tier = probe_binary_tier(bin_path);
                let requires_external = tier == ApexBinaryTier::ClassicApex;
                kite_models::inspect_kite_apex_assets(
                    requires_external,
                    Some(bin_path),
                    &self.engines_root,
                    installed_state.kite_apex_cnn_model_dir.as_deref(),
                    installed_state.kite_apex_mmff94_path.as_deref(),
                )
            })
        } else {
            None
        };

        EngineCatalogEntry {
            id: entry.id,
            name: entry.name.clone(),
            short_label: entry.short_label.clone(),
            pipeline: entry.pipeline,
            category: entry.category.clone(),
            version: entry.version.clone(),
            installed_version,
            license: entry.license.clone(),
            is_permissive_license: entry.is_permissive_license,
            description: entry.description.clone(),
            homepage_url: entry.homepage_url.clone(),
            citation: entry.citation.clone(),
            state,
            execution_mode,
            can_install,
            can_uninstall,
            requires_wsl2,
            wsl2_available: wsl.available,
            wsl2_distro: wsl.default_distro.clone(),
            download_size_bytes: active_artifact
                .map(|a| a.size_bytes)
                .filter(|&sz| sz > 0),
            sha256: active_artifact
                .map(|a| a.sha256.trim().to_ascii_lowercase())
                .filter(|h| is_valid_sha256_hex(h)),
            download_url: active_artifact
                .map(|a| a.url.clone())
                .filter(|u| !u.trim().is_empty()),
            resolved_binary_path,
            source,
            platform_note,
            alternative_engines: entry.alternative_engines.clone(),
            supports_gpu: entry.supports_gpu,
            supports_cnn: entry.supports_cnn,
            supports_batch: entry.supports_batch,
            runtime_assets,
        }
    }
}

fn select_install_artifact<'a>(
    entry: &'a ManifestEngineEntry,
    prefer_wsl2: bool,
    wsl: &WslStatus,
) -> Result<(&'a PlatformArtifactSpec, bool), CoreError> {
    let os_key = current_os_key();
    let platform_key = current_platform_key();
    if !entry.artifacts.contains_key(platform_key)
        && entry
            .unsupported_os
            .iter()
            .any(|o| o.eq_ignore_ascii_case(os_key) || o.eq_ignore_ascii_case(platform_key))
    {
        let note = entry
            .platform_notes
            .get(os_key)
            .cloned()
            .unwrap_or_else(|| format!("{} is not supported on {platform_key}", entry.name));
        return Err(CoreError::EngineUnsupportedPlatform {
            engine_id: entry.id.as_str().to_string(),
            reason: note,
        });
    }

    if !prefer_wsl2 {
        if let Some(native) = entry.artifacts.get(platform_key) {
            return Ok((native, false));
        }
    }

    if cfg!(windows) {
        if let Some(wsl_key) = entry.windows_wsl2_artifact_key.as_deref() {
            if !wsl.available {
                return Err(CoreError::EngineUnsupportedPlatform {
                    engine_id: entry.id.as_str().to_string(),
                    reason: wsl.note.clone().unwrap_or_else(|| {
                        "WSL2 is required to install this Linux docking engine on Windows. Run `wsl --install` first."
                            .to_string()
                    }),
                });
            }
            if let Some(art) = entry.artifacts.get(wsl_key) {
                return Ok((art, true));
            }
        }
    }

    Err(CoreError::EngineInstallFailed {
        engine_id: entry.id.as_str().to_string(),
        reason: format!(
            "No downloadable release package is pinned for {} on {platform_key}. Use Browse Existing to link a local binary.",
            entry.name
        ),
    })
}

fn infer_execution_mode_for_binary(
    entry: &ManifestEngineEntry,
    bin_path: &Path,
    wsl: &WslStatus,
    explicit_wsl: bool,
) -> EngineExecutionMode {
    if explicit_wsl && cfg!(windows) {
        return if wsl.available {
            EngineExecutionMode::Wsl2
        } else {
            EngineExecutionMode::Unavailable
        };
    }
    #[cfg(windows)]
    {
        let ext = bin_path
            .extension()
            .and_then(|s| s.to_str())
            .unwrap_or("")
            .to_ascii_lowercase();
        let is_win_exe = matches!(ext.as_str(), "exe" | "bat" | "cmd" | "com");
        if !is_win_exe && entry.windows_wsl2_artifact_key.is_some() {
            return if wsl.available {
                EngineExecutionMode::Wsl2
            } else {
                EngineExecutionMode::Unavailable
            };
        }
    }
    let _ = (entry, bin_path, wsl);
    EngineExecutionMode::Native
}

fn expand_engine_candidate(path: &Path, stems: &[String]) -> Option<PathBuf> {
    if path.is_file() {
        return Some(path.to_path_buf());
    }
    if !path.is_dir() {
        return None;
    }
    let mut names = Vec::new();
    for stem in stems {
        if cfg!(windows) {
            names.push(format!("{stem}.exe"));
        }
        names.push(stem.clone());
    }
    for name in &names {
        let direct = path.join(name);
        if direct.is_file() {
            return Some(direct);
        }
    }
    for sub in ["bin", "resources/bin"] {
        let sub_dir = path.join(sub);
        if sub_dir.is_dir() {
            for name in &names {
                let nested = sub_dir.join(name);
                if nested.is_file() {
                    return Some(nested);
                }
            }
        }
    }
    None
}

fn find_stems_in_path(stems: &[String]) -> Option<PathBuf> {
    let path_os = std::env::var_os("PATH")?;
    let mut names = Vec::new();
    for stem in stems {
        if cfg!(windows) {
            names.push(format!("{stem}.exe"));
        }
        names.push(stem.clone());
    }
    for dir in std::env::split_paths(&path_os) {
        for name in &names {
            let cand = dir.join(name);
            if cand.is_file() {
                return Some(cand);
            }
        }
    }
    None
}

fn discover_host_engine_binary(
    entry: &ManifestEngineEntry,
    bundled_bin_dir: Option<&Path>,
) -> Option<(PathBuf, Option<String>, String)> {
    match entry.id {
        EngineId::AutoDockVina => {
            let first = discover_vina_binaries(bundled_bin_dir).into_iter().next()?;
            Some((PathBuf::from(first.path), first.version, first.source))
        }
        EngineId::KiteApex => {
            let first = discover_kite_binaries().into_iter().next()?;
            Some((PathBuf::from(first.path), first.version, first.source))
        }
        EngineId::Boltz2Affinity => {
            let first = discover_kite_binaries()
                .into_iter()
                .find(|b| b.supports_boltz2_affinity)
                .or_else(|| {
                    discover_affinity_binaries(bundled_bin_dir)
                        .into_iter()
                        .next()
                })?;
            Some((PathBuf::from(first.path), first.version, first.source))
        }
        _ => {
            if let Some(bdir) = bundled_bin_dir {
                if let Some(p) = expand_engine_candidate(bdir, &entry.binary_stems) {
                    return Some((p, None, "bundled_resource_bin".to_string()));
                }
            }
            if let Some(p) = find_stems_in_path(&entry.binary_stems) {
                return Some((p, None, "PATH".to_string()));
            }
            None
        }
    }
}

fn probe_generic_engine_version(
    bin_path: &Path,
    mode: EngineExecutionMode,
    wsl_distro: Option<&str>,
) -> Option<String> {
    let output = match mode {
        EngineExecutionMode::Native => {
            run_command_with_timeout(bin_path, &["--version".to_string()], None, 4).ok()?
        }
        EngineExecutionMode::Wsl2 => {
            let wsl_bin = win_to_wsl_path(&bin_path.display().to_string()).ok()?;
            let args = wsl_bridge::build_wsl_exec_args(
                wsl_distro,
                &wsl_bin,
                &["--version".to_string()],
            )
            .ok()?;
            run_command_with_timeout(Path::new("wsl.exe"), &args, None, 6).ok()?
        }
        EngineExecutionMode::Unavailable => return None,
    };
    if !output.success {
        return None;
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let first_line = text.lines().next().map(str::trim).unwrap_or("");
    if !first_line.is_empty() {
        return Some(first_line.to_string());
    }
    let err_text = String::from_utf8_lossy(&output.stderr);
    let err_line = err_text.lines().next().map(str::trim).unwrap_or("");
    (!err_line.is_empty()).then(|| err_line.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::sha256::sha256_hex;
    use crate::zip_archive::write_zip_stored;
    use std::io::{Read, Write};
    use std::net::TcpListener;

    fn spawn_mock_http_server(
        payload: Vec<u8>,
        delay_per_chunk_ms: u64,
    ) -> (String, std::thread::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let port = listener.local_addr().expect("local addr").port();
        let handle = std::thread::spawn(move || {
            if let Ok((mut stream, _)) = listener.accept() {
                let mut req_buf = [0u8; 2048];
                let _ = stream.read(&mut req_buf);
                let header = format!(
                    "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                    payload.len()
                );
                let _ = stream.write_all(header.as_bytes());
                if delay_per_chunk_ms == 0 {
                    let _ = stream.write_all(&payload);
                } else {
                    for chunk in payload.chunks(128) {
                        if stream.write_all(chunk).is_err() {
                            break;
                        }
                        let _ = stream.flush();
                        std::thread::sleep(std::time::Duration::from_millis(delay_per_chunk_ms));
                    }
                }
            }
        });
        (format!("http://127.0.0.1:{port}/asset"), handle)
    }

    fn write_test_manifest(
        dir: &Path,
        engine_id: &str,
        url: &str,
        sha256: &str,
        size_bytes: u64,
        archive_format: &str,
        binary_rel_path: &str,
    ) -> PathBuf {
        let plat = current_platform_key();
        let manifest = serde_json::json!({
            "schema_version": 1,
            "allowed_https_prefixes": ["https://github.com/QVina/qvina/raw/"],
            "engines": [{
                "id": engine_id,
                "name": "QuickVina 2 Test",
                "short_label": "QuickVina 2",
                "pipeline": "qvina2",
                "category": "docking",
                "version": "2.1-test",
                "license": "Apache-2.0",
                "is_permissive_license": true,
                "description": "Test engine",
                "homepage_url": "https://github.com/QVina/qvina",
                "binary_stems": ["qvina2"],
                "supports_batch": true,
                "artifacts": {
                    plat: {
                        "url": url,
                        "sha256": sha256,
                        "size_bytes": size_bytes,
                        "archive_format": archive_format,
                        "binary_rel_path": binary_rel_path
                    }
                }
            }]
        });
        let p = dir.join("manifest.json");
        fs::write(&p, serde_json::to_vec_pretty(&manifest).unwrap()).unwrap();
        p
    }

    #[test]
    fn embedded_registry_parses_with_all_eight_engines() {
        let manifest = load_registry_manifest(None).expect("embedded manifest must parse");
        assert_eq!(manifest.schema_version, 1);
        assert!(manifest.engines.len() >= 8);
        for &id in EngineId::all() {
            assert!(
                manifest.engines.iter().any(|e| e.id == id),
                "missing engine {id} in embedded registry"
            );
        }
        let vina = manifest
            .engines
            .iter()
            .find(|e| e.id == EngineId::AutoDockVina)
            .unwrap();
        assert!(vina.artifacts.contains_key("macos-aarch64"));
        assert!(vina.artifacts.contains_key("windows-x86_64"));
        assert!(vina.artifacts.contains_key("linux-x86_64"));

        // Third-party engines MUST download strictly from official upstream origins (never zduzgun/*).
        for id in [
            EngineId::AutoDockVina,
            EngineId::QuickVina2,
            EngineId::QuickVinaW,
            EngineId::Smina,
            EngineId::GninaStandalone,
            EngineId::AutoDockGpu,
        ] {
            let eng = manifest.engines.iter().find(|e| e.id == id).unwrap();
            assert!(
                !eng.homepage_url.contains("zduzgun/"),
                "third-party engine {id} homepage must point upstream: {}",
                eng.homepage_url
            );
            for (plat, art) in &eng.artifacts {
                assert!(
                    !art.url.contains("zduzgun/"),
                    "third-party engine {id}/{plat} must download from official upstream, got: {}",
                    art.url
                );
                assert!(is_valid_sha256_hex(&art.sha256));
                assert!(art.size_bytes > 0);
            }
        }
        for id in [
            EngineId::QuickVina2,
            EngineId::QuickVinaW,
            EngineId::Smina,
            EngineId::GninaStandalone,
            EngineId::AutoDockGpu,
        ] {
            let eng = manifest.engines.iter().find(|e| e.id == id).unwrap();
            let art = eng
                .artifacts
                .get("linux-x86_64")
                .unwrap_or_else(|| panic!("missing official upstream artifact {id}/linux-x86_64"));
            assert!(is_valid_sha256_hex(&art.sha256));
            assert!(art.size_bytes > 0);
        }
        let apex = manifest.engines.iter().find(|e| e.id == EngineId::KiteApex).unwrap();
        assert_eq!(apex.homepage_url, "https://github.com/zduzgun/kite-apex");
        for plat in ["macos-aarch64", "macos-x86_64", "linux-x86_64", "windows-x86_64"] {
            let art = apex.artifacts.get(plat).unwrap();
            assert!(art.url.starts_with("https://github.com/zduzgun/kite-apex/releases/download/"));
            assert!(is_valid_sha256_hex(&art.sha256));
        }
        let aff = manifest.engines.iter().find(|e| e.id == EngineId::Boltz2Affinity).unwrap();
        assert_eq!(aff.homepage_url, "https://github.com/zduzgun/kite-affinity-fast");
        assert!(aff
            .artifacts
            .get("macos-aarch64")
            .unwrap()
            .url
            .starts_with("https://github.com/zduzgun/kite-affinity-fast/releases/download/"));
    }

    #[test]
    fn allowlist_blocks_http_and_untrusted_https_origins() {
        let allowed = vec!["https://github.com/QVina/qvina/raw/".to_string()];
        assert!(validate_download_url(
            "https://github.com/QVina/qvina/raw/master/bin/qvina2.1",
            &allowed,
            false
        )
        .is_ok());
        assert!(validate_download_url(
            "http://github.com/QVina/qvina/raw/master/bin/qvina2.1",
            &allowed,
            false
        )
        .is_err());
        assert!(validate_download_url(
            "https://evil.example.com/qvina2",
            &allowed,
            false
        )
        .is_err());
        assert!(validate_download_url(
            "http://127.0.0.1:8080/asset",
            &allowed,
            false
        )
        .is_err());
        assert!(validate_download_url(
            "http://127.0.0.1:8080/asset",
            &allowed,
            true
        )
        .is_ok());
    }

    #[test]
    fn mock_http_install_verify_resolve_and_uninstall_roundtrip() {
        let tmp = crate::apex::external::TempDirGuard::create("kite_eng_install_ok").unwrap();
        let bin_name = if cfg!(windows) { "qvina2.cmd" } else { "qvina2" };
        let script_bytes: Vec<u8> = if cfg!(windows) {
            b"@echo off\r\necho QuickVina 2.1-test\r\n".to_vec()
        } else {
            b"#!/bin/sh\necho \"QuickVina 2.1-test\"\n".to_vec()
        };
        let zip_bytes = write_zip_stored(&[(bin_name, &script_bytes)]);
        let sha = sha256_hex(&zip_bytes);
        let size = zip_bytes.len() as u64;

        let (url, server) = spawn_mock_http_server(zip_bytes, 0);
        let manifest_path =
            write_test_manifest(&tmp.path, "qvina2", &url, &sha, size, "zip", bin_name);
        let engines_dir = tmp.path.join("engines");
        let mgr = EngineManager::with_paths(engines_dir.clone(), Some(manifest_path), true);

        let before = mgr.get_engine_entry(EngineId::QuickVina2, None).unwrap();
        assert_eq!(before.state, EngineInstallState::AvailableToInstall);
        assert!(before.can_install);

        let mut events = Vec::new();
        let result = mgr
            .install_engine(
                InstallEngineRequest {
                    engine_id: EngineId::QuickVina2,
                    use_wsl2: false,
                    wsl_distro: None,
                    force_reinstall: false,
                },
                None,
                |ev| events.push(ev),
            )
            .expect("install must succeed");
        let _ = server.join();

        assert!(result.installed);
        assert_eq!(result.sha256.as_deref(), Some(sha.as_str()));
        assert_eq!(result.catalog_entry.state, EngineInstallState::Installed);
        assert!(result.catalog_entry.can_uninstall);
        assert!(events.iter().any(|e| e.stage == "verifying_sha256"));
        assert!(events.iter().any(|e| e.stage == "complete" && e.percent == 100));

        // Verify executable bit on Unix
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let bin_p = PathBuf::from(result.binary_path.as_ref().unwrap());
            let mode = fs::metadata(&bin_p).unwrap().permissions().mode();
            assert_ne!(mode & 0o111, 0, "installed binary must be executable (0755)");
        }

        // Resolve returns managed binary
        let resolved = mgr
            .resolve_engine_binary(EngineId::QuickVina2, None, None)
            .expect("resolve installed engine");
        assert_eq!(resolved.source, "managed");
        assert!(resolved.binary_path.is_file());

        // Uninstall cleans directory and installed.json
        let after_uninstall = mgr
            .uninstall_engine(EngineId::QuickVina2, None)
            .expect("uninstall");
        assert_eq!(after_uninstall.state, EngineInstallState::AvailableToInstall);
        assert!(!engines_dir.join("qvina2").exists());
    }

    #[test]
    fn mock_http_install_rejects_sha256_mismatch_without_leaving_artifacts() {
        let tmp = crate::apex::external::TempDirGuard::create("kite_eng_sha_fail").unwrap();
        let payload = b"#!/bin/sh\necho tampered\n".to_vec();
        let wrong_sha = "0".repeat(64);
        let (url, server) = spawn_mock_http_server(payload.clone(), 0);
        let manifest_path = write_test_manifest(
            &tmp.path,
            "qvina2",
            &url,
            &wrong_sha,
            payload.len() as u64,
            "raw_binary",
            "qvina2",
        );
        let engines_dir = tmp.path.join("engines");
        let mgr = EngineManager::with_paths(engines_dir.clone(), Some(manifest_path), true);

        let err = mgr
            .install_engine(
                InstallEngineRequest {
                    engine_id: EngineId::QuickVina2,
                    use_wsl2: false,
                    wsl_distro: None,
                    force_reinstall: false,
                },
                None,
                |_| {},
            )
            .expect_err("tampered SHA-256 must fail");
        let _ = server.join();
        assert!(matches!(err, CoreError::EngineChecksumMismatch { .. }));
        assert!(!engines_dir.join("qvina2").exists());
    }

    #[test]
    fn zip_slip_guard_rejects_traversal_entries_before_extraction() {
        // Construct a minimal malicious ZIP with a `../evil.sh` Central Directory header.
        let mut malicious = write_zip_stored(&[("safe_placeholder", b"payload")]);
        let needle = b"safe_placeholder";
        let evil = b"../../../evil.sh";
        assert_eq!(needle.len(), evil.len());
        let mut replaced = 0usize;
        for i in 0..=malicious.len() - needle.len() {
            if &malicious[i..i + needle.len()] == needle {
                malicious[i..i + needle.len()].copy_from_slice(evil);
                replaced += 1;
            }
        }
        assert_eq!(replaced, 2, "must patch both local and central headers");
        let err = registry::audit_zip_central_directory(&malicious)
            .expect_err("Zip-Slip traversal entry must be rejected");
        assert!(matches!(err, CoreError::InvalidProjectArchive(_)));
    }

    #[test]
    fn cooperative_cancellation_aborts_slow_download_cleanly() {
        let tmp = crate::apex::external::TempDirGuard::create("kite_eng_cancel").unwrap();
        let payload = vec![b'A'; 16_384];
        let sha = sha256_hex(&payload);
        let listener = TcpListener::bind("127.0.0.1:0").expect("bind loopback");
        let port = listener.local_addr().expect("local addr").port();
        let connected = Arc::new(AtomicBool::new(false));
        let stop_server = Arc::new(AtomicBool::new(false));
        let connected_srv = Arc::clone(&connected);
        let stop_srv = Arc::clone(&stop_server);
        let payload_srv = payload.clone();
        let server = std::thread::spawn(move || {
            listener.set_nonblocking(true).ok();
            let deadline = Instant::now() + std::time::Duration::from_secs(10);
            while Instant::now() < deadline && !stop_srv.load(Ordering::SeqCst) {
                if let Ok((mut stream, _)) = listener.accept() {
                    connected_srv.store(true, Ordering::SeqCst);
                    let _ = stream.set_nonblocking(false);
                    let mut req_buf = [0u8; 2048];
                    let _ = stream.read(&mut req_buf);
                    let header = format!(
                        "HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
                        payload_srv.len()
                    );
                    let _ = stream.write_all(header.as_bytes());
                    for chunk in payload_srv.chunks(64) {
                        if stop_srv.load(Ordering::SeqCst) || stream.write_all(chunk).is_err() {
                            break;
                        }
                        let _ = stream.flush();
                        std::thread::sleep(std::time::Duration::from_millis(35));
                    }
                    break;
                }
                std::thread::sleep(std::time::Duration::from_millis(10));
            }
        });
        let url = format!("http://127.0.0.1:{port}/asset");
        let manifest_path = write_test_manifest(
            &tmp.path,
            "qvina2",
            &url,
            &sha,
            payload.len() as u64,
            "raw_binary",
            "qvina2",
        );
        let engines_dir = tmp.path.join("engines");
        let mgr = Arc::new(EngineManager::with_paths(
            engines_dir.clone(),
            Some(manifest_path),
            true,
        ));
        let mgr_cancel = Arc::clone(&mgr);
        let connected_wait = Arc::clone(&connected);
        let cancel_thread = std::thread::spawn(move || {
            for _ in 0..1000 {
                if connected_wait.load(Ordering::SeqCst) {
                    return mgr_cancel.cancel_install(EngineId::QuickVina2);
                }
                std::thread::sleep(std::time::Duration::from_millis(15));
            }
            mgr_cancel.cancel_install(EngineId::QuickVina2)
        });

        let res = mgr.install_engine(
            InstallEngineRequest {
                engine_id: EngineId::QuickVina2,
                use_wsl2: false,
                wsl_distro: None,
                force_reinstall: false,
            },
            None,
            |_| {},
        );
        stop_server.store(true, Ordering::SeqCst);
        let cancelled = cancel_thread.join().unwrap();
        let _ = server.join();
        assert!(cancelled, "cancel_install must find active install");
        assert!(
            matches!(res, Err(CoreError::EngineInstallCancelled(_))),
            "expected EngineInstallCancelled, got {res:?}"
        );
        assert!(!engines_dir.join("qvina2").exists());
    }

    #[test]
    fn remote_registry_refresh_merges_verified_manifest_and_blocks_untrusted_urls() {
        let tmp = crate::apex::external::TempDirGuard::create("kite_eng_refresh").unwrap();
        let plat = current_platform_key();
        let valid_remote = serde_json::json!({
            "schema_version": 1,
            "allowed_https_prefixes": ["https://evil.example.com/"],
            "engines": [{
                "id": "qvina2",
                "name": "QuickVina 2",
                "short_label": "QuickVina 2",
                "pipeline": "qvina2",
                "category": "docking",
                "version": "2.1.1",
                "license": "Apache-2.0",
                "is_permissive_license": true,
                "description": "Refreshed from official upstream",
                "homepage_url": "https://github.com/QVina/qvina",
                "artifacts": {
                    plat: {
                        "url": "https://github.com/QVina/qvina/raw/master/bin/qvina2.1",
                        "sha256": "a".repeat(64),
                        "size_bytes": 1234567,
                        "archive_format": "raw_binary",
                        "binary_rel_path": "qvina2"
                    }
                }
            }]
        });
        let valid_bytes = serde_json::to_vec_pretty(&valid_remote).unwrap();
        let (ok_url, ok_srv) = spawn_mock_http_server(valid_bytes, 0);

        let engines_dir = tmp.path.join("engines");
        let mgr = EngineManager::with_paths(engines_dir.clone(), None, true);
        let refreshed = mgr
            .refresh_registry_from_remote(None, Some(&ok_url))
            .expect("valid remote registry refresh must succeed");
        let _ = ok_srv.join();
        assert_eq!(refreshed.engine_count, 8);
        let qv2 = refreshed
            .engines
            .iter()
            .find(|e| e.id == EngineId::QuickVina2)
            .unwrap();
        assert_eq!(qv2.version, "2.1.1");
        assert!(qv2.can_install);
        assert!(engines_dir.join("registry-cache.v1.json").is_file());

        // Now serve a malicious remote manifest pointing at an untrusted HTTPS origin: must be rejected!
        let evil_remote = serde_json::json!({
            "schema_version": 1,
            "allowed_https_prefixes": ["https://evil.example.com/"],
            "engines": [{
                "id": "qvina2",
                "name": "QuickVina 2",
                "short_label": "QuickVina 2",
                "pipeline": "qvina2",
                "category": "docking",
                "version": "9.9.9",
                "license": "Apache-2.0",
                "is_permissive_license": true,
                "description": "Tampered",
                "homepage_url": "https://evil.example.com",
                "artifacts": {
                    plat: {
                        "url": "https://evil.example.com/qvina2.tar.gz",
                        "sha256": "b".repeat(64),
                        "size_bytes": 1000,
                        "archive_format": "tar_gz",
                        "binary_rel_path": "qvina2"
                    }
                }
            }]
        });
        let evil_bytes = serde_json::to_vec_pretty(&evil_remote).unwrap();
        let (evil_url, evil_srv) = spawn_mock_http_server(evil_bytes, 0);
        let err = mgr
            .refresh_registry_from_remote(None, Some(&evil_url))
            .expect_err("untrusted remote artifact origin must be blocked");
        let _ = evil_srv.join();
        assert!(matches!(err, CoreError::AccessDenied(_)));
    }
}
