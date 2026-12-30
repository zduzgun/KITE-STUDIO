// SPDX-License-Identifier: Apache-2.0
//! `kite-cli bench` — Deterministic docking redocking benchmark, PoseBusters-inspired Pose Trust
//! accounting, Astex85 multi-seed runner, and paired A/B ablation comparator (`kite-bench-v1` /
//! `kite-bench-multiseed-v1`).
//!
//! Supported suites:
//! - `--suite smoke`: 5 bundled crystal complexes (`2HYY`, `3HTB`, `4DFR`, `1M17`, `1HSG`)
//! - `--suite astex85`: 85 canonical Astex Diverse Set complexes (`fixtures/bench_astex85/manifest.json`,
//!   Hartshorn et al., *J. Med. Chem.* 2007, 50, 726–741)

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Instant;

use kite_proto::{
    ApexPipeline, DockingJobSpec, ExecutionConfig, PrepConfig, ProtonationMode, ReceptorFormat,
    RuntimeConfig, ScoringConfig, ScoringFunction, UploadReceptorRequest,
};
use kite_studio_core::apex::prep::PREP_PROTOCOL_VERSION;
use kite_studio_core::sha256::sha256_hex;
use kite_studio_core::StudioCore;
use serde::{Deserialize, Serialize};

use crate::client::resolve_fixtures_dir;

pub const BENCH_SCHEMA_VERSION: &str = "kite-bench-v1";
pub const BENCH_MULTISEED_SCHEMA_VERSION: &str = "kite-bench-multiseed-v1";

/// Curated 5-complex smoke suite (all real public-domain RCSB PDB crystal structures).
pub const SMOKE_SUITE_IDS: &[(&str, Option<&str>, &str)] = &[
    (
        "2HYY",
        Some("STI"),
        "ABL1 Kinase x Imatinib (4-ring kinase inhibitor, aliphatic amine + amide)",
    ),
    (
        "3HTB",
        Some("JZ4"),
        "T4 Lysozyme x JZ4 (compact hydrophobic phenol fragment)",
    ),
    (
        "4DFR",
        Some("MTX"),
        "DHFR x Methotrexate (polar dicarboxylate folate antagonist)",
    ),
    (
        "1M17",
        Some("AQ4"),
        "EGFR Kinase x Erlotinib (quinazoline ATP-competitive TKI)",
    ),
    (
        "1HSG",
        Some("MK1"),
        "HIV-1 Protease x Indinavir (peptidomimetic flexible inhibitor)",
    ),
];

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SuiteEntry {
    pub complex_id: String,
    pub ligand_ccd: Option<String>,
    pub description: String,
}

#[derive(Debug, Clone, Deserialize)]
struct AstexManifestFile {
    complexes: Vec<AstexManifestEntry>,
}

#[derive(Debug, Clone, Deserialize)]
struct AstexManifestEntry {
    complex_id: String,
    ligand_ccd: String,
    astex_key: String,
}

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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top1_pose_trust_status: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top1_pose_trust_passed_checks: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top1_pb_valid: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub top1_pb_valid_and_le_2a: Option<bool>,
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
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pb_valid_top1_count: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pb_valid_top1_rate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pb_valid_and_le_2a_count: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pb_valid_and_le_2a_rate: Option<f64>,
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

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SeedSummaryRow {
    pub seed: u64,
    pub total_complexes: usize,
    pub completed_count: usize,
    pub failed_count: usize,
    pub top1_success_count: usize,
    pub top1_success_rate: f64,
    pub top5_success_count: usize,
    pub top5_success_rate: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pb_valid_top1_rate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pb_valid_and_le_2a_rate: Option<f64>,
    pub median_top1_rmsd_angstrom: Option<f64>,
    pub total_runtime_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PerComplexMultiSeedSummary {
    pub complex_id: String,
    pub ligand_res_name: Option<String>,
    pub mean_top1_rmsd_angstrom: Option<f64>,
    pub min_top1_rmsd_angstrom: Option<f64>,
    pub max_top1_rmsd_angstrom: Option<f64>,
    pub top1_pass_seeds: usize,
    pub top5_pass_seeds: usize,
    pub pb_valid_seeds: usize,
    pub pb_valid_and_le_2a_seeds: usize,
    pub failed_seeds: usize,
    pub total_seeds: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiSeedAggregateSummary {
    pub total_complexes: usize,
    pub seed_count: usize,
    pub total_runs: usize,
    pub total_completed_runs: usize,
    pub total_failed_runs: usize,
    pub mean_top1_success_rate: f64,
    pub std_top1_success_rate: f64,
    pub mean_top5_success_rate: f64,
    pub std_top5_success_rate: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mean_pb_valid_top1_rate: Option<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mean_pb_valid_and_le_2a_rate: Option<f64>,
    pub mean_median_top1_rmsd_angstrom: Option<f64>,
    pub total_runtime_ms: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MultiSeedBenchReport {
    pub schema: String,
    pub suite: String,
    pub engine: String,
    pub engine_version: String,
    pub scoring_function: String,
    pub prep_protocol_version: String,
    pub protonation_mode: String,
    pub seeds: Vec<u64>,
    pub exhaustiveness: u32,
    pub padding_angstrom: f32,
    pub protocol_fingerprint_sha256: String,
    pub aggregate: MultiSeedAggregateSummary,
    pub per_seed_summaries: Vec<SeedSummaryRow>,
    pub per_complex_summary: Vec<PerComplexMultiSeedSummary>,
    pub seed_reports: Vec<BenchReport>,
}

fn round3(v: f64) -> f64 {
    (v * 1000.0).round() / 1000.0
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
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

fn mean_std(vals: &[f64]) -> (f64, f64) {
    if vals.is_empty() {
        return (0.0, 0.0);
    }
    let n = vals.len() as f64;
    let m = vals.iter().sum::<f64>() / n;
    let var = vals.iter().map(|v| (v - m).powi(2)).sum::<f64>() / n;
    (round4(m), round4(var.sqrt()))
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
    let has_pb = complexes.iter().any(|c| c.top1_pb_valid.is_some());
    let pb_valid_top1_count = if has_pb {
        Some(
            complexes
                .iter()
                .filter(|c| c.status == "ok" && c.top1_pb_valid == Some(true))
                .count(),
        )
    } else {
        None
    };
    let pb_valid_and_le_2a_count = if has_pb {
        Some(
            complexes
                .iter()
                .filter(|c| c.status == "ok" && c.top1_pb_valid_and_le_2a == Some(true))
                .count(),
        )
    } else {
        None
    };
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
        pb_valid_top1_count,
        pb_valid_top1_rate: pb_valid_top1_count.map(|c| round3(c as f64 / denom)),
        pb_valid_and_le_2a_count,
        pb_valid_and_le_2a_rate: pb_valid_and_le_2a_count.map(|c| round3(c as f64 / denom)),
        median_top1_rmsd_angstrom: compute_median(top1_rmsds),
        total_runtime_ms,
    }
}

pub fn summarize_multiseed_reports(
    seed_reports: &[BenchReport],
) -> (
    MultiSeedAggregateSummary,
    Vec<SeedSummaryRow>,
    Vec<PerComplexMultiSeedSummary>,
) {
    let seed_count = seed_reports.len();
    let total_complexes = seed_reports
        .first()
        .map(|r| r.aggregate.total_complexes)
        .unwrap_or(0);
    let total_runs = seed_reports
        .iter()
        .map(|r| r.aggregate.total_complexes)
        .sum();
    let total_completed_runs = seed_reports
        .iter()
        .map(|r| r.aggregate.completed_count)
        .sum();
    let total_failed_runs = seed_reports.iter().map(|r| r.aggregate.failed_count).sum();
    let total_runtime_ms = seed_reports
        .iter()
        .map(|r| r.aggregate.total_runtime_ms)
        .sum();

    let t1_rates: Vec<f64> = seed_reports
        .iter()
        .map(|r| r.aggregate.top1_success_rate)
        .collect();
    let t5_rates: Vec<f64> = seed_reports
        .iter()
        .map(|r| r.aggregate.top5_success_rate)
        .collect();
    let (mean_top1, std_top1) = mean_std(&t1_rates);
    let (mean_top5, std_top5) = mean_std(&t5_rates);

    let pb_rates: Vec<f64> = seed_reports
        .iter()
        .filter_map(|r| r.aggregate.pb_valid_top1_rate)
        .collect();
    let pb2_rates: Vec<f64> = seed_reports
        .iter()
        .filter_map(|r| r.aggregate.pb_valid_and_le_2a_rate)
        .collect();
    let meds: Vec<f64> = seed_reports
        .iter()
        .filter_map(|r| r.aggregate.median_top1_rmsd_angstrom)
        .collect();

    let per_seed_summaries: Vec<SeedSummaryRow> = seed_reports
        .iter()
        .map(|r| SeedSummaryRow {
            seed: r.seed,
            total_complexes: r.aggregate.total_complexes,
            completed_count: r.aggregate.completed_count,
            failed_count: r.aggregate.failed_count,
            top1_success_count: r.aggregate.top1_success_count,
            top1_success_rate: r.aggregate.top1_success_rate,
            top5_success_count: r.aggregate.top5_success_count,
            top5_success_rate: r.aggregate.top5_success_rate,
            pb_valid_top1_rate: r.aggregate.pb_valid_top1_rate,
            pb_valid_and_le_2a_rate: r.aggregate.pb_valid_and_le_2a_rate,
            median_top1_rmsd_angstrom: r.aggregate.median_top1_rmsd_angstrom,
            total_runtime_ms: r.aggregate.total_runtime_ms,
        })
        .collect();

    let mut by_id: BTreeMap<String, Vec<&BenchComplexResult>> = BTreeMap::new();
    let mut order: Vec<String> = Vec::new();
    if let Some(first) = seed_reports.first() {
        for c in &first.complexes {
            order.push(c.complex_id.clone());
        }
    }
    for rep in seed_reports {
        for c in &rep.complexes {
            by_id.entry(c.complex_id.clone()).or_default().push(c);
        }
    }

    let mut per_complex_summary = Vec::with_capacity(order.len());
    for cid in order {
        let rows = by_id.get(&cid).cloned().unwrap_or_default();
        let rmsds: Vec<f64> = rows
            .iter()
            .filter(|r| r.status == "ok")
            .filter_map(|r| r.top1_rmsd_angstrom)
            .collect();
        let mean_r = if rmsds.is_empty() {
            None
        } else {
            Some(round3(rmsds.iter().sum::<f64>() / rmsds.len() as f64))
        };
        let min_r = rmsds.iter().copied().reduce(f64::min).map(round3);
        let max_r = rmsds.iter().copied().reduce(f64::max).map(round3);
        let lig = rows.iter().find_map(|r| r.ligand_res_name.clone());
        per_complex_summary.push(PerComplexMultiSeedSummary {
            complex_id: cid,
            ligand_res_name: lig,
            mean_top1_rmsd_angstrom: mean_r,
            min_top1_rmsd_angstrom: min_r,
            max_top1_rmsd_angstrom: max_r,
            top1_pass_seeds: rows
                .iter()
                .filter(|r| r.status == "ok" && r.top1_success_le_2a)
                .count(),
            top5_pass_seeds: rows
                .iter()
                .filter(|r| r.status == "ok" && r.top5_success_le_2a)
                .count(),
            pb_valid_seeds: rows
                .iter()
                .filter(|r| r.status == "ok" && r.top1_pb_valid == Some(true))
                .count(),
            pb_valid_and_le_2a_seeds: rows
                .iter()
                .filter(|r| r.status == "ok" && r.top1_pb_valid_and_le_2a == Some(true))
                .count(),
            failed_seeds: rows.iter().filter(|r| r.status != "ok").count(),
            total_seeds: rows.len(),
        });
    }

    let agg = MultiSeedAggregateSummary {
        total_complexes,
        seed_count,
        total_runs,
        total_completed_runs,
        total_failed_runs,
        mean_top1_success_rate: mean_top1,
        std_top1_success_rate: std_top1,
        mean_top5_success_rate: mean_top5,
        std_top5_success_rate: std_top5,
        mean_pb_valid_top1_rate: if pb_rates.is_empty() {
            None
        } else {
            Some(mean_std(&pb_rates).0)
        },
        mean_pb_valid_and_le_2a_rate: if pb2_rates.is_empty() {
            None
        } else {
            Some(mean_std(&pb2_rates).0)
        },
        mean_median_top1_rmsd_angstrom: if meds.is_empty() {
            None
        } else {
            Some(round3(meds.iter().sum::<f64>() / meds.len() as f64))
        },
        total_runtime_ms,
    };

    (agg, per_seed_summaries, per_complex_summary)
}

fn compute_single_protocol_fingerprint(report: &BenchReport) -> String {
    let ids = report
        .complexes
        .iter()
        .map(|c| c.complex_id.as_str())
        .collect::<Vec<_>>()
        .join(",");
    let preimage = format!(
        "schema={}|suite={}|engine={}|prep={}|protonation={}|seed={}|exh={}|pad={:.2}|ids={ids}",
        report.schema,
        report.suite,
        report.scoring_function,
        report.prep_protocol_version,
        report.protonation_mode,
        report.seed,
        report.exhaustiveness,
        report.padding_angstrom,
    );
    sha256_hex(preimage.as_bytes())
}

fn compute_multiseed_protocol_fingerprint(report: &MultiSeedBenchReport) -> String {
    let seeds_csv = report
        .seeds
        .iter()
        .map(u64::to_string)
        .collect::<Vec<_>>()
        .join(",");
    let preimage = format!(
        "schema={}|suite={}|engine={}|prep={}|protonation={}|seeds={seeds_csv}|exh={}|pad={:.2}|n={}",
        report.schema,
        report.suite,
        report.scoring_function,
        report.prep_protocol_version,
        report.protonation_mode,
        report.exhaustiveness,
        report.padding_angstrom,
        report.aggregate.total_complexes,
    );
    sha256_hex(preimage.as_bytes())
}

/// Validates a `BenchReport` against strict scientific accounting & schema invariants.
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
    let expected_fp = compute_single_protocol_fingerprint(report);
    if !report
        .protocol_fingerprint_sha256
        .eq_ignore_ascii_case(&expected_fp)
    {
        return Err(format!(
            "protocol_fingerprint_sha256 mismatch: reported '{}', expected '{expected_fp}'",
            report.protocol_fingerprint_sha256
        ));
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
    let mut seen_complexes = std::collections::BTreeSet::new();
    for c in &report.complexes {
        if !seen_complexes.insert(c.complex_id.clone()) {
            return Err(format!("duplicate complex_id '{}' in bench report", c.complex_id));
        }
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
                let expected_top5_ok = c.top5_best_rmsd_angstrom.map(|r5| r5 <= 2.0).unwrap_or(false);
                if c.top5_success_le_2a != expected_top5_ok {
                    return Err(format!(
                        "{}: top5_success_le_2a flag ({}) inconsistent with top5_best_rmsd_angstrom={:?}",
                        c.complex_id, c.top5_success_le_2a, c.top5_best_rmsd_angstrom
                    ));
                }
                if let Some(ref st) = c.top1_pose_trust_status {
                    if !matches!(st.as_str(), "valid" | "caution" | "invalid") {
                        return Err(format!(
                            "{}: invalid top1_pose_trust_status '{st}' (expected valid|caution|invalid)",
                            c.complex_id
                        ));
                    }
                    let expected_pb = Some(st == "valid");
                    if c.top1_pb_valid != expected_pb {
                        return Err(format!(
                            "{}: top1_pose_trust_status='{st}' disagrees with top1_pb_valid={:?}",
                            c.complex_id, c.top1_pb_valid
                        ));
                    }
                } else if c.top1_pb_valid.is_some() {
                    return Err(format!(
                        "{}: top1_pb_valid={:?} present without top1_pose_trust_status",
                        c.complex_id, c.top1_pb_valid
                    ));
                }
                if let Some(pb) = c.top1_pb_valid {
                    let expected_joint = Some(pb && c.top1_success_le_2a);
                    if c.top1_pb_valid_and_le_2a != expected_joint {
                        return Err(format!(
                            "{}: top1_pb_valid_and_le_2a ({:?}) inconsistent with top1_pb_valid={pb} and top1_success_le_2a={}",
                            c.complex_id, c.top1_pb_valid_and_le_2a, c.top1_success_le_2a
                        ));
                    }
                }
            }
            "failed" => {
                if c.error.as_deref().map(str::trim).unwrap_or("").is_empty() {
                    return Err(format!(
                        "{}: status='failed' must carry a non-empty error message",
                        c.complex_id
                    ));
                }
                if c.top1_success_le_2a
                    || c.top5_success_le_2a
                    || c.top1_pb_valid == Some(true)
                    || c.top1_pb_valid_and_le_2a == Some(true)
                    || c.top1_pose_trust_status.as_deref() == Some("valid")
                {
                    return Err(format!(
                        "{}: failed complex cannot be marked as a redocking or Pose Trust success",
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
    let opt_close = |a: Option<f64>, b: Option<f64>, tol: f64| -> bool {
        match (a, b) {
            (Some(x), Some(y)) => (x - y).abs() <= tol,
            (None, None) => true,
            _ => false,
        }
    };
    if report.aggregate.completed_count != expected.completed_count
        || report.aggregate.failed_count != expected.failed_count
        || report.aggregate.top1_success_count != expected.top1_success_count
        || report.aggregate.top5_success_count != expected.top5_success_count
        || (report.aggregate.top1_success_rate - expected.top1_success_rate).abs() > 1e-6
        || (report.aggregate.top5_success_rate - expected.top5_success_rate).abs() > 1e-6
        || report.aggregate.pb_valid_top1_count != expected.pb_valid_top1_count
        || !opt_close(
            report.aggregate.pb_valid_top1_rate,
            expected.pb_valid_top1_rate,
            1e-4,
        )
        || report.aggregate.pb_valid_and_le_2a_count != expected.pb_valid_and_le_2a_count
        || !opt_close(
            report.aggregate.pb_valid_and_le_2a_rate,
            expected.pb_valid_and_le_2a_rate,
            1e-4,
        )
        || !opt_close(
            report.aggregate.median_top1_rmsd_angstrom,
            expected.median_top1_rmsd_angstrom,
            2e-3,
        )
    {
        return Err("aggregate summary does not match per-complex results".to_string());
    }
    Ok(())
}

pub fn validate_multiseed_report(report: &MultiSeedBenchReport) -> Result<(), String> {
    if report.schema != BENCH_MULTISEED_SCHEMA_VERSION {
        return Err(format!(
            "unsupported multiseed bench schema '{}', expected '{BENCH_MULTISEED_SCHEMA_VERSION}'",
            report.schema
        ));
    }
    if report.protocol_fingerprint_sha256.len() != 64
        || !report
            .protocol_fingerprint_sha256
            .bytes()
            .all(|b| b.is_ascii_hexdigit())
    {
        return Err(
            "multiseed protocol_fingerprint_sha256 must be a 64-char hex SHA-256".to_string(),
        );
    }
    if report.seed_reports.is_empty() || report.seed_reports.len() != report.seeds.len() {
        return Err("seed_reports length must match seeds length and be non-empty".to_string());
    }
    let mut seen_seeds = std::collections::BTreeSet::new();
    let mut expected_complex_set: Option<std::collections::BTreeSet<String>> = None;
    for (idx, (declared_seed, sr)) in report
        .seeds
        .iter()
        .zip(report.seed_reports.iter())
        .enumerate()
    {
        if !seen_seeds.insert(*declared_seed) {
            return Err(format!("duplicate seed {declared_seed} in multiseed report"));
        }
        if sr.seed != *declared_seed {
            return Err(format!(
                "seed_reports[{idx}].seed ({}) does not match declared seeds[{idx}] ({declared_seed})",
                sr.seed
            ));
        }
        if sr.suite != report.suite
            || sr.engine != report.engine
            || sr.engine_version != report.engine_version
            || sr.prep_protocol_version != report.prep_protocol_version
            || sr.protonation_mode != report.protonation_mode
            || sr.scoring_function != report.scoring_function
            || sr.exhaustiveness != report.exhaustiveness
            || (sr.padding_angstrom - report.padding_angstrom).abs() > 1e-4
        {
            return Err(format!(
                "seed_reports[{idx}] scientific protocol metadata disagrees with multiseed report header"
            ));
        }
        validate_bench_report(sr)?;
        let cset: std::collections::BTreeSet<String> =
            sr.complexes.iter().map(|c| c.complex_id.clone()).collect();
        if let Some(ref first_set) = expected_complex_set {
            if &cset != first_set {
                return Err(format!(
                    "seed_reports[{idx}] (seed {}) complex set differs from seed_reports[0]",
                    sr.seed
                ));
            }
        } else {
            expected_complex_set = Some(cset);
        }
    }
    let (expected_agg, expected_per_seed, expected_per_complex) =
        summarize_multiseed_reports(&report.seed_reports);
    let opt_close = |a: Option<f64>, b: Option<f64>, tol: f64| -> bool {
        match (a, b) {
            (Some(x), Some(y)) => (x - y).abs() <= tol,
            (None, None) => true,
            _ => false,
        }
    };
    if report.aggregate.total_complexes != expected_agg.total_complexes
        || report.aggregate.seed_count != expected_agg.seed_count
        || report.aggregate.total_runs != expected_agg.total_runs
        || report.aggregate.total_completed_runs != expected_agg.total_completed_runs
        || report.aggregate.total_failed_runs != expected_agg.total_failed_runs
        || (report.aggregate.mean_top1_success_rate - expected_agg.mean_top1_success_rate).abs()
            > 1e-4
        || (report.aggregate.std_top1_success_rate - expected_agg.std_top1_success_rate).abs()
            > 1e-4
        || (report.aggregate.mean_top5_success_rate - expected_agg.mean_top5_success_rate).abs()
            > 1e-4
        || (report.aggregate.std_top5_success_rate - expected_agg.std_top5_success_rate).abs()
            > 1e-4
        || !opt_close(
            report.aggregate.mean_pb_valid_top1_rate,
            expected_agg.mean_pb_valid_top1_rate,
            1e-4,
        )
        || !opt_close(
            report.aggregate.mean_pb_valid_and_le_2a_rate,
            expected_agg.mean_pb_valid_and_le_2a_rate,
            1e-4,
        )
        || !opt_close(
            report.aggregate.mean_median_top1_rmsd_angstrom,
            expected_agg.mean_median_top1_rmsd_angstrom,
            2e-3,
        )
    {
        return Err("multiseed aggregate summary does not match seed_reports".to_string());
    }
    let expected_ms_fp = compute_multiseed_protocol_fingerprint(report);
    if !report
        .protocol_fingerprint_sha256
        .eq_ignore_ascii_case(&expected_ms_fp)
    {
        return Err(format!(
            "multiseed protocol_fingerprint_sha256 mismatch: reported '{}', expected '{expected_ms_fp}'",
            report.protocol_fingerprint_sha256
        ));
    }
    if report.per_seed_summaries.len() != expected_per_seed.len() {
        return Err("per_seed_summaries length does not match seed_reports".to_string());
    }
    for (actual, exp) in report
        .per_seed_summaries
        .iter()
        .zip(expected_per_seed.iter())
    {
        if actual.seed != exp.seed
            || actual.total_complexes != exp.total_complexes
            || actual.completed_count != exp.completed_count
            || actual.failed_count != exp.failed_count
            || actual.top1_success_count != exp.top1_success_count
            || actual.top5_success_count != exp.top5_success_count
            || (actual.top1_success_rate - exp.top1_success_rate).abs() > 1e-6
            || (actual.top5_success_rate - exp.top5_success_rate).abs() > 1e-6
            || !opt_close(actual.pb_valid_top1_rate, exp.pb_valid_top1_rate, 1e-4)
            || !opt_close(
                actual.pb_valid_and_le_2a_rate,
                exp.pb_valid_and_le_2a_rate,
                1e-4,
            )
            || !opt_close(
                actual.median_top1_rmsd_angstrom,
                exp.median_top1_rmsd_angstrom,
                2e-3,
            )
        {
            return Err(format!(
                "per_seed_summaries entry for seed {} does not match raw seed_report",
                actual.seed
            ));
        }
    }
    if report.per_complex_summary.len() != expected_per_complex.len() {
        return Err("per_complex_summary length does not match raw seed_reports".to_string());
    }
    let exp_pc_map: BTreeMap<&str, &PerComplexMultiSeedSummary> = expected_per_complex
        .iter()
        .map(|c| (c.complex_id.as_str(), c))
        .collect();
    let mut seen_pc = std::collections::BTreeSet::new();
    for actual in &report.per_complex_summary {
        if !seen_pc.insert(actual.complex_id.as_str()) {
            return Err(format!(
                "duplicate complex '{}' in per_complex_summary",
                actual.complex_id
            ));
        }
        let Some(exp) = exp_pc_map.get(actual.complex_id.as_str()) else {
            return Err(format!(
                "per_complex_summary contains unknown complex '{}'",
                actual.complex_id
            ));
        };
        if actual.top1_pass_seeds != exp.top1_pass_seeds
            || actual.top5_pass_seeds != exp.top5_pass_seeds
            || actual.pb_valid_seeds != exp.pb_valid_seeds
            || actual.pb_valid_and_le_2a_seeds != exp.pb_valid_and_le_2a_seeds
            || actual.failed_seeds != exp.failed_seeds
            || actual.total_seeds != exp.total_seeds
            || !opt_close(
                actual.mean_top1_rmsd_angstrom,
                exp.mean_top1_rmsd_angstrom,
                2e-3,
            )
            || !opt_close(
                actual.min_top1_rmsd_angstrom,
                exp.min_top1_rmsd_angstrom,
                2e-3,
            )
            || !opt_close(
                actual.max_top1_rmsd_angstrom,
                exp.max_top1_rmsd_angstrom,
                2e-3,
            )
        {
            return Err(format!(
                "per_complex_summary for '{}' does not match raw seed_reports (reported top1={}/{}, pb={}/{}, raw top1={}/{}, pb={}/{})",
                actual.complex_id,
                actual.top1_pass_seeds,
                actual.total_seeds,
                actual.pb_valid_seeds,
                actual.total_seeds,
                exp.top1_pass_seeds,
                exp.total_seeds,
                exp.pb_valid_seeds,
                exp.total_seeds
            ));
        }
    }
    Ok(())
}

fn find_bundled_bin_dir(fixtures_dir: &Path) -> Option<PathBuf> {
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

fn resolve_pdb_path(
    fixtures_dir: &Path,
    pdb_dir: Option<&Path>,
    suite: &str,
    complex_id: &str,
) -> Option<PathBuf> {
    if let Some(dir) = pdb_dir {
        for name in [
            format!("{complex_id}.pdb"),
            format!("{}.pdb", complex_id.to_ascii_lowercase()),
        ] {
            let p = dir.join(name);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    let direct = fixtures_dir.join(format!("{complex_id}.pdb"));
    if direct.is_file() {
        return Some(direct);
    }
    let sub = if suite == "astex85" {
        "bench_astex85"
    } else {
        "bench_smoke"
    };
    let nested = fixtures_dir.join(sub).join(format!("{complex_id}.pdb"));
    if nested.is_file() {
        return Some(nested);
    }
    None
}

fn load_suite_entries(suite: &str, fixtures_dir: &Path) -> Result<Vec<SuiteEntry>, String> {
    match suite {
        "smoke" => Ok(SMOKE_SUITE_IDS
            .iter()
            .map(|(cid, ccd, desc)| SuiteEntry {
                complex_id: (*cid).to_string(),
                ligand_ccd: ccd.map(str::to_string),
                description: (*desc).to_string(),
            })
            .collect()),
        "astex85" => {
            let mpath = fixtures_dir.join("bench_astex85").join("manifest.json");
            let text = fs::read_to_string(&mpath).map_err(|e| {
                format!(
                    "failed to read Astex85 manifest at {}: {e}",
                    mpath.display()
                )
            })?;
            let mf: AstexManifestFile = serde_json::from_str(&text)
                .map_err(|e| format!("invalid Astex85 manifest JSON: {e}"))?;
            if mf.complexes.len() != 85 {
                return Err(format!(
                    "Astex85 manifest must contain 85 entries, found {}",
                    mf.complexes.len()
                ));
            }
            Ok(mf
                .complexes
                .into_iter()
                .map(|e| SuiteEntry {
                    complex_id: e.complex_id.to_ascii_uppercase(),
                    ligand_ccd: Some(e.ligand_ccd.to_ascii_uppercase()),
                    description: format!("Astex Diverse Set ({})", e.astex_key),
                })
                .collect())
        }
        other => Err(format!(
            "unsupported bench suite '{other}' (supported: smoke | astex85)"
        )),
    }
}

fn make_failed_result(
    entry: &SuiteEntry,
    heavy_atoms: usize,
    rotatable_bonds: usize,
    audit_codes: Vec<String>,
    runtime_ms: u64,
    err: String,
) -> BenchComplexResult {
    BenchComplexResult {
        complex_id: entry.complex_id.clone(),
        description: entry.description.clone(),
        ligand_res_name: entry.ligand_ccd.clone(),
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
        top1_pose_trust_status: None,
        top1_pose_trust_passed_checks: None,
        top1_pb_valid: None,
        top1_pb_valid_and_le_2a: None,
        runtime_ms,
        error: Some(err),
    }
}

#[allow(clippy::too_many_arguments)]
fn run_single_complex(
    entry: &SuiteEntry,
    suite: &str,
    fixtures_dir: &Path,
    pdb_dir: Option<&Path>,
    bundled_bin_dir: Option<&Path>,
    scoring_fn: ScoringFunction,
    vina_bin: Option<&str>,
    seed: u64,
    exhaustiveness: u32,
    padding: f32,
    per_job_cpus: Option<u32>,
) -> (BenchComplexResult, Option<String>) {
    let t0 = Instant::now();
    let cid = entry.complex_id.as_str();
    let Some(pdb_path) = resolve_pdb_path(fixtures_dir, pdb_dir, suite, cid) else {
        return (
            make_failed_result(
                entry,
                0,
                0,
                Vec::new(),
                t0.elapsed().as_millis() as u64,
                format!("fixture PDB not found for {cid}"),
            ),
            None,
        );
    };

    let mut core = StudioCore::new(fixtures_dir.to_path_buf());
    if let Some(bin_dir) = bundled_bin_dir {
        core = core.with_bundled_bin_dir(bin_dir.to_path_buf());
    }

    // Always register with canonical preferred ligand CCD when present so multi-HETATM structures
    // (e.g. Astex85 complexes with HEM/NAG/UMP/ADP cofactors) select the exact benchmark ligand.
    match fs::read_to_string(&pdb_path) {
        Ok(content) => {
            if let Err(err) = core.register_receptor_with_preferred_ligand(
                UploadReceptorRequest {
                    filename: format!("{cid}.pdb"),
                    content,
                    id: Some(cid.to_string()),
                    format: Some(ReceptorFormat::Pdb),
                },
                entry.ligand_ccd.as_deref(),
            ) {
                return (
                    make_failed_result(
                        entry,
                        0,
                        0,
                        Vec::new(),
                        t0.elapsed().as_millis() as u64,
                        format!("failed to register {cid}: {err}"),
                    ),
                    None,
                );
            }
        }
        Err(err) => {
            return (
                make_failed_result(
                    entry,
                    0,
                    0,
                    Vec::new(),
                    t0.elapsed().as_millis() as u64,
                    format!("failed to read {}: {err}", pdb_path.display()),
                ),
                None,
            );
        }
    }

    let prep_cfg = PrepConfig {
        protonation_mode: ProtonationMode::PhysiologicalPh74,
        ..Default::default()
    };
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
        .filter(|s| !s.is_empty())
        .or_else(|| entry.ligand_ccd.clone());

    let grid_box = match core.auto_grid_box(cid, padding) {
        Ok(gb) => gb,
        Err(err) => {
            return (
                make_failed_result(
                    entry,
                    heavy_atoms,
                    rotatable_bonds,
                    audit_codes,
                    t0.elapsed().as_millis() as u64,
                    format!("auto_grid_box failed: {err}"),
                ),
                None,
            );
        }
    };

    let spec = DockingJobSpec {
        complex_id: cid.to_string(),
        pipeline: ApexPipeline::AutoDockVina,
        grid_box,
        prep: prep_cfg,
        scoring: ScoringConfig {
            scoring_function: scoring_fn,
            ..Default::default()
        },
        execution: ExecutionConfig {
            vina_bin_path: vina_bin.map(str::to_string),
            timeout_secs: 300,
            ..Default::default()
        },
        runtime: RuntimeConfig {
            threads: per_job_cpus.unwrap_or(0),
            ..Default::default()
        },
        exhaustiveness,
        num_modes: 9,
        seed,
        ..Default::default()
    };

    match core.run_docking_job(spec) {
        Ok(job) => {
            let eng_ver = if job.binary_version.trim().is_empty() {
                None
            } else {
                Some(job.binary_version.clone())
            };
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
            let pt = top1.and_then(|p| p.pose_trust.as_ref());
            let pt_status = pt.map(|t| t.status.clone());
            let pt_passed = pt.map(|t| t.passed_checks);
            let pb_valid = pt.map(|t| t.status == "valid");

            if let Some(r1) = top1_rmsd {
                let r5 = top5_best.unwrap_or(r1);
                let top1_ok = r1 <= 2.0;
                let pb_and_le2 = pb_valid.map(|v| v && top1_ok);
                (
                    BenchComplexResult {
                        complex_id: cid.to_string(),
                        description: entry.description.clone(),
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
                        top1_success_le_2a: top1_ok,
                        top5_success_le_2a: r5 <= 2.0,
                        top1_pose_trust_status: pt_status,
                        top1_pose_trust_passed_checks: pt_passed,
                        top1_pb_valid: pb_valid,
                        top1_pb_valid_and_le_2a: pb_and_le2,
                        runtime_ms: t0.elapsed().as_millis() as u64,
                        error: None,
                    },
                    eng_ver,
                )
            } else {
                (
                    make_failed_result(
                        entry,
                        heavy_atoms,
                        rotatable_bonds,
                        audit_codes,
                        t0.elapsed().as_millis() as u64,
                        "docking produced no pose with crystal_rmsd_angstrom".to_string(),
                    ),
                    eng_ver,
                )
            }
        }
        Err(err) => (
            make_failed_result(
                entry,
                heavy_atoms,
                rotatable_bonds,
                audit_codes,
                t0.elapsed().as_millis() as u64,
                err.to_string(),
            ),
            None,
        ),
    }
}

#[allow(clippy::too_many_arguments)]
fn run_suite_for_seed(
    entries: &[SuiteEntry],
    suite: &str,
    engine: &str,
    scoring_fn: ScoringFunction,
    fixtures_dir: &Path,
    pdb_dir: Option<&Path>,
    bundled_bin_dir: Option<&Path>,
    vina_bin: Option<&str>,
    seed: u64,
    exhaustiveness: u32,
    padding: f32,
    jobs: usize,
) -> Result<BenchReport, String> {
    let n = entries.len();
    let workers = jobs.max(1).min(n.max(1));
    let per_job_cpus = if workers > 1 { Some(2) } else { None };
    let slots: Mutex<Vec<Option<BenchComplexResult>>> = Mutex::new(vec![None; n]);
    let eng_ver_slot: Mutex<String> = Mutex::new(String::new());
    let next_idx = AtomicUsize::new(0);
    let done_count = AtomicUsize::new(0);

    std::thread::scope(|s| {
        for _ in 0..workers {
            s.spawn(|| loop {
                let idx = next_idx.fetch_add(1, Ordering::Relaxed);
                if idx >= n {
                    break;
                }
                let (res, ver_opt) = run_single_complex(
                    &entries[idx],
                    suite,
                    fixtures_dir,
                    pdb_dir,
                    bundled_bin_dir,
                    scoring_fn,
                    vina_bin,
                    seed,
                    exhaustiveness,
                    padding,
                    per_job_cpus,
                );
                if let Some(v) = ver_opt {
                    let mut guard = eng_ver_slot.lock().unwrap();
                    if guard.is_empty() {
                        *guard = v;
                    }
                }
                let done = done_count.fetch_add(1, Ordering::Relaxed) + 1;
                if n >= 20 && (done % 10 == 0 || done == n) {
                    eprintln!(
                        "[kite-bench] suite={suite} seed={seed}: {done}/{n} ({} -> {} rmsd={:?})",
                        res.complex_id, res.status, res.top1_rmsd_angstrom
                    );
                }
                slots.lock().unwrap()[idx] = Some(res);
            });
        }
    });

    let results: Vec<BenchComplexResult> = slots
        .into_inner()
        .unwrap()
        .into_iter()
        .map(|o| o.expect("all benchmark slots filled"))
        .collect();
    let engine_version_seen = eng_ver_slot.into_inner().unwrap();

    let aggregate = summarize_bench_results(&results);
    let fingerprint_input = format!(
        "schema={BENCH_SCHEMA_VERSION}|suite={suite}|engine={engine}|prep={PREP_PROTOCOL_VERSION}|protonation=physiological_ph74|seed={seed}|exh={exhaustiveness}|pad={padding:.2}|ids={}",
        entries
            .iter()
            .map(|e| e.complex_id.as_str())
            .collect::<Vec<_>>()
            .join(",")
    );
    let report = BenchReport {
        schema: BENCH_SCHEMA_VERSION.to_string(),
        suite: suite.to_string(),
        engine: format!("AutoDock Vina ({engine})"),
        engine_version: if engine_version_seen.is_empty() {
            "unknown".to_string()
        } else {
            engine_version_seen
        },
        scoring_function: engine.to_string(),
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
    Ok(report)
}

struct CompareComplexEntry {
    mean_top1_rmsd: Option<f64>,
    pass_top1: bool,
    top1_success_fraction: f64,
    total_seeds: usize,
    seed_ids: Vec<u64>,
}

struct LoadedCompareReport {
    suite: String,
    prep_protocol_version: String,
    top1_success_rate: f64,
    top5_success_rate: f64,
    seed_ids: Vec<u64>,
    per_complex: BTreeMap<String, CompareComplexEntry>,
}

fn load_any_report_per_complex(path: &Path) -> Result<LoadedCompareReport, String> {
    let text = fs::read_to_string(path)
        .map_err(|e| format!("failed to read {}: {e}", path.display()))?;
    let val: serde_json::Value = serde_json::from_str(&text)
        .map_err(|e| format!("malformed JSON in {}: {e}", path.display()))?;
    let schema = val
        .get("schema")
        .and_then(|v| v.as_str())
        .unwrap_or_default();
    if schema == BENCH_MULTISEED_SCHEMA_VERSION {
        let rep: MultiSeedBenchReport =
            serde_json::from_value(val).map_err(|e| format!("invalid multiseed report: {e}"))?;
        validate_multiseed_report(&rep)?;
        // Reconstruct all per-complex statistics strictly from raw seed_reports rather than
        // trusting cached summary fields.
        let (recomputed_agg, _, recomputed_pc) = summarize_multiseed_reports(&rep.seed_reports);
        let mut seed_ids: Vec<u64> = rep.seed_reports.iter().map(|sr| sr.seed).collect();
        seed_ids.sort_unstable();
        let mut map = BTreeMap::new();
        for c in &recomputed_pc {
            let denom = c.total_seeds.max(1);
            let frac = (c.top1_pass_seeds as f64) / (denom as f64);
            let pass_t1 = c.top1_pass_seeds * 2 >= denom;
            map.insert(
                c.complex_id.clone(),
                CompareComplexEntry {
                    mean_top1_rmsd: c.mean_top1_rmsd_angstrom,
                    pass_top1: pass_t1,
                    top1_success_fraction: frac,
                    total_seeds: denom,
                    seed_ids: seed_ids.clone(),
                },
            );
        }
        Ok(LoadedCompareReport {
            suite: rep.suite,
            prep_protocol_version: rep.prep_protocol_version,
            top1_success_rate: recomputed_agg.mean_top1_success_rate,
            top5_success_rate: recomputed_agg.mean_top5_success_rate,
            seed_ids,
            per_complex: map,
        })
    } else {
        let rep: BenchReport =
            serde_json::from_value(val).map_err(|e| format!("invalid bench report: {e}"))?;
        validate_bench_report(&rep)?;
        let expected_agg = summarize_bench_results(&rep.complexes);
        let seed_ids = vec![rep.seed];
        let mut map = BTreeMap::new();
        for c in &rep.complexes {
            map.insert(
                c.complex_id.clone(),
                CompareComplexEntry {
                    mean_top1_rmsd: c.top1_rmsd_angstrom,
                    pass_top1: c.top1_success_le_2a,
                    top1_success_fraction: if c.top1_success_le_2a { 1.0 } else { 0.0 },
                    total_seeds: 1,
                    seed_ids: seed_ids.clone(),
                },
            );
        }
        Ok(LoadedCompareReport {
            suite: rep.suite,
            prep_protocol_version: rep.prep_protocol_version,
            top1_success_rate: expected_agg.top1_success_rate,
            top5_success_rate: expected_agg.top5_success_rate,
            seed_ids,
            per_complex: map,
        })
    }
}

fn compare_bench_reports(base_path: &Path, cand_path: &Path) -> Result<(), String> {
    let base = load_any_report_per_complex(base_path)?;
    let cand = load_any_report_per_complex(cand_path)?;
    let (suite_a, prep_a, t1_a, t5_a, seeds_a, map_a) = (
        base.suite,
        base.prep_protocol_version,
        base.top1_success_rate,
        base.top5_success_rate,
        base.seed_ids,
        base.per_complex,
    );
    let (suite_b, prep_b, t1_b, t5_b, seeds_b, map_b) = (
        cand.suite,
        cand.prep_protocol_version,
        cand.top1_success_rate,
        cand.top5_success_rate,
        cand.seed_ids,
        cand.per_complex,
    );

    if suite_a != suite_b {
        return Err(format!(
            "cannot compare benchmark reports from different suites ('{suite_a}' vs '{suite_b}')"
        ));
    }
    if seeds_a != seeds_b {
        return Err(format!(
            "cannot run paired comparison on mismatched seed sets (baseline={seeds_a:?} vs candidate={seeds_b:?})"
        ));
    }
    if map_a.len() != map_b.len() || map_a.keys().any(|k| !map_b.contains_key(k)) {
        return Err(format!(
            "cannot compare benchmark reports with mismatched complex sets ({} vs {} complexes)",
            map_a.len(),
            map_b.len()
        ));
    }

    let mut wins = 0usize;
    let mut ties = 0usize;
    let mut losses = 0usize;
    let mut deltas = Vec::new();
    let mut paired_frac_a: Vec<f64> = Vec::new();
    let mut paired_frac_b: Vec<f64> = Vec::new();
    let mut regressions = Vec::new();
    let mut improvements = Vec::new();

    for (cid, entry_a) in &map_a {
        let entry_b = &map_b[cid];
        if entry_a.total_seeds != entry_b.total_seeds || entry_a.seed_ids != entry_b.seed_ids {
            return Err(format!(
                "complex '{cid}' seed identity mismatch between baseline ({:?}) and candidate ({:?})",
                entry_a.seed_ids, entry_b.seed_ids
            ));
        }
        let (pa1, pb1) = (&entry_a.pass_top1, &entry_b.pass_top1);
        paired_frac_a.push(entry_a.top1_success_fraction);
        paired_frac_b.push(entry_b.top1_success_fraction);
        if let (Some(ra), Some(rb)) = (entry_a.mean_top1_rmsd, entry_b.mean_top1_rmsd) {
            let d = round3(rb - ra);
            deltas.push(d);
            if (*pb1 && !*pa1) || d < -0.25 {
                wins += 1;
                if d <= -0.5 || (*pb1 && !*pa1) {
                    improvements.push(serde_json::json!({
                        "complex_id": cid,
                        "baseline_rmsd": ra,
                        "candidate_rmsd": rb,
                        "delta_rmsd": d,
                        "flipped_to_pass": *pb1 && !*pa1,
                    }));
                }
            } else if (!*pb1 && *pa1) || d > 0.25 {
                losses += 1;
                if d >= 0.5 || (!*pb1 && *pa1) {
                    regressions.push(serde_json::json!({
                        "complex_id": cid,
                        "baseline_rmsd": ra,
                        "candidate_rmsd": rb,
                        "delta_rmsd": d,
                        "flipped_to_fail": !*pb1 && *pa1,
                    }));
                }
            } else {
                ties += 1;
            }
        }
    }

    let mean_delta = if deltas.is_empty() {
        0.0
    } else {
        round3(deltas.iter().sum::<f64>() / deltas.len() as f64)
    };
    let med_delta = compute_median(deltas);
    let bootstrap_seed: u64 = 2026_1230;
    let bootstrap_resamples: usize = 10_000;
    let n_paired = paired_frac_a.len().max(1) as f64;
    let exact_base_rate = paired_frac_a.iter().sum::<f64>() / n_paired;
    let exact_cand_rate = paired_frac_b.iter().sum::<f64>() / n_paired;
    let exact_delta = exact_cand_rate - exact_base_rate;
    let (boot_lo, boot_hi) = paired_bootstrap_ci(
        &paired_frac_b,
        &paired_frac_a,
        bootstrap_resamples,
        bootstrap_seed,
    );

    let out = serde_json::json!({
        "suite_baseline": suite_a,
        "suite_candidate": suite_b,
        "prep_baseline": prep_a,
        "prep_candidate": prep_b,
        "paired_complexes": paired_frac_a.len(),
        "top1_success_rate_baseline": round4(exact_base_rate),
        "top1_success_rate_candidate": round4(exact_cand_rate),
        "top1_success_rate_delta": round4(exact_delta),
        "top1_reported_summary_baseline": t1_a,
        "top1_reported_summary_candidate": t1_b,
        "top1_paired_bootstrap_ci95": {
            "estimator": "paired_per_complex_seed_success_fraction",
            "resamples": bootstrap_resamples,
            "seed": bootstrap_seed,
            "unit": "complex",
            "point_estimate": round4(exact_delta),
            "lower": round4(boot_lo),
            "upper": round4(boot_hi),
            "excludes_zero": boot_lo > 0.0 || boot_hi < 0.0,
        },
        "top5_success_rate_baseline": t5_a,
        "top5_success_rate_candidate": t5_b,
        "top5_success_rate_delta": round4(t5_b - t5_a),
        "mean_delta_rmsd_angstrom": mean_delta,
        "median_delta_rmsd_angstrom": med_delta,
        "wins": wins,
        "ties": ties,
        "losses": losses,
        "g3_gate_non_inferior": exact_delta >= -1e-6 && boot_lo >= -0.05,
        "notable_improvements": improvements,
        "notable_regressions": regressions,
    });
    println!(
        "{}",
        serde_json::to_string_pretty(&out).map_err(|e| e.to_string())?
    );
    Ok(())
}

/// Deterministic paired complex-level percentile bootstrap 95% confidence interval (`n_resamples >= 10_000`).
fn paired_bootstrap_ci(cand: &[f64], base: &[f64], n_resamples: usize, seed: u64) -> (f64, f64) {
    let n = cand.len().min(base.len());
    if n == 0 || n_resamples == 0 {
        return (0.0, 0.0);
    }
    let diffs: Vec<f64> = (0..n).map(|i| cand[i] - base[i]).collect();
    let mut rng = seed;
    let mut next_u64 = || -> u64 {
        rng = rng.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = rng;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    };
    let mut samples = Vec::with_capacity(n_resamples);
    let inv_n = 1.0 / (n as f64);
    for _ in 0..n_resamples {
        let mut sum = 0.0_f64;
        for _ in 0..n {
            let idx = (next_u64() as usize) % n;
            sum += diffs[idx];
        }
        samples.push(sum * inv_n);
    }
    samples.sort_by(f64::total_cmp);
    let span = (n_resamples - 1) as f64;
    let lo_idx = (span * 0.025).round() as usize;
    let hi_idx = (span * 0.975).round() as usize;
    (samples[lo_idx], samples[hi_idx])
}

fn print_bench_usage() {
    eprintln!(
        "Usage:\n  \
         kite-cli bench --suite smoke|astex85 [--engine vina|vinardo] [--seed 42 | --seeds 42,43,44] \
         [--exhaustiveness 8] [--padding 4.0] [--jobs N] [--fixtures <dir>] [--pdb-dir <dir>] \
         [--vina-bin <path>] [--out <report.json>]\n  \
         kite-cli bench --verify-report <report.json>\n  \
         kite-cli bench --compare <baseline.json> <candidate.json>"
    );
}

pub fn cmd_bench(args: &[String]) -> Result<(), String> {
    if args.is_empty() || args.iter().any(|a| a == "--help" || a == "-h") {
        print_bench_usage();
        return Ok(());
    }

    let mut suite = "smoke".to_string();
    let mut engine = "vina".to_string();
    let mut seeds: Vec<u64> = vec![42];
    let mut multi_seed_requested = false;
    let mut exhaustiveness: u32 = 8;
    let mut padding: f32 = 4.0;
    let mut jobs_opt: Option<usize> = None;
    let mut fixtures_opt: Option<PathBuf> = None;
    let mut pdb_dir_opt: Option<PathBuf> = None;
    let mut vina_bin: Option<String> = None;
    let mut out_path: Option<PathBuf> = None;
    let mut verify_report: Option<PathBuf> = None;
    let mut compare_pair: Option<(PathBuf, PathBuf)> = None;

    let mut i = 0usize;
    while i < args.len() {
        match args[i].as_str() {
            "--suite" => {
                i += 1;
                suite = args
                    .get(i)
                    .ok_or_else(|| "--suite requires smoke|astex85".to_string())?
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
                let s = raw
                    .parse::<u64>()
                    .map_err(|_| format!("invalid --seed '{raw}'"))?;
                seeds = vec![s];
                multi_seed_requested = false;
            }
            "--seeds" => {
                i += 1;
                let raw = args
                    .get(i)
                    .ok_or_else(|| "--seeds requires comma-separated integers (e.g. 42,43,44)".to_string())?;
                let mut parsed = Vec::new();
                for part in raw.split(',') {
                    let t = part.trim();
                    if t.is_empty() {
                        continue;
                    }
                    parsed.push(
                        t.parse::<u64>()
                            .map_err(|_| format!("invalid seed '{t}' in --seeds"))?,
                    );
                }
                if parsed.is_empty() {
                    return Err("--seeds must contain at least one seed".to_string());
                }
                seeds = parsed;
                multi_seed_requested = true;
            }
            "--exhaustiveness" => {
                i += 1;
                let raw = args.get(i).ok_or_else(|| "--exhaustiveness requires integer".to_string())?;
                exhaustiveness = raw
                    .parse::<u32>()
                    .map_err(|_| format!("invalid --exhaustiveness '{raw}'"))?;
            }
            "--padding" => {
                i += 1;
                let raw = args.get(i).ok_or_else(|| "--padding requires float".to_string())?;
                padding = raw
                    .parse::<f32>()
                    .map_err(|_| format!("invalid --padding '{raw}'"))?;
            }
            "--jobs" => {
                i += 1;
                let raw = args.get(i).ok_or_else(|| "--jobs requires integer".to_string())?;
                jobs_opt = Some(
                    raw.parse::<usize>()
                        .map_err(|_| format!("invalid --jobs '{raw}'"))?
                        .max(1),
                );
            }
            "--fixtures" | "--fixtures-dir" => {
                i += 1;
                let raw = args
                    .get(i)
                    .ok_or_else(|| "--fixtures requires a directory path".to_string())?;
                fixtures_opt = Some(PathBuf::from(raw));
            }
            "--pdb-dir" => {
                i += 1;
                let raw = args
                    .get(i)
                    .ok_or_else(|| "--pdb-dir requires a directory path".to_string())?;
                pdb_dir_opt = Some(PathBuf::from(raw));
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
            "--compare" => {
                i += 1;
                let a = args
                    .get(i)
                    .ok_or_else(|| "--compare requires <baseline.json> <candidate.json>".to_string())?;
                i += 1;
                let b = args
                    .get(i)
                    .ok_or_else(|| "--compare requires <baseline.json> <candidate.json>".to_string())?;
                compare_pair = Some((PathBuf::from(a), PathBuf::from(b)));
            }
            other => {
                return Err(format!("unknown bench flag '{other}'"));
            }
        }
        i += 1;
    }

    if let Some((a, b)) = compare_pair {
        return compare_bench_reports(&a, &b);
    }

    if let Some(verify_path) = verify_report {
        let text = fs::read_to_string(&verify_path)
            .map_err(|e| format!("failed to read {}: {e}", verify_path.display()))?;
        let val: serde_json::Value = serde_json::from_str(&text)
            .map_err(|e| format!("malformed bench JSON in {}: {e}", verify_path.display()))?;
        let schema = val
            .get("schema")
            .and_then(|v| v.as_str())
            .unwrap_or_default();
        if schema == BENCH_MULTISEED_SCHEMA_VERSION {
            let report: MultiSeedBenchReport = serde_json::from_value(val)
                .map_err(|e| format!("malformed multiseed bench JSON: {e}"))?;
            validate_multiseed_report(&report)?;
            println!(
                "{}",
                serde_json::to_string_pretty(&serde_json::json!({
                    "verified": true,
                    "schema": report.schema,
                    "suite": report.suite,
                    "prep_protocol_version": report.prep_protocol_version,
                    "seeds": report.seeds,
                    "total_complexes": report.aggregate.total_complexes,
                    "total_runs": report.aggregate.total_runs,
                    "total_failed_runs": report.aggregate.total_failed_runs,
                    "mean_top1_success_rate": report.aggregate.mean_top1_success_rate,
                    "std_top1_success_rate": report.aggregate.std_top1_success_rate,
                    "mean_top5_success_rate": report.aggregate.mean_top5_success_rate,
                    "mean_pb_valid_top1_rate": report.aggregate.mean_pb_valid_top1_rate,
                    "mean_pb_valid_and_le_2a_rate": report.aggregate.mean_pb_valid_and_le_2a_rate,
                }))
                .map_err(|e| e.to_string())?
            );
        } else {
            let report: BenchReport = serde_json::from_value(val)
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
                    "pb_valid_top1_rate": report.aggregate.pb_valid_top1_rate,
                    "pb_valid_and_le_2a_rate": report.aggregate.pb_valid_and_le_2a_rate,
                }))
                .map_err(|e| e.to_string())?
            );
        }
        return Ok(());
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
    let entries = load_suite_entries(&suite, &fixtures_dir)?;
    let bundled_bin_dir = find_bundled_bin_dir(&fixtures_dir);
    let default_jobs = if entries.len() >= 20 { 6 } else { 1 };
    let jobs = jobs_opt.unwrap_or(default_jobs);

    let pretty = if multi_seed_requested || seeds.len() > 1 {
        let mut seed_reports = Vec::with_capacity(seeds.len());
        for &seed in &seeds {
            let sr = run_suite_for_seed(
                &entries,
                &suite,
                &engine,
                scoring_fn,
                &fixtures_dir,
                pdb_dir_opt.as_deref(),
                bundled_bin_dir.as_deref(),
                vina_bin.as_deref(),
                seed,
                exhaustiveness,
                padding,
                jobs,
            )?;
            seed_reports.push(sr);
        }
        let (aggregate, per_seed_summaries, per_complex_summary) =
            summarize_multiseed_reports(&seed_reports);
        let first = &seed_reports[0];
        let fp_in = format!(
            "schema={BENCH_MULTISEED_SCHEMA_VERSION}|suite={suite}|engine={engine}|prep={PREP_PROTOCOL_VERSION}|protonation=physiological_ph74|seeds={}|exh={exhaustiveness}|pad={padding:.2}|n={}",
            seeds
                .iter()
                .map(u64::to_string)
                .collect::<Vec<_>>()
                .join(","),
            entries.len()
        );
        let multi = MultiSeedBenchReport {
            schema: BENCH_MULTISEED_SCHEMA_VERSION.to_string(),
            suite,
            engine: first.engine.clone(),
            engine_version: first.engine_version.clone(),
            scoring_function: engine,
            prep_protocol_version: PREP_PROTOCOL_VERSION.to_string(),
            protonation_mode: "physiological_ph74".to_string(),
            seeds,
            exhaustiveness,
            padding_angstrom: padding,
            protocol_fingerprint_sha256: sha256_hex(fp_in.as_bytes()),
            aggregate,
            per_seed_summaries,
            per_complex_summary,
            seed_reports,
        };
        validate_multiseed_report(&multi)?;
        serde_json::to_string_pretty(&multi).map_err(|e| e.to_string())?
    } else {
        let report = run_suite_for_seed(
            &entries,
            &suite,
            &engine,
            scoring_fn,
            &fixtures_dir,
            pdb_dir_opt.as_deref(),
            bundled_bin_dir.as_deref(),
            vina_bin.as_deref(),
            seeds[0],
            exhaustiveness,
            padding,
            jobs,
        )?;
        serde_json::to_string_pretty(&report).map_err(|e| e.to_string())?
    };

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
            top1_pose_trust_status: Some("valid".to_string()),
            top1_pose_trust_passed_checks: Some(7),
            top1_pb_valid: Some(true),
            top1_pb_valid_and_le_2a: Some(r1 <= 2.0),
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
            top1_pose_trust_status: None,
            top1_pose_trust_passed_checks: None,
            top1_pb_valid: None,
            top1_pb_valid_and_le_2a: None,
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
        assert_eq!(agg.pb_valid_top1_count, Some(4));
        assert_eq!(agg.pb_valid_and_le_2a_count, Some(3));
        assert_eq!(agg.median_top1_rmsd_angstrom, Some(1.3));
    }

    #[test]
    fn bench_validator_rejects_malformed_reports_and_accepts_valid() {
        let items = vec![sample_ok("2HYY", 1.1, 0.9), sample_failed("1HSG")];
        let mut valid = BenchReport {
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
            protocol_fingerprint_sha256: String::new(),
            aggregate: summarize_bench_results(&items),
            complexes: items,
        };
        valid.protocol_fingerprint_sha256 = compute_single_protocol_fingerprint(&valid);
        assert!(validate_bench_report(&valid).is_ok());

        let mut bad_denom = valid.clone();
        bad_denom.aggregate.total_complexes = 1;
        assert!(validate_bench_report(&bad_denom).is_err());

        let mut bad_err = valid.clone();
        bad_err.complexes[1].error = None;
        assert!(validate_bench_report(&bad_err).is_err());

        let mut bad_r5 = valid.clone();
        bad_r5.complexes[0].top5_best_rmsd_angstrom = Some(2.5);
        assert!(validate_bench_report(&bad_r5).is_err());

        // P1-A tampering probes: pose_trust_status vs pb_valid, pb_valid_top1_count, protocol fingerprint
        let mut bad_pt_status = valid.clone();
        bad_pt_status.complexes[0].top1_pose_trust_status = Some("invalid".to_string());
        assert!(validate_bench_report(&bad_pt_status).is_err());

        let mut bad_pb_cnt = valid.clone();
        bad_pb_cnt.aggregate.pb_valid_top1_count = Some(0);
        assert!(validate_bench_report(&bad_pb_cnt).is_err());

        let mut bad_fp = valid.clone();
        bad_fp.protocol_fingerprint_sha256 = "0".repeat(64);
        assert!(validate_bench_report(&bad_fp).is_err());

        // MultiSeed tampering probes: std_top1_success_rate, mean_median_top1_rmsd_angstrom, multiseed fingerprint
        let seed_reports = vec![valid.clone()];
        let (agg, per_seed, per_complex) = summarize_multiseed_reports(&seed_reports);
        let mut valid_ms = MultiSeedBenchReport {
            schema: BENCH_MULTISEED_SCHEMA_VERSION.to_string(),
            suite: valid.suite.clone(),
            engine: valid.engine.clone(),
            engine_version: valid.engine_version.clone(),
            scoring_function: valid.scoring_function.clone(),
            prep_protocol_version: valid.prep_protocol_version.clone(),
            protonation_mode: valid.protonation_mode.clone(),
            seeds: vec![42],
            exhaustiveness: valid.exhaustiveness,
            padding_angstrom: valid.padding_angstrom,
            protocol_fingerprint_sha256: String::new(),
            aggregate: agg,
            per_seed_summaries: per_seed,
            per_complex_summary: per_complex,
            seed_reports,
        };
        valid_ms.protocol_fingerprint_sha256 = compute_multiseed_protocol_fingerprint(&valid_ms);
        assert!(validate_multiseed_report(&valid_ms).is_ok());

        let mut bad_std = valid_ms.clone();
        bad_std.aggregate.std_top1_success_rate = 0.5;
        assert!(validate_multiseed_report(&bad_std).is_err());

        let mut bad_med = valid_ms.clone();
        bad_med.aggregate.mean_median_top1_rmsd_angstrom = Some(99.0);
        assert!(validate_multiseed_report(&bad_med).is_err());

        let mut bad_ms_fp = valid_ms.clone();
        bad_ms_fp.protocol_fingerprint_sha256 = "0".repeat(64);
        assert!(validate_multiseed_report(&bad_ms_fp).is_err());
    }

    #[test]
    fn astex85_manifest_loads_85_unique_complexes() {
        let fx = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let entries = load_suite_entries("astex85", &fx).expect("load astex85 manifest");
        assert_eq!(entries.len(), 85);
        assert!(entries.iter().all(|e| e.ligand_ccd.is_some()));
    }
}
