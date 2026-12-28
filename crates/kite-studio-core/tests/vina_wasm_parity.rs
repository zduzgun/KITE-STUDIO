// SPDX-License-Identifier: Apache-2.0
//! Head-to-head scientific validation of KITE Studio's Pure-Rust WASM AutoDock Vina / Vinardo
//! docking engine (`vina_wasm.rs`) against official AutoDock Vina v1.2.7 (when installed locally).

use std::path::PathBuf;

use kite_proto::{
    ApexPipeline, DockingJobSpec, ExecutionConfig, ScoringConfig, ScoringFunction,
};
use kite_studio_core::apex::vina::discover_vina_binaries;
use kite_studio_core::apex::vina_wasm::{run_wasm_vina_docking, score_input_pose_only};
use kite_studio_core::StudioCore;

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

fn find_local_official_vina() -> Option<PathBuf> {
    if let Some(found) = discover_vina_binaries(None).into_iter().next() {
        return Some(PathBuf::from(found.path));
    }
    if let Ok(home) = std::env::var("HOME") {
        let mac_candidate = PathBuf::from(home)
            .join("Library/Application Support/KITE-STUDIO/engines/vina/vina");
        if mac_candidate.is_file() {
            return Some(mac_candidate);
        }
    }
    None
}

#[test]
fn pure_rust_vina_and_vinardo_dock_3htb_and_2hyy_accurately() {
    let core = StudioCore::new(fixtures_dir());
    let official_vina = find_local_official_vina();

    for (cid, max_rmsd_top, min_affinity) in [("3HTB", 2.0_f32, -5.5_f32), ("2HYY", 2.5_f32, -9.0_f32)] {
        let grid_box = core.auto_grid_box(cid, 4.0).expect("autobox");
        for sf in [ScoringFunction::VinaEmpirical, ScoringFunction::Vinardo] {
            let spec = DockingJobSpec {
                complex_id: cid.to_string(),
                grid_box: grid_box.clone(),
                pipeline: ApexPipeline::AutoDockVina,
                scoring: ScoringConfig {
                    scoring_function: sf,
                    ..Default::default()
                },
                exhaustiveness: 8,
                num_modes: 9,
                seed: 42,
                ..Default::default()
            };

            let (cry_aff, cry_inter, cry_intra, tors) =
                score_input_pose_only(&core, &spec).expect("score_input_pose_only");
            let wasm_res = run_wasm_vina_docking(&core, spec.clone()).expect("wasm docking");
            let top1 = &wasm_res.poses[0];
            let best_rmsd = wasm_res
                .best_crystal_rmsd_angstrom
                .expect("crystal_rmsd populated");

            println!(
                "[{cid} | {sf:?}] crystal_score={cry_aff:.3} (inter={cry_inter:.3}, intra={cry_intra:.3}, tors={tors}) | wasm_top1={:.3} kcal/mol, top1_rmsd={:.3} A, best_rmsd={best_rmsd:.3} A, time={} ms",
                top1.affinity_kcal,
                top1.crystal_rmsd_angstrom.unwrap_or(99.0),
                wasm_res.elapsed_ms
            );

            assert!(
                top1.affinity_kcal <= min_affinity,
                "{cid} {sf:?}: expected top1 <= {min_affinity}, got {}",
                top1.affinity_kcal
            );
            assert!(
                best_rmsd <= max_rmsd_top,
                "{cid} {sf:?}: expected best redocking RMSD <= {max_rmsd_top} A, got {best_rmsd:.3} A"
            );

            // Optional head-to-head comparison against local official AutoDock Vina v1.2.7
            if let Some(ref vina_bin) = official_vina {
                let off_spec = DockingJobSpec {
                    execution: ExecutionConfig {
                        vina_bin_path: Some(vina_bin.display().to_string()),
                        ..Default::default()
                    },
                    ..spec
                };
                if let Ok(off_res) = core.run_docking_job(off_spec) {
                    let off_top1 = &off_res.poses[0];
                    let diff_kcal = (top1.affinity_kcal - off_top1.affinity_kcal).abs();
                    println!(
                        "   -> Official Vina 1.2.7: top1={:.3} kcal/mol, best_rmsd={:.3} A, |Δscore|={diff_kcal:.3} kcal/mol",
                        off_top1.affinity_kcal,
                        off_res.best_crystal_rmsd_angstrom.unwrap_or(99.0),
                    );
                    assert!(
                        diff_kcal <= 1.2,
                        "{cid} {sf:?}: Pure-Rust WASM ({:.3}) drifted > 1.2 kcal/mol from official Vina 1.2.7 ({:.3})",
                        top1.affinity_kcal,
                        off_top1.affinity_kcal
                    );
                }
            }
        }
    }
}
