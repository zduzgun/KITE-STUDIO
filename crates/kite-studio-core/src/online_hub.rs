// SPDX-License-Identifier: Apache-2.0
//! Zero-GPL Live Scientific Database Hub:
//! Strictly allowlisted HTTPS fetches to RCSB PDB, AlphaFold DB, PubChem, and ChEMBL
//! via system `curl` (`--proto =https --tlsv1.2 --max-redirs 3`) with input sanitization.

use std::collections::BTreeSet;
use std::process::Command;
use std::time::Instant;

use kite_proto::{
    ChemblBioactivityReport, ChemblCompoundRow, ChemblTargetSearchRequest, LigandFormat,
    OnlineLigandFetchReport, OnlineLigandFetchRequest, OnlineStructureFetchReport,
    OnlineStructureFetchRequest, ReceptorFormat, UploadLigandsRequest, UploadReceptorRequest,
};

use crate::{CoreError, StudioCore};

const ALLOWED_HTTPS_PREFIXES: &[&str] = &[
    "https://files.rcsb.org/",
    "https://data.rcsb.org/",
    "https://alphafold.ebi.ac.uk/",
    "https://pubchem.ncbi.nlm.nih.gov/",
    "https://www.ebi.ac.uk/chembl/",
    "https://www.ebi.ac.uk/pdbe/coordinates/files/",
];

fn percent_encode_component(input: &str) -> String {
    let mut out = String::with_capacity(input.len() * 2);
    for b in input.bytes() {
        if b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_' | b'.' | b'~') {
            out.push(b as char);
        } else {
            out.push_str(&format!("%{b:02X}"));
        }
    }
    out
}

/// Fetches raw bytes from one of the strictly allowlisted scientific HTTPS origins via `curl`.
pub(crate) fn https_get_bytes_allowlisted(
    url: &str,
    max_bytes: usize,
    timeout_secs: u32,
) -> Result<Vec<u8>, CoreError> {
    crate::offline_policy::ensure_online_allowed("online scientific database lookup")?;
    if !ALLOWED_HTTPS_PREFIXES
        .iter()
        .any(|prefix| url.starts_with(prefix))
    {
        return Err(CoreError::AccessDenied(format!(
            "blocked non-allowlisted online database URL: {url}"
        )));
    }
    if url.contains('\r') || url.contains('\n') || url.contains('\0') {
        return Err(CoreError::InvalidMeasurement(
            "invalid control characters in URL".to_string(),
        ));
    }

    let curl_bin = if cfg!(windows) { "curl.exe" } else { "curl" };
    let max_size_str = max_bytes.to_string();
    let is_binary_map = url.ends_with(".ccp4") || url.ends_with(".mrc") || url.ends_with(".map");
    let max_attempts: usize = if max_bytes >= 1_000_000 && timeout_secs >= 25 {
        4
    } else {
        1
    };

    let mut last_stderr = String::new();
    for attempt in 0..max_attempts {
        let is_final_attempt = attempt + 1 >= max_attempts;
        let attempt_timeout = if is_final_attempt {
            timeout_secs.max(5)
        } else {
            timeout_secs.clamp(12, 22)
        };
        let timeout_str = attempt_timeout.to_string();

        let mut cmd = Command::new(curl_bin);
        #[cfg(windows)]
        {
            use std::os::windows::process::CommandExt;
            cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
        }
        cmd.args(["--proto", "=https", "--tlsv1.2", "--connect-timeout", "10"]);
        if is_binary_map {
            // Avoid Windows Schannel HTTP/2 flow-control stalls on large EBI/PDBe CCP4 binary maps.
            cmd.arg("--http1.1");
        } else {
            cmd.arg("--compressed");
        }
        if !is_final_attempt {
            // Detect stalled EBI/CDN sockets (~3–8 KB/s) quickly and reconnect on a fresh TCP stream.
            cmd.args(["--speed-limit", "16384", "--speed-time", "6"]);
        }
        let output = cmd
            .args([
                "--location",
                "--max-redirs",
                "3",
                "--max-filesize",
                &max_size_str,
                "--max-time",
                &timeout_str,
                "--silent",
                "--show-error",
                "--fail",
                "--user-agent",
                concat!("KITE-Studio/", env!("CARGO_PKG_VERSION"), " (Scientific Molecular Workbench)"),
                url,
            ])
            .output()
            .map_err(|e| CoreError::Io {
                path: url.to_string(),
                source: e,
            })?;

        if output.status.success() {
            if output.stdout.len() > max_bytes {
                return Err(CoreError::InvalidMeasurement(format!(
                    "downloaded payload ({} bytes) exceeded limit ({max_bytes} bytes)",
                    output.stdout.len()
                )));
            }
            return Ok(output.stdout);
        }

        last_stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let exit_code = output.status.code().unwrap_or(-1);
        // Retry only on transient stall/network exit codes (28=timeout/slow, 18=partial, 35=TLS, 52=empty, 56=recv).
        let transient = matches!(exit_code, 18 | 28 | 35 | 52 | 56);
        if is_final_attempt || !transient {
            break;
        }
    }

    Err(CoreError::ExternalBinaryFailed {
        message: format!("Online fetch failed for {url}"),
        detail: if last_stderr.is_empty() {
            None
        } else {
            Some(last_stderr)
        },
    })
}

/// Fetches UTF-8 text from one of the strictly allowlisted scientific HTTPS origins via `curl`.
fn https_get_allowlisted(url: &str) -> Result<String, CoreError> {
    let bytes = https_get_bytes_allowlisted(url, 26_214_400, 25)?;
    String::from_utf8(bytes).map_err(|e| CoreError::Parse {
        id: url.to_string(),
        reason: format!("non-UTF-8 response: {e}"),
    })
}

fn extract_structure_title(content: &str, format: ReceptorFormat, fallback: &str) -> String {
    match format {
        ReceptorFormat::Pdb => {
            let mut parts = Vec::new();
            for line in content.lines() {
                if let Some(rest) = line.strip_prefix("TITLE") {
                    // PDB TITLE columns 11..80 (skip optional continuation number in cols 9..10)
                    let trimmed = if rest.len() >= 5 {
                        rest[5..].trim()
                    } else {
                        rest.trim()
                    };
                    if !trimmed.is_empty() {
                        parts.push(trimmed);
                    }
                } else if !parts.is_empty() {
                    break;
                }
            }
            if !parts.is_empty() {
                return parts.join(" ");
            }
        }
        ReceptorFormat::Mmcif => {
            let mut lines = content.lines().peekable();
            while let Some(line) = lines.next() {
                let t = line.trim();
                if let Some(rest) = t.strip_prefix("_struct.title") {
                    if !rest.is_empty() && !rest.starts_with(char::is_whitespace) {
                        continue;
                    }
                    let inline = rest.trim().trim_matches('\'').trim_matches('"').trim();
                    if !inline.is_empty() && inline != "?" && inline != "." {
                        return inline.to_string();
                    }
                    if let Some(next_line) = lines.next() {
                        let nt = next_line.trim();
                        if let Some(semi) = nt.strip_prefix(';') {
                            let mut block = Vec::new();
                            if !semi.trim().is_empty() {
                                block.push(semi.trim().to_string());
                            }
                            for bl in lines.by_ref() {
                                if bl.starts_with(';') {
                                    break;
                                }
                                let bt = bl.trim();
                                if !bt.is_empty() {
                                    block.push(bt.to_string());
                                }
                            }
                            let joined = block.join(" ");
                            if !joined.is_empty() {
                                return joined;
                            }
                        } else {
                            let clean = nt.trim_matches('\'').trim_matches('"').trim();
                            if !clean.is_empty() && clean != "?" && clean != "." {
                                return clean.to_string();
                            }
                        }
                    }
                }
            }
        }
    }
    fallback.to_string()
}

/// Infers whether a free-text PubChem query is a CID, SMILES, or compound name.
pub(crate) fn classify_pubchem_query_kind(raw_kind: &str, query: &str) -> &'static str {
    let q = query.trim();
    match raw_kind.trim().to_ascii_lowercase().as_str() {
        "cid" => "cid",
        "smiles" => "smiles",
        "name" => "name",
        _ => {
            if !q.is_empty() && q.bytes().all(|b| b.is_ascii_digit()) {
                "cid"
            } else if !q.is_empty()
                && !q.chars().any(char::is_whitespace)
                && !q.starts_with("(+)-")
                && !q.starts_with("(-)-")
                && !q.starts_with("(±)-")
                && !q.starts_with("(R)-")
                && !q.starts_with("(S)-")
                && !q.starts_with("N-(")
                && !q.starts_with("2-(")
                && (q.contains('=')
                    || q.contains('#')
                    || q.contains('[')
                    || q.contains('@')
                    || (q.contains('(') && q.contains(')') && q.chars().any(|c| matches!(c, 'c' | 'C' | 'N' | 'O')) && !q.contains('-'))
                    || (q.contains('c') && q.contains('1')))
            {
                "smiles"
            } else {
                "name"
            }
        }
    }
}

/// Builds the official PubChem PUG REST SDF URL; uses `?smiles=` query parameter for SMILES
/// so stereochemical `/` / `\` and triple-bond `#` characters never trigger HTTP 400 path errors.
pub(crate) fn build_pubchem_sdf_url(kind: &str, query: &str, record_3d: bool) -> String {
    let enc = percent_encode_component(query);
    if kind == "smiles" {
        if record_3d {
            format!("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/SDF?smiles={enc}&record_type=3d")
        } else {
            format!("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/SDF?smiles={enc}")
        }
    } else if record_3d {
        format!("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/{kind}/{enc}/SDF?record_type=3d")
    } else {
        format!("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/{kind}/{enc}/SDF")
    }
}

/// Extracts the largest organic parent fragment from a salt/mixture SMILES (e.g. `drug.Cl` -> `drug`).
pub(crate) fn desalt_smiles_parent(smiles: &str) -> Option<&str> {
    if !smiles.contains('.') {
        return None;
    }
    let best = smiles
        .split('.')
        .map(str::trim)
        .filter(|frag| !frag.is_empty())
        .max_by_key(|frag| frag.len())?;
    (best.len() < smiles.trim().len()).then_some(best)
}

/// Fetches a protein structure from RCSB PDB (`7L10`) or AlphaFold DB (`P00519`) and registers it in `SessionRegistry`.
pub fn fetch_online_structure(
    core: &StudioCore,
    req: &OnlineStructureFetchRequest,
) -> Result<OnlineStructureFetchReport, CoreError> {
    let t0 = Instant::now();
    let source = req.source.trim().to_ascii_lowercase();
    let raw_query = req.query.trim();
    if raw_query.is_empty() {
        return Err(CoreError::InvalidMeasurement(
            "enter a PDB ID (e.g. 7L10) or UniProt accession (e.g. P00519)".to_string(),
        ));
    }

    match source.as_str() {
        "rcsb_pdb" | "pdb" | "rcsb" => {
            let pdb_id = raw_query.to_ascii_uppercase();
            if pdb_id.len() != 4 || !pdb_id.bytes().all(|b| b.is_ascii_alphanumeric()) {
                return Err(CoreError::InvalidMeasurement(format!(
                    "RCSB PDB ID must be 4 alphanumeric characters (got {pdb_id:?})"
                )));
            }
            let pdb_url = format!("https://files.rcsb.org/download/{pdb_id}.pdb");
            let cif_url = format!("https://files.rcsb.org/download/{pdb_id}.cif");
            let (content, format, filename, source_url) = match https_get_allowlisted(&pdb_url) {
                Ok(text) if text.contains("ATOM  ") => (
                    text,
                    ReceptorFormat::Pdb,
                    format!("{pdb_id}.pdb"),
                    pdb_url,
                ),
                _ => {
                    let cif_text = https_get_allowlisted(&cif_url)?;
                    (
                        cif_text,
                        ReceptorFormat::Mmcif,
                        format!("{pdb_id}.cif"),
                        cif_url,
                    )
                }
            };
            let title = extract_structure_title(&content, format, &format!("RCSB PDB {pdb_id}"));

            let uploaded = core.register_receptor(UploadReceptorRequest {
                filename,
                content,
                id: Some(pdb_id.clone()),
                format: Some(format),
            })?;

            Ok(OnlineStructureFetchReport {
                source: "rcsb_pdb".to_string(),
                resolved_id: uploaded.summary.id.clone(),
                title,
                source_url,
                is_alphafold: false,
                summary: uploaded.summary,
                compute_ms: t0.elapsed().as_millis() as u32,
            })
        }
        "alphafold" | "afdb" | "uniprot" => {
            let acc = raw_query.to_ascii_uppercase();
            if !(4..=16).contains(&acc.len())
                || !acc
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
            {
                return Err(CoreError::InvalidMeasurement(format!(
                    "invalid UniProt accession {acc:?} (expected e.g. P00519)"
                )));
            }
            let meta_url = format!("https://alphafold.ebi.ac.uk/api/prediction/{acc}");
            let meta_text = https_get_allowlisted(&meta_url)?;
            let meta_json: serde_json::Value =
                serde_json::from_str(&meta_text).map_err(|e| CoreError::Parse {
                    id: acc.clone(),
                    reason: format!("invalid AlphaFold API JSON: {e}"),
                })?;
            let entry = if let Some(arr) = meta_json.as_array() {
                arr.first().ok_or_else(|| CoreError::ExternalBinaryFailed {
                    message: format!("UniProt accession {acc:?} was not found in AlphaFold DB"),
                    detail: None,
                })?
            } else {
                &meta_json
            };
            let pdb_url = entry
                .get("pdbUrl")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let cif_url = entry
                .get("cifUrl")
                .and_then(|v| v.as_str())
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string);
            let uniprot_desc = entry
                .get("uniprotDescription")
                .and_then(|v| v.as_str())
                .unwrap_or("AlphaFold Predicted Structure");
            let entry_id = entry
                .get("entryId")
                .and_then(|v| v.as_str())
                .unwrap_or(&acc);

            let (content, format, filename, source_url) = match (pdb_url, cif_url) {
                (Some(pu), Some(cu)) => match https_get_allowlisted(&pu) {
                    Ok(text) if text.contains("ATOM  ") => {
                        (text, ReceptorFormat::Pdb, format!("AF_{acc}.pdb"), pu)
                    }
                    _ => {
                        let text = https_get_allowlisted(&cu)?;
                        (text, ReceptorFormat::Mmcif, format!("AF_{acc}.cif"), cu)
                    }
                },
                (Some(pu), None) => {
                    let text = https_get_allowlisted(&pu)?;
                    (text, ReceptorFormat::Pdb, format!("AF_{acc}.pdb"), pu)
                }
                (None, Some(cu)) => {
                    let text = https_get_allowlisted(&cu)?;
                    (text, ReceptorFormat::Mmcif, format!("AF_{acc}.cif"), cu)
                }
                (None, None) => {
                    return Err(CoreError::ExternalBinaryFailed {
                        message: format!("AlphaFold DB returned no downloadable structure for {acc}"),
                        detail: None,
                    });
                }
            };

            let desired_id = format!("AF_{acc}");
            let uploaded = core.register_receptor(UploadReceptorRequest {
                filename,
                content,
                id: Some(desired_id),
                format: Some(format),
            })?;

            Ok(OnlineStructureFetchReport {
                source: "alphafold".to_string(),
                resolved_id: uploaded.summary.id.clone(),
                title: format!("{entry_id} · {uniprot_desc}"),
                source_url,
                is_alphafold: true,
                summary: uploaded.summary,
                compute_ms: t0.elapsed().as_millis() as u32,
            })
        }
        other => Err(CoreError::InvalidMeasurement(format!(
            "unsupported online structure source {other:?}; expected \"rcsb_pdb\" or \"alphafold\""
        ))),
    }
}

/// Fetches a 3D ligand conformer SDF from PubChem by name, CID, or SMILES and registers it into the ligand library.
pub fn fetch_online_ligand(
    core: &StudioCore,
    req: &OnlineLigandFetchRequest,
) -> Result<OnlineLigandFetchReport, CoreError> {
    let t0 = Instant::now();
    let q = req.query.trim();
    if q.is_empty() {
        return Err(CoreError::InvalidMeasurement(
            "enter a compound name, PubChem CID, or SMILES string".to_string(),
        ));
    }

    let raw_kind = req.query_kind.trim().to_ascii_lowercase();
    let is_auto = !matches!(raw_kind.as_str(), "cid" | "smiles" | "name");
    let kind = classify_pubchem_query_kind(&raw_kind, q);

    let try_fetch_sdf = |k: &str, query_str: &str, record_3d: bool| -> Result<(String, String), CoreError> {
        let url = build_pubchem_sdf_url(k, query_str, record_3d);
        let txt = https_get_allowlisted(&url)?;
        if txt.contains("V2000") || txt.contains("V3000") {
            Ok((txt, url))
        } else {
            Err(CoreError::Parse {
                id: query_str.to_string(),
                reason: "PubChem response did not contain a V2000/V3000 SDF block".to_string(),
            })
        }
    };

    // 1) Prefer 3D conformer; for salt SMILES (e.g. ChEMBL `.Cl` salts), try desalted parent 3D
    //    before ever falling back to flat 2D coordinates!
    let mut fetched: Option<(String, bool, String)> = None;
    if let Ok((txt, u)) = try_fetch_sdf(kind, q, true) {
        fetched = Some((txt, true, u));
    } else if kind == "smiles" {
        if let Some(parent) = desalt_smiles_parent(q) {
            if let Ok((txt, u)) = try_fetch_sdf("smiles", parent, true) {
                fetched = Some((txt, true, u));
            }
        }
    }

    // 2) If `auto` guessed `smiles` on a chemical name like `(2R)-...` and 3D failed, try `name` 3D first.
    if fetched.is_none() && is_auto && kind == "smiles" {
        if let Ok((txt, u)) = try_fetch_sdf("name", q, true) {
            fetched = Some((txt, true, u));
        }
    }

    // 3) Last resort: 2D SDF fallback (desalted parent for salt SMILES when available, then primary kind / auto-name).
    let (mut sdf_text, is_3d, used_url) = if let Some(ok) = fetched {
        ok
    } else if kind == "smiles" {
        if let Some(parent) = desalt_smiles_parent(q) {
            match try_fetch_sdf("smiles", parent, false) {
                Ok((txt, u)) => (txt, false, u),
                Err(_) => {
                    let (txt, u) = try_fetch_sdf(kind, q, false)?;
                    (txt, false, u)
                }
            }
        } else {
            match try_fetch_sdf(kind, q, false) {
                Ok((txt, u)) => (txt, false, u),
                Err(e) if is_auto => {
                    let (txt, u) = try_fetch_sdf("name", q, false).map_err(|_| e)?;
                    (txt, false, u)
                }
                Err(e) => return Err(e),
            }
        }
    } else {
        let (txt, u) = try_fetch_sdf(kind, q, false)?;
        (txt, false, u)
    };

    // Replace numeric PubChem title line with human-friendly label when requested
    if let Some(lbl) = req.label.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        if let Some(nl) = sdf_text.find('\n') {
            sdf_text = format!("{lbl}{}", &sdf_text[nl..]);
        }
    } else if kind == "name" {
        if let Some(nl) = sdf_text.find('\n') {
            sdf_text = format!("{q}{}", &sdf_text[nl..]);
        }
    }

    let clean_name = req
        .label
        .as_deref()
        .filter(|s| !s.trim().is_empty())
        .unwrap_or(q);
    let file_stem: String = clean_name
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '_' })
        .take(36)
        .collect();
    let up = core.register_ligands(UploadLigandsRequest {
        filename: format!("{file_stem}.sdf"),
        content: sdf_text,
        format: Some(LigandFormat::Sdf),
    })?;

    Ok(OnlineLigandFetchReport {
        query: q.to_string(),
        source_url: used_url,
        is_3d_conformer: is_3d,
        added_count: up.added.len(),
        ligand_ids: up.added.into_iter().map(|i| i.ligand_id).collect(),
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

/// Searches ChEMBL for a biological target and returns its top potent bioactive compounds (`IC50`/`Ki`/`Kd`).
pub fn search_chembl_target_actives(
    req: &ChemblTargetSearchRequest,
) -> Result<ChemblBioactivityReport, CoreError> {
    let t0 = Instant::now();
    let q = req.query.trim();
    if q.is_empty() {
        return Err(CoreError::InvalidMeasurement(
            "enter a target gene/name (e.g. ABL1, EGFR, CA2) or ChEMBL target ID".to_string(),
        ));
    }
    let limit = req.limit.clamp(3, 25);

    let (target_chembl_id, target_name, organism) = if q.to_ascii_uppercase().starts_with("CHEMBL")
        && q[6..].bytes().all(|b| b.is_ascii_digit())
    {
        let tid = q.to_ascii_uppercase();
        let t_url = format!(
            "https://www.ebi.ac.uk/chembl/api/data/target/{tid}.json?only=target_chembl_id,pref_name,organism,target_type"
        );
        let t_txt = https_get_allowlisted(&t_url)?;
        let tj: serde_json::Value = serde_json::from_str(&t_txt).unwrap_or_default();
        (
            tid,
            tj.get("pref_name")
                .and_then(|v| v.as_str())
                .unwrap_or(q)
                .to_string(),
            tj.get("organism")
                .and_then(|v| v.as_str())
                .unwrap_or("Unknown")
                .to_string(),
        )
    } else {
        // Use ChEMBL `only=` projection so responses stay ~2.5 KB instead of 270+ KB of PDB/GO xrefs.
        let search_url = format!(
            "https://www.ebi.ac.uk/chembl/api/data/target/search.json?q={}&limit=15&only=target_chembl_id,pref_name,organism,target_type",
            percent_encode_component(q)
        );
        let txt = https_get_allowlisted(&search_url)?;
        let json: serde_json::Value = serde_json::from_str(&txt).map_err(|e| CoreError::Parse {
            id: q.to_string(),
            reason: format!("invalid ChEMBL target JSON: {e}"),
        })?;
        let targets = json
            .get("targets")
            .and_then(|v| v.as_array())
            .ok_or_else(|| CoreError::ExternalBinaryFailed {
                message: format!("No ChEMBL target matched {q:?}"),
                detail: None,
            })?;
        // Prefer Homo sapiens SINGLE PROTEIN targets
        let picked = targets
            .iter()
            .find(|t| {
                t.get("organism").and_then(|v| v.as_str()) == Some("Homo sapiens")
                    && t.get("target_type").and_then(|v| v.as_str()) == Some("SINGLE PROTEIN")
            })
            .or_else(|| targets.first())
            .ok_or_else(|| CoreError::ExternalBinaryFailed {
                message: format!("No ChEMBL target matched {q:?}"),
                detail: None,
            })?;
        (
            picked
                .get("target_chembl_id")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string(),
            picked
                .get("pref_name")
                .and_then(|v| v.as_str())
                .unwrap_or(q)
                .to_string(),
            picked
                .get("organism")
                .and_then(|v| v.as_str())
                .unwrap_or("Unknown")
                .to_string(),
        )
    };

    if target_chembl_id.is_empty() {
        return Err(CoreError::ExternalBinaryFailed {
            message: format!("Failed to resolve ChEMBL target ID for {q:?}"),
            detail: None,
        });
    }

    let act_url = format!(
        "https://www.ebi.ac.uk/chembl/api/data/activity.json?target_chembl_id={target_chembl_id}&standard_type__in=IC50,Ki,Kd&pchembl_value__gte=6.0&standard_relation=%3D&order_by=-pchembl_value&limit={}&only=molecule_chembl_id,molecule_pref_name,canonical_smiles,standard_type,standard_value,standard_units,pchembl_value",
        limit * 4
    );
    let act_txt = https_get_allowlisted(&act_url)?;
    let act_json: serde_json::Value =
        serde_json::from_str(&act_txt).map_err(|e| CoreError::Parse {
            id: target_chembl_id.clone(),
            reason: format!("invalid ChEMBL activity JSON: {e}"),
        })?;

    let mut seen_mols = BTreeSet::new();
    let mut compounds = Vec::new();
    if let Some(arr) = act_json.get("activities").and_then(|v| v.as_array()) {
        for item in arr {
            let Some(mid) = item.get("molecule_chembl_id").and_then(|v| v.as_str()) else {
                continue;
            };
            let Some(smiles) = item
                .get("canonical_smiles")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
            else {
                continue;
            };
            if !seen_mols.insert(mid.to_string()) {
                continue;
            }
            let pref_name = item
                .get("molecule_pref_name")
                .and_then(|v| v.as_str())
                .filter(|s| !s.is_empty())
                .unwrap_or(mid)
                .to_string();
            let stype = item
                .get("standard_type")
                .and_then(|v| v.as_str())
                .unwrap_or("IC50")
                .to_string();
            let pchembl = item
                .get("pchembl_value")
                .and_then(|v| v.as_str().and_then(|s| s.parse::<f32>().ok()).or_else(|| v.as_f64().map(|x| x as f32)))
                .unwrap_or(6.0);
            let sunits = item
                .get("standard_units")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim();
            let raw_sval = item
                .get("standard_value")
                .and_then(|v| v.as_str().and_then(|s| s.parse::<f32>().ok()).or_else(|| v.as_f64().map(|x| x as f32)));
            let sval = match (raw_sval, sunits) {
                (Some(v), u) if u.eq_ignore_ascii_case("nM") && v.is_finite() && v > 0.0 => v,
                (Some(v), u) if (u.eq_ignore_ascii_case("uM") || u == "µM") && v.is_finite() && v > 0.0 => v * 1000.0,
                (Some(v), u) if u.eq_ignore_ascii_case("pM") && v.is_finite() && v > 0.0 => v * 0.001,
                _ => 10_f32.powf(9.0 - pchembl),
            };
            compounds.push(ChemblCompoundRow {
                molecule_chembl_id: mid.to_string(),
                pref_name,
                standard_type: stype,
                standard_value_nm: sval,
                pchembl_value: pchembl,
                canonical_smiles: smiles.to_string(),
            });
            if compounds.len() >= limit {
                break;
            }
        }
    }

    compounds.sort_by(|a, b| b.pchembl_value.total_cmp(&a.pchembl_value));

    Ok(ChemblBioactivityReport {
        query: q.to_string(),
        target_chembl_id,
        target_name,
        organism,
        compounds,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn allowlist_blocks_non_scientific_and_ssrf_urls() {
        let err1 = https_get_allowlisted("http://127.0.0.1:8080/secret");
        assert!(err1.is_err());
        let err2 = https_get_allowlisted("https://evil.example.com/payload.pdb");
        assert!(err2.is_err());
        let err3 = https_get_allowlisted("file:///etc/passwd");
        assert!(err3.is_err());
    }

    #[test]
    fn pubchem_url_builder_query_classifier_desalt_and_cif_title() {
        // SMILES containing `/` and `#` must use query param `?smiles=` (never path segment!)
        let url_slash = build_pubchem_sdf_url("smiles", "C/C=C/C#N", true);
        assert_eq!(
            url_slash,
            "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/smiles/SDF?smiles=C%2FC%3DC%2FC%23N&record_type=3d"
        );
        let url_name = build_pubchem_sdf_url("name", "Imatinib", true);
        assert_eq!(
            url_name,
            "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/name/Imatinib/SDF?record_type=3d"
        );

        // Auto-classification must not misclassify stereochemical/parenthesized drug names as SMILES
        assert_eq!(classify_pubchem_query_kind("auto", "5291"), "cid");
        assert_eq!(classify_pubchem_query_kind("auto", "Imatinib"), "name");
        assert_eq!(classify_pubchem_query_kind("auto", "(+)-catechin"), "name");
        assert_eq!(classify_pubchem_query_kind("auto", "N-(4-hydroxyphenyl)acetamide"), "name");
        assert_eq!(classify_pubchem_query_kind("auto", "Vitamin B12"), "name");
        assert_eq!(classify_pubchem_query_kind("auto", "CC(=O)Oc1ccccc1C(=O)O"), "smiles");
        assert_eq!(classify_pubchem_query_kind("auto", "C/C=C/C"), "smiles");

        // Desalting extracts largest parent fragment from ChEMBL salt SMILES
        assert_eq!(desalt_smiles_parent("COc1ccc(C#C)cc1.Cl"), Some("COc1ccc(C#C)cc1"));
        assert_eq!(desalt_smiles_parent("CCO"), None);

        // mmCIF _struct.title extraction
        let cif = "data_7L10\n_struct.title 'SARS-CoV-2 Mpro complex'\n";
        assert_eq!(
            extract_structure_title(cif, ReceptorFormat::Mmcif, "fallback"),
            "SARS-CoV-2 Mpro complex"
        );
        let cif_semi = "data_7L10\n_struct.title\n;Multi-line\ncryo-EM title\n;\n";
        assert_eq!(
            extract_structure_title(cif_semi, ReceptorFormat::Mmcif, "fallback"),
            "Multi-line cryo-EM title"
        );
    }

    #[test]
    fn pdb_and_mmcif_preserve_atom_b_factor_for_alphafold_plddt() {
        let pdb = "\
ATOM      1  CA  MET A   1       0.000   0.000   0.000  1.00 35.34           C
ATOM      2  CA  ASN A  62       3.800   0.000   0.000  1.00 96.94           C
END
";
        let parsed_pdb =
            crate::parse_pdb_text("AF_TEST", pdb, "00000000".to_string()).expect("parse pdb");
        assert_eq!(parsed_pdb.protein_atoms.len(), 2);
        assert!((parsed_pdb.protein_atoms[0].b_factor.unwrap() - 35.34).abs() < 0.01);
        assert!((parsed_pdb.protein_atoms[1].b_factor.unwrap() - 96.94).abs() < 0.01);

        let cif = "\
data_AF_TEST
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_seq_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
_atom_site.B_iso_or_equiv
ATOM 1 C CA MET A 1 0.000 0.000 0.000 41.25
ATOM 2 C CA ASN A 62 3.800 0.000 0.000 98.10
";
        let (parsed_cif, _) =
            crate::formats::cif::parse_cif_text("AF_CIF", cif, "00000000".to_string())
                .expect("parse cif");
        assert_eq!(parsed_cif.protein_atoms.len(), 2);
        assert!((parsed_cif.protein_atoms[0].b_factor.unwrap() - 41.25).abs() < 0.01);
        assert!((parsed_cif.protein_atoms[1].b_factor.unwrap() - 98.10).abs() < 0.01);
    }
}
