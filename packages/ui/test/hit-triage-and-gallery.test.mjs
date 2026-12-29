// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  buildBatchTriageCsv,
  buildBatchTriageKey,
  deserializeTriageFromProject,
  filterRowsByTriage,
  serializeTriageForProject,
  setTriageDecision,
  summarizeTriageCounts,
} from '../src/hitTriage.js';
import {
  CURATED_SAMPLE_STUDIES,
  buildCuratedTriageShowcaseStudy,
  getSampleStudyById,
} from '../src/sampleStudies.js';
import {
  buildDockingComparisonDataset,
  formatBooktabsLatex,
} from '../src/dockingReportTable.js';
import {
  normalizeBatchDockingSpec,
  normalizeMultiProteinBatchSpec,
} from '../../bridge/src/dockingConfig.js';

test('hitTriage helpers manage Keep/Review/Reject, notes, filtering, CSV, and .kiteproj serialization', () => {
  const { batchReport, triageMap: initial } = buildCuratedTriageShowcaseStudy();
  const cid = batchReport.complex_id;
  const keyFn = (r) => buildBatchTriageKey(cid, r.ligand_id);

  const counts = summarizeTriageCounts(batchReport.results, initial, keyFn);
  assert.equal(counts.total, 4);
  assert.equal(counts.keep, 2);
  assert.equal(counts.review, 1);
  assert.equal(counts.reject, 1);
  assert.equal(counts.pbValid, 3);

  const keptOnly = filterRowsByTriage(batchReport.results, initial, keyFn, {
    triageFilter: 'keep',
  });
  assert.equal(keptOnly.length, 2);
  assert.deepEqual(
    keptOnly.map((r) => r.ligand_id),
    ['DEMO_STI_01', 'DEMO_NIL_02']
  );

  const pbValidOnly = filterRowsByTriage(batchReport.results, initial, keyFn, {
    triageFilter: 'all',
    onlyValidPoses: true,
  });
  assert.equal(pbValidOnly.length, 3);
  assert.ok(!pbValidOnly.some((r) => r.ligand_id === 'DEMO_DEC_04'));

  // Update note and toggle back to unreviewed+empty removes entry cleanly
  const k3 = buildBatchTriageKey(cid, 'DEMO_DAS_03');
  const updated = setTriageDecision(initial, {
    key: k3,
    complexId: cid,
    ligandId: 'DEMO_DAS_03',
    status: 'keep',
    note: 'Amide torsion verified clean after Tab 2 check',
  });
  assert.equal(updated[k3].status, 'keep');
  assert.match(updated[k3].note, /Amide torsion/);

  const cleared = setTriageDecision(updated, {
    key: k3,
    status: 'unreviewed',
    note: '',
  });
  assert.equal(cleared[k3], undefined);

  // CSV export escapes quotes/commas and preserves Triage & Pose Trust columns
  const csv = buildBatchTriageCsv(keptOnly, initial, { complexId: cid });
  assert.match(csv, /^rank,complex_id,ligand_id,ligand_name,triage_status,triage_note,/);
  assert.match(csv, /Imatinib \(Reference\),Keep,/);
  assert.match(csv, /valid \(7\/7\)/);

  // .kiteproj wire serialization round-trip
  const wire = serializeTriageForProject(updated);
  const restored = deserializeTriageFromProject(wire);
  assert.equal(restored[k3].status, 'keep');
  assert.equal(restored[k3].note, 'Amide torsion verified clean after Tab 2 check');
});

test('dockingReportTable includes Triage & Notes columns and respects triageFilter in Booktabs LaTeX', () => {
  const { batchReport, triageMap } = buildCuratedTriageShowcaseStudy();
  const ds = buildDockingComparisonDataset({
    source: 'batch',
    complexId: '2HYY',
    batchReport,
    triageMap,
    triageFilter: 'keep',
    onlyValidPoses: true,
  });
  assert.equal(ds.rows.length, 2);
  assert.ok(ds.columns.some((c) => c.key === 'triage'));
  assert.ok(ds.columns.some((c) => c.key === 'notes'));
  assert.equal(ds.rows[0].cells.triage, 'Keep');

  const tex = formatBooktabsLatex(ds);
  assert.match(tex, /Triage/);
  assert.match(tex, /Notes/);
  assert.match(tex, /Imatinib/);
  assert.doesNotMatch(tex, /Steric\\_clash\\_decoy4/);
});

test('CURATED_SAMPLE_STUDIES gallery exposes 4 zero-install studies and checkpoint config normalizes cleanly', () => {
  assert.equal(CURATED_SAMPLE_STUDIES.length, 4);
  assert.equal(getSampleStudyById('kinase-redock-2hyy')?.complexId, '2HYY');
  assert.equal(getSampleStudyById('antifolate-prep-4dfr')?.openPrepInspector, true);
  assert.equal(getSampleStudyById('fragment-cavity-3htb')?.complexId, '3HTB');
  assert.equal(getSampleStudyById('kinase-triage-showcase')?.seedShowcaseBatch, true);

  const batchNorm = normalizeBatchDockingSpec({
    complexId: '2HYY',
    ligandIds: ['LIG_1'],
    checkpointDir: '/tmp/kite-cp',
    resumeFromCheckpoint: true,
  });
  assert.equal(batchNorm.checkpoint_dir, '/tmp/kite-cp');
  assert.equal(batchNorm.resume_from_checkpoint, true);

  const multiNorm = normalizeMultiProteinBatchSpec({
    targets: [{ complex_id: '2HYY' }],
    ligand_ids: ['LIG_1'],
    checkpoint_dir: '/tmp/kite-multi-cp',
    resume_from_checkpoint: true,
  });
  assert.equal(multiNorm.checkpoint_dir, '/tmp/kite-multi-cp');
  assert.equal(multiNorm.resume_from_checkpoint, true);
});
