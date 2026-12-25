use std::collections::BTreeMap;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use kite_proto::{
    ApexPipeline, BatchDockingReport, BinaryFingerprint, DockingJobResult, DockingJobSpec,
    ReproducibilityGrade, RunManifest,
};

use crate::sha256::{sha256_hex, sha256_reader};
use crate::{current_epoch_ms, StudioCore};

type BinaryDigestCacheKey = (PathBuf, u128, u64);
static BIN_SHA256_CACHE: OnceLock<Mutex<BTreeMap<BinaryDigestCacheKey, (String, u64)>>> =
    OnceLock::new();

pub(crate) fn hash_json_sha256<T: serde::Serialize>(val: &T) -> String {
    serde_json::to_vec(val)
        .map(|bytes| sha256_hex(&bytes))
        .unwrap_or_default()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ComputeDeviceClass {
    Cpu,
    Gpu,
    Unknown,
}

fn classify_device_string(raw: &str) -> (ComputeDeviceClass, Option<String>) {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return (ComputeDeviceClass::Unknown, None);
    }
    let low = trimmed.to_ascii_lowercase();
    if low == "unknown" || low == "auto" || low == "none" || low == "n/a" {
        return (ComputeDeviceClass::Unknown, None);
    }
    if low == "cpu"
        || low.starts_with("cpu ")
        || low.starts_with("cpu(")
        || low.contains("cpu fallback")
    {
        return (ComputeDeviceClass::Cpu, Some(trimmed.to_string()));
    }
    if low.contains("cuda")
        || low.contains("gpu")
        || low.contains("nvidia")
        || low.contains("rtx")
        || low.contains("gtx")
        || low.contains("quadro")
        || low.contains("tesla")
        || low.contains("radeon")
        || low.contains("rocm")
        || low.contains("mps")
        || low.contains("metal")
        || low.contains("tensorrt")
        || low.contains("directml")
    {
        return (ComputeDeviceClass::Gpu, Some(trimmed.to_string()));
    }
    (ComputeDeviceClass::Unknown, Some(trimmed.to_string()))
}

fn resolve_docking_device(result: &DockingJobResult) -> (ComputeDeviceClass, String, Option<String>) {
    if matches!(
        result.pipeline,
        ApexPipeline::AutoDockVina
            | ApexPipeline::QuickVina2
            | ApexPipeline::QuickVinaW
            | ApexPipeline::Smina
            | ApexPipeline::DockNative
    ) {
        let label = if !result.compute_backend.trim().is_empty() {
            result.compute_backend.trim().to_string()
        } else {
            "cpu".to_string()
        };
        return (ComputeDeviceClass::Cpu, label, None);
    }

    let (cnn_class, cnn_label) = classify_device_string(&result.cnn_device);
    if cnn_class != ComputeDeviceClass::Unknown {
        let gpu_dev = (cnn_class == ComputeDeviceClass::Gpu).then(|| cnn_label.clone().unwrap());
        let label = if !result.compute_backend.trim().is_empty() {
            result.compute_backend.trim().to_string()
        } else {
            cnn_label.unwrap_or_else(|| "cpu".to_string())
        };
        return (cnn_class, label, gpu_dev);
    }

    let (be_class, be_label) = classify_device_string(&result.compute_backend);
    if be_class != ComputeDeviceClass::Unknown {
        let gpu_dev = (be_class == ComputeDeviceClass::Gpu).then(|| be_label.clone().unwrap());
        return (
            be_class,
            be_label.unwrap_or_else(|| "unknown".to_string()),
            gpu_dev,
        );
    }

    let fallback_label = cnn_label
        .or(be_label)
        .unwrap_or_else(|| "unknown".to_string());
    (ComputeDeviceClass::Unknown, fallback_label, None)
}

/// Computes a streaming SHA-256 [`BinaryFingerprint`] cached by `(canonical_path, mtime, bytes)`.
pub fn fingerprint_binary(
    role: &str,
    binary_path: &str,
    binary_version: &str,
    gpu_device: Option<&str>,
) -> BinaryFingerprint {
    fingerprint_binary_with_device(role, binary_path, binary_version, gpu_device, None)
}

/// Computes a streaming SHA-256 [`BinaryFingerprint`] with an explicit stage compute-device label.
pub fn fingerprint_binary_with_device(
    role: &str,
    binary_path: &str,
    binary_version: &str,
    gpu_device: Option<&str>,
    compute_device: Option<&str>,
) -> BinaryFingerprint {
    let trimmed_path = binary_path.trim();
    let (sha256, file_bytes) = if !trimmed_path.is_empty() {
        let p = Path::new(trimmed_path);
        if p.is_file() {
            if let (Ok(canon), Ok(meta)) = (fs::canonicalize(p), fs::metadata(p)) {
                let mtime_ns = meta
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                    .map(|d| d.as_nanos())
                    .unwrap_or(0);
                let len = meta.len();
                let key = (canon.clone(), mtime_ns, len);
                let cache = BIN_SHA256_CACHE.get_or_init(|| Mutex::new(BTreeMap::new()));
                let cached = cache.lock().ok().and_then(|g| g.get(&key).cloned());
                if let Some((digest, sz)) = cached {
                    (Some(digest), Some(sz))
                } else if let Ok(file) = File::open(&canon) {
                    if let Ok((digest, sz)) = sha256_reader(file) {
                        if let Ok(mut g) = cache.lock() {
                            g.insert(key, (digest.clone(), sz));
                        }
                        (Some(digest), Some(sz))
                    } else {
                        (None, Some(len))
                    }
                } else {
                    (None, Some(len))
                }
            } else {
                (None, None)
            }
        } else {
            (None, None)
        }
    } else {
        (None, None)
    };

    let clean_gpu = gpu_device
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);
    let clean_compute = compute_device
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .or_else(|| clean_gpu.clone());

    BinaryFingerprint {
        role: role.to_string(),
        binary_path: trimmed_path.to_string(),
        binary_version: binary_version.trim().to_string(),
        sha256,
        file_bytes,
        host_os: std::env::consts::OS.to_string(),
        host_arch: std::env::consts::ARCH.to_string(),
        gpu_device: clean_gpu,
        compute_device: clean_compute,
    }
}

pub(crate) fn receptor_sha256_for_complex(core: &StudioCore, complex_id: &str) -> String {
    if let Ok(reg) = core.registry().read() {
        if let Some(stored) = reg.get_receptor(complex_id) {
            return sha256_hex(stored.raw_text.as_bytes());
        }
    }
    if let Ok(path) = core.resolve_pdb_path(complex_id) {
        if let Ok(file) = File::open(path) {
            if let Ok((digest, _)) = sha256_reader(file) {
                return digest;
            }
        }
    }
    if let Ok(complex) = core.load_complex(complex_id) {
        return hash_json_sha256(&complex);
    }
    String::new()
}

pub(crate) fn ligand_sha256_for_spec(core: &StudioCore, ligand_id: Option<&str>) -> Option<String> {
    let lid = ligand_id.map(str::trim).filter(|s| !s.is_empty())?;
    let reg = core.registry().read().ok()?;
    let stored = reg.get_ligand(lid)?;
    Some(hash_json_sha256(stored))
}

/// Captures an immutable cryptographic [`RunManifest`] for a completed or rescored docking run.
pub fn build_run_manifest(
    core: &StudioCore,
    run_id: u32,
    spec: &DockingJobSpec,
    result: &DockingJobResult,
) -> RunManifest {
    let (dock_dev_class, dock_dev_label, dock_gpu_dev) = resolve_docking_device(result);

    let primary_fp = fingerprint_binary_with_device(
        "docking",
        &result.binary_path,
        &result.binary_version,
        dock_gpu_dev.as_deref(),
        Some(&dock_dev_label),
    );
    let has_pinned_primary = primary_fp.sha256.is_some();

    let mut binaries = vec![primary_fp];
    let mut affinity_dev_class: Option<ComputeDeviceClass> = None;
    let mut affinity_dev_label: Option<String> = None;
    if let Some(ref aff) = result.boltz2_affinity {
        let aff_path = aff.binary_path.as_deref().unwrap_or("").trim();
        let aff_ver = aff
            .binary_version
            .as_deref()
            .filter(|s| !s.trim().is_empty())
            .unwrap_or("boltz2-affinity");
        let (aff_class, aff_lbl) = classify_device_string(&aff.gpu_device);
        let aff_gpu = (aff_class == ComputeDeviceClass::Gpu)
            .then(|| aff_lbl.clone())
            .flatten();
        let stage_dev = aff_lbl.unwrap_or_else(|| "unknown".to_string());
        affinity_dev_class = Some(aff_class);
        affinity_dev_label = Some(stage_dev.clone());
        binaries.push(fingerprint_binary_with_device(
            "boltz2_affinity",
            aff_path,
            aff_ver,
            aff_gpu.as_deref(),
            Some(&stage_dev),
        ));
    }

    let reproducibility_grade = if !has_pinned_primary {
        ReproducibilityGrade::ExternalUnpinned
    } else if matches!(
        result.pipeline,
        ApexPipeline::AutoDockVina
            | ApexPipeline::QuickVina2
            | ApexPipeline::QuickVinaW
            | ApexPipeline::Smina
    ) && result.boltz2_affinity.is_none()
    {
        ReproducibilityGrade::ExactDeterministic
    } else {
        match (dock_dev_class, affinity_dev_class) {
            (ComputeDeviceClass::Gpu, _) => ReproducibilityGrade::GpuStochasticSeeded,
            (ComputeDeviceClass::Cpu, Some(ComputeDeviceClass::Gpu)) => {
                ReproducibilityGrade::MixedCpuGpuSeeded
            }
            (ComputeDeviceClass::Cpu, None | Some(ComputeDeviceClass::Cpu)) => {
                ReproducibilityGrade::CpuSeeded
            }
            (ComputeDeviceClass::Unknown, Some(ComputeDeviceClass::Gpu)) => {
                ReproducibilityGrade::GpuStochasticSeeded
            }
            _ => ReproducibilityGrade::UnknownDeviceSeeded,
        }
    };

    let seed_source = match result.pipeline {
        ApexPipeline::AutoDockVina
        | ApexPipeline::QuickVina2
        | ApexPipeline::QuickVinaW
        | ApexPipeline::Smina
        | ApexPipeline::GninaStandalone
        | ApexPipeline::AutoDockGpu => {
            if spec.seed > 0 && result.seed == spec.seed {
                "user_cli"
            } else {
                "engine_default"
            }
        }
        // Real KITE Apex / DockNative / GNINA-Original CLI binaries do not accept `--seed` on `dock`
        // and manage their own internal RNG seed (reported in `run.json`).
        ApexPipeline::Dock | ApexPipeline::DockNative | ApexPipeline::GninaOriginal => {
            "engine_default"
        }
    };

    let receptor_sha256 = receptor_sha256_for_complex(core, &result.complex_id);
    let ligand_sha256 = ligand_sha256_for_spec(
        core,
        result.ligand_id.as_deref().or(spec.ligand_id.as_deref()),
    );
    let prep_sha256 = hash_json_sha256(&spec.prep);
    let grid_box_sha256 = hash_json_sha256(&result.grid_box);
    let output_poses_sha256 = hash_json_sha256(&result.poses);

    RunManifest {
        manifest_version: kite_proto::KITE_RUN_MANIFEST_VERSION.to_string(),
        run_id,
        captured_at_ms: current_epoch_ms(),
        complex_id: result.complex_id.clone(),
        ligand_id: result.ligand_id.clone().or_else(|| spec.ligand_id.clone()),
        pipeline: result.pipeline,
        profile: result.profile,
        receptor_sha256,
        ligand_sha256,
        prep_sha256,
        grid_box_sha256,
        output_poses_sha256,
        requested_seed: Some(spec.seed),
        effective_seed: result.seed,
        seed_source: Some(seed_source.to_string()),
        docking_device: Some(dock_dev_label),
        affinity_device: affinity_dev_label,
        reproducibility_grade,
        binaries,
        input_prep_audit: result.input_prep_audit.clone(),
    }
}

pub(crate) fn build_batch_stage_fingerprints(
    core: &StudioCore,
    report: &BatchDockingReport,
) -> Vec<BinaryFingerprint> {
    let mut fps = vec![fingerprint_binary_with_device(
        "batch_stage_a",
        &report.binary_path,
        &report.binary_version,
        None,
        Some("cpu"),
    )];
    if report.boltz2_affinity_enabled {
        let caps_aff = crate::apex::discovery::resolve_affinity_binary_with_fallback(
            None,
            core.bundled_bin_dir(),
        )
        .ok();
        let aff_path = caps_aff
            .as_ref()
            .map(|b| crate::apex::external::clean_display_path(&b.path))
            .unwrap_or_default();
        let aff_ver = caps_aff
            .as_ref()
            .map(|b| b.version.clone())
            .unwrap_or_else(|| "boltz2-affinity".to_string());
        fps.push(fingerprint_binary_with_device(
            "batch_stage_b",
            &aff_path,
            &aff_ver,
            report.boltz2_gpu_device.as_deref(),
            report.boltz2_gpu_device.as_deref().or(Some("unknown")),
        ));
    }
    fps
}

#[cfg(test)]
mod tests {
    use super::*;
    use kite_proto::{AffinityMode, Boltz2AffinityRunSummary, KiteProfile};

    fn dummy_bin_file(name: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!(
            "kite_manifest_test_{}_{}",
            std::process::id(),
            current_epoch_ms()
        ));
        let _ = fs::create_dir_all(&dir);
        let p = dir.join(name);
        fs::write(&p, b"deterministic test binary payload").expect("write dummy bin");
        p
    }

    #[test]
    fn ks04_separates_cpu_gpu_mixed_and_unknown_devices() {
        let core = StudioCore::new(PathBuf::from("nonexistent_fixtures_dir"));
        let bin = dummy_bin_file("kite-test.exe");
        let bin_str = bin.display().to_string();

        let spec = DockingJobSpec {
            complex_id: "2HYY".to_string(),
            pipeline: ApexPipeline::Dock,
            profile: KiteProfile::Hop,
            seed: 42,
            ..Default::default()
        };

        // 1. Pure CPU docking/CNN (no Boltz-2 GPU stage) must NEVER be labeled GPU
        let res_cpu = DockingJobResult {
            complex_id: "2HYY".to_string(),
            pipeline: ApexPipeline::Dock,
            profile: KiteProfile::Hop,
            cnn_device: "cpu".to_string(),
            compute_backend: "cpu (25 CPU workers)".to_string(),
            binary_path: bin_str.clone(),
            binary_version: "kite-apex-plus-aff 1.0.0-alpha.4".to_string(),
            seed: 20261201,
            ..Default::default()
        };

        let rm_cpu = build_run_manifest(&core, 1, &spec, &res_cpu);
        assert_eq!(rm_cpu.reproducibility_grade, ReproducibilityGrade::CpuSeeded);
        assert_eq!(rm_cpu.docking_device.as_deref(), Some("cpu (25 CPU workers)"));
        assert_eq!(rm_cpu.affinity_device, None);
        assert_eq!(rm_cpu.requested_seed, Some(42));
        assert_eq!(rm_cpu.effective_seed, 20261201);
        assert_eq!(rm_cpu.seed_source.as_deref(), Some("engine_default"));
        assert_eq!(rm_cpu.binaries[0].gpu_device, None);
        assert_eq!(
            rm_cpu.binaries[0].compute_device.as_deref(),
            Some("cpu (25 CPU workers)")
        );

        // 2. CPU docking + Boltz-2 GPU rescore -> MixedCpuGpuSeeded with distinct per-stage devices
        let mut res_mixed = res_cpu.clone();
        res_mixed.boltz2_affinity = Some(Boltz2AffinityRunSummary {
            affinity_mode: AffinityMode::Hybrid,
            gpu_device: "NVIDIA GeForce RTX 4070 Laptop GPU".to_string(),
            binary_path: Some(bin_str.clone()),
            binary_version: Some("kite-apex-plus-aff 1.0.0-alpha.4".to_string()),
            ..Default::default()
        });
        let rm_mixed = build_run_manifest(&core, 2, &spec, &res_mixed);
        assert_eq!(
            rm_mixed.reproducibility_grade,
            ReproducibilityGrade::MixedCpuGpuSeeded
        );
        assert_eq!(rm_mixed.docking_device.as_deref(), Some("cpu (25 CPU workers)"));
        assert_eq!(
            rm_mixed.affinity_device.as_deref(),
            Some("NVIDIA GeForce RTX 4070 Laptop GPU")
        );
        assert_eq!(rm_mixed.binaries.len(), 2);
        assert_eq!(rm_mixed.binaries[0].gpu_device, None);
        assert_eq!(
            rm_mixed.binaries[1].gpu_device.as_deref(),
            Some("NVIDIA GeForce RTX 4070 Laptop GPU")
        );

        // 3. GPU docking/CNN -> GpuStochasticSeeded
        let mut res_gpu = res_cpu.clone();
        res_gpu.cnn_device = "cuda:0".to_string();
        res_gpu.compute_backend = "cuda:0".to_string();
        let rm_gpu = build_run_manifest(&core, 3, &spec, &res_gpu);
        assert_eq!(
            rm_gpu.reproducibility_grade,
            ReproducibilityGrade::GpuStochasticSeeded
        );
        assert_eq!(rm_gpu.docking_device.as_deref(), Some("cuda:0"));
        assert_eq!(rm_gpu.binaries[0].gpu_device.as_deref(), Some("cuda:0"));

        // 4. Unknown device -> UnknownDeviceSeeded (NEVER GPU!)
        let mut res_unknown = res_cpu.clone();
        res_unknown.cnn_device = String::new();
        res_unknown.compute_backend = String::new();
        let rm_unknown = build_run_manifest(&core, 4, &spec, &res_unknown);
        assert_eq!(
            rm_unknown.reproducibility_grade,
            ReproducibilityGrade::UnknownDeviceSeeded
        );
        assert_eq!(rm_unknown.docking_device.as_deref(), Some("unknown"));
        assert_eq!(rm_unknown.binaries[0].gpu_device, None);

        // 5. AutoDock Vina with user seed -> ExactDeterministic & seed_source=user_cli
        let mut vina_spec = spec.clone();
        vina_spec.pipeline = ApexPipeline::AutoDockVina;
        vina_spec.seed = 1337;
        let mut res_vina = res_cpu.clone();
        res_vina.pipeline = ApexPipeline::AutoDockVina;
        res_vina.seed = 1337;
        res_vina.cnn_device = String::new();
        res_vina.compute_backend = "cpu".to_string();
        let rm_vina = build_run_manifest(&core, 5, &vina_spec, &res_vina);
        assert_eq!(
            rm_vina.reproducibility_grade,
            ReproducibilityGrade::ExactDeterministic
        );
        assert_eq!(rm_vina.requested_seed, Some(1337));
        assert_eq!(rm_vina.effective_seed, 1337);
        assert_eq!(rm_vina.seed_source.as_deref(), Some("user_cli"));

        let _ = fs::remove_file(&bin);
        if let Some(p) = bin.parent() {
            let _ = fs::remove_dir(p);
        }
    }
}
