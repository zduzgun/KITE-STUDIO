// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust in-silico point mutation, Dunbrack/Lovell rotamer packing, steric clash detection,
//! AutoDock Vina empirical ΔΔG resistance scoring, and full binding-pocket Alanine scanning.

use std::collections::{BTreeMap, BTreeSet};
use kite_proto::SafeInstant as Instant;

use kite_proto::{
    AlanineScanReport, AlanineScanRequest, AlanineScanResidueRow, InteractionRow,
    MutatedSidechainAtom, MutationEnergyDecomposition, PointMutationReport, PointMutationRequest,
    PointMutationSpec, ReceptorFormat, StericClashContact, UploadReceptorRequest,
};

use crate::analysis::{res3_to_code1, resolve_active_ligand_with_mode_and_aux};
use crate::surface::vdw_radius;
use crate::{
    analyze_interactions_on_parsed, formats, CanonicalAtomId, CoreError, ParsedAtom, ParsedComplex,
    StudioCore,
};

// AutoDock Vina 1.1/1.2 empirical weights (Trott & Olson, J. Comput. Chem. 2010, 31, 455-461)
const W_GAUSS1: f64 = -0.035_579;
const W_GAUSS2: f64 = -0.005_156;
const W_REPULSION: f64 = 0.840_245;
const W_HYDROPHOBIC: f64 = -0.035_069;
const W_HBOND: f64 = -0.587_439;
const W_METAL: f64 = -0.85;
const W_ROT: f64 = 0.058_46;
const SCORE_CUTOFF: f64 = 8.0;
const SCORE_CUTOFF_SQ: f64 = SCORE_CUTOFF * SCORE_CUTOFF;
const MAX_PAIR_REPULSION: f64 = 9.0; // soft-core cap per overlapping pair (~7.5 kcal/mol max per atom pair)
const CLASH_VDW_SCALE: f64 = 0.78;
const DEG: f64 = std::f64::consts::PI / 180.0;

const BACKBONE_NAMES: &[&str] = &["N", "CA", "C", "O", "OXT"];

/// Normalizes a 1-letter or 3-letter amino acid code into canonical `(RES3, CODE1)`.
pub fn normalize_standard_aa(input: &str) -> Result<(&'static str, &'static str), CoreError> {
    match input.trim().to_ascii_uppercase().as_str() {
        "A" | "ALA" => Ok(("ALA", "A")),
        "R" | "ARG" => Ok(("ARG", "R")),
        "N" | "ASN" => Ok(("ASN", "N")),
        "D" | "ASP" | "ASH" => Ok(("ASP", "D")),
        "C" | "CYS" | "CYX" | "CYM" => Ok(("CYS", "C")),
        "Q" | "GLN" => Ok(("GLN", "Q")),
        "E" | "GLU" | "GLH" => Ok(("GLU", "E")),
        "G" | "GLY" => Ok(("GLY", "G")),
        "H" | "HIS" | "HID" | "HIE" | "HIP" | "HSD" | "HSE" | "HSP" => Ok(("HIS", "H")),
        "I" | "ILE" => Ok(("ILE", "I")),
        "L" | "LEU" => Ok(("LEU", "L")),
        "K" | "LYS" | "LYN" => Ok(("LYS", "K")),
        "M" | "MET" | "MSE" => Ok(("MET", "M")),
        "F" | "PHE" => Ok(("PHE", "F")),
        "P" | "PRO" => Ok(("PRO", "P")),
        "S" | "SER" => Ok(("SER", "S")),
        "T" | "THR" => Ok(("THR", "T")),
        "W" | "TRP" => Ok(("TRP", "W")),
        "Y" | "TYR" => Ok(("TYR", "Y")),
        "V" | "VAL" => Ok(("VAL", "V")),
        other => Err(CoreError::InvalidMeasurement(format!(
            "unsupported amino acid target {other:?}; expected one of the 20 standard amino acids"
        ))),
    }
}

#[inline]
fn add3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] + b[0], a[1] + b[1], a[2] + b[2]]
}

#[inline]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

#[inline]
fn scale3(a: [f64; 3], s: f64) -> [f64; 3] {
    [a[0] * s, a[1] * s, a[2] * s]
}

#[inline]
fn dot3(a: [f64; 3], b: [f64; 3]) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

#[inline]
fn cross3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

#[inline]
fn norm3(a: [f64; 3]) -> f64 {
    dot3(a, a).sqrt()
}

#[inline]
fn normalize3(a: [f64; 3]) -> Option<[f64; 3]> {
    let n = norm3(a);
    if n <= 1e-9 {
        None
    } else {
        Some([a[0] / n, a[1] / n, a[2] / n])
    }
}

/// Natural Extension Reference Frame (NeRF; Parsons et al. 2005) atom placement:
/// places atom `D` at bond length `r` from `C`, bond angle `angle_deg` (`B-C-D`),
/// and exact IUPAC right-handed dihedral `chi_deg` (`A-B-C-D`).
pub(crate) fn nerf_place(
    a: [f64; 3],
    b: [f64; 3],
    c: [f64; 3],
    r: f64,
    angle_deg: f64,
    chi_deg: f64,
) -> [f64; 3] {
    let bc = normalize3(sub3(c, b)).unwrap_or([1.0, 0.0, 0.0]);
    let ab = sub3(b, a);
    let n = normalize3(cross3(ab, bc)).unwrap_or_else(|| {
        let fallback = if bc[0].abs() < 0.9 {
            [1.0, 0.0, 0.0]
        } else {
            [0.0, 1.0, 0.0]
        };
        normalize3(cross3(fallback, bc)).unwrap_or([0.0, 0.0, 1.0])
    });
    let m = cross3(n, bc);
    let th = angle_deg * DEG;
    let ch = chi_deg * DEG;
    let dx = -r * th.cos();
    let dy = r * th.sin() * ch.cos();
    let dz = -r * th.sin() * ch.sin();
    add3(
        c,
        add3(add3(scale3(bc, dx), scale3(m, dy)), scale3(n, dz)),
    )
}

/// Computes exact L-amino acid Cβ coordinates from backbone `(N, CA, C)` using tetrahedral CORN chirality.
pub(crate) fn place_l_cb(n_xyz: [f64; 3], ca_xyz: [f64; 3], c_xyz: [f64; 3]) -> [f64; 3] {
    let u_n = normalize3(sub3(n_xyz, ca_xyz)).unwrap_or([-0.82, 0.57, 0.0]);
    let u_c = normalize3(sub3(c_xyz, ca_xyz)).unwrap_or([0.82, 0.57, 0.0]);
    let b_hat = normalize3(add3(u_n, u_c)).unwrap_or([0.0, 1.0, 0.0]);
    let n_hat = normalize3(cross3(u_n, u_c)).unwrap_or([0.0, 0.0, -1.0]);
    let cos_half = dot3(b_hat, u_n).clamp(0.25, 0.95);
    let target_cos = (110.4 * DEG).cos(); // ~ -0.34857
    let c1 = (-target_cos / cos_half).clamp(0.35, 0.88);
    let c2 = (1.0 - c1 * c1).max(0.0).sqrt();
    let dir = add3(scale3(b_hat, -c1), scale3(n_hat, c2));
    add3(ca_xyz, scale3(dir, 1.530))
}

#[derive(Debug, Clone)]
struct SidechainAtomDef {
    name: &'static str,
    elem: &'static str,
    xyz: [f64; 3],
}

/// Canonical Dunbrack/Lovell rotamer library `(rotamer_strain_kcal, [χ1, χ2, χ3, χ4])`.
/// `rotamer_strain_kcal = -RT ln(p / p_max)` captures intrinsic backbone-averaged rotamer preference
/// (identical in spirit to Rosetta `fa_dun` / FoldX rotamer penalties).
fn canonical_rotamers(res3: &str) -> Vec<(f64, Vec<f64>)> {
    match res3 {
        "GLY" | "ALA" => vec![(0.0, vec![])],
        "SER" => vec![(0.0, vec![62.0]), (0.25, vec![-65.0]), (0.45, vec![180.0])],
        "CYS" => vec![(0.0, vec![-65.0]), (0.45, vec![180.0]), (0.75, vec![62.0])],
        "THR" => vec![(0.0, vec![60.0]), (0.15, vec![-60.0]), (1.10, vec![-175.0])],
        "VAL" => vec![(0.0, vec![175.0]), (0.65, vec![-60.0]), (1.35, vec![63.0])],
        "PRO" => vec![(0.0, vec![30.0]), (0.15, vec![-30.0])],
        "ILE" => vec![
            (0.0, vec![-62.0, 170.0]),   // mt (dominant ~60%)
            (0.85, vec![-60.0, -60.0]),  // mm (~15%)
            (1.05, vec![-170.0, 170.0]), // tt (~10%)
            (1.30, vec![-170.0, 66.0]),  // tp (~6%)
            (1.55, vec![-65.0, 65.0]),   // mp (~4%)
            (1.85, vec![62.0, 170.0]),   // pt (rare ~3%, strained on beta-strands)
            (2.20, vec![62.0, 68.0]),    // pp (<1%)
        ],
        "LEU" => vec![
            (0.0, vec![-65.0, 175.0]),
            (0.35, vec![-177.0, 65.0]),
            (1.25, vec![-80.0, 65.0]),
            (1.45, vec![-175.0, 175.0]),
            (1.65, vec![-65.0, -65.0]),
            (1.90, vec![62.0, 80.0]),
        ],
        "ASP" => vec![
            (0.0, vec![-70.0, -15.0]),
            (0.25, vec![-70.0, 35.0]),
            (0.45, vec![-170.0, 0.0]),
            (0.65, vec![-170.0, 65.0]),
            (0.95, vec![62.0, 0.0]),
            (1.15, vec![62.0, 75.0]),
        ],
        "ASN" => vec![
            (0.0, vec![-68.0, -25.0]),
            (0.25, vec![-68.0, 40.0]),
            (0.50, vec![-68.0, 140.0]),
            (0.40, vec![-172.0, -15.0]),
            (0.65, vec![-172.0, 50.0]),
            (0.85, vec![-172.0, -140.0]),
            (0.95, vec![62.0, 10.0]),
            (1.10, vec![62.0, -60.0]),
        ],
        "HIS" => vec![
            (0.0, vec![-65.0, -75.0]),
            (0.25, vec![-65.0, 80.0]),
            (0.55, vec![-65.0, 165.0]),
            (0.40, vec![-175.0, 75.0]),
            (0.55, vec![-175.0, -80.0]),
            (0.95, vec![62.0, -75.0]),
            (1.05, vec![62.0, 80.0]),
        ],
        "PHE" | "TYR" => vec![
            (0.0, vec![-65.0, 85.0]),
            (0.35, vec![-177.0, 80.0]),
            (0.65, vec![-65.0, -35.0]),
            (0.95, vec![-177.0, 20.0]),
            (1.05, vec![62.0, 90.0]),
            (1.45, vec![62.0, 30.0]),
        ],
        "TRP" => vec![
            (0.0, vec![-65.0, 95.0]),
            (0.25, vec![-65.0, -90.0]),
            (0.45, vec![-177.0, 90.0]),
            (0.65, vec![-177.0, -100.0]),
            (0.85, vec![-65.0, -10.0]),
            (0.95, vec![62.0, -90.0]),
            (1.25, vec![62.0, 90.0]),
        ],
        "GLU" => vec![
            (0.0, vec![-67.0, 180.0, -10.0]),
            (0.35, vec![-67.0, -67.0, -25.0]),
            (0.55, vec![-67.0, 67.0, 20.0]),
            (0.30, vec![-177.0, 180.0, 0.0]),
            (0.55, vec![-177.0, 65.0, -20.0]),
            (0.70, vec![-177.0, -65.0, 20.0]),
            (0.95, vec![62.0, 180.0, 0.0]),
            (1.15, vec![62.0, -75.0, 25.0]),
            (1.25, vec![62.0, 75.0, -25.0]),
        ],
        "GLN" => vec![
            (0.0, vec![-67.0, 180.0, -25.0]),
            (0.35, vec![-67.0, 180.0, 155.0]),
            (0.45, vec![-67.0, -65.0, -40.0]),
            (0.65, vec![-67.0, 65.0, 40.0]),
            (0.30, vec![-177.0, 180.0, 0.0]),
            (0.55, vec![-177.0, 65.0, -35.0]),
            (0.75, vec![-177.0, -65.0, 35.0]),
            (0.95, vec![62.0, 180.0, 0.0]),
            (1.15, vec![62.0, -75.0, 35.0]),
        ],
        "MET" => vec![
            (0.0, vec![-67.0, 180.0, -70.0]),
            (0.20, vec![-67.0, 180.0, 70.0]),
            (0.35, vec![-67.0, -65.0, -70.0]),
            (0.55, vec![-67.0, -65.0, 180.0]),
            (0.35, vec![-177.0, 180.0, 70.0]),
            (0.45, vec![-177.0, 180.0, -70.0]),
            (0.65, vec![-177.0, 65.0, 70.0]),
            (0.75, vec![-177.0, -65.0, -70.0]),
            (1.05, vec![62.0, 180.0, 70.0]),
            (1.15, vec![62.0, 180.0, -70.0]),
        ],
        "LYS" => vec![
            (0.0, vec![-67.0, 180.0, 180.0, 180.0]),
            (0.25, vec![-67.0, 180.0, 180.0, 65.0]),
            (0.25, vec![-67.0, 180.0, 180.0, -65.0]),
            (0.45, vec![-67.0, 180.0, 68.0, 180.0]),
            (0.45, vec![-67.0, 180.0, -68.0, 180.0]),
            (0.55, vec![-67.0, -68.0, 180.0, 180.0]),
            (0.30, vec![-177.0, 180.0, 180.0, 180.0]),
            (0.55, vec![-177.0, 180.0, 68.0, 180.0]),
            (0.65, vec![-177.0, 68.0, 180.0, 180.0]),
            (0.70, vec![-177.0, -68.0, 180.0, 180.0]),
            (1.05, vec![62.0, 180.0, 180.0, 180.0]),
            (1.25, vec![62.0, -75.0, 180.0, 180.0]),
        ],
        "ARG" => vec![
            (0.0, vec![-67.0, 180.0, 180.0, 180.0]),
            (0.25, vec![-67.0, 180.0, 180.0, 85.0]),
            (0.25, vec![-67.0, 180.0, 180.0, -85.0]),
            (0.40, vec![-67.0, 180.0, 65.0, 180.0]),
            (0.40, vec![-67.0, 180.0, -65.0, 180.0]),
            (0.55, vec![-67.0, -68.0, 180.0, 180.0]),
            (0.75, vec![-67.0, -68.0, -65.0, -85.0]),
            (0.30, vec![-177.0, 180.0, 180.0, 180.0]),
            (0.55, vec![-177.0, 180.0, 65.0, 180.0]),
            (0.55, vec![-177.0, 180.0, -65.0, 180.0]),
            (0.65, vec![-177.0, 68.0, 180.0, 180.0]),
            (0.70, vec![-177.0, -68.0, 180.0, 180.0]),
            (1.05, vec![62.0, 180.0, 180.0, 180.0]),
            (1.25, vec![62.0, 180.0, 65.0, 85.0]),
            (1.35, vec![62.0, -75.0, 180.0, -85.0]),
        ],
        _ => vec![(0.0, vec![])],
    }
}

/// Builds heavy side-chain atoms (from `CB` onwards) for any standard amino acid at exact Engh–Huber geometry.
fn build_sidechain_atoms(
    res3: &str,
    n: [f64; 3],
    ca: [f64; 3],
    cb: [f64; 3],
    chis: &[f64],
) -> Vec<SidechainAtomDef> {
    if res3 == "GLY" {
        return Vec::new();
    }
    let mut out = vec![SidechainAtomDef {
        name: "CB",
        elem: "C",
        xyz: cb,
    }];
    let c1 = chis.first().copied().unwrap_or(-65.0);
    let c2 = chis.get(1).copied().unwrap_or(180.0);
    let c3 = chis.get(2).copied().unwrap_or(180.0);
    let c4 = chis.get(3).copied().unwrap_or(180.0);

    match res3 {
        "ALA" => {}
        "SER" => {
            let og = nerf_place(n, ca, cb, 1.417, 110.8, c1);
            out.push(SidechainAtomDef { name: "OG", elem: "O", xyz: og });
        }
        "CYS" => {
            let sg = nerf_place(n, ca, cb, 1.808, 114.4, c1);
            out.push(SidechainAtomDef { name: "SG", elem: "S", xyz: sg });
        }
        "THR" => {
            // L-Threonine (2S, 3R): OG1 at chi1, CG2 at chi1 + 121 deg (verified vs crystal PDB)
            let og1 = nerf_place(n, ca, cb, 1.433, 109.6, c1);
            let cg2 = nerf_place(n, ca, cb, 1.521, 110.5, c1 + 121.0);
            out.push(SidechainAtomDef { name: "OG1", elem: "O", xyz: og1 });
            out.push(SidechainAtomDef { name: "CG2", elem: "C", xyz: cg2 });
        }
        "VAL" => {
            // L-Valine: CG1 at chi1, CG2 at chi1 - 124 deg (verified vs crystal PDB)
            let cg1 = nerf_place(n, ca, cb, 1.521, 110.5, c1);
            let cg2 = nerf_place(n, ca, cb, 1.521, 110.5, c1 - 124.0);
            out.push(SidechainAtomDef { name: "CG1", elem: "C", xyz: cg1 });
            out.push(SidechainAtomDef { name: "CG2", elem: "C", xyz: cg2 });
        }
        "PRO" => {
            let cg = nerf_place(n, ca, cb, 1.492, 104.5, c1);
            let cd = nerf_place(ca, cb, cg, 1.503, 104.2, if c1 >= 0.0 { -34.0 } else { 34.0 });
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "CD", elem: "C", xyz: cd });
        }
        "ILE" => {
            // L-Isoleucine (2S, 3S): CG1 at chi1, CG2 at chi1 + 122 deg (verified vs crystal PDB), CD1 off CG1 at chi2
            let cg1 = nerf_place(n, ca, cb, 1.530, 110.4, c1);
            let cg2 = nerf_place(n, ca, cb, 1.521, 110.5, c1 + 122.0);
            let cd1 = nerf_place(ca, cb, cg1, 1.513, 113.8, c2);
            out.push(SidechainAtomDef { name: "CG1", elem: "C", xyz: cg1 });
            out.push(SidechainAtomDef { name: "CG2", elem: "C", xyz: cg2 });
            out.push(SidechainAtomDef { name: "CD1", elem: "C", xyz: cd1 });
        }
        "LEU" => {
            let cg = nerf_place(n, ca, cb, 1.530, 116.3, c1);
            let cd1 = nerf_place(ca, cb, cg, 1.521, 110.7, c2);
            let cd2 = nerf_place(ca, cb, cg, 1.521, 110.7, c2 + 122.0);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "CD1", elem: "C", xyz: cd1 });
            out.push(SidechainAtomDef { name: "CD2", elem: "C", xyz: cd2 });
        }
        "ASP" => {
            let cg = nerf_place(n, ca, cb, 1.516, 112.6, c1);
            let od1 = nerf_place(ca, cb, cg, 1.249, 118.4, c2);
            let od2 = nerf_place(ca, cb, cg, 1.249, 118.4, c2 + 180.0);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "OD1", elem: "O", xyz: od1 });
            out.push(SidechainAtomDef { name: "OD2", elem: "O", xyz: od2 });
        }
        "ASN" => {
            let cg = nerf_place(n, ca, cb, 1.516, 112.6, c1);
            let od1 = nerf_place(ca, cb, cg, 1.231, 120.8, c2);
            let nd2 = nerf_place(ca, cb, cg, 1.328, 116.4, c2 + 180.0);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "OD1", elem: "O", xyz: od1 });
            out.push(SidechainAtomDef { name: "ND2", elem: "N", xyz: nd2 });
        }
        "GLU" => {
            let cg = nerf_place(n, ca, cb, 1.520, 114.1, c1);
            let cd = nerf_place(ca, cb, cg, 1.516, 112.6, c2);
            let oe1 = nerf_place(cb, cg, cd, 1.249, 118.4, c3);
            let oe2 = nerf_place(cb, cg, cd, 1.249, 118.4, c3 + 180.0);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "CD", elem: "C", xyz: cd });
            out.push(SidechainAtomDef { name: "OE1", elem: "O", xyz: oe1 });
            out.push(SidechainAtomDef { name: "OE2", elem: "O", xyz: oe2 });
        }
        "GLN" => {
            let cg = nerf_place(n, ca, cb, 1.520, 114.1, c1);
            let cd = nerf_place(ca, cb, cg, 1.516, 112.6, c2);
            let oe1 = nerf_place(cb, cg, cd, 1.231, 120.8, c3);
            let ne2 = nerf_place(cb, cg, cd, 1.328, 116.4, c3 + 180.0);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "CD", elem: "C", xyz: cd });
            out.push(SidechainAtomDef { name: "OE1", elem: "O", xyz: oe1 });
            out.push(SidechainAtomDef { name: "NE2", elem: "N", xyz: ne2 });
        }
        "MET" => {
            let cg = nerf_place(n, ca, cb, 1.520, 113.7, c1);
            let sd = nerf_place(ca, cb, cg, 1.803, 112.7, c2);
            let ce = nerf_place(cb, cg, sd, 1.791, 100.9, c3);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "SD", elem: "S", xyz: sd });
            out.push(SidechainAtomDef { name: "CE", elem: "C", xyz: ce });
        }
        "HIS" => {
            let cg = nerf_place(n, ca, cb, 1.497, 113.8, c1);
            let nd1 = nerf_place(ca, cb, cg, 1.378, 122.7, c2);
            let cd2 = nerf_place(ca, cb, cg, 1.354, 131.2, c2 + 180.0);
            let ce1 = nerf_place(cb, cg, nd1, 1.320, 109.3, 180.0);
            let ne2 = nerf_place(cb, cg, cd2, 1.374, 107.2, 180.0);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "ND1", elem: "N", xyz: nd1 });
            out.push(SidechainAtomDef { name: "CD2", elem: "C", xyz: cd2 });
            out.push(SidechainAtomDef { name: "CE1", elem: "C", xyz: ce1 });
            out.push(SidechainAtomDef { name: "NE2", elem: "N", xyz: ne2 });
        }
        "PHE" | "TYR" => {
            let cg = nerf_place(n, ca, cb, 1.502, 113.8, c1);
            let cd1 = nerf_place(ca, cb, cg, 1.384, 120.7, c2);
            let cd2 = nerf_place(ca, cb, cg, 1.384, 120.7, c2 + 180.0);
            let ce1 = nerf_place(cb, cg, cd1, 1.382, 120.7, 180.0);
            let ce2 = nerf_place(cb, cg, cd2, 1.382, 120.7, 180.0);
            let cz = nerf_place(cg, cd1, ce1, 1.382, 120.0, 0.0);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "CD1", elem: "C", xyz: cd1 });
            out.push(SidechainAtomDef { name: "CD2", elem: "C", xyz: cd2 });
            out.push(SidechainAtomDef { name: "CE1", elem: "C", xyz: ce1 });
            out.push(SidechainAtomDef { name: "CE2", elem: "C", xyz: ce2 });
            out.push(SidechainAtomDef { name: "CZ", elem: "C", xyz: cz });
            if res3 == "TYR" {
                let oh = nerf_place(cd1, ce1, cz, 1.376, 119.8, 180.0);
                out.push(SidechainAtomDef { name: "OH", elem: "O", xyz: oh });
            }
        }
        "TRP" => {
            let cg = nerf_place(n, ca, cb, 1.498, 114.1, c1);
            let cd1 = nerf_place(ca, cb, cg, 1.365, 126.9, c2);
            let cd2 = nerf_place(ca, cb, cg, 1.433, 126.8, c2 + 180.0);
            let ne1 = nerf_place(cb, cg, cd1, 1.374, 110.2, 180.0);
            let ce2 = nerf_place(cb, cg, cd2, 1.409, 107.1, 180.0);
            let ce3 = nerf_place(cb, cg, cd2, 1.398, 133.9, 0.0);
            let cz2 = nerf_place(cg, cd2, ce2, 1.394, 122.4, 180.0);
            let cz3 = nerf_place(cg, cd2, ce3, 1.382, 118.8, 180.0);
            let ch2 = nerf_place(cd2, ce2, cz2, 1.368, 117.5, 0.0);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "CD1", elem: "C", xyz: cd1 });
            out.push(SidechainAtomDef { name: "CD2", elem: "C", xyz: cd2 });
            out.push(SidechainAtomDef { name: "NE1", elem: "N", xyz: ne1 });
            out.push(SidechainAtomDef { name: "CE2", elem: "C", xyz: ce2 });
            out.push(SidechainAtomDef { name: "CE3", elem: "C", xyz: ce3 });
            out.push(SidechainAtomDef { name: "CZ2", elem: "C", xyz: cz2 });
            out.push(SidechainAtomDef { name: "CZ3", elem: "C", xyz: cz3 });
            out.push(SidechainAtomDef { name: "CH2", elem: "C", xyz: ch2 });
        }
        "LYS" => {
            let cg = nerf_place(n, ca, cb, 1.520, 114.1, c1);
            let cd = nerf_place(ca, cb, cg, 1.520, 111.3, c2);
            let ce = nerf_place(cb, cg, cd, 1.520, 111.3, c3);
            let nz = nerf_place(cg, cd, ce, 1.489, 111.9, c4);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "CD", elem: "C", xyz: cd });
            out.push(SidechainAtomDef { name: "CE", elem: "C", xyz: ce });
            out.push(SidechainAtomDef { name: "NZ", elem: "N", xyz: nz });
        }
        "ARG" => {
            let cg = nerf_place(n, ca, cb, 1.520, 114.1, c1);
            let cd = nerf_place(ca, cb, cg, 1.520, 111.3, c2);
            let ne = nerf_place(cb, cg, cd, 1.460, 112.0, c3);
            let cz = nerf_place(cg, cd, ne, 1.329, 124.2, c4);
            let nh1 = nerf_place(cd, ne, cz, 1.326, 120.3, 0.0);
            let nh2 = nerf_place(cd, ne, cz, 1.326, 120.3, 180.0);
            out.push(SidechainAtomDef { name: "CG", elem: "C", xyz: cg });
            out.push(SidechainAtomDef { name: "CD", elem: "C", xyz: cd });
            out.push(SidechainAtomDef { name: "NE", elem: "N", xyz: ne });
            out.push(SidechainAtomDef { name: "CZ", elem: "C", xyz: cz });
            out.push(SidechainAtomDef { name: "NH1", elem: "N", xyz: nh1 });
            out.push(SidechainAtomDef { name: "NH2", elem: "N", xyz: nh2 });
        }
        _ => {}
    }
    out
}

#[inline]
fn linear_ramp(d: f64, lo: f64, hi: f64) -> f64 {
    if d <= lo {
        1.0
    } else if d >= hi {
        0.0
    } else {
        (hi - d) / (hi - lo)
    }
}

#[derive(Debug, Clone, Copy)]
struct VinaAtom {
    xyz: [f64; 3],
    vdw: f64,
    is_hydrophobic: bool,
    is_polar: bool,
    is_metal: bool,
}

/// Exact AutoDock Vina X-Score united-atom van der Waals radii (Å) from Trott & Olson (2010).
/// Crucial: Vina's empirical H-bond (`d ∈ [-0.7, 0.0]`), Hydrophobic (`d ∈ [0.5, 1.5]`), and
/// Repulsion (`d < 0`) ramps are calibrated specifically against these united-atom radii (`C=1.9, N=1.8, O=1.7`).
#[inline]
pub(crate) fn vina_xs_radius(elem: &str, is_metal: bool) -> f64 {
    if is_metal {
        return 1.20;
    }
    match elem.trim().to_ascii_uppercase().as_str() {
        "C" => 1.90,
        "N" => 1.80,
        "O" => 1.70,
        "S" => 2.00,
        "P" => 2.10,
        "F" => 1.50,
        "CL" => 1.80,
        "BR" => 2.00,
        "I" => 2.20,
        _ => f64::from(vdw_radius(elem)),
    }
}

fn to_vina_atom(atom: &ParsedAtom, is_metal: bool) -> Option<VinaAtom> {
    let elem = atom.elem.trim().to_ascii_uppercase();
    if elem == "H" || elem == "D" {
        return None;
    }
    let vdw = vina_xs_radius(&elem, is_metal);
    let is_polar = matches!(elem.as_str(), "N" | "O")
        || (elem == "S" && atom.id.atom_name.to_ascii_uppercase().starts_with("SG"));
    let is_hydrophobic = matches!(elem.as_str(), "C" | "S" | "CL" | "BR" | "I") && !is_polar;
    Some(VinaAtom {
        xyz: [f64::from(atom.x), f64::from(atom.y), f64::from(atom.z)],
        vdw,
        is_hydrophobic,
        is_polar,
        is_metal,
    })
}

/// Estimates ligand rotatable bonds from heavy-atom covalent graph (for Vina entropy divisor).
pub(crate) fn estimate_ligand_rotatable_bonds(lig_atoms: &[ParsedAtom]) -> usize {
    let heavy: Vec<&ParsedAtom> = lig_atoms
        .iter()
        .filter(|a| !matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D"))
        .collect();
    let n = heavy.len();
    if n < 4 {
        return 0;
    }
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    for i in 0..n {
        let a = heavy[i];
        for j in (i + 1)..n {
            let b = heavy[j];
            let dx = f64::from(a.x - b.x);
            let dy = f64::from(a.y - b.y);
            let dz = f64::from(a.z - b.z);
            if dx * dx + dy * dy + dz * dz <= 1.92 * 1.92 {
                adj[i].push(j);
                adj[j].push(i);
            }
        }
    }
    let mut rot = 0usize;
    for i in 0..n {
        if adj[i].len() < 2 {
            continue;
        }
        for &j in &adj[i] {
            if j <= i || adj[j].len() < 2 {
                continue;
            }
            let mut visited = vec![false; n];
            let mut q = std::collections::VecDeque::new();
            visited[i] = true;
            q.push_back((i, 0usize));
            let mut in_ring = false;
            while let Some((u, depth)) = q.pop_front() {
                if depth >= 5 {
                    continue;
                }
                for &w in &adj[u] {
                    if (u == i && w == j) || (u == j && w == i) {
                        continue;
                    }
                    if w == j {
                        in_ring = true;
                        break;
                    }
                    if !visited[w] {
                        visited[w] = true;
                        q.push_back((w, depth + 1));
                    }
                }
                if in_ring {
                    break;
                }
            }
            if !in_ring {
                rot += 1;
            }
        }
    }
    rot.min(20)
}

/// Evaluates AutoDock Vina (Trott & Olson 2010) empirical binding energy & 6-term decomposition.
pub(crate) fn score_vina_empirical(
    protein_atoms: &[ParsedAtom],
    metals: &[ParsedAtom],
    ligand_atoms: &[ParsedAtom],
    n_rot: usize,
) -> MutationEnergyDecomposition {
    let lig: Vec<VinaAtom> = ligand_atoms
        .iter()
        .filter_map(|a| to_vina_atom(a, false))
        .collect();
    if lig.is_empty() {
        return MutationEnergyDecomposition::default();
    }

    let mut lmin = [f64::INFINITY; 3];
    let mut lmax = [f64::NEG_INFINITY; 3];
    for l in &lig {
        for ax in 0..3 {
            lmin[ax] = lmin[ax].min(l.xyz[ax]);
            lmax[ax] = lmax[ax].max(l.xyz[ax]);
        }
    }

    let mut rec: Vec<VinaAtom> = Vec::new();
    for a in protein_atoms {
        let Some(va) = to_vina_atom(a, false) else {
            continue;
        };
        if va.xyz[0] < lmin[0] - SCORE_CUTOFF
            || va.xyz[0] > lmax[0] + SCORE_CUTOFF
            || va.xyz[1] < lmin[1] - SCORE_CUTOFF
            || va.xyz[1] > lmax[1] + SCORE_CUTOFF
            || va.xyz[2] < lmin[2] - SCORE_CUTOFF
            || va.xyz[2] > lmax[2] + SCORE_CUTOFF
        {
            continue;
        }
        rec.push(va);
    }
    for m in metals {
        let Some(va) = to_vina_atom(m, true) else {
            continue;
        };
        if va.xyz[0] >= lmin[0] - SCORE_CUTOFF
            && va.xyz[0] <= lmax[0] + SCORE_CUTOFF
            && va.xyz[1] >= lmin[1] - SCORE_CUTOFF
            && va.xyz[1] <= lmax[1] + SCORE_CUTOFF
            && va.xyz[2] >= lmin[2] - SCORE_CUTOFF
            && va.xyz[2] <= lmax[2] + SCORE_CUTOFF
        {
            rec.push(va);
        }
    }

    let mut sum_g1 = 0.0_f64;
    let mut sum_g2 = 0.0_f64;
    let mut sum_rep = 0.0_f64;
    let mut sum_hyd = 0.0_f64;
    let mut sum_hb = 0.0_f64;
    let mut sum_met = 0.0_f64;

    for l in &lig {
        for r in &rec {
            let dx = l.xyz[0] - r.xyz[0];
            let dy = l.xyz[1] - r.xyz[1];
            let dz = l.xyz[2] - r.xyz[2];
            let d2 = dx * dx + dy * dy + dz * dz;
            if d2 >= SCORE_CUTOFF_SQ || d2 <= 1e-10 {
                continue;
            }
            let dist = d2.sqrt();
            let d = dist - (l.vdw + r.vdw);
            sum_g1 += (-(d / 0.5).powi(2)).exp();
            sum_g2 += (-((d - 3.0) / 2.0).powi(2)).exp();
            if d < 0.0 {
                sum_rep += (d * d).min(MAX_PAIR_REPULSION);
            }
            if l.is_hydrophobic && r.is_hydrophobic {
                sum_hyd += linear_ramp(d, 0.5, 1.5);
            }
            if l.is_polar && r.is_polar {
                sum_hb += linear_ramp(d, -0.7, 0.0);
            }
            if r.is_metal && l.is_polar && dist <= 3.2 {
                sum_met += linear_ramp(dist, 2.0, 2.9);
            }
        }
    }

    let raw_g1 = W_GAUSS1 * sum_g1;
    let raw_g2 = W_GAUSS2 * sum_g2;
    let raw_rep = W_REPULSION * sum_rep;
    let raw_hyd = W_HYDROPHOBIC * sum_hyd;
    let raw_hb = W_HBOND * sum_hb;
    let raw_met = W_METAL * sum_met;
    let raw_total = raw_g1 + raw_g2 + raw_rep + raw_hyd + raw_hb + raw_met;
    let denom = 1.0 + W_ROT * (n_rot as f64);

    MutationEnergyDecomposition {
        total_kcal_mol: (raw_total / denom) as f32,
        gauss1: (raw_g1 / denom) as f32,
        gauss2: (raw_g2 / denom) as f32,
        repulsion: (raw_rep / denom) as f32,
        hydrophobic: (raw_hyd / denom) as f32,
        hbond: (raw_hb / denom) as f32,
        metal: (raw_met / denom) as f32,
    }
}

/// Evaluates internal steric clash energy of a candidate side chain against neighboring receptor atoms
/// (including own backbone `O`/`N`/`C` 1-4/1-5 contacts to enforce realistic Ramachandran/rotamer steric exclusion).
fn evaluate_internal_packing_energy(
    sidechain: &[SidechainAtomDef],
    neighbor_rec: &[(&ParsedAtom, f64, bool)],
    is_proline: bool,
) -> f64 {
    let mut energy = 0.0_f64;
    for sc in sidechain {
        if sc.name == "CB" {
            continue;
        }
        let is_gamma = sc.name.starts_with("CG")
            || sc.name.starts_with("OG")
            || sc.name.starts_with("SG");
        let r_sc = vina_xs_radius(sc.elem, false);
        for &(rec_atom, r_rec, is_own_bb) in neighbor_rec {
            // Proline CD is covalently bonded to own backbone N
            if is_proline && sc.name == "CD" && is_own_bb && rec_atom.id.atom_name == "N" {
                continue;
            }
            // Own backbone N and C are 1-4 to gamma atoms (only penalize hard steric eclipse, skip 1-3 CA)
            if is_own_bb && rec_atom.id.atom_name == "CA" {
                continue;
            }
            let scale = if is_own_bb && is_gamma && matches!(rec_atom.id.atom_name.as_str(), "N" | "C") {
                0.76
            } else if is_own_bb {
                0.84
            } else {
                0.88
            };
            let dx = sc.xyz[0] - f64::from(rec_atom.x);
            let dy = sc.xyz[1] - f64::from(rec_atom.y);
            let dz = sc.xyz[2] - f64::from(rec_atom.z);
            let d2 = dx * dx + dy * dy + dz * dz;
            if d2 >= 36.0 {
                continue;
            }
            let dist = d2.sqrt();
            let d = dist - (r_sc + r_rec) * scale;
            if d < 0.0 {
                energy += W_REPULSION * (d * d).min(MAX_PAIR_REPULSION) * 1.65;
            } else if !is_own_bb && dist < 4.5 {
                energy -= 0.03 * (-(d / 1.2).powi(2)).exp();
            }
        }
    }
    energy
}

/// Evaluates direct intermolecular energy of JUST the mutated side chain against ligand atoms (for fast rotamer search).
fn evaluate_sidechain_ligand_score(
    sidechain: &[SidechainAtomDef],
    lig_vina: &[VinaAtom],
) -> f64 {
    let mut sum_g1 = 0.0_f64;
    let mut sum_g2 = 0.0_f64;
    let mut sum_rep = 0.0_f64;
    let mut sum_hyd = 0.0_f64;
    let mut sum_hb = 0.0_f64;

    for sc in sidechain {
        let r_sc = vina_xs_radius(sc.elem, false);
        let is_polar = matches!(sc.elem, "N" | "O") || (sc.elem == "S" && sc.name == "SG");
        let is_hydrophobic = matches!(sc.elem, "C" | "S") && !is_polar;
        for l in lig_vina {
            let dx = l.xyz[0] - sc.xyz[0];
            let dy = l.xyz[1] - sc.xyz[1];
            let dz = l.xyz[2] - sc.xyz[2];
            let d2 = dx * dx + dy * dy + dz * dz;
            if d2 >= SCORE_CUTOFF_SQ || d2 <= 1e-10 {
                continue;
            }
            let dist = d2.sqrt();
            let d = dist - (l.vdw + r_sc);
            sum_g1 += (-(d / 0.5).powi(2)).exp();
            sum_g2 += (-((d - 3.0) / 2.0).powi(2)).exp();
            if d < 0.0 {
                sum_rep += (d * d).min(MAX_PAIR_REPULSION);
            }
            if l.is_hydrophobic && is_hydrophobic {
                sum_hyd += linear_ramp(d, 0.5, 1.5);
            }
            if l.is_polar && is_polar {
                sum_hb += linear_ramp(d, -0.7, 0.0);
            }
        }
    }
    W_GAUSS1 * sum_g1
        + W_GAUSS2 * sum_g2
        + W_REPULSION * sum_rep
        + W_HYDROPHOBIC * sum_hyd
        + W_HBOND * sum_hb
}

fn to_crystal(xyz: [f64; 3], centroid: [f64; 3]) -> [f32; 3] {
    [
        (xyz[0] + centroid[0]) as f32,
        (xyz[1] + centroid[1]) as f32,
        (xyz[2] + centroid[2]) as f32,
    ]
}

fn detect_steric_clashes(
    chain: &str,
    res_seq: i32,
    mut_res3: &str,
    sidechain: &[SidechainAtomDef],
    lig_atoms: &[ParsedAtom],
    neighbor_rec: &[(&ParsedAtom, f64, bool)],
    centroid: [f64; 3],
) -> Vec<StericClashContact> {
    let mut clashes = Vec::new();
    for sc in sidechain {
        if sc.name == "CB" {
            continue;
        }
        let r_sc = vina_xs_radius(sc.elem, false);
        for la in lig_atoms {
            if matches!(la.elem.trim().to_ascii_uppercase().as_str(), "H" | "D") {
                continue;
            }
            let r_l = vina_xs_radius(&la.elem, false);
            let thresh = (r_sc + r_l) * CLASH_VDW_SCALE;
            let dx = sc.xyz[0] - f64::from(la.x);
            let dy = sc.xyz[1] - f64::from(la.y);
            let dz = sc.xyz[2] - f64::from(la.z);
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            if dist < thresh {
                clashes.push(StericClashContact {
                    protein_chain: chain.to_string(),
                    protein_res_seq: res_seq,
                    protein_res_name: mut_res3.to_string(),
                    protein_atom: sc.name.to_string(),
                    partner_kind: "ligand".to_string(),
                    partner_label: format!("{}.{}", la.id.res_name, la.id.atom_name),
                    distance_angstrom: dist as f32,
                    overlap_angstrom: (thresh - dist) as f32,
                    atom_a_coords: to_crystal(sc.xyz, centroid),
                    atom_b_coords: to_crystal(
                        [f64::from(la.x), f64::from(la.y), f64::from(la.z)],
                        centroid,
                    ),
                });
            }
        }
        for &(ra, r_rec, is_own_bb) in neighbor_rec {
            if is_own_bb {
                continue;
            }
            if mut_res3 == "PRO" && sc.name == "CD" && ra.id.atom_name == "N" {
                continue;
            }
            let thresh = (r_sc + r_rec) * (CLASH_VDW_SCALE - 0.04);
            let dx = sc.xyz[0] - f64::from(ra.x);
            let dy = sc.xyz[1] - f64::from(ra.y);
            let dz = sc.xyz[2] - f64::from(ra.z);
            let dist = (dx * dx + dy * dy + dz * dz).sqrt();
            if dist < thresh {
                clashes.push(StericClashContact {
                    protein_chain: chain.to_string(),
                    protein_res_seq: res_seq,
                    protein_res_name: mut_res3.to_string(),
                    protein_atom: sc.name.to_string(),
                    partner_kind: "receptor".to_string(),
                    partner_label: format!(
                        "{}:{}{}.{}",
                        ra.id.chain, ra.id.res_name, ra.id.res_seq, ra.id.atom_name
                    ),
                    distance_angstrom: dist as f32,
                    overlap_angstrom: (thresh - dist) as f32,
                    atom_a_coords: to_crystal(sc.xyz, centroid),
                    atom_b_coords: to_crystal(
                        [f64::from(ra.x), f64::from(ra.y), f64::from(ra.z)],
                        centroid,
                    ),
                });
            }
        }
    }
    clashes.sort_by(|a, b| {
        b.partner_kind
            .eq("ligand")
            .cmp(&a.partner_kind.eq("ligand"))
            .then_with(|| b.overlap_angstrom.total_cmp(&a.overlap_angstrom))
    });
    clashes.truncate(16);
    clashes
}

fn interaction_key(row: &InteractionRow) -> (String, String, i32, String, String) {
    (
        format!("{:?}", row.kind),
        row.chain.clone(),
        row.res_seq,
        row.protein_atom.clone(),
        row.ligand_atom.clone(),
    )
}

fn classify_ddg(ddg: f32) -> &'static str {
    if ddg >= 1.5 {
        "resistance_strong"
    } else if ddg >= 0.5 {
        "destabilizing"
    } else if ddg <= -0.5 {
        "stabilizing"
    } else {
        "neutral"
    }
}

/// Serializes a `ParsedComplex` (+ metals) back into clean PDB records in crystal Angstrom coordinates.
pub(crate) fn serialize_complex_to_pdb(
    complex: &ParsedComplex,
    metals: &[ParsedAtom],
    title: &str,
) -> String {
    let mut out = String::with_capacity(complex.protein_atoms.len() * 82 + 2048);
    out.push_str(&format!("HEADER    KITE STUDIO IN-SILICO MUTANT {}\n", title));
    for h in &complex.helices {
        out.push_str(&format!(
            "HELIX    1   1 ALA {:1}{:4}  ALA {:1}{:4}  1\n",
            h.chain.chars().next().unwrap_or('A'),
            h.start,
            h.chain.chars().next().unwrap_or('A'),
            h.end
        ));
    }
    for (idx, s) in complex.sheets.iter().enumerate() {
        out.push_str(&format!(
            "SHEET  {:3} S1  1 ALA {:1}{:4}  ALA {:1}{:4}  0\n",
            idx + 1,
            s.chain.chars().next().unwrap_or('A'),
            s.start,
            s.chain.chars().next().unwrap_or('A'),
            s.end
        ));
    }
    let mut serial = 1i32;
    let write_atom = |buf: &mut String, a: &ParsedAtom, ser: i32, centroid: [f64; 3]| {
        let rec = if a.is_hetatm { "HETATM" } else { "ATOM  " };
        let atom_name = if a.id.atom_name.len() >= 4 {
            format!("{:<4}", &a.id.atom_name[..4])
        } else {
            format!(" {:<3}", a.id.atom_name)
        };
        let chain_ch = a.id.chain.chars().next().unwrap_or('A');
        let x = f64::from(a.x) + centroid[0];
        let y = f64::from(a.y) + centroid[1];
        let z = f64::from(a.z) + centroid[2];
        let elem = format!("{:>2}", a.elem.trim().to_ascii_uppercase());
        buf.push_str(&format!(
            "{rec}{ser:5} {atom_name}{alt}{res:>3} {chain_ch}{rseq:4}{ins}   {x:8.3}{y:8.3}{z:8.3}  1.00 20.00          {elem}\n",
            alt = a.id.alt_loc,
            res = a.id.res_name,
            rseq = a.id.res_seq,
            ins = a.id.ins_code,
        ));
    };

    for a in &complex.protein_atoms {
        write_atom(&mut out, a, serial, complex.centroid);
        serial += 1;
    }
    out.push_str("TER\n");
    for m in metals {
        let mut mc = m.clone();
        mc.is_hetatm = true;
        write_atom(&mut out, &mc, serial, complex.centroid);
        serial += 1;
    }
    for l in &complex.ligand_atoms {
        let mut lc = l.clone();
        lc.is_hetatm = true;
        write_atom(&mut out, &lc, serial, complex.centroid);
        serial += 1;
    }
    out.push_str("END\n");
    out
}

/// Core reusable mutation evaluation operating on an already-resolved complex, ligand, and WT baseline.
#[allow(clippy::too_many_arguments)]
fn evaluate_single_mutation(
    complex: &ParsedComplex,
    metals: &[ParsedAtom],
    active_lig: &[ParsedAtom],
    lig_vina: &[VinaAtom],
    n_rot: usize,
    wt_energy: &MutationEnergyDecomposition,
    wt_interactions: &[InteractionRow],
    spec: &PointMutationSpec,
    include_mutant_complex: bool,
) -> Result<(PointMutationReport, Option<ParsedComplex>), CoreError> {
    let t0 = Instant::now();
    let (mut_res3, mut_code1) = normalize_standard_aa(&spec.target_res_name)?;
    let target_chain = spec.chain.trim().to_string();
    let target_ins = spec.ins_code.trim().chars().next().unwrap_or(' ');
    let primary_model = complex.protein_atoms.first().map(|a| a.id.model).unwrap_or(1);

    // Gather backbone + WT atoms of target residue
    let mut res_atoms: Vec<&ParsedAtom> = Vec::new();
    for a in &complex.protein_atoms {
        if a.id.model == primary_model
            && a.id.chain == target_chain
            && a.id.res_seq == spec.res_seq
            && a.id.ins_code == target_ins
        {
            res_atoms.push(a);
        }
    }
    if res_atoms.is_empty() {
        return Err(CoreError::InvalidMeasurement(format!(
            "residue {}:{} not found in complex {}",
            target_chain, spec.res_seq, complex.summary.id
        )));
    }

    let wt_res_name = res_atoms[0].id.res_name.trim().to_ascii_uppercase();
    let wt_code1 = res3_to_code1(&wt_res_name).to_string();
    let mutation_label = format!(
        "{}:{}{}{}",
        target_chain,
        title_case_res3(&wt_res_name),
        spec.res_seq,
        title_case_res3(mut_res3)
    );
    let short_label = format!("{}:{}{}{}", target_chain, wt_code1, spec.res_seq, mut_code1);

    // Self-mutation shortcut: guarantees exact 0.00 kcal/mol ΔΔG and zero spurious clashes
    let same_aa = normalize_standard_aa(&wt_res_name)
        .map(|(w3, _)| w3 == mut_res3)
        .unwrap_or(false);
    if same_aa {
        let mut_atoms: Vec<MutatedSidechainAtom> = res_atoms
            .iter()
            .filter(|a| !BACKBONE_NAMES.contains(&a.id.atom_name.as_str()))
            .map(|a| MutatedSidechainAtom {
                atom_name: a.id.atom_name.clone(),
                elem: a.elem.clone(),
                coords: to_crystal(
                    [f64::from(a.x), f64::from(a.y), f64::from(a.z)],
                    complex.centroid,
                ),
            })
            .collect();
        let report = PointMutationReport {
            complex_id: complex.summary.id.clone(),
            mutation_label,
            short_label,
            chain: target_chain,
            res_seq: spec.res_seq,
            wt_res_name,
            wt_code1,
            mut_res_name: mut_res3.to_string(),
            mut_code1: mut_code1.to_string(),
            rotamer_rank: 0,
            rotamers_evaluated: 1,
            chi_angles_deg: Vec::new(),
            wt_energy: wt_energy.clone(),
            mutant_energy: wt_energy.clone(),
            ddg_kcal_mol: 0.0,
            delta_hbond: 0.0,
            delta_hydrophobic: 0.0,
            delta_repulsion: 0.0,
            internal_clash_kcal_mol: 0.0,
            classification: "neutral".to_string(),
            lost_interactions: Vec::new(),
            gained_interactions: Vec::new(),
            retained_interaction_count: wt_interactions.len(),
            clashes: Vec::new(),
            mutated_atoms: mut_atoms,
            registered_complex_id: None,
            mutant_pdb_text: None,
            compute_ms: t0.elapsed().as_millis() as u32,
        };
        let cloned = if include_mutant_complex {
            let mut c = complex.clone();
            c.ligand_atoms = active_lig.to_vec();
            Some(c)
        } else {
            None
        };
        return Ok((report, cloned));
    }

    let find_bb = |name: &str| -> Option<[f64; 3]> {
        res_atoms
            .iter()
            .find(|a| a.id.atom_name == name)
            .map(|a| [f64::from(a.x), f64::from(a.y), f64::from(a.z)])
    };
    let n_xyz = find_bb("N").ok_or_else(|| {
        CoreError::InvalidMeasurement(format!(
            "residue {}:{} missing backbone atom N",
            target_chain, spec.res_seq
        ))
    })?;
    let ca_xyz = find_bb("CA").ok_or_else(|| {
        CoreError::InvalidMeasurement(format!(
            "residue {}:{} missing backbone atom CA",
            target_chain, spec.res_seq
        ))
    })?;
    let c_xyz = find_bb("C").ok_or_else(|| {
        CoreError::InvalidMeasurement(format!(
            "residue {}:{} missing backbone atom C",
            target_chain, spec.res_seq
        ))
    })?;
    // Preserve crystal CB if present (exact backbone fit), else construct exact L-amino acid CB
    let cb_xyz = find_bb("CB").unwrap_or_else(|| place_l_cb(n_xyz, ca_xyz, c_xyz));

    // Pre-filter neighboring receptor atoms within 11 A of CA for fast rotamer packing
    let mut neighbor_rec: Vec<(&ParsedAtom, f64, bool)> = Vec::new();
    for a in &complex.protein_atoms {
        if a.id.model != primary_model {
            continue;
        }
        if matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D") {
            continue;
        }
        let is_self = a.id.chain == target_chain
            && a.id.res_seq == spec.res_seq
            && a.id.ins_code == target_ins;
        if is_self {
            if matches!(a.id.atom_name.as_str(), "N" | "C" | "O") {
                neighbor_rec.push((a, vina_xs_radius(&a.elem, false), true));
            }
            continue;
        }
        let dx = f64::from(a.x) - ca_xyz[0];
        let dy = f64::from(a.y) - ca_xyz[1];
        let dz = f64::from(a.z) - ca_xyz[2];
        if dx * dx + dy * dy + dz * dz <= 121.0 {
            neighbor_rec.push((a, vina_xs_radius(&a.elem, false), false));
        }
    }

    // Step 1: Evaluate canonical Dunbrack/Lovell rotamers
    let is_pro = mut_res3 == "PRO";
    let base_rotamers = canonical_rotamers(mut_res3);
    type ScoredRotamer = (usize, f64, Vec<f64>, Vec<SidechainAtomDef>, f64, f64);
    let mut scored_candidates: Vec<ScoredRotamer> =
        Vec::with_capacity(base_rotamers.len());
    let mut best_apo_e_int = f64::INFINITY;
    for (idx, (rot_strain, chis)) in base_rotamers.iter().enumerate() {
        let sc = build_sidechain_atoms(mut_res3, n_xyz, ca_xyz, cb_xyz, chis);
        let e_int = evaluate_internal_packing_energy(&sc, &neighbor_rec, is_pro) + *rot_strain;
        if e_int < best_apo_e_int {
            best_apo_e_int = e_int;
        }
        let e_lig = evaluate_sidechain_ligand_score(&sc, lig_vina);
        // Combined holo-aware packing score (internal receptor stability + rotamer preference + ligand fit)
        let e_tot = e_int + e_lig;
        scored_candidates.push((idx + 1, *rot_strain, chis.clone(), sc, e_int, e_tot));
    }
    scored_candidates.sort_by(|a, b| a.5.total_cmp(&b.5));

    let mut rotamers_evaluated = scored_candidates.len();
    let mut best = scored_candidates[0].clone();

    // Step 2: Local ±12 deg torsional polish around top-2 rotamers for rotatable side chains
    if !best.2.is_empty() && !is_pro {
        let top_k = scored_candidates.len().min(2);
        let seeds: Vec<(usize, f64, Vec<f64>)> = scored_candidates[..top_k]
            .iter()
            .map(|c| (c.0, c.1, c.2.clone()))
            .collect();
        for (rank, rot_strain, base_chis) in seeds {
            let d1_opts: &[f64] = &[-12.0, 0.0, 12.0];
            let d2_opts: &[f64] = if base_chis.len() >= 2 {
                &[-12.0, 0.0, 12.0]
            } else {
                &[0.0]
            };
            for &d1 in d1_opts {
                for &d2 in d2_opts {
                    if d1 == 0.0 && d2 == 0.0 {
                        continue;
                    }
                    let mut trial = base_chis.clone();
                    trial[0] += d1;
                    if trial.len() >= 2 {
                        trial[1] += d2;
                    }
                    let sc = build_sidechain_atoms(mut_res3, n_xyz, ca_xyz, cb_xyz, &trial);
                    let e_int =
                        evaluate_internal_packing_energy(&sc, &neighbor_rec, is_pro) + rot_strain;
                    if e_int < best_apo_e_int {
                        best_apo_e_int = e_int;
                    }
                    let e_lig = evaluate_sidechain_ligand_score(&sc, lig_vina);
                    let e_tot = e_int + e_lig;
                    rotamers_evaluated += 1;
                    if e_tot < best.5 {
                        best = (rank, rot_strain, trial, sc, e_int, e_tot);
                    }
                }
            }
        }
    }

    let (rotamer_rank, _, best_chis, best_sidechain, internal_clash, _) = best;
    let reorg_strain_kcal = if best_apo_e_int.is_finite() {
        ((internal_clash - best_apo_e_int).max(0.0) / (1.0 + W_ROT * (n_rot as f64))) as f32
    } else {
        0.0
    };

    // Step 3: Assemble mutated protein atom list
    let mut mutated_protein_atoms: Vec<ParsedAtom> = Vec::with_capacity(complex.protein_atoms.len() + 16);
    let mut inserted_sc = false;
    let mut next_serial = complex
        .protein_atoms
        .iter()
        .map(|a| a.serial)
        .max()
        .unwrap_or(1)
        + 1;

    for a in &complex.protein_atoms {
        let is_target = a.id.model == primary_model
            && a.id.chain == target_chain
            && a.id.res_seq == spec.res_seq
            && a.id.ins_code == target_ins;
        if !is_target {
            mutated_protein_atoms.push(a.clone());
            continue;
        }
        if BACKBONE_NAMES.contains(&a.id.atom_name.as_str()) {
            let mut bb = a.clone();
            bb.id.res_name = mut_res3.to_string();
            mutated_protein_atoms.push(bb);
            if a.id.atom_name == "O" && !inserted_sc {
                for sc in &best_sidechain {
                    mutated_protein_atoms.push(ParsedAtom {
                        id: CanonicalAtomId {
                            model: primary_model,
                            chain: target_chain.clone(),
                            res_seq: spec.res_seq,
                            ins_code: target_ins,
                            res_name: mut_res3.to_string(),
                            atom_name: sc.name.to_string(),
                            alt_loc: ' ',
                        },
                        serial: next_serial,
                        x: sc.xyz[0] as f32,
                        y: sc.xyz[1] as f32,
                        z: sc.xyz[2] as f32,
                        elem: sc.elem.to_string(),
                        is_hetatm: false,
                        b_factor: a.b_factor,
                    });
                    next_serial += 1;
                }
                inserted_sc = true;
            }
        }
    }
    if !inserted_sc {
        for sc in &best_sidechain {
            mutated_protein_atoms.push(ParsedAtom {
                id: CanonicalAtomId {
                    model: primary_model,
                    chain: target_chain.clone(),
                    res_seq: spec.res_seq,
                    ins_code: target_ins,
                    res_name: mut_res3.to_string(),
                    atom_name: sc.name.to_string(),
                    alt_loc: ' ',
                },
                serial: next_serial,
                x: sc.xyz[0] as f32,
                y: sc.xyz[1] as f32,
                z: sc.xyz[2] as f32,
                elem: sc.elem.to_string(),
                is_hetatm: false,
                b_factor: None,
            });
            next_serial += 1;
        }
    }

    // Step 4: Full Vina empirical energy & exact interaction diff on mutant complex
    let mutant_energy = score_vina_empirical(&mutated_protein_atoms, metals, active_lig, n_rot);
    let ddg = (mutant_energy.total_kcal_mol - wt_energy.total_kcal_mol) + reorg_strain_kcal;
    let delta_hbond = mutant_energy.hbond - wt_energy.hbond;
    let delta_hydrophobic = mutant_energy.hydrophobic - wt_energy.hydrophobic;
    let delta_repulsion = (mutant_energy.repulsion - wt_energy.repulsion) + reorg_strain_kcal;

    let mut mutant_complex = complex.clone();
    mutant_complex.protein_atoms = mutated_protein_atoms;
    mutant_complex.ligand_atoms = active_lig.to_vec();
    let mut_interactions = analyze_interactions_on_parsed(&mutant_complex, metals, None);

    let wt_keys: BTreeSet<_> = wt_interactions.iter().map(interaction_key).collect();
    let mut_keys: BTreeSet<_> = mut_interactions.iter().map(interaction_key).collect();

    let lost_interactions: Vec<InteractionRow> = wt_interactions
        .iter()
        .filter(|r| !mut_keys.contains(&interaction_key(r)))
        .cloned()
        .collect();
    let gained_interactions: Vec<InteractionRow> = mut_interactions
        .iter()
        .filter(|r| !wt_keys.contains(&interaction_key(r)))
        .cloned()
        .collect();
    let retained_interaction_count = wt_interactions
        .iter()
        .filter(|r| mut_keys.contains(&interaction_key(r)))
        .count();

    let clashes = detect_steric_clashes(
        &target_chain,
        spec.res_seq,
        mut_res3,
        &best_sidechain,
        active_lig,
        &neighbor_rec,
        complex.centroid,
    );

    let mutated_atoms: Vec<MutatedSidechainAtom> = best_sidechain
        .iter()
        .map(|sc| MutatedSidechainAtom {
            atom_name: sc.name.to_string(),
            elem: sc.elem.to_string(),
            coords: to_crystal(sc.xyz, complex.centroid),
        })
        .collect();

    let report = PointMutationReport {
        complex_id: complex.summary.id.clone(),
        mutation_label,
        short_label,
        chain: target_chain,
        res_seq: spec.res_seq,
        wt_res_name,
        wt_code1,
        mut_res_name: mut_res3.to_string(),
        mut_code1: mut_code1.to_string(),
        rotamer_rank,
        rotamers_evaluated,
        chi_angles_deg: best_chis.into_iter().map(|v| v as f32).collect(),
        wt_energy: wt_energy.clone(),
        mutant_energy,
        ddg_kcal_mol: ddg,
        delta_hbond,
        delta_hydrophobic,
        delta_repulsion,
        internal_clash_kcal_mol: internal_clash as f32,
        classification: classify_ddg(ddg).to_string(),
        lost_interactions,
        gained_interactions,
        retained_interaction_count,
        clashes,
        mutated_atoms,
        registered_complex_id: None,
        mutant_pdb_text: None,
        compute_ms: t0.elapsed().as_millis() as u32,
    };

    Ok((
        report,
        if include_mutant_complex {
            Some(mutant_complex)
        } else {
            None
        },
    ))
}

fn title_case_res3(res3: &str) -> String {
    let mut chars = res3.chars();
    match chars.next() {
        Some(first) => {
            let mut s = first.to_uppercase().to_string();
            s.push_str(&chars.as_str().to_lowercase());
            s
        }
        None => String::new(),
    }
}

fn format_no_ligand_error_detail(complex_id: &str, aux: &formats::ReceptorAuxData) -> String {
    let mut cofactor_labels: BTreeSet<String> = BTreeSet::new();
    for g in &aux.het_groups {
        if g.role == "cofactor" {
            let ins_s = if g.ins_code == ' ' {
                String::new()
            } else {
                g.ins_code.to_string()
            };
            cofactor_labels.insert(format!("{} {}:{}{}", g.res_name, g.chain, g.res_seq, ins_s));
        }
    }
    if cofactor_labels.is_empty() {
        for c in &aux.cofactor_atoms {
            let ins_s = if c.ins_code == ' ' {
                String::new()
            } else {
                c.ins_code.to_string()
            };
            cofactor_labels.insert(format!("{} {}:{}{}", c.res_name, c.chain, c.res_seq, ins_s));
        }
    }
    if cofactor_labels.is_empty() {
        complex_id.to_string()
    } else {
        let joined: Vec<String> = cofactor_labels.into_iter().collect();
        format!(
            "{complex_id} (no active ligand atoms; organic cofactor(s) {} are retained in the receptor — pass ligand_target_mode=\"cofactor\" or dock/load a ligand to score ΔΔG)",
            joined.join(", ")
        )
    }
}

/// Runs a single in-silico point mutation + resistance ΔΔG analysis (optionally registering the mutant complex).
pub fn run_point_mutation(
    core: &StudioCore,
    req: &PointMutationRequest,
) -> Result<PointMutationReport, CoreError> {
    let bundle = core.load_receptor_bundle(&req.complex_id)?;
    let complex = bundle.complex;
    let metals = formats::aux_metals_to_parsed_atoms(&bundle.aux);
    let active_lig = resolve_active_ligand_with_mode_and_aux(
        core,
        &complex,
        Some(&bundle.aux),
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
    )?;
    if active_lig.is_empty() {
        return Err(CoreError::NoLigandAtoms(format_no_ligand_error_detail(
            &complex.summary.id,
            &bundle.aux,
        )));
    }

    let lig_vina: Vec<VinaAtom> = active_lig
        .iter()
        .filter_map(|a| to_vina_atom(a, false))
        .collect();
    let n_rot = estimate_ligand_rotatable_bonds(&active_lig);
    let wt_energy = score_vina_empirical(&complex.protein_atoms, &metals, &active_lig, n_rot);

    let mut wt_eval_complex = complex.clone();
    wt_eval_complex.ligand_atoms = active_lig.clone();
    let wt_interactions = analyze_interactions_on_parsed(&wt_eval_complex, &metals, None);

    let need_complex = req.register_mutant_complex || req.include_pdb;
    let (mut report, mutant_complex_opt) = evaluate_single_mutation(
        &complex,
        &metals,
        &active_lig,
        &lig_vina,
        n_rot,
        &wt_energy,
        &wt_interactions,
        &req.mutation,
        need_complex,
    )?;

    if let Some(mut_complex) = mutant_complex_opt {
        let pdb_text = serialize_complex_to_pdb(&mut_complex, &metals, &report.short_label);
        if req.register_mutant_complex {
            let desired_id = format!(
                "{}_{}_{}{}{}",
                complex.summary.id,
                report.chain,
                report.wt_code1,
                report.res_seq,
                report.mut_code1
            );
            let uploaded = core.register_receptor(UploadReceptorRequest {
                filename: format!("{desired_id}.pdb"),
                content: pdb_text.clone(),
                format: Some(ReceptorFormat::Pdb),
                id: Some(desired_id),
            })?;
            report.registered_complex_id = Some(uploaded.summary.id);
        }
        if req.include_pdb {
            report.mutant_pdb_text = Some(pdb_text);
        }
    }

    Ok(report)
}

/// Runs automated Alanine (or custom target AA) scanning across all binding-pocket residues within `pocket_radius_angstrom`.
pub fn run_alanine_scan(
    core: &StudioCore,
    req: &AlanineScanRequest,
) -> Result<AlanineScanReport, CoreError> {
    let t0 = Instant::now();
    let (target_res3, _) = normalize_standard_aa(&req.target_res_name)?;
    let radius = req.pocket_radius_angstrom.clamp(2.5, 10.0);
    let radius_sq = f64::from(radius) * f64::from(radius);

    let bundle = core.load_receptor_bundle(&req.complex_id)?;
    let complex = bundle.complex;
    let metals = formats::aux_metals_to_parsed_atoms(&bundle.aux);
    let active_lig = resolve_active_ligand_with_mode_and_aux(
        core,
        &complex,
        Some(&bundle.aux),
        req.ligand_id.as_deref(),
        req.centered_ligand_coords.as_deref(),
        req.ligand_target_mode,
    )?;
    if active_lig.is_empty() {
        return Err(CoreError::NoLigandAtoms(format_no_ligand_error_detail(
            &complex.summary.id,
            &bundle.aux,
        )));
    }

    let lig_vina: Vec<VinaAtom> = active_lig
        .iter()
        .filter_map(|a| to_vina_atom(a, false))
        .collect();
    let n_rot = estimate_ligand_rotatable_bonds(&active_lig);
    let wt_energy = score_vina_empirical(&complex.protein_atoms, &metals, &active_lig, n_rot);
    let mut wt_eval_complex = complex.clone();
    wt_eval_complex.ligand_atoms = active_lig.clone();
    let wt_interactions = analyze_interactions_on_parsed(&wt_eval_complex, &metals, None);

    // Discover pocket residues within `radius` of any heavy ligand atom
    let primary_model = complex.protein_atoms.first().map(|a| a.id.model).unwrap_or(1);
    type PocketResidueEntry = (String, f64, Option<[f32; 3]>);
    let mut pocket_residues: BTreeMap<(String, i32, char), PocketResidueEntry> =
        BTreeMap::new();

    for a in &complex.protein_atoms {
        if a.id.model != primary_model
            || matches!(a.elem.trim().to_ascii_uppercase().as_str(), "H" | "D")
        {
            continue;
        }
        let mut min_d2 = f64::INFINITY;
        for l in &lig_vina {
            let dx = f64::from(a.x) - l.xyz[0];
            let dy = f64::from(a.y) - l.xyz[1];
            let dz = f64::from(a.z) - l.xyz[2];
            let d2 = dx * dx + dy * dy + dz * dz;
            if d2 < min_d2 {
                min_d2 = d2;
            }
        }
        if min_d2 <= radius_sq {
            let key = (a.id.chain.clone(), a.id.res_seq, a.id.ins_code);
            let entry = pocket_residues
                .entry(key)
                .or_insert_with(|| (a.id.res_name.clone(), f64::INFINITY, None));
            if min_d2 < entry.1 {
                entry.1 = min_d2;
            }
        }
    }

    // Attach CA crystal coordinates for 3D camera focusing
    for a in &complex.protein_atoms {
        if a.id.model == primary_model && a.id.atom_name == "CA" {
            let key = (a.id.chain.clone(), a.id.res_seq, a.id.ins_code);
            if let Some(entry) = pocket_residues.get_mut(&key) {
                entry.2 = Some(to_crystal(
                    [f64::from(a.x), f64::from(a.y), f64::from(a.z)],
                    complex.centroid,
                ));
            }
        }
    }

    let mut rows: Vec<AlanineScanResidueRow> = Vec::with_capacity(pocket_residues.len());
    for ((chain, res_seq, ins_code), (_wt_res, min_d2, ca_coords)) in pocket_residues {
        let spec = PointMutationSpec {
            chain: chain.clone(),
            res_seq,
            ins_code: if ins_code == ' ' {
                String::new()
            } else {
                ins_code.to_string()
            },
            target_res_name: target_res3.to_string(),
        };
        let Ok((rep, _)) = evaluate_single_mutation(
            &complex,
            &metals,
            &active_lig,
            &lig_vina,
            n_rot,
            &wt_energy,
            &wt_interactions,
            &spec,
            false,
        ) else {
            continue;
        };
        rows.push(AlanineScanResidueRow {
            chain,
            res_seq,
            ins_code: if ins_code == ' ' {
                String::new()
            } else {
                ins_code.to_string()
            },
            wt_res_name: rep.wt_res_name,
            wt_code1: rep.wt_code1,
            mut_res_name: rep.mut_res_name,
            mut_code1: rep.mut_code1,
            mutation_label: rep.short_label,
            min_ligand_dist_angstrom: min_d2.sqrt() as f32,
            ddg_kcal_mol: rep.ddg_kcal_mol,
            delta_hbond: rep.delta_hbond,
            delta_hydrophobic: rep.delta_hydrophobic,
            delta_repulsion: rep.delta_repulsion,
            lost_contact_count: rep.lost_interactions.len(),
            gained_contact_count: rep.gained_interactions.len(),
            clash_count: rep.clashes.len(),
            is_hotspot: rep.ddg_kcal_mol >= 0.8,
            ca_coords,
        });
    }

    rows.sort_by(|a, b| {
        b.ddg_kcal_mol
            .total_cmp(&a.ddg_kcal_mol)
            .then_with(|| a.chain.cmp(&b.chain))
            .then_with(|| a.res_seq.cmp(&b.res_seq))
    });
    let hotspot_count = rows.iter().filter(|r| r.is_hotspot).count();

    Ok(AlanineScanReport {
        complex_id: complex.summary.id,
        target_res_name: target_res3.to_string(),
        wt_score_kcal_mol: wt_energy.total_kcal_mol,
        pocket_radius_angstrom: radius,
        rows,
        hotspot_count,
        compute_ms: t0.elapsed().as_millis() as u32,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn fixtures_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
    }

    #[test]
    fn place_l_cb_matches_crystal_cb_chirality_across_2hyy() {
        let core = StudioCore::new(fixtures_dir());
        let bundle = core.load_receptor_bundle("2HYY").expect("load 2HYY");
        let mut by_res: BTreeMap<(String, i32), BTreeMap<String, [f64; 3]>> = BTreeMap::new();
        for a in &bundle.complex.protein_atoms {
            if matches!(a.id.atom_name.as_str(), "N" | "CA" | "C" | "CB") {
                by_res
                    .entry((a.id.chain.clone(), a.id.res_seq))
                    .or_default()
                    .insert(
                        a.id.atom_name.clone(),
                        [f64::from(a.x), f64::from(a.y), f64::from(a.z)],
                    );
            }
        }
        let mut count = 0usize;
        let mut err_sum = 0.0_f64;
        for atoms in by_res.values() {
            if let (Some(&n), Some(&ca), Some(&c), Some(&cb_real)) = (
                atoms.get("N"),
                atoms.get("CA"),
                atoms.get("C"),
                atoms.get("CB"),
            ) {
                let cb_built = place_l_cb(n, ca, c);
                let err = norm3(sub3(cb_built, cb_real));
                err_sum += err;
                count += 1;
            }
        }
        assert!(count > 100);
        let mean_err = err_sum / (count as f64);
        assert!(
            mean_err < 0.09,
            "L-amino acid CB chirality mismatch! mean error = {mean_err:.4} A"
        );
        // Also verify L-THR, L-VAL, L-ILE Cbeta branch chirality against crystal 2HYY
        type ResCoordMap = BTreeMap<String, [f64; 3]>;
        let mut by_res_full: BTreeMap<(String, i32), (String, ResCoordMap)> = BTreeMap::new();
        for a in &bundle.complex.protein_atoms {
            let entry = by_res_full
                .entry((a.id.chain.clone(), a.id.res_seq))
                .or_insert_with(|| (a.id.res_name.clone(), BTreeMap::new()));
            entry.1.insert(
                a.id.atom_name.clone(),
                [f64::from(a.x), f64::from(a.y), f64::from(a.z)],
            );
        }
        let dihedral = |a: [f64; 3], b: [f64; 3], c: [f64; 3], d: [f64; 3]| -> f64 {
            let b1 = sub3(b, a);
            let b2 = sub3(c, b);
            let b3 = sub3(d, c);
            let n1 = cross3(b1, b2);
            let n2 = cross3(b2, b3);
            let m1 = cross3(n1, normalize3(b2).unwrap());
            dot3(m1, n2).atan2(dot3(n1, n2)) / DEG
        };
        let mut delta_sums: BTreeMap<&str, (f64, usize)> = BTreeMap::new();
        for (rname, m) in by_res_full.values() {
            let pair = match rname.as_str() {
                "THR" => Some(("THR", "OG1", "CG2")),
                "VAL" => Some(("VAL", "CG1", "CG2")),
                "ILE" => Some(("ILE", "CG1", "CG2")),
                _ => None,
            };
            if let Some((tag, a1, a2)) = pair {
                if let (Some(&n), Some(&ca), Some(&cb), Some(&g1), Some(&g2)) =
                    (m.get("N"), m.get("CA"), m.get("CB"), m.get(a1), m.get(a2))
                {
                    let mut diff = dihedral(n, ca, cb, g2) - dihedral(n, ca, cb, g1);
                    while diff > 180.0 {
                        diff -= 360.0;
                    }
                    while diff < -180.0 {
                        diff += 360.0;
                    }
                    let e = delta_sums.entry(tag).or_insert((0.0, 0));
                    e.0 += diff;
                    e.1 += 1;
                }
            }
        }
        for (tag, (s, n)) in &delta_sums {
            let mean = s / (*n as f64);
            match *tag {
                "ILE" | "THR" => assert!(mean > 110.0 && mean < 130.0),
                "VAL" => assert!(mean < -110.0 && mean > -135.0),
                _ => {}
            }
        }
    }

    #[test]
    fn nerf_place_respects_iupac_bond_angle_and_dihedral() {
        let a = [0.0, 1.5, 0.0];
        let b = [0.0, 0.0, 0.0];
        let c = [1.53, 0.0, 0.0];
        let d = nerf_place(a, b, c, 1.52, 110.5, 60.0);
        let r = norm3(sub3(d, c));
        assert!((r - 1.52).abs() < 1e-6);

        let u_cb = normalize3(sub3(b, c)).unwrap();
        let u_cd = normalize3(sub3(d, c)).unwrap();
        let angle = dot3(u_cb, u_cd).acos() / DEG;
        assert!((angle - 110.5).abs() < 1e-4);

        let b1 = sub3(b, a);
        let b2 = sub3(c, b);
        let b3 = sub3(d, c);
        let n1 = cross3(b1, b2);
        let n2 = cross3(b2, b3);
        let m1 = cross3(n1, normalize3(b2).unwrap());
        let chi = dot3(m1, n2).atan2(dot3(n1, n2)) / DEG;
        assert!(
            (chi - 60.0).abs() < 1e-4,
            "expected dihedral 60.0 deg, got {chi:.4}"
        );
    }

    #[test]
    fn abl1_t315i_gatekeeper_mutation_predicts_imatinib_resistance_and_clash() {
        let core = StudioCore::new(fixtures_dir());
        // Sanity check self-mutation yields exact 0.0 ddG
        let self_rep = run_point_mutation(
            &core,
            &PointMutationRequest {
                complex_id: "2HYY".to_string(),
                mutation: PointMutationSpec {
                    chain: "A".to_string(),
                    res_seq: 315,
                    ins_code: String::new(),
                    target_res_name: "THR".to_string(),
                },
                ..Default::default()
            },
        )
        .expect("self mutation");
        assert!(self_rep.ddg_kcal_mol.abs() < 1e-5);

        // Classic clinical BCR-ABL1 Imatinib resistance gatekeeper mutation: Thr315Ile!
        let t315i = run_point_mutation(
            &core,
            &PointMutationRequest {
                complex_id: "2HYY".to_string(),
                mutation: PointMutationSpec {
                    chain: "A".to_string(),
                    res_seq: 315,
                    ins_code: String::new(),
                    target_res_name: "ILE".to_string(),
                },
                register_mutant_complex: true,
                include_pdb: true,
                ..Default::default()
            },
        )
        .expect("T315I mutation");
        assert_eq!(t315i.wt_res_name, "THR");
        assert_eq!(t315i.mut_res_name, "ILE");
        assert!(
            t315i.ddg_kcal_mol > 1.0,
            "T315I must strongly destabilize Imatinib binding, got ddG={:.3}",
            t315i.ddg_kcal_mol
        );
        assert!(
            !t315i.clashes.is_empty(),
            "T315I must report steric clashes with Imatinib"
        );
        assert!(t315i.registered_complex_id.is_some());
        assert!(t315i.mutant_pdb_text.as_deref().unwrap_or("").contains("ILE A 315"));
    }

    #[test]
    fn pocket_alanine_scan_identifies_binding_hotspots_on_2hyy() {
        let core = StudioCore::new(fixtures_dir());
        let scan = run_alanine_scan(
            &core,
            &AlanineScanRequest {
                complex_id: "2HYY".to_string(),
                pocket_radius_angstrom: 5.0,
                target_res_name: "ALA".to_string(),
                ..Default::default()
            },
        )
        .expect("alanine scan");
        assert!(scan.rows.len() >= 10, "expected >=10 pocket residues on 2HYY");
        assert!(
            scan.rows[0].ddg_kcal_mol > 0.3,
            "top hotspot should have positive ddG, got {:.3}",
            scan.rows[0].ddg_kcal_mol
        );
        // Sorted descending by ddG
        for w in scan.rows.windows(2) {
            assert!(w[0].ddg_kcal_mol >= w[1].ddg_kcal_mol - 1e-6);
        }
    }

    #[test]
    fn s22_1_rejects_silent_zero_ddg_on_cofactor_only_and_apo_receptors_and_supports_cofactor_mode()
    {
        use kite_proto::LigandTargetMode;

        let core = StudioCore::new(fixtures_dir());
        let cofactor_pdb = "\
ATOM      1  N   THR A  10       0.000   0.000   0.000  1.00 20.00           N
ATOM      2  CA  THR A  10       1.458   0.000   0.000  1.00 20.00           C
ATOM      3  C   THR A  10       2.009   1.420   0.000  1.00 20.00           C
ATOM      4  O   THR A  10       1.251   2.390   0.000  1.00 20.00           O
ATOM      5  CB  THR A  10       1.986  -0.760  -1.220  1.00 20.00           C
ATOM      6  OG1 THR A  10       1.400  -2.060  -1.220  1.00 20.00           O
ATOM      7  CG2 THR A  10       3.500  -0.850  -1.220  1.00 20.00           C
HETATM    8  C1  ACO A 266       2.400  -4.100  -1.200  1.00 20.00           C
HETATM    9  O1  ACO A 266       1.400  -4.800  -1.200  1.00 20.00           O
HETATM   10  C2  ACO A 266       3.800  -4.100  -1.200  1.00 20.00           C
HETATM   11  N1  ACO A 266       4.500  -2.900  -1.200  1.00 20.00           N
HETATM   12  C3  ACO A 266       3.800  -1.700  -1.200  1.00 20.00           C
HETATM   13  O2  ACO A 266       2.500  -2.800  -2.400  1.00 20.00           O
END
";
        let uploaded = core
            .register_receptor(UploadReceptorRequest {
                filename: "3IJW_A_ACO_A266.pdb".to_string(),
                content: cofactor_pdb.to_string(),
                format: Some(ReceptorFormat::Pdb),
                id: Some("S22_ACO_TEST".to_string()),
            })
            .expect("register cofactor-only complex");
        assert_eq!(
            uploaded.summary.ligand_atom_count, 0,
            "organic cofactor ACO must remain retained in receptor (T-6a)"
        );

        // (a) Default point mutation on cofactor-only receptor MUST return NoLigandAtoms (never 0.00 Neutral)
        let err = run_point_mutation(
            &core,
            &PointMutationRequest {
                complex_id: "S22_ACO_TEST".to_string(),
                mutation: PointMutationSpec {
                    chain: "A".to_string(),
                    res_seq: 10,
                    ins_code: String::new(),
                    target_res_name: "ALA".to_string(),
                },
                ..Default::default()
            },
        )
        .expect_err("cofactor-only complex must not silently return 0.00 Neutral");
        match &err {
            CoreError::NoLigandAtoms(detail) => {
                assert!(
                    detail.contains("ACO"),
                    "NoLigandAtoms message should explain retained cofactor ACO, got: {detail}"
                );
            }
            other => panic!("expected CoreError::NoLigandAtoms, got {other:?}"),
        }

        // Alanine Scan returns matching NoLigandAtoms error
        let scan_err = run_alanine_scan(
            &core,
            &AlanineScanRequest {
                complex_id: "S22_ACO_TEST".to_string(),
                ..Default::default()
            },
        )
        .expect_err("alanine scan on cofactor-only receptor must return NoLigandAtoms");
        assert!(matches!(scan_err, CoreError::NoLigandAtoms(_)));

        // (c) Explicit ligand_target_mode = Cofactor scores ΔΔG against ACO cleanly
        let cof_rep = run_point_mutation(
            &core,
            &PointMutationRequest {
                complex_id: "S22_ACO_TEST".to_string(),
                mutation: PointMutationSpec {
                    chain: "A".to_string(),
                    res_seq: 10,
                    ins_code: String::new(),
                    target_res_name: "TRP".to_string(),
                },
                ligand_id: Some("ACO A:266".to_string()),
                ligand_target_mode: Some(LigandTargetMode::Cofactor),
                ..Default::default()
            },
        )
        .expect("explicit cofactor mode should evaluate ΔΔG against ACO");
        assert!(
            cof_rep.wt_energy.total_kcal_mol.abs() > 1e-4 || cof_rep.ddg_kcal_mol.abs() > 1e-4,
            "cofactor targeting should compute real non-zero interaction energy, got wt={} ddg={}",
            cof_rep.wt_energy.total_kcal_mol,
            cof_rep.ddg_kcal_mol
        );

        let cof_scan = run_alanine_scan(
            &core,
            &AlanineScanRequest {
                complex_id: "S22_ACO_TEST".to_string(),
                ligand_id: Some("ACO".to_string()),
                ligand_target_mode: Some(LigandTargetMode::Cofactor),
                pocket_radius_angstrom: 6.0,
                target_res_name: "ALA".to_string(),
                ..Default::default()
            },
        )
        .expect("explicit cofactor mode alanine scan");
        assert_eq!(cof_scan.rows.len(), 1);

        // Pure apo receptor (no ligand, no cofactor) fails cleanly in both Auto and Cofactor modes
        let apo_pdb = "\
ATOM      1  N   ALA A   1       0.000   0.000   0.000  1.00 20.00           N
ATOM      2  CA  ALA A   1       1.458   0.000   0.000  1.00 20.00           C
ATOM      3  C   ALA A   1       2.009   1.420   0.000  1.00 20.00           C
ATOM      4  O   ALA A   1       1.251   2.390   0.000  1.00 20.00           O
END
";
        core.register_receptor(UploadReceptorRequest {
            filename: "apo_only.pdb".to_string(),
            content: apo_pdb.to_string(),
            format: Some(ReceptorFormat::Pdb),
            id: Some("S22_APO_TEST".to_string()),
        })
        .expect("register apo receptor");

        for mode in [None, Some(LigandTargetMode::Apo), Some(LigandTargetMode::Cofactor)] {
            let e = run_point_mutation(
                &core,
                &PointMutationRequest {
                    complex_id: "S22_APO_TEST".to_string(),
                    mutation: PointMutationSpec {
                        chain: "A".to_string(),
                        res_seq: 1,
                        ins_code: String::new(),
                        target_res_name: "GLY".to_string(),
                    },
                    ligand_target_mode: mode,
                    ..Default::default()
                },
            )
            .expect_err("apo receptor must fail point mutation with NoLigandAtoms");
            assert!(matches!(e, CoreError::NoLigandAtoms(_)));
        }
    }
}
