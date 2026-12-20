// SPDX-License-Identifier: Apache-2.0
// Permanent Round 12 Post-Beta Regression Suite covering KS-62, KS-63, KS-64, KS-65:
// - KS-62: Pose / run / ligand / complex / MD transitions invalidate HydroSite report, suggestions & 3D overlay;
//          out-of-order delayed responses and late errors never overwrite a newer pose or unlock its busy state.
// - KS-63: Invalid/empty/out-of-range radius and temperature inputs are blocked in UI (click + Enter),
//          mark every offending field with aria-invalid + clear range/unit errors, clear stale results, and
//          allow clean recovery on valid inputs (including inclusive bounds 4.0..10.0 A and 250..350 K).
// - KS-64: Editing radius or temperature (valid->valid, valid->empty->valid, change-and-revert, mid-flight edit)
//          immediately invalidates displayed HydroSite results & 3D overlay without auto-running compute.
// - KS-65: Hide 3D / Show 3D state is tracked explicitly; toggling Unhappy/Happy/Neutral filters while hidden
//          never resurrects 3D spheres or desynchronizes the Hidden badge; all-filters-off reports honest badge;
//          stale/cleared reports never emit sites to Mol*.
//
// NOTE: Uses an explicit [MOCK] DOM stub (zero external dependencies) to exercise real createHydrositeController,
// renderHydrositeCardHtml, renderHydrositeReportHtml, and real workbench resetAllAnalysisPanels integration.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  renderHydrositeCardHtml,
  renderHydrositeReportHtml,
  createHydrositeController,
} from '../src/panels/hydrositePanel.js';

function createInteractiveMockMount(html) {
  const byId = new Map();

  function makeEl(id, tag, attrs = {}) {
    const listeners = new Map();
    const attrMap = new Map(Object.entries(attrs));
    const el = {
      id,
      tagName: tag.toUpperCase(),
      value: attrs.value ?? '',
      textContent: '',
      _innerHTML: '',
      className: attrs.class ?? '',
      disabled: 'disabled' in attrs,
      checked: 'checked' in attrs,
      dataset: {},
      style: {},
      get validity() {
        if (this.tagName === 'INPUT' && attrMap.get('type') === 'number') {
          const raw = String(this.value ?? '').trim();
          const required = attrMap.has('required');
          if (raw === '') {
            return { valid: !required, valueMissing: required, badInput: false, rangeUnderflow: false, rangeOverflow: false };
          }
          const num = Number(raw);
          if (!Number.isFinite(num)) {
            return { valid: false, valueMissing: false, badInput: true, rangeUnderflow: false, rangeOverflow: false };
          }
          const min = attrMap.has('min') ? Number(attrMap.get('min')) : -Infinity;
          const max = attrMap.has('max') ? Number(attrMap.get('max')) : Infinity;
          const under = num < min;
          const over = num > max;
          return { valid: !under && !over, valueMissing: false, badInput: false, rangeUnderflow: under, rangeOverflow: over };
        }
        return { valid: true };
      },
      classList: {
        _set: new Set(String(attrs.class ?? '').split(/\s+/).filter(Boolean)),
        add(...cls) { cls.forEach((c) => this._set.add(c)); },
        remove(...cls) { cls.forEach((c) => this._set.delete(c)); },
        toggle(c, force) {
          const on = force === undefined ? !this._set.has(c) : Boolean(force);
          if (on) this._set.add(c);
          else this._set.delete(c);
        },
        contains(c) { return this._set.has(c); },
      },
      setAttribute(k, v) { attrMap.set(k, String(v)); },
      getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
      removeAttribute(k) { attrMap.delete(k); },
      hasAttribute(k) { return attrMap.has(k); },
      addEventListener(type, fn) {
        if (!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener(type, fn) {
        const arr = listeners.get(type);
        if (!arr) return;
        const idx = arr.indexOf(fn);
        if (idx >= 0) arr.splice(idx, 1);
      },
      listenerCount(type) {
        return (listeners.get(type) || []).length;
      },
      async dispatchEvent(ev) {
        const type = typeof ev === 'string' ? ev : ev.type;
        const eventObj = typeof ev === 'string' ? { type, target: this, preventDefault() {} } : { target: this, preventDefault() {}, ...ev };
        const arr = [...(listeners.get(type) || [])];
        for (const fn of arr) {
          await fn.call(this, eventObj);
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
      querySelector() { return null; },
      querySelectorAll() { return []; },
      get innerHTML() { return this._innerHTML; },
      set innerHTML(v) { this._innerHTML = String(v ?? ''); },
    };
    return el;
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

function makeDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeReport({
  complexId = '2HYY',
  mode = 'crystal_probe_grid',
  radius = 6.5,
  temp = 300,
  unhappy = 16,
  happy = 7,
  neutral = 1,
  displacedUnhappy = 13,
  openUnhappy = 3,
  tip = 'Grow from C11 (3.0 A) -> displace W3',
} = {}) {
  const sites = [];
  for (let i = 0; i < unhappy; i++) {
    sites.push({
      site_id: `W${sites.length + 1}`,
      rank: sites.length + 1,
      coords: [1 + i, 2, 3],
      radius: 0.85,
      occupancy: 0.8,
      is_thermodynamic_estimate: mode === 'md_gist',
      site_score: 0.65,
      delta_g_kcal_mol: mode === 'md_gist' ? 2.4 : 0.0,
      delta_h_kcal_mol: mode === 'md_gist' ? 1.2 : 0.0,
      minus_t_delta_s_kcal_mol: mode === 'md_gist' ? 1.2 : 0.0,
      hbond_partners: [],
      hydrophobic_enclosure: 0.72,
      classification: 'unhappy_displaceable',
      is_crystal_water: false,
      displaced_by_ligand: i < displacedUnhappy,
    });
  }
  for (let i = 0; i < happy; i++) {
    sites.push({
      site_id: `W${sites.length + 1}`,
      rank: sites.length + 1,
      coords: [10 + i, 2, 3],
      radius: 0.82,
      occupancy: 0.9,
      is_thermodynamic_estimate: mode === 'md_gist',
      site_score: -0.55,
      delta_g_kcal_mol: mode === 'md_gist' ? -2.2 : 0.0,
      delta_h_kcal_mol: mode === 'md_gist' ? -3.0 : 0.0,
      minus_t_delta_s_kcal_mol: mode === 'md_gist' ? 0.8 : 0.0,
      hbond_partners: ['A:MET318'],
      hydrophobic_enclosure: 0.25,
      classification: 'happy_structural',
      is_crystal_water: i === 0,
      displaced_by_ligand: false,
    });
  }
  for (let i = 0; i < neutral; i++) {
    sites.push({
      site_id: `W${sites.length + 1}`,
      rank: sites.length + 1,
      coords: [20 + i, 2, 3],
      radius: 0.8,
      occupancy: 0.5,
      is_thermodynamic_estimate: mode === 'md_gist',
      site_score: 0.1,
      delta_g_kcal_mol: 0.0,
      delta_h_kcal_mol: 0.0,
      minus_t_delta_s_kcal_mol: 0.0,
      hbond_partners: [],
      hydrophobic_enclosure: 0.4,
      classification: 'neutral',
      is_crystal_water: false,
      displaced_by_ligand: false,
    });
  }
  return {
    complex_id: complexId,
    mode,
    is_thermodynamic_estimate: mode === 'md_gist',
    score_units: mode === 'md_gist' ? 'kcal/mol (MD-GIST ensemble estimate, Beta)' : 'unitless static hydration frustration score [-1, +1] (Beta)',
    scientific_disclaimer: '',
    frames_analyzed: mode === 'md_gist' ? 60 : 1,
    waters_sampled: mode === 'md_gist' ? 1200 : 1,
    crystal_waters_found: 1,
    grid_spacing_angstrom: 0.75,
    pocket_radius_angstrom: radius,
    temperature_k: temp,
    unhappy_count: unhappy,
    happy_count: happy,
    neutral_count: neutral,
    displaced_unhappy_count: displacedUnhappy,
    open_unhappy_count: openUnhappy,
    displaced_gain_kcal_mol: 0,
    remaining_opportunity_kcal_mol: 0,
    sites,
    top_rgroup_opportunities: [tip],
    compute_ms: 6,
  };
}

test('KS-62: pose switch & out-of-order delayed responses/errors never contaminate newer pose or unlock busy state', async () => {
  const html = renderHydrositeCardHtml();
  const { mount, byId } = createInteractiveMockMount(html);
  const overlayCalls = [];
  const analyzeCalls = [];

  const pose1First = makeDeferred();
  const pose9Def = makeDeferred();
  const pose1LateErr = makeDeferred();
  const pose1Retry = makeDeferred();
  const queue = [pose1First, pose9Def, pose1LateErr, pose1Retry];

  const ctrl = createHydrositeController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getMdSessionId: () => null,
    onAnalyzeHydrosite: (req) => {
      analyzeCalls.push(req);
      return queue.shift().promise;
    },
    onToggleHydrositeOverlay: (sites, opts) => {
      overlayCalls.push({ count: sites.length, opts });
    },
    onToast: () => {},
  });

  const runBtn = byId.get('hydrosite-run-btn');
  const badge = byId.get('hydrosite-status-badge');
  const body = byId.get('hydrosite-results-body');
  const showNeutral = byId.get('hydrosite-show-neutral');

  // 1) Start Pose 1 request (stays pending)
  const p1Click = runBtn.click();
  assert.equal(runBtn.disabled, true);

  // 2) Switch to Pose 9 -> reset() invalidates Pose 1
  ctrl.reset({ reason: 'pose_changed' });
  assert.equal(runBtn.disabled, false);
  assert.equal(ctrl.getLastReport(), null);
  assert.equal(overlayCalls.at(-1).count, 0);

  // 3) Start Pose 9 request (stays pending)
  const p9Click = runBtn.click();
  assert.equal(runBtn.disabled, true);

  // 4) Late Pose 1 response arrives while Pose 9 is still running!
  pose1First.resolve(makeReport({ unhappy: 16, happy: 7, displacedUnhappy: 13, openUnhappy: 3 }));
  await p1Click;
  // Must NOT overwrite Pose 9, must NOT populate 16/7, must NOT re-enable runBtn!
  assert.equal(runBtn.disabled, true, 'late superseded response must NOT unlock runBtn for active Pose 9');
  assert.equal(ctrl.getLastReport(), null);
  assert.ok(!body.innerHTML.includes('16'), 'late Pose 1 KPI must not appear');

  // 5) Resolve Pose 9 -> applied cleanly
  pose9Def.resolve(makeReport({ unhappy: 15, happy: 9, displacedUnhappy: 6, openUnhappy: 9, tip: 'Pose9-Tip' }));
  await p9Click;
  assert.equal(runBtn.disabled, false);
  assert.equal(badge.textContent, '15 Unhappy · 9 Happy');
  assert.ok(body.innerHTML.includes('Pose9-Tip'));
  assert.equal(overlayCalls.at(-1).count, 25);

  // 6) Switch back to Pose 1 -> immediately clears Pose 9 report & 3D overlay
  ctrl.reset({ reason: 'pose_changed' });
  assert.equal(ctrl.getLastReport(), null);
  assert.ok(!body.innerHTML.includes('Pose9-Tip'), 'old Pose 9 suggestions must be cleared');
  assert.ok(!badge.textContent.includes('15 Unhappy'), 'old Pose 9 badge must be cleared');
  assert.equal(overlayCalls.at(-1).count, 0);

  // Filter toggle after pose reset must NOT resurrect old overlay
  const beforeCount = overlayCalls.length;
  await showNeutral.click();
  assert.equal(overlayCalls.length, beforeCount, 'filter change after pose reset must not resurrect sites');

  // 7) Late error from superseded Pose 1 attempt must NOT corrupt next valid attempt
  const pErrClick = runBtn.click();
  ctrl.reset({ reason: 'pose_changed' });
  const pOkClick = runBtn.click();
  assert.equal(runBtn.disabled, true);
  pose1LateErr.reject(new Error('stale backend failure'));
  await pErrClick;
  assert.equal(runBtn.disabled, true, 'late error must not unlock newer request');
  assert.notEqual(badge.textContent, 'Error', 'late error must not set Error badge on newer request');
  pose1Retry.resolve(makeReport({ unhappy: 16, happy: 7, displacedUnhappy: 13, openUnhappy: 3, tip: 'Pose1-Fresh' }));
  await pOkClick;
  assert.equal(runBtn.disabled, false);
  assert.equal(badge.textContent, '16 Unhappy · 7 Happy');
  assert.ok(body.innerHTML.includes('Pose1-Fresh'));
});

test('KS-62: workbench resetAllAnalysisPanels(pose) and main.js guard wire HydroSite invalidation on pose and MD changes', () => {
  const wbSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../src/workbench.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../../../apps/shell-tauri/src/main.js'), 'utf8');

  // workbench.js scope === 'pose' block must reset hydrositeCtrl
  const poseScopeMatch = wbSrc.match(/else if \(scope === 'pose'\) \{([\s\S]*?)\n  \}/);
  assert.ok(poseScopeMatch, 'could not locate scope === "pose" in workbench.js');
  assert.match(
    poseScopeMatch[1],
    /hydrositeCtrl\?\.reset\?\.\(/,
    'KS-62: workbench.js resetAllAnalysisPanels({ scope: "pose" }) must reset hydrositeCtrl'
  );

  // main.js analyzeHydrositeHandler must validate pose context (not only complex!) and mdSessionId
  const handlerMatch = mainSrc.match(/async function analyzeHydrositeHandler[\s\S]*?\n  \}/);
  assert.ok(handlerMatch, 'could not locate analyzeHydrositeHandler in main.js');
  assert.match(
    handlerMatch[0],
    /isWorkContextCurrent\(ctx,\s*'pose'\)/,
    'KS-62: analyzeHydrositeHandler must verify pose context, not only complex'
  );
  assert.match(
    handlerMatch[0],
    /mdSessionId/,
    'KS-62: analyzeHydrositeHandler must verify mdSessionId consistency'
  );
});

test('KS-63: invalid/empty/out-of-range UI inputs block backend call, mark offending fields, clear stale report, and recover cleanly', async () => {
  const html = renderHydrositeCardHtml();
  const { mount, byId } = createInteractiveMockMount(html);
  const analyzeCalls = [];
  const overlayCalls = [];

  const ctrl = createHydrositeController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getMdSessionId: () => null,
    onAnalyzeHydrosite: async (req) => {
      analyzeCalls.push(req);
      return makeReport({
        radius: req.pocket_radius_angstrom,
        temp: req.temperature_k,
        unhappy: 17,
        happy: 7,
      });
    },
    onToggleHydrositeOverlay: (sites, opts) => overlayCalls.push({ count: sites.length, opts }),
    onToast: () => {},
  });

  const radiusInput = byId.get('hydrosite-radius-input');
  const tempInput = byId.get('hydrosite-temp-input');
  const runBtn = byId.get('hydrosite-run-btn');
  const badge = byId.get('hydrosite-status-badge');
  const body = byId.get('hydrosite-results-body');
  const errEl = byId.get('hydrosite-validation-error');
  assert.ok(errEl, 'KS-63: expected dedicated #hydrosite-validation-error element in HydroSite card');

  // Initial valid run -> 17/7
  await runBtn.click();
  assert.equal(analyzeCalls.length, 1);
  assert.equal(badge.textContent, '17 Unhappy · 7 Happy');
  assert.ok(body.innerHTML.includes('6.5 Å') && body.innerHTML.includes('300 K'), 'report HTML must display applied radius and temperature');
  assert.ok(!/kcal\/mol/i.test(body.innerHTML.replace(/requires an explicit-solvent MD trajectory in Tab 4/i, '').replace(/Thermodynamic ΔG \/ −TΔS \(kcal\/mol\)/i, '')), 'static mode must not report kcal/mol scores');

  const invalidCases = [
    { r: '6.5', t: '-5', badR: false, badT: true },
    { r: '6.5', t: '', badR: false, badT: true },
    { r: '6.5', t: '200', badR: false, badT: true },
    { r: '0', t: '300', badR: true, badT: false },
    { r: '99', t: '990', badR: true, badT: true },
    { r: '3.99', t: '300', badR: true, badT: false },
    { r: '10.01', t: '300', badR: true, badT: false },
    { r: '6.5', t: '249.9', badR: false, badT: true },
    { r: '6.5', t: '350.1', badR: false, badT: true },
    { r: '', t: '300', badR: true, badT: false },
  ];

  for (const tc of invalidCases) {
    radiusInput.value = tc.r;
    await radiusInput.dispatchEvent({ type: 'input' });
    tempInput.value = tc.t;
    await tempInput.dispatchEvent({ type: 'input' });

    const beforeCalls = analyzeCalls.length;
    await runBtn.click();
    assert.equal(analyzeCalls.length, beforeCalls, `click must block invalid R=${tc.r} T=${tc.t}`);

    // Also test Enter key submission path
    await tempInput.dispatchEvent({ type: 'keydown', key: 'Enter' });
    assert.equal(analyzeCalls.length, beforeCalls, `Enter key must block invalid R=${tc.r} T=${tc.t}`);

    assert.equal(radiusInput.getAttribute('aria-invalid') === 'true', tc.badR, `radius aria-invalid mismatch for R=${tc.r} T=${tc.t}`);
    assert.equal(tempInput.getAttribute('aria-invalid') === 'true', tc.badT, `temp aria-invalid mismatch for R=${tc.r} T=${tc.t}`);
    assert.ok(errEl.textContent.trim().length > 0, `expected inline error text for R=${tc.r} T=${tc.t}`);
    if (tc.badR) assert.match(errEl.textContent, /4\.0.*10\.0|radius/i);
    if (tc.badT) assert.match(errEl.textContent, /250.*350|temp/i);
    assert.equal(ctrl.getLastReport(), null, 'stale report must remain cleared on invalid input');
    assert.equal(overlayCalls.at(-1).count, 0, '3D overlay must be cleared on invalid input');
  }

  // Inclusive boundaries & continuous decimals succeed
  for (const [r, t] of [['4.0', '250'], ['10.0', '350'], ['4.25', '298.15'], ['6.5', '300']]) {
    radiusInput.value = r;
    await radiusInput.dispatchEvent({ type: 'input' });
    tempInput.value = t;
    await tempInput.dispatchEvent({ type: 'input' });
    assert.equal(radiusInput.validity.valid, true, `native HTML validity should accept R=${r}`);
    assert.equal(tempInput.validity.valid, true, `native HTML validity should accept T=${t}`);
    const beforeCalls = analyzeCalls.length;
    await runBtn.click();
    assert.equal(analyzeCalls.length, beforeCalls + 1, `expected valid R=${r} T=${t} to invoke backend`);
    assert.equal(radiusInput.getAttribute('aria-invalid'), null);
    assert.equal(tempInput.getAttribute('aria-invalid'), null);
    assert.equal(errEl.textContent.trim(), '');
    assert.equal(badge.textContent, '17 Unhappy · 7 Happy');
  }
});

test('KS-64: editing radius/temp invalidates results immediately without auto-run, including change-and-revert and mid-flight edits', async () => {
  const html = renderHydrositeCardHtml();
  const { mount, byId } = createInteractiveMockMount(html);
  const analyzeCalls = [];
  const overlayCalls = [];
  let invalidateCount = 0;

  let nextDeferred = null;
  const ctrl = createHydrositeController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getMdSessionId: () => null,
    onInvalidateHydrosite: () => {
      invalidateCount += 1;
    },
    onAnalyzeHydrosite: (req) => {
      analyzeCalls.push(req);
      if (nextDeferred) {
        const d = nextDeferred;
        nextDeferred = null;
        return d.promise;
      }
      const isSmall = req.pocket_radius_angstrom <= 4.5;
      return Promise.resolve(
        makeReport({
          radius: req.pocket_radius_angstrom,
          temp: req.temperature_k,
          unhappy: isSmall ? 7 : 16,
          happy: isSmall ? 2 : 7,
          tip: isSmall ? 'SmallRadiusTip' : 'DefaultRadiusTip',
        })
      );
    },
    onToggleHydrositeOverlay: (sites, opts) => overlayCalls.push({ count: sites.length, opts }),
    onToast: () => {},
  });

  const radiusInput = byId.get('hydrosite-radius-input');
  const tempInput = byId.get('hydrosite-temp-input');
  const runBtn = byId.get('hydrosite-run-btn');
  const badge = byId.get('hydrosite-status-badge');
  const body = byId.get('hydrosite-results-body');

  // Initial compute 6.5 / 300 -> 16/7
  await runBtn.click();
  assert.equal(analyzeCalls.length, 1);
  assert.equal(badge.textContent, '16 Unhappy · 7 Happy');
  assert.ok(body.innerHTML.includes('DefaultRadiusTip'));

  // Edit Radius 6.5 -> 4 (valid -> valid): immediate invalidation, NO auto-run!
  radiusInput.value = '4';
  await radiusInput.dispatchEvent({ type: 'input' });
  assert.equal(analyzeCalls.length, 1, 'editing parameter must NEVER auto-trigger backend compute');
  assert.equal(ctrl.getLastReport(), null, 'lastReport must be invalidated immediately on param edit');
  assert.ok(!badge.textContent.includes('16 Unhappy'), `stale 16 Unhappy badge must not persist, got: ${badge.textContent}`);
  assert.ok(!body.innerHTML.includes('DefaultRadiusTip'), 'stale report content must be cleared on param edit');
  assert.equal(overlayCalls.at(-1).count, 0, '3D overlay must clear on param edit');
  assert.ok(invalidateCount >= 1, 'onInvalidateHydrosite must fire on param edit');

  // Recompute with R=4 -> 7/2
  await runBtn.click();
  assert.equal(analyzeCalls.length, 2);
  assert.equal(badge.textContent, '7 Unhappy · 2 Happy');
  assert.ok(body.innerHTML.includes('SmallRadiusTip'));

  // Edit Temp alone 300 -> 310: immediate invalidation
  tempInput.value = '310';
  await tempInput.dispatchEvent({ type: 'input' });
  assert.equal(ctrl.getLastReport(), null);
  assert.ok(!badge.textContent.includes('7 Unhappy'));
  assert.equal(overlayCalls.at(-1).count, 0);

  // Change-and-revert: recompute 6.5/300 -> edit to 4 -> revert back to 6.5 -> stays invalidated until recomputed
  radiusInput.value = '6.5';
  tempInput.value = '300';
  await runBtn.click();
  assert.equal(badge.textContent, '16 Unhappy · 7 Happy');
  radiusInput.value = '4';
  await radiusInput.dispatchEvent({ type: 'input' });
  assert.equal(ctrl.getLastReport(), null);
  radiusInput.value = '6.5';
  await radiusInput.dispatchEvent({ type: 'input' });
  assert.equal(ctrl.getLastReport(), null, 'revert after edit must not silently resurrect invalidated report');
  assert.ok(!badge.textContent.includes('16 Unhappy'));

  // Mid-flight edit: start slow request A, edit param, start request B, resolve A late -> ignored!
  const slowA = makeDeferred();
  nextDeferred = slowA;
  const clickA = runBtn.click();
  assert.equal(runBtn.disabled, true);

  radiusInput.value = '4';
  await radiusInput.dispatchEvent({ type: 'input' });
  assert.equal(runBtn.disabled, false, 'invalidating mid-flight request via param edit should allow starting new run');

  const slowB = makeDeferred();
  nextDeferred = slowB;
  const clickB = runBtn.click();
  assert.equal(runBtn.disabled, true);

  slowA.resolve(makeReport({ radius: 6.5, temp: 300, unhappy: 16, happy: 7, tip: 'StaleMidFlightA' }));
  await clickA;
  assert.equal(runBtn.disabled, true, 'late A must NOT unlock B');
  assert.ok(!body.innerHTML.includes('StaleMidFlightA'));

  slowB.resolve(makeReport({ radius: 4.0, temp: 300, unhappy: 7, happy: 2, tip: 'FreshMidFlightB' }));
  await clickB;
  assert.equal(runBtn.disabled, false);
  assert.equal(badge.textContent, '7 Unhappy · 2 Happy');
  assert.ok(body.innerHTML.includes('FreshMidFlightB'));
});

test('KS-65: explicit Hide 3D / Show 3D state keeps overlay hidden on filter toggles and stays honest when all filters are off', async () => {
  const html = renderHydrositeCardHtml();
  const { mount, byId } = createInteractiveMockMount(html);
  const overlayCalls = [];

  createHydrositeController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getMdSessionId: () => null,
    onAnalyzeHydrosite: async () => makeReport({ unhappy: 15, happy: 9, neutral: 1 }),
    onToggleHydrositeOverlay: (sites, opts) => {
      overlayCalls.push({ count: sites.length, opts: { ...opts } });
    },
    onToast: () => {},
  });

  const runBtn = byId.get('hydrosite-run-btn');
  const badge = byId.get('hydrosite-status-badge');
  const clearBtn = byId.get('hydrosite-clear-3d-btn');
  const cbUnhappy = byId.get('hydrosite-show-unhappy');
  const cbHappy = byId.get('hydrosite-show-happy');
  const cbNeutral = byId.get('hydrosite-show-neutral');

  // Before any report: hide/show button disabled and toggling filters emits nothing
  assert.equal(clearBtn.disabled, true);
  await cbNeutral.click();
  assert.equal(overlayCalls.length, 0);
  await cbNeutral.click(); // restore false

  // Run -> overlay shown, Hide 3D enabled
  await runBtn.click();
  assert.equal(badge.textContent, '15 Unhappy · 9 Happy');
  assert.equal(clearBtn.disabled, false);
  assert.equal(clearBtn.textContent, 'Hide 3D');
  assert.equal(overlayCalls.at(-1).count, 25);

  // Click Hide 3D -> clears overlay, sets Hidden, flips label to Show 3D
  await clearBtn.click();
  assert.equal(badge.textContent, 'Hidden');
  assert.equal(clearBtn.textContent, 'Show 3D');
  assert.equal(overlayCalls.at(-1).count, 0);

  // Toggle Neutral, Happy, Unhappy while hidden -> ZERO overlay emissions, badge stays Hidden!
  const callsWhileHiddenStart = overlayCalls.length;
  await cbNeutral.click(); // true
  await cbHappy.click(); // false
  await cbHappy.click(); // true
  await cbUnhappy.click(); // false
  await cbUnhappy.click(); // true
  assert.equal(overlayCalls.length, callsWhileHiddenStart, 'KS-65: filter checkboxes while hidden MUST NOT emit 3D overlay');
  assert.equal(badge.textContent, 'Hidden');

  // Click Show 3D -> restores 3D overlay using updated filters (including Neutral=true!) and syncs badge
  await clearBtn.click();
  assert.equal(overlayCalls.length, callsWhileHiddenStart + 1);
  assert.equal(overlayCalls.at(-1).count, 25);
  assert.equal(overlayCalls.at(-1).opts.showNeutral, true);
  assert.equal(clearBtn.textContent, 'Hide 3D');
  assert.equal(badge.textContent, '15 Unhappy · 9 Happy');

  // Uncheck ALL 3 filters while visible -> honest badge ("0 shown (filtered)"), not misleading 15/9
  await cbUnhappy.click(); // false
  await cbHappy.click(); // false
  await cbNeutral.click(); // false
  assert.match(badge.textContent, /0 shown|filtered|none shown/i, `all-filters-off badge should reflect 0 shown, got: ${badge.textContent}`);

  // Re-check Unhappy -> badge returns to 15 Unhappy · 9 Happy
  await cbUnhappy.click(); // true
  assert.equal(badge.textContent, '15 Unhappy · 9 Happy');
});

test('KS-62 / KS-25: repeated pose resets & MD mode switches accumulate zero listeners and never resurrect stale sites', async () => {
  const html = renderHydrositeCardHtml();
  const { mount, byId } = createInteractiveMockMount(html);
  const overlayCalls = [];
  let mdSid = null;

  const ctrl = createHydrositeController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getMdSessionId: () => mdSid,
    onAnalyzeHydrosite: async (req) =>
      makeReport({
        mode: req.md_session_id ? 'md_gist' : 'crystal_probe_grid',
        radius: req.pocket_radius_angstrom,
        temp: req.temperature_k,
        unhappy: req.md_session_id ? 11 : 16,
        happy: req.md_session_id ? 5 : 7,
      }),
    onToggleHydrositeOverlay: (sites, opts) => overlayCalls.push({ count: sites.length, opts }),
    onToast: () => {},
  });

  const runBtn = byId.get('hydrosite-run-btn');
  const radiusInput = byId.get('hydrosite-radius-input');
  const tempInput = byId.get('hydrosite-temp-input');
  const clearBtn = byId.get('hydrosite-clear-3d-btn');
  const badge = byId.get('hydrosite-status-badge');

  const initialListeners = {
    runClick: runBtn.listenerCount('click'),
    radInput: radiusInput.listenerCount('input'),
    tempInput: tempInput.listenerCount('input'),
    clearClick: clearBtn.listenerCount('click'),
  };

  for (let i = 0; i < 20; i++) {
    mdSid = i % 2 === 0 ? null : `md-session-${i}`;
    await runBtn.click();
    assert.equal(badge.textContent, mdSid ? '11 Unhappy · 5 Happy' : '16 Unhappy · 7 Happy');
    ctrl.reset({ reason: i % 2 === 0 ? 'pose_changed' : 'md_changed' });
    assert.equal(ctrl.getLastReport(), null);
    assert.equal(overlayCalls.at(-1).count, 0);
    assert.equal(clearBtn.disabled, true);
  }

  assert.deepEqual(
    {
      runClick: runBtn.listenerCount('click'),
      radInput: radiusInput.listenerCount('input'),
      tempInput: tempInput.listenerCount('input'),
      clearClick: clearBtn.listenerCount('click'),
    },
    initialListeners,
    'repeated compute/reset cycles must not accumulate event listeners'
  );
});

test('KS-71 / KS-63: UI rejects tiny f64 boundary overruns and accepts just-inside decimals identically to Rust', async () => {
  const html = renderHydrositeCardHtml();
  const { mount, byId } = createInteractiveMockMount(html);
  const analyzeCalls = [];

  createHydrositeController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getMdSessionId: () => null,
    onAnalyzeHydrosite: async (req) => {
      analyzeCalls.push(req);
      return makeReport({
        radius: req.pocket_radius_angstrom,
        temp: req.temperature_k,
        unhappy: 17,
        happy: 7,
      });
    },
    onToggleHydrositeOverlay: () => {},
    onToast: () => {},
  });

  const radiusInput = byId.get('hydrosite-radius-input');
  const tempInput = byId.get('hydrosite-temp-input');
  const runBtn = byId.get('hydrosite-run-btn');
  const errEl = byId.get('hydrosite-validation-error');

  for (const [r, t, badR, badT] of [
    ['10.0000001', '350.000001', true, true],
    ['3.99999999', '300', true, false],
    ['6.5', '249.999999', false, true],
    ['6.5', '350.000001', false, true],
  ]) {
    radiusInput.value = r;
    await radiusInput.dispatchEvent({ type: 'input' });
    tempInput.value = t;
    await tempInput.dispatchEvent({ type: 'input' });
    const before = analyzeCalls.length;
    await runBtn.click();
    await tempInput.dispatchEvent({ type: 'keydown', key: 'Enter' });
    assert.equal(analyzeCalls.length, before, `KS-71 UI must block tiny overrun R=${r} T=${t}`);
    assert.equal(radiusInput.getAttribute('aria-invalid') === 'true', badR);
    assert.equal(tempInput.getAttribute('aria-invalid') === 'true', badT);
    assert.ok(errEl.textContent.trim().length > 0);
  }

  for (const [r, t] of [
    ['4.00000001', '250.000001'],
    ['9.99999999', '349.999999'],
  ]) {
    radiusInput.value = r;
    await radiusInput.dispatchEvent({ type: 'input' });
    tempInput.value = t;
    await tempInput.dispatchEvent({ type: 'input' });
    const before = analyzeCalls.length;
    await runBtn.click();
    assert.equal(analyzeCalls.length, before + 1, `KS-71 UI must accept just-inside R=${r} T=${t}`);
    assert.equal(analyzeCalls.at(-1).pocket_radius_angstrom, Number(r));
    assert.equal(analyzeCalls.at(-1).temperature_k, Number(t));
  }
});

test('KS-70 / KS-68: UI renders explicit dry-MD fallback notice, honest 0-water MD-GIST note, center_source, and mdActiveViewMode guard', () => {
  const dryFallbackHtml = renderHydrositeReportHtml({
    ...makeReport({ mode: 'crystal_probe_grid', unhappy: 12, happy: 5 }),
    requested_mode: 'md_gist',
    fallback_reason: 'md_session_no_solvent_waters: MD session "s1" (1001 frames) has no explicit solvent water oxygens.',
    center_source: 'apo_protein_centroid',
  });
  assert.match(dryFallbackHtml, /hydrosite-fallback-notice/);
  assert.match(dryFallbackHtml, /Requested MD-GIST → Static Crystal\/Probe Fallback/);
  assert.match(dryFallbackHtml, /md_session_no_solvent_waters/);
  assert.match(dryFallbackHtml, /apo protein centroid/i);

  const emptyMdHtml = renderHydrositeReportHtml({
    ...makeReport({ mode: 'md_gist', unhappy: 0, happy: 0, neutral: 0, displacedUnhappy: 0, openUnhappy: 0 }),
    sites: [],
    waters_sampled: 0,
    frames_analyzed: 60,
    scientific_disclaimer: 'MD-GIST sampled 60 frames, but 0 explicit solvent waters entered the 10.00 Å analysis sphere.',
    center_source: 'apo_protein_centroid',
  });
  assert.match(emptyMdHtml, /0 explicit solvent waters entered/);
  assert.doesNotMatch(emptyMdHtml, /hydrosite-fallback-notice/);

  const mainSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../../../apps/shell-tauri/src/main.js'), 'utf8');
  assert.match(
    mainSrc,
    /getActiveMdSessionId:\s*\(\)\s*=>\s*\(mdActiveViewMode\s*&&\s*mdSession\?\.session_id\s*\?\s*mdSession\.session_id\s*:\s*null\)/,
    'KS-70: main.js must only bind active MD session when viewing the MD frame (mdActiveViewMode)'
  );
});

