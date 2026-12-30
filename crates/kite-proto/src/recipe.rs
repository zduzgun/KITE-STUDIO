// SPDX-License-Identifier: Apache-2.0
//! Canonical Reproducible Workflow IR (`kite-recipe-v1`, `v0.8.0`).
//!
//! Shared across all four automation surfaces:
//! - Desktop / Web GUI (Export Recipe / Replay)
//! - `KITE Script v2` (`script.rs` compiles into `KiteRecipeV1`)
//! - `kite-cli recipe <file.json> [--verify]`
//! - Official Python client (`kitestudio.RecipeBuilder`) & MCP `kite_script` / `kite_campaign`

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::{ApexPipeline, GridBox, PrepConfig};

/// Frozen canonical workflow recipe schema identifier.
pub const KITE_RECIPE_SCHEMA_VERSION: &str = "kite-recipe-v1";

/// Binary64 canonical grid-box representation inside `kite-recipe-v1` so cross-language JSON
/// serialization (Rust `f64` <-> Python `float`) preserves exact coordinates without `f32` drift.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecipeGridBox {
    pub center: [f64; 3],
    pub size: [f64; 3],
    #[serde(default = "default_padding")]
    pub padding_angstrom: f64,
}

impl RecipeGridBox {
    pub fn to_grid_box(&self) -> GridBox {
        GridBox {
            center: [self.center[0] as f32, self.center[1] as f32, self.center[2] as f32],
            size: [self.size[0] as f32, self.size[1] as f32, self.size[2] as f32],
            padding_angstrom: self.padding_angstrom as f32,
        }
    }
}

impl From<GridBox> for RecipeGridBox {
    fn from(gb: GridBox) -> Self {
        Self {
            center: [
                f64::from(gb.center[0]),
                f64::from(gb.center[1]),
                f64::from(gb.center[2]),
            ],
            size: [
                f64::from(gb.size[0]),
                f64::from(gb.size[1]),
                f64::from(gb.size[2]),
            ],
            padding_angstrom: f64::from(gb.padding_angstrom),
        }
    }
}

/// Typed step inside a canonical `KiteRecipeV1` workflow.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case")]
pub enum RecipeStep {
    LoadStructure {
        complex_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        expected_sha256: Option<String>,
    },
    PrepReceptor {
        complex_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        prep: Option<PrepConfig>,
    },
    GenerateConformer {
        smiles: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        name: Option<String>,
        #[serde(default = "default_one")]
        conformers: usize,
        #[serde(default = "default_seed")]
        seed: u64,
    },
    SetBox {
        complex_id: String,
        #[serde(default = "default_box_mode")]
        mode: String, // "auto" | "blind" | "manual"
        #[serde(default = "default_padding")]
        padding_angstrom: f64,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        grid_box: Option<RecipeGridBox>,
    },
    Dock {
        complex_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        ligand_id: Option<String>,
        #[serde(default)]
        pipeline: ApexPipeline,
        #[serde(default = "default_exhaustiveness")]
        exhaustiveness: u32,
        #[serde(default = "default_num_modes")]
        num_modes: u32,
        #[serde(default = "default_seed")]
        seed: u64,
    },
    WaterSensitivity {
        complex_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        ligand_id: Option<String>,
        #[serde(default)]
        water_ids: Vec<String>,
        #[serde(default = "default_seed")]
        seed: u64,
    },
    AnalyzeInteractions {
        complex_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pose_index: Option<usize>,
    },
    RunScript {
        #[serde(default, skip_serializing_if = "Option::is_none")]
        complex_id: Option<String>,
        script: String,
    },
    Export {
        kind: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        output_name: Option<String>,
    },
}

fn default_one() -> usize {
    1
}
fn default_seed() -> u64 {
    42
}
fn default_box_mode() -> String {
    "auto".to_string()
}
fn default_padding() -> f64 {
    4.0
}
fn default_exhaustiveness() -> u32 {
    8
}
fn default_num_modes() -> u32 {
    9
}

/// Complete, canonical, self-contained KITE Studio reproducible workflow recipe.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct KiteRecipeV1 {
    #[serde(default = "default_recipe_schema")]
    pub schema_version: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(default = "default_seed")]
    pub seed: u64,
    /// Optional content digests (filename/complex_id -> lowercase hex SHA-256) verified before replay.
    #[serde(default)]
    pub input_digests: BTreeMap<String, String>,
    /// Optional typed workflow metadata / variables recorded during script compilation.
    #[serde(default)]
    pub variables: BTreeMap<String, String>,
    pub steps: Vec<RecipeStep>,
}

fn default_recipe_schema() -> String {
    KITE_RECIPE_SCHEMA_VERSION.to_string()
}

impl Default for KiteRecipeV1 {
    fn default() -> Self {
        Self {
            schema_version: KITE_RECIPE_SCHEMA_VERSION.to_string(),
            name: "untitled_recipe".to_string(),
            description: None,
            seed: 42,
            input_digests: BTreeMap::new(),
            variables: BTreeMap::new(),
            steps: Vec::new(),
        }
    }
}

impl KiteRecipeV1 {
    /// Serializes the recipe into deterministic canonical JSON bytes (sorted object keys,
    /// shortest exact IEEE decimal formatting, default-pruned `prep_receptor.prep` overrides,
    /// raw UTF-8 strings matching Python `ensure_ascii=False`, and zero timestamps/host paths)
    /// so equivalent recipes hash identically across Rust, Python, CLI, and GUI.
    pub fn canonical_json_string(&self) -> Result<String, serde_json::Error> {
        // Round-trip through `to_string` first so any nested `f32` fields (e.g., `GridBox`)
        // use shortest exact decimal formatting (`3.7` instead of `3.700000047683716`).
        let raw = serde_json::to_string(self)?;
        let mut val: serde_json::Value = serde_json::from_str(&raw)?;
        let default_prep_raw = serde_json::to_string(&PrepConfig::default())?;
        let default_prep_val: serde_json::Value = serde_json::from_str(&default_prep_raw)?;
        if let Some(steps) = val.get_mut("steps").and_then(|s| s.as_array_mut()) {
            for step in steps.iter_mut() {
                let is_prep = step
                    .get("op")
                    .and_then(|v| v.as_str())
                    .map(|s| s == "prep_receptor")
                    .unwrap_or(false);
                if is_prep {
                    if let Some(obj) = step.as_object_mut() {
                        if let Some(mut prep_val) = obj.remove("prep") {
                            prune_default_json_fields(&mut prep_val, &default_prep_val);
                            let keep = match &prep_val {
                                serde_json::Value::Object(m) => !m.is_empty(),
                                serde_json::Value::Null => false,
                                _ => true,
                            };
                            if keep {
                                obj.insert("prep".to_string(), prep_val);
                            }
                        }
                    }
                }
            }
        }
        let mut out = String::new();
        write_sorted_json(&mut out, &val);
        Ok(out)
    }
}

fn prune_default_json_fields(val: &mut serde_json::Value, default_val: &serde_json::Value) {
    if let (serde_json::Value::Object(map), serde_json::Value::Object(def_map)) =
        (val, default_val)
    {
        let keys: Vec<String> = map.keys().cloned().collect();
        for k in keys {
            if let (Some(child), Some(def_child)) = (map.get_mut(&k), def_map.get(&k)) {
                prune_default_json_fields(child, def_child);
                if child == def_child {
                    map.remove(&k);
                } else if let serde_json::Value::Object(cm) = child {
                    if cm.is_empty() && def_child.is_object() {
                        map.remove(&k);
                    }
                }
            } else if let Some(serde_json::Value::Array(arr)) = map.get(&k) {
                if arr.is_empty() && def_map.get(&k).is_none() {
                    map.remove(&k);
                }
            } else if let Some(serde_json::Value::Object(cm)) = map.get(&k) {
                if cm.is_empty() && def_map.get(&k).is_none() {
                    map.remove(&k);
                }
            }
        }
    }
}

/// Single step outcome recorded during deterministic recipe replay.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecipeStepOutcome {
    pub step_index: usize,
    pub op: String,
    pub ok: bool,
    pub summary: String,
    /// Deterministic scientific payload digest / key metrics (timestamp-free for byte-identical replay).
    #[serde(default)]
    pub metrics: BTreeMap<String, String>,
}

/// Full deterministic execution report emitted by `kite-cli recipe` and Stage 11 replay tests.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct RecipeExecutionReport {
    pub schema_version: String,
    pub recipe_name: String,
    pub recipe_sha256: String,
    pub steps_total: usize,
    pub steps_succeeded: usize,
    pub all_ok: bool,
    pub outcomes: Vec<RecipeStepOutcome>,
}

impl RecipeExecutionReport {
    /// Deterministic canonical JSON representation (contains zero wall-clock timestamps).
    pub fn canonical_json_string(&self) -> Result<String, serde_json::Error> {
        let val = serde_json::to_value(self)?;
        let mut out = String::new();
        write_sorted_json(&mut out, &val);
        Ok(out)
    }
}

fn format_canonical_f64(val: f64) -> String {
    if !val.is_finite() || val == 0.0 {
        return "0.0".to_string();
    }
    let sign = if val.is_sign_negative() { "-" } else { "" };
    let abs = val.abs();
    // Exact shortest-roundtrip representation via serde_json (ryu), normalized identically across
    // Rust and Python (`Decimal(repr(x))`): plain decimal for [1e-6, 1e15) with `.0` for integral
    // floats, and normalized lowercase `e` without leading exponent zeros or `+` outside that range.
    let raw = serde_json::to_string(&abs).unwrap_or_else(|_| format!("{abs}"));
    // Split `raw` into `(digits, exp10)` where `abs == int(digits) * 10^exp10`
    let (mant, exp_str) = match raw.find(['e', 'E']) {
        Some(idx) => (&raw[..idx], Some(&raw[idx + 1..])),
        None => (raw.as_str(), None),
    };
    let mut exp10: i32 = exp_str.and_then(|s| s.parse::<i32>().ok()).unwrap_or(0);
    let mut digits = String::with_capacity(mant.len());
    if let Some(dot) = mant.find('.') {
        digits.push_str(&mant[..dot]);
        let frac = &mant[dot + 1..];
        digits.push_str(frac);
        exp10 -= frac.len() as i32;
    } else {
        digits.push_str(mant);
    }
    let trimmed_leading = digits.trim_start_matches('0');
    if trimmed_leading.is_empty() {
        return "0.0".to_string();
    }
    let mut sig = trimmed_leading.to_string();
    while sig.len() > 1 && sig.ends_with('0') {
        sig.pop();
        exp10 += 1;
    }
    // Scientific exponent of leading digit: `lead_exp = exp10 + sig.len() - 1`
    let lead_exp = exp10 + (sig.len() as i32) - 1;
    if (-6..15).contains(&lead_exp) {
        let int_digits = lead_exp + 1;
        if int_digits <= 0 {
            let zeros = (-int_digits) as usize;
            format!("{sign}0.{}{sig}", "0".repeat(zeros))
        } else if (int_digits as usize) >= sig.len() {
            let zeros = (int_digits as usize) - sig.len();
            format!("{sign}{sig}{}.0", "0".repeat(zeros))
        } else {
            let split = int_digits as usize;
            format!("{sign}{}.{}", &sig[..split], &sig[split..])
        }
    } else if sig.len() == 1 {
        format!("{sign}{sig}e{lead_exp}")
    } else {
        format!("{sign}{}.{}e{lead_exp}", &sig[..1], &sig[1..])
    }
}

fn write_sorted_json(out: &mut String, val: &serde_json::Value) {
    match val {
        serde_json::Value::Null => out.push_str("null"),
        serde_json::Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        serde_json::Value::Number(n) => {
            if let Some(u) = n.as_u64() {
                out.push_str(&u.to_string());
            } else if let Some(i) = n.as_i64() {
                out.push_str(&i.to_string());
            } else if let Some(f) = n.as_f64() {
                out.push_str(&format_canonical_f64(f));
            } else {
                out.push_str(&n.to_string());
            }
        }
        serde_json::Value::String(s) => {
            if let Ok(enc) = serde_json::to_string(s) {
                out.push_str(&enc);
            }
        }
        serde_json::Value::Array(arr) => {
            out.push('[');
            for (i, item) in arr.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                write_sorted_json(out, item);
            }
            out.push(']');
        }
        serde_json::Value::Object(map) => {
            let sorted: BTreeMap<&str, &serde_json::Value> =
                map.iter().map(|(k, v)| (k.as_str(), v)).collect();
            out.push('{');
            for (i, (k, v)) in sorted.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                if let Ok(k_enc) = serde_json::to_string(k) {
                    out.push_str(&k_enc);
                }
                out.push(':');
                write_sorted_json(out, v);
            }
            out.push('}');
        }
    }
}
