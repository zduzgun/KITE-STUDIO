// SPDX-License-Identifier: Apache-2.0
/**
 * Pure Publication Booktabs Summary Table & Multi-Panel Journal Figure Composer
 * for KITE Studio Tab 4 (MD Analysis).
 *
 * Strictly adheres to KITE Studio's architecture: all MD trajectory metrics are
 * computed in Rust (`kite-md` / `kite-wasm`); this module only summarizes those
 * numeric arrays into descriptive statistics, LaTeX/Word Booktabs tables, and
 * journal-dimensioned multi-panel vector SVG plates ready for 300/600 DPI PNG/TIFF export.
 *
 * Pure JS, Zero GPL, deterministic and directly unit-testable in Node.
 */

import {
  renderMdContactsChartSvg,
  renderMdRgSasaChartSvg,
  renderMdRmsdChartSvg,
  renderMdRmsfChartSvg,
  renderMdSidChartSvg,
} from './mdCharts.js';
import {
  renderMdBindingEnergyChartSvg,
  renderMdClustersChartSvg,
  renderMdComparisonChartSvg,
  renderMdDccmChartSvg,
  renderMdDsspChartSvg,
  renderMdPcaFelChartSvg,
  renderMdThermodynamicsChartSvg,
} from './mdAdvancedCharts.js';
import {
  formatBooktabsLatex,
  formatDelimitedTable,
  formatMarkdownTable,
  formatWordBooktabsHtml,
} from './dockingReportTable.js';

export {
  formatBooktabsLatex,
  formatDelimitedTable,
  formatMarkdownTable,
  formatWordBooktabsHtml,
};

export const MD_PUBLICATION_PRESETS = Object.freeze({
  nature_300: Object.freeze({
    id: 'nature_300',
    label: 'Nature / Science Full-Width (180 mm · 300 DPI)',
    widthMm: 180,
    dpi: 300,
  }),
  nature_600: Object.freeze({
    id: 'nature_600',
    label: 'Nature / Science Ultra-Crisp (180 mm · 600 DPI)',
    widthMm: 180,
    dpi: 600,
  }),
  acs_300: Object.freeze({
    id: 'acs_300',
    label: 'ACS Two-Column (178 mm · 300 DPI)',
    widthMm: 178,
    dpi: 300,
  }),
  cell_300: Object.freeze({
    id: 'cell_300',
    label: 'Cell Press Full-Width (174 mm · 300 DPI)',
    widthMm: 174,
    dpi: 300,
  }),
  slide_16x9: Object.freeze({
    id: 'slide_16x9',
    label: 'Presentation 16:9 Slide (254 mm · 150 DPI)',
    widthMm: 254,
    dpi: 150,
  }),
});

export const MD_FIGURE_LAYOUTS = Object.freeze({
  full_6: Object.freeze({
    id: 'full_6',
    label: '6-Panel Full Plate (3×2: A–F)',
    cols: 2,
    rows: 3,
    panelCount: 6,
    hasSummaryTable: false,
  }),
  core_4: Object.freeze({
    id: 'core_4',
    label: '4-Panel Core Stability (2×2: A–D)',
    cols: 2,
    rows: 2,
    panelCount: 4,
    hasSummaryTable: false,
  }),
  dynamics_4: Object.freeze({
    id: 'dynamics_4',
    label: '4-Panel Dynamics (2×2: A–D)',
    cols: 2,
    rows: 2,
    panelCount: 4,
    hasSummaryTable: false,
  }),
  core_4_table: Object.freeze({
    id: 'core_4_table',
    label: '4-Panel + Booktabs Summary (A–E)',
    cols: 2,
    rows: 2,
    panelCount: 4,
    hasSummaryTable: true,
  }),
});

function escapeXml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function finiteOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function fmtNum(v, decimals = 2) {
  const n = finiteOrNull(v);
  return n === null ? '—' : n.toFixed(decimals);
}

function formatDurationLabel(session, report) {
  const frames = Array.isArray(report?.frames) ? report.frames : [];
  const lastPs =
    finiteOrNull(session?.end_time_ps) ??
    (frames.length ? finiteOrNull(frames[frames.length - 1]?.time_ps) : null);
  const firstPs =
    finiteOrNull(session?.start_time_ps) ??
    (frames.length ? finiteOrNull(frames[0]?.time_ps) : 0) ??
    0;
  if (lastPs !== null && lastPs > 0) {
    const spanPs = Math.max(0, lastPs - firstPs);
    if (lastPs >= 2000 || spanPs >= 2000) {
      return `${(lastPs / 1000).toFixed(2)} ns`;
    }
    return `${lastPs.toFixed(0)} ps`;
  }
  const n = Number(report?.analyzed_frames || frames.length || 0);
  return `${n} frames`;
}

function formatTimeStamp(timePs) {
  const t = finiteOrNull(timePs);
  if (t === null) return '—';
  return t >= 2000 ? `${(t / 1000).toFixed(2)} ns` : `${t.toFixed(0)} ps`;
}

/**
 * Pure descriptive statistics (Mean, unbiased Sample SD, Min, Max, Final) over
 * Rust-computed per-frame numeric arrays.
 */
export function computeMdSeriesStats(values) {
  if (!Array.isArray(values)) return null;
  const nums = [];
  for (const raw of values) {
    const n = finiteOrNull(raw);
    if (n !== null) nums.push(n);
  }
  const count = nums.length;
  if (count === 0) return null;
  let sum = 0;
  let min = Infinity;
  let max = -Infinity;
  for (const v of nums) {
    sum += v;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  const mean = sum / count;
  let variance = 0;
  if (count > 1) {
    let sq = 0;
    for (const v of nums) {
      const d = v - mean;
      sq += d * d;
    }
    variance = sq / (count - 1);
  }
  return {
    count,
    mean,
    sd: Math.sqrt(Math.max(0, variance)),
    min,
    max,
    final: nums[count - 1],
  };
}

/**
 * Catalog of swappable MD chart panels available in the Tab 4 Multi-Panel Figure Studio.
 */
export const MD_PANEL_CATALOG = Object.freeze([
  {
    id: 'rmsd',
    label: 'Backbone & Ligand RMSD',
    isAvailable: (ctx) => Boolean(ctx?.report?.frames?.length),
    render: (ctx, dim) => renderMdRmsdChartSvg(ctx?.report, dim),
  },
  {
    id: 'rmsf',
    label: 'Per-Residue Cα RMSF',
    isAvailable: (ctx) => Boolean(ctx?.report?.rmsf?.length),
    render: (ctx, dim) => renderMdRmsfChartSvg(ctx?.report, dim),
  },
  {
    id: 'rg_sasa',
    label: 'Radius of Gyration & SASA',
    isAvailable: (ctx) => Boolean(ctx?.report?.frames?.length),
    render: (ctx, dim) => renderMdRgSasaChartSvg(ctx?.report, dim),
  },
  {
    id: 'contacts',
    label: 'H-Bonds & Metal Coordination',
    isAvailable: (ctx) => Boolean(ctx?.report?.hbonds?.length || ctx?.report?.metals?.length),
    render: (ctx, dim) => renderMdContactsChartSvg(ctx?.report, dim),
  },
  {
    id: 'sid',
    label: 'Maestro-SID Contact Timeline',
    isAvailable: (ctx) => Boolean(ctx?.report?.interaction_timeline?.residues?.length),
    render: (ctx, dim) => renderMdSidChartSvg(ctx?.report, dim),
  },
  {
    id: 'pca_fel',
    label: 'PCA & 2D Free Energy Landscape',
    isAvailable: (ctx) => Boolean((ctx?.report?.pca_fel?.frames?.length || 0) >= 3),
    render: (ctx, dim) => renderMdPcaFelChartSvg(ctx?.report, dim),
  },
  {
    id: 'clusters',
    label: 'GROMOS Conformational Clusters',
    isAvailable: (ctx) => Boolean(ctx?.report?.clustering?.clusters?.length),
    render: (ctx, dim) => renderMdClustersChartSvg(ctx?.report, dim),
  },
  {
    id: 'dccm',
    label: 'Cross-Correlation Matrix (DCCM)',
    isAvailable: (ctx) => Boolean(ctx?.report?.dccm?.matrix?.length),
    render: (ctx, dim) => renderMdDccmChartSvg(ctx?.report, dim),
  },
  {
    id: 'dssp',
    label: 'DSSP Secondary Structure',
    isAvailable: (ctx) => Boolean(ctx?.report?.dssp_timeline?.frame_summaries?.length),
    render: (ctx, dim) => renderMdDsspChartSvg(ctx?.report, dim),
  },
  {
    id: 'diagram2d',
    label: '2D Pocket % Occupancy',
    isAvailable: (ctx) => Boolean(ctx?.diagram2dSvg && String(ctx.diagram2dSvg).includes('<svg')),
    render: (ctx) => String(ctx?.diagram2dSvg || ''),
  },
  {
    id: 'binding_energy',
    label: 'Binding Energy Trajectory (ΔG)',
    isAvailable: (ctx) => Boolean(ctx?.energyReport?.points?.length),
    render: (ctx, dim) => renderMdBindingEnergyChartSvg(ctx?.energyReport, dim),
  },
  {
    id: 'compare',
    label: 'Ensemble Mean ± SD & ΔRMSF',
    isAvailable: (ctx) => Boolean((ctx?.comparisonReport?.rmsd_ensemble?.length || 0) >= 2),
    render: (ctx, dim) =>
      renderMdComparisonChartSvg(ctx?.comparisonReport, {
        ...dim,
        rawRuns: ctx?.pinnedRuns || [],
      }),
  },
  {
    id: 'thermodynamics',
    label: 'GROMACS .edr / .xvg Thermodynamics',
    isAvailable: (ctx) => Boolean(ctx?.thermoReport?.series?.length),
    render: (ctx, dim) => renderMdThermodynamicsChartSvg(ctx?.thermoReport, dim),
  },
]);

const PANEL_BY_ID = new Map(MD_PANEL_CATALOG.map((p) => [p.id, p]));

/**
 * Picks sensible default chart panels for the requested layout based on available MD outputs.
 */
export function resolveDefaultMdPanelSlots(layoutId = 'full_6', ctx = {}) {
  const hasSid = Boolean(ctx?.report?.interaction_timeline?.residues?.length);
  const hasPca = Boolean((ctx?.report?.pca_fel?.frames?.length || 0) >= 3);
  const hasClusters = Boolean(ctx?.report?.clustering?.clusters?.length);
  const hasDccm = Boolean(ctx?.report?.dccm?.matrix?.length);
  const hasDssp = Boolean(ctx?.report?.dssp_timeline?.frame_summaries?.length);
  const has2d = Boolean(ctx?.diagram2dSvg && String(ctx.diagram2dSvg).includes('<svg'));
  const hasEnergy = Boolean(ctx?.energyReport?.points?.length);

  if (layoutId === 'core_4' || layoutId === 'core_4_table') {
    return ['rmsd', 'rmsf', 'rg_sasa', hasSid ? 'sid' : 'contacts'];
  }
  if (layoutId === 'dynamics_4') {
    return [
      hasPca ? 'pca_fel' : 'rmsd',
      hasClusters ? 'clusters' : 'rmsf',
      hasDccm ? 'dccm' : 'rg_sasa',
      hasDssp ? 'dssp' : 'contacts',
    ];
  }
  return [
    'rmsd',
    'rmsf',
    hasSid ? 'sid' : 'rg_sasa',
    hasPca ? 'pca_fel' : 'contacts',
    has2d ? 'diagram2d' : hasClusters ? 'clusters' : 'dccm',
    hasEnergy ? 'binding_energy' : hasDssp ? 'dssp' : 'rg_sasa',
  ];
}

/**
 * Builds a normalized Booktabs-compatible publication table dataset from Tab 4 MD outputs.
 *
 * @param {{
 *   tableKind?: 'summary' | 'contacts' | 'clusters' | 'compare',
 *   session?: object | null,
 *   report?: object | null,
 *   energyReport?: object | null,
 *   thermoReport?: object | null,
 *   comparisonReport?: object | null,
 *   topN?: number | null,
 * }} opts
 */
function resolveMdProvenanceTier(session, report, explicit = null) {
  const cand =
    explicit ||
    session?.provenance_tier ||
    report?.provenance_tier ||
    (String(session?.title || '').toLowerCase().includes('illustrative') ||
    String(session?.session_id || '').toLowerCase().includes('pocket_demo')
      ? 'ILLUSTRATIVE'
      : 'LIVE');
  const norm = String(cand || 'LIVE').trim().toUpperCase();
  return norm === 'ILLUSTRATIVE' || norm === 'REFERENCE' ? norm : 'LIVE';
}

function mdProvenancePrefix(tier) {
  if (tier === 'ILLUSTRATIVE') return '[ILLUSTRATIVE TEACHING FIXTURE] ';
  if (tier === 'REFERENCE') return '[REFERENCE BENCHMARK] ';
  return '';
}

export function buildMdPublicationTableDataset({
  tableKind = 'summary',
  session = null,
  report = null,
  energyReport = null,
  thermoReport = null,
  comparisonReport = null,
  provenanceTier: explicitProvenanceTier = null,
  topN = null,
} = {}) {
  const provenanceTier = resolveMdProvenanceTier(session, report, explicitProvenanceTier);
  const provPrefix = mdProvenancePrefix(provenanceTier);
  const titleBase = String(session?.title || session?.session_id || 'MD Trajectory');
  const slug = titleBase.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'md';
  const durLabel = formatDurationLabel(session, report);
  const limit =
    topN !== null && topN !== undefined && Number(topN) > 0
      ? Math.max(1, Math.round(Number(topN)))
      : Infinity;

  // 1. Global Trajectory & Convergence Summary Table
  if (tableKind === 'summary') {
    const frames = Array.isArray(report?.frames) ? report.frames : [];
    const columns = [
      { key: 'metric', label: 'Metric', align: 'left' },
      { key: 'mean_sd', label: 'Mean ± SD', align: 'right' },
      { key: 'min', label: 'Min', align: 'right' },
      { key: 'max', label: 'Max', align: 'right' },
      { key: 'final_val', label: 'Final / Peak', align: 'right' },
      { key: 'unit', label: 'Unit', align: 'left' },
    ];
    const rows = [];
    const pushStatRow = (id, label, stats, unit, decimals = 2, { boldMean = false, finalOverride = null } = {}) => {
      if (!stats) return;
      const boldKeys = new Set();
      if (boldMean) boldKeys.add('mean_sd');
      rows.push({
        id,
        cells: {
          metric: label,
          mean_sd: `${stats.mean.toFixed(decimals)} ± ${stats.sd.toFixed(decimals)}`,
          min: stats.min.toFixed(decimals),
          max: stats.max.toFixed(decimals),
          final_val: finalOverride !== null ? String(finalOverride) : stats.final.toFixed(decimals),
          unit,
        },
        boldKeys,
      });
    };

    const bbStats = computeMdSeriesStats(frames.map((f) => f.backbone_rmsd_angstrom));
    if (bbStats) {
      pushStatRow('bb_rmsd', 'Backbone RMSD', bbStats, 'Å', 2, { boldMean: true });
    } else if (finiteOrNull(report?.mean_backbone_rmsd_angstrom) !== null) {
      rows.push({
        id: 'bb_rmsd',
        cells: {
          metric: 'Backbone RMSD',
          mean_sd: fmtNum(report.mean_backbone_rmsd_angstrom, 2),
          min: '—',
          max: fmtNum(report.max_backbone_rmsd_angstrom, 2),
          final_val: '—',
          unit: 'Å',
        },
        boldKeys: new Set(['mean_sd']),
      });
    }

    const ligStats = computeMdSeriesStats(frames.map((f) => f.ligand_rmsd_angstrom));
    if (ligStats && (ligStats.max > 0 || finiteOrNull(report?.mean_ligand_rmsd_angstrom) !== null)) {
      pushStatRow('lig_rmsd', 'Ligand RMSD', ligStats, 'Å', 2, { boldMean: true });
    } else if (finiteOrNull(report?.mean_ligand_rmsd_angstrom) !== null) {
      rows.push({
        id: 'lig_rmsd',
        cells: {
          metric: 'Ligand RMSD',
          mean_sd: fmtNum(report.mean_ligand_rmsd_angstrom, 2),
          min: '—',
          max: fmtNum(report.max_ligand_rmsd_angstrom, 2),
          final_val: '—',
          unit: 'Å',
        },
        boldKeys: new Set(['mean_sd']),
      });
    }

    const rgStats = computeMdSeriesStats(frames.map((f) => f.rg_angstrom));
    pushStatRow('rg', 'Radius of Gyration (Rg)', rgStats, 'Å', 2);

    const sasaStats = computeMdSeriesStats(frames.map((f) => f.total_sasa_angstrom2));
    if (sasaStats && sasaStats.max > 0) {
      pushStatRow('sasa', 'Total SASA', sasaStats, 'Å²', 0);
    }

    const buriedStats = computeMdSeriesStats(frames.map((f) => f.buried_sasa_angstrom2));
    if (buriedStats && buriedStats.max > 0) {
      pushStatRow('buried_sasa', 'Buried Interface SASA', buriedStats, 'Å²', 0);
    }

    const hbondStats = computeMdSeriesStats(frames.map((f) => f.hbond_count));
    if (hbondStats && (hbondStats.max > 0 || (report?.hbonds?.length || 0) > 0)) {
      pushStatRow('hbonds', 'Hydrogen Bonds / Frame', hbondStats, 'count', 2);
    }

    const metalStats = computeMdSeriesStats(frames.map((f) => f.metal_coord_count));
    if (metalStats && (metalStats.max > 0 || (report?.metals?.length || 0) > 0)) {
      pushStatRow('metals', 'Metal Coordination No.', metalStats, 'donors', 2);
    }

    const rmsfList = Array.isArray(report?.rmsf) ? report.rmsf : [];
    const rmsfStats = computeMdSeriesStats(rmsfList.map((r) => r.rmsf_angstrom));
    if (rmsfStats) {
      const pocketRmsf = computeMdSeriesStats(
        rmsfList.filter((r) => r.is_pocket).map((r) => r.rmsf_angstrom)
      );
      const peakRes = rmsfList.reduce(
        (best, r) => (Number(r.rmsf_angstrom || 0) > Number(best?.rmsf_angstrom || -1) ? r : best),
        null
      );
      pushStatRow(
        'rmsf_all',
        'Cα RMSF (All Residues)',
        rmsfStats,
        'Å',
        2,
        {
          finalOverride: peakRes
            ? `${peakRes.res_name} ${peakRes.chain}:${peakRes.res_seq} (${fmtNum(peakRes.rmsf_angstrom, 2)})`
            : fmtNum(rmsfStats.max, 2),
        }
      );
      if (pocketRmsf) {
        pushStatRow('rmsf_pocket', 'Cα RMSF (Binding Pocket)', pocketRmsf, 'Å', 2);
      }
    }

    const dssp = report?.dssp_timeline;
    if (dssp) {
      const dFrames = Array.isArray(dssp.frame_summaries) ? dssp.frame_summaries : [];
      const helixSt = computeMdSeriesStats(dFrames.map((f) => f.helix_pct));
      const sheetSt = computeMdSeriesStats(dFrames.map((f) => f.sheet_pct));
      const coilSt = computeMdSeriesStats(dFrames.map((f) => f.coil_pct));
      if (helixSt) {
        pushStatRow('dssp_helix', 'DSSP α-Helix Content', helixSt, '%', 1);
      } else if (finiteOrNull(dssp.mean_helix_pct) !== null) {
        rows.push({
          id: 'dssp_helix',
          cells: {
            metric: 'DSSP α-Helix Content',
            mean_sd: fmtNum(dssp.mean_helix_pct, 1),
            min: '—',
            max: '—',
            final_val: '—',
            unit: '%',
          },
          boldKeys: new Set(),
        });
      }
      if (sheetSt) {
        pushStatRow('dssp_sheet', 'DSSP β-Sheet Content', sheetSt, '%', 1);
      } else if (finiteOrNull(dssp.mean_sheet_pct) !== null) {
        rows.push({
          id: 'dssp_sheet',
          cells: {
            metric: 'DSSP β-Sheet Content',
            mean_sd: fmtNum(dssp.mean_sheet_pct, 1),
            min: '—',
            max: '—',
            final_val: '—',
            unit: '%',
          },
          boldKeys: new Set(),
        });
      }
      if (coilSt) {
        pushStatRow('dssp_coil', 'DSSP Coil Content', coilSt, '%', 1);
      }
    }

    const topCluster = report?.clustering?.clusters?.[0];
    if (topCluster) {
      rows.push({
        id: 'top_cluster',
        cells: {
          metric: `Dominant GROMOS Cluster (#${topCluster.cluster_id})`,
          mean_sd: `${fmtNum(topCluster.population_pct, 1)}% (${topCluster.size} fr.)`,
          min: '—',
          max: '—',
          final_val: `Fr. #${Number(topCluster.medoid_frame_index ?? 0) + 1} (${formatTimeStamp(topCluster.medoid_time_ps)})`,
          unit: 'medoid',
        },
        boldKeys: new Set(['mean_sd']),
      });
    }

    if (energyReport && finiteOrNull(energyReport.mean_kcal_mol) !== null) {
      rows.push({
        id: 'binding_energy',
        cells: {
          metric: `Binding Energy (${energyReport.engine_label || 'Vina'})`,
          mean_sd: `${fmtNum(energyReport.mean_kcal_mol, 2)} ± ${fmtNum(energyReport.std_kcal_mol ?? 0, 2)}`,
          min: fmtNum(energyReport.min_kcal_mol, 2),
          max: fmtNum(energyReport.max_kcal_mol, 2),
          final_val:
            energyReport.best_frame_index != null
              ? `Fr. #${Number(energyReport.best_frame_index) + 1} (${fmtNum(energyReport.min_kcal_mol, 2)})`
              : fmtNum(energyReport.min_kcal_mol, 2),
          unit: 'kcal/mol',
        },
        boldKeys: new Set(['mean_sd', 'min']),
      });
    }

    const thermoSeries = Array.isArray(thermoReport?.series) ? thermoReport.series.slice(0, 3) : [];
    for (const s of thermoSeries) {
      if (finiteOrNull(s?.mean) === null) continue;
      rows.push({
        id: `thermo_${s.name}`,
        cells: {
          metric: `Thermo: ${String(s.name)}`,
          mean_sd: `${fmtNum(s.mean, 2)} ± ${fmtNum(s.std_dev ?? 0, 2)}`,
          min: fmtNum(s.min, 1),
          max: fmtNum(s.max, 1),
          final_val: Array.isArray(s.values) && s.values.length ? fmtNum(s.values[s.values.length - 1], 1) : '—',
          unit: String(s.unit || '—'),
        },
        boldKeys: new Set(),
      });
    }

    const slicedRows = rows.slice(0, limit);
    return {
      tableKind: 'summary',
      provenanceTier,
      title: `${provPrefix}${titleBase} — MD Trajectory & Convergence Summary (${durLabel})`,
      caption: `${provPrefix}Global molecular dynamics trajectory metrics for ${titleBase} (${report?.analyzed_frames || frames.length} analyzed frames, ${durLabel}, ${report?.align_mode || 'backbone'} alignment) computed with pure-Rust kite-md in KITE Studio.`,
      latexLabel: `tab:kite_md_summary_${slug}`,
      columns,
      rows: slicedRows,
    };
  }

  // 2. Persistent Protein–Ligand Contacts, H-Bonds & Metal Coordination
  if (tableKind === 'contacts') {
    const sidRes = Array.isArray(report?.interaction_timeline?.residues)
      ? report.interaction_timeline.residues
      : [];
    if (sidRes.length > 0) {
      const sliced = sidRes.slice(0, limit);
      const hasHydro = sliced.some((r) => Number(r.hydrophobic_pct || 0) > 0);
      const hasMetal = sliced.some((r) => Number(r.metal_pct || 0) > 0);
      const hasPi = sliced.some((r) => Number(r.pi_stacking_pct || 0) > 0);
      const hasWater = sliced.some((r) => Number(r.water_bridge_pct || 0) > 0);

      const columns = [
        { key: 'residue', label: 'Residue', align: 'left' },
        { key: 'any_pct', label: 'Any Contact (%)', align: 'right' },
        { key: 'hbond_pct', label: 'H-Bond (%)', align: 'right' },
        ...(hasHydro ? [{ key: 'hydro_pct', label: 'Hydrophobic (%)', align: 'right' }] : []),
        ...(hasMetal ? [{ key: 'metal_pct', label: 'Metal (%)', align: 'right' }] : []),
        ...(hasPi ? [{ key: 'pi_pct', label: 'π–π (%)', align: 'right' }] : []),
        ...(hasWater ? [{ key: 'water_pct', label: 'Water Br. (%)', align: 'right' }] : []),
      ];

      let bestAny = -1;
      for (const r of sliced) {
        const v = Number(r.any_contact_pct || 0);
        if (v > bestAny) bestAny = v;
      }

      const rows = sliced.map((r, idx) => {
        const anyV = Number(r.any_contact_pct || 0);
        const boldKeys = new Set();
        if (anyV >= 50 || (bestAny > 0 && Math.abs(anyV - bestAny) < 1e-6)) {
          boldKeys.add('any_pct');
        }
        return {
          id: `sid_${r.residue_key || idx}`,
          cells: {
            residue: `${r.res_name || 'RES'} ${r.residue_key || `${r.chain}:${r.res_seq}`}`,
            any_pct: fmtNum(anyV, 1),
            hbond_pct: fmtNum(r.hbond_pct ?? 0, 1),
            hydro_pct: fmtNum(r.hydrophobic_pct ?? 0, 1),
            metal_pct: fmtNum(r.metal_pct ?? 0, 1),
            pi_pct: fmtNum(r.pi_stacking_pct ?? 0, 1),
            water_pct: fmtNum(r.water_bridge_pct ?? 0, 1),
          },
          boldKeys,
        };
      });

      return {
        tableKind: 'contacts',
        provenanceTier,
        title: `${provPrefix}${titleBase} — Persistent Protein–Ligand Contacts (SID Timeline)`,
        caption: `${provPrefix}Top ${rows.length} persistent protein–ligand contact residues for ${titleBase} (${durLabel}) stratified by interaction geometry in KITE Studio. Occupancies ≥ 50% are highlighted in bold.`,
        latexLabel: `tab:kite_md_contacts_${slug}`,
        columns,
        rows,
      };
    }

    // Fallback: H-Bonds + Metal Coordination donors
    const columns = [
      { key: 'protein', label: 'Protein Residue', align: 'left' },
      { key: 'partner', label: 'Partner', align: 'left' },
      { key: 'kind', label: 'Type', align: 'left' },
      { key: 'occ', label: 'Occupancy (%)', align: 'right' },
      { key: 'dist', label: 'Mean Dist. (Å)', align: 'right' },
    ];
    const combined = [];
    for (const hb of report?.hbonds || []) {
      combined.push({
        id: `hb_${hb.protein_chain}_${hb.protein_res_seq}_${hb.protein_atom}`,
        occNum: Number(hb.occupancy_pct || 0),
        cells: {
          protein: `${hb.protein_res_name} ${hb.protein_chain}:${hb.protein_res_seq}.${hb.protein_atom}`,
          partner: `${hb.partner_label}.${hb.partner_atom}`,
          kind: hb.is_ligand_contact ? 'Ligand H-Bond' : 'Protein H-Bond',
          occ: fmtNum(hb.occupancy_pct, 1),
          dist: fmtNum(hb.mean_distance_angstrom, 2),
        },
        boldKeys: Number(hb.occupancy_pct || 0) >= 50 ? new Set(['occ']) : new Set(),
      });
    }
    for (const m of report?.metals || []) {
      for (const d of m.donors || []) {
        combined.push({
          id: `metal_${m.metal_label}_${d.donor_label}`,
          occNum: Number(d.occupancy_pct || 0),
          cells: {
            protein: `${d.donor_label}.${d.donor_atom}`,
            partner: String(m.metal_label || m.element || 'Metal'),
            kind: `Metal (${m.element || 'Ion'})`,
            occ: fmtNum(d.occupancy_pct, 1),
            dist: fmtNum(d.mean_distance_angstrom, 2),
          },
          boldKeys: Number(d.occupancy_pct || 0) >= 50 ? new Set(['occ']) : new Set(),
        });
      }
    }
    combined.sort((a, b) => b.occNum - a.occNum);
    const rows = combined.slice(0, limit);
    return {
      tableKind: 'contacts',
      provenanceTier,
      title: `${provPrefix}${titleBase} — Persistent H-Bonds & Metal Coordination`,
      caption: `${provPrefix}Persistent hydrogen-bond and metal-coordination geometries for ${titleBase} (${durLabel}) computed with kite-md in KITE Studio. Occupancies ≥ 50% are highlighted in bold.`,
      latexLabel: `tab:kite_md_contacts_${slug}`,
      columns,
      rows,
    };
  }

  // 3. Conformational Clusters (GROMOS) & PCA/FEL Basins
  if (tableKind === 'clusters') {
    const columns = [
      { key: 'state', label: 'Cluster / Basin', align: 'left' },
      { key: 'method', label: 'Method', align: 'left' },
      { key: 'pop', label: 'Population (%)', align: 'right' },
      { key: 'frames', label: 'Frames', align: 'right' },
      { key: 'medoid', label: 'Representative Frame', align: 'left' },
      { key: 'spread', label: 'Intra-RMSD / ΔG', align: 'right' },
    ];
    const rows = [];
    for (const c of report?.clustering?.clusters || []) {
      const isTop = Number(c.cluster_id) === 1;
      rows.push({
        id: `cluster_${c.cluster_id}`,
        cells: {
          state: `Cluster #${c.cluster_id}`,
          method: 'GROMOS',
          pop: fmtNum(c.population_pct, 1),
          frames: String(c.size ?? '—'),
          medoid: `Frame #${Number(c.medoid_frame_index ?? 0) + 1} (${formatTimeStamp(c.medoid_time_ps)})`,
          spread: `${fmtNum(c.mean_intra_rmsd_angstrom, 2)} Å`,
        },
        boldKeys: isTop ? new Set(['pop', 'state']) : new Set(),
      });
    }
    for (const b of report?.pca_fel?.basins || []) {
      const isGlobalMin = finiteOrNull(b.delta_g_kcal_mol) !== null && Number(b.delta_g_kcal_mol) <= 0.01;
      rows.push({
        id: `basin_${b.basin_id}`,
        cells: {
          state: `FEL Basin B${b.basin_id}`,
          method: 'PCA–FEL',
          pop: fmtNum(b.population_pct, 1),
          frames: '—',
          medoid: `Frame #${Number(b.representative_frame_index ?? 0) + 1} (${formatTimeStamp(b.time_ps)})`,
          spread: `${fmtNum(b.delta_g_kcal_mol, 2)} kcal/mol`,
        },
        boldKeys: isGlobalMin ? new Set(['spread', 'state']) : new Set(),
      });
    }
    const sliced = rows.slice(0, limit);
    const cutoffStr =
      report?.clustering?.cutoff_angstrom != null
        ? ` (RMSD cutoff ${fmtNum(report.clustering.cutoff_angstrom, 2)} Å)`
        : '';
    return {
      tableKind: 'clusters',
      provenanceTier,
      title: `${provPrefix}${titleBase} — Conformational Clusters & PCA/FEL Basins`,
      caption: `${provPrefix}Dominant conformational clusters via Daura GROMOS clustering${cutoffStr} and 2D PCA Boltzmann free-energy landscape (FEL) minima for ${titleBase} (${durLabel}).`,
      latexLabel: `tab:kite_md_clusters_${slug}`,
      columns,
      rows: sliced,
    };
  }

  // 4. Multi-Replica / Apo vs. Holo Ensemble Comparison
  const runs = Array.isArray(comparisonReport?.runs) ? comparisonReport.runs : [];
  const hasRg = runs.some((r) => finiteOrNull(r.mean_rg) !== null);
  const hasLig = runs.some((r) => finiteOrNull(r.mean_lig_rmsd) !== null);
  const columns = [
    { key: 'run', label: 'Run', align: 'left' },
    { key: 'role', label: 'Role', align: 'left' },
    { key: 'bb_rmsd', label: 'BB RMSD (Å)', align: 'right' },
    { key: 'bb_sd', label: 'SD (Å)', align: 'right' },
    ...(hasLig ? [{ key: 'lig_rmsd', label: 'Lig RMSD (Å)', align: 'right' }] : []),
    ...(hasRg ? [{ key: 'rg', label: 'Mean Rg (Å)', align: 'right' }] : []),
  ];
  let bestBb = Infinity;
  for (const r of runs) {
    const v = finiteOrNull(r.mean_bb_rmsd);
    if (v !== null && v < bestBb) bestBb = v;
  }
  const rows = runs.slice(0, limit).map((r, idx) => {
    const bb = finiteOrNull(r.mean_bb_rmsd);
    const boldKeys = new Set();
    if (bb !== null && Math.abs(bb - bestBb) < 1e-6) boldKeys.add('bb_rmsd');
    return {
      id: `cmp_${r.run_id || idx}`,
      cells: {
        run: String(r.label || r.run_id || `Run ${idx + 1}`),
        role: String(r.role || 'replica'),
        bb_rmsd: fmtNum(bb, 2),
        bb_sd: fmtNum(r.std_bb_rmsd, 2),
        lig_rmsd: fmtNum(r.mean_lig_rmsd, 2),
        rg: fmtNum(r.mean_rg, 2),
      },
      boldKeys,
    };
  });
  return {
    tableKind: 'compare',
    provenanceTier,
    title: `${provPrefix}Multi-Replica / Apo–Holo Ensemble Comparison (${rows.length} runs)`,
    caption: `${provPrefix}Ensemble backbone stability comparison across ${rows.length} MD trajectories generated by KITE Studio. Lowest mean backbone RMSD is highlighted in bold.`,
    latexLabel: `tab:kite_md_compare_${slug}`,
    columns,
    rows,
  };
}

function stripOuterSvg(svgStr) {
  const s = String(svgStr || '').trim();
  const vbMatch = s.match(/viewBox="([^"]+)"/i);
  const wMatch = s.match(/\bwidth="([0-9.]+)"/i);
  const hMatch = s.match(/\bheight="([0-9.]+)"/i);
  const inner = s.replace(/^<svg[^>]*>/i, '').replace(/<\/svg>\s*$/i, '');
  return {
    viewBox: vbMatch ? vbMatch[1] : `0 0 ${wMatch ? wMatch[1] : 840} ${hMatch ? hMatch[1] : 290}`,
    inner,
  };
}

function formatPanelBadgeLetter(index, labelStyle = 'upper') {
  if (labelStyle === 'none') return '';
  const code = (labelStyle === 'lower' ? 97 : 65) + (index % 26);
  return String.fromCharCode(code);
}

/**
 * Renders a crisp vector SVG Booktabs summary plate embedded at the bottom of `core_4_table`.
 */
function renderVectorBooktabsSummaryPlateSvg({ dataset, x, y, width, height, badgeLetter }) {
  const cols = dataset?.columns || [];
  const rows = (dataset?.rows || []).slice(0, 6);
  const colFracs = [0.36, 0.19, 0.11, 0.11, 0.14, 0.09];
  const padX = 18;
  const innerW = width - padX * 2;
  const colPositions = [];
  let curX = padX;
  for (let i = 0; i < cols.length; i += 1) {
    const cw = innerW * (colFracs[i] || 1 / Math.max(1, cols.length));
    colPositions.push({ x: curX, w: cw, align: cols[i].align === 'right' ? 'end' : 'start' });
    curX += cw;
  }

  const headerY = 44;
  const rowStartY = 66;
  const rowStep = Math.min(26, Math.max(20, Math.floor((height - 84) / Math.max(1, rows.length))));

  const parts = [
    `<g transform="translate(${x},${y})" data-md-pub-panel="booktabs_summary">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="#ffffff" stroke="#d6dde8" />`,
    badgeLetter
      ? `<rect x="8" y="8" width="24" height="24" rx="5" fill="#16202e" /><text x="20" y="25" text-anchor="middle" font-family="Inter,Helvetica,Arial,sans-serif" font-size="14" font-weight="800" fill="#ffffff">${escapeXml(badgeLetter)}</text>`
      : '',
    `<text x="${badgeLetter ? 42 : 18}" y="25" font-family="Inter,Helvetica,Arial,sans-serif" font-size="13" font-weight="700" fill="#16202e">Quantitative Trajectory Summary (Booktabs)</text>`,
    `<line x1="${padX}" y1="34" x2="${width - padX}" y2="34" stroke="#0f172a" stroke-width="2" />`,
    ...cols.map((c, i) => {
      const p = colPositions[i];
      const tx = p.align === 'end' ? p.x + p.w - 4 : p.x + 4;
      return `<text x="${tx.toFixed(1)}" y="${headerY + 6}" text-anchor="${p.align}" font-family="Inter,Helvetica,Arial,sans-serif" font-size="11" font-weight="700" fill="#0f172a">${escapeXml(c.label)}</text>`;
    }),
    `<line x1="${padX}" y1="56" x2="${width - padX}" y2="56" stroke="#475569" stroke-width="1" />`,
  ];

  rows.forEach((row, rIdx) => {
    const ry = rowStartY + rIdx * rowStep + 14;
    if (rIdx % 2 === 1) {
      parts.push(
        `<rect x="${padX}" y="${(rowStartY + rIdx * rowStep - 1).toFixed(1)}" width="${innerW}" height="${rowStep}" fill="#f8fafc" />`
      );
    }
    cols.forEach((c, cIdx) => {
      const p = colPositions[cIdx];
      const tx = p.align === 'end' ? p.x + p.w - 4 : p.x + 4;
      const isBold = row.boldKeys?.has?.(c.key);
      const font = cIdx === 0 || cIdx === cols.length - 1 ? 'Inter,Helvetica,Arial,sans-serif' : 'JetBrains Mono,monospace';
      const val = String(row.cells?.[c.key] ?? '—');
      parts.push(
        `<text x="${tx.toFixed(1)}" y="${ry.toFixed(1)}" text-anchor="${p.align}" font-family="${font}" font-size="11" font-weight="${isBold ? '700' : '400'}" fill="${isBold ? '#0f172a' : '#1e293b'}">${escapeXml(val)}</text>`
      );
    });
  });

  const bottomRuleY = Math.min(height - 14, rowStartY + Math.max(1, rows.length) * rowStep + 4);
  parts.push(
    `<line x1="${padX}" y1="${bottomRuleY.toFixed(1)}" x2="${width - padX}" y2="${bottomRuleY.toFixed(1)}" stroke="#0f172a" stroke-width="2" />`,
    '</g>'
  );
  return parts.join('');
}

/**
 * Composes a journal-dimensioned multi-panel MD publication vector SVG plate with
 * exact physical print dimensions (`widthMm`, `heightMm`, `dpi`, `pixelWidth`, `pixelHeight`).
 */
export function composeMdJournalFigureSvg({
  session = null,
  report = null,
  energyReport = null,
  thermoReport = null,
  comparisonReport = null,
  pinnedRuns = [],
  diagram2dSvg = '',
  presetId = 'nature_300',
  layout = 'full_6',
  panelSlots = null,
  labelStyle = 'upper',
  includeHeader = true,
  includeBorders = true,
  title = null,
  subtitle = null,
} = {}) {
  const preset = MD_PUBLICATION_PRESETS[presetId] || MD_PUBLICATION_PRESETS.nature_300;
  const layoutSpec = MD_FIGURE_LAYOUTS[layout] || MD_FIGURE_LAYOUTS.full_6;
  const ctx = {
    session,
    report,
    energyReport,
    thermoReport,
    comparisonReport,
    pinnedRuns,
    diagram2dSvg,
  };

  const defaults = resolveDefaultMdPanelSlots(layoutSpec.id, ctx);
  const chosenSlots = [];
  for (let i = 0; i < layoutSpec.panelCount; i += 1) {
    const req = Array.isArray(panelSlots) && panelSlots[i] ? String(panelSlots[i]) : defaults[i];
    chosenSlots.push(PANEL_BY_ID.has(req) ? req : defaults[i]);
  }

  const viewWidth = 1800;
  const padX = 36;
  const gapX = 28;
  const gapY = 22;
  const headerH = includeHeader ? 78 : 24;
  const cellW = Math.round((viewWidth - padX * 2 - gapX * (layoutSpec.cols - 1)) / layoutSpec.cols);
  const cellH = layoutSpec.rows === 3 ? 316 : 332;
  const tableH = layoutSpec.hasSummaryTable ? 236 : 0;
  const viewHeight =
    headerH +
    layoutSpec.rows * cellH +
    (layoutSpec.rows - 1) * gapY +
    (tableH > 0 ? gapY + tableH : 0) +
    30;

  const widthMm = preset.widthMm;
  const heightMm = Number(((widthMm * viewHeight) / viewWidth).toFixed(1));
  const dpi = preset.dpi;
  const pixelWidth = Math.round((widthMm / 25.4) * dpi);
  const pixelHeight = Math.round((heightMm / 25.4) * dpi);

  const provenanceTier = resolveMdProvenanceTier(session, report);
  const provPrefix = mdProvenancePrefix(provenanceTier);
  const defaultTitle = `KITE Studio · Molecular Dynamics Summary — ${session?.title || session?.session_id || 'Trajectory'}`;
  const rawTitle = title !== null && String(title).trim() ? String(title).trim() : defaultTitle;
  const figTitle =
    provPrefix && !rawTitle.toUpperCase().includes(provenanceTier) ? `${provPrefix}${rawTitle}` : rawTitle;
  const durLabel = formatDurationLabel(session, report);
  const defaultSub = `${report?.analyzed_frames || report?.frames?.length || 0} frames · ${durLabel} · BB RMSD ${fmtNum(report?.mean_backbone_rmsd_angstrom, 2)} Å · Rg ${fmtNum(report?.mean_rg_angstrom, 2)} Å${report?.mean_sasa_angstrom2 != null ? ` · SASA ${Math.round(report.mean_sasa_angstrom2)} Å²` : ''}`;
  const rawSub = subtitle !== null && String(subtitle).trim() ? String(subtitle).trim() : defaultSub;
  const figSub =
    provenanceTier === 'ILLUSTRATIVE'
      ? `PROVENANCE: ILLUSTRATIVE TEACHING TRAJECTORY (live kite-md metrics on synthetic teaching inputs) · ${rawSub}`
      : provenanceTier === 'REFERENCE'
        ? `PROVENANCE: REFERENCE BENCHMARK · ${rawSub}`
        : rawSub;

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${viewWidth}" height="${viewHeight}" viewBox="0 0 ${viewWidth} ${viewHeight}" data-md-pub-layout="${escapeXml(layoutSpec.id)}" data-md-pub-dpi="${dpi}" data-provenance-tier="${escapeXml(provenanceTier)}">`,
    `<rect x="0" y="0" width="${viewWidth}" height="${viewHeight}" fill="#ffffff" />`,
  ];

  if (includeHeader) {
    parts.push(
      `<text x="${padX}" y="40" font-family="Inter,Helvetica,Arial,sans-serif" font-size="21" font-weight="700" fill="#16202e">${escapeXml(figTitle)}</text>`,
      `<text x="${padX}" y="62" font-family="JetBrains Mono,monospace" font-size="12.5" fill="${provenanceTier === 'LIVE' ? '#475569' : '#b45309'}">${escapeXml(figSub)}</text>`,
      `<line x1="${padX}" y1="74" x2="${viewWidth - padX}" y2="74" stroke="#d6dde8" stroke-width="1.5" />`
    );
  } else if (provenanceTier !== 'LIVE') {
    parts.push(
      `<text x="${padX}" y="17" font-family="JetBrains Mono,monospace" font-size="11.5" font-weight="700" fill="#b45309">${escapeXml(`${provPrefix}Not an experimental MD simulation`)}</text>`
    );
  }

  chosenSlots.forEach((slotId, idx) => {
    const col = idx % layoutSpec.cols;
    const row = Math.floor(idx / layoutSpec.cols);
    const x = padX + col * (cellW + gapX);
    const y = headerH + 14 + row * (cellH + gapY);
    const entry = PANEL_BY_ID.get(slotId) || PANEL_BY_ID.get('rmsd');
    const rawSvg = entry.render(ctx, { width: cellW, height: cellH });
    const parsed = stripOuterSvg(rawSvg);
    const letter = formatPanelBadgeLetter(idx, labelStyle);

    parts.push(
      `<g transform="translate(${x},${y})" data-md-pub-panel="${escapeXml(slotId)}">`,
      `<svg x="0" y="0" width="${cellW}" height="${cellH}" viewBox="${escapeXml(parsed.viewBox)}" preserveAspectRatio="xMidYMid meet">${parsed.inner}</svg>`,
      includeBorders
        ? `<rect x="0.5" y="0.5" width="${cellW - 1}" height="${cellH - 1}" rx="6" fill="none" stroke="#d6dde8" stroke-width="1" />`
        : '',
      letter
        ? `<rect x="7" y="7" width="24" height="24" rx="5" fill="#16202e" /><text x="19" y="24" text-anchor="middle" font-family="Inter,Helvetica,Arial,sans-serif" font-size="14" font-weight="800" fill="#ffffff">${escapeXml(letter)}</text>`
        : '',
      '</g>'
    );
  });

  if (layoutSpec.hasSummaryTable) {
    const tableY = headerH + 14 + layoutSpec.rows * cellH + (layoutSpec.rows - 1) * gapY + gapY;
    const summaryDs = buildMdPublicationTableDataset({
      tableKind: 'summary',
      session,
      report,
      energyReport,
      thermoReport,
      topN: 6,
    });
    const tableLetter = formatPanelBadgeLetter(chosenSlots.length, labelStyle);
    parts.push(
      renderVectorBooktabsSummaryPlateSvg({
        dataset: summaryDs,
        x: padX,
        y: tableY,
        width: viewWidth - padX * 2,
        height: tableH,
        badgeLetter: tableLetter,
      })
    );
  }

  parts.push('</svg>');

  const slotLabels = chosenSlots.map((id, i) => {
    const b = formatPanelBadgeLetter(i, labelStyle);
    const nm = PANEL_BY_ID.get(id)?.label || id;
    return b ? `(${b}) ${nm}` : nm;
  });
  if (layoutSpec.hasSummaryTable) {
    const b = formatPanelBadgeLetter(chosenSlots.length, labelStyle);
    slotLabels.push(b ? `(${b}) Quantitative Trajectory Summary` : 'Quantitative Trajectory Summary');
  }

  return {
    svg: parts.join(''),
    widthMm,
    heightMm,
    dpi,
    pixelWidth,
    pixelHeight,
    viewWidth,
    viewHeight,
    provenanceTier,
    panelSlotsUsed: chosenSlots,
    caption: `${provPrefix}Molecular dynamics analysis of ${session?.title || session?.session_id || 'trajectory'} (${durLabel}): ${slotLabels.join('; ')}. Generated locally by KITE Studio (Apache-2.0).`,
  };
}

/**
 * Generates a self-contained, journal-clean HTML MD report embedding the customized
 * multi-panel vector figure plus Booktabs Summary, Contacts, Clusters, and Comparison tables.
 */
export function buildMdJournalReportHtml(opts = {}) {
  const fig = composeMdJournalFigureSvg(opts);
  const summaryDs = buildMdPublicationTableDataset({ ...opts, tableKind: 'summary' });
  const contactsDs = buildMdPublicationTableDataset({ ...opts, tableKind: 'contacts', topN: 15 });
  const clustersDs = buildMdPublicationTableDataset({ ...opts, tableKind: 'clusters', topN: 10 });
  const compareDs = opts.comparisonReport?.runs?.length
    ? buildMdPublicationTableDataset({ ...opts, tableKind: 'compare' })
    : null;

  const title = opts.session?.title || opts.session?.session_id || 'KITE Studio MD Report';
  const provenanceTier = resolveMdProvenanceTier(opts.session, opts.report);
  const provBanner =
    provenanceTier === 'ILLUSTRATIVE'
      ? '<div style="margin:0 0 14px;padding:10px 14px;border:1px solid #d97706;border-radius:8px;background:#fffbeb;color:#92400e;font-size:12.5px;"><strong>PROVENANCE NOTICE (ILLUSTRATIVE TEACHING FIXTURE):</strong> Metrics below were computed live by Rust <code>kite-md</code> on a synthetic collective-mode teaching trajectory (not an experimental GROMACS simulation) and must not be cited as live research data.</div>'
      : provenanceTier === 'REFERENCE'
        ? '<div style="margin:0 0 14px;padding:10px 14px;border:1px solid #0284c7;border-radius:8px;background:#f0f9ff;color:#075985;font-size:12.5px;"><strong>PROVENANCE NOTICE (REFERENCE):</strong> Computed from a reference benchmark trajectory.</div>'
        : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeXml(title)} — KITE Studio MD Publication Report</title>
<style>
  body { font-family: Inter, 'Segoe UI', system-ui, sans-serif; color: #16202e; background: #f8fafc; margin: 0; padding: 24px; }
  .sheet { max-width: 1180px; margin: 0 auto; background: #ffffff; border: 1px solid #d6dde8; border-radius: 10px; padding: 28px 32px; }
  h1 { margin: 0 0 6px; font-size: 21px; }
  h2 { margin: 22px 0 10px; font-size: 14.5px; border-bottom: 1px solid #e2e8f0; padding-bottom: 5px; }
  .meta { color: #475569; font-size: 12.5px; margin-bottom: 14px; }
  .svg-wrap svg { width: 100%; height: auto; display: block; border: 1px solid #e2e8f0; border-radius: 6px; }
  .cap { font-size: 12px; color: #475569; margin: 8px 0 0; line-height: 1.45; }
  footer { margin-top: 22px; font-size: 11px; color: #64748b; text-align: right; }
</style>
</head>
<body>
<div class="sheet">
  <h1>KITE Studio — Molecular Dynamics Publication Report</h1>
  <div class="meta">${escapeXml(title)} · ${fig.widthMm} × ${fig.heightMm} mm @ ${fig.dpi} DPI · Pure-Rust <code>kite-md</code></div>
  ${provBanner}
  <section>
    <h2>Composite Multi-Panel Figure</h2>
    <div class="svg-wrap">${fig.svg}</div>
    <p class="cap">${escapeXml(fig.caption)}</p>
  </section>
  <section>
    <h2>Table 1. Trajectory &amp; Convergence Summary</h2>
    ${formatWordBooktabsHtml(summaryDs, { boldBest: true })}
  </section>
  ${contactsDs.rows.length ? `<section><h2>Table 2. Persistent Protein–Ligand Contacts &amp; H-Bonds</h2>${formatWordBooktabsHtml(contactsDs, { boldBest: true })}</section>` : ''}
  ${clustersDs.rows.length ? `<section><h2>Table 3. GROMOS Conformational Clusters &amp; PCA/FEL Basins</h2>${formatWordBooktabsHtml(clustersDs, { boldBest: true })}</section>` : ''}
  ${compareDs?.rows?.length ? `<section><h2>Table 4. Multi-Replica / Apo–Holo Ensemble Comparison</h2>${formatWordBooktabsHtml(compareDs, { boldBest: true })}</section>` : ''}
  <footer>Generated locally by KITE Studio (Apache-2.0 / Zero-GPL) · Deterministic Rust MD Engine</footer>
</div>
</body>
</html>`;
}
