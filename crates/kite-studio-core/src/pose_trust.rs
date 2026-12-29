// SPDX-License-Identifier: Apache-2.0
//! PoseBusters-inspired Pure-Rust Pose Trust Layer (Buttenschoen et al., *Chem. Sci.* 2024).
//!
//! Evaluates 7 fast, deterministic physical and chemical validity checks on every docked pose
//! (`< 1 ms` per pose, zero GPL, identical across Desktop & Browser WASM):
//! 1. `bond_lengths` — intramolecular covalent bond lengths within ±25% / ±0.25 Å of reference
//! 2. `bond_angles` — intramolecular heavy-atom bond angles within ±20° of reference
//! 3. `ring_planarity` — aromatic 5/6-ring flatness within 0.25 Å out-of-plane
//! 4. `internal_clash` — non-bonded intramolecular steric overlap (`>= 3` bonds apart)
//! 5. `protein_clash` — intermolecular protein–ligand Bondi vdW overlap (`ratio >= 0.72`)
//! 6. `cofactor_metal_clash` — intermolecular cofactor/metal steric overlap (allowing coordination)
//! 7. `chirality_preserved` — tetrahedral `sp3` stereocenter handedness retention vs input ligand

use std::collections::{BTreeSet, VecDeque};

use kite_proto::{PoseTrustCheck, PoseTrustReport};

use crate::apex::prep::PreppedAtom;
use crate::chem_graph::build_chem_graph_with_inputs;
use crate::ParsedAtom;

/// Bondi (1964) / Mantina et al. (2009) van der Waals radii (Å), matching PoseBusters conventions.
fn bondi_vdw_radius(elem: &str) -> f64 {
    match elem.trim().to_ascii_uppercase().as_str() {
        "H" | "D" => 1.20,
        "C" => 1.70,
        "N" => 1.55,
        "O" => 1.52,
        "F" => 1.47,
        "P" => 1.80,
        "S" => 1.80,
        "CL" => 1.75,
        "BR" => 1.85,
        "I" => 1.98,
        "B" => 1.92,
        "SI" => 2.10,
        "SE" => 1.90,
        "ZN" => 1.39,
        "MG" => 1.73,
        "FE" => 1.40,
        "CU" => 1.40,
        "CA" => 1.74,
        "MN" => 1.40,
        "CO" => 1.52,
        "NI" => 1.63,
        "CD" => 1.58,
        _ => 1.75,
    }
}

#[inline]
fn sub3(a: [f64; 3], b: [f64; 3]) -> [f64; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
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

fn angle_deg(a: [f64; 3], b: [f64; 3], c: [f64; 3]) -> Option<f64> {
    let u = sub3(a, b);
    let v = sub3(c, b);
    let nu = norm3(u);
    let nv = norm3(v);
    if nu < 1e-6 || nv < 1e-6 {
        return None;
    }
    let cos_t = (dot3(u, v) / (nu * nv)).clamp(-1.0, 1.0);
    Some(cos_t.acos().to_degrees())
}

fn shortest_bond_distances(n: usize, adj: &[Vec<usize>], max_hops: usize) -> Vec<Vec<u8>> {
    let inf = (max_hops + 1) as u8;
    let mut dist = vec![vec![inf; n]; n];
    let mut q = VecDeque::new();
    for (src, row) in dist.iter_mut().enumerate().take(n) {
        row[src] = 0;
        q.clear();
        q.push_back((src, 0usize));
        while let Some((u, d)) = q.pop_front() {
            if d >= max_hops {
                continue;
            }
            for &v in &adj[u] {
                if row[v] == inf {
                    row[v] = (d + 1) as u8;
                    q.push_back((v, d + 1));
                }
            }
        }
    }
    dist
}

fn round3_f32(v: f64) -> f32 {
    if !v.is_finite() {
        return 0.0;
    }
    ((v * 1000.0).round() / 1000.0) as f32
}

/// Evaluates all 7 PoseBusters-inspired physical and chemical validity checks on a docked pose.
///
/// `pose_coords_centered` must have length `3 * reference_ligand_atoms.len()` in the same
/// centered coordinate frame as `receptor_atoms`.
pub fn evaluate_pose_trust(
    receptor_atoms: &[PreppedAtom],
    reference_ligand_atoms: &[ParsedAtom],
    ligand_bonds: &[(usize, usize)],
    explicit_orders: Option<&[u8]>,
    pose_coords_centered: &[f32],
) -> PoseTrustReport {
    let n = reference_ligand_atoms.len();
    if n == 0 || pose_coords_centered.len() < n * 3 {
        return PoseTrustReport {
            status: "invalid".to_string(),
            passed_checks: 0,
            total_checks: 7,
            min_protein_vdw_ratio: 0.0,
            severe_clash_count: 0,
            max_bond_dev_angstrom: 0.0,
            max_ring_planarity_angstrom: 0.0,
            chirality_inverted_count: 0,
            checks: vec![PoseTrustCheck {
                name: "coordinates".to_string(),
                passed: false,
                severity: "fail".to_string(),
                value: 0.0,
                threshold: 1.0,
                detail: "Missing or truncated ligand coordinates for Pose Trust check.".to_string(),
            }],
        };
    }

    let ref_coords: Vec<[f64; 3]> = reference_ligand_atoms
        .iter()
        .map(|a| [f64::from(a.x), f64::from(a.y), f64::from(a.z)])
        .collect();
    let pose_coords: Vec<[f64; 3]> = (0..n)
        .map(|i| {
            [
                f64::from(pose_coords_centered[i * 3]),
                f64::from(pose_coords_centered[i * 3 + 1]),
                f64::from(pose_coords_centered[i * 3 + 2]),
            ]
        })
        .collect();
    let lig_vdw: Vec<f64> = reference_ligand_atoms
        .iter()
        .map(|a| bondi_vdw_radius(&a.elem))
        .collect();

    let explicit_bonds_opt = if ligand_bonds.is_empty() && n > 1 {
        None
    } else {
        Some(ligand_bonds)
    };
    let graph = build_chem_graph_with_inputs(
        reference_ligand_atoms,
        explicit_bonds_opt,
        explicit_orders,
        &[],
    );

    // Build adjacency in original heavy-atom index space from the unified chemical graph
    let mut adj: Vec<Vec<usize>> = vec![Vec::new(); n];
    let mut bond_pairs: Vec<(usize, usize)> = Vec::new();
    for (hu, nbrs) in graph.adj.iter().enumerate() {
        let u = graph.heavy_indices[hu];
        for &(hv, _) in nbrs {
            let v = graph.heavy_indices[hv];
            if u < n && v < n && u < v {
                adj[u].push(v);
                adj[v].push(u);
                bond_pairs.push((u, v));
            }
        }
    }

    let mut checks: Vec<PoseTrustCheck> = Vec::with_capacity(7);

    // 1. Bond lengths (±25% / ±0.25 A vs reference geometry)
    let mut max_bond_abs = 0.0_f64;
    let mut max_bond_rel = 0.0_f64;
    let mut worst_bond_pair: Option<(usize, usize, f64, f64)> = None;
    for &(u, v) in &bond_pairs {
        let d_ref = norm3(sub3(ref_coords[u], ref_coords[v]));
        let d_pose = norm3(sub3(pose_coords[u], pose_coords[v]));
        if d_ref > 0.6 && d_ref < 2.6 {
            let abs_dev = (d_pose - d_ref).abs();
            let rel_dev = abs_dev / d_ref;
            if abs_dev > max_bond_abs {
                max_bond_abs = abs_dev;
                worst_bond_pair = Some((u, v, d_pose, d_ref));
            }
            if rel_dev > max_bond_rel {
                max_bond_rel = rel_dev;
            }
        }
    }
    let bond_len_sev = if max_bond_abs > 0.25 || max_bond_rel > 0.25 {
        "fail"
    } else if max_bond_abs > 0.15 {
        "warn"
    } else {
        "pass"
    };
    let bond_len_detail = if let Some((u, v, dp, dr)) = worst_bond_pair {
        format!(
            "Max Δbond {:.3} Å ({}–{}: {:.2} vs {:.2} Å)",
            max_bond_abs,
            reference_ligand_atoms[u].id.atom_name.trim(),
            reference_ligand_atoms[v].id.atom_name.trim(),
            dp,
            dr
        )
    } else {
        "No covalent bonds to validate".to_string()
    };
    checks.push(PoseTrustCheck {
        name: "bond_lengths".to_string(),
        passed: bond_len_sev != "fail",
        severity: bond_len_sev.to_string(),
        value: round3_f32(max_bond_abs),
        threshold: 0.25,
        detail: bond_len_detail,
    });

    // 2. Bond angles (±20 deg vs reference geometry)
    let mut max_ang_dev = 0.0_f64;
    for (b, nbrs) in adj.iter().enumerate() {
        if nbrs.len() < 2 {
            continue;
        }
        for i in 0..nbrs.len() {
            for j in (i + 1)..nbrs.len() {
                let a = nbrs[i];
                let c = nbrs[j];
                if let (Some(ar), Some(ap)) = (
                    angle_deg(ref_coords[a], ref_coords[b], ref_coords[c]),
                    angle_deg(pose_coords[a], pose_coords[b], pose_coords[c]),
                ) {
                    let dev = (ap - ar).abs();
                    if dev > max_ang_dev {
                        max_ang_dev = dev;
                    }
                }
            }
        }
    }
    let ang_sev = if max_ang_dev > 20.0 {
        "fail"
    } else if max_ang_dev > 12.0 {
        "warn"
    } else {
        "pass"
    };
    checks.push(PoseTrustCheck {
        name: "bond_angles".to_string(),
        passed: ang_sev != "fail",
        severity: ang_sev.to_string(),
        value: round3_f32(max_ang_dev),
        threshold: 20.0,
        detail: format!("Max bond angle deviation {:.1}° (limit ≤ 20.0°)", max_ang_dev),
    });

    // 3. Aromatic ring planarity (<= 0.25 A out-of-plane deviation)
    let mut max_ring_dev = 0.0_f64;
    for cyc in &graph.aromatic_cycles {
        let k = cyc.len();
        if k < 5 {
            continue;
        }
        let pts: Vec<[f64; 3]> = cyc
            .iter()
            .filter_map(|&hi| graph.heavy_indices.get(hi).copied())
            .filter(|&oi| oi < n)
            .map(|oi| pose_coords[oi])
            .collect();
        if pts.len() != k {
            continue;
        }
        let mut center = [0.0; 3];
        for p in &pts {
            center[0] += p[0];
            center[1] += p[1];
            center[2] += p[2];
        }
        center[0] /= k as f64;
        center[1] /= k as f64;
        center[2] /= k as f64;
        let mut normal = [0.0; 3];
        for idx in 0..k {
            let a = pts[idx];
            let b = pts[(idx + 1) % k];
            normal[0] += (a[1] - b[1]) * (a[2] + b[2]);
            normal[1] += (a[2] - b[2]) * (a[0] + b[0]);
            normal[2] += (a[0] - b[0]) * (a[1] + b[1]);
        }
        let nlen = norm3(normal);
        if nlen > 1e-6 {
            let nhat = [normal[0] / nlen, normal[1] / nlen, normal[2] / nlen];
            for p in &pts {
                let dev = dot3(sub3(*p, center), nhat).abs();
                if dev > max_ring_dev {
                    max_ring_dev = dev;
                }
            }
        }
    }
    let ring_sev = if max_ring_dev > 0.25 {
        "fail"
    } else if max_ring_dev > 0.14 {
        "warn"
    } else {
        "pass"
    };
    checks.push(PoseTrustCheck {
        name: "ring_planarity".to_string(),
        passed: ring_sev != "fail",
        severity: ring_sev.to_string(),
        value: round3_f32(max_ring_dev),
        threshold: 0.25,
        detail: if graph.aromatic_cycles.is_empty() {
            "No aromatic rings (pass)".to_string()
        } else {
            format!(
                "Max aromatic ring out-of-plane {:.3} Å across {} ring(s) (limit ≤ 0.25 Å)",
                max_ring_dev,
                graph.aromatic_cycles.len()
            )
        },
    });

    // 4. Internal non-bonded steric clash (>= 3 bonds apart)
    let hop_dist = shortest_bond_distances(n, &adj, 4);
    let mut min_int_ratio = 2.0_f64;
    let mut int_clash_count = 0u32;
    for i in 0..n {
        for j in (i + 1)..n {
            let h = hop_dist[i][j];
            if h < 3 {
                continue;
            }
            let d = norm3(sub3(pose_coords[i], pose_coords[j]));
            let r_sum = lig_vdw[i] + lig_vdw[j];
            let ratio = d / r_sum.max(1.0);
            let cutoff = if h == 3 { 0.55 } else { 0.70 };
            if ratio < cutoff {
                int_clash_count += 1;
            }
            if (h >= 4 || (h == 3 && ratio < 0.55)) && ratio < min_int_ratio {
                min_int_ratio = ratio;
            }
        }
    }
    let int_sev = if int_clash_count > 0 {
        "fail"
    } else if min_int_ratio < 0.75 {
        "warn"
    } else {
        "pass"
    };
    checks.push(PoseTrustCheck {
        name: "internal_clash".to_string(),
        passed: int_sev != "fail",
        severity: int_sev.to_string(),
        value: round3_f32(min_int_ratio.min(2.0)),
        threshold: 0.70,
        detail: if int_clash_count > 0 {
            format!("{int_clash_count} severe intramolecular steric clash(es) (min vdW ratio {min_int_ratio:.2})")
        } else {
            format!("No internal clashes (min non-bonded vdW ratio {:.2})", min_int_ratio.min(2.0))
        },
    });

    // Compute ligand AABB for fast receptor prefiltering
    let mut min_bb = [f64::INFINITY; 3];
    let mut max_bb = [f64::NEG_INFINITY; 3];
    for p in &pose_coords {
        for k in 0..3 {
            min_bb[k] = min_bb[k].min(p[k]);
            max_bb[k] = max_bb[k].max(p[k]);
        }
    }
    let pad = 4.2_f64;

    // 5 & 6. Intermolecular protein clash + cofactor/metal clash
    let mut min_prot_ratio = 2.0_f64;
    let mut severe_prot_clashes = 0u32;
    let mut worst_prot_desc: Option<String> = None;

    let mut min_cof_ratio = 2.0_f64;
    let mut severe_cof_clashes = 0u32;
    let mut worst_cof_desc: Option<String> = None;

    for r in receptor_atoms {
        let rp = [r.x, r.y, r.z];
        if rp[0] < min_bb[0] - pad
            || rp[0] > max_bb[0] + pad
            || rp[1] < min_bb[1] - pad
            || rp[1] > max_bb[1] + pad
            || rp[2] < min_bb[2] - pad
            || rp[2] > max_bb[2] + pad
        {
            continue;
        }
        // Skip bulk/bridging crystallographic waters from steric clash fail
        if r.res_name.eq_ignore_ascii_case("HOH") || r.res_name.eq_ignore_ascii_case("WAT") {
            continue;
        }
        let r_vdw = bondi_vdw_radius(&r.elem);

        if r.is_metal {
            for (li, lp) in pose_coords.iter().enumerate() {
                let d = norm3(sub3(*lp, rp));
                if d > 4.0 {
                    continue;
                }
                let el = reference_ligand_atoms[li].elem.as_str();
                let is_coord_donor = matches!(el, "N" | "O" | "S");
                let min_allowed = if is_coord_donor { 1.60 } else { 2.15 };
                let ratio = d / (lig_vdw[li] + r_vdw).max(1.0);
                if d < min_allowed {
                    severe_cof_clashes += 1;
                    if ratio < min_cof_ratio {
                        min_cof_ratio = ratio;
                        worst_cof_desc = Some(format!(
                            "{}···{} {}:{} ({:.2} Å)",
                            reference_ligand_atoms[li].id.atom_name.trim(),
                            r.res_name,
                            r.residue_key.0,
                            r.residue_key.1,
                            d
                        ));
                    }
                }
            }
        } else if r.is_hetatm {
            for (li, lp) in pose_coords.iter().enumerate() {
                let d = norm3(sub3(*lp, rp));
                if d > 4.0 {
                    continue;
                }
                let ratio = d / (lig_vdw[li] + r_vdw).max(1.0);
                if ratio < min_cof_ratio {
                    min_cof_ratio = ratio;
                    worst_cof_desc = Some(format!(
                        "{}···{} {}:{} ({:.2} Å, {:.2}×vdW)",
                        reference_ligand_atoms[li].id.atom_name.trim(),
                        r.res_name,
                        r.residue_key.0,
                        r.residue_key.1,
                        d,
                        ratio
                    ));
                }
                if ratio < 0.72 {
                    severe_cof_clashes += 1;
                }
            }
        } else {
            for (li, lp) in pose_coords.iter().enumerate() {
                let d = norm3(sub3(*lp, rp));
                if d > 4.0 {
                    continue;
                }
                let ratio = d / (lig_vdw[li] + r_vdw).max(1.0);
                if ratio < min_prot_ratio {
                    min_prot_ratio = ratio;
                    worst_prot_desc = Some(format!(
                        "{}···{} {}:{}:{} ({:.2} Å, {:.2}×vdW)",
                        reference_ligand_atoms[li].id.atom_name.trim(),
                        r.res_name,
                        r.residue_key.0,
                        r.residue_key.1,
                        r.atom_name.trim(),
                        d,
                        ratio
                    ));
                }
                if ratio < 0.72 {
                    severe_prot_clashes += 1;
                }
            }
        }
    }

    let prot_sev = if severe_prot_clashes > 0 {
        "fail"
    } else if min_prot_ratio < 0.78 {
        "warn"
    } else {
        "pass"
    };
    checks.push(PoseTrustCheck {
        name: "protein_clash".to_string(),
        passed: prot_sev != "fail",
        severity: prot_sev.to_string(),
        value: round3_f32(min_prot_ratio.min(2.0)),
        threshold: 0.72,
        detail: if let Some(desc) = worst_prot_desc {
            if severe_prot_clashes > 0 {
                format!("{severe_prot_clashes} severe protein clash(es); worst {desc}")
            } else {
                format!("No protein clashes; closest {desc}")
            }
        } else {
            "No close protein contacts within 4.0 Å".to_string()
        },
    });

    let cof_sev = if severe_cof_clashes > 0 {
        "fail"
    } else if min_cof_ratio < 0.78 {
        "warn"
    } else {
        "pass"
    };
    checks.push(PoseTrustCheck {
        name: "cofactor_metal_clash".to_string(),
        passed: cof_sev != "fail",
        severity: cof_sev.to_string(),
        value: round3_f32(min_cof_ratio.min(2.0)),
        threshold: 0.72,
        detail: if let Some(desc) = worst_cof_desc {
            if severe_cof_clashes > 0 {
                format!("{severe_cof_clashes} severe cofactor/metal clash(es); worst {desc}")
            } else {
                format!("No cofactor/metal clashes; closest {desc}")
            }
        } else {
            "No cofactor/metal clashes".to_string()
        },
    });

    // 7. Tetrahedral stereocenter chirality preservation vs input ligand
    let atom_sig = |hi: usize| -> String {
        let mut nbr_tags: Vec<String> = graph.adj[hi]
            .iter()
            .map(|&(k, o)| format!("{}:{}:{}", graph.elems[k], o, graph.adj[k].len()))
            .collect();
        nbr_tags.sort();
        format!(
            "{}:{}:{}:{}",
            graph.elems[hi],
            usize::from(graph.is_aromatic[hi]),
            graph.implicit_h[hi],
            nbr_tags.join(",")
        )
    };
    let mut stereo_total = 0u32;
    let mut chirality_inverted = 0u32;
    for hi in 0..graph.elems.len() {
        if graph.elems[hi] != "C" || graph.hybrid[hi] != 3 || graph.is_aromatic[hi] {
            continue;
        }
        let deg = graph.adj[hi].len();
        if !(3..=4).contains(&deg) {
            continue;
        }
        if deg == 3 && graph.implicit_h[hi] != 1 {
            continue;
        }
        let mut sigs = BTreeSet::new();
        for &(nb, _) in &graph.adj[hi] {
            sigs.insert(atom_sig(nb));
        }
        if sigs.len() != deg {
            continue;
        }
        let center_orig = graph.heavy_indices[hi];
        let n0 = graph.heavy_indices[graph.adj[hi][0].0];
        let n1 = graph.heavy_indices[graph.adj[hi][1].0];
        let n2 = graph.heavy_indices[graph.adj[hi][2].0];
        if center_orig >= n || n0 >= n || n1 >= n || n2 >= n {
            continue;
        }
        let det_ref = dot3(
            cross3(
                sub3(ref_coords[n0], ref_coords[center_orig]),
                sub3(ref_coords[n1], ref_coords[center_orig]),
            ),
            sub3(ref_coords[n2], ref_coords[center_orig]),
        );
        if det_ref.abs() <= 0.12 {
            continue;
        }
        stereo_total += 1;
        let det_pose = dot3(
            cross3(
                sub3(pose_coords[n0], pose_coords[center_orig]),
                sub3(pose_coords[n1], pose_coords[center_orig]),
            ),
            sub3(pose_coords[n2], pose_coords[center_orig]),
        );
        if det_ref * det_pose <= 0.0 || det_pose.abs() < 0.05 {
            chirality_inverted += 1;
        }
    }
    let chiral_sev = if chirality_inverted > 0 { "fail" } else { "pass" };
    checks.push(PoseTrustCheck {
        name: "chirality_preserved".to_string(),
        passed: chirality_inverted == 0,
        severity: chiral_sev.to_string(),
        value: chirality_inverted as f32,
        threshold: 0.0,
        detail: if stereo_total == 0 {
            "No tetrahedral stereocenters detected".to_string()
        } else if chirality_inverted == 0 {
            format!("All {stereo_total} tetrahedral stereocenter(s) retained input handedness")
        } else {
            format!("{chirality_inverted}/{stereo_total} stereocenter(s) inverted or flattened!")
        },
    });

    let total_checks = checks.len() as u8;
    let passed_checks = checks.iter().filter(|c| c.severity == "pass").count() as u8;
    let any_fail = checks.iter().any(|c| c.severity == "fail");
    let any_warn = checks.iter().any(|c| c.severity == "warn");
    let status = if any_fail {
        "invalid"
    } else if any_warn {
        "caution"
    } else {
        "valid"
    }
    .to_string();

    PoseTrustReport {
        status,
        passed_checks,
        total_checks,
        min_protein_vdw_ratio: round3_f32(min_prot_ratio.min(2.0)),
        severe_clash_count: severe_prot_clashes + severe_cof_clashes + int_clash_count,
        max_bond_dev_angstrom: round3_f32(max_bond_abs),
        max_ring_planarity_angstrom: round3_f32(max_ring_dev),
        chirality_inverted_count: chirality_inverted,
        checks,
    }
}
