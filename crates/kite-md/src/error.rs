use kite_proto::ProtoError;
use std::path::Path;
use thiserror::Error;

/// Extracts a safe user-facing filename (basename only, never leaking local directory paths)
/// while preserving spaces and UTF-8 characters (`KS-22`).
pub(crate) fn display_filename(raw: &str) -> String {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return "file".to_string();
    }
    let after_slash = trimmed
        .rsplit(['/', '\\'])
        .next()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .or_else(|| Path::new(trimmed).file_name().and_then(|s| s.to_str()))
        .unwrap_or("file");
    let cleaned: String = after_slash.chars().filter(|c| !c.is_control()).collect();
    if cleaned.is_empty() {
        "file".to_string()
    } else {
        cleaned
    }
}

/// Errors returned by pure-Rust MD topology/trajectory parsing and analysis.
#[derive(Debug, Error)]
pub enum MdError {
    #[error("MD session {0:?} not found")]
    SessionNotFound(String),

    #[error("invalid MD input: {0}")]
    InvalidInput(String),

    #[error("I/O error on \"{}\": {source}", display_filename(path))]
    Io {
        path: String,
        #[source]
        source: std::io::Error,
    },

    #[error("protocol framing error: {0}")]
    Proto(#[from] ProtoError),
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ks22_md_display_filename_strips_directories_and_preserves_utf8() {
        assert_eq!(
            display_filename(r"C:\Users\researcher\AppData\Local\bad.xtc"),
            "bad.xtc"
        );
        assert_eq!(
            display_filename("/home/researcher/proj/bozuk yörünge.xtc"),
            "bozuk yörünge.xtc"
        );
        let io_err = MdError::Io {
            path: r"C:\Users\Private\secret\bad.xtc".to_string(),
            source: std::io::Error::new(std::io::ErrorKind::NotFound, "missing"),
        };
        let msg = io_err.to_string();
        assert!(msg.contains("bad.xtc"), "expected basename in: {msg}");
        assert!(!msg.contains("Private"), "must not leak local dirs: {msg}");
        assert!(!msg.contains(r"C:\"), "must not leak drive prefix: {msg}");
    }
}
