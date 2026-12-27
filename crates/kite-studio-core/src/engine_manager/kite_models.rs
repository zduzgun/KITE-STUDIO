// SPDX-License-Identifier: Apache-2.0
//! Runtime model and MMFF94 parameter readiness for Classic KITE Apex (`kite v1.0.0-alpha.4`).
//!
//! - Generates `mmff94-rdkit-2025.09.4.json` locally on the user's machine from the pinned
//!   upstream RDKit BSD-3-Clause `Params.cpp` source in pure Rust (zero Python required,
//!   zero third-party redistribution).
//! - Inspects and SHA-256 validates the three external GNINA v1.3.3 ONNX logits models
//!   required by Classic KITE Apex `dock` and `gnina-original` pipelines.

use std::collections::BTreeMap;
use std::fs::{self, File};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Mutex, OnceLock};
use std::time::UNIX_EPOCH;

use kite_proto::KiteApexRuntimeAssets;
use serde::Serialize;

use crate::apex::external::clean_display_path;
use crate::project::archive::write_file_atomically;
use crate::sha256::{sha256_hex, sha256_reader};
use crate::CoreError;

/// Official upstream RDKit Release_2025_09_4 `Params.cpp` source URL (BSD-3-Clause).
pub const RDKIT_PARAMS_CPP_URL: &str =
    "https://raw.githubusercontent.com/rdkit/rdkit/Release_2025_09_4/Code/ForceField/MMFF/Params.cpp";
/// Pinned SHA-256 of upstream RDKit `Release_2025_09_4/Code/ForceField/MMFF/Params.cpp`.
pub const RDKIT_PARAMS_CPP_SHA256: &str =
    "91af3ffd45515712bb787d2c14c4a1c890367fc15e1a71b1d1782a60a0e34b7f";
/// Canonical filename expected by KITE Apex under `<exe_dir>/models/` or `KITE_MMFF94_DATA`.
pub const MMFF94_JSON_FILENAME: &str = "mmff94-rdkit-2025.09.4.json";
/// Exact expected SHA-256 of compiled `mmff94-rdkit-2025.09.4.json` verified by KITE Apex.
pub const MMFF94_JSON_SHA256: &str =
    "f549dac8d5b20d2358beee200139b074f669bc24c494c3ecdd86996b6b48d29f";
const MAX_RDKIT_PARAMS_BYTES: u64 = 4 * 1024 * 1024;

/// Exact three GNINA v1.3.3 ONNX opset-17 logits models required by Classic KITE Apex.
pub const REQUIRED_CNN_MODELS: [(&str, &str); 3] = [
    (
        "dense_1_3.logits.opset17.onnx",
        "ab730f132c61cf762945305af797b019eaa7af073202f3ea6c329ad0a6f1e6b1",
    ),
    (
        "dense_1_3_PT_KD_3.logits.opset17.onnx",
        "eec7cc4ae2c9634b7e84fd79d80f8f539e8cff4ddb1f5980009a26407a380209",
    ),
    (
        "crossdock_default2018_KD_4.logits.opset17.onnx",
        "0fe69f43804d915df36d705808ee5960f92d12d7d147e5d421ed7599063a77c0",
    ),
];

#[derive(Clone, Debug)]
struct CachedShaCheck {
    modified_nanos: u128,
    file_len: u64,
    sha256: String,
}

static SHA_CACHE: OnceLock<Mutex<BTreeMap<PathBuf, CachedShaCheck>>> = OnceLock::new();

fn file_fingerprint(path: &Path) -> Option<(u128, u64)> {
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    let nanos = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    Some((nanos, meta.len()))
}

fn cached_file_sha256(path: &Path) -> Option<String> {
    let (mtime, len) = file_fingerprint(path)?;
    let key = path.canonicalize().unwrap_or_else(|_| path.to_path_buf());
    let cache = SHA_CACHE.get_or_init(|| Mutex::new(BTreeMap::new()));
    if let Ok(guard) = cache.lock() {
        if let Some(hit) = guard.get(&key) {
            if hit.modified_nanos == mtime && hit.file_len == len {
                return Some(hit.sha256.clone());
            }
        }
    }
    let file = File::open(path).ok()?;
    let (digest, _) = sha256_reader(file).ok()?;
    if let Ok(mut guard) = cache.lock() {
        guard.insert(
            key,
            CachedShaCheck {
                modified_nanos: mtime,
                file_len: len,
                sha256: digest.clone(),
            },
        );
    }
    Some(digest)
}

fn file_matches_expected_sha256(path: &Path, expected_sha256: &str) -> bool {
    cached_file_sha256(path)
        .is_some_and(|actual| actual.eq_ignore_ascii_case(expected_sha256))
}

#[derive(Serialize)]
struct Mmff94Prop {
    atno: i64,
    crd: i64,
    val: i64,
    pilp: i64,
    mltb: i64,
    arom: i64,
    linh: i64,
    sbmb: i64,
}

#[derive(Serialize)]
struct Mmff94Tables {
    aromatic: Vec<i64>,
    definitions: Vec<Option<[i64; 4]>>,
    properties: Vec<Option<Mmff94Prop>>,
    torsions: Vec<([i64; 5], [u64; 3])>,
}

/// Extracts and decodes concatenated C++ string literals from `const std::string <name> = ...;`.
fn extract_cpp_string_rows(source: &str, name: &str) -> Result<Vec<Vec<String>>, CoreError> {
    let needle = format!("const std::string {name} =");
    let start_idx = source.find(&needle).ok_or_else(|| CoreError::Parse {
        id: "Params.cpp".to_string(),
        reason: format!("cannot locate `{needle}` in RDKit Params.cpp"),
    })?;
    let tail = &source[start_idx + needle.len()..];
    let bytes = tail.as_bytes();
    let mut i = 0usize;
    let mut decoded = String::with_capacity(64 * 1024);
    let mut found_any = false;

    while i < bytes.len() {
        while i < bytes.len() && bytes[i].is_ascii_whitespace() {
            i += 1;
        }
        if i >= bytes.len() {
            break;
        }
        if bytes[i] == b';' {
            break;
        }
        if bytes[i] != b'"' {
            return Err(CoreError::Parse {
                id: "Params.cpp".to_string(),
                reason: format!("unexpected token while parsing C++ string `{name}`"),
            });
        }
        found_any = true;
        i += 1; // skip opening quote
        while i < bytes.len() {
            let b = bytes[i];
            if b == b'"' {
                i += 1;
                break;
            }
            if b == b'\\' {
                i += 1;
                if i >= bytes.len() {
                    return Err(CoreError::Parse {
                        id: "Params.cpp".to_string(),
                        reason: format!("unterminated escape sequence in `{name}`"),
                    });
                }
                match bytes[i] {
                    b'n' => decoded.push('\n'),
                    b'r' => decoded.push('\r'),
                    b't' => decoded.push('\t'),
                    b'\\' => decoded.push('\\'),
                    b'"' => decoded.push('"'),
                    other => decoded.push(other as char),
                }
                i += 1;
            } else {
                decoded.push(b as char);
                i += 1;
            }
        }
    }

    if !found_any {
        return Err(CoreError::Parse {
            id: "Params.cpp".to_string(),
            reason: format!("empty C++ string literal for `{name}`"),
        });
    }

    let rows = decoded
        .lines()
        .map(str::trim)
        .filter(|line| !line.is_empty() && !line.starts_with('*'))
        .map(|line| line.split_whitespace().map(str::to_string).collect())
        .collect();
    Ok(rows)
}

fn parse_i64(tok: &str, ctx: &str) -> Result<i64, CoreError> {
    tok.parse::<i64>().map_err(|e| CoreError::Parse {
        id: "Params.cpp".to_string(),
        reason: format!("invalid integer `{tok}` in {ctx}: {e}"),
    })
}

fn parse_f64_bits(tok: &str, ctx: &str) -> Result<u64, CoreError> {
    let val = tok.parse::<f64>().map_err(|e| CoreError::Parse {
        id: "Params.cpp".to_string(),
        reason: format!("invalid float `{tok}` in {ctx}: {e}"),
    })?;
    Ok(val.to_bits())
}

/// Pure-Rust port of `tools/prepare_mmff94_data.py` producing the exact SHA-256 verified
/// `mmff94-rdkit-2025.09.4.json` payload from RDKit `Release_2025_09_4/Code/ForceField/MMFF/Params.cpp`.
pub fn compile_mmff94_from_rdkit_params_cpp(raw: &[u8]) -> Result<Vec<u8>, CoreError> {
    let actual_src = sha256_hex(raw);
    if !actual_src.eq_ignore_ascii_case(RDKIT_PARAMS_CPP_SHA256) {
        return Err(CoreError::EngineChecksumMismatch {
            engine_id: "kite_apex_mmff94".to_string(),
            reason: format!(
                "RDKit Params.cpp SHA-256 mismatch (expected {RDKIT_PARAMS_CPP_SHA256}, got {actual_src})"
            ),
        });
    }

    let source = std::str::from_utf8(raw).map_err(|e| CoreError::Parse {
        id: "Params.cpp".to_string(),
        reason: format!("RDKit Params.cpp is not valid UTF-8: {e}"),
    })?;

    // 1. defaultMMFFArom = { ... }
    let arom_marker = "defaultMMFFArom = {";
    let arom_start = source.find(arom_marker).ok_or_else(|| CoreError::Parse {
        id: "Params.cpp".to_string(),
        reason: "cannot find `defaultMMFFArom = {` in RDKit Params.cpp".to_string(),
    })? + arom_marker.len();
    let arom_end = source[arom_start..]
        .find('}')
        .ok_or_else(|| CoreError::Parse {
            id: "Params.cpp".to_string(),
            reason: "unterminated `defaultMMFFArom` brace block".to_string(),
        })?
        + arom_start;
    let mut aromatic = Vec::new();
    for part in source[arom_start..arom_end].split(',') {
        let t = part.trim();
        if !t.is_empty() {
            aromatic.push(parse_i64(t, "defaultMMFFArom")?);
        }
    }

    // 2. defaultMMFFDef
    let mut definitions: Vec<Option<[i64; 4]>> = vec![None; 100];
    for fields in extract_cpp_string_rows(source, "defaultMMFFDef")? {
        if fields.len() < 6 {
            continue;
        }
        let atom_type = parse_i64(&fields[1], "defaultMMFFDef")? as usize;
        if atom_type < definitions.len() && definitions[atom_type].is_none() {
            definitions[atom_type] = Some([
                parse_i64(&fields[2], "defaultMMFFDef")?,
                parse_i64(&fields[3], "defaultMMFFDef")?,
                parse_i64(&fields[4], "defaultMMFFDef")?,
                parse_i64(&fields[5], "defaultMMFFDef")?,
            ]);
        }
    }

    // 3. defaultMMFFProp
    let mut properties: Vec<Option<Mmff94Prop>> = (0..100).map(|_| None).collect();
    for fields in extract_cpp_string_rows(source, "defaultMMFFProp")? {
        if fields.len() < 9 {
            continue;
        }
        let atom_type = parse_i64(&fields[0], "defaultMMFFProp")? as usize;
        if atom_type < properties.len() {
            properties[atom_type] = Some(Mmff94Prop {
                atno: parse_i64(&fields[1], "defaultMMFFProp")?,
                crd: parse_i64(&fields[2], "defaultMMFFProp")?,
                val: parse_i64(&fields[3], "defaultMMFFProp")?,
                pilp: parse_i64(&fields[4], "defaultMMFFProp")?,
                mltb: parse_i64(&fields[5], "defaultMMFFProp")?,
                arom: parse_i64(&fields[6], "defaultMMFFProp")?,
                linh: parse_i64(&fields[7], "defaultMMFFProp")?,
                sbmb: parse_i64(&fields[8], "defaultMMFFProp")?,
            });
        }
    }

    // 4. defaultMMFFTor
    let mut torsions: Vec<([i64; 5], [u64; 3])> = Vec::new();
    for fields in extract_cpp_string_rows(source, "defaultMMFFTor")? {
        if fields.len() < 8 {
            continue;
        }
        let torsion_type = parse_i64(&fields[0], "defaultMMFFTor")?;
        let mut first = parse_i64(&fields[1], "defaultMMFFTor")?;
        let mut left = parse_i64(&fields[2], "defaultMMFFTor")?;
        let mut right = parse_i64(&fields[3], "defaultMMFFTor")?;
        let mut last = parse_i64(&fields[4], "defaultMMFFTor")?;
        if left > right || (left == right && first > last) {
            std::mem::swap(&mut left, &mut right);
            std::mem::swap(&mut first, &mut last);
        }
        let coeffs = [
            parse_f64_bits(&fields[5], "defaultMMFFTor")?,
            parse_f64_bits(&fields[6], "defaultMMFFTor")?,
            parse_f64_bits(&fields[7], "defaultMMFFTor")?,
        ];
        torsions.push(([left, right, first, last, torsion_type], coeffs));
    }
    torsions.sort();

    if aromatic.len() != 17 || torsions.len() != 926 {
        return Err(CoreError::Parse {
            id: "Params.cpp".to_string(),
            reason: format!(
                "unexpected MMFF94 table dimensions: aromatic={} (expected 17), torsions={} (expected 926)",
                aromatic.len(),
                torsions.len()
            ),
        });
    }

    let tables = Mmff94Tables {
        aromatic,
        definitions,
        properties,
        torsions,
    };
    let mut out = serde_json::to_vec(&tables)?;
    out.push(b'\n');

    let actual_out = sha256_hex(&out);
    if !actual_out.eq_ignore_ascii_case(MMFF94_JSON_SHA256) {
        return Err(CoreError::EngineChecksumMismatch {
            engine_id: "kite_apex_mmff94_output".to_string(),
            reason: format!(
                "compiled MMFF94 JSON SHA-256 mismatch (expected {MMFF94_JSON_SHA256}, got {actual_out})"
            ),
        });
    }
    Ok(out)
}

/// Downloads pinned RDKit `Params.cpp` (strictly allowlisted HTTPS or test loopback),
/// compiles `mmff94-rdkit-2025.09.4.json` in pure Rust, verifies both SHA-256 digests,
/// and atomically writes the output file into `dest_dir`.
pub fn prepare_mmff94_in_dir(
    dest_dir: &Path,
    allow_loopback_http: bool,
    custom_url: Option<&str>,
) -> Result<PathBuf, CoreError> {
    let dest_path = dest_dir.join(MMFF94_JSON_FILENAME);
    if dest_path.is_file() && file_matches_expected_sha256(&dest_path, MMFF94_JSON_SHA256) {
        return Ok(dest_path);
    }

    let url = custom_url
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or(RDKIT_PARAMS_CPP_URL);
    let is_loopback = allow_loopback_http && url.starts_with("http://127.0.0.1:");
    if !is_loopback && !url.starts_with("https://raw.githubusercontent.com/rdkit/rdkit/") {
        return Err(CoreError::AccessDenied(format!(
            "blocked non-allowlisted RDKit Params.cpp URL: {url}"
        )));
    }

    crate::offline_policy::ensure_online_allowed("RDKit MMFF94 parameter download")?;
    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let max_size = MAX_RDKIT_PARAMS_BYTES.to_string();
    let mut cmd = Command::new(curl_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000);
    }
    if is_loopback {
        cmd.args(["--proto", "=http"]);
    } else {
        cmd.args(["--proto", "=https", "--tlsv1.2"]);
    }
    let output = cmd
        .args([
            "--connect-timeout",
            "10",
            "--max-time",
            "30",
            "--location",
            "--max-redirs",
            "5",
            "--max-filesize",
            &max_size,
            "--silent",
            "--show-error",
            "--fail",
            "--user-agent",
            concat!("KITE-Studio/", env!("CARGO_PKG_VERSION"), " (MMFF94 Prep)"),
            url,
        ])
        .output()
        .map_err(|source| CoreError::Io {
            path: url.to_string(),
            source,
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(CoreError::EngineInstallFailed {
            engine_id: "kite_apex".to_string(),
            reason: format!(
                "failed to fetch RDKit MMFF94 Params.cpp from {url}: {}",
                if stderr.is_empty() {
                    format!("exit {:?}", output.status.code())
                } else {
                    stderr
                }
            ),
        });
    }

    let payload = compile_mmff94_from_rdkit_params_cpp(&output.stdout)?;
    fs::create_dir_all(dest_dir).map_err(|source| CoreError::Io {
        path: dest_dir.display().to_string(),
        source,
    })?;
    write_file_atomically(&dest_path, &payload).map_err(|source| CoreError::Io {
        path: dest_path.display().to_string(),
        source,
    })?;
    Ok(dest_path)
}

fn expand_cnn_dir_candidates(base: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let dir = if base.is_file() {
        base.parent().unwrap_or(base)
    } else {
        base
    };
    out.push(dir.to_path_buf());
    out.push(dir.join("gnina-1.3.3"));
    out.push(dir.join("models"));
    out.push(dir.join("models").join("gnina-1.3.3"));
    out
}

fn count_valid_cnn_models_in_dir(dir: &Path) -> (usize, Vec<String>) {
    let mut found = 0usize;
    let mut missing = Vec::new();
    for &(fname, expected_sha) in &REQUIRED_CNN_MODELS {
        let p = dir.join(fname);
        if p.is_file() && file_matches_expected_sha256(&p, expected_sha) {
            found += 1;
        } else {
            missing.push(fname.to_string());
        }
    }
    (found, missing)
}

/// Validates a user-selected directory (or nested `gnina-1.3.3` / `models` subdirectory) for the
/// three exact-SHA256 GNINA v1.3.3 ONNX logits models and optional sibling `mmff94-rdkit-2025.09.4.json`.
pub fn validate_and_resolve_models_dir(
    picked: &Path,
) -> Result<(PathBuf, Option<PathBuf>), CoreError> {
    if !picked.exists() {
        return Err(CoreError::InvalidDockingConfig {
            field: "models_dir".to_string(),
            reason: format!("selected models path does not exist: {}", picked.display()),
        });
    }
    let candidates = expand_cnn_dir_candidates(picked);
    let mut best_dir: Option<PathBuf> = None;
    let mut best_count = 0usize;
    let mut best_missing: Vec<String> = REQUIRED_CNN_MODELS
        .iter()
        .map(|(f, _)| (*f).to_string())
        .collect();
    let mut mismatch_detail: Option<String> = None;

    for cand in &candidates {
        if !cand.is_dir() {
            continue;
        }
        let mut found = 0usize;
        let mut missing = Vec::new();
        for &(fname, expected_sha) in &REQUIRED_CNN_MODELS {
            let p = cand.join(fname);
            if p.is_file() {
                if file_matches_expected_sha256(&p, expected_sha) {
                    found += 1;
                } else {
                    let actual = cached_file_sha256(&p).unwrap_or_else(|| "unreadable".to_string());
                    mismatch_detail = Some(format!(
                        "{fname} SHA-256 mismatch (expected {}…, got {}… — ensure logits opset-17 export per MODELS.md)",
                        &expected_sha[..12],
                        &actual[..actual.len().min(12)]
                    ));
                    missing.push(fname.to_string());
                }
            } else {
                missing.push(fname.to_string());
            }
        }
        if found == REQUIRED_CNN_MODELS.len() {
            best_dir = Some(cand.clone());
            best_count = found;
            best_missing.clear();
            break;
        }
        if found > best_count {
            best_count = found;
            best_dir = Some(cand.clone());
            best_missing = missing;
        }
    }

    let Some(resolved_cnn_dir) = best_dir.filter(|_| best_count == REQUIRED_CNN_MODELS.len()) else {
        let extra = mismatch_detail
            .map(|d| format!(" ({d})"))
            .unwrap_or_default();
        return Err(CoreError::InvalidDockingConfig {
            field: "models_dir".to_string(),
            reason: format!(
                "selected folder does not contain all 3 verified GNINA v1.3.3 ONNX logits models ({best_count}/3 found; missing: {}){extra}",
                best_missing.join(", ")
            ),
        });
    };

    // Opportunistically locate a verified mmff94-rdkit-2025.09.4.json in picked, resolved_cnn_dir, or parent.
    let mut mmff_candidates = vec![
        resolved_cnn_dir.join(MMFF94_JSON_FILENAME),
        picked.join(MMFF94_JSON_FILENAME),
        picked.join("models").join(MMFF94_JSON_FILENAME),
    ];
    if let Some(parent) = resolved_cnn_dir.parent() {
        mmff_candidates.push(parent.join(MMFF94_JSON_FILENAME));
    }
    let resolved_mmff = mmff_candidates
        .into_iter()
        .find(|p| p.is_file() && file_matches_expected_sha256(p, MMFF94_JSON_SHA256));

    Ok((resolved_cnn_dir, resolved_mmff))
}

/// Resolves the best available KITE Apex runtime asset paths (`cnn_model_dir`, `mmff94_path`)
/// across persisted settings, environment variables, and adjacent `models/` directories.
pub fn inspect_kite_apex_assets(
    requires_external_models: bool,
    kite_binary_path: Option<&Path>,
    engines_root: &Path,
    saved_cnn_dir: Option<&str>,
    saved_mmff94_path: Option<&str>,
) -> KiteApexRuntimeAssets {
    if !requires_external_models {
        return KiteApexRuntimeAssets {
            requires_external_models: false,
            mmff94_ready: true,
            mmff94_path: None,
            cnn_models_found: REQUIRED_CNN_MODELS.len(),
            cnn_models_required: REQUIRED_CNN_MODELS.len(),
            cnn_models_ready: true,
            cnn_model_dir: None,
            missing_cnn_models: Vec::new(),
        };
    }

    let mut cnn_dir_candidates: Vec<PathBuf> = Vec::new();
    if let Some(raw) = saved_cnn_dir.map(str::trim).filter(|s| !s.is_empty()) {
        cnn_dir_candidates.extend(expand_cnn_dir_candidates(Path::new(raw)));
    }
    if let Ok(env_dir) = std::env::var("KITE_CNN_MODEL_DIR") {
        let trimmed = env_dir.trim();
        if !trimmed.is_empty() {
            cnn_dir_candidates.extend(expand_cnn_dir_candidates(Path::new(trimmed)));
        }
    }
    if let Some(bin_dir) = kite_binary_path.and_then(Path::parent) {
        cnn_dir_candidates.push(bin_dir.join("models"));
        cnn_dir_candidates.push(bin_dir.join("models").join("gnina-1.3.3"));
    }
    let managed_models = engines_root.join("kite_apex").join("models");
    cnn_dir_candidates.push(managed_models.clone());
    cnn_dir_candidates.push(managed_models.join("gnina-1.3.3"));

    let mut best_cnn_dir: Option<PathBuf> = None;
    let mut best_found = 0usize;
    let mut best_missing: Vec<String> = REQUIRED_CNN_MODELS
        .iter()
        .map(|(f, _)| (*f).to_string())
        .collect();

    for cand in &cnn_dir_candidates {
        if !cand.is_dir() {
            continue;
        }
        let (found, missing) = count_valid_cnn_models_in_dir(cand);
        if found == REQUIRED_CNN_MODELS.len() {
            best_cnn_dir = Some(cand.clone());
            best_found = found;
            best_missing.clear();
            break;
        }
        if found > best_found {
            best_found = found;
            best_cnn_dir = Some(cand.clone());
            best_missing = missing;
        }
    }

    let mut mmff_candidates: Vec<PathBuf> = Vec::new();
    if let Some(raw) = saved_mmff94_path.map(str::trim).filter(|s| !s.is_empty()) {
        let p = PathBuf::from(raw);
        if p.is_dir() {
            mmff_candidates.push(p.join(MMFF94_JSON_FILENAME));
        } else {
            mmff_candidates.push(p);
        }
    }
    if let Ok(env_mmff) = std::env::var("KITE_MMFF94_DATA") {
        let trimmed = env_mmff.trim();
        if !trimmed.is_empty() {
            mmff_candidates.push(PathBuf::from(trimmed));
        }
    }
    if let Some(ref cnn_dir) = best_cnn_dir {
        mmff_candidates.push(cnn_dir.join(MMFF94_JSON_FILENAME));
        if let Some(parent) = cnn_dir.parent() {
            mmff_candidates.push(parent.join(MMFF94_JSON_FILENAME));
        }
    }
    if let Some(bin_dir) = kite_binary_path.and_then(Path::parent) {
        mmff_candidates.push(bin_dir.join("models").join(MMFF94_JSON_FILENAME));
    }
    mmff_candidates.push(managed_models.join(MMFF94_JSON_FILENAME));

    let resolved_mmff = mmff_candidates
        .into_iter()
        .find(|p| p.is_file() && file_matches_expected_sha256(p, MMFF94_JSON_SHA256));

    KiteApexRuntimeAssets {
        requires_external_models: true,
        mmff94_ready: resolved_mmff.is_some(),
        mmff94_path: resolved_mmff.as_deref().map(clean_display_path),
        cnn_models_found: best_found,
        cnn_models_required: REQUIRED_CNN_MODELS.len(),
        cnn_models_ready: best_found == REQUIRED_CNN_MODELS.len(),
        cnn_model_dir: best_cnn_dir
            .filter(|_| best_found == REQUIRED_CNN_MODELS.len())
            .as_deref()
            .map(clean_display_path),
        missing_cnn_models: best_missing,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compile_mmff94_rejects_wrong_source_hash() {
        let err = compile_mmff94_from_rdkit_params_cpp(b"invalid source").unwrap_err();
        assert!(matches!(err, CoreError::EngineChecksumMismatch { .. }));
    }

    #[test]
    fn inspect_embedded_tier_reports_ready_without_external_files() {
        let tmp = std::env::temp_dir().join("kite_models_test_embedded");
        let assets = inspect_kite_apex_assets(false, None, &tmp, None, None);
        assert!(!assets.requires_external_models);
        assert!(assets.mmff94_ready);
        assert!(assets.cnn_models_ready);
        assert_eq!(assets.cnn_models_found, 3);
        assert!(assets.missing_cnn_models.is_empty());
    }

    #[test]
    fn inspect_classic_tier_reports_missing_when_empty() {
        let tmp = std::env::temp_dir().join(format!(
            "kite_models_test_empty_{}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&tmp);
        fs::create_dir_all(&tmp).unwrap();
        let assets = inspect_kite_apex_assets(true, None, &tmp, None, None);
        assert!(assets.requires_external_models);
        assert!(!assets.cnn_models_ready);
        assert_eq!(assets.cnn_models_found, 0);
        assert_eq!(assets.missing_cnn_models.len(), 3);
        let _ = fs::remove_dir_all(&tmp);
    }

    #[test]
    fn prepare_mmff94_rejects_non_allowlisted_url() {
        let tmp = std::env::temp_dir().join(format!(
            "kite_models_test_url_{}",
            std::process::id()
        ));
        let err = prepare_mmff94_in_dir(&tmp, false, Some("https://evil.example/Params.cpp"))
            .unwrap_err();
        assert!(matches!(err, CoreError::AccessDenied(_)));
    }
}
