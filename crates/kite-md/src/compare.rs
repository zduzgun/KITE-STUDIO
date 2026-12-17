// SPDX-License-Identifier: Apache-2.0
//! Pure-Rust multi-replica & Apo-vs-Holo MD comparison engine (Mean ± SD envelope & ΔRMSF).

use std::collections::HashMap;

use kite_proto::{
    MdCompareEnsemblePoint, MdCompareRunStats, MdComparisonReport, MdComparisonRequest,
    MdDeltaRmsfPoint, MdFrameMetricPoint,
};

use crate::error::MdError;

const ENSEMBLE_GRID_POINTS: usize = 120;

/// Compares 2–6 MD analysis reports, producing ensemble Mean ± SD curves and per-residue ΔRMSF.
pub fn compare_md_reports(req: &MdComparisonRequest) -> Result<MdComparisonReport, MdError> {
    if req.runs.len() < 2 {
        return Err(MdError::InvalidInput(
            "at least 2 MD runs are required for multi-replica or Apo-vs-Holo comparison"
                .to_string(),
        ));
    }
    if req.runs.len() > 8 {
        return Err(MdError::InvalidInput(
            "comparison supports up to 8 MD runs at once".to_string(),
        ));
    }

    // 1. Per-run summary statistics
    let mut run_stats = Vec::with_capacity(req.runs.len());
    let mut common_max_t = f32::INFINITY;
    for r in &req.runs {
        let frames = &r.report.frames;
        let n = frames.len().max(1) as f64;
        let mean_bb = f64::from(r.report.mean_backbone_rmsd_angstrom);
        let var_bb: f64 = frames
            .iter()
            .map(|f| (f64::from(f.backbone_rmsd_angstrom) - mean_bb).powi(2))
            .sum::<f64>()
            / n;
        let top_hbond_pct = r
            .report
            .hbonds
            .first()
            .map(|h| h.occupancy_pct)
            .unwrap_or(0.0);
        if let Some(last) = frames.last() {
            if last.time_ps > 0.0 {
                common_max_t = common_max_t.min(last.time_ps);
            }
        }
        run_stats.push(MdCompareRunStats {
            run_id: r.run_id.clone(),
            label: r.label.clone(),
            role: if r.role.trim().is_empty() {
                "replica".to_string()
            } else {
                r.role.clone()
            },
            analyzed_frames: r.report.analyzed_frames,
            mean_bb_rmsd: r.report.mean_backbone_rmsd_angstrom,
            std_bb_rmsd: var_bb.sqrt() as f32,
            mean_lig_rmsd: r.report.mean_ligand_rmsd_angstrom,
            mean_rg: r.report.mean_rg_angstrom,
            mean_sasa: r.report.mean_sasa_angstrom2,
            top_hbond_pct,
        });
    }

    if !common_max_t.is_finite() || common_max_t <= 0.0 {
        common_max_t = req
            .runs
            .iter()
            .map(|r| r.report.frames.len().saturating_sub(1) as f32)
            .fold(1.0f32, f32::min)
            .max(1.0);
    }

    // 2. Interpolated ensemble Mean ± SD curves for Backbone RMSD and Rg
    let grid_n = ENSEMBLE_GRID_POINTS.min(
        req.runs
            .iter()
            .map(|r| r.report.frames.len())
            .max()
            .unwrap_or(2)
            .max(2),
    );
    let mut rmsd_ensemble = Vec::with_capacity(grid_n);
    let mut rg_ensemble = Vec::with_capacity(grid_n);

    for gi in 0..grid_n {
        let frac = (gi as f32) / ((grid_n - 1).max(1) as f32);
        let t_target = frac * common_max_t;

        let mut rmsd_vals = Vec::with_capacity(req.runs.len());
        let mut rg_vals = Vec::with_capacity(req.runs.len());
        for run in &req.runs {
            if let Some((rmsd, rg)) = interp_frame_metrics(&run.report.frames, t_target, frac) {
                rmsd_vals.push(rmsd);
                rg_vals.push(rg);
            }
        }
        rmsd_ensemble.push(aggregate_ensemble_pt(t_target, &rmsd_vals));
        rg_ensemble.push(aggregate_ensemble_pt(t_target, &rg_vals));
    }

    // 3. Per-residue ΔRMSF (target − base, e.g. Holo − Apo)
    let base_run = req
        .base_run_id
        .as_deref()
        .and_then(|id| req.runs.iter().find(|r| r.run_id == id))
        .or_else(|| {
            req.runs
                .iter()
                .find(|r| r.role.eq_ignore_ascii_case("apo"))
        })
        .unwrap_or(&req.runs[0]);
    let target_run = req
        .target_run_id
        .as_deref()
        .and_then(|id| req.runs.iter().find(|r| r.run_id == id))
        .or_else(|| {
            req.runs
                .iter()
                .find(|r| r.run_id != base_run.run_id && r.role.eq_ignore_ascii_case("holo"))
        })
        .or_else(|| req.runs.iter().find(|r| r.run_id != base_run.run_id))
        .unwrap_or(&req.runs[req.runs.len() - 1]);

    let mut base_by_key: HashMap<String, f32> = HashMap::new();
    let mut base_by_seq: HashMap<i32, f32> = HashMap::new();
    for p in &base_run.report.rmsf {
        let key = format!("{}:{}", p.chain, p.res_seq);
        base_by_key.insert(key, p.rmsf_angstrom);
        base_by_seq.entry(p.res_seq).or_insert(p.rmsf_angstrom);
    }

    let mut delta_rmsf = Vec::with_capacity(target_run.report.rmsf.len());
    for p in &target_run.report.rmsf {
        let key = format!("{}:{}", p.chain, p.res_seq);
        let base_val = base_by_key
            .get(&key)
            .copied()
            .or_else(|| base_by_seq.get(&p.res_seq).copied());
        if let Some(bv) = base_val {
            delta_rmsf.push(MdDeltaRmsfPoint {
                residue_key: key,
                chain: p.chain.clone(),
                res_seq: p.res_seq,
                res_name: p.res_name.clone(),
                base_rmsf: bv,
                target_rmsf: p.rmsf_angstrom,
                delta_rmsf: p.rmsf_angstrom - bv,
                is_pocket: p.is_pocket,
            });
        }
    }

    Ok(MdComparisonReport {
        runs: run_stats,
        rmsd_ensemble,
        rg_ensemble,
        delta_rmsf_base_label: base_run.label.clone(),
        delta_rmsf_target_label: target_run.label.clone(),
        delta_rmsf,
    })
}

fn interp_frame_metrics(
    frames: &[MdFrameMetricPoint],
    t_target: f32,
    frac: f32,
) -> Option<(f32, f32)> {
    if frames.is_empty() {
        return None;
    }
    if frames.len() == 1 {
        return Some((frames[0].backbone_rmsd_angstrom, frames[0].rg_angstrom));
    }
    let has_time = frames.last().is_some_and(|l| l.time_ps > frames[0].time_ps);
    if !has_time {
        let f_idx = frac * ((frames.len() - 1) as f32);
        let i0 = (f_idx.floor() as usize).min(frames.len() - 1);
        let i1 = (i0 + 1).min(frames.len() - 1);
        let alpha = f_idx - (i0 as f32);
        let rmsd = frames[i0].backbone_rmsd_angstrom * (1.0 - alpha)
            + frames[i1].backbone_rmsd_angstrom * alpha;
        let rg = frames[i0].rg_angstrom * (1.0 - alpha) + frames[i1].rg_angstrom * alpha;
        return Some((rmsd, rg));
    }

    // Binary search by time_ps
    let pos = frames.partition_point(|f| f.time_ps < t_target);
    if pos == 0 {
        return Some((frames[0].backbone_rmsd_angstrom, frames[0].rg_angstrom));
    }
    if pos >= frames.len() {
        let last = &frames[frames.len() - 1];
        return Some((last.backbone_rmsd_angstrom, last.rg_angstrom));
    }
    let a = &frames[pos - 1];
    let b = &frames[pos];
    let dt = (b.time_ps - a.time_ps).max(1e-6);
    let alpha = ((t_target - a.time_ps) / dt).clamp(0.0, 1.0);
    let rmsd = a.backbone_rmsd_angstrom * (1.0 - alpha) + b.backbone_rmsd_angstrom * alpha;
    let rg = a.rg_angstrom * (1.0 - alpha) + b.rg_angstrom * alpha;
    Some((rmsd, rg))
}

fn aggregate_ensemble_pt(time_ps: f32, vals: &[f32]) -> MdCompareEnsemblePoint {
    if vals.is_empty() {
        return MdCompareEnsemblePoint {
            time_ps,
            mean: 0.0,
            std_dev: 0.0,
            min: 0.0,
            max: 0.0,
        };
    }
    let n = vals.len() as f64;
    let mean: f64 = vals.iter().map(|&v| f64::from(v)).sum::<f64>() / n;
    let var: f64 = vals
        .iter()
        .map(|&v| (f64::from(v) - mean).powi(2))
        .sum::<f64>()
        / n;
    let min = vals.iter().copied().fold(f32::INFINITY, f32::min);
    let max = vals.iter().copied().fold(f32::NEG_INFINITY, f32::max);
    MdCompareEnsemblePoint {
        time_ps,
        mean: mean as f32,
        std_dev: var.sqrt() as f32,
        min,
        max,
    }
}
