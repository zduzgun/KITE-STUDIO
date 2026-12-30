//! Deterministic pure-Rust experimental activity parser and affinity benchmarking statistics
//! (Spearman rho with average tie ranks, Pearson r, Kendall tau-b, RMSE, MAE, ROC-AUC, EF1/5/10%).

use std::collections::{BTreeMap, HashMap};

use kite_proto::{
    AffinityMethodStats, AffinityValidationPoint, AffinityValidationReport,
    AffinityValidationRequest, BatchDockingReport, BatchItemStatus, DockingJobResult,
    ExperimentalActivityUnit, ExperimentalAffinityEntry,
};

use crate::{CoreError, StudioCore};

const RT_LN10_298K: f64 = 0.00198720425864083 * 298.15 * std::f64::consts::LN_10;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum ResolvedUnit {
    Pk,
    Pm,
    Nm,
    Um,
    Mm,
    Molar,
    DeltaGKcalMol,
}

impl ResolvedUnit {
    fn from_proto(unit: ExperimentalActivityUnit) -> Self {
        match unit {
            ExperimentalActivityUnit::Pk => Self::Pk,
            ExperimentalActivityUnit::Pm => Self::Pm,
            ExperimentalActivityUnit::KiNm
            | ExperimentalActivityUnit::KdNm
            | ExperimentalActivityUnit::Ic50Nm => Self::Nm,
            ExperimentalActivityUnit::KiUm
            | ExperimentalActivityUnit::KdUm
            | ExperimentalActivityUnit::Ic50Um => Self::Um,
            ExperimentalActivityUnit::Mm => Self::Mm,
            ExperimentalActivityUnit::Molar => Self::Molar,
            ExperimentalActivityUnit::DeltaGKcalMol => Self::DeltaGKcalMol,
        }
    }

    const fn label(self) -> &'static str {
        match self {
            Self::Pk => "pK",
            Self::Pm => "pM",
            Self::Nm => "nM",
            Self::Um => "uM",
            Self::Mm => "mM",
            Self::Molar => "M",
            Self::DeltaGKcalMol => "kcal/mol",
        }
    }

    const fn is_linear_concentration(self) -> bool {
        matches!(
            self,
            Self::Pm | Self::Nm | Self::Um | Self::Mm | Self::Molar
        )
    }

    const fn scale_kind_label(self) -> &'static str {
        match self {
            Self::Pk => "logarithmic (pK)",
            Self::DeltaGKcalMol => "energy (kcal/mol)",
            Self::Pm | Self::Nm | Self::Um | Self::Mm | Self::Molar => "linear concentration",
        }
    }

    fn convert_to_pk(self, raw_value: f64) -> Result<f64, CoreError> {
        if !raw_value.is_finite() {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_value".to_string(),
                reason: "experimental activity value must be finite".to_string(),
            });
        }
        match self {
            Self::Pk => Ok(raw_value),
            Self::Pm => {
                if raw_value <= 0.0 {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_value".to_string(),
                        reason: format!("pM concentration must be > 0, got {raw_value}"),
                    });
                }
                Ok(12.0 - raw_value.log10())
            }
            Self::Nm => {
                if raw_value <= 0.0 {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_value".to_string(),
                        reason: format!("nM concentration must be > 0, got {raw_value}"),
                    });
                }
                Ok(9.0 - raw_value.log10())
            }
            Self::Um => {
                if raw_value <= 0.0 {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_value".to_string(),
                        reason: format!("uM concentration must be > 0, got {raw_value}"),
                    });
                }
                Ok(6.0 - raw_value.log10())
            }
            Self::Mm => {
                if raw_value <= 0.0 {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_value".to_string(),
                        reason: format!("mM concentration must be > 0, got {raw_value}"),
                    });
                }
                Ok(3.0 - raw_value.log10())
            }
            Self::Molar => {
                if raw_value <= 0.0 {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_value".to_string(),
                        reason: format!("M concentration must be > 0, got {raw_value}"),
                    });
                }
                Ok(-raw_value.log10())
            }
            Self::DeltaGKcalMol => Ok(-raw_value / RT_LN10_298K),
        }
    }
}

/// Converts an experimental potency value in `unit` to dimensionless pK (`-log10(Kd/M)`).
pub fn convert_to_pk(raw_value: f64, unit: ExperimentalActivityUnit) -> Result<f64, CoreError> {
    ResolvedUnit::from_proto(unit).convert_to_pk(raw_value)
}

fn canonical_compound_key(raw: &str) -> String {
    let mut s = raw.trim().trim_matches('"').trim_matches('\'').to_string();
    let low = s.to_ascii_lowercase();
    for ext in [".sdf", ".mol2", ".pdbqt", ".pdb"] {
        if low.ends_with(ext) && s.len() > ext.len() {
            s.truncate(s.len() - ext.len());
            break;
        }
    }
    let low2 = s.to_ascii_lowercase();
    for suf in ["_poses", "-poses", "_out", "-out", "_pose1"] {
        if low2.ends_with(suf) && s.len() > suf.len() {
            s.truncate(s.len() - suf.len());
            break;
        }
    }
    s.trim().to_ascii_lowercase()
}

fn parse_explicit_unit_token(raw: &str) -> Result<ResolvedUnit, String> {
    let trimmed = raw
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .trim();
    if trimmed.is_empty() {
        return Err("empty unit token".to_string());
    }
    // Preserve exact case distinction for Molar (`M`) vs millimolar (`mM`).
    if trimmed == "M" {
        return Ok(ResolvedUnit::Molar);
    }
    if trimmed == "mM" {
        return Ok(ResolvedUnit::Mm);
    }
    let low = trimmed
        .replace(['\u{00b5}', '\u{03bc}'], "u")
        .to_ascii_lowercase();
    let compact = low.replace([' ', '-', '_', '^'], "");
    match low.as_str() {
        "pk" | "pki" | "pkd" | "pic50" | "pec50" | "pac50" | "pxc50" | "pgi50" | "pchembl"
        | "pchembl value" | "pchembl_value" | "ppotency" => return Ok(ResolvedUnit::Pk),
        "pm" | "pmol/l" | "pmol l-1" | "pmol/dm3" | "picomolar" => return Ok(ResolvedUnit::Pm),
        "nm" | "nmol/l" | "nmol l-1" | "nmol/dm3" | "nanomolar" => return Ok(ResolvedUnit::Nm),
        "um" | "umol/l" | "umol l-1" | "umol/dm3" | "micromolar" => return Ok(ResolvedUnit::Um),
        "mm" | "mmol/l" | "mmol l-1" | "mmol/dm3" | "millimolar" => return Ok(ResolvedUnit::Mm),
        "mol/l" | "mol l-1" | "mol/dm3" | "molar" => return Ok(ResolvedUnit::Molar),
        "kcal/mol" | "kcal/mole" | "kcal mol-1" | "kcal/mol-1" => {
            return Ok(ResolvedUnit::DeltaGKcalMol)
        }
        _ => {}
    }
    match compact.as_str() {
        "pk" | "pki" | "pkd" | "pic50" | "pec50" | "pac50" | "pxc50" | "pgi50" | "pchembl"
        | "pchemblvalue" | "ppotency" => Ok(ResolvedUnit::Pk),
        "pm" | "pmol/l" | "pmoll1" | "pmol/dm3" | "picomolar" => Ok(ResolvedUnit::Pm),
        "nm" | "nmol/l" | "nmoll1" | "nmol/dm3" | "nanomolar" => Ok(ResolvedUnit::Nm),
        "um" | "umol/l" | "umoll1" | "umol/dm3" | "micromolar" => Ok(ResolvedUnit::Um),
        "mm" | "mmol/l" | "mmoll1" | "mmol/dm3" | "millimolar" => Ok(ResolvedUnit::Mm),
        "mol/l" | "moll1" | "mol/dm3" | "molar" => Ok(ResolvedUnit::Molar),
        "kcal/mol" | "kcal/mole" | "kcalmol1" | "kcalmol" => Ok(ResolvedUnit::DeltaGKcalMol),
        _ => Err(format!(
            "unrecognized activity unit {trimmed:?}; supported units: pK/pKi/pKd/pIC50/pEC50/pChEMBL, pM, nM, uM/µM, mM, M, kcal/mol"
        )),
    }
}

fn extract_bracketed_unit(raw: &str) -> (String, Option<String>) {
    let t = raw.trim();
    for (open, close) in [('(', ')'), ('[', ']')] {
        if let Some(start) = t.rfind(open) {
            if t.ends_with(close) && start < t.len() - 1 {
                let base = t[..start].trim().to_string();
                let inside = t[start + 1..t.len() - 1].trim().to_string();
                if !inside.is_empty() {
                    return (base, Some(inside));
                }
            }
        }
    }
    (t.to_string(), None)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum HeaderCategory {
    LogPk,
    ExplicitUnitAssay,
    UnqualifiedAssay,
    GenericOther,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
enum AssayEndpointFamily {
    Ki,
    Kd,
    Ic50,
    Ec50,
    Ac50,
    Xc50,
    Gi50,
    DeltaG,
    Pchembl,
    GenericPk,
    StandardValue,
}

impl AssayEndpointFamily {
    const fn is_linear_concentration_family(self) -> bool {
        matches!(
            self,
            Self::Ki
                | Self::Kd
                | Self::Ic50
                | Self::Ec50
                | Self::Ac50
                | Self::Xc50
                | Self::Gi50
        )
    }

    const fn label(self) -> &'static str {
        match self {
            Self::Ki => "Ki",
            Self::Kd => "Kd",
            Self::Ic50 => "IC50",
            Self::Ec50 => "EC50",
            Self::Ac50 => "AC50",
            Self::Xc50 => "XC50",
            Self::Gi50 => "GI50",
            Self::DeltaG => "DeltaG",
            Self::Pchembl => "pChEMBL",
            Self::GenericPk => "pK (generic)",
            Self::StandardValue => "Standard Value",
        }
    }

    fn parse_filter(raw: &str) -> Result<Self, CoreError> {
        let norm = raw
            .trim()
            .to_ascii_lowercase()
            .replace([' ', '-', '_', '/'], "");
        match norm.as_str() {
            "ki" | "pki" => Ok(Self::Ki),
            "kd" | "pkd" => Ok(Self::Kd),
            "ic50" | "pic50" => Ok(Self::Ic50),
            "ec50" | "pec50" => Ok(Self::Ec50),
            "ac50" | "pac50" => Ok(Self::Ac50),
            "xc50" | "pxc50" => Ok(Self::Xc50),
            "gi50" | "pgi50" => Ok(Self::Gi50),
            "deltag" | "dg" | "bindingenergy" | "freeenergy" => Ok(Self::DeltaG),
            "pchembl" | "pchemblvalue" => Ok(Self::Pchembl),
            "pk" | "genericpk" | "experimentalpk" => Ok(Self::GenericPk),
            "standardvalue" | "standard" | "activity" | "value" => Ok(Self::StandardValue),
            _ => Err(CoreError::InvalidDockingConfig {
                field: "endpoint_family".to_string(),
                reason: format!(
                    "unrecognized endpoint_family {raw:?}; supported values: ki, kd, ic50, ec50, ac50, xc50, gi50, deltag, pchembl, pk, standard_value"
                ),
            }),
        }
    }
}

#[derive(Debug, Clone)]
struct ParsedHeader {
    category: HeaderCategory,
    endpoint_family: Option<AssayEndpointFamily>,
    unit: Option<ResolvedUnit>,
    is_logarithmic: bool,
    error: Option<String>,
}

fn log_pk_endpoint_family(norm: &str) -> Option<AssayEndpointFamily> {
    match norm {
        "pki" => Some(AssayEndpointFamily::Ki),
        "pkd" => Some(AssayEndpointFamily::Kd),
        "pic50" => Some(AssayEndpointFamily::Ic50),
        "pec50" => Some(AssayEndpointFamily::Ec50),
        "pac50" => Some(AssayEndpointFamily::Ac50),
        "pxc50" => Some(AssayEndpointFamily::Xc50),
        "pgi50" => Some(AssayEndpointFamily::Gi50),
        "pchembl" | "pchemblvalue" => Some(AssayEndpointFamily::Pchembl),
        "experimentalpk" | "exppk" | "affinitypk" | "pk" | "ppotency" => {
            Some(AssayEndpointFamily::GenericPk)
        }
        _ => None,
    }
}

fn assay_metric_endpoint_family(token_low: &str) -> Option<AssayEndpointFamily> {
    match token_low {
        "ki" => Some(AssayEndpointFamily::Ki),
        "kd" => Some(AssayEndpointFamily::Kd),
        "ic50" => Some(AssayEndpointFamily::Ic50),
        "ec50" => Some(AssayEndpointFamily::Ec50),
        "ac50" => Some(AssayEndpointFamily::Ac50),
        "xc50" => Some(AssayEndpointFamily::Xc50),
        "gi50" => Some(AssayEndpointFamily::Gi50),
        _ => None,
    }
}

fn is_endpoint_type_header(raw: &str) -> bool {
    let nk = raw
        .trim()
        .to_ascii_lowercase()
        .replace([' ', '-', '_'], "");
    matches!(
        nk.as_str(),
        "standardtype"
            | "activitytype"
            | "assaytype"
            | "endpointtype"
            | "measurementtype"
    )
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum EndpointScale {
    Linear,
    LogPk,
    DeltaG,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
struct ParsedStandardType {
    family: AssayEndpointFamily,
    scale: EndpointScale,
}

/// Physical/numerical validity envelope for canonical `pK = -log10(Kd/M)` values (`KS-55`).
/// Covers `Kd` from `10^-100 M` to `10^+100 M` (`DeltaG` ±136 kcal/mol) while rejecting
/// absurd overflow inputs such as `1e200` before they corrupt statistical aggregations.
const MAX_ABS_VALID_PK: f64 = 100.0;

fn parse_standard_type_value(raw: &str) -> Result<Option<ParsedStandardType>, String> {
    let trimmed = raw
        .trim()
        .trim_matches('"')
        .trim_matches('\'')
        .trim();
    if is_missing_placeholder(trimmed) {
        return Ok(None);
    }
    let norm = trimmed
        .replace(['\u{00b5}', '\u{03bc}'], "u")
        .replace(['\u{0394}', '\u{2206}'], "delta")
        .to_ascii_lowercase()
        .replace([' ', '-', '_', '/', '(', ')', '[', ']'], "");
    match norm.as_str() {
        "ki" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Ki, scale: EndpointScale::Linear })),
        "pki" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Ki, scale: EndpointScale::LogPk })),
        "kd" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Kd, scale: EndpointScale::Linear })),
        "pkd" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Kd, scale: EndpointScale::LogPk })),
        "ic50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Ic50, scale: EndpointScale::Linear })),
        "pic50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Ic50, scale: EndpointScale::LogPk })),
        "ec50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Ec50, scale: EndpointScale::Linear })),
        "pec50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Ec50, scale: EndpointScale::LogPk })),
        "ac50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Ac50, scale: EndpointScale::Linear })),
        "pac50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Ac50, scale: EndpointScale::LogPk })),
        "xc50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Xc50, scale: EndpointScale::Linear })),
        "pxc50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Xc50, scale: EndpointScale::LogPk })),
        "gi50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Gi50, scale: EndpointScale::Linear })),
        "pgi50" => Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Gi50, scale: EndpointScale::LogPk })),
        "deltag" | "dg" | "bindingenergy" | "freeenergy" | "bindingfreeenergy" => {
            Ok(Some(ParsedStandardType { family: AssayEndpointFamily::DeltaG, scale: EndpointScale::DeltaG }))
        }
        "pchembl" | "pchemblvalue" => {
            Ok(Some(ParsedStandardType { family: AssayEndpointFamily::Pchembl, scale: EndpointScale::LogPk }))
        }
        _ => Err(trimmed.to_string()),
    }
}

/// Resolves ALL `Standard Type` / `Activity Type` fields for one row/record (`KS-52` + `KS-56`).
/// Order-invariant: conflicting family OR scale (e.g. `Ki` vs `IC50` or `Ki` vs `pKi`) always errors
/// with every field name, 1-based position, and raw value so neither Auto nor `mixed_explicit` can accept it.
fn resolve_row_standard_types(
    type_cells: &[(String, usize, &str)],
    loc_word: &str,
) -> Result<Option<(ParsedStandardType, String)>, String> {
    let mut parsed_entries: Vec<(String, usize, String, ParsedStandardType)> = Vec::new();
    for (hdr, pos1, raw) in type_cells {
        let trimmed = raw.trim();
        match parse_standard_type_value(trimmed) {
            Ok(Some(pst)) => parsed_entries.push((hdr.clone(), *pos1, trimmed.to_string(), pst)),
            Ok(None) => {}
            Err(bad) => {
                return Err(format!(
                    "unrecognized Standard Type '{bad}' in '{hdr}' ({loc_word} {pos1})"
                ));
            }
        }
    }
    if parsed_entries.is_empty() {
        return Ok(None);
    }
    let first_pst = parsed_entries[0].3;
    if parsed_entries.iter().any(|(_, _, _, pst)| *pst != first_pst) {
        let mut sorted = parsed_entries;
        sorted.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)).then_with(|| a.2.cmp(&b.2)));
        let desc: Vec<String> = sorted
            .iter()
            .map(|(h, pos1, raw, _)| format!("'{h}' ({loc_word} {pos1})='{raw}'"))
            .collect();
        return Err(format!(
            "conflicting Standard Type fields: {}",
            desc.join(" vs ")
        ));
    }
    Ok(Some((first_pst, parsed_entries[0].2.clone())))
}

/// Resolves ALL unit fields (`Unit`, `Units`, `Standard Units`) for one row/record (`KS-51`).
/// Order-invariant: equivalent spellings (`uM`, `µM`, `μM`) agree; conflicting units (`uM` vs `nM`)
/// always return an error listing every header/tag, 1-based position, and raw token.
fn resolve_row_units(
    unit_cells: &[(String, usize, &str)],
    loc_word: &str,
) -> Result<Option<(String, ResolvedUnit)>, String> {
    let mut parsed_entries: Vec<(String, usize, String, ResolvedUnit)> = Vec::new();
    for (hdr, pos1, raw) in unit_cells {
        let trimmed = raw.trim();
        if is_missing_placeholder(trimmed) {
            continue;
        }
        match parse_explicit_unit_token(trimmed) {
            Ok(ru) => parsed_entries.push((hdr.clone(), *pos1, trimmed.to_string(), ru)),
            Err(msg) => {
                return Err(format!("'{hdr}' ({loc_word} {pos1}): {msg}"));
            }
        }
    }
    if parsed_entries.is_empty() {
        return Ok(None);
    }
    let first_unit = parsed_entries[0].3;
    if parsed_entries.iter().any(|(_, _, _, ru)| *ru != first_unit) {
        let mut sorted = parsed_entries;
        sorted.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)).then_with(|| a.2.cmp(&b.2)));
        let desc: Vec<String> = sorted
            .iter()
            .map(|(h, pos1, raw, _)| format!("'{h}' ({loc_word} {pos1})='{raw}'"))
            .collect();
        return Err(format!("conflicting unit fields: {}", desc.join(" vs ")));
    }
    Ok(Some((parsed_entries[0].2.clone(), first_unit)))
}

/// Resolves ALL duplicate occurrences of the winning canonical compound ID column/tag (`KS-53`).
/// Order-invariant: distinct non-empty IDs on the same row/record always error instead of mis-mapping.
fn resolve_row_compound_id(
    id_cells: &[(String, usize, &str)],
    loc_word: &str,
) -> Result<Option<String>, String> {
    let mut entries: Vec<(String, usize, String)> = Vec::new();
    for (hdr, pos1, raw) in id_cells {
        let cleaned = raw.trim().trim_start_matches('\u{feff}').trim();
        if cleaned.is_empty() {
            continue;
        }
        entries.push((hdr.clone(), *pos1, cleaned.to_string()));
    }
    if entries.is_empty() {
        return Ok(None);
    }
    let first_key = canonical_compound_key(&entries[0].2);
    if entries
        .iter()
        .any(|(_, _, v)| canonical_compound_key(v) != first_key)
    {
        let mut sorted = entries;
        sorted.sort_by(|a, b| a.1.cmp(&b.1).then_with(|| a.0.cmp(&b.0)).then_with(|| a.2.cmp(&b.2)));
        let desc: Vec<String> = sorted
            .iter()
            .map(|(h, pos1, v)| format!("'{h}' ({loc_word} {pos1})='{v}'"))
            .collect();
        return Err(format!(
            "conflicting compound_id values: {}",
            desc.join(" vs ")
        ));
    }
    Ok(Some(entries[0].2.clone()))
}

#[derive(Debug, Clone)]
struct ResolvedRowEndpoint {
    family: AssayEndpointFamily,
    row_type_scale: Option<(EndpointScale, String)>,
}

fn resolve_row_endpoint_family(
    col_family: AssayEndpointFamily,
    has_standard_type_field: bool,
    has_companion_standard_value: bool,
    type_cells: &[(String, usize, &str)],
    loc_word: &str,
) -> Result<ResolvedRowEndpoint, String> {
    let binds_standard_type = col_family == AssayEndpointFamily::StandardValue
        || (col_family == AssayEndpointFamily::Pchembl && has_standard_type_field);
    if binds_standard_type {
        if type_cells.is_empty() {
            return Ok(ResolvedRowEndpoint {
                family: col_family,
                row_type_scale: None,
            });
        }
        return match resolve_row_standard_types(type_cells, loc_word) {
            Ok(Some((pst, raw_tok))) => Ok(ResolvedRowEndpoint {
                family: pst.family,
                row_type_scale: if col_family == AssayEndpointFamily::StandardValue {
                    Some((pst.scale, raw_tok))
                } else {
                    None
                },
            }),
            Ok(None) => Ok(ResolvedRowEndpoint {
                family: col_family,
                row_type_scale: None,
            }),
            Err(reason) => Err(reason),
        };
    }
    // Independent explicitly-typed column/tag (e.g. Ki_nM, pKi, IC50_nM):
    // If a separate `Standard Value` exists, `Standard Type` belongs to `Standard Value` (never leaks here).
    // If NO `Standard Value` exists, a disagreeing or conflicting `Standard Type` is an endpoint conflict.
    if !has_companion_standard_value && !type_cells.is_empty() {
        match resolve_row_standard_types(type_cells, loc_word) {
            Ok(Some((pst, _))) if pst.family != col_family => {
                return Err(format!(
                    "conflicting endpoint labels: activity field specifies {} but Standard Type specifies {}",
                    col_family.label(),
                    pst.family.label()
                ));
            }
            Err(reason) => {
                return Err(format!(
                    "conflicting endpoint labels: activity field specifies {} ({reason})",
                    col_family.label()
                ));
            }
            _ => {}
        }
    }
    Ok(ResolvedRowEndpoint {
        family: col_family,
        row_type_scale: None,
    })
}

fn generic_activity_endpoint_family(norm: &str) -> Option<AssayEndpointFamily> {
    match norm {
        "standardvalue"
        | "activity"
        | "value"
        | "potency"
        | "affinity"
        | "experimentalvalue"
        | "assayvalue"
        | "bindingaffinity"
        | "experimentalactivity"
        | "measuredactivity" => Some(AssayEndpointFamily::StandardValue),
        _ => None,
    }
}

fn is_benign_assay_qualifier(token_low: &str) -> bool {
    // KS-37: Never treat "conc" / "concentration" as benign qualifiers so experimental condition
    // columns (e.g. `Protein concentration (nM)`, `Assay concentration (uM)`) cannot be promoted.
    matches!(
        token_low,
        "value"
            | "val"
            | "mean"
            | "avg"
            | "average"
            | "median"
            | "exp"
            | "experimental"
            | "obs"
            | "observed"
            | "measured"
            | "raw"
            | "std"
            | "standard"
            | "assay"
            | "potency"
            | "affinity"
            | "data"
            | "bind"
            | "binding"
    ) || token_low.starts_with("rep")
        || token_low.chars().all(|c| c.is_ascii_digit())
}

fn recognize_qualified_metric_tokens(tokens: &[&str]) -> Option<(AssayEndpointFamily, bool)> {
    if tokens.is_empty() {
        return None;
    }
    let joined_norm = tokens
        .join("")
        .replace(['\u{00b5}', '\u{03bc}'], "u")
        .to_ascii_lowercase();
    if let Some(fam) = log_pk_endpoint_family(&joined_norm) {
        return Some((fam, true));
    }
    if let Some(fam) = assay_metric_endpoint_family(&joined_norm) {
        return Some((fam, false));
    }
    if let Some(fam) = generic_activity_endpoint_family(&joined_norm) {
        return Some((fam, false));
    }
    let mut found_metric: Option<(AssayEndpointFamily, bool)> = None;
    for &tok in tokens {
        let low = tok.to_ascii_lowercase();
        if let Some(fam) = log_pk_endpoint_family(&low) {
            if found_metric.is_some() {
                return None;
            }
            found_metric = Some((fam, true));
        } else if let Some(fam) = assay_metric_endpoint_family(&low) {
            if found_metric.is_some() {
                return None;
            }
            found_metric = Some((fam, false));
        } else if !is_benign_assay_qualifier(&low) {
            return None;
        }
    }
    found_metric
}

fn parse_column_header(raw_header: &str) -> ParsedHeader {
    let (base, bracket_opt) = extract_bracketed_unit(raw_header);
    let norm_base = base
        .replace(['\u{00b5}', '\u{03bc}'], "u")
        .to_ascii_lowercase()
        .replace([' ', '-', '_', '/'], "");

    // 1. Logarithmic p-scale columns (pChEMBL Value, pKi, pKd, pIC50, pEC50, pK, experimental_pK).
    if let Some(fam) = log_pk_endpoint_family(&norm_base) {
        if let Some(ref b) = bracket_opt {
            return match parse_explicit_unit_token(b) {
                Ok(ResolvedUnit::Pk) => ParsedHeader {
                    category: HeaderCategory::LogPk,
                    endpoint_family: Some(fam),
                    unit: Some(ResolvedUnit::Pk),
                    is_logarithmic: true,
                    error: None,
                },
                Ok(other) => ParsedHeader {
                    category: HeaderCategory::LogPk,
                    endpoint_family: Some(fam),
                    unit: None,
                    is_logarithmic: true,
                    error: Some(format!(
                        "conflicting header '{raw_header}': logarithmic p-scale column cannot use unit '{}'",
                        other.label()
                    )),
                },
                Err(msg) => ParsedHeader {
                    category: HeaderCategory::LogPk,
                    endpoint_family: Some(fam),
                    unit: None,
                    is_logarithmic: true,
                    error: Some(format!("invalid unit in column header '{raw_header}': {msg}")),
                },
            };
        }
        return ParsedHeader {
            category: HeaderCategory::LogPk,
            endpoint_family: Some(fam),
            unit: Some(ResolvedUnit::Pk),
            is_logarithmic: true,
            error: None,
        };
    }

    // 2. Free energy columns (DeltaG, dG_exp, delta_g_kcal_mol, binding_energy).
    if matches!(
        norm_base.as_str(),
        "deltag"
            | "dg"
            | "dgexp"
            | "dgbind"
            | "deltagexp"
            | "deltagkcalmol"
            | "dgkcalmol"
            | "bindingenergy"
            | "bindingfreeenergy"
            | "freeenergy"
    ) || ((norm_base.contains("deltag") || norm_base.starts_with("dg")) && norm_base.contains("kcal"))
    {
        if let Some(ref b) = bracket_opt {
            return match parse_explicit_unit_token(b) {
                Ok(ResolvedUnit::DeltaGKcalMol) => ParsedHeader {
                    category: HeaderCategory::ExplicitUnitAssay,
                    endpoint_family: Some(AssayEndpointFamily::DeltaG),
                    unit: Some(ResolvedUnit::DeltaGKcalMol),
                    is_logarithmic: false,
                    error: None,
                },
                Ok(other) => ParsedHeader {
                    category: HeaderCategory::ExplicitUnitAssay,
                    endpoint_family: Some(AssayEndpointFamily::DeltaG),
                    unit: None,
                    is_logarithmic: false,
                    error: Some(format!(
                        "conflicting header '{raw_header}': ΔG column cannot use unit '{}'",
                        other.label()
                    )),
                },
                Err(msg) => ParsedHeader {
                    category: HeaderCategory::ExplicitUnitAssay,
                    endpoint_family: Some(AssayEndpointFamily::DeltaG),
                    unit: None,
                    is_logarithmic: false,
                    error: Some(format!("invalid unit in column header '{raw_header}': {msg}")),
                },
            };
        }
        return ParsedHeader {
            category: HeaderCategory::ExplicitUnitAssay,
            endpoint_family: Some(AssayEndpointFamily::DeltaG),
            unit: Some(ResolvedUnit::DeltaGKcalMol),
            is_logarithmic: false,
            error: None,
        };
    }

    // 3. Separated metric + unit suffix or benign qualifiers (e.g. Ki_nM, IC50-uM, Kd pM, Ki_mean (nM), Ki/nM).
    let raw_tokens: Vec<&str> = base
        .split([' ', '_', '-'])
        .filter(|s| !s.is_empty())
        .collect();
    let slash_tokens: Vec<&str> = if raw_tokens.len() == 1 && base.contains('/') {
        base.split('/').filter(|s| !s.is_empty()).collect()
    } else {
        Vec::new()
    };
    let tokens = if raw_tokens.len() >= 2 {
        raw_tokens
    } else {
        slash_tokens
    };

    if tokens.len() >= 2 {
        let first_low = tokens[0].to_ascii_lowercase();
        let last_tok = *tokens.last().unwrap_or(&"");
        let last_two = format!("{} {}", tokens[tokens.len() - 2], last_tok);
        let suffix_match: Option<(usize, ResolvedUnit)> =
            if let Ok(u) = parse_explicit_unit_token(last_tok) {
                Some((tokens.len() - 1, u))
            } else if tokens.len() >= 3 {
                parse_explicit_unit_token(&last_two)
                    .ok()
                    .map(|u| (tokens.len() - 2, u))
            } else {
                None
            };
        if let Some((unit_start, su)) = suffix_match {
            let prefix_tokens = &tokens[..unit_start];
            if let Some((fam, is_log_prefix)) = recognize_qualified_metric_tokens(prefix_tokens) {
                if is_log_prefix && su != ResolvedUnit::Pk {
                    return ParsedHeader {
                        category: HeaderCategory::LogPk,
                        endpoint_family: Some(fam),
                        unit: None,
                        is_logarithmic: true,
                        error: Some(format!(
                            "conflicting header '{raw_header}': logarithmic p-scale column cannot use unit '{}'",
                            su.label()
                        )),
                    };
                }
                if !is_log_prefix && fam.is_linear_concentration_family() && !su.is_linear_concentration() {
                    return ParsedHeader {
                        category: HeaderCategory::ExplicitUnitAssay,
                        endpoint_family: Some(fam),
                        unit: None,
                        is_logarithmic: false,
                        error: Some(format!(
                            "conflicting scale and unit in column header '{raw_header}': linear concentration endpoint {} cannot use {} unit '{}'",
                            fam.label(),
                            su.scale_kind_label(),
                            su.label()
                        )),
                    };
                }
                if let Some(ref b) = bracket_opt {
                    return match parse_explicit_unit_token(b) {
                        Ok(bu) if bu == su => ParsedHeader {
                            category: if su == ResolvedUnit::Pk {
                                HeaderCategory::LogPk
                            } else {
                                HeaderCategory::ExplicitUnitAssay
                            },
                            endpoint_family: Some(fam),
                            unit: Some(su),
                            is_logarithmic: su == ResolvedUnit::Pk,
                            error: None,
                        },
                        Ok(bu) => ParsedHeader {
                            category: HeaderCategory::ExplicitUnitAssay,
                            endpoint_family: Some(fam),
                            unit: None,
                            is_logarithmic: false,
                            error: Some(format!(
                                "conflicting units in column header '{raw_header}': {} vs {}",
                                su.label(),
                                bu.label()
                            )),
                        },
                        Err(msg) => ParsedHeader {
                            category: HeaderCategory::ExplicitUnitAssay,
                            endpoint_family: Some(fam),
                            unit: None,
                            is_logarithmic: false,
                            error: Some(format!("invalid unit in column header '{raw_header}': {msg}")),
                        },
                    };
                }
                return ParsedHeader {
                    category: if su == ResolvedUnit::Pk {
                        HeaderCategory::LogPk
                    } else {
                        HeaderCategory::ExplicitUnitAssay
                    },
                    endpoint_family: Some(fam),
                    unit: Some(su),
                    is_logarithmic: su == ResolvedUnit::Pk,
                    error: None,
                };
            }
        } else if let Some((fam, is_log)) = recognize_qualified_metric_tokens(&tokens) {
            if is_log {
                if let Some(ref b) = bracket_opt {
                    return match parse_explicit_unit_token(b) {
                        Ok(ResolvedUnit::Pk) => ParsedHeader {
                            category: HeaderCategory::LogPk,
                            endpoint_family: Some(fam),
                            unit: Some(ResolvedUnit::Pk),
                            is_logarithmic: true,
                            error: None,
                        },
                        Ok(other) => ParsedHeader {
                            category: HeaderCategory::LogPk,
                            endpoint_family: Some(fam),
                            unit: None,
                            is_logarithmic: true,
                            error: Some(format!(
                                "conflicting header '{raw_header}': logarithmic p-scale column cannot use unit '{}'",
                                other.label()
                            )),
                        },
                        Err(msg) => ParsedHeader {
                            category: HeaderCategory::LogPk,
                            endpoint_family: Some(fam),
                            unit: None,
                            is_logarithmic: true,
                            error: Some(format!("invalid unit in column header '{raw_header}': {msg}")),
                        },
                    };
                }
                return ParsedHeader {
                    category: HeaderCategory::LogPk,
                    endpoint_family: Some(fam),
                    unit: Some(ResolvedUnit::Pk),
                    is_logarithmic: true,
                    error: None,
                };
            }
            if let Some(ref b) = bracket_opt {
                return match parse_explicit_unit_token(b) {
                    Ok(u) if fam.is_linear_concentration_family() && !u.is_linear_concentration() => {
                        ParsedHeader {
                            category: HeaderCategory::ExplicitUnitAssay,
                            endpoint_family: Some(fam),
                            unit: None,
                            is_logarithmic: false,
                            error: Some(format!(
                                "conflicting scale and unit in column header '{raw_header}': linear concentration endpoint {} cannot use {} unit '{}'",
                                fam.label(),
                                u.scale_kind_label(),
                                u.label()
                            )),
                        }
                    }
                    Ok(u) => ParsedHeader {
                        category: if u == ResolvedUnit::Pk {
                            HeaderCategory::LogPk
                        } else {
                            HeaderCategory::ExplicitUnitAssay
                        },
                        endpoint_family: Some(fam),
                        unit: Some(u),
                        is_logarithmic: u == ResolvedUnit::Pk,
                        error: None,
                    },
                    Err(msg) => ParsedHeader {
                        category: HeaderCategory::ExplicitUnitAssay,
                        endpoint_family: Some(fam),
                        unit: None,
                        is_logarithmic: false,
                        error: Some(format!("invalid unit in column header '{raw_header}': {msg}")),
                    },
                };
            }
            return ParsedHeader {
                category: HeaderCategory::UnqualifiedAssay,
                endpoint_family: Some(fam),
                unit: None,
                is_logarithmic: false,
                error: None,
            };
        } else if let Some(fam) = assay_metric_endpoint_family(&first_low) {
            if bracket_opt.is_none() {
                return ParsedHeader {
                    category: HeaderCategory::ExplicitUnitAssay,
                    endpoint_family: Some(fam),
                    unit: None,
                    is_logarithmic: false,
                    error: Some(format!(
                        "unrecognized unit suffix '{}' in column header '{raw_header}'; supported units: pK/pKi/pKd/pIC50/pEC50/pChEMBL, pM, nM, uM/µM, mM, M, kcal/mol",
                        tokens[1..].join("_")
                    )),
                };
            }
        }
    }

    // 4. Glued assay metric + unit (e.g. KiNM, IC50uM, KdPM, IC50µM, EC50mM).
    let base_trimmed = base.trim();
    let base_low_ascii = base_trimmed.to_ascii_lowercase();
    for prefix in ["ic50", "ec50", "ac50", "xc50", "gi50", "ki", "kd"] {
        if base_low_ascii.starts_with(prefix) && base_trimmed.len() > prefix.len() {
            let rest = base_trimmed[prefix.len()..].trim();
            if !rest.is_empty() && !rest.starts_with([' ', '_', '-', '/']) {
                if let Ok(gu) = parse_explicit_unit_token(rest) {
                    let fam = assay_metric_endpoint_family(prefix);
                    if fam.is_some_and(|f| f.is_linear_concentration_family())
                        && !gu.is_linear_concentration()
                    {
                        return ParsedHeader {
                            category: HeaderCategory::ExplicitUnitAssay,
                            endpoint_family: fam,
                            unit: None,
                            is_logarithmic: false,
                            error: Some(format!(
                                "conflicting scale and unit in column header '{raw_header}': linear concentration endpoint {} cannot use {} unit '{}'",
                                fam.map(|f| f.label()).unwrap_or(prefix),
                                gu.scale_kind_label(),
                                gu.label()
                            )),
                        };
                    }
                    if let Some(ref b) = bracket_opt {
                        return match parse_explicit_unit_token(b) {
                            Ok(bu) if bu == gu => ParsedHeader {
                                category: HeaderCategory::ExplicitUnitAssay,
                                endpoint_family: fam,
                                unit: Some(gu),
                                is_logarithmic: gu == ResolvedUnit::Pk,
                                error: None,
                            },
                            Ok(bu) => ParsedHeader {
                                category: HeaderCategory::ExplicitUnitAssay,
                                endpoint_family: fam,
                                unit: None,
                                is_logarithmic: false,
                                error: Some(format!(
                                    "conflicting units in column header '{raw_header}': {} vs {}",
                                    gu.label(),
                                    bu.label()
                                )),
                            },
                            Err(msg) => ParsedHeader {
                                category: HeaderCategory::ExplicitUnitAssay,
                                endpoint_family: fam,
                                unit: None,
                                is_logarithmic: false,
                                error: Some(format!("invalid unit in column header '{raw_header}': {msg}")),
                            },
                        };
                    }
                    return ParsedHeader {
                        category: HeaderCategory::ExplicitUnitAssay,
                        endpoint_family: fam,
                        unit: Some(gu),
                        is_logarithmic: gu == ResolvedUnit::Pk,
                        error: None,
                    };
                }
            }
        }
    }

    // 5. Known unqualified assay/value column (Ki, Kd, IC50, EC50, Standard Value, activity, value)
    //    optionally carrying an explicit parenthesized/bracketed unit like `Ki (nM)` or `Ki [nM]`.
    let known_unqualified_fam = assay_metric_endpoint_family(&norm_base)
        .or_else(|| generic_activity_endpoint_family(&norm_base));
    if let Some(fam) = known_unqualified_fam {
        if let Some(ref b) = bracket_opt {
            return match parse_explicit_unit_token(b) {
                Ok(u) if fam.is_linear_concentration_family() && !u.is_linear_concentration() => {
                    ParsedHeader {
                        category: HeaderCategory::ExplicitUnitAssay,
                        endpoint_family: Some(fam),
                        unit: None,
                        is_logarithmic: false,
                        error: Some(format!(
                            "conflicting scale and unit in column header '{raw_header}': linear concentration endpoint {} cannot use {} unit '{}'",
                            fam.label(),
                            u.scale_kind_label(),
                            u.label()
                        )),
                    }
                }
                Ok(u) => ParsedHeader {
                    category: if u == ResolvedUnit::Pk {
                        HeaderCategory::LogPk
                    } else {
                        HeaderCategory::ExplicitUnitAssay
                    },
                    endpoint_family: Some(fam),
                    unit: Some(u),
                    is_logarithmic: u == ResolvedUnit::Pk,
                    error: None,
                },
                Err(msg) => ParsedHeader {
                    category: HeaderCategory::ExplicitUnitAssay,
                    endpoint_family: Some(fam),
                    unit: None,
                    is_logarithmic: false,
                    error: Some(format!("invalid unit in column header '{raw_header}': {msg}")),
                },
            };
        }
        return ParsedHeader {
            category: HeaderCategory::UnqualifiedAssay,
            endpoint_family: Some(fam),
            unit: None,
            is_logarithmic: false,
            error: None,
        };
    }

    // 6. KS-37: Never promote unrecognized headers/tags to activity merely because they carry a
    //    parenthesized/bracketed unit (e.g. `Protein concentration (nM)`, `Substrate (nM)`,
    //    `Dose (uM)`, `Stock concentration (uM)`, `Buffer [mM]`). Keep as GenericOther.
    ParsedHeader {
        category: HeaderCategory::GenericOther,
        endpoint_family: None,
        unit: None,
        is_logarithmic: false,
        error: None,
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
enum RelationKind {
    Exact,
    Censored(&'static str),
    Unknown(String),
}

fn canonical_censored_sym(sym: &str) -> &'static str {
    match sym {
        "<=" | "\u{2264}" => "<=",
        ">=" | "\u{2265}" => ">=",
        "<" => "<",
        ">" => ">",
        _ => "~",
    }
}

fn invert_censored_sym(sym: &'static str) -> &'static str {
    match canonical_censored_sym(sym) {
        "<" => ">",
        ">" => "<",
        "<=" => ">=",
        ">=" => "<=",
        _ => "~",
    }
}

fn parse_relation_token(raw: &str) -> Option<RelationKind> {
    let trimmed = raw
        .trim()
        .trim_matches(|c| c == '\'' || c == '"')
        .trim();
    if trimmed.is_empty() {
        return None;
    }
    let low = trimmed.to_ascii_lowercase();
    Some(match low.as_str() {
        "=" | "==" | "eq" | "exact" => RelationKind::Exact,
        "<=" | "le" => RelationKind::Censored("<="),
        ">=" | "ge" => RelationKind::Censored(">="),
        "\u{2264}" => RelationKind::Censored("\u{2264}"),
        "\u{2265}" => RelationKind::Censored("\u{2265}"),
        "<" | "lt" => RelationKind::Censored("<"),
        ">" | "gt" => RelationKind::Censored(">"),
        "~" | "\u{2248}" => RelationKind::Censored("~"),
        _ => RelationKind::Unknown(trimmed.to_string()),
    })
}

fn strip_inline_relation(raw: &str) -> (Option<RelationKind>, &str) {
    let t = raw.trim();
    for (prefix, kind) in [
        ("<=", RelationKind::Censored("<=")),
        (">=", RelationKind::Censored(">=")),
        ("\u{2264}", RelationKind::Censored("\u{2264}")),
        ("\u{2265}", RelationKind::Censored("\u{2265}")),
        ("==", RelationKind::Exact),
        ("<", RelationKind::Censored("<")),
        (">", RelationKind::Censored(">")),
        ("=", RelationKind::Exact),
        ("~", RelationKind::Censored("~")),
        ("\u{2248}", RelationKind::Censored("\u{2248}")),
    ] {
        if let Some(rest) = t.strip_prefix(prefix) {
            let rest_t = rest.trim();
            if !rest_t.is_empty() {
                return (Some(kind), rest_t);
            }
        }
    }
    (None, t)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum RelationScope {
    Generic,
    Standard,
    Metric {
        family: AssayEndpointFamily,
        is_log: bool,
    },
}

fn parse_metric_stem_scope(prefix_norm: &str) -> Option<(AssayEndpointFamily, bool)> {
    if let Some(fam) = log_pk_endpoint_family(prefix_norm) {
        return Some((fam, true));
    }
    if let Some(fam) = assay_metric_endpoint_family(prefix_norm) {
        return Some((fam, false));
    }
    if matches!(prefix_norm, "deltag" | "dg" | "bindingenergy" | "freeenergy") {
        return Some((AssayEndpointFamily::DeltaG, false));
    }
    None
}

/// Classifies a relation header/tag using the same unified endpoint registry as activity headers (`KS-46`).
fn parse_relation_header(raw: &str) -> Option<RelationScope> {
    let nk = raw
        .trim()
        .replace(['\u{00b5}', '\u{03bc}'], "u")
        .replace(['\u{0394}', '\u{2206}'], "delta")
        .to_ascii_lowercase()
        .replace([' ', '-', '_'], "");
    if matches!(
        nk.as_str(),
        "relation"
            | "activityrelation"
            | "assayrelation"
            | "qualifier"
            | "activityqualifier"
            | "assayqualifier"
            | "relationoperator"
            | "bound"
            | "activitybound"
    ) {
        return Some(RelationScope::Generic);
    }
    if matches!(
        nk.as_str(),
        "standardrelation" | "standardqualifier" | "standardoperator" | "standardbound"
    ) {
        return Some(RelationScope::Standard);
    }
    for suffix in ["relationoperator", "relation", "qualifier", "operator", "bound"] {
        if let Some(prefix) = nk.strip_suffix(suffix) {
            if !prefix.is_empty() {
                if let Some((family, is_log)) = parse_metric_stem_scope(prefix) {
                    return Some(RelationScope::Metric { family, is_log });
                }
            }
        }
    }
    None
}

fn activity_metric_scope(raw_header: &str, parsed: &ParsedHeader) -> Option<RelationScope> {
    let (base, _) = extract_bracketed_unit(raw_header);
    let nk = base
        .replace(['\u{00b5}', '\u{03bc}'], "u")
        .to_ascii_lowercase()
        .replace([' ', '-', '_', '/'], "");
    if nk == "standardvalue"
        || generic_activity_endpoint_family(&nk) == Some(AssayEndpointFamily::StandardValue)
        || parsed.endpoint_family == Some(AssayEndpointFamily::StandardValue)
    {
        return Some(RelationScope::Standard);
    }
    parsed.endpoint_family.map(|family| RelationScope::Metric {
        family,
        is_log: parsed.is_logarithmic,
    })
}

/// Ownership scope of a unit column/tag (`KS-58` + `KS-51`): prevents a foreign `Standard Units`
/// or metric-scoped unit field (e.g. `IC50 Unit`) from leaking onto an independent endpoint.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum UnitScope {
    Generic,
    Standard,
    Metric { family: AssayEndpointFamily },
}

fn parse_unit_header(raw: &str) -> Option<UnitScope> {
    let nk = raw
        .trim()
        .replace(['\u{00b5}', '\u{03bc}'], "u")
        .replace(['\u{0394}', '\u{2206}'], "delta")
        .to_ascii_lowercase()
        .replace([' ', '-', '_'], "");
    if matches!(
        nk.as_str(),
        "unit" | "units" | "activityunit" | "activityunits" | "assayunit" | "assayunits"
    ) {
        return Some(UnitScope::Generic);
    }
    if matches!(nk.as_str(), "standardunit" | "standardunits") {
        return Some(UnitScope::Standard);
    }
    for suffix in ["units", "unit"] {
        if let Some(prefix) = nk.strip_suffix(suffix) {
            if !prefix.is_empty() {
                if let Some((family, _is_log)) = parse_metric_stem_scope(prefix) {
                    return Some(UnitScope::Metric { family });
                }
            }
        }
    }
    None
}

#[derive(Debug, Clone)]
struct BoundUnitField {
    idx: usize,
    name: String,
    is_ambiguous_generic: bool,
}

/// Binds ONLY the unit columns/tags genuinely owned by the selected activity field (`KS-58` + `KS-51`).
fn collect_bound_unit_fields(
    val_header: &str,
    val_parsed: &ParsedHeader,
    has_other_standard_value: bool,
    other_unqualified_activity_count: usize,
    other_independent_activity_count: usize,
    unit_fields: &[(usize, String, UnitScope)],
) -> Vec<BoundUnitField> {
    if unit_fields.is_empty() {
        return Vec::new();
    }
    let val_scope = activity_metric_scope(val_header, val_parsed);
    let val_is_standard_value = matches!(val_scope, Some(RelationScope::Standard));
    let val_has_dedicated_scoped_unit = unit_fields.iter().any(|(_, _, scope)| match *scope {
        UnitScope::Standard => val_is_standard_value,
        UnitScope::Metric { family } => matches!(
            val_scope,
            Some(RelationScope::Metric { family: vf, .. }) if vf == family
        ),
        UnitScope::Generic => false,
    });
    let val_self_described = val_parsed.unit.is_some() || val_parsed.is_logarithmic;
    let mut out = Vec::new();

    for (idx, name, scope) in unit_fields {
        match *scope {
            UnitScope::Metric { family } => {
                if matches!(
                    val_scope,
                    Some(RelationScope::Metric { family: vf, .. }) if vf == family
                ) {
                    out.push(BoundUnitField {
                        idx: *idx,
                        name: name.clone(),
                        is_ambiguous_generic: false,
                    });
                }
            }
            UnitScope::Standard => {
                if val_is_standard_value
                    || (!has_other_standard_value && other_independent_activity_count == 0)
                {
                    out.push(BoundUnitField {
                        idx: *idx,
                        name: name.clone(),
                        is_ambiguous_generic: false,
                    });
                }
            }
            UnitScope::Generic => {
                if other_independent_activity_count == 0 {
                    out.push(BoundUnitField {
                        idx: *idx,
                        name: name.clone(),
                        is_ambiguous_generic: false,
                    });
                } else if val_self_described {
                    // Self-described column (e.g. Ki_nM, pKi): if another unqualified column exists,
                    // a generic `Unit` belongs to that other column rather than falsely conflicting here.
                    if other_unqualified_activity_count == 0 {
                        out.push(BoundUnitField {
                            idx: *idx,
                            name: name.clone(),
                            is_ambiguous_generic: false,
                        });
                    }
                } else if val_has_dedicated_scoped_unit {
                    if other_unqualified_activity_count == 0 {
                        out.push(BoundUnitField {
                            idx: *idx,
                            name: name.clone(),
                            is_ambiguous_generic: false,
                        });
                    }
                } else {
                    out.push(BoundUnitField {
                        idx: *idx,
                        name: name.clone(),
                        is_ambiguous_generic: other_unqualified_activity_count > 0,
                    });
                }
            }
        }
    }
    out
}

/// Evaluates all bound unit fields for one row/record (`KS-51` + `KS-58`), separating
/// ambiguous generic unit ownership (explicit schema error) from conflicting/unrecognized units.
fn resolve_bound_row_units(
    bound_fields: &[BoundUnitField],
    get_cell: impl Fn(usize) -> String,
    loc_word: &str,
    val_field_name: &str,
) -> Result<Option<(String, ResolvedUnit)>, (bool, String)> {
    // Returns Err((is_hard_error, message)) where `is_hard_error == false` means skip this row
    // (row-level conflict between duplicate unit columns, KS-51) and `is_hard_error == true`
    // means fail the dataset explicitly (unrecognized unit or ambiguous generic unit ownership).
    let mut ambiguous_present: Vec<String> = Vec::new();
    let mut concrete_cells: Vec<(String, usize, String)> = Vec::new();

    for bf in bound_fields {
        let val = get_cell(bf.idx);
        let trimmed = val.trim();
        if is_missing_placeholder(trimmed) {
            continue;
        }
        if bf.is_ambiguous_generic {
            ambiguous_present.push(format!("'{}' ({loc_word} {})='{}'", bf.name, bf.idx + 1, trimmed));
        } else {
            concrete_cells.push((bf.name.clone(), bf.idx + 1, trimmed.to_string()));
        }
    }

    if !ambiguous_present.is_empty() {
        ambiguous_present.sort();
        return Err((
            true,
            format!(
                "ambiguous generic unit field ownership for '{val_field_name}': {} could belong to multiple unqualified activity fields; rename the unit field to a scoped name (e.g. '{val_field_name} Unit' or 'Standard Units') or include the unit in the activity header",
                ambiguous_present.join(", ")
            ),
        ));
    }

    let cell_refs: Vec<(String, usize, &str)> = concrete_cells
        .iter()
        .map(|(h, p, v)| (h.clone(), *p, v.as_str()))
        .collect();
    match resolve_row_units(&cell_refs, loc_word) {
        Ok(opt) => Ok(opt),
        Err(unit_err) => {
            let is_hard = !unit_err.contains("conflicting unit fields");
            Err((is_hard, unit_err))
        }
    }
}

/// Unified physical scale–unit compatibility check (`KS-56` + `KS-59`) shared by CSV/TSV and SDF.
/// Returns `Ok((effective_unit, used_ui_fallback))` or `Err(reason)` to exclude the incompatible row.
fn validate_scale_and_unit(
    expected_scale: Option<(EndpointScale, String)>,
    row_unit_opt: Option<(String, ResolvedUnit)>,
    fallback_unit: ResolvedUnit,
) -> Result<(ResolvedUnit, bool), String> {
    match expected_scale {
        Some((EndpointScale::LogPk, scale_desc)) => {
            if let Some((u_str, row_u)) = row_unit_opt {
                if row_u != ResolvedUnit::Pk {
                    return Err(format!(
                        "conflicting scale and unit — {scale_desc} is logarithmic (pK) but unit '{u_str}' is {}",
                        row_u.label()
                    ));
                }
            }
            Ok((ResolvedUnit::Pk, false))
        }
        Some((EndpointScale::DeltaG, scale_desc)) => {
            if let Some((u_str, row_u)) = row_unit_opt {
                if row_u != ResolvedUnit::DeltaGKcalMol {
                    return Err(format!(
                        "conflicting scale and unit — {scale_desc} requires energy unit kcal/mol but unit is '{u_str}' ({})",
                        row_u.label()
                    ));
                }
            }
            Ok((ResolvedUnit::DeltaGKcalMol, false))
        }
        Some((EndpointScale::Linear, scale_desc)) => {
            if let Some((u_str, row_u)) = row_unit_opt {
                if !row_u.is_linear_concentration() {
                    return Err(format!(
                        "conflicting scale and unit — {scale_desc} is a linear concentration endpoint and cannot use {} unit '{u_str}' ({}); use a molar concentration unit (pM/nM/uM/mM/M) or a matching endpoint type (e.g. 'DeltaG' for kcal/mol, 'pKi'/'pIC50' for pK)",
                        row_u.scale_kind_label(),
                        row_u.label()
                    ));
                }
                Ok((row_u, false))
            } else {
                if !fallback_unit.is_linear_concentration() {
                    return Err(format!(
                        "conflicting scale and unit — {scale_desc} is a linear concentration endpoint without a bound unit field and cannot use {} UI default unit '{}'; select a molar concentration unit (pM/nM/uM/mM/M) or provide a unit field",
                        fallback_unit.scale_kind_label(),
                        fallback_unit.label()
                    ));
                }
                Ok((fallback_unit, true))
            }
        }
        None => {
            if let Some((_, row_u)) = row_unit_opt {
                Ok((row_u, false))
            } else {
                Ok((fallback_unit, true))
            }
        }
    }
}

#[derive(Debug, Clone)]
struct BoundRelationField {
    idx: usize,
    name: String,
    is_ambiguous_generic: bool,
    is_cross_scale_pair: bool,
}

/// Collects ALL relation fields applicable to the chosen measurement (`KS-46` + `KS-50`),
/// never dropping secondary relation columns or blocking cross-scale same-family bindings (`pKi` <-> `Ki Relation`).
fn collect_bound_relation_fields(
    val_header: &str,
    val_parsed: &ParsedHeader,
    companion_header: Option<(&str, &ParsedHeader)>,
    other_independent_activity_count: usize,
    relation_fields: &[(usize, String, RelationScope)],
) -> Vec<BoundRelationField> {
    if relation_fields.is_empty() {
        return Vec::new();
    }
    let val_scope = activity_metric_scope(val_header, val_parsed);
    let comp_scope = companion_header.and_then(|(h, p)| activity_metric_scope(h, p));
    let val_is_log = val_parsed.is_logarithmic;
    let mut out = Vec::new();

    for (idx, name, scope) in relation_fields {
        match *scope {
            RelationScope::Metric { family, is_log } => {
                let matches_val = matches!(
                    val_scope,
                    Some(RelationScope::Metric { family: vf, .. }) if vf == family
                );
                let matches_comp = matches!(
                    comp_scope,
                    Some(RelationScope::Metric { family: cf, .. }) if cf == family
                );
                if matches_val || matches_comp {
                    out.push(BoundRelationField {
                        idx: *idx,
                        name: name.clone(),
                        is_ambiguous_generic: false,
                        is_cross_scale_pair: is_log != val_is_log,
                    });
                }
            }
            RelationScope::Standard => {
                let matches_val_or_comp = matches!(val_scope, Some(RelationScope::Standard))
                    || matches!(comp_scope, Some(RelationScope::Standard));
                if matches_val_or_comp || other_independent_activity_count == 0 {
                    let cross_scale = val_is_log
                        && matches!(comp_scope, Some(RelationScope::Standard));
                    out.push(BoundRelationField {
                        idx: *idx,
                        name: name.clone(),
                        is_ambiguous_generic: false,
                        is_cross_scale_pair: cross_scale,
                    });
                }
            }
            RelationScope::Generic => {
                out.push(BoundRelationField {
                    idx: *idx,
                    name: name.clone(),
                    is_ambiguous_generic: other_independent_activity_count > 0,
                    is_cross_scale_pair: false,
                });
            }
        }
    }
    out
}

/// Evaluates inline + ALL bound relation markers for one row/record (`KS-46` + `KS-50`).
/// Order-invariant: conflicting markers (e.g. `Relation '='` vs `Qualifier '>'` in either column order,
/// or opposite censored directions) ALWAYS exclude the record once with full field-level provenance.
fn evaluate_row_relations(
    inline_rel: Option<&RelationKind>,
    bound_fields: &[BoundRelationField],
    get_cell: impl Fn(usize) -> Option<String>,
    raw_display: &str,
) -> Result<(), (bool, String)> {
    struct RelObs {
        source: String,
        raw_sym: String,
        kind: RelationKind,
        value_scale_dir: Option<&'static str>,
        is_cross_scale: bool,
    }

    let mut obs: Vec<RelObs> = Vec::new();
    let mut unknowns: Vec<(String, String)> = Vec::new();
    let mut ambiguous: Vec<(String, String, bool)> = Vec::new();

    if let Some(ir) = inline_rel {
        match ir {
            RelationKind::Unknown(u) => unknowns.push(("inline".to_string(), u.clone())),
            RelationKind::Exact => obs.push(RelObs {
                source: "inline".to_string(),
                raw_sym: "=".to_string(),
                kind: RelationKind::Exact,
                value_scale_dir: None,
                is_cross_scale: false,
            }),
            RelationKind::Censored(s) => obs.push(RelObs {
                source: "inline".to_string(),
                raw_sym: (*s).to_string(),
                kind: RelationKind::Censored(s),
                value_scale_dir: Some(canonical_censored_sym(s)),
                is_cross_scale: false,
            }),
        }
    }

    for bf in bound_fields {
        let Some(raw_txt) = get_cell(bf.idx) else {
            continue;
        };
        let trimmed = raw_txt.trim();
        let Some(kind) = parse_relation_token(trimmed) else {
            continue;
        };
        if bf.is_ambiguous_generic {
            if kind != RelationKind::Exact {
                ambiguous.push((
                    bf.name.clone(),
                    trimmed.to_string(),
                    matches!(kind, RelationKind::Censored(_)),
                ));
            }
            continue;
        }
        match kind {
            RelationKind::Unknown(u) => unknowns.push((bf.name.clone(), u)),
            RelationKind::Exact => obs.push(RelObs {
                source: bf.name.clone(),
                raw_sym: trimmed.to_string(),
                kind: RelationKind::Exact,
                value_scale_dir: None,
                is_cross_scale: bf.is_cross_scale_pair,
            }),
            RelationKind::Censored(s) => {
                let dir = if bf.is_cross_scale_pair {
                    invert_censored_sym(s)
                } else {
                    canonical_censored_sym(s)
                };
                obs.push(RelObs {
                    source: bf.name.clone(),
                    raw_sym: trimmed.to_string(),
                    kind: RelationKind::Censored(s),
                    value_scale_dir: Some(dir),
                    is_cross_scale: bf.is_cross_scale_pair,
                });
            }
        }
    }

    if !unknowns.is_empty() {
        unknowns.sort();
        let (src, tok) = &unknowns[0];
        return Err((
            false,
            format!("unrecognized relation '{tok}' in '{src}' (value '{raw_display}')"),
        ));
    }
    if !ambiguous.is_empty() {
        ambiguous.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
        let (src, tok, is_cens) = &ambiguous[0];
        return Err((
            *is_cens,
            format!("ambiguous generic relation '{tok}' in '{src}' across multiple activity fields (value '{raw_display}')"),
        ));
    }

    if obs.is_empty() {
        return Ok(());
    }

    obs.sort_by(|a, b| a.source.cmp(&b.source).then_with(|| a.raw_sym.cmp(&b.raw_sym)));
    let exacts: Vec<&RelObs> = obs
        .iter()
        .filter(|o| matches!(o.kind, RelationKind::Exact))
        .collect();
    let censored: Vec<&RelObs> = obs
        .iter()
        .filter(|o| matches!(o.kind, RelationKind::Censored(_)))
        .collect();

    if censored.is_empty() {
        return Ok(());
    }

    if !exacts.is_empty() {
        let parts: Vec<String> = obs
            .iter()
            .map(|o| format!("'{}' '{}'", o.source, o.raw_sym))
            .collect();
        return Err((
            true,
            format!(
                "conflicting relation markers: {} (value '{raw_display}')",
                parts.join(" vs ")
            ),
        ));
    }

    let first_dir = censored[0].value_scale_dir;
    if censored.iter().any(|o| o.value_scale_dir != first_dir) {
        let parts: Vec<String> = censored
            .iter()
            .map(|o| format!("'{}' '{}'", o.source, o.raw_sym))
            .collect();
        return Err((
            true,
            format!(
                "conflicting relation markers: {} (value '{raw_display}')",
                parts.join(" vs ")
            ),
        ));
    }

    let first = censored[0];
    if first.source == "inline" && censored.len() == 1 {
        Err((true, format!("censored value '{raw_display}'")))
    } else if first.is_cross_scale {
        Err((
            true,
            format!(
                "censored via paired '{}' '{}' (bound excludes exact value '{raw_display}')",
                first.source, first.raw_sym
            ),
        ))
    } else {
        Err((
            true,
            format!(
                "censored relation '{}' in '{}' (value '{raw_display}')",
                first.raw_sym, first.source
            ),
        ))
    }
}

const SUPPORTED_ACTIVITY_HEADERS_HINT: &str = "pKi, pKd, pIC50, pEC50, pK, pChEMBL Value, Ki/Kd/IC50/EC50 (with pM/nM/uM/mM/M unit or unit column), Standard Value, DeltaG (kcal/mol)";

fn is_missing_placeholder(raw: &str) -> bool {
    matches!(
        raw.trim().to_ascii_lowercase().as_str(),
        "" | "na" | "n/a" | "null" | "none" | "-" | "."
    )
}

#[derive(Debug, Default)]
struct ParsedExperimentalTable {
    rows: Vec<(String, f64)>,
    used_value_column: Option<String>,
    used_unit_summary: Option<String>,
    used_endpoint_family: Option<String>,
    detected_endpoint_families: Vec<String>,
    skipped_rows_count: usize,
    censored_rows_count: usize,
    skipped_row_samples: Vec<String>,
    warnings: Vec<String>,
}

impl ParsedExperimentalTable {
    fn record_skip(&mut self, is_censored: bool, sample: String) {
        self.skipped_rows_count += 1;
        if is_censored {
            self.censored_rows_count += 1;
        }
        if self.skipped_row_samples.len() < 8 {
            self.skipped_row_samples.push(sample);
        }
    }
}

#[derive(Debug, Clone)]
struct DelimitedRecord {
    start_line: usize,
    fields: Vec<String>,
}

fn detect_delimiter_from_text(cleaned: &str) -> Option<char> {
    for raw_line in cleaned.lines() {
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim();
        if !trimmed.is_empty() && !trimmed.starts_with('#') {
            return Some(detect_delimiter(line));
        }
    }
    None
}

/// Strict RFC-4180 logical record parser (`KS-47` + `KS-54`) preserving leading/trailing tabs (`KS-38`),
/// embedded newlines/delimiters/`#` inside quotes, escaped `""`, and physical start line numbers.
/// Rejects unterminated quotes, mid-field quotes in unquoted fields (`8"0"`), and unexpected trailing
/// characters after closing quotes (`"8"0`, `"8".0`) explicitly instead of concatenating broken tokens.
fn parse_delimited_records(cleaned: &str, delim: char) -> Result<Vec<DelimitedRecord>, CoreError> {
    #[derive(Clone, Copy, PartialEq, Eq)]
    enum FieldState {
        Start,
        Unquoted,
        Quoted,
        AfterQuote,
    }

    let mut records: Vec<DelimitedRecord> = Vec::new();
    let bytes = cleaned.as_bytes();
    let len = bytes.len();
    let mut pos = 0usize;
    let mut phys_line = 1usize;

    while pos < len {
        // Skip empty lines and `#` comments outside quoted fields WITHOUT stripping leading `\t` on real data rows!
        let line_end = cleaned[pos..]
            .find('\n')
            .map(|rel| pos + rel)
            .unwrap_or(len);
        let phys_slice = cleaned[pos..line_end].trim_end_matches('\r');
        let trimmed = phys_slice.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') {
            pos = if line_end < len { line_end + 1 } else { len };
            phys_line += 1;
            continue;
        }

        let start_line = phys_line;
        let rec_num = records.len() + 1;
        let mut fields: Vec<String> = Vec::new();
        let mut cur = String::new();
        let mut state = FieldState::Start;
        let mut quote_start_line = phys_line;

        let mut iter = cleaned[pos..].char_indices().peekable();
        let mut consumed = 0usize;
        while let Some((rel_idx, c)) = iter.next() {
            consumed = rel_idx + c.len_utf8();
            match state {
                FieldState::Start => {
                    if c == '"' {
                        cur.clear();
                        state = FieldState::Quoted;
                        quote_start_line = phys_line;
                    } else if c == delim {
                        fields.push(cur.trim().to_string());
                        cur.clear();
                    } else if c == '\r' {
                        if iter.peek().is_some_and(|(_, nc)| *nc == '\n') {
                            let (n_rel, nc) = iter.next().unwrap();
                            consumed = n_rel + nc.len_utf8();
                        }
                        phys_line += 1;
                        break;
                    } else if c == '\n' {
                        phys_line += 1;
                        break;
                    } else if c == ' ' {
                        // Allow optional spaces before an opening quote or unquoted value; keep in `cur` in case field is unquoted.
                        cur.push(c);
                    } else {
                        cur.push(c);
                        state = FieldState::Unquoted;
                    }
                }
                FieldState::Unquoted => {
                    if c == '"' {
                        return Err(CoreError::InvalidDockingConfig {
                            field: "experimental_csv".to_string(),
                            reason: format!(
                                "malformed quote '\"' inside unquoted field at line {phys_line}, column {} (record {rec_num})",
                                fields.len() + 1
                            ),
                        });
                    } else if c == delim {
                        fields.push(cur.trim().to_string());
                        cur.clear();
                        state = FieldState::Start;
                    } else if c == '\r' {
                        if iter.peek().is_some_and(|(_, nc)| *nc == '\n') {
                            let (n_rel, nc) = iter.next().unwrap();
                            consumed = n_rel + nc.len_utf8();
                        }
                        phys_line += 1;
                        break;
                    } else if c == '\n' {
                        phys_line += 1;
                        break;
                    } else {
                        cur.push(c);
                    }
                }
                FieldState::Quoted => {
                    if c == '"' {
                        if iter.peek().is_some_and(|(_, nc)| *nc == '"') {
                            let (n_rel, nc) = iter.next().unwrap();
                            consumed = n_rel + nc.len_utf8();
                            cur.push('"');
                        } else {
                            state = FieldState::AfterQuote;
                        }
                    } else if c == '\r' {
                        if iter.peek().is_some_and(|(_, nc)| *nc == '\n') {
                            let (n_rel, nc) = iter.next().unwrap();
                            consumed = n_rel + nc.len_utf8();
                        }
                        phys_line += 1;
                        cur.push('\n');
                    } else if c == '\n' {
                        phys_line += 1;
                        cur.push('\n');
                    } else {
                        cur.push(c);
                    }
                }
                FieldState::AfterQuote => {
                    if c == delim {
                        fields.push(cur.trim().to_string());
                        cur.clear();
                        state = FieldState::Start;
                    } else if c == '\r' {
                        if iter.peek().is_some_and(|(_, nc)| *nc == '\n') {
                            let (n_rel, nc) = iter.next().unwrap();
                            consumed = n_rel + nc.len_utf8();
                        }
                        phys_line += 1;
                        break;
                    } else if c == '\n' {
                        phys_line += 1;
                        break;
                    } else if c == ' ' {
                        // Ignore benign trailing spaces after a closing quote before delimiter/newline.
                    } else {
                        let reason = if quote_start_line < phys_line {
                            format!(
                                "malformed or unterminated quoted field starting at line {quote_start_line}, column {} (record {rec_num}): unexpected character '{c}' after closing quote on line {phys_line}",
                                fields.len() + 1
                            )
                        } else {
                            format!(
                                "malformed quoted field at line {phys_line}, column {} (record {rec_num}): unexpected character '{c}' after closing quote",
                                fields.len() + 1
                            )
                        };
                        return Err(CoreError::InvalidDockingConfig {
                            field: "experimental_csv".to_string(),
                            reason,
                        });
                    }
                }
            }
        }

        if state == FieldState::Quoted {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_csv".to_string(),
                reason: format!(
                    "unterminated quoted field starting at line {quote_start_line} (record {rec_num})"
                ),
            });
        }

        fields.push(cur.trim().to_string());
        records.push(DelimitedRecord { start_line, fields });
        pos += consumed;
        if consumed == 0 {
            break;
        }
    }

    Ok(records)
}

fn detect_delimiter(sample_line: &str) -> char {
    let mut commas = 0usize;
    let mut tabs = 0usize;
    let mut semis = 0usize;
    let mut in_quotes = false;
    let mut chars = sample_line.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '"' {
            if in_quotes && chars.peek() == Some(&'"') {
                let _ = chars.next();
            } else {
                in_quotes = !in_quotes;
            }
        } else if !in_quotes {
            match c {
                ',' => commas += 1,
                '\t' => tabs += 1,
                ';' => semis += 1,
                _ => {}
            }
        }
    }
    if tabs >= commas && tabs >= semis && tabs > 0 {
        '\t'
    } else if semis > commas && semis > 0 {
        ';'
    } else {
        ','
    }
}

/// Reliably detects whether pasted or uploaded experimental bioactivity text is an MDL SDfile (KS-21).
pub fn looks_like_sdf_text(raw: &str) -> bool {
    let cleaned = raw.trim_start_matches('\u{feff}').trim();
    if cleaned.is_empty() {
        return false;
    }
    let mut has_sd_tag = false;
    let mut has_delimited_first_line = false;
    for (idx, raw_line) in cleaned.lines().enumerate() {
        let line = raw_line.trim_end_matches('\r');
        let trimmed = line.trim();
        if idx == 0 && (trimmed.contains(',') || trimmed.contains('\t') || trimmed.contains(';')) {
            has_delimited_first_line = true;
        }
        if trimmed == "$$$$"
            || trimmed.starts_with("M  END")
            || trimmed.starts_with("M  V30 ")
            || line.ends_with("V2000")
            || line.ends_with("V3000")
        {
            return true;
        }
        if trimmed.starts_with('>') && trimmed.contains('<') && trimmed.contains('>') {
            has_sd_tag = true;
        }
    }
    has_sd_tag && !has_delimited_first_line
}

/// Parses CSV/TSV experimental bioactivities into canonical `(compound_id, pk)` records.
pub fn parse_experimental_csv(
    csv_text: &str,
    default_unit: ExperimentalActivityUnit,
) -> Result<Vec<(String, f64)>, CoreError> {
    parse_experimental_csv_detailed(csv_text, default_unit).map(|t| t.rows)
}

fn parse_experimental_csv_detailed(
    csv_text: &str,
    default_unit: ExperimentalActivityUnit,
) -> Result<ParsedExperimentalTable, CoreError> {
    parse_experimental_csv_detailed_with_policy(csv_text, default_unit, None, false)
}

fn parse_experimental_csv_detailed_with_policy(
    csv_text: &str,
    default_unit: ExperimentalActivityUnit,
    endpoint_filter: Option<AssayEndpointFamily>,
    allow_mixed_endpoints: bool,
) -> Result<ParsedExperimentalTable, CoreError> {
    if looks_like_sdf_text(csv_text) {
        return parse_experimental_sdf_detailed_with_policy(
            csv_text,
            default_unit,
            endpoint_filter,
            allow_mixed_endpoints,
        );
    }
    let cleaned = csv_text.trim_start_matches('\u{feff}');
    let Some(delim) = detect_delimiter_from_text(cleaned) else {
        return Ok(ParsedExperimentalTable::default());
    };
    // KS-38 & KS-47: RFC-4180 logical record parsing preserving leading/trailing tabs and multi-line quoted cells.
    let records = parse_delimited_records(cleaned, delim)?;
    if records.is_empty() {
        return Ok(ParsedExperimentalTable::default());
    }
    let first_cells = &records[0].fields;
    let expected_cols = first_cells.len();
    if expected_cols < 2 {
        return Err(CoreError::InvalidDockingConfig {
            field: "experimental_csv".to_string(),
            reason: "experimental CSV/TSV must have at least 2 columns (compound_id, activity) or be a valid SDF block with activity tags"
                .to_string(),
        });
    }

    let fallback_unit = ResolvedUnit::from_proto(default_unit);
    let (_, first_val_num_part) = strip_inline_relation(&first_cells[1]);
    let first_val_is_num = first_val_num_part.parse::<f64>().is_ok();

    let (
        start_idx,
        id_cols,
        val_col,
        val_header_name,
        val_parsed,
        bound_units,
        companion_unit_cols,
        companion_unit_header_name,
        std_type_cols,
        has_any_standard_value_col,
        bound_relations,
        companion_raw_col,
        companion_raw_name,
        mut detected_endpoint_families,
    ) = if !first_val_is_num {
        let norm_headers: Vec<String> = first_cells
            .iter()
            .map(|h| {
                h.trim()
                    .trim_start_matches('\u{feff}')
                    .to_ascii_lowercase()
                    .replace([' ', '-', '_'], "")
            })
            .collect();
        let id_candidates = [
            "compoundid",
            "ligandid",
            "ligandname",
            "moleculechemblid",
            "chemblid",
            "molid",
            "caseid",
            "case",
            "ligand",
            "compound",
            "name",
            "title",
            "id",
        ];
        // KS-53: Collect ALL occurrences of the winning canonical compound_id header (never conflating distinct headers like Name & ID).
        let id_cols: Vec<(usize, String)> = id_candidates
            .iter()
            .find_map(|cand| {
                let matches: Vec<(usize, String)> = norm_headers
                    .iter()
                    .enumerate()
                    .filter(|(_, h)| h.as_str() == *cand)
                    .map(|(i, _)| (i, first_cells[i].trim().to_string()))
                    .collect();
                (!matches.is_empty()).then_some(matches)
            })
            .unwrap_or_else(|| vec![(0usize, first_cells[0].trim().to_string())]);
        // KS-51 + KS-58: Collect ALL unit columns (`Standard Units`, `Unit`, `Units`, `Ki Unit`, `IC50 Units`, ...)
        // with their ownership scope so foreign unit columns never leak onto independent endpoints.
        let unit_cols: Vec<(usize, String, UnitScope)> = first_cells
            .iter()
            .enumerate()
            .filter_map(|(i, h)| parse_unit_header(h).map(|scope| (i, h.trim().to_string(), scope)))
            .collect();
        // KS-52: Collect ALL `Standard Type` / `Activity Type` columns so duplicate conflicting type headers cannot be bypassed.
        let std_type_cols: Vec<(usize, String)> = first_cells
            .iter()
            .enumerate()
            .filter(|(_, h)| is_endpoint_type_header(h))
            .map(|(i, h)| (i, h.trim().to_string()))
            .collect();
        let relation_cols: Vec<(usize, String, RelationScope)> = first_cells
            .iter()
            .enumerate()
            .filter_map(|(i, h)| parse_relation_header(h).map(|scope| (i, h.trim().to_string(), scope)))
            .collect();

        let parsed_cols: Vec<ParsedHeader> = first_cells
            .iter()
            .map(|h| parse_column_header(h))
            .collect();

        let is_meta_col = |i: usize| {
            id_cols.iter().any(|(ii, _)| *ii == i)
                || unit_cols.iter().any(|(ui, _, _)| *ui == i)
                || std_type_cols.iter().any(|(ti, _)| *ti == i)
                || relation_cols.iter().any(|(ri, _, _)| *ri == i)
        };

        let has_any_std_val = (0..first_cells.len()).any(|i| {
            !is_meta_col(i) && parsed_cols[i].endpoint_family == Some(AssayEndpointFamily::StandardValue)
        });

        let mut detected_fams_set: BTreeMap<AssayEndpointFamily, usize> = BTreeMap::new();
        for (i, p) in parsed_cols.iter().enumerate() {
            if !is_meta_col(i) && p.category != HeaderCategory::GenericOther {
                if let Some(fam) = p.endpoint_family {
                    *detected_fams_set.entry(fam).or_insert(0) += 1;
                }
            }
        }
        let detected_fams: Vec<String> = detected_fams_set
            .keys()
            .map(|f| f.label().to_string())
            .collect();

        // KS-44: When a `Standard Type` column is present, `Standard Value` (and ChEMBL `pChEMBL Value`)
        // carry per-row endpoint families and are eligible candidates when filtering by a specific family.
        let exact_matches_endpoint = |i: usize| {
            endpoint_filter.is_none_or(|wanted| parsed_cols[i].endpoint_family == Some(wanted))
        };
        let dynamic_type_matches = |i: usize| {
            !std_type_cols.is_empty()
                && matches!(
                    parsed_cols[i].endpoint_family,
                    Some(AssayEndpointFamily::StandardValue | AssayEndpointFamily::Pchembl)
                )
        };
        let has_exact_filter_match = endpoint_filter.is_some()
            && (0..first_cells.len()).any(|i| {
                !is_meta_col(i)
                    && parsed_cols[i].category != HeaderCategory::GenericOther
                    && exact_matches_endpoint(i)
            });
        let matches_endpoint = |i: usize| {
            exact_matches_endpoint(i) || (!has_exact_filter_match && dynamic_type_matches(i))
        };

        // KS-35 / KS-37: Strictly require a positively recognized experimental activity column.
        // Never fall back to arbitrary numeric metadata or unit-bearing condition columns.
        let log_candidates: Vec<usize> = (0..first_cells.len())
            .filter(|&i| {
                !is_meta_col(i)
                    && parsed_cols[i].category == HeaderCategory::LogPk
                    && matches_endpoint(i)
            })
            .collect();
        let explicit_candidates: Vec<usize> = (0..first_cells.len())
            .filter(|&i| {
                !is_meta_col(i)
                    && parsed_cols[i].category == HeaderCategory::ExplicitUnitAssay
                    && matches_endpoint(i)
            })
            .collect();
        let unqualified_candidates: Vec<usize> = (0..first_cells.len())
            .filter(|&i| {
                !is_meta_col(i)
                    && parsed_cols[i].category == HeaderCategory::UnqualifiedAssay
                    && matches_endpoint(i)
            })
            .collect();

        let top_candidates: &[usize] = if !log_candidates.is_empty() {
            &log_candidates
        } else if !explicit_candidates.is_empty() {
            &explicit_candidates
        } else if !unqualified_candidates.is_empty() {
            &unqualified_candidates
        } else {
            if let Some(wanted) = endpoint_filter {
                if !detected_fams.is_empty() {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_csv".to_string(),
                        reason: format!(
                            "no experimental activity column matching requested endpoint '{}' found in headers [{}] (detected endpoint families: [{}])",
                            wanted.label(),
                            first_cells.join(", "),
                            detected_fams.join(", ")
                        ),
                    });
                }
            }
            if let Some(err_msg) = (0..first_cells.len())
                .filter(|&i| !is_meta_col(i))
                .find_map(|i| parsed_cols[i].error.clone())
            {
                return Err(CoreError::InvalidDockingConfig {
                    field: "experimental_csv".to_string(),
                    reason: err_msg,
                });
            }
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_csv".to_string(),
                reason: format!(
                    "no recognized experimental activity column found in headers [{}] (experimental conditions with units such as concentrations or doses are not automatically treated as binding activity); supported activity headers include {SUPPORTED_ACTIVITY_HEADERS_HINT}",
                    first_cells.join(", ")
                ),
            });
        };

        if top_candidates.len() > 1 {
            let names: Vec<&str> = top_candidates
                .iter()
                .map(|&i| first_cells[i].as_str())
                .collect();
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_csv".to_string(),
                reason: format!(
                    "multiple competing experimental activity columns found ([{}]); select a single endpoint family or keep a single activity column so measurements are not ambiguously mixed",
                    names.join(", ")
                ),
            });
        }
        let val_idx = top_candidates[0];

        let val_parsed = parsed_cols[val_idx].clone();
        if let Some(ref hdr_err) = val_parsed.error {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_csv".to_string(),
                reason: hdr_err.clone(),
            });
        }

        // In multi-column exports like ChEMBL (`pChEMBL Value`, `Standard Value`, `Standard Units`),
        // detect a genuine companion raw concentration column that owns `Standard Units` / `Standard Relation`.
        // KS-58: An independent `pKi` column must NOT treat a `Standard Type`-typed `Standard Value` (e.g. IC50)
        // as its companion.
        let comp_raw_idx = if val_parsed.is_logarithmic {
            (0..first_cells.len()).find(|&i| {
                if is_meta_col(i) || i == val_idx || parsed_cols[i].category != HeaderCategory::UnqualifiedAssay {
                    return false;
                }
                let is_std_val_col = parsed_cols[i].endpoint_family == Some(AssayEndpointFamily::StandardValue);
                let is_same_family = val_parsed.endpoint_family.is_some()
                    && parsed_cols[i].endpoint_family == val_parsed.endpoint_family;
                match val_parsed.endpoint_family {
                    Some(AssayEndpointFamily::Pchembl | AssayEndpointFamily::GenericPk) => {
                        is_std_val_col || !unit_cols.is_empty()
                    }
                    Some(_) => is_same_family || (is_std_val_col && std_type_cols.is_empty()),
                    None => false,
                }
            })
        } else {
            None
        };

        let other_independent_activities = (0..first_cells.len())
            .filter(|&i| {
                !is_meta_col(i)
                    && i != val_idx
                    && Some(i) != comp_raw_idx
                    && parsed_cols[i].category != HeaderCategory::GenericOther
            })
            .count();
        let has_other_standard_value = (0..first_cells.len()).any(|i| {
            !is_meta_col(i)
                && i != val_idx
                && parsed_cols[i].endpoint_family == Some(AssayEndpointFamily::StandardValue)
        });
        let other_unqualified_activities = (0..first_cells.len())
            .filter(|&i| {
                !is_meta_col(i)
                    && i != val_idx
                    && Some(i) != comp_raw_idx
                    && parsed_cols[i].category == HeaderCategory::UnqualifiedAssay
            })
            .count();

        let hdr_name = first_cells.get(val_idx).cloned().unwrap_or_default();
        let comp_hdr_name = comp_raw_idx
            .and_then(|c| first_cells.get(c).cloned())
            .unwrap_or_default();
        let bound_units = collect_bound_unit_fields(
            &hdr_name,
            &val_parsed,
            has_other_standard_value,
            other_unqualified_activities,
            other_independent_activities,
            &unit_cols,
        );
        let companion_unit_cols: Vec<BoundUnitField> = if let Some(ci) = comp_raw_idx {
            collect_bound_unit_fields(
                &comp_hdr_name,
                &parsed_cols[ci],
                false,
                0,
                0,
                &unit_cols,
            )
        } else {
            Vec::new()
        };
        let companion_unit_hdr_name = companion_unit_cols
            .iter()
            .map(|u| u.name.as_str())
            .collect::<Vec<_>>()
            .join(", ");
        let bound_rels = collect_bound_relation_fields(
            &hdr_name,
            &val_parsed,
            comp_raw_idx.map(|ci| (first_cells[ci].as_str(), &parsed_cols[ci])),
            other_independent_activities,
            &relation_cols,
        );
        (
            1usize,
            id_cols,
            val_idx,
            hdr_name,
            val_parsed,
            bound_units,
            companion_unit_cols,
            companion_unit_hdr_name,
            std_type_cols,
            has_any_std_val,
            bound_rels,
            comp_raw_idx,
            comp_hdr_name,
            detected_fams,
        )
    } else {
        if let Some(wanted) = endpoint_filter {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_csv".to_string(),
                reason: format!(
                    "headerless table has no endpoint column label to match requested endpoint '{}' — add a header row",
                    wanted.label()
                ),
            });
        }
        if first_cells.len() > 3 {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_csv".to_string(),
                reason: format!(
                    "ambiguous headerless table with {} columns — add a header row naming compound_id and a recognized activity column ({SUPPORTED_ACTIVITY_HEADERS_HINT})",
                    first_cells.len()
                ),
            });
        }
        let (headerless_unit_cols, headerless_rels) = if first_cells.len() == 3 {
            if parse_explicit_unit_token(&first_cells[2]).is_ok() {
                (
                    vec![BoundUnitField {
                        idx: 2usize,
                        name: "column 3".to_string(),
                        is_ambiguous_generic: false,
                    }],
                    Vec::new(),
                )
            } else if matches!(
                parse_relation_token(&first_cells[2]),
                Some(RelationKind::Exact | RelationKind::Censored(_))
            ) {
                (
                    Vec::new(),
                    vec![BoundRelationField {
                        idx: 2usize,
                        name: "column 3".to_string(),
                        is_ambiguous_generic: false,
                        is_cross_scale_pair: false,
                    }],
                )
            } else {
                return Err(CoreError::InvalidDockingConfig {
                    field: "experimental_csv".to_string(),
                    reason: format!(
                        "ambiguous headerless 3-column data (column 3 '{}' is neither a recognized unit nor relation) — add a header row naming compound_id and a recognized activity column ({SUPPORTED_ACTIVITY_HEADERS_HINT})",
                        first_cells[2]
                    ),
                });
            }
        } else {
            (Vec::new(), Vec::new())
        };
        (
            0usize,
            vec![(0usize, "column 1".to_string())],
            1usize,
            String::new(),
            ParsedHeader {
                category: HeaderCategory::UnqualifiedAssay,
                endpoint_family: Some(AssayEndpointFamily::StandardValue),
                unit: None,
                is_logarithmic: false,
                error: None,
            },
            headerless_unit_cols,
            Vec::new(),
            String::new(),
            Vec::new(),
            false,
            headerless_rels,
            None,
            String::new(),
            vec![AssayEndpointFamily::StandardValue.label().to_string()],
        )
    };

    // KS-44 / KS-52 / KS-53 / KS-56 Pass 1 for CSV/TSV: resolve per-row compound IDs and endpoint families + scale (order-invariant).
    let base_col_family = val_parsed
        .endpoint_family
        .unwrap_or(AssayEndpointFamily::StandardValue);
    let has_companion_std_val = has_any_standard_value_col
        && base_col_family != AssayEndpointFamily::StandardValue
        && base_col_family != AssayEndpointFamily::Pchembl;
    let mut row_ids: Vec<Result<Option<String>, String>> =
        Vec::with_capacity(records.len().saturating_sub(start_idx));
    let mut row_endpoints: Vec<Result<ResolvedRowEndpoint, String>> =
        Vec::with_capacity(records.len().saturating_sub(start_idx));
    let mut all_row_families: BTreeMap<AssayEndpointFamily, usize> = BTreeMap::new();
    let mut chosen_row_families: BTreeMap<AssayEndpointFamily, usize> = BTreeMap::new();
    let mut rows_matching_filter = 0usize;
    let mut rows_with_valid_shape = 0usize;

    for rec in records.iter().skip(start_idx) {
        if rec.fields.len() != expected_cols {
            row_ids.push(Ok(None));
            row_endpoints.push(Ok(ResolvedRowEndpoint {
                family: base_col_family,
                row_type_scale: None,
            }));
            continue;
        }
        let id_cells: Vec<(String, usize, &str)> = id_cols
            .iter()
            .map(|(ii, hdr)| {
                (
                    hdr.clone(),
                    *ii + 1,
                    rec.fields.get(*ii).map(|s| s.as_str()).unwrap_or(""),
                )
            })
            .collect();
        let resolved_id = resolve_row_compound_id(&id_cells, "col");
        let has_valid_id = matches!(&resolved_id, Ok(Some(_)));
        row_ids.push(resolved_id);

        let raw_val_cell = rec.fields.get(val_col).map(|s| s.trim()).unwrap_or("");
        if !has_valid_id || is_missing_placeholder(raw_val_cell) {
            row_endpoints.push(Ok(ResolvedRowEndpoint {
                family: base_col_family,
                row_type_scale: None,
            }));
            continue;
        }
        rows_with_valid_shape += 1;
        let type_cells: Vec<(String, usize, &str)> = std_type_cols
            .iter()
            .map(|(ti, hdr)| {
                (
                    hdr.clone(),
                    *ti + 1,
                    rec.fields.get(*ti).map(|s| s.as_str()).unwrap_or(""),
                )
            })
            .collect();
        let resolved = resolve_row_endpoint_family(
            base_col_family,
            !std_type_cols.is_empty(),
            has_companion_std_val,
            &type_cells,
            "col",
        );
        if let Ok(ref rep) = resolved {
            *all_row_families.entry(rep.family).or_insert(0) += 1;
            if endpoint_filter.is_none_or(|wanted| rep.family == wanted) {
                rows_matching_filter += 1;
                *chosen_row_families.entry(rep.family).or_insert(0) += 1;
            }
        }
        row_endpoints.push(resolved);
    }

    if !std_type_cols.is_empty() && !all_row_families.is_empty() {
        detected_endpoint_families = all_row_families
            .keys()
            .map(|f| f.label().to_string())
            .collect();
    }

    if let Some(wanted) = endpoint_filter {
        if rows_with_valid_shape > 0 && rows_matching_filter == 0 {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_csv".to_string(),
                reason: format!(
                    "no experimental rows matched requested endpoint family '{}' (detected endpoint families: [{}])",
                    wanted.label(),
                    detected_endpoint_families.join(", ")
                ),
            });
        }
    }

    if endpoint_filter.is_none() && !allow_mixed_endpoints && chosen_row_families.len() > 1 {
        let summary_parts: Vec<String> = chosen_row_families
            .iter()
            .map(|(fam, count)| format!("{} ({} record(s))", fam.label(), count))
            .collect();
        return Err(CoreError::InvalidDockingConfig {
            field: "experimental_csv".to_string(),
            reason: format!(
                "mixed experimental assay endpoints detected across rows ([{}]); mixing heterogeneous endpoints (such as Ki and IC50) into one correlation is disabled by default. Select a single endpoint family or explicitly enable cross-endpoint merging.",
                summary_parts.join(", ")
            ),
        });
    }

    let mut table = ParsedExperimentalTable {
        used_value_column: (!val_header_name.is_empty()).then_some(val_header_name.clone()),
        used_endpoint_family: if chosen_row_families.len() == 1 {
            chosen_row_families
                .keys()
                .next()
                .map(|f| f.label().to_string())
        } else if chosen_row_families.len() > 1 {
            let names: Vec<&str> = chosen_row_families.keys().map(|f| f.label()).collect();
            Some(format!("Mixed (explicit opt-in): {}", names.join(", ")))
        } else {
            val_parsed.endpoint_family.map(|f| f.label().to_string())
        },
        detected_endpoint_families,
        ..Default::default()
    };
    if chosen_row_families.len() > 1 {
        let names: Vec<&str> = chosen_row_families.keys().map(|f| f.label()).collect();
        table.warnings.push(format!(
            "Explicitly merging heterogeneous assay endpoints ([{}]) by user choice; interpret pooled correlations with caution.",
            names.join(", ")
        ));
    }

    let mut observed_units: Vec<ResolvedUnit> = Vec::new();
    let mut used_fallback_default = false;
    let mut ignored_companion_unit_col = false;
    let mut companion_conflict_warnings = 0usize;

    for (rec_offset, rec) in records.iter().skip(start_idx).enumerate() {
        let row_num = rec.start_line;
        let cells = &rec.fields;
        let first_id_idx = id_cols.first().map(|(i, _)| *i).unwrap_or(0);
        let raw_cid_hint = cells.get(first_id_idx).map(|s| s.trim()).unwrap_or("");
        let row_label = if raw_cid_hint.is_empty() {
            format!("row {row_num}")
        } else {
            format!("row {row_num} ({raw_cid_hint})")
        };
        if cells.len() > expected_cols {
            let extras: Vec<String> = cells[expected_cols..]
                .iter()
                .map(|s| {
                    if s.is_empty() {
                        "<empty>".to_string()
                    } else {
                        format!("{s:?}")
                    }
                })
                .collect();
            table.record_skip(
                false,
                format!(
                    "{row_label}: malformed row has {} column(s), expected {expected_cols} (extra field(s): [{}])",
                    cells.len(),
                    extras.join(", ")
                ),
            );
            continue;
        }
        if cells.len() < expected_cols {
            table.record_skip(
                false,
                format!(
                    "{row_label}: truncated row has {} column(s), expected {expected_cols}",
                    cells.len()
                ),
            );
            continue;
        }
        // KS-53: Reject rows where duplicate canonical compound_id columns disagree!
        let cid: &str = match row_ids.get(rec_offset) {
            Some(Ok(Some(id))) => id.as_str(),
            Some(Ok(None)) | None => {
                table.record_skip(false, format!("row {row_num}: missing compound_id"));
                continue;
            }
            Some(Err(reason)) => {
                table.record_skip(false, format!("row {row_num}: {reason}"));
                continue;
            }
        };
        let raw_cell = cells.get(val_col).map(|s| s.trim()).unwrap_or("");
        if is_missing_placeholder(raw_cell) {
            table.record_skip(
                false,
                format!("row {row_num} ({cid}): missing/NA value"),
            );
            continue;
        }

        // KS-44 / KS-52 / KS-56: Apply per-row Standard Type endpoint resolution, conflict check, and scale tracking.
        let row_type_scale: Option<(EndpointScale, String)> = match row_endpoints.get(rec_offset) {
            Some(Err(reason)) => {
                table.record_skip(false, format!("row {row_num} ({cid}): {reason}"));
                continue;
            }
            Some(Ok(rep)) => {
                if let Some(wanted) = endpoint_filter {
                    if rep.family != wanted {
                        table.record_skip(
                            false,
                            format!(
                                "row {row_num} ({cid}): excluded — has [{}] instead of selected endpoint {}",
                                rep.family.label(),
                                wanted.label()
                            ),
                        );
                        continue;
                    }
                }
                rep.row_type_scale.clone()
            }
            None => None,
        };

        // KS-34 / KS-46 / KS-50: Evaluate inline AND ALL bound relation markers BEFORE unit conversion.
        let (inline_rel, numeric_part) = strip_inline_relation(raw_cell);
        if let Err((is_censored, reason)) = evaluate_row_relations(
            inline_rel.as_ref(),
            &bound_relations,
            |ri| cells.get(ri).cloned(),
            raw_cell,
        ) {
            table.record_skip(is_censored, format!("row {row_num} ({cid}): {reason}"));
            continue;
        }
        let Ok(raw_val) = numeric_part.parse::<f64>() else {
            table.record_skip(
                false,
                format!("row {row_num} ({cid}): non-numeric value {raw_cell:?}"),
            );
            continue;
        };
        if !raw_val.is_finite() {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_csv".to_string(),
                reason: format!("row {row_num} ({cid}): activity value must be finite, got {raw_cell:?}"),
            });
        }

        // KS-51 + KS-58: Resolve ONLY unit columns genuinely owned by this activity column (order-invariant).
        let val_display_name = if val_header_name.is_empty() {
            "column 2"
        } else {
            val_header_name.as_str()
        };
        let resolved_unit_res = resolve_bound_row_units(
            &bound_units,
            |ui| cells.get(ui).cloned().unwrap_or_default(),
            "col",
            val_display_name,
        );

        let effective_unit = if val_parsed.is_logarithmic {
            if let Some(comp_idx) = companion_raw_col {
                // KS-30: Companion `Standard Units` belongs to `Standard Value`, NEVER applied to `pChEMBL Value`.
                let comp_unit_res = resolve_bound_row_units(
                    &companion_unit_cols,
                    |ui| cells.get(ui).cloned().unwrap_or_default(),
                    "col",
                    &companion_raw_name,
                );
                if let Ok(Some((ref u_str, comp_u))) = comp_unit_res {
                    ignored_companion_unit_col = true;
                    if let Some(comp_raw_s) = cells.get(comp_idx).map(|s| s.trim()).filter(|s| !s.is_empty()) {
                        if let Ok(comp_val) = comp_raw_s.parse::<f64>() {
                            if let Ok(comp_pk) = comp_u.convert_to_pk(comp_val) {
                                if (raw_val - comp_pk).abs() > 0.05 && companion_conflict_warnings < 5 {
                                    companion_conflict_warnings += 1;
                                    table.warnings.push(format!(
                                        "Row {row_num} ({cid}): '{val_header_name}' ({raw_val:.2} pK) differs from '{companion_raw_name}' ({comp_raw_s} {u_str} → {comp_pk:.2} pK); used '{val_header_name}'."
                                    ));
                                }
                            }
                        }
                    }
                }
                ResolvedUnit::Pk
            } else {
                match resolved_unit_res {
                    Err((false, unit_err)) => {
                        table.record_skip(false, format!("row {row_num} ({cid}): {unit_err}"));
                        continue;
                    }
                    Err((true, unit_err)) => {
                        return Err(CoreError::InvalidDockingConfig {
                            field: "experimental_csv".to_string(),
                            reason: format!("row {row_num} ({cid}): {unit_err}"),
                        });
                    }
                    Ok(Some((u_str, row_u))) => {
                        // KS-31: Logarithmic column paired directly with a bound unit column.
                        if row_u != ResolvedUnit::Pk {
                            return Err(CoreError::InvalidDockingConfig {
                                field: "experimental_csv".to_string(),
                                reason: format!(
                                    "conflicting units on row {row_num} ({cid}): logarithmic column '{val_header_name}' cannot be paired with unit '{u_str}'"
                                ),
                            });
                        }
                        ResolvedUnit::Pk
                    }
                    Ok(None) => ResolvedUnit::Pk,
                }
            }
        } else if let Some(hdr_u) = val_parsed.unit {
            match resolved_unit_res {
                Err((false, unit_err)) => {
                    table.record_skip(false, format!("row {row_num} ({cid}): {unit_err}"));
                    continue;
                }
                Err((true, unit_err)) => {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_csv".to_string(),
                        reason: format!("row {row_num} ({cid}): {unit_err}"),
                    });
                }
                Ok(Some((u_str, row_u))) => {
                    if row_u != hdr_u {
                        return Err(CoreError::InvalidDockingConfig {
                            field: "experimental_csv".to_string(),
                            reason: format!(
                                "conflicting units on row {row_num} ({cid}): column header '{val_header_name}' specifies {}, but unit column specifies '{u_str}'",
                                hdr_u.label()
                            ),
                        });
                    }
                }
                Ok(None) => {}
            }
            hdr_u
        } else {
            // Unqualified activity column (`Standard Value`, `Ki`, `IC50`, ...):
            // KS-51 + KS-58 bound unit resolution + KS-56 / KS-59 unified scale–unit compatibility matrix!
            let row_unit_opt = match resolved_unit_res {
                Ok(opt) => opt,
                Err((false, unit_err)) => {
                    table.record_skip(false, format!("row {row_num} ({cid}): {unit_err}"));
                    continue;
                }
                Err((true, unit_err)) => {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_csv".to_string(),
                        reason: format!("row {row_num} ({cid}): {unit_err}"),
                    });
                }
            };
            let expected_scale = if let Some((sc, ref st_raw)) = row_type_scale {
                Some((sc, format!("Standard Type '{st_raw}'")))
            } else if base_col_family.is_linear_concentration_family() {
                Some((
                    EndpointScale::Linear,
                    format!("activity column '{val_display_name}' ({})", base_col_family.label()),
                ))
            } else {
                None
            };
            match validate_scale_and_unit(expected_scale, row_unit_opt, fallback_unit) {
                Ok((eff_u, used_fb)) => {
                    if used_fb {
                        used_fallback_default = true;
                    }
                    eff_u
                }
                Err(reason) => {
                    table.record_skip(false, format!("row {row_num} ({cid}): {reason}"));
                    continue;
                }
            }
        };

        let pk = effective_unit.convert_to_pk(raw_val).map_err(|e| {
            CoreError::InvalidDockingConfig {
                field: "experimental_csv".to_string(),
                reason: format!("row {row_num} ({cid}): {e}"),
            }
        })?;
        // KS-55: Reject non-physical / overflow-inducing pK magnitudes before statistical aggregation.
        if !pk.is_finite() || pk.abs() > MAX_ABS_VALID_PK {
            table.record_skip(
                false,
                format!(
                    "row {row_num} ({cid}): experimental pK value {raw_cell:?} ({pk:e}) is outside valid physical/numerical range [-{MAX_ABS_VALID_PK}, {MAX_ABS_VALID_PK}]"
                ),
            );
            continue;
        }
        if !observed_units.contains(&effective_unit) {
            observed_units.push(effective_unit);
        }
        table.rows.push((cid.to_string(), pk));
    }

    if table.rows.is_empty() && table.skipped_rows_count > 0 {
        return Err(CoreError::InvalidDockingConfig {
            field: "experimental_csv".to_string(),
            reason: format!(
                "no valid numeric experimental values parsed ({} row(s) skipped: {})",
                table.skipped_rows_count,
                table.skipped_row_samples.join("; ")
            ),
        });
    }

    if !observed_units.is_empty() {
        let unit_list = observed_units
            .iter()
            .map(|u| u.label())
            .collect::<Vec<_>>()
            .join(", ");
        let summary = if val_parsed.is_logarithmic && ignored_companion_unit_col {
            format!(
                "pK (logarithmic from '{}'; companion '{}' applies to '{}')",
                val_header_name, companion_unit_header_name, companion_raw_name
            )
        } else if val_parsed.unit.is_some() {
            if observed_units == [ResolvedUnit::Pk] {
                format!("pK (from header '{}')", val_header_name)
            } else {
                format!("{unit_list} → pK (from header '{}')", val_header_name)
            }
        } else if !used_fallback_default && !bound_units.is_empty() {
            format!("{unit_list} → pK (from unit column)")
        } else {
            format!("{unit_list} (default UI unit)")
        };
        table.used_unit_summary = Some(summary);
    }

    if table.skipped_rows_count > 0 {
        let censor_note = if table.censored_rows_count > 0 {
            format!(" ({} censored)", table.censored_rows_count)
        } else {
            String::new()
        };
        table.warnings.push(format!(
            "Skipped {} experimental row(s){censor_note}: {}",
            table.skipped_rows_count,
            table.skipped_row_samples.join("; ")
        ));
    }

    Ok(table)
}

/// Parses experimental assay tags embedded in an SDF library (`> <experimental_pK>`, `> <Ki (nM)>`, etc.).
pub fn parse_experimental_sdf(
    sdf_text: &str,
    default_unit: ExperimentalActivityUnit,
) -> Result<Vec<(String, f64)>, CoreError> {
    parse_experimental_sdf_detailed(sdf_text, default_unit).map(|t| t.rows)
}

fn parse_experimental_sdf_detailed(
    sdf_text: &str,
    default_unit: ExperimentalActivityUnit,
) -> Result<ParsedExperimentalTable, CoreError> {
    parse_experimental_sdf_detailed_with_policy(sdf_text, default_unit, None, false)
}

enum SdfRecordSelection {
    Selected {
        prop_idx: usize,
        parsed_hdr: ParsedHeader,
        row_type_scale: Option<(EndpointScale, String)>,
    },
    ExcludedEndpoint {
        other_families: String,
    },
    InvalidEndpoint {
        reason: String,
    },
    InvalidCompoundId {
        reason: String,
    },
    MissingActivity,
}

struct ParsedSdfRecord {
    rec_num: usize,
    compound_id: String,
    props: Vec<(String, String)>,
    unit_tags: Vec<(usize, String, UnitScope)>,
    relation_tags: Vec<(usize, String, RelationScope)>,
    parsed_props: Vec<(usize, ParsedHeader)>,
    has_std_type_tags: bool,
    selection: SdfRecordSelection,
}

fn parse_experimental_sdf_detailed_with_policy(
    sdf_text: &str,
    default_unit: ExperimentalActivityUnit,
    endpoint_filter: Option<AssayEndpointFamily>,
    allow_mixed_endpoints: bool,
) -> Result<ParsedExperimentalTable, CoreError> {
    let cleaned = sdf_text.trim_start_matches('\u{feff}');
    let fallback_unit = ResolvedUnit::from_proto(default_unit);
    let id_tags = [
        "compoundid",
        "ligandid",
        "moleculechemblid",
        "chemblid",
        "id",
        "name",
        "title",
    ];
    let norm = |s: &str| s.trim().to_ascii_lowercase().replace([' ', '-', '_'], "");

    let mut observed_non_meta_tags: Vec<String> = Vec::new();
    let mut all_detected_families: BTreeMap<AssayEndpointFamily, usize> = BTreeMap::new();
    let mut chosen_families: BTreeMap<AssayEndpointFamily, usize> = BTreeMap::new();
    let mut records_seen = 0usize;
    let mut records_with_any_activity = 0usize;
    let mut records_matching_filter = 0usize;
    let mut parsed_records: Vec<ParsedSdfRecord> = Vec::new();

    // Pass 1: Parse every non-empty SDF record (never counting trailing empty chunks after `$$$$`),
    // identify all detected endpoint families file-wide, and resolve per-record selections.
    for (chunk_idx, block) in cleaned.split("$$$$").enumerate() {
        if block.trim().is_empty() {
            continue;
        }
        records_seen += 1;
        let rec_num = records_seen;
        // Strip only the newline separator after `$$$$` so an intentional blank title line is not
        // confused with the CTAB program header line.
        let rec_slice = if chunk_idx == 0 {
            block
        } else {
            block
                .strip_prefix("\r\n")
                .or_else(|| block.strip_prefix('\n'))
                .or_else(|| block.strip_prefix('\r'))
                .unwrap_or(block)
        };
        let first_line = rec_slice
            .lines()
            .next()
            .map(|l| l.trim_end_matches('\r').trim())
            .unwrap_or("")
            .to_string();

        let mut props: Vec<(String, String)> = Vec::new();
        let lines: Vec<&str> = rec_slice.lines().map(|l| l.trim_end_matches('\r')).collect();
        let mut i = 0;
        let is_sdf_tag_header = |line: &str| -> bool {
            let t = line.trim();
            t.starts_with('>')
                && t.find('<')
                    .is_some_and(|s| t[s + 1..].find('>').is_some())
        };
        while i < lines.len() {
            let l = lines[i].trim();
            if let Some(s) = l.find('<') {
                if l.starts_with('>') {
                    if let Some(e) = l[s + 1..].find('>') {
                        let tag_name = l[s + 1..s + 1 + e].trim().to_string();
                        let mut val_lines = Vec::new();
                        i += 1;
                        while i < lines.len()
                            && !lines[i].trim().is_empty()
                            && !is_sdf_tag_header(lines[i])
                        {
                            val_lines.push(lines[i].trim());
                            i += 1;
                        }
                        if !val_lines.is_empty() {
                            props.push((tag_name, val_lines.join(" ")));
                        }
                        continue;
                    }
                }
            }
            i += 1;
        }

        // Fresh per-record state strictly scoped to this SDF record (`$$$$` boundary).
        // KS-53: Precedence: winning canonical ID tag (all duplicate occurrences checked for conflicts)
        // -> SDF title line (`first_line`) -> fallback `ligand_{rec_num}`. Distinct tags (e.g. `<ID>` vs `<Name>`) are NOT conflated.
        let id_tag_cells: Vec<(String, usize, &str)> = id_tags
            .iter()
            .find_map(|t| {
                let matches: Vec<(String, usize, &str)> = props
                    .iter()
                    .enumerate()
                    .filter(|(_, (k, _))| norm(k) == *t)
                    .map(|(idx, (k, v))| (k.clone(), idx + 1, v.as_str()))
                    .collect();
                (!matches.is_empty()).then_some(matches)
            })
            .unwrap_or_default();
        let fallback_id = || {
            if !first_line.is_empty() {
                first_line.clone()
            } else {
                format!("ligand_{rec_num}")
            }
        };
        let (compound_id, compound_id_err) = match resolve_row_compound_id(&id_tag_cells, "tag") {
            Ok(Some(id)) => (id, None),
            Ok(None) => (fallback_id(), None),
            Err(reason) => (fallback_id(), Some(reason)),
        };

        // KS-51 + KS-58: Collect ALL unit tags (`<Standard Units>`, `<Unit>`, `<Units>`, `<Ki Unit>`, `<IC50 Units>`, ...)
        // with their ownership scope per SDF record.
        let unit_tags: Vec<(usize, String, UnitScope)> = props
            .iter()
            .enumerate()
            .filter_map(|(idx, (k, _))| {
                parse_unit_header(k).map(|scope| (idx, k.trim().to_string(), scope))
            })
            .collect();

        // KS-52: Collect ALL `<Standard Type>` / `<Activity Type>` tags per SDF record.
        let std_type_tags: Vec<(String, usize, &str)> = props
            .iter()
            .enumerate()
            .filter(|(_, (k, _))| is_endpoint_type_header(k))
            .map(|(idx, (k, v))| (k.trim().to_string(), idx + 1, v.as_str()))
            .collect();
        let has_std_type_tags = !std_type_tags.is_empty();

        let relation_tags: Vec<(usize, String, RelationScope)> = props
            .iter()
            .enumerate()
            .filter_map(|(idx, (k, _))| {
                parse_relation_header(k).map(|scope| (idx, k.trim().to_string(), scope))
            })
            .collect();

        let is_meta_tag = |idx: usize, k: &str| {
            let nk = norm(k);
            id_tags.contains(&nk.as_str())
                || unit_tags.iter().any(|(ui, _, _)| *ui == idx)
                || is_endpoint_type_header(k)
                || relation_tags.iter().any(|(ri, _, _)| *ri == idx)
        };

        let raw_parsed_props: Vec<(usize, ParsedHeader)> = props
            .iter()
            .enumerate()
            .filter(|(idx, (k, _))| !is_meta_tag(*idx, k))
            .map(|(idx, (k, _))| {
                if !observed_non_meta_tags.contains(k) && observed_non_meta_tags.len() < 8 {
                    observed_non_meta_tags.push(k.clone());
                }
                (idx, parse_column_header(k))
            })
            .collect();

        if let Some(reason) = compound_id_err {
            if raw_parsed_props.iter().any(|(_, p)| p.category != HeaderCategory::GenericOther) {
                records_with_any_activity += 1;
            }
            parsed_records.push(ParsedSdfRecord {
                rec_num,
                compound_id,
                props,
                unit_tags,
                relation_tags,
                parsed_props: raw_parsed_props,
                has_std_type_tags,
                selection: SdfRecordSelection::InvalidCompoundId { reason },
            });
            continue;
        }

        let has_any_std_val_tag = raw_parsed_props
            .iter()
            .any(|(_, p)| p.endpoint_family == Some(AssayEndpointFamily::StandardValue));

        // KS-44 / KS-52 / KS-56: Resolve per-record effective endpoint family + scale using ALL `<Standard Type>` tags.
        let mut parsed_props: Vec<(usize, ParsedHeader)> = Vec::with_capacity(raw_parsed_props.len());
        let mut prop_scales: BTreeMap<usize, (EndpointScale, String)> = BTreeMap::new();
        let mut invalid_type_err: Option<String> = None;
        for (idx, mut p) in raw_parsed_props {
            if p.category != HeaderCategory::GenericOther {
                if let Some(base_fam) = p.endpoint_family {
                    let has_comp_std = has_any_std_val_tag
                        && base_fam != AssayEndpointFamily::StandardValue
                        && base_fam != AssayEndpointFamily::Pchembl;
                    match resolve_row_endpoint_family(
                        base_fam,
                        !std_type_tags.is_empty(),
                        has_comp_std,
                        &std_type_tags,
                        "tag",
                    ) {
                        Ok(rep) => {
                            p.endpoint_family = Some(rep.family);
                            if let Some(sc) = rep.row_type_scale {
                                prop_scales.insert(idx, sc);
                            }
                        }
                        Err(reason) => {
                            if invalid_type_err.is_none() {
                                invalid_type_err = Some(reason);
                            }
                            p.endpoint_family = None;
                        }
                    }
                }
            }
            parsed_props.push((idx, p));
        }

        let mut rec_fams: BTreeMap<AssayEndpointFamily, usize> = BTreeMap::new();
        for (_, p) in &parsed_props {
            if p.category != HeaderCategory::GenericOther {
                if let Some(fam) = p.endpoint_family {
                    *rec_fams.entry(fam).or_insert(0) += 1;
                }
            }
        }
        if !rec_fams.is_empty() || invalid_type_err.is_some() {
            records_with_any_activity += 1;
            for &fam in rec_fams.keys() {
                *all_detected_families.entry(fam).or_insert(0) += 1;
            }
        }

        let matches_endpoint = |p: &ParsedHeader| {
            p.endpoint_family.is_some()
                && endpoint_filter.is_none_or(|wanted| p.endpoint_family == Some(wanted))
        };

        let log_tags: Vec<&(usize, ParsedHeader)> = parsed_props
            .iter()
            .filter(|(_, p)| p.category == HeaderCategory::LogPk && matches_endpoint(p))
            .collect();
        let explicit_tags: Vec<&(usize, ParsedHeader)> = parsed_props
            .iter()
            .filter(|(_, p)| p.category == HeaderCategory::ExplicitUnitAssay && matches_endpoint(p))
            .collect();
        let unqualified_tags: Vec<&(usize, ParsedHeader)> = parsed_props
            .iter()
            .filter(|(_, p)| p.category == HeaderCategory::UnqualifiedAssay && matches_endpoint(p))
            .collect();

        let top_tags: &[&(usize, ParsedHeader)] = if !log_tags.is_empty() {
            &log_tags
        } else if !explicit_tags.is_empty() {
            &explicit_tags
        } else if !unqualified_tags.is_empty() {
            &unqualified_tags
        } else {
            if let Some((err_idx, err_hdr)) = parsed_props.iter().find(|(_, p)| p.error.is_some()) {
                return Err(CoreError::InvalidDockingConfig {
                    field: "experimental_sdf".to_string(),
                    reason: format!(
                        "record #{rec_num} ({compound_id}) <{}>: {}",
                        props[*err_idx].0,
                        err_hdr.error.as_deref().unwrap_or("invalid unit")
                    ),
                });
            }
            let selection = if let Some(reason) = invalid_type_err {
                SdfRecordSelection::InvalidEndpoint { reason }
            } else if endpoint_filter.is_some() && !rec_fams.is_empty() {
                let other = rec_fams
                    .keys()
                    .map(|f| f.label())
                    .collect::<Vec<_>>()
                    .join(", ");
                SdfRecordSelection::ExcludedEndpoint {
                    other_families: other,
                }
            } else {
                SdfRecordSelection::MissingActivity
            };
            parsed_records.push(ParsedSdfRecord {
                rec_num,
                compound_id,
                props,
                unit_tags,
                relation_tags,
                parsed_props,
                has_std_type_tags,
                selection,
            });
            continue;
        };

        if top_tags.len() > 1 {
            let tag_names: Vec<&str> = top_tags
                .iter()
                .map(|(idx, _)| props[*idx].0.as_str())
                .collect();
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_sdf".to_string(),
                reason: format!(
                    "record #{rec_num} ({compound_id}): multiple competing experimental activity tags found ([{}]); select a single endpoint family or keep a single activity tag per record",
                    tag_names.join(", ")
                ),
            });
        }
        let (prop_idx, parsed_hdr) = top_tags[0];
        let chosen_prop_idx = *prop_idx;
        let chosen_hdr = parsed_hdr.clone();
        let chosen_scale = prop_scales.get(&chosen_prop_idx).cloned();
        if let Some(ref hdr_err) = chosen_hdr.error {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_sdf".to_string(),
                reason: format!(
                    "record #{rec_num} ({compound_id}) <{}>: {hdr_err}",
                    props[chosen_prop_idx].0
                ),
            });
        }
        records_matching_filter += 1;
        if let Some(fam) = chosen_hdr.endpoint_family {
            *chosen_families.entry(fam).or_insert(0) += 1;
        }
        parsed_records.push(ParsedSdfRecord {
            rec_num,
            compound_id,
            props,
            unit_tags,
            relation_tags,
            parsed_props,
            has_std_type_tags,
            selection: SdfRecordSelection::Selected {
                prop_idx: chosen_prop_idx,
                parsed_hdr: chosen_hdr,
                row_type_scale: chosen_scale,
            },
        });
    }

    // KS-35 / KS-37: If no record anywhere carried a recognized activity tag (e.g. meta.sdf, stocks.sdf), fail cleanly.
    if records_seen > 0 && records_with_any_activity == 0 {
        let found_str = if observed_non_meta_tags.is_empty() {
            "none".to_string()
        } else {
            observed_non_meta_tags.join(", ")
        };
        return Err(CoreError::InvalidDockingConfig {
            field: "experimental_sdf".to_string(),
            reason: format!(
                "no recognized experimental activity tags found across {records_seen} SDF record(s) (found tags: [{found_str}]; experimental conditions with units are not automatically treated as binding activity); supported activity tags include {SUPPORTED_ACTIVITY_HEADERS_HINT}"
            ),
        });
    }

    let detected_endpoint_families: Vec<String> = all_detected_families
        .keys()
        .map(|f| f.label().to_string())
        .collect();

    if let Some(wanted) = endpoint_filter {
        if records_seen > 0 && records_matching_filter == 0 {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_sdf".to_string(),
                reason: format!(
                    "no SDF records contained requested endpoint family '{}' across {records_seen} record(s) (detected endpoint families: [{}])",
                    wanted.label(),
                    detected_endpoint_families.join(", ")
                ),
            });
        }
    }

    // KS-40: Never silently mix heterogeneous experimental endpoint families across SDF records
    // (e.g. pKi + IC50_nM). Record-order invariant via canonically sorted BTreeMap.
    if endpoint_filter.is_none() && !allow_mixed_endpoints && chosen_families.len() > 1 {
        let summary_parts: Vec<String> = chosen_families
            .iter()
            .map(|(fam, count)| format!("{} ({} record(s))", fam.label(), count))
            .collect();
        return Err(CoreError::InvalidDockingConfig {
            field: "experimental_sdf".to_string(),
            reason: format!(
                "mixed experimental assay endpoints detected across SDF records ([{}]); mixing heterogeneous endpoints (such as pKi and IC50) into one correlation is disabled by default. Select a single endpoint family or explicitly enable cross-endpoint merging.",
                summary_parts.join(", ")
            ),
        });
    }

    let mut table = ParsedExperimentalTable {
        detected_endpoint_families,
        ..Default::default()
    };
    let mut observed_units: Vec<ResolvedUnit> = Vec::new();
    let mut observed_tags: Vec<String> = Vec::new();
    let mut used_fallback_default = false;

    // Pass 2: Convert selected records and account for every excluded / missing-activity record once (KS-42).
    for rec in parsed_records {
        let ParsedSdfRecord {
            rec_num,
            compound_id,
            props,
            unit_tags,
            relation_tags,
            parsed_props,
            has_std_type_tags,
            selection,
        } = rec;

        let (prop_idx, parsed_hdr, row_type_scale) = match selection {
            SdfRecordSelection::Selected {
                prop_idx,
                parsed_hdr,
                row_type_scale,
            } => (prop_idx, parsed_hdr, row_type_scale),
            SdfRecordSelection::MissingActivity => {
                table.record_skip(
                    false,
                    format!(
                        "record #{rec_num} ({compound_id}): missing recognized experimental activity tag"
                    ),
                );
                continue;
            }
            SdfRecordSelection::InvalidEndpoint { reason } => {
                table.record_skip(
                    false,
                    format!("record #{rec_num} ({compound_id}): {reason}"),
                );
                continue;
            }
            SdfRecordSelection::InvalidCompoundId { reason } => {
                table.record_skip(
                    false,
                    format!("record #{rec_num}: {reason}"),
                );
                continue;
            }
            SdfRecordSelection::ExcludedEndpoint { other_families } => {
                let wanted_label = endpoint_filter.map(|f| f.label()).unwrap_or("selected");
                table.record_skip(
                    false,
                    format!(
                        "record #{rec_num} ({compound_id}): excluded — has [{other_families}] instead of selected endpoint {wanted_label}"
                    ),
                );
                continue;
            }
        };

        let (raw_tag, raw_val_str) = &props[prop_idx];

        let companion_prop_entry = if parsed_hdr.is_logarithmic {
            parsed_props.iter().find(|(idx, p)| {
                if *idx == prop_idx || p.category != HeaderCategory::UnqualifiedAssay {
                    return false;
                }
                let is_std_val_tag = matches!(
                    activity_metric_scope(&props[*idx].0, p),
                    Some(RelationScope::Standard)
                );
                let is_same_family = parsed_hdr.endpoint_family.is_some()
                    && p.endpoint_family == parsed_hdr.endpoint_family;
                match parsed_hdr.endpoint_family {
                    Some(AssayEndpointFamily::Pchembl | AssayEndpointFamily::GenericPk) => {
                        is_std_val_tag || !unit_tags.is_empty()
                    }
                    Some(_) => is_same_family || (is_std_val_tag && !has_std_type_tags),
                    None => false,
                }
            })
        } else {
            None
        };
        let companion_prop_idx = companion_prop_entry.map(|(idx, _)| *idx);
        let other_independent_activities = parsed_props
            .iter()
            .filter(|(idx, p)| {
                *idx != prop_idx
                    && Some(*idx) != companion_prop_idx
                    && p.category != HeaderCategory::GenericOther
            })
            .count();
        let has_other_standard_value = parsed_props.iter().any(|(idx, p)| {
            *idx != prop_idx
                && matches!(
                    activity_metric_scope(&props[*idx].0, p),
                    Some(RelationScope::Standard)
                )
        });
        let other_unqualified_activities = parsed_props
            .iter()
            .filter(|(idx, p)| {
                *idx != prop_idx
                    && Some(*idx) != companion_prop_idx
                    && p.category == HeaderCategory::UnqualifiedAssay
            })
            .count();

        let bound_units = collect_bound_unit_fields(
            raw_tag,
            &parsed_hdr,
            has_other_standard_value,
            other_unqualified_activities,
            other_independent_activities,
            &unit_tags,
        );
        let bound_rels = collect_bound_relation_fields(
            raw_tag,
            &parsed_hdr,
            companion_prop_entry.map(|(ci, cp)| (props[*ci].0.as_str(), cp)),
            other_independent_activities,
            &relation_tags,
        );

        let raw_t = raw_val_str.trim();
        if is_missing_placeholder(raw_t) {
            table.record_skip(
                false,
                format!("record #{rec_num} ({compound_id}) <{raw_tag}>: missing/NA value"),
            );
            continue;
        }

        // KS-34 / KS-46 / KS-50: Evaluate inline AND ALL bound SDF relation tags BEFORE unit conversion.
        // Never fall back to unrelated numeric tags or another endpoint when the primary measurement is censored.
        let (inline_rel, numeric_part) = strip_inline_relation(raw_t);
        if let Err((is_censored, reason)) = evaluate_row_relations(
            inline_rel.as_ref(),
            &bound_rels,
            |ri| props.get(ri).map(|(_, v)| v.clone()),
            raw_t,
        ) {
            table.record_skip(
                is_censored,
                format!("record #{rec_num} ({compound_id}) <{raw_tag}>: {reason}"),
            );
            continue;
        }

        let Ok(raw_val) = numeric_part.parse::<f64>() else {
            table.record_skip(
                false,
                format!("record #{rec_num} ({compound_id}) <{raw_tag}>={raw_t:?}"),
            );
            continue;
        };
        if !raw_val.is_finite() {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_sdf".to_string(),
                reason: format!(
                    "record #{rec_num} ({compound_id}) <{raw_tag}>: activity value must be finite, got {raw_t:?}"
                ),
            });
        }

        let has_companion_raw = companion_prop_idx.is_some();

        // KS-51 + KS-58: Resolve ONLY unit tags genuinely owned by this activity tag (order-invariant).
        let resolved_unit_res = resolve_bound_row_units(
            &bound_units,
            |ui| props.get(ui).map(|(_, v)| v.clone()).unwrap_or_default(),
            "tag",
            raw_tag,
        );

        let effective_unit = if parsed_hdr.is_logarithmic {
            if !has_companion_raw {
                match resolved_unit_res {
                    Err((false, unit_err)) => {
                        table.record_skip(false, format!("record #{rec_num} ({compound_id}): {unit_err}"));
                        continue;
                    }
                    Err((true, unit_err)) => {
                        return Err(CoreError::InvalidDockingConfig {
                            field: "experimental_sdf".to_string(),
                            reason: format!("record #{rec_num} ({compound_id}): {unit_err}"),
                        });
                    }
                    Ok(Some((u_str, tag_u))) => {
                        if tag_u != ResolvedUnit::Pk {
                            return Err(CoreError::InvalidDockingConfig {
                                field: "experimental_sdf".to_string(),
                                reason: format!(
                                    "conflicting units on record #{rec_num} ({compound_id}): logarithmic tag <{raw_tag}> cannot be paired with unit '{u_str}'"
                                ),
                            });
                        }
                    }
                    Ok(None) => {}
                }
            }
            ResolvedUnit::Pk
        } else if let Some(hdr_u) = parsed_hdr.unit {
            match resolved_unit_res {
                Err((false, unit_err)) => {
                    table.record_skip(false, format!("record #{rec_num} ({compound_id}): {unit_err}"));
                    continue;
                }
                Err((true, unit_err)) => {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_sdf".to_string(),
                        reason: format!("record #{rec_num} ({compound_id}): {unit_err}"),
                    });
                }
                Ok(Some((u_str, tag_u))) => {
                    if tag_u != hdr_u {
                        return Err(CoreError::InvalidDockingConfig {
                            field: "experimental_sdf".to_string(),
                            reason: format!(
                                "conflicting units on record #{rec_num} ({compound_id}): tag <{raw_tag}> specifies {}, but unit tag specifies '{u_str}'",
                                hdr_u.label()
                            ),
                        });
                    }
                }
                Ok(None) => {}
            }
            hdr_u
        } else {
            let tag_unit_opt = match resolved_unit_res {
                Ok(opt) => opt,
                Err((false, unit_err)) => {
                    table.record_skip(false, format!("record #{rec_num} ({compound_id}): {unit_err}"));
                    continue;
                }
                Err((true, unit_err)) => {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_sdf".to_string(),
                        reason: format!("record #{rec_num} ({compound_id}): {unit_err}"),
                    });
                }
            };
            let expected_scale = if let Some((sc, ref st_raw)) = row_type_scale {
                Some((sc, format!("Standard Type '{st_raw}'")))
            } else if !matches!(
                activity_metric_scope(raw_tag, &parsed_hdr),
                Some(RelationScope::Standard)
            ) && parsed_hdr
                .endpoint_family
                .is_some_and(AssayEndpointFamily::is_linear_concentration_family)
            {
                Some((
                    EndpointScale::Linear,
                    format!(
                        "activity tag <{raw_tag}> ({})",
                        parsed_hdr.endpoint_family.map(|f| f.label()).unwrap_or("")
                    ),
                ))
            } else {
                None
            };
            match validate_scale_and_unit(expected_scale, tag_unit_opt, fallback_unit) {
                Ok((eff_u, used_fb)) => {
                    if used_fb {
                        used_fallback_default = true;
                    }
                    eff_u
                }
                Err(reason) => {
                    table.record_skip(
                        false,
                        format!("record #{rec_num} ({compound_id}): {reason}"),
                    );
                    continue;
                }
            }
        };

        let pk = effective_unit.convert_to_pk(raw_val).map_err(|e| {
            CoreError::InvalidDockingConfig {
                field: "experimental_sdf".to_string(),
                reason: format!("record #{rec_num} ({compound_id}) <{raw_tag}>: {e}"),
            }
        })?;
        // KS-55: Reject non-physical / overflow-inducing pK magnitudes before statistical aggregation.
        if !pk.is_finite() || pk.abs() > MAX_ABS_VALID_PK {
            table.record_skip(
                false,
                format!(
                    "record #{rec_num} ({compound_id}) <{raw_tag}>: experimental pK value {raw_t:?} ({pk:e}) is outside valid physical/numerical range [-{MAX_ABS_VALID_PK}, {MAX_ABS_VALID_PK}]"
                ),
            );
            continue;
        }
        if !observed_units.contains(&effective_unit) {
            observed_units.push(effective_unit);
        }
        if !observed_tags.contains(raw_tag) && observed_tags.len() < 4 {
            observed_tags.push(raw_tag.clone());
        }
        table.rows.push((compound_id, pk));
    }

    if table.rows.is_empty() && table.skipped_rows_count > 0 {
        return Err(CoreError::InvalidDockingConfig {
            field: "experimental_sdf".to_string(),
            reason: format!(
                "no valid numeric SDF activity tags parsed ({} record(s) skipped: {})",
                table.skipped_rows_count,
                table.skipped_row_samples.join("; ")
            ),
        });
    }

    if !observed_tags.is_empty() {
        table.used_value_column = Some(format!("SDF <{}>", observed_tags.join(", ")));
    }
    if chosen_families.len() == 1 {
        if let Some((fam, _)) = chosen_families.iter().next() {
            table.used_endpoint_family = Some(fam.label().to_string());
        }
    } else if chosen_families.len() > 1 {
        let fam_names: Vec<&str> = chosen_families.keys().map(|f| f.label()).collect();
        table.used_endpoint_family = Some(format!(
            "Mixed (explicit opt-in): {}",
            fam_names.join(", ")
        ));
        table.warnings.push(format!(
            "Explicitly merging heterogeneous assay endpoints ([{}]) by user choice; interpret pooled correlations with caution.",
            fam_names.join(", ")
        ));
    }
    if !observed_units.is_empty() {
        let unit_list = observed_units
            .iter()
            .map(|u| u.label())
            .collect::<Vec<_>>()
            .join(", ");
        table.used_unit_summary = Some(if used_fallback_default {
            format!("{unit_list} (SDF tags + default UI unit)")
        } else {
            format!("{unit_list} → pK (from SDF tags)")
        });
    }
    if table.skipped_rows_count > 0 {
        let censor_note = if table.censored_rows_count > 0 {
            format!(" ({} censored)", table.censored_rows_count)
        } else {
            String::new()
        };
        table.warnings.push(format!(
            "Skipped {} SDF record(s){censor_note}: {}",
            table.skipped_rows_count,
            table.skipped_row_samples.join("; ")
        ));
    }
    Ok(table)
}

struct ExperimentalLookupResult {
    map: BTreeMap<String, (String, f64)>,
    total_raw: usize,
    dup_count: usize,
    dup_ids: Vec<String>,
    used_value_column: Option<String>,
    used_unit_summary: Option<String>,
    used_endpoint_family: Option<String>,
    detected_endpoint_families: Vec<String>,
    skipped_rows_count: usize,
    censored_rows_count: usize,
    skipped_row_samples: Vec<String>,
    warnings: Vec<String>,
}

fn collect_experimental_map(
    req: &AffinityValidationRequest,
) -> Result<ExperimentalLookupResult, CoreError> {
    let endpoint_filter = match req
        .endpoint_family
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(raw) => Some(AssayEndpointFamily::parse_filter(raw)?),
        None => None,
    };
    let mut rows: Vec<(String, f64)> = Vec::new();
    let mut used_value_column: Option<String> = None;
    let mut used_unit_summary: Option<String> = None;
    let mut used_endpoint_family: Option<String> = None;
    let mut detected_endpoint_families: Vec<String> = Vec::new();
    let mut skipped_rows_count = 0usize;
    let mut censored_rows_count = 0usize;
    let mut skipped_row_samples: Vec<String> = Vec::new();
    let mut warnings: Vec<String> = Vec::new();

    if let Some(ref csv) = req.experimental_csv {
        if !csv.trim().is_empty() {
            let parsed = parse_experimental_csv_detailed_with_policy(
                csv,
                req.default_unit,
                endpoint_filter,
                req.allow_mixed_endpoints,
            )?;
            rows.extend(parsed.rows);
            if used_value_column.is_none() {
                used_value_column = parsed.used_value_column;
            }
            if used_unit_summary.is_none() {
                used_unit_summary = parsed.used_unit_summary;
            }
            if used_endpoint_family.is_none() {
                used_endpoint_family = parsed.used_endpoint_family;
            }
            for fam in parsed.detected_endpoint_families {
                if !detected_endpoint_families.contains(&fam) {
                    detected_endpoint_families.push(fam);
                }
            }
            skipped_rows_count += parsed.skipped_rows_count;
            censored_rows_count += parsed.censored_rows_count;
            skipped_row_samples.extend(parsed.skipped_row_samples);
            warnings.extend(parsed.warnings);
        }
    }
    if let Some(ref sdf) = req.experimental_sdf {
        if !sdf.trim().is_empty() {
            let parsed = parse_experimental_sdf_detailed_with_policy(
                sdf,
                req.default_unit,
                endpoint_filter,
                req.allow_mixed_endpoints,
            )?;
            if let (Some(ref prev_ep), Some(ref next_ep)) =
                (&used_endpoint_family, &parsed.used_endpoint_family)
            {
                if prev_ep != next_ep && !req.allow_mixed_endpoints {
                    return Err(CoreError::InvalidDockingConfig {
                        field: "experimental_sdf".to_string(),
                        reason: format!(
                            "mixed experimental assay endpoints across CSV ({prev_ep}) and SDF ({next_ep}) inputs; select a single endpoint family or explicitly enable cross-endpoint merging."
                        ),
                    });
                }
            }
            rows.extend(parsed.rows);
            if used_value_column.is_none() {
                used_value_column = parsed.used_value_column;
            }
            if used_unit_summary.is_none() {
                used_unit_summary = parsed.used_unit_summary;
            }
            if used_endpoint_family.is_none() {
                used_endpoint_family = parsed.used_endpoint_family;
            }
            for fam in parsed.detected_endpoint_families {
                if !detected_endpoint_families.contains(&fam) {
                    detected_endpoint_families.push(fam);
                }
            }
            skipped_rows_count += parsed.skipped_rows_count;
            censored_rows_count += parsed.censored_rows_count;
            skipped_row_samples.extend(parsed.skipped_row_samples);
            warnings.extend(parsed.warnings);
        }
    }
    for entry in &req.experimental_entries {
        let ExperimentalAffinityEntry {
            compound_id,
            raw_value,
            unit,
        } = entry;
        if compound_id.trim().is_empty() {
            continue;
        }
        let pk = convert_to_pk(*raw_value, *unit)?;
        if !pk.is_finite() || pk.abs() > MAX_ABS_VALID_PK {
            return Err(CoreError::InvalidDockingConfig {
                field: "experimental_entries".to_string(),
                reason: format!(
                    "compound '{}' has non-physical pK value ({pk:e}) outside [-{MAX_ABS_VALID_PK}, {MAX_ABS_VALID_PK}]",
                    compound_id.trim()
                ),
            });
        }
        rows.push((compound_id.trim().to_string(), pk));
    }

    let total_raw = rows.len();
    let mut grouped: BTreeMap<String, (String, Vec<f64>)> = BTreeMap::new();
    for (id, pk) in rows {
        let key = canonical_compound_key(&id);
        if !key.is_empty() {
            grouped
                .entry(key)
                .and_modify(|(_, vals)| vals.push(pk))
                .or_insert_with(|| (id, vec![pk]));
        }
    }

    let mut map = BTreeMap::new();
    let mut dup_count = 0usize;
    let mut dup_ids = Vec::new();
    for (key, (id, vals)) in grouped {
        if vals.len() > 1 {
            dup_count += vals.len() - 1;
            dup_ids.push(id.clone());
        }
        let mean_pk = vals.iter().sum::<f64>() / (vals.len() as f64);
        map.insert(key, (id, mean_pk));
    }
    Ok(ExperimentalLookupResult {
        map,
        total_raw,
        dup_count,
        dup_ids,
        used_value_column,
        used_unit_summary,
        used_endpoint_family,
        detected_endpoint_families,
        skipped_rows_count,
        censored_rows_count,
        skipped_row_samples,
        warnings,
    })
}

#[derive(Clone)]
struct PredictionCandidate {
    compound_id: String,
    ligand_id: Option<String>,
    run_id: Option<u32>,
    pose_id: Option<u32>,
    hybrid_pk: Option<f64>,
    hybrid_s_rank: Option<f64>,
    boltz2_top1_pk: Option<f64>,
    boltz2_s_rank: Option<f64>,
    binder_probability: Option<f64>,
    cnn_affinity_pk: Option<f64>,
    cnn_score: Option<f64>,
    native_score_kcal: Option<f64>,
    head1: Option<f64>,
    head2: Option<f64>,
    prob1: Option<f64>,
    prob2: Option<f64>,
    rmsd_to_anchor_a: Option<f64>,
    decoy_inflation_suppressed: Option<f64>,
    distant_rescue_credit: Option<f64>,
    source_engine: Option<String>,
    pose_format: Option<String>,
    msa_source: Option<String>,
    n_msa: Option<u32>,
}

fn candidate_from_batch(report: &BatchDockingReport) -> Vec<PredictionCandidate> {
    report
        .results
        .iter()
        .filter(|r| r.status == BatchItemStatus::Completed)
        .map(|row| {
            let best_aff_pose = row
                .poses
                .iter()
                .filter_map(|p| p.boltz2_affinity.as_ref().map(|a| (p, a)))
                .min_by_key(|(_, a)| a.affinity_rank);
            let top_pose = best_aff_pose
                .map(|(p, _)| p)
                .or_else(|| row.poses.first());

            let boltz2_top1_pk = best_aff_pose.map(|(_, a)| f64::from(a.est_pk));
            let boltz2_s_rank = row
                .boltz2_best_s_rank
                .map(f64::from)
                .or_else(|| best_aff_pose.map(|(_, a)| f64::from(a.s_rank)));
            let binder_probability = row
                .boltz2_best_p_bind
                .map(f64::from)
                .or_else(|| best_aff_pose.map(|(_, a)| f64::from(a.p_bind)));

            PredictionCandidate {
                compound_id: if !row.ligand_name.trim().is_empty() {
                    row.ligand_name.clone()
                } else {
                    row.ligand_id.clone()
                },
                ligand_id: Some(row.ligand_id.clone()),
                run_id: None,
                pose_id: top_pose.map(|p| p.pose_id),
                hybrid_pk: row.boltz2_hybrid_pk.map(f64::from).or(boltz2_top1_pk),
                hybrid_s_rank: row.boltz2_hybrid_s_rank.map(f64::from).or(boltz2_s_rank),
                boltz2_top1_pk,
                boltz2_s_rank,
                binder_probability,
                cnn_affinity_pk: row
                    .best_cnn_affinity_pk
                    .map(f64::from)
                    .or_else(|| top_pose.and_then(|p| p.cnn_affinity_pk.map(f64::from))),
                cnn_score: row
                    .best_cnn_score
                    .map(f64::from)
                    .or_else(|| top_pose.and_then(|p| p.cnn_score.map(f64::from))),
                native_score_kcal: row
                    .best_native_score
                    .or(row.best_affinity_kcal)
                    .map(f64::from)
                    .or_else(|| top_pose.and_then(|p| p.native_score.map(f64::from))),
                head1: best_aff_pose.and_then(|(_, a)| a.head1.map(f64::from)),
                head2: best_aff_pose.and_then(|(_, a)| a.head2.map(f64::from)),
                prob1: best_aff_pose.and_then(|(_, a)| a.prob1.map(f64::from)),
                prob2: best_aff_pose.and_then(|(_, a)| a.prob2.map(f64::from)),
                rmsd_to_anchor_a: best_aff_pose
                    .and_then(|(_, a)| a.rmsd_to_anchor_a.map(f64::from)),
                decoy_inflation_suppressed: None,
                distant_rescue_credit: None,
                source_engine: if !row.best_source_engine.is_empty() {
                    Some(row.best_source_engine.clone())
                } else {
                    top_pose.map(|p| p.source_engine.clone())
                },
                pose_format: best_aff_pose
                    .and_then(|(_, a)| a.pose_format.clone())
                    .filter(|s| !s.trim().is_empty()),
                msa_source: row
                    .boltz2_msa_source
                    .clone()
                    .or_else(|| best_aff_pose.and_then(|(_, a)| a.msa_source.clone())),
                n_msa: best_aff_pose.and_then(|(_, a)| a.n_msa),
            }
        })
        .collect()
}

fn candidate_from_run(run_id: u32, res: &DockingJobResult) -> PredictionCandidate {
    let summary = res.boltz2_affinity.as_ref();
    let best_aff_pose = res
        .poses
        .iter()
        .filter_map(|p| p.boltz2_affinity.as_ref().map(|a| (p, a)))
        .min_by_key(|(_, a)| a.affinity_rank);
    let top_pose = best_aff_pose
        .map(|(p, _)| p)
        .or_else(|| res.poses.first());

    let label = res
        .ligand_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| {
            top_pose
                .and_then(|p| p.source_pose_tag.as_deref())
                .map(str::trim)
                .filter(|s| !s.is_empty())
        })
        .unwrap_or(res.complex_id.as_str())
        .to_string();

    let hc = summary.and_then(|s| s.hybrid_consensus.as_ref());
    let boltz2_top1_pk = best_aff_pose.map(|(_, a)| f64::from(a.est_pk));
    let boltz2_s_rank = summary
        .and_then(|s| s.best_s_rank)
        .map(f64::from)
        .or_else(|| best_aff_pose.map(|(_, a)| f64::from(a.s_rank)));

    PredictionCandidate {
        compound_id: label,
        ligand_id: res.ligand_id.clone(),
        run_id: Some(run_id),
        pose_id: summary
            .and_then(|s| s.best_affinity_pose_id)
            .or_else(|| top_pose.map(|p| p.pose_id)),
        hybrid_pk: summary
            .and_then(|s| s.hybrid_pk)
            .or_else(|| hc.map(|h| h.hybrid_pk))
            .map(f64::from)
            .or(boltz2_top1_pk),
        hybrid_s_rank: summary
            .and_then(|s| s.hybrid_s_rank)
            .or_else(|| hc.map(|h| h.hybrid_s_rank))
            .map(f64::from)
            .or(boltz2_s_rank),
        boltz2_top1_pk,
        boltz2_s_rank,
        binder_probability: summary
            .and_then(|s| s.best_p_bind)
            .map(f64::from)
            .or_else(|| best_aff_pose.map(|(_, a)| f64::from(a.p_bind))),
        cnn_affinity_pk: top_pose.and_then(|p| p.cnn_affinity_pk.map(f64::from)),
        cnn_score: top_pose.and_then(|p| p.cnn_score.map(f64::from)),
        native_score_kcal: top_pose
            .and_then(|p| p.native_score.or(Some(p.affinity_kcal)).map(f64::from)),
        head1: best_aff_pose.and_then(|(_, a)| a.head1.map(f64::from)),
        head2: best_aff_pose.and_then(|(_, a)| a.head2.map(f64::from)),
        prob1: best_aff_pose.and_then(|(_, a)| a.prob1.map(f64::from)),
        prob2: best_aff_pose.and_then(|(_, a)| a.prob2.map(f64::from)),
        rmsd_to_anchor_a: best_aff_pose.and_then(|(_, a)| a.rmsd_to_anchor_a.map(f64::from)),
        decoy_inflation_suppressed: hc.map(|h| f64::from(h.decoy_inflation_suppressed)),
        distant_rescue_credit: hc.map(|h| f64::from(h.distant_rescue_credit)),
        source_engine: top_pose.map(|p| p.source_engine.clone()),
        pose_format: best_aff_pose
            .and_then(|(_, a)| a.pose_format.clone())
            .filter(|s| !s.trim().is_empty()),
        msa_source: summary
            .map(|s| s.msa_source.clone())
            .filter(|s| !s.is_empty()),
        n_msa: summary.map(|s| s.n_msa),
    }
}

fn safe_mean(vals: &[f64]) -> Option<f64> {
    if vals.is_empty() || vals.iter().any(|v| !v.is_finite()) {
        return None;
    }
    let nf = vals.len() as f64;
    // Scale by max(|v|) so summing large finite values (e.g. 1e307) cannot overflow.
    let scale = vals.iter().map(|v| v.abs()).fold(0.0_f64, f64::max);
    if scale == 0.0 {
        return Some(0.0);
    }
    let scaled_sum: f64 = vals.iter().map(|&v| v / scale).sum();
    let mean = (scaled_sum / nf) * scale;
    mean.is_finite().then_some(mean)
}

fn safe_rms(diffs: &[f64]) -> Option<f64> {
    if diffs.is_empty() || diffs.iter().any(|v| !v.is_finite()) {
        return None;
    }
    let scale = diffs.iter().map(|v| v.abs()).fold(0.0_f64, f64::max);
    if scale == 0.0 {
        return Some(0.0);
    }
    let nf = diffs.len() as f64;
    let ss: f64 = diffs
        .iter()
        .map(|&d| {
            let u = d / scale;
            u * u
        })
        .sum();
    let rms = scale * (ss / nf).sqrt();
    rms.is_finite().then_some(rms)
}

fn safe_mae(diffs: &[f64]) -> Option<f64> {
    if diffs.is_empty() || diffs.iter().any(|v| !v.is_finite()) {
        return None;
    }
    let scale = diffs.iter().map(|v| v.abs()).fold(0.0_f64, f64::max);
    if scale == 0.0 {
        return Some(0.0);
    }
    let nf = diffs.len() as f64;
    let s: f64 = diffs.iter().map(|&d| d.abs() / scale).sum();
    let mae = scale * (s / nf);
    mae.is_finite().then_some(mae)
}

/// Overflow- and underflow-safe Pearson r, OLS slope/intercept, and centered RMSE (`KS-55`).
/// Scales centered deviations by max(|dx|), max(|dy|) so extreme finite inputs never overflow
/// into fake `r = 0.0` or `Infinity -> null`.
fn pearson_and_ols(xs: &[f64], ys: &[f64]) -> (Option<f64>, Option<f64>, Option<f64>, Option<f64>) {
    let n = xs.len();
    if n < 2 || ys.len() != n {
        return (None, None, None, None);
    }
    let (Some(mx), Some(my)) = (safe_mean(xs), safe_mean(ys)) else {
        return (None, None, None, None);
    };
    let mut dxs = Vec::with_capacity(n);
    let mut dys = Vec::with_capacity(n);
    let mut max_dx = 0.0_f64;
    let mut max_dy = 0.0_f64;
    for (&x, &y) in xs.iter().zip(ys.iter()) {
        let dx = x - mx;
        let dy = y - my;
        if !dx.is_finite() || !dy.is_finite() {
            return (None, None, None, None);
        }
        max_dx = max_dx.max(dx.abs());
        max_dy = max_dy.max(dy.abs());
        dxs.push(dx);
        dys.push(dy);
    }
    // Constant series (or below numerical tolerance) -> mathematically undefined correlation.
    if max_dx <= 1e-15 || max_dy <= 1e-15 {
        return (None, None, None, None);
    }
    let mut sxx = 0.0_f64;
    let mut syy = 0.0_f64;
    let mut sxy = 0.0_f64;
    let mut centered_diffs = Vec::with_capacity(n);
    for (&dx, &dy) in dxs.iter().zip(dys.iter()) {
        let ux = dx / max_dx;
        let uy = dy / max_dy;
        sxx += ux * ux;
        syy += uy * uy;
        sxy += ux * uy;
        centered_diffs.push(dy - dx);
    }
    if sxx <= 1e-30 || syy <= 1e-30 || !sxx.is_finite() || !syy.is_finite() || !sxy.is_finite() {
        return (None, None, None, None);
    }
    let denom = (sxx * syy).sqrt();
    let r = (denom > 0.0 && denom.is_finite())
        .then(|| (sxy / denom).clamp(-1.0, 1.0))
        .filter(|v| v.is_finite());
    let slope = (sxy / sxx) * (max_dy / max_dx);
    let slope = slope.is_finite().then_some(slope);
    let intercept = slope.and_then(|sl| {
        let ic = my - sl * mx;
        ic.is_finite().then_some(ic)
    });
    let centered_rmse = safe_rms(&centered_diffs);
    (r, slope, intercept, centered_rmse)
}

fn average_ranks(vals: &[f64]) -> Vec<f64> {
    let n = vals.len();
    let mut idx: Vec<usize> = (0..n).collect();
    idx.sort_by(|&a, &b| vals[a].total_cmp(&vals[b]));
    let mut ranks = vec![0.0_f64; n];
    let mut i = 0;
    while i < n {
        let mut j = i + 1;
        while j < n && (vals[idx[j]] - vals[idx[i]]).abs() <= 1e-12 {
            j += 1;
        }
        let avg_rank = 0.5 * ((i + 1) as f64 + j as f64);
        for k in i..j {
            ranks[idx[k]] = avg_rank;
        }
        i = j;
    }
    ranks
}

/// Computes exact Spearman rank correlation (`average` tie ranks).
pub fn spearman_rho(xs: &[f64], ys: &[f64]) -> Option<f64> {
    if xs.len() < 2 || ys.len() != xs.len() {
        return None;
    }
    let rx = average_ranks(xs);
    let ry = average_ranks(ys);
    pearson_and_ols(&rx, &ry).0
}

/// Computes exact Kendall's tau-b with tie corrections.
pub fn kendall_tau_b(xs: &[f64], ys: &[f64]) -> Option<f64> {
    let n = xs.len();
    if n < 2 || ys.len() != n {
        return None;
    }
    let mut concordant = 0.0_f64;
    let mut discordant = 0.0_f64;
    let mut ties_x = 0.0_f64;
    let mut ties_y = 0.0_f64;
    let mut n_pairs = 0.0_f64;
    for i in 0..n {
        for j in (i + 1)..n {
            n_pairs += 1.0;
            let dx = xs[j] - xs[i];
            let dy = ys[j] - ys[i];
            let tx = dx.abs() <= 1e-12;
            let ty = dy.abs() <= 1e-12;
            if tx && ty {
                ties_x += 1.0;
                ties_y += 1.0;
            } else if tx {
                ties_x += 1.0;
            } else if ty {
                ties_y += 1.0;
            } else if (dx > 0.0) == (dy > 0.0) {
                concordant += 1.0;
            } else {
                discordant += 1.0;
            }
        }
    }
    let denom = ((n_pairs - ties_x) * (n_pairs - ties_y)).sqrt();
    if denom <= 1e-15 {
        return None;
    }
    Some(((concordant - discordant) / denom).clamp(-1.0, 1.0))
}

/// Computes canonical empirical ROC step-curve coordinates `[[fpr, tpr], ...]` using the exact
/// same `1e-12` tie tolerance as [`roc_auc`], eliminating JavaScript tie-handling discrepancies.
pub fn roc_curve_points(scores_higher_better: &[f64], is_active: &[bool]) -> Vec<[f64; 2]> {
    let n = scores_higher_better.len();
    if n == 0 || is_active.len() != n || !scores_higher_better.iter().all(|v| v.is_finite()) {
        return Vec::new();
    }
    let n_pos = is_active.iter().filter(|&&a| a).count();
    let n_neg = n.saturating_sub(n_pos);
    if n_pos == 0 || n_neg == 0 {
        return Vec::new();
    }
    let mut idx: Vec<usize> = (0..n).collect();
    idx.sort_by(|&a, &b| scores_higher_better[b].total_cmp(&scores_higher_better[a]));

    let mut coords = Vec::with_capacity(n + 1);
    coords.push([0.0_f64, 0.0_f64]);
    let mut tp = 0usize;
    let mut fp = 0usize;
    let mut i = 0usize;
    while i < n {
        let cur = scores_higher_better[idx[i]];
        while i < n && (scores_higher_better[idx[i]] - cur).abs() <= 1e-12 {
            if is_active[idx[i]] {
                tp += 1;
            } else {
                fp += 1;
            }
            i += 1;
        }
        coords.push([(fp as f64) / (n_neg as f64), (tp as f64) / (n_pos as f64)]);
    }
    coords
}

/// Computes binary ROC-AUC via Mann-Whitney U with exact 0.5 tie credit.
pub fn roc_auc(scores_higher_better: &[f64], is_active: &[bool]) -> Option<(f64, usize, usize)> {
    let n_pos = is_active.iter().filter(|&&a| a).count();
    let n_neg = is_active.len().saturating_sub(n_pos);
    if n_pos == 0
        || n_neg == 0
        || scores_higher_better.len() != is_active.len()
        || !scores_higher_better.iter().all(|v| v.is_finite())
    {
        return None;
    }
    let mut u_sum = 0.0_f64;
    for (i, &sa) in scores_higher_better.iter().enumerate() {
        if !is_active[i] {
            continue;
        }
        for (j, &sn) in scores_higher_better.iter().enumerate() {
            if is_active[j] {
                continue;
            }
            if sa > sn + 1e-12 {
                u_sum += 1.0;
            } else if (sa - sn).abs() <= 1e-12 {
                u_sum += 0.5;
            }
        }
    }
    Some((u_sum / ((n_pos as f64) * (n_neg as f64)), n_pos, n_neg))
}

/// Computes Enrichment Factor at top fraction `frac` (e.g. `0.01`, `0.05`, `0.10`), breaking ties conservatively by worst order or mean within tie group.
pub fn enrichment_factor(scores_higher_better: &[f64], is_active: &[bool], frac: f64) -> Option<f64> {
    let n = scores_higher_better.len();
    if n == 0
        || is_active.len() != n
        || !frac.is_finite()
        || frac <= 0.0
        || !scores_higher_better.iter().all(|v| v.is_finite())
    {
        return None;
    }
    let total_actives = is_active.iter().filter(|&&a| a).count();
    if total_actives == 0 {
        return None;
    }
    let k = ((n as f64) * frac).ceil().max(1.0) as usize;
    let k = k.min(n);

    // Deterministic descending order by score; within exact score ties, spread fractional active mass fairly.
    let mut idx: Vec<usize> = (0..n).collect();
    idx.sort_by(|&a, &b| scores_higher_better[b].total_cmp(&scores_higher_better[a]));

    let mut actives_found = 0.0_f64;
    let mut pos = 0;
    while pos < k {
        let score = scores_higher_better[idx[pos]];
        let mut end = pos + 1;
        while end < n && (scores_higher_better[idx[end]] - score).abs() <= 1e-12 {
            end += 1;
        }
        let group_len = end - pos;
        let group_actives = (pos..end).filter(|&g| is_active[idx[g]]).count() as f64;
        if end <= k {
            actives_found += group_actives;
        } else {
            let take = (k - pos) as f64;
            actives_found += group_actives * (take / (group_len as f64));
        }
        pos = end;
    }

    let base_rate = (total_actives as f64) / (n as f64);
    let top_rate = actives_found / (k as f64);
    Some(top_rate / base_rate)
}

fn evaluate_single_method<F>(
    method_id: &str,
    label: &str,
    higher_is_better: bool,
    unit: &str,
    points: &[AffinityValidationPoint],
    extract: F,
) -> Option<AffinityMethodStats>
where
    F: Fn(&AffinityValidationPoint) -> Option<f64>,
{
    let mut exp_vals = Vec::new();
    let mut raw_preds = Vec::new();
    let mut corr_preds = Vec::new();
    let mut actives = Vec::new();

    for pt in points {
        let Some(p) = extract(pt).filter(|v| v.is_finite()) else {
            continue;
        };
        exp_vals.push(pt.experimental_pk);
        raw_preds.push(p);
        corr_preds.push(if higher_is_better { p } else { -p });
        actives.push(pt.is_active);
    }

    let n_matched = exp_vals.len();
    if n_matched == 0 {
        return None;
    }

    let (pearson_r, ols_slope, ols_intercept, centered_rmse_pk) =
        pearson_and_ols(&exp_vals, &corr_preds);
    let spearman = spearman_rho(&exp_vals, &corr_preds);
    let kendall = kendall_tau_b(&exp_vals, &corr_preds);

    let (rmse_pk, mae_pk) = if unit == "pK" {
        let diffs: Vec<f64> = exp_vals
            .iter()
            .zip(raw_preds.iter())
            .map(|(&e, &p)| p - e)
            .collect();
        (safe_rms(&diffs), safe_mae(&diffs))
    } else {
        (None, None)
    };

    let n_actives = actives.iter().filter(|&&a| a).count();
    let n_inactives = n_matched.saturating_sub(n_actives);
    let roc = roc_auc(&corr_preds, &actives).map(|(auc, _, _)| auc);
    let roc_curve = roc_curve_points(&corr_preds, &actives);
    let (ef1, ef5, ef10) = if n_matched >= 2 {
        (
            enrichment_factor(&corr_preds, &actives, 0.01),
            enrichment_factor(&corr_preds, &actives, 0.05),
            enrichment_factor(&corr_preds, &actives, 0.10),
        )
    } else {
        (None, None, None)
    };

    Some(AffinityMethodStats {
        method_id: method_id.to_string(),
        label: label.to_string(),
        higher_is_better,
        unit: unit.to_string(),
        n_matched,
        spearman_rho: spearman,
        pearson_r,
        kendall_tau_b: kendall,
        rmse_pk,
        mae_pk,
        centered_rmse_pk,
        ols_slope,
        ols_intercept,
        roc_auc: roc,
        roc_curve,
        n_actives,
        n_inactives,
        ef_1pct: ef1,
        ef_5pct: ef5,
        ef_10pct: ef10,
    })
}

/// Evaluates statistical agreement between predicted affinity/docking runs and experimental pK assays.
pub(crate) fn evaluate_affinity_benchmark_impl(
    core: &StudioCore,
    req: AffinityValidationRequest,
) -> Result<AffinityValidationReport, CoreError> {
    if !req.active_cutoff_pk.is_finite() {
        return Err(CoreError::InvalidDockingConfig {
            field: "active_cutoff_pk".to_string(),
            reason: "active_cutoff_pk must be finite".to_string(),
        });
    }

    let lookup = collect_experimental_map(&req)?;
    let exp_map = lookup.map;
    let total_experimental = lookup.total_raw;
    let duplicate_experimental_keys = lookup.dup_count;
    let duplicate_compound_ids = lookup.dup_ids;
    if exp_map.is_empty() {
        return Err(CoreError::InvalidDockingConfig {
            field: "experimental_csv".to_string(),
            reason: "provide at least one experimental activity row (CSV, SDF tags, or structured entries)"
                .to_string(),
        });
    }

    let mut source_parts = Vec::new();
    let mut candidates: Vec<PredictionCandidate> = Vec::new();

    if let Some(ref bid) = req.batch_id {
        let rep = core.get_batch_report(bid)?;
        source_parts.push(format!("batch:{}", rep.batch_id));
        candidates.extend(candidate_from_batch(&rep));
    }

    for &rid in &req.run_ids {
        if let Some(stored) = core.get_docking_run(rid) {
            source_parts.push(format!("run:{rid}"));
            candidates.push(candidate_from_run(rid, &stored.result));
        }
    }

    if !req.predicted_entries.is_empty() {
        let mut valid_inline_count = 0usize;
        for entry in &req.predicted_entries {
            let cid = entry.compound_id.trim();
            if cid.is_empty() {
                continue;
            }
            let hybrid_pk = entry.hybrid_pk.filter(|v| v.is_finite());
            let boltz2_top1_pk = entry.boltz2_top1_pk.filter(|v| v.is_finite());
            let cnn_affinity_pk = entry.cnn_affinity_pk.filter(|v| v.is_finite());
            let native_score_kcal = entry.native_score_kcal.filter(|v| v.is_finite());
            if hybrid_pk.is_none()
                && boltz2_top1_pk.is_none()
                && cnn_affinity_pk.is_none()
                && native_score_kcal.is_none()
            {
                continue;
            }
            valid_inline_count += 1;
            candidates.push(PredictionCandidate {
                compound_id: cid.to_string(),
                ligand_id: entry.ligand_id.clone(),
                run_id: None,
                pose_id: Some(1),
                hybrid_pk,
                hybrid_s_rank: None,
                boltz2_top1_pk,
                boltz2_s_rank: None,
                binder_probability: None,
                cnn_affinity_pk,
                cnn_score: None,
                native_score_kcal,
                head1: None,
                head2: None,
                prob1: None,
                prob2: None,
                rmsd_to_anchor_a: None,
                decoy_inflation_suppressed: None,
                distant_rescue_credit: None,
                source_engine: entry.source_engine.clone(),
                pose_format: None,
                msa_source: None,
                n_msa: None,
            });
        }
        if valid_inline_count == 0 {
            return Err(CoreError::InvalidDockingConfig {
                field: "predicted_entries".to_string(),
                reason: "predicted_entries must contain at least one compound with a finite predicted score".to_string(),
            });
        }
        source_parts.push(format!("predicted_entries:{valid_inline_count}"));
    }

    // Fallback: if neither batch_id, run_ids, nor predicted_entries was supplied, inspect latest stored batch or recent runs.
    if req.batch_id.is_none() && req.run_ids.is_empty() && req.predicted_entries.is_empty() {
        if let Some(latest_batch) = core.batch_state().list_reports().into_iter().last() {
            source_parts.push(format!("batch:{}", latest_batch.batch_id));
            candidates.extend(candidate_from_batch(&latest_batch));
        } else {
            let runs = core.list_docking_runs();
            for stored in runs {
                candidates.push(candidate_from_run(stored.run_id, &stored.result));
            }
            if !candidates.is_empty() {
                source_parts.push("run_store".to_string());
            }
        }
    }

    if candidates.is_empty() {
        return Err(CoreError::BatchNotFound(
            req.batch_id
                .clone()
                .unwrap_or_else(|| "no completed batch or docking runs available for validation".to_string()),
        ));
    }

    let total_predictions = candidates.len();
    let mut points = Vec::new();
    let mut unmatched_compounds = Vec::new();

    for cand in candidates {
        let mut keys = Vec::new();
        keys.push(canonical_compound_key(&cand.compound_id));
        if let Some(ref lid) = cand.ligand_id {
            let lk = canonical_compound_key(lid);
            if !keys.contains(&lk) {
                keys.push(lk);
            }
        }
        // Also try matching base name without index prefix/suffix or whitespace.
        let found = keys
            .iter()
            .find_map(|k| exp_map.get(k))
            .cloned();

        let Some((matched_id, exp_pk)) = found else {
            unmatched_compounds.push(cand.compound_id);
            continue;
        };

        points.push(AffinityValidationPoint {
            compound_id: matched_id,
            ligand_id: cand.ligand_id,
            run_id: cand.run_id,
            pose_id: cand.pose_id,
            experimental_pk: exp_pk,
            is_active: exp_pk >= req.active_cutoff_pk,
            hybrid_pk: cand.hybrid_pk,
            hybrid_s_rank: cand.hybrid_s_rank,
            boltz2_top1_pk: cand.boltz2_top1_pk,
            boltz2_s_rank: cand.boltz2_s_rank,
            binder_probability: cand.binder_probability,
            cnn_affinity_pk: cand.cnn_affinity_pk,
            cnn_score: cand.cnn_score,
            native_score_kcal: cand.native_score_kcal,
            head1: cand.head1,
            head2: cand.head2,
            prob1: cand.prob1,
            prob2: cand.prob2,
            rmsd_to_anchor_a: cand.rmsd_to_anchor_a,
            decoy_inflation_suppressed: cand.decoy_inflation_suppressed,
            distant_rescue_credit: cand.distant_rescue_credit,
            source_engine: cand.source_engine,
            pose_format: cand.pose_format,
            msa_source: cand.msa_source,
            n_msa: cand.n_msa,
        });
    }

    let has_hybrid_col = points.iter().any(|q| q.hybrid_pk.is_some_and(f64::is_finite));
    let has_hybrid_s_rank_col = points.iter().any(|q| q.hybrid_s_rank.is_some_and(f64::is_finite));
    let has_boltz2_col = points.iter().any(|q| q.boltz2_top1_pk.is_some_and(f64::is_finite));
    let has_binder_prob_col = points
        .iter()
        .any(|q| q.binder_probability.is_some_and(f64::is_finite));
    let has_cnn_col = points.iter().any(|q| q.cnn_affinity_pk.is_some_and(f64::is_finite));
    let has_native_col = points.iter().any(|q| q.native_score_kcal.is_some_and(f64::is_finite));
    let active_cols = [
        has_hybrid_col,
        has_hybrid_s_rank_col,
        has_boltz2_col,
        has_binder_prob_col,
        has_cnn_col,
        has_native_col,
    ]
    .into_iter()
    .filter(|&b| b)
    .count();

    let common_points: Vec<AffinityValidationPoint> = points
        .iter()
        .filter(|pt| {
            if active_cols == 0 {
                return false;
            }
            (!has_hybrid_col || pt.hybrid_pk.is_some_and(f64::is_finite))
                && (!has_hybrid_s_rank_col || pt.hybrid_s_rank.is_some_and(f64::is_finite))
                && (!has_boltz2_col || pt.boltz2_top1_pk.is_some_and(f64::is_finite))
                && (!has_binder_prob_col || pt.binder_probability.is_some_and(f64::is_finite))
                && (!has_cnn_col || pt.cnn_affinity_pk.is_some_and(f64::is_finite))
                && (!has_native_col || pt.native_score_kcal.is_some_and(f64::is_finite))
        })
        .cloned()
        .collect();
    let common_n_matched = common_points.len();
    let mut warnings = lookup.warnings;
    let eval_points: &[AffinityValidationPoint] = if req.paired_common_only {
        if common_points.is_empty() && !points.is_empty() {
            warnings.push(
                "paired_common_only is enabled, but 0 matched compounds share finite scores across all active scoring methods; unpaired fallback was refused for comparability.".to_string(),
            );
        }
        &common_points
    } else {
        &points
    };

    let mut methods = Vec::new();
    if let Some(m) = evaluate_single_method("hybrid_pk", "Boltz-2 Hybrid pK", true, "pK", eval_points, |p| p.hybrid_pk) {
        methods.push(m);
    }
    if let Some(m) = evaluate_single_method("hybrid_s_rank", "Boltz-2 Hybrid S_rank", true, "S_rank", eval_points, |p| p.hybrid_s_rank) {
        methods.push(m);
    }
    if let Some(m) = evaluate_single_method("boltz2_top1_pk", "Boltz-2 Standard Top-1 pK", true, "pK", eval_points, |p| p.boltz2_top1_pk) {
        methods.push(m);
    }
    if let Some(m) = evaluate_single_method("binder_probability", "Boltz-2 Binder Prob P_bind", true, "prob", eval_points, |p| p.binder_probability) {
        methods.push(m);
    }
    if let Some(m) = evaluate_single_method("cnn_affinity_pk", "GNINA 3-CNN Affinity pK", true, "pK", eval_points, |p| p.cnn_affinity_pk) {
        methods.push(m);
    }
    if let Some(m) = evaluate_single_method("native_score_kcal", "Native Docking Score (lower is better)", false, "engine score", eval_points, |p| p.native_score_kcal) {
        methods.push(m);
    }

    let primary_method_id = methods
        .first()
        .map(|m| m.method_id.clone())
        .unwrap_or_else(|| "hybrid_pk".to_string());

    let provenance_tier = req
        .provenance_tier
        .as_deref()
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| matches!(s.as_str(), "LIVE" | "REFERENCE" | "ILLUSTRATIVE"));

    Ok(AffinityValidationReport {
        source_label: source_parts.join("+"),
        total_predictions,
        total_experimental,
        matched_count: if req.paired_common_only {
            common_n_matched
        } else {
            points.len()
        },
        unmatched_compounds,
        active_cutoff_pk: req.active_cutoff_pk,
        primary_method_id,
        duplicate_experimental_keys,
        duplicate_compound_ids,
        common_n_matched,
        used_value_column: lookup.used_value_column,
        used_unit_summary: lookup.used_unit_summary,
        used_endpoint_family: lookup.used_endpoint_family,
        detected_endpoint_families: lookup.detected_endpoint_families,
        skipped_rows_count: lookup.skipped_rows_count,
        censored_rows_count: lookup.censored_rows_count,
        skipped_row_samples: lookup.skipped_row_samples,
        warnings,
        provenance_tier,
        methods,
        points,
    })
}

/// Helper used internally by tests & callers that validate against explicit `HashMap` / `BatchDockingReport`.
#[allow(dead_code)]
pub(crate) fn _normalize_lookup(map: &HashMap<String, f64>, raw: &str) -> Option<f64> {
    map.get(&canonical_compound_key(raw)).copied()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unit_conversions_and_rank_stats_are_exact() {
        assert!((convert_to_pk(10.0, ExperimentalActivityUnit::KiNm).unwrap() - 8.0).abs() < 1e-12);
        assert!((convert_to_pk(1.0, ExperimentalActivityUnit::Ic50Um).unwrap() - 6.0).abs() < 1e-12);
        let dg_pk = convert_to_pk(-9.551, ExperimentalActivityUnit::DeltaGKcalMol).unwrap();
        assert!((dg_pk - 7.0).abs() < 0.01);

        let x = [1.0, 2.0, 2.0, 4.0, 5.0];
        let y = [2.0, 3.0, 3.0, 5.0, 6.0];
        assert!((spearman_rho(&x, &y).unwrap() - 1.0).abs() < 1e-12);
        assert!((kendall_tau_b(&x, &y).unwrap() - 1.0).abs() < 1e-12);

        let (auc, np, nn) = roc_auc(&[0.9, 0.8, 0.2, 0.1], &[true, true, false, false]).unwrap();
        assert_eq!((np, nn), (2, 2));
        assert!((auc - 1.0).abs() < 1e-12);
        let ef50 = enrichment_factor(&[0.9, 0.8, 0.2, 0.1], &[true, true, false, false], 0.5).unwrap();
        assert!((ef50 - 2.0).abs() < 1e-12);
    }

    #[test]
    fn csv_and_sdf_experimental_parsers_handle_chembl_and_sdf_tags() {
        let csv = "\u{feff}molecule_chembl_id,standard_value,standard_units\nCHEMBL1,10,nM\nCHEMBL2,1.0,uM\n";
        let rows = parse_experimental_csv(csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(rows.len(), 2);
        assert_eq!(rows[0].0, "CHEMBL1");
        assert!((rows[0].1 - 8.0).abs() < 1e-12);
        assert!((rows[1].1 - 6.0).abs() < 1e-12);

        let sdf = "MOL_A\n  Mrv\n\n  0  0  0\nM  END\n> <pKi>\n8.75\n\n$$$$\nMOL_B\n\n\n  0  0  0\nM  END\n> <Ki_nM>\n100\n\n$$$$\n";
        let sdf_rows = parse_experimental_sdf(sdf, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(sdf_rows.len(), 2);
        assert_eq!(sdf_rows[0].0, "MOL_A");
        assert!((sdf_rows[0].1 - 8.75).abs() < 1e-12);
        assert_eq!(sdf_rows[1].0, "MOL_B");
        assert!((sdf_rows[1].1 - 7.0).abs() < 1e-12);
    }

    #[test]
    fn scipy_and_sklearn_golden_reference_vectors_match_to_1e9() {
        let exp = [5.1, 6.2, 6.2, 7.4, 8.1, 8.1, 9.0, 9.5];
        let pred = [5.3, 6.0, 6.4, 7.1, 8.3, 7.8, 8.3, 9.2];
        let actives = [false, false, false, false, true, true, true, true];

        let (r, _, _, _) = pearson_and_ols(&exp, &pred);
        let rho = spearman_rho(&exp, &pred).unwrap();
        let tau = kendall_tau_b(&exp, &pred).unwrap();
        let (auc, _, _) = roc_auc(&pred, &actives).unwrap();

        assert!((r.unwrap() - 0.9823487243485444).abs() < 1e-9);
        assert!((rho - 0.9757754965005868).abs() < 1e-9);
        assert!((tau - 0.9435641951204965).abs() < 1e-9);
        assert!((auc - 1.0).abs() < 1e-12);

        // Interleaved ROC with tied score 0.7 -> exact 0.875
        let (auc_tie, _, _) = roc_auc(&[0.9, 0.7, 0.7, 0.4], &[true, false, true, false]).unwrap();
        assert!((auc_tie - 0.875).abs() < 1e-12);

        // Duplicate experimental keys average cleanly and record duplicate diagnostics
        let req = AffinityValidationRequest {
            experimental_csv: Some(
                "compound_id,pK\nCPD_1,8.0\ncpd_1.sdf,9.0\nCPD_2,6.0\n".to_string(),
            ),
            ..Default::default()
        };
        let lookup = collect_experimental_map(&req).unwrap();
        assert_eq!(lookup.total_raw, 3);
        assert_eq!(lookup.dup_count, 1);
        assert_eq!(lookup.dup_ids.len(), 1);
        assert!((lookup.map.get("cpd_1").unwrap().1 - 8.5).abs() < 1e-12);
    }

    #[test]
    fn ks21_pasted_sdf_equals_uploaded_sdf_and_csv_with_bom_and_crlf() {
        let sdf_raw = "\u{feff}LIG_ALPHA\r\n  KITE    3D\r\n\r\n  1  0  0  0  0  0  0  0  0  0999 V2000\r\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\r\nM  END\r\n> <pKi>\r\n8.90\r\n\r\n$$$$\r\nLIG_BETA\r\n  KITE    3D\r\n\r\n  1  0  0  0  0  0  0  0  0  0999 V2000\r\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\r\nM  END\r\n> <Ki_nM>\r\n100\r\n\r\n$$$$\r\nLIG_GAMMA\r\n  KITE    3D\r\n\r\n  1  0  0  0  0  0  0  0  0  0999 V2000\r\n    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0\r\nM  END\r\n> <Ki_uM>\r\n10.0\r\n\r\n$$$$\r\n";
        let csv_raw = "compound_id,pK\r\nLIG_ALPHA,8.90\r\nLIG_BETA,7.00\r\nLIG_GAMMA,5.00\r\n";

        assert!(looks_like_sdf_text(sdf_raw));
        assert!(!looks_like_sdf_text(csv_raw));

        let pasted_rows =
            parse_experimental_csv(sdf_raw, ExperimentalActivityUnit::Pk).expect("pasted SDF parses via CSV entry");
        let uploaded_rows =
            parse_experimental_sdf(sdf_raw, ExperimentalActivityUnit::Pk).expect("uploaded SDF parses");
        let csv_rows =
            parse_experimental_csv(csv_raw, ExperimentalActivityUnit::Pk).expect("CSV parses");

        assert_eq!(pasted_rows.len(), 3);
        assert_eq!(uploaded_rows.len(), 3);
        assert_eq!(csv_rows.len(), 3);
        for i in 0..3 {
            assert_eq!(pasted_rows[i].0, uploaded_rows[i].0);
            assert_eq!(pasted_rows[i].0, csv_rows[i].0);
            assert!((pasted_rows[i].1 - uploaded_rows[i].1).abs() < 1e-12);
            assert!((pasted_rows[i].1 - csv_rows[i].1).abs() < 1e-12);
        }

        // Compare all 8 metrics across identical 3-point inputs
        let make_points = |rows: &[(String, f64)]| -> Vec<AffinityValidationPoint> {
            let preds = [8.55_f64, 7.20_f64, 5.45_f64];
            rows.iter()
                .enumerate()
                .map(|(idx, (id, exp))| AffinityValidationPoint {
                    compound_id: id.clone(),
                    ligand_id: Some(id.clone()),
                    run_id: Some((idx as u32) + 1),
                    pose_id: Some(1),
                    experimental_pk: *exp,
                    is_active: *exp >= 7.0,
                    hybrid_pk: Some(preds[idx]),
                    hybrid_s_rank: None,
                    boltz2_top1_pk: None,
                    boltz2_s_rank: None,
                    binder_probability: None,
                    cnn_affinity_pk: None,
                    cnn_score: None,
                    native_score_kcal: None,
                    head1: None,
                    head2: None,
                    prob1: None,
                    prob2: None,
                    rmsd_to_anchor_a: None,
                    decoy_inflation_suppressed: None,
                    distant_rescue_credit: None,
                    source_engine: None,
                    pose_format: None,
                    msa_source: None,
                    n_msa: None,
                })
                .collect()
        };

        let s_pasted = evaluate_single_method("hybrid_pk", "Boltz-2 Hybrid pK", true, "pK", &make_points(&pasted_rows), |p| p.hybrid_pk).unwrap();
        let s_uploaded = evaluate_single_method("hybrid_pk", "Boltz-2 Hybrid pK", true, "pK", &make_points(&uploaded_rows), |p| p.hybrid_pk).unwrap();
        let s_csv = evaluate_single_method("hybrid_pk", "Boltz-2 Hybrid pK", true, "pK", &make_points(&csv_rows), |p| p.hybrid_pk).unwrap();

        for other in [&s_uploaded, &s_csv] {
            assert!((s_pasted.spearman_rho.unwrap() - other.spearman_rho.unwrap()).abs() < 1e-12);
            assert!((s_pasted.pearson_r.unwrap() - other.pearson_r.unwrap()).abs() < 1e-12);
            assert!((s_pasted.kendall_tau_b.unwrap() - other.kendall_tau_b.unwrap()).abs() < 1e-12);
            assert!((s_pasted.rmse_pk.unwrap() - other.rmse_pk.unwrap()).abs() < 1e-12);
            assert!((s_pasted.mae_pk.unwrap() - other.mae_pk.unwrap()).abs() < 1e-12);
            assert!((s_pasted.roc_auc.unwrap() - other.roc_auc.unwrap()).abs() < 1e-12);
            assert!((s_pasted.ef_5pct.unwrap() - other.ef_5pct.unwrap()).abs() < 1e-12);
            assert!((s_pasted.ef_10pct.unwrap() - other.ef_10pct.unwrap()).abs() < 1e-12);
        }
    }

    #[test]
    fn ks21_edge_cases_never_fabricate_zero_stats_and_reject_invalid_values() {
        let mk_pt = |id: &str, exp: f64, pred: f64, active: bool| AffinityValidationPoint {
            compound_id: id.to_string(),
            ligand_id: Some(id.to_string()),
            run_id: Some(1),
            pose_id: Some(1),
            experimental_pk: exp,
            is_active: active,
            hybrid_pk: Some(pred),
            hybrid_s_rank: None,
            boltz2_top1_pk: None,
            boltz2_s_rank: None,
            binder_probability: None,
            cnn_affinity_pk: None,
            cnn_score: None,
            native_score_kcal: None,
            head1: None,
            head2: None,
            prob1: None,
            prob2: None,
            rmsd_to_anchor_a: None,
            decoy_inflation_suppressed: None,
            distant_rescue_credit: None,
            source_engine: None,
            pose_format: None,
            msa_source: None,
            n_msa: None,
        };

        // N = 1: RMSE/MAE exact, correlation/ROC/EF must stay None (never fake 0.0)
        let n1 = evaluate_single_method("hybrid_pk", "Hybrid", true, "pK", &[mk_pt("A", 8.0, 7.5, true)], |p| p.hybrid_pk).unwrap();
        assert_eq!(n1.n_matched, 1);
        assert!((n1.rmse_pk.unwrap() - 0.5).abs() < 1e-12);
        assert!((n1.mae_pk.unwrap() - 0.5).abs() < 1e-12);
        assert!(n1.spearman_rho.is_none());
        assert!(n1.pearson_r.is_none());
        assert!(n1.kendall_tau_b.is_none());
        assert!(n1.roc_auc.is_none());
        assert!(n1.ef_5pct.is_none());
        assert!(n1.ef_10pct.is_none());

        // N = 2: Pearson/Spearman/Kendall defined, ROC-AUC defined when mixed active/inactive
        let n2 = evaluate_single_method(
            "hybrid_pk",
            "Hybrid",
            true,
            "pK",
            &[mk_pt("A", 8.0, 8.2, true), mk_pt("B", 5.0, 5.1, false)],
            |p| p.hybrid_pk,
        )
        .unwrap();
        assert_eq!(n2.n_matched, 2);
        assert!((n2.spearman_rho.unwrap() - 1.0).abs() < 1e-12);
        assert!((n2.pearson_r.unwrap() - 1.0).abs() < 1e-12);
        assert!((n2.kendall_tau_b.unwrap() - 1.0).abs() < 1e-12);
        assert!((n2.roc_auc.unwrap() - 1.0).abs() < 1e-12);

        // Constant predictions: correlations must be None (undefined zero variance), NOT 0.0
        let const_pts = [
            mk_pt("A", 8.5, 7.0, true),
            mk_pt("B", 7.2, 7.0, true),
            mk_pt("C", 5.1, 7.0, false),
        ];
        let const_stats = evaluate_single_method("hybrid_pk", "Hybrid", true, "pK", &const_pts, |p| p.hybrid_pk).unwrap();
        assert!(const_stats.spearman_rho.is_none());
        assert!(const_stats.pearson_r.is_none());
        assert!(const_stats.kendall_tau_b.is_none());
        assert!((const_stats.roc_auc.unwrap() - 0.5).abs() < 1e-12);

        // All active -> ROC-AUC is None (single class), EF is 1.0
        let all_active = [
            mk_pt("A", 9.0, 8.8, true),
            mk_pt("B", 8.0, 7.9, true),
            mk_pt("C", 7.5, 7.2, true),
        ];
        let aa = evaluate_single_method("hybrid_pk", "Hybrid", true, "pK", &all_active, |p| p.hybrid_pk).unwrap();
        assert!(aa.roc_auc.is_none());
        assert_eq!(aa.n_actives, 3);
        assert_eq!(aa.n_inactives, 0);

        // All inactive -> ROC-AUC and EF must both be None
        let all_inactive = [
            mk_pt("A", 6.0, 6.2, false),
            mk_pt("B", 5.0, 5.1, false),
            mk_pt("C", 4.0, 4.2, false),
        ];
        let ai = evaluate_single_method("hybrid_pk", "Hybrid", true, "pK", &all_inactive, |p| p.hybrid_pk).unwrap();
        assert!(ai.roc_auc.is_none());
        assert!(ai.ef_5pct.is_none());
        assert!(ai.ef_10pct.is_none());

        // Invalid numeric values & non-positive concentration rejected cleanly
        assert!(parse_experimental_csv("compound_id,pK\nCPD_1,not_a_number\n", ExperimentalActivityUnit::Pk).is_err());
        assert!(parse_experimental_csv("compound_id,Ki_nM\nCPD_1,-5.0\n", ExperimentalActivityUnit::KiNm).is_err());
        assert!(parse_experimental_csv("compound_id,Ki_nM\nCPD_1,0\n", ExperimentalActivityUnit::KiNm).is_err());
        assert!(parse_experimental_sdf(
            "BAD_MOL\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n> <pK>\nNaN\n\n$$$$\n",
            ExperimentalActivityUnit::Pk
        )
        .is_err());
    }

    #[test]
    fn ks30_chembl_pchembl_value_never_double_converts_and_warns_on_conflict() {
        let bench0 = "compound_id,pChEMBL Value,Standard Value,Standard Units\nTest1,9,1,nM\nTest2,8,10,nM\nTest3,7,100,nM\n";
        let bench3 = "compound_id,pKi\nTest1,9\nTest2,8\nTest3,7\n";
        let parsed0 = parse_experimental_csv_detailed(bench0, ExperimentalActivityUnit::Pk).unwrap();
        let parsed3 = parse_experimental_csv_detailed(bench3, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(parsed0.rows.len(), 3);
        assert_eq!(parsed0.used_value_column.as_deref(), Some("pChEMBL Value"));
        assert!(parsed0.used_unit_summary.as_deref().unwrap_or("").contains("Standard Units"));
        assert!(parsed0.warnings.is_empty());
        for i in 0..3 {
            assert_eq!(parsed0.rows[i].0, parsed3.rows[i].0);
            assert!(
                (parsed0.rows[i].1 - parsed3.rows[i].1).abs() < 1e-12,
                "bench0 row {i}={} must equal bench3 row {i}={}",
                parsed0.rows[i].1,
                parsed3.rows[i].1
            );
        }

        // Verify Spearman rho preserves +0.500 (NOT flipped -0.500 from double conversion)
        let pred = [6.278, 6.293, 6.202];
        let exp0: Vec<f64> = parsed0.rows.iter().map(|r| r.1).collect();
        let exp3: Vec<f64> = parsed3.rows.iter().map(|r| r.1).collect();
        assert!((spearman_rho(&exp0, &pred).unwrap() - 0.5).abs() < 1e-12);
        assert!((spearman_rho(&exp3, &pred).unwrap() - 0.5).abs() < 1e-12);

        // Conflicting Standard Value vs pChEMBL Value emits warning while keeping pChEMBL Value
        let conflicting = "compound_id,pChEMBL Value,Standard Value,Standard Units\nTest1,9,1000,nM\n";
        let parsed_conflict = parse_experimental_csv_detailed(conflicting, ExperimentalActivityUnit::Pk).unwrap();
        assert!((parsed_conflict.rows[0].1 - 9.0).abs() < 1e-12);
        assert!(!parsed_conflict.warnings.is_empty());

        // Single logarithmic column directly paired with non-pK unit column MUST fail cleanly
        let bad_pair = "compound_id,pKi,unit\nTest1,9,nM\n";
        assert!(parse_experimental_csv_detailed(bad_pair, ExperimentalActivityUnit::Pk).is_err());
    }

    #[test]
    fn ks31_unit_headers_pm_mm_molar_unicode_sdf_censored_and_rejections() {
        let equivalent_csvs = [
            "compound_id,pKi\nTest1,9\nTest2,8\nTest3,7\n",
            "compound_id,Ki_nM\nTest1,1\nTest2,10\nTest3,100\n",
            "compound_id,Ki (nM)\nTest1,1\nTest2,10\nTest3,100\n",
            "compound_id,Ki [nM]\nTest1,1\nTest2,10\nTest3,100\n",
            "compound_id,value,unit\nTest1,1000,pM\nTest2,10000,pM\nTest3,100000,pM\n",
            "compound_id,Kd [pM]\nTest1,1000\nTest2,10000\nTest3,100000\n",
            "compound_id,IC50 (uM)\nTest1,0.001\nTest2,0.01\nTest3,0.1\n",
            "compound_id,IC50 (\u{00b5}M)\nTest1,0.001\nTest2,0.01\nTest3,0.1\n",
            "compound_id,IC50 (\u{03bc}M)\nTest1,0.001\nTest2,0.01\nTest3,0.1\n",
            "compound_id,EC50 (mM)\nTest1,0.000001\nTest2,0.00001\nTest3,0.0001\n",
            "compound_id,Ki (M)\nTest1,1e-9\nTest2,1e-8\nTest3,1e-7\n",
        ];
        for csv in equivalent_csvs {
            let rows = parse_experimental_csv(csv, ExperimentalActivityUnit::Pk)
                .unwrap_or_else(|e| panic!("failed on {csv:?}: {e}"));
            assert_eq!(rows.len(), 3, "csv={csv:?}");
            assert!((rows[0].1 - 9.0).abs() < 1e-9, "row0 csv={csv:?} got {}", rows[0].1);
            assert!((rows[1].1 - 8.0).abs() < 1e-9, "row1 csv={csv:?} got {}", rows[1].1);
            assert!((rows[2].1 - 7.0).abs() < 1e-9, "row2 csv={csv:?} got {}", rows[2].1);
        }

        // SDF parenthesized/bracketed/pM tags within the same endpoint family parse identically across units
        let sdf = "Test1\n  KITE\n\n  0  0  0\nM  END\n> <Ki (nM)>\n1\n\n$$$$\nTest2\n  KITE\n\n  0  0  0\nM  END\n> <Ki [pM]>\n10000\n\n$$$$\nTest3\n  KITE\n\n  0  0  0\nM  END\n> <Ki (\u{00b5}M)>\n0.1\n\n$$$$\n";
        let sdf_rows = parse_experimental_sdf(sdf, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(sdf_rows.len(), 3);
        assert!((sdf_rows[0].1 - 9.0).abs() < 1e-9);
        assert!((sdf_rows[1].1 - 8.0).abs() < 1e-9);
        assert!((sdf_rows[2].1 - 7.0).abs() < 1e-9);

        // Censored value (`<10`) reports skipped count, censored count, sample ID, and warning
        let bench2 = "compound_id,Ki_nM\nTest1,1\nTest2,<10\nTest3,100\n";
        let parsed2 = parse_experimental_csv_detailed(bench2, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(parsed2.rows.len(), 2);
        assert_eq!(parsed2.skipped_rows_count, 1);
        assert_eq!(parsed2.censored_rows_count, 1);
        assert!(parsed2.skipped_row_samples.iter().any(|s| s.contains("Test2") && s.contains("<10")));
        assert!(!parsed2.warnings.is_empty());

        // Explicit unrecognized units MUST fail (never silently treated as pK!)
        assert!(parse_experimental_csv("compound_id,value,unit\nTest1,50,%\n", ExperimentalActivityUnit::Pk).is_err());
        assert!(parse_experimental_csv("compound_id,value,unit\nTest1,10,ug/mL\n", ExperimentalActivityUnit::Pk).is_err());
        assert!(parse_experimental_csv("compound_id,value,unit\nTest1,10,foo\n", ExperimentalActivityUnit::Pk).is_err());
        assert!(parse_experimental_csv("compound_id,Ki (foo)\nTest1,10\n", ExperimentalActivityUnit::Pk).is_err());
        assert!(parse_experimental_csv("compound_id,IC50 [%]\nTest1,50\n", ExperimentalActivityUnit::Pk).is_err());
        // Conflicting header vs row unit MUST fail
        assert!(parse_experimental_csv("compound_id,Ki (nM),unit\nTest1,10,uM\n", ExperimentalActivityUnit::Pk).is_err());
        // Unitless column still uses requested default_unit
        let unitless = parse_experimental_csv("compound_id,value\nTest1,10\n", ExperimentalActivityUnit::KiNm).unwrap();
        assert!((unitless[0].1 - 8.0).abs() < 1e-9);
        // 10,000 unrelated rows + 3 matched rows parse cleanly & quickly
        let mut big = String::from("compound_id,Ki (nM)\n");
        for i in 0..10_000 {
            big.push_str(&format!("UNREL_{i},50\n"));
        }
        big.push_str("Test1,1\nTest2,10\nTest3,100\n");
        let big_rows = parse_experimental_csv(&big, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(big_rows.len(), 10_003);
    }

    #[test]
    fn ks34_relation_censoring_across_csv_tsv_and_sdf() {
        let case0_csv = "compound_id,pKi,Relation\nTest1,9,=\nTest2,8,>\nTest3,7,=\n";
        let case1_csv = "compound_id,pKi\nTest1,9\nTest2,>8\nTest3,7\n";
        let bounds_csv = "compound_id,Standard Value,Standard Units,Standard Relation\nTest1,1,nM,=\nTest2,10,nM,<\nTest3,100,nM,=\n";
        let bounds_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Value>\n1\n\n>  <Standard Units>\nnM\n\n>  <Standard Relation>\n=\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Value>\n10\n\n>  <Standard Units>\nnM\n\n>  <Standard Relation>\n<\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Value>\n100\n\n>  <Standard Units>\nnM\n\n>  <Standard Relation>\n=\n\n$$$$\n"
        );

        let pred_map = |id: &str| match id {
            "Test1" => 6.278,
            "Test2" => 6.293,
            "Test3" => 6.202,
            _ => unreachable!(),
        };

        for (label, input, is_sdf) in [
            ("case0.csv", case0_csv, false),
            ("case1.csv", case1_csv, false),
            ("bounds.csv", bounds_csv, false),
            ("bounds.sdf (csv entry)", bounds_sdf, false),
            ("bounds.sdf (sdf entry)", bounds_sdf, true),
        ] {
            let parsed = if is_sdf {
                parse_experimental_sdf_detailed(input, ExperimentalActivityUnit::Pk)
            } else {
                parse_experimental_csv_detailed(input, ExperimentalActivityUnit::Pk)
            }
            .unwrap_or_else(|e| panic!("KS-34 failed parsing {label}: {e}"));

            assert_eq!(parsed.rows.len(), 2, "{label}: only Test1 and Test3 must remain");
            assert_eq!(parsed.rows[0].0, "Test1", "{label}");
            assert!((parsed.rows[0].1 - 9.0).abs() < 1e-9, "{label}");
            assert_eq!(parsed.rows[1].0, "Test3", "{label}");
            assert!((parsed.rows[1].1 - 7.0).abs() < 1e-9, "{label}");
            assert_eq!(parsed.skipped_rows_count, 1, "{label}: Test2 skipped exactly once");
            assert_eq!(parsed.censored_rows_count, 1, "{label}: Test2 censored exactly once");
            assert!(
                parsed.skipped_row_samples.iter().any(|s| s.contains("Test2")),
                "{label}: sample must cite Test2: {:?}",
                parsed.skipped_row_samples
            );
            let exp: Vec<f64> = parsed.rows.iter().map(|r| r.1).collect();
            let pred: Vec<f64> = parsed.rows.iter().map(|r| pred_map(&r.0)).collect();
            assert!((spearman_rho(&exp, &pred).unwrap() - 1.0).abs() < 1e-12, "{label}");
        }

        // Control: explicit equality on all 3 rows keeps all 3 and yields Spearman +0.500
        let eq_csv = "compound_id,pKi,Relation\nTest1,9,=\nTest2,8,=\nTest3,7,=\n";
        let eq_parsed = parse_experimental_csv_detailed(eq_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(eq_parsed.rows.len(), 3);
        assert_eq!(eq_parsed.skipped_rows_count, 0);
        let eq_exp: Vec<f64> = eq_parsed.rows.iter().map(|r| r.1).collect();
        let eq_pred: Vec<f64> = eq_parsed.rows.iter().map(|r| pred_map(&r.0)).collect();
        assert!((spearman_rho(&eq_exp, &eq_pred).unwrap() - 0.5).abs() < 1e-12);

        // Unicode ≤ / ≥, <= / >=, BOM + TSV, and double-marked censoring (no double skip count!)
        let unicode_tsv = "\u{feff}compound_id\tpKd\tRelation\nT1\t9\t=\nT2\t\u{2265}8\t=\nT3\t7\t\u{2264}\nT4\t>6\t>\nT5\t5\t\n";
        let u_parsed = parse_experimental_csv_detailed(unicode_tsv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(u_parsed.rows.len(), 2, "only T1 and T5 exact");
        assert_eq!(u_parsed.skipped_rows_count, 3, "T2, T3, T4 each counted once");
        assert_eq!(u_parsed.censored_rows_count, 3);

        // Conflicting inline vs separate relation and unknown relation token are never silently exact
        let conflict_csv = "compound_id,pKi,Relation\nT1,9,=\nT2,>8,<\nT3,7,approx\n";
        let c_parsed = parse_experimental_csv_detailed(conflict_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(c_parsed.rows.len(), 1);
        assert_eq!(c_parsed.rows[0].0, "T1");
        assert_eq!(c_parsed.skipped_rows_count, 2);

        // SDF: reversed tag order, unrelated numeric tags, record-boundary reset, no fallback on censored primary tag
        let sdf_complex = concat!(
            "R1\n  KITE\n\n  0  0  0\nM  END\n> <Standard Relation>\n<\n\n> <Plate_Number>\n99\n\n> <Standard Units>\nnM\n\n> <Standard Value>\n10\n\n$$$$\n",
            "R2\n  KITE\n\n  0  0  0\nM  END\n> <Plate_Number>\n100\n\n> <Standard Units>\nnM\n\n> <Standard Value>\n1\n\n$$$$\n"
        );
        let sc = parse_experimental_sdf_detailed(sdf_complex, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(sc.rows.len(), 1, "R1 censored (no Plate_Number fallback), R2 clean after boundary reset");
        assert_eq!(sc.rows[0].0, "R2");
        assert!((sc.rows[0].1 - 9.0).abs() < 1e-9);
        assert_eq!(sc.skipped_rows_count, 1);

        // Relation scoped to an independent measurement does NOT leak onto pKi
        let scoped_csv = "compound_id,pKi,IC50 (nM),IC50_Relation\nT1,9,1,=\nT2,8,10,<\n";
        let sp = parse_experimental_csv_detailed(scoped_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(sp.rows.len(), 2, "IC50_Relation belongs to IC50, not pKi");

        // Multi-tag SDF with ambiguous generic `<Relation> >` across two independent activity tags is NEVER silently exact
        let ambig_sdf = concat!(
            "A1\n  KITE\n\n  0  0  0\nM  END\n> <pKi>\n9\n\n> <IC50 (nM)>\n10\n\n> <Relation>\n=\n\n$$$$\n",
            "A2\n  KITE\n\n  0  0  0\nM  END\n> <pKi>\n8\n\n> <IC50 (nM)>\n10\n\n> <Relation>\n>\n\n$$$$\n"
        );
        let amb = parse_experimental_sdf_detailed(ambig_sdf, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(amb.rows.len(), 1, "A2 must not be silently accepted as exact under ambiguous generic <Relation>");
        assert_eq!(amb.rows[0].0, "A1");
        assert_eq!(amb.skipped_rows_count, 1);

        // SDF with `>`, `>=`, and inline `>10` tag values (regression: value starting with `>` must not be mistaken for a new SD header!)
        let sdf_gt = concat!(
            "G1\n  KITE\n\n  0  0  0\nM  END\n> <pKi>\n9\n\n> <Relation>\n=\n\n$$$$\n",
            "G2\n  KITE\n\n  0  0  0\nM  END\n> <pKi>\n8\n\n> <Relation>\n>\n\n$$$$\n",
            "G3\n  KITE\n\n  0  0  0\nM  END\n> <pKi>\n>7.5\n\n$$$$\n",
            "G4\n  KITE\n\n  0  0  0\nM  END\n> <pKi>\n7\n\n> <Relation>\n>=\n\n$$$$\n"
        );
        let sgt = parse_experimental_sdf_detailed(sdf_gt, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(sgt.rows.len(), 1, "only G1 exact; G2 (>), G3 (>7.5), G4 (>=) must all be censored");
        assert_eq!(sgt.rows[0].0, "G1");
        assert_eq!(sgt.censored_rows_count, 3);

        // All-censored input fails cleanly so UI clears previous stats
        let all_censored = "compound_id,pKi,Relation\nT1,9,>\nT2,8,<\n";
        assert!(parse_experimental_csv_detailed(all_censored, ExperimentalActivityUnit::Pk).is_err());
    }

    #[test]
    fn ks35_rejects_non_activity_metadata_columns_and_tags() {
        // Codex case2.csv: Plate_Number and operator must NEVER become pK!
        let case2_csv = "compound_id,Plate_Number,operator\nTest1,1,A\nTest2,2,B\nTest3,3,C\n";
        let err = parse_experimental_csv_detailed(case2_csv, ExperimentalActivityUnit::Pk)
            .expect_err("Plate_Number must be rejected instead of treated as pK");
        assert!(
            err.to_string().to_ascii_lowercase().contains("activity"),
            "error should guide user on supported activity headers: {err}"
        );

        // Equivalent TSV with metadata-only columns
        let case2_tsv = "compound_id\tPlate_Number\toperator\nTest1\t1\tA\nTest2\t2\tB\n";
        assert!(parse_experimental_csv_detailed(case2_tsv, ExperimentalActivityUnit::Pk).is_err());

        // Reordered columns with numeric compound IDs & unknown numeric metadata
        let meta_reordered = "Plate_Number,compound_id,Batch_No,Year\n1,1001,7,2026\n2,1002,8,2026\n";
        assert!(parse_experimental_csv_detailed(meta_reordered, ExperimentalActivityUnit::Pk).is_err());

        // Reordered columns WITH valid activity column still succeeds
        let valid_reordered = "Plate_Number,compound_id,pKi,operator\n1,1001,9.0,A\n2,1002,7.5,B\n";
        let ok = parse_experimental_csv_detailed(valid_reordered, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(ok.rows.len(), 2);
        assert_eq!(ok.rows[0].0, "1001");
        assert!((ok.rows[0].1 - 9.0).abs() < 1e-9);
        assert_eq!(ok.used_value_column.as_deref(), Some("pKi"));

        // Metadata-only SDF must fail cleanly instead of silent empty Ok
        let meta_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0\nM  END\n> <Plate_Number>\n1\n\n> <operator>\nA\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0\nM  END\n> <Plate_Number>\n2\n\n> <operator>\nB\n\n$$$$\n"
        );
        assert!(parse_experimental_sdf_detailed(meta_sdf, ExperimentalActivityUnit::Pk).is_err());

        // Competing same-tier activity headers (e.g. pKi + pIC50) rejected instead of silently picking one
        let ambiguous_csv = "compound_id,pKi,pIC50\nTest1,9.0,8.2\nTest2,8.0,7.1\n";
        assert!(parse_experimental_csv_detailed(ambiguous_csv, ExperimentalActivityUnit::Pk).is_err());

        // Ambiguous headerless 3-column non-unit input rejected
        let bad_headerless = "Test1,1,A\nTest2,2,B\n";
        assert!(parse_experimental_csv_detailed(bad_headerless, ExperimentalActivityUnit::Pk).is_err());

        // 2-column headerless (compound_id, activity) remains supported
        let ok_headerless = "Test1,9.0\nTest2,7.0\n";
        let hl = parse_experimental_csv_detailed(ok_headerless, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(hl.rows.len(), 2);
    }

    #[test]
    fn ks37_rejects_unit_bearing_experimental_condition_headers_and_tags() {
        let non_activity_inputs = [
            ("protein.csv", "compound_id,Protein concentration (nM)\nTest1,1\nTest2,10\nTest3,100\n"),
            ("substrate.csv", "compound_id,Substrate (nM)\nTest1,1\nTest2,10\nTest3,100\n"),
            ("dose.csv", "compound_id,Dose (uM)\nTest1,1\nTest2,10\nTest3,100\n"),
            ("stock.csv", "compound_id,Stock concentration (uM)\nTest1,1\nTest2,10\nTest3,100\n"),
            ("custom_brackets.csv", "compound_id,Buffer_NaCl [mM]\nTest1,10\nTest2,50\n"),
            ("custom_underscore.csv", "compound_id,Enzyme_nM\nTest1,5\nTest2,25\n"),
            ("custom_conc.csv", "compound_id,Assay concentration (uM)\nTest1,1\nTest2,10\n"),
        ];
        for (label, csv) in non_activity_inputs {
            let err = parse_experimental_csv_detailed(csv, ExperimentalActivityUnit::Pk)
                .expect_err(&format!("KS-37: {label} must NOT be promoted to experimental activity"));
            assert!(
                err.to_string().to_ascii_lowercase().contains("activity"),
                "{label} error should explain missing recognized activity column: {err}"
            );
        }

        let stocks_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Stock concentration (uM)>\n1\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Stock concentration (uM)>\n10\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Stock concentration (uM)>\n100\n\n$$$$\n"
        );
        assert!(
            parse_experimental_sdf_detailed(stocks_sdf, ExperimentalActivityUnit::Pk).is_err(),
            "KS-37: stocks.sdf must be rejected"
        );
        assert!(
            parse_experimental_csv_detailed(stocks_sdf, ExperimentalActivityUnit::Pk).is_err(),
            "KS-37: pasted stocks.sdf must be rejected"
        );

        // When valid Ki (nM) and Protein concentration (nM) coexist, ONLY Ki (nM) is selected
        let coexisting = "compound_id,Protein concentration (nM),Ki (nM),Incubation (min)\nTest1,50,1,30\nTest2,50,10,30\nTest3,50,100,30\n";
        let ok = parse_experimental_csv_detailed(coexisting, ExperimentalActivityUnit::Pk)
            .expect("Ki (nM) alongside condition columns must succeed cleanly");
        assert_eq!(ok.used_value_column.as_deref(), Some("Ki (nM)"));
        assert_eq!(ok.rows.len(), 3);
        assert!((ok.rows[0].1 - 9.0).abs() < 1e-9);
        assert!((ok.rows[1].1 - 8.0).abs() < 1e-9);
        assert!((ok.rows[2].1 - 7.0).abs() < 1e-9);
    }

    #[test]
    fn ks38_preserves_blank_tsv_cells_and_rejects_shifted_csv_rows() {
        let control_csv = "note,compound_id,pKi,Plate_Number\nA,Test1,9,1\n,Test2,8,2\nB,Test3,7,3\n";
        let blank_tsv = "note\tcompound_id\tpKi\tPlate_Number\nA\tTest1\t9\t1\n\tTest2\t8\t2\nB\tTest3\t7\t3\n";

        let c_res = parse_experimental_csv_detailed(control_csv, ExperimentalActivityUnit::Pk).unwrap();
        let t_res = parse_experimental_csv_detailed(blank_tsv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(c_res.rows.len(), 3);
        assert_eq!(t_res.rows.len(), 3, "KS-38: blank leading TSV cell must not shift/drop Test2");
        for i in 0..3 {
            assert_eq!(c_res.rows[i].0, t_res.rows[i].0, "row {i} ID mismatch");
            assert!((c_res.rows[i].1 - t_res.rows[i].1).abs() < 1e-12, "row {i} pK mismatch");
        }

        // TSV with leading blank cell AND Relation column must censor Test2 (NOT misread '8' as ID & '>' as value!)
        let rel_tsv = "note\tcompound_id\tpKi\tRelation\nA\tTest1\t9\t=\n\tTest2\t8\t>\nB\tTest3\t7\t=\n";
        let rt = parse_experimental_csv_detailed(rel_tsv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(rt.rows.len(), 2);
        assert_eq!(rt.skipped_rows_count, 1);
        assert_eq!(rt.censored_rows_count, 1, "KS-38: Test2 must be skipped as censored relation '>'");
        assert!(
            rt.skipped_row_samples.iter().any(|s| s.contains("Test2") && s.contains(">")),
            "expected Test2 censored skip, got {:?}",
            rt.skipped_row_samples
        );

        // Leading blank cell on FIRST data row, consecutive blank cells, trailing blank cell, numeric ID, blank ID
        let edge_tsv = "\u{feff}note\tmeta2\tcompound_id\tpKi\tRelation\r\n\t\t1001\t9\t\r\nA\t\t1002\t8\t=\r\nA\tB\t\t7\t=\r\n";
        let et = parse_experimental_csv_detailed(edge_tsv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(et.rows.len(), 2, "1001 and 1002 valid; blank ID row must be skipped");
        assert_eq!(et.rows[0].0, "1001");
        assert_eq!(et.rows[1].0, "1002");
        assert_eq!(et.skipped_rows_count, 1, "blank compound_id row must be accounted as skipped");

        // Malformed extra-column CSV (shift.csv: Test2,8,,> has 4 cells vs 3 headers) MUST NOT swallow '>'
        let shift_csv = "compound_id,pKi,Relation\r\nTest1,9,=\r\nTest2,8,,>\r\nTest3,7,=\r\n";
        let sh = parse_experimental_csv_detailed(shift_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(sh.rows.len(), 2, "KS-38: malformed extra-column row Test2 must be excluded");
        assert_eq!(sh.rows[0].0, "Test1");
        assert_eq!(sh.rows[1].0, "Test3");
        assert_eq!(sh.skipped_rows_count, 1);
        assert!(
            sh.skipped_row_samples.iter().any(|s| s.contains("row 3") && s.contains("Test2")),
            "shift.csv skip must report row 3 and Test2, got {:?}",
            sh.skipped_row_samples
        );
    }

    #[test]
    fn ks40_rejects_mixed_sdf_endpoints_by_default_and_is_order_invariant() {
        let mixed_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <IC50_nM>\n10\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n7\n\n$$$$\n"
        );
        let mixed_rev = concat!(
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n7\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <IC50_nM>\n10\n\n$$$$\n",
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9\n\n$$$$\n"
        );
        let err_fwd = parse_experimental_sdf_detailed(mixed_sdf, ExperimentalActivityUnit::Pk)
            .expect_err("KS-40: mixed pKi + IC50_nM SDF must be rejected by default");
        let err_rev = parse_experimental_sdf_detailed(mixed_rev, ExperimentalActivityUnit::Pk)
            .expect_err("KS-40: reversed mixed SDF must also be rejected by default");
        assert_eq!(err_fwd.to_string(), err_rev.to_string(), "error must be record-order invariant");
        assert!(err_fwd.to_string().contains("Ki") && err_fwd.to_string().contains("IC50"));

        // Same endpoint family (pKi + Ki (nM) + Ki [uM]) MUST remain supported!
        let same_family_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Ki (nM)>\n10\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Ki [uM]>\n0.1\n\n$$$$\n"
        );
        let sf = parse_experimental_sdf_detailed(same_family_sdf, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(sf.rows.len(), 3);
        assert!((sf.rows[0].1 - 9.0).abs() < 1e-9);
        assert!((sf.rows[1].1 - 8.0).abs() < 1e-9);
        assert!((sf.rows[2].1 - 7.0).abs() < 1e-9);

        // Generic pChEMBL Value MUST NOT silently merge with IC50_nM across records
        let pchembl_mixed = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pChEMBL Value>\n9\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <IC50_nM>\n10\n\n$$$$\n"
        );
        assert!(parse_experimental_sdf_detailed(pchembl_mixed, ExperimentalActivityUnit::Pk).is_err());

        // Explicit endpoint selection: Ki keeps ONLY Test1 and Test3; IC50 keeps ONLY Test2 (N=1 -> undefined correlations)
        let ki_only = parse_experimental_sdf_detailed_with_policy(
            mixed_sdf,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(ki_only.rows.len(), 2);
        assert_eq!(ki_only.rows[0].0, "Test1");
        assert_eq!(ki_only.rows[1].0, "Test3");
        assert_eq!(ki_only.skipped_rows_count, 1);
        assert_eq!(ki_only.used_endpoint_family.as_deref(), Some("Ki"));

        let ic50_only = parse_experimental_sdf_detailed_with_policy(
            mixed_sdf,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        )
        .unwrap();
        assert_eq!(ic50_only.rows.len(), 1);
        assert_eq!(ic50_only.rows[0].0, "Test2");
        assert!((ic50_only.rows[0].1 - 8.0).abs() < 1e-9);
        assert_eq!(ic50_only.skipped_rows_count, 2);
        assert_eq!(ic50_only.used_endpoint_family.as_deref(), Some("IC50"));

        // Explicit opt-in mixed merge succeeds ONLY when requested and surfaces warning + provenance
        let explicit_mix = parse_experimental_sdf_detailed_with_policy(
            mixed_sdf,
            ExperimentalActivityUnit::Pk,
            None,
            true,
        )
        .unwrap();
        assert_eq!(explicit_mix.rows.len(), 3);
        assert!(explicit_mix
            .used_endpoint_family
            .as_deref()
            .unwrap_or("")
            .contains("Mixed (explicit opt-in)"));
        assert!(explicit_mix
            .warnings
            .iter()
            .any(|w| w.contains("heterogeneous assay endpoints")));

        // Censored primary tag MUST NOT fall back to secondary endpoint on the same record
        let censored_primary = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9\n\n>  <IC50_nM>\n100\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n>8\n\n>  <IC50_nM>\n10\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n7\n\n>  <IC50_nM>\n1\n\n$$$$\n"
        );
        let cp = parse_experimental_sdf_detailed(censored_primary, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(cp.rows.len(), 2);
        assert_eq!(cp.censored_rows_count, 1);
        assert_eq!(cp.used_endpoint_family.as_deref(), Some("Ki"));
    }

    #[test]
    fn ks42_counts_missing_activity_sdf_record_and_preserves_meta_sdf_error() {
        let lost_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9\n\n>  <Plate_Number>\n1\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Plate_Number>\n2\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n7\n\n>  <Plate_Number>\n3\n\n$$$$\n\n"
        );
        let parsed = parse_experimental_sdf_detailed(lost_sdf, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(parsed.rows.len(), 2);
        assert_eq!(parsed.rows[0].0, "Test1");
        assert_eq!(parsed.rows[1].0, "Test3");
        assert_eq!(parsed.skipped_rows_count, 1, "KS-42: Test2 missing activity must be counted once (trailing empty chunk NOT counted)");
        assert_eq!(parsed.censored_rows_count, 0, "missing activity is NOT censored");
        assert!(
            parsed.skipped_row_samples.iter().any(|s| s.contains("Test2") && s.contains("#2")),
            "expected record #2 (Test2) skip sample, got {:?}",
            parsed.skipped_row_samples
        );
        assert!(!parsed.warnings.is_empty());

        // All-metadata meta.sdf must still return an explicit error
        let meta_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Plate_Number>\n1\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Plate_Number>\n2\n\n$$$$\n"
        );
        let meta_err = parse_experimental_sdf_detailed(meta_sdf, ExperimentalActivityUnit::Pk)
            .expect_err("meta.sdf must fail cleanly");
        assert!(meta_err.to_string().contains("no recognized experimental activity tags"));
    }

    #[test]
    fn ks44_standard_type_resolves_endpoint_family_per_row_and_sdf_record() {
        let std_csv = concat!(
            "compound_id,Standard Type,Standard Value,Standard Units,Standard Relation\n",
            "Test1,Ki,1,nM,=\n",
            "Test2,IC50,10,nM,=\n",
            "Test3,Ki,100,nM,=\n"
        );
        let std_csv_rev = concat!(
            "compound_id,Standard Type,Standard Value,Standard Units,Standard Relation\n",
            "Test3,Ki,100,nM,=\n",
            "Test2,IC50,10,nM,=\n",
            "Test1,Ki,1,nM,=\n"
        );
        let err_fwd = parse_experimental_csv_detailed(std_csv, ExperimentalActivityUnit::Pk)
            .expect_err("KS-44: Auto must reject mixed Standard Type Ki + IC50 in CSV");
        let err_rev = parse_experimental_csv_detailed(std_csv_rev, ExperimentalActivityUnit::Pk)
            .expect_err("KS-44: reversed row order must also reject mixed Standard Type");
        assert_eq!(err_fwd.to_string(), err_rev.to_string());
        assert!(err_fwd.to_string().contains("Ki (2 record(s))"));
        assert!(err_fwd.to_string().contains("IC50 (1 record(s))"));

        let ki_csv = parse_experimental_csv_detailed_with_policy(
            std_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .expect("KS-44: Ki filter must match Test1 and Test3 via Standard Type");
        assert_eq!(ki_csv.rows.len(), 2);
        assert_eq!(ki_csv.rows[0].0, "Test1");
        assert!((ki_csv.rows[0].1 - 9.0).abs() < 1e-9);
        assert_eq!(ki_csv.rows[1].0, "Test3");
        assert!((ki_csv.rows[1].1 - 7.0).abs() < 1e-9);
        assert_eq!(ki_csv.skipped_rows_count, 1);
        assert_eq!(ki_csv.used_endpoint_family.as_deref(), Some("Ki"));

        let ic50_csv = parse_experimental_csv_detailed_with_policy(
            std_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        )
        .expect("KS-44: IC50 filter must match Test2 via Standard Type");
        assert_eq!(ic50_csv.rows.len(), 1);
        assert_eq!(ic50_csv.rows[0].0, "Test2");
        assert!((ic50_csv.rows[0].1 - 8.0).abs() < 1e-9);
        assert_eq!(ic50_csv.skipped_rows_count, 2);
        assert_eq!(ic50_csv.used_endpoint_family.as_deref(), Some("IC50"));

        let mix_csv = parse_experimental_csv_detailed_with_policy(
            std_csv,
            ExperimentalActivityUnit::Pk,
            None,
            true,
        )
        .expect("KS-44: explicit opt-in merge must succeed with provenance");
        assert_eq!(mix_csv.rows.len(), 3);
        assert!(mix_csv
            .used_endpoint_family
            .as_deref()
            .unwrap_or("")
            .contains("Mixed (explicit opt-in)"));

        // SDF parity with Standard Type
        let std_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\nKi\n\n>  <Standard Value>\n1\n\n>  <Standard Units>\nnM\n\n>  <Standard Relation>\n=\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\nIC50\n\n>  <Standard Value>\n10\n\n>  <Standard Units>\nnM\n\n>  <Standard Relation>\n=\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\nKi\n\n>  <Standard Value>\n100\n\n>  <Standard Units>\nnM\n\n>  <Standard Relation>\n=\n\n$$$$\n"
        );
        let sdf_err = parse_experimental_sdf_detailed(std_sdf, ExperimentalActivityUnit::Pk)
            .expect_err("KS-44: Auto must reject mixed Standard Type in SDF");
        assert!(sdf_err.to_string().contains("Ki (2 record(s))"));
        assert!(sdf_err.to_string().contains("IC50 (1 record(s))"));

        let ki_sdf = parse_experimental_sdf_detailed_with_policy(
            std_sdf,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .expect("KS-44: Ki filter must match Test1 and Test3 in SDF");
        assert_eq!(ki_sdf.rows.len(), 2);
        assert_eq!(ki_sdf.skipped_rows_count, 1);

        // ChEMBL log.csv with pChEMBL Value + Standard Type + Standard Value + Standard Units
        let log_csv = concat!(
            "compound_id,pChEMBL Value,Standard Type,Standard Value,Standard Units\n",
            "Test1,9,Ki,1,nM\n",
            "Test2,8,IC50,10,nM\n",
            "Test3,7,Ki,100,nM\n"
        );
        let log_err = parse_experimental_csv_detailed(log_csv, ExperimentalActivityUnit::Pk)
            .expect_err("KS-44: log.csv with pChEMBL + mixed Standard Type must be rejected in Auto");
        assert!(log_err.to_string().contains("Ki") && log_err.to_string().contains("IC50"));
        let log_ki = parse_experimental_csv_detailed_with_policy(
            log_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .expect("KS-44: log.csv filtered to Ki must keep Test1 (9) and Test3 (7)");
        assert_eq!(log_ki.rows.len(), 2);
        assert!((log_ki.rows[0].1 - 9.0).abs() < 1e-9);
        assert!((log_ki.rows[1].1 - 7.0).abs() < 1e-9);

        // Untyped pChEMBL MUST NOT fabricate Ki!
        let untyped_pchembl = "compound_id,pChEMBL Value\nTest1,9\nTest2,8\nTest3,7\n";
        assert!(parse_experimental_csv_detailed_with_policy(
            untyped_pchembl,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .is_err());

        // Single-type with case/space variants passes cleanly in Auto
        let single_variant = concat!(
            "compound_id,Standard Type,Standard Value,Standard Units\n",
            "Test1, k_i ,1,nM\n",
            "Test2,KI,10,nM\n",
            "Test3,K i,100,nM\n"
        );
        let sv = parse_experimental_csv_detailed(single_variant, ExperimentalActivityUnit::Pk)
            .expect("single-family Standard Type with whitespace/case variants must pass Auto");
        assert_eq!(sv.rows.len(), 3);
        assert_eq!(sv.used_endpoint_family.as_deref(), Some("Ki"));

        // Independent column (Ki_nM) MUST NOT inherit Standard Type belonging to Standard Value!
        let indep_csv = concat!(
            "compound_id,Ki_nM,Standard Type,Standard Value,Standard Units\n",
            "Test1,1,IC50,50,nM\n",
            "Test2,10,EC50,500,nM\n",
            "Test3,100,IC50,5000,nM\n"
        );
        let indep = parse_experimental_csv_detailed_with_policy(
            indep_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .expect("independent Ki_nM column must not be corrupted by Standard Type of Standard Value");
        assert_eq!(indep.rows.len(), 3);
        assert_eq!(indep.used_endpoint_family.as_deref(), Some("Ki"));
    }

    #[test]
    fn ks46_relation_headers_cover_all_families_and_bind_cross_scale_despite_other_endpoints() {
        // 1. Separate vs inline parity across pXC50, pGI50, XC50 (nM), GI50 (nM), Ki (nM)
        let pairs: [(&str, &str, &str); 5] = [
            (
                "pXC50",
                "compound_id,pXC50,pXC50 Relation\nTest1,9,=\nTest2,8,>\nTest3,7,=\n",
                "compound_id,pXC50\nTest1,9\nTest2,>8\nTest3,7\n",
            ),
            (
                "pGI50",
                "compound_id,pGI50,pGI50 Relation\nTest1,9,=\nTest2,8,>\nTest3,7,=\n",
                "compound_id,pGI50\nTest1,9\nTest2,>8\nTest3,7\n",
            ),
            (
                "XC50",
                "compound_id,XC50 (nM),XC50 Relation\nTest1,1,=\nTest2,10,>\nTest3,100,=\n",
                "compound_id,XC50 (nM)\nTest1,1\nTest2,>10\nTest3,100\n",
            ),
            (
                "GI50",
                "compound_id,GI50 (nM),GI50 Relation\nTest1,1,=\nTest2,10,>\nTest3,100,=\n",
                "compound_id,GI50 (nM)\nTest1,1\nTest2,>10\nTest3,100\n",
            ),
            (
                "Ki",
                "compound_id,Ki (nM),Ki Relation\nTest1,1,=\nTest2,10,>\nTest3,100,=\n",
                "compound_id,Ki (nM)\nTest1,1\nTest2,>10\nTest3,100\n",
            ),
        ];
        for (label, flag_csv, inline_csv) in pairs {
            let pf = parse_experimental_csv_detailed(flag_csv, ExperimentalActivityUnit::Pk)
                .unwrap_or_else(|e| panic!("KS-46 {label} separate relation failed: {e}"));
            let pi = parse_experimental_csv_detailed(inline_csv, ExperimentalActivityUnit::Pk)
                .unwrap_or_else(|e| panic!("KS-46 {label} inline relation failed: {e}"));
            assert_eq!(pf.rows.len(), 2, "KS-46 {label}: separate relation must keep 2 exact rows");
            assert_eq!(pi.rows.len(), 2, "KS-46 {label}: inline relation must keep 2 exact rows");
            assert_eq!(pf.censored_rows_count, 1, "KS-46 {label}: separate relation must censor Test2 once");
            assert_eq!(pi.censored_rows_count, 1, "KS-46 {label}: inline relation must censor Test2 once");
            assert_eq!(pf.rows, pi.rows, "KS-46 {label}: separate vs inline rows must match");
        }

        // 2. double.csv & double.sdf: pKi + IC50_nM + Ki Relation
        let double_csv = concat!(
            "compound_id,pKi,IC50_nM,Ki Relation\n",
            "Test1,9,100,=\n",
            "Test2,8,10,>\n",
            "Test3,7,1,=\n"
        );
        let d_ki = parse_experimental_csv_detailed_with_policy(
            double_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .expect("KS-46 double.csv Ki selection must succeed");
        assert_eq!(d_ki.rows.len(), 2, "KS-46: Ki Relation must still censor pKi even when IC50_nM is present");
        assert_eq!(d_ki.censored_rows_count, 1);

        let d_ic50 = parse_experimental_csv_detailed_with_policy(
            double_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        )
        .expect("KS-46 double.csv IC50 selection must succeed");
        assert_eq!(d_ic50.rows.len(), 3, "KS-46: Ki Relation must NOT leak onto IC50_nM");
        assert_eq!(d_ic50.censored_rows_count, 0);

        let double_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9\n\n>  <IC50_nM>\n100\n\n>  <Ki Relation>\n=\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n8\n\n>  <IC50_nM>\n10\n\n>  <Ki Relation>\n>\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n7\n\n>  <IC50_nM>\n1\n\n>  <Ki Relation>\n=\n\n$$$$\n"
        );
        let ds_ki = parse_experimental_sdf_detailed_with_policy(
            double_sdf,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .expect("KS-46 double.sdf Ki selection must succeed");
        assert_eq!(ds_ki.rows.len(), 2);
        assert_eq!(ds_ki.censored_rows_count, 1);

        let ds_ic50 = parse_experimental_sdf_detailed_with_policy(
            double_sdf,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        )
        .expect("KS-46 double.sdf IC50 selection must succeed");
        assert_eq!(ds_ic50.rows.len(), 3);
        assert_eq!(ds_ic50.censored_rows_count, 0);
    }

    #[test]
    fn ks47_multiline_quoted_csv_records_preserve_values_and_reject_unclosed_quotes() {
        let quoted_csv = "compound_id,comment,pKi\nTest1,\"ok\",9\nTest2,\"two\nlines\",8\nTest3,\"hi\",7\n";
        let single_line = "compound_id,comment,pKi\nTest1,\"ok\",9\nTest2,\"two lines\",8\nTest3,\"hi\",7\n";
        let pq = parse_experimental_csv_detailed(quoted_csv, ExperimentalActivityUnit::Pk)
            .expect("KS-47: multiline quoted CSV field must parse cleanly");
        let ps = parse_experimental_csv_detailed(single_line, ExperimentalActivityUnit::Pk)
            .expect("single-line equivalent must parse cleanly");
        assert_eq!(pq.rows.len(), 3);
        assert_eq!(pq.skipped_rows_count, 0);
        assert_eq!(pq.rows, ps.rows);

        // Quoted field containing `#` at start of continuation line, commas, escaped quotes, and CRLF
        let complex_quoted = "\u{feff}compound_id,comment,pKi\r\nTest1,\"a, \"\"quoted\"\" cell\",9\r\nTest2,\"line1\r\n#not a comment\r\nline3\",8\r\nTest3,\"\",7\r\n";
        let pc = parse_experimental_csv_detailed(complex_quoted, ExperimentalActivityUnit::Pk)
            .expect("KS-47: BOM + CRLF + escaped quotes + # inside quotes must parse");
        assert_eq!(pc.rows.len(), 3);
        assert_eq!(pc.skipped_rows_count, 0);

        // Unterminated quote MUST return an explicit error instead of silently swallowing rows
        let unclosed = "compound_id,comment,pKi\nTest1,\"ok\",9\nTest2,\"unclosed\nTest3,\"hi\",7\n";
        let err = parse_experimental_csv_detailed(unclosed, ExperimentalActivityUnit::Pk)
            .expect_err("KS-47: unclosed quote must error explicitly");
        assert!(err.to_string().to_ascii_lowercase().contains("unterminated"));
    }

    #[test]
    fn ks50_conflicting_relation_columns_are_order_invariant_and_exclude_ambiguous_row() {
        let left_csv = "compound_id,pKi,Relation,Qualifier\nTest1,9,=,=\nTest2,8,=,>\nTest3,7,=,=\n";
        let right_csv = "compound_id,pKi,Relation,Qualifier\nTest1,9,=,=\nTest2,8,>,=\nTest3,7,=,=\n";
        let pl = parse_experimental_csv_detailed(left_csv, ExperimentalActivityUnit::Pk)
            .expect("KS-50 left.csv must parse");
        let pr = parse_experimental_csv_detailed(right_csv, ExperimentalActivityUnit::Pk)
            .expect("KS-50 right.csv must parse");
        assert_eq!(pl.rows.len(), 2, "KS-50 left.csv must exclude Test2 on conflicting = vs >");
        assert_eq!(pr.rows.len(), 2, "KS-50 right.csv must exclude Test2 on conflicting > vs =");
        assert_eq!(pl.rows, pr.rows, "KS-50: left.csv and right.csv must yield identical exact rows");
        assert_eq!(pl.skipped_rows_count, 1);
        assert_eq!(pr.skipped_rows_count, 1);
        assert_eq!(pl.censored_rows_count, 1);
        assert_eq!(pr.censored_rows_count, 1);
        assert!(
            pl.skipped_row_samples[0].contains("Relation")
                && pl.skipped_row_samples[0].contains("Qualifier")
                && pl.skipped_row_samples[0].contains("Test2"),
            "expected field names & compound id in conflict message, got {:?}",
            pl.skipped_row_samples
        );
        assert!(
            pr.skipped_row_samples[0].contains("Relation")
                && pr.skipped_row_samples[0].contains("Qualifier")
                && pr.skipped_row_samples[0].contains("Test2"),
            "expected field names & compound id in conflict message, got {:?}",
            pr.skipped_row_samples
        );

        // Agreeing duplicate censored markers (> and >) must only count ONCE (never double-counted!)
        let agree_csv = "compound_id,pKi,Relation,Qualifier\nTest1,9,=,=\nTest2,8,>,>\nTest3,7,=,=\n";
        let pa = parse_experimental_csv_detailed(agree_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pa.rows.len(), 2);
        assert_eq!(pa.skipped_rows_count, 1);
        assert_eq!(pa.censored_rows_count, 1);

        // Reversed SDF tag order with conflicting Relation / Qualifier must also match
        let sdf_a = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9\n\n>  <Relation>\n=\n\n>  <Qualifier>\n=\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n8\n\n>  <Relation>\n=\n\n>  <Qualifier>\n>\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n7\n\n>  <Relation>\n=\n\n>  <Qualifier>\n=\n\n$$$$\n"
        );
        let sdf_b = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Qualifier>\n=\n\n>  <Relation>\n=\n\n>  <pKi>\n9\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Qualifier>\n=\n\n>  <Relation>\n>\n\n>  <pKi>\n8\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Qualifier>\n=\n\n>  <Relation>\n=\n\n>  <pKi>\n7\n\n$$$$\n"
        );
        let sa = parse_experimental_sdf_detailed(sdf_a, ExperimentalActivityUnit::Pk).unwrap();
        let sb = parse_experimental_sdf_detailed(sdf_b, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(sa.rows.len(), 2);
        assert_eq!(sa.rows, sb.rows);
        assert_eq!(sa.censored_rows_count, 1);
        assert_eq!(sb.censored_rows_count, 1);

        // Independent measurement's relation column MUST NOT trigger a false conflict
        let indep_rel_csv = concat!(
            "compound_id,pKi,IC50_nM,Ki Relation,IC50 Relation\n",
            "Test1,9,100,=,=\n",
            "Test2,8,10,=,>\n",
            "Test3,7,1,=,=\n"
        );
        let ir_ki = parse_experimental_csv_detailed_with_policy(
            indep_rel_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .expect("KS-50: IC50 Relation '>' must not conflict with Ki Relation '='");
        assert_eq!(ir_ki.rows.len(), 3);
        assert_eq!(ir_ki.censored_rows_count, 0);
    }

    #[test]
    fn ks44_edge_cases_order_invariance_case_variants_unknown_empty_and_contradictory_types() {
        // 1. Reversed record order + whitespace/case variants ("  ki ", "ic-50")
        let rev_csv = concat!(
            "compound_id,Standard Type,Standard Value,Standard Units,Standard Relation\n",
            "Test3,  ki ,100,nM,=\n",
            "Test2,ic-50,10,nM,=\n",
            "Test1,KI,1,nM,=\n"
        );
        let rev_ki = parse_experimental_csv_detailed_with_policy(
            rev_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .expect("reversed + case variant Ki filter must succeed");
        assert_eq!(rev_ki.rows.len(), 2);
        assert!(rev_ki.rows.iter().any(|(id, pk)| id == "Test1" && (*pk - 9.0).abs() < 1e-9));
        assert!(rev_ki.rows.iter().any(|(id, pk)| id == "Test3" && (*pk - 7.0).abs() < 1e-9));

        // 2. Empty Standard Type mixed with Ki -> Auto rejects mixed; Ki keeps only Ki rows
        let empty_type_csv = concat!(
            "compound_id,Standard Type,Standard Value,Standard Units\n",
            "Test1,Ki,1,nM\n",
            "Test2,,10,nM\n",
            "Test3,Ki,100,nM\n"
        );
        assert!(
            parse_experimental_csv_detailed_with_policy(
                empty_type_csv,
                ExperimentalActivityUnit::Pk,
                None,
                false,
            )
            .is_err(),
            "KS-44: empty Standard Type mixed with Ki must not silently merge in Auto"
        );
        let only_ki = parse_experimental_csv_detailed_with_policy(
            empty_type_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(only_ki.rows.len(), 2);

        // 3. Unrecognized Standard Type ("Solubility") is skipped with explicit reason
        let unk_type_csv = concat!(
            "compound_id,Standard Type,Standard Value,Standard Units\n",
            "Test1,Ki,1,nM\n",
            "Test2,Solubility,10,nM\n",
            "Test3,Ki,100,nM\n"
        );
        let unk_res = parse_experimental_csv_detailed_with_policy(
            unk_type_csv,
            ExperimentalActivityUnit::Pk,
            None,
            false,
        )
        .unwrap();
        assert_eq!(unk_res.rows.len(), 2);
        assert_eq!(unk_res.skipped_rows_count, 1);
        assert!(unk_res.skipped_row_samples[0].contains("Solubility"));

        // 4. Contradictory explicit column (`pKi`) + `Standard Type = IC50` (with no Standard Value) -> skipped as conflict
        let contra_csv = concat!(
            "compound_id,pKi,Standard Type\n",
            "Test1,9,Ki\n",
            "Test2,8,IC50\n",
            "Test3,7,Ki\n"
        );
        let contra_res = parse_experimental_csv_detailed_with_policy(
            contra_csv,
            ExperimentalActivityUnit::Pk,
            None,
            false,
        )
        .unwrap();
        assert_eq!(contra_res.rows.len(), 2);
        assert_eq!(contra_res.skipped_rows_count, 1);
        assert!(contra_res.skipped_row_samples[0].contains("conflicting endpoint labels"));

        // 5. Single-type file with Standard Type = Ki succeeds in Auto without warning
        let single_csv = concat!(
            "compound_id,Standard Type,Standard Value,Standard Units\n",
            "Test1,Ki,1,nM\n",
            "Test2,Ki,10,nM\n",
            "Test3,Ki,100,nM\n"
        );
        let single_res = parse_experimental_csv_detailed_with_policy(
            single_csv,
            ExperimentalActivityUnit::Pk,
            None,
            false,
        )
        .unwrap();
        assert_eq!(single_res.rows.len(), 3);
        assert_eq!(single_res.used_endpoint_family.as_deref(), Some("Ki"));
        assert!(single_res.warnings.is_empty());

        // 6. Legacy file without Standard Type still works cleanly
        let legacy_csv = "compound_id,Standard Value,Standard Units\nTest1,1,nM\nTest2,10,nM\nTest3,100,nM\n";
        let legacy_res = parse_experimental_csv_detailed_with_policy(
            legacy_csv,
            ExperimentalActivityUnit::Pk,
            None,
            false,
        )
        .unwrap();
        assert_eq!(legacy_res.rows.len(), 3);
    }

    #[test]
    fn ks46_table_driven_endpoint_registry_operators_and_xc_sdf() {
        // Table-driven registry parity: every selectable AssayEndpointFamily must round-trip
        // through parse_filter, parse_column_header, AND parse_relation_header!
        let table: [(&str, AssayEndpointFamily, &str, &str, &str, &str); 7] = [
            ("ki", AssayEndpointFamily::Ki, "Ki (nM)", "pKi", "Ki Relation", "pKi Relation"),
            ("kd", AssayEndpointFamily::Kd, "Kd (nM)", "pKd", "Kd Relation", "pKd Relation"),
            ("ic50", AssayEndpointFamily::Ic50, "IC50 (nM)", "pIC50", "IC50 Relation", "pIC50 Relation"),
            ("ec50", AssayEndpointFamily::Ec50, "EC50 (nM)", "pEC50", "EC50 Relation", "pEC50 Relation"),
            ("ac50", AssayEndpointFamily::Ac50, "AC50 (nM)", "pAC50", "AC50 Relation", "pAC50 Relation"),
            ("xc50", AssayEndpointFamily::Xc50, "XC50 (nM)", "pXC50", "XC50 Relation", "pXC50 Relation"),
            ("gi50", AssayEndpointFamily::Gi50, "GI50 (nM)", "pGI50", "GI50 Relation", "pGI50 Relation"),
        ];
        for (filter_key, fam, lin_hdr, log_hdr, lin_rel, log_rel) in table {
            assert_eq!(AssayEndpointFamily::parse_filter(filter_key).unwrap(), fam);
            let p_lin = parse_column_header(lin_hdr);
            assert_eq!(p_lin.endpoint_family, Some(fam), "linear header {lin_hdr}");
            assert!(!p_lin.is_logarithmic);
            let p_log = parse_column_header(log_hdr);
            assert_eq!(p_log.endpoint_family, Some(fam), "log header {log_hdr}");
            assert!(p_log.is_logarithmic);
            assert_eq!(
                parse_relation_header(lin_rel),
                Some(RelationScope::Metric { family: fam, is_log: false }),
                "linear relation header {lin_rel}"
            );
            assert_eq!(
                parse_relation_header(log_rel),
                Some(RelationScope::Metric { family: fam, is_log: true }),
                "log relation header {log_rel}"
            );
        }
        assert_eq!(AssayEndpointFamily::parse_filter("deltag").unwrap(), AssayEndpointFamily::DeltaG);
        assert_eq!(AssayEndpointFamily::parse_filter("pchembl").unwrap(), AssayEndpointFamily::Pchembl);
        assert_eq!(
            parse_relation_header("DeltaG Relation"),
            Some(RelationScope::Metric { family: AssayEndpointFamily::DeltaG, is_log: false })
        );
        assert_eq!(
            parse_relation_header("pChEMBL Relation"),
            Some(RelationScope::Metric { family: AssayEndpointFamily::Pchembl, is_log: true })
        );

        // All operators: <, >, <=, >=, ≤, ≥, =, and unknown ?
        let ops_csv = concat!(
            "compound_id,pXC50,pXC50 Relation\n",
            "Eq1,9,=\n",
            "Lt1,8,<\n",
            "Gt1,8,>\n",
            "Le1,8,<=\n",
            "Ge1,8,>=\n",
            "Ule1,8,\u{2264}\n",
            "Uge1,8,\u{2265}\n",
            "Unk1,8,?\n",
            "Eq2,7,=\n"
        );
        let ops = parse_experimental_csv_detailed(ops_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(ops.rows.len(), 2, "only Eq1 and Eq2 are exact measurements");
        assert_eq!(ops.censored_rows_count, 6, "all 6 bound operators must be censored");
        assert_eq!(ops.skipped_rows_count, 7, "6 censored + 1 unknown '?'");

        // Cross-scale agreement (`pKi <8` + `Ki Relation >`) vs conflict (`pKi >8` + `Ki Relation >`)
        let agree_cross = "compound_id,pKi,Ki Relation\nTest1,9,=\nTest2,<8,>\nTest3,7,=\n";
        let pa = parse_experimental_csv_detailed(agree_cross, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pa.rows.len(), 2);
        assert_eq!(pa.censored_rows_count, 1);
        assert!(
            !pa.skipped_row_samples[0].contains("conflicting"),
            "log '<8' and linear '>' describe the same bound and must NOT report conflict: {:?}",
            pa.skipped_row_samples
        );
        let conflict_cross = "compound_id,pKi,Ki Relation\nTest1,9,=\nTest2,>8,>\nTest3,7,=\n";
        let pc = parse_experimental_csv_detailed(conflict_cross, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pc.rows.len(), 2);
        assert_eq!(pc.censored_rows_count, 1);
        assert!(
            pc.skipped_row_samples[0].contains("conflicting"),
            "log '>8' and linear '>' oppose each other and MUST report conflict: {:?}",
            pc.skipped_row_samples
        );

        // direct.csv & nopair.csv parity
        let direct_csv = "compound_id,pKi,IC50_nM,pKi Relation\nTest1,9,100,=\nTest2,8,10,>\nTest3,7,1,=\n";
        let nopair_csv = "compound_id,pKi,Ki Relation\nTest1,9,=\nTest2,8,>\nTest3,7,=\n";
        let pd = parse_experimental_csv_detailed_with_policy(
            direct_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        let pn = parse_experimental_csv_detailed(nopair_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pd.rows, pn.rows);
        assert_eq!(pd.censored_rows_count, 1);
        assert_eq!(pn.censored_rows_count, 1);

        // xc.sdf: Auto rejects mixed Ki/XC50; XC50 filter returns Test2 only; Ki returns Test1 & Test3
        let xc_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pXC50>\n8\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n7\n\n$$$$\n"
        );
        assert!(
            parse_experimental_sdf_detailed_with_policy(xc_sdf, ExperimentalActivityUnit::Pk, None, false).is_err(),
            "KS-46 xc.sdf must reject mixed Ki/XC50 in Auto"
        );
        let xc_only = parse_experimental_sdf_detailed_with_policy(
            xc_sdf,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Xc50),
            false,
        )
        .unwrap();
        assert_eq!(xc_only.rows.len(), 1);
        assert_eq!(xc_only.rows[0].0, "Test2");
        assert!((xc_only.rows[0].1 - 8.0).abs() < 1e-9);
        let ki_only = parse_experimental_sdf_detailed_with_policy(
            xc_sdf,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(ki_only.rows.len(), 2);
    }

    #[test]
    fn ks47_large_10003_row_multiline_csv_performance_and_ks38_tsv_preserved() {
        let mut big = String::with_capacity(512 * 1024);
        big.push_str("compound_id,comment,pKi\n");
        for i in 0..10_003usize {
            if i % 5 == 0 {
                big.push_str(&format!("CMPD_{i},\"line1\n#embedded\nline3\",{:.3}\n", 5.0 + (i % 50) as f64 * 0.1));
            } else {
                big.push_str(&format!("CMPD_{i},\"ok, \"\"q\"\"\",{:.3}\n", 5.0 + (i % 50) as f64 * 0.1));
            }
        }
        let t0 = std::time::Instant::now();
        let parsed = parse_experimental_csv_detailed(&big, ExperimentalActivityUnit::Pk)
            .expect("10,003-row multiline quoted CSV must succeed");
        let elapsed_ms = t0.elapsed().as_millis();
        assert_eq!(parsed.rows.len(), 10_003);
        assert_eq!(parsed.skipped_rows_count, 0);
        assert!(elapsed_ms < 5_000, "10,003-row multiline CSV should parse well under 5s (took {elapsed_ms}ms)");

        // KS-38 empty leading/trailing TSV cells & extra fields remain strictly handled
        let tsv_first_empty = "compound_id\tpKi\n\t9.0\nTest2\t8.0\n";
        let p_tsv = parse_experimental_csv_detailed(tsv_first_empty, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(p_tsv.rows.len(), 1);
        assert_eq!(p_tsv.rows[0].0, "Test2");
        assert_eq!(p_tsv.skipped_rows_count, 1);

        let shift_csv = "compound_id,pKi\nTest1,9\nTest2,extra,8\nTest3,7\n";
        let p_shift = parse_experimental_csv_detailed(shift_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(p_shift.rows.len(), 2);
        assert_eq!(p_shift.skipped_rows_count, 1);
        assert!(p_shift.skipped_row_samples[0].contains("malformed row"));
    }

    #[test]
    fn ks51_conflicting_unit_columns_and_sdf_tags_are_order_invariant_and_never_silent() {
        // abc.csv vs bac.csv: Test2 has Ki=10 with Unit=uM and Units=nM -> MUST exclude Test2 in BOTH orders!
        let abc = "compound_id,Ki,Unit,Units\nTest1,1,nM,nM\nTest2,10,uM,nM\nTest3,100,nM,nM\n";
        let bac = "compound_id,Ki,Units,Unit\nTest1,1,nM,nM\nTest2,10,nM,uM\nTest3,100,nM,nM\n";
        let pa = parse_experimental_csv_detailed(abc, ExperimentalActivityUnit::Pk).unwrap();
        let pb = parse_experimental_csv_detailed(bac, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pa.rows.len(), 2, "KS-51 abc.csv must exclude conflicting Test2");
        assert_eq!(pb.rows.len(), 2, "KS-51 bac.csv must exclude conflicting Test2");
        assert_eq!(pa.rows, pb.rows, "KS-51 abc.csv and bac.csv must produce identical rows");
        assert_eq!(pa.skipped_rows_count, 1);
        assert_eq!(pb.skipped_rows_count, 1);
        assert_eq!(pa.censored_rows_count, 0, "KS-51 unit conflict is NOT censored");
        assert_eq!(pb.censored_rows_count, 0, "KS-51 unit conflict is NOT censored");

        // Equivalent spellings (uM vs µM vs μM) and empty+filled MUST agree!
        let equiv = "compound_id,Ki,Unit,Units\nTest1,1,nM,\nTest2,10,uM,\u{00b5}M\nTest3,100,\u{03bc}M,uM\n";
        let pe = parse_experimental_csv_detailed(equiv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pe.rows.len(), 3, "KS-51 equivalent unit spellings & empty+filled must succeed");
        assert!((pe.rows[1].1 - 5.0).abs() < 1e-9);

        // disagree.csv & disagreeB.csv with IC50 filter: ONLY IC50 row has conflicting units -> MUST error / no usable rows!
        let disagree = concat!(
            "compound_id,Standard Type,Standard Value,Standard Units,Unit,Standard Relation\n",
            "Test1,Ki,1,nM,nM,=\n",
            "Test2,IC50,10,nM,uM,=\n",
            "Test3,Ki,100,nM,nM,=\n"
        );
        let disagree_b = concat!(
            "compound_id,Standard Type,Standard Value,Unit,Standard Units,Standard Relation\n",
            "Test1,Ki,1,nM,nM,=\n",
            "Test2,IC50,10,uM,nM,=\n",
            "Test3,Ki,100,nM,nM,=\n"
        );
        let d1 = parse_experimental_csv_detailed_with_policy(
            disagree,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        );
        let d2 = parse_experimental_csv_detailed_with_policy(
            disagree_b,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        );
        assert!(d1.is_err() || d1.as_ref().unwrap().rows.is_empty(), "KS-51 disagree.csv IC50 must yield 0 usable rows");
        assert!(d2.is_err() || d2.as_ref().unwrap().rows.is_empty(), "KS-51 disagreeB.csv IC50 must yield 0 usable rows");

        // SDF duplicate conflicting <Standard Units> (dup0.sdf vs dup1.sdf) vs agreeing dup2.sdf
        let dup0 = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\nKi\n\n>  <Standard Value>\n1\n\n>  <Standard Units>\nnM\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\nIC50\n\n>  <Standard Value>\n10\n\n>  <Standard Units>\nuM\n\n>  <Standard Units>\nnM\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\nKi\n\n>  <Standard Value>\n100\n\n>  <Standard Units>\nnM\n\n$$$$\n"
        );
        let dup1 = dup0.replace(">  <Standard Units>\nuM\n\n>  <Standard Units>\nnM", ">  <Standard Units>\nnM\n\n>  <Standard Units>\nuM");
        let s0 = parse_experimental_sdf_detailed_with_policy(
            dup0,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        );
        let s1 = parse_experimental_sdf_detailed_with_policy(
            dup1.as_str(),
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        );
        assert!(s0.is_err(), "KS-51 dup0.sdf IC50 must reject when sole IC50 row has conflicting units");
        assert!(s1.is_err(), "KS-51 dup1.sdf IC50 must reject identically in reversed tag order");
    }

    #[test]
    fn ks52_duplicate_conflicting_standard_type_cannot_be_bypassed_by_order_or_mixed_opt_in() {
        let type2 = concat!(
            "compound_id,Standard Type,Standard Type,Standard Value,Standard Units,Standard Relation\n",
            "Test1,Ki,Ki,1,nM,=\n",
            "Test2,Ki,IC50,10,nM,=\n",
            "Test3,Ki,Ki,100,nM,=\n"
        );
        let type3 = concat!(
            "compound_id,Standard Type,Standard Type,Standard Value,Standard Units,Standard Relation\n",
            "Test1,Ki,Ki,1,nM,=\n",
            "Test2,IC50,Ki,10,nM,=\n",
            "Test3,Ki,Ki,100,nM,=\n"
        );
        // Auto, Ki, and even mixed_explicit MUST ALL exclude contradictory Test2 in BOTH orders!
        for (filter, allow_mixed) in [
            (None, false),
            (Some(AssayEndpointFamily::Ki), false),
            (None, true),
        ] {
            let r2 = parse_experimental_csv_detailed_with_policy(
                type2,
                ExperimentalActivityUnit::Pk,
                filter,
                allow_mixed,
            )
            .expect("valid Test1 & Test3 Ki rows should survive while conflicting Test2 is excluded");
            let r3 = parse_experimental_csv_detailed_with_policy(
                type3,
                ExperimentalActivityUnit::Pk,
                filter,
                allow_mixed,
            )
            .expect("reversed type3 must behave identically to type2");
            assert_eq!(r2.rows.len(), 2, "KS-52 type2 must exclude conflicting Test2 (filter={filter:?}, mix={allow_mixed})");
            assert_eq!(r3.rows.len(), 2, "KS-52 type3 must exclude conflicting Test2 (filter={filter:?}, mix={allow_mixed})");
            assert_eq!(r2.rows, r3.rows);
            assert_eq!(r2.skipped_rows_count, 1);
            assert_eq!(r2.censored_rows_count, 0);
            assert!(
                r2.skipped_row_samples[0].contains("Test2") && r2.skipped_row_samples[0].contains("col 2") && r2.skipped_row_samples[0].contains("col 3"),
                "KS-52 diagnostic must report Test2 and both column positions: {:?}",
                r2.skipped_row_samples
            );
        }
        // Independent Ki_nM in dual.csv must NOT inherit Standard Type=IC50 of Standard Value!
        let dual = concat!(
            "compound_id,Ki_nM,Standard Type,Standard Value,Standard Units\n",
            "Test1,1,IC50,10,nM\n",
            "Test2,10,IC50,20,nM\n",
            "Test3,100,IC50,30,nM\n"
        );
        let d_ki = parse_experimental_csv_detailed_with_policy(
            dual,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(d_ki.rows.len(), 3);
        assert!((d_ki.rows[0].1 - 9.0).abs() < 1e-9);
        assert!((d_ki.rows[1].1 - 8.0).abs() < 1e-9);
        assert!((d_ki.rows[2].1 - 7.0).abs() < 1e-9);
    }

    #[test]
    fn ks53_conflicting_duplicate_compound_id_columns_are_order_invariant_and_preserve_distinct_name() {
        let ids2 = "compound_id,compound_id,pKi\nTest1,Test2,9\nTest2,Test1,8\nTest3,Test3,7\n";
        let ids3 = "compound_id,compound_id,pKi\nTest2,Test1,9\nTest1,Test2,8\nTest3,Test3,7\n";
        let r2 = parse_experimental_csv_detailed(ids2, ExperimentalActivityUnit::Pk).unwrap();
        let r3 = parse_experimental_csv_detailed(ids3, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(r2.rows.len(), 1, "KS-53 ids2 must exclude both conflicting rows and keep only Test3");
        assert_eq!(r3.rows.len(), 1, "KS-53 ids3 must exclude both conflicting rows and keep only Test3");
        assert_eq!(r2.rows[0].0, "Test3");
        assert_eq!(r2.rows, r3.rows);
        assert_eq!(r2.skipped_rows_count, 2);
        assert_eq!(r2.censored_rows_count, 0);

        // Distinct Name + compound_id columns MUST NOT be conflated as conflicts!
        let distinct = "compound_id,Name,pKi\nTest1,Imatinib,9\nTest2,Dasatinib,8\nTest3,Nilotinib,7\n";
        let rd = parse_experimental_csv_detailed(distinct, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(rd.rows.len(), 3, "KS-53 distinct Name and compound_id must remain independent");
    }

    #[test]
    fn ks54_malformed_quotes_in_csv_are_rejected_and_never_concatenate_digits() {
        let badquote = "compound_id,pKi\nTest1,9\nTest2,\"8\"0\nTest3,7\n";
        let inner = "compound_id,pKi\nTest1,9\nTest2,8\"0\"\nTest3,7\n";
        let normal_b = "compound_id,pKi\nTest1,9\nTest2,\"8\".0\nTest3,7\n";
        let normal_ok = "compound_id,pKi\nTest1,9\nTest2,\"8.0\"\nTest3,7\n";

        assert!(
            parse_experimental_csv_detailed(badquote, ExperimentalActivityUnit::Pk).is_err(),
            "KS-54 badquote.csv (`\"8\"0`) must be rejected, NEVER parsed as 80 pK"
        );
        assert!(
            parse_experimental_csv_detailed(inner, ExperimentalActivityUnit::Pk).is_err(),
            "KS-54 inner.csv (`8\"0\"`) must be rejected, NEVER parsed as 80 pK"
        );
        assert!(
            parse_experimental_csv_detailed(normal_b, ExperimentalActivityUnit::Pk).is_err(),
            "KS-54 normalquoteB.csv (`\"8\".0`) must be rejected"
        );
        let ok = parse_experimental_csv_detailed(normal_ok, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(ok.rows.len(), 3);
        assert!((ok.rows[1].1 - 8.0).abs() < 1e-9);
    }

    #[test]
    fn ks55_extreme_finite_values_never_overflow_to_fake_zero_pearson_or_null_rmse() {
        // 1. Parser must exclude non-physical extreme pK (1e200 / -1e200) instead of producing fake stats
        let float_csv = "compound_id,pKi\nTest1,9\nTest2,1e200\nTest3,7\n";
        let pf = parse_experimental_csv_detailed(float_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pf.rows.len(), 2, "KS-55 float.csv must reject non-physical 1e200 pK");
        assert_eq!(pf.skipped_rows_count, 1);
        assert_eq!(pf.censored_rows_count, 0);

        // 2. Direct statistical routines must ALSO be overflow-safe via scaling (never fake 0 or NaN/Inf!)
        let xs = [9.0_f64, 1e200_f64, 7.0_f64];
        let ys = [6.2780037_f64, 6.292561_f64, 6.2022586_f64];
        let (r, slope, intercept, crmse) = pearson_and_ols(&xs, &ys);
        assert!(
            r.is_some_and(|v| v.is_finite() && v.abs() > 0.1),
            "KS-55 scaled pearson_and_ols must compute true non-zero finite r (not overflowed 0.0), got {r:?}"
        );
        assert!(slope.is_some_and(f64::is_finite), "slope must be finite");
        assert!(intercept.is_some_and(f64::is_finite), "intercept must be finite");
        assert!(crmse.is_some_and(f64::is_finite), "centered_rmse must be finite (not Inf/null)");
    }

    #[test]
    fn ks56_standard_type_logarithmic_scale_rejects_concentration_units_and_keeps_pk() {
        let scale_p = "compound_id,Standard Type,Standard Value,Standard Units,Standard Relation\nTest1,Ki,1,nM,=\nTest2,pKi,8,pK,=\nTest3,Ki,100,nM,=\n";
        let scale_s = "compound_id,Standard Type,Standard Value,Standard Units,Standard Relation\nTest1,Ki,1,nM,=\nTest2,pKi,8,nM,=\nTest3,Ki,100,nM,=\n";
        let scale_u = "compound_id,Standard Type,Standard Value,Standard Units,Standard Relation\nTest1,Ki,1,nM,=\nTest2,pKi,8,uM,=\nTest3,Ki,100,nM,=\n";
        let scale_i = "compound_id,Standard Type,Standard Value,Standard Units,Standard Relation\nTest1,Ki,1,nM,=\nTest2,pIC50,8,uM,=\nTest3,Ki,100,nM,=\n";

        // scaleP -> valid 3 Ki rows (9, 8, 7)
        let pp = parse_experimental_csv_detailed_with_policy(
            scale_p,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(pp.rows.len(), 3);
        assert!((pp.rows[1].1 - 8.0).abs() < 1e-9);

        // scaleS (pKi + nM) & scaleU (pKi + uM) -> Test2 MUST be rejected (NOT 8.09691 or 5.09691)!
        let ps = parse_experimental_csv_detailed_with_policy(
            scale_s,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(ps.rows.len(), 2, "KS-56 scaleS (pKi + nM) must exclude contradictory Test2");
        assert_eq!(ps.skipped_rows_count, 1);
        assert_eq!(ps.censored_rows_count, 0);

        let pu = parse_experimental_csv_detailed_with_policy(
            scale_u,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(pu.rows.len(), 2, "KS-56 scaleU (pKi + uM) must exclude contradictory Test2");
        assert_eq!(pu.skipped_rows_count, 1);

        // scaleI (pIC50 + uM) under IC50 filter -> 0 usable rows!
        let pi = parse_experimental_csv_detailed_with_policy(
            scale_i,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        );
        assert!(pi.is_err() || pi.as_ref().unwrap().rows.is_empty(), "KS-56 scaleI (pIC50 + uM) under IC50 must yield 0 usable rows");

        // Missing unit with Standard Type=pKi and UI default_unit=KiNm MUST NOT double-convert 8 as 8 nM!
        let missing_unit_pki = "compound_id,Standard Type,Standard Value,Standard Units\nTest1,pKi,8,\n";
        let pm = parse_experimental_csv_detailed_with_policy(
            missing_unit_pki,
            ExperimentalActivityUnit::KiNm,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(pm.rows.len(), 1);
        assert!(
            (pm.rows[0].1 - 8.0).abs() < 1e-9,
            "KS-56 missing unit on pKi must stay 8.0 pK even when UI default_unit=KiNm (got {})",
            pm.rows[0].1
        );
    }

    #[test]
    fn ks51_edge_cases_agree_dup2_chembl_pchembl_and_empty_filled_units() {
        // agree.csv: Unit & Standard Units agree -> all 3 rows survive cleanly
        let agree = concat!(
            "compound_id,Standard Type,Standard Value,Standard Units,Unit,Standard Relation\n",
            "Test1,Ki,1,nM,nM,=\n",
            "Test2,IC50,10,nM,nM,=\n",
            "Test3,Ki,100,nM,nM,=\n"
        );
        let a_ic50 = parse_experimental_csv_detailed_with_policy(
            agree,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        )
        .unwrap();
        assert_eq!(a_ic50.rows.len(), 1);
        assert_eq!(a_ic50.rows[0].0, "Test2");
        assert!((a_ic50.rows[0].1 - 8.0).abs() < 1e-9);

        // dup2.sdf: duplicate agreeing <Standard Units> = uM, uM -> succeeds (5.0 pK)
        let dup2 = concat!(
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n",
            ">  <Standard Type>\nIC50\n\n>  <Standard Value>\n10\n\n",
            ">  <Standard Units>\nuM\n\n>  <Standard Units>\n\u{00b5}M\n\n$$$$\n"
        );
        let s2 = parse_experimental_sdf_detailed_with_policy(
            dup2,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        )
        .unwrap();
        assert_eq!(s2.rows.len(), 1);
        assert!((s2.rows[0].1 - 5.0).abs() < 1e-9);

        // ChEMBL table with pChEMBL Value + Standard Value + agreeing Standard Units & Unit -> pChEMBL preserved
        let chembl_ok = concat!(
            "Molecule ChEMBL ID,Standard Type,Standard Relation,Standard Value,Standard Units,Unit,pChEMBL Value\n",
            "CHEMBL1,Ki,=,10,nM,nM,8.00\n"
        );
        let pc = parse_experimental_csv_detailed(chembl_ok, ExperimentalActivityUnit::KiNm).unwrap();
        assert_eq!(pc.rows.len(), 1);
        assert!((pc.rows[0].1 - 8.0).abs() < 1e-9);
    }

    #[test]
    fn ks52_sdf_duplicate_standard_type_empty_and_unknown_variants() {
        let sdf_conflict = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n",
            ">  <Standard Type>\nKi\n\n>  <Standard Type>\nKi\n\n>  <Standard Value>\n1\n\n>  <Standard Units>\nnM\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n",
            ">  <Standard Type>\nKi\n\n>  <Standard Type>\nIC50\n\n>  <Standard Value>\n10\n\n>  <Standard Units>\nnM\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n",
            ">  <Standard Type>\nki\n\n>  <Standard Type>\n \n\n>  <Standard Value>\n100\n\n>  <Standard Units>\nnM\n\n$$$$\n"
        );
        let rev = sdf_conflict.replace(
            ">  <Standard Type>\nKi\n\n>  <Standard Type>\nIC50",
            ">  <Standard Type>\nIC50\n\n>  <Standard Type>\nKi",
        );
        for allow_mixed in [false, true] {
            let r1 = parse_experimental_sdf_detailed_with_policy(
                sdf_conflict,
                ExperimentalActivityUnit::Pk,
                None,
                allow_mixed,
            )
            .unwrap();
            let r2 = parse_experimental_sdf_detailed_with_policy(
                &rev,
                ExperimentalActivityUnit::Pk,
                None,
                allow_mixed,
            )
            .unwrap();
            assert_eq!(r1.rows.len(), 2, "KS-52 SDF must exclude Test2 and keep Test1 + empty+filled Test3");
            assert_eq!(r1.rows, r2.rows);
            assert_eq!(r1.skipped_rows_count, 1);
        }

        // Unknown + valid Standard Type on same row MUST exclude that row
        let unk_csv = "compound_id,Standard Type,Standard Type,Standard Value,Standard Units\nTest1,Ki,Ki,1,nM\nTest2,Ki,FOOBAR_ASSAY,10,nM\n";
        let pu = parse_experimental_csv_detailed(unk_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pu.rows.len(), 1);
        assert_eq!(pu.rows[0].0, "Test1");
        assert_eq!(pu.skipped_rows_count, 1);
    }

    #[test]
    fn ks53_sdf_duplicate_ids_case_insensitive_bom_and_empty_filled() {
        let csv_case_and_empty = "\u{feff}compound_id,compound_id,pKi\nTest1,TEST1,9\nTest2,,8\n,Test3,7\n";
        let pc = parse_experimental_csv_detailed(csv_case_and_empty, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pc.rows.len(), 3, "KS-53 case-insensitive identical & empty+filled IDs must succeed");
        assert_eq!(pc.skipped_rows_count, 0);

        // SDF duplicate conflicting <compound_id> tags in both orders
        let sdf_a = concat!(
            "Mol1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n",
            ">  <compound_id>\nTest1\n\n>  <compound_id>\nTest2\n\n>  <pKi>\n9\n\n$$$$\n",
            "Mol3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n",
            ">  <compound_id>\nTest3\n\n>  <compound_id>\nTest3\n\n>  <pKi>\n7\n\n$$$$\n"
        );
        let sdf_b = sdf_a.replace(
            ">  <compound_id>\nTest1\n\n>  <compound_id>\nTest2",
            ">  <compound_id>\nTest2\n\n>  <compound_id>\nTest1",
        );
        let ra = parse_experimental_sdf_detailed(sdf_a, ExperimentalActivityUnit::Pk).unwrap();
        let rb = parse_experimental_sdf_detailed(sdf_b.as_str(), ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(ra.rows.len(), 1);
        assert_eq!(ra.rows[0].0, "Test3");
        assert_eq!(ra.rows, rb.rows);
        assert_eq!(ra.skipped_rows_count, 1);
    }

    #[test]
    fn ks54_rfc4180_valid_escapes_crlf_empty_cells_and_trailing_spaces() {
        let valid_csv = "compound_id,note,pKi\r\nTest1,\"a \"\"quoted\"\" note\"  ,9\r\nTest2,\"\",8\r\nTest3,\"7.5\",7.5\r\n";
        let parsed = parse_experimental_csv_detailed(valid_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(parsed.rows.len(), 3);
        assert!((parsed.rows[2].1 - 7.5).abs() < 1e-9);
    }

    #[test]
    fn ks55_negative_extreme_sci_notation_true_zero_and_70_oracle_parity() {
        // Negative extreme rejected, scientific notation valid (8.5e0) accepted
        let csv = "compound_id,pKi\nTest1,8.5e0\nTest2,-1e200\nTest3,1e-6\n";
        let p = parse_experimental_csv_detailed(csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(p.rows.len(), 2);
        assert!((p.rows[0].1 - 8.5).abs() < 1e-9);
        assert!((p.rows[1].1 - 1e-6).abs() < 1e-12);

        // Genuine zero Pearson correlation MUST remain 0.0 (not become None!)
        let (r_zero, _, _, _) = pearson_and_ols(&[1.0, 2.0, 3.0], &[2.0, 1.0, 2.0]);
        assert!(r_zero.is_some_and(|v| v.abs() < 1e-12), "genuine r=0.0 must be preserved, got {r_zero:?}");

        // Exact 70-value parity against Tur 10 oracle.py (6 permutations + 4 ties/single-class at cutoff=8.0)
        // Predictions: Test1=6.2780037, Test2=6.292561, Test3=6.2022586
        let preds = [6.2780037_f64, 6.292561_f64, 6.2022586_f64];
        type OracleCase = ([f64; 3], Option<f64>, Option<f64>, Option<f64>, Option<f64>, usize);
        let cases: &[OracleCase] = &[
            ([9.0, 8.0, 7.0], Some(1.0), Some(0.7811465957450456), Some(0.5), Some(1.0 / 3.0), 2),
            ([9.0, 7.0, 8.0], Some(0.0), Some(-0.15012763329640413), Some(-0.5), Some(-1.0 / 3.0), 2),
            ([8.0, 9.0, 7.0], Some(1.0), Some(0.9312742290414497), Some(1.0), Some(1.0), 2),
            ([8.0, 7.0, 9.0], Some(0.0), Some(-0.9312742290414497), Some(-1.0), Some(-1.0), 2),
            ([7.0, 9.0, 8.0], Some(0.5), Some(0.15012763329640413), Some(0.5), Some(1.0 / 3.0), 2),
            ([7.0, 8.0, 9.0], Some(0.5), Some(-0.7811465957450456), Some(-0.5), Some(-1.0 / 3.0), 2),
            ([8.0, 8.0, 8.0], None, None, None, None, 3),
            ([8.0, 8.0, 7.0], Some(1.0), Some(0.988666624156404), Some(0.8660254037844387), Some(0.8164965809277261), 2),
            ([7.0, 7.0, 8.0], Some(0.0), Some(-0.988666624156404), Some(-0.8660254037844387), Some(-0.8164965809277261), 1),
            ([7.0, 7.0, 7.0], None, None, None, None, 0),
        ];
        for (xs, exp_auc, exp_r, exp_rho, exp_tau, exp_act) in cases {
            let pts: Vec<AffinityValidationPoint> = (0..3)
                .map(|i| AffinityValidationPoint {
                    compound_id: format!("Test{}", i + 1),
                    ligand_id: None,
                    run_id: None,
                    pose_id: None,
                    experimental_pk: xs[i],
                    is_active: xs[i] >= 8.0,
                    hybrid_pk: Some(preds[i]),
                    hybrid_s_rank: None,
                    boltz2_top1_pk: None,
                    boltz2_s_rank: None,
                    binder_probability: None,
                    cnn_affinity_pk: None,
                    cnn_score: None,
                    native_score_kcal: None,
                    head1: None,
                    head2: None,
                    prob1: None,
                    prob2: None,
                    rmsd_to_anchor_a: None,
                    decoy_inflation_suppressed: None,
                    distant_rescue_credit: None,
                    source_engine: None,
                    pose_format: None,
                    msa_source: None,
                    n_msa: None,
                })
                .collect();
            let summary = evaluate_single_method(
                "boltz2_hybrid_pk",
                "Boltz-2 Hybrid",
                true,
                "pK",
                &pts,
                |p| p.hybrid_pk,
            )
            .expect("summary must be present");
            assert_eq!(summary.n_actives, *exp_act);
            let check_opt = |name: &str, got: Option<f64>, want: Option<f64>| match (got, want) {
                (None, None) => {}
                (Some(g), Some(w)) => assert!((g - w).abs() < 1e-6, "case {xs:?} {name}: got {g} want {w}"),
                _ => panic!("case {xs:?} {name}: got {got:?} want {want:?}"),
            };
            check_opt("roc_auc", summary.roc_auc, *exp_auc);
            check_opt("pearson_r", summary.pearson_r, *exp_r);
            check_opt("spearman_rho", summary.spearman_rho, *exp_rho);
            check_opt("kendall_tau_b", summary.kendall_tau_b, *exp_tau);
            let exp_mae = (0..3).map(|i| (preds[i] - xs[i]).abs()).sum::<f64>() / 3.0;
            let exp_rmse = ((0..3).map(|i| (preds[i] - xs[i]).powi(2)).sum::<f64>() / 3.0).sqrt();
            assert!((summary.mae_pk.expect("mae_pk") - exp_mae).abs() < 1e-9);
            assert!((summary.rmse_pk.expect("rmse_pk") - exp_rmse).abs() < 1e-9);
        }
    }

    #[test]
    fn ks56_sdf_scale_conflicts_and_all_p_scale_families() {
        for (p_type, family) in [
            ("pKi", AssayEndpointFamily::Ki),
            ("pKd", AssayEndpointFamily::Kd),
            ("pIC50", AssayEndpointFamily::Ic50),
            ("pEC50", AssayEndpointFamily::Ec50),
            ("pAC50", AssayEndpointFamily::Ac50),
            ("pXC50", AssayEndpointFamily::Xc50),
            ("pGI50", AssayEndpointFamily::Gi50),
        ] {
            let sdf_bad = format!(
                "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\n{p_type}\n\n>  <Standard Value>\n8\n\n>  <Standard Units>\nnM\n\n$$$$\n"
            );
            assert!(
                parse_experimental_sdf_detailed_with_policy(
                    &sdf_bad,
                    ExperimentalActivityUnit::Pk,
                    Some(family),
                    false,
                )
                .is_err(),
                "KS-56 SDF {p_type} + nM MUST be rejected"
            );
            let sdf_ok = format!(
                "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\n{p_type}\n\n>  <Standard Value>\n8\n\n>  <Standard Units>\npK\n\n$$$$\n"
            );
            let ok = parse_experimental_sdf_detailed_with_policy(
                &sdf_ok,
                ExperimentalActivityUnit::KiNm,
                Some(family),
                false,
            )
            .unwrap();
            assert_eq!(ok.rows.len(), 1);
            assert!((ok.rows[0].1 - 8.0).abs() < 1e-9);
        }
    }

    #[test]
    fn ks58_foreign_standard_units_never_leak_to_independent_ki_or_conflict_with_ki_nm() {
        // equiv0 / equiv1 / equiv2: physically identical IC50s (1/2/3 nM vs 0.001/0.002/0.003 uM vs 1000/2000/3000 pM)
        // alongside independent Ki = 1, 10, 100 with UI default Ki (nM).
        let equiv0 = "compound_id,Ki,Standard Type,Standard Value,Standard Units\nTest1,1,IC50,1,nM\nTest2,10,IC50,2,nM\nTest3,100,IC50,3,nM\n";
        let equiv1 = "compound_id,Ki,Standard Type,Standard Value,Standard Units\nTest1,1,IC50,0.001,uM\nTest2,10,IC50,0.002,uM\nTest3,100,IC50,0.003,uM\n";
        let equiv2 = "compound_id,Ki,Standard Type,Standard Value,Standard Units\nTest1,1,IC50,1000,pM\nTest2,10,IC50,2000,pM\nTest3,100,IC50,3000,pM\n";
        let equiv1_rev = "Standard Units,Standard Value,Standard Type,Ki,compound_id\nuM,0.001,IC50,1,Test1\nuM,0.002,IC50,10,Test2\nuM,0.003,IC50,100,Test3\n";

        for (label, txt) in [
            ("equiv0", equiv0),
            ("equiv1", equiv1),
            ("equiv2", equiv2),
            ("equiv1_rev", equiv1_rev),
        ] {
            let p_ki = parse_experimental_csv_detailed_with_policy(
                txt,
                ExperimentalActivityUnit::KiNm,
                Some(AssayEndpointFamily::Ki),
                false,
            )
            .unwrap_or_else(|e| panic!("KS-58 {label} Ki must parse cleanly: {e}"));
            assert_eq!(p_ki.rows.len(), 3, "KS-58 {label} Ki must match 3 rows");
            assert!((p_ki.rows[0].1 - 9.0).abs() < 1e-9, "KS-58 {label} Ki Test1 must be 9.0, got {}", p_ki.rows[0].1);
            assert!((p_ki.rows[1].1 - 8.0).abs() < 1e-9, "KS-58 {label} Ki Test2 must be 8.0, got {}", p_ki.rows[1].1);
            assert!((p_ki.rows[2].1 - 7.0).abs() < 1e-9, "KS-58 {label} Ki Test3 must be 7.0, got {}", p_ki.rows[2].1);

            let p_ic50 = parse_experimental_csv_detailed_with_policy(
                txt,
                ExperimentalActivityUnit::KiNm,
                Some(AssayEndpointFamily::Ic50),
                false,
            )
            .unwrap_or_else(|e| panic!("KS-58 {label} IC50 must parse cleanly: {e}"));
            assert_eq!(p_ic50.rows.len(), 3, "KS-58 {label} IC50 must match 3 rows");
            assert!((p_ic50.rows[0].1 - 9.0).abs() < 1e-9);
            assert!((p_ic50.rows[1].1 - (9.0 - 2.0_f64.log10())).abs() < 1e-9);
            assert!((p_ic50.rows[2].1 - (9.0 - 3.0_f64.log10())).abs() < 1e-9);
        }

        // own11 / own21 / indA: explicit Ki_nM MUST NOT falsely conflict with IC50's Standard Units=uM/pM!
        for u in ["nM", "uM", "pM"] {
            let own_ki_nm = format!(
                "compound_id,Ki_nM,Standard Type,Standard Value,Standard Units\nTest1,1,IC50,1,{u}\nTest2,10,IC50,2,{u}\nTest3,100,IC50,3,{u}\n"
            );
            let p = parse_experimental_csv_detailed_with_policy(
                &own_ki_nm,
                ExperimentalActivityUnit::Pk,
                Some(AssayEndpointFamily::Ki),
                false,
            )
            .unwrap_or_else(|e| panic!("KS-58 Ki_nM with IC50 Standard Units={u} must NOT conflict: {e}"));
            assert_eq!(p.rows.len(), 3);
            assert!((p.rows[0].1 - 9.0).abs() < 1e-9);
            assert!((p.rows[1].1 - 8.0).abs() < 1e-9);
            assert!((p.rows[2].1 - 7.0).abs() < 1e-9);
        }

        // units2.csv & unitsB2.csv: metric-scoped duplicate conflicting `Ki Unit` vs `Ki Units` MUST still be caught (KS-51)!
        for units2 in [
            "compound_id,Ki,Ki Unit,Ki Units\nTest1,1,nM,nM\nTest2,10,nM,uM\nTest3,100,nM,nM\n",
            "compound_id,Ki,Ki Unit,Ki Units\nTest1,1,nM,nM\nTest2,10,uM,nM\nTest3,100,nM,nM\n",
        ] {
            let pu2 = parse_experimental_csv_detailed(units2, ExperimentalActivityUnit::KiNm).unwrap();
            assert_eq!(pu2.rows.len(), 2, "KS-58/KS-51 Ki Unit vs Ki Units conflict must exclude Test2");
            assert_eq!(pu2.skipped_rows_count, 1);
            assert_eq!(pu2.censored_rows_count, 0);
        }

        // own02 / own12 / own22: pKi alongside Standard Type=IC50, Standard Value, Standard Units MUST stay pKi
        // without double conversion or spurious companion conflict warnings!
        for u in ["nM", "uM", "pM"] {
            let own_pki = format!(
                "compound_id,pKi,Standard Type,Standard Value,Standard Units\nTest1,1,IC50,1,{u}\nTest2,10,IC50,2,{u}\nTest3,100,IC50,3,{u}\n"
            );
            let p = parse_experimental_csv_detailed_with_policy(
                &own_pki,
                ExperimentalActivityUnit::Pk,
                Some(AssayEndpointFamily::Ki),
                false,
            )
            .unwrap();
            assert_eq!(p.rows.len(), 3);
            assert!((p.rows[0].1 - 1.0).abs() < 1e-9);
            assert!((p.rows[1].1 - 10.0).abs() < 1e-9);
            assert!((p.rows[2].1 - 100.0).abs() < 1e-9);
            assert!(
                p.warnings.is_empty(),
                "KS-58 own pKi with independent IC50 Standard Value must not emit spurious companion warnings: {:?}",
                p.warnings
            );
        }

        // TSV & SDF symmetric parity for KS-58 (including reverse row order and µM/μM/uM equivalence)
        let equiv_tsv = "compound_id\tKi\tStandard Type\tStandard Value\tStandard Units\nTest3\t100\tIC50\t0.003\t\u{00b5}M\nTest2\t10\tIC50\t0.002\t\u{03bc}M\nTest1\t1\tIC50\t0.001\tuM\n";
        let t_ki = parse_experimental_csv_detailed_with_policy(
            equiv_tsv,
            ExperimentalActivityUnit::KiNm,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(t_ki.rows.len(), 3);
        assert!((t_ki.rows[0].1 - 7.0).abs() < 1e-9);
        assert!((t_ki.rows[2].1 - 9.0).abs() < 1e-9);
        let t_ic50 = parse_experimental_csv_detailed_with_policy(
            equiv_tsv,
            ExperimentalActivityUnit::KiNm,
            Some(AssayEndpointFamily::Ic50),
            false,
        )
        .unwrap();
        assert!((t_ic50.rows[2].1 - 9.0).abs() < 1e-9);
        assert!((t_ic50.rows[0].1 - (9.0 - 3.0_f64.log10())).abs() < 1e-9);

        let equiv_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n",
            ">  <Ki>\n1\n\n>  <Standard Type>\nIC50\n\n>  <Standard Value>\n0.001\n\n>  <Standard Units>\nuM\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n",
            ">  <Ki>\n10\n\n>  <Standard Type>\nIC50\n\n>  <Standard Value>\n0.002\n\n>  <Standard Units>\n\u{00b5}M\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n",
            ">  <Ki>\n100\n\n>  <Standard Type>\nIC50\n\n>  <Standard Value>\n0.003\n\n>  <Standard Units>\n\u{03bc}M\n\n$$$$\n"
        );
        let sdf_ki = parse_experimental_sdf_detailed_with_policy(
            equiv_sdf,
            ExperimentalActivityUnit::KiNm,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert_eq!(sdf_ki.rows.len(), 3);
        assert!((sdf_ki.rows[0].1 - 9.0).abs() < 1e-9);
        assert!((sdf_ki.rows[1].1 - 8.0).abs() < 1e-9);
        assert!((sdf_ki.rows[2].1 - 7.0).abs() < 1e-9);

        // Ambiguous generic `Unit` across two competing unqualified columns (`Ki` & `IC50`) MUST error explicitly!
        let ambig_generic = "compound_id,Ki,IC50,Unit\nTest1,1,2,uM\nTest2,10,20,uM\n";
        let err_ambig = parse_experimental_csv_detailed_with_policy(
            ambig_generic,
            ExperimentalActivityUnit::KiNm,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .expect_err("KS-58 ambiguous generic Unit across Ki and IC50 must fail explicitly");
        assert!(
            err_ambig.to_string().contains("ambiguous generic unit"),
            "expected explicit ambiguous generic unit error, got: {err_ambig}"
        );

        // Metric-scoped units (`Ki Unit` + `IC50 Unit`) stay cleanly isolated with zero leakage!
        let dual_scoped = "compound_id,Ki,Ki Unit,IC50,IC50 Unit\nTest1,1,nM,0.001,uM\nTest2,10,nM,0.002,uM\n";
        let ds_ki = parse_experimental_csv_detailed_with_policy(
            dual_scoped,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ki),
            false,
        )
        .unwrap();
        assert!((ds_ki.rows[0].1 - 9.0).abs() < 1e-9 && (ds_ki.rows[1].1 - 8.0).abs() < 1e-9);
        let ds_ic = parse_experimental_csv_detailed_with_policy(
            dual_scoped,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        )
        .unwrap();
        assert!((ds_ic.rows[0].1 - 9.0).abs() < 1e-9 && (ds_ic.rows[1].1 - (9.0 - 2.0_f64.log10())).abs() < 1e-9);
    }

    #[test]
    fn ks59_linear_endpoint_rejects_energy_and_pk_units_while_preserving_deltag() {
        let energy_csv = "compound_id,Standard Type,Standard Value,Standard Units\nTest1,Ki,1,nM\nTest2,Ki,-10,kcal/mol\nTest3,Ki,100,nM\n";
        let pe = parse_experimental_csv_detailed(energy_csv, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pe.rows.len(), 2, "KS-59 energy.csv must exclude Ki + kcal/mol Test2");
        assert_eq!(pe.rows[0].0, "Test1");
        assert_eq!(pe.rows[1].0, "Test3");
        assert_eq!(pe.skipped_rows_count, 1);
        assert_eq!(pe.censored_rows_count, 0);

        // Even with mixed_explicit enabled, Ki + kcal/mol on one row is STILL self-contradictory and MUST be excluded!
        let pe_mix = parse_experimental_csv_detailed_with_policy(
            energy_csv,
            ExperimentalActivityUnit::Pk,
            None,
            true,
        )
        .unwrap();
        assert_eq!(pe_mix.rows.len(), 2, "KS-59 mixed_explicit must NOT accept Ki + kcal/mol");

        // energy2.csv with IC50 filter: sole IC50 row has kcal/mol -> 0 usable rows -> explicit error!
        let energy2_csv = "compound_id,Standard Type,Standard Value,Standard Units\nTest1,Ki,1,nM\nTest2,IC50,-10,kcal/mol\nTest3,Ki,100,nM\n";
        let pe2 = parse_experimental_csv_detailed_with_policy(
            energy2_csv,
            ExperimentalActivityUnit::Pk,
            Some(AssayEndpointFamily::Ic50),
            false,
        );
        assert!(pe2.is_err(), "KS-59 energy2.csv under IC50 filter must error (0 valid rows)");

        // energy.sdf must behave identically to energy.csv
        let energy_sdf = concat!(
            "Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\nKi\n\n>  <Standard Value>\n1\n\n>  <Standard Units>\nnM\n\n$$$$\n",
            "Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\nKi\n\n>  <Standard Value>\n-10\n\n>  <Standard Units>\nkcal/mol\n\n$$$$\n",
            "Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <Standard Type>\nKi\n\n>  <Standard Value>\n100\n\n>  <Standard Units>\nnM\n\n$$$$\n"
        );
        let ps = parse_experimental_sdf_detailed(energy_sdf, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(ps.rows.len(), 2, "KS-59 energy.sdf must exclude Ki + kcal/mol Test2");
        assert_eq!(ps.skipped_rows_count, 1);
        assert_eq!(ps.censored_rows_count, 0);

        // Positive energy (+10 kcal/mol) on linear Ki MUST ALSO be rejected (not just negative values!)
        let pos_energy = "compound_id,Standard Type,Standard Value,Standard Units\nTest1,Ki,1,nM\nTest2,Ki,10,kcal/mol\nTest3,Ki,100,nM\n";
        let pp = parse_experimental_csv_detailed(pos_energy, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(pp.rows.len(), 2, "KS-59 positive +10 kcal/mol on Ki must also be excluded");

        // All other supported linear concentration families (Kd, IC50, EC50, AC50, XC50, GI50) reject kcal/mol and pK!
        for fam_name in ["Kd", "IC50", "EC50", "AC50", "XC50", "GI50"] {
            let csv_e = format!(
                "compound_id,Standard Type,Standard Value,Standard Units\nTest1,{fam_name},1,nM\nTest2,{fam_name},-9,kcal/mol\nTest3,{fam_name},8,pK\n"
            );
            let parsed = parse_experimental_csv_detailed(&csv_e, ExperimentalActivityUnit::Pk).unwrap();
            assert_eq!(parsed.rows.len(), 1, "KS-59 {fam_name} must keep only valid nM row");
            assert_eq!(parsed.skipped_rows_count, 2);
            assert_eq!(parsed.censored_rows_count, 0);
        }

        // Unitless linear column (`Ki`) MUST reject incompatible UI defaults (kcal/mol and pK) and accept nM/uM!
        let bare_ki = "compound_id,Ki\nTest1,1\nTest2,10\nTest3,100\n";
        assert!(parse_experimental_csv_detailed(bare_ki, ExperimentalActivityUnit::DeltaGKcalMol).is_err());
        assert!(parse_experimental_csv_detailed(bare_ki, ExperimentalActivityUnit::Pk).is_err());
        let bare_ok = parse_experimental_csv_detailed(bare_ki, ExperimentalActivityUnit::KiNm).unwrap();
        assert_eq!(bare_ok.rows.len(), 3);
        assert!((bare_ok.rows[0].1 - 9.0).abs() < 1e-9);

        // Contradictory column headers (`Ki (kcal/mol)`, `IC50 [kcal/mol]`, `Ki (pK)`, `DeltaG (nM)`) MUST fail!
        for bad_hdr in ["Ki (kcal/mol)", "IC50 [kcal/mol]", "Ki_kcal/mol", "Ki (pK)", "DeltaG (nM)"] {
            let csv_bad = format!("compound_id,{bad_hdr}\nTest1,-10\n");
            assert!(
                parse_experimental_csv_detailed(&csv_bad, ExperimentalActivityUnit::Pk).is_err(),
                "KS-59 contradictory header '{bad_hdr}' must be rejected"
            );
        }

        // logwrong.csv: linear Ki + pK MUST be excluded cleanly (symmetric with KS-56 pKi + nM)
        let logwrong = "compound_id,Standard Type,Standard Value,Standard Units\nTest1,Ki,1,nM\nTest2,Ki,-10,pK\nTest3,Ki,100,nM\n";
        let plw = parse_experimental_csv_detailed(logwrong, ExperimentalActivityUnit::Pk).unwrap();
        assert_eq!(plw.rows.len(), 2, "KS-59 logwrong.csv (Ki + pK) must exclude Test2");
        assert_eq!(plw.skipped_rows_count, 1);
        assert_eq!(plw.censored_rows_count, 0);

        // correct.csv: explicit DeltaG + kcal/mol with mixed_explicit MUST remain valid!
        let correct = "compound_id,Standard Type,Standard Value,Standard Units\nTest1,Ki,1,nM\nTest2,DeltaG,-10,kcal/mol\nTest3,Ki,100,nM\n";
        let pc = parse_experimental_csv_detailed_with_policy(
            correct,
            ExperimentalActivityUnit::Pk,
            None,
            true,
        )
        .unwrap();
        assert_eq!(pc.rows.len(), 3, "KS-59 correct.csv (DeltaG + kcal/mol with mixed_explicit) must succeed");
        assert!((pc.rows[1].1 - 7.330050866).abs() < 1e-6);

        // raw.csv: -10 nM MUST still error!
        let raw_neg = "compound_id,Standard Type,Standard Value,Standard Units\nTest1,Ki,1,nM\nTest2,Ki,-10,nM\nTest3,Ki,100,nM\n";
        assert!(parse_experimental_csv_detailed(raw_neg, ExperimentalActivityUnit::Pk).is_err());
    }

    #[test]
    fn ks61_validation_points_preserve_pose_format_across_formats_and_legacy_json() {
        use kite_proto::{DockingPoseRow, GridBox, PoseAffinityMetrics};

        let mk_run = |name: &str, pose_id: u32, fmt: Option<&str>, pk: f32| DockingJobResult {
            run_id: 1,
            complex_id: "2HYY".to_string(),
            ligand_id: Some(name.to_string()),
            engine_mode: "boltz2_affinity".to_string(),
            pipeline: Default::default(),
            grid_box: GridBox {
                center: [0.0, 0.0, 0.0],
                size: [20.0, 20.0, 20.0],
                padding_angstrom: 4.0,
            },
            ligand_centroid: [0.0, 0.0, 0.0],
            poses: vec![DockingPoseRow {
                pose_id,
                affinity_kcal: -8.0,
                native_score: Some(-8.0),
                source_engine: "external_pose".to_string(),
                source_pose_tag: Some(name.to_string()),
                boltz2_affinity: Some(PoseAffinityMetrics {
                    affinity_rank: 1,
                    input_pose_rank: 1,
                    s_rank: pk - 6.0,
                    y_hat_log10_um: 6.0 - pk,
                    est_pk: pk,
                    p_bind: 0.7,
                    head1: Some(-0.2),
                    head2: Some(-0.3),
                    prob1: Some(0.75),
                    prob2: Some(0.5),
                    rmsd_to_anchor_a: Some(0.0),
                    in_anchor_basin: true,
                    n_tokens: None,
                    n_msa: Some(1),
                    msa_source: Some("query_only_single_seq".to_string()),
                    featurize_ms: None,
                    gpu_s: None,
                    pose_title: Some(name.to_string()),
                    pose_format: fmt.map(str::to_string),
                    topology_source: None,
                    native_docker_tag: None,
                    native_docker_score: None,
                }),
                ..Default::default()
            }],
            profile: Default::default(),
            scoring_function: Default::default(),
            compute_backend: String::new(),
            binary_path: String::new(),
            binary_version: String::new(),
            cnn_device: String::new(),
            cuda_fallback_reason: None,
            cpu_workers: None,
            ligand_torsions: None,
            seed: 42,
            elapsed_ms: 1,
            search_seconds: None,
            cnn_seconds: None,
            candidate_pool_size: 1,
            scored_pose_count: 1,
            exported_pose_count: 1,
            hybrid_extra_pose_count: 0,
            pool_counts_by_engine: BTreeMap::new(),
            top1_cnn_score: None,
            top1_cnn_affinity_pk: None,
            active_engines: Vec::new(),
            citations: Vec::new(),
            artifacts: None,
            prep_summary: None,
            is_redocking: false,
            crystal_ligand_res: None,
            best_crystal_rmsd_angstrom: None,
            boltz2_affinity: None,
            input_prep_audit: None,
        };

        let c_sdf = candidate_from_run(10, &mk_run("CompA", 1, Some("SDF"), 7.5));
        let c_mol2 = candidate_from_run(11, &mk_run("CompA", 1, Some("MOL2"), 7.1));
        let c_pdbqt = candidate_from_run(12, &mk_run("CompB", 2, Some("PDBQT"), 6.8));
        let c_none = candidate_from_run(13, &mk_run("CompC", 1, None, 6.2));
        assert_eq!(c_sdf.pose_format.as_deref(), Some("SDF"));
        assert_eq!(c_mol2.pose_format.as_deref(), Some("MOL2"));
        assert_eq!(c_pdbqt.pose_format.as_deref(), Some("PDBQT"));
        assert_eq!(c_none.pose_format, None);

        // Legacy JSON without `pose_format` field MUST deserialize cleanly with `pose_format: None`.
        let legacy_json = r#"{
            "compound_id": "Test1",
            "ligand_id": "Test1",
            "run_id": 2,
            "pose_id": 1,
            "experimental_pk": 9.0,
            "is_active": true
        }"#;
        let pt: AffinityValidationPoint = serde_json::from_str(legacy_json)
            .expect("KS-61 legacy AffinityValidationPoint JSON must deserialize cleanly");
        assert_eq!(pt.pose_format, None);

        // Modern JSON round-trip preserves exact `pose_format`.
        let mut pt_modern = pt;
        pt_modern.pose_format = Some("SDF".to_string());
        let rt: AffinityValidationPoint =
            serde_json::from_str(&serde_json::to_string(&pt_modern).unwrap()).unwrap();
        assert_eq!(rt.pose_format.as_deref(), Some("SDF"));
    }

    #[test]
    fn blok3b_inline_predicted_entries_evaluate_real_correlation_and_roc() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);
        let req = AffinityValidationRequest {
            experimental_csv: Some(
                "compound_id,pKi\nDEMO_STI_01,8.96\nDEMO_NIL_02,8.52\nDEMO_DAS_03,7.60\nDEMO_DEC_04,5.40\n"
                    .to_string(),
            ),
            active_cutoff_pk: 7.0,
            predicted_entries: vec![
                kite_proto::PredictedAffinityEntry {
                    compound_id: "DEMO_STI_01".to_string(),
                    ligand_id: Some("DEMO_STI_01".to_string()),
                    native_score_kcal: Some(-11.42),
                    source_engine: Some("vina".to_string()),
                    ..Default::default()
                },
                kite_proto::PredictedAffinityEntry {
                    compound_id: "DEMO_NIL_02".to_string(),
                    ligand_id: Some("DEMO_NIL_02".to_string()),
                    native_score_kcal: Some(-10.86),
                    source_engine: Some("vina".to_string()),
                    ..Default::default()
                },
                kite_proto::PredictedAffinityEntry {
                    compound_id: "DEMO_DAS_03".to_string(),
                    ligand_id: Some("DEMO_DAS_03".to_string()),
                    native_score_kcal: Some(-9.54),
                    source_engine: Some("vina".to_string()),
                    ..Default::default()
                },
                kite_proto::PredictedAffinityEntry {
                    compound_id: "DEMO_DEC_04".to_string(),
                    ligand_id: Some("DEMO_DEC_04".to_string()),
                    native_score_kcal: Some(-8.95),
                    source_engine: Some("vina".to_string()),
                    ..Default::default()
                },
            ],
            ..Default::default()
        };
        let report = evaluate_affinity_benchmark_impl(&core, req)
            .expect("inline predicted_entries benchmark must succeed");
        assert_eq!(report.matched_count, 4);
        assert_eq!(report.total_predictions, 4);
        assert!(report.source_label.contains("predicted_entries:4"));
        let native = report
            .methods
            .iter()
            .find(|m| m.method_id == "native_score_kcal")
            .expect("native_score_kcal method metrics present");
        assert_eq!(native.n_matched, 4);
        assert!(
            native.spearman_rho.unwrap_or(0.0).abs() > 0.99,
            "monotonic ranking should yield |rho|=1.0, got {:?}",
            native.spearman_rho
        );
        assert!(
            native.roc_auc.unwrap_or(0.0) > 0.99,
            "perfect active/decoy separation should yield ROC-AUC=1.0, got {:?}",
            native.roc_auc
        );
    }

    #[test]
    fn scoreless_inline_predictions_and_empty_paired_intersection_fail_safely() {
        let fixtures = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures");
        let core = StudioCore::new(fixtures);

        // 1. Scoreless inline predictions must be rejected rather than counted as matched points.
        let scoreless_req = AffinityValidationRequest {
            experimental_csv: Some("compound_id,pKi\nCMP_1,8.1\nCMP_2,6.2\n".to_string()),
            predicted_entries: vec![kite_proto::PredictedAffinityEntry {
                compound_id: "CMP_1".to_string(),
                ..Default::default()
            }],
            ..Default::default()
        };
        let err = evaluate_affinity_benchmark_impl(&core, scoreless_req)
            .expect_err("scoreless predicted_entries must fail closed");
        assert!(err.to_string().contains("finite predicted score"));

        // 2. paired_common_only with disjoint method coverage must NOT fall back to unpaired comparison.
        let disjoint_req = AffinityValidationRequest {
            experimental_csv: Some(
                "compound_id,pKi\nCMP_A,8.5\nCMP_B,7.5\nCMP_C,5.5\nCMP_D,4.5\n".to_string(),
            ),
            paired_common_only: true,
            provenance_tier: Some("ILLUSTRATIVE".to_string()),
            predicted_entries: vec![
                kite_proto::PredictedAffinityEntry {
                    compound_id: "CMP_A".to_string(),
                    native_score_kcal: Some(-10.5),
                    ..Default::default()
                },
                kite_proto::PredictedAffinityEntry {
                    compound_id: "CMP_B".to_string(),
                    native_score_kcal: Some(-9.5),
                    ..Default::default()
                },
                kite_proto::PredictedAffinityEntry {
                    compound_id: "CMP_C".to_string(),
                    cnn_affinity_pk: Some(5.4),
                    ..Default::default()
                },
                kite_proto::PredictedAffinityEntry {
                    compound_id: "CMP_D".to_string(),
                    cnn_affinity_pk: Some(4.8),
                    ..Default::default()
                },
            ],
            ..Default::default()
        };
        let rep = evaluate_affinity_benchmark_impl(&core, disjoint_req)
            .expect("disjoint paired_common_only returns diagnostic report");
        assert_eq!(rep.common_n_matched, 0);
        assert_eq!(rep.matched_count, 0);
        assert!(rep.methods.is_empty(), "must refuse unpaired fallback when paired_common_only has 0 common points");
        assert_eq!(rep.provenance_tier.as_deref(), Some("ILLUSTRATIVE"));
        assert!(rep.warnings.iter().any(|w| w.contains("paired_common_only")));
    }
}
