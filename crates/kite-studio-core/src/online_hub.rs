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
    let timeout_str = timeout_secs.max(5).to_string();
    let mut cmd = Command::new(curl_bin);
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let output = cmd
        .args([
            "--proto",
            "=https",
            "--tlsv1.2",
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
            "KITE-Studio/0.3.0 (Scientific Molecular Workbench)",
            url,
        ])
        .output()
        .map_err(|e| CoreError::Io {
            path: url.to_string(),
            source: e,
        })?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(CoreError::ExternalBinaryFailed {
            message: format!("Online fetch failed for {url}"),
            detail: if stderr.is_empty() { None } else { Some(stderr) },
        });
    }

    if output.stdout.len() > max_bytes {
        return Err(CoreError::InvalidMeasurement(format!(
            "downloaded payload ({} bytes) exceeded limit ({max_bytes} bytes)",
            output.stdout.len()
        )));
    }

    Ok(output.stdout)
}

/// Fetches UTF-8 text from one of the strictly allowlisted scientific HTTPS origins via `curl`.
fn https_get_allowlisted(url: &str) -> Result<String, CoreError> {
    let bytes = https_get_bytes_allowlisted(url, 26_214_400, 25)?;
    String::from_utf8(bytes).map_err(|e| CoreError::Parse {
        id: url.to_string(),
        reason: format!("non-UTF-8 response: {e}"),
    })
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
            let title = content
                .lines()
                .find(|l| l.starts_with("TITLE"))
                .map(|l| l.trim_start_matches("TITLE").trim().to_string())
                .filter(|s| !s.is_empty())
                .unwrap_or_else(|| format!("RCSB PDB {pdb_id}"));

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
            let entry = meta_json
                .as_array()
                .and_then(|arr| arr.first())
                .unwrap_or(&meta_json);
            let pdb_url = entry
                .get("pdbUrl")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let cif_url = entry
                .get("cifUrl")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let uniprot_desc = entry
                .get("uniprotDescription")
                .and_then(|v| v.as_str())
                .unwrap_or("AlphaFold Predicted Structure");
            let entry_id = entry
                .get("entryId")
                .and_then(|v| v.as_str())
                .unwrap_or(&acc);

            let (content, format, filename, source_url) = if let Some(u) = pdb_url {
                let text = https_get_allowlisted(&u)?;
                (text, ReceptorFormat::Pdb, format!("AF_{acc}.pdb"), u)
            } else if let Some(u) = cif_url {
                let text = https_get_allowlisted(&u)?;
                (text, ReceptorFormat::Mmcif, format!("AF_{acc}.cif"), u)
            } else {
                return Err(CoreError::ExternalBinaryFailed {
                    message: format!("AlphaFold DB returned no downloadable structure for {acc}"),
                    detail: None,
                });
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

    let kind = match req.query_kind.trim().to_ascii_lowercase().as_str() {
        "cid" => "cid",
        "smiles" => "smiles",
        "name" => "name",
        _ => {
            if q.bytes().all(|b| b.is_ascii_digit()) {
                "cid"
            } else if q.contains('=')
                || q.contains('#')
                || q.contains('(')
                || q.contains('[')
                || (q.contains('c') && q.contains('1'))
            {
                "smiles"
            } else {
                "name"
            }
        }
    };

    let enc = percent_encode_component(q);
    let url_3d = format!(
        "https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/{kind}/{enc}/SDF?record_type=3d"
    );
    let url_2d = format!("https://pubchem.ncbi.nlm.nih.gov/rest/pug/compound/{kind}/{enc}/SDF");

    let (mut sdf_text, is_3d, used_url) = match https_get_allowlisted(&url_3d) {
        Ok(txt) if txt.contains("V2000") || txt.contains("V3000") => (txt, true, url_3d),
        _ => {
            let txt = https_get_allowlisted(&url_2d)?;
            (txt, false, url_2d)
        }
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
        let t_url = format!("https://www.ebi.ac.uk/chembl/api/data/target/{tid}.json");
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
        let search_url = format!(
            "https://www.ebi.ac.uk/chembl/api/data/target/search.json?q={}&limit=5",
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
        "https://www.ebi.ac.uk/chembl/api/data/activity.json?target_chembl_id={target_chembl_id}&standard_type__in=IC50,Ki,Kd&pchembl_value__gte=6.0&limit={}",
        limit * 3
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
            let sval = item
                .get("standard_value")
                .and_then(|v| v.as_str().and_then(|s| s.parse::<f32>().ok()).or_else(|| v.as_f64().map(|x| x as f32)))
                .unwrap_or(0.0);
            let pchembl = item
                .get("pchembl_value")
                .and_then(|v| v.as_str().and_then(|s| s.parse::<f32>().ok()).or_else(|| v.as_f64().map(|x| x as f32)))
                .unwrap_or(6.0);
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
}
