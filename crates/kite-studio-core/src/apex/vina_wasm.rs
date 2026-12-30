// SPDX-License-Identifier: Apache-2.0
//! Clean-room pure-Rust AutoDock Vina (Trott & Olson 2010) & Vinardo (Quiroga & Villarreal 2016)
//! flexible-torsion molecular docking engine for zero-install browser WebAssembly execution.
//!
//! Architecture:
//! - 100% in-memory, zero disk I/O, zero `std::process`, zero external crates, zero GPL.
//! - Uses the exact same receptor prep, AutoDock4 typing, and `ROOT`/`BRANCH` rotatable-bond
//!   torsion tree as KITE Studio's Desktop AutoDock Vina pipeline.
//! - Precomputes 3D trilinear affinity grids (`0.375 Å` nominal spacing) using an `r^2` pair LUT,
//!   runs deterministic Iterated Local Search (Monte Carlo + analytical torsion-tree BFGS),
//!   clusters unique modes, and performs final exact off-grid continuous BFGS polish + scoring.
//! - Supports chunked step-by-step execution (`WasmVinaSession::start` / `step_one_run` / `finish`)
//!   so browser Web Workers stream real-time progress and cancel cleanly without `SharedArrayBuffer`.

use std::collections::{BTreeMap, HashMap, VecDeque};

use kite_proto::SafeInstant as Instant;
use kite_proto::{
    ApexPipeline, ApexRunArtifacts, DockingJobResult, DockingJobSpec, DockingPoseRow,
    InputPrepAudit, InteractionKind, ScoreBreakdown, ScoringFunction,
};
use serde::{Deserialize, Serialize};

use super::batch::validate_ligand_explicit_h_for_engine;
use super::external::{
    infer_kekule_bond_orders_from_3d, resolve_single_dock_target, ResolvedDockTarget,
};
use super::prep::PreppedAtom;
use super::vina::{
    build_vina_ligand_pdbqt, build_vina_top1_complex_pdb, format_vina_config_txt, vina_citations,
    vina_receptor_ad4_type, VinaLigandPdbqtInput,
};
use super::writers::format_single_sdf_record;
use crate::formats::kekulize_bond_orders;
use crate::sha256::sha256_hex;
use crate::{analyze_interactions_on_parsed, fnv1a32, CoreError, StudioCore};

const CUTOFF_A: f64 = 8.0;
const CUTOFF_SQ: f64 = CUTOFF_A * CUTOFF_A;
const LUT_BINS: usize = 1024;
const LUT_INV_STEP: f64 = (LUT_BINS as f64) / CUTOFF_SQ;
const VINA_W_ROT: f64 = 0.058_46;
const VINARDO_W_ROT: f64 = 0.058_46;
const NUM_XS_TYPES: usize = 15;

/// X-Score / AutoDock Vina 15 heavy-atom interaction types.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[repr(u8)]
pub enum XsType {
    CH = 0,
    CP = 1,
    NP = 2,
    ND = 3,
    NA = 4,
    NDA = 5,
    OA = 6,
    ODA = 7,
    SP = 8,
    PP = 9,
    FH = 10,
    ClH = 11,
    BrH = 12,
    IH = 13,
    MetD = 14,
}

impl XsType {
    #[inline]
    fn idx(self) -> usize {
        self as usize
    }

    #[inline]
    fn vdw_radius(self, mode: VinaScoringMode) -> f64 {
        match mode {
            VinaScoringMode::Vina => match self {
                Self::CH | Self::CP => 1.9,
                Self::NP | Self::ND | Self::NA | Self::NDA => 1.8,
                Self::OA | Self::ODA => 1.7,
                Self::PP => 2.1,
                Self::SP => 2.0,
                Self::FH => 1.5,
                Self::ClH => 1.8,
                Self::BrH => 2.0,
                Self::IH => 2.2,
                Self::MetD => 1.2,
            },
            VinaScoringMode::Vinardo => match self {
                Self::CH | Self::CP => 1.9,
                Self::NP | Self::ND | Self::NA | Self::NDA => 1.7,
                Self::OA | Self::ODA => 1.6,
                Self::PP => 2.1,
                Self::SP => 2.0,
                Self::FH => 1.5,
                Self::ClH => 1.8,
                Self::BrH => 2.0,
                Self::IH => 2.2,
                Self::MetD => 1.2,
            },
        }
    }

    #[inline]
    fn is_hydrophobic(self) -> bool {
        matches!(self, Self::CH)
    }

    #[inline]
    fn is_donor(self) -> bool {
        matches!(self, Self::ND | Self::NDA | Self::ODA | Self::MetD)
    }

    #[inline]
    fn is_acceptor(self) -> bool {
        matches!(self, Self::NA | Self::NDA | Self::OA | Self::ODA)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VinaScoringMode {
    Vina,
    Vinardo,
}

impl VinaScoringMode {
    pub fn from_scoring_function(sf: ScoringFunction) -> Self {
        match sf {
            ScoringFunction::Vinardo => Self::Vinardo,
            _ => Self::Vina,
        }
    }

    pub fn cli_name(self) -> &'static str {
        match self {
            Self::Vina => "vina",
            Self::Vinardo => "vinardo",
        }
    }

    pub fn scoring_function(self) -> ScoringFunction {
        match self {
            Self::Vina => ScoringFunction::VinaEmpirical,
            Self::Vinardo => ScoringFunction::Vinardo,
        }
    }

    #[inline]
    fn w_rot(self) -> f64 {
        match self {
            Self::Vina => VINA_W_ROT,
            Self::Vinardo => VINARDO_W_ROT,
        }
    }
}

/// Evaluates exact analytical Vina or Vinardo pair energy and `dE / dr` for distance `r > 0`.
#[inline]
fn eval_pair_exact(mode: VinaScoringMode, t1: XsType, t2: XsType, r: f64) -> (f64, f64) {
    if r >= CUTOFF_A {
        return (0.0, 0.0);
    }
    let d = r - (t1.vdw_radius(mode) + t2.vdw_radius(mode));
    let is_hyd = t1.is_hydrophobic() && t2.is_hydrophobic();
    let is_hb = (t1.is_donor() && t2.is_acceptor()) || (t1.is_acceptor() && t2.is_donor());

    match mode {
        VinaScoringMode::Vina => {
            // Trott & Olson (2010), J. Comput. Chem. 31:455-461, Table 1
            let u1 = d / 0.5;
            let g1 = (-u1 * u1).exp();
            let dg1 = -8.0 * d * g1;

            let dm3 = d - 3.0;
            let u2 = dm3 / 2.0;
            let g2 = (-u2 * u2).exp();
            let dg2 = -0.5 * dm3 * g2;

            let (rep, drep) = if d < 0.0 { (d * d, 2.0 * d) } else { (0.0, 0.0) };

            let (hyd, dhyd) = if is_hyd {
                if d <= 0.5 {
                    (1.0, 0.0)
                } else if d >= 1.5 {
                    (0.0, 0.0)
                } else {
                    (1.5 - d, -1.0)
                }
            } else {
                (0.0, 0.0)
            };

            let (hb, dhb) = if is_hb {
                if d <= -0.7 {
                    (1.0, 0.0)
                } else if d >= 0.0 {
                    (0.0, 0.0)
                } else {
                    (-d / 0.7, -1.0 / 0.7)
                }
            } else {
                (0.0, 0.0)
            };

            let e = -0.035_579 * g1 - 0.005_156 * g2 + 0.840_245 * rep - 0.035_069 * hyd
                - 0.587_439 * hb;
            let de = -0.035_579 * dg1 - 0.005_156 * dg2 + 0.840_245 * drep - 0.035_069 * dhyd
                - 0.587_439 * dhb;
            (e, de)
        }
        VinaScoringMode::Vinardo => {
            // Quiroga & Villarreal (2016), PLoS ONE 11(5):e0155183, Table 1 / Vina 1.2.7 potentials.h
            let u1 = d / 0.8;
            let g1 = (-u1 * u1).exp();
            let dg1 = (-2.0 * d / 0.64) * g1;

            let (rep, drep) = if d < 0.0 { (d * d, 2.0 * d) } else { (0.0, 0.0) };

            let (hyd, dhyd) = if is_hyd {
                if d <= 0.0 {
                    (1.0, 0.0)
                } else if d >= 2.5 {
                    (0.0, 0.0)
                } else {
                    ((2.5 - d) / 2.5, -1.0 / 2.5)
                }
            } else {
                (0.0, 0.0)
            };

            let (hb, dhb) = if is_hb {
                if d <= -0.6 {
                    (1.0, 0.0)
                } else if d >= 0.0 {
                    (0.0, 0.0)
                } else {
                    (-d / 0.6, -1.0 / 0.6)
                }
            } else {
                (0.0, 0.0)
            };

            let e = -0.045 * g1 + 0.800 * rep - 0.035 * hyd - 0.600 * hb;
            let de = -0.045 * dg1 + 0.800 * drep - 0.035 * dhyd - 0.600 * dhb;
            (e, de)
        }
    }
}

/// Precomputed `r^2` lookup table for every `(XsType, XsType)` pair so 3D grid assembly and
/// intramolecular evaluations avoid `exp()` and `sqrt()` in inner loops.
struct PairLut {
    e: Vec<f32>,
    dor: Vec<f32>, // (dE/dr) / r
}

impl PairLut {
    fn build(mode: VinaScoringMode) -> Self {
        let stride = LUT_BINS + 2;
        let total = NUM_XS_TYPES * NUM_XS_TYPES * stride;
        let mut e = vec![0.0_f32; total];
        let mut dor = vec![0.0_f32; total];
        let all_types = [
            XsType::CH,
            XsType::CP,
            XsType::NP,
            XsType::ND,
            XsType::NA,
            XsType::NDA,
            XsType::OA,
            XsType::ODA,
            XsType::SP,
            XsType::PP,
            XsType::FH,
            XsType::ClH,
            XsType::BrH,
            XsType::IH,
            XsType::MetD,
        ];
        for &t1 in &all_types {
            for &t2 in &all_types {
                let base = (t1.idx() * NUM_XS_TYPES + t2.idx()) * stride;
                for bin in 0..=LUT_BINS {
                    let r2 = ((bin as f64) / LUT_INV_STEP).max(1e-4);
                    let r = r2.sqrt();
                    let (ev, de) = eval_pair_exact(mode, t1, t2, r);
                    e[base + bin] = ev as f32;
                    dor[base + bin] = (de / r) as f32;
                }
            }
        }
        Self { e, dor }
    }

    #[inline]
    fn eval_energy(&self, t1: XsType, t2: XsType, r2: f64) -> f64 {
        if r2 >= CUTOFF_SQ {
            return 0.0;
        }
        let stride = LUT_BINS + 2;
        let base = (t1.idx() * NUM_XS_TYPES + t2.idx()) * stride;
        let f = r2 * LUT_INV_STEP;
        let idx = (f as usize).min(LUT_BINS - 1);
        let frac = f - (idx as f64);
        let e0 = f64::from(self.e[base + idx]);
        let e1 = f64::from(self.e[base + idx + 1]);
        e0 + frac * (e1 - e0)
    }

    #[inline]
    fn eval_energy_and_dor(&self, t1: XsType, t2: XsType, r2: f64) -> (f64, f64) {
        if r2 >= CUTOFF_SQ {
            return (0.0, 0.0);
        }
        let stride = LUT_BINS + 2;
        let base = (t1.idx() * NUM_XS_TYPES + t2.idx()) * stride;
        let f = r2 * LUT_INV_STEP;
        let idx = (f as usize).min(LUT_BINS - 1);
        let frac = f - (idx as f64);
        let e0 = f64::from(self.e[base + idx]);
        let e1 = f64::from(self.e[base + idx + 1]);
        let d0 = f64::from(self.dor[base + idx]);
        let d1 = f64::from(self.dor[base + idx + 1]);
        (e0 + frac * (e1 - e0), d0 + frac * (d1 - d0))
    }
}

fn ad4_to_xs(
    ad_type: &str,
    is_polar_carbon: bool,
    has_polar_h: bool,
    is_metal: bool,
) -> Result<XsType, CoreError> {
    if is_metal {
        return Ok(XsType::MetD);
    }
    match ad_type {
        "C" | "A" => Ok(if is_polar_carbon {
            XsType::CP
        } else {
            XsType::CH
        }),
        "N" => Ok(if has_polar_h { XsType::ND } else { XsType::NP }),
        "NA" => Ok(if has_polar_h {
            XsType::NDA
        } else {
            XsType::NA
        }),
        "OA" | "O" => Ok(if has_polar_h {
            XsType::ODA
        } else {
            XsType::OA
        }),
        "S" | "SA" => Ok(XsType::SP),
        "P" => Ok(XsType::PP),
        "F" => Ok(XsType::FH),
        "Cl" => Ok(XsType::ClH),
        "Br" => Ok(XsType::BrH),
        "I" => Ok(XsType::IH),
        "Zn" | "Mg" | "Mn" | "Ca" | "Fe" | "Cu" | "Ni" | "Co" | "Cd" | "Na" | "K" | "Li"
        | "Ba" => Ok(XsType::MetD),
        other => Err(CoreError::InvalidDockingConfig {
            field: "ligand".to_string(),
            reason: format!(
                "Unsupported AutoDock4 atom type '{other}' for pure-Rust WASM Vina/Vinardo scoring (silent fallback to polar carbon is disabled)"
            ),
        }),
    }
}

#[derive(Debug, Clone)]
struct ReceptorAtomTyped {
    xyz: [f64; 3], // world coordinates (Å)
    xs: XsType,
}

fn build_typed_receptor_atoms(
    receptor_atoms: &[PreppedAtom],
    centroid: [f64; 3],
    box_center: [f64; 3],
    box_half: [f64; 3],
) -> Result<Vec<ReceptorAtomTyped>, CoreError> {
    // Spatial hash (2.0 Å cells) to detect heteroatoms covalently bonded to each carbon (`C_P` vs `C_H`).
    const CELL_A: f64 = 2.0;
    let cell_of = |a: &PreppedAtom| -> (i32, i32, i32) {
        (
            (a.x / CELL_A).floor() as i32,
            (a.y / CELL_A).floor() as i32,
            (a.z / CELL_A).floor() as i32,
        )
    };
    let mut grid: HashMap<(i32, i32, i32), Vec<usize>> = HashMap::with_capacity(receptor_atoms.len());
    for (idx, a) in receptor_atoms.iter().enumerate() {
        if !a.is_metal {
            grid.entry(cell_of(a)).or_default().push(idx);
        }
    }

    let margin = CUTOFF_A + 1.5;
    let mut out = Vec::with_capacity(receptor_atoms.len().min(1024));
    for (idx, a) in receptor_atoms.iter().enumerate() {
        let wx = a.x + centroid[0];
        let wy = a.y + centroid[1];
        let wz = a.z + centroid[2];
        if (wx - box_center[0]).abs() > box_half[0] + margin
            || (wy - box_center[1]).abs() > box_half[1] + margin
            || (wz - box_center[2]).abs() > box_half[2] + margin
        {
            continue;
        }
        let ad = if !a.ad4_type.is_empty() {
            if a.ad4_type == "UNSUPPORTED" {
                return Err(CoreError::InvalidDockingConfig {
                    field: "receptor".to_string(),
                    reason: format!(
                        "Unsupported AD4 receptor element '{}' at {}:{}.{} ({})",
                        a.elem, a.residue_key.0, a.residue_key.1, a.atom_name, a.res_name
                    ),
                });
            }
            a.ad4_type.as_str()
        } else {
            vina_receptor_ad4_type(a).map_err(|bad_elem| CoreError::InvalidDockingConfig {
                field: "receptor".to_string(),
                reason: format!(
                    "Unsupported AD4 receptor element '{}' at {}:{}.{} ({})",
                    bad_elem, a.residue_key.0, a.residue_key.1, a.atom_name, a.res_name
                ),
            })?
        };
        let mut is_polar_c = false;
        if matches!(ad, "C" | "A") {
            let (cx, cy, cz) = cell_of(a);
            'nb_search: for dx in -1..=1 {
                for dy in -1..=1 {
                    for dz in -1..=1 {
                        if let Some(bucket) = grid.get(&(cx + dx, cy + dy, cz + dz)) {
                            for &nb_idx in bucket {
                                if nb_idx == idx {
                                    continue;
                                }
                                let nb = &receptor_atoms[nb_idx];
                                if nb.elem == "C" || nb.elem == "H" || nb.elem == "D" {
                                    continue;
                                }
                                let vx = nb.x - a.x;
                                let vy = nb.y - a.y;
                                let vz = nb.z - a.z;
                                let d2 = vx * vx + vy * vy + vz * vz;
                                if (0.16..=3.61).contains(&d2) {
                                    is_polar_c = true;
                                    break 'nb_search;
                                }
                            }
                        }
                    }
                }
            }
        }
        // When authoritative receptor typing (`ad4_type`) is populated, `polar_h_count > 0` is
        // the sole donor authority (matching serialized native PDBQT HD emission, including acidic
        // ASP/GLU OD1 vs OD2). Legacy `is_donor` inference is reserved strictly for untyped atoms.
        let has_polar_h = !a.is_metal
            && if !a.ad4_type.is_empty() {
                a.polar_h_count > 0
            } else {
                a.polar_h_count > 0
                    || (a.is_donor && matches!(a.elem.as_str(), "N" | "O" | "S"))
            };
        let xs = ad4_to_xs(ad, is_polar_c, has_polar_h, a.is_metal)?;
        out.push(ReceptorAtomTyped {
            xyz: [wx, wy, wz],
            xs,
        });
    }
    Ok(out)
}

#[derive(Debug, Clone)]
struct TorsionJoint {
    parent_idx: usize,
    child_idx: usize,
    subtree: Vec<usize>, // indices in ligand atom array (excluding parent_idx; includes child_idx and descendants)
}

#[derive(Debug, Clone)]
struct LigandModel {
    n_atoms: usize,
    /// Coordinates in ligand root-centered local frame (Å).
    local_xyz: Vec<[f64; 3]>,
    /// Root center in world coordinates of the input ligand conformation (Å).
    init_root_world: [f64; 3],
    xs_types: Vec<XsType>,
    /// Distinct XS types present in this ligand + map from atom index -> local grid slot.
    unique_xs: Vec<XsType>,
    atom_grid_slot: Vec<usize>,
    /// Rotatable bond joints in topological parent-to-child order.
    joints: Vec<TorsionJoint>,
    /// Non-bonded intramolecular heavy-atom pairs `(i, j)` in different rigid components and >= 4 bonds apart.
    intra_pairs: Vec<(usize, usize)>,
    /// Number of active rotatable bonds (`TORSDOF`).
    active_torsions: usize,
}

fn build_ligand_model_from_pdbqt(
    pdbqt_text: &str,
    heavy_index_order: &[usize],
    bonds: &[(usize, usize)],
    n_atoms: usize,
    active_torsions: usize,
) -> Result<LigandModel, CoreError> {
    if n_atoms == 0 || heavy_index_order.len() != n_atoms {
        return Err(CoreError::InvalidDockingConfig {
            field: "ligand".to_string(),
            reason: "Ligand has no heavy atoms available for docking".to_string(),
        });
    }

    // Parse heavy atoms, attached HD polar hydrogens, and BRANCH/ENDBRANCH nesting from PDBQT.
    let mut serial_to_orig: HashMap<usize, usize> = HashMap::with_capacity(n_atoms);
    let mut world_xyz = vec![[0.0_f64; 3]; n_atoms];
    let mut ad_types: Vec<String> = vec!["C".to_string(); n_atoms];
    let mut has_polar_h = vec![false; n_atoms];
    let mut rigid_comp = vec![0usize; n_atoms];

    // Stack of open BRANCH joints: `(joint_index, parent_orig, child_orig)`
    let mut branch_stack: Vec<(usize, usize, usize)> = Vec::new();
    let mut joints: Vec<TorsionJoint> = Vec::new();
    let mut comp_stack: Vec<usize> = vec![0];
    let mut next_comp_id = 1usize;
    let mut heavy_seen = 0usize;
    let mut last_heavy_orig: Option<usize> = None;

    for line in pdbqt_text.lines() {
        let trimmed = line.trim();
        if trimmed.starts_with("BRANCH ") {
            let parts: Vec<&str> = trimmed.split_whitespace().collect();
            if parts.len() >= 3 {
                if let (Ok(s_parent), Ok(s_child)) =
                    (parts[1].parse::<usize>(), parts[2].parse::<usize>())
                {
                    let parent_orig = serial_to_orig.get(&s_parent).copied().unwrap_or(0);
                    let joint_idx = joints.len();
                    joints.push(TorsionJoint {
                        parent_idx: parent_orig,
                        child_idx: s_child, // temporarily stores s_child until first heavy atom of branch arrives
                        subtree: Vec::new(),
                    });
                    branch_stack.push((joint_idx, parent_orig, s_child));
                    let cid = next_comp_id;
                    next_comp_id += 1;
                    comp_stack.push(cid);
                }
            }
        } else if trimmed.starts_with("ENDBRANCH") {
            branch_stack.pop();
            if comp_stack.len() > 1 {
                comp_stack.pop();
            }
        } else if line.starts_with("HETATM") || line.starts_with("ATOM  ") {
            let serial: usize = line
                .get(6..11)
                .and_then(|s| s.trim().parse().ok())
                .unwrap_or(0);
            let ad = line
                .get(77..)
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .or_else(|| trimmed.split_whitespace().last())
                .unwrap_or("C");
            if ad == "HD" || ad == "H" {
                if let Some(prev_orig) = last_heavy_orig {
                    has_polar_h[prev_orig] = true;
                }
                continue;
            }
            if heavy_seen >= n_atoms {
                continue;
            }
            let orig_idx = heavy_index_order[heavy_seen];
            heavy_seen += 1;
            last_heavy_orig = Some(orig_idx);
            serial_to_orig.insert(serial, orig_idx);

            let x = line
                .get(30..38)
                .and_then(|s| s.trim().parse::<f64>().ok())
                .unwrap_or(0.0);
            let y = line
                .get(38..46)
                .and_then(|s| s.trim().parse::<f64>().ok())
                .unwrap_or(0.0);
            let z = line
                .get(46..54)
                .and_then(|s| s.trim().parse::<f64>().ok())
                .unwrap_or(0.0);
            world_xyz[orig_idx] = [x, y, z];
            ad_types[orig_idx] = ad.to_string();
            rigid_comp[orig_idx] = *comp_stack.last().unwrap_or(&0);

            // Resolve child hinge atom if this is the opening atom of the innermost branch,
            // and add this atom to every open ancestor branch's moving subtree.
            if let Some(&(top_j, _, expected_child_serial)) = branch_stack.last() {
                if serial == expected_child_serial {
                    joints[top_j].child_idx = orig_idx;
                }
            }
            for &(j_idx, _, _) in &branch_stack {
                joints[j_idx].subtree.push(orig_idx);
            }
        }
    }

    // Filter out any malformed/empty joints (defensive guard).
    joints.retain(|j| {
        j.parent_idx < n_atoms && j.child_idx < n_atoms && j.parent_idx != j.child_idx && !j.subtree.is_empty()
    });

    // Build covalent adjacency to classify `C_H` vs `C_P` and compute topological graph distances.
    let mut adj = vec![Vec::<usize>::new(); n_atoms];
    for &(u, v) in bonds {
        if u < n_atoms && v < n_atoms && u != v {
            if !adj[u].contains(&v) {
                adj[u].push(v);
            }
            if !adj[v].contains(&u) {
                adj[v].push(u);
            }
        }
    }

    let mut xs_types = Vec::with_capacity(n_atoms);
    for i in 0..n_atoms {
        let ad = ad_types[i].as_str();
        let is_polar_c = if matches!(ad, "C" | "A") {
            adj[i].iter().any(|&nb| !matches!(ad_types[nb].as_str(), "C" | "A"))
        } else {
            false
        };
        let is_metal = matches!(
            ad,
            "Zn" | "Mg" | "Mn" | "Ca" | "Fe" | "Cu" | "Ni" | "Co" | "Cd" | "Na" | "K" | "Li" | "Ba"
        );
        xs_types.push(ad4_to_xs(ad, is_polar_c, has_polar_h[i], is_metal)?);
    }

    // Unique XS types present in ligand -> compact grid slots.
    let mut unique_xs: Vec<XsType> = Vec::new();
    let mut atom_grid_slot = vec![0usize; n_atoms];
    for (i, &xs) in xs_types.iter().enumerate() {
        let slot = if let Some(pos) = unique_xs.iter().position(|&t| t == xs) {
            pos
        } else {
            let pos = unique_xs.len();
            unique_xs.push(xs);
            pos
        };
        atom_grid_slot[i] = slot;
    }

    // Root origin = centroid of ROOT rigid component (or whole ligand fallback).
    let mut root_sum = [0.0_f64; 3];
    let mut root_cnt = 0usize;
    for i in 0..n_atoms {
        if rigid_comp[i] == 0 {
            root_sum[0] += world_xyz[i][0];
            root_sum[1] += world_xyz[i][1];
            root_sum[2] += world_xyz[i][2];
            root_cnt += 1;
        }
    }
    if root_cnt == 0 {
        for p in &world_xyz {
            root_sum[0] += p[0];
            root_sum[1] += p[1];
            root_sum[2] += p[2];
        }
        root_cnt = n_atoms;
    }
    let init_root_world = [
        root_sum[0] / (root_cnt as f64),
        root_sum[1] / (root_cnt as f64),
        root_sum[2] / (root_cnt as f64),
    ];
    let local_xyz: Vec<[f64; 3]> = world_xyz
        .iter()
        .map(|p| [p[0] - init_root_world[0], p[1] - init_root_world[1], p[2] - init_root_world[2]])
        .collect();

    // Non-bonded intramolecular interacting pairs (Vina `interacting_pairs`: different rigid fragments
    // and graph distance >= 4 bonds, excluding 1-2, 1-3, and 1-4 pairs).
    let mut intra_pairs = Vec::new();
    let mut dist = vec![u8::MAX; n_atoms];
    let mut q = VecDeque::with_capacity(n_atoms);
    for i in 0..n_atoms {
        dist.fill(u8::MAX);
        dist[i] = 0;
        q.clear();
        q.push_back(i);
        while let Some(u) = q.pop_front() {
            let du = dist[u];
            if du >= 3 {
                continue;
            }
            for &v in &adj[u] {
                if dist[v] == u8::MAX {
                    dist[v] = du + 1;
                    q.push_back(v);
                }
            }
        }
        for j in (i + 1)..n_atoms {
            if rigid_comp[i] != rigid_comp[j] && dist[j] > 3 {
                intra_pairs.push((i, j));
            }
        }
    }

    Ok(LigandModel {
        n_atoms,
        local_xyz,
        init_root_world,
        xs_types,
        unique_xs,
        atom_grid_slot,
        joints,
        intra_pairs,
        active_torsions,
    })
}

/// Precomputed 3D trilinear affinity grids for each unique ligand XS type.
struct AffinityGrid {
    origin: [f64; 3],
    max_bound: [f64; 3],
    spacing: f64,
    inv_spacing: f64,
    dims: [usize; 3],
    /// `grids[slot]` has length `dims[0] * dims[1] * dims[2]`.
    grids: Vec<Vec<f32>>,
}

impl AffinityGrid {
    fn build(
        box_center: [f64; 3],
        box_half: [f64; 3],
        unique_xs: &[XsType],
        rec_atoms: &[ReceptorAtomTyped],
        lut: &PairLut,
    ) -> Self {
        // Use AutoDock Vina's exact 0.375 Å spacing for standard pockets, gently scaling only
        // for huge whole-receptor blind boxes so browser WASM memory stays lean (< 16 MB).
        let max_size = (box_half[0] * 2.0)
            .max(box_half[1] * 2.0)
            .max(box_half[2] * 2.0)
            .max(1.0);
        let spacing = (max_size / 76.0).clamp(0.375, 0.75);
        let inv_spacing = 1.0 / spacing;

        let origin = [
            box_center[0] - box_half[0],
            box_center[1] - box_half[1],
            box_center[2] - box_half[2],
        ];
        let nx = ((box_half[0] * 2.0 * inv_spacing).ceil() as usize + 2).max(4);
        let ny = ((box_half[1] * 2.0 * inv_spacing).ceil() as usize + 2).max(4);
        let nz = ((box_half[2] * 2.0 * inv_spacing).ceil() as usize + 2).max(4);
        let max_bound = [
            origin[0] + ((nx - 1) as f64) * spacing,
            origin[1] + ((ny - 1) as f64) * spacing,
            origin[2] + ((nz - 1) as f64) * spacing,
        ];

        let n_vox = nx * ny * nz;
        let mut grids = vec![vec![0.0_f32; n_vox]; unique_xs.len()];
        let stride_y = nz;
        let stride_x = ny * nz;

        // Inverted atom-outer loop: each receptor atom touches only voxels within CUTOFF_A.
        for ra in rec_atoms {
            let r_xs = ra.xs;
            let ix_min = (((ra.xyz[0] - CUTOFF_A - origin[0]) * inv_spacing).floor() as isize)
                .clamp(0, (nx as isize) - 1) as usize;
            let ix_max = (((ra.xyz[0] + CUTOFF_A - origin[0]) * inv_spacing).ceil() as isize)
                .clamp(0, (nx as isize) - 1) as usize;
            let iy_min = (((ra.xyz[1] - CUTOFF_A - origin[1]) * inv_spacing).floor() as isize)
                .clamp(0, (ny as isize) - 1) as usize;
            let iy_max = (((ra.xyz[1] + CUTOFF_A - origin[1]) * inv_spacing).ceil() as isize)
                .clamp(0, (ny as isize) - 1) as usize;
            let iz_min = (((ra.xyz[2] - CUTOFF_A - origin[2]) * inv_spacing).floor() as isize)
                .clamp(0, (nz as isize) - 1) as usize;
            let iz_max = (((ra.xyz[2] + CUTOFF_A - origin[2]) * inv_spacing).ceil() as isize)
                .clamp(0, (nz as isize) - 1) as usize;

            if ix_min > ix_max || iy_min > iy_max || iz_min > iz_max {
                continue;
            }

            for ix in ix_min..=ix_max {
                let dx = origin[0] + (ix as f64) * spacing - ra.xyz[0];
                let dx2 = dx * dx;
                if dx2 >= CUTOFF_SQ {
                    continue;
                }
                let base_x = ix * stride_x;
                for iy in iy_min..=iy_max {
                    let dy = origin[1] + (iy as f64) * spacing - ra.xyz[1];
                    let dxy2 = dx2 + dy * dy;
                    if dxy2 >= CUTOFF_SQ {
                        continue;
                    }
                    let base_xy = base_x + iy * stride_y;
                    for iz in iz_min..=iz_max {
                        let dz = origin[2] + (iz as f64) * spacing - ra.xyz[2];
                        let r2 = dxy2 + dz * dz;
                        if r2 >= CUTOFF_SQ {
                            continue;
                        }
                        let vox = base_xy + iz;
                        for (slot, &l_xs) in unique_xs.iter().enumerate() {
                            grids[slot][vox] += lut.eval_energy(l_xs, r_xs, r2) as f32;
                        }
                    }
                }
            }
        }

        Self {
            origin,
            max_bound,
            spacing,
            inv_spacing,
            dims: [nx, ny, nz],
            grids,
        }
    }

    /// Trilinearly interpolates grid energy and exact analytical gradient `(dE/dx, dE/dy, dE/dz)`,
    /// adding a smooth quadratic boundary penalty if `pos` leaves the GridBox.
    #[inline]
    fn sample_with_grad(&self, slot: usize, pos: [f64; 3]) -> (f64, [f64; 3]) {
        const WALL_K: f64 = 40.0;
        let mut wall_e = 0.0;
        let mut wall_g = [0.0_f64; 3];
        let mut clamped = pos;

        for ax in 0..3 {
            let lo = self.origin[ax];
            let hi = self.max_bound[ax];
            if pos[ax] < lo {
                let d = pos[ax] - lo;
                wall_e += WALL_K * d * d;
                wall_g[ax] = 2.0 * WALL_K * d;
                clamped[ax] = lo;
            } else if pos[ax] > hi {
                let d = pos[ax] - hi;
                wall_e += WALL_K * d * d;
                wall_g[ax] = 2.0 * WALL_K * d;
                clamped[ax] = hi;
            }
        }

        let fx_all = (clamped[0] - self.origin[0]) * self.inv_spacing;
        let fy_all = (clamped[1] - self.origin[1]) * self.inv_spacing;
        let fz_all = (clamped[2] - self.origin[2]) * self.inv_spacing;

        let ix = (fx_all.floor() as usize).min(self.dims[0] - 2);
        let iy = (fy_all.floor() as usize).min(self.dims[1] - 2);
        let iz = (fz_all.floor() as usize).min(self.dims[2] - 2);

        let tx = (fx_all - (ix as f64)).clamp(0.0, 1.0);
        let ty = (fy_all - (iy as f64)).clamp(0.0, 1.0);
        let tz = (fz_all - (iz as f64)).clamp(0.0, 1.0);
        let omx = 1.0 - tx;
        let omy = 1.0 - ty;
        let omz = 1.0 - tz;

        let g = &self.grids[slot];
        let sy = self.dims[2];
        let sx = self.dims[1] * sy;
        let b000 = ix * sx + iy * sy + iz;
        let c000 = f64::from(g[b000]);
        let c001 = f64::from(g[b000 + 1]);
        let c010 = f64::from(g[b000 + sy]);
        let c011 = f64::from(g[b000 + sy + 1]);
        let c100 = f64::from(g[b000 + sx]);
        let c101 = f64::from(g[b000 + sx + 1]);
        let c110 = f64::from(g[b000 + sx + sy]);
        let c111 = f64::from(g[b000 + sx + sy + 1]);

        let c00 = c000 * omz + c001 * tz;
        let c01 = c010 * omz + c011 * tz;
        let c10 = c100 * omz + c101 * tz;
        let c11 = c110 * omz + c111 * tz;

        let c0 = c00 * omy + c01 * ty;
        let c1 = c10 * omy + c11 * ty;
        let val = c0 * omx + c1 * tx;

        let gx = (c1 - c0) * self.inv_spacing;
        let gy = ((c01 - c00) * omx + (c11 - c10) * tx) * self.inv_spacing;
        let gz = (((c001 - c000) * omy + (c011 - c010) * ty) * omx
            + ((c101 - c100) * omy + (c111 - c110) * ty) * tx)
            * self.inv_spacing;

        // When outside box along axis `ax`, grid clamp holds coordinate constant so grid grad on that axis is 0.
        let out_g = [
            if wall_g[0] != 0.0 { wall_g[0] } else { gx },
            if wall_g[1] != 0.0 { wall_g[1] } else { gy },
            if wall_g[2] != 0.0 { wall_g[2] } else { gz },
        ];
        (val + wall_e, out_g)
    }
}

// ── Vector, Quaternion & Rodrigues Kinematics ────────────────────────────────────────────────────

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
fn quat_normalize(q: [f64; 4]) -> [f64; 4] {
    let n = (q[0] * q[0] + q[1] * q[1] + q[2] * q[2] + q[3] * q[3]).sqrt();
    if n < 1e-12 {
        [1.0, 0.0, 0.0, 0.0]
    } else {
        let inv = 1.0 / n;
        [q[0] * inv, q[1] * inv, q[2] * inv, q[3] * inv]
    }
}

#[inline]
fn quat_mul(a: [f64; 4], b: [f64; 4]) -> [f64; 4] {
    [
        a[0] * b[0] - a[1] * b[1] - a[2] * b[2] - a[3] * b[3],
        a[0] * b[1] + a[1] * b[0] + a[2] * b[3] - a[3] * b[2],
        a[0] * b[2] - a[1] * b[3] + a[2] * b[0] + a[3] * b[1],
        a[0] * b[3] + a[1] * b[2] - a[2] * b[1] + a[3] * b[0],
    ]
}

#[inline]
fn quat_from_rotvec(w: [f64; 3]) -> [f64; 4] {
    let theta2 = w[0] * w[0] + w[1] * w[1] + w[2] * w[2];
    if theta2 < 1e-16 {
        return quat_normalize([1.0, 0.5 * w[0], 0.5 * w[1], 0.5 * w[2]]);
    }
    let theta = theta2.sqrt();
    let half = 0.5 * theta;
    let s = half.sin() / theta;
    [half.cos(), w[0] * s, w[1] * s, w[2] * s]
}

#[inline]
fn quat_rotate(q: [f64; 4], v: [f64; 3]) -> [f64; 3] {
    let qv = [q[1], q[2], q[3]];
    let t = cross3(qv, v);
    let t2 = [2.0 * t[0], 2.0 * t[1], 2.0 * t[2]];
    let c = cross3(qv, t2);
    [
        v[0] + q[0] * t2[0] + c[0],
        v[1] + q[0] * t2[1] + c[1],
        v[2] + q[0] * t2[2] + c[2],
    ]
}

#[inline]
fn rotate_around_axis(v: [f64; 3], axis: [f64; 3], cos_a: f64, sin_a: f64) -> [f64; 3] {
    let c = cross3(axis, v);
    let d = dot3(axis, v) * (1.0 - cos_a);
    [
        v[0] * cos_a + c[0] * sin_a + axis[0] * d,
        v[1] * cos_a + c[1] * sin_a + axis[1] * d,
        v[2] * cos_a + c[2] * sin_a + axis[2] * d,
    ]
}

#[derive(Debug, Clone)]
struct PoseState {
    t: [f64; 3],
    q: [f64; 4], // unit quaternion (w, x, y, z)
    torsions: Vec<f64>,
}

impl PoseState {
    fn step(&self, dir: &[f64], alpha: f64) -> Self {
        let t = [
            self.t[0] + alpha * dir[0],
            self.t[1] + alpha * dir[1],
            self.t[2] + alpha * dir[2],
        ];
        let dq = quat_from_rotvec([alpha * dir[3], alpha * dir[4], alpha * dir[5]]);
        let q = quat_normalize(quat_mul(dq, self.q));
        let mut torsions = Vec::with_capacity(self.torsions.len());
        for (k, &ang) in self.torsions.iter().enumerate() {
            let mut next = ang + alpha * dir[6 + k];
            // Wrap gently to [-pi, pi]
            if next > std::f64::consts::PI || next < -std::f64::consts::PI {
                next = (next + std::f64::consts::PI).rem_euclid(std::f64::consts::TAU)
                    - std::f64::consts::PI;
            }
            torsions.push(next);
        }
        Self { t, q, torsions }
    }
}

/// Forward kinematics: writes world coordinates into `out_pos` (`len == ligand.n_atoms`).
fn apply_pose_world(ligand: &LigandModel, state: &PoseState, out_pos: &mut [[f64; 3]]) {
    out_pos.copy_from_slice(&ligand.local_xyz);
    // 1) Apply rotatable bond torsions in topological parent-to-child order in local frame.
    for (k, joint) in ligand.joints.iter().enumerate() {
        let ang = state.torsions[k];
        if ang.abs() < 1e-12 {
            continue;
        }
        let pivot = out_pos[joint.parent_idx];
        let child = out_pos[joint.child_idx];
        let ax = [child[0] - pivot[0], child[1] - pivot[1], child[2] - pivot[2]];
        let len = (ax[0] * ax[0] + ax[1] * ax[1] + ax[2] * ax[2]).sqrt();
        if len < 1e-8 {
            continue;
        }
        let u = [ax[0] / len, ax[1] / len, ax[2] / len];
        let (sin_a, cos_a) = ang.sin_cos();
        for &atom_idx in &joint.subtree {
            let rel = [
                out_pos[atom_idx][0] - pivot[0],
                out_pos[atom_idx][1] - pivot[1],
                out_pos[atom_idx][2] - pivot[2],
            ];
            let rot = rotate_around_axis(rel, u, cos_a, sin_a);
            out_pos[atom_idx] = [pivot[0] + rot[0], pivot[1] + rot[1], pivot[2] + rot[2]];
        }
    }
    // 2) Apply global root rotation `q` and translation `t`.
    for p in out_pos.iter_mut() {
        let r = quat_rotate(state.q, *p);
        *p = [r[0] + state.t[0], r[1] + state.t[1], r[2] + state.t[2]];
    }
}

/// Projects per-atom Cartesian gradients `atom_g[i] = dE/dpos[i]` into generalized tangent-space
/// gradient `grad = (dE/dt[3], dE/dw[3], dE/dtheta[K])`.
fn backprop_atom_grads(
    ligand: &LigandModel,
    state: &PoseState,
    pos: &[[f64; 3]],
    atom_g: &[[f64; 3]],
    grad_out: &mut [f64],
) {
    let mut gt = [0.0_f64; 3];
    let mut gw = [0.0_f64; 3];
    for i in 0..ligand.n_atoms {
        let g = atom_g[i];
        gt[0] += g[0];
        gt[1] += g[1];
        gt[2] += g[2];
        let r = [pos[i][0] - state.t[0], pos[i][1] - state.t[1], pos[i][2] - state.t[2]];
        let c = cross3(r, g);
        gw[0] += c[0];
        gw[1] += c[1];
        gw[2] += c[2];
    }
    grad_out[0] = gt[0];
    grad_out[1] = gt[1];
    grad_out[2] = gt[2];
    grad_out[3] = gw[0];
    grad_out[4] = gw[1];
    grad_out[5] = gw[2];

    for (k, joint) in ligand.joints.iter().enumerate() {
        let pivot = pos[joint.parent_idx];
        let child = pos[joint.child_idx];
        let ax = [child[0] - pivot[0], child[1] - pivot[1], child[2] - pivot[2]];
        let len = (ax[0] * ax[0] + ax[1] * ax[1] + ax[2] * ax[2]).sqrt();
        if len < 1e-8 {
            grad_out[6 + k] = 0.0;
            continue;
        }
        let u = [ax[0] / len, ax[1] / len, ax[2] / len];
        let mut torque = [0.0_f64; 3];
        for &atom_idx in &joint.subtree {
            let rel = [
                pos[atom_idx][0] - pivot[0],
                pos[atom_idx][1] - pivot[1],
                pos[atom_idx][2] - pivot[2],
            ];
            let c = cross3(rel, atom_g[atom_idx]);
            torque[0] += c[0];
            torque[1] += c[1];
            torque[2] += c[2];
        }
        grad_out[6 + k] = dot3(u, torque);
    }
}

/// Evaluates fast grid intermolecular + LUT intramolecular energy and analytical gradient.
fn eval_grid_pose(
    ligand: &LigandModel,
    grid: &AffinityGrid,
    lut: &PairLut,
    state: &PoseState,
    pos_buf: &mut [[f64; 3]],
    atom_g_buf: &mut [[f64; 3]],
    grad_out: &mut [f64],
) -> f64 {
    apply_pose_world(ligand, state, pos_buf);
    let mut energy = 0.0;
    for i in 0..ligand.n_atoms {
        let (ei, gi) = grid.sample_with_grad(ligand.atom_grid_slot[i], pos_buf[i]);
        energy += ei;
        atom_g_buf[i] = gi;
    }
    for &(i, j) in &ligand.intra_pairs {
        let dx = pos_buf[i][0] - pos_buf[j][0];
        let dy = pos_buf[i][1] - pos_buf[j][1];
        let dz = pos_buf[i][2] - pos_buf[j][2];
        let r2 = dx * dx + dy * dy + dz * dz;
        if r2 < CUTOFF_SQ {
            let (ep, dor) = lut.eval_energy_and_dor(ligand.xs_types[i], ligand.xs_types[j], r2);
            energy += ep;
            let gx = dor * dx;
            let gy = dor * dy;
            let gz = dor * dz;
            atom_g_buf[i][0] += gx;
            atom_g_buf[i][1] += gy;
            atom_g_buf[i][2] += gz;
            atom_g_buf[j][0] -= gx;
            atom_g_buf[j][1] -= gy;
            atom_g_buf[j][2] -= gz;
        }
    }
    backprop_atom_grads(ligand, state, pos_buf, atom_g_buf, grad_out);
    energy
}

/// Evaluates exact continuous (non-grid) analytical intermolecular + intramolecular energy & gradient.
#[allow(clippy::too_many_arguments)]
fn eval_exact_pose(
    ligand: &LigandModel,
    rec_atoms: &[ReceptorAtomTyped],
    mode: VinaScoringMode,
    box_origin: [f64; 3],
    box_max: [f64; 3],
    state: &PoseState,
    pos_buf: &mut [[f64; 3]],
    atom_g_buf: &mut [[f64; 3]],
    grad_out: &mut [f64],
) -> (f64, f64) {
    const WALL_K: f64 = 40.0;
    apply_pose_world(ligand, state, pos_buf);
    for g in atom_g_buf.iter_mut() {
        *g = [0.0; 3];
    }

    let mut e_inter = 0.0;
    let mut e_wall = 0.0;
    for i in 0..ligand.n_atoms {
        let p = pos_buf[i];
        let l_xs = ligand.xs_types[i];
        for ax in 0..3 {
            if p[ax] < box_origin[ax] {
                let d = p[ax] - box_origin[ax];
                e_wall += WALL_K * d * d;
                atom_g_buf[i][ax] += 2.0 * WALL_K * d;
            } else if p[ax] > box_max[ax] {
                let d = p[ax] - box_max[ax];
                e_wall += WALL_K * d * d;
                atom_g_buf[i][ax] += 2.0 * WALL_K * d;
            }
        }
        for ra in rec_atoms {
            let dx = p[0] - ra.xyz[0];
            if dx.abs() >= CUTOFF_A {
                continue;
            }
            let dy = p[1] - ra.xyz[1];
            if dy.abs() >= CUTOFF_A {
                continue;
            }
            let dz = p[2] - ra.xyz[2];
            let r2 = dx * dx + dy * dy + dz * dz;
            if r2 < CUTOFF_SQ {
                let r = r2.sqrt().max(1e-4);
                let (ep, de) = eval_pair_exact(mode, l_xs, ra.xs, r);
                e_inter += ep;
                let dor = de / r;
                atom_g_buf[i][0] += dor * dx;
                atom_g_buf[i][1] += dor * dy;
                atom_g_buf[i][2] += dor * dz;
            }
        }
    }

    let mut e_intra = 0.0;
    for &(i, j) in &ligand.intra_pairs {
        let dx = pos_buf[i][0] - pos_buf[j][0];
        let dy = pos_buf[i][1] - pos_buf[j][1];
        let dz = pos_buf[i][2] - pos_buf[j][2];
        let r2 = dx * dx + dy * dy + dz * dz;
        if r2 < CUTOFF_SQ {
            let r = r2.sqrt().max(1e-4);
            let (ep, de) = eval_pair_exact(mode, ligand.xs_types[i], ligand.xs_types[j], r);
            e_intra += ep;
            let dor = de / r;
            let gx = dor * dx;
            let gy = dor * dy;
            let gz = dor * dz;
            atom_g_buf[i][0] += gx;
            atom_g_buf[i][1] += gy;
            atom_g_buf[i][2] += gz;
            atom_g_buf[j][0] -= gx;
            atom_g_buf[j][1] -= gy;
            atom_g_buf[j][2] -= gz;
        }
    }

    backprop_atom_grads(ligand, state, pos_buf, atom_g_buf, grad_out);
    (e_inter + e_wall, e_intra)
}

/// Evaluates exact continuous Vina/Vinardo energy `(e_inter, e_intra)` for arbitrary world coordinates.
fn score_world_coords_exact(
    ligand: &LigandModel,
    rec_atoms: &[ReceptorAtomTyped],
    mode: VinaScoringMode,
    pos: &[[f64; 3]],
) -> (f64, f64) {
    let mut e_inter = 0.0;
    for (i, p) in pos.iter().enumerate() {
        let l_xs = ligand.xs_types[i];
        for ra in rec_atoms {
            let dx = p[0] - ra.xyz[0];
            if dx.abs() >= CUTOFF_A {
                continue;
            }
            let dy = p[1] - ra.xyz[1];
            if dy.abs() >= CUTOFF_A {
                continue;
            }
            let dz = p[2] - ra.xyz[2];
            let r2 = dx * dx + dy * dy + dz * dz;
            if r2 < CUTOFF_SQ {
                let r = r2.sqrt().max(1e-4);
                let (ep, _) = eval_pair_exact(mode, l_xs, ra.xs, r);
                e_inter += ep;
            }
        }
    }
    let mut e_intra = 0.0;
    for &(i, j) in &ligand.intra_pairs {
        let dx = pos[i][0] - pos[j][0];
        let dy = pos[i][1] - pos[j][1];
        let dz = pos[i][2] - pos[j][2];
        let r2 = dx * dx + dy * dy + dz * dz;
        if r2 < CUTOFF_SQ {
            let r = r2.sqrt().max(1e-4);
            let (ep, _) = eval_pair_exact(mode, ligand.xs_types[i], ligand.xs_types[j], r);
            e_intra += ep;
        }
    }
    (e_inter, e_intra)
}

// ── BFGS Quasi-Newton Local Minimizer ────────────────────────────────────────────────────────────

struct BfgsWorkspace {
    dim: usize,
    pos: Vec<[f64; 3]>,
    atom_g: Vec<[f64; 3]>,
    g: Vec<f64>,
    g_new: Vec<f64>,
    p: Vec<f64>,
    s: Vec<f64>,
    y: Vec<f64>,
    hy: Vec<f64>,
    h: Vec<f64>, // dim x dim inverse Hessian
}

impl BfgsWorkspace {
    fn new(n_atoms: usize, n_torsions: usize) -> Self {
        let dim = 6 + n_torsions;
        Self {
            dim,
            pos: vec![[0.0; 3]; n_atoms],
            atom_g: vec![[0.0; 3]; n_atoms],
            g: vec![0.0; dim],
            g_new: vec![0.0; dim],
            p: vec![0.0; dim],
            s: vec![0.0; dim],
            y: vec![0.0; dim],
            hy: vec![0.0; dim],
            h: vec![0.0; dim * dim],
        }
    }

    fn reset_identity_hessian(&mut self) {
        self.h.fill(0.0);
        for i in 0..self.dim {
            self.h[i * self.dim + i] = 1.0;
        }
    }
}

fn bfgs_minimize<F>(
    state: &mut PoseState,
    ws: &mut BfgsWorkspace,
    max_iters: usize,
    mut eval_fn: F,
) -> f64
where
    F: FnMut(&PoseState, &mut [[f64; 3]], &mut [[f64; 3]], &mut [f64]) -> f64,
{
    let dim = ws.dim;
    ws.reset_identity_hessian();
    let mut f = eval_fn(state, &mut ws.pos, &mut ws.atom_g, &mut ws.g);
    if !f.is_finite() {
        return f;
    }

    for _iter in 0..max_iters {
        let g_norm2: f64 = ws.g.iter().map(|v| v * v).sum();
        if g_norm2 < 1e-7 {
            break;
        }

        // p = -H * g
        for i in 0..dim {
            let row = i * dim;
            let mut sum = 0.0;
            for j in 0..dim {
                sum += ws.h[row + j] * ws.g[j];
            }
            ws.p[i] = -sum;
        }

        // Guard against non-descent direction by resetting H = I
        let mut pg: f64 = (0..dim).map(|i| ws.p[i] * ws.g[i]).sum();
        if pg >= 0.0 || !pg.is_finite() {
            ws.reset_identity_hessian();
            for i in 0..dim {
                ws.p[i] = -ws.g[i];
            }
            pg = -g_norm2;
        }

        // Clamp step vector norm so a huge clash repulsion never jumps across the whole box.
        let p_norm: f64 = ws.p.iter().map(|v| v * v).sum::<f64>().sqrt();
        if p_norm > 4.0 {
            let scale = 4.0 / p_norm;
            for v in ws.p.iter_mut() {
                *v *= scale;
            }
            pg *= scale;
        }

        // Backtracking Armijo line search
        let mut alpha = 1.0;
        let mut accepted = None;
        for _ls in 0..10 {
            let cand = state.step(&ws.p, alpha);
            let f_new = eval_fn(&cand, &mut ws.pos, &mut ws.atom_g, &mut ws.g_new);
            if f_new.is_finite() && f_new <= f + 1e-4 * alpha * pg {
                accepted = Some((cand, f_new, alpha));
                break;
            }
            alpha *= 0.5;
        }

        let Some((cand, f_new, used_alpha)) = accepted else {
            break;
        };

        let mut sy = 0.0;
        for i in 0..dim {
            ws.s[i] = used_alpha * ws.p[i];
            ws.y[i] = ws.g_new[i] - ws.g[i];
            sy += ws.s[i] * ws.y[i];
        }

        *state = cand;
        f = f_new;
        ws.g.copy_from_slice(&ws.g_new);

        if sy > 1e-10 {
            // Standard BFGS inverse Hessian rank-2 update:
            // H_new = H + ((sy + y^T H y) / sy^2) s s^T - (1 / sy) (H y s^T + s (H y)^T)
            let mut yhy = 0.0;
            for i in 0..dim {
                let row = i * dim;
                let mut sum = 0.0;
                for j in 0..dim {
                    sum += ws.h[row + j] * ws.y[j];
                }
                ws.hy[i] = sum;
                yhy += ws.y[i] * sum;
            }
            let inv_sy = 1.0 / sy;
            let coef_ss = (sy + yhy) * inv_sy * inv_sy;
            for i in 0..dim {
                let row = i * dim;
                let si = ws.s[i];
                let hyi = ws.hy[i];
                for j in 0..dim {
                    ws.h[row + j] +=
                        coef_ss * si * ws.s[j] - inv_sy * (hyi * ws.s[j] + si * ws.hy[j]);
                }
            }
        }
    }

    f
}

// ── Deterministic SplitMix64 PRNG ────────────────────────────────────────────────────────────────

struct SplitMix64 {
    state: u64,
}

impl SplitMix64 {
    fn new(seed: u64) -> Self {
        Self {
            state: seed.wrapping_add(0x9E37_79B9_7F4A_7C15),
        }
    }

    #[inline]
    fn next_u64(&mut self) -> u64 {
        self.state = self.state.wrapping_add(0x9E37_79B9_7F4A_7C15);
        let mut z = self.state;
        z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
        z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
        z ^ (z >> 31)
    }

    #[inline]
    fn next_f64(&mut self) -> f64 {
        // Uniform in [0, 1)
        ((self.next_u64() >> 11) as f64) * (1.0 / ((1u64 << 53) as f64))
    }

    #[inline]
    fn uniform(&mut self, lo: f64, hi: f64) -> f64 {
        lo + (hi - lo) * self.next_f64()
    }

    /// Exact Shoemake uniform random unit quaternion on SO(3).
    fn random_unit_quat(&mut self) -> [f64; 4] {
        let u1 = self.next_f64();
        let u2 = self.next_f64() * std::f64::consts::TAU;
        let u3 = self.next_f64() * std::f64::consts::TAU;
        let s1 = (1.0 - u1).sqrt();
        let s2 = u1.sqrt();
        quat_normalize([s1 * u2.sin(), s1 * u2.cos(), s2 * u3.sin(), s2 * u3.cos()])
    }

    fn random_unit_vec3(&mut self) -> [f64; 3] {
        let z = self.uniform(-1.0, 1.0);
        let phi = self.uniform(0.0, std::f64::consts::TAU);
        let r = (1.0 - z * z).max(0.0).sqrt();
        [r * phi.cos(), r * phi.sin(), z]
    }
}

fn heavy_atom_rmsd(a: &[[f64; 3]], b: &[[f64; 3]]) -> f64 {
    let n = a.len().min(b.len());
    if n == 0 {
        return 0.0;
    }
    let mut sum = 0.0;
    for i in 0..n {
        let dx = a[i][0] - b[i][0];
        let dy = a[i][1] - b[i][1];
        let dz = a[i][2] - b[i][2];
        sum += dx * dx + dy * dy + dz * dz;
    }
    (sum / (n as f64)).sqrt()
}

/// Best-match lower-bound RMSD (AutoDock Vina `rmsd_lb`): average minimum same-element atom distance.
fn vina_rmsd_lb(a: &[[f64; 3]], b: &[[f64; 3]], types: &[XsType]) -> f64 {
    let n = a.len().min(b.len());
    if n == 0 {
        return 0.0;
    }
    let directed = |src: &[[f64; 3]], dst: &[[f64; 3]]| -> f64 {
        let mut sum = 0.0;
        for i in 0..n {
            let ti = types[i];
            let mut best = f64::INFINITY;
            for j in 0..n {
                if types[j] != ti {
                    continue;
                }
                let dx = src[i][0] - dst[j][0];
                let dy = src[i][1] - dst[j][1];
                let dz = src[i][2] - dst[j][2];
                let d2 = dx * dx + dy * dy + dz * dz;
                if d2 < best {
                    best = d2;
                }
            }
            if best.is_finite() {
                sum += best;
            }
        }
        (sum / (n as f64)).sqrt()
    };
    directed(a, b).max(directed(b, a))
}

#[derive(Debug, Clone)]
struct CandidateMin {
    grid_energy: f64,
    state: PoseState,
    world_pos: Vec<[f64; 3]>,
}

/// Progress snapshot emitted after each step of a chunked WASM Vina docking session.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmDockStepReport {
    pub job_id: u64,
    pub done: bool,
    pub completed_runs: u32,
    pub total_runs: u32,
    pub percent: u8,
    pub stage: String,
    pub best_kcal: Option<f32>,
    pub elapsed_ms: u64,
}

/// Initial session metadata returned by `WasmVinaSession::start`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct WasmDockStartReport {
    pub job_id: u64,
    pub total_runs: u32,
    pub atom_count: usize,
    pub torsion_count: usize,
    pub scoring: String,
    pub grid_spacing: f64,
    pub grid_ms: u64,
}

/// Live chunked docking session for step-by-step browser Web Worker execution.
pub struct WasmVinaSession {
    job_id: u64,
    spec: DockingJobSpec,
    target: ResolvedDockTarget,
    prep_audit: InputPrepAudit,
    scoring_mode: VinaScoringMode,
    ligand: LigandModel,
    rec_atoms: Vec<ReceptorAtomTyped>,
    lut: PairLut,
    grid: AffinityGrid,
    box_center: [f64; 3],
    box_half: [f64; 3],
    total_runs: u32,
    completed_runs: u32,
    mc_steps_per_run: usize,
    base_seed: u64,
    candidates: Vec<CandidateMin>,
    started_at: Instant,
    grid_ms: u64,
}

impl WasmVinaSession {
    pub fn start(core: &StudioCore, spec: DockingJobSpec, job_id: u64) -> Result<Self, CoreError> {
        let started_at = Instant::now();
        let target = resolve_single_dock_target(
            core,
            &spec.complex_id,
            spec.ligand_id.as_deref(),
            &spec.prep,
            &spec.grid_box,
        )?;
        validate_ligand_explicit_h_for_engine(
            ApexPipeline::AutoDockVina,
            &spec.prep,
            &target.mol_name,
            target.explicit_h.len(),
            &target.stereo_h_warnings,
        )?;

        let scoring_mode = VinaScoringMode::from_scoring_function(spec.scoring.scoring_function);
        let empty_h: &[[f64; 3]] = &[];
        let vina_explicit_h = if spec.prep.ligand.strip_explicit_h {
            empty_h
        } else {
            target.explicit_h.as_slice()
        };

        let lig_gen = build_vina_ligand_pdbqt(VinaLigandPdbqtInput {
            mol_name: &target.mol_name,
            atoms: &target.complex.ligand_atoms,
            prepped_atoms: &target.inputs.ligand_atoms,
            bonds: &target.inputs.ligand_bonds,
            explicit_orders: target.explicit_orders.as_deref(),
            explicit_h: vina_explicit_h,
            allow_torsions: spec.prep.ligand.allow_torsion_sampling,
            centroid: target.complex.centroid,
            prep_config: Some(&spec.prep),
        });
        if !lig_gen.unsupported_elements.is_empty() {
            return Err(CoreError::InvalidDockingConfig {
                field: "ligand".to_string(),
                reason: format!(
                    "Unsupported AD4 ligand element(s) ({}) — silent fallback typing is disabled",
                    lig_gen.unsupported_elements.join(", ")
                ),
            });
        }

        let formal_charge_sum: i32 = target
            .formal_charges
            .as_ref()
            .map(|c| c.iter().map(|&v| i32::from(v)).sum())
            .unwrap_or(0);
        let stereo_bonds_preserved = target
            .bond_stereos
            .as_ref()
            .map(|s| s.iter().filter(|&&v| v != 0).count())
            .unwrap_or(0);
        let prep_audit = InputPrepAudit {
            receptor_sha256_in: target.receptor_sha256_in.clone(),
            receptor_sha256_staged: target.receptor_sha256_in.clone(),
            receptor_atoms_in: target.receptor_atoms_in,
            receptor_atoms_staged: target.inputs.receptor_atoms.len(),
            receptor_explicit_h_stripped: target.receptor_explicit_h_stripped,
            ligand_sha256_in: target.ligand_sha256_in.clone(),
            ligand_sha256_staged: sha256_hex(lig_gen.pdbqt_text.as_bytes()),
            ligand_atoms_in: target.ligand_atoms_in,
            ligand_heavy_atoms_in: target.ligand_heavy_atoms_in,
            ligand_atoms_staged: target.complex.ligand_atoms.len(),
            ligand_bonds_staged: target.inputs.ligand_bonds.len(),
            ligand_stereo_bonds_preserved: stereo_bonds_preserved,
            ligand_formal_charge_sum: formal_charge_sum,
            ligand_dim_tag: target
                .source_dim_code
                .clone()
                .unwrap_or_else(|| "3D".to_string()),
            coordinate_mode: target.coordinate_mode,
            coordinate_frame: target.coordinate_frame.clone(),
            translation_vector_angstrom: target.translation_vector_angstrom,
            explicit_h_in: target.explicit_h.len(),
            explicit_h_stripped: spec.prep.ligand.strip_explicit_h && !target.explicit_h.is_empty(),
            lossy_stereo_h_stripped: spec.prep.ligand.strip_explicit_h
                && !target.stereo_h_warnings.is_empty()
                && spec.prep.ligand.allow_lossy_stereo_h_strip,
            affected_stereo_bonds: target
                .stereo_h_warnings
                .iter()
                .map(|w| format!("{}: {}", w.bond_label, w.detail))
                .collect(),
            het_group_decisions: target.inputs.prep_report.het_group_decisions.clone(),
        };

        let ligand = build_ligand_model_from_pdbqt(
            &lig_gen.pdbqt_text,
            &lig_gen.heavy_index_order,
            &target.inputs.ligand_bonds,
            target.complex.ligand_atoms.len(),
            lig_gen.active_torsions,
        )?;

        let box_center = [
            f64::from(spec.grid_box.center[0]),
            f64::from(spec.grid_box.center[1]),
            f64::from(spec.grid_box.center[2]),
        ];
        let box_half = [
            (f64::from(spec.grid_box.size[0]) * 0.5).max(3.0),
            (f64::from(spec.grid_box.size[1]) * 0.5).max(3.0),
            (f64::from(spec.grid_box.size[2]) * 0.5).max(3.0),
        ];

        let rec_atoms = build_typed_receptor_atoms(
            &target.inputs.receptor_atoms,
            target.complex.centroid,
            box_center,
            box_half,
        )?;
        let lut = PairLut::build(scoring_mode);
        let grid = AffinityGrid::build(box_center, box_half, &ligand.unique_xs, &rec_atoms, &lut);
        let grid_ms = started_at.elapsed().as_millis() as u64;

        let total_runs = spec.exhaustiveness.clamp(1, 32);
        // Vina-inspired MC step budget scaled by movable degrees of freedom (`6 + K` & atom count)
        let mc_steps_per_run = (ligand.n_atoms * 3 + ligand.joints.len() * 14 + 48).clamp(64, 220);
        let base_seed = if spec.seed == 0 { 42 } else { spec.seed };

        Ok(Self {
            job_id,
            spec,
            target,
            prep_audit,
            scoring_mode,
            ligand,
            rec_atoms,
            lut,
            grid,
            box_center,
            box_half,
            total_runs,
            completed_runs: 0,
            mc_steps_per_run,
            base_seed,
            candidates: Vec::new(),
            started_at,
            grid_ms,
        })
    }

    pub fn start_report(&self) -> WasmDockStartReport {
        WasmDockStartReport {
            job_id: self.job_id,
            total_runs: self.total_runs,
            atom_count: self.ligand.n_atoms,
            torsion_count: self.ligand.joints.len(),
            scoring: self.scoring_mode.cli_name().to_string(),
            grid_spacing: self.grid.spacing,
            grid_ms: self.grid_ms,
        }
    }

    /// Executes exactly 1 independent Monte Carlo + analytical BFGS search trajectory.
    pub fn step_one_run(&mut self) -> WasmDockStepReport {
        if self.completed_runs < self.total_runs {
            let run_idx = self.completed_runs;
            let mut rng = SplitMix64::new(
                self.base_seed
                    .wrapping_mul(0xD1B5_4A32_D192_ED03)
                    .wrapping_add(u64::from(run_idx).wrapping_mul(0x9E37_79B9_7F4A_7C15))
                    .wrapping_add(1),
            );
            let mut ws = BfgsWorkspace::new(self.ligand.n_atoms, self.ligand.joints.len());
            let bfgs_iters = (6 + self.ligand.joints.len()) * 6;
            let bfgs_iters = bfgs_iters.clamp(36, 120);

            // Random blind initialization inside the GridBox (zero crystal cheating!)
            let mut cur = PoseState {
                t: [
                    rng.uniform(
                        self.box_center[0] - self.box_half[0] * 0.85,
                        self.box_center[0] + self.box_half[0] * 0.85,
                    ),
                    rng.uniform(
                        self.box_center[1] - self.box_half[1] * 0.85,
                        self.box_center[1] + self.box_half[1] * 0.85,
                    ),
                    rng.uniform(
                        self.box_center[2] - self.box_half[2] * 0.85,
                        self.box_center[2] + self.box_half[2] * 0.85,
                    ),
                ],
                q: rng.random_unit_quat(),
                torsions: (0..self.ligand.joints.len())
                    .map(|_| rng.uniform(-std::f64::consts::PI, std::f64::consts::PI))
                    .collect(),
            };

            let ligand = &self.ligand;
            let grid = &self.grid;
            let lut = &self.lut;
            let candidates = &mut self.candidates;
            let mut cur_e = bfgs_minimize(&mut cur, &mut ws, bfgs_iters, |st, pos, ag, g| {
                eval_grid_pose(ligand, grid, lut, st, pos, ag, g)
            });

            Self::record_candidate_into(candidates, cur_e, &cur, &ws.pos);

            let n_dof_choices = 2 + ligand.joints.len();
            const METROPOLIS_T: f64 = 1.2;

            for _step in 0..self.mc_steps_per_run {
                let mut cand = cur.clone();
                let pick = (rng.next_u64() as usize) % n_dof_choices;
                if pick == 0 {
                    // Random translation perturbation (±2.0 Å, AutoDock Vina default amplitude)
                    cand.t[0] = (cand.t[0] + rng.uniform(-2.0, 2.0))
                        .clamp(self.box_center[0] - self.box_half[0], self.box_center[0] + self.box_half[0]);
                    cand.t[1] = (cand.t[1] + rng.uniform(-2.0, 2.0))
                        .clamp(self.box_center[1] - self.box_half[1], self.box_center[1] + self.box_half[1]);
                    cand.t[2] = (cand.t[2] + rng.uniform(-2.0, 2.0))
                        .clamp(self.box_center[2] - self.box_half[2], self.box_center[2] + self.box_half[2]);
                } else if pick == 1 {
                    // Random SO(3) orientation perturbation (up to ±1.0 rad around random axis)
                    let axis = rng.random_unit_vec3();
                    let angle = rng.uniform(-1.0, 1.0);
                    let dq = quat_from_rotvec([axis[0] * angle, axis[1] * angle, axis[2] * angle]);
                    cand.q = quat_normalize(quat_mul(dq, cand.q));
                } else {
                    // Random torsion angle reset in [-pi, pi] (Vina standard mutation)
                    let k = pick - 2;
                    cand.torsions[k] = rng.uniform(-std::f64::consts::PI, std::f64::consts::PI);
                }

                let cand_e = bfgs_minimize(&mut cand, &mut ws, bfgs_iters, |st, pos, ag, g| {
                    eval_grid_pose(ligand, grid, lut, st, pos, ag, g)
                });

                let accept = if cand_e <= cur_e {
                    true
                } else {
                    let delta = cand_e - cur_e;
                    delta < 20.0 && rng.next_f64() < (-delta / METROPOLIS_T).exp()
                };

                if accept {
                    cur = cand;
                    cur_e = cand_e;
                    Self::record_candidate_into(candidates, cur_e, &cur, &ws.pos);
                }
            }

            self.completed_runs += 1;
        }

        let best_kcal = self.candidates.first().map(|c| {
            let norm = 1.0 + self.scoring_mode.w_rot() * (self.ligand.active_torsions as f64);
            (c.grid_energy / norm) as f32
        });
        let pct = 10 + ((self.completed_runs as f64 / self.total_runs.max(1) as f64) * 78.0).round() as u8;
        WasmDockStepReport {
            job_id: self.job_id,
            done: self.completed_runs >= self.total_runs,
            completed_runs: self.completed_runs,
            total_runs: self.total_runs,
            percent: pct.min(89),
            stage: format!(
                "Vina WASM search {}/{} ({})",
                self.completed_runs,
                self.total_runs,
                self.scoring_mode.cli_name()
            ),
            best_kcal,
            elapsed_ms: self.started_at.elapsed().as_millis() as u64,
        }
    }

    fn record_candidate_into(
        candidates: &mut Vec<CandidateMin>,
        grid_energy: f64,
        state: &PoseState,
        world_pos: &[[f64; 3]],
    ) {
        if !grid_energy.is_finite() {
            return;
        }
        const MAX_POOL: usize = 48;
        const CLUSTER_RMSD: f64 = 1.25;

        // Replace an existing close-RMSD cluster member if we found a lower-energy pose.
        for existing in candidates.iter_mut() {
            if heavy_atom_rmsd(&existing.world_pos, world_pos) < CLUSTER_RMSD {
                if grid_energy < existing.grid_energy {
                    existing.grid_energy = grid_energy;
                    existing.state = state.clone();
                    existing.world_pos.copy_from_slice(world_pos);
                    candidates.sort_by(|a, b| a.grid_energy.total_cmp(&b.grid_energy));
                }
                return;
            }
        }
        if candidates.len() < MAX_POOL
            || candidates
                .last()
                .is_some_and(|worst| grid_energy < worst.grid_energy)
        {
            candidates.push(CandidateMin {
                grid_energy,
                state: state.clone(),
                world_pos: world_pos.to_vec(),
            });
            candidates.sort_by(|a, b| a.grid_energy.total_cmp(&b.grid_energy));
            if candidates.len() > MAX_POOL {
                candidates.truncate(MAX_POOL);
            }
        }
    }

    /// Clusters collected minima, runs exact off-grid continuous analytical BFGS polish,
    /// computes interactions/RMSD/artifacts, and returns a full [`DockingJobResult`].
    pub fn finish(mut self) -> Result<DockingJobResult, CoreError> {
        let num_modes = if self.spec.export_all_poses {
            20usize
        } else {
            (self.spec.num_modes as usize).clamp(1, 20)
        };
        let polish_count = (num_modes * 2).min(self.candidates.len()).max(1);
        let box_origin = [
            self.box_center[0] - self.box_half[0],
            self.box_center[1] - self.box_half[1],
            self.box_center[2] - self.box_half[2],
        ];
        let box_max = [
            self.box_center[0] + self.box_half[0],
            self.box_center[1] + self.box_half[1],
            self.box_center[2] + self.box_half[2],
        ];

        struct PolishedPose {
            e_inter: f64,
            e_intra: f64,
            world_pos: Vec<[f64; 3]>,
        }

        let mut ws = BfgsWorkspace::new(self.ligand.n_atoms, self.ligand.joints.len());
        let polish_iters = ((6 + self.ligand.joints.len()) * 8).clamp(48, 160);
        let mut polished = Vec::with_capacity(polish_count);

        for cand in self.candidates.iter_mut().take(polish_count) {
            let ligand = &self.ligand;
            let rec = &self.rec_atoms;
            let mode = self.scoring_mode;
            let mut st = cand.state.clone();
            bfgs_minimize(&mut st, &mut ws, polish_iters, |s, pos, ag, g| {
                let (ei, eintra) =
                    eval_exact_pose(ligand, rec, mode, box_origin, box_max, s, pos, ag, g);
                ei + eintra
            });
            apply_pose_world(ligand, &st, &mut ws.pos);
            let (e_inter, e_intra) = score_world_coords_exact(ligand, rec, mode, &ws.pos);
            polished.push(PolishedPose {
                e_inter,
                e_intra,
                world_pos: ws.pos.clone(),
            });
        }

        // Vina intramolecular reference: minimum internal energy among polished poses.
        let min_e_intra = polished
            .iter()
            .map(|p| p.e_intra)
            .fold(f64::INFINITY, f64::min);
        let min_e_intra = if min_e_intra.is_finite() { min_e_intra } else { 0.0 };
        let norm_div = 1.0 + self.scoring_mode.w_rot() * (self.ligand.active_torsions as f64);

        let mut scored: Vec<(f64, PolishedPose)> = polished
            .into_iter()
            .map(|p| {
                let dg = (p.e_inter + (p.e_intra - min_e_intra).max(0.0)) / norm_div;
                (dg, p)
            })
            .collect();
        scored.sort_by(|a, b| a.0.total_cmp(&b.0));

        // Deduplicate final polished poses by 1.25 Å RMSD & Vina energy_range (default 3.0 kcal/mol,
        // relaxing slightly only if fewer than 3 distinct modes exist).
        let best_dg = scored.first().map(|(dg, _)| *dg).unwrap_or(0.0);
        let mut kept: Vec<(f64, PolishedPose)> = Vec::with_capacity(num_modes);
        for (dg, p) in scored {
            if kept.len() >= num_modes {
                break;
            }
            if kept.len() >= 3 && (dg - best_dg) > 4.0 {
                break;
            }
            if kept
                .iter()
                .any(|(_, k)| heavy_atom_rmsd(&k.world_pos, &p.world_pos) < 1.25)
            {
                continue;
            }
            kept.push((dg, p));
        }

        let scoring_arg = self.scoring_mode.cli_name();
        let centroid = self.target.complex.centroid;
        let is_redocking = self
            .spec
            .ligand_id
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .is_none()
            && !self.target.complex.ligand_atoms.is_empty();
        let crystal_coords = is_redocking
            .then(|| crate::extract_centered_ligand_coords(&self.target.complex.ligand_atoms));

        let n_heavy = self.target.complex.ligand_atoms.len().max(1) as f32;
        let top_world = kept.first().map(|(_, p)| p.world_pos.clone());
        let mut poses = Vec::with_capacity(kept.len());

        for (idx, (dg, p)) in kept.into_iter().enumerate() {
            let mut coords_centered = Vec::with_capacity(p.world_pos.len() * 3);
            for xyz in &p.world_pos {
                coords_centered.push((xyz[0] - centroid[0]) as f32);
                coords_centered.push((xyz[1] - centroid[1]) as f32);
                coords_centered.push((xyz[2] - centroid[2]) as f32);
            }
            let (rmsd_lb, rmsd_ub) = if idx == 0 {
                (0.0_f32, 0.0_f32)
            } else if let Some(ref ref_pos) = top_world {
                (
                    vina_rmsd_lb(ref_pos, &p.world_pos, &self.ligand.xs_types) as f32,
                    heavy_atom_rmsd(ref_pos, &p.world_pos) as f32,
                )
            } else {
                (0.0, 0.0)
            };

            let hbond_count = analyze_interactions_on_parsed(
                &self.target.complex,
                &self.target.metals,
                Some(&coords_centered),
            )
            .iter()
            .filter(|r| r.kind == InteractionKind::HydrogenBond)
            .count();

            let affinity_kcal = ((dg * 1000.0).round() / 1000.0) as f32;
            let ligand_efficiency = (((-affinity_kcal) / n_heavy) * 1000.0).round() / 1000.0;
            let (crystal_rmsd_angstrom, crystal_rmsd_raw_angstrom) =
                if let Some(ref c_coords) = crystal_coords {
                    let (sym, raw) = crate::compute_crystal_redocking_rmsd(
                        c_coords,
                        &coords_centered,
                        &self.target.complex.ligand_atoms,
                        &self.target.inputs.ligand_bonds,
                    );
                    (Some(sym), Some(raw))
                } else {
                    (None, None)
                };

            let pose_trust = Some(crate::pose_trust::evaluate_pose_trust(
                &self.target.inputs.receptor_atoms,
                &self.target.complex.ligand_atoms,
                &self.target.inputs.ligand_bonds,
                self.target.explicit_orders.as_deref(),
                &coords_centered,
            ));

            poses.push(DockingPoseRow {
                pose_id: (idx as u32) + 1,
                affinity_kcal,
                rmsd_lb,
                rmsd_ub,
                ligand_efficiency,
                hbond_count,
                coords_centered,
                source_engine: format!("{scoring_arg}_wasm"),
                engine_rank: (idx as u32) + 1,
                consensus_score: affinity_kcal,
                cnn_rank: None,
                cnn_score: None,
                cnn_affinity_pk: None,
                native_score: Some(affinity_kcal),
                pool_index: None,
                model_scores: None,
                model_affinities_pk: None,
                breakdown: Some(ScoreBreakdown::default()),
                crystal_rmsd_angstrom,
                crystal_rmsd_raw_angstrom,
                is_redock_success: crystal_rmsd_angstrom.map(|r| r < 2.0),
                pose_trust,
                ..Default::default()
            });
        }

        let best_crystal_rmsd_angstrom = poses
            .iter()
            .filter_map(|p| p.crystal_rmsd_angstrom)
            .reduce(f32::min);
        let crystal_ligand_res = is_redocking.then(|| self.target.complex.summary.ligand_res.clone());

        // Pure in-memory multi-pose SDF (zero disk I/O!)
        let orders = match self.target.explicit_orders.as_deref() {
            Some(raw) if raw.len() == self.target.inputs.ligand_bonds.len() && !raw.is_empty() => {
                kekulize_bond_orders(
                    &self.target.complex.ligand_atoms,
                    &self.target.inputs.ligand_bonds,
                    raw,
                )
            }
            _ => infer_kekule_bond_orders_from_3d(
                &self.target.complex.ligand_atoms,
                &self.target.inputs.ligand_bonds,
            ),
        };
        let mut sdf_text = String::new();
        for p in &poses {
            let tags = vec![
                ("VINA_SCORE", format!("{:.3}", p.affinity_kcal)),
                ("VINA_RMSD_LB", format!("{:.3}", p.rmsd_lb)),
                ("VINA_RMSD_UB", format!("{:.3}", p.rmsd_ub)),
                ("SOURCE_ENGINE", format!("{scoring_arg}_wasm")),
            ];
            sdf_text.push_str(&format_single_sdf_record(
                &self.target.mol_name,
                &self.target.complex.ligand_atoms,
                &self.target.inputs.ligand_bonds,
                &orders,
                centroid,
                Some(&p.coords_centered),
                &tags,
            ));
        }

        let config_txt = format_vina_config_txt(
            &self.spec.grid_box,
            scoring_arg,
            self.total_runs,
            num_modes as u32,
            1,
            self.base_seed,
        );

        let mut results_csv = if is_redocking {
            String::from(
                "pose_id,source_engine,affinity_kcal,rmsd_lb,rmsd_ub,crystal_rmsd,ligand_efficiency,hbond_count\n",
            )
        } else {
            String::from(
                "pose_id,source_engine,affinity_kcal,rmsd_lb,rmsd_ub,ligand_efficiency,hbond_count\n",
            )
        };
        let mut results_txt = format!(
            "# KITE Studio Pure-Rust WASM AutoDock Vina Docking Results\n# Engine: KITE Pure-Rust Vina WASM ({scoring_arg})\n# Exhaustiveness: {} | Seed: {} | Torsions: {}\n\n",
            self.total_runs, self.base_seed, self.ligand.active_torsions
        );
        for p in &poses {
            if let Some(cry_rmsd) = p.crystal_rmsd_angstrom {
                results_csv.push_str(&format!(
                    "{},{}_wasm,{:.3},{:.3},{:.3},{:.3},{:.3},{}\n",
                    p.pose_id,
                    scoring_arg,
                    p.affinity_kcal,
                    p.rmsd_lb,
                    p.rmsd_ub,
                    cry_rmsd,
                    p.ligand_efficiency,
                    p.hbond_count
                ));
                results_txt.push_str(&format!(
                    "Mode {:>2}: {:>7.3} kcal/mol  rmsd_lb={:.3}  rmsd_ub={:.3}  crystal_rmsd={:.3}  LE={:.3}  HB={}\n",
                    p.pose_id, p.affinity_kcal, p.rmsd_lb, p.rmsd_ub, cry_rmsd, p.ligand_efficiency, p.hbond_count
                ));
            } else {
                results_csv.push_str(&format!(
                    "{},{}_wasm,{:.3},{:.3},{:.3},{:.3},{}\n",
                    p.pose_id,
                    scoring_arg,
                    p.affinity_kcal,
                    p.rmsd_lb,
                    p.rmsd_ub,
                    p.ligand_efficiency,
                    p.hbond_count
                ));
                results_txt.push_str(&format!(
                    "Mode {:>2}: {:>7.3} kcal/mol  rmsd_lb={:.3}  rmsd_ub={:.3}  LE={:.3}  HB={}\n",
                    p.pose_id, p.affinity_kcal, p.rmsd_lb, p.rmsd_ub, p.ligand_efficiency, p.hbond_count
                ));
            }
        }

        let cites = vina_citations(scoring_arg);
        let citations_txt = cites
            .iter()
            .map(|c| format!("[{}] {}", c.component, c.text))
            .collect::<Vec<_>>()
            .join("\n\n");
        let complex_top1_pdb = poses.first().map(|top| {
            build_vina_top1_complex_pdb(
                &self.target.complex,
                &self.target.inputs,
                top,
                &self.target.mol_name,
            )
        });

        let elapsed_ms = self.started_at.elapsed().as_millis() as u64;
        let pool_size = poses.len();
        let run_id = (fnv1a32(self.target.complex.summary.id.as_bytes()) & 0x7fff_ffff).max(1);
        let run_json = serde_json::to_string_pretty(&serde_json::json!({
            "engine": format!("{scoring_arg}_wasm"),
            "binary_version": "KITE Pure-Rust Vina WASM (v1.0)",
            "exhaustiveness": self.total_runs,
            "cpu_workers": 1,
            "seed": self.base_seed,
            "pose_count": pool_size,
            "grid_spacing_angstrom": self.grid.spacing,
            "elapsed_seconds": (elapsed_ms as f64) / 1000.0,
        }))
        .ok();

        let mut pool_counts = BTreeMap::new();
        pool_counts.insert(format!("{scoring_arg}_wasm"), pool_size);

        Ok(DockingJobResult {
            run_id,
            complex_id: self.target.complex.summary.id,
            ligand_id: self.spec.ligand_id.clone(),
            engine_mode: format!("vina_wasm:{scoring_arg}"),
            pipeline: ApexPipeline::AutoDockVina,
            grid_box: self.spec.grid_box.clone(),
            ligand_centroid: [centroid[0] as f32, centroid[1] as f32, centroid[2] as f32],
            poses,
            profile: self.spec.profile,
            scoring_function: self.scoring_mode.scoring_function(),
            compute_backend: format!("wasm (Pure-Rust {scoring_arg})"),
            binary_path: "browser://kite_wasm.wasm".to_string(),
            binary_version: format!("KITE Pure-Rust Vina WASM ({scoring_arg})"),
            cnn_device: "wasm".to_string(),
            cuda_fallback_reason: None,
            cpu_workers: Some(1),
            ligand_torsions: Some(self.ligand.active_torsions),
            seed: self.base_seed,
            elapsed_ms,
            search_seconds: Some((elapsed_ms as f64) / 1000.0),
            cnn_seconds: None,
            candidate_pool_size: pool_size,
            scored_pose_count: pool_size,
            exported_pose_count: pool_size,
            pool_counts_by_engine: pool_counts,
            top1_cnn_score: None,
            top1_cnn_affinity_pk: None,
            active_engines: vec![format!("{scoring_arg}_wasm")],
            citations: cites,
            artifacts: Some(ApexRunArtifacts {
                results_txt: Some(results_txt),
                results_csv: Some(results_csv),
                poses_sdf: Some(sdf_text),
                poses_pdbqt: None,
                complex_top1_pdb,
                run_json,
                pocket_text: Some(config_txt),
                citations_txt: Some(citations_txt),
                ..Default::default()
            }),
            prep_summary: Some(self.target.inputs.prep_report),
            is_redocking,
            crystal_ligand_res,
            best_crystal_rmsd_angstrom,
            input_prep_audit: Some(self.prep_audit),
            ..Default::default()
        })
    }
}

/// Runs a complete pure-Rust Vina/Vinardo docking job synchronously (used in tests and fallback paths).
pub fn run_wasm_vina_docking(
    core: &StudioCore,
    spec: DockingJobSpec,
) -> Result<DockingJobResult, CoreError> {
    let mut session = WasmVinaSession::start(core, spec, 1)?;
    while session.completed_runs < session.total_runs {
        session.step_one_run();
    }
    session.finish()
}

/// Evaluates the exact pure-Rust Vina or Vinardo score `(affinity_kcal, e_inter, e_intra, active_torsions)`
/// of the crystal / input ligand pose without moving any atoms (equivalent to `vina --score_only`).
pub fn score_input_pose_only(
    core: &StudioCore,
    spec: &DockingJobSpec,
) -> Result<(f64, f64, f64, usize), CoreError> {
    let session = WasmVinaSession::start(core, spec.clone(), 0)?;
    let init_state = PoseState {
        t: session.ligand.init_root_world,
        q: [1.0, 0.0, 0.0, 0.0],
        torsions: vec![0.0; session.ligand.joints.len()],
    };
    let mut pos = vec![[0.0; 3]; session.ligand.n_atoms];
    apply_pose_world(&session.ligand, &init_state, &mut pos);
    let (e_inter, e_intra) =
        score_world_coords_exact(&session.ligand, &session.rec_atoms, session.scoring_mode, &pos);
    let norm = 1.0 + session.scoring_mode.w_rot() * (session.ligand.active_torsions as f64);
    Ok((e_inter / norm, e_inter, e_intra, session.ligand.active_torsions))
}

#[cfg(test)]
mod tests {
    use super::*;
    use kite_proto::ScoringConfig;
    use std::path::PathBuf;

    fn fixtures_dir() -> PathBuf {
        PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join("..")
            .join("fixtures")
    }

    #[test]
    fn analytical_gradient_matches_finite_difference_across_all_dofs() {
        let core = StudioCore::new(fixtures_dir());
        let box_2hyy = core.auto_grid_box("2HYY", 4.0).expect("2HYY autobox");
        let spec = DockingJobSpec {
            complex_id: "2HYY".to_string(),
            grid_box: box_2hyy,
            pipeline: ApexPipeline::AutoDockVina,
            scoring: ScoringConfig {
                scoring_function: ScoringFunction::VinaEmpirical,
                ..Default::default()
            },
            exhaustiveness: 2,
            num_modes: 5,
            seed: 42,
            ..Default::default()
        };
        let session = WasmVinaSession::start(&core, spec, 1).expect("start session");
        assert!(
            session.ligand.joints.len() >= 5,
            "Imatinib must have rotatable torsions, got {}",
            session.ligand.joints.len()
        );

        let mut rng = SplitMix64::new(12345);
        let state = PoseState {
            t: [
                session.ligand.init_root_world[0] + 0.35,
                session.ligand.init_root_world[1] - 0.25,
                session.ligand.init_root_world[2] + 0.15,
            ],
            q: quat_normalize([0.99, 0.08, -0.06, 0.05]),
            torsions: (0..session.ligand.joints.len())
                .map(|_| rng.uniform(-0.35, 0.35))
                .collect(),
        };

        let dim = 6 + session.ligand.joints.len();
        let mut pos = vec![[0.0; 3]; session.ligand.n_atoms];
        let mut ag = vec![[0.0; 3]; session.ligand.n_atoms];
        let mut grad_exact = vec![0.0; dim];
        let box_origin = [
            session.box_center[0] - session.box_half[0],
            session.box_center[1] - session.box_half[1],
            session.box_center[2] - session.box_half[2],
        ];
        let box_max = [
            session.box_center[0] + session.box_half[0],
            session.box_center[1] + session.box_half[1],
            session.box_center[2] + session.box_half[2],
        ];

        eval_exact_pose(
            &session.ligand,
            &session.rec_atoms,
            session.scoring_mode,
            box_origin,
            box_max,
            &state,
            &mut pos,
            &mut ag,
            &mut grad_exact,
        );

        let eps = 1e-6;
        let mut unit = vec![0.0; dim];
        let mut dummy_g = vec![0.0; dim];
        for k in 0..dim {
            unit.fill(0.0);
            unit[k] = 1.0;
            let sp = state.step(&unit, eps);
            let sm = state.step(&unit, -eps);
            let (ep_i, ep_in) = eval_exact_pose(
                &session.ligand,
                &session.rec_atoms,
                session.scoring_mode,
                box_origin,
                box_max,
                &sp,
                &mut pos,
                &mut ag,
                &mut dummy_g,
            );
            let (em_i, em_in) = eval_exact_pose(
                &session.ligand,
                &session.rec_atoms,
                session.scoring_mode,
                box_origin,
                box_max,
                &sm,
                &mut pos,
                &mut ag,
                &mut dummy_g,
            );
            let fd = ((ep_i + ep_in) - (em_i + em_in)) / (2.0 * eps);
            let err = (grad_exact[k] - fd).abs();
            let scale = grad_exact[k].abs().max(fd.abs()).max(1.0);
            assert!(
                err / scale < 1e-4,
                "DOF {k} gradient mismatch: analytic={} fd={} rel_err={}",
                grad_exact[k],
                fd,
                err / scale
            );
        }
    }

    #[test]
    fn wasm_vina_redocks_3htb_cleanly_from_random_init() {
        let core = StudioCore::new(fixtures_dir());
        let box_3htb = core.auto_grid_box("3HTB", 4.0).expect("3HTB autobox");
        let spec = DockingJobSpec {
            complex_id: "3HTB".to_string(),
            grid_box: box_3htb,
            pipeline: ApexPipeline::AutoDockVina,
            scoring: ScoringConfig {
                scoring_function: ScoringFunction::VinaEmpirical,
                ..Default::default()
            },
            exhaustiveness: 8,
            num_modes: 9,
            seed: 42,
            ..Default::default()
        };
        let res = run_wasm_vina_docking(&core, spec).expect("3HTB wasm docking");
        assert!(!res.poses.is_empty());
        let top = &res.poses[0];
        assert!(
            top.affinity_kcal < -5.5,
            "Expected favorable 3HTB affinity < -5.5 kcal/mol, got {}",
            top.affinity_kcal
        );
        let best_rmsd = res
            .best_crystal_rmsd_angstrom
            .expect("redocking crystal RMSD must be populated");
        assert!(
            best_rmsd < 2.0,
            "Expected 3HTB redocking RMSD < 2.0 A, got {best_rmsd:.3} A (top1={:.3} kcal/mol)",
            top.affinity_kcal
        );
        assert!(
            res.artifacts
                .as_ref()
                .and_then(|a| a.poses_sdf.as_deref())
                .is_some_and(|s| s.contains("VINA_SCORE") && s.contains("V2000")),
            "Must produce valid multi-pose V2000 SDF in memory"
        );
    }
}
