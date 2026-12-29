// SPDX-License-Identifier: Apache-2.0
//! `kite-cli bench` — Deterministic docking redocking benchmark & baseline thermometer (`kite-bench-v1`).
//!
//! v0.3.24 ships the `smoke` suite (5 curated real crystal complexes covering 5 distinct target/ligand
//! chemotypes: `2HYY`, `3HTB`, `4DFR`, `1M17`, `1HSG`) to lock an honest, machine-readable baseline
//! prior to the v0.4.0 unified chemical graph refactor.

use std::fs;
use std::path::{Path, PathBuf};
use std::time::Instant;

use kite_proto::{
    ApexPipeline, DockingJobSpec, ExecutionConfig, PrepConfig, ProtonationMode, ReceptorFormat,
    ScoringConfig, ScoringFunction, UploadReceptorRequest,
};
use kite_studio_core::apex::prep::PREP_PROTOCOL_VERSION;
use kite_studio_core::sha256::sha256_hex;
use kite_studio_core::StudioCore;
use serde::{Deserialize, Serialize};

use crate::client::resolve_fixtures_dir;

pub const BENCH_SCHEMA_VERSION: &str = "kite-bench-v1";

/// Curated 5-complex smoke suite (all real public-domain RCSB PDB crystal structures).
pub const SMOKE_SUITE_IDS: &[(&str, &str)] = &[
    ("2HYY", "ABL1 Kinase x Imatinib (4-ring kinase inhibitor, aliphatic amine + amide)"),
    ("3HTB", "T4 Lysozyme x JZ4 (compact hydrophobic phenol fragment)"),
    ("4DFR", "DHFR x Methotrexate (polar dicarboxylate folate antagonist)"),
    ("1M17", "EGFR Kinase x Erlotinib (quinazoline ATP-competitive TKI)"),
    ("1HSG", "HIV-1 Protease x Indinavir (peptidomimetic flexible inhibitor)"),
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BenchComplexResult {
    pub complex_id: String,
    pub description: String,
    pub ligand_res_name: Option<String>,
    pub heavy_atoms: usize,
    pub rotatable_bonds: usize,
    pub audit_warning_codes: Vec<String>,
    pub status: String, // "ok" | "failed"
    pub top1_rmsd_angstrom: Option<f64>,
    pub top1_rmsd_raw_angstrom: Option<f64>,
    pub top5_best_rmsd_angstrom: Option<f64>,
    pub top1_score_kcal: Option<f64>,
    pub poses_generated: usize,
    pub symmetry_corrected: bool,
    pub top1_success_le_2a: bool,
    pub top5_success_le_2a: bool,
    pub runtime_ms: u64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BenchAggregateSummary {
    pub total_complexes: usize,
    pub completed_count: usize,
    pub failed_count: usize,
    pub top1_success_count: usize,
    pub top1_success_rate: f64,
    pub top5_success_count: usize,
    pub top5_success_rate: f64,
    pub median_top1_rmsd_angstrom: Option<f64>,
    pub total_runtime_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BenchReport {
    pub schema: String,
    pub suite: String,
    pub engine: String,
    pub engine_version: String,
    pub scoring_function: String,
    pub prep_protocol_version: String,
    pub protonation_mode: String,
    pub seed: u64,
    pub exhaustiveness: u32,
    pub padding_angstrom: f32,
    pub protocol_fingerprint_sha256: String,
    pub aggregate: BenchAggregateSummary,
    pub complexes: Vec<BenchComplexResult>,
}

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

fn compute_median(mut vals: Vec<f64>) -> Option<f64> {
    vals.retain(|v| v.is_finite());
    if vals.is_empty() {
        return None;
    }
    vals.sort_by(|a, b| a.total_cmp(b));
    let n = vals.len();
    let m = if n % 2 == 1 {
        vals[n / 2]
    } else {
        0.5 * (vals[n / 2 - 1] + vals[n / 2])
    };
    Some(round3(m))
}

/// Computes aggregate metrics with **all** suite complexes strictly retained in the denominator.
pub fn summarize_bench_results(complexes: &[BenchComplexResult]) -> BenchAggregateSummary {
    let total_complexes = complexes.len();
    let completed_count = complexes.iter().filter(|c| c.status == "ok").count();
    let failed_count = total_complexes.saturating_sub(completed_count);
    let top1_success_count = complexes
        .iter()
        .filter(|c| c.status == "ok" && c.top1_success_le_2a)
        .count();
    let top5_success_count = complexes
        .iter()
        .filter(|c| c.status == "ok" && c.top5_success_le_2a)
        .count();
    let top1_rmsds: Vec<f64> = complexes
        .iter()
        .filter(|c| c.status == "ok")
        .filter_map(|c| c.top1_rmsd_angstrom)
        .collect();
    let total_runtime_ms: u64 = complexes.iter().map(|c| c.runtime_ms).sum();

    let denom = total_complexes.max(1) as f64;
    BenchAggregateSummary {
        total_complexes,
        completed_count,
        failed_count,
        top1_success_count,
        top1_success_rate: round3(top1_success_count as f64 / denom),
        top5_success_count,
        top5_success_rate: round3(top5_success_count as f64 / denom),
        median_top1_rmsd_angstrom: compute_median(top1_rmsds),
        total_runtime_ms,
    }
}

/// Validates a `BenchReport` against strict scientific accounting & schema invariants.
/// Rejects malformed outputs, dropped failures, NaN/Inf values, or missing provenance fields.
pub fn validate_bench_report(report: &BenchReport) -> Result<(), String> {
    if report.schema != BENCH_SCHEMA_VERSION {
        return Err(format!(
            "unsupported bench schema '{}', expected '{BENCH_SCHEMA_VERSION}'",
            report.schema
        ));
    }
    if report.suite.trim().is_empty() {
        return Err("bench report suite must not be empty".to_string());
    }
    if report.prep_protocol_version.trim().is_empty() {
        return Err("bench report prep_protocol_version must not be empty".to_string());
    }
    if report.protocol_fingerprint_sha256.len() != 64
        || !report
            .protocol_fingerprint_sha256
            .bytes()
            .all(|b| b.is_ascii_hexdigit())
    {
        return Err("protocol_fingerprint_sha256 must be a 64-char hex SHA-256".to_string());
    }
    if report.complexes.is_empty() {
        return Err("bench report must contain at least one complex".to_string());
    }
    if report.aggregate.total_complexes != report.complexes.len() {
        return Err(format!(
            "denominator mismatch: aggregate.total_complexes={} != complexes.len()={}",
            report.aggregate.total_complexes,
            report.complexes.len()
        ));
    }
    if report.aggregate.completed_count + report.aggregate.failed_count
        != report.aggregate.total_complexes
    {
        return Err("completed_count + failed_count != total_complexes".to_string());
    }
    for c in &report.complexes {
        match c.status.as_str() {
            "ok" => {
                let Some(r1) = c.top1_rmsd_angstrom else {
                    return Err(format!("{}: status='ok' requires top1_rmsd_angstrom", c.complex_id));
                };
                if !r1.is_finite() || r1 < 0.0 {
                    return Err(format!("{}: invalid top1_rmsd_angstrom={r1}", c.complex_id));
                }
                if let Some(r5) = c.top5_best_rmsd_angstrom {
                    if !r5.is_finite() || r5 < 0.0 || r5 > r1 + 1e-3 {
                        return Err(format!(
                            "{}: top5_best_rmsd_angstrom ({r5}) cannot exceed top1 ({r1})",
                            c.complex_id
                        ));
                    }
                }
                if c.top1_success_le_2a != (r1 <= 2.0) {
                    return Err(format!(
                        "{}: top1_success_le_2a flag inconsistent with RMSD={r1}",
                        c.complex_id
                    ));
                }
            }
            "failed" => {
                if c.error.as_deref().map(str::trim).unwrap_or("").is_empty() {
                    return Err(format!(
                        "{}: status='failed' must carry a non-empty error message",
                        c.complex_id
                    ));
                }
                if c.top1_success_le_2a || c.top5_success_le_2a {
                    return Err(format!(
                        "{}: failed complex cannot be marked as a redocking success",
                        c.complex_id
                    ));
                }
            }
            other => {
                return Err(format!("{}: invalid status '{other}'", c.complex_id));
            }
        }
    }
    let expected = summarize_bench_results(&report.complexes);
    if report.aggregate.completed_count != expected.completed_count
        || report.aggregate.failed_count != expected.failed_count
        || report.aggregate.top1_success_count != expected.top1_success_count
        || report.aggregate.top5_success_count != expected.top5_success_count
        || (report.aggregate.top1_success_rate - expected.top1_success_rate).abs() > 1e-6
        || (report.aggregate.top5_success_rate - expected.top5_success_rate).abs() > 1e-6
    {
        return Err("aggregate summary does not match per-complex results".to_string());
    }
    Ok(())
}

fn find_bundled_bin_dir(fixtures_dir: &Path) -> Option<PathBuf> {
    // Walk up from fixtures_dir (or CWD) looking for apps/shell-tauri/src-tauri/resources/bin
    let mut roots = vec![fixtures_dir.to_path_buf()];
    if let Ok(cwd) = std::env::current_dir() {
        roots.push(cwd);
    }
    for root in roots {
        let mut cur = Some(root.as_path());
        while let Some(dir) = cur {
            let cand = dir
                .join("apps")
                .join("shell-tauri")
                .join("src-tauri")
                .join("resources")
                .join("bin");
            if cand.is_dir() {
                return Some(cand);
            }
            cur = dir.parent();
        }
    }
    None
}

fn resolve_smoke_pdb_path(fixtures_dir: &Path, complex_id: &str) -> Option<PathBuf> {
    let direct = fixtures_dir.join(format!("{complex_id}.pdb"));
    if direct.is_file() {
        return Some(direct);
    }
    let nested = fixtures_dir.join("bench_smoke").join(format!("{complex_id}.pdb"));
    if nested.is_file() {
        return Some(nested);
    }
    None
}

fn print_bench_usage() {
    eprintln!(
        "Usage:\n  \
         kite-cli bench --suite smoke [--engine vina|vinardo] [--seed 42] [--exhaustiveness 8] \
         [--padding 4.0] [--fixtures <dir>] [--vina-bin <path>] [--out <report.json>]\n  \
         kite-cli bench --verify-report <report.json>"
    );
}

pub fn cmd_bench(args: &[String]) -> Result<(), String> {
    if args.is_empty() || args.iter().any(|a| a == "--help" || a == "-h") {
        print_bench_usage();
        return Ok(());
    }

    let mut suite = "smoke".to_string();
    let mut engine = "vina".to_string();
    let mut seed: u64 = 42;
    let mut exhaustiveness: u32 = 8;
    let mut padding: f32 = 4.0;
    let mut fixtures_opt: Option<PathBuf> = None;
    let mut vina_bin: Option<String> = None;
    let mut out_path: Option<PathBuf> = None;
    let mut verify_report: Option<PathBuf> = None;

    let mut i = 0usize;
    while i < args.len() {
        match args[i].as_str() {
            "--suite" => {
                i += 1;
                suite = args
                    .get(i)
                    .ok_or_else(|| "--suite requires a suite name (e.g. smoke)".to_string())?
                    .to_ascii_lowercase();
            }
            "--engine" => {
                i += 1;
                engine = args
                    .get(i)
                    .ok_or_else(|| "--engine requires vina|vinardo".to_string())?
                    .to_ascii_lowercase();
            }
            "--seed" => {
                i += 1;
                let raw = args.get(i).ok_or_else(|| "--seed requires integer".to_string())?;
                seed = raw
                    .parse::<u64>()
                    .map_err(|_| format!("invalid --seed '{raw}'"))?;
            }
            "--exhaustiveness" => {
                i += 1;
                let raw = args
                    .get(i)
                    .ok_or_else(|| "--exhaustiveness requires integer".to_string())?;
                exhaustiveness = raw
                    .parse::<u32>()
                    .map_err(|_| format!("invalid --exhaustiveness '{raw}'"))?;
            }
            "--padding" => {
                i += 1;
                let raw = args
                    .get(i)
                    .ok_or_else(|| "--padding requires float".to_string())?;
                padding = raw
                    .parse::<f32>()
                    .map_err(|_| format!("invalid --padding '{raw}'"))?;
            }
            "--fixtures" | "--fixtures-dir" => {
                i += 1;
                let raw = args
                    .get(i)
                    .ok_or_else(|| "--fixtures requires a directory path".to_string())?;
                fixtures_opt = Some(PathBuf::from(raw));
            }
            "--vina-bin" => {
                i += 1;
                let raw = args
                    .get(i)
                    .ok_or_else(|| "--vina-bin requires a binary path".to_string())?;
                vina_bin = Some(raw.clone());
            }
            "--out" => {
                i += 1;
                let raw = args
                    .get(i)
                    .ok_or_else(|| "--out requires a JSON output path".to_string())?;
                out_path = Some(PathBuf::from(raw));
            }
            "--verify-report" => {
                i += 1;
                let raw = args
                    .get(i)
                    .ok_or_else(|| "--verify-report requires a JSON report path".to_string())?;
                verify_report = Some(PathBuf::from(raw));
            }
            other => {
                return Err(format!("unknown bench flag '{other}'"));
            }
        }
        i += 1;
    }

    if let Some(verify_path) = verify_report {
        let text = fs::read_to_string(&verify_path)
            .map_err(|e| format!("failed to read {}: {e}", verify_path.display()))?;
        let report: BenchReport = serde_json::from_str(&text)
            .map_err(|e| format!("malformed bench JSON in {}: {e}", verify_path.display()))?;
        validate_bench_report(&report)?;
        println!(
            "{}",
            serde_json::to_string_pretty(&serde_json::json!({
                "verified": true,
                "schema": report.schema,
                "suite": report.suite,
                "prep_protocol_version": report.prep_protocol_version,
                "total_complexes": report.aggregate.total_complexes,
                "completed_count": report.aggregate.completed_count,
                "failed_count": report.aggregate.failed_count,
                "top1_success_rate": report.aggregate.top1_success_rate,
                "top5_success_rate": report.aggregate.top5_success_rate,
            }))
            .map_err(|e| e.to_string())?
        );
        return Ok(());
    }

    if suite != "smoke" {
        return Err(format!(
            "unsupported bench suite '{suite}' (v0.3.24 ships --suite smoke)"
        ));
    }

    let scoring_fn = match engine.as_str() {
        "vina" => ScoringFunction::VinaEmpirical,
        "vinardo" => ScoringFunction::Vinardo,
        other => {
            return Err(format!(
                "unsupported bench engine '{other}' (expected vina|vinardo)"
            ))
        }
    };

    let fixtures_dir = resolve_fixtures_dir(fixtures_opt.as_deref());
    let mut core = StudioCore::new(fixtures_dir.clone());
    if let Some(bin_dir) = find_bundled_bin_dir(&fixtures_dir) {
        core = core.with_bundled_bin_dir(bin_dir);
    }

    let prep_cfg = PrepConfig {
        protonation_mode: ProtonationMode::PhysiologicalPh74,
        ..Default::default()
    };

    let mut results: Vec<BenchComplexResult> = Vec::with_capacity(SMOKE_SUITE_IDS.len());
    let mut engine_version_seen = String::new();

    for &(cid, desc) in SMOKE_SUITE_IDS {
        let t0 = Instant::now();
        let Some(pdb_path) = resolve_smoke_pdb_path(&fixtures_dir, cid) else {
            results.push(BenchComplexResult {
                complex_id: cid.to_string(),
                description: desc.to_string(),
                ligand_res_name: None,
                heavy_atoms: 0,
                rotatable_bonds: 0,
                audit_warning_codes: Vec::new(),
                status: "failed".to_string(),
                top1_rmsd_angstrom: None,
                top1_rmsd_raw_angstrom: None,
                top5_best_rmsd_angstrom: None,
                top1_score_kcal: None,
                poses_generated: 0,
                symmetry_corrected: true,
                top1_success_le_2a: false,
                top5_success_le_2a: false,
                runtime_ms: t0.elapsed().as_millis() as u64,
                error: Some(format!(
                    "smoke fixture PDB not found for {cid} under {}",
                    fixtures_dir.display()
                )),
            });
            continue;
        };

        // Ensure extra smoke PDBs (e.g. fixtures/bench_smoke/1M17.pdb) are registered in StudioCore
        if !fixtures_dir.join(format!("{cid}.pdb")).is_file() {
            match fs::read_to_string(&pdb_path) {
                Ok(content) => {
                    if let Err(err) = core.register_receptor(UploadReceptorRequest {
                        filename: format!("{cid}.pdb"),
                        content,
                        id: Some(cid.to_string()),
                        format: Some(ReceptorFormat::Pdb),
                    }) {
                        results.push(BenchComplexResult {
                            complex_id: cid.to_string(),
                            description: desc.to_string(),
                            ligand_res_name: None,
                            heavy_atoms: 0,
                            rotatable_bonds: 0,
                            audit_warning_codes: Vec::new(),
                            status: "failed".to_string(),
                            top1_rmsd_angstrom: None,
                            top1_rmsd_raw_angstrom: None,
                            top5_best_rmsd_angstrom: None,
                            top1_score_kcal: None,
                            poses_generated: 0,
                            symmetry_corrected: true,
                            top1_success_le_2a: false,
                            top5_success_le_2a: false,
                            runtime_ms: t0.elapsed().as_millis() as u64,
                            error: Some(format!("failed to register {cid}: {err}")),
                        });
                        continue;
                    }
                }
                Err(err) => {
                    results.push(BenchComplexResult {
                        complex_id: cid.to_string(),
                        description: desc.to_string(),
                        ligand_res_name: None,
                        heavy_atoms: 0,
                        rotatable_bonds: 0,
                        audit_warning_codes: Vec::new(),
                        status: "failed".to_string(),
                        top1_rmsd_angstrom: None,
                        top1_rmsd_raw_angstrom: None,
                        top5_best_rmsd_angstrom: None,
                        top1_score_kcal: None,
                        poses_generated: 0,
                        symmetry_corrected: true,
                        top1_success_le_2a: false,
                        top5_success_le_2a: false,
                        runtime_ms: t0.elapsed().as_millis() as u64,
                        error: Some(format!("failed to read {}: {err}", pdb_path.display())),
                    });
                    continue;
                }
            }
        }

        let prep_rep = core.inspect_receptor_prep_with_config(cid, &prep_cfg).ok();
        let audit_codes: Vec<String> = prep_rep
            .as_ref()
            .and_then(|r| r.chemical_audit.as_ref())
            .map(|a| a.warnings.iter().map(|w| w.code.clone()).collect())
            .unwrap_or_default();
        let heavy_atoms = prep_rep.as_ref().map(|r| r.ligand_atoms).unwrap_or(0);
        let rotatable_bonds = prep_rep
            .as_ref()
            .map(|r| r.ligand_rotatable_bonds)
            .unwrap_or(0);
        let ligand_res_name = core
            .list_complexes()
            .into_iter()
            .find(|c| c.id == cid)
            .map(|c| c.ligand_res)
            .filter(|s| !s.is_empty());

        let grid_box = match core.auto_grid_box(cid, padding) {
            Ok(gb) => gb,
            Err(err) => {
                results.push(BenchComplexResult {
                    complex_id: cid.to_string(),
                    description: desc.to_string(),
                    ligand_res_name,
                    heavy_atoms,
                    rotatable_bonds,
                    audit_warning_codes: audit_codes,
                    status: "failed".to_string(),
                    top1_rmsd_angstrom: None,
                    top1_rmsd_raw_angstrom: None,
                    top5_best_rmsd_angstrom: None,
                    top1_score_kcal: None,
                    poses_generated: 0,
                    symmetry_corrected: true,
                    top1_success_le_2a: false,
                    top5_success_le_2a: false,
                    runtime_ms: t0.elapsed().as_millis() as u64,
                    error: Some(format!("auto_grid_box failed: {err}")),
                });
                continue;
            }
        };

        let spec = DockingJobSpec {
            complex_id: cid.to_string(),
            pipeline: ApexPipeline::AutoDockVina,
            grid_box,
            prep: prep_cfg.clone(),
            scoring: ScoringConfig {
                scoring_function: scoring_fn,
                ..Default::default()
            },
            execution: ExecutionConfig {
                vina_bin_path: vina_bin.clone(),
                timeout_secs: 300,
                ..Default::default()
            },
            exhaustiveness,
            num_modes: 9,
            seed,
            ..Default::default()
        };

        match core.run_docking_job(spec) {
            Ok(job) => {
                if engine_version_seen.is_empty() && !job.binary_version.trim().is_empty() {
                    engine_version_seen = job.binary_version.clone();
                }
                let top1 = job.poses.first();
                let top1_rmsd = top1
                    .and_then(|p| p.crystal_rmsd_angstrom)
                    .map(|r| round3(f64::from(r)));
                let top1_raw = top1
                    .and_then(|p| p.crystal_rmsd_raw_angstrom)
                    .map(|r| round3(f64::from(r)));
                let top5_best = job
                    .poses
                    .iter()
                    .take(5)
                    .filter_map(|p| p.crystal_rmsd_angstrom)
                    .map(f64::from)
                    .min_by(|a, b| a.total_cmp(b))
                    .map(round3);
                let top1_score = top1.map(|p| round3(f64::from(p.affinity_kcal)));

                if let Some(r1) = top1_rmsd {
                    let r5 = top5_best.unwrap_or(r1);
                    results.push(BenchComplexResult {
                        complex_id: cid.to_string(),
                        description: desc.to_string(),
                        ligand_res_name,
                        heavy_atoms,
                        rotatable_bonds,
                        audit_warning_codes: audit_codes,
                        status: "ok".to_string(),
                        top1_rmsd_angstrom: Some(r1),
                        top1_rmsd_raw_angstrom: top1_raw,
                        top5_best_rmsd_angstrom: Some(r5),
                        top1_score_kcal: top1_score,
                        poses_generated: job.poses.len(),
                        symmetry_corrected: true,
                        top1_success_le_2a: r1 <= 2.0,
                        top5_success_le_2a: r5 <= 2.0,
                        runtime_ms: t0.elapsed().as_millis() as u64,
                        error: None,
                    });
                } else {
                    results.push(BenchComplexResult {
                        complex_id: cid.to_string(),
                        description: desc.to_string(),
                        ligand_res_name,
                        heavy_atoms,
                        rotatable_bonds,
                        audit_warning_codes: audit_codes,
                        status: "failed".to_string(),
                        top1_rmsd_angstrom: None,
                        top1_rmsd_raw_angstrom: None,
                        top5_best_rmsd_angstrom: None,
                        top1_score_kcal: top1_score,
                        poses_generated: job.poses.len(),
                        symmetry_corrected: true,
                        top1_success_le_2a: false,
                        top5_success_le_2a: false,
                        runtime_ms: t0.elapsed().as_millis() as u64,
                        error: Some("docking produced no pose with crystal_rmsd_angstrom".to_string()),
                    });
                }
            }
            Err(err) => {
                results.push(BenchComplexResult {
                    complex_id: cid.to_string(),
                    description: desc.to_string(),
                    ligand_res_name,
                    heavy_atoms,
                    rotatable_bonds,
                    audit_warning_codes: audit_codes,
                    status: "failed".to_string(),
                    top1_rmsd_angstrom: None,
                    top1_rmsd_raw_angstrom: None,
                    top5_best_rmsd_angstrom: None,
                    top1_score_kcal: None,
                    poses_generated: 0,
                    symmetry_corrected: true,
                    top1_success_le_2a: false,
                    top5_success_le_2a: false,
                    runtime_ms: t0.elapsed().as_millis() as u64,
                    error: Some(err.to_string()),
                });
            }
        }
    }

    let aggregate = summarize_bench_results(&results);
    let fingerprint_input = format!(
        "schema={BENCH_SCHEMA_VERSION}|suite={suite}|engine={engine}|prep={PREP_PROTOCOL_VERSION}|protonation=physiological_ph74|seed={seed}|exh={exhaustiveness}|pad={padding:.2}|ids={}",
        SMOKE_SUITE_IDS
            .iter()
            .map(|(id, _)| *id)
            .collect::<Vec<_>>()
            .join(",")
    );
    let report = BenchReport {
        schema: BENCH_SCHEMA_VERSION.to_string(),
        suite,
        engine: format!("AutoDock Vina ({engine})"),
        engine_version: if engine_version_seen.is_empty() {
            "unknown".to_string()
        } else {
            engine_version_seen
        },
        scoring_function: engine,
        prep_protocol_version: PREP_PROTOCOL_VERSION.to_string(),
        protonation_mode: "physiological_ph74".to_string(),
        seed,
        exhaustiveness,
        padding_angstrom: padding,
        protocol_fingerprint_sha256: sha256_hex(fingerprint_input.as_bytes()),
        aggregate,
        complexes: results,
    };

    validate_bench_report(&report)?;
    let pretty = serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?;
    if let Some(out) = out_path {
        if let Some(parent) = out.parent() {
            if !parent.as_os_str().is_empty() {
                fs::create_dir_all(parent)
                    .map_err(|e| format!("failed to create {}: {e}", parent.display()))?;
            }
        }
        fs::write(&out, format!("{pretty}\n"))
            .map_err(|e| format!("failed to write {}: {e}", out.display()))?;
    }
    println!("{pretty}");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample_ok(id: &str, r1: f64, r5: f64) -> BenchComplexResult {
        BenchComplexResult {
            complex_id: id.to_string(),
            description: "sample".to_string(),
            ligand_res_name: Some("LIG".to_string()),
            heavy_atoms: 20,
            rotatable_bonds: 4,
            audit_warning_codes: vec!["missing_explicit_h".to_string()],
            status: "ok".to_string(),
            top1_rmsd_angstrom: Some(r1),
            top1_rmsd_raw_angstrom: Some(r1),
            top5_best_rmsd_angstrom: Some(r5),
            top1_score_kcal: Some(-9.5),
            poses_generated: 9,
            symmetry_corrected: true,
            top1_success_le_2a: r1 <= 2.0,
            top5_success_le_2a: r5 <= 2.0,
            runtime_ms: 1200,
            error: None,
        }
    }

    fn sample_failed(id: &str) -> BenchComplexResult {
        BenchComplexResult {
            complex_id: id.to_string(),
            description: "failed".to_string(),
            ligand_res_name: None,
            heavy_atoms: 15,
            rotatable_bonds: 3,
            audit_warning_codes: Vec::new(),
            status: "failed".to_string(),
            top1_rmsd_angstrom: None,
            top1_rmsd_raw_angstrom: None,
            top5_best_rmsd_angstrom: None,
            top1_score_kcal: None,
            poses_generated: 0,
            symmetry_corrected: true,
            top1_success_le_2a: false,
            top5_success_le_2a: false,
            runtime_ms: 100,
            error: Some("engine exited with status 1".to_string()),
        }
    }

    #[test]
    fn bench_summary_retains_failed_complexes_in_denominator() {
        let items = vec![
            sample_ok("2HYY", 0.85, 0.85),
            sample_ok("3HTB", 1.40, 1.10),
            sample_ok("4DFR", 2.80, 1.75),
            sample_ok("1M17", 1.20, 1.20),
            sample_failed("1HSG"),
        ];
        let agg = summarize_bench_results(&items);
        assert_eq!(agg.total_complexes, 5);
        assert_eq!(agg.completed_count, 4);
        assert_eq!(agg.failed_count, 1);
        assert_eq!(agg.top1_success_count, 3);
        assert!((agg.top1_success_rate - 0.6).abs() < 1e-6, "3/5 = 0.60, not 3/4");
        assert_eq!(agg.top5_success_count, 4);
        assert!((agg.top5_success_rate - 0.8).abs() < 1e-6, "4/5 = 0.80, not 4/4");
        assert_eq!(agg.median_top1_rmsd_angstrom, Some(1.3));
    }

    #[test]
    fn bench_validator_rejects_malformed_reports_and_accepts_valid() {
        let items = vec![sample_ok("2HYY", 1.1, 0.9), sample_failed("1HSG")];
        let valid = BenchReport {
            schema: BENCH_SCHEMA_VERSION.to_string(),
            suite: "smoke".to_string(),
            engine: "AutoDock Vina (vina)".to_string(),
            engine_version: "AutoDock Vina v1.2.7".to_string(),
            scoring_function: "vina".to_string(),
            prep_protocol_version: PREP_PROTOCOL_VERSION.to_string(),
            protonation_mode: "physiological_ph74".to_string(),
            seed: 42,
            exhaustiveness: 8,
            padding_angstrom: 4.0,
            protocol_fingerprint_sha256: sha256_hex(b"test-protocol"),
            aggregate: summarize_bench_results(&items),
            complexes: items,
        };
        assert!(validate_bench_report(&valid).is_ok());

        // Malformed: dropped failure from denominator
        let mut bad_denom = valid.clone();
        bad_denom.aggregate.total_complexes = 1;
        assert!(validate_bench_report(&bad_denom).is_err());

        // Malformed: failed complex with empty error
        let mut bad_err = valid.clone();
        bad_err.complexes[1].error = None;
        assert!(validate_bench_report(&bad_err).is_err());

        // Malformed: top5 worse than top1
        let mut bad_r5 = valid.clone();
        bad_r5.complexes[0].top5_best_rmsd_angstrom = Some(2.5);
        assert!(validate_bench_report(&bad_r5).is_err());
    }
}
