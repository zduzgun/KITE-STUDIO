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

fn opt_f64_strict(v: &Value, keys: &[&str]) -> Result<Option<f64>, CoreError> {
    for k in keys {
        let Some(raw) = v.get(*k) else {
            continue;
        };
        if raw.is_null() {
            continue;
        }
        if let Some(n) = raw.as_f64() {
            if n.is_finite() {
                return Ok(Some(n));
            }
            return Err(CoreError::InvalidDockingConfig {
                field: (*k).to_string(),
                reason: format!("Non-finite numeric value for '{k}'"),
            });
        }
        // Chai-1 sometimes wraps scalar scores inside strict 1-element numeric arrays
        if let Some(arr) = raw.as_array() {
            if arr.len() == 1 {
                if let Some(n) = arr[0].as_f64().filter(|x| x.is_finite()) {
                    return Ok(Some(n));
                }
                return Err(CoreError::InvalidDockingConfig {
                    field: (*k).to_string(),
                    reason: format!("Invalid non-numeric or non-finite entry in singleton array '{k}'"),
                });
            }
            return Err(CoreError::InvalidDockingConfig {
                field: (*k).to_string(),
                reason: format!(
                    "Expected scalar or 1-element numeric array for '{k}', got array of length {}",
                    arr.len()
                ),
            });
        }
        return Err(CoreError::InvalidDockingConfig {
            field: (*k).to_string(),
            reason: format!("Expected numeric value for '{k}'"),
        });
    }
    Ok(None)
}

fn validated_mean_number_array(field: &str, v: Option<&Value>) -> Result<Option<f64>, CoreError> {
    let Some(raw) = v else {
        return Ok(None);
    };
    if raw.is_null() {
        return Ok(None);
    }
    let Some(arr) = raw.as_array() else {
        return Err(CoreError::InvalidDockingConfig {
            field: field.to_string(),
            reason: format!("Expected numeric array or 2D matrix for '{field}'"),
        });
    };
    if arr.is_empty() {
        return Ok(None);
    }
    let mut sum = 0.0_f64;
    let mut cnt = 0usize;
    let mut expected_row_len: Option<usize> = None;
    let mut saw_scalar = false;
    let mut saw_row = false;
    for (row_idx, elem) in arr.iter().enumerate() {
        if let Some(n) = elem.as_f64() {
            if saw_row {
                return Err(CoreError::InvalidDockingConfig {
                    field: field.to_string(),
                    reason: format!("Mixed scalar and row entries in '{field}' at index {row_idx}"),
                });
            }
            if !n.is_finite() {
                return Err(CoreError::InvalidDockingConfig {
                    field: field.to_string(),
                    reason: format!("Non-finite numeric value in '{field}' at index {row_idx}"),
                });
            }
            saw_scalar = true;
            sum += n;
            cnt += 1;
        } else if let Some(inner) = elem.as_array() {
            if saw_scalar {
                return Err(CoreError::InvalidDockingConfig {
                    field: field.to_string(),
                    reason: format!("Mixed scalar and row entries in '{field}' at row {row_idx}"),
                });
            }
            saw_row = true;
            if let Some(exp) = expected_row_len {
                if inner.len() != exp {
                    return Err(CoreError::InvalidDockingConfig {
                        field: field.to_string(),
                        reason: format!(
                            "Ragged 2D confidence matrix in '{field}': row {row_idx} has length {}, expected {exp}",
                            inner.len()
                        ),
                    });
                }
            } else {
                expected_row_len = Some(inner.len());
            }
            for (col_idx, sub) in inner.iter().enumerate() {
                let Some(n) = sub.as_f64().filter(|x| x.is_finite()) else {
                    return Err(CoreError::InvalidDockingConfig {
                        field: field.to_string(),
                        reason: format!(
                            "Invalid or non-finite numeric entry in '{field}' at [{row_idx}][{col_idx}]"
                        ),
                    });
                };
                sum += n;
                cnt += 1;
            }
        } else {
            return Err(CoreError::InvalidDockingConfig {
                field: field.to_string(),
                reason: format!("Non-numeric entry in '{field}' at index {row_idx}"),
            });
        }
    }
    Ok((cnt > 0).then_some(sum / cnt as f64))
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

    let ptm = opt_f64_strict(&val, &["ptm"])?;
    let iptm = opt_f64_strict(&val, &["iptm"])?;
    let ligand_iptm = opt_f64_strict(&val, &["ligand_iptm"])?;
    let ranking_score = opt_f64_strict(
        &val,
        &["ranking_score", "confidence_score", "aggregate_score"],
    )?;

    // Validate ALL supplied confidence arrays independently of scalar precedence so corrupt
    // matrices/vectors can never sneak past an accompanying summary scalar.
    let atom_plddts_mean = validated_mean_number_array("atom_plddts", val.get("atom_plddts"))?;
    let plddts_mean = validated_mean_number_array("plddts", val.get("plddts"))?;
    let plddt_arr_mean = match val.get("plddt") {
        Some(Value::Array(_)) => validated_mean_number_array("plddt", val.get("plddt"))?,
        _ => None,
    };
    let pae_arr_mean = validated_mean_number_array("pae", val.get("pae"))?;
    let pde_arr_mean = validated_mean_number_array("pde", val.get("pde"))?;

    let raw_complex_plddt = opt_f64_strict(&val, &["complex_plddt"])?;
    let raw_scalar_plddt = match val.get("plddt") {
        Some(Value::Array(_)) => opt_f64_strict(&val, &["mean_plddt"])?,
        _ => opt_f64_strict(&val, &["mean_plddt", "plddt"])?,
    };
    let raw_other_plddt = raw_scalar_plddt
        .or(plddt_arr_mean)
        .or(atom_plddts_mean)
        .or(plddts_mean);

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
    let pae_mean_angstrom = opt_f64_strict(&val, &["pae_mean", "mean_pae"])?.or(pae_arr_mean);
    let pde_mean_angstrom =
        opt_f64_strict(&val, &["complex_pde", "pde_mean", "mean_pde"])?.or(pde_arr_mean);
    let fraction_disordered = opt_f64_strict(&val, &["fraction_disordered"])?;
    let has_clash = val.get("has_clash").and_then(|v| match v {
        Value::Bool(b) => Some(*b),
        Value::Number(n) => n.as_f64().map(|x| x > 0.5),
        _ => None,
    });

    // Validate explicit `chain_ids` unconditionally whenever the key is present in the JSON object,
    // regardless of whether `chains_ptm`, `chain_ptm`, or neither is selected below.
    let explicit_chain_ids: Option<Vec<String>> = match val.get("chain_ids") {
        None => None,
        Some(Value::Null) => {
            return Err(CoreError::InvalidDockingConfig {
                field: "chain_ids".to_string(),
                reason: "chain_ids must be an array of non-empty strings (explicit null is invalid)"
                    .to_string(),
            });
        }
        Some(Value::Array(ids)) => {
            if ids.is_empty() {
                return Err(CoreError::InvalidDockingConfig {
                    field: "chain_ids".to_string(),
                    reason: "chain_ids must be a non-empty array of chain identifiers".to_string(),
                });
            }
            let mut parsed = Vec::with_capacity(ids.len());
            let mut seen = std::collections::BTreeSet::new();
            for (idx, item) in ids.iter().enumerate() {
                let Some(s) = item.as_str().map(str::trim).filter(|s| !s.is_empty()) else {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "chain_ids".to_string(),
                        reason: format!(
                            "chain_ids[{idx}] must be a non-empty string (refusing to shift subsequent chain labels)"
                        ),
                    });
                };
                if !seen.insert(s.to_string()) {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "chain_ids".to_string(),
                        reason: format!("Duplicate chain identifier '{s}' in chain_ids"),
                    });
                }
                parsed.push(s.to_string());
            }
            Some(parsed)
        }
        Some(_) => {
            return Err(CoreError::InvalidDockingConfig {
                field: "chain_ids".to_string(),
                reason: "chain_ids must be an array of non-empty strings".to_string(),
            });
        }
    };

    // Validate EVERY supplied per-chain confidence map/array independently BEFORE applying precedence,
    // so a malformed secondary field (e.g. `per_chain_ptm: {"B": null}`) can never silently slip past.
    let parse_chain_ptm_map = |field_name: &str| -> Result<Option<BTreeMap<String, f64>>, CoreError> {
        let Some(raw) = val.get(field_name) else {
            return Ok(None);
        };
        if raw.is_null() {
            return Err(CoreError::InvalidDockingConfig {
                field: field_name.to_string(),
                reason: format!("{field_name} must be an object mapping chain IDs to finite numbers"),
            });
        }
        let Some(obj) = raw.as_object() else {
            return Err(CoreError::InvalidDockingConfig {
                field: field_name.to_string(),
                reason: format!("{field_name} must be an object mapping chain IDs to finite numbers"),
            });
        };
        let mut out = BTreeMap::new();
        for (k, v) in obj {
            let Some(n) = v.as_f64().filter(|x| x.is_finite()) else {
                return Err(CoreError::InvalidDockingConfig {
                    field: field_name.to_string(),
                    reason: format!("{field_name}['{k}'] must be a finite numeric confidence score"),
                });
            };
            out.insert(k.clone(), n);
        }
        Ok(Some(out))
    };

    let parsed_chains_ptm_map = parse_chain_ptm_map("chains_ptm")?;
    let parsed_per_chain_ptm_map = parse_chain_ptm_map("per_chain_ptm")?;
    let parsed_chain_ptm_arr: Option<BTreeMap<String, f64>> = match val.get("chain_ptm") {
        None => None,
        Some(Value::Array(arr)) => {
            if let Some(ref ids) = explicit_chain_ids {
                if ids.len() != arr.len() {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "chain_ids".to_string(),
                        reason: format!(
                            "chain_ids length ({}) does not match chain_ptm length ({})",
                            ids.len(),
                            arr.len()
                        ),
                    });
                }
            }
            let mut out = BTreeMap::new();
            for (idx, v) in arr.iter().enumerate() {
                let Some(n) = v.as_f64().filter(|x| x.is_finite()) else {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "chain_ptm".to_string(),
                        reason: format!("chain_ptm[{idx}] must be a finite number"),
                    });
                };
                let key = explicit_chain_ids
                    .as_ref()
                    .and_then(|ids| ids.get(idx))
                    .cloned()
                    .unwrap_or_else(|| format!("chain_{idx}"));
                out.insert(key, n);
            }
            Some(out)
        }
        Some(_) => {
            return Err(CoreError::InvalidDockingConfig {
                field: "chain_ptm".to_string(),
                reason: "chain_ptm must be an array of finite numbers".to_string(),
            });
        }
    };

    let chain_ptm: BTreeMap<String, f64> = parsed_chains_ptm_map
        .or(parsed_per_chain_ptm_map)
        .or(parsed_chain_ptm_arr)
        .unwrap_or_default();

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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_null_chain_id_that_would_shift_subsequent_chains() {
        let bad = r#"{"ptm": 0.82, "chain_ptm": [0.91, 0.74, 0.88], "chain_ids": ["A", null, "C"]}"#;
        let err = import_cofold_confidence_json("af3_bad.json", bad)
            .expect_err("null entry in chain_ids must fail closed");
        assert!(err.to_string().contains("chain_ids[1]"));
    }

    #[test]
    fn rejects_ragged_pae_matrix() {
        let bad = r#"{"ptm": 0.80, "pae": [[1.0, 2.0], [3.0]]}"#;
        let err = import_cofold_confidence_json("af3_ragged.json", bad)
            .expect_err("ragged 2D PAE matrix must fail closed");
        assert!(err.to_string().contains("Ragged 2D confidence matrix"));
    }

    #[test]
    fn accepts_valid_chain_ids_and_square_pae() {
        let ok = r#"{"ptm": 0.85, "iptm": 0.78, "chain_ptm": [0.90, 0.81], "chain_ids": ["A", "B"], "pae": [[1.0, 2.0], [2.0, 1.0]]}"#;
        let summary = import_cofold_confidence_json("af3_ok.json", ok).expect("valid cofold json");
        assert_eq!(summary.chain_ptm.get("A"), Some(&0.90));
        assert_eq!(summary.chain_ptm.get("B"), Some(&0.81));
        assert!((summary.pae_mean_angstrom.unwrap() - 1.5).abs() < 1e-9);
    }

    #[test]
    fn rejects_ragged_pae_even_when_scalar_pae_mean_present() {
        let bad = r#"{"ptm": 0.8, "pae_mean": 2.0, "pae": [[1.0, 2.0], [3.0]]}"#;
        let err = import_cofold_confidence_json("af3_mixed.json", bad)
            .expect_err("corrupt pae matrix must fail closed even when pae_mean scalar is supplied");
        assert!(err.to_string().contains("Ragged 2D confidence matrix"));
    }

    #[test]
    fn rejects_plddt_array_with_null_and_explicit_null_chain_ids() {
        let bad_plddt = r#"{"ptm": 0.8, "plddt": [90.0, null]}"#;
        assert!(
            import_cofold_confidence_json("chai_bad.json", bad_plddt).is_err(),
            "plddt array containing null must fail closed"
        );
        let bad_chains = r#"{"ptm": 0.8, "chain_ptm": [0.85], "chain_ids": null}"#;
        assert!(
            import_cofold_confidence_json("af3_null_chains.json", bad_chains).is_err(),
            "explicit chain_ids: null must fail closed"
        );
        let standalone_null_chains = r#"{"ptm": 0.8, "chain_ids": null}"#;
        assert!(
            import_cofold_confidence_json("af3_standalone_null_chains.json", standalone_null_chains).is_err(),
            "standalone explicit chain_ids: null must fail closed even without chain_ptm"
        );
        let obj_bad_chains = r#"{"chains_ptm": {"A": 0.9}, "chain_ids": [null]}"#;
        assert!(
            import_cofold_confidence_json("af3_obj_bad_chains.json", obj_bad_chains).is_err(),
            "invalid chain_ids alongside chains_ptm object must fail closed"
        );
        let empty_chain_ids = r#"{"ptm": 0.8, "chain_ids": []}"#;
        assert!(
            import_cofold_confidence_json("af3_empty_chains.json", empty_chain_ids).is_err(),
            "empty explicit chain_ids array must fail closed"
        );
        let bad_secondary_map = r#"{"ptm": 0.8, "chains_ptm": {"A": 0.9}, "per_chain_ptm": {"B": null}}"#;
        let sec_err = import_cofold_confidence_json("af3_bad_secondary.json", bad_secondary_map)
            .expect_err("malformed secondary per_chain_ptm map must fail closed");
        assert!(sec_err.to_string().contains("per_chain_ptm"));
    }
}
