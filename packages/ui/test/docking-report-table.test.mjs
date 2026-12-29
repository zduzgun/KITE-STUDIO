// SPDX-License-Identifier: Apache-2.0
import assert from 'node:assert/strict';
import test from 'node:test';
import {
  computeLigandEfficiency,
  buildDockingComparisonDataset,
  formatBooktabsLatex,
  formatWordBooktabsHtml,
  formatMarkdownTable,
  formatDelimitedTable,
  renderDockingComparisonSvg,
} from '../src/dockingReportTable.js';

test('computeLigandEfficiency calculates exact Hopkins LE and rejects invalid inputs', () => {
  assert.equal(computeLigandEfficiency(-11.4, 37), 0.308);
  assert.equal(computeLigandEfficiency(-9.0, 30), 0.3);
  assert.equal(computeLigandEfficiency(-9.0, 0), null);
  assert.equal(computeLigandEfficiency(null, 30), null);
});

test('Single docking dataset suppresses blank CNN columns on Vina runs and highlights Crystal RMSD <= 2.0 Å', () => {
  const vinaOnly = buildDockingComparisonDataset({
    source: 'single',
    complexId: '2HYY',
    dockingResult: {
      complex_id: '2HYY',
      pipeline: 'auto_dock_vina',
      poses: [
        { pose_id: 1, source_engine: 'vina', affinity_kcal: -13.1, native_score: -13.1, crystal_rmsd_angstrom: 0.45, hbond_count: 3 },
        { pose_id: 2, source_engine: 'vina', affinity_kcal: -11.8, native_score: -11.8, crystal_rmsd_angstrom: 2.85, hbond_count: 1 },
      ],
    },
  });
  const keys = vinaOnly.columns.map((c) => c.key);
  assert.ok(!keys.includes('cnn'), 'Vina-only table must not emit empty CNN column');
  assert.ok(!keys.includes('pk'), 'Vina-only table must not emit empty pK column');
  assert.ok(vinaOnly.hasCrystalRmsd);
  assert.ok(vinaOnly.rows[0].boldKeys.has('affinity'));
  assert.ok(vinaOnly.rows[0].boldKeys.has('rmsd'));
  assert.ok(!vinaOnly.rows[1].boldKeys.has('rmsd'));

  const latex = formatBooktabsLatex(vinaOnly, { boldBest: true });
  assert.match(latex, /\\toprule/);
  assert.match(latex, /\\midrule/);
  assert.match(latex, /\\bottomrule/);
  assert.match(latex, /\\textbf\{-13\.10\}/);
  assert.match(latex, /\\AA\{\}/);

  const funnelSvg = renderDockingComparisonSvg(vinaOnly, { chartMode: 'scatter' });
  assert.ok(funnelSvg.startsWith('<svg '));
  assert.ok(funnelSvg.includes('2.0 Å threshold'));
  assert.ok(!funnelSvg.includes('NaN'));
});

test('Batch 1xN dataset computes Hopkins LE from ligandLibrary, escapes LaTeX specials, and builds Word/Markdown/SAR SVG', () => {
  const ds = buildDockingComparisonDataset({
    source: 'batch',
    complexId: '2HYY',
    ligandLibrary: [
      { ligand_id: 'l1', name: 'Imatinib_A&B', mw: 493.6, atom_count: 37 },
      { ligand_id: 'l2', name: 'Dasatinib_50%', mw: 488.0, atom_count: 33 },
      { ligand_id: 'l3', name: 'FailedLig', mw: 310.0, atom_count: 22 },
    ],
    batchReport: {
      complex_id: '2HYY',
      pipeline: 'kite_apex_plus',
      results: [
        { rank: 1, ligand_id: 'l1', ligand_name: 'Imatinib_A&B', best_affinity_kcal: -12.4, best_cnn_score: 0.912, best_cnn_affinity_pk: 8.65, boltz2_hybrid_pk: 8.81, best_source_engine: 'kite3', status: 'completed' },
        { rank: 2, ligand_id: 'l2', ligand_name: 'Dasatinib_50%', best_affinity_kcal: -11.2, best_cnn_score: 0.875, best_cnn_affinity_pk: 8.12, boltz2_hybrid_pk: 8.34, best_source_engine: 'qvina2', status: 'completed' },
        { rank: 3, ligand_id: 'l3', ligand_name: 'FailedLig', best_affinity_kcal: null, status: 'failed' },
      ],
    },
  });

  assert.equal(ds.rows.length, 2, 'failed batch rows excluded by default');
  assert.ok(ds.hasLe && ds.hasMw);
  assert.equal(ds.rows[0].cells.le, '0.335');
  assert.equal(ds.rows[0].cells.boltz2_pk, '8.81');

  const latex = formatBooktabsLatex(ds);
  assert.ok(latex.includes('Imatinib\\_A\\&B'), 'must escape LaTeX underscores and ampersands');
  assert.ok(latex.includes('Dasatinib\\_50\\%'), 'must escape LaTeX percent signs');

  const wordHtml = formatWordBooktabsHtml(ds, { standaloneDocument: true });
  assert.ok(wordHtml.includes('border-top:2px solid #0f172a'));
  assert.ok(wordHtml.includes('Imatinib_A&amp;B'));

  const md = formatMarkdownTable(ds);
  assert.ok(md.includes('| Rank | Ligand |'));
  assert.ok(md.includes('**-12.40**'));

  const tsv = formatDelimitedTable(ds, { delimiter: '\t' });
  assert.equal(tsv.split('\n').length, 3);

  const barSvg = renderDockingComparisonSvg(ds, { chartMode: 'bar' });
  const sarSvg = renderDockingComparisonSvg(ds, { chartMode: 'scatter' });
  assert.ok(barSvg.includes('-12.40 kcal/mol'));
  assert.ok(sarSvg.includes('LE ≈ 0.30 guide'));
  assert.ok(!barSvg.includes('NaN') && !sarSvg.includes('NaN'));
});

test('Multi-Protein M×N dataset builds selectivity heatmap SVG and bolds best target per ligand', () => {
  const ds = buildDockingComparisonDataset({
    source: 'multi',
    multiReport: {
      matrix_id: 'mx_1',
      targets: [{ complex_id: '2HYY' }, { complex_id: '3HTB' }],
      matrix_rows: [
        {
          ligand_id: 'l1',
          ligand_name: 'Imatinib',
          best_complex_id: '2HYY',
          selectivity_delta_kcal: 4.8,
          cells: [
            { complex_id: '2HYY', best_affinity_kcal: -12.6 },
            { complex_id: '3HTB', best_affinity_kcal: -7.8 },
          ],
        },
        {
          ligand_id: 'l2',
          ligand_name: 'BenzeneRef',
          best_complex_id: '3HTB',
          selectivity_delta_kcal: 1.5,
          cells: [
            { complex_id: '2HYY', best_affinity_kcal: -5.4 },
            { complex_id: '3HTB', best_affinity_kcal: -6.9 },
          ],
        },
      ],
    },
  });

  assert.equal(ds.defaultChartMode, 'heatmap');
  assert.ok(ds.rows[0].boldKeys.has('t:2HYY'));
  assert.ok(ds.rows[1].boldKeys.has('t:3HTB'));

  const latex = formatBooktabsLatex(ds);
  assert.ok(latex.includes('\\textbf{-12.60}'));
  assert.ok(latex.includes('\\textbf{-6.90}'));

  const heatSvg = renderDockingComparisonSvg(ds, { chartMode: 'heatmap' });
  assert.ok(heatSvg.includes('2HYY') && heatSvg.includes('3HTB'));
  assert.ok(heatSvg.includes('-12.60 ★'));
  assert.ok(!heatSvg.includes('NaN'));
});

test('Pose Trust column appears in single/batch datasets and onlyValidPoses filters invalid poses', () => {
  const dockingResult = {
    complex_id: '2HYY',
    pipeline: 'vina',
    poses: [
      {
        pose_id: 1,
        affinity_kcal: -13.8,
        rmsd_lb: 0.0,
        crystal_rmsd_angstrom: 0.37,
        hbond_count: 3,
        pose_trust: { status: 'valid', passed_checks: 7, total_checks: 7 },
      },
      {
        pose_id: 2,
        affinity_kcal: -12.1,
        rmsd_lb: 2.1,
        crystal_rmsd_angstrom: 2.4,
        hbond_count: 1,
        pose_trust: { status: 'invalid', passed_checks: 5, total_checks: 7 },
      },
    ],
  };
  const allDs = buildDockingComparisonDataset({ source: 'single', dockingResult });
  assert.ok(allDs.columns.some((c) => c.key === 'pose_trust'));
  assert.equal(allDs.rows.length, 2);
  assert.equal(allDs.rows[0].cells.pose_trust, 'Valid (7/7)');
  assert.equal(allDs.rows[1].cells.pose_trust, 'Invalid (5/7)');

  const validOnly = buildDockingComparisonDataset({
    source: 'single',
    dockingResult,
    onlyValidPoses: true,
  });
  assert.equal(validOnly.rows.length, 1);
  assert.equal(validOnly.rows[0].poseId, 1);
});
