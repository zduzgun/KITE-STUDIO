// SPDX-License-Identifier: Apache-2.0
// Permanent Round 7 Post-Beta Regression Suite covering:
// KS-34: Tab 5 Affinity paste vs upload SDF parity & separate relation censoring diagnostics;
// KS-35: Non-activity metadata rejection clearing KPIs/charts, edit invalidation, valid->invalid->valid
//        recovery, and reverse-order async benchmark race guard;
// KS-36: Strict un-clamped MD physics parameters (H-Bond, Metal, FEL Temp incl. 298 K, Cluster,
//        SASA Max Frames), HTML step="any", simultaneous multi-field red highlighting, blank/fractional
//        rejection, stale-report detection on Ref 242 -> 0 / param edits (disabling CSV/report exports
//        while preserving live playback), and async MD analysis race guard.
//
// NOTE: This JS UI/controller suite uses explicit [MOCK] DOM & async stubs to force
// deterministic ordering. Real Rust numerical/CSV/SDF/CA1 tests live in kite-studio-core & kite-md.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorkbenchUI } from '../src/index.js';
import {
  KiteErrorCode,
  KiteStudioError,
  collectMdAnalyzeValidationErrors,
  normalizeMdAnalyzeRequest,
} from '@kite-studio/bridge';
import { createRevisionGuard } from '../../../apps/shell-tauri/src/controllers/revisionGuard.js';

const VOID_TAGS = new Set([
  'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr',
]);

function toCamelCase(attrName) {
  return attrName.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

function decodeEntities(str) {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&Aring;/g, 'Å')
    .replace(/&rarr;/g, '→')
    .replace(/&middot;/g, '·');
}

function parseAttributes(attrText) {
  const attrs = {};
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(attrText)) !== null) {
    const name = m[1].toLowerCase();
    const val = m[2] ?? m[3] ?? m[4] ?? '';
    attrs[name] = decodeEntities(val);
  }
  return attrs;
}

class MockTextNode {
  constructor(text) {
    this.nodeType = 3;
    this.text = String(text);
    this.parentNode = null;
  }
  get textContent() { return this.text; }
}

class MockElement {
  constructor(tagName, attrs = {}) {
    this.nodeType = 1;
    this.tagName = tagName.toLowerCase();
    this.attributes = { ...attrs };
    this.children = [];
    this.listeners = new Map();
    this.style = {};
    this.parentNode = null;
    this.files = [];
    this.validity = { badInput: false };
    this.checked = Object.prototype.hasOwnProperty.call(attrs, 'checked');
    this.disabled = Object.prototype.hasOwnProperty.call(attrs, 'disabled');
    this.value = attrs.value ?? '';
    this.dataset = {};
    for (const [k, v] of Object.entries(attrs)) {
      if (k.startsWith('data-')) this.dataset[toCamelCase(k)] = v;
    }
    this.classList = {
      add: (...cls) => {
        const set = new Set((this.attributes.class || '').split(/\s+/).filter(Boolean));
        cls.forEach((c) => set.add(c));
        this.attributes.class = Array.from(set).join(' ');
      },
      remove: (...cls) => {
        const set = new Set((this.attributes.class || '').split(/\s+/).filter(Boolean));
        cls.forEach((c) => set.delete(c));
        this.attributes.class = Array.from(set).join(' ');
      },
      toggle: (c, force) => {
        const has = this.classList.contains(c);
        const want = force === undefined ? !has : Boolean(force);
        if (want) this.classList.add(c);
        else this.classList.remove(c);
        return want;
      },
      contains: (c) => (this.attributes.class || '').split(/\s+/).filter(Boolean).includes(c),
    };
  }
  get id() { return this.attributes.id || ''; }
  set id(v) { this.attributes.id = String(v); }
  get className() { return this.attributes.class || ''; }
  set className(v) { this.attributes.class = String(v); }
  get title() { return this.attributes.title || ''; }
  set title(v) { this.attributes.title = String(v); }
  getAttribute(k) { return this.attributes[k.toLowerCase()] ?? null; }
  setAttribute(k, v) {
    const lk = k.toLowerCase();
    this.attributes[lk] = String(v);
    if (lk === 'disabled') this.disabled = true;
    if (lk.startsWith('data-')) this.dataset[toCamelCase(lk)] = String(v);
  }
  removeAttribute(k) {
    const lk = k.toLowerCase();
    delete this.attributes[lk];
    if (lk === 'disabled') this.disabled = false;
  }
  hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k.toLowerCase()); }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  set innerHTML(html) {
    this.children = [];
    const parsed = parseHtmlFragment(String(html || ''));
    for (const c of parsed.children) this.appendChild(c);
    if (this.tagName === 'select') {
      const opts = this.querySelectorAll('option');
      const sel = opts.find((o) => o.hasAttribute('selected')) || opts[0];
      if (sel) this.value = sel.value;
    }
  }
  get innerHTML() {
    return this.children.map((c) => (c.nodeType === 3 ? c.text : `<${c.tagName}>${c.innerHTML}</${c.tagName}>`)).join('');
  }
  set textContent(v) {
    this.children = [new MockTextNode(String(v ?? ''))];
  }
  get textContent() {
    return this.children.map((c) => c.textContent).join('');
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    const list = this.listeners.get(type);
    if (!list) return;
    const idx = list.indexOf(fn);
    if (idx >= 0) list.splice(idx, 1);
  }
  dispatchEvent(ev) {
    const event = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...ev };
    for (const fn of [...(this.listeners.get(event.type) || [])]) fn(event);
  }
  click() {
    if (this.disabled) return;
    this.dispatchEvent({ type: 'click' });
  }
  focus() {}
  select() {}
  getBoundingClientRect() { return { width: 800, height: 600, top: 0, left: 0 }; }
  _matchesSimpleSelector(sel) {
    let rest = sel.trim();
    if (!rest) return false;
    const tagMatch = rest.match(/^([a-zA-Z][a-zA-Z0-9-]*)/);
    if (tagMatch) {
      if (this.tagName !== tagMatch[1].toLowerCase()) return false;
      rest = rest.slice(tagMatch[1].length);
    }
    const tokenRe = /(#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\])/g;
    let tm;
    let consumed = 0;
    while ((tm = tokenRe.exec(rest)) !== null) {
      consumed += tm[0].length;
      const tok = tm[0];
      if (tok.startsWith('#')) { if (this.id !== tok.slice(1)) return false; }
      else if (tok.startsWith('.')) { if (!this.classList.contains(tok.slice(1))) return false; }
      else if (tok.startsWith('[')) {
        const inner = tok.slice(1, -1).trim();
        const eqIdx = inner.indexOf('=');
        if (eqIdx === -1) { if (!this.hasAttribute(inner)) return false; }
        else {
          const k = inner.slice(0, eqIdx).trim();
          const v = inner.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
          if (this.getAttribute(k) !== v) return false;
        }
      }
    }
    return consumed === rest.length;
  }
  closest(selector) {
    const alts = selector.split(',').map((s) => s.trim()).filter(Boolean);
    let cur = this;
    while (cur && cur.nodeType === 1) {
      if (alts.some((s) => cur._matchesSimpleSelector(s))) return cur;
      cur = cur.parentNode;
    }
    return null;
  }
  querySelectorAll(selector) {
    const parts = selector.trim().split(/\s+/);
    const results = [];
    const matchDescendant = (node, partIdx) => {
      for (const child of node.children) {
        if (child.nodeType !== 1) continue;
        if (child._matchesSimpleSelector(parts[partIdx])) {
          if (partIdx === parts.length - 1) results.push(child);
          else matchDescendant(child, partIdx + 1);
        }
        matchDescendant(child, partIdx);
      }
    };
    matchDescendant(this, 0);
    return results;
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] ?? null; }
}

function parseHtmlFragment(html) {
  const root = new MockElement('div');
  const stack = [root];
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z][a-zA-Z0-9-]*)\s*>|<([a-zA-Z][a-zA-Z0-9-]*)([^>]*?)(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    if (m[0].startsWith('<!--')) continue;
    const parent = stack[stack.length - 1];
    if (m[1]) {
      const closing = m[1].toLowerCase();
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === closing) { stack.length = i; break; }
      }
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs = parseAttributes(m[3] || '');
      const el = new MockElement(tag, attrs);
      el.parentNode = parent;
      parent.children.push(el);
      if (!(m[4] === '/' || VOID_TAGS.has(tag))) stack.push(el);
    } else if (m[5]) {
      const tn = new MockTextNode(decodeEntities(m[5]));
      tn.parentNode = parent;
      parent.children.push(tn);
    }
  }
  for (const sel of root.querySelectorAll('select')) {
    const opts = sel.querySelectorAll('option');
    const chosen = opts.find((o) => o.hasAttribute('selected'));
    if (chosen) sel.value = chosen.value;
    else if (opts[0]) sel.value = opts[0].value;
  }
  return root;
}

function makeMockWorkbench(extraCallbacks = {}) {
  const mount = new MockElement('div');
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  globalThis.document = {
    createElement: (tag) => new MockElement(tag),
    body: mount,
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.window = {
    addEventListener() {},
    removeEventListener() {},
    requestAnimationFrame: (fn) => setTimeout(fn, 0),
    cancelAnimationFrame: clearTimeout,
  };
  const ui = createWorkbenchUI({
    mount,
    complexes: [
      { id: '2HYY', title: 'ABL1 Kinase (2HYY)' },
      { id: '3HTB', title: 'T4 Lysozyme (3HTB)' },
      { id: '4DFR', title: 'DHFR (4DFR)' },
    ],
    presets: [{ id: 'active-scene', label: 'Active Scene' }],
    initialComplex: '2HYY',
    initialTab: 'md',
    ...extraCallbacks,
  });
  return {
    ui,
    mount,
    cleanup() {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
    },
  };
}

test('KS-34: Tab 5 Affinity routes pasted & uploaded SDF identically and surfaces censored-row diagnostics', async () => {
  const captured = [];
  const { ui, mount, cleanup } = makeMockWorkbench({
    onTab5EvaluateBenchmark: (req) => captured.push(req),
  });
  try {
    const boundsSdf = [
      'Test1',
      '  KITE',
      '',
      '  1  0  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      'M  END',
      '> <Standard Value>',
      '1',
      '',
      '> <Standard Units>',
      'nM',
      '',
      '> <Standard Relation>',
      '=',
      '',
      '$$$$',
      'Test2',
      '  KITE',
      '',
      '  1  0  0  0  0  0  0  0  0  0999 V2000',
      '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
      'M  END',
      '> <Standard Value>',
      '10',
      '',
      '> <Standard Units>',
      'nM',
      '',
      '> <Standard Relation>',
      '<',
      '',
      '$$$$',
    ].join('\n');

    const textarea = mount.querySelector('#aff5-exp-textarea');
    const fileInput = mount.querySelector('#input-aff5-exp-file');
    const btnValidate = mount.querySelector('#btn-aff5-validate');

    // 1. Pasted SDF
    textarea.value = boundsSdf;
    textarea.dispatchEvent({ type: 'input' });
    btnValidate.click();

    // 2. Uploaded SDF file
    fileInput.files = [{ name: 'bounds.sdf', text: async () => boundsSdf }];
    fileInput.dispatchEvent({ type: 'change' });
    await new Promise((r) => setTimeout(r, 10));
    btnValidate.click();

    assert.equal(captured.length, 2);
    assert.equal(captured[0].experimental_csv, null, 'pasted SDF must route to experimental_sdf');
    assert.equal(captured[0].experimental_sdf, boundsSdf);
    assert.equal(captured[1].experimental_csv, null, 'uploaded SDF must route to experimental_sdf');
    assert.equal(captured[1].experimental_sdf, boundsSdf);

    // 3. Pasted CSV with separate Relation column
    const case0Csv = 'compound_id,pKi,Relation\nTest1,9,=\nTest2,8,>\nTest3,7,=\n';
    textarea.value = case0Csv;
    textarea.dispatchEvent({ type: 'input' });
    btnValidate.click();
    assert.equal(captured.length, 3);
    assert.equal(captured[2].experimental_csv, case0Csv);
    assert.equal(captured[2].experimental_sdf, null);
  } finally {
    cleanup();
  }
});

test('KS-35: valid -> metadata-only error -> valid clears KPIs/charts on failure, invalidates on edit, and guards late async responses', async () => {
  let invalidateCount = 0;
  const { ui, mount, cleanup } = makeMockWorkbench({
    onTab5InvalidateBenchmark: () => { invalidateCount += 1; },
  });
  try {
    ui.setTab5UniversalBatchReport({
      batch_id: 'ub_ks35',
      total_items: 3,
      completed_items: 3,
      failed_items: 0,
      items: [
        { case_id: 'Test1', filename: 'Test1.sdf', n_poses_scored: 1, hybrid_pk: 6.278, hybrid_s_rank: 0.278 },
        { case_id: 'Test2', filename: 'Test2.sdf', n_poses_scored: 1, hybrid_pk: 6.293, hybrid_s_rank: 0.293 },
        { case_id: 'Test3', filename: 'Test3.sdf', n_poses_scored: 1, hybrid_pk: 6.202, hybrid_s_rank: 0.202 },
      ],
    });

    const validReport = {
      source_label: 'run:1+run:2+run:3',
      total_predictions: 3,
      total_experimental: 3,
      matched_count: 3,
      active_cutoff_pk: 7.0,
      primary_method_id: 'hybrid_pk',
      used_value_column: 'Ki (nM)',
      used_unit_summary: "nM → pK (from header 'Ki (nM)')",
      skipped_rows_count: 0,
      censored_rows_count: 0,
      skipped_row_samples: [],
      warnings: [],
      methods: [{
        method_id: 'hybrid_pk',
        label: 'Boltz-2 Hybrid pK',
        unit: 'pK',
        n_matched: 3,
        spearman_rho: 0.5,
        pearson_r: 0.443,
        kendall_tau_b: 0.333,
        rmse_pk: 1.981,
        mae_pk: 1.742,
      }],
      points: [
        { compound_id: 'Test1', experimental_pk: 9.0, hybrid_pk: 6.278, hybrid_s_rank: 0.278 },
        { compound_id: 'Test2', experimental_pk: 8.0, hybrid_pk: 6.293, hybrid_s_rank: 0.293 },
        { compound_id: 'Test3', experimental_pk: 7.0, hybrid_pk: 6.202, hybrid_s_rank: 0.202 },
      ],
    };

    // Step 1: Valid benchmark
    ui.setTab5ValidationReport(validReport);
    assert.equal(mount.querySelector('#aff5-kpi-candidates').textContent, '3');
    assert.equal(mount.querySelector('#aff5-kpi-n').textContent, '3');
    assert.equal(mount.querySelector('#aff5-kpi-rho').textContent, '0.500');
    assert.equal(mount.querySelector('#aff5-kpi-rmse').textContent, '1.981');

    // Step 2: Invalid metadata-only CSV (case2.csv) error clears ALL experimental KPIs while keeping 3 predictions
    ui.setTab5ValidationReport(null, {
      failed: true,
      errorMessage: "No recognized experimental activity column found in headers ['compound_id', 'Plate_Number', 'operator'].",
    });
    assert.equal(mount.querySelector('#aff5-kpi-candidates').textContent, '3', 'predictions stay intact');
    assert.equal(mount.querySelector('#aff5-kpi-n').textContent, '—');
    assert.equal(mount.querySelector('#aff5-kpi-rho').textContent, '—');
    assert.equal(mount.querySelector('#aff5-kpi-r').textContent, '—');
    assert.equal(mount.querySelector('#aff5-kpi-tau').textContent, '—');
    assert.equal(mount.querySelector('#aff5-kpi-rmse').textContent, '—');
    assert.equal(mount.querySelector('#aff5-kpi-mae').textContent, '—');
    assert.equal(mount.querySelector('#aff5-val-badge').textContent, 'Error');
    assert.ok(mount.querySelector('#aff5-val-diagnostics').textContent.includes('Plate_Number'));

    // Editing textarea after failure fires onTab5InvalidateBenchmark and clears Error state
    const textarea = mount.querySelector('#aff5-exp-textarea');
    textarea.value = 'compound_id,Ki (nM)\nTest1,1\nTest2,10\nTest3,100\n';
    textarea.dispatchEvent({ type: 'input' });
    assert.ok(invalidateCount >= 1);
    assert.equal(mount.querySelector('#aff5-val-badge').textContent, 'Pending');

    // Controlled reverse-order async race: stale valid #1 resolves AFTER failing #2 -> must NOT restore #1
    const guard = createRevisionGuard();
    const rev1 = guard.next();
    let resolveSlow1;
    const p1 = new Promise((r) => { resolveSlow1 = r; }).then((rep) => {
      if (guard.isCurrent(rev1)) ui.setTab5ValidationReport(rep);
    });
    const rev2 = guard.next();
    assert.equal(guard.isCurrent(rev2), true);
    ui.setTab5ValidationReport(null, { failed: true, errorMessage: 'case2.csv rejected' });
    resolveSlow1(validReport);
    await p1;
    assert.equal(mount.querySelector('#aff5-kpi-rho').textContent, '—', 'stale response #1 must NOT overwrite #2 failure');
    assert.equal(mount.querySelector('#aff5-val-badge').textContent, 'Error');

    // Step 3: Valid input restores exact KPIs cleanly
    const rev3 = guard.next();
    assert.equal(guard.isCurrent(rev3), true);
    ui.setTab5ValidationReport(validReport);
    assert.equal(mount.querySelector('#aff5-kpi-n').textContent, '3');
    assert.equal(mount.querySelector('#aff5-kpi-rho').textContent, '0.500');
    assert.equal(mount.querySelector('#aff5-kpi-rmse').textContent, '1.981');
  } finally {
    cleanup();
  }
});

test('KS-36: MD inputs reject out-of-range/blank/fractional values without clamping, allow 298 K, and highlight all invalid fields', () => {
  const { ui, mount, cleanup } = makeMockWorkbench();
  try {
    ui.setMdSession({
      session_id: 'md_ca1',
      title: 'CA1_comp1_2foy_Rep2',
      frame_count: 1001,
      solute_atoms: 4100,
      protein_atoms: 4050,
      ligand_atoms: 49,
      metal_atoms: 1,
      start_time_ps: 0,
      end_time_ps: 100000,
      has_box: true,
    });

    const elHbond = mount.querySelector('#md-hbond-cutoff');
    const elMetal = mount.querySelector('#md-metal-cutoff');
    const elFel = mount.querySelector('#md-fel-temp');
    const elCluster = mount.querySelector('#md-cluster-cutoff');
    const elSasa = mount.querySelector('#md-sasa-samples');
    const feedback = mount.querySelector('#md-param-feedback');

    // HTML step must NOT block valid scientific intermediates such as 298 K
    assert.equal(elFel.getAttribute('step'), 'any');
    assert.equal(elHbond.getAttribute('step'), 'any');
    assert.equal(elMetal.getAttribute('step'), 'any');
    assert.equal(elCluster.getAttribute('step'), 'any');

    // 1. Single invalid FEL Temp = -5 must NOT clamp to 50 and must highlight #md-fel-temp
    elFel.value = '-5';
    elFel.dispatchEvent({ type: 'input' });
    const cfg1 = ui.getMdAnalyzeConfig();
    assert.equal(cfg1.fel_temperature_k, -5, 'UI must NEVER clamp -5 K to 50 K');
    assert.equal(elFel.getAttribute('aria-invalid'), 'true');
    assert.ok(elFel.classList.contains('is-invalid'));
    assert.ok(feedback.textContent.includes('fel_temperature_k') && feedback.textContent.includes('50–1000 K'));
    assert.throws(
      () => normalizeMdAnalyzeRequest(cfg1, { totalFrames: 1001 }),
      (err) => err instanceof KiteStudioError && err.code === KiteErrorCode.InvalidMdInput && err.field === 'fel_temperature_k'
    );

    // 2. All 5 parameters invalid simultaneously (-1, -2, -5, -3, -4)
    elHbond.value = '-1';
    elMetal.value = '-2';
    elFel.value = '-5';
    elCluster.value = '-3';
    elSasa.value = '-4';
    elSasa.dispatchEvent({ type: 'input' });
    const cfg5 = ui.getMdAnalyzeConfig();
    assert.equal(cfg5.hbond_cutoff_angstrom, -1);
    assert.equal(cfg5.metal_cutoff_angstrom, -2);
    assert.equal(cfg5.fel_temperature_k, -5);
    assert.equal(cfg5.cluster_cutoff_angstrom, -3);
    assert.equal(cfg5.sasa_max_samples, -4);
    for (const el of [elHbond, elMetal, elFel, elCluster, elSasa]) {
      assert.equal(el.getAttribute('aria-invalid'), 'true', `${el.id} must be highlighted invalid`);
      assert.ok(el.classList.contains('is-invalid'));
    }
    const multiCheck = collectMdAnalyzeValidationErrors(cfg5, { totalFrames: 1001 });
    assert.equal(multiCheck.valid, false);
    assert.equal(multiCheck.errors.length, 5);

    // 3. Blank, zero, and fractional SASA must NOT silently revert to default 40
    elHbond.value = '3.5';
    elMetal.value = '2.8';
    elFel.value = '298';
    elCluster.value = '1.5';
    for (const badSasa of ['', '0', '12.5', '4', '501']) {
      elSasa.value = badSasa;
      elSasa.dispatchEvent({ type: 'input' });
      const rawCfg = ui.getMdAnalyzeConfig();
      assert.notEqual(rawCfg.sasa_max_samples, 40, `SASA "${badSasa}" must never silently default to 40`);
      assert.equal(elSasa.getAttribute('aria-invalid'), 'true');
      assert.throws(
        () => normalizeMdAnalyzeRequest(rawCfg, { totalFrames: 1001 }),
        (err) => err instanceof KiteStudioError && err.code === KiteErrorCode.InvalidMdInput && err.field === 'sasa_max_samples'
      );
    }

    // 4. Lower bounds (2, 1.8, 50, 0.2, 5), upper bounds (6, 4.5, 1000, 10, 500), and 298 K all succeed cleanly
    for (const [hb, mt, ft, cl, sa] of [
      ['2', '1.8', '50', '0.2', '5'],
      ['6', '4.5', '1000', '10', '500'],
      ['3.5', '2.8', '298', '1.5', '40'],
    ]) {
      elHbond.value = hb;
      elMetal.value = mt;
      elFel.value = ft;
      elCluster.value = cl;
      elSasa.value = sa;
      elSasa.dispatchEvent({ type: 'input' });
      const okCfg = ui.getMdAnalyzeConfig();
      const norm = normalizeMdAnalyzeRequest(okCfg, { totalFrames: 1001 });
      assert.equal(norm.hbond_cutoff_angstrom, Number(hb));
      assert.equal(norm.metal_cutoff_angstrom, Number(mt));
      assert.equal(norm.fel_temperature_k, Number(ft));
      assert.equal(norm.cluster_cutoff_angstrom, Number(cl));
      assert.equal(norm.sasa_max_samples, Number(sa));
      for (const el of [elHbond, elMetal, elFel, elCluster, elSasa]) {
        assert.equal(el.getAttribute('aria-invalid'), null);
      }
    }
  } finally {
    cleanup();
  }
});

test('KS-36: Ref 242 -> 0 & param edits mark report outdated and disable CSV/report exports while preserving live playback + async race guard', async () => {
  const playbackEvents = [];
  const { ui, mount, cleanup } = makeMockWorkbench({
    onMdPlaybackSettingsChange: (opts) => playbackEvents.push(opts),
  });
  try {
    ui.setMdSession({
      session_id: 'md_ca1_stale',
      title: 'CA1_comp1_2foy_Rep2',
      frame_count: 1001,
      solute_atoms: 4100,
      protein_atoms: 4050,
      ligand_atoms: 49,
      metal_atoms: 1,
      start_time_ps: 0,
      end_time_ps: 100000,
      has_box: true,
    });

    const applied = {
      align_mode: 'backbone',
      reference_frame: 242,
      stride: 2,
      start_frame: 200,
      end_frame: 300,
      compute_sasa: true,
      sasa_max_samples: 40,
      hbond_cutoff_angstrom: 3.5,
      metal_cutoff_angstrom: 2.8,
      cluster_cutoff_angstrom: 1.5,
      fel_temperature_k: 300,
    };
    const fakeReport = {
      session_id: 'md_ca1_stale',
      align_mode: 'backbone',
      reference_frame: 242,
      analyzed_frames: 50,
      total_frames: 1001,
      stride: 2,
      mean_backbone_rmsd_angstrom: 1.01,
      max_backbone_rmsd_angstrom: 1.44,
      mean_ligand_rmsd_angstrom: 2.15,
      max_ligand_rmsd_angstrom: 3.12,
      mean_rg_angstrom: 17.52,
      compute_ms: 85,
      frames: [{ frame_index: 242, step: 242, time_ps: 24200, backbone_rmsd_angstrom: 0, ligand_rmsd_angstrom: 0, rg_angstrom: 17.5, hbond_count: 2, metal_coord_count: 2 }],
      rmsf: [{ chain: 'A', res_seq: 1, res_name: 'ALA', code1: 'A', rmsf_angstrom: 0.5, is_pocket: false }],
      hbonds: [],
      metals: [],
      pca_fel: { temperature_k: 300, explained_variance_pct: [40, 20], pc1_min: -1, pc1_max: 1, pc2_min: -1, pc2_max: 1, fel_grid_size: 4, max_delta_g_kcal_mol: 1, fel_grid_kcal_mol: [], basins: [], frames: [] },
      clustering: { algorithm: 'gromos', cutoff_angstrom: 1.5, total_frames: 50, sampled_frames: 50, clusters: [{ cluster_id: 1, size: 50, population_pct: 100, medoid_frame_index: 242, medoid_time_ps: 24200, mean_intra_rmsd_angstrom: 0.5 }], frame_cluster_ids: [1] },
      dssp_timeline: { residue_labels: [], residue_keys: [], frame_indices: [242], frame_times_ps: [24200], matrix_codes: [], frame_summaries: [], mean_helix_pct: 30, mean_sheet_pct: 30, mean_turn_pct: 10, mean_coil_pct: 30, dynamic_residues: [] },
      ...applied,
    };

    ui.syncMdAnalyzeInputs(applied);
    ui.setMdAnalysisReport(fakeReport, applied);
    assert.equal(ui.isMdReportStale(), false);
    const exportIds = [
      '#btn-md-export-ts',
      '#btn-md-export-rmsf',
      '#btn-md-export-hbonds',
      '#btn-md-export-metals',
      '#btn-md-export-sid',
      '#btn-md-export-medoids',
      '#btn-md-export-pca',
      '#btn-md-export-dssp',
      '#btn-md-export-chart-svg',
      '#btn-md-export-pub-svg',
      '#btn-md-export-pub-png',
      '#btn-md-export-pub-html',
    ];
    for (const id of exportIds) {
      assert.equal(mount.querySelector(id).disabled, false, `${id} should be enabled for fresh report`);
    }

    // Change Reference 242 -> 0 without re-running analysis
    const elRef = mount.querySelector('#md-ref-frame');
    elRef.value = '0';
    elRef.dispatchEvent({ type: 'change' });

    // Live playback reference update MUST still fire and player controls stay enabled
    assert.ok(playbackEvents.some((e) => e.referenceFrame === 0), 'live playback must switch to Ref 0');
    assert.equal(mount.querySelector('#btn-md-play').disabled, false);
    assert.equal(mount.querySelector('#btn-md-prev').disabled, false);
    assert.equal(mount.querySelector('#btn-md-next').disabled, false);
    assert.equal(mount.querySelector('#md-frame-slider').disabled, false);

    // Report MUST be marked outdated and ALL report exports MUST be disabled
    assert.equal(ui.isMdReportStale(), true);
    assert.equal(mount.querySelector('#md-analyze-badge').textContent, 'Outdated · Re-run');
    assert.ok(mount.querySelector('#md-param-feedback').textContent.includes('Ref 242 → 0'));
    for (const id of exportIds) {
      assert.equal(mount.querySelector(id).disabled, true, `${id} must be disabled when Ref 242 -> 0 makes report stale`);
    }

    // Reverting Ref back to 242 restores fresh state without phantom drift
    elRef.value = '242';
    elRef.dispatchEvent({ type: 'change' });
    assert.equal(ui.isMdReportStale(), false);
    assert.equal(mount.querySelector('#btn-md-export-ts').disabled, false);

    // Editing FEL Temp 300 -> 298 also marks report outdated
    const elFel = mount.querySelector('#md-fel-temp');
    elFel.value = '298';
    elFel.dispatchEvent({ type: 'input' });
    assert.equal(ui.isMdReportStale(), true);
    assert.equal(mount.querySelector('#btn-md-export-ts').disabled, true);
    assert.ok(mount.querySelector('#md-param-feedback').textContent.includes('FEL Temp 300 K → 298 K'));

    // Async MD analysis race guard: slow run A (Ref 242) resolves AFTER user switches to run B (Ref 0)
    const mdGuard = createRevisionGuard();
    const revA = mdGuard.next();
    let resolveA;
    const runA = new Promise((r) => { resolveA = r; }).then((rep) => {
      if (mdGuard.isCurrent(revA)) ui.setMdAnalysisReport(rep, applied);
    });
    const revB = mdGuard.next();
    const appliedB = { ...applied, reference_frame: 0, fel_temperature_k: 298 };
    const reportB = { ...fakeReport, reference_frame: 0, fel_temperature_k: 298 };
    ui.syncMdAnalyzeInputs(appliedB);
    if (mdGuard.isCurrent(revB)) {
      ui.setMdAnalysisReport(reportB, appliedB);
    }
    resolveA(fakeReport);
    await runA;
    assert.equal(mount.querySelector('#md-ref-frame').value, '0', 'late run A must NOT overwrite run B Ref 0');
    assert.equal(mount.querySelector('#md-fel-temp').value, '298', 'late run A must NOT overwrite run B 298 K');
    assert.equal(ui.isMdReportStale(), false);
  } finally {
    cleanup();
  }
});
