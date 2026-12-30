// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust `KITE Script` Selection Language & Command Console (`kite-script-v1`, `v0.5.0`).
//!
//! Provides a PyMOL/ChimeraX-inspired recursive-descent boolean atom selection grammar
//! (`chain`, `resn`, `resi`, `name`, `elem`, `id`, `b`, `protein`, `ligand`, `water`, `metal`,
//! `cofactor`, `backbone`, `sidechain`, `heavy`, `polar`, `hydrophobic`, `aromatic`,
//! `within <d> of <sel>`, `around <d> of <sel>`, `byres <sel>`, `and`/`or`/`not`, `(...)`)
//! and composable structural/workflow commands (`select`, `define`, `count`, `list`, `show`,
//! `hide`, `color`, `zoom`/`focus`, `label`/`unlabel`, `distance`/`measure`, `box`, `preset`,
//! `tab`, `triage`, `smiles`, `export`, `clear`, `help`).

use std::collections::{BTreeMap, BTreeSet};

use kite_proto::{
    ApexPipeline, GenerateConformerRequest, KiteRecipeV1, KiteScriptReport, KiteScriptRequest,
    LigandFormat, RecipeStep, ScriptLineResult, ScriptViewerAction, UploadLigandsRequest,
    KITE_RECIPE_SCHEMA_VERSION,
};

use crate::{ParsedAtom, ParsedComplex, StudioCore};

pub const KITE_SCRIPT_PROTOCOL_VERSION: &str = "kite-script-v2";
const MAX_SCRIPT_LOOP_ITERATIONS: usize = 100;

// ---------------------------------------------------------------------------
// Unified Atom Table (Protein + Ligand + Water + Metal/Cofactor)
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum AtomCategory {
    Protein,
    Ligand,
    Water,
    Metal,
    Cofactor,
}

#[derive(Debug, Clone)]
struct ScriptAtom {
    serial: i32,
    chain: String,
    res_seq: i32,
    ins_code: char,
    res_name: String,
    atom_name: String,
    elem: String,
    x: f64,
    y: f64,
    z: f64,
    b_factor: f64,
    category: AtomCategory,
}

impl ScriptAtom {
    fn residue_key(&self) -> String {
        if self.ins_code == ' ' || self.ins_code == '\0' {
            format!("{}:{}{}", self.chain, self.res_name, self.res_seq)
        } else {
            format!(
                "{}:{}{}{}",
                self.chain, self.res_name, self.res_seq, self.ins_code
            )
        }
    }

    fn is_backbone(&self) -> bool {
        self.category == AtomCategory::Protein
            && matches!(
                self.atom_name.as_str(),
                "N" | "CA" | "C" | "O" | "OXT" | "H" | "HN" | "HA"
            )
    }

    fn is_aromatic_res(&self) -> bool {
        matches!(self.res_name.as_str(), "PHE" | "TYR" | "TRP" | "HIS" | "HID" | "HIE" | "HIP")
    }
}

fn build_script_atoms(cpx: &ParsedComplex) -> Vec<ScriptAtom> {
    let mut out = Vec::with_capacity(
        cpx.protein_atoms.len() + cpx.ligand_atoms.len() + cpx.metal_atoms.len(),
    );
    let push_slice = |dst: &mut Vec<ScriptAtom>, src: &[ParsedAtom], cat: AtomCategory| {
        for a in src {
            let rname = a.id.res_name.trim().to_ascii_uppercase();
            let eff_cat = if matches!(rname.as_str(), "HOH" | "WAT" | "DOD" | "SOL") {
                AtomCategory::Water
            } else if cat == AtomCategory::Protein && a.is_hetatm {
                if is_metal_elem(&a.elem) {
                    AtomCategory::Metal
                } else {
                    AtomCategory::Cofactor
                }
            } else {
                cat
            };
            dst.push(ScriptAtom {
                serial: a.serial,
                chain: a.id.chain.trim().to_ascii_uppercase(),
                res_seq: a.id.res_seq,
                ins_code: a.id.ins_code,
                res_name: rname,
                atom_name: a.id.atom_name.trim().to_ascii_uppercase(),
                elem: a.elem.trim().to_ascii_uppercase(),
                x: f64::from(a.x),
                y: f64::from(a.y),
                z: f64::from(a.z),
                b_factor: f64::from(a.b_factor.unwrap_or(0.0)),
                category: eff_cat,
            });
        }
    };
    push_slice(&mut out, &cpx.protein_atoms, AtomCategory::Protein);
    push_slice(&mut out, &cpx.ligand_atoms, AtomCategory::Ligand);
    push_slice(&mut out, &cpx.metal_atoms, AtomCategory::Metal);
    out
}

fn is_metal_elem(elem: &str) -> bool {
    matches!(
        elem.trim().to_ascii_uppercase().as_str(),
        "ZN" | "MG" | "FE" | "CA" | "MN" | "CU" | "CO" | "NI" | "NA" | "K" | "CD" | "HG" | "PT"
    )
}

// ---------------------------------------------------------------------------
// Selection Expression Lexer & Recursive-Descent Parser
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, PartialEq)]
enum SelTok {
    LParen,
    RParen,
    And,
    Or,
    Not,
    Op(String), // <, <=, >, >=, =, ==, !=
    Word(String),
}

fn tokenize_selection(input: &str) -> Result<Vec<SelTok>, String> {
    let chars: Vec<char> = input.chars().collect();
    let mut i = 0usize;
    let mut out = Vec::new();
    while i < chars.len() {
        let ch = chars[i];
        if ch.is_whitespace() {
            i += 1;
            continue;
        }
        match ch {
            '(' => {
                out.push(SelTok::LParen);
                i += 1;
            }
            ')' => {
                out.push(SelTok::RParen);
                i += 1;
            }
            '&' => {
                if chars.get(i + 1) == Some(&'&') {
                    i += 2;
                } else {
                    i += 1;
                }
                out.push(SelTok::And);
            }
            '|' => {
                if chars.get(i + 1) == Some(&'|') {
                    i += 2;
                } else {
                    i += 1;
                }
                out.push(SelTok::Or);
            }
            '!' => {
                if chars.get(i + 1) == Some(&'=') {
                    out.push(SelTok::Op("!=".to_string()));
                    i += 2;
                } else {
                    out.push(SelTok::Not);
                    i += 1;
                }
            }
            '<' | '>' | '=' => {
                if chars.get(i + 1) == Some(&'=') {
                    out.push(SelTok::Op(format!("{ch}=")));
                    i += 2;
                } else {
                    out.push(SelTok::Op(ch.to_string()));
                    i += 1;
                }
            }
            _ => {
                let start = i;
                while i < chars.len()
                    && !chars[i].is_whitespace()
                    && !matches!(chars[i], '(' | ')' | '&' | '|' | '!' | '<' | '>' | '=')
                {
                    i += 1;
                }
                let word: String = chars[start..i].iter().collect();
                match word.to_ascii_lowercase().as_str() {
                    "and" => out.push(SelTok::And),
                    "or" => out.push(SelTok::Or),
                    "not" => out.push(SelTok::Not),
                    _ => out.push(SelTok::Word(word)),
                }
            }
        }
    }
    Ok(out)
}

#[derive(Debug, Clone)]
enum IntSpec {
    Single(i32),
    Range(i32, i32),
}

impl IntSpec {
    fn matches(&self, v: i32) -> bool {
        match *self {
            Self::Single(x) => v == x,
            Self::Range(lo, hi) => v >= lo && v <= hi,
        }
    }
}

fn parse_int_specs(raw: &str) -> Result<Vec<IntSpec>, String> {
    let mut specs = Vec::new();
    for part in raw.split([',', '+']).filter(|s| !s.trim().is_empty()) {
        let p = part.trim();
        // Support negative residue numbers like `-5-10` by looking for '-' after index 0
        if let Some(dash_rel) = p[1..].find('-').or_else(|| p.find(':')) {
            let split_at = if p.contains(':') {
                p.find(':').unwrap()
            } else {
                dash_rel + 1
            };
            let lo: i32 = p[..split_at]
                .trim()
                .parse()
                .map_err(|_| format!("invalid integer range start in '{p}'"))?;
            let hi: i32 = p[split_at + 1..]
                .trim()
                .parse()
                .map_err(|_| format!("invalid integer range end in '{p}'"))?;
            specs.push(IntSpec::Range(lo.min(hi), lo.max(hi)));
        } else {
            let val: i32 = p
                .parse()
                .map_err(|_| format!("invalid integer '{p}' in selection"))?;
            specs.push(IntSpec::Single(val));
        }
    }
    if specs.is_empty() {
        return Err(format!("empty integer specification '{raw}'"));
    }
    Ok(specs)
}

fn parse_word_list(raw: &str) -> Vec<String> {
    raw.split([',', '+'])
        .map(|s| s.trim().to_ascii_uppercase())
        .filter(|s| !s.is_empty())
        .collect()
}

#[derive(Debug, Clone)]
enum SelExpr {
    All,
    None,
    Protein,
    Ligand,
    Water,
    Metal,
    Cofactor,
    Hetatm,
    Backbone,
    Sidechain,
    Heavy,
    Polar,
    Hydrophobic,
    Aromatic,
    Chain(Vec<String>),
    Resn(Vec<String>),
    Resi(Vec<IntSpec>),
    Name(Vec<String>),
    Elem(Vec<String>),
    Serial(Vec<IntSpec>),
    BFactor { op: String, value: f64 },
    Named(String),
    Not(Box<SelExpr>),
    And(Box<SelExpr>, Box<SelExpr>),
    Or(Box<SelExpr>, Box<SelExpr>),
    Within { dist: f64, exclusive: bool, inner: Box<SelExpr> },
    ByRes(Box<SelExpr>),
}

struct SelParser {
    toks: Vec<SelTok>,
    pos: usize,
}

impl SelParser {
    fn peek(&self) -> Option<&SelTok> {
        self.toks.get(self.pos)
    }

    fn next(&mut self) -> Option<SelTok> {
        if self.pos < self.toks.len() {
            let t = self.toks[self.pos].clone();
            self.pos += 1;
            Some(t)
        } else {
            None
        }
    }

    fn expect_word(&mut self, ctx: &str) -> Result<String, String> {
        match self.next() {
            Some(SelTok::Word(w)) => Ok(w),
            other => Err(format!("expected argument after '{ctx}', got {other:?}")),
        }
    }

    fn parse_or(&mut self) -> Result<SelExpr, String> {
        let mut lhs = self.parse_and()?;
        while matches!(self.peek(), Some(SelTok::Or)) {
            self.next();
            let rhs = self.parse_and()?;
            lhs = SelExpr::Or(Box::new(lhs), Box::new(rhs));
        }
        Ok(lhs)
    }

    fn parse_and(&mut self) -> Result<SelExpr, String> {
        let mut lhs = self.parse_unary()?;
        while matches!(self.peek(), Some(SelTok::And)) {
            self.next();
            let rhs = self.parse_unary()?;
            lhs = SelExpr::And(Box::new(lhs), Box::new(rhs));
        }
        Ok(lhs)
    }

    fn parse_unary(&mut self) -> Result<SelExpr, String> {
        if matches!(self.peek(), Some(SelTok::Not)) {
            self.next();
            let inner = self.parse_unary()?;
            return Ok(SelExpr::Not(Box::new(inner)));
        }
        if let Some(SelTok::Word(w)) = self.peek() {
            let lw = w.to_ascii_lowercase();
            if lw == "byres" || lw == "br." {
                self.next();
                let inner = self.parse_unary()?;
                return Ok(SelExpr::ByRes(Box::new(inner)));
            }
            if lw == "within" || lw == "around" {
                let exclusive = lw == "around";
                self.next();
                let dist_str = self.expect_word(&lw)?;
                let dist: f64 = dist_str
                    .parse()
                    .map_err(|_| format!("invalid distance '{dist_str}' after '{lw}'"))?;
                if !dist.is_finite() || dist < 0.0 || dist > 200.0 {
                    return Err(format!("distance '{dist}' out of bounds [0, 200] Å"));
                }
                if let Some(SelTok::Word(of_tok)) = self.peek() {
                    if of_tok.eq_ignore_ascii_case("of") {
                        self.next();
                    }
                }
                let inner = self.parse_unary()?;
                return Ok(SelExpr::Within {
                    dist,
                    exclusive,
                    inner: Box::new(inner),
                });
            }
        }
        self.parse_primary()
    }

    fn parse_primary(&mut self) -> Result<SelExpr, String> {
        match self.next() {
            Some(SelTok::LParen) => {
                let inner = self.parse_or()?;
                if !matches!(self.next(), Some(SelTok::RParen)) {
                    return Err("expected closing ')' in selection expression".to_string());
                }
                Ok(inner)
            }
            Some(SelTok::Word(w)) => {
                let lw = w.to_ascii_lowercase();
                match lw.as_str() {
                    "all" | "*" => Ok(SelExpr::All),
                    "none" => Ok(SelExpr::None),
                    "protein" | "polymer" => Ok(SelExpr::Protein),
                    "ligand" | "organic" | "lig" => Ok(SelExpr::Ligand),
                    "water" | "waters" | "solvent" | "hoh" => Ok(SelExpr::Water),
                    "metal" | "metals" | "ion" | "ions" => Ok(SelExpr::Metal),
                    "cofactor" | "cofactors" => Ok(SelExpr::Cofactor),
                    "hetatm" | "het" => Ok(SelExpr::Hetatm),
                    "backbone" | "bb" => Ok(SelExpr::Backbone),
                    "sidechain" | "sc" => Ok(SelExpr::Sidechain),
                    "heavy" => Ok(SelExpr::Heavy),
                    "polar" => Ok(SelExpr::Polar),
                    "hydrophobic" | "nonpolar" => Ok(SelExpr::Hydrophobic),
                    "aromatic" | "arom" => Ok(SelExpr::Aromatic),
                    "chain" | "c." => {
                        let arg = self.expect_word("chain")?;
                        Ok(SelExpr::Chain(parse_word_list(&arg)))
                    }
                    "resn" | "resname" | "r." => {
                        let arg = self.expect_word("resn")?;
                        Ok(SelExpr::Resn(parse_word_list(&arg)))
                    }
                    "resi" | "resid" | "i." => {
                        let arg = self.expect_word("resi")?;
                        Ok(SelExpr::Resi(parse_int_specs(&arg)?))
                    }
                    "name" | "atom" | "n." => {
                        let arg = self.expect_word("name")?;
                        Ok(SelExpr::Name(parse_word_list(&arg)))
                    }
                    "elem" | "element" | "e." => {
                        let arg = self.expect_word("elem")?;
                        Ok(SelExpr::Elem(parse_word_list(&arg)))
                    }
                    "id" | "serial" => {
                        let arg = self.expect_word("id")?;
                        Ok(SelExpr::Serial(parse_int_specs(&arg)?))
                    }
                    "b" | "bfactor" | "plddt" => {
                        let op = match self.next() {
                            Some(SelTok::Op(o)) => o,
                            other => {
                                return Err(format!(
                                    "expected comparison operator (<, <=, >, >=, =) after '{lw}', got {other:?}"
                                ))
                            }
                        };
                        let val_s = self.expect_word(&op)?;
                        let value: f64 = val_s
                            .parse()
                            .map_err(|_| format!("invalid numeric value '{val_s}' after '{op}'"))?;
                        Ok(SelExpr::BFactor { op, value })
                    }
                    _ => Ok(SelExpr::Named(lw)),
                }
            }
            other => Err(format!("unexpected token in selection expression: {other:?}")),
        }
    }
}

fn parse_selection_expr(input: &str) -> Result<SelExpr, String> {
    let toks = tokenize_selection(input)?;
    if toks.is_empty() {
        return Err("empty selection expression".to_string());
    }
    let mut parser = SelParser { toks, pos: 0 };
    let expr = parser.parse_or()?;
    if parser.pos < parser.toks.len() {
        return Err(format!(
            "unexpected trailing token {:?} in selection '{}'",
            parser.toks[parser.pos],
            input.trim()
        ));
    }
    Ok(expr)
}

fn eval_selection_expr(
    expr: &SelExpr,
    atoms: &[ScriptAtom],
    named: &BTreeMap<String, Vec<bool>>,
) -> Result<Vec<bool>, String> {
    let n = atoms.len();
    match expr {
        SelExpr::All => Ok(vec![true; n]),
        SelExpr::None => Ok(vec![false; n]),
        SelExpr::Protein => Ok(atoms.iter().map(|a| a.category == AtomCategory::Protein).collect()),
        SelExpr::Ligand => Ok(atoms.iter().map(|a| a.category == AtomCategory::Ligand).collect()),
        SelExpr::Water => Ok(atoms.iter().map(|a| a.category == AtomCategory::Water).collect()),
        SelExpr::Metal => Ok(atoms.iter().map(|a| a.category == AtomCategory::Metal).collect()),
        SelExpr::Cofactor => Ok(atoms.iter().map(|a| a.category == AtomCategory::Cofactor).collect()),
        SelExpr::Hetatm => Ok(atoms.iter().map(|a| a.category != AtomCategory::Protein).collect()),
        SelExpr::Backbone => Ok(atoms.iter().map(ScriptAtom::is_backbone).collect()),
        SelExpr::Sidechain => Ok(atoms
            .iter()
            .map(|a| a.category == AtomCategory::Protein && !a.is_backbone())
            .collect()),
        SelExpr::Heavy => Ok(atoms.iter().map(|a| a.elem != "H" && a.elem != "D").collect()),
        SelExpr::Polar => Ok(atoms
            .iter()
            .map(|a| matches!(a.elem.as_str(), "N" | "O" | "S" | "F" | "P"))
            .collect()),
        SelExpr::Hydrophobic => Ok(atoms
            .iter()
            .map(|a| a.elem == "C" && !matches!(a.atom_name.as_str(), "C" | "CA"))
            .collect()),
        SelExpr::Aromatic => Ok(atoms
            .iter()
            .map(|a| a.is_aromatic_res() && !a.is_backbone())
            .collect()),
        SelExpr::Chain(list) => Ok(atoms.iter().map(|a| list.contains(&a.chain)).collect()),
        SelExpr::Resn(list) => Ok(atoms.iter().map(|a| list.contains(&a.res_name)).collect()),
        SelExpr::Resi(specs) => Ok(atoms
            .iter()
            .map(|a| specs.iter().any(|s| s.matches(a.res_seq)))
            .collect()),
        SelExpr::Name(list) => Ok(atoms.iter().map(|a| list.contains(&a.atom_name)).collect()),
        SelExpr::Elem(list) => Ok(atoms.iter().map(|a| list.contains(&a.elem)).collect()),
        SelExpr::Serial(specs) => Ok(atoms
            .iter()
            .map(|a| specs.iter().any(|s| s.matches(a.serial)))
            .collect()),
        SelExpr::BFactor { op, value } => Ok(atoms
            .iter()
            .map(|a| match op.as_str() {
                "<" => a.b_factor < *value,
                "<=" => a.b_factor <= *value,
                ">" => a.b_factor > *value,
                ">=" => a.b_factor >= *value,
                "=" | "==" => (a.b_factor - *value).abs() < 1e-4,
                "!=" => (a.b_factor - *value).abs() >= 1e-4,
                _ => false,
            })
            .collect()),
        SelExpr::Named(key) => named
            .get(key)
            .cloned()
            .ok_or_else(|| format!("unknown selection keyword or named selection '{key}'")),
        SelExpr::Not(inner) => {
            let m = eval_selection_expr(inner, atoms, named)?;
            Ok(m.into_iter().map(|b| !b).collect())
        }
        SelExpr::And(lhs, rhs) => {
            let a = eval_selection_expr(lhs, atoms, named)?;
            let b = eval_selection_expr(rhs, atoms, named)?;
            Ok(a.into_iter().zip(b).map(|(x, y)| x && y).collect())
        }
        SelExpr::Or(lhs, rhs) => {
            let a = eval_selection_expr(lhs, atoms, named)?;
            let b = eval_selection_expr(rhs, atoms, named)?;
            Ok(a.into_iter().zip(b).map(|(x, y)| x || y).collect())
        }
        SelExpr::Within {
            dist,
            exclusive,
            inner,
        } => {
            let seed = eval_selection_expr(inner, atoms, named)?;
            let seed_pts: Vec<[f64; 3]> = atoms
                .iter()
                .zip(seed.iter())
                .filter_map(|(a, &m)| if m { Some([a.x, a.y, a.z]) } else { None })
                .collect();
            let d2_max = dist * dist;
            let mut mask = vec![false; n];
            for (i, a) in atoms.iter().enumerate() {
                if *exclusive && seed[i] {
                    continue;
                }
                if seed_pts.iter().any(|p| {
                    let dx = a.x - p[0];
                    let dy = a.y - p[1];
                    let dz = a.z - p[2];
                    dx * dx + dy * dy + dz * dz <= d2_max
                }) {
                    mask[i] = true;
                }
            }
            Ok(mask)
        }
        SelExpr::ByRes(inner) => {
            let m = eval_selection_expr(inner, atoms, named)?;
            let mut res_set: BTreeSet<(String, i32, char)> = BTreeSet::new();
            for (a, &hit) in atoms.iter().zip(m.iter()) {
                if hit {
                    res_set.insert((a.chain.clone(), a.res_seq, a.ins_code));
                }
            }
            Ok(atoms
                .iter()
                .map(|a| res_set.contains(&(a.chain.clone(), a.res_seq, a.ins_code)))
                .collect())
        }
    }
}

fn collect_mask_summary(atoms: &[ScriptAtom], mask: &[bool]) -> (Vec<String>, Vec<i32>, usize) {
    let mut res_keys = BTreeSet::new();
    let mut serials = Vec::new();
    for (a, &hit) in atoms.iter().zip(mask.iter()) {
        if hit {
            res_keys.insert(a.residue_key());
            serials.push(a.serial);
        }
    }
    let count = serials.len();
    (res_keys.into_iter().collect(), serials, count)
}

fn resolve_named_color(raw: &str) -> String {
    match raw.trim().to_ascii_lowercase().as_str() {
        "teal" => "#0f766e".to_string(),
        "blue" => "#0b63ce".to_string(),
        "gold" | "amber" => "#d97706".to_string(),
        "red" | "crimson" => "#dc2626".to_string(),
        "coral" => "#e11d48".to_string(),
        "green" | "emerald" => "#15803d".to_string(),
        "purple" | "violet" => "#7c3aed".to_string(),
        "orange" => "#ea580c".to_string(),
        "cyan" => "#0891b2".to_string(),
        "slate" | "gray" | "grey" => "#475569".to_string(),
        "white" => "#f8fafc".to_string(),
        "esp" | "electrostatic" => "electrostatic".to_string(),
        "mlp" | "hydrophobic" | "hydrophilic" => "hydrophobic".to_string(),
        "sasa" => "sasa".to_string(),
        "plddt" | "bfactor" => "plddt".to_string(),
        "chain" => "chain".to_string(),
        "element" | "cpk" => "element".to_string(),
        other => other.to_string(),
    }
}

fn help_text(topic: Option<&str>) -> String {
    match topic.map(|s| s.trim().to_ascii_lowercase()).as_deref() {
        Some("select") | Some("sel") => {
            "select <expr> — Boolean grammar: chain A, resn MET, resi 315-320, name CA, elem N,O, protein, ligand, water, metal, cofactor, backbone, sidechain, heavy, polar, aromatic, b > 70, within 4.5 of ligand, around 5 of ligand, byres (...), and/or/not, (...)."
                .to_string()
        }
        Some("smiles") => {
            "smiles <SMILES> [name] — Generate a geometry-optimized 3D conformer offline in pure Rust (Distance Geometry + L-BFGS + Pose Trust) and add it to the Tab 1 Ligand Library."
                .to_string()
        }
        _ => "KITE Script v1 commands: select <expr> | define <name> = <expr> | count <expr> | list <expr> | show/hide <cartoon|sticks|surface|spheres> [<expr>] | color <hex|name|esp|mlp|sasa|plddt|chain> [<expr>] | zoom/focus [<expr>] | label/unlabel [<expr>] | distance <selA>, <selB> | box auto|blind|set ... | preset <id> | tab <docking|analyze|studio|md|affinity> | triage <lig_id> <keep|review|reject> [note] | smiles <SMILES> [name] | export <png|pdb|sdf|bib|booktabs> | clear | help [cmd]".to_string(),
    }
}

/// Executes a single- or multi-line `KITE Script` deterministically against the active complex
/// on [`StudioCore`] (shared identically across Desktop Tauri IPC, `kite-studiod`, CLI & WASM).
pub fn execute_kite_script(core: &StudioCore, req: &KiteScriptRequest) -> KiteScriptReport {
    let t0 = kite_proto::SafeInstant::now();
    let complex_opt = req
        .complex_id
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|cid| core.load_complex(cid).ok());
    let resolved_cid = complex_opt.as_ref().map(|c| c.summary.id.clone());
    let atoms = complex_opt
        .as_ref()
        .map(build_script_atoms)
        .unwrap_or_default();

    let mut named: BTreeMap<String, Vec<bool>> = BTreeMap::new();
    let mut current_mask: Vec<bool> = vec![false; atoms.len()];
    let mut lines_out: Vec<ScriptLineResult> = Vec::new();
    let mut actions: Vec<ScriptViewerAction> = Vec::new();
    let mut all_ok = true;

    let expanded_stmts = match expand_kite_script_v2(&req.script) {
        Ok((stmts, _vars)) => stmts,
        Err(err) => {
            return KiteScriptReport {
                protocol_version: KITE_SCRIPT_PROTOCOL_VERSION.to_string(),
                complex_id: resolved_cid,
                ok: false,
                statements_executed: 0,
                lines: vec![ScriptLineResult {
                    line_number: 1,
                    command: "expand".to_string(),
                    ok: false,
                    message: err,
                    matched_atoms: None,
                    matched_residues: None,
                }],
                selected_residue_keys: Vec::new(),
                selected_atom_serials: Vec::new(),
                selected_atom_count: 0,
                actions,
                elapsed_ms: t0.elapsed().as_millis() as u64,
            };
        }
    };
    let stmt_entries: Vec<(usize, String)> = expanded_stmts
        .into_iter()
        .enumerate()
        .map(|(i, s)| (i + 1, s))
        .collect();

    for (line_number, stmt) in stmt_entries {
        let mut parts = stmt.splitn(2, char::is_whitespace);
        let cmd_raw = parts.next().unwrap_or("").trim();
        let rest = parts.next().unwrap_or("").trim();
        let cmd = cmd_raw.to_ascii_lowercase();

        let eval_or_cur = |expr_str: &str,
                           atoms: &[ScriptAtom],
                           named: &BTreeMap<String, Vec<bool>>,
                           cur: &[bool]|
         -> Result<Vec<bool>, String> {
            let s = expr_str.trim();
            if s.is_empty() {
                if cur.iter().any(|&b| b) {
                    Ok(cur.to_vec())
                } else {
                    Ok(vec![true; atoms.len()])
                }
            } else {
                let ast = parse_selection_expr(s)?;
                eval_selection_expr(&ast, atoms, named)
            }
        };

        let result: Result<(String, Option<usize>, Option<usize>), String> =
            (|| -> Result<(String, Option<usize>, Option<usize>), String> {
                match cmd.as_str() {
            "help" => {
                let topic = if rest.is_empty() { None } else { Some(rest) };
                Ok((help_text(topic), None, None))
            }
            "select" | "sel" => {
                if atoms.is_empty() {
                    Err("no structure loaded — load a complex (e.g. 2HYY) before running selection commands".to_string())
                } else {
                    let ast = parse_selection_expr(rest)?;
                    let mask = eval_selection_expr(&ast, &atoms, &named)?;
                    let (res_keys, serials, cnt) = collect_mask_summary(&atoms, &mask);
                    let rcnt = res_keys.len();
                    current_mask = mask.clone();
                    named.insert("sele".to_string(), mask);
                    actions.push(ScriptViewerAction {
                        kind: "select".to_string(),
                        target: Some(rest.to_string()),
                        value: None,
                        residue_keys: res_keys,
                        atom_serials: serials,
                        numbers: Vec::new(),
                        note: None,
                    });
                    Ok((
                        format!("Selected {cnt} atoms across {rcnt} residues."),
                        Some(cnt),
                        Some(rcnt),
                    ))
                }
            }
            "define" | "let" => {
                if atoms.is_empty() {
                    Err("no structure loaded for named selection".to_string())
                } else {
                    let parsed_def = if let Some((l, r)) = rest.split_once('=') {
                        Some((l.trim(), r.trim()))
                    } else {
                        rest.split_once(char::is_whitespace)
                            .map(|(l, r)| (l.trim(), r.trim()))
                    };
                    if let Some((name_raw, expr_raw)) = parsed_def {
                        let key = name_raw.to_ascii_lowercase();
                        if key.is_empty()
                            || !key.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                        {
                            Err(format!("invalid selection name '{name_raw}'"))
                        } else {
                            let ast = parse_selection_expr(expr_raw)?;
                            let mask = eval_selection_expr(&ast, &atoms, &named)?;
                            let (res_keys, _, cnt) = collect_mask_summary(&atoms, &mask);
                            let rcnt = res_keys.len();
                            named.insert(key.clone(), mask);
                            Ok((
                                format!("Defined '{key}': {cnt} atoms across {rcnt} residues."),
                                Some(cnt),
                                Some(rcnt),
                            ))
                        }
                    } else {
                        Err("syntax: define <name> = <expr>".to_string())
                    }
                }
            }
            "count" => {
                if atoms.is_empty() {
                    Err("no structure loaded".to_string())
                } else {
                    let mask = eval_or_cur(rest, &atoms, &named, &current_mask)?;
                    let (res_keys, _, cnt) = collect_mask_summary(&atoms, &mask);
                    let rcnt = res_keys.len();
                    Ok((
                        format!("Matched {cnt} atoms across {rcnt} residues."),
                        Some(cnt),
                        Some(rcnt),
                    ))
                }
            }
            "list" | "ls" => {
                if atoms.is_empty() {
                    Err("no structure loaded".to_string())
                } else {
                    let mask = eval_or_cur(rest, &atoms, &named, &current_mask)?;
                    let (res_keys, _, cnt) = collect_mask_summary(&atoms, &mask);
                    let rcnt = res_keys.len();
                    let preview: Vec<&str> = res_keys.iter().take(24).map(String::as_str).collect();
                    let more = if rcnt > 24 {
                        format!(" … (+{} more)", rcnt - 24)
                    } else {
                        String::new()
                    };
                    Ok((
                        format!("{rcnt} residues ({cnt} atoms): {}{more}", preview.join(", ")),
                        Some(cnt),
                        Some(rcnt),
                    ))
                }
            }
            "show" | "hide" => {
                let mut sp = rest.splitn(2, char::is_whitespace);
                let rep = sp.next().unwrap_or("").trim().to_ascii_lowercase();
                let sel_expr = sp.next().unwrap_or("").trim();
                if !matches!(
                    rep.as_str(),
                    "cartoon" | "sticks" | "ball-and-stick" | "spheres" | "surface" | "lines" | "water" | "ligand" | "all"
                ) {
                    Err(format!(
                        "unsupported representation '{rep}' (use cartoon, sticks, spheres, surface, lines, water, ligand, or all)"
                    ))
                } else {
                    let (res_keys, serials, cnt) = if !atoms.is_empty() && !sel_expr.is_empty() {
                        let mask = eval_or_cur(sel_expr, &atoms, &named, &current_mask)?;
                        collect_mask_summary(&atoms, &mask)
                    } else {
                        (Vec::new(), Vec::new(), 0)
                    };
                    let rcnt = res_keys.len();
                    actions.push(ScriptViewerAction {
                        kind: cmd.clone(),
                        target: Some(rep.clone()),
                        value: if sel_expr.is_empty() {
                            None
                        } else {
                            Some(sel_expr.to_string())
                        },
                        residue_keys: res_keys,
                        atom_serials: serials,
                        numbers: Vec::new(),
                        note: None,
                    });
                    let suffix = if rcnt > 0 {
                        format!(" on {rcnt} residues ({cnt} atoms)")
                    } else {
                        String::new()
                    };
                    Ok((
                        format!(
                            "{} {rep}{suffix}.",
                            if cmd == "show" { "Shown" } else { "Hidden" }
                        ),
                        if cnt > 0 { Some(cnt) } else { None },
                        if rcnt > 0 { Some(rcnt) } else { None },
                    ))
                }
            }
            "color" | "colour" => {
                let mut sp = rest.splitn(2, char::is_whitespace);
                let col_raw = sp.next().unwrap_or("").trim();
                let sel_expr = sp.next().unwrap_or("").trim();
                if col_raw.is_empty() {
                    Err("syntax: color <hex|name|esp|mlp|sasa|plddt|chain> [<expr>]".to_string())
                } else {
                    let color_val = resolve_named_color(col_raw);
                    let is_rep_target = matches!(
                        sel_expr.to_ascii_lowercase().as_str(),
                        "surface" | "cartoon" | "ribbon" | "sticks" | "background"
                    );
                    let (res_keys, serials, cnt) = if !atoms.is_empty() && !sel_expr.is_empty() && !is_rep_target {
                        let mask = eval_or_cur(sel_expr, &atoms, &named, &current_mask)?;
                        collect_mask_summary(&atoms, &mask)
                    } else {
                        (Vec::new(), Vec::new(), 0)
                    };
                    let rcnt = res_keys.len();
                    actions.push(ScriptViewerAction {
                        kind: "color".to_string(),
                        target: if sel_expr.is_empty() {
                            None
                        } else {
                            Some(if is_rep_target {
                                sel_expr.to_ascii_lowercase()
                            } else {
                                sel_expr.to_string()
                            })
                        },
                        value: Some(color_val.clone()),
                        residue_keys: res_keys,
                        atom_serials: serials,
                        numbers: Vec::new(),
                        note: None,
                    });
                    Ok((
                        format!(
                            "Applied color '{color_val}'{}.",
                            if is_rep_target {
                                format!(" to {}", sel_expr.to_ascii_lowercase())
                            } else if rcnt > 0 {
                                format!(" to {rcnt} residues")
                            } else {
                                String::new()
                            }
                        ),
                        if cnt > 0 { Some(cnt) } else { None },
                        if rcnt > 0 { Some(rcnt) } else { None },
                    ))
                }
            }
            "zoom" | "focus" | "center" => {
                if atoms.is_empty() {
                    Err("no structure loaded".to_string())
                } else {
                    let mask = eval_or_cur(rest, &atoms, &named, &current_mask)?;
                    let (res_keys, serials, cnt) = collect_mask_summary(&atoms, &mask);
                    if cnt == 0 {
                        Err("zoom selection matched 0 atoms".to_string())
                    } else {
                        let mut c = [0.0_f64; 3];
                        for (a, &hit) in atoms.iter().zip(mask.iter()) {
                            if hit {
                                c[0] += a.x;
                                c[1] += a.y;
                                c[2] += a.z;
                            }
                        }
                        let inv = 1.0 / (cnt as f64);
                        let center = vec![c[0] * inv, c[1] * inv, c[2] * inv];
                        let rcnt = res_keys.len();
                        actions.push(ScriptViewerAction {
                            kind: "zoom".to_string(),
                            target: if rest.is_empty() {
                                None
                            } else {
                                Some(rest.to_string())
                            },
                            value: None,
                            residue_keys: res_keys,
                            atom_serials: serials,
                            numbers: center.clone(),
                            note: None,
                        });
                        Ok((
                            format!(
                                "Focused {rcnt} residues ({cnt} atoms) at ({:.2}, {:.2}, {:.2}) Å.",
                                center[0], center[1], center[2]
                            ),
                            Some(cnt),
                            Some(rcnt),
                        ))
                    }
                }
            }
            "label" | "unlabel" => {
                if atoms.is_empty() {
                    Err("no structure loaded".to_string())
                } else {
                    let mask = eval_or_cur(rest, &atoms, &named, &current_mask)?;
                    let (res_keys, serials, cnt) = collect_mask_summary(&atoms, &mask);
                    let rcnt = res_keys.len();
                    actions.push(ScriptViewerAction {
                        kind: cmd.clone(),
                        target: if rest.is_empty() {
                            None
                        } else {
                            Some(rest.to_string())
                        },
                        value: None,
                        residue_keys: res_keys,
                        atom_serials: serials,
                        numbers: Vec::new(),
                        note: None,
                    });
                    Ok((
                        format!(
                            "{} labels for {rcnt} residues.",
                            if cmd == "label" { "Pinned" } else { "Cleared" }
                        ),
                        Some(cnt),
                        Some(rcnt),
                    ))
                }
            }
            "distance" | "dist" | "measure" => {
                if atoms.is_empty() {
                    Err("no structure loaded".to_string())
                } else if let Some((lhs_s, rhs_s)) = rest.split_once(',') {
                    let m_a = eval_selection_expr(&parse_selection_expr(lhs_s.trim())?, &atoms, &named)?;
                    let m_b = eval_selection_expr(&parse_selection_expr(rhs_s.trim())?, &atoms, &named)?;
                    let idx_a: Vec<usize> = m_a
                        .iter()
                        .enumerate()
                        .filter_map(|(i, &b)| if b { Some(i) } else { None })
                        .collect();
                    let idx_b: Vec<usize> = m_b
                        .iter()
                        .enumerate()
                        .filter_map(|(i, &b)| if b { Some(i) } else { None })
                        .collect();
                    if idx_a.is_empty() || idx_b.is_empty() {
                        Err("both selections in 'distance <selA>, <selB>' must match at least 1 atom".to_string())
                    } else {
                        let mut best_d2 = f64::INFINITY;
                        let mut best_pair = (idx_a[0], idx_b[0]);
                        for &ia in &idx_a {
                            for &ib in &idx_b {
                                let dx = atoms[ia].x - atoms[ib].x;
                                let dy = atoms[ia].y - atoms[ib].y;
                                let dz = atoms[ia].z - atoms[ib].z;
                                let d2 = dx * dx + dy * dy + dz * dz;
                                if d2 < best_d2 {
                                    best_d2 = d2;
                                    best_pair = (ia, ib);
                                }
                            }
                        }
                        let dist = best_d2.sqrt();
                        let a1 = &atoms[best_pair.0];
                        let a2 = &atoms[best_pair.1];
                        actions.push(ScriptViewerAction {
                            kind: "measure_distance".to_string(),
                            target: Some(format!(
                                "{}:{} — {}:{}",
                                a1.residue_key(),
                                a1.atom_name,
                                a2.residue_key(),
                                a2.atom_name
                            )),
                            value: Some(format!("{dist:.3}")),
                            residue_keys: vec![a1.residue_key(), a2.residue_key()],
                            atom_serials: vec![a1.serial, a2.serial],
                            numbers: vec![dist],
                            note: None,
                        });
                        Ok((
                            format!(
                                "Min distance {}:{} — {}:{} = {dist:.2} Å.",
                                a1.residue_key(),
                                a1.atom_name,
                                a2.residue_key(),
                                a2.atom_name
                            ),
                            Some(2),
                            Some(2),
                        ))
                    }
                } else {
                    Err("syntax: distance <selA>, <selB>".to_string())
                }
            }
            "box" => {
                let toks: Vec<&str> = rest.split_whitespace().collect();
                match toks.first().map(|s| s.to_ascii_lowercase()).as_deref() {
                    Some("auto") => {
                        let pad: f64 = toks.get(1).and_then(|s| s.parse().ok()).unwrap_or(4.0);
                        actions.push(ScriptViewerAction {
                            kind: "box_auto".to_string(),
                            target: None,
                            value: None,
                            residue_keys: Vec::new(),
                            atom_serials: Vec::new(),
                            numbers: vec![pad],
                            note: None,
                        });
                        Ok((format!("Requested Crystal Auto-Box (padding {pad:.1} Å)."), None, None))
                    }
                    Some("blind") => {
                        let pad: f64 = toks.get(1).and_then(|s| s.parse().ok()).unwrap_or(4.0);
                        actions.push(ScriptViewerAction {
                            kind: "box_blind".to_string(),
                            target: None,
                            value: None,
                            residue_keys: Vec::new(),
                            atom_serials: Vec::new(),
                            numbers: vec![pad],
                            note: None,
                        });
                        Ok((format!("Requested Whole-Receptor Blind Box (padding {pad:.1} Å)."), None, None))
                    }
                    Some("set") if toks.len() >= 7 => {
                        let nums: Result<Vec<f64>, _> =
                            toks[1..7].iter().map(|s| s.parse::<f64>()).collect();
                        match nums {
                            Ok(v) if v.iter().all(|x| x.is_finite()) && v[3] > 0.0 && v[4] > 0.0 && v[5] > 0.0 => {
                                actions.push(ScriptViewerAction {
                                    kind: "box_set".to_string(),
                                    target: None,
                                    value: None,
                                    residue_keys: Vec::new(),
                                    atom_serials: Vec::new(),
                                    numbers: v.clone(),
                                    note: None,
                                });
                                Ok((
                                    format!(
                                        "Set GridBox center ({:.2}, {:.2}, {:.2}) size ({:.1}×{:.1}×{:.1}) Å.",
                                        v[0], v[1], v[2], v[3], v[4], v[5]
                                    ),
                                    None,
                                    None,
                                ))
                            }
                            _ => Err("syntax: box set <cx> <cy> <cz> <sx> <sy> <sz> (positive sizes)".to_string()),
                        }
                    }
                    _ => Err("syntax: box auto [pad] | box blind [pad] | box set <cx> <cy> <cz> <sx> <sy> <sz>".to_string()),
                }
            }
            "preset" => {
                if rest.is_empty() {
                    Err("syntax: preset <preset_id> (e.g. sci-publication, sci-clean-pocket)".to_string())
                } else {
                    actions.push(ScriptViewerAction {
                        kind: "preset".to_string(),
                        target: None,
                        value: Some(rest.to_string()),
                        residue_keys: Vec::new(),
                        atom_serials: Vec::new(),
                        numbers: Vec::new(),
                        note: None,
                    });
                    Ok((format!("Applied preset '{rest}'."), None, None))
                }
            }
            "tab" => {
                let t = rest.to_ascii_lowercase();
                if matches!(t.as_str(), "docking" | "analyze" | "studio" | "md" | "affinity") {
                    actions.push(ScriptViewerAction {
                        kind: "tab".to_string(),
                        target: None,
                        value: Some(t.clone()),
                        residue_keys: Vec::new(),
                        atom_serials: Vec::new(),
                        numbers: Vec::new(),
                        note: None,
                    });
                    Ok((format!("Switched to tab '{t}'."), None, None))
                } else {
                    Err("syntax: tab <docking|analyze|studio|md|affinity>".to_string())
                }
            }
            "triage" => {
                let mut sp = rest.splitn(3, char::is_whitespace);
                let lig_id = sp.next().unwrap_or("").trim();
                let status = sp.next().unwrap_or("").trim().to_ascii_lowercase();
                let note_txt = sp.next().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
                if lig_id.is_empty()
                    || !matches!(status.as_str(), "keep" | "review" | "reject" | "unreviewed")
                {
                    Err("syntax: triage <ligand_id> <keep|review|reject|unreviewed> [note]".to_string())
                } else {
                    actions.push(ScriptViewerAction {
                        kind: "triage".to_string(),
                        target: Some(lig_id.to_string()),
                        value: Some(status.clone()),
                        residue_keys: Vec::new(),
                        atom_serials: Vec::new(),
                        numbers: Vec::new(),
                        note: note_txt,
                    });
                    Ok((format!("Marked hit '{lig_id}' as {status}."), None, None))
                }
            }
            "smiles" => {
                let mut sp = rest.splitn(2, char::is_whitespace);
                let smi = sp.next().unwrap_or("").trim();
                let label = sp.next().map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);
                if smi.is_empty() {
                    Err("syntax: smiles <SMILES> [name]".to_string())
                } else {
                    let conf_req = GenerateConformerRequest {
                        smiles: smi.to_string(),
                        name: label,
                        seed: 42,
                        num_conformers: 5,
                        add_explicit_hydrogens: true,
                        add_to_library: true,
                    };
                    match core.generate_3d_conformer(&conf_req) {
                        Ok(res) => {
                            let lid = res.added_ligand_id.clone().unwrap_or_else(|| res.name.clone());
                            actions.push(ScriptViewerAction {
                                kind: "add_conformer".to_string(),
                                target: Some(lid.clone()),
                                value: Some(res.name.clone()),
                                residue_keys: Vec::new(),
                                atom_serials: Vec::new(),
                                numbers: vec![res.best_energy, res.heavy_atom_count as f64],
                                note: Some(res.smiles.clone()),
                            });
                            Ok((
                                format!(
                                    "Generated 3D conformer '{}' ({} heavy / {} total atoms, E={:.2}, Pose Trust {}/{} {}) and added as '{}'.",
                                    res.name,
                                    res.heavy_atom_count,
                                    res.total_atom_count,
                                    res.best_energy,
                                    res.pose_trust.passed_checks,
                                    res.pose_trust.total_checks,
                                    res.pose_trust.status,
                                    lid
                                ),
                                Some(res.total_atom_count),
                                None,
                            ))
                        }
                        Err(err) => Err(format!("SMILES 3D generation failed: {err}")),
                    }
                }
            }
            "export" => {
                let kind = rest.to_ascii_lowercase();
                if matches!(kind.as_str(), "png" | "pdb" | "sdf" | "bib" | "booktabs" | "triage") {
                    actions.push(ScriptViewerAction {
                        kind: "export".to_string(),
                        target: None,
                        value: Some(kind.clone()),
                        residue_keys: Vec::new(),
                        atom_serials: Vec::new(),
                        numbers: Vec::new(),
                        note: None,
                    });
                    Ok((format!("Triggered export '{kind}'."), None, None))
                } else {
                    Err("syntax: export <png|pdb|sdf|bib|booktabs|triage>".to_string())
                }
            }
            "clear" => {
                current_mask = vec![false; atoms.len()];
                named.remove("sele");
                actions.push(ScriptViewerAction {
                    kind: "clear".to_string(),
                    target: if rest.is_empty() {
                        Some("selection".to_string())
                    } else {
                        Some(rest.to_ascii_lowercase())
                    },
                    value: None,
                    residue_keys: Vec::new(),
                    atom_serials: Vec::new(),
                    numbers: Vec::new(),
                    note: None,
                });
                Ok(("Cleared active selection.".to_string(), Some(0), Some(0)))
            }
            _ => Err(format!(
                "unknown KITE Script command '{cmd_raw}'. Type 'help' for supported commands."
            )),
                }
            })();

        match result {
            Ok((message, matched_atoms, matched_residues)) => {
                lines_out.push(ScriptLineResult {
                    line_number,
                    command: stmt,
                    ok: true,
                    message,
                    matched_atoms,
                    matched_residues,
                });
            }
            Err(err_msg) => {
                all_ok = false;
                lines_out.push(ScriptLineResult {
                    line_number,
                    command: stmt,
                    ok: false,
                    message: err_msg,
                    matched_atoms: None,
                    matched_residues: None,
                });
            }
        }
    }

    let (selected_residue_keys, selected_atom_serials, selected_atom_count) =
        collect_mask_summary(&atoms, &current_mask);

    KiteScriptReport {
        protocol_version: KITE_SCRIPT_PROTOCOL_VERSION.to_string(),
        complex_id: resolved_cid,
        ok: all_ok,
        statements_executed: lines_out.len(),
        lines: lines_out,
        selected_residue_keys,
        selected_atom_serials,
        selected_atom_count,
        actions,
        elapsed_ms: t0.elapsed().as_millis() as u64,
    }
}

/// Helper used by [`StudioCore::generate_3d_conformer`] to optionally register the generated SDF
/// in the session ligand library.
pub(crate) fn add_generated_conformer_to_library(
    core: &StudioCore,
    name: &str,
    sdf: &str,
) -> Option<String> {
    let filename = format!(
        "{}.sdf",
        name.chars()
            .map(|c| if c.is_ascii_alphanumeric() || c == '_' || c == '-' {
                c
            } else {
                '_'
            })
            .collect::<String>()
    );
    let resp = core
        .register_ligands(UploadLigandsRequest {
            filename,
            content: sdf.to_string(),
            format: Some(LigandFormat::Sdf),
        })
        .ok()?;
    resp.added.first().map(|item| item.ligand_id.clone())
}

// ===========================================================================
// KITE Script v2 Variable Expansion, Bounded Loops & `kite-recipe-v1` Compiler (v0.8.0)
// ===========================================================================

/// Single-pass, incrementally bounded variable expander (`${var}` and `$var`).
/// Checks `max_bytes` BEFORE appending every slice so crafted self-expanding variables cannot
/// trigger an unbounded intermediate allocation before limit enforcement.
fn expand_script_variables_bounded(
    text: &str,
    vars: &BTreeMap<String, String>,
    max_bytes: usize,
) -> Result<String, String> {
    if vars.is_empty() {
        if text.len() > max_bytes {
            return Err(format!(
                "expanded script text exceeds maximum {max_bytes} bytes"
            ));
        }
        return Ok(text.to_string());
    }
    let mut out = String::with_capacity(text.len().min(max_bytes));
    let bytes = text.as_bytes();
    let mut i = 0usize;
    while i < bytes.len() {
        if bytes[i] == b'$' {
            if i + 1 < bytes.len() && bytes[i + 1] == b'{' {
                if let Some(rel_end) = text[i + 2..].find('}') {
                    let key = &text[i + 2..i + 2 + rel_end];
                    if let Some(val) = vars.get(key) {
                        if out.len().saturating_add(val.len()) > max_bytes {
                            return Err(format!(
                                "expanded script text exceeds maximum {max_bytes} bytes"
                            ));
                        }
                        out.push_str(val);
                        i = i + 2 + rel_end + 1;
                        continue;
                    }
                }
            } else {
                // Match longest identifier `[A-Za-z0-9_]+` immediately after `$`
                let mut end = i + 1;
                while end < bytes.len()
                    && (bytes[end].is_ascii_alphanumeric() || bytes[end] == b'_')
                {
                    end += 1;
                }
                if end > i + 1 {
                    let key = &text[i + 1..end];
                    if let Some(val) = vars.get(key) {
                        if out.len().saturating_add(val.len()) > max_bytes {
                            return Err(format!(
                                "expanded script text exceeds maximum {max_bytes} bytes"
                            ));
                        }
                        out.push_str(val);
                        i = end;
                        continue;
                    }
                }
            }
        }
        let ch = text[i..].chars().next().unwrap();
        let ch_len = ch.len_utf8();
        if out.len().saturating_add(ch_len) > max_bytes {
            return Err(format!(
                "expanded script text exceeds maximum {max_bytes} bytes"
            ));
        }
        out.push(ch);
        i += ch_len;
    }
    Ok(out)
}

/// Expands `set <var> = <value>` declarations and bounded `for <var> in <a,b,c> do <stmt>`
/// loops (capped at 100 iterations per loop, 500 cumulative expanded statements, and 64 KiB
/// expanded text) into flat deterministic statements + variable map.
pub fn expand_kite_script_v2(
    script: &str,
) -> Result<(Vec<String>, BTreeMap<String, String>), String> {
    const MAX_EXPANDED_STATEMENTS: usize = 500;
    const MAX_EXPANDED_BYTES: usize = 64 * 1024;
    let mut vars: BTreeMap<String, String> = BTreeMap::new();
    let mut expanded: Vec<String> = Vec::new();
    let mut expanded_bytes: usize = 0;

    let push_stmt = |expanded: &mut Vec<String>,
                     expanded_bytes: &mut usize,
                     stmt: String,
                     line_no: usize|
     -> Result<(), String> {
        if expanded.len() >= MAX_EXPANDED_STATEMENTS {
            return Err(format!(
                "line {line_no}: expanded script exceeds maximum {MAX_EXPANDED_STATEMENTS} statements"
            ));
        }
        *expanded_bytes = expanded_bytes.saturating_add(stmt.len());
        if *expanded_bytes > MAX_EXPANDED_BYTES {
            return Err(format!(
                "line {line_no}: expanded script exceeds maximum {MAX_EXPANDED_BYTES} bytes"
            ));
        }
        expanded.push(stmt);
        Ok(())
    };

    for (line_idx, raw_line) in script.lines().enumerate() {
        let line_no = line_idx + 1;
        let trimmed = raw_line.trim();
        if trimmed.is_empty() || trimmed.starts_with('#') || trimmed.starts_with("//") {
            continue;
        }
        let is_smiles_cmd = trimmed.to_ascii_lowercase().starts_with("smiles ");
        let cleaned = if is_smiles_cmd {
            trimmed
        } else if let Some(ci) = trimmed.find(" //") {
            trimmed[..ci].trim()
        } else if let Some(ci) = trimmed.find(" #") {
            trimmed[..ci].trim()
        } else {
            trimmed
        };

        let parts: Vec<&str> = if is_smiles_cmd {
            vec![cleaned]
        } else {
            cleaned
                .split(';')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .collect()
        };

        for part in parts {
            let lower = part.to_ascii_lowercase();
            if lower.starts_with("set ") {
                let rest = part[4..].trim();
                let (k, v) = rest.split_once('=').ok_or_else(|| {
                    format!("line {line_no}: expected 'set <var> = <value>'")
                })?;
                let key = k.trim().to_string();
                if key.is_empty()
                    || !key
                        .chars()
                        .all(|c| c.is_ascii_alphanumeric() || c == '_')
                {
                    return Err(format!("line {line_no}: invalid variable name '{key}'"));
                }
                let val = expand_script_variables_bounded(v.trim().trim_matches('"'), &vars, 4096)
                    .map_err(|_| {
                        format!("line {line_no}: variable '{key}' value exceeds 4096 bytes")
                    })?;
                vars.insert(key, val);
            } else if lower.starts_with("for ") {
                // Syntax: for <var> in <v1,v2,...> do <body statement>
                let rest = part[4..].trim();
                let (var_part, after_in) = rest.split_once(" in ").ok_or_else(|| {
                    format!("line {line_no}: expected 'for <var> in <a,b,c> do <statement>'")
                })?;
                let var_name = var_part.trim();
                let (list_part, body_part) = after_in.split_once(" do ").ok_or_else(|| {
                    format!("line {line_no}: expected 'do <statement>' in for-loop")
                })?;
                let expanded_list =
                    expand_script_variables_bounded(list_part.trim(), &vars, MAX_EXPANDED_BYTES)
                        .map_err(|e| format!("line {line_no}: {e}"))?;
                let items: Vec<&str> = expanded_list
                    .split(',')
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .collect();
                if items.len() > MAX_SCRIPT_LOOP_ITERATIONS {
                    return Err(format!(
                        "line {line_no}: for-loop exceeds maximum {MAX_SCRIPT_LOOP_ITERATIONS} iterations (got {})",
                        items.len()
                    ));
                }
                for item in items {
                    let mut loop_vars = vars.clone();
                    loop_vars.insert(var_name.to_string(), item.to_string());
                    let remaining_budget = MAX_EXPANDED_BYTES.saturating_sub(expanded_bytes);
                    let stmt = expand_script_variables_bounded(
                        body_part.trim(),
                        &loop_vars,
                        remaining_budget,
                    )
                    .map_err(|e| format!("line {line_no}: {e}"))?;
                    push_stmt(&mut expanded, &mut expanded_bytes, stmt, line_no)?;
                }
            } else {
                let remaining_budget = MAX_EXPANDED_BYTES.saturating_sub(expanded_bytes);
                let stmt = expand_script_variables_bounded(part, &vars, remaining_budget)
                    .map_err(|e| format!("line {line_no}: {e}"))?;
                push_stmt(&mut expanded, &mut expanded_bytes, stmt, line_no)?;
            }
        }
    }

    Ok((expanded, vars))
}

/// Compiles a `KITE Script v2` program (with `set` variables, bounded `for` loops, and workflow
/// verbs `load`, `prep`, `box`, `smiles`, `dock`, `water-test`, `analyze`, `export`, plus raw
/// selection commands) into a canonical, self-contained [`KiteRecipeV1`].
pub fn compile_script_to_recipe(
    script: &str,
    name: &str,
    default_complex_id: Option<&str>,
) -> Result<KiteRecipeV1, String> {
    let (stmts, vars) = expand_kite_script_v2(script)?;
    let mut active_complex = default_complex_id
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("2HYY")
        .to_string();
    let recipe_seed: u64 = vars
        .get("seed")
        .and_then(|s| s.parse().ok())
        .unwrap_or(42);
    let mut steps: Vec<RecipeStep> = Vec::new();
    let mut has_generated_conformer = false;

    for stmt in stmts {
        let mut parts = stmt.splitn(2, char::is_whitespace);
        let cmd = parts.next().unwrap_or("").trim().to_ascii_lowercase();
        let rest = parts.next().unwrap_or("").trim();

        match cmd.as_str() {
            "load" => {
                if rest.is_empty() {
                    return Err("load requires a complex_id (e.g. 'load 2HYY')".to_string());
                }
                active_complex = rest.to_string();
                steps.push(RecipeStep::LoadStructure {
                    complex_id: active_complex.clone(),
                    expected_sha256: None,
                });
            }
            "prep" => {
                let cid = if rest.is_empty() {
                    active_complex.clone()
                } else {
                    rest.split_whitespace().next().unwrap_or(&active_complex).to_string()
                };
                steps.push(RecipeStep::PrepReceptor {
                    complex_id: cid,
                    prep: None,
                });
            }
            "box" => {
                let mode = if rest.to_ascii_lowercase().contains("blind") {
                    "blind".to_string()
                } else {
                    "auto".to_string()
                };
                let pad: f64 = rest
                    .split_whitespace()
                    .find_map(|tok| tok.parse::<f64>().ok())
                    .unwrap_or(4.0);
                steps.push(RecipeStep::SetBox {
                    complex_id: active_complex.clone(),
                    mode,
                    padding_angstrom: pad,
                    grid_box: None,
                });
            }
            "smiles" => {
                let tokens: Vec<&str> = rest.split_whitespace().collect();
                if tokens.is_empty() {
                    return Err("smiles requires a SMILES string".to_string());
                }
                let smi = tokens[0].to_string();
                let label = tokens.get(1).map(|s| (*s).to_string());
                has_generated_conformer = true;
                steps.push(RecipeStep::GenerateConformer {
                    smiles: smi,
                    name: label,
                    conformers: 3,
                    seed: recipe_seed,
                });
            }
            "dock" => {
                let exh: u32 = rest
                    .split_whitespace()
                    .find_map(|t| t.strip_prefix("exh=").and_then(|n| n.parse().ok()))
                    .unwrap_or(4);
                let seed: u64 = rest
                    .split_whitespace()
                    .find_map(|t| t.strip_prefix("seed=").and_then(|n| n.parse().ok()))
                    .unwrap_or(recipe_seed);
                let explicit_lig = rest
                    .split_whitespace()
                    .find_map(|t| t.strip_prefix("ligand="))
                    .map(str::trim);
                let ligand_id = match explicit_lig {
                    Some("crystal") => None,
                    Some(other) if !other.is_empty() => Some(other.to_string()),
                    _ if has_generated_conformer => Some("$last_conformer".to_string()),
                    _ => None,
                };
                steps.push(RecipeStep::Dock {
                    complex_id: active_complex.clone(),
                    ligand_id,
                    pipeline: ApexPipeline::AutoDockVina,
                    exhaustiveness: exh,
                    num_modes: 5,
                    seed,
                });
            }
            "water-test" => {
                let ids: Vec<String> = rest
                    .split_whitespace()
                    .map(|s| s.to_string())
                    .collect();
                steps.push(RecipeStep::WaterSensitivity {
                    complex_id: active_complex.clone(),
                    ligand_id: has_generated_conformer.then(|| "$last_conformer".to_string()),
                    water_ids: ids,
                    seed: recipe_seed,
                });
            }
            "analyze" | "interactions" => {
                let cid = if rest.is_empty() {
                    active_complex.clone()
                } else {
                    rest.to_string()
                };
                steps.push(RecipeStep::AnalyzeInteractions {
                    complex_id: cid,
                    pose_index: None,
                });
            }
            "export" => {
                steps.push(RecipeStep::Export {
                    kind: if rest.is_empty() {
                        "json".to_string()
                    } else {
                        rest.to_string()
                    },
                    output_name: None,
                });
            }
            _ => {
                steps.push(RecipeStep::RunScript {
                    complex_id: Some(active_complex.clone()),
                    script: stmt,
                });
            }
        }
    }

    Ok(KiteRecipeV1 {
        schema_version: KITE_RECIPE_SCHEMA_VERSION.to_string(),
        name: name.to_string(),
        description: Some("Compiled from KITE Script v2".to_string()),
        seed: recipe_seed,
        input_digests: BTreeMap::new(),
        variables: vars,
        steps,
    })
}
