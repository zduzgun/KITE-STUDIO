// SPDX-License-Identifier: Apache-2.0
//! Windows WSL2 detection, cross-platform Windows-to-WSL path translation, and safe non-shell
//! argument marshaling for Linux-only docking engines (e.g., GNINA v1.3, smina).

use std::sync::OnceLock;

use crate::CoreError;

/// Cached host WSL2 availability and default distribution metadata.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct WslStatus {
    pub available: bool,
    pub default_distro: Option<String>,
    pub distros: Vec<String>,
    pub note: Option<String>,
}

static WSL_STATUS_CACHE: OnceLock<WslStatus> = OnceLock::new();

/// Parses `wsl.exe -l -q` output (which Windows frequently emits as UTF-16LE with NUL bytes).
pub fn parse_wsl_list_output(raw: &[u8]) -> Vec<String> {
    if raw.is_empty() {
        return Vec::new();
    }
    let decoded = if raw.len() >= 2 && raw[0] == 0xFF && raw[1] == 0xFE {
        decode_utf16le(&raw[2..])
    } else if raw.iter().skip(1).step_by(2).take(16).filter(|&&b| b == 0).count() >= 4 {
        decode_utf16le(raw)
    } else {
        String::from_utf8_lossy(raw).into_owned()
    };

    decoded
        .lines()
        .map(|l| l.trim_matches(|c: char| c.is_whitespace() || c == '\u{feff}' || c == '\0'))
        .filter(|l| !l.is_empty())
        .filter(|l| !l.to_ascii_lowercase().starts_with("windows subsystem for linux"))
        .map(str::to_string)
        .collect()
}

fn decode_utf16le(bytes: &[u8]) -> String {
    let mut u16s = Vec::with_capacity(bytes.len() / 2);
    for &chunk in bytes.as_chunks::<2>().0 {
        u16s.push(u16::from_le_bytes(chunk));
    }
    String::from_utf16_lossy(&u16s)
}

/// Detects whether WSL2 is installed and ready on the current host (cached on first call).
pub fn detect_wsl2() -> WslStatus {
    WSL_STATUS_CACHE
        .get_or_init(detect_wsl2_uncached)
        .clone()
}

#[cfg(windows)]
fn detect_wsl2_uncached() -> WslStatus {
    use std::path::Path;
    use crate::apex::external::run_command_with_timeout;

    let out = run_command_with_timeout(
        Path::new("wsl.exe"),
        &["-l".to_string(), "-q".to_string()],
        None,
        4,
    );
    match out {
        Ok(res) if res.success => {
            let distros = parse_wsl_list_output(&res.stdout);
            if let Some(first) = distros.first().cloned() {
                WslStatus {
                    available: true,
                    default_distro: Some(first),
                    distros,
                    note: None,
                }
            } else {
                WslStatus {
                    available: false,
                    default_distro: None,
                    distros: Vec::new(),
                    note: Some(
                        "WSL2 is installed without a Linux distribution. Run `wsl --install` in PowerShell, then restart Windows."
                            .to_string(),
                    ),
                }
            }
        }
        _ => WslStatus {
            available: false,
            default_distro: None,
            distros: Vec::new(),
            note: Some(
                "WSL2 not detected. Run `wsl --install` in an elevated PowerShell prompt to enable Linux docking engines (GNINA v1.3, smina) on Windows."
                    .to_string(),
            ),
        },
    }
}

#[cfg(not(windows))]
fn detect_wsl2_uncached() -> WslStatus {
    WslStatus {
        available: false,
        default_distro: None,
        distros: Vec::new(),
        note: None,
    }
}

/// Converts a Windows absolute path (e.g. `C:\Users\Alice\work\rec.pdbqt` or `\\?\D:\a b\lig.sdf`)
/// into its canonical WSL2 mount path (`/mnt/c/Users/Alice/work/rec.pdbqt`).
///
/// Already-POSIX absolute paths (`/mnt/...`, `/home/...`, `/usr/...`) are preserved verbatim after
/// control-character validation. Works identically on all operating systems for deterministic tests.
pub fn win_to_wsl_path(raw: &str) -> Result<String, CoreError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(CoreError::InvalidDockingConfig {
            field: "wsl_path".to_string(),
            reason: "path cannot be empty".to_string(),
        });
    }
    if trimmed.bytes().any(|b| b < 0x20 || b == 0x7F) {
        return Err(CoreError::InvalidDockingConfig {
            field: "wsl_path".to_string(),
            reason: "path contains forbidden control characters".to_string(),
        });
    }

    // Strip Windows verbatim prefix `\\?\` when present.
    let stripped = if let Some(rest) = trimmed.strip_prefix(r"\\?\UNC\") {
        return Err(CoreError::InvalidDockingConfig {
            field: "wsl_path".to_string(),
            reason: format!("UNC network paths are not directly mounted in WSL2: \\\\{rest}"),
        });
    } else if let Some(rest) = trimmed.strip_prefix(r"\\?\") {
        rest
    } else {
        trimmed
    };

    if stripped.starts_with(r"\\") {
        return Err(CoreError::InvalidDockingConfig {
            field: "wsl_path".to_string(),
            reason: format!("UNC network paths are not directly mounted in WSL2: {stripped}"),
        });
    }

    // Already a POSIX absolute path (e.g. `/mnt/c/...` or `/home/...`).
    if stripped.starts_with('/') {
        if stripped.contains('\\') {
            return Err(CoreError::InvalidDockingConfig {
                field: "wsl_path".to_string(),
                reason: format!("mixed POSIX/Windows separators in path: {stripped}"),
            });
        }
        return Ok(stripped.to_string());
    }

    // Windows drive path: `C:\...` or `C:/...` or bare `C:`
    let bytes = stripped.as_bytes();
    if bytes.len() >= 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' {
        let drive = (bytes[0] as char).to_ascii_lowercase();
        let rest = &stripped[2..];
        if !rest.is_empty() && !rest.starts_with('\\') && !rest.starts_with('/') {
            return Err(CoreError::InvalidDockingConfig {
                field: "wsl_path".to_string(),
                reason: format!(
                    "drive-relative Windows path cannot be translated to WSL2: {stripped}"
                ),
            });
        }
        let normalized_rest = rest
            .replace('\\', "/")
            .trim_start_matches('/')
            .to_string();
        if normalized_rest.is_empty() {
            return Ok(format!("/mnt/{drive}"));
        }
        // Collapse repeated slashes safely while preserving spaces & Unicode.
        let mut segments = Vec::new();
        for seg in normalized_rest.split('/') {
            if seg.is_empty() || seg == "." {
                continue;
            }
            if seg == ".." {
                return Err(CoreError::InvalidDockingConfig {
                    field: "wsl_path".to_string(),
                    reason: format!("path traversal segments are disallowed in WSL2 bridge: {stripped}"),
                });
            }
            segments.push(seg);
        }
        if segments.is_empty() {
            return Ok(format!("/mnt/{drive}"));
        }
        return Ok(format!("/mnt/{drive}/{}", segments.join("/")));
    }

    Err(CoreError::InvalidDockingConfig {
        field: "wsl_path".to_string(),
        reason: format!("expected absolute Windows drive path or POSIX path, got {stripped:?}"),
    })
}

/// Validates and builds `wsl.exe` argument list without invoking any shell (`sh -c`), preventing
/// command-injection issues even when paths contain spaces or shell metacharacters.
pub fn build_wsl_exec_args(
    distro: Option<&str>,
    linux_binary: &str,
    args: &[String],
) -> Result<Vec<String>, CoreError> {
    let bin = linux_binary.trim();
    if bin.is_empty() || bin.bytes().any(|b| b < 0x20 || b == 0x7F) {
        return Err(CoreError::InvalidDockingConfig {
            field: "wsl_binary".to_string(),
            reason: "WSL2 binary path is empty or contains invalid control characters".to_string(),
        });
    }
    let mut out = Vec::with_capacity(args.len() + 4);
    if let Some(d) = distro.map(str::trim).filter(|s| !s.is_empty()) {
        if d.bytes().any(|b| b < 0x20 || b == 0x7F) || d.starts_with('-') {
            return Err(CoreError::InvalidDockingConfig {
                field: "wsl_distro".to_string(),
                reason: format!("invalid WSL2 distribution name: {d:?}"),
            });
        }
        out.push("-d".to_string());
        out.push(d.to_string());
    }
    out.push("--".to_string());
    out.push(bin.to_string());
    for arg in args {
        if arg.bytes().any(|b| b == 0 || b == b'\r' || b == b'\n') {
            return Err(CoreError::InvalidDockingConfig {
                field: "wsl_args".to_string(),
                reason: "WSL2 argument contains NUL or newline control characters".to_string(),
            });
        }
        out.push(arg.clone());
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_windows_paths_with_spaces_and_verbatim_prefix_to_wsl() {
        assert_eq!(
            win_to_wsl_path(r"C:\Users\Alice\AppData\Local\KITE-STUDIO\engines\gnina\gnina")
                .expect("standard path"),
            "/mnt/c/Users/Alice/AppData/Local/KITE-STUDIO/engines/gnina/gnina"
        );
        assert_eq!(
            win_to_wsl_path(r"\\?\D:\My Research\2HYY complex\receptor.pdbqt")
                .expect("verbatim path with spaces"),
            "/mnt/d/My Research/2HYY complex/receptor.pdbqt"
        );
        assert_eq!(
            win_to_wsl_path("e:/data//nested/./ligand.sdf").expect("forward slash path"),
            "/mnt/e/data/nested/ligand.sdf"
        );
        assert_eq!(
            win_to_wsl_path("C:\\").expect("drive root"),
            "/mnt/c"
        );
        assert_eq!(
            win_to_wsl_path("/mnt/c/already/posix/gnina").expect("already posix"),
            "/mnt/c/already/posix/gnina"
        );
    }

    #[test]
    fn rejects_unsafe_or_non_absolute_wsl_paths() {
        assert!(win_to_wsl_path("").is_err());
        assert!(win_to_wsl_path("relative\\file.pdb").is_err());
        assert!(win_to_wsl_path("C:relative.pdb").is_err());
        assert!(win_to_wsl_path(r"C:\Users\..\Windows\cmd.exe").is_err());
        assert!(win_to_wsl_path(r"\\server\share\file.pdb").is_err());
        assert!(win_to_wsl_path("C:\\bad\0path").is_err());
    }

    #[test]
    fn parses_utf16le_and_utf8_wsl_distro_listings() {
        // UTF-16LE with BOM: "Ubuntu-24.04\r\nDebian\r\n"
        let utf16_text = "Ubuntu-24.04\r\nDebian\r\n";
        let mut raw = vec![0xFFu8, 0xFEu8];
        for cu in utf16_text.encode_utf16() {
            raw.extend_from_slice(&cu.to_le_bytes());
        }
        assert_eq!(
            parse_wsl_list_output(&raw),
            vec!["Ubuntu-24.04".to_string(), "Debian".to_string()]
        );

        let utf8 = b"Ubuntu\n";
        assert_eq!(parse_wsl_list_output(utf8), vec!["Ubuntu".to_string()]);
    }

    #[test]
    fn builds_safe_non_shell_wsl_exec_args() {
        let args = vec![
            "--receptor".to_string(),
            "/mnt/c/Users/Alice; rm -rf /tmp/x/rec.pdbqt".to_string(),
        ];
        let cmd = build_wsl_exec_args(Some("Ubuntu-24.04"), "/mnt/c/engines/gnina", &args)
            .expect("valid wsl args");
        assert_eq!(
            cmd,
            vec![
                "-d",
                "Ubuntu-24.04",
                "--",
                "/mnt/c/engines/gnina",
                "--receptor",
                "/mnt/c/Users/Alice; rm -rf /tmp/x/rec.pdbqt"
            ]
        );
        assert!(build_wsl_exec_args(Some("-bad"), "/usr/bin/smina", &[]).is_err());
        assert!(build_wsl_exec_args(None, "/usr/bin/smina", &["ok\nbad".to_string()]).is_err());
    }
}
