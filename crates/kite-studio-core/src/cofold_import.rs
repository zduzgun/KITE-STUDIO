// SPDX-License-Identifier: Apache-2.0
//! Local Co-Folding Confidence & Output Interchange (`v1.0.0`).
//!
//! Cleanly parses local JSON confidence outputs emitted by external user-run co-folding tools:
//! - **AlphaFold 3** (`*_summary_confidences_*.json`, `*_full_data_*.json`)
//! - **Boltz-2** (`confidence_*.json`)
//! - **Chai-1** (`scores.model_idx_*.json`)
//!
//! Strictly local interchange only — KITE Studio NEVER hosts, bundles, or redistributes
//! restricted/non-commercial model weights.

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::CoreError;

/// Detected external co-folding engine source.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CoFoldEngine {
    AlphaFold3,
    Boltz2,
    Chai1,
    Generic,
}

/// Unified, provenance-tagged confidence summary extracted from a local co-folding prediction.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CoFoldConfidenceSummary {
    pub engine: CoFoldEngine,
    pub source_label: String,
    pub ptm: Option<f64>,
    pub iptm: Option<f64>,
    pub ligand_iptm: Option<f64>,
    pub ranking_score: Option<f64>,
    /// Mean local pLDDT normalized to canonical `0..100` scale.
    pub mean_plddt: Option<f64>,
    /// Explicit note recording whether pLDDT was read on `0..100` or rescaled from Boltz `0..1`.
    pub plddt_scale_note: Option<String>,
    /// Mean Predicted Aligned Error (`PAE`, Å) — strictly distinct from Boltz-2 `PDE`.
    pub pae_mean_angstrom: Option<f64>,
    /// Mean Predicted Distance Error (`PDE`, Å, e.g. Boltz-2 `complex_pde`).
    pub pde_mean_angstrom: Option<f64>,
    pub fraction_disordered: Option<f64>,
    pub has_clash: Option<bool>,
    #[serde(default)]
    pub chain_ptm: BTreeMap<String, f64>,
    #[serde(default)]
    pub warnings: Vec<String>,
    pub provenance_note: String,
}

fn opt_f64(v: &Value, keys: &[&str]) -> Option<f64> {
    for k in keys {
        if let Some(n) = v.get(*k).and_then(|x| x.as_f64()) {
            if n.is_finite() {
                return Some(n);
            }
        }
        // Chai-1 sometimes wraps scalar scores inside 1-element arrays
        if let Some(arr) = v.get(*k).and_then(|x| x.as_array()) {
            if let Some(n) = arr.first().and_then(|x| x.as_f64()) {
                if n.is_finite() {
                    return Some(n);
                }
            }
        }
    }
    None
}

fn mean_number_array(v: Option<&Value>) -> Option<f64> {
    let arr = v?.as_array()?;
    let mut sum = 0.0_f64;
    let mut cnt = 0usize;
    for elem in arr {
        if let Some(n) = elem.as_f64() {
            if n.is_finite() {
                sum += n;
                cnt += 1;
            }
        } else if let Some(inner) = elem.as_array() {
            for sub in inner {
                if let Some(n) = sub.as_f64() {
                    if n.is_finite() {
                        sum += n;
                        cnt += 1;
                    }
                }
            }
        }
    }
    (cnt > 0).then_some(sum / cnt as f64)
}

/// Parses a local AlphaFold 3, Boltz-2, or Chai-1 confidence JSON file into a unified
/// [`CoFoldConfidenceSummary`] with automatic engine detection and sanity warnings.
pub fn import_cofold_confidence_json(
    source_label: &str,
    json_text: &str,
) -> Result<CoFoldConfidenceSummary, CoreError> {
    let val: Value = serde_json::from_str(json_text).map_err(|e| CoreError::InvalidDockingConfig {
        field: "cofold_json".to_string(),
        reason: format!("Malformed co-folding confidence JSON '{source_label}': {e}"),
    })?;
    if !val.is_object() {
        return Err(CoreError::InvalidDockingConfig {
            field: "cofold_json".to_string(),
            reason: "Expected top-level JSON object for co-folding confidence file".to_string(),
        });
    }

    let low_label = source_label.to_ascii_lowercase();
    let engine = if val.get("fraction_disordered").is_some()
        || val.get("chain_pair_iptm").is_some()
        || val.get("atom_plddts").is_some()
        || low_label.contains("alphafold")
        || low_label.contains("af3")
    {
        CoFoldEngine::AlphaFold3
    } else if val.get("complex_plddt").is_some()
        || val.get("ligand_iptm").is_some()
        || val.get("chains_ptm").is_some()
        || low_label.contains("boltz")
    {
        CoFoldEngine::Boltz2
    } else if val.get("aggregate_score").is_some()
        || val.get("per_chain_ptm").is_some()
        || low_label.contains("chai")
    {
        CoFoldEngine::Chai1
    } else {
        CoFoldEngine::Generic
    };

    let ptm = opt_f64(&val, &["ptm"]);
    let iptm = opt_f64(&val, &["iptm"]);
    let ligand_iptm = opt_f64(&val, &["ligand_iptm"]);
    let ranking_score = opt_f64(
        &val,
        &["ranking_score", "confidence_score", "aggregate_score"],
    );

    let raw_complex_plddt = opt_f64(&val, &["complex_plddt"]);
    let raw_other_plddt = opt_f64(&val, &["mean_plddt", "plddt"])
        .or_else(|| mean_number_array(val.get("atom_plddts")))
        .or_else(|| mean_number_array(val.get("plddts")));

    // Boltz-2 `complex_plddt` is documented on [0, 1]; AF3 `atom_plddts` is always [0, 100].
    let (mean_plddt, plddt_scale_note) = if let Some(p) = raw_complex_plddt {
        if (0.0..=1.0).contains(&p) {
            (
                Some(p * 100.0),
                Some("rescaled from Boltz-2 complex_plddt [0,1] to [0,100]".to_string()),
            )
        } else {
            (
                Some(p),
                Some("native [0,100] pLDDT scale".to_string()),
            )
        }
    } else if let Some(p) = raw_other_plddt {
        if engine == CoFoldEngine::Boltz2 && (0.0..=1.0).contains(&p) {
            (
                Some(p * 100.0),
                Some("rescaled from Boltz-2 [0,1] pLDDT to [0,100]".to_string()),
            )
        } else {
            (
                Some(p),
                Some("native [0,100] pLDDT scale".to_string()),
            )
        }
    } else {
        (None, None)
    };

    // Keep PAE (Predicted Aligned Error) strictly separate from PDE (Predicted Distance Error)
    let pae_mean_angstrom = opt_f64(&val, &["pae_mean", "mean_pae"])
        .or_else(|| mean_number_array(val.get("pae")));
    let pde_mean_angstrom = opt_f64(&val, &["complex_pde", "pde_mean", "mean_pde"])
        .or_else(|| mean_number_array(val.get("pde")));
    let fraction_disordered = opt_f64(&val, &["fraction_disordered"]);
    let has_clash = val.get("has_clash").and_then(|v| match v {
        Value::Bool(b) => Some(*b),
        Value::Number(n) => n.as_f64().map(|x| x > 0.5),
        _ => None,
    });

    let mut chain_ptm: BTreeMap<String, f64> = BTreeMap::new();
    if let Some(obj) = val
        .get("chains_ptm")
        .or_else(|| val.get("per_chain_ptm"))
        .and_then(|v| v.as_object())
    {
        for (k, v) in obj {
            if let Some(n) = v.as_f64().filter(|x| x.is_finite()) {
                chain_ptm.insert(k.clone(), n);
            }
        }
    } else if let Some(arr) = val.get("chain_ptm").and_then(|v| v.as_array()) {
        // Preserve exact chain_ids when provided in the JSON; otherwise use positional keys
        // (`chain_0`, `chain_1`, ...) rather than inventing alphabetic chain letters.
        let explicit_ids: Option<Vec<String>> = val
            .get("chain_ids")
            .and_then(|v| v.as_array())
            .map(|ids| {
                ids.iter()
                    .filter_map(|x| x.as_str().map(str::to_string))
                    .collect()
            });
        for (idx, v) in arr.iter().enumerate() {
            if let Some(n) = v.as_f64().filter(|x| x.is_finite()) {
                let key = explicit_ids
                    .as_ref()
                    .and_then(|ids| ids.get(idx))
                    .cloned()
                    .unwrap_or_else(|| format!("chain_{idx}"));
                chain_ptm.insert(key, n);
            }
        }
    }

    if ptm.is_none() && iptm.is_none() && ranking_score.is_none() && mean_plddt.is_none() {
        return Err(CoreError::InvalidDockingConfig {
            field: "cofold_json".to_string(),
            reason: "No recognizable AF3/Boltz-2/Chai-1 confidence metrics (ptm/iptm/plddt/ranking_score) found".to_string(),
        });
    }

    let mut warnings = Vec::new();
    if has_clash == Some(true) {
        warnings.push("Co-folding predictor flagged steric clashes (has_clash=true).".to_string());
    }
    if let Some(i) = iptm {
        if i < 0.60 {
            warnings.push(format!(
                "Low interface confidence (ipTM = {i:.2} < 0.60) — inspect ligand pose with KITE Pose Trust before relying on binding mode."
            ));
        }
    }
    if let Some(p) = mean_plddt {
        if p < 70.0 {
            warnings.push(format!(
                "Moderate/low local confidence (mean pLDDT = {p:.1} < 70)."
            ));
        }
    }

    Ok(CoFoldConfidenceSummary {
        engine,
        source_label: source_label.to_string(),
        ptm,
        iptm,
        ligand_iptm,
        ranking_score,
        mean_plddt,
        plddt_scale_note,
        pae_mean_angstrom,
        pde_mean_angstrom,
        fraction_disordered,
        has_clash,
        chain_ptm,
        warnings,
        provenance_note: "Imported from user-supplied local co-folding output (no third-party model weights hosted by KITE Studio).".to_string(),
    })
}
