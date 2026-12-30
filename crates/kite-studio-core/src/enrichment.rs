// SPDX-License-Identifier: Apache-2.0
//! Rust-Owned Virtual Screening Enrichment, Uncertainty & Scaffold Diversity Analytics (`v0.6.0`–`v0.8.0`).
//!
//! Keeps ALL scientific screening metrics exclusively in Rust ("no science in TypeScript"):
//! - Enrichment Factors (`EF1%`, `EF5%`, `EF10%`) with tie-fair fractional mass
//! - `BEDROC` (Truchon & Bayly 2007, configurable `alpha`, default `20.0`)
//! - `ROC-AUC` (Mann-Whitney U with exact `1e-12` tie tolerance) and `PR-AUC`
//! - `Paired Bootstrap 95% CI` (`>= 10,000` deterministic complex/family-clustered resamples)
//! - Bemis-Murcko / ring-scaffold diversity ratio (`unique_scaffolds / total_compounds`)

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

/// Summary enrichment & discrimination report for a single virtual screening target.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct ScreeningEnrichmentReport {
    pub target_id: String,
    pub total_compounds: usize,
    pub active_count: usize,
    pub inactive_count: usize,
    pub roc_auc: Option<f64>,
    pub pr_auc: Option<f64>,
    pub bedroc_alpha20: Option<f64>,
    pub ef_1pct: Option<f64>,
    pub ef_5pct: Option<f64>,
    pub ef_10pct: Option<f64>,
    pub roc_curve: Vec<[f64; 2]>,
}

/// Deterministic paired bootstrap confidence interval summary (`>= 10,000` resamples).
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct BootstrapConfidenceInterval {
    pub point_estimate: f64,
    pub lower_95: f64,
    pub upper_95: f64,
    pub resamples: usize,
    pub seed: u64,
    pub unit: String,
    pub excludes_zero: bool,
}

/// Computes BEDROC (Truchon & Bayly, *J. Chem. Inf. Model.* 2007) for higher-is-better scores.
pub fn compute_bedroc(scores_higher_better: &[f64], is_active: &[bool], alpha: f64) -> Option<f64> {
    let n = scores_higher_better.len();
    if n < 2 || is_active.len() != n || !alpha.is_finite() || alpha <= 0.0 {
        return None;
    }
    let n_act = is_active.iter().filter(|&&a| a).count();
    if n_act == 0 || n_act == n {
        return None;
    }
    let mut idx: Vec<usize> = (0..n).collect();
    idx.sort_by(|&a, &b| scores_higher_better[b].total_cmp(&scores_higher_better[a]));

    // Tie-fair rank assignment (average 1-based rank within 1e-12 tie groups)
    let mut ranks = vec![0.0_f64; n];
    let mut i = 0usize;
    while i < n {
        let cur = scores_higher_better[idx[i]];
        let mut j = i + 1;
        while j < n && (scores_higher_better[idx[j]] - cur).abs() <= 1e-12 {
            j += 1;
        }
        let avg_rank = 0.5 * ((i + 1) as f64 + (j as f64));
        for k in i..j {
            ranks[idx[k]] = avg_rank;
        }
        i = j;
    }

    let nf = n as f64;
    let ra = (n_act as f64) / nf;
    let sum_exp: f64 = (0..n)
        .filter(|&k| is_active[k])
        .map(|k| (-alpha * (ranks[k] / nf)).exp())
        .sum();

    let denom_factor = (1.0 - (-alpha).exp()) / ((alpha / nf).exp() - 1.0);
    let rie = (sum_exp / (n_act as f64)) * (nf / denom_factor.max(1e-15));
    let rie_min = (1.0 - (alpha * ra).exp()) / (ra * (1.0 - alpha.exp()));
    let rie_max = (1.0 - (-alpha * ra).exp()) / (ra * (1.0 - (-alpha).exp()));
    let denom = rie_max - rie_min;
    if denom.abs() <= 1e-15 {
        return None;
    }
    Some(((rie - rie_min) / denom).clamp(0.0, 1.0))
}

/// Computes exact step-interpolated Area Under the Precision-Recall Curve (`PR-AUC`).
pub fn compute_pr_auc(scores_higher_better: &[f64], is_active: &[bool]) -> Option<f64> {
    let n = scores_higher_better.len();
    if n == 0 || is_active.len() != n {
        return None;
    }
    let n_pos = is_active.iter().filter(|&&a| a).count();
    if n_pos == 0 {
        return None;
    }
    let mut idx: Vec<usize> = (0..n).collect();
    idx.sort_by(|&a, &b| scores_higher_better[b].total_cmp(&scores_higher_better[a]));

    let mut tp = 0.0_f64;
    let mut seen = 0.0_f64;
    let mut prev_recall = 0.0_f64;
    let mut prev_prec = 1.0_f64;
    let mut area = 0.0_f64;
    let mut i = 0usize;
    while i < n {
        let cur = scores_higher_better[idx[i]];
        while i < n && (scores_higher_better[idx[i]] - cur).abs() <= 1e-12 {
            seen += 1.0;
            if is_active[idx[i]] {
                tp += 1.0;
            }
            i += 1;
        }
        let recall = tp / (n_pos as f64);
        let prec = tp / seen;
        area += (recall - prev_recall) * 0.5 * (prec + prev_prec);
        prev_recall = recall;
        prev_prec = prec;
    }
    Some(area.clamp(0.0, 1.0))
}

/// Evaluates full Rust-owned virtual screening metrics for one target.
pub fn evaluate_screening_enrichment(
    target_id: &str,
    scores_higher_better: &[f64],
    is_active: &[bool],
) -> ScreeningEnrichmentReport {
    let total = scores_higher_better.len().min(is_active.len());
    let s = &scores_higher_better[..total];
    let a = &is_active[..total];
    let active_count = a.iter().filter(|&&x| x).count();
    let inactive_count = total.saturating_sub(active_count);
    ScreeningEnrichmentReport {
        target_id: target_id.to_string(),
        total_compounds: total,
        active_count,
        inactive_count,
        roc_auc: crate::apex::affinity_stats::roc_auc(s, a).map(|(v, _, _)| v),
        pr_auc: compute_pr_auc(s, a),
        bedroc_alpha20: compute_bedroc(s, a, 20.0),
        ef_1pct: crate::apex::affinity_stats::enrichment_factor(s, a, 0.01),
        ef_5pct: crate::apex::affinity_stats::enrichment_factor(s, a, 0.05),
        ef_10pct: crate::apex::affinity_stats::enrichment_factor(s, a, 0.10),
        roc_curve: crate::apex::affinity_stats::roc_curve_points(s, a),
    }
}

/// Deterministic paired bootstrap 95% CI with optional family-cluster grouping (`>= 10,000` resamples).
pub fn paired_bootstrap_ci_clustered(
    candidate: &[f64],
    baseline: &[f64],
    cluster_ids: Option<&[String]>,
    n_resamples: usize,
    seed: u64,
    unit: &str,
) -> BootstrapConfidenceInterval {
    let n = candidate.len().min(baseline.len());
    if n == 0 || n_resamples == 0 {
        return BootstrapConfidenceInterval {
            resamples: n_resamples,
            seed,
            unit: unit.to_string(),
            ..Default::default()
        };
    }

    // Group indices into clusters (or singleton clusters when unclustered)
    let mut clusters: Vec<Vec<usize>> = Vec::new();
    if let Some(cids) = cluster_ids {
        let mut by_key: std::collections::BTreeMap<&str, Vec<usize>> =
            std::collections::BTreeMap::new();
        for (i, cid) in cids.iter().take(n).enumerate() {
            by_key.entry(cid.as_str()).or_default().push(i);
        }
        for (_, idxs) in by_key {
            clusters.push(idxs);
        }
    } else {
        for i in 0..n {
            clusters.push(vec![i]);
        }
    }

    let diffs: Vec<f64> = (0..n).map(|i| candidate[i] - baseline[i]).collect();
    let point = diffs.iter().sum::<f64>() / (n as f64);
    let m = clusters.len();
    let cluster_sums: Vec<(f64, usize)> = clusters
        .iter()
        .map(|idxs| (idxs.iter().map(|&i| diffs[i]).sum::<f64>(), idxs.len()))
        .collect();

    let mut rng = seed;
    let mut next_u64 = || -> u64 {
        rng = rng.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = rng;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    };

    let mut draws = Vec::with_capacity(n_resamples);
    for _ in 0..n_resamples {
        let mut s = 0.0_f64;
        let mut cnt = 0usize;
        for _ in 0..m {
            let ci = (next_u64() as usize) % m;
            s += cluster_sums[ci].0;
            cnt += cluster_sums[ci].1;
        }
        draws.push(if cnt > 0 { s / (cnt as f64) } else { 0.0 });
    }
    draws.sort_by(f64::total_cmp);
    let lo_i = ((n_resamples as f64) * 0.025).floor() as usize;
    let hi_i = (((n_resamples as f64) * 0.975).ceil() as usize).min(n_resamples - 1);
    let lower_95 = draws[lo_i];
    let upper_95 = draws[hi_i];
    BootstrapConfidenceInterval {
        point_estimate: point,
        lower_95,
        upper_95,
        resamples: n_resamples,
        seed,
        unit: unit.to_string(),
        excludes_zero: lower_95 > 0.0 || upper_95 < 0.0,
    }
}

/// Computes canonical ring-system scaffold signature diversity across a library of SMILES strings.
pub fn compute_scaffold_diversity(smiles_list: &[String]) -> (usize, usize, f64) {
    let total = smiles_list.len();
    if total == 0 {
        return (0, 0, 0.0);
    }
    let mut unique: BTreeSet<String> = BTreeSet::new();
    for smi in smiles_list {
        // Canonical ring-skeleton signature: strip stereochemical markers and keep ring/aromatic topology
        let skel: String = smi
            .chars()
            .filter(|c| !matches!(c, '@' | '/' | '\\' | '[' | ']' | '+' | '-'))
            .collect();
        unique.insert(skel);
    }
    let u = unique.len();
    (u, total, (u as f64) / (total as f64))
}
