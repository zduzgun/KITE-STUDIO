// SPDX-License-Identifier: Apache-2.0
//! Rust-Owned Virtual Screening Enrichment, Uncertainty & Bemis-Murcko Scaffold Analytics (`v0.6.0`–`v1.0.0`).
//!
//! Keeps ALL scientific screening metrics exclusively in Rust ("no science in TypeScript"):
//! - Enrichment Factors (`EF1%`, `EF5%`, `EF10%`) with tie-fair fractional mass
//! - `BEDROC` (Truchon & Bayly 2007, configurable `alpha`, default `20.0`)
//! - `ROC-AUC` (Mann-Whitney U with exact `1e-12` tie tolerance) and exact step-interpolated
//!   Average Precision (`PR-AUC`, never inflated by trapezoidal interpolation)
//! - `Paired Bootstrap 95% CI` (`>= 10,000` deterministic complex/family-clustered resamples,
//!   strictly rejecting mismatched lengths, incomplete cluster mappings, or non-finite values)
//! - Bemis-Murcko molecular graph scaffold reduction (`extract_bemis_murcko_scaffold_signature` and `compute_scaffold_diversity`) using iterative degree-1 terminal-chain pruning and atom-order-invariant Weisfeiler-Lehman graph hashing.

use std::collections::BTreeSet;

use serde::{Deserialize, Serialize};

use crate::conformer3d::parse_smiles;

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
/// Rejects non-finite scores or mismatched lengths.
pub fn compute_bedroc(scores_higher_better: &[f64], is_active: &[bool], alpha: f64) -> Option<f64> {
    let n = scores_higher_better.len();
    if n < 2
        || is_active.len() != n
        || !alpha.is_finite()
        || alpha <= 0.0
        || !scores_higher_better.iter().all(|v| v.is_finite())
    {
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

/// Computes exact step-interpolated Area Under the Precision-Recall Curve (Average Precision, `PR-AUC`),
/// summing `(recall_k - recall_{k-1}) * precision_k` across tie-grouped thresholds.
/// Strictly rejects non-finite scores or mismatched array lengths.
pub fn compute_pr_auc(scores_higher_better: &[f64], is_active: &[bool]) -> Option<f64> {
    let n = scores_higher_better.len();
    if n == 0 || is_active.len() != n || !scores_higher_better.iter().all(|v| v.is_finite()) {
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
        // Exact step-interpolated Average Precision: Δrecall * precision_at_step
        area += (recall - prev_recall) * prec;
        prev_recall = recall;
    }
    Some(area.clamp(0.0, 1.0))
}

/// Evaluates full Rust-owned virtual screening metrics for one target.
/// Returns `None` for all metrics if inputs have mismatched lengths or contain non-finite scores.
pub fn evaluate_screening_enrichment(
    target_id: &str,
    scores_higher_better: &[f64],
    is_active: &[bool],
) -> ScreeningEnrichmentReport {
    if scores_higher_better.len() != is_active.len()
        || !scores_higher_better.iter().all(|v| v.is_finite())
    {
        return ScreeningEnrichmentReport {
            target_id: target_id.to_string(),
            ..Default::default()
        };
    }
    let total = scores_higher_better.len();
    let active_count = is_active.iter().filter(|&&x| x).count();
    let inactive_count = total.saturating_sub(active_count);
    ScreeningEnrichmentReport {
        target_id: target_id.to_string(),
        total_compounds: total,
        active_count,
        inactive_count,
        roc_auc: crate::apex::affinity_stats::roc_auc(scores_higher_better, is_active)
            .map(|(v, _, _)| v),
        pr_auc: compute_pr_auc(scores_higher_better, is_active),
        bedroc_alpha20: compute_bedroc(scores_higher_better, is_active, 20.0),
        ef_1pct: crate::apex::affinity_stats::enrichment_factor(
            scores_higher_better,
            is_active,
            0.01,
        ),
        ef_5pct: crate::apex::affinity_stats::enrichment_factor(
            scores_higher_better,
            is_active,
            0.05,
        ),
        ef_10pct: crate::apex::affinity_stats::enrichment_factor(
            scores_higher_better,
            is_active,
            0.10,
        ),
        roc_curve: crate::apex::affinity_stats::roc_curve_points(scores_higher_better, is_active),
    }
}

/// Checked deterministic paired bootstrap 95% CI with optional family-cluster grouping.
/// Strictly requires identical slice lengths, complete non-empty cluster assignments (when
/// provided), and all finite observations.
pub fn try_paired_bootstrap_ci_clustered(
    candidate: &[f64],
    baseline: &[f64],
    cluster_ids: Option<&[String]>,
    n_resamples: usize,
    seed: u64,
    unit: &str,
) -> Result<BootstrapConfidenceInterval, String> {
    if candidate.is_empty() || n_resamples == 0 {
        return Err("bootstrap requires non-empty observations and n_resamples > 0".to_string());
    }
    if candidate.len() != baseline.len() {
        return Err(format!(
            "candidate/baseline length mismatch: {} vs {}",
            candidate.len(),
            baseline.len()
        ));
    }
    if !candidate.iter().all(|v| v.is_finite()) || !baseline.iter().all(|v| v.is_finite()) {
        return Err("bootstrap observations contain non-finite values".to_string());
    }
    let n = candidate.len();
    if let Some(cids) = cluster_ids {
        if cids.len() != n {
            return Err(format!(
                "cluster_ids length mismatch: expected {n}, got {}",
                cids.len()
            ));
        }
        if cids.iter().any(|c| c.trim().is_empty()) {
            return Err("cluster_ids contains an empty cluster identifier".to_string());
        }
    }

    let mut clusters: Vec<Vec<usize>> = Vec::new();
    if let Some(cids) = cluster_ids {
        let mut by_key: std::collections::BTreeMap<&str, Vec<usize>> =
            std::collections::BTreeMap::new();
        for (i, cid) in cids.iter().enumerate() {
            by_key.entry(cid.trim()).or_default().push(i);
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
    // Symmetric quantile index mapping over 0..(n_resamples - 1)
    let span = (n_resamples - 1) as f64;
    let lo_i = (span * 0.025).round() as usize;
    let hi_i = (span * 0.975).round() as usize;
    let lower_95 = draws[lo_i];
    let upper_95 = draws[hi_i];
    Ok(BootstrapConfidenceInterval {
        point_estimate: point,
        lower_95,
        upper_95,
        resamples: n_resamples,
        seed,
        unit: unit.to_string(),
        excludes_zero: lower_95 > 0.0 || upper_95 < 0.0,
    })
}

/// Deterministic paired bootstrap 95% CI with optional family-cluster grouping.
/// Fails closed (`Err`) on invalid, empty, length-mismatched, or non-finite inputs rather than
/// silently returning a default zero numeric interval.
pub fn paired_bootstrap_ci_clustered(
    candidate: &[f64],
    baseline: &[f64],
    cluster_ids: Option<&[String]>,
    n_resamples: usize,
    seed: u64,
    unit: &str,
) -> Result<BootstrapConfidenceInterval, String> {
    try_paired_bootstrap_ci_clustered(candidate, baseline, cluster_ids, n_resamples, seed, unit)
}

fn fnv1a64(bytes: &[u8]) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for &b in bytes {
        h ^= u64::from(b);
        h = h.wrapping_mul(0x0000_0100_0000_01b3);
    }
    h
}

/// Scaffold reduction convention for Bemis-Murcko molecular framework signatures.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum MurckoScaffoldMode {
    /// Strict Bemis & Murcko (1996) / RDKit `MurckoScaffold.GetScaffoldForMol` parity:
    /// retains rings, inter-ring linkers, and exocyclic double-bonded atoms (`=O`, `=N`, `=S`, `=C`)
    /// directly attached to a ring or inter-ring linker atom; hashes aromatic bonds canonically
    /// independent of Kekulé resonance assignment.
    #[default]
    StrictRdkitMurcko,
    /// Pure carbon/heteroatom ring + inter-ring linker core with all degree-1 exocyclic stubs
    /// pruned (including exocyclic `=O`/`=N`/`=S`), still using canonical aromatic bond hashing.
    PrunedExocyclic,
}

/// Extracts an atom-order-invariant Bemis-Murcko molecular framework signature from a SMILES
/// string using [`MurckoScaffoldMode::StrictRdkitMurcko`] (RDKit `MurckoScaffold` parity).
pub fn extract_bemis_murcko_scaffold_signature(smiles: &str) -> Option<String> {
    extract_bemis_murcko_scaffold_signature_with_mode(smiles, MurckoScaffoldMode::StrictRdkitMurcko)
}

/// Extracts an atom-order-invariant Bemis-Murcko molecular framework signature from a SMILES
/// string under the specified [`MurckoScaffoldMode`]: parses the molecular heavy-atom graph,
/// normalizes Hückel `4n+2` aromaticity across 5- and 6-membered rings (so explicit Kekulé
/// SMILES such as `C1=CC=CC=C1` match lowercase aromatic `c1ccccc1`), iteratively prunes acyclic
/// terminal side-chain atoms (degree <= 1), optionally restores exocyclic double-bonded atoms
/// directly attached to the ring/linker core (`StrictRdkitMurcko`), and computes a 3-iteration
/// Weisfeiler-Lehman graph invariant with canonical aromatic bond tags (`4`) and formal charges.
///
/// Note: 3-round WL is a fast graph invariant rather than a complete canonical form (non-isomorphic
/// regular graphs can theoretically collide), and versioned signature prefixes (`bmr`/`bmp`)
/// intentionally supersede legacy `bm` prefixes so persisted caches do not conflate conventions.
pub fn extract_bemis_murcko_scaffold_signature_with_mode(
    smiles: &str,
    mode: MurckoScaffoldMode,
) -> Option<String> {
    let mol = parse_smiles(smiles).ok()?;
    let n = mol.atoms.len();
    if n == 0 {
        return None;
    }

    // Build heavy-atom adjacency list preserving both Kekulé bond order and aromatic flag.
    let mut adj: Vec<Vec<(usize, u8, bool)>> = vec![Vec::new(); n];
    let mut atom_arom: Vec<bool> = mol.atoms.iter().map(|a| a.aromatic).collect();
    let mut arom_edges: BTreeSet<(usize, usize)> = BTreeSet::new();
    for b in &mol.bonds {
        if b.u < n && b.v < n && b.u != b.v {
            adj[b.u].push((b.v, b.order, b.aromatic));
            adj[b.v].push((b.u, b.order, b.aromatic));
            if b.aromatic {
                arom_edges.insert((b.u.min(b.v), b.u.max(b.v)));
            }
        }
    }

    // Step 0: Perceive Hückel 6-pi-electron aromaticity on 5- and 6-membered rings (scope: standard
    // 5/6-membered aromatic rings; 7-membered tropylium/azepine rings are outside this perception)
    // so explicit Kekulé uppercase SMILES (e.g. C1=CC=CC=C1, C1=CC=C2C(=C1)C=CN2, O=C1C=CC=CN1)
    // normalize to the exact same aromatic atom/bond flags as lowercase aromatic SMILES.
    // Note: `has_exo_hetero_dbl` checks exocyclic `=O`/`=S`/`=N` carbonyl/thiocarbonyl/imine
    // resonance contributors inside Hückel perception, independent of Step 2's exocyclic
    // `=O`/`=N`/`=S`/`=C` Murcko scaffold restoration.
    let max_arom_passes = mol.small_rings.len().clamp(4, 16);
    let mut arom_changed = true;
    for _pass in 0..max_arom_passes {
        if !arom_changed {
            break;
        }
        arom_changed = false;
        for ring in &mol.small_rings {
            let rlen = ring.len();
            if rlen != 5 && rlen != 6 {
                continue;
            }
            let mut ring_set: BTreeSet<usize> = BTreeSet::new();
            for &u in ring {
                ring_set.insert(u);
            }
            if ring.iter().all(|&u| atom_arom[u])
                && (0..rlen).all(|k| {
                    let u = ring[k];
                    let v = ring[(k + 1) % rlen];
                    arom_edges.contains(&(u.min(v), u.max(v)))
                })
            {
                continue;
            }
            let mut pi_sum = 0usize;
            let mut any_inring_pi = false;
            let mut eligible = true;
            for &u in ring {
                let a = &mol.atoms[u];
                let deg_u = adj[u].len();
                let has_inring_pi = adj[u].iter().any(|&(nb, ord, is_a)| {
                    ring_set.contains(&nb)
                        && (ord == 2 || is_a || arom_edges.contains(&(u.min(nb), u.max(nb))))
                });
                if has_inring_pi {
                    any_inring_pi = true;
                }
                let has_exo_hetero_dbl = adj[u].iter().any(|&(nb, ord, _)| {
                    !ring_set.contains(&nb)
                        && ord >= 2
                        && matches!(mol.atoms[nb].elem.as_str(), "O" | "S" | "N")
                });
                let contrib = match a.elem.as_str() {
                    "C" => {
                        if has_inring_pi && a.hybrid <= 2 {
                            Some(1)
                        } else if has_exo_hetero_dbl && a.formal_charge == 0 {
                            Some(0)
                        } else if a.formal_charge == -1 && deg_u <= 3 {
                            Some(2)
                        } else if a.formal_charge == 1 && deg_u <= 3 {
                            Some(0)
                        } else {
                            None
                        }
                    }
                    "N" => {
                        if has_inring_pi && a.formal_charge >= 0 && deg_u <= 3 {
                            Some(1)
                        } else if !has_inring_pi
                            && ((a.formal_charge == 0 && deg_u <= 3)
                                || (a.formal_charge == -1 && deg_u <= 2))
                        {
                            Some(2)
                        } else {
                            None
                        }
                    }
                    "O" | "S" => {
                        if !has_inring_pi && a.formal_charge == 0 && deg_u == 2 {
                            Some(2)
                        } else if has_inring_pi && a.formal_charge == 1 && deg_u == 2 {
                            Some(1)
                        } else {
                            None
                        }
                    }
                    "B" if a.formal_charge == 0 && deg_u <= 3 => Some(0),
                    _ => None,
                };
                match contrib {
                    Some(c) => pi_sum += c,
                    None => {
                        eligible = false;
                        break;
                    }
                }
            }
            if eligible && any_inring_pi && pi_sum == 6 {
                for k in 0..rlen {
                    let u = ring[k];
                    let v = ring[(k + 1) % rlen];
                    if !atom_arom[u] {
                        atom_arom[u] = true;
                        arom_changed = true;
                    }
                    if arom_edges.insert((u.min(v), u.max(v))) {
                        arom_changed = true;
                    }
                }
            }
        }
    }
    for (u, edges) in adj.iter_mut().enumerate() {
        for edge in edges {
            if arom_edges.contains(&(u.min(edge.0), u.max(edge.0))) {
                edge.2 = true;
            }
        }
    }

    // Step 1: Iterative Bemis-Murcko pruning: remove all degree <= 1 terminal atoms until only
    // rings + inter-ring linkers remain.
    let mut alive = vec![true; n];
    let mut deg: Vec<usize> = adj.iter().map(Vec::len).collect();
    let mut changed = true;
    while changed {
        changed = false;
        for i in 0..n {
            if alive[i] && deg[i] <= 1 {
                alive[i] = false;
                changed = true;
                for &(nb, _, _) in &adj[i] {
                    if alive[nb] && deg[nb] > 0 {
                        deg[nb] -= 1;
                    }
                }
                deg[i] = 0;
            }
        }
    }

    // Step 2: Under StrictRdkitMurcko, restore any pruned atom directly double-bonded (=O, =N, =S, =C)
    // to a surviving ring or inter-ring linker atom (matches RDKit Chem.MurckoDecompose).
    if mode == MurckoScaffoldMode::StrictRdkitMurcko {
        let core_alive = alive.clone();
        for i in 0..n {
            if !core_alive[i]
                && adj[i]
                    .iter()
                    .any(|&(nb, ord, is_arom)| core_alive[nb] && !is_arom && ord >= 2)
            {
                alive[i] = true;
            }
        }
    }

    let kept: Vec<usize> = (0..n).filter(|&i| alive[i]).collect();
    if kept.is_empty() {
        return Some("acyclic".to_string());
    }
    for &i in &kept {
        deg[i] = adj[i].iter().filter(|&&(nb, _, _)| alive[nb]).count();
    }

    // Step 3: Compute 3-round Weisfeiler-Lehman color refinement on the remaining scaffold subgraph
    // with normalized aromaticity, formal charge, and canonical aromatic bond tags (`4`).
    let mut colors: Vec<u64> = vec![0; n];
    for &i in &kept {
        let a = &mol.atoms[i];
        let tag = format!(
            "{}:{}:{}:{}",
            a.elem.to_ascii_uppercase(),
            u8::from(atom_arom[i]),
            a.formal_charge,
            deg[i]
        );
        colors[i] = fnv1a64(tag.as_bytes());
    }
    for _round in 0..3 {
        let prev = colors.clone();
        for &i in &kept {
            let mut nb_tags: Vec<(u8, u64)> = adj[i]
                .iter()
                .filter(|&&(nb, _, _)| alive[nb])
                .map(|&(nb, ord, is_arom)| (if is_arom { 4u8 } else { ord }, prev[nb]))
                .collect();
            nb_tags.sort();
            let mut buf = format!("{:016x}", prev[i]);
            for (btag, col) in nb_tags {
                buf.push_str(&format!("|{btag}:{col:016x}"));
            }
            colors[i] = fnv1a64(buf.as_bytes());
        }
    }

    let mut multiset: Vec<u64> = kept.iter().map(|&i| colors[i]).collect();
    multiset.sort();
    let prefix = match mode {
        MurckoScaffoldMode::StrictRdkitMurcko => "bmr",
        MurckoScaffoldMode::PrunedExocyclic => "bmp",
    };
    let mut sig = format!("{prefix}{}:", kept.len());
    for (idx, c) in multiset.iter().enumerate() {
        if idx > 0 {
            sig.push(',');
        }
        sig.push_str(&format!("{c:016x}"));
    }
    Some(sig)
}

/// Computes Bemis-Murcko graph scaffold diversity (`unique_scaffolds / total_compounds`) across a
/// library of SMILES strings using [`extract_bemis_murcko_scaffold_signature`].
pub fn compute_scaffold_diversity(smiles_list: &[String]) -> (usize, usize, f64) {
    compute_scaffold_diversity_with_mode(smiles_list, MurckoScaffoldMode::StrictRdkitMurcko)
}

/// Computes Bemis-Murcko graph scaffold diversity under the specified [`MurckoScaffoldMode`].
pub fn compute_scaffold_diversity_with_mode(
    smiles_list: &[String],
    mode: MurckoScaffoldMode,
) -> (usize, usize, f64) {
    let total = smiles_list.len();
    if total == 0 {
        return (0, 0, 0.0);
    }
    let mut unique: BTreeSet<String> = BTreeSet::new();
    for smi in smiles_list {
        if let Some(sig) = extract_bemis_murcko_scaffold_signature_with_mode(smi, mode) {
            unique.insert(sig);
        }
    }
    let u = unique.len();
    (u, total, (u as f64) / (total as f64))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pr_auc_uses_exact_step_average_precision_and_rejects_nan() {
        // 2 actives at ranks 2 and 4 out of 4 items:
        // rank 1 (neg), rank 2 (pos -> R=0.5, P=0.5), rank 3 (neg), rank 4 (pos -> R=1.0, P=0.5)
        // Exact AP = 0.5*0.5 + 0.5*0.5 = 0.50 (trapezoidal from (0,1) would inflate to 0.625!)
        let scores = [0.9, 0.8, 0.7, 0.6];
        let actives = [false, true, false, true];
        let ap = compute_pr_auc(&scores, &actives).expect("exact AP");
        assert!((ap - 0.50).abs() < 1e-12, "expected exact AP=0.50, got {ap}");

        assert!(compute_pr_auc(&[f64::NAN, 1.0], &[true, false]).is_none());
        assert!(compute_bedroc(&[f64::INFINITY, 1.0], &[true, false], 20.0).is_none());
    }

    #[test]
    fn bemis_murcko_collapses_substituents_and_separates_ring_scaffolds() {
        let s_benz = extract_bemis_murcko_scaffold_signature("c1ccccc1").unwrap();
        let s_phenol = extract_bemis_murcko_scaffold_signature("Oc1ccccc1").unwrap();
        let s_toluene = extract_bemis_murcko_scaffold_signature("Cc1ccccc1").unwrap();
        let s_pyridine = extract_bemis_murcko_scaffold_signature("c1ccncc1").unwrap();
        let s_naphth = extract_bemis_murcko_scaffold_signature("c1ccc2ccccc2c1").unwrap();
        assert_eq!(s_benz, s_phenol, "benzene and phenol share identical Bemis-Murcko scaffold");
        assert_eq!(s_benz, s_toluene, "benzene and toluene share identical Bemis-Murcko scaffold");
        assert_ne!(s_benz, s_pyridine, "pyridine scaffold must differ from benzene");
        assert_ne!(s_benz, s_naphth, "naphthalene scaffold must differ from benzene");

        // Canonical aromatic bond hashing: alternate SMILES writings of the same aromatic heterocycle
        // must produce the exact same Bemis-Murcko signature regardless of Kekule assignment.
        let ind1 = extract_bemis_murcko_scaffold_signature("c1ccc2[nH]ccc2c1").unwrap();
        let ind2 = extract_bemis_murcko_scaffold_signature("Cc1cc2ccccc2[nH]1").unwrap();
        assert_eq!(ind1, ind2, "Kekule-invariant aromatic WL hash must match across SMILES orders");

        // StrictRdkitMurcko retains exocyclic =O on rings/linkers while PrunedExocyclic strips it.
        let lactam_strict = extract_bemis_murcko_scaffold_signature_with_mode(
            "O=C1CCCCN1",
            MurckoScaffoldMode::StrictRdkitMurcko,
        )
        .unwrap();
        let pip_strict = extract_bemis_murcko_scaffold_signature_with_mode(
            "C1CCCCN1",
            MurckoScaffoldMode::StrictRdkitMurcko,
        )
        .unwrap();
        assert_ne!(
            lactam_strict, pip_strict,
            "StrictRdkitMurcko must retain exocyclic ring =O matching RDKit MurckoScaffold"
        );
        let lactam_pruned = extract_bemis_murcko_scaffold_signature_with_mode(
            "O=C1CCCCN1",
            MurckoScaffoldMode::PrunedExocyclic,
        )
        .unwrap();
        let pip_pruned = extract_bemis_murcko_scaffold_signature_with_mode(
            "C1CCCCN1",
            MurckoScaffoldMode::PrunedExocyclic,
        )
        .unwrap();
        assert_eq!(
            lactam_pruned, pip_pruned,
            "PrunedExocyclic must collapse exocyclic =O to bare ring framework"
        );

        // Substituted exocyclic double bonds (e.g. N-methyl imine, isopropylidene) must retain
        // the directly double-bonded exocyclic atom under StrictRdkitMurcko, while side-chain
        // carbonyls attached via a single bond are fully pruned (matching RDKit MurckoDecompose).
        let exo_imine_sub = extract_bemis_murcko_scaffold_signature("CN=C1CCCCC1").unwrap();
        let exo_imine_bare = extract_bemis_murcko_scaffold_signature("N=C1CCCCC1").unwrap();
        assert_eq!(exo_imine_sub, exo_imine_bare);
        let exo_alkene_sub = extract_bemis_murcko_scaffold_signature("CC(=C1CCCCC1)C").unwrap();
        let exo_alkene_bare = extract_bemis_murcko_scaffold_signature("C=C1CCCCC1").unwrap();
        assert_eq!(exo_alkene_sub, exo_alkene_bare);
        let aryl_ketone = extract_bemis_murcko_scaffold_signature("CC(=O)c1ccccc1").unwrap();
        assert_eq!(aryl_ketone, s_benz);

        // Explicit Kekule uppercase SMILES must normalize to the exact same aromatic signature
        // as lowercase aromatic SMILES (benzene, naphthalene, indole, 2-pyridone).
        assert_eq!(
            extract_bemis_murcko_scaffold_signature("C1=CC=CC=C1").unwrap(),
            s_benz,
            "explicit Kekule benzene must match aromatic c1ccccc1"
        );
        assert_eq!(
            extract_bemis_murcko_scaffold_signature("C1=CC=C2C=CC=CC2=C1").unwrap(),
            s_naphth,
            "explicit Kekule naphthalene must match aromatic c1ccc2ccccc2c1"
        );
        assert_eq!(
            extract_bemis_murcko_scaffold_signature("C1=CC=C2C(=C1)C=CN2").unwrap(),
            ind1,
            "explicit Kekule indole must match aromatic c1ccc2[nH]ccc2c1"
        );
        assert_eq!(
            extract_bemis_murcko_scaffold_signature("O=C1C=CC=CN1").unwrap(),
            extract_bemis_murcko_scaffold_signature("O=c1cccc[nH]1").unwrap(),
            "explicit Kekule 2-pyridone must match aromatic O=c1cccc[nH]1"
        );
        // Non-aromatic benzoquinone (4 pi-e) must NOT falsely match aromatic hydroquinone scaffold
        assert_ne!(
            extract_bemis_murcko_scaffold_signature("O=C1C=CC(=O)C=C1").unwrap(),
            s_benz
        );
        // Formal charge on ring heteroatoms must distinguish protonated vs neutral heterocycles
        assert_ne!(
            extract_bemis_murcko_scaffold_signature("N1CCCCC1").unwrap(),
            extract_bemis_murcko_scaffold_signature("[NH2+]1CCCCC1").unwrap(),
            "charged piperidinium must differ from neutral piperidine scaffold"
        );
        // Disconnected counterions/salts (degree 0) prune cleanly leaving parent scaffold
        assert_eq!(
            extract_bemis_murcko_scaffold_signature("Cc1ccccc1.[Na+]").unwrap(),
            s_benz
        );
    }

    #[test]
    fn clustered_bootstrap_rejects_incomplete_clusters_and_nan() {
        assert!(try_paired_bootstrap_ci_clustered(
            &[1.0, 2.0, 3.0],
            &[0.5, 1.0, 1.5],
            Some(&["c1".into(), "c2".into()]), // too short!
            1000,
            42,
            "cluster",
        )
        .is_err());
        assert!(try_paired_bootstrap_ci_clustered(
            &[1.0, f64::NAN],
            &[0.5, 0.5],
            None,
            1000,
            42,
            "item",
        )
        .is_err());
    }
}
