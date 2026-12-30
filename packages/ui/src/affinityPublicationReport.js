// SPDX-License-Identifier: Apache-2.0
/**
 * Pure Publication Booktabs Summary Table & Multi-Panel Journal Figure Composer
 * for KITE Studio Tab 5 (Boltz-2 Affinity & Universal Rescore Benchmark).
 *
 * Strictly adheres to KITE Studio's architecture: all binding affinity predictions,
 * rank correlations, RMSE/MAE, ROC-AUC, and enrichment factors are computed by the
 * Rust/Boltz-2 backend; this module only formats those results into LaTeX/Word Booktabs
 * tables and journal-dimensioned 300/600 DPI multi-panel vector SVG plates.
 *
 * Pure JS, Zero GPL, deterministic and directly unit-testable in Node.
 */

import {
  renderAffinityMethodComparisonSvg,
  renderAffinityScatterSvg,
  renderDualHeadBasinSvg,
} from './affinityCharts.js';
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

export const AFFINITY_PUBLICATION_PRESETS = Object.freeze({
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

export const AFFINITY_FIGURE_LAYOUTS = Object.freeze({
  quad_4: Object.freeze({
    id: 'quad_4',
    label: '4-Panel Benchmark Plate (2×2: A–D)',
    cols: 2,
    rows: 2,
    panelCount: 4,
    hasSummaryTable: false,
  }),
  quad_4_table: Object.freeze({
    id: 'quad_4_table',
    label: '4-Panel + Booktabs Table (A–E)',
    cols: 2,
    rows: 2,
    panelCount: 4,
    hasSummaryTable: true,
  }),
  trio_3: Object.freeze({
    id: 'trio_3',
    label: '3-Panel Strip (3×1: A–C)',
    cols: 3,
    rows: 1,
    panelCount: 3,
    hasSummaryTable: false,
  }),
  pair_2: Object.freeze({
    id: 'pair_2',
    label: '2-Panel Compact (2×1: A–B)',
    cols: 2,
    rows: 1,
    panelCount: 2,
    hasSummaryTable: false,
  }),
});

const ROC_PALETTE = ['#0b63ce', '#0d9488', '#7c3aed', '#d97706', '#e11d48', '#475569'];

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

function fmtNum(v, decimals = 3) {
  const n = finiteOrNull(v);
  return n === null ? '—' : n.toFixed(decimals);
}

function clampDim(val, fallback, min = 180) {
  const n = Number(val);
  return Number.isFinite(n) && n >= min ? Math.round(n) : fallback;
}

function resolveOrientedScore(pt, method) {
  const raw = finiteOrNull(pt?.[method?.method_id]);
  if (raw === null) return null;
  return method?.higher_is_better === false ? -raw : raw;
}

/**
 * Computes empirical ROC step-curve coordinates `(fpr, tpr)` and trapezoidal AUC
 * from Rust-labeled active/inactive benchmark points.
 */
export function computeRocCurvePoints(points, method) {
  if (Array.isArray(method?.roc_curve) && method.roc_curve.length >= 2) {
    const coords = method.roc_curve
      .filter((pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1])))
      .map((pt) => ({ fpr: Number(pt[0]), tpr: Number(pt[1]) }));
    if (coords.length >= 2) {
      const positives = Number(method.n_actives ?? 0);
      const negatives = Number(method.n_inactives ?? 0);
      const auc = finiteOrNull(method.roc_auc);
      return { coords, auc: auc ?? 0, positives, negatives, source: 'rust' };
    }
  }
  const scored = [];
  let positives = 0;
  let negatives = 0;
  for (const pt of points || []) {
    const score = resolveOrientedScore(pt, method);
    if (score === null) continue;
    const active = Boolean(pt.is_active);
    if (active) positives += 1;
    else negatives += 1;
    scored.push({ score, active });
  }
  if (positives === 0 || negatives === 0) return null;
  scored.sort((a, b) => b.score - a.score);

  const coords = [{ fpr: 0, tpr: 0 }];
  let tp = 0;
  let fp = 0;
  let i = 0;
  while (i < scored.length) {
    const curScore = scored[i].score;
    while (i < scored.length && Math.abs(scored[i].score - curScore) <= 1e-12) {
      if (scored[i].active) tp += 1;
      else fp += 1;
      i += 1;
    }
    coords.push({ fpr: fp / negatives, tpr: tp / positives });
  }
  let auc = 0;
  for (let k = 1; k < coords.length; k += 1) {
    const dx = coords[k].fpr - coords[k - 1].fpr;
    const avgY = 0.5 * (coords[k].tpr + coords[k - 1].tpr);
    auc += dx * avgY;
  }
  return { coords, auc, positives, negatives, source: 'fallback' };
}

/**
 * Renders a crisp multi-method publication ROC Curve (`TPR vs FPR`) SVG.
 */
export function renderAffinityRocCurveSvg(
  report,
  { activeMethodId = null, width = 560, height = 310 } = {}
) {
  const w = clampDim(width, 560, 260);
  const h = clampDim(height, 310, 170);
  const points = Array.isArray(report?.points) ? report.points : [];
  const methods = Array.isArray(report?.methods) ? report.methods : [];

  const curves = [];
  for (let idx = 0; idx < methods.length && curves.length < 5; idx += 1) {
    const m = methods[idx];
    const roc = computeRocCurvePoints(points, m);
    if (!roc) continue;
    const displayAuc = finiteOrNull(m.roc_auc) ?? roc.auc;
    curves.push({
      method: m,
      roc,
      auc: displayAuc,
      color: ROC_PALETTE[curves.length % ROC_PALETTE.length],
      isActive: m.method_id === (activeMethodId || report?.primary_method_id),
    });
  }

  if (curves.length === 0) {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" data-aff-chart="roc">`,
      `<rect x="0" y="0" width="${w}" height="${h}" rx="6" fill="#ffffff" stroke="#d6dde8" />`,
      `<text x="14" y="22" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="#16202e">ROC Enrichment Curves (Active vs. Inactive)</text>`,
      `<text x="${Math.round(w / 2)}" y="${Math.round(h / 2 + 6)}" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="11" fill="#4b5c73">Evaluate benchmark with both active and inactive compounds to plot ROC curves.</text>`,
      '</svg>',
    ].join('');
  }

  const ml = 46;
  const mr = 16;
  const mt = 36;
  const mb = 34;
  const pw = Math.max(80, w - ml - mr);
  const ph = Math.max(80, h - mt - mb);
  const sx = (v) => ml + Math.max(0, Math.min(1, v)) * pw;
  const sy = (v) => mt + ph - Math.max(0, Math.min(1, v)) * ph;

  const cutoff = finiteOrNull(report?.active_cutoff_pk);
  const subTxt = `${curves[0].roc.positives} active · ${curves[0].roc.negatives} inactive${cutoff !== null ? ` (pK ≥ ${cutoff.toFixed(1)})` : ''}`;

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" data-aff-chart="roc">`,
    `<rect x="0" y="0" width="${w}" height="${h}" rx="6" fill="#ffffff" stroke="#d6dde8" />`,
    `<text x="12" y="19" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="#16202e">ROC Enrichment Curves</text>`,
    `<text x="${w - 12}" y="19" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="#4b5c73">${escapeXml(subTxt)}</text>`,
    `<rect x="${ml}" y="${mt}" width="${pw}" height="${ph}" fill="#f8fafc" stroke="#e2e8f0" />`,
  ];

  for (const t of [0, 0.25, 0.5, 0.75, 1.0]) {
    const px = sx(t);
    const py = sy(t);
    lines.push(
      `<line x1="${px.toFixed(1)}" y1="${mt}" x2="${px.toFixed(1)}" y2="${mt + ph}" stroke="#e2e8f0" stroke-width="1" />`,
      `<line x1="${ml}" y1="${py.toFixed(1)}" x2="${ml + pw}" y2="${py.toFixed(1)}" stroke="#e2e8f0" stroke-width="1" />`,
      `<text x="${px.toFixed(1)}" y="${mt + ph + 13}" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="8.5" fill="#4b5c73">${t.toFixed(2)}</text>`,
      `<text x="${ml - 5}" y="${(py + 3).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="#4b5c73">${t.toFixed(2)}</text>`
    );
  }

  // Random chance diagonal
  lines.push(
    `<line x1="${sx(0).toFixed(1)}" y1="${sy(0).toFixed(1)}" x2="${sx(1).toFixed(1)}" y2="${sy(1).toFixed(1)}" stroke="#94a3b8" stroke-width="1.2" stroke-dasharray="4 3" />`
  );

  // Method ROC curves (draw active last so it sits cleanly on top)
  const ordered = [...curves].sort((a, b) => Number(a.isActive) - Number(b.isActive));
  for (const c of ordered) {
    const ptsAttr = c.roc.coords.map((p) => `${sx(p.fpr).toFixed(1)},${sy(p.tpr).toFixed(1)}`).join(' ');
    lines.push(
      `<polyline fill="none" stroke="${c.color}" stroke-width="${c.isActive ? '2.4' : '1.5'}" stroke-opacity="${c.isActive ? '1' : '0.82'}" points="${ptsAttr}" />`
    );
  }

  // Legend box bottom-right
  const legW = Math.min(205, Math.max(145, pw * 0.44));
  const legH = 14 + curves.length * 14;
  const legX = ml + pw - legW - 8;
  const legY = mt + ph - legH - 8;
  lines.push(
    `<rect x="${legX.toFixed(1)}" y="${legY.toFixed(1)}" width="${legW.toFixed(1)}" height="${legH}" rx="4" fill="#ffffff" fill-opacity="0.94" stroke="#cbd5e1" />`
  );
  curves.forEach((c, idx) => {
    const ry = legY + 12 + idx * 14;
    const lbl = String(c.method.label || c.method.method_id).slice(0, 18);
    lines.push(
      `<line x1="${(legX + 8).toFixed(1)}" y1="${(ry - 3).toFixed(1)}" x2="${(legX + 20).toFixed(1)}" y2="${(ry - 3).toFixed(1)}" stroke="${c.color}" stroke-width="${c.isActive ? '2.4' : '1.6'}" />`,
      `<text x="${(legX + 25).toFixed(1)}" y="${ry.toFixed(1)}" font-family="Inter,Segoe UI,sans-serif" font-size="9" font-weight="${c.isActive ? '700' : '500'}" fill="#16202e">${escapeXml(lbl)}</text>`,
      `<text x="${(legX + legW - 7).toFixed(1)}" y="${ry.toFixed(1)}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9" font-weight="${c.isActive ? '700' : '400'}" fill="${c.color}">${c.auc.toFixed(3)}</text>`
    );
  });

  lines.push(
    `<text x="${ml + pw / 2}" y="${h - 7}" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="#4b5c73">False Positive Rate (1 − Specificity)</text>`,
    `<text x="13" y="${mt + ph / 2}" transform="rotate(-90 13 ${mt + ph / 2})" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="#4b5c73">True Positive Rate (Sensitivity)</text>`,
    '</svg>'
  );
  return lines.join('');
}

/**
 * Renders a Prediction Residuals Plot (`Pred − Exp pK` vs `Experimental pK`) with `±1.0 pK` band.
 */
export function renderAffinityResidualsSvg(
  report,
  { methodId = null, width = 560, height = 310 } = {}
) {
  const w = clampDim(width, 560, 260);
  const h = clampDim(height, 310, 170);
  const points = Array.isArray(report?.points) ? report.points : [];
  const methods = Array.isArray(report?.methods) ? report.methods : [];
  const chosenId = methodId || report?.primary_method_id || methods[0]?.method_id || 'hybrid_pk';
  const method =
    methods.find((m) => m.method_id === chosenId && m.unit === 'pK') ||
    methods.find((m) => m.unit === 'pK') ||
    methods[0] || { method_id: 'hybrid_pk', label: 'Boltz-2 Hybrid pK', unit: 'pK' };

  const pairs = [];
  for (const pt of points) {
    const exp = finiteOrNull(pt.experimental_pk);
    const pred = finiteOrNull(pt?.[method.method_id]);
    if (exp !== null && pred !== null && method.unit === 'pK') {
      pairs.push({ pt, exp, err: pred - exp });
    }
  }
  if (pairs.length === 0) {
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" data-aff-chart="residuals">`,
      `<rect x="0" y="0" width="${w}" height="${h}" rx="6" fill="#ffffff" stroke="#d6dde8" />`,
      `<text x="14" y="22" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="#16202e">Prediction Residuals (Pred − Exp pK)</text>`,
      `<text x="${Math.round(w / 2)}" y="${Math.round(h / 2 + 6)}" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="11" fill="#4b5c73">Evaluate a pK-scale affinity method against experimental pK to inspect residuals.</text>`,
      '</svg>',
    ].join('');
  }

  const meanBias = pairs.reduce((s, p) => s + p.err, 0) / pairs.length;
  const within1 = pairs.filter((p) => Math.abs(p.err) <= 1.0).length;
  const pct1 = ((within1 / pairs.length) * 100).toFixed(0);

  let minX = Math.min(...pairs.map((p) => p.exp));
  let maxX = Math.max(...pairs.map((p) => p.exp));
  const padX = Math.max(0.35, (maxX - minX) * 0.12);
  minX -= padX;
  maxX += padX;

  const maxAbsErr = Math.max(1.5, ...pairs.map((p) => Math.abs(p.err))) * 1.15;
  const ml = 46;
  const mr = 16;
  const mt = 36;
  const mb = 34;
  const pw = Math.max(80, w - ml - mr);
  const ph = Math.max(80, h - mt - mb);
  const sx = (x) => ml + ((x - minX) / Math.max(1e-9, maxX - minX)) * pw;
  const sy = (y) => mt + ph * 0.5 - (y / maxAbsErr) * (ph * 0.48);

  const yPlus1 = Math.max(mt, sy(1.0));
  const yMinus1 = Math.min(mt + ph, sy(-1.0));
  const yZero = sy(0);

  const lines = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" data-aff-chart="residuals">`,
    `<rect x="0" y="0" width="${w}" height="${h}" rx="6" fill="#ffffff" stroke="#d6dde8" />`,
    `<text x="12" y="19" font-family="Inter,Segoe UI,sans-serif" font-size="11.5" font-weight="600" fill="#16202e">Residuals: ${escapeXml(method.label)}</text>`,
    `<text x="${w - 12}" y="19" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="9.5" fill="#0d9488">Bias ${meanBias >= 0 ? '+' : ''}${meanBias.toFixed(2)} pK · ${pct1}% within ±1 pK</text>`,
    `<rect x="${ml}" y="${mt}" width="${pw}" height="${ph}" fill="#f8fafc" stroke="#e2e8f0" />`,
    `<rect x="${ml}" y="${yPlus1.toFixed(1)}" width="${pw}" height="${Math.max(1, yMinus1 - yPlus1).toFixed(1)}" fill="rgba(13,148,136,0.10)" />`,
    `<line x1="${ml}" y1="${yPlus1.toFixed(1)}" x2="${ml + pw}" y2="${yPlus1.toFixed(1)}" stroke="#0d9488" stroke-width="1" stroke-dasharray="3 3" stroke-opacity="0.7" />`,
    `<line x1="${ml}" y1="${yMinus1.toFixed(1)}" x2="${ml + pw}" y2="${yMinus1.toFixed(1)}" stroke="#0d9488" stroke-width="1" stroke-dasharray="3 3" stroke-opacity="0.7" />`,
    `<line x1="${ml}" y1="${yZero.toFixed(1)}" x2="${ml + pw}" y2="${yZero.toFixed(1)}" stroke="#16202e" stroke-width="1.1" stroke-opacity="0.45" />`,
  ];

  for (let i = 0; i <= 4; i += 1) {
    const xv = minX + ((maxX - minX) * i) / 4;
    const px = sx(xv);
    lines.push(
      `<line x1="${px.toFixed(1)}" y1="${mt}" x2="${px.toFixed(1)}" y2="${mt + ph}" stroke="#e2e8f0" stroke-width="1" />`,
      `<text x="${px.toFixed(1)}" y="${mt + ph + 13}" text-anchor="middle" font-family="JetBrains Mono,monospace" font-size="8.5" fill="#4b5c73">${xv.toFixed(1)}</text>`
    );
  }
  for (const yv of [-maxAbsErr, -1, 0, 1, maxAbsErr]) {
    if (Math.abs(yv) > maxAbsErr + 1e-4) continue;
    const py = sy(yv);
    lines.push(
      `<text x="${ml - 5}" y="${(py + 3).toFixed(1)}" text-anchor="end" font-family="JetBrains Mono,monospace" font-size="8.5" fill="#4b5c73">${yv > 0 ? `+${yv.toFixed(1)}` : yv.toFixed(1)}</text>`
    );
  }

  for (const { pt, exp, err } of pairs) {
    const cx = sx(exp);
    const cy = sy(err);
    const inBand = Math.abs(err) <= 1.0;
    const fill = inBand ? '#0b63ce' : '#d97706';
    lines.push(
      `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="4" fill="${fill}" fill-opacity="0.88" stroke="#ffffff" stroke-width="1"><title>${escapeXml(pt.compound_id)}: Δ = ${err >= 0 ? '+' : ''}${err.toFixed(2)} pK</title></circle>`
    );
  }

  lines.push(
    `<text x="${ml + pw / 2}" y="${h - 7}" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="#4b5c73">Experimental pK</text>`,
    `<text x="13" y="${mt + ph / 2}" transform="rotate(-90 13 ${mt + ph / 2})" text-anchor="middle" font-family="Inter,Segoe UI,sans-serif" font-size="9.5" fill="#4b5c73">Error (Pred − Exp pK)</text>`,
    '</svg>'
  );
  return lines.join('');
}

export const AFFINITY_PANEL_CATALOG = Object.freeze([
  {
    id: 'scatter',
    label: 'Predicted vs. Experimental pK Scatter',
    isAvailable: (ctx) => Boolean(ctx?.validationReport?.points?.length),
    render: (ctx, dim) =>
      renderAffinityScatterSvg(ctx?.validationReport, {
        methodId: ctx?.primaryMethodId || null,
        ...dim,
      }),
  },
  {
    id: 'roc',
    label: 'Multi-Method ROC Enrichment Curves',
    isAvailable: (ctx) => Boolean(ctx?.validationReport?.points?.length),
    render: (ctx, dim) =>
      renderAffinityRocCurveSvg(ctx?.validationReport, {
        activeMethodId: ctx?.primaryMethodId || null,
        ...dim,
      }),
  },
  {
    id: 'comparison',
    label: 'Method Benchmark Bars (ρ, r, AUC)',
    isAvailable: (ctx) => Boolean(ctx?.validationReport?.methods?.length),
    render: (ctx, dim) =>
      renderAffinityMethodComparisonSvg(ctx?.validationReport, {
        activeMethodId: ctx?.primaryMethodId || null,
        ...dim,
      }),
  },
  {
    id: 'dualhead',
    label: 'Dual-Head (head1 vs. head2) & 2.0 Å Basin',
    isAvailable: (ctx) => Boolean(ctx?.telemetryRows?.some((r) => finiteOrNull(r.head1) !== null && finiteOrNull(r.head2) !== null)),
    render: (ctx, dim) => renderDualHeadBasinSvg(ctx?.telemetryRows || [], dim),
  },
  {
    id: 'residuals',
    label: 'Prediction Residuals (Pred − Exp pK)',
    isAvailable: (ctx) => Boolean(ctx?.validationReport?.points?.length),
    render: (ctx, dim) =>
      renderAffinityResidualsSvg(ctx?.validationReport, {
        methodId: ctx?.primaryMethodId || null,
        ...dim,
      }),
  },
]);

const PANEL_BY_ID = new Map(AFFINITY_PANEL_CATALOG.map((p) => [p.id, p]));

export function resolveDefaultAffinityPanelSlots(layoutId = 'quad_4', ctx = {}) {
  const hasDual = Boolean(
    ctx?.telemetryRows?.some((r) => finiteOrNull(r.head1) !== null && finiteOrNull(r.head2) !== null)
  );
  if (layoutId === 'pair_2') {
    return ['scatter', 'roc'];
  }
  if (layoutId === 'trio_3') {
    return ['scatter', 'comparison', hasDual ? 'dualhead' : 'roc'];
  }
  return ['scatter', 'roc', 'comparison', hasDual ? 'dualhead' : 'residuals'];
}

/**
 * Builds Booktabs-compatible publication table datasets for Tab 5 Affinity:
 *   - `benchmark`: Multi-Method Validation Metrics (ρ, r, τ, RMSE, MAE, ROC-AUC, EF5%, EF10%)
 *   - `predictions`: Ranked Compound Predictions & Dual-Head Telemetry
 */
export function buildAffinityPublicationTableDataset({
  tableKind = 'benchmark',
  complexId = '',
  validationReport = null,
  telemetryRows = [],
  topN = null,
} = {}) {
  const targetName = String(complexId || validationReport?.source_label || 'Affinity');
  const slug = targetName.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '') || 'affinity';
  const limit =
    topN !== null && topN !== undefined && Number(topN) > 0
      ? Math.max(1, Math.round(Number(topN)))
      : Infinity;

  if (tableKind === 'benchmark') {
    const methods = Array.isArray(validationReport?.methods)
      ? validationReport.methods.slice(0, limit)
      : [];
    const hasTau = methods.some((m) => finiteOrNull(m.kendall_tau_b) !== null);
    const hasRmse = methods.some((m) => finiteOrNull(m.rmse_pk) !== null);
    const hasMae = methods.some((m) => finiteOrNull(m.mae_pk) !== null);
    const hasAuc = methods.some((m) => finiteOrNull(m.roc_auc) !== null);
    const hasEf5 = methods.some((m) => finiteOrNull(m.ef_5pct) !== null);
    const hasEf10 = methods.some((m) => finiteOrNull(m.ef_10pct) !== null);

    const columns = [
      { key: 'method', label: 'Method', align: 'left' },
      { key: 'n', label: 'N', align: 'right' },
      { key: 'rho', label: 'Spearman ρ', align: 'right' },
      { key: 'pearson', label: 'Pearson r', align: 'right' },
      ...(hasTau ? [{ key: 'tau', label: 'Kendall τ', align: 'right' }] : []),
      ...(hasRmse ? [{ key: 'rmse', label: 'RMSE (pK)', align: 'right' }] : []),
      ...(hasMae ? [{ key: 'mae', label: 'MAE (pK)', align: 'right' }] : []),
      ...(hasAuc ? [{ key: 'auc', label: 'ROC-AUC', align: 'right' }] : []),
      ...(hasEf5 ? [{ key: 'ef5', label: 'EF 5%', align: 'right' }] : []),
      ...(hasEf10 ? [{ key: 'ef10', label: 'EF 10%', align: 'right' }] : []),
    ];

    const bestMax = (key) => {
      let best = -Infinity;
      for (const m of methods) {
        const v = finiteOrNull(m[key]);
        if (v !== null && v > best) best = v;
      }
      return best;
    };
    const bestMin = (key) => {
      let best = Infinity;
      for (const m of methods) {
        const v = finiteOrNull(m[key]);
        if (v !== null && v < best) best = v;
      }
      return best;
    };
    const topRho = bestMax('spearman_rho');
    const topR = bestMax('pearson_r');
    const topTau = bestMax('kendall_tau_b');
    const lowRmse = bestMin('rmse_pk');
    const lowMae = bestMin('mae_pk');
    const topAuc = bestMax('roc_auc');
    const topEf5 = bestMax('ef_5pct');
    const topEf10 = bestMax('ef_10pct');

    const rows = methods.map((m) => {
      const boldKeys = new Set();
      const checkEq = (val, ref, colKey) => {
        const n = finiteOrNull(val);
        if (n !== null && Number.isFinite(ref) && Math.abs(n - ref) < 1e-6) {
          boldKeys.add(colKey);
        }
      };
      checkEq(m.spearman_rho, topRho, 'rho');
      checkEq(m.pearson_r, topR, 'pearson');
      checkEq(m.kendall_tau_b, topTau, 'tau');
      checkEq(m.rmse_pk, lowRmse, 'rmse');
      checkEq(m.mae_pk, lowMae, 'mae');
      checkEq(m.roc_auc, topAuc, 'auc');
      checkEq(m.ef_5pct, topEf5, 'ef5');
      checkEq(m.ef_10pct, topEf10, 'ef10');

      return {
        id: String(m.method_id || m.label),
        cells: {
          method: String(m.label || m.method_id || 'Method'),
          n: String(m.n ?? validationReport?.matched_count ?? '—'),
          rho: fmtNum(m.spearman_rho, 3),
          pearson: fmtNum(m.pearson_r, 3),
          tau: fmtNum(m.kendall_tau_b, 3),
          rmse: fmtNum(m.rmse_pk, 3),
          mae: fmtNum(m.mae_pk, 3),
          auc: fmtNum(m.roc_auc, 3),
          ef5: fmtNum(m.ef_5pct, 2),
          ef10: fmtNum(m.ef_10pct, 2),
        },
        boldKeys,
      };
    });

    const nMatched = validationReport?.matched_count ?? 0;
    const rawTier = String(validationReport?.provenance_tier || 'LIVE').trim().toUpperCase();
    const provenanceTier = rawTier === 'ILLUSTRATIVE' || rawTier === 'REFERENCE' ? rawTier : 'LIVE';
    const provPrefix =
      provenanceTier === 'ILLUSTRATIVE'
        ? '[ILLUSTRATIVE TEACHING FIXTURE] '
        : provenanceTier === 'REFERENCE'
          ? '[REFERENCE BENCHMARK] '
          : '';
    const cutoffTxt =
      finiteOrNull(validationReport?.active_cutoff_pk) !== null
        ? `, active threshold pK ≥ ${Number(validationReport.active_cutoff_pk).toFixed(1)}`
        : '';
    return {
      tableKind: 'benchmark',
      provenanceTier,
      title: `${provPrefix}${targetName} — Multi-Method Affinity Benchmark (${nMatched} compounds)`,
      caption: `${provPrefix}Retrospective binding-affinity validation across ${rows.length} scoring methods for ${targetName} (N = ${nMatched}${cutoffTxt}) evaluated in KITE Studio. Best value in each metric column is highlighted in bold.`,
      latexLabel: `tab:kite_affinity_benchmark_${slug}`,
      columns,
      rows,
    };
  }

  // Predictions & Dual-Head Telemetry table
  const sorted = [...(telemetryRows || [])].sort((a, b) => {
    const sa = finiteOrNull(a?.hybrid_s_rank ?? a?.hybrid_pk) ?? -999;
    const sb = finiteOrNull(b?.hybrid_s_rank ?? b?.hybrid_pk) ?? -999;
    return sb - sa;
  });
  const sliced = sorted.slice(0, limit);
  const hasExp = sliced.some((r) => finiteOrNull(r.experimental_pk) !== null);
  const hasSRank = sliced.some((r) => finiteOrNull(r.hybrid_s_rank) !== null);
  const hasPbind = sliced.some((r) => finiteOrNull(r.binder_probability) !== null);
  const hasHeads = sliced.some((r) => finiteOrNull(r.head1) !== null && finiteOrNull(r.head2) !== null);
  const hasAnchor = sliced.some((r) => finiteOrNull(r.rmsd_to_anchor_a) !== null);

  const columns = [
    { key: 'rank', label: 'Rank', align: 'right' },
    { key: 'compound', label: 'Compound', align: 'left' },
    ...(hasExp ? [{ key: 'exp_pk', label: 'Exp. pK', align: 'right' }] : []),
    { key: 'hybrid_pk', label: 'Hybrid pK', align: 'right' },
    ...(hasExp ? [{ key: 'err_pk', label: 'Error (pK)', align: 'right' }] : []),
    ...(hasSRank ? [{ key: 's_rank', label: 'S_rank', align: 'right' }] : []),
    ...(hasPbind ? [{ key: 'p_bind', label: 'P_bind', align: 'right' }] : []),
    ...(hasHeads ? [{ key: 'heads', label: 'Head1 / Head2', align: 'right' }] : []),
    ...(hasAnchor ? [{ key: 'anchor', label: 'Anchor Δ (Å)', align: 'right' }] : []),
  ];

  let bestHyb = -Infinity;
  for (const r of sliced) {
    const v = finiteOrNull(r.hybrid_pk);
    if (v !== null && v > bestHyb) bestHyb = v;
  }

  const rows = sliced.map((r, idx) => {
    const exp = finiteOrNull(r.experimental_pk);
    const hyb = finiteOrNull(r.hybrid_pk);
    const err = exp !== null && hyb !== null ? hyb - exp : null;
    const boldKeys = new Set();
    if (hyb !== null && Math.abs(hyb - bestHyb) < 1e-6) boldKeys.add('hybrid_pk');
    if (err !== null && Math.abs(err) <= 1.0) boldKeys.add('err_pk');
    return {
      id: String(r.compound_id || r.ligand_id || `row_${idx + 1}`),
      cells: {
        rank: String(idx + 1),
        compound: String(r.compound_id || r.ligand_name || `Pose #${r.pose_id ?? idx + 1}`),
        exp_pk: fmtNum(exp, 2),
        hybrid_pk: fmtNum(hyb, 3),
        err_pk: err !== null ? `${err >= 0 ? '+' : ''}${err.toFixed(2)}` : '—',
        s_rank: fmtNum(r.hybrid_s_rank, 3),
        p_bind: fmtNum(r.binder_probability, 3),
        heads:
          finiteOrNull(r.head1) !== null && finiteOrNull(r.head2) !== null
            ? `${Number(r.head1).toFixed(2)} / ${Number(r.head2).toFixed(2)}`
            : '—',
        anchor: fmtNum(r.rmsd_to_anchor_a, 2),
      },
      boldKeys,
    };
  });

  const rawPredTier = String(validationReport?.provenance_tier || 'LIVE').trim().toUpperCase();
  const predProvenanceTier =
    rawPredTier === 'ILLUSTRATIVE' || rawPredTier === 'REFERENCE' ? rawPredTier : 'LIVE';
  const predProvPrefix =
    predProvenanceTier === 'ILLUSTRATIVE'
      ? '[ILLUSTRATIVE TEACHING FIXTURE] '
      : predProvenanceTier === 'REFERENCE'
        ? '[REFERENCE BENCHMARK] '
        : '';
  return {
    tableKind: 'predictions',
    provenanceTier: predProvenanceTier,
    title: `${predProvPrefix}${targetName} — Boltz-2 Affinity Predictions & Dual-Head Telemetry (${rows.length} compounds)`,
    caption: `${predProvPrefix}Top ${rows.length} ranked Boltz-2 binding-affinity predictions and dual-head ensemble telemetry for ${targetName} generated by KITE Studio.${hasExp ? ' Prediction errors within ±1.0 pK and highest predicted affinity are highlighted in bold.' : ' Highest predicted affinity is highlighted in bold.'}`,
    latexLabel: `tab:kite_affinity_predictions_${slug}`,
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
    viewBox: vbMatch ? vbMatch[1] : `0 0 ${wMatch ? wMatch[1] : 560} ${hMatch ? hMatch[1] : 310}`,
    inner,
  };
}

function formatPanelBadgeLetter(index, labelStyle = 'upper') {
  if (labelStyle === 'none') return '';
  const code = (labelStyle === 'lower' ? 97 : 65) + (index % 26);
  return String.fromCharCode(code);
}

function renderVectorBooktabsAffinityPlateSvg({ dataset, x, y, width, height, badgeLetter }) {
  const cols = (dataset?.columns || []).slice(0, 9);
  const rows = (dataset?.rows || []).slice(0, 6);
  const padX = 18;
  const innerW = width - padX * 2;
  const firstW = innerW * 0.24;
  const restW = cols.length > 1 ? (innerW - firstW) / (cols.length - 1) : innerW;
  const colPositions = cols.map((c, idx) => ({
    x: idx === 0 ? padX : padX + firstW + (idx - 1) * restW,
    w: idx === 0 ? firstW : restW,
    align: c.align === 'right' ? 'end' : 'start',
  }));

  const headerY = 44;
  const rowStartY = 66;
  const rowStep = Math.min(26, Math.max(20, Math.floor((height - 84) / Math.max(1, rows.length))));

  const parts = [
    `<g transform="translate(${x},${y})" data-aff-pub-panel="booktabs_summary">`,
    `<rect x="0" y="0" width="${width}" height="${height}" rx="6" fill="#ffffff" stroke="#d6dde8" />`,
    badgeLetter
      ? `<rect x="8" y="8" width="24" height="24" rx="5" fill="#16202e" /><text x="20" y="25" text-anchor="middle" font-family="Inter,Helvetica,Arial,sans-serif" font-size="14" font-weight="800" fill="#ffffff">${escapeXml(badgeLetter)}</text>`
      : '',
    `<text x="${badgeLetter ? 42 : 18}" y="25" font-family="Inter,Helvetica,Arial,sans-serif" font-size="13" font-weight="700" fill="#16202e">${escapeXml(dataset?.tableKind === 'benchmark' ? 'Multi-Method Benchmark Summary (Booktabs)' : 'Top Ranked Affinity Predictions (Booktabs)')}</text>`,
    `<line x1="${padX}" y1="34" x2="${width - padX}" y2="34" stroke="#0f172a" stroke-width="2" />`,
    ...cols.map((c, i) => {
      const p = colPositions[i];
      const tx = p.align === 'end' ? p.x + p.w - 4 : p.x + 4;
      return `<text x="${tx.toFixed(1)}" y="${headerY + 6}" text-anchor="${p.align}" font-family="Inter,Helvetica,Arial,sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">${escapeXml(c.label)}</text>`;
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
      const font = cIdx === 0 ? 'Inter,Helvetica,Arial,sans-serif' : 'JetBrains Mono,monospace';
      const val = String(row.cells?.[c.key] ?? '—');
      parts.push(
        `<text x="${tx.toFixed(1)}" y="${ry.toFixed(1)}" text-anchor="${p.align}" font-family="${font}" font-size="10.5" font-weight="${isBold ? '700' : '400'}" fill="${isBold ? '#0f172a' : '#1e293b'}">${escapeXml(val)}</text>`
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
 * Composes a journal-dimensioned multi-panel Tab 5 Affinity publication vector SVG plate.
 */
export function composeAffinityJournalFigureSvg({
  complexId = '',
  validationReport = null,
  telemetryRows = [],
  primaryMethodId = null,
  presetId = 'nature_300',
  layout = 'quad_4',
  panelSlots = null,
  labelStyle = 'upper',
  includeHeader = true,
  includeBorders = true,
  title = null,
  subtitle = null,
} = {}) {
  const preset = AFFINITY_PUBLICATION_PRESETS[presetId] || AFFINITY_PUBLICATION_PRESETS.nature_300;
  const layoutSpec = AFFINITY_FIGURE_LAYOUTS[layout] || AFFINITY_FIGURE_LAYOUTS.quad_4;
  const ctx = {
    complexId,
    validationReport,
    telemetryRows,
    primaryMethodId: primaryMethodId || validationReport?.primary_method_id || 'hybrid_pk',
  };

  const defaults = resolveDefaultAffinityPanelSlots(layoutSpec.id, ctx);
  const chosenSlots = [];
  for (let i = 0; i < layoutSpec.panelCount; i += 1) {
    const req = Array.isArray(panelSlots) && panelSlots[i] ? String(panelSlots[i]) : defaults[i];
    chosenSlots.push(PANEL_BY_ID.has(req) ? req : defaults[i]);
  }

  const viewWidth = 1800;
  const padX = 36;
  const gapX = 26;
  const gapY = 22;
  const headerH = includeHeader ? 78 : 24;
  const cellW = Math.round((viewWidth - padX * 2 - gapX * (layoutSpec.cols - 1)) / layoutSpec.cols);
  const cellH = layoutSpec.cols === 3 ? 370 : 350;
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

  const targetName = complexId || validationReport?.source_label || 'Affinity Benchmark';
  const rawFigTier = String(validationReport?.provenance_tier || 'LIVE').trim().toUpperCase();
  const provenanceTier = rawFigTier === 'ILLUSTRATIVE' || rawFigTier === 'REFERENCE' ? rawFigTier : 'LIVE';
  const provPrefix =
    provenanceTier === 'ILLUSTRATIVE'
      ? '[ILLUSTRATIVE TEACHING FIXTURE] '
      : provenanceTier === 'REFERENCE'
        ? '[REFERENCE BENCHMARK] '
        : '';
  const primaryMethod =
    validationReport?.methods?.find((m) => m.method_id === ctx.primaryMethodId) ||
    validationReport?.methods?.[0] ||
    null;
  const defaultTitle = `KITE Studio · Boltz-2 Affinity Benchmark — ${targetName}`;
  const rawTitle = title !== null && String(title).trim() ? String(title).trim() : defaultTitle;
  const figTitle =
    provPrefix && !rawTitle.toUpperCase().includes(provenanceTier) ? `${provPrefix}${rawTitle}` : rawTitle;
  const defaultSub = primaryMethod
    ? `N = ${validationReport?.matched_count ?? telemetryRows.length} · ${primaryMethod.label} · ρ = ${fmtNum(primaryMethod.spearman_rho, 3)} · r = ${fmtNum(primaryMethod.pearson_r, 3)}${finiteOrNull(primaryMethod.rmse_pk) !== null ? ` · RMSE = ${fmtNum(primaryMethod.rmse_pk, 2)} pK` : ''} · ROC-AUC = ${fmtNum(primaryMethod.roc_auc, 3)}`
    : `${telemetryRows.length} scored compounds · Boltz-2 Dual-Head Ensemble`;
  const rawSub = subtitle !== null && String(subtitle).trim() ? String(subtitle).trim() : defaultSub;
  const figSub =
    provenanceTier === 'ILLUSTRATIVE'
      ? `PROVENANCE: ILLUSTRATIVE TEACHING INPUTS (live Rust statistics) · ${rawSub}`
      : provenanceTier === 'REFERENCE'
        ? `PROVENANCE: REFERENCE BENCHMARK · ${rawSub}`
        : rawSub;

  const parts = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${viewWidth}" height="${viewHeight}" viewBox="0 0 ${viewWidth} ${viewHeight}" data-aff-pub-layout="${escapeXml(layoutSpec.id)}" data-aff-pub-dpi="${dpi}" data-provenance-tier="${escapeXml(provenanceTier)}">`,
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
      `<text x="${padX}" y="17" font-family="JetBrains Mono,monospace" font-size="11.5" font-weight="700" fill="#b45309">${escapeXml(`${provPrefix}Not a prospective experimental benchmark`)}</text>`
    );
  }

  chosenSlots.forEach((slotId, idx) => {
    const col = idx % layoutSpec.cols;
    const row = Math.floor(idx / layoutSpec.cols);
    const x = padX + col * (cellW + gapX);
    const y = headerH + 14 + row * (cellH + gapY);
    const entry = PANEL_BY_ID.get(slotId) || PANEL_BY_ID.get('scatter');
    const rawSvg = entry.render(ctx, { width: cellW, height: cellH });
    const parsed = stripOuterSvg(rawSvg);
    const letter = formatPanelBadgeLetter(idx, labelStyle);

    parts.push(
      `<g transform="translate(${x},${y})" data-aff-pub-panel="${escapeXml(slotId)}">`,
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
    const useBenchmark = Boolean(validationReport?.methods?.length);
    const tableDs = buildAffinityPublicationTableDataset({
      tableKind: useBenchmark ? 'benchmark' : 'predictions',
      complexId,
      validationReport,
      telemetryRows,
      topN: 6,
    });
    const tableLetter = formatPanelBadgeLetter(chosenSlots.length, labelStyle);
    parts.push(
      renderVectorBooktabsAffinityPlateSvg({
        dataset: tableDs,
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
    slotLabels.push(b ? `(${b}) Quantitative Booktabs Summary` : 'Quantitative Booktabs Summary');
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
    caption: `${provPrefix}Binding-affinity validation for ${targetName}: ${slotLabels.join('; ')}. Generated locally by KITE Studio (Apache-2.0).`,
  };
}

/**
 * Generates a self-contained printable HTML Affinity Publication Report embedding
 * the journal multi-panel figure plus Booktabs Benchmark and Top Predictions tables.
 */
export function buildAffinityJournalReportHtml(opts = {}) {
  const fig = composeAffinityJournalFigureSvg(opts);
  const benchDs = opts.validationReport?.methods?.length
    ? buildAffinityPublicationTableDataset({ ...opts, tableKind: 'benchmark' })
    : null;
  const predDs = buildAffinityPublicationTableDataset({ ...opts, tableKind: 'predictions', topN: 25 });
  const title = opts.complexId || opts.validationReport?.source_label || 'KITE Studio Affinity Report';
  const provBanner =
    fig.provenanceTier === 'ILLUSTRATIVE'
      ? '<div style="margin:0 0 14px;padding:10px 14px;border:1px solid #d97706;border-radius:8px;background:#fffbeb;color:#92400e;font-size:12.5px;"><strong>PROVENANCE NOTICE (ILLUSTRATIVE TEACHING FIXTURE):</strong> Statistical metrics below were computed live by Rust on illustrative teaching inputs and must not be cited as prospective experimental validation.</div>'
      : fig.provenanceTier === 'REFERENCE'
        ? '<div style="margin:0 0 14px;padding:10px 14px;border:1px solid #0284c7;border-radius:8px;background:#f0f9ff;color:#075985;font-size:12.5px;"><strong>PROVENANCE NOTICE (REFERENCE):</strong> Computed from a reference benchmark dataset.</div>'
        : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>${escapeXml(title)} — KITE Studio Affinity Publication Report</title>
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
  <h1>KITE Studio — Boltz-2 Affinity Publication Report</h1>
  <div class="meta">${escapeXml(title)} · ${fig.widthMm} × ${fig.heightMm} mm @ ${fig.dpi} DPI</div>
  ${provBanner}
  <section>
    <h2>Composite Multi-Panel Benchmark Figure</h2>
    <div class="svg-wrap">${fig.svg}</div>
    <p class="cap">${escapeXml(fig.caption)}</p>
  </section>
  ${benchDs?.rows?.length ? `<section><h2>Table 1. Multi-Method Affinity Benchmark</h2>${formatWordBooktabsHtml(benchDs, { boldBest: true })}</section>` : ''}
  ${predDs?.rows?.length ? `<section><h2>${benchDs?.rows?.length ? 'Table 2.' : 'Table 1.'} Ranked Compound Predictions &amp; Dual-Head Telemetry</h2>${formatWordBooktabsHtml(predDs, { boldBest: true })}</section>` : ''}
  <footer>Generated locally by KITE Studio (Apache-2.0 / Zero-GPL)</footer>
</div>
</body>
</html>`;
}
