//! Pure-Rust mmCIF (`.cif` / `.mmcif`) receptor parser with CIF 1.1 lexical tokenization.

use std::borrow::Cow;
use std::collections::{BTreeMap, BTreeSet};

use kite_proto::ComplexSummary;

use super::{AuxHetAtom, AuxHetGroupSummary, AuxWaterAtom, ReceptorAuxData};
use crate::{
    canonical_organic_cofactor, detect_cofactor_symbol_from_het, is_solvent_or_buffer_res,
    metal_residue_alias, resolve_het_metal_element, CanonicalAtomId, CoreError, HetMetalResolution,
    ParsedAtom, ParsedComplex, SecondaryStructureSpan,
};

#[derive(Debug, Clone, PartialEq, Eq)]
enum CifToken<'a> {
    DataBlock(&'a str),
    Loop,
    Save(&'a str),
    Stop,
    Global,
    Tag(&'a str),
    Value(Cow<'a, str>),
}

struct CifLexer<'a> {
    text: &'a str,
    bytes: &'a [u8],
    pos: usize,
    peeked: Option<CifToken<'a>>,
}

impl<'a> CifLexer<'a> {
    fn new(text: &'a str) -> Self {
        Self {
            text,
            bytes: text.as_bytes(),
            pos: 0,
            peeked: None,
        }
    }

    fn peek(&mut self) -> Option<&CifToken<'a>> {
        if self.peeked.is_none() {
            self.peeked = self.read_token();
        }
        self.peeked.as_ref()
    }

    fn next_token(&mut self) -> Option<CifToken<'a>> {
        if let Some(tok) = self.peeked.take() {
            return Some(tok);
        }
        self.read_token()
    }

    fn skip_ws_and_comments(&mut self) {
        loop {
            while self.pos < self.bytes.len() && self.bytes[self.pos].is_ascii_whitespace() {
                self.pos += 1;
            }
            if self.pos < self.bytes.len() && self.bytes[self.pos] == b'#' {
                while self.pos < self.bytes.len() && self.bytes[self.pos] != b'\n' {
                    self.pos += 1;
                }
                continue;
            }
            break;
        }
    }

    fn is_at_line_start(&self, idx: usize) -> bool {
        idx == 0 || self.bytes[idx - 1] == b'\n' || self.bytes[idx - 1] == b'\r'
    }

    fn read_token(&mut self) -> Option<CifToken<'a>> {
        self.skip_ws_and_comments();
        if self.pos >= self.bytes.len() {
            return None;
        }

        let b = self.bytes[self.pos];

        // Semicolon-delimited multiline text field at column 0 of a line.
        if b == b';' && self.is_at_line_start(self.pos) {
            self.pos += 1;
            if self.pos < self.bytes.len() && self.bytes[self.pos] == b'\r' {
                self.pos += 1;
            }
            if self.pos < self.bytes.len() && self.bytes[self.pos] == b'\n' {
                self.pos += 1;
            }

            let content_start = self.pos;
            let mut content_end = self.bytes.len();
            while self.pos < self.bytes.len() {
                if self.bytes[self.pos] == b';' && self.is_at_line_start(self.pos) {
                    content_end = self.pos;
                    self.pos += 1;
                    break;
                }
                self.pos += 1;
            }

            let raw = &self.text[content_start..content_end];
            let trimmed = raw.strip_suffix('\n').unwrap_or(raw);
            let trimmed = trimmed.strip_suffix('\r').unwrap_or(trimmed);
            let val = if trimmed.contains('\r') {
                Cow::Owned(trimmed.replace("\r\n", "\n").replace('\r', "\n"))
            } else {
                Cow::Borrowed(trimmed)
            };
            return Some(CifToken::Value(val));
        }

        // Single-quoted or double-quoted string respecting CIF whitespace boundaries.
        if b == b'\'' || b == b'"' {
            let quote = b;
            self.pos += 1;
            let start = self.pos;
            let mut end = self.pos;
            while self.pos < self.bytes.len() {
                let cur = self.bytes[self.pos];
                if cur == b'\n' || cur == b'\r' {
                    end = self.pos;
                    break;
                }
                if cur == quote
                    && (self.pos + 1 >= self.bytes.len()
                        || self.bytes[self.pos + 1].is_ascii_whitespace())
                {
                    end = self.pos;
                    self.pos += 1;
                    return Some(CifToken::Value(Cow::Borrowed(&self.text[start..end])));
                }
                self.pos += 1;
                end = self.pos;
            }
            return Some(CifToken::Value(Cow::Borrowed(&self.text[start..end])));
        }

        // Unquoted token
        let start = self.pos;
        while self.pos < self.bytes.len() && !self.bytes[self.pos].is_ascii_whitespace() {
            self.pos += 1;
        }
        let tok = &self.text[start..self.pos];

        if tok.eq_ignore_ascii_case("loop_") {
            Some(CifToken::Loop)
        } else if tok.eq_ignore_ascii_case("stop_") {
            Some(CifToken::Stop)
        } else if tok.eq_ignore_ascii_case("global_") {
            Some(CifToken::Global)
        } else if tok
            .get(..5)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("data_"))
        {
            Some(CifToken::DataBlock(&tok[5..]))
        } else if tok
            .get(..5)
            .is_some_and(|prefix| prefix.eq_ignore_ascii_case("save_"))
        {
            Some(CifToken::Save(&tok[5..]))
        } else if tok.starts_with('_') {
            Some(CifToken::Tag(tok))
        } else {
            Some(CifToken::Value(Cow::Borrowed(tok)))
        }
    }
}

#[derive(Default)]
struct AtomSiteCols {
    group_pdb: Option<usize>,
    id: Option<usize>,
    type_symbol: Option<usize>,
    auth_atom_id: Option<usize>,
    label_atom_id: Option<usize>,
    label_alt_id: Option<usize>,
    auth_comp_id: Option<usize>,
    label_comp_id: Option<usize>,
    auth_asym_id: Option<usize>,
    label_asym_id: Option<usize>,
    auth_seq_id: Option<usize>,
    label_seq_id: Option<usize>,
    ins_code: Option<usize>,
    cartn_x: Option<usize>,
    cartn_y: Option<usize>,
    cartn_z: Option<usize>,
    occupancy: Option<usize>,
    b_iso_or_equiv: Option<usize>,
    model_num: Option<usize>,
}

impl AtomSiteCols {
    fn from_headers(headers: &[String]) -> Self {
        let mut cols = Self::default();
        for (idx, h) in headers.iter().enumerate() {
            match h.as_str() {
                "_atom_site.group_pdb" => cols.group_pdb = Some(idx),
                "_atom_site.id" => cols.id = Some(idx),
                "_atom_site.type_symbol" => cols.type_symbol = Some(idx),
                "_atom_site.auth_atom_id" => cols.auth_atom_id = Some(idx),
                "_atom_site.label_atom_id" => cols.label_atom_id = Some(idx),
                "_atom_site.label_alt_id" => cols.label_alt_id = Some(idx),
                "_atom_site.auth_comp_id" => cols.auth_comp_id = Some(idx),
                "_atom_site.label_comp_id" => cols.label_comp_id = Some(idx),
                "_atom_site.auth_asym_id" => cols.auth_asym_id = Some(idx),
                "_atom_site.label_asym_id" => cols.label_asym_id = Some(idx),
                "_atom_site.auth_seq_id" => cols.auth_seq_id = Some(idx),
                "_atom_site.label_seq_id" => cols.label_seq_id = Some(idx),
                "_atom_site.pdbx_pdb_ins_code" => cols.ins_code = Some(idx),
                "_atom_site.cartn_x" => cols.cartn_x = Some(idx),
                "_atom_site.cartn_y" => cols.cartn_y = Some(idx),
                "_atom_site.cartn_z" => cols.cartn_z = Some(idx),
                "_atom_site.occupancy" => cols.occupancy = Some(idx),
                "_atom_site.b_iso_or_equiv" => cols.b_iso_or_equiv = Some(idx),
                "_atom_site.pdbx_pdb_model_num" => cols.model_num = Some(idx),
                _ => {}
            }
        }
        cols
    }
}

#[derive(Default)]
struct StructConfCols {
    conf_type_id: Option<usize>,
    beg_auth_asym_id: Option<usize>,
    beg_label_asym_id: Option<usize>,
    beg_auth_seq_id: Option<usize>,
    beg_label_seq_id: Option<usize>,
    end_auth_seq_id: Option<usize>,
    end_label_seq_id: Option<usize>,
}

impl StructConfCols {
    fn from_headers(headers: &[String]) -> Self {
        let mut cols = Self::default();
        for (idx, h) in headers.iter().enumerate() {
            match h.as_str() {
                "_struct_conf.conf_type_id" => cols.conf_type_id = Some(idx),
                "_struct_conf.beg_auth_asym_id" => cols.beg_auth_asym_id = Some(idx),
                "_struct_conf.beg_label_asym_id" => cols.beg_label_asym_id = Some(idx),
                "_struct_conf.beg_auth_seq_id" => cols.beg_auth_seq_id = Some(idx),
                "_struct_conf.beg_label_seq_id" => cols.beg_label_seq_id = Some(idx),
                "_struct_conf.end_auth_seq_id" => cols.end_auth_seq_id = Some(idx),
                "_struct_conf.end_label_seq_id" => cols.end_label_seq_id = Some(idx),
                _ => {}
            }
        }
        cols
    }
}

#[derive(Default)]
struct SheetRangeCols {
    beg_auth_asym_id: Option<usize>,
    beg_label_asym_id: Option<usize>,
    beg_auth_seq_id: Option<usize>,
    beg_label_seq_id: Option<usize>,
    end_auth_seq_id: Option<usize>,
    end_label_seq_id: Option<usize>,
}

impl SheetRangeCols {
    fn from_headers(headers: &[String]) -> Self {
        let mut cols = Self::default();
        for (idx, h) in headers.iter().enumerate() {
            match h.as_str() {
                "_struct_sheet_range.beg_auth_asym_id" => cols.beg_auth_asym_id = Some(idx),
                "_struct_sheet_range.beg_label_asym_id" => cols.beg_label_asym_id = Some(idx),
                "_struct_sheet_range.beg_auth_seq_id" => cols.beg_auth_seq_id = Some(idx),
                "_struct_sheet_range.beg_label_seq_id" => cols.beg_label_seq_id = Some(idx),
                "_struct_sheet_range.end_auth_seq_id" => cols.end_auth_seq_id = Some(idx),
                "_struct_sheet_range.end_label_seq_id" => cols.end_label_seq_id = Some(idx),
                _ => {}
            }
        }
        cols
    }
}

enum LoopKind {
    AtomSite(AtomSiteCols),
    StructConf(StructConfCols),
    SheetRange(SheetRangeCols),
    Other,
}

#[derive(Clone)]
struct RawAtomRecord {
    model: u16,
    chain: String,
    res_seq: i32,
    ins_code: char,
    res_name: String,
    atom_name: String,
    alt_loc: char,
    serial: i32,
    elem: String,
    explicit_elem: String,
    is_hetatm: bool,
    x: f64,
    y: f64,
    z: f64,
    occupancy: f32,
    b_factor: Option<f32>,
}

fn cif_value_opt<'a>(row: &'a [Cow<'_, str>], col: Option<usize>) -> Option<&'a str> {
    let idx = col?;
    let val = row.get(idx)?.trim();
    if val.is_empty() || val == "." || val == "?" {
        None
    } else {
        Some(val)
    }
}

fn parse_cif_float(raw: &str) -> Option<f64> {
    let trimmed = raw.trim();
    let base = if let Some(paren_idx) = trimmed.find('(') {
        if trimmed.ends_with(')') {
            &trimmed[..paren_idx]
        } else {
            trimmed
        }
    } else {
        trimmed
    };
    base.parse::<f64>().ok().filter(|v| v.is_finite())
}

fn clean_title_text(raw: &str) -> String {
    raw.split_whitespace().collect::<Vec<_>>().join(" ")
}

fn infer_cif_element(type_symbol: Option<&str>, atom_name: &str, is_hetatm: bool, res_name: &str) -> String {
    if let Some(sym) = type_symbol {
        let up = sym.trim().to_ascii_uppercase();
        if !up.is_empty() && up != "X" {
            return up;
        }
    }
    if is_hetatm {
        if let Some(sym) = metal_residue_alias(res_name) {
            let up_atom = atom_name.trim().to_ascii_uppercase();
            if up_atom == sym || up_atom == res_name.trim().to_ascii_uppercase() {
                return sym.to_string();
            }
        }
    }
    for ch in atom_name.chars() {
        if ch.is_ascii_alphabetic() {
            return ch.to_ascii_uppercase().to_string();
        }
    }
    "C".to_string()
}

fn parse_atom_site_row(
    row: &[Cow<'_, str>],
    cols: &AtomSiteCols,
    row_num: usize,
    canonical_id: &str,
    missing_nonwater_seq: &mut BTreeMap<(u16, String, String), i32>,
) -> Result<Option<RawAtomRecord>, CoreError> {
    let alt_raw = cif_value_opt(row, cols.label_alt_id);
    let alt_loc = match alt_raw {
        None => ' ',
        Some(s) => {
            if s.chars().count() > 1 {
                return Err(CoreError::Parse {
                    id: canonical_id.to_string(),
                    reason: format!(
                        "mmCIF row {row_num}: unsupported multi-character label_alt_id '{s}' (single-character altloc required to avoid ambiguous conformer collapse)"
                    ),
                });
            }
            s.chars().next().unwrap_or(' ')
        }
    };

    let group = cif_value_opt(row, cols.group_pdb).unwrap_or("ATOM");
    let is_hetatm = group.eq_ignore_ascii_case("HETATM");

    let serial = cif_value_opt(row, cols.id)
        .and_then(|s| s.parse::<i32>().ok())
        .unwrap_or_else(|| i32::try_from(row_num).unwrap_or(i32::MAX));

    let atom_name = cif_value_opt(row, cols.auth_atom_id)
        .or_else(|| cif_value_opt(row, cols.label_atom_id))
        .unwrap_or("")
        .to_string();

    let res_name = cif_value_opt(row, cols.auth_comp_id)
        .or_else(|| cif_value_opt(row, cols.label_comp_id))
        .unwrap_or("UNK")
        .to_ascii_uppercase();

    let raw_type_sym = cif_value_opt(row, cols.type_symbol);
    let explicit_elem = raw_type_sym
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| !s.is_empty() && s != "X")
        .unwrap_or_default();
    let elem = infer_cif_element(raw_type_sym, &atom_name, is_hetatm, &res_name);

    let chain = cif_value_opt(row, cols.auth_asym_id)
        .or_else(|| cif_value_opt(row, cols.label_asym_id))
        .unwrap_or("A")
        .to_string();

    let model = cif_value_opt(row, cols.model_num)
        .and_then(|s| s.parse::<u16>().ok())
        .unwrap_or(1);

    let parsed_seq = cif_value_opt(row, cols.auth_seq_id)
        .and_then(|s| s.parse::<i32>().ok())
        .or_else(|| cif_value_opt(row, cols.label_seq_id).and_then(|s| s.parse::<i32>().ok()));

    let res_seq = match parsed_seq {
        Some(seq) => seq,
        None if is_hetatm => {
            if matches!(res_name.as_str(), "HOH" | "WAT" | "DOD") {
                if serial > 0 {
                    serial
                } else {
                    i32::try_from(row_num).unwrap_or(1)
                }
            } else {
                *missing_nonwater_seq
                    .entry((model, chain.clone(), res_name.clone()))
                    .or_insert_with(|| if serial > 0 { serial } else { 1 })
            }
        }
        None => {
            return Err(CoreError::Parse {
                id: canonical_id.to_string(),
                reason: format!("invalid or missing residue sequence ID at _atom_site row {row_num}"),
            });
        }
    };

    let ins_code = cif_value_opt(row, cols.ins_code)
        .and_then(|s| s.chars().next())
        .unwrap_or(' ');

    let x = cif_value_opt(row, cols.cartn_x)
        .and_then(parse_cif_float)
        .ok_or_else(|| CoreError::Parse {
            id: canonical_id.to_string(),
            reason: format!("invalid Cartn_x coordinate at _atom_site row {row_num}"),
        })?;
    let y = cif_value_opt(row, cols.cartn_y)
        .and_then(parse_cif_float)
        .ok_or_else(|| CoreError::Parse {
            id: canonical_id.to_string(),
            reason: format!("invalid Cartn_y coordinate at _atom_site row {row_num}"),
        })?;
    let z = cif_value_opt(row, cols.cartn_z)
        .and_then(parse_cif_float)
        .ok_or_else(|| CoreError::Parse {
            id: canonical_id.to_string(),
            reason: format!("invalid Cartn_z coordinate at _atom_site row {row_num}"),
        })?;

    let occupancy = cif_value_opt(row, cols.occupancy)
        .and_then(parse_cif_float)
        .map(|v| v as f32)
        .filter(|v| v.is_finite() && *v >= 0.0)
        .unwrap_or(1.0);
    let b_factor = cif_value_opt(row, cols.b_iso_or_equiv)
        .and_then(parse_cif_float)
        .map(|v| v as f32)
        .filter(|v| v.is_finite());

    Ok(Some(RawAtomRecord {
        model,
        chain,
        res_seq,
        ins_code,
        res_name,
        atom_name,
        alt_loc,
        serial,
        elem,
        explicit_elem,
        is_hetatm,
        x,
        y,
        z,
        occupancy,
        b_factor,
    }))
}

fn push_kv_row(
    map: &BTreeMap<String, String>,
    headers_prefix: &str,
) -> (Vec<String>, Vec<Cow<'static, str>>) {
    let mut headers = Vec::new();
    let mut row = Vec::new();
    for (k, v) in map {
        if k.starts_with(headers_prefix) {
            headers.push(k.clone());
            row.push(Cow::Owned(v.clone()));
        }
    }
    (headers, row)
}

/// Parses mmCIF receptor text into a [`ParsedComplex`] and [`ReceptorAuxData`].
pub fn parse_cif_text(
    id: &str,
    cif_text: &str,
    fnv1a_hex: String,
) -> Result<(ParsedComplex, ReceptorAuxData), CoreError> {
    parse_cif_text_with_preferred(id, cif_text, fnv1a_hex, None)
}

/// Parses mmCIF receptor text with an optional caller-designated primary ligand residue name.
pub fn parse_cif_text_with_preferred(
    id: &str,
    cif_text: &str,
    fnv1a_hex: String,
    preferred_ligand_res: Option<&str>,
) -> Result<(ParsedComplex, ReceptorAuxData), CoreError> {
    let canonical_id = id.to_ascii_uppercase();
    let mut lexer = CifLexer::new(cif_text);

    let mut struct_title: Option<String> = None;
    let mut entry_id: Option<String> = None;
    let mut data_block_id: Option<String> = None;
    let mut helices: Vec<SecondaryStructureSpan> = Vec::new();
    let mut sheets: Vec<SecondaryStructureSpan> = Vec::new();
    let mut raw_protein: Vec<RawAtomRecord> = Vec::new();
    let mut raw_het: Vec<RawAtomRecord> = Vec::new();
    let mut chain_set: BTreeSet<String> = BTreeSet::new();
    let mut single_kv: BTreeMap<String, String> = BTreeMap::new();
    let mut missing_nonwater_seq: BTreeMap<(u16, String, String), i32> = BTreeMap::new();
    let mut atom_row_counter = 0usize;
    let mut receptor_explicit_h_count = 0usize;
    let mut seen_atom_site = false;

    while let Some(tok) = lexer.next_token() {
        match tok {
            CifToken::DataBlock(block_name) => {
                if seen_atom_site {
                    break;
                }
                let trimmed = block_name.trim();
                if !trimmed.is_empty() {
                    data_block_id = Some(trimmed.to_string());
                }
                struct_title = None;
                entry_id = None;
                helices.clear();
                sheets.clear();
                single_kv.clear();
            }
            CifToken::Tag(raw_tag) => {
                let tag_lower = raw_tag.to_ascii_lowercase();
                if let Some(CifToken::Value(_)) = lexer.peek() {
                    if let Some(CifToken::Value(val)) = lexer.next_token() {
                        let trimmed = val.trim();
                        if !trimmed.is_empty() && trimmed != "." && trimmed != "?" {
                            match tag_lower.as_str() {
                                "_struct.title" => {
                                    let cleaned = clean_title_text(trimmed);
                                    if !cleaned.is_empty() {
                                        struct_title = Some(cleaned);
                                    }
                                }
                                "_entry.id" => {
                                    entry_id = Some(trimmed.to_string());
                                }
                                _ => {
                                    if tag_lower.starts_with("_atom_site.")
                                        || tag_lower.starts_with("_struct_conf.")
                                        || tag_lower.starts_with("_struct_sheet_range.")
                                    {
                                        single_kv.insert(tag_lower, trimmed.to_string());
                                    }
                                }
                            }
                        }
                    }
                }
            }
            CifToken::Loop => {
                let mut headers: Vec<String> = Vec::new();
                while let Some(CifToken::Tag(_)) = lexer.peek() {
                    if let Some(CifToken::Tag(t)) = lexer.next_token() {
                        headers.push(t.to_ascii_lowercase());
                    }
                }
                if headers.is_empty() {
                    continue;
                }
                let ncols = headers.len();
                let kind = if headers.iter().any(|h| h.starts_with("_atom_site.")) {
                    LoopKind::AtomSite(AtomSiteCols::from_headers(&headers))
                } else if headers.iter().any(|h| h.starts_with("_struct_conf.")) {
                    LoopKind::StructConf(StructConfCols::from_headers(&headers))
                } else if headers
                    .iter()
                    .any(|h| h.starts_with("_struct_sheet_range."))
                {
                    LoopKind::SheetRange(SheetRangeCols::from_headers(&headers))
                } else {
                    LoopKind::Other
                };

                if matches!(kind, LoopKind::AtomSite(_)) {
                    seen_atom_site = true;
                }

                let mut row: Vec<Cow<'_, str>> = Vec::with_capacity(ncols);
                loop {
                    row.clear();
                    while row.len() < ncols {
                        match lexer.peek() {
                            Some(CifToken::Value(_)) => {
                                if let Some(CifToken::Value(v)) = lexer.next_token() {
                                    row.push(v);
                                }
                            }
                            _ => break,
                        }
                    }

                    if row.is_empty() {
                        break;
                    }
                    if row.len() < ncols {
                        if matches!(kind, LoopKind::AtomSite(_)) {
                            return Err(CoreError::Parse {
                                id: canonical_id,
                                reason: format!(
                                    "truncated _atom_site loop row: expected {ncols} columns, got {}",
                                    row.len()
                                ),
                            });
                        }
                        break;
                    }

                    match &kind {
                        LoopKind::AtomSite(cols) => {
                            atom_row_counter += 1;
                            if let Some(rec) = parse_atom_site_row(
                                &row,
                                cols,
                                atom_row_counter,
                                &canonical_id,
                                &mut missing_nonwater_seq,
                            )? {
                                if rec.is_hetatm {
                                    raw_het.push(rec);
                                } else if rec.elem != "H" && rec.elem != "D" {
                                    chain_set.insert(rec.chain.clone());
                                    raw_protein.push(rec);
                                } else {
                                    receptor_explicit_h_count += 1;
                                }
                            }
                        }
                        LoopKind::StructConf(cols) => {
                            if let Some(conf) = cif_value_opt(&row, cols.conf_type_id) {
                                if conf.to_ascii_uppercase().starts_with("HELX") {
                                    let chain = cif_value_opt(&row, cols.beg_auth_asym_id)
                                        .or_else(|| cif_value_opt(&row, cols.beg_label_asym_id))
                                        .unwrap_or("A")
                                        .to_string();
                                    let start = cif_value_opt(&row, cols.beg_auth_seq_id)
                                        .and_then(|s| s.parse::<i32>().ok())
                                        .or_else(|| {
                                            cif_value_opt(&row, cols.beg_label_seq_id)
                                                .and_then(|s| s.parse::<i32>().ok())
                                        });
                                    let end = cif_value_opt(&row, cols.end_auth_seq_id)
                                        .and_then(|s| s.parse::<i32>().ok())
                                        .or_else(|| {
                                            cif_value_opt(&row, cols.end_label_seq_id)
                                                .and_then(|s| s.parse::<i32>().ok())
                                        });
                                    if let (Some(start), Some(end)) = (start, end) {
                                        helices.push(SecondaryStructureSpan {
                                            kind: 'H',
                                            chain,
                                            start,
                                            end,
                                        });
                                    }
                                }
                            }
                        }
                        LoopKind::SheetRange(cols) => {
                            let chain = cif_value_opt(&row, cols.beg_auth_asym_id)
                                .or_else(|| cif_value_opt(&row, cols.beg_label_asym_id))
                                .unwrap_or("A")
                                .to_string();
                            let start = cif_value_opt(&row, cols.beg_auth_seq_id)
                                .and_then(|s| s.parse::<i32>().ok())
                                .or_else(|| {
                                    cif_value_opt(&row, cols.beg_label_seq_id)
                                        .and_then(|s| s.parse::<i32>().ok())
                                });
                            let end = cif_value_opt(&row, cols.end_auth_seq_id)
                                .and_then(|s| s.parse::<i32>().ok())
                                .or_else(|| {
                                    cif_value_opt(&row, cols.end_label_seq_id)
                                        .and_then(|s| s.parse::<i32>().ok())
                                });
                            if let (Some(start), Some(end)) = (start, end) {
                                sheets.push(SecondaryStructureSpan {
                                    kind: 'E',
                                    chain,
                                    start,
                                    end,
                                });
                            }
                        }
                        LoopKind::Other => {}
                    }
                }
            }
            CifToken::Save(_) | CifToken::Stop | CifToken::Global | CifToken::Value(_) => {}
        }
    }

    // Handle single-row non-looped _atom_site / _struct_conf / _struct_sheet_range if present.
    if !seen_atom_site && single_kv.keys().any(|k| k.starts_with("_atom_site.")) {
        let (headers, row) = push_kv_row(&single_kv, "_atom_site.");
        let cols = AtomSiteCols::from_headers(&headers);
        if let Some(rec) = parse_atom_site_row(
            &row,
            &cols,
            1,
            &canonical_id,
            &mut missing_nonwater_seq,
        )? {
            if rec.is_hetatm {
                raw_het.push(rec);
            } else if rec.elem != "H" && rec.elem != "D" {
                chain_set.insert(rec.chain.clone());
                raw_protein.push(rec);
            }
        }
    }
    if helices.is_empty() && single_kv.keys().any(|k| k.starts_with("_struct_conf.")) {
        let (headers, row) = push_kv_row(&single_kv, "_struct_conf.");
        let cols = StructConfCols::from_headers(&headers);
        if let Some(conf) = cif_value_opt(&row, cols.conf_type_id) {
            if conf.to_ascii_uppercase().starts_with("HELX") {
                let chain = cif_value_opt(&row, cols.beg_auth_asym_id)
                    .or_else(|| cif_value_opt(&row, cols.beg_label_asym_id))
                    .unwrap_or("A")
                    .to_string();
                let start = cif_value_opt(&row, cols.beg_auth_seq_id)
                    .and_then(|s| s.parse::<i32>().ok())
                    .or_else(|| {
                        cif_value_opt(&row, cols.beg_label_seq_id).and_then(|s| s.parse::<i32>().ok())
                    });
                let end = cif_value_opt(&row, cols.end_auth_seq_id)
                    .and_then(|s| s.parse::<i32>().ok())
                    .or_else(|| {
                        cif_value_opt(&row, cols.end_label_seq_id).and_then(|s| s.parse::<i32>().ok())
                    });
                if let (Some(start), Some(end)) = (start, end) {
                    helices.push(SecondaryStructureSpan {
                        kind: 'H',
                        chain,
                        start,
                        end,
                    });
                }
            }
        }
    }
    if sheets.is_empty() && single_kv.keys().any(|k| k.starts_with("_struct_sheet_range.")) {
        let (headers, row) = push_kv_row(&single_kv, "_struct_sheet_range.");
        let cols = SheetRangeCols::from_headers(&headers);
        let chain = cif_value_opt(&row, cols.beg_auth_asym_id)
            .or_else(|| cif_value_opt(&row, cols.beg_label_asym_id))
            .unwrap_or("A")
            .to_string();
        let start = cif_value_opt(&row, cols.beg_auth_seq_id)
            .and_then(|s| s.parse::<i32>().ok())
            .or_else(|| {
                cif_value_opt(&row, cols.beg_label_seq_id).and_then(|s| s.parse::<i32>().ok())
            });
        let end = cif_value_opt(&row, cols.end_auth_seq_id)
            .and_then(|s| s.parse::<i32>().ok())
            .or_else(|| {
                cif_value_opt(&row, cols.end_label_seq_id).and_then(|s| s.parse::<i32>().ok())
            });
        if let (Some(start), Some(end)) = (start, end) {
            sheets.push(SecondaryStructureSpan {
                kind: 'E',
                chain,
                start,
                end,
            });
        }
    }

    // Occupancy-aware altloc resolution across all mmCIF protein and HETATM residues.
    type CifAltlocOccMap =
        BTreeMap<crate::receptor_prep::ModelResidueKey, (String, BTreeMap<char, (f64, usize)>)>;
    let mut altloc_occ: CifAltlocOccMap = BTreeMap::new();
    for r in raw_protein.iter().chain(raw_het.iter()) {
        if r.alt_loc != ' ' {
            let entry = altloc_occ
                .entry((r.model, r.chain.clone(), r.res_seq, r.ins_code))
                .or_insert_with(|| (r.res_name.clone(), BTreeMap::new()));
            let acc = entry.1.entry(r.alt_loc).or_insert((0.0, 0));
            acc.0 += f64::from(r.occupancy);
            acc.1 += 1;
        }
    }
    let mut altloc_winners: BTreeMap<(u16, String, i32, char), char> = BTreeMap::new();
    let mut altloc_decisions: Vec<kite_proto::AltlocDecision> = Vec::new();
    for (key, (res_name, alts)) in altloc_occ {
        let mut best_alt = 'A';
        let mut best_occ = -1.0_f64;
        for (&alt, &(sum_occ, cnt)) in &alts {
            let mean_occ = sum_occ / (cnt.max(1) as f64);
            if mean_occ > best_occ + 1e-6 || ((mean_occ - best_occ).abs() <= 1e-6 && alt < best_alt)
            {
                best_occ = mean_occ;
                best_alt = alt;
            }
        }
        altloc_winners.insert(key.clone(), best_alt);
        if alts.len() > 1 || best_alt != 'A' {
            let discarded: Vec<String> = alts
                .iter()
                .filter(|(&a, _)| a != best_alt)
                .map(|(&a, &(s, c))| format!("{a} (occ={:.2})", s / (c.max(1) as f64)))
                .collect();
            let rk = if key.3 == ' ' {
                format!("{res_name} {}:{}", key.1, key.2)
            } else {
                format!("{res_name} {}:{}{}", key.1, key.2, key.3)
            };
            altloc_decisions.push(kite_proto::AltlocDecision {
                residue_key: rk,
                res_name,
                selected_altloc: best_alt.to_string(),
                selected_occupancy: ((best_occ * 100.0).round() / 100.0) as f32,
                discarded_altlocs: discarded,
            });
        }
    }
    if !altloc_winners.is_empty() {
        let mut primary_blank_atoms: BTreeSet<(u16, String, i32, char, String)> = BTreeSet::new();
        for r in raw_protein.iter().chain(raw_het.iter()) {
            if r.alt_loc == ' ' {
                primary_blank_atoms.insert((
                    r.model,
                    r.chain.clone(),
                    r.res_seq,
                    r.ins_code,
                    r.atom_name.clone(),
                ));
            }
        }
        let keep_alt = |r: &RawAtomRecord| {
            if r.alt_loc == ' ' {
                return true;
            }
            let key = (r.model, r.chain.clone(), r.res_seq, r.ins_code);
            let winner = altloc_winners.get(&key).copied().unwrap_or('A');
            if r.alt_loc != winner {
                return false;
            }
            // Never duplicate an atom_name already present as primary blank altloc ('.'/' ')
            !primary_blank_atoms.contains(&(
                r.model,
                r.chain.clone(),
                r.res_seq,
                r.ins_code,
                r.atom_name.clone(),
            ))
        };
        raw_protein.retain(keep_alt);
        raw_het.retain(keep_alt);
    }

    // Select the single primary organic ligand instance on the primary model.
    let protein_coords: Vec<(u16, f64, f64, f64)> = raw_protein
        .iter()
        .map(|r| (r.model, r.x, r.y, r.z))
        .collect();
    let het_candidates: Vec<crate::PrimaryLigandCandidate<'_>> = raw_het
        .iter()
        .map(|r| {
            (
                r.model,
                r.chain.as_str(),
                r.res_seq,
                r.ins_code,
                r.res_name.as_str(),
                r.elem.as_str(),
                r.x,
                r.y,
                r.z,
            )
        })
        .collect();
    let primary_instance =
        crate::pick_primary_ligand_instance(&protein_coords, &het_candidates, preferred_ligand_res);
    let ligand_res = primary_instance
        .as_ref()
        .map(|pk| pk.4.clone())
        .unwrap_or_default();

    let mut raw_ligand: Vec<RawAtomRecord> = Vec::new();
    let mut raw_explicit_h: Vec<[f64; 3]> = Vec::new();
    let mut raw_waters: Vec<AuxWaterAtom> = Vec::new();
    let mut raw_cofactors: Vec<AuxHetAtom> = Vec::new();
    let mut raw_metals: Vec<AuxHetAtom> = Vec::new();
    let mut raw_metal_records: Vec<RawAtomRecord> = Vec::new();
    let mut cofactors_map: BTreeMap<crate::LigandInstanceKey, String> = BTreeMap::new();
    let mut metal_warnings: Vec<String> = Vec::new();
    let mut het_group_map: BTreeMap<crate::LigandInstanceKey, (usize, String)> = BTreeMap::new();

    for rec in raw_het {
        let is_primary_ligand = primary_instance.as_ref().is_some_and(|pk| {
            rec.model == pk.0
                && rec.chain == pk.1
                && rec.res_seq == pk.2
                && rec.ins_code == pk.3
                && rec.res_name == pk.4
        });
        if is_primary_ligand {
            if rec.elem == "H" || rec.elem == "D" {
                raw_explicit_h.push([rec.x, rec.y, rec.z]);
            } else {
                let key = (rec.model, rec.chain.clone(), rec.res_seq, rec.ins_code, rec.res_name.clone());
                let entry = het_group_map
                    .entry(key)
                    .or_insert_with(|| (0, "bound_ligand".to_string()));
                entry.0 += 1;
                raw_ligand.push(rec);
            }
            continue;
        }

        if matches!(rec.res_name.as_str(), "HOH" | "WAT" | "DOD") {
            if rec.elem == "H" || rec.elem == "D" {
                receptor_explicit_h_count += 1;
            } else {
                raw_waters.push(AuxWaterAtom {
                    model: rec.model,
                    chain: rec.chain,
                    res_seq: rec.res_seq,
                    ins_code: rec.ins_code,
                    x: rec.x,
                    y: rec.y,
                    z: rec.z,
                    atom_name: rec.atom_name,
                });
            }
            continue;
        }

        if rec.elem == "H" || rec.elem == "D" {
            receptor_explicit_h_count += 1;
            continue;
        }

        if let Some(sym) =
            detect_cofactor_symbol_from_het(&rec.res_name, &rec.atom_name, &rec.explicit_elem)
        {
            let ins_suffix = if rec.ins_code == ' ' {
                String::new()
            } else {
                rec.ins_code.to_string()
            };
            let label = format!("{sym} {}:{}{ins_suffix}", rec.chain, rec.res_seq);
            cofactors_map.insert(
                (rec.model, rec.chain.clone(), rec.res_seq, rec.ins_code, sym.to_string()),
                label,
            );
        }

        let mut is_unsupported_metal = false;
        let (is_metal, norm_elem) = match resolve_het_metal_element(
            &rec.res_name,
            &rec.atom_name,
            &rec.explicit_elem,
        ) {
            HetMetalResolution::Metal(sym) => (true, sym.to_string()),
            HetMetalResolution::UnsupportedMetal { element, .. } => {
                is_unsupported_metal = true;
                let msg = crate::format_unsupported_metal_warning(
                    element,
                    &rec.res_name,
                    &rec.chain,
                    rec.res_seq,
                );
                if !metal_warnings.contains(&msg) {
                    metal_warnings.push(msg);
                }
                (false, rec.elem.clone())
            }
            HetMetalResolution::Conflict {
                res_name: rn,
                atom_name: an,
                explicit_elem: ex,
                expected_metal,
            } => {
                let msg = if ex.is_empty() || ex == "<blank>" {
                    format!(
                        "Ambiguous metal residue {rn} {}:{} atom '{an}' (blank element; expected {expected_metal}) — excluded from metal ions.",
                        rec.chain, rec.res_seq
                    )
                } else {
                    format!(
                        "Conflicting metal element on {rn} {}:{} atom '{an}' (explicit element '{ex}' disagrees with {expected_metal}) — excluded from metal ions.",
                        rec.chain, rec.res_seq
                    )
                };
                if !metal_warnings.contains(&msg) {
                    metal_warnings.push(msg);
                }
                (false, rec.elem.clone())
            }
            HetMetalResolution::NotMetal => (false, rec.elem.clone()),
        };

        let role = if is_metal && canonical_organic_cofactor(&rec.res_name).is_none() {
            "metal"
        } else if canonical_organic_cofactor(&rec.res_name).is_some() {
            "cofactor"
        } else if is_unsupported_metal {
            "unsupported_metal"
        } else if is_solvent_or_buffer_res(&rec.res_name) {
            "solvent_buffer"
        } else {
            "other_hetatm"
        };
        let grp_key = (rec.model, rec.chain.clone(), rec.res_seq, rec.ins_code, rec.res_name.clone());
        let grp_entry = het_group_map
            .entry(grp_key)
            .or_insert_with(|| (0, role.to_string()));
        grp_entry.0 += 1;
        if role == "cofactor" {
            grp_entry.1 = "cofactor".to_string();
        }

        let aux_atom = AuxHetAtom {
            model: rec.model,
            chain: rec.chain.clone(),
            res_seq: rec.res_seq,
            ins_code: rec.ins_code,
            serial: rec.serial,
            res_name: rec.res_name.clone(),
            atom_name: rec.atom_name.clone(),
            elem: norm_elem.clone(),
            x: rec.x,
            y: rec.y,
            z: rec.z,
        };

        if is_metal {
            let mut metal_rec = rec;
            metal_rec.elem = norm_elem;
            raw_metal_records.push(metal_rec);
            raw_metals.push(aux_atom);
        } else if canonical_organic_cofactor(&rec.res_name).is_some()
            || !is_solvent_or_buffer_res(&rec.res_name)
        {
            raw_cofactors.push(aux_atom);
        }
    }

    if raw_protein.is_empty() && raw_ligand.is_empty() {
        return Err(CoreError::Parse {
            id: canonical_id,
            reason: "mmCIF file contains no heavy ATOM or organic HETATM _atom_site coordinates"
                .to_string(),
        });
    }

    let centroid = if !raw_ligand.is_empty() {
        let mut sum = [0.0_f64; 3];
        for atom in &raw_ligand {
            sum[0] += atom.x;
            sum[1] += atom.y;
            sum[2] += atom.z;
        }
        let n = raw_ligand.len() as f64;
        [sum[0] / n, sum[1] / n, sum[2] / n]
    } else {
        [0.0, 0.0, 0.0]
    };

    let to_parsed = |r: RawAtomRecord| ParsedAtom {
        id: CanonicalAtomId {
            model: r.model,
            chain: r.chain,
            res_seq: r.res_seq,
            ins_code: r.ins_code,
            res_name: r.res_name,
            atom_name: r.atom_name,
            alt_loc: r.alt_loc,
        },
        serial: r.serial,
        x: (r.x - centroid[0]) as f32,
        y: (r.y - centroid[1]) as f32,
        z: (r.z - centroid[2]) as f32,
        elem: r.elem,
        is_hetatm: r.is_hetatm,
        b_factor: r.b_factor,
    };

    let protein_atoms: Vec<ParsedAtom> = raw_protein.into_iter().map(to_parsed).collect();
    let ligand_atoms: Vec<ParsedAtom> = raw_ligand.into_iter().map(to_parsed).collect();
    let metal_atoms: Vec<ParsedAtom> = raw_metal_records.into_iter().map(to_parsed).collect();

    for w in &mut raw_waters {
        w.x -= centroid[0];
        w.y -= centroid[1];
        w.z -= centroid[2];
    }
    for c in &mut raw_cofactors {
        c.x -= centroid[0];
        c.y -= centroid[1];
        c.z -= centroid[2];
    }
    for m in &mut raw_metals {
        m.x -= centroid[0];
        m.y -= centroid[1];
        m.z -= centroid[2];
    }
    for h in &mut raw_explicit_h {
        h[0] -= centroid[0];
        h[1] -= centroid[1];
        h[2] -= centroid[2];
    }

    let title = struct_title
        .or(entry_id)
        .or(data_block_id)
        .unwrap_or_else(|| canonical_id.clone());

    let summary = ComplexSummary {
        id: canonical_id,
        title,
        ligand_res,
        protein_atom_count: protein_atoms.len(),
        ligand_atom_count: ligand_atoms.len(),
        chain_ids: chain_set.into_iter().collect(),
        fnv1a_hex,
        is_ephemeral: false,
    };

    let complex = ParsedComplex {
        summary,
        centroid,
        protein_atoms,
        ligand_atoms,
        metal_atoms,
        helices,
        sheets,
    };

    let het_groups = het_group_map
        .into_iter()
        .map(|((model, chain, res_seq, ins_code, res_name), (atom_count, role))| AuxHetGroupSummary {
            model,
            chain,
            res_seq,
            ins_code,
            res_name,
            atom_count,
            role,
        })
        .collect();

    let aux = ReceptorAuxData {
        waters: raw_waters,
        cofactor_atoms: raw_cofactors,
        metal_atoms: raw_metals,
        metal_cofactor_labels: cofactors_map.into_values().collect(),
        explicit_ligand_h: raw_explicit_h,
        metal_warnings,
        het_groups,
        receptor_explicit_h_count,
        altloc_decisions,
        ssbond_pairs: Vec::new(),
        modres_records: Vec::new(),
    };

    Ok((complex, aux))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lexer_handles_quotes_comments_and_semicolon_blocks() {
        let cif = "\
# leading comment
data_TEST_BLK
_struct.title
;Synthetic Metalloenzyme
with # literal hash and 'quotes'
;
loop_
_atom_site.group_PDB
_atom_site.auth_atom_id
ATOM 'O5''
";
        let mut lex = CifLexer::new(cif);
        assert_eq!(lex.next_token(), Some(CifToken::DataBlock("TEST_BLK")));
        assert_eq!(lex.next_token(), Some(CifToken::Tag("_struct.title")));
        assert_eq!(
            lex.next_token(),
            Some(CifToken::Value(Cow::Borrowed(
                "Synthetic Metalloenzyme\nwith # literal hash and 'quotes'"
            )))
        );
        assert_eq!(lex.next_token(), Some(CifToken::Loop));
        assert_eq!(
            lex.next_token(),
            Some(CifToken::Tag("_atom_site.group_PDB"))
        );
        assert_eq!(
            lex.next_token(),
            Some(CifToken::Tag("_atom_site.auth_atom_id"))
        );
        assert_eq!(lex.next_token(), Some(CifToken::Value(Cow::Borrowed("ATOM"))));
        assert_eq!(lex.next_token(), Some(CifToken::Value(Cow::Borrowed("O5'"))));
        assert_eq!(lex.next_token(), None);
    }

    #[test]
    fn apo_metalloprotein_keeps_ligand_empty_and_handles_dot_res_seq() {
        let cif = "\
data_APO_CU
_entry.id APO_CU
loop_
_atom_site.group_PDB
_atom_site.id
_atom_site.type_symbol
_atom_site.label_atom_id
_atom_site.label_alt_id
_atom_site.label_comp_id
_atom_site.label_asym_id
_atom_site.label_seq_id
_atom_site.Cartn_x
_atom_site.Cartn_y
_atom_site.Cartn_z
ATOM 1 N N . HIS A 10 1.0 2.0 3.0
ATOM 2 H H . HIS A 10 1.5 2.0 3.0
HETATM 3 CU CU . CU B . 5.0 6.0 7.0
HETATM 4 FE FE . HEM C . 9.0 9.0 9.0
HETATM 5 C1 C . HEM C . 10.0 9.0 9.0
HETATM 6 O O . HOH D . 12.0 12.0 12.0
HETATM 7 O O . HOH D . 15.0 15.0 15.0
";
        let (complex, aux) = parse_cif_text("apo_cu", cif, "12345678".to_string()).unwrap();
        assert_eq!(complex.summary.title, "APO_CU");
        assert_eq!(complex.protein_atoms.len(), 1);
        assert!(complex.ligand_atoms.is_empty());
        assert_eq!(complex.centroid, [0.0, 0.0, 0.0]);
        assert_eq!(aux.metal_atoms.len(), 2);
        assert_eq!(aux.cofactor_atoms.len(), 1);
        assert_eq!(aux.waters.len(), 2);
        assert_eq!(aux.metal_cofactor_labels, vec!["CU B:3", "HEM C:4"]);
    }
}
