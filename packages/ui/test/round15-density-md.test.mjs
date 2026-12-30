// SPDX-License-Identifier: Apache-2.0
// Permanent Round 15 Post-Beta Regression Suite covering KS-79, KS-83, KS-84, KS-85, KS-86,
// Empty-Layer Density Usability, and Claude C-05 JS Metal List Consistency.
//
// NOTE: Uses a zero-dependency [MOCK] DOM stub to exercise real resolveProjectMdRestorePlan,
// createDensityStudioController, renderDensityStudioCardHtml, renderDensityReportHtml,
// and formatDensity2dp.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { readShellMainAllSources } from './testSourceHelper.mjs';
import { resolveProjectMdRestorePlan } from '../../bridge/src/projectRestore.js';
import {
  formatDensity2dp,
  renderDensityStudioCardHtml,
  renderDensityReportHtml,
  createDensityStudioController,
} from '../src/panels/densityStudioPanel.js';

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
        if (this.tagName === 'INPUT' && attrMap.get('type') === 'checkbox') {
          this.checked = !this.checked;
          await this.dispatchEvent({ type: 'change' });
          return;
        }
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

function makeDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeReport(overrides = {}) {
  return {
    complex_id: '2HYY',
    map_key: 'local:sha256:test',
    map_source: 'Local CCP4 / MRC Map (qa14.mrc)',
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
    sigma_2fofc: 1.0,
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
    atom_supports: [
      {
        atom_name: 'C14',
        elem: 'C',
        coords: [15.3, 14.0, 18.0],
        covered: true,
        sigma_2fofc: 1.55,
        sigma_fofc: 0.0,
        local_rscc: 0.45,
        edia_score: 0.72,
        status: 'strong',
      },
    ],
    diff_peaks: [],
    pose_scores: [
      {
        pose_rank: 0,
        label: 'Crystal STI',
        score_kcal_mol: null,
        scoring_status: 'scored',
        scoring_reason: null,
        covered_atom_count: 37,
        valid_sample_count: 1400,
        rscc: 0.155,
        rsr: 0.977,
        mean_sigma_2fofc: 0.12,
        min_atom_sigma: -0.9,
        unsupported_atom_count: 28,
        negative_diff_atoms: 0,
        verdict: 'poor',
      },
      {
        pose_rank: 1,
        label: 'Pose #1',
        score_kcal_mol: -11.2,
        scoring_status: 'scored',
        scoring_reason: null,
        covered_atom_count: 37,
        valid_sample_count: 1400,
        rscc: 0.182,
        rsr: 0.955,
        mean_sigma_2fofc: 0.2,
        min_atom_sigma: -0.8,
        unsupported_atom_count: 28,
        negative_diff_atoms: 0,
        verdict: 'poor',
      },
    ],
    contour_2fofc: {
      sigma_level: 1.0,
      color_hex: 0x2563eb,
      label: '2Fo-Fc (1.0σ)',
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

// ============================================================================
// KS-79: Project-open MD restore plan & permanent receptor preservation
// ============================================================================

test('KS-79: resolveProjectMdRestorePlan handles 0/1/multi MD sessions, passive vs active, mismatched IDs, and frame clamping', () => {
  const s1 = { session_id: 'md_pbc_1', frame_count: 26 };
  const s2 = { session_id: 'md_ca1_2', frame_count: 1001 };

  // 0 MD sessions
  const p0 = resolveProjectMdRestorePlan({ active_tab: 'analyze', active_complex: 'FEPDB' }, [], 'analyze');
  assert.equal(p0.shouldAttachMd, false);
  assert.equal(p0.activateView, false);

  // Legacy Fe15.kiteproj (docking tab + FEPDB + background MD session, no md_view_active field) -> PASSIVE!
  const pFeDock = resolveProjectMdRestorePlan(
    { active_tab: 'docking', active_complex: 'FEPDB', active_md_session_id: 'md_pbc_1' },
    [s1],
    'docking'
  );
  assert.equal(pFeDock.shouldAttachMd, true);
  assert.equal(pFeDock.targetSession.session_id, 'md_pbc_1');
  assert.equal(pFeDock.activateView, false, 'KS-79: docking tab MUST keep MD passive');

  // Legacy Passive15.kiteproj (analyze tab + permanent FEPDB + background MD, no md_view_active) -> PASSIVE!
  const pPassiveLegacy = resolveProjectMdRestorePlan(
    { active_tab: 'analyze', active_complex: 'FEPDB', active_md_session_id: null },
    [s1],
    'analyze'
  );
  assert.equal(pPassiveLegacy.shouldAttachMd, true);
  assert.equal(pPassiveLegacy.activateView, false, 'KS-79: legacy analyze + permanent complex MUST NOT hijack with MD');

  const pPassiveLegacyWithId = resolveProjectMdRestorePlan(
    { active_tab: 'analyze', active_complex: 'FEPDB', active_md_session_id: 'md_pbc_1' },
    [s1],
    'analyze'
  );
  assert.equal(pPassiveLegacyWithId.activateView, false, 'KS-79: legacy analyze + permanent FEPDB defaults to passive');

  // Explicit md_view_active: false on analyze & studio -> PASSIVE
  for (const tab of ['analyze', 'studio']) {
    const pExpFalse = resolveProjectMdRestorePlan(
      { active_tab: tab, active_complex: 'FEPDB', active_md_session_id: 'md_pbc_1', md_view_active: false, active_md_frame_index: 12 },
      [s1],
      tab
    );
    assert.equal(pExpFalse.activateView, false, `explicit md_view_active=false on ${tab} must stay passive`);
    assert.equal(pExpFalse.initialFrameIndex, 12);
  }

  // Explicit md_view_active: true on analyze / studio with non-zero frame -> ACTIVE + exact frame!
  for (const tab of ['analyze', 'studio']) {
    const pExpTrue = resolveProjectMdRestorePlan(
      { active_tab: tab, active_complex: 'FEPDB', active_md_session_id: 'md_ca1_2', md_view_active: true, active_md_frame_index: 255 },
      [s1, s2],
      tab
    );
    assert.equal(pExpTrue.activateView, true, `explicit md_view_active=true on ${tab} must activate MD`);
    assert.equal(pExpTrue.targetSession.session_id, 'md_ca1_2');
    assert.equal(pExpTrue.initialFrameIndex, 255);
  }

  // Tab 4 (md) ALWAYS activates matching MD session and preserves clamped non-zero frame
  const pMdTab = resolveProjectMdRestorePlan(
    { active_tab: 'md', active_complex: 'FEPDB', active_md_session_id: 'md_pbc_1', active_md_frame_index: 999 },
    [s1, s2],
    'md'
  );
  assert.equal(pMdTab.activateView, true);
  assert.equal(pMdTab.targetSession.session_id, 'md_pbc_1');
  assert.equal(pMdTab.initialFrameIndex, 25, 'frame index clamped to frame_count - 1');

  // Explicit mismatched active_md_session_id -> passive fallback, allowReportAttach = false, frame = 0!
  const pMismatch = resolveProjectMdRestorePlan(
    { active_tab: 'analyze', active_complex: 'FEPDB', active_md_session_id: 'md_missing_999', md_view_active: true, active_md_frame_index: 10 },
    [s1],
    'analyze'
  );
  assert.equal(pMismatch.explicitIdMismatch, true);
  assert.equal(pMismatch.activateView, false);
  assert.equal(pMismatch.allowReportAttach, false);
  assert.equal(pMismatch.initialFrameIndex, 0);

  // Affinity tab NEVER activates ephemeral MD preview even if md_view_active=true
  const pAff = resolveProjectMdRestorePlan(
    { active_tab: 'affinity', active_complex: '2HYY', active_md_session_id: 'md_pbc_1', md_view_active: true },
    [s1],
    'affinity'
  );
  assert.equal(pAff.activateView, false);

  // Verify main.js wires collectProjectBookmark, resolveProjectMdRestorePlan, and guarded seekMdFrame
  const mainSrc = readShellMainAllSources();
  assert.match(mainSrc, /md_view_active:\s*hasMd\s*\?\s*Boolean\((?:\$c\.)?mdActiveViewMode\)\s*:\s*null/);
  assert.match(mainSrc, /active_md_frame_index:\s*hasMd\s*\?/);
  assert.match(mainSrc, /(?:\$c\.)?resolveProjectMdRestorePlan\(bookmark,\s*resp\.restored_md_sessions,\s*targetTab\)/);
  assert.match(mainSrc, /resp\.active_md_report\.session_id === mdPlan\.targetSession\.session_id/);
  assert.match(mainSrc, /!uiOnly &&\s*(?:\$c\.)?mdActiveViewMode &&\s*(?:\$c\.)?molstarInitialized &&\s*(?:\$c\.)?molstarShowingMd/);
});

// ============================================================================
// KS-86: Unified decimal half-away-from-zero rounding across KPI, table, badge, toast
// ============================================================================

test('KS-86: formatDensity2dp and Density Studio UI round boundary values consistently (0.155 -> 0.16)', async () => {
  assert.equal(formatDensity2dp(0.155), '0.16');
  assert.equal(formatDensity2dp(-0.155), '-0.16');
  assert.equal(formatDensity2dp(0.145), '0.15');
  assert.equal(formatDensity2dp(0.154), '0.15');
  assert.equal(formatDensity2dp(0.156), '0.16');
  assert.equal(formatDensity2dp(-0.004), '0.00');
  assert.equal(formatDensity2dp(0), '0.00');
  assert.equal(formatDensity2dp(null), 'N/A');
  assert.equal(formatDensity2dp(undefined), 'N/A');
  assert.equal(formatDensity2dp(Number.NaN), 'N/A');
  assert.equal(formatDensity2dp(Number.POSITIVE_INFINITY), 'N/A');

  const html = renderDensityStudioCardHtml();
  const { mount, byId } = createMockMount(html);
  const toasts = [];
  createDensityStudioController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getCandidatePoses: () => [],
    onLoadDensityMap: async () => makeReport({ ligand_rscc: 0.155 }),
    onRecontourDensityMap: async () => makeReport({ ligand_rscc: 0.155 }),
    onToggleDensityOverlay: () => {},
    onToast: (msg) => toasts.push(msg),
  });

  await byId.get('density-fetch-pdbe-btn').click();
  assert.equal(byId.get('density-status-badge').textContent, 'RSCC 0.16 · Poor');
  assert.match(toasts.at(-1), /RSCC 0\.16/);
  const bodyHtml = byId.get('density-results-body').innerHTML;
  assert.match(bodyHtml, />0\.16</, 'KPI & table must display 0.16');
  assert.doesNotMatch(bodyHtml, />0\.15</, 'KS-86: must never display mismatched 0.15 for 0.155');
});

// ============================================================================
// KS-83 & KS-84: Honest Unscorable (out-of-bounds/flat) and Apo Not-Applicable UI
// ============================================================================

test('KS-83 & KS-84: Unscorable maps and apo receptors render N/A and honest badges, never fake 0.00/1.00/Good/Poor', async () => {
  const html = renderDensityStudioCardHtml();
  const { mount, byId } = createMockMount(html);
  const toasts = [];
  let nextReport = null;

  createDensityStudioController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getCandidatePoses: () => [],
    onLoadDensityMap: async () => nextReport,
    onRecontourDensityMap: async () => nextReport,
    onToggleDensityOverlay: () => {},
    onToast: (msg) => toasts.push(msg),
  });

  // 1) KS-83: Out-of-bounds / flat map -> unscorable, null metrics -> N/A
  nextReport = makeReport({
    scoring_status: 'unscorable',
    scoring_reason: 'out_of_bounds',
    scoring_message: 'Ligand lies outside map bounds (0/37 atoms covered).',
    verdict: 'unscorable',
    verdict_summary: 'Unscorable: ligand lies outside map bounds (0/37 atoms covered).',
    ligand_rscc: null,
    ligand_rsr: null,
    mean_edia: null,
    mean_sigma_2fofc: null,
    min_sigma_2fofc: null,
    unsupported_atom_count: null,
    covered_atom_count: 0,
    valid_sample_count: 0,
    contour_2fofc: { sigma_level: 1.0, color_hex: 0x2563eb, label: '2Fo-Fc', edge_coords: [], vertices: [], indices: [] },
    atom_supports: [
      { atom_name: 'C1', elem: 'C', coords: [1, 2, 3], covered: false, sigma_2fofc: null, sigma_fofc: null, local_rscc: null, edia_score: null, status: 'out_of_bounds' },
    ],
    pose_scores: [
      { pose_rank: 0, label: 'Crystal STI', score_kcal_mol: null, scoring_status: 'unscorable', scoring_reason: 'out_of_bounds', covered_atom_count: 0, valid_sample_count: 0, rscc: null, rsr: null, mean_sigma_2fofc: null, min_atom_sigma: null, unsupported_atom_count: null, negative_diff_atoms: 0, verdict: 'unscorable' },
      { pose_rank: 1, label: 'Pose #1', score_kcal_mol: -10.0, scoring_status: 'scored', scoring_reason: null, covered_atom_count: 37, valid_sample_count: 1400, rscc: 0.72, rsr: 0.25, mean_sigma_2fofc: 1.35, min_atom_sigma: 0.4, unsupported_atom_count: 0, negative_diff_atoms: 0, verdict: 'good' },
    ],
  });
  await byId.get('density-fetch-pdbe-btn').click();
  assert.equal(byId.get('density-status-badge').textContent, 'Unscorable');
  const unscorableHtml = byId.get('density-results-body').innerHTML;
  assert.match(unscorableHtml, /Unscorable/);
  assert.match(unscorableHtml, /Coverage 0\/37 atoms \(0 samples\)/);
  assert.doesNotMatch(unscorableHtml, />37\/37</, 'KS-83: must never show fake 37/37 weak atoms');
  assert.doesNotMatch(unscorableHtml, />0\.00</, 'KS-83: must never coerce null RSCC to 0.00');
  assert.match(unscorableHtml, />N\/A</, 'KS-83: null KPIs must show N/A');
  assert.match(unscorableHtml, />0\.72</, 'mixed candidate pose scored value still rendered');

  // 2) KS-84: Apo receptor with valid varying map -> not_applicable, null metrics -> N/A
  nextReport = makeReport({
    complex_id: 'TURNP',
    scoring_status: 'not_applicable',
    scoring_reason: 'no_active_ligand',
    scoring_message: 'Map loaded for apo receptor (no active ligand to score).',
    target_label: 'Apo Receptor (No Ligand)',
    verdict: 'not_applicable',
    verdict_summary: 'Map loaded for apo receptor (no active ligand to score).',
    ligand_rscc: null,
    ligand_rsr: null,
    mean_edia: null,
    mean_sigma_2fofc: null,
    min_sigma_2fofc: null,
    unsupported_atom_count: null,
    total_heavy_atoms: 0,
    covered_atom_count: 0,
    valid_sample_count: 0,
    atom_supports: [],
    pose_scores: [],
  });
  await byId.get('density-fetch-pdbe-btn').click();
  assert.equal(byId.get('density-status-badge').textContent, 'Map Loaded · Apo (N/A)');
  const apoHtml = byId.get('density-results-body').innerHTML;
  assert.match(apoHtml, /Not Applicable/);
  assert.doesNotMatch(apoHtml, />Good</, 'KS-84: apo receptor must NEVER show Good verdict');
  assert.doesNotMatch(apoHtml, />0\/0</, 'KS-84: apo receptor must NEVER show 0/0 weak atoms');
  assert.doesNotMatch(apoHtml, />1\.00</, 'KS-84: apo receptor must NEVER show fake RSR 1.00');
});

// ============================================================================
// KS-85: In-flight slider coalescing, reconciliation, out-of-order & error safety
// ============================================================================

test('KS-85: slider moved during Loading map reconciles immediately, discards out-of-order recontours, and respects errors/reset/Hide 3D', async () => {
  const html = renderDensityStudioCardHtml();
  const { mount, byId } = createMockMount(html);
  const recontourCalls = [];
  const overlayCalls = [];
  let loadImpl;
  let recontourImpl;

  const ctrl = createDensityStudioController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getCandidatePoses: () => [],
    onLoadDensityMap: (req) => loadImpl(req),
    onRecontourDensityMap: (req) => {
      recontourCalls.push({ sigma2: req.sigma_2fofc, sigmaDiff: req.sigma_fofc });
      return recontourImpl(req);
    },
    onToggleDensityOverlay: (report, opts) => {
      overlayCalls.push({ hasReport: Boolean(report), sigma2: report?.sigma_2fofc ?? null, sigmaDiff: report?.sigma_fofc ?? null, opts });
    },
    onToast: () => {},
  });

  const fetchBtn = byId.get('density-fetch-pdbe-btn');
  const uploadBtn = byId.get('density-upload-btn');
  const sigma2 = byId.get('density-sigma-2fofc');
  const sigmaDiff = byId.get('density-sigma-fofc');
  const clearBtn = byId.get('density-clear-3d-btn');
  const badge = byId.get('density-status-badge');

  // Case A: Move 2Fo-Fc & Fo-Fc sliders during in-flight paired load (1.0->1.8, 3.0->3.8) -> reconciles immediately!
  const loadDefA = makeDeferred();
  const recDefA = makeDeferred();
  loadImpl = () => loadDefA.promise;
  recontourImpl = () => recDefA.promise;

  sigma2.value = '1.0';
  sigmaDiff.value = '3.0';
  const loadPromiseA = fetchBtn.click();
  assert.equal(badge.textContent, 'Loading map…');
  assert.equal(fetchBtn.disabled, true);

  // User drags both sliders while load is still in flight
  sigma2.value = '1.8';
  await sigma2.dispatchEvent('input');
  sigmaDiff.value = '3.8';
  await sigmaDiff.dispatchEvent('input');
  assert.equal(recontourCalls.length, 0, 'must not call recontour before load returns map_key');

  // Load resolves at old 1.0/3.0 -> controller re-enables buttons AND fires reconciled recontour at 1.8/3.8!
  loadDefA.resolve(makeReport({ sigma_2fofc: 1.0, sigma_fofc: 3.0, has_diff_map: true }));
  await loadPromiseA;
  assert.equal(fetchBtn.disabled, false, 'KS-85: fetchBtn must re-enable even when reconciled recontour triggers');
  assert.equal(uploadBtn.disabled, false, 'KS-85: uploadBtn must re-enable even when reconciled recontour triggers');
  assert.equal(recontourCalls.length, 1, 'KS-85: reconciled recontour must fire immediately');
  assert.equal(recontourCalls[0].sigma2, 1.8);
  assert.equal(recontourCalls[0].sigmaDiff, 3.8);

  recDefA.resolve(makeReport({ sigma_2fofc: 1.8, sigma_fofc: 3.8, has_diff_map: true }));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ctrl.getLastReport().sigma_2fofc, 1.8);
  assert.equal(ctrl.getLastReport().sigma_fofc, 3.8);
  assert.equal(overlayCalls.at(-1).sigma2, 1.8);

  // Case B: Out-of-order recontour responses (1.4 starts first, 2.2 starts second; 2.2 resolves first, then 1.4 late)
  const recSlow14 = makeDeferred();
  const recFast22 = makeDeferred();
  let recIdx = 0;
  recontourImpl = () => (++recIdx === 1 ? recSlow14.promise : recFast22.promise);

  sigma2.value = '1.4';
  await sigma2.dispatchEvent('input');
  await new Promise((r) => setTimeout(r, 110)); // fires 1.4
  sigma2.value = '2.2';
  await sigma2.dispatchEvent('input');
  await new Promise((r) => setTimeout(r, 110)); // fires 2.2

  recFast22.resolve(makeReport({ sigma_2fofc: 2.2, sigma_fofc: 3.8, has_diff_map: true }));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ctrl.getLastReport().sigma_2fofc, 2.2);

  recSlow14.resolve(makeReport({ sigma_2fofc: 1.4, sigma_fofc: 3.8, has_diff_map: true }));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(ctrl.getLastReport().sigma_2fofc, 2.2, 'late out-of-order 1.4σ response MUST be discarded');
  assert.equal(overlayCalls.at(-1).sigma2, 2.2);

  // Case C: Move slider back to original value during load (1.0 -> 1.8 -> 1.0) -> NO redundant recontour!
  const callsBeforeC = recontourCalls.length;
  const loadDefC = makeDeferred();
  loadImpl = () => loadDefC.promise;
  sigma2.value = '1.0';
  sigmaDiff.value = '3.0';
  const loadPromiseC = fetchBtn.click();
  sigma2.value = '1.8';
  await sigma2.dispatchEvent('input');
  sigma2.value = '1.0';
  await sigma2.dispatchEvent('input');
  loadDefC.resolve(makeReport({ sigma_2fofc: 1.0, sigma_fofc: 3.0, has_diff_map: false }));
  await loadPromiseC;
  assert.equal(recontourCalls.length, callsBeforeC, 'returning slider to requested sigma must not trigger redundant recontour');

  // Case D: Move slider during load that FAILS -> ZERO recontour calls, Error state intact!
  const callsBeforeD = recontourCalls.length;
  const loadDefD = makeDeferred();
  loadImpl = () => loadDefD.promise;
  const loadPromiseD = fetchBtn.click();
  sigma2.value = '2.4';
  await sigma2.dispatchEvent('input');
  loadDefD.reject(new Error('network failure'));
  await loadPromiseD;
  assert.equal(recontourCalls.length, callsBeforeD, 'failed load must clear pending contour without recontouring');
  assert.equal(badge.textContent, 'Error');

  // Case E: Hide 3D clicked while reconciled recontour is in flight -> stays Hidden (KS-77)!
  const loadDefE = makeDeferred();
  const recDefE = makeDeferred();
  loadImpl = () => loadDefE.promise;
  recontourImpl = () => recDefE.promise;
  sigma2.value = '1.0';
  const loadPromiseE = fetchBtn.click();
  sigma2.value = '1.9';
  await sigma2.dispatchEvent('input');
  loadDefE.resolve(makeReport({ sigma_2fofc: 1.0 }));
  await loadPromiseE;
  await clearBtn.click(); // Hide 3D while 1.9σ reconciled recontour is still in flight
  assert.equal(badge.textContent, 'Hidden');
  const overlaysAtHide = overlayCalls.length;
  recDefE.resolve(makeReport({ sigma_2fofc: 1.9 }));
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(overlayCalls.length, overlaysAtHide, 'KS-77 + KS-85: reconciled recontour must never resurrect hidden 3D overlay');
  assert.equal(badge.textContent, 'Hidden');
  assert.equal(ctrl.getLastReport().sigma_2fofc, 1.9);

  // Case F: reset() during in-flight load discards late response & pending contour
  const callsBeforeF = recontourCalls.length;
  const loadDefF = makeDeferred();
  loadImpl = () => loadDefF.promise;
  const loadPromiseF = fetchBtn.click();
  sigma2.value = '2.5';
  await sigma2.dispatchEvent('input');
  ctrl.reset();
  loadDefF.resolve(makeReport({ sigma_2fofc: 1.0 }));
  await loadPromiseF;
  assert.equal(recontourCalls.length, callsBeforeF);
  assert.equal(ctrl.getLastReport(), null);
  assert.equal(badge.textContent, 'Ready');
});

// ============================================================================
// Section 10: Empty-Layer Usability vs Real Paired Diff Positive Control
// ============================================================================

test('Section 10: empty diff/peaks layers are explicitly disabled/annotated while real diff maps stay toggleable', async () => {
  const html = renderDensityStudioCardHtml();
  const { mount, byId } = createMockMount(html);
  let nextReport = null;

  createDensityStudioController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getCandidatePoses: () => [],
    onLoadDensityMap: async () => nextReport,
    onRecontourDensityMap: async () => nextReport,
    onToggleDensityOverlay: () => {},
    onToast: () => {},
  });

  const fetchBtn = byId.get('density-fetch-pdbe-btn');
  const cb2 = byId.get('density-show-2fofc');
  const cbDiff = byId.get('density-show-fofc');
  const cbPeaks = byId.get('density-show-peaks');
  const txtDiff = byId.get('density-show-fofc-text');
  const txtPeaks = byId.get('density-show-peaks-text');
  const badge = byId.get('density-status-badge');

  // 1) Single 2Fo-Fc map -> ±Fo-Fc and Peaks disabled with honest hints; unchecking 2Fo-Fc shows 0 layers shown (filtered)
  nextReport = makeReport({ has_diff_map: false, diff_peaks: [] });
  await fetchBtn.click();
  assert.equal(cbDiff.disabled, true, '±Fo-Fc must disable when no diff map is loaded');
  assert.equal(cbPeaks.disabled, true, 'Peaks must disable when 0 diff peaks exist');
  assert.match(txtDiff.textContent, /none/);
  assert.match(txtPeaks.textContent, /\(0\)/);
  await cb2.click(); // uncheck 2Fo-Fc
  assert.equal(badge.textContent, '0 layers shown (filtered)', 'must not keep RSCC badge when 0 layers are enabled');
  await cb2.click(); // re-check 2Fo-Fc
  assert.equal(badge.textContent, 'RSCC 0.16 · Poor');

  // 2) Real paired 2Fo-Fc + Fo-Fc positive control -> ±Fo-Fc & Peaks enabled!
  nextReport = makeReport({
    has_diff_map: true,
    contour_fofc_pos: { sigma_level: 3.0, color_hex: 0x16a34a, label: '+Fo-Fc', edge_coords: [0, 0, 0, 2, 2, 2], vertices: [], indices: [] },
    diff_peaks: [{ kind: 'positive_unmodeled', sigma: 3.6, coords: [1, 1, 1], nearest_label: 'C14', distance_angstrom: 1.8 }],
  });
  await fetchBtn.click();
  assert.equal(cbDiff.disabled, false, '±Fo-Fc must enable when diff map is loaded');
  assert.equal(cbPeaks.disabled, false, 'Peaks must enable when diff peaks exist');
  assert.equal(txtPeaks.textContent, 'Peaks (1)');
  await cb2.click(); // uncheck 2Fo-Fc -> ±Fo-Fc + Peaks still have real data!
  assert.equal(badge.textContent, 'RSCC 0.16 · Poor');

  // 3) Paired map where Fo-Fc has no triangles above threshold (empty diff contour) & 0 peaks, with 2Fo-Fc unchecked -> No data in selected layer
  nextReport = makeReport({
    has_diff_map: true,
    contour_fofc_pos: { sigma_level: 5.0, color_hex: 0x16a34a, label: '+Fo-Fc', edge_coords: [], vertices: [], indices: [] },
    contour_fofc_neg: { sigma_level: -5.0, color_hex: 0xdc2626, label: '-Fo-Fc', edge_coords: [], vertices: [], indices: [] },
    diff_peaks: [],
  });
  await fetchBtn.click();
  assert.equal(cbDiff.disabled, false);
  assert.equal(cb2.checked, false);
  assert.equal(badge.textContent, 'No data in selected layer');
});

// ============================================================================
// Claude C-05: JS metal list parity across Mol*, Studio, Bridge, 2D Diagram
// ============================================================================

test('C-05: JS viewer/studio/bridge/diagram2d metal lists uniformly include CO, NI, and CD', () => {
  const files = [
    ['../../viewer-molstar/src/molstarViewer.js', /METAL_RESIDUES\s*=\s*new Set\([^\)]*'CO'[^\)]*'NI'[^\)]*'CD'/],
    ['../../studio-pathtracer/src/molMeta.js', /METAL_ELEMENTS\s*=\s*new Set\([\s\S]*?'CO'[\s\S]*?'NI'[\s\S]*?'CD'/],
    ['../../bridge/src/bridgeUtils.js', /METAL_COFACTORS\s*=\s*new Set\([^\)]*'CO'[^\)]*'NI'[^\)]*'CD'/],
    ['../src/diagram2d.js', /e === 'CO' \|\| e === 'NI' \|\| e === 'CD'/],
  ];
  for (const [rel, re] of files) {
    const src = fs.readFileSync(new URL(rel, import.meta.url), 'utf8');
    assert.match(src, re, `C-05: expected unified CO/NI/CD metal coverage in ${rel}`);
  }
});
