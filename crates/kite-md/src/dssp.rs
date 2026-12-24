// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust Kabsch & Sander (1983) DSSP secondary structure timeline over MD trajectories.

use kite_proto::{MdDsspFrameSummary, MdDsspResidueSummary, MdDsspTimelineReport};

use crate::topology::MdTopology;

const KS_COULOMB_SCALE: f64 = 27.888; // 0.084 * 332.0 kcal/mol * A
const HBOND_ENERGY_CUTOFF: f64 = -0.5; // kcal/mol (Kabsch & Sander 1983)
const PEPTIDE_CN_MAX_SQ: f64 = 2.5 * 2.5;
const CA_PAIR_MAX_SQ: f64 = 9.5 * 9.5;
const NH_BOND_LEN: f64 = 1.01;
const MAX_DSSP_FRAMES: usize = 160;

#[derive(Debug, Clone)]
struct BackboneRes {
    chain: String,
    res_seq: i32,
    res_name: String,
    res_key: String,
    label: String,
    is_proline: bool,
    n_idx: Option<usize>,
    ca_idx: Option<usize>,
    c_idx: Option<usize>,
    o_idx: Option<usize>,
}

/// Accumulates Kabsch-Sander DSSP secondary structure assignments on strided MD frames.
pub struct DsspTimelineAccum {
    residues: Vec<BackboneRes>,
    sample_stride: usize,
    seen_frames: usize,
    frame_indices: Vec<usize>,
    frame_times_ps: Vec<f32>,
    per_res_codes: Vec<Vec<u8>>,
    frame_summaries: Vec<MdDsspFrameSummary>,
}

impl DsspTimelineAccum {
    pub fn new(topo: &MdTopology, total_analyzed_frames: usize) -> Self {
        let mut residues = Vec::with_capacity(topo.residues.len());
        for r in &topo.residues {
            let mut n_idx = None;
            let mut ca_idx = r.ca_solute_idx;
            let mut c_idx = None;
            let mut o_idx = None;
            for &si in &r.atom_solute_indices {
                let name = topo.solute_atoms[si].name.trim();
                if name.eq_ignore_ascii_case("N") {
                    n_idx = Some(si);
                } else if name.eq_ignore_ascii_case("CA") {
                    ca_idx = Some(si);
                } else if name.eq_ignore_ascii_case("C") {
                    c_idx = Some(si);
                } else if (name.eq_ignore_ascii_case("O") || name.eq_ignore_ascii_case("O1"))
                    && (o_idx.is_none() || name.eq_ignore_ascii_case("O"))
                {
                    o_idx = Some(si);
                }
            }
            if ca_idx.is_some() {
                let res_key = format!("{}:{}", r.chain, r.res_seq);
                let label = format!("{} {}:{}", r.res_name, r.chain, r.res_seq);
                residues.push(BackboneRes {
                    chain: r.chain.clone(),
                    res_seq: r.res_seq,
                    res_name: r.res_name.clone(),
                    res_key,
                    label,
                    is_proline: r.res_name.eq_ignore_ascii_case("PRO")
                        || r.res_name.eq_ignore_ascii_case("HYP"),
                    n_idx,
                    ca_idx,
                    c_idx,
                    o_idx,
                });
            }
        }
        let sample_stride = (total_analyzed_frames / MAX_DSSP_FRAMES).max(1);
        let n_res = residues.len();
        Self {
            residues,
            sample_stride,
            seen_frames: 0,
            frame_indices: Vec::new(),
            frame_times_ps: Vec::new(),
            per_res_codes: vec![Vec::new(); n_res],
            frame_summaries: Vec::new(),
        }
    }

    pub fn is_enabled(&self) -> bool {
        self.residues.len() >= 4
    }

    pub fn record_frame(
        &mut self,
        frame_index: usize,
        time_ps: f32,
        coords: &[f32],
        is_last_frame: bool,
    ) {
        if !self.is_enabled() {
            return;
        }
        let slot = self.seen_frames;
        self.seen_frames += 1;
        if !slot.is_multiple_of(self.sample_stride) && !is_last_frame {
            return;
        }
        if self.frame_indices.last().copied() == Some(frame_index) {
            return;
        }

        let codes = assign_dssp_frame(&self.residues, coords);
        let n_res = codes.len().max(1) as f32;
        let mut n_helix = 0usize;
        let mut n_sheet = 0usize;
        let mut n_turn = 0usize;
        let mut n_coil = 0usize;

        for (ri, &c) in codes.iter().enumerate() {
            self.per_res_codes[ri].push(c);
            // DSSP helix codes H (alpha), G (3_10), I (pi) are discrete structural classes, not an ASCII range.
            #[allow(clippy::manual_range_patterns)]
            match c {
                b'H' | b'G' | b'I' => n_helix += 1,
                b'E' | b'B' => n_sheet += 1,
                b'T' | b'S' => n_turn += 1,
                _ => n_coil += 1,
            }
        }

        self.frame_indices.push(frame_index);
        self.frame_times_ps.push(time_ps);
        self.frame_summaries.push(MdDsspFrameSummary {
            frame_index,
            time_ps,
            helix_pct: (n_helix as f32 * 100.0) / n_res,
            sheet_pct: (n_sheet as f32 * 100.0) / n_res,
            turn_pct: (n_turn as f32 * 100.0) / n_res,
            coil_pct: (n_coil as f32 * 100.0) / n_res,
        });
    }

    pub fn finalize(self) -> Option<MdDsspTimelineReport> {
        if !self.is_enabled() || self.frame_indices.is_empty() {
            return None;
        }
        let nf = self.frame_indices.len() as f32;
        let mean_helix_pct =
            self.frame_summaries.iter().map(|f| f.helix_pct).sum::<f32>() / nf;
        let mean_sheet_pct =
            self.frame_summaries.iter().map(|f| f.sheet_pct).sum::<f32>() / nf;
        let mean_turn_pct =
            self.frame_summaries.iter().map(|f| f.turn_pct).sum::<f32>() / nf;
        let mean_coil_pct =
            self.frame_summaries.iter().map(|f| f.coil_pct).sum::<f32>() / nf;

        let mut matrix_codes = Vec::with_capacity(self.residues.len());
        let mut dynamic_residues = Vec::with_capacity(self.residues.len());

        for (ri, r) in self.residues.iter().enumerate() {
            let row = &self.per_res_codes[ri];
            let s = String::from_utf8(row.clone()).unwrap_or_default();
            matrix_codes.push(s);

            let mut h = 0usize;
            let mut e = 0usize;
            let mut t = 0usize;
            let mut c = 0usize;
            let mut transitions = 0u32;
            let mut prev_group = 0u8;
            for (fi, &code) in row.iter().enumerate() {
                // DSSP helix codes H (alpha), G (3_10), I (pi) are discrete structural classes, not an ASCII range.
                #[allow(clippy::manual_range_patterns)]
                let grp = match code {
                    b'H' | b'G' | b'I' => {
                        h += 1;
                        1
                    }
                    b'E' | b'B' => {
                        e += 1;
                        2
                    }
                    b'T' | b'S' => {
                        t += 1;
                        3
                    }
                    _ => {
                        c += 1;
                        4
                    }
                };
                if fi > 0 && grp != prev_group {
                    transitions += 1;
                }
                prev_group = grp;
            }
            dynamic_residues.push(MdDsspResidueSummary {
                residue_key: r.res_key.clone(),
                res_name: r.res_name.clone(),
                chain: r.chain.clone(),
                res_seq: r.res_seq,
                helix_pct: (h as f32 * 100.0) / nf,
                sheet_pct: (e as f32 * 100.0) / nf,
                turn_pct: (t as f32 * 100.0) / nf,
                coil_pct: (c as f32 * 100.0) / nf,
                transitions,
            });
        }

        dynamic_residues.sort_by(|a, b| {
            b.transitions
                .cmp(&a.transitions)
                .then_with(|| a.res_seq.cmp(&b.res_seq))
        });
        dynamic_residues.truncate(15);

        Some(MdDsspTimelineReport {
            residue_labels: self.residues.iter().map(|r| r.label.clone()).collect(),
            residue_keys: self.residues.iter().map(|r| r.res_key.clone()).collect(),
            frame_indices: self.frame_indices,
            frame_times_ps: self.frame_times_ps,
            matrix_codes,
            frame_summaries: self.frame_summaries,
            mean_helix_pct,
            mean_sheet_pct,
            mean_turn_pct,
            mean_coil_pct,
            dynamic_residues,
        })
    }
}

#[inline]
fn pt(coords: &[f32], idx: Option<usize>) -> Option<[f64; 3]> {
    let o = idx? * 3;
    if o + 2 >= coords.len() {
        return None;
    }
    Some([
        f64::from(coords[o]),
        f64::from(coords[o + 1]),
        f64::from(coords[o + 2]),
    ])
}

#[inline]
fn dist_sq(a: [f64; 3], b: [f64; 3]) -> f64 {
    let dx = a[0] - b[0];
    let dy = a[1] - b[1];
    let dz = a[2] - b[2];
    dx * dx + dy * dy + dz * dz
}

/// Assigns Kabsch & Sander (1983) 8-state DSSP codes (`H/G/I/E/B/T/S/C`) for a single frame.
fn assign_dssp_frame(residues: &[BackboneRes], coords: &[f32]) -> Vec<u8> {
    let n = residues.len();
    let mut codes = vec![b'C'; n];
    if n < 4 {
        return codes;
    }

    let mut n_pos: Vec<Option<[f64; 3]>> = Vec::with_capacity(n);
    let mut ca_pos: Vec<Option<[f64; 3]>> = Vec::with_capacity(n);
    let mut c_pos: Vec<Option<[f64; 3]>> = Vec::with_capacity(n);
    let mut o_pos: Vec<Option<[f64; 3]>> = Vec::with_capacity(n);
    for r in residues {
        n_pos.push(pt(coords, r.n_idx));
        ca_pos.push(pt(coords, r.ca_idx));
        c_pos.push(pt(coords, r.c_idx));
        o_pos.push(pt(coords, r.o_idx));
    }

    // Peptide bond continuity flag: linked[i] == true means residue i is peptide-bonded to i+1
    let mut linked = vec![false; n];
    for i in 0..(n - 1) {
        if residues[i].chain == residues[i + 1].chain {
            if let (Some(ci), Some(ni1)) = (c_pos[i], n_pos[i + 1]) {
                if dist_sq(ci, ni1) <= PEPTIDE_CN_MAX_SQ {
                    linked[i] = true;
                }
            }
        }
    }

    // Reconstruct amide hydrogen H_i from previous residue's C=O vector (Kabsch & Sander 1983)
    let mut h_pos: Vec<Option<[f64; 3]>> = vec![None; n];
    for i in 1..n {
        if residues[i].is_proline || !linked[i - 1] {
            continue;
        }
        if let (Some(ni), Some(cp), Some(op)) = (n_pos[i], c_pos[i - 1], o_pos[i - 1]) {
            let vx = cp[0] - op[0];
            let vy = cp[1] - op[1];
            let vz = cp[2] - op[2];
            let len = (vx * vx + vy * vy + vz * vz).sqrt();
            if len > 1e-4 {
                let s = NH_BOND_LEN / len;
                h_pos[i] = Some([ni[0] + vx * s, ni[1] + vy * s, ni[2] + vz * s]);
            }
        }
    }

    // Store up to 2 best H-bond acceptors per donor residue i (Kabsch & Sander rule)
    let mut hb_acc1: Vec<Option<usize>> = vec![None; n];
    let mut hb_acc2: Vec<Option<usize>> = vec![None; n];
    for i in 0..n {
        let (Some(ni), Some(hi), Some(cai)) = (n_pos[i], h_pos[i], ca_pos[i]) else {
            continue;
        };
        let mut best1 = (HBOND_ENERGY_CUTOFF, usize::MAX);
        let mut best2 = (HBOND_ENERGY_CUTOFF, usize::MAX);
        for j in 0..n {
            if i.abs_diff(j) < 2 {
                continue;
            }
            let (Some(cj), Some(oj), Some(caj)) = (c_pos[j], o_pos[j], ca_pos[j]) else {
                continue;
            };
            if dist_sq(cai, caj) > CA_PAIR_MAX_SQ {
                continue;
            }
            let r_on = dist_sq(oj, ni).sqrt();
            let r_ch = dist_sq(cj, hi).sqrt();
            let r_oh = dist_sq(oj, hi).sqrt();
            let r_cn = dist_sq(cj, ni).sqrt();
            if r_on < 0.5 || r_ch < 0.5 || r_oh < 0.5 || r_cn < 0.5 {
                continue;
            }
            let energy = KS_COULOMB_SCALE * (1.0 / r_on + 1.0 / r_ch - 1.0 / r_oh - 1.0 / r_cn);
            if energy < best1.0 {
                best2 = best1;
                best1 = (energy, j);
            } else if energy < best2.0 {
                best2 = (energy, j);
            }
        }
        if best1.1 != usize::MAX {
            hb_acc1[i] = Some(best1.1);
        }
        if best2.1 != usize::MAX {
            hb_acc2[i] = Some(best2.1);
        }
    }

    let has_hb = |donor: usize, acceptor: usize| -> bool {
        hb_acc1[donor] == Some(acceptor) || hb_acc2[donor] == Some(acceptor)
    };

    // 1. Detect n-turns (n = 3, 4, 5): H-bond(i+n -> i) within contiguous chain
    let mut turn3 = vec![false; n];
    let mut turn4 = vec![false; n];
    let mut turn5 = vec![false; n];
    for i in 0..n {
        if i + 3 < n && linked[i] && linked[i + 1] && linked[i + 2] && has_hb(i + 3, i) {
            turn3[i] = true;
        }
        if i + 4 < n
            && linked[i]
            && linked[i + 1]
            && linked[i + 2]
            && linked[i + 3]
            && has_hb(i + 4, i)
        {
            turn4[i] = true;
        }
        if i + 5 < n
            && linked[i]
            && linked[i + 1]
            && linked[i + 2]
            && linked[i + 3]
            && linked[i + 4]
            && has_hb(i + 5, i)
        {
            turn5[i] = true;
        }
    }

    // 2. Detect β-bridges (parallel and antiparallel) & ladders
    // bridge_partners[i] stores (j, is_parallel)
    let mut bridges: Vec<Vec<(usize, bool)>> = vec![Vec::new(); n];
    for i in 1..(n - 1) {
        if !linked[i - 1] || !linked[i] {
            continue;
        }
        for j in (i + 3)..(n - 1) {
            if !linked[j - 1] || !linked[j] {
                continue;
            }
            let (Some(cai), Some(caj)) = (ca_pos[i], ca_pos[j]) else {
                continue;
            };
            if dist_sq(cai, caj) > CA_PAIR_MAX_SQ {
                continue;
            }
            let parallel = (has_hb(j, i - 1) && has_hb(i + 1, j))
                || (has_hb(i, j - 1) && has_hb(j + 1, i));
            // Kabsch & Sander (1983) Table 1 antiparallel bridge patterns:
            // close pair: Hbond(i, j) & Hbond(j, i); wide pair: Hbond(i+1, j-1) & Hbond(j+1, i-1)
            let antiparallel = (has_hb(i, j) && has_hb(j, i))
                || (has_hb(i + 1, j - 1) && has_hb(j + 1, i - 1));
            if parallel {
                bridges[i].push((j, true));
                bridges[j].push((i, true));
            } else if antiparallel {
                bridges[i].push((j, false));
                bridges[j].push((i, false));
            }
        }
    }

    let chain_linked = |a: usize, b: usize| -> bool {
        let lo = a.min(b);
        let hi = a.max(b);
        (lo..hi).all(|k| linked[k])
    };

    let mut is_sheet = vec![false; n];
    let mut is_bridge = vec![false; n];
    for i in 0..n {
        if !bridges[i].is_empty() {
            is_bridge[i] = true;
        }
    }

    // Merge consecutive or β-bulge bridges of the same orientation into extended β-ladders ('E')
    // Kabsch & Sander (1983) bulge rule: <= 1 extra residue on one strand and <= 4 on the partner strand.
    for i1 in 0..n {
        for &(j1, par) in &bridges[i1] {
            if j1 <= i1 {
                continue;
            }
            let max_i2 = (i1 + 5).min(n - 1);
            for (i2, b2_list) in bridges.iter().enumerate().take(max_i2 + 1).skip(i1 + 1) {
                let di = i2 - i1;
                if !chain_linked(i1, i2) {
                    break;
                }
                for &(j2, par2) in b2_list {
                    if par2 != par {
                        continue;
                    }
                    let valid_bulge = if par {
                        if j2 <= j1 {
                            false
                        } else {
                            let dj = j2 - j1;
                            ((di <= 2 && dj <= 5) || (di <= 5 && dj <= 2)) && chain_linked(j1, j2)
                        }
                    } else if j1 <= j2 {
                        false
                    } else {
                        let dj = j1 - j2;
                        ((di <= 2 && dj <= 5) || (di <= 5 && dj <= 2)) && chain_linked(j2, j1)
                    };
                    if valid_bulge {
                        is_sheet[i1..=i2].fill(true);
                        let (jlo, jhi) = if j1 < j2 { (j1, j2) } else { (j2, j1) };
                        is_sheet[jlo..=jhi].fill(true);
                    }
                }
            }
        }
    }

    // 3. Assign by exact Kabsch & Sander (1983) forward priority:
    //    H (α-helix) > B/E (β-sheet/bridge) > G (3_10-helix, non-overlapping) > I (π-helix, non-overlapping) > T (turn) > S (bend) > C (coil)
    // Priority 1: α-helix H (two consecutive 4-turns)
    for i in 1..n {
        if turn4[i - 1] && turn4[i] {
            codes[i..=(i + 3).min(n - 1)].fill(b'H');
        }
    }
    // Priority 2: β-sheet E & isolated β-bridge B (never overwrite H)
    for i in 0..n {
        if codes[i] == b'C' {
            if is_sheet[i] {
                codes[i] = b'E';
            } else if is_bridge[i] {
                codes[i] = b'B';
            }
        }
    }
    // Priority 3: 3_10-helix G (two consecutive 3-turns, only when all 3 slots are unassigned)
    for i in 1..n {
        if turn3[i - 1] && turn3[i] && i + 2 < n && codes[i..=(i + 2)].iter().all(|&c| c == b'C') {
            codes[i..=(i + 2)].fill(b'G');
        }
    }
    // Priority 4: π-helix I (two consecutive 5-turns, only when all 5 slots are unassigned)
    for i in 1..n {
        if turn5[i - 1] && turn5[i] && i + 4 < n && codes[i..=(i + 4)].iter().all(|&c| c == b'C') {
            codes[i..=(i + 4)].fill(b'I');
        }
    }
    // Priority 5: H-bonded Turns T (only on unassigned slots)
    for i in 0..n {
        if turn3[i] {
            for c in &mut codes[(i + 1)..=(i + 2).min(n - 1)] {
                if *c == b'C' {
                    *c = b'T';
                }
            }
        }
        if turn4[i] {
            for c in &mut codes[(i + 1)..=(i + 3).min(n - 1)] {
                if *c == b'C' {
                    *c = b'T';
                }
            }
        }
        if turn5[i] {
            for c in &mut codes[(i + 1)..=(i + 4).min(n - 1)] {
                if *c == b'C' {
                    *c = b'T';
                }
            }
        }
    }
    // Priority 6: Bend S (Cα curvature > 70 deg, only on unassigned slots)
    for i in 2..(n.saturating_sub(2)) {
        if codes[i] == b'C' && linked[i - 2] && linked[i - 1] && linked[i] && linked[i + 1] {
            if let (Some(cm2), Some(ci), Some(cp2)) = (ca_pos[i - 2], ca_pos[i], ca_pos[i + 2]) {
                let u = [ci[0] - cm2[0], ci[1] - cm2[1], ci[2] - cm2[2]];
                let v = [cp2[0] - ci[0], cp2[1] - ci[1], cp2[2] - ci[2]];
                let lu = (u[0] * u[0] + u[1] * u[1] + u[2] * u[2]).sqrt();
                let lv = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt();
                if lu > 1e-4 && lv > 1e-4 {
                    let cos_a = ((u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / (lu * lv))
                        .clamp(-1.0, 1.0);
                    if cos_a.acos().to_degrees() > 70.0 {
                        codes[i] = b'S';
                    }
                }
            }
        }
    }

    codes
}
