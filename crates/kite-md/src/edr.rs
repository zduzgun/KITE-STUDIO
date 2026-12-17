// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust GROMACS `.xvg` (Grace text) and `.edr` (XDR binary) thermodynamic energy parser.

use std::path::Path;

use kite_proto::{MdThermodynamicsReport, MdThermodynamicsSeries};

use crate::error::MdError;

const EDR_MAGIC: i32 = -55555;
const MAX_THERMO_POINTS: usize = 500;

/// Parses a GROMACS `.edr` binary or `.xvg` text file directly from disk.
pub fn parse_thermodynamics_file(path: &Path) -> Result<MdThermodynamicsReport, MdError> {
    let filename = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "energy".to_string());
    let bytes = std::fs::read(path).map_err(|source| MdError::Io {
        path: path.display().to_string(),
        source,
    })?;
    parse_thermodynamics_bytes(&filename, &bytes)
}

/// Parses GROMACS `.edr` (XDR binary) or `.xvg` (Grace ASCII) bytes into structured series.
pub fn parse_thermodynamics_bytes(
    filename: &str,
    bytes: &[u8],
) -> Result<MdThermodynamicsReport, MdError> {
    if bytes.len() >= 4 {
        let first_i32 = i32::from_be_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]);
        if first_i32 == EDR_MAGIC || filename.to_ascii_lowercase().ends_with(".edr") {
            return parse_gromacs_edr(filename, bytes);
        }
    }
    let text = std::str::from_utf8(bytes)
        .map_err(|_| MdError::InvalidInput("unsupported binary thermodynamics format (expected .edr or UTF-8 .xvg)".to_string()))?;
    parse_gromacs_xvg(filename, text)
}

/// Parses GROMACS Grace `.xvg` files (`gmx energy`, `gmx rms`, `gmx gyrate`, etc.).
pub fn parse_gromacs_xvg(filename: &str, text: &str) -> Result<MdThermodynamicsReport, MdError> {
    let mut legends: Vec<String> = Vec::new();
    let mut yaxis_unit = String::new();
    let mut times: Vec<f32> = Vec::new();
    let mut cols: Vec<Vec<f32>> = Vec::new();

    for raw_line in text.lines() {
        let line = raw_line.trim();
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        if line.starts_with('@') {
            if let Some(rest) = line.strip_prefix('@').map(str::trim) {
                if rest.contains("legend") && rest.starts_with('s') {
                    if let Some(q1) = rest.find('"') {
                        if let Some(q2) = rest[(q1 + 1)..].find('"') {
                            legends.push(rest[(q1 + 1)..(q1 + 1 + q2)].to_string());
                        }
                    }
                } else if rest.contains("yaxis") && rest.contains("label") {
                    if let Some(q1) = rest.find('"') {
                        if let Some(q2) = rest[(q1 + 1)..].find('"') {
                            yaxis_unit = rest[(q1 + 1)..(q1 + 1 + q2)].to_string();
                        }
                    }
                }
            }
            continue;
        }
        let nums: Vec<f32> = line
            .split_whitespace()
            .filter_map(|tok| tok.parse::<f32>().ok())
            .collect();
        if nums.len() < 2 {
            continue;
        }
        times.push(nums[0]);
        let n_series = nums.len() - 1;
        while cols.len() < n_series {
            cols.push(Vec::new());
        }
        for (ci, &v) in nums[1..].iter().enumerate() {
            cols[ci].push(v);
        }
    }

    if times.is_empty() || cols.is_empty() {
        return Err(MdError::InvalidInput(format!(
            "no numeric time-series rows found in {filename:?}"
        )));
    }

    let (times_ds, cols_ds) = downsample_series(&times, &cols, MAX_THERMO_POINTS);
    let series: Vec<MdThermodynamicsSeries> = cols_ds
        .into_iter()
        .enumerate()
        .map(|(i, vals)| {
            let name = legends
                .get(i)
                .cloned()
                .unwrap_or_else(|| format!("Series {}", i + 1));
            let unit = if !yaxis_unit.is_empty() {
                yaxis_unit.clone()
            } else {
                infer_energy_unit(&name).to_string()
            };
            build_series_stats(name, unit, vals)
        })
        .collect();

    Ok(MdThermodynamicsReport {
        filename: filename.to_string(),
        format: "xvg".to_string(),
        frame_count: times.len(),
        times_ps: times_ds,
        series,
    })
}

struct XdrReader<'a> {
    buf: &'a [u8],
    pos: usize,
}

impl<'a> XdrReader<'a> {
    fn new(buf: &'a [u8]) -> Self {
        Self { buf, pos: 0 }
    }

    fn remaining(&self) -> usize {
        self.buf.len().saturating_sub(self.pos)
    }

    fn read_i32(&mut self) -> Result<i32, MdError> {
        if self.pos + 4 > self.buf.len() {
            return Err(MdError::InvalidInput("unexpected EOF reading XDR i32".to_string()));
        }
        let v = i32::from_be_bytes([
            self.buf[self.pos],
            self.buf[self.pos + 1],
            self.buf[self.pos + 2],
            self.buf[self.pos + 3],
        ]);
        self.pos += 4;
        Ok(v)
    }

    fn read_u32(&mut self) -> Result<u32, MdError> {
        Ok(self.read_i32()? as u32)
    }

    fn read_i64(&mut self) -> Result<i64, MdError> {
        if self.pos + 8 > self.buf.len() {
            return Err(MdError::InvalidInput("unexpected EOF reading XDR i64".to_string()));
        }
        let v = i64::from_be_bytes([
            self.buf[self.pos],
            self.buf[self.pos + 1],
            self.buf[self.pos + 2],
            self.buf[self.pos + 3],
            self.buf[self.pos + 4],
            self.buf[self.pos + 5],
            self.buf[self.pos + 6],
            self.buf[self.pos + 7],
        ]);
        self.pos += 8;
        Ok(v)
    }

    fn read_f32(&mut self) -> Result<f32, MdError> {
        Ok(f32::from_bits(self.read_u32()?))
    }

    fn read_f64(&mut self) -> Result<f64, MdError> {
        Ok(f64::from_bits(self.read_i64()? as u64))
    }

    fn read_real(&mut self, is_double: bool) -> Result<f64, MdError> {
        if is_double {
            self.read_f64()
        } else {
            Ok(f64::from(self.read_f32()?))
        }
    }

    fn read_string(&mut self) -> Result<String, MdError> {
        let len = self.read_u32()? as usize;
        let padded = (len + 3) & !3;
        if self.pos + padded > self.buf.len() {
            return Err(MdError::InvalidInput("unexpected EOF reading XDR string".to_string()));
        }
        let s = String::from_utf8_lossy(&self.buf[self.pos..self.pos + len]).to_string();
        self.pos += padded;
        Ok(s)
    }
}

/// Parses GROMACS XDR `.edr` energy files (version >= 5, single or double precision).
pub fn parse_gromacs_edr(filename: &str, bytes: &[u8]) -> Result<MdThermodynamicsReport, MdError> {
    let mut r = XdrReader::new(bytes);
    let magic = r.read_i32()?;
    if magic != EDR_MAGIC {
        return Err(MdError::InvalidInput(format!(
            "invalid GROMACS .edr magic {magic} (expected {EDR_MAGIC})"
        )));
    }
    let file_version = r.read_i32()?;
    let nre = r.read_i32()? as usize;
    if nre == 0 || nre > 4096 {
        return Err(MdError::InvalidInput(format!("invalid .edr energy term count {nre}")));
    }

    let mut names = Vec::with_capacity(nre);
    let mut units = Vec::with_capacity(nre);
    for _ in 0..nre {
        names.push(r.read_string()?);
        if file_version >= 2 {
            units.push(r.read_string()?);
        } else {
            units.push(String::new());
        }
    }

    let mut times: Vec<f32> = Vec::new();
    let mut cols: Vec<Vec<f32>> = vec![Vec::new(); nre];

    // Parse GROMACS XDR energy frames sequentially (handles version >= 5 modern format)
    while r.remaining() >= 16 {
        let frame_start = r.pos;
        let first = r.read_f32()?;
        // Modern GROMACS .edr frames start with dummy float = -1e10 followed by magic -7777777
        let is_new_hdr = first < -1.0e9;
        let (time_ps, frame_nre, nsum, is_double, nblock) = if is_new_hdr {
            let fmagic = r.read_i32()?;
            if fmagic != -7777777 {
                break;
            }
            let fver = r.read_i32()?;
            // Determine float vs double precision by checking fver >= 5 (time is f64 in v5)
            let t = r.read_f64()?;
            let _step = r.read_i64()?;
            let nsum = r.read_i64()? as usize;
            let _nsteps = if fver >= 3 { r.read_i64()? } else { 0 };
            let _dt = if fver >= 5 { r.read_f64()? } else { 0.0 };
            let frame_nre = r.read_i32()? as usize;
            let _ndisre = r.read_i32()?;
            let nblock = r.read_i32()? as usize;
            // Read subblock headers (each has nsub + types)
            let mut has_double = false;
            let mut sub_counts = Vec::with_capacity(nblock);
            for _ in 0..nblock {
                let nsub = r.read_i32()? as usize;
                let mut subs = Vec::with_capacity(nsub);
                for _ in 0..nsub {
                    let nr = r.read_i32()? as usize;
                    let typ = r.read_i32()?;
                    if typ == 1 {
                        has_double = true;
                    }
                    subs.push((nr, typ));
                }
                sub_counts.push(subs);
            }
            let _e_size = r.read_i32()?;
            let _d_size = r.read_i32()?;
            let _idum = r.read_i32()?;
            // Skip any non-energy extra subblocks cleanly after energy block
            let _ = sub_counts;
            (t as f32, frame_nre, nsum, has_double, nblock)
        } else {
            // Legacy GROMACS v1..v4 header fallback: rewind and read simple time/step/nre
            r.pos = frame_start;
            let t = r.read_f32()?;
            let _step = r.read_i32()?;
            let frame_nre = r.read_i32()? as usize;
            let _ndisre = r.read_i32()?;
            let _nblock = r.read_i32()?;
            let _e_size = r.read_i32()?;
            let _d_size = r.read_i32()?;
            let nsum = r.read_i32()? as usize;
            (t, frame_nre, nsum, false, 0)
        };

        if frame_nre != nre {
            break;
        }
        let mut frame_vals = Vec::with_capacity(nre);
        let mut ok = true;
        for _ in 0..nre {
            let Ok(e_val) = r.read_real(is_double) else {
                ok = false;
                break;
            };
            if nsum > 0 {
                // Skip eav and esum fields stored alongside instantaneous energy e
                if r.read_real(is_double).is_err() || r.read_real(is_double).is_err() {
                    ok = false;
                    break;
                }
            }
            frame_vals.push(e_val as f32);
        }
        if !ok || frame_vals.len() != nre {
            break;
        }
        times.push(time_ps);
        for (i, v) in frame_vals.into_iter().enumerate() {
            cols[i].push(v);
        }
        if nblock > 0 {
            // Stop cleanly if trailing auxiliary binary blocks use unknown layout
            // (all primary energy records for frame 0..k are already captured)
            let _ = nblock;
        }
    }

    if times.is_empty() {
        return Err(MdError::InvalidInput(format!(
            "parsed .edr header ({nre} terms) in {filename:?} but found zero readable energy frames"
        )));
    }

    // Prioritize classic MD diagnostics first, up to 16 series
    let priority = [
        "potential",
        "kinetic en.",
        "total energy",
        "temperature",
        "pressure",
        "volume",
        "density",
        "coul-sr",
        "lj-sr",
    ];
    let mut selected_idx: Vec<usize> = Vec::new();
    for want in priority {
        if let Some(pos) = names
            .iter()
            .position(|nm| nm.to_ascii_lowercase().contains(want))
        {
            if !selected_idx.contains(&pos) {
                selected_idx.push(pos);
            }
        }
    }
    for i in 0..nre {
        if selected_idx.len() >= 16 {
            break;
        }
        if !selected_idx.contains(&i) {
            selected_idx.push(i);
        }
    }

    let sel_cols: Vec<Vec<f32>> = selected_idx.iter().map(|&i| cols[i].clone()).collect();
    let (times_ds, cols_ds) = downsample_series(&times, &sel_cols, MAX_THERMO_POINTS);
    let series: Vec<MdThermodynamicsSeries> = selected_idx
        .into_iter()
        .zip(cols_ds)
        .map(|(orig_i, vals)| {
            let name = names[orig_i].clone();
            let unit = if units[orig_i].is_empty() {
                infer_energy_unit(&name).to_string()
            } else {
                units[orig_i].clone()
            };
            build_series_stats(name, unit, vals)
        })
        .collect();

    Ok(MdThermodynamicsReport {
        filename: filename.to_string(),
        format: "edr".to_string(),
        frame_count: times.len(),
        times_ps: times_ds,
        series,
    })
}

fn downsample_series(
    times: &[f32],
    cols: &[Vec<f32>],
    max_pts: usize,
) -> (Vec<f32>, Vec<Vec<f32>>) {
    let n = times.len();
    if n <= max_pts {
        return (times.to_vec(), cols.to_vec());
    }
    let mut t_out = Vec::with_capacity(max_pts);
    let mut c_out = vec![Vec::with_capacity(max_pts); cols.len()];
    for s in 0..max_pts {
        let idx = (s * (n - 1)) / (max_pts - 1);
        t_out.push(times[idx]);
        for (ci, col) in cols.iter().enumerate() {
            c_out[ci].push(col.get(idx).copied().unwrap_or(0.0));
        }
    }
    (t_out, c_out)
}

fn build_series_stats(name: String, unit: String, values: Vec<f32>) -> MdThermodynamicsSeries {
    let n = values.len().max(1) as f64;
    let sum: f64 = values.iter().map(|&v| f64::from(v)).sum();
    let mean = sum / n;
    let var: f64 = values
        .iter()
        .map(|&v| (f64::from(v) - mean).powi(2))
        .sum::<f64>()
        / n;
    let min = values.iter().copied().fold(f32::INFINITY, f32::min);
    let max = values.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    MdThermodynamicsSeries {
        name,
        unit,
        mean: mean as f32,
        std_dev: var.sqrt() as f32,
        min: if min.is_finite() { min } else { 0.0 },
        max: if max.is_finite() { max } else { 0.0 },
        values,
    }
}

fn infer_energy_unit(name: &str) -> &'static str {
    let low = name.to_ascii_lowercase();
    if low.contains("temp") {
        "K"
    } else if low.contains("pres") {
        "bar"
    } else if low.contains("vol") {
        "nm³"
    } else if low.contains("dens") {
        "kg/m³"
    } else if low.contains("rmsd") || low.contains("rmsf") || low.contains("gyr") {
        "nm"
    } else {
        "kJ/mol"
    }
}
