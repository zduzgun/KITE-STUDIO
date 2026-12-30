// SPDX-License-Identifier: Apache-2.0
//! Streaming Multi-Record SDF Indexer & Random-Access Reader (`v0.8.0` / `v1.0.0`).
//!
//! Designed for 100,000+ compound virtual screening libraries on desktop hardware without
//! loading the entire SDF into memory: scans via a fixed 64 KiB (`O(1)`) `BufReader` buffer,
//! builds a compact `O(N)` byte-offset span index (`offset`, `len`, `title`), computes a
//! streaming file SHA-256, preserves valid blank V2000/V3000 title lines, bounds individual
//! record sizes (`<= 64 MiB`), and reads individual records on demand via `Seek`.

use std::fs::File;
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom};
use std::path::Path;

use serde::{Deserialize, Serialize};

use crate::sha256::Sha256Hasher;
use crate::CoreError;

const MAX_SINGLE_SDF_RECORD_BYTES: u64 = 64 * 1024 * 1024;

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

/// Streams through a multi-record SDF file with a fixed 64 KiB read buffer, building a compact
/// `O(N)` byte-offset index and streaming SHA-256 without loading the full file into memory.
///
/// Preserves legitimate blank SDF Line-1 molecule titles (standard RDKit / OpenBabel output)
/// so V2000/V3000 header lines are never shifted.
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
    let mut rec_line_count: usize = 0;
    let mut rec_has_nonblank = false;
    let mut rec_title = String::new();

    loop {
        line_buf.clear();
        // Strictly bounded incremental line read: enforces MAX_SINGLE_SDF_RECORD_BYTES BEFORE
        // appending each buffered chunk so a huge newline-free record can never allocate unbounded RAM.
        let mut line_bytes: usize = 0;
        loop {
            let chunk = reader.fill_buf().map_err(|source| CoreError::Io {
                path: path.display().to_string(),
                source,
            })?;
            if chunk.is_empty() {
                break;
            }
            let (take, found_nl) = match chunk.iter().position(|&b| b == b'\n') {
                Some(nl_idx) => (nl_idx + 1, true),
                None => (chunk.len(), false),
            };
            let next_pending = cur_offset
                .saturating_sub(rec_start)
                .saturating_add(line_bytes as u64)
                .saturating_add(take as u64);
            if next_pending > MAX_SINGLE_SDF_RECORD_BYTES {
                return Err(CoreError::Parse {
                    id: path.display().to_string(),
                    reason: format!(
                        "SDF record #{} exceeds maximum allowed single-record size ({} bytes > {} bytes)",
                        spans.len() + 1,
                        next_pending,
                        MAX_SINGLE_SDF_RECORD_BYTES
                    ),
                });
            }
            let slice = &chunk[..take];
            hasher.update(slice);
            // We only need line contents to detect title (line 0) and `$$$$` terminator; cap line_buf
            // cleanly at 8 KiB while still hashing and advancing exact byte offsets for very long lines.
            if line_buf.len() < 8192 {
                let keep = (8192 - line_buf.len()).min(slice.len());
                line_buf.extend_from_slice(&slice[..keep]);
            }
            line_bytes += take;
            reader.consume(take);
            if found_nl {
                break;
            }
        }
        if line_bytes == 0 {
            break;
        }
        let n = line_bytes;

        let trimmed = trim_ascii_line(&line_buf);
        if rec_line_count == 0 {
            // Line 1 of every SDF record is the molecule title (which MAY legitimately be blank!).
            // Never advance `rec_start` past an empty title line.
            rec_start = cur_offset;
            rec_title = String::from_utf8_lossy(trimmed).into_owned();
        }
        if !trimmed.is_empty() {
            rec_has_nonblank = true;
        }
        rec_line_count += 1;
        cur_offset += n as u64;

        if trimmed == b"$$$$" {
            let rec_len = cur_offset.saturating_sub(rec_start);
            if rec_has_nonblank && rec_len > 0 {
                let idx = spans.len();
                let title = if rec_title.is_empty() {
                    format!("compound_{}", idx + 1)
                } else {
                    std::mem::take(&mut rec_title)
                };
                spans.push(SdfRecordSpan {
                    index: idx,
                    byte_offset: rec_start,
                    byte_len: rec_len as u32,
                    title,
                });
            }
            rec_start = cur_offset;
            rec_line_count = 0;
            rec_has_nonblank = false;
            rec_title.clear();
        }
    }

    // Handle final record without trailing `$$$$` (ignoring pure trailing blank lines at EOF)
    if rec_has_nonblank && cur_offset > rec_start {
        let rec_len = cur_offset - rec_start;
        if rec_len > MAX_SINGLE_SDF_RECORD_BYTES {
            return Err(CoreError::Parse {
                id: path.display().to_string(),
                reason: format!(
                    "Final SDF record exceeds maximum allowed single-record size ({rec_len} bytes)"
                ),
            });
        }
        let idx = spans.len();
        let title = if rec_title.is_empty() {
            format!("compound_{}", idx + 1)
        } else {
            rec_title
        };
        spans.push(SdfRecordSpan {
            index: idx,
            byte_offset: rec_start,
            byte_len: rec_len as u32,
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
    if u64::from(span.byte_len) > MAX_SINGLE_SDF_RECORD_BYTES {
        return Err(CoreError::Parse {
            id: path.display().to_string(),
            reason: format!("SDF span byte_len {} exceeds safety cap", span.byte_len),
        });
    }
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
