// SPDX-License-Identifier: Apache-2.0
// Permanent Round 17 / Tur 16 Final Regression Suite:
// - KS-87: Density Studio UI rollback & explicit not-applied warning on cache eviction / recontour failure
// - KS-89: KiteErrorCode density codes mirrored in JS dockingConfig
// - KS-90: Stale stereo-defining H confirmation invalidation & Confirm-time fingerprint verification
// - KS-91: Failed / 0-pose batch screening row isolation, accessible error detail, and no phantom Crystal Pose

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  KiteErrorCode,
  normalizeDockingSpec,
  computeDockingJobFingerprint,
  createStereoConfirmController,
  hashTextFnv1a,
  isBatchRowPoseAvailable,
  formatBatchRowErrorDetail,
  resolveMolstarPosePillLabel,
} from '../../bridge/src/index.js';
import {
  renderDensityStudioCardHtml,
  createDensityStudioController,
} from '../src/panels/densityStudioPanel.js';

const ROOT = path.resolve(import.meta.dirname, '..', '..', '..');

function createMockMount(html) {
  const byId = new Map();
  function makeEl(id, tag, attrs = {}) {
    const listeners = new Map();
    const attrMap = new Map(Object.entries(attrs));
    return {
      id,
      tagName: tag.toUpperCase(),
      value: attrs.value ?? '',
      textContent: '',
      title: attrs.title ?? '',
      _innerHTML: '',
      disabled: 'disabled' in attrs,
      checked: 'checked' in attrs,
      files: [],
      style: {},
      dataset: {},
      setAttribute(k, v) { attrMap.set(k, String(v)); },
      getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
      removeAttribute(k) { attrMap.delete(k); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      async dispatchEvent(ev) {
        const type = typeof ev === 'string' ? ev : ev.type;
        const obj = typeof ev === 'string' ? { type, target: this } : { target: this, ...ev };
        for (const fn of [...(listeners.get(type) || [])]) {
          await fn.call(this, obj);
        }
      },
      async click() {
        if (this.disabled) return;
        await this.dispatchEvent({ type: 'click' });
      },
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) { this._innerHTML = String(v ?? ''); },
    };
  }

  const tagRe = /<([a-zA-Z0-9-]+)([^>]*)>/g;
  let m;
  while ((m = tagRe.exec(html)) !== null) {
    const tag = m[1];
    const attrStr = m[2] || '';
    const idM = /\bid="([^"]+)"/.exec(attrStr);
    if (!idM) continue;
    const id = idM[1];
    if (byId.has(id)) continue;
    const attrs = {};
    const kvRe = /([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g;
    let am;
    while ((am = kvRe.exec(attrStr)) !== null) {
      attrs[am[1]] = am[2] ?? '';
    }
    byId.set(id, makeEl(id, tag, attrs));
  }
  const styleSel = byId.get('density-style-select');
  if (styleSel && !styleSel.value) styleSel.value = 'wireframe';

  return {
    mount: { querySelector: (sel) => (sel?.startsWith('#') ? byId.get(sel.slice(1)) || null : null) },
    byId,
  };
}

function makeReport(overrides = {}) {
  return {
    complex_id: '2HYY',
    map_key: 'local:sha256:ks87_test',
    map_source: 'Local CCP4 / MRC Map (A.mrc)',
    map_status: 'loaded',
    scoring_status: 'scored',
    scoring_reason: null,
    scoring_message: null,
    target_label: 'Crystal STI',
    has_diff_map: false,
    grid_dims: [36, 36, 36],
    voxel_spacing_angstrom: [1, 1, 1],
    unit_cell: [36, 36, 36, 90, 90, 90],
    map_mean: 0,
    map_rms: 1,
    sigma_2fofc: 1.2,
    sigma_fofc: 3.0,
    ligand_rscc: 0.155,
    ligand_rsr: 0.977,
    mean_edia: 0.25,
    mean_sigma_2fofc: 0.12,
    min_sigma_2fofc: -0.9,
    unsupported_atom_count: 28,
    total_heavy_atoms: 37,
    covered_atom_count: 37,
    valid_sample_count: 1400,
    verdict: 'poor',
    verdict_summary: 'Weak electron density support (RSCC 0.16, 28/37 weak atoms).',
    atom_supports: [],
    diff_peaks: [],
    pose_scores: [],
    contour_2fofc: {
      sigma_level: 1.2,
      color_hex: 0x2563eb,
      label: '2Fo-Fc (1.2σ)',
      edge_coords: [0, 0, 0, 1, 1, 1],
      vertices: [],
      indices: [],
    },
    contour_fofc_pos: null,
    contour_fofc_neg: null,
    compute_ms: 4,
    ...overrides,
  };
}

test('KS-89: dockingConfig mirrors InvalidDensityInput and DensityMapNotFound error codes', () => {
  assert.equal(KiteErrorCode.InvalidDensityInput, 'INVALID_DENSITY_INPUT');
  assert.equal(KiteErrorCode.DensityMapNotFound, 'DENSITY_MAP_NOT_FOUND');
});

test('KS-87 UI: failed recontour (evicted map) rolls slider/label back to last applied 1.2σ and displays explicit alert for 1.9σ', async () => {
  const html = renderDensityStudioCardHtml();
  const { mount, byId } = createMockMount(html);
  const toasts = [];
  const overlayCalls = [];
  let shouldFailRecontour = true;

  const ctrl = createDensityStudioController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    onLoadDensityMap: async (req) => makeReport({ sigma_2fofc: req.sigma_2fofc }),
    onRecontourDensityMap: async (req) => {
      if (shouldFailRecontour) {
        const err = new Error('[DENSITY_MAP_NOT_FOUND] density map evicted from cache');
        err.code = 'DENSITY_MAP_NOT_FOUND';
        throw err;
      }
      return makeReport({ sigma_2fofc: req.sigma_2fofc });
    },
    onToggleDensityOverlay: (rep, opts) => overlayCalls.push({ rep, opts }),
    onToast: (msg, kind) => toasts.push({ msg, kind }),
  });

  const sigma2 = byId.get('density-sigma-2fofc');
  const sigma2Val = byId.get('density-sigma-2fofc-val');
  const warnBox = byId.get('density-recontour-warning');
  assert.ok(warnBox, 'density card must expose #density-recontour-warning alert container');

  // Load initial map at 1.2σ
  sigma2.value = '1.2';
  await byId.get('density-fetch-pdbe-btn').click();
  assert.equal(Number(sigma2.value), 1.2);
  assert.equal(sigma2Val.textContent, '1.2σ');
  assert.equal(warnBox.style.display, 'none');

  // Request 1.9σ after cache eviction -> fails!
  sigma2.value = '1.9';
  await sigma2.dispatchEvent({ type: 'change' });
  await new Promise((r) => setTimeout(r, 20));

  // Slider and label MUST NOT stay silently at 1.9σ while canvas/card remain at 1.2σ
  assert.equal(Number(sigma2.value), 1.2, 'slider must roll back to last applied 1.2σ');
  assert.equal(sigma2Val.textContent, '1.2σ', 'label must roll back to last applied 1.2σ');
  assert.equal(warnBox.style.display, 'block', 'explicit not-applied warning must be visible');
  assert.match(warnBox.textContent, /1\.9σ/);
  assert.match(warnBox.textContent, /1\.2σ/);
  assert.match(warnBox.textContent, /not applied|evicted|reload/i);
  assert.equal(ctrl.getLastReport().sigma_2fofc, 1.2);

  // Subsequent valid recontour clears the warning and updates slider/report to 1.9σ
  shouldFailRecontour = false;
  sigma2.value = '1.9';
  await sigma2.dispatchEvent({ type: 'change' });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(Number(sigma2.value), 1.9);
  assert.equal(sigma2Val.textContent, '1.9σ');
  assert.equal(warnBox.style.display, 'none');
  assert.equal(ctrl.getLastReport().sigma_2fofc, 1.9);
});

test('KS-90: stereo confirm guard blocks ligand swap, engine/Strip-H swap, A->B->A, same-ID re-upload, programmatic edits, and double-clicks', () => {
  const baseSpec = normalizeDockingSpec({
    complex_id: '7ZYS',
    ligand_id: '7ZYS_KNR',
    pipeline: 'dock',
    profile: 'hop',
    grid_box: { center: [10, 20, 30], size: [22, 22, 22], padding_angstrom: 4 },
    prep: { ligand: { strip_explicit_h: true, coordinate_mode: 'preserve_original' } },
  });
  const baseCtx = {
    projectEpoch: 1,
    complexEpoch: 1,
    complexId: '7ZYS',
    receptorRevision: `1:recA:${hashTextFnv1a('ATOM 1 CA ALA A 1')}`,
    workflowMode: 'single',
    ligandRevision: '1|7ZYS_KNR|explicit.sdf',
    selectedLigandIds: ['7ZYS_KNR'],
  };

  const fpBase = computeDockingJobFingerprint(baseSpec, baseCtx);

  // 1) Scenario 1: Ligand swap (7ZYS_KNR -> 5S8I) changes fingerprint & invalidation blocks stale confirm
  const fp5s8i = computeDockingJobFingerprint(
    normalizeDockingSpec({ ...baseSpec, ligand_id: '5S8I_2LY' }),
    { ...baseCtx, ligandRevision: '2|5S8I_2LY|5s8i.sdf' }
  );
  assert.notEqual(fpBase, fp5s8i);
  {
    const ctrl = createStereoConfirmController();
    const armed = ctrl.arm({ jobFingerprint: fpBase, dockRev: 1 });
    // Even WITHOUT calling invalidate() (simulating programmatic DOM mutation with no event),
    // Confirm-time fingerprint comparison MUST reject!
    const v = ctrl.tryConsume({ token: armed.token, currentFingerprint: fp5s8i });
    assert.equal(v.ok, false);
    assert.equal(ctrl.hasPending(), false);
  }

  // 2) Scenario 2: Engine + Strip-H swap (Apex + Strip H ON -> Vina + Strip H OFF)
  const fpVinaNoStrip = computeDockingJobFingerprint(
    normalizeDockingSpec({
      ...baseSpec,
      pipeline: 'vina',
      prep: { ligand: { strip_explicit_h: false, coordinate_mode: 'preserve_original' } },
    }),
    baseCtx
  );
  assert.notEqual(fpBase, fpVinaNoStrip);
  {
    const ctrl = createStereoConfirmController();
    const armed = ctrl.arm({ jobFingerprint: fpBase, dockRev: 2 });
    const inv = ctrl.invalidate('engine pipeline changed to vina');
    assert.equal(inv.wasPending, true);
    const v = ctrl.tryConsume({ token: armed.token, currentFingerprint: fpVinaNoStrip });
    assert.equal(v.ok, false);
  }

  // 3) A -> B -> A: returning to identical settings MUST NOT resurrect invalidated confirmation!
  {
    const ctrl = createStereoConfirmController();
    const armed = ctrl.arm({ jobFingerprint: fpBase, dockRev: 3 });
    ctrl.invalidate('switched ligand to 5S8I');
    ctrl.invalidate('switched ligand back to 7ZYS_KNR');
    const v = ctrl.tryConsume({ token: armed.token, currentFingerprint: fpBase });
    assert.equal(v.ok, false, 'A -> B -> A must require a fresh Run Docking');
  }

  // 4) Same-ID re-upload (identical ligand_id & receptor_id, updated upload sequence / content hash)
  const fpReupload = computeDockingJobFingerprint(baseSpec, {
    ...baseCtx,
    ligandRevision: '2|7ZYS_KNR|explicit_v2.sdf',
  });
  assert.notEqual(fpBase, fpReupload);
  const fpRecReupload = computeDockingJobFingerprint(baseSpec, {
    ...baseCtx,
    receptorRevision: `2:recA:${hashTextFnv1a('ATOM 1 CA GLY A 1')}`,
  });
  assert.notEqual(fpBase, fpRecReupload);

  // 5) Coordinate mode, grid box, workflow mode, and project epoch changes all change fingerprint
  assert.notEqual(
    fpBase,
    computeDockingJobFingerprint(
      normalizeDockingSpec({
        ...baseSpec,
        prep: { ligand: { strip_explicit_h: true, coordinate_mode: 'center_in_grid_box' } },
      }),
      baseCtx
    )
  );
  assert.notEqual(
    fpBase,
    computeDockingJobFingerprint(
      normalizeDockingSpec({
        ...baseSpec,
        grid_box: { center: [11, 20, 30], size: [22, 22, 22], padding_angstrom: 4 },
      }),
      baseCtx
    )
  );
  assert.notEqual(fpBase, computeDockingJobFingerprint(baseSpec, { ...baseCtx, workflowMode: 'batch' }));
  assert.notEqual(fpBase, computeDockingJobFingerprint(baseSpec, { ...baseCtx, projectEpoch: 2 }));

  // 6) Valid unchanged Confirm succeeds ONCE; double-click is rejected!
  {
    const ctrl = createStereoConfirmController();
    const armed = ctrl.arm({ jobFingerprint: fpBase, dockRev: 4 });
    const first = ctrl.tryConsume({ token: armed.token, currentFingerprint: fpBase });
    const second = ctrl.tryConsume({ token: armed.token, currentFingerprint: fpBase });
    assert.equal(first.ok, true);
    assert.equal(second.ok, false, 'double-click must never launch a second job');
  }

  // 7) Stale context callback (e.g. new Run started) blocks confirmation even with matching fingerprint
  {
    const ctrl = createStereoConfirmController();
    const armed = ctrl.arm({ jobFingerprint: fpBase, dockRev: 5 });
    const v = ctrl.tryConsume({
      token: armed.token,
      currentFingerprint: fpBase,
      isContextValid: () => false,
    });
    assert.equal(v.ok, false);
  }
});

test('KS-91: failed and 0-pose batch rows expose accessible error detail and never display phantom Crystal Pose', () => {
  const passingRow = {
    ligand_id: '5S8I_2LY',
    ligand_name: '5S8I_2LY',
    status: 'completed',
    poses: [{ pose_id: 1, affinity_kcal: -7.5 }],
    error: null,
  };
  const failedRow = {
    ligand_id: '7ZYS_KNR',
    ligand_name: '7ZYS_KNR',
    status: 'failed',
    poses: [],
    error: '[STEREO_DEFINING_H_LOSS] Stripping explicit H would remove stereo-defining double-bond H on N1=C9.',
  };
  const zeroPoseRow = {
    ligand_id: 'ZERO_LIG',
    ligand_name: 'ZERO_LIG',
    status: 'completed',
    poses: [],
    error: null,
  };

  assert.equal(isBatchRowPoseAvailable(passingRow), true);
  assert.equal(isBatchRowPoseAvailable(failedRow), false);
  assert.equal(isBatchRowPoseAvailable(zeroPoseRow), false);

  assert.equal(formatBatchRowErrorDetail(passingRow).hasError, false);
  const failedDetail = formatBatchRowErrorDetail(failedRow);
  assert.equal(failedDetail.hasError, true);
  assert.match(failedDetail.title, /7ZYS_KNR/);
  assert.match(failedDetail.title, /Failed/i);
  assert.match(failedDetail.message, /N1=C9/);

  const zeroDetail = formatBatchRowErrorDetail(zeroPoseRow);
  assert.equal(zeroDetail.hasError, true);
  assert.match(zeroDetail.title, /0 poses/i);

  // Pill labels: never show imaginary Crystal Pose on apo receptor or failed batch row!
  const apoFailedPill = resolveMolstarPosePillLabel({
    activePose: null,
    activeBatchRowFailed: { ligand_id: '7ZYS_KNR', ligand_name: '7ZYS_KNR', statusLabel: 'Failed' },
    hasCrystalLigand: false,
  });
  assert.match(apoFailedPill, /No Pose/);
  assert.match(apoFailedPill, /7ZYS_KNR/);
  assert.doesNotMatch(apoFailedPill, /Crystal Pose/);

  const apoCleanPill = resolveMolstarPosePillLabel({
    activePose: null,
    activeBatchRowFailed: null,
    hasCrystalLigand: false,
  });
  assert.equal(apoCleanPill, 'Apo Receptor');

  const holoCleanPill = resolveMolstarPosePillLabel({
    activePose: null,
    activeBatchRowFailed: null,
    hasCrystalLigand: true,
  });
  assert.equal(holoCleanPill, 'Crystal Pose');

  const activePosePill = resolveMolstarPosePillLabel({
    activePose: { pose_id: 1 },
    scoreSummary: { compactPill: 'CNN 0.720' },
    rmsdStr: '',
    activeBatchRowFailed: null,
    hasCrystalLigand: false,
  });
  assert.equal(activePosePill, 'Pose #1 (CNN 0.720)');
});

test('KS-90 & KS-91: workbench, main.js, and studioEngine wire stereo confirm invalidation and failed batch row cleanup', () => {
  const mainSrc = fs.readFileSync(path.join(ROOT, 'apps/shell-tauri/src/main.js'), 'utf8');
  const wbSrc = fs.readFileSync(path.join(ROOT, 'packages/ui/src/workbench.js'), 'utf8');
  const studioSrc = fs.readFileSync(path.join(ROOT, 'packages/studio-pathtracer/src/studioEngine.js'), 'utf8');

  assert.match(mainSrc, /createStereoConfirmController/, 'main.js must bind stereo prompt via stereoConfirmGuard');
  assert.match(mainSrc, /computeDockingJobFingerprint/, 'main.js must verify full live job fingerprint at Confirm time');
  assert.match(mainSrc, /showStereoInvalidatedNotice/, 'main.js must notify user when stale prompt is invalidated');
  assert.match(wbSrc, /onDockingSettingsChange/, 'workbench.js must notify main.js on Tab 1 setting changes');
  assert.match(wbSrc, /id="batch-row-error-detail"/, 'workbench.js must render accessible #batch-row-error-detail');
  assert.match(wbSrc, /resolveMolstarPosePillLabel/, 'workbench.js must use resolveMolstarPosePillLabel for #analyze-pose-badge');
  assert.doesNotMatch(wbSrc, /analyzePoseBadge\.textContent\s*=\s*'Crystal Pose'/, 'workbench.js must not hardcode Crystal Pose on apo/failed receptors');
  assert.match(mainSrc, /activeBatchRowFailed/, 'main.js must track failed/0-pose batch row state cleanly');
  assert.match(mainSrc, /clearDockedLigandPose/, 'main.js must clear Studio docked ligand pose when failed batch row is selected');
  assert.match(studioSrc, /clearDockedLigandPose\(/, 'StudioEngine must implement clearDockedLigandPose');
});
