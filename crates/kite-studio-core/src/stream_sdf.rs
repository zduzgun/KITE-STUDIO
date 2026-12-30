// SPDX-License-Identifier: Apache-2.0
//! O(1)-Memory Streaming Multi-Record SDF Indexer & Random-Access Reader (`v0.8.0`).
//!
//! Designed for 100,000+ compound virtual screening libraries on desktop hardware without
//! loading the entire SDF into memory. Scans via a fixed 64 KiB `BufReader` buffer, records
//! compact byte-offset spans (`offset`, `len`, `title`), computes a streaming file SHA-256,
//! and reads individual records on demand via `Seek`.

use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::sha256::Sha256Hasher;
use crate::CoreError;

/// Compact byte-offset span of a single molecule record inside an SDF file.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SdfRecordSpan {
    pub index: usize,
    pub byte_offset: u64,
    pub byte_len: u32,
    pub title: String,
}

/// Streaming index summary over a multi-record SDF library.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SdfStreamIndex {
    pub file_bytes: u64,
    pub file_sha256: String,
    pub record_count: usize,
    pub spans: Vec<SdfRecordSpan>,
}

/// Streams through a multi-record SDF file with a fixed 64 KiB buffer, building a compact
/// byte-offset index and streaming SHA-256 without loading the full file into memory.
pub fn index_sdf_file_streaming(path: &Path) -> Result<SdfStreamIndex, CoreError> {
    let file = File::open(path).map_err(|source| CoreError::Io {
        path: path.display().to_string(),
        source,
    })?;
    let file_bytes = file
        .metadata()
        .map_err(|source| CoreError::Io {
            path: path.display().to_string(),
            source,
        })?
        .len();

    let mut reader = BufReader::with_capacity(64 * 1024, file);
    let mut hasher = Sha256Hasher::new();
    let mut spans: Vec<SdfRecordSpan> = Vec::new();

    let mut line_buf: Vec<u8> = Vec::with_capacity(256);
    let mut cur_offset: u64 = 0;
    let mut rec_start: u64 = 0;
    let mut rec_has_content = false;
    let mut rec_title = String::new();
    let mut first_line_of_rec = true;

    loop {
        line_buf.clear();
        let n = reader
            .read_until(b'\n', &mut line_buf)
            .map_err(|source| CoreError::Io {
                path: path.display().to_string(),
                source,
            })?;
        if n == 0 {
            break;
        }
        hasher.update(&line_buf);

        let trimmed = trim_ascii_line(&line_buf);
        if first_line_of_rec {
            if trimmed.is_empty() && !rec_has_content {
                // Skip leading blank lines between records
                cur_offset += n as u64;
                rec_start = cur_offset;
                continue;
            }
            rec_title = String::from_utf8_lossy(trimmed).into_owned();
            first_line_of_rec = false;
            rec_has_content = true;
        }

        cur_offset += n as u64;

        if trimmed == b"$$$$" {
            let rec_len = cur_offset.saturating_sub(rec_start);
            if rec_has_content && rec_len > 0 {
                let idx = spans.len();
                let title = if rec_title.is_empty() {
                    format!("compound_{}", idx + 1)
                } else {
                    std::mem::take(&mut rec_title)
                };
                spans.push(SdfRecordSpan {
                    index: idx,
                    byte_offset: rec_start,
                    byte_len: rec_len.min(u64::from(u32::MAX)) as u32,
                    title,
                });
            }
            rec_start = cur_offset;
            rec_has_content = false;
            rec_title.clear();
            first_line_of_rec = true;
        }
    }

    // Handle final record without trailing `$$$$`
    if rec_has_content && cur_offset > rec_start {
        let rec_len = cur_offset - rec_start;
        let idx = spans.len();
        let title = if rec_title.is_empty() {
            format!("compound_{}", idx + 1)
        } else {
            rec_title
        };
        spans.push(SdfRecordSpan {
            index: idx,
            byte_offset: rec_start,
            byte_len: rec_len.min(u64::from(u32::MAX)) as u32,
            title,
        });
    }

    let file_sha256 = hasher.finalize_hex();
    let record_count = spans.len();
    Ok(SdfStreamIndex {
        file_bytes,
        file_sha256,
        record_count,
        spans,
    })
}

/// Reads a single SDF molecule record on demand from its byte offset span.
pub fn read_sdf_record_at(path: &Path, span: &SdfRecordSpan) -> Result<String, CoreError> {
    let mut file = File::open(path).map_err(|source| CoreError::Io {
        path: path.display().to_string(),
        source,
    })?;
    file.seek(SeekFrom::Start(span.byte_offset))
        .map_err(|source| CoreError::Io {
            path: path.display().to_string(),
            source,
        })?;
    let mut buf = vec![0u8; span.byte_len as usize];
    file.read_exact(&mut buf).map_err(|source| CoreError::Io {
        path: path.display().to_string(),
        source,
    })?;
    Ok(String::from_utf8_lossy(&buf).into_owned())
}

fn trim_ascii_line(raw: &[u8]) -> &[u8] {
    let mut s = raw;
    while let Some(&last) = s.last() {
        if last == b'\n' || last == b'\r' || last == b' ' || last == b'\t' {
            s = &s[..s.len() - 1];
        } else {
            break;
        }
    }
    while let Some(&first) = s.first() {
        if first == b' ' || first == b'\t' {
            s = &s[1..];
        } else {
            break;
        }
    }
    s
}
