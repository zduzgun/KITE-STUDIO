// SPDX-License-Identifier: Apache-2.0
//! Protocol contracts for the `KITE Script` selection language and command console (`v0.5.0`).

use serde::{Deserialize, Serialize};

/// Request to execute one or more `KITE Script` statements against the active complex.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
pub struct KiteScriptRequest {
    pub script: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub complex_id: Option<String>,
}

/// A single UI/viewer action emitted deterministically by a `KITE Script` command.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScriptViewerAction {
    /// Action verb: `"select" | "show" | "hide" | "color" | "zoom" | "label" | "unlabel" | "measure_distance" | "box_auto" | "box_blind" | "box_set" | "preset" | "tab" | "triage" | "add_conformer" | "export" | "clear"`
    pub kind: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub target: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub residue_keys: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub atom_serials: Vec<i32>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub numbers: Vec<f64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// Structured output for one executed line of `KITE Script`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct ScriptLineResult {
    pub line_number: usize,
    pub command: String,
    pub ok: bool,
    pub message: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub matched_atoms: Option<usize>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub matched_residues: Option<usize>,
}

/// Deterministic execution report returned by `StudioCore::run_kite_script`.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
pub struct KiteScriptReport {
    pub protocol_version: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub complex_id: Option<String>,
    pub ok: bool,
    pub statements_executed: usize,
    pub lines: Vec<ScriptLineResult>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub selected_residue_keys: Vec<String>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub selected_atom_serials: Vec<i32>,
    pub selected_atom_count: usize,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub actions: Vec<ScriptViewerAction>,
    pub elapsed_ms: u64,
}
