// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AFFINITY_FIGURE_LAYOUTS,
  AFFINITY_PUBLICATION_PRESETS,
  buildAffinityJournalReportHtml,
  buildAffinityPublicationTableDataset,
  composeAffinityJournalFigureSvg,
  computeRocCurvePoints,
  formatBooktabsLatex,
  formatDelimitedTable,
  formatMarkdownTable,
  formatWordBooktabsHtml,
  renderAffinityResidualsSvg,
  renderAffinityRocCurveSvg,
  resolveDefaultAffinityPanelSlots,
} from '../src/affinityPublicationReport.js';

const sampleValidation = {
  source_label: 'TYK2 Benchmark',
  matched_count: 6,
  active_cutoff_pk: 7.0,
  primary_method_id: 'hybrid_pk',
  methods: [
    {
      method_id: 'hybrid_pk',
      label: 'Boltz-2 Hybrid pK',
      unit: 'pK',
      higher_is_better: true,
      n: 6,
      spearman_rho: 0.943,
      pearson_r: 0.931,
      kendall_tau_b: 0.867,
      rmse_pk: 0.48,
      mae_pk: 0.39,
      roc_auc: 1.0,
      ef_5pct: 2.0,
      ef_10pct: 2.0,
      ols_slope: 0.96,
      ols_intercept: 0.28,
    },
    {
      method_id: 'cnn_affinity_pk',
      label: 'KITE3 3-CNN pK',
      unit: 'pK',
      higher_is_better: true,
      n: 6,
      spearman_rho: 0.771,
      pearson_r: 0.752,
      kendall_tau_b: 0.6,
      rmse_pk: 0.91,
      mae_pk: 0.78,
      roc_auc: 0.889,
      ef_5pct: 1.5,
      ef_10pct: 1.5,
      ols_slope: 0.74,
      ols_intercept: 1.9,
    },
    {
      method_id: 'native_score_kcal',
      label: 'Vina Native',
      unit: 'kcal/mol',
      higher_is_better: false,
      n: 6,
      spearman_rho: 0.543,
      pearson_r: 0.51,
      kendall_tau_b: 0.467,
      rmse_pk: null,
      mae_pk: null,
      roc_auc: 0.778,
      ef_5pct: 1.0,
      ef_10pct: 1.2,
    },
  ],
  points: [
    { compound_id: 'CPD_1', experimental_pk: 9.1, is_active: true, hybrid_pk: 8.85, hybrid_s_rank: 0.95, binder_probability: 0.97, cnn_affinity_pk: 8.4, native_score_kcal: -11.2, head1: -2.8, head2: -2.7, rmsd_to_anchor_a: 0.85 },
    { compound_id: 'CPD_2', experimental_pk: 8.4, is_active: true, hybrid_pk: 8.2, hybrid_s_rank: 0.88, binder_probability: 0.91, cnn_affinity_pk: 7.7, native_score_kcal: -10.5, head1: -2.2, head2: -2.3, rmsd_to_anchor_a: 1.12 },
    { compound_id: 'CPD_3', experimental_pk: 7.6, is_active: true, hybrid_pk: 7.9, hybrid_s_rank: 0.81, binder_probability: 0.84, cnn_affinity_pk: 6.9, native_score_kcal: -8.9, head1: -1.9, head2: -1.7, rmsd_to_anchor_a: 1.45 },
    { compound_id: 'CPD_4', experimental_pk: 6.4, is_active: false, hybrid_pk: 6.7, hybrid_s_rank: 0.52, binder_probability: 0.45, cnn_affinity_pk: 7.1, native_score_kcal: -9.3, head1: -0.7, head2: -0.6, rmsd_to_anchor_a: 1.88 },
    { compound_id: 'CPD_5', experimental_pk: 5.8, is_active: false, hybrid_pk: 5.4, hybrid_s_rank: 0.34, binder_probability: 0.21, cnn_affinity_pk: 6.5, native_score_kcal: -8.1, head1: 0.5, head2: 0.7, rmsd_to_anchor_a: 2.35 },
    { compound_id: 'CPD_6', experimental_pk: 5.1, is_active: false, hybrid_pk: 5.3, hybrid_s_rank: 0.22, binder_probability: 0.14, cnn_affinity_pk: 5.9, native_score_kcal: -7.4, head1: 0.9, head2: 0.8, rmsd_to_anchor_a: 2.75 },
  ],
};

test('computeRocCurvePoints calculates exact trapezoidal AUC and guards single-class sets', () => {
  const perfect = computeRocCurvePoints(sampleValidation.points, sampleValidation.methods[0]);
  assert.ok(perfect);
  assert.equal(perfect.positives, 3);
  assert.equal(perfect.negatives, 3);
  assert.ok(Math.abs(perfect.auc - 1.0) < 1e-6);

  const singleClass = computeRocCurvePoints(
    sampleValidation.points.filter((p) => p.is_active),
    sampleValidation.methods[0]
  );
  assert.equal(singleClass, null);

  const rocSvg = renderAffinityRocCurveSvg(sampleValidation, { activeMethodId: 'hybrid_pk' });
  assert.ok(rocSvg.includes('data-aff-chart="roc"'));
  assert.ok(rocSvg.includes('1.000'));
  assert.ok(!rocSvg.includes('NaN'));

  const resSvg = renderAffinityResidualsSvg(sampleValidation, { methodId: 'hybrid_pk' });
  assert.ok(resSvg.includes('data-aff-chart="residuals"'));
  assert.ok(resSvg.includes('within ±1 pK'));
  assert.ok(!resSvg.includes('NaN'));
});

test('buildAffinityPublicationTableDataset formats Benchmark & Predictions Booktabs tables with pdflatex Greek escaping', () => {
  const bench = buildAffinityPublicationTableDataset({
    tableKind: 'benchmark',
    complexId: 'TYK2',
    validationReport: sampleValidation,
  });
  assert.equal(bench.rows.length, 3);
  assert.ok(bench.rows[0].boldKeys.has('rho'));
  assert.ok(bench.rows[0].boldKeys.has('rmse'));
  assert.ok(bench.rows[0].boldKeys.has('auc'));

  const latex = formatBooktabsLatex(bench, { boldBest: true });
  assert.match(latex, /\\toprule/);
  assert.match(latex, /\\midrule/);
  assert.match(latex, /\\bottomrule/);
  assert.ok(latex.includes('Spearman $\\rho$'), 'Spearman rho must escape for pdflatex');
  assert.ok(latex.includes('Kendall $\\tau$'), 'Kendall tau must escape for pdflatex');
  assert.ok(latex.includes('\\textbf{0.943}'));

  const wordHtml = formatWordBooktabsHtml(bench, { standaloneDocument: true });
  assert.ok(wordHtml.includes('border-top:2px solid #0f172a'));
  assert.ok(wordHtml.includes('Boltz-2 Hybrid pK'));

  const md = formatMarkdownTable(bench);
  assert.ok(md.includes('| Method | N | Spearman ρ |'));

  const tsv = formatDelimitedTable(bench, { delimiter: '\t' });
  assert.equal(tsv.split('\n').length, 4);

  // Predictions with experimental pK
  const predsWithExp = buildAffinityPublicationTableDataset({
    tableKind: 'predictions',
    complexId: 'TYK2',
    telemetryRows: sampleValidation.points,
    topN: 4,
  });
  assert.equal(predsWithExp.rows.length, 4);
  assert.ok(predsWithExp.columns.some((c) => c.key === 'exp_pk'));
  assert.ok(predsWithExp.rows[0].boldKeys.has('hybrid_pk'));

  // Prospective screening without experimental pK -> suppresses Exp. pK and Error columns
  const prospective = buildAffinityPublicationTableDataset({
    tableKind: 'predictions',
    complexId: 'TYK2',
    telemetryRows: [{ compound_id: 'NEW_1', hybrid_pk: 8.12, hybrid_s_rank: 0.9, binder_probability: 0.92 }],
  });
  assert.ok(!prospective.columns.some((c) => c.key === 'exp_pk'));
  assert.ok(!prospective.columns.some((c) => c.key === 'err_pk'));
});

test('composeAffinityJournalFigureSvg supports quad_4, quad_4_table, Nature 300/600 DPI, and HTML publication report', () => {
  assert.equal(AFFINITY_PUBLICATION_PRESETS.nature_600.dpi, 600);
  assert.ok(AFFINITY_FIGURE_LAYOUTS.quad_4_table.hasSummaryTable);

  const slots = resolveDefaultAffinityPanelSlots('quad_4', {
    validationReport: sampleValidation,
    telemetryRows: sampleValidation.points,
  });
  assert.deepEqual(slots, ['scatter', 'roc', 'comparison', 'dualhead']);

  const fig300 = composeAffinityJournalFigureSvg({
    complexId: 'TYK2',
    validationReport: sampleValidation,
    telemetryRows: sampleValidation.points,
    presetId: 'nature_300',
    layout: 'quad_4',
    labelStyle: 'upper',
  });
  assert.equal(fig300.pixelWidth, 2126);
  assert.equal(fig300.dpi, 300);
  assert.ok(fig300.svg.includes('>A<') && fig300.svg.includes('>D<'));
  assert.ok(!fig300.svg.includes('NaN'));

  const fig600Tbl = composeAffinityJournalFigureSvg({
    complexId: 'TYK2',
    validationReport: sampleValidation,
    telemetryRows: sampleValidation.points,
    presetId: 'nature_600',
    layout: 'quad_4_table',
    panelSlots: ['scatter', 'roc', 'comparison', 'residuals'],
    labelStyle: 'lower',
  });
  assert.equal(fig600Tbl.pixelWidth, 4252);
  assert.equal(fig600Tbl.dpi, 600);
  assert.ok(fig600Tbl.svg.includes('data-aff-pub-panel="booktabs_summary"'));
  assert.ok(fig600Tbl.svg.includes('data-aff-pub-panel="residuals"'));
  assert.ok(fig600Tbl.svg.includes('>a<') && fig600Tbl.svg.includes('>e<'));

  const html = buildAffinityJournalReportHtml({
    complexId: 'TYK2',
    validationReport: sampleValidation,
    telemetryRows: sampleValidation.points,
    layout: 'quad_4',
  });
  assert.ok(html.includes('<!DOCTYPE html>'));
  assert.ok(html.includes('Table 1. Multi-Method Affinity Benchmark'));
  assert.ok(html.includes('Table 2. Ranked Compound Predictions'));
});
