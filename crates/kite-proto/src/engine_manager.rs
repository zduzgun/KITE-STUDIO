//! Protocol contracts for the modular docking engine catalog and one-click installer.

use serde::{Deserialize, Serialize};

use crate::docking::ApexPipeline;

/// Canonical identifier for a managed or built-in docking / affinity engine.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub enum EngineId {
    #[serde(rename = "vina")]
    AutoDockVina,
    #[serde(rename = "qvina2")]
    QuickVina2,
    #[serde(rename = "qvina_w")]
    QuickVinaW,
    #[serde(rename = "smina")]
    Smina,
    #[serde(rename = "gnina_standalone")]
    GninaStandalone,
    #[serde(rename = "kite_apex")]
    KiteApex,
    #[serde(rename = "boltz2_affinity")]
    Boltz2Affinity,
    #[serde(rename = "autodock_gpu")]
    AutoDockGpu,
}

impl EngineId {
    /// Canonical snake_case string identifier used in manifest JSON, folders, and IPC.
    pub const fn as_str(self) -> &'static str {
        match self {
            Self::AutoDockVina => "vina",
            Self::QuickVina2 => "qvina2",
            Self::QuickVinaW => "qvina_w",
            Self::Smina => "smina",
            Self::GninaStandalone => "gnina_standalone",
            Self::KiteApex => "kite_apex",
            Self::Boltz2Affinity => "boltz2_affinity",
            Self::AutoDockGpu => "autodock_gpu",
        }
    }

    /// Maps an [`ApexPipeline`] to its owning managed [`EngineId`].
    pub const fn from_pipeline(pipeline: ApexPipeline) -> Self {
        match pipeline {
            ApexPipeline::Dock | ApexPipeline::DockNative | ApexPipeline::GninaOriginal => {
                Self::KiteApex
            }
            ApexPipeline::AutoDockVina => Self::AutoDockVina,
            ApexPipeline::QuickVina2 => Self::QuickVina2,
            ApexPipeline::QuickVinaW => Self::QuickVinaW,
            ApexPipeline::Smina => Self::Smina,
            ApexPipeline::GninaStandalone => Self::GninaStandalone,
            ApexPipeline::AutoDockGpu => Self::AutoDockGpu,
        }
    }

    /// Parses a string identifier into [`EngineId`].
    pub fn parse_id(raw: &str) -> Option<Self> {
        match raw.trim().to_ascii_lowercase().as_str() {
            "vina" | "autodock_vina" | "auto_dock_vina" => Some(Self::AutoDockVina),
            "qvina2" | "quickvina2" => Some(Self::QuickVina2),
            "qvina_w" | "qvina-w" | "quickvina_w" => Some(Self::QuickVinaW),
            "smina" => Some(Self::Smina),
            "gnina_standalone" | "gnina-standalone" | "gnina" => Some(Self::GninaStandalone),
            "kite_apex" | "kite-apex" | "kite" | "dock" | "dock_native" | "gnina_original" => {
                Some(Self::KiteApex)
            }
            "boltz2_affinity" | "boltz2-affinity" | "boltz2" | "kite_affinity" => {
                Some(Self::Boltz2Affinity)
            }
            "autodock_gpu" | "autodock-gpu" => Some(Self::AutoDockGpu),
            _ => None,
        }
    }

    /// All catalog engines in canonical display order.
    pub const fn all() -> &'static [Self] {
        &[
            Self::AutoDockVina,
            Self::QuickVina2,
            Self::QuickVinaW,
            Self::Smina,
            Self::GninaStandalone,
            Self::KiteApex,
            Self::Boltz2Affinity,
            Self::AutoDockGpu,
        ]
    }
}

impl std::fmt::Display for EngineId {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(self.as_str())
    }
}

/// Lifecycle and availability state of an engine on the current host.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EngineInstallState {
    Bundled,
    Installed,
    SystemPath,
    CustomPath,
    AvailableToInstall,
    AvailableViaWsl2,
    Wsl2Required,
    UnsupportedPlatform,
    ManualDownloadOnly,
    UpdateAvailable,
}

impl EngineInstallState {
    /// Returns `true` when the engine binary is currently ready to execute.
    pub const fn is_ready(self) -> bool {
        matches!(
            self,
            Self::Bundled
                | Self::Installed
                | Self::SystemPath
                | Self::CustomPath
                | Self::UpdateAvailable
        )
    }
}

/// Runtime execution mode for a resolved engine binary.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum EngineExecutionMode {
    #[default]
    Native,
    Wsl2,
    Unavailable,
}

/// Runtime data asset readiness for external engines requiring model/parameter files (e.g. KITE Apex Classic).
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct KiteApexRuntimeAssets {
    /// `true` for Classic KITE Apex binaries that load external MMFF94 + 3 GNINA ONNX models;
    /// `false` for self-contained binaries (`kite-apex-aff` / `kite-apex-plus-aff`) with embedded weights.
    pub requires_external_models: bool,
    pub mmff94_ready: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mmff94_path: Option<String>,
    pub cnn_models_found: usize,
    pub cnn_models_required: usize,
    pub cnn_models_ready: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub cnn_model_dir: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub missing_cnn_models: Vec<String>,
}

/// Request payload for linking or clearing a local KITE Apex ONNX models folder.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct SetKiteApexModelsRequest {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub models_dir: Option<String>,
}

/// Catalog entry combining pinned manifest metadata with live host discovery state.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EngineCatalogEntry {
    pub id: EngineId,
    pub name: String,
    pub short_label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pipeline: Option<ApexPipeline>,
    pub category: String,
    pub version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub installed_version: Option<String>,
    pub license: String,
    #[serde(default)]
    pub is_permissive_license: bool,
    pub description: String,
    pub homepage_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub citation: Option<String>,
    pub state: EngineInstallState,
    #[serde(default)]
    pub execution_mode: EngineExecutionMode,
    #[serde(default)]
    pub can_install: bool,
    #[serde(default)]
    pub can_uninstall: bool,
    #[serde(default)]
    pub requires_wsl2: bool,
    #[serde(default)]
    pub wsl2_available: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wsl2_distro: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub download_size_bytes: Option<u64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub download_url: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub resolved_binary_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub source: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub platform_note: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub alternative_engines: Vec<EngineId>,
    #[serde(default)]
    pub supports_gpu: bool,
    #[serde(default)]
    pub supports_cnn: bool,
    #[serde(default)]
    pub supports_batch: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub runtime_assets: Option<KiteApexRuntimeAssets>,
}

/// Live progress update emitted while installing a managed docking engine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EngineInstallProgressEvent {
    pub engine_id: EngineId,
    pub stage: String,
    pub percent: u8,
    #[serde(default)]
    pub bytes_downloaded: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub total_bytes: Option<u64>,
    pub message: String,
}

/// Request payload for one-click managed engine installation.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct InstallEngineRequest {
    pub engine_id: EngineId,
    #[serde(default)]
    pub use_wsl2: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub wsl_distro: Option<String>,
    #[serde(default)]
    pub force_reinstall: bool,
}

/// Request payload for uninstalling a user-managed engine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UninstallEngineRequest {
    pub engine_id: EngineId,
}

/// Request payload for setting or clearing a user-supplied binary override path.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SetEngineBinaryOverrideRequest {
    pub engine_id: EngineId,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_path: Option<String>,
}

/// Completion result returned after installing a managed engine.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EngineInstallResult {
    pub engine_id: EngineId,
    pub installed: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub binary_path: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sha256: Option<String>,
    #[serde(default)]
    pub execution_mode: EngineExecutionMode,
    #[serde(default)]
    pub elapsed_ms: u64,
    pub catalog_entry: EngineCatalogEntry,
}

/// Summary returned after refreshing the pinned engine registry from the remote release feed.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct EngineRegistryRefreshResult {
    pub source_url: String,
    pub manifest_sha256: String,
    pub updated_at_ms: u64,
    pub engine_count: usize,
    pub installable_count: usize,
    pub engines: Vec<EngineCatalogEntry>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_id_serde_and_pipeline_mapping_round_trip() {
        for &id in EngineId::all() {
            let encoded = serde_json::to_string(&id).expect("serialize EngineId");
            assert_eq!(encoded, format!("\"{}\"", id.as_str()));
            let decoded: EngineId = serde_json::from_str(&encoded).expect("deserialize EngineId");
            assert_eq!(decoded, id);
            assert_eq!(EngineId::parse_id(id.as_str()), Some(id));
        }

        assert_eq!(EngineId::from_pipeline(ApexPipeline::Dock), EngineId::KiteApex);
        assert_eq!(EngineId::from_pipeline(ApexPipeline::DockNative), EngineId::KiteApex);
        assert_eq!(EngineId::from_pipeline(ApexPipeline::GninaOriginal), EngineId::KiteApex);
        assert_eq!(EngineId::from_pipeline(ApexPipeline::AutoDockVina), EngineId::AutoDockVina);
        assert_eq!(EngineId::from_pipeline(ApexPipeline::QuickVina2), EngineId::QuickVina2);
        assert_eq!(EngineId::from_pipeline(ApexPipeline::QuickVinaW), EngineId::QuickVinaW);
        assert_eq!(EngineId::from_pipeline(ApexPipeline::Smina), EngineId::Smina);
        assert_eq!(
            EngineId::from_pipeline(ApexPipeline::GninaStandalone),
            EngineId::GninaStandalone
        );
        assert_eq!(EngineId::from_pipeline(ApexPipeline::AutoDockGpu), EngineId::AutoDockGpu);
    }

    #[test]
    fn install_state_ready_predicates_match_contract() {
        assert!(EngineInstallState::Bundled.is_ready());
        assert!(EngineInstallState::Installed.is_ready());
        assert!(EngineInstallState::SystemPath.is_ready());
        assert!(EngineInstallState::CustomPath.is_ready());
        assert!(EngineInstallState::UpdateAvailable.is_ready());
        assert!(!EngineInstallState::AvailableToInstall.is_ready());
        assert!(!EngineInstallState::AvailableViaWsl2.is_ready());
        assert!(!EngineInstallState::Wsl2Required.is_ready());
        assert!(!EngineInstallState::UnsupportedPlatform.is_ready());
        assert!(!EngineInstallState::ManualDownloadOnly.is_ready());
    }
}
