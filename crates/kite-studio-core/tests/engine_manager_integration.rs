#[cfg(unix)]
use std::fs;
#[cfg(unix)]
use std::path::Path;
use std::path::PathBuf;

use kite_proto::{ApexPipeline, DockingJobSpec, EngineId};
#[cfg(unix)]
use kite_proto::{
    BatchDockingSpec, BatchJobStatus, ExecutionConfig, LigandFormat, ScoringFunction,
    UploadLigandsRequest,
};
use kite_studio_core::StudioCore;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

#[cfg(unix)]
fn write_mock_vina_family_script(dir: &Path, name: &str, remark_style: &str) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let p = dir.join(name);
    let remark_line = if remark_style == "smina" {
        "REMARK minimizedAffinity -9.45"
    } else {
        "REMARK VINA RESULT:   -9.85      0.000      0.000"
    };
    let script = format!(
        r#"#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "{name} 2.1-mock"
  exit 0
fi
LIG=""
OUT=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --ligand) LIG="$2"; shift 2 ;;
    --out) OUT="$2"; shift 2 ;;
    *) shift ;;
  esac
done
printf "MODEL 1\n{remark_line}\n" > "$OUT"
cat "$LIG" >> "$OUT"
printf "\nENDMDL\n" >> "$OUT"
echo "***************************************************"
"#
    );
    fs::write(&p, script).expect("write mock script");
    fs::set_permissions(&p, fs::Permissions::from_mode(0o755)).expect("chmod +x");
    p
}

#[cfg(unix)]
fn write_mock_gnina_script(dir: &Path, name: &str) -> PathBuf {
    use std::os::unix::fs::PermissionsExt;
    let p = dir.join(name);
    let script = r#"#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "gnina v1.3-mock"
  exit 0
fi
LIG=""
OUT=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -l|--ligand) LIG="$2"; shift 2 ;;
    -o|--out) OUT="$2"; shift 2 ;;
    *) shift ;;
  esac
done
# Strip trailing $$$$ from input SDF and append GNINA CNN tags
python3 -c '
import sys
raw = open(sys.argv[1], "r").read()
body = raw.split("$$$$")[0].rstrip()
out = body + "\n> <minimizedAffinity>\n-8.60\n\n> <CNNscore>\n0.8842\n\n> <CNNaffinity>\n7.25\n\n$$$$\n"
open(sys.argv[2], "w").write(out)
' "$LIG" "$OUT"
echo "***************************************************"
"#;
    fs::write(&p, script).expect("write mock gnina script");
    fs::set_permissions(&p, fs::Permissions::from_mode(0o755)).expect("chmod +x");
    p
}

#[test]
fn docking_capabilities_includes_managed_engines_catalog() {
    let core = StudioCore::new(fixtures_dir());
    let caps = core.docking_capabilities();
    assert!(
        caps.managed_engines.len() >= 8,
        "expected at least 8 engines in catalog, got {}",
        caps.managed_engines.len()
    );
    for id in [
        EngineId::AutoDockVina,
        EngineId::QuickVina2,
        EngineId::QuickVinaW,
        EngineId::Smina,
        EngineId::GninaStandalone,
        EngineId::KiteApex,
        EngineId::Boltz2Affinity,
        EngineId::AutoDockGpu,
    ] {
        assert!(
            caps.managed_engines.iter().any(|e| e.id == id),
            "missing engine {id:?} in docking_capabilities().managed_engines"
        );
    }
}

#[cfg(unix)]
#[test]
fn vina_family_single_and_batch_docking_runs_with_qvina2_qvinaw_smina_and_gnina() {
    let core = StudioCore::new(fixtures_dir());
    let grid_box = core.auto_grid_box("2HYY", 4.0).expect("auto box");
    let tmp = std::env::temp_dir().join(format!(
        "kite_vina_family_it_{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).unwrap();

    // 1. QuickVina 2 single redocking
    let qvina2_bin = write_mock_vina_family_script(&tmp, "qvina2", "vina");
    let mut spec_qv2 = DockingJobSpec::with_defaults("2HYY", grid_box.clone());
    spec_qv2.pipeline = ApexPipeline::QuickVina2;
    spec_qv2.execution = ExecutionConfig {
        engine_bin_path: Some(qvina2_bin.display().to_string()),
        ..Default::default()
    };
    let res_qv2 = core
        .run_docking_job(spec_qv2)
        .expect("QuickVina 2 single docking");
    assert_eq!(res_qv2.pipeline, ApexPipeline::QuickVina2);
    assert_eq!(res_qv2.poses.len(), 1);
    assert_eq!(res_qv2.poses[0].source_engine, "qvina2");
    assert!((res_qv2.poses[0].affinity_kcal - (-9.85)).abs() < 0.01);

    // 2. QuickVina-W single redocking
    let qvinaw_bin = write_mock_vina_family_script(&tmp, "qvina-w", "vina");
    let mut spec_qvw = DockingJobSpec::with_defaults("2HYY", grid_box.clone());
    spec_qvw.pipeline = ApexPipeline::QuickVinaW;
    spec_qvw.execution = ExecutionConfig {
        engine_bin_path: Some(qvinaw_bin.display().to_string()),
        ..Default::default()
    };
    let res_qvw = core
        .run_docking_job(spec_qvw)
        .expect("QuickVina-W single docking");
    assert_eq!(res_qvw.pipeline, ApexPipeline::QuickVinaW);
    assert_eq!(res_qvw.poses[0].source_engine, "qvina_w");

    // 3. smina (Vinardo + REMARK minimizedAffinity)
    let smina_bin = write_mock_vina_family_script(&tmp, "smina", "smina");
    let mut spec_sm = DockingJobSpec::with_defaults("2HYY", grid_box.clone());
    spec_sm.pipeline = ApexPipeline::Smina;
    spec_sm.scoring.scoring_function = ScoringFunction::Vinardo;
    spec_sm.execution = ExecutionConfig {
        engine_bin_path: Some(smina_bin.display().to_string()),
        ..Default::default()
    };
    let res_sm = core.run_docking_job(spec_sm).expect("smina single docking");
    assert_eq!(res_sm.pipeline, ApexPipeline::Smina);
    assert_eq!(res_sm.poses[0].source_engine, "smina_vinardo");
    assert!((res_sm.poses[0].affinity_kcal - (-9.45)).abs() < 0.01);

    // 4. Standalone GNINA (SDF + CNNscore + CNNaffinity)
    let gnina_bin = write_mock_gnina_script(&tmp, "gnina");
    let mut spec_gn = DockingJobSpec::with_defaults("2HYY", grid_box.clone());
    spec_gn.pipeline = ApexPipeline::GninaStandalone;
    spec_gn.execution = ExecutionConfig {
        engine_bin_path: Some(gnina_bin.display().to_string()),
        ..Default::default()
    };
    let res_gn = core
        .run_docking_job(spec_gn)
        .expect("GNINA standalone single docking");
    assert_eq!(res_gn.pipeline, ApexPipeline::GninaStandalone);
    assert_eq!(res_gn.poses[0].source_engine, "gnina");
    assert_eq!(res_gn.poses[0].cnn_score, Some(0.8842));
    assert_eq!(res_gn.poses[0].cnn_affinity_pk, Some(7.25));
    assert_eq!(res_gn.poses[0].native_score, Some(-8.60));

    // 5. Batch screening with QuickVina 2
    let sample_sdf = "\
lig_ethanol
  KITE

  3  2  0  0  0  0  0  0  0  0999 V2000
   14.0000   16.0000   17.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   15.2000   16.0000   17.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   16.0000   16.9000   17.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  2  3  1  0  0  0  0
M  END
$$$$
";
    let uploaded = core
        .register_ligands(UploadLigandsRequest {
            filename: "test_lig.sdf".to_string(),
            format: Some(LigandFormat::Sdf),
            content: sample_sdf.to_string(),
        })
        .expect("upload ligand");
    let lig_ids: Vec<String> = uploaded
        .added
        .iter()
        .map(|l| l.ligand_id.clone())
        .collect();
    let batch_spec = BatchDockingSpec {
        complex_id: "2HYY".to_string(),
        ligand_ids: lig_ids,
        grid_box,
        pipeline: ApexPipeline::QuickVina2,
        execution: ExecutionConfig {
            engine_bin_path: Some(qvina2_bin.display().to_string()),
            ..Default::default()
        },
        ..Default::default()
    };
    let batch_report = core
        .run_batch_docking(batch_spec, |_| {})
        .expect("QuickVina 2 batch docking");
    assert_eq!(batch_report.status, BatchJobStatus::Completed);
    assert_eq!(batch_report.pipeline, ApexPipeline::QuickVina2);
    assert_eq!(batch_report.completed_ligands, 1);
    assert_eq!(batch_report.results[0].best_source_engine, "qvina2");

    let _ = fs::remove_dir_all(&tmp);
}

#[cfg(unix)]
#[test]
fn autodock_gpu_single_and_batch_docking_runs_with_autogrid4_and_dlg_parser() {
    use std::os::unix::fs::PermissionsExt;

    let core = StudioCore::new(fixtures_dir());
    let grid_box = core.auto_grid_box("2HYY", 4.0).expect("auto box");
    let tmp = std::env::temp_dir().join(format!(
        "kite_adgpu_it_{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&tmp);
    fs::create_dir_all(&tmp).unwrap();

    // Mock autogrid4: verifies GPF contains gridfld & npts, writes receptor.maps.fld
    let autogrid_bin = tmp.join("autogrid4");
    fs::write(
        &autogrid_bin,
        r##"#!/bin/sh
GPF=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    -p) GPF="$2"; shift 2 ;;
    *) shift ;;
  esac
done
grep -q "^npts " "$GPF" || { echo "missing npts in GPF" >&2; exit 2; }
grep -q "^gridfld receptor.maps.fld" "$GPF" || { echo "missing gridfld" >&2; exit 3; }
echo "# AVS field file" > receptor.maps.fld
"##,
    )
    .unwrap();
    fs::set_permissions(&autogrid_bin, fs::Permissions::from_mode(0o755)).unwrap();

    // Mock autodock_gpu: verifies --ffile, --devnum 2, --nrun 15 and writes 2-model .dlg
    let adgpu_bin = tmp.join("autodock_gpu_128wi");
    fs::write(
        &adgpu_bin,
        r#"#!/bin/sh
if [ "$1" = "--version" ]; then
  echo "AutoDock-GPU v1.6-mock"
  exit 0
fi
FFILE=""
LFILE=""
RESNAM=""
DEVNUM=""
NRUN=""
while [ "$#" -gt 0 ]; do
  case "$1" in
    --ffile) FFILE="$2"; shift 2 ;;
    --lfile) LFILE="$2"; shift 2 ;;
    --resnam) RESNAM="$2"; shift 2 ;;
    --devnum) DEVNUM="$2"; shift 2 ;;
    --nrun) NRUN="$2"; shift 2 ;;
    *) shift ;;
  esac
done
[ -f "$FFILE" ] || { echo "missing fld file $FFILE" >&2; exit 4; }
[ "$DEVNUM" = "2" ] || { echo "expected devnum=2 got $DEVNUM" >&2; exit 5; }
[ "$NRUN" = "15" ] || { echo "expected nrun=15 got $NRUN" >&2; exit 6; }
OUT="${RESNAM}.dlg"
{
  echo "DOCKED: MODEL        1"
  echo "DOCKED: USER    Estimated Free Energy of Binding    =   -8.20 kcal/mol"
  echo "DOCKED: USER        vdW + Hbond + desolv Energy     =   -9.10 kcal/mol"
  echo "DOCKED: USER        Electrostatic Energy            =   -0.59 kcal/mol"
  echo "DOCKED: USER    (3) Torsional Free Energy           =   +1.49 kcal/mol"
  sed 's/^/DOCKED: /' "$LFILE"
  echo "DOCKED: ENDMDL"
  echo "DOCKED: MODEL        2"
  echo "DOCKED: USER    Estimated Free Energy of Binding    =  -11.35 kcal/mol"
  echo "DOCKED: USER        vdW + Hbond + desolv Energy     =  -12.05 kcal/mol"
  echo "DOCKED: USER        Electrostatic Energy            =   -0.79 kcal/mol"
  echo "DOCKED: USER    (3) Torsional Free Energy           =   +1.49 kcal/mol"
  sed 's/^/DOCKED: /' "$LFILE"
  echo "DOCKED: ENDMDL"
} > "$OUT"
"#,
    )
    .unwrap();
    fs::set_permissions(&adgpu_bin, fs::Permissions::from_mode(0o755)).unwrap();

    // 1. Single-ligand AutoDock-GPU run
    let mut spec = DockingJobSpec::with_defaults("2HYY", grid_box.clone());
    spec.pipeline = ApexPipeline::AutoDockGpu;
    spec.runtime.gpu_device_index = Some(2);
    spec.runtime.autodock_nrun = Some(15);
    spec.runtime.autogrid_bin_path = Some(autogrid_bin.display().to_string());
    spec.execution = ExecutionConfig {
        engine_bin_path: Some(adgpu_bin.display().to_string()),
        ..Default::default()
    };

    let res = core
        .run_docking_job(spec)
        .expect("AutoDock-GPU single docking must succeed");
    assert_eq!(res.pipeline, ApexPipeline::AutoDockGpu);
    assert_eq!(res.poses.len(), 2);
    // Pose 1 must be the lowest free energy (-11.35 kcal/mol from MODEL 2)
    assert!((res.poses[0].affinity_kcal - (-11.35)).abs() < 0.01);
    assert_eq!(res.poses[0].source_engine, "autodock_gpu");
    let bd = res.poses[0].breakdown.expect("decomposed energy breakdown");
    assert!((bd.vdw_kcal - (-12.05)).abs() < 0.01);
    assert!((bd.electrostatic_kcal - (-0.79)).abs() < 0.01);
    assert!((bd.torsion_penalty - 1.49).abs() < 0.01);
    assert!(res.compute_backend.contains("Device #2"));
    assert!(res
        .artifacts
        .as_ref()
        .and_then(|a| a.pocket_text.as_deref())
        .is_some_and(|gpf| gpf.contains("gridfld receptor.maps.fld")));

    // 2. Batch screening with shared AutoGrid4 maps
    let sample_sdf = "\
lig_adgpu_batch
  KITE

  3  2  0  0  0  0  0  0  0  0999 V2000
   14.0000   16.0000   17.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   15.2000   16.0000   17.0000 C   0  0  0  0  0  0  0  0  0  0  0  0
   16.0000   16.9000   17.0000 O   0  0  0  0  0  0  0  0  0  0  0  0
  1  2  1  0  0  0  0
  2  3  1  0  0  0  0
M  END
$$$$
";
    let uploaded = core
        .register_ligands(UploadLigandsRequest {
            filename: "adgpu_batch.sdf".to_string(),
            format: Some(LigandFormat::Sdf),
            content: sample_sdf.to_string(),
        })
        .expect("upload batch ligand");
    let mut batch_spec = BatchDockingSpec {
        complex_id: "2HYY".to_string(),
        ligand_ids: uploaded.added.iter().map(|l| l.ligand_id.clone()).collect(),
        grid_box,
        pipeline: ApexPipeline::AutoDockGpu,
        execution: ExecutionConfig {
            engine_bin_path: Some(adgpu_bin.display().to_string()),
            ..Default::default()
        },
        ..Default::default()
    };
    batch_spec.runtime.gpu_device_index = Some(2);
    batch_spec.runtime.autodock_nrun = Some(15);
    batch_spec.runtime.autogrid_bin_path = Some(autogrid_bin.display().to_string());

    let batch_res = core
        .run_batch_docking(batch_spec, |_| {})
        .expect("AutoDock-GPU batch docking must succeed");
    assert_eq!(batch_res.status, BatchJobStatus::Completed);
    assert_eq!(batch_res.pipeline, ApexPipeline::AutoDockGpu);
    assert_eq!(batch_res.completed_ligands, 1);
    assert_eq!(batch_res.results[0].best_source_engine, "autodock_gpu");
    assert!((batch_res.results[0].best_affinity_kcal.unwrap() - (-11.35)).abs() < 0.01);

    let _ = fs::remove_dir_all(&tmp);
}

#[test]
#[ignore = "Live network test: downloads official pinned AutoDock Vina v1.2.7 for host OS, verifies SHA-256, installs into per-user engines dir, and executes live 2HYY docking"]
fn live_one_click_install_vina_v127_and_run_2hyy_docking() {
    use kite_proto::{EngineInstallState, InstallEngineRequest};

    let core = StudioCore::new(fixtures_dir());
    let mut progress_stages = Vec::new();
    let res = core
        .install_docking_engine(
            InstallEngineRequest {
                engine_id: EngineId::AutoDockVina,
                use_wsl2: false,
                wsl_distro: None,
                force_reinstall: true,
            },
            |ev| progress_stages.push((ev.stage, ev.percent)),
        )
        .expect("live one-click AutoDock Vina v1.2.7 install must succeed");

    assert!(res.installed);
    assert_eq!(res.catalog_entry.state, EngineInstallState::Installed);
    assert!(progress_stages.iter().any(|(s, _)| s == "downloading"));
    assert!(progress_stages.iter().any(|(s, _)| s == "verifying_sha256"));
    assert!(progress_stages
        .iter()
        .any(|(s, p)| s == "complete" && *p == 100));

    let caps = core.docking_capabilities();
    let vina_entry = caps
        .managed_engines
        .iter()
        .find(|e| e.id == EngineId::AutoDockVina)
        .expect("vina catalog entry");
    assert_eq!(vina_entry.state, EngineInstallState::Installed);
    assert!(vina_entry.resolved_binary_path.is_some());
    assert!(caps.resolved_vina_bin_path.is_some());

    let grid_box = core.auto_grid_box("2HYY", 4.0).expect("auto box");
    let mut spec = DockingJobSpec::with_defaults("2HYY", grid_box);
    spec.pipeline = ApexPipeline::AutoDockVina;
    spec.exhaustiveness = 2;
    spec.num_modes = 3;
    spec.seed = 42;
    let dock_res = core
        .run_docking_job(spec)
        .expect("live AutoDock Vina v1.2.7 docking on 2HYY must succeed");
    assert!(!dock_res.poses.is_empty());
    assert!(dock_res.poses[0].affinity_kcal < -5.0);
    println!(
        "[LIVE macOS] Installed {} -> {} | 2HYY top1={:.2} kcal/mol ({} poses, {} ms)",
        res.version.as_deref().unwrap_or("vina"),
        res.binary_path.as_deref().unwrap_or(""),
        dock_res.poses[0].affinity_kcal,
        dock_res.poses.len(),
        dock_res.elapsed_ms
    );
}

#[test]
#[ignore = "Live network test: refreshes engine-registry.v1.json from zduzgun/kite-engines, installs QuickVina 2.1 & QuickVina-W 1.2, verifies Universal Mach-O & zero Homebrew dylibs, and runs live 2HYY docking"]
fn live_refresh_remote_registry_and_install_qvina2_and_qvinaw_on_2hyy() {
    use kite_proto::{EngineInstallState, InstallEngineRequest};

    let core = StudioCore::new(fixtures_dir());
    let refresh = core
        .refresh_docking_engine_registry()
        .expect("live remote registry refresh from zduzgun/kite-engines must succeed");
    assert!(refresh
        .source_url
        .starts_with("https://github.com/zduzgun/kite-engines/releases/"));
    assert!(refresh.engine_count >= 8);
    let ready_or_installable = refresh
        .engines
        .iter()
        .filter(|e| e.can_install || e.state == EngineInstallState::Installed)
        .count();
    assert!(
        ready_or_installable >= 3,
        "expected >=3 installed-or-installable engines after refresh, got {ready_or_installable}"
    );

    for (engine_id, pipeline, label) in [
        (EngineId::QuickVina2, ApexPipeline::QuickVina2, "QuickVina 2.1"),
        (EngineId::QuickVinaW, ApexPipeline::QuickVinaW, "QuickVina-W 1.2"),
    ] {
        let entry_before = refresh
            .engines
            .iter()
            .find(|e| e.id == engine_id)
            .unwrap_or_else(|| panic!("missing {label} in refreshed catalog"));
        assert!(
            entry_before.download_size_bytes.is_some(),
            "{label} should have a pinned host artifact after remote refresh"
        );
        assert!(
            entry_before.can_install || entry_before.state == EngineInstallState::Installed,
            "{label} should be installable or installed after remote refresh, got state={:?}",
            entry_before.state
        );

        let mut stages = Vec::new();
        let install_res = core
            .install_docking_engine(
                InstallEngineRequest {
                    engine_id,
                    use_wsl2: false,
                    wsl_distro: None,
                    force_reinstall: true,
                },
                |ev| stages.push((ev.stage, ev.percent)),
            )
            .unwrap_or_else(|e| panic!("live install of {label} failed: {e}"));

        assert!(install_res.installed);
        assert_eq!(install_res.catalog_entry.state, EngineInstallState::Installed);
        assert!(stages.iter().any(|(s, _)| s == "downloading"));
        assert!(stages.iter().any(|(s, _)| s == "verifying_sha256"));
        assert!(stages.iter().any(|(s, p)| s == "complete" && *p == 100));

        let bin_path = install_res
            .binary_path
            .as_deref()
            .expect("installed binary path");

        #[cfg(target_os = "macos")]
        {
            let lipo_out = std::process::Command::new("lipo")
                .args(["-archs", bin_path])
                .output()
                .expect("lipo -archs");
            assert!(lipo_out.status.success());
            let archs = String::from_utf8_lossy(&lipo_out.stdout);
            assert!(
                archs.contains("arm64") && archs.contains("x86_64"),
                "expected Universal arm64+x86_64 Mach-O for {label}, got: {archs}"
            );

            let otool_out = std::process::Command::new("otool")
                .args(["-L", bin_path])
                .output()
                .expect("otool -L");
            assert!(otool_out.status.success());
            let deps = String::from_utf8_lossy(&otool_out.stdout);
            assert!(
                !deps.contains("/opt/homebrew")
                    && !deps.contains("/usr/local")
                    && !deps.contains("libboost"),
                "{label} has non-portable dynamic dependencies:\n{deps}"
            );
        }

        let grid_box = core.auto_grid_box("2HYY", 4.0).expect("auto box");
        let mut spec = DockingJobSpec::with_defaults("2HYY", grid_box);
        spec.pipeline = pipeline;
        spec.exhaustiveness = 2;
        spec.num_modes = 3;
        spec.seed = 42;
        let dock_res = core
            .run_docking_job(spec)
            .unwrap_or_else(|e| panic!("live {label} docking on 2HYY failed: {e:?}"));
        assert!(!dock_res.poses.is_empty());
        assert!(
            dock_res.poses[0].affinity_kcal < -5.0,
            "expected realistic binding score < -5.0 kcal/mol for {label}, got {}",
            dock_res.poses[0].affinity_kcal
        );
        println!(
            "[LIVE macOS] {label} -> {} | 2HYY top1={:.2} kcal/mol ({} poses, {} ms)",
            bin_path,
            dock_res.poses[0].affinity_kcal,
            dock_res.poses.len(),
            dock_res.elapsed_ms
        );
    }
}

#[cfg(all(target_os = "macos", target_arch = "aarch64"))]
#[test]
#[ignore = "Live network test: refreshes engine-registry.v1.json from zduzgun/kite-engines (v2026.12.26), one-click installs Apple Silicon Metal Boltz-2 GPU Affinity (kite-affinity + sidecar .kaff) into an isolated directory, verifies SHA-256/signature/zero non-system dylibs, and runs live Metal doctor"]
fn live_one_click_install_apple_silicon_metal_boltz2_affinity_and_verify() {
    use kite_proto::{EngineInstallState, InstallEngineRequest};

    let core = StudioCore::new(fixtures_dir());
    let refresh = core
        .refresh_docking_engine_registry()
        .expect("live remote registry refresh from zduzgun/kite-engines must succeed");
    assert!(refresh
        .source_url
        .starts_with("https://github.com/zduzgun/kite-engines/releases/"));

    let aff_before = refresh
        .engines
        .iter()
        .find(|e| e.id == EngineId::Boltz2Affinity)
        .expect("missing boltz2_affinity in refreshed catalog");
    assert!(
        aff_before.download_size_bytes.unwrap_or(0) > 200_000_000,
        "expected Apple Silicon Metal Boltz-2 Affinity bundle (>200 MB), got {:?}",
        aff_before.download_size_bytes
    );

    let apex_before = refresh
        .engines
        .iter()
        .find(|e| e.id == EngineId::KiteApex)
        .expect("missing kite_apex in refreshed catalog");
    assert!(
        apex_before.download_size_bytes.unwrap_or(0) > 500_000_000,
        "expected Apple Silicon Metal KITE Apex+ bundle (>500 MB), got {:?}",
        apex_before.download_size_bytes
    );

    let mut stages = Vec::new();
    let install_res = core
        .install_docking_engine(
            InstallEngineRequest {
                engine_id: EngineId::Boltz2Affinity,
                use_wsl2: false,
                wsl_distro: None,
                force_reinstall: true,
            },
            |ev| stages.push((ev.stage, ev.percent)),
        )
        .expect("live one-click install of Apple Silicon Metal boltz2_affinity must succeed");

    assert!(install_res.installed);
    assert_eq!(
        install_res.catalog_entry.state,
        EngineInstallState::Installed
    );
    assert!(stages.iter().any(|(s, _)| s == "downloading"));
    assert!(stages.iter().any(|(s, _)| s == "verifying_sha256"));
    assert!(stages.iter().any(|(s, p)| s == "complete" && *p == 100));

    let bin_path = install_res
        .binary_path
        .as_deref()
        .expect("installed kite-affinity binary path");
    let sidecar_kaff = std::path::Path::new(bin_path)
        .parent()
        .expect("binary parent dir")
        .join("kite-affinity.kaff");
    assert!(
        sidecar_kaff.is_file(),
        "expected sidecar MIT weights at {}",
        sidecar_kaff.display()
    );

    let lipo_out = std::process::Command::new("lipo")
        .args(["-archs", bin_path])
        .output()
        .expect("lipo -archs");
    assert!(lipo_out.status.success());
    assert!(String::from_utf8_lossy(&lipo_out.stdout).contains("arm64"));

    let cs_out = std::process::Command::new("codesign")
        .args(["--verify", "--strict", bin_path])
        .output()
        .expect("codesign --verify");
    assert!(
        cs_out.status.success(),
        "codesign verify failed: {}",
        String::from_utf8_lossy(&cs_out.stderr)
    );

    let otool_out = std::process::Command::new("otool")
        .args(["-L", bin_path])
        .output()
        .expect("otool -L");
    assert!(otool_out.status.success());
    let deps = String::from_utf8_lossy(&otool_out.stdout);
    assert!(
        !deps.contains("/opt/homebrew") && !deps.contains("/usr/local"),
        "non-portable dynamic dependency detected:\n{deps}"
    );

    let doctor_out = std::process::Command::new(bin_path)
        .arg("doctor")
        .output()
        .expect("kite-affinity doctor");
    assert!(
        doctor_out.status.success(),
        "kite-affinity doctor failed: {}",
        String::from_utf8_lossy(&doctor_out.stderr)
    );
    let doctor_json: serde_json::Value =
        serde_json::from_slice(&doctor_out.stdout).expect("valid doctor JSON");
    assert_eq!(doctor_json["status"].as_str(), Some("ok"));
    let device = doctor_json["device"].as_str().unwrap_or("");
    assert!(
        device.contains("Metal"),
        "expected Apple Silicon Metal GPU device, got: {device}"
    );
    println!(
        "[LIVE macOS Metal One-Click] kite-affinity -> {} | device={} | cold_ready_s={}",
        bin_path,
        device,
        doctor_json["cold_ready_s"]
    );
}
