// SPDX-License-Identifier: Apache-2.0
// Permanent Round 11 Post-Beta Regression Suite covering KS-61 (Tab 5 Format column preservation):
// - Format column preserves each pose's true source format (SDF, MOL2, PDBQT, PDB) across:
//   pre-validation -> valid experimental validation (both with and without point.pose_format) ->
//   filtering / re-sorting / partial match / duplicate compound names distinguished by run_id+pose_id ->
//   invalid validation error -> recovery -> reloaded saved report.
// - Honestly displays '—' when source format is genuinely absent (never hardcoded 'sdf').
//
// NOTE: Uses explicit [MOCK] DOM stub (zero external dependencies) to exercise real bindTab5AffinityPanel.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  renderTab5InspectorHtml,
  renderTab5WorkbenchDockHtml,
  bindTab5AffinityPanel,
} from '../src/panels/tab5AffinityPanel.js';

function createMinimalMockMount(html) {
  const byId = new Map();
  const makeEl = (id) => ({
    id,
    value: '',
    textContent: '',
    _innerHTML: '',
    className: '',
    disabled: false,
    checked: false,
    dataset: {},
    style: {},
    files: [],
    classList: {
      add() {},
      remove() {},
      toggle() {},
      contains() { return false; },
    },
    setAttribute() {},
    getAttribute() { return null; },
    removeAttribute() {},
    addEventListener() {},
    querySelector() { return null; },
    querySelectorAll() { return []; },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v ?? ''); },
  });
  const idRe = /\bid="([^"]+)"/g;
  let m;
  while ((m = idRe.exec(html)) !== null) {
    if (!byId.has(m[1])) byId.set(m[1], makeEl(m[1]));
  }
  const mount = {
    querySelector(sel) {
      if (sel && sel.startsWith('#')) {
        return byId.get(sel.slice(1)) || null;
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
  return { mount, byId };
}

function parseTbodyCells(tbodyHtml) {
  const rows = [];
  const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;
  let trM;
  while ((trM = trRe.exec(tbodyHtml)) !== null) {
    const cells = [];
    const tdRe = /<td\b[^>]*>([\s\S]*?)<\/td>/gi;
    let tdM;
    while ((tdM = tdRe.exec(trM[1])) !== null) {
      cells.push(tdM[1].replace(/<[^>]+>/g, '').trim());
    }
    if (cells.length) rows.push(cells);
  }
  return rows;
}

test('KS-61: Tab 5 Format column preserves SDF/MOL2/PDBQT/PDB across validation, error, reload, and duplicate names', () => {
  const fullHtml = renderTab5InspectorHtml() + renderTab5WorkbenchDockHtml();
  const { mount, byId } = createMinimalMockMount(fullHtml);
  const panel = bindTab5AffinityPanel({
    mount,
    escapeHtml: (s) =>
      String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;'),
  });
  const tbody = byId.get('aff5-telemetry-tbody');
  assert.ok(tbody, 'aff5-telemetry-tbody must exist in Tab 5 dock markup');

  // Stage 4 predictions with mixed formats, duplicate compound name on different run_id/pose_id, and one genuinely missing format
  panel.setUniversalBatchReport({
    batch_id: 'ubatch_ks61',
    items: [
      { case_id: 'Test1', run_id: 2, best_pose_input_rank: 1, hybrid_pk: 6.278, hybrid_s_rank: 0.278, pose_format: 'SDF', msa_source: 'query_only', n_msa: 1 },
      { case_id: 'DupLig', run_id: 3, best_pose_input_rank: 1, hybrid_pk: 6.500, hybrid_s_rank: 0.500, pose_format: 'MOL2', msa_source: 'query_only', n_msa: 1 },
      { case_id: 'DupLig', run_id: 4, best_pose_input_rank: 2, hybrid_pk: 6.100, hybrid_s_rank: 0.100, pose_format: 'PDBQT', msa_source: 'query_only', n_msa: 1 },
      { case_id: 'NoFmt', run_id: 5, best_pose_input_rank: 1, hybrid_pk: 5.900, hybrid_s_rank: -0.100, pose_format: null, msa_source: 'query_only', n_msa: 1 },
    ],
  });

  const beforeRows = parseTbodyCells(tbody.innerHTML);
  assert.equal(beforeRows.length, 4);
  // Sorted by hybrid_s_rank desc: DupLig(run 3, MOL2), Test1(run 2, SDF), DupLig(run 4, PDBQT), NoFmt(run 5, —)
  assert.equal(beforeRows[0][10], 'MOL2');
  assert.equal(beforeRows[1][10], 'SDF');
  assert.equal(beforeRows[2][10], 'PDBQT');
  assert.equal(beforeRows[3][10], '—', 'KS-61: genuinely absent pose_format must render honest "—", never hardcoded "sdf"');

  // 1. Successful validation with points lacking pose_format (legacy/reloaded project): stable run_id+pose_id match MUST preserve format!
  panel.setValidationReport({
    matched_count: 4,
    primary_method_id: 'hybrid_pk',
    methods: [{ method_id: 'hybrid_pk', spearman_rho: 0.5, pearson_r: 0.7 }],
    points: [
      { compound_id: 'NoFmt', ligand_id: 'NoFmt', run_id: 5, pose_id: 1, experimental_pk: 6.0, hybrid_pk: 5.900, hybrid_s_rank: -0.100 },
      { compound_id: 'DupLig', ligand_id: 'DupLig', run_id: 4, pose_id: 2, experimental_pk: 7.0, hybrid_pk: 6.100, hybrid_s_rank: 0.100 },
      { compound_id: 'Test1', ligand_id: 'Test1', run_id: 2, pose_id: 1, experimental_pk: 9.0, hybrid_pk: 6.278, hybrid_s_rank: 0.278 },
      { compound_id: 'DupLig', ligand_id: 'DupLig', run_id: 3, pose_id: 1, experimental_pk: 8.0, hybrid_pk: 6.500, hybrid_s_rank: 0.500 },
    ],
  });
  const afterValRows = parseTbodyCells(tbody.innerHTML);
  assert.equal(afterValRows[0][10], 'MOL2', 'KS-61: run 3 DupLig must stay MOL2 after validation');
  assert.equal(afterValRows[1][10], 'SDF', 'KS-61: run 2 Test1 must stay SDF after validation');
  assert.equal(afterValRows[2][10], 'PDBQT', 'KS-61: run 4 DupLig must stay PDBQT after validation');
  assert.equal(afterValRows[3][10], '—', 'KS-61: run 5 NoFmt must stay "—" after validation');

  // 2. Partial match after filtering: only 2 points matched, formats stay bound to the right poses
  panel.setValidationReport({
    matched_count: 2,
    primary_method_id: 'hybrid_pk',
    methods: [{ method_id: 'hybrid_pk', spearman_rho: 1.0 }],
    points: [
      { compound_id: 'DupLig', ligand_id: 'DupLig', run_id: 4, pose_id: 2, experimental_pk: 7.0, hybrid_pk: 6.100, hybrid_s_rank: 0.100 },
      { compound_id: 'Test1', ligand_id: 'Test1', run_id: 2, pose_id: 1, experimental_pk: 9.0, hybrid_pk: 6.278, hybrid_s_rank: 0.278 },
    ],
  });
  const partialRows = parseTbodyCells(tbody.innerHTML);
  assert.equal(partialRows.length, 2);
  assert.equal(partialRows[0][10], 'SDF');
  assert.equal(partialRows[1][10], 'PDBQT');

  // 3. Failed validation clears report -> returns to predicted rows with formats intact
  panel.setValidationReport(null);
  const afterErrRows = parseTbodyCells(tbody.innerHTML);
  assert.equal(afterErrRows[0][10], 'MOL2');
  assert.equal(afterErrRows[1][10], 'SDF');

  // 4. Reloaded report carrying authoritative point.pose_format (no live predicted rows) still renders exact formats!
  panel.setUniversalBatchReport(null);
  panel.setValidationReport({
    matched_count: 2,
    primary_method_id: 'hybrid_pk',
    methods: [{ method_id: 'hybrid_pk', spearman_rho: 1.0 }],
    points: [
      { compound_id: 'Test1', ligand_id: 'Test1', run_id: 2, pose_id: 1, experimental_pk: 9.0, hybrid_pk: 6.278, hybrid_s_rank: 0.278, pose_format: 'SDF' },
      { compound_id: 'Test2', ligand_id: 'Test2', run_id: 3, pose_id: 1, experimental_pk: 8.0, hybrid_pk: 6.293, hybrid_s_rank: 0.293, pose_format: 'PDB' },
    ],
  });
  const reloadedRows = parseTbodyCells(tbody.innerHTML);
  assert.equal(reloadedRows[0][10], 'PDB');
  assert.equal(reloadedRows[1][10], 'SDF');
});
