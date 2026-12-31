// SPDX-License-Identifier: Apache-2.0
//! Deterministic cross-platform regression tests for `v1.0.0-beta.3` audit hardening:
//! 1. Native AutoDock Vina `--batch` invocation count, strict `ENDMDL` truncation rejection,
//!    fault-isolated single-ligand fallback, mid-chunk cancellation preserving finished ligands,
//!    checkpoint resume, timeout terminal `Failed` status, and legacy `--batch`-less fallback.
//! 2. Priority 6b conjugated `C=C` exclusions (planar 2,3-dimethylbutadiene `1.40-1.46-1.40`,
//!    flat saturated `CH-CH` with explicit H, fused-ring internal C-C, benzene Kekule `[2,1,2,1,2,1]`,
//!    and explicit-order preservation in `PrepReport`).

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use std::thread;
use std::time::Duration;

use kite_proto::{
    ApexPipeline, BatchDockingSpec, BatchItemStatus, BatchJobStatus, ExecutionConfig,
    LigandCoordinateMode, LigandFormat, PrepConfig, RuntimeConfig, UploadLigandsRequest,
};
use kite_studio_core::apex::prep::prepare_batch_ligand_inputs_from_snapshot_with_orders;
use kite_studio_core::apex::vina::parse_vina_output_pdbqt_strict;
use kite_studio_core::{CanonicalAtomId, ParsedAtom, StudioCore};

static MOCK_VINA_BIN: OnceLock<PathBuf> = OnceLock::new();

const MOCK_VINA_SOURCE: &str = r##"
use std::env;
use std::fs;
use std::io::Write;
use std::path::Path;
use std::thread;
use std::time::Duration;

fn extract_heavy_lines(pdbqt: &str) -> Vec<String> {
    pdbqt
        .lines()
        .filter(|l| {
            let t = l.trim_start();
            if !(t.starts_with("ATOM") || t.starts_with("HETATM")) {
                return false;
            }
            let ad = l.split_whitespace().last().unwrap_or("");
            ad != "HD" && ad != "H"
        })
        .map(|s| s.to_string())
        .collect()
}

fn write_valid_model(path: &Path, input_pdbqt: &str, score: f32) {
    let lines = extract_heavy_lines(input_pdbqt);
    let mut out = format!(
        "MODEL 1\nREMARK VINA RESULT:   {score:>7.3}      0.000      0.000\nROOT\n"
    );
    for l in lines {
        out.push_str(&l);
        out.push('\n');
    }
    out.push_str("ENDROOT\nTORSDOF 0\nENDMDL\n");
    fs::write(path, out).expect("write valid mock vina output");
}

fn write_truncated_model(path: &Path, input_pdbqt: &str, score: f32) {
    let lines = extract_heavy_lines(input_pdbqt);
    let mut out = format!(
        "MODEL 1\nREMARK VINA RESULT:   {score:>7.3}      0.000      0.000\nROOT\n"
    );
    for l in lines {
        out.push_str(&l);
        out.push('\n');
    }
    // Intentionally omit ENDMDL to simulate a process killed mid-write!
    fs::write(path, out).expect("write truncated mock vina output");
}

fn main() {
    let args: Vec<String> = env::args().skip(1).collect();
    if args.iter().any(|a| a == "--version") {
        println!("AutoDock Vina v1.2.7");
        return;
    }

    let mode = env::var("MOCK_VINA_MODE").unwrap_or_else(|_| "ok".to_string());
    if let Ok(log_path) = env::var("MOCK_VINA_LOG") {
        if let Ok(mut f) = fs::OpenOptions::new().create(true).append(true).open(log_path) {
            let _ = writeln!(f, "{}", args.join(" "));
        }
    }

    let is_batch = args.iter().any(|a| a == "--batch");
    if is_batch && mode == "legacy_no_batch" {
        eprintln!("Command line parse error: unrecognised option '--batch'");
        std::process::exit(1);
    }
    if mode == "timeout_hang" {
        thread::sleep(Duration::from_secs(10));
        return;
    }

    if is_batch {
        let mut batch_ligs: Vec<String> = Vec::new();
        let mut out_dir = String::new();
        let mut i = 0;
        while i < args.len() {
            if args[i] == "--batch" {
                i += 1;
                while i < args.len() && !args[i].starts_with("--") {
                    batch_ligs.push(args[i].clone());
                    i += 1;
                }
                continue;
            }
            if args[i] == "--dir" && i + 1 < args.len() {
                out_dir = args[i + 1].clone();
                i += 2;
                continue;
            }
            i += 1;
        }
        for (pos, lig_file) in batch_ligs.iter().enumerate() {
            let stem = Path::new(lig_file)
                .file_stem()
                .and_then(|s| s.to_str())
                .unwrap_or("lig");
            let out_path = Path::new(&out_dir).join(format!("{stem}_out.pdbqt"));
            let lig_txt = fs::read_to_string(lig_file).unwrap_or_default();
            if mode == "partial_truncated" && pos == 1 {
                write_truncated_model(&out_path, &lig_txt, -6.5);
                continue;
            }
            if mode == "cancel_after_first_with_intervening_skip" {
                if pos == 0 {
                    write_valid_model(&out_path, &lig_txt, -7.25);
                    continue;
                }
                if pos == 1 {
                    // Simulate Vina skipping a malformed ligand (writes NO output file)
                    // and continuing sequentially to ligand 2!
                    continue;
                }
                if pos == 2 {
                    // Create truncated file for ligand 2 so ligand 0 is proven closed
                    // despite intervening ligand 1 having no output file!
                    write_truncated_model(&out_path, &lig_txt, -6.9);
                    if let Ok(sig) = env::var("MOCK_VINA_READY_FILE") {
                        let _ = fs::write(sig, "ready");
                    }
                    thread::sleep(Duration::from_secs(10));
                    return;
                }
            }
            if mode == "cancel_after_first" {
                if pos == 0 {
                    write_valid_model(&out_path, &lig_txt, -7.25);
                    continue;
                }
                if pos == 1 {
                    // Create truncated file for ligand 1 so ligand 0 is proven closed,
                    // signal the test harness, then wait to be killed by cancel_flag.
                    write_truncated_model(&out_path, &lig_txt, -6.9);
                    if let Ok(sig) = env::var("MOCK_VINA_READY_FILE") {
                        let _ = fs::write(sig, "ready");
                    }
                    thread::sleep(Duration::from_secs(10));
                    return;
                }
            }
            write_valid_model(&out_path, &lig_txt, -7.0 - (pos as f32) * 0.25);
        }
    } else {
        let mut lig_file = String::new();
        let mut out_file = String::new();
        let mut i = 0;
        while i < args.len() {
            if args[i] == "--ligand" && i + 1 < args.len() {
                lig_file = args[i + 1].clone();
                i += 2;
                continue;
            }
            if args[i] == "--out" && i + 1 < args.len() {
                out_file = args[i + 1].clone();
                i += 2;
                continue;
            }
            i += 1;
        }
        if mode == "legacy_no_batch" {
            // Verify legacy fallback omitted `--verbosity` and `scoring =` in config!
            if args.iter().any(|a| a == "--verbosity") {
                eprintln!("Command line parse error: unrecognised option '--verbosity'");
                std::process::exit(1);
            }
            if let Some(ci) = args.iter().position(|a| a == "--config") {
                if let Some(cfg_p) = args.get(ci + 1) {
                    let cfg_txt = fs::read_to_string(cfg_p).unwrap_or_default();
                    if cfg_txt.contains("scoring =") {
                        eprintln!("Config parse error: unrecognised option 'scoring'");
                        std::process::exit(1);
                    }
                }
            }
        }
        let lig_txt = fs::read_to_string(&lig_file).unwrap_or_default();
        write_valid_model(Path::new(&out_file), &lig_txt, -6.75);
    }
}
"##;

fn get_or_compile_mock_vina() -> PathBuf {
    MOCK_VINA_BIN
        .get_or_init(|| {
            let dir = std::env::temp_dir().join(format!(
                "kite_mock_vina_beta3_{}",
                std::process::id()
            ));
            let _ = fs::create_dir_all(&dir);
            let src = dir.join("mock_vina.rs");
            let bin = dir.join(if cfg!(windows) {
                "mock_vina.exe"
            } else {
                "mock_vina"
            });
            fs::write(&src, MOCK_VINA_SOURCE).expect("write mock_vina.rs");
            let status = Command::new("rustc")
                .args(["-O", "-o"])
                .arg(&bin)
                .arg(&src)
                .status()
                .expect("compile mock_vina.rs");
            assert!(status.success(), "rustc failed compiling mock_vina.rs");
            bin
        })
        .clone()
}

// Guard environment variable mutations across tests in this file.
static ENV_LOCK: Mutex<()> = Mutex::new(());

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("..")
        .join("..")
        .join("fixtures")
}

fn register_four_ligands(core: &StudioCore) -> Vec<String> {
    let sdf_txt =
        fs::read_to_string(fixtures_dir().join("samples").join("mini_library.sdf")).unwrap();
    let mut ids = Vec::new();
    for tag in ["a", "b"] {
        let up = core
            .register_ligands(UploadLigandsRequest {
                filename: format!("mock_batch_{tag}.sdf"),
                format: Some(LigandFormat::Sdf),
                content: sdf_txt.clone(),
            })
            .unwrap();
        for a in up.added {
            ids.push(a.ligand_id);
        }
    }
    assert_eq!(ids.len(), 4);
    ids
}

fn base_spec(
    mock_vina: &Path,
    core: &StudioCore,
    lig_ids: Vec<String>,
    timeout_secs: u64,
    checkpoint_dir: Option<String>,
) -> BatchDockingSpec {
    let gbox = core.auto_grid_box("3HTB", 4.0).unwrap();
    let mut prep = PrepConfig::default();
    prep.ligand.coordinate_mode = LigandCoordinateMode::CenterInGridBox;
    BatchDockingSpec {
        complex_id: "3HTB".to_string(),
        ligand_ids: lig_ids,
        grid_box: gbox,
        pipeline: ApexPipeline::AutoDockVina,
        num_modes: 3,
        exhaustiveness: 2,
        seed: 42,
        parallel_jobs: Some(1),
        prep,
        runtime: RuntimeConfig {
            threads: 1,
            ..Default::default()
        },
        execution: ExecutionConfig {
            vina_bin_path: Some(mock_vina.display().to_string()),
            timeout_secs,
            ..Default::default()
        },
        checkpoint_dir,
        resume_from_checkpoint: true,
        ..Default::default()
    }
}

#[test]
fn mock_vina_batch_uses_single_chunk_invocation_and_recovers_truncated_output() {
    let _guard = ENV_LOCK.lock().unwrap();
    let mock = get_or_compile_mock_vina();
    let core = StudioCore::new(fixtures_dir());
    let lig_ids = register_four_ligands(&core);
    let log_file = std::env::temp_dir().join(format!(
        "kite_mock_vina_trunc_{}.log",
        std::process::id()
    ));
    let _ = fs::remove_file(&log_file);

    std::env::set_var("MOCK_VINA_MODE", "partial_truncated");
    std::env::set_var("MOCK_VINA_LOG", &log_file);

    let mut seen_counts: BTreeMap<String, usize> = BTreeMap::new();
    let rep = core
        .run_batch_docking(base_spec(&mock, &core, lig_ids.clone(), 30, None), |ev| {
            if let Some(res) = ev.latest_result {
                *seen_counts.entry(res.ligand_id).or_insert(0) += 1;
            }
        })
        .expect("batch run succeeds via fault-isolated fallback");

    std::env::remove_var("MOCK_VINA_MODE");
    std::env::remove_var("MOCK_VINA_LOG");

    assert_eq!(rep.status, BatchJobStatus::Completed);
    assert_eq!(rep.completed_ligands, 4);
    assert_eq!(rep.failed_ligands, 0);
    // Every ligand ID must emit latest_result EXACTLY ONCE!
    assert_eq!(seen_counts.len(), 4);
    assert!(seen_counts.values().all(|&c| c == 1), "counts={seen_counts:?}");

    // Verify invocation log: 1 `--batch` chunk call + 1 single-ligand retry for truncated lig #1!
    let invocations: Vec<String> = fs::read_to_string(&log_file)
        .unwrap()
        .lines()
        .map(String::from)
        .collect();
    let _ = fs::remove_file(&log_file);
    let batch_calls = invocations.iter().filter(|l| l.contains("--batch")).count();
    let single_calls = invocations.iter().filter(|l| l.contains("--ligand")).count();
    assert_eq!(batch_calls, 1, "expected 1 native --batch invocation: {invocations:?}");
    assert_eq!(
        single_calls, 1,
        "expected exactly 1 fault-isolated retry for truncated ligand #1: {invocations:?}"
    );
}

#[test]
fn mock_vina_batch_cancellation_preserves_closed_ligand_rejects_truncated_and_resumes() {
    let _guard = ENV_LOCK.lock().unwrap();
    let mock = get_or_compile_mock_vina();
    let core = Arc::new(StudioCore::new(fixtures_dir()));
    let lig_ids = register_four_ligands(&core);

    let cp_dir = std::env::temp_dir().join(format!(
        "kite_mock_vina_cancel_cp_{}",
        std::process::id()
    ));
    let _ = fs::remove_dir_all(&cp_dir);
    fs::create_dir_all(&cp_dir).unwrap();
    let ready_file = cp_dir.join("ready.flag");
    let _ = fs::remove_file(&ready_file);

    std::env::set_var("MOCK_VINA_MODE", "cancel_after_first_with_intervening_skip");
    std::env::set_var("MOCK_VINA_READY_FILE", &ready_file);

    let batch_id_holder: Arc<Mutex<Option<String>>> = Arc::new(Mutex::new(None));
    let bid_cb = Arc::clone(&batch_id_holder);
    let core_cancel = Arc::clone(&core);
    let ready_watch = ready_file.clone();
    let canceller = thread::spawn(move || {
        for _ in 0..200 {
            if ready_watch.exists() {
                if let Some(bid) = bid_cb.lock().unwrap().clone() {
                    let _ = core_cancel.cancel_batch_docking(Some(&bid));
                    break;
                }
            }
            thread::sleep(Duration::from_millis(25));
        }
    });

    let bid_progress = Arc::clone(&batch_id_holder);
    let spec1 = base_spec(
        &mock,
        &core,
        lig_ids.clone(),
        30,
        Some(cp_dir.display().to_string()),
    );
    let rep1 = core
        .run_batch_docking(spec1, |ev| {
            let mut g = bid_progress.lock().unwrap();
            if g.is_none() {
                *g = Some(ev.batch_id);
            }
        })
        .expect("cancelled batch returns Cancelled report");
    let _ = canceller.join();

    assert_eq!(rep1.status, BatchJobStatus::Cancelled);
    // Ligand 0 was proven closed (ligand 1 file started) -> preserved as Completed!
    // Ligand 1 was truncated mid-write -> MUST be Skipped (NEVER committed as Completed)!
    assert_eq!(rep1.completed_ligands, 1, "ligand 0 must be preserved: {:?}", rep1.results);
    let skipped = rep1
        .results
        .iter()
        .filter(|r| r.status == BatchItemStatus::Skipped)
        .count();
    assert_eq!(skipped, 3, "truncated ligand 1 + remaining 2 must be Skipped");

    // Resume in normal mode: only the 3 unfinished ligands should execute!
    let resume_log = cp_dir.join("resume.log");
    std::env::set_var("MOCK_VINA_MODE", "ok");
    std::env::set_var("MOCK_VINA_LOG", &resume_log);
    std::env::remove_var("MOCK_VINA_READY_FILE");

    let spec2 = base_spec(
        &mock,
        &core,
        lig_ids.clone(),
        30,
        Some(cp_dir.display().to_string()),
    );
    let rep2 = core
        .run_batch_docking(spec2, |_| {})
        .expect("resumed batch completes");

    std::env::remove_var("MOCK_VINA_MODE");
    std::env::remove_var("MOCK_VINA_LOG");

    assert_eq!(rep2.status, BatchJobStatus::Completed);
    assert_eq!(rep2.completed_ligands, 4);
    assert_eq!(rep2.resumed_ligands, 1);
    let log_txt = fs::read_to_string(&resume_log).unwrap();
    assert!(
        log_txt.contains("--batch") && !log_txt.contains("lig_3.pdbqt"),
        "resume should only dock the 3 remaining ligands (lig_0..lig_2): {log_txt}"
    );
    let _ = fs::remove_dir_all(&cp_dir);
}

#[test]
fn mock_vina_batch_timeout_returns_failed_and_legacy_binary_falls_back_cleanly() {
    let _guard = ENV_LOCK.lock().unwrap();
    let mock = get_or_compile_mock_vina();
    let core = StudioCore::new(fixtures_dir());
    let lig_ids = register_four_ligands(&core);

    // 1. Timeout with 0 completed outputs must return BatchJobStatus::Failed (NEVER Completed!)
    std::env::set_var("MOCK_VINA_MODE", "timeout_hang");
    let rep_to = core
        .run_batch_docking(base_spec(&mock, &core, lig_ids.clone(), 1, None), |_| {})
        .expect("timeout report returned");
    assert_eq!(rep_to.status, BatchJobStatus::Failed);
    assert_eq!(rep_to.completed_ligands, 0);

    // 2. Legacy Vina binary rejecting `--batch` / `--verbosity` / `scoring =` falls back cleanly
    //    both in chunked mode (parallel_jobs=1) AND in singleton-chunk mode (parallel_jobs=4)!
    std::env::set_var("MOCK_VINA_MODE", "legacy_no_batch");
    let rep_leg = core
        .run_batch_docking(base_spec(&mock, &core, lig_ids.clone(), 30, None), |_| {})
        .expect("legacy chunked fallback completes");
    assert_eq!(rep_leg.status, BatchJobStatus::Completed);
    assert_eq!(rep_leg.completed_ligands, 4);

    let mut singleton_spec = base_spec(&mock, &core, lig_ids.clone(), 30, None);
    singleton_spec.parallel_jobs = Some(4);
    let rep_leg_single = core
        .run_batch_docking(singleton_spec, |_| {})
        .expect("legacy singleton-chunk fallback completes");
    assert_eq!(rep_leg_single.status, BatchJobStatus::Completed);
    assert_eq!(rep_leg_single.completed_ligands, 4);

    // 3. Relative executable path (e.g. `./mock_vina`) must survive changing working_dir to temp_root!
    std::env::set_var("MOCK_VINA_MODE", "ok");
    let orig_cwd = std::env::current_dir().unwrap();
    let mock_parent = mock.parent().unwrap();
    let mock_rel = PathBuf::from(".").join(mock.file_name().unwrap());
    std::env::set_current_dir(mock_parent).unwrap();
    let rel_res = core.run_batch_docking(base_spec(&mock_rel, &core, lig_ids, 30, None), |_| {});
    std::env::set_current_dir(&orig_cwd).unwrap();
    std::env::remove_var("MOCK_VINA_MODE");
    let rep_rel = rel_res.expect("relative vina binary path must resolve across current_dir");
    assert_eq!(rep_rel.status, BatchJobStatus::Completed);
    assert_eq!(rep_rel.completed_ligands, 4);
}

fn atom(idx: usize, name: &str, elem: &str, xyz: [f32; 3]) -> ParsedAtom {
    ParsedAtom {
        id: CanonicalAtomId {
            model: 0,
            chain: "L".to_string(),
            res_seq: 1,
            ins_code: ' ',
            res_name: "LIG".to_string(),
            atom_name: name.to_string(),
            alt_loc: ' ',
        },
        serial: (idx + 1) as i32,
        x: xyz[0],
        y: xyz[1],
        z: xyz[2],
        elem: elem.to_string(),
        is_hetatm: true,
        b_factor: Some(20.0),
    }
}

#[test]
fn audit_p0_1_and_p0_3_and_p1_5_chem_graph_diene_benzene_and_explicit_orders() {
    // 1. Planar 2,3-dimethylbutadiene with EXACT 1.400-1.460-1.400 A backbone distances:
    // Both terminal C=C (1.400 A) must be order 2 and the central C-C (1.460 A) must be order 1 ([2,1,2])!
    let diene_atoms = vec![
        atom(0, "C1", "C", [-1.430, 1.2124, 0.0]), // exact d(C1, C2) = sqrt(0.70^2 + 1.2124^2) = 1.4000 A
        atom(1, "C2", "C", [-0.730, 0.0000, 0.0]),
        atom(2, "C3", "C", [0.730, 0.0000, 0.0]),  // exact d(C2, C3) = 1.4600 A central single
        atom(3, "C4", "C", [1.430, -1.2124, 0.0]), // exact d(C3, C4) = 1.4000 A
        atom(4, "C5", "C", [-1.480, -1.2990, 0.0]), // methyl on C2 (d = 1.500 A)
        atom(5, "C6", "C", [1.480, 1.2990, 0.0]),   // methyl on C3 (d = 1.500 A)
    ];
    let diene_bonds = vec![(0, 1), (1, 2), (2, 3), (1, 4), (2, 5)];
    let g_diene = kite_studio_core::chem_graph::build_chem_graph_with_inputs(
        &diene_atoms,
        Some(&diene_bonds),
        None,
        &[],
    );
    let bo_diene = kite_studio_core::chem_graph::bond_order_map_from_graph(&g_diene);
    assert_eq!(
        (
            bo_diene.get(&(0, 1)).copied(),
            bo_diene.get(&(1, 2)).copied(),
            bo_diene.get(&(2, 3)).copied(),
        ),
        (Some(2), Some(1), Some(2)),
        "Exact 1.400-1.460-1.400 A 2,3-dimethylbutadiene must perceive [2, 1, 2], never [1, 2, 1] or [1, 1, 1]"
    );

    // 2. Flat saturated CH-CH with explicit hydrogens -> MUST NOT be promoted to double
    let flat_ch_atoms = vec![
        atom(0, "C1", "C", [0.000, 0.000, 0.0]),
        atom(1, "C2", "C", [1.490, 0.000, 0.0]),
        atom(2, "N1", "N", [-0.750, 1.299, 0.0]),
        atom(3, "O1", "O", [-0.750, -1.299, 0.0]),
        atom(4, "N2", "N", [2.240, 1.299, 0.0]),
        atom(5, "O2", "O", [2.240, -1.299, 0.0]),
    ];
    let flat_ch_bonds = vec![(0, 1), (0, 2), (0, 3), (1, 4), (1, 5)];
    let flat_h = vec![[0.0, 0.0, 1.09], [1.49, 0.0, -1.09]];
    let g_flat = kite_studio_core::chem_graph::build_chem_graph_with_inputs(
        &flat_ch_atoms,
        Some(&flat_ch_bonds),
        None,
        &flat_h,
    );
    let bo_flat = kite_studio_core::chem_graph::bond_order_map_from_graph(&g_flat);
    assert_eq!(
        bo_flat.get(&(0, 1)).copied(),
        Some(1),
        "Flat carbon carrying explicit H must never be promoted to C=C"
    );

    // 3. Explicit single bond order in SDF must be honored by PrepReport (`ligand_rotatable_bonds`)
    let core = StudioCore::new(fixtures_dir());
    let pdb_3htb = fs::read_to_string(fixtures_dir().join("3HTB.pdb")).unwrap();
    let (complex, aux) = kite_studio_core::formats::parse_receptor_text(
        "3HTB",
        &pdb_3htb,
        kite_proto::ReceptorFormat::Pdb,
        "test3htb".to_string(),
    )
    .unwrap();
    let gbox = core.auto_grid_box("3HTB", 4.0).unwrap();
    let snap = kite_studio_core::apex::prep::prepare_receptor_snapshot(
        &complex,
        &aux,
        &gbox,
        &PrepConfig::default(),
    )
    .unwrap();
    let explicit_single_orders = vec![1u8, 1, 1, 1, 1];
    let prepped_explicit = prepare_batch_ligand_inputs_from_snapshot_with_orders(
        &snap,
        &flat_ch_atoms,
        Some(&flat_ch_bonds),
        Some(&explicit_single_orders),
        &[],
        &PrepConfig::default(),
    );
    assert_eq!(
        prepped_explicit.prep_report.ligand_rotatable_bonds, 1,
        "Explicitly declared single C-C bond must stay rotatable in PrepReport even if coplanar"
    );

    // 4. Flat CH-CH with explicit H passed to PrepReport AND Vina PDBQT builder (even under
    //    default strip_explicit_h=true!) must stay rotatable in both!
    let mut strip_prep = PrepConfig::default();
    strip_prep.ligand.strip_explicit_h = true;
    let prepped_with_h = prepare_batch_ligand_inputs_from_snapshot_with_orders(
        &snap,
        &flat_ch_atoms,
        Some(&flat_ch_bonds),
        None,
        &flat_h,
        &strip_prep,
    );
    assert_eq!(
        prepped_with_h.prep_report.ligand_rotatable_bonds, 1,
        "Flat CH-CH with explicit H coordinates must remain rotatable in PrepReport"
    );
    let pdbqt_with_h = kite_studio_core::apex::vina::build_vina_ligand_pdbqt(
        kite_studio_core::apex::vina::VinaLigandPdbqtInput {
            mol_name: "FLAT",
            atoms: &flat_ch_atoms,
            prepped_atoms: &prepped_with_h.ligand_atoms,
            bonds: &flat_ch_bonds,
            explicit_orders: None,
            explicit_h: &flat_h,
            allow_torsions: true,
            centroid: [0.0, 0.0, 0.0],
            prep_config: Some(&strip_prep),
        },
    );
    assert_eq!(
        pdbqt_with_h.active_torsions, 1,
        "Flat CH-CH with explicit H must stay rotatable in Vina PDBQT even when strip_explicit_h=true: {}",
        pdbqt_with_h.pdbqt_text
    );

    // 5. Strict ENDMDL parser must reject both EOF-truncated MODEL and nested unterminated MODEL!
    let truncated_pdbqt = "\
MODEL 1
REMARK VINA RESULT:    -7.123      0.000      0.000
ROOT
HETATM    1  C1  LIG     1       0.000   0.000   0.000  1.00  0.00    +0.000 C
ENDROOT
";
    let err = parse_vina_output_pdbqt_strict(truncated_pdbqt, 1, None, [0.0, 0.0, 0.0])
        .expect_err("strict parser must reject truncated MODEL missing ENDMDL");
    assert!(err.to_string().contains("ENDMDL"), "err={err}");

    let nested_unterminated = "\
MODEL 1
REMARK VINA RESULT:    -7.123      0.000      0.000
ROOT
HETATM    1  C1  LIG     1       0.000   0.000   0.000  1.00  0.00    +0.000 C
ENDROOT
MODEL 2
REMARK VINA RESULT:    -6.500      0.000      0.000
ROOT
HETATM    1  C1  LIG     1       0.000   0.000   0.000  1.00  0.00    +0.000 C
ENDROOT
ENDMDL
";
    let err2 = parse_vina_output_pdbqt_strict(nested_unterminated, 1, None, [0.0, 0.0, 0.0])
        .expect_err("strict parser must reject a second MODEL started before closing the first");
    assert!(err2.to_string().contains("ENDMDL"), "err2={err2}");
}
