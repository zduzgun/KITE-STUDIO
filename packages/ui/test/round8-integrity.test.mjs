// SPDX-License-Identifier: Apache-2.0
// Permanent Round 8 Post-Beta Regression Suite covering:
// KS-39: MD export revision forwarding across KiteBridge/TauriTransport/WsTransport & external invalidation;
// KS-40: Tab 5 Assay Endpoint Policy selector (default Auto Single Endpoint, explicit family selection,
//        explicit merge opt-in, auto-reset on new file/edit so consent never leaks across inputs);
// KS-41: Preserving user edits made during active MD analysis (controlled delayed promise, all analysis
//        fields, invalid edit, failure, rapid 2nd request race guard, project restore syncInputs);
// KS-43: WebGPU device-loss handling (immediate pending waiter rejection without infinite hang,
//        planned dispose exclusion, epoch-guarded stale callback rejection, recovery lifecycle,
//        and pathTracer.maxSamples override in renderHighResPng).
//
// NOTE: This JS UI/controller suite uses explicit [MOCK] DOM & async stubs to force deterministic
// timing/ordering. Real Rust scientific parsing/MD tests live in kite-studio-core & kite-md.

import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// oidn-webgpu uses extensionless relative imports handled by Vite; stub it in raw Node tests.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'oidn-webgpu') {
      return { shortCircuit: true, url: 'kite-mock-oidn:///oidn-webgpu' };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'kite-mock-oidn:///oidn-webgpu') {
      return { shortCircuit: true, format: 'module', source: 'export async function initUNetFromURL() {}' };
    }
    return nextLoad(url, context);
  },
});

import { createWorkbenchUI } from '../src/index.js';
import {
  KiteBridge,
  TauriTransport,
  WsTransport,
  MdExportKind,
} from '@kite-studio/bridge';
import { createRevisionGuard } from '../../../apps/shell-tauri/src/controllers/revisionGuard.js';
import { createAffinityController } from '../../../apps/shell-tauri/src/controllers/affinityController.js';
const { StudioEngine } = await import('@kite-studio/studio-pathtracer');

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

function sampleMdReport(overrides = {}) {
  return {
    session_id: 'md_ca1_1',
    align_mode: 'backbone',
    reference_frame: 242,
    analyzed_frames: 50,
    total_frames: 1001,
    stride: 2,
    mean_backbone_rmsd_angstrom: 1.15,
    max_backbone_rmsd_angstrom: 1.65,
    mean_ligand_rmsd_angstrom: 2.1,
    max_ligand_rmsd_angstrom: 4.5,
    mean_rg_angstrom: 17.52,
    mean_sasa_angstrom2: 12100.0,
    mean_buried_sasa_angstrom2: 230.0,
    compute_ms: 210,
    start_frame: 200,
    end_frame: 300,
    compute_sasa: true,
    sasa_max_samples: 40,
    hbond_cutoff_angstrom: 3.5,
    metal_cutoff_angstrom: 2.8,
    cluster_cutoff_angstrom: 1.5,
    fel_temperature_k: 300.0,
    report_revision: 1,
    frames: [
      { frame_index: 200, step: 10000000, time_ps: 20000, backbone_rmsd_angstrom: 1.1, ligand_rmsd_angstrom: 1.8, rg_angstrom: 17.5, hbond_count: 1, metal_coord_count: 2 },
      { frame_index: 242, step: 12100000, time_ps: 24200, backbone_rmsd_angstrom: 0.0, ligand_rmsd_angstrom: 0.0, rg_angstrom: 17.51, hbond_count: 1, metal_coord_count: 2 },
    ],
    rmsf: [{ chain: 'A', res_seq: 10, res_name: 'ALA', code1: 'A', rmsf_angstrom: 0.8, is_pocket: false }],
    hbonds: [],
    metals: [],
    pca_fel: { temperature_k: 300.0, points: [], basins: [], pc1_variance_pct: 40, pc2_variance_pct: 20, pc3_variance_pct: 10, fel_grid_size: 8, fel_grid_kcal: [], pc1_range: [-1, 1], pc2_range: [-1, 1] },
    clustering: { cutoff_angstrom: 1.5, total_frames: 50, clusters: [{ cluster_id: 1, size: 50, population_pct: 100, medoid_frame_index: 242, medoid_time_ps: 24200, mean_intra_rmsd_angstrom: 0.5 }], frame_cluster_ids: [1, 1] },
    dssp_timeline: { residue_labels: [], residue_keys: [], frame_indices: [200, 242], frame_times_ps: [20000, 24200], matrix_codes: [], frame_summaries: [], mean_helix_pct: 20, mean_sheet_pct: 30, mean_turn_pct: 10, mean_coil_pct: 40, dynamic_residues: [] },
    ...overrides,
  };
}

function getAllMdExportButtons(mount) {
  return [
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
  ].map((sel) => [sel, mount.querySelector(sel)]);
}

test('KS-41: Editing MD parameters while analysis is in flight preserves edits, marks report Outdated, and blocks stale exports', async () => {
  const { ui, mount, cleanup } = makeMockWorkbench();
  try {
    ui.setMdSession({
      session_id: 'md_ca1_1',
      title: 'CA1',
      frame_count: 1001,
      solute_atoms: 4100,
      protein_atoms: 4060,
      ligand_atoms: 39,
      metal_atoms: 1,
      start_time_ps: 0,
      end_time_ps: 100000,
      dt_ps: 100,
      has_box: true,
    });

    const felEl = mount.querySelector('#md-fel-temp');
    const refEl = mount.querySelector('#md-ref-frame');
    const strideEl = mount.querySelector('#md-stride');
    const startEl = mount.querySelector('#md-start-frame');
    const endEl = mount.querySelector('#md-end-frame');
    const hbondEl = mount.querySelector('#md-hbond-cutoff');
    const badgeEl = mount.querySelector('#md-analyze-badge');
    const feedbackEl = mount.querySelector('#md-param-feedback');

    // Sync initial valid params (Ref 242, [200,300), stride 2, 300 K)
    ui.syncMdAnalyzeInputs({
      reference_frame: 242,
      start_frame: 200,
      end_frame: 300,
      stride: 2,
      fel_temperature_k: 300,
    });
    const req300 = ui.getMdAnalyzeConfig();
    assert.equal(req300.fel_temperature_k, 300);

    // Controlled deferred promise simulating an in-flight Rust analysis at 300 K
    let resolveRun1;
    const run1Promise = new Promise((res) => { resolveRun1 = res; });
    ui.setMdBusy(true, 'Analyzing...');

    // While busy, user edits FEL temperature from 300 -> 500
    felEl.value = '500';
    felEl.dispatchEvent({ type: 'input' });
    assert.equal(felEl.value, '500');

    // Now the earlier 300 K analysis completes!
    resolveRun1(sampleMdReport({ fel_temperature_k: 300 }));
    const completedReport = await run1Promise;
    ui.setMdAnalysisReport(completedReport, req300, { syncInputs: false });
    ui.setMdBusy(false);

    // KS-41 core assertions: user's 500 edit MUST survive, report MUST be Outdated, exports MUST be disabled!
    assert.equal(felEl.value, '500', 'in-flight user edit 500 must NEVER be overwritten back to 300');
    assert.equal(ui.isMdReportStale(), true, 'report at 300 K must be flagged outdated when form holds 500');
    assert.equal(badgeEl.textContent, 'Outdated · Re-run');
    assert.match(feedbackEl.textContent, /FEL Temp 300 K → 500 K/);
    for (const [sel, btn] of getAllMdExportButtons(mount)) {
      assert.equal(btn.disabled, true, `${sel} must remain disabled while report is outdated`);
    }

    // Re-running with 500 K clears stale state and re-enables exports!
    const req500 = ui.getMdAnalyzeConfig();
    assert.equal(req500.fel_temperature_k, 500);
    ui.setMdAnalysisReport(sampleMdReport({ fel_temperature_k: 500, report_revision: 2 }), req500, { syncInputs: false });
    assert.equal(felEl.value, '500');
    assert.equal(ui.isMdReportStale(), false);
    for (const [sel, btn] of getAllMdExportButtons(mount)) {
      assert.equal(btn.disabled, false, `${sel} must re-enable after matching 500 K analysis`);
    }

    // Edit to INVALID value (-5) during an in-flight analysis preserves -5 + aria-invalid + blocks exports
    ui.setMdBusy(true, 'Analyzing...');
    felEl.value = '-5';
    felEl.dispatchEvent({ type: 'input' });
    ui.setMdAnalysisReport(sampleMdReport({ fel_temperature_k: 500, report_revision: 3 }), req500, { syncInputs: false });
    ui.setMdBusy(false);
    assert.equal(felEl.value, '-5');
    assert.equal(felEl.getAttribute('aria-invalid'), 'true');
    assert.equal(ui.isMdReportStale(), true);
    assert.equal(badgeEl.textContent, 'Invalid Params');
    for (const [sel, btn] of getAllMdExportButtons(mount)) {
      assert.equal(btn.disabled, true, `${sel} must stay disabled with invalid in-flight edit`);
    }

    // Edit other fields (Ref 242 -> 0, H-Bond 3.5 -> 4.0) while busy: all preserved!
    felEl.value = '500';
    felEl.dispatchEvent({ type: 'input' });
    ui.setMdBusy(true, 'Analyzing...');
    refEl.value = '0';
    refEl.dispatchEvent({ type: 'change' });
    hbondEl.value = '4.0';
    hbondEl.dispatchEvent({ type: 'input' });
    strideEl.value = '5';
    strideEl.dispatchEvent({ type: 'input' });
    ui.setMdAnalysisReport(sampleMdReport({ fel_temperature_k: 500, report_revision: 4 }), req500, { syncInputs: false });
    ui.setMdBusy(false);
    assert.equal(refEl.value, '0');
    assert.equal(hbondEl.value, '4.0');
    assert.equal(strideEl.value, '5');
    assert.equal(ui.isMdReportStale(), true);

    // Rapid 2nd request superseding slow 1st request via revisionGuard: late 1st response cannot clear busy or revert edits
    const guard = createRevisionGuard();
    const rev1 = guard.next();
    let resolveLate1;
    const p1 = new Promise((r) => { resolveLate1 = r; });
    ui.setMdBusy(true, 'Analyzing #1...');
    felEl.value = '350';
    felEl.dispatchEvent({ type: 'input' });

    const rev2 = guard.next();
    let resolveFast2;
    const p2 = new Promise((r) => { resolveFast2 = r; });
    resolveFast2(sampleMdReport({ fel_temperature_k: 350, reference_frame: 0, hbond_cutoff_angstrom: 4.0, stride: 5, report_revision: 5 }));
    const r2 = await p2;
    if (guard.isCurrent(rev2)) {
      ui.setMdAnalysisReport(r2, ui.getMdAnalyzeConfig(), { syncInputs: false });
      ui.setMdBusy(false);
    }
    // Now late rev1 arrives: MUST be ignored!
    resolveLate1(sampleMdReport({ fel_temperature_k: 300, report_revision: 4 }));
    await p1;
    assert.equal(guard.isCurrent(rev1), false);
    assert.equal(felEl.value, '350');
    assert.equal(ui.isMdReportStale(), false);

    // Explicit `.kiteproj` restore (`syncInputs: true`) DOES sync form inputs cleanly!
    ui.setMdAnalysisReport(
      sampleMdReport({ reference_frame: 120, start_frame: 100, end_frame: 200, stride: 4, fel_temperature_k: 298, report_revision: 9 }),
      null,
      { syncInputs: true }
    );
    assert.equal(refEl.value, '120');
    assert.equal(startEl.value, '100');
    assert.equal(endEl.value, '200');
    assert.equal(strideEl.value, '4');
    assert.equal(felEl.value, '298');
    assert.equal(ui.isMdReportStale(), false);
  } finally {
    cleanup();
  }
});

test('KS-39: Bridge transports forward expectedReportRevision and UI external-outdated marker disables exports', async () => {
  // 1. TauriTransport forwards expectedReportRevision when provided, omits when absent
  const tauriCalls = [];
  const tauri = new TauriTransport();
  tauri._invoke = async (cmd, payload) => {
    tauriCalls.push({ cmd, payload });
    return new Uint8Array([97, 44, 98]);
  };
  const bridgeTauri = new KiteBridge();
  bridgeTauri.transport = tauri;
  await bridgeTauri.exportMdCsv('md_1', MdExportKind.TimeSeries, { expectedReportRevision: 7 });
  await bridgeTauri.exportMdCsv('md_1', MdExportKind.Rmsf);
  assert.deepEqual(tauriCalls[0], {
    cmd: 'md_export_csv',
    payload: { sessionId: 'md_1', kind: 'time_series', expectedReportRevision: 7 },
  });
  assert.deepEqual(tauriCalls[1], {
    cmd: 'md_export_csv',
    payload: { sessionId: 'md_1', kind: 'rmsf' },
  });

  // 2. WsTransport appends ?expected_report_revision=7 query param when provided
  const wsUrls = [];
  const ws = new WsTransport('http://127.0.0.1:1', 'ws://127.0.0.1:1/ws');
  ws._getBuffer = async (path) => {
    wsUrls.push(path);
    return new Uint8Array([1, 2]).buffer;
  };
  await ws.exportMdCsv('md_1', MdExportKind.TimeSeries, { expectedReportRevision: 7 });
  await ws.exportMdCsv('md_1', MdExportKind.TimeSeries);
  assert.equal(wsUrls[0], '/api/md/sessions/md_1/export/time_series?expected_report_revision=7');
  assert.equal(wsUrls[1], '/api/md/sessions/md_1/export/time_series');

  // 3. External invalidation in workbench immediately disables all 12 export buttons
  const { ui, mount, cleanup } = makeMockWorkbench();
  try {
    ui.setMdSession({ session_id: 'md_1', title: 'CA1', frame_count: 1001, solute_atoms: 100, protein_atoms: 90, ligand_atoms: 10, metal_atoms: 0, start_time_ps: 0, end_time_ps: 1000, dt_ps: 1, has_box: true });
    ui.setMdAnalysisReport(sampleMdReport({ session_id: 'md_1', report_revision: 1 }), null, { syncInputs: true });
    assert.equal(ui.isMdReportStale(), false);
    ui.markMdReportOutdatedExternally('Backend MD analysis updated externally (Rev 2)');
    assert.equal(ui.isMdReportStale(), true);
    for (const [sel, btn] of getAllMdExportButtons(mount)) {
      assert.equal(btn.disabled, true, `${sel} must disable when external IPC updates cached MD report`);
    }
  } finally {
    cleanup();
  }
});

test('KS-40: Tab 5 Assay Endpoint Policy defaults to strict Auto, forwards selections, and resets on new input', async () => {
  const captured = [];
  const { ui, mount, cleanup } = makeMockWorkbench({
    onTab5EvaluateBenchmark: (req) => captured.push(req),
  });
  try {
    const epSelect = mount.querySelector('#aff5-endpoint-family');
    const textarea = mount.querySelector('#aff5-exp-textarea');
    const fileInput = mount.querySelector('#input-aff5-exp-file');
    const btnValidate = mount.querySelector('#btn-aff5-validate');
    const diagEl = mount.querySelector('#aff5-val-diagnostics');

    assert.ok(epSelect, '#aff5-endpoint-family select must exist');
    assert.equal(epSelect.value, '', 'must default to strict Auto (Single Endpoint)');

    textarea.value = 'compound_id,pKi\nTest1,9\nTest2,8\n';
    textarea.dispatchEvent({ type: 'input' });
    btnValidate.click();
    assert.equal(captured.length, 1);
    assert.equal(captured[0].endpoint_family, null);
    assert.equal(captured[0].allow_mixed_endpoints, false);

    // Explicit Ki selection
    epSelect.value = 'ki';
    epSelect.dispatchEvent({ type: 'change' });
    btnValidate.click();
    assert.equal(captured[1].endpoint_family, 'ki');
    assert.equal(captured[1].allow_mixed_endpoints, false);

    // Explicit opt-in mixed merge
    epSelect.value = 'mixed_explicit';
    epSelect.dispatchEvent({ type: 'change' });
    btnValidate.click();
    assert.equal(captured[2].endpoint_family, null);
    assert.equal(captured[2].allow_mixed_endpoints, true);

    // Verify createAffinityController forwards endpoint_family & allow_mixed_endpoints without dropping them
    const forwardedReqs = [];
    const ctrl = createAffinityController({
      bridge: {
        evaluateAffinityBenchmark: async (req) => {
          forwardedReqs.push(req);
          return { matched_count: 2 };
        },
      },
      getComplexId: () => '2HYY',
      getBatchId: () => 'batch_1',
    });
    await ctrl.evaluateAffinityBenchmark(captured[0]);
    await ctrl.evaluateAffinityBenchmark(captured[1]);
    await ctrl.evaluateAffinityBenchmark(captured[2]);
    assert.equal(forwardedReqs[0].endpoint_family, null);
    assert.equal(forwardedReqs[0].allow_mixed_endpoints, false);
    assert.equal(forwardedReqs[1].endpoint_family, 'ki');
    assert.equal(forwardedReqs[1].allow_mixed_endpoints, false);
    assert.equal(forwardedReqs[2].endpoint_family, null);
    assert.equal(forwardedReqs[2].allow_mixed_endpoints, true);

    // Uploading a new file MUST reset endpoint policy back to Auto (never leaking mixed_explicit!)
    fileInput.files = [{ name: 'new.csv', async text() { return 'compound_id,pKi\nTest1,9\n'; } }];
    fileInput.dispatchEvent({ type: 'change' });
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(epSelect.value, '', 'uploading a new file must reset explicit endpoint policy back to Auto');

    // Editing textarea also resets prior explicit choice
    epSelect.value = 'mixed_explicit';
    textarea.value = 'compound_id,IC50_nM\nTest1,10\n';
    textarea.dispatchEvent({ type: 'input' });
    assert.equal(epSelect.value, '', 'editing experimental text must reset explicit endpoint policy back to Auto');

    // Diagnostics surface used_endpoint_family provenance clearly
    ui.setTab5ValidationReport({
      source_label: 'batch:b1',
      total_predictions: 3,
      total_experimental: 2,
      matched_count: 2,
      active_cutoff_pk: 7.0,
      primary_method_id: 'hybrid_pk',
      used_value_column: 'SDF <pKi>',
      used_endpoint_family: 'Ki',
      used_unit_summary: 'pK → pK (from SDF tags)',
      skipped_rows_count: 1,
      censored_rows_count: 0,
      skipped_row_samples: ['record #2 (Test2): missing recognized experimental activity tag'],
      warnings: ['Skipped 1 SDF record(s): record #2 (Test2): missing recognized experimental activity tag'],
      methods: [],
      points: [],
    });
    assert.match(diagEl.textContent, /Endpoint: Ki/);
    assert.match(diagEl.textContent, /Test2/);
  } finally {
    cleanup();
  }
});

test('KS-43: Simulated WebGPU device loss rejects pending render immediately without hanging, ignores planned dispose, and recovers cleanly', async () => {
  const eng = new StudioEngine();
  let errorEvents = [];
  let denoiserDisposed = 0;
  let ptDisposed = 0;
  let rendererDisposed = 0;

  const mockCanvas = {
    width: 1064,
    height: 868,
    clientWidth: 1064,
    clientHeight: 868,
    style: {},
    getBoundingClientRect() { return { width: 1064, height: 868 }; },
    toDataURL() { return 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='; },
  };
  let resolveLostPromise;
  const mockDevice = {
    lost: new Promise((res) => { resolveLostPromise = res; }),
    limits: { maxTextureDimension2D: 8192 },
  };

  eng.canvas = mockCanvas;
  eng.renderBackend = 'webgpu';
  eng._rendererEpoch = 1;
  eng._logicalWidth = 1064;
  eng._logicalHeight = 868;
  eng.maxSamples = 96;
  eng.complete = false;
  eng.oidnComplete = false;
  eng.triangles = 1200;
  eng._onError = (e) => errorEvents.push(e);
  eng.renderer = {
    backend: { device: mockDevice },
    setSize() {},
    setPixelRatio() {},
    dispose() { rendererDisposed += 1; },
  };
  eng.pathTracer = {
    maxSamples: 96,
    scene: {},
    reset() {},
    dispose() { ptDisposed += 1; },
  };
  eng.denoiser = {
    complete: false,
    dispose() { denoiserDisposed += 1; },
  };
  eng._initParams = {
    preferWebGL: true, // In headless Node test, recovery exercises clean WebGL2 fallback factory without OS GPU driver calls
    webglRendererFactory: async () => ({
      setPixelRatio() {},
      setSize() {},
      render() {},
      dispose() {},
      domElement: mockCanvas,
      getContext() { return null; },
    }),
  };

  // Start a pending waitForRenderComplete() — previously this hung forever on device loss!
  const tStart = performance.now();
  const waitPromise = eng.waitForRenderComplete({ timeoutMs: 30000 });

  // Trigger genuine WebGPU device loss (Codex exact reason string)
  eng.simulateDeviceLostForTesting('A valid external Instance reference no longer exists.');

  await assert.rejects(
    waitPromise,
    /WebGPU device lost.*A valid external Instance reference no longer exists/i,
    'pending render promise must reject immediately on WebGPU device loss (zero hang!)'
  );
  const rejectMs = performance.now() - tStart;
  assert.ok(rejectMs < 1000, `expected immediate rejection, took ${rejectMs.toFixed(1)} ms`);

  const diagLost = eng.getDiagnostics();
  assert.equal(diagLost.deviceLost, true);
  assert.equal(diagLost.deviceLostCount, 1);
  assert.equal(diagLost.lastDeviceLostReason, 'A valid external Instance reference no longer exists.');
  assert.equal(denoiserDisposed, 1, 'dead OIDN denoiser must be disposed on loss');
  assert.equal(ptDisposed, 1, 'dead PathTracer must be disposed on loss');
  assert.equal(errorEvents.length, 1);

  // Subsequent waitForRenderComplete while lost must reject immediately too (no fake success)
  await assert.rejects(eng.waitForRenderComplete({ timeoutMs: 5000 }), /WebGPU device lost/i);
  assert.equal(eng.exportPngDataUrl(), null, 'lost device must never export a corrupt/blank PNG as success');

  // Recover device cleanly (advances epoch, clears deviceLost, increments recoveryCount, restores saved bundle & camera via applyCameraSnapshot!)
  let appliedSceneCount = 0;
  let restoredCamSnapshot = null;
  eng.complexKey = '2HYY';
  eng.cachedBundles.set('2HYY', { key: '2HYY' });
  eng._applySceneState = async () => { appliedSceneCount += 1; };
  eng.getCameraSnapshot = () => ({ position: [1, 2, 3], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 45 });
  const origApplyCam = eng.applyCameraSnapshot.bind(eng);
  eng.applyCameraSnapshot = async (snap) => {
    restoredCamSnapshot = snap;
    return await origApplyCam(snap);
  };
  const rec = await eng.recoverDevice({ reason: 'ks43_unit_recovery' });
  assert.equal(rec.recovered, true);
  assert.equal(appliedSceneCount, 1, 'recoverDevice must restore cached scene bundle');
  assert.deepEqual(restoredCamSnapshot?.position, [1, 2, 3], 'recoverDevice must call applyCameraSnapshot with saved camera');
  assert.ok(rec.rendererEpoch > 1);
  assert.equal(rendererDisposed, 1);
  const diagRec = eng.getDiagnostics();
  assert.equal(diagRec.deviceLost, false);
  assert.equal(diagRec.recoveryCount, 1);
  assert.equal(diagRec.deviceLostCount, 1, 'planned teardown during recovery must NOT double-increment deviceLostCount');

  // Late callback from old dead epoch (epoch 1) MUST be ignored after recovery (epoch 2)!
  eng._handleWebgpuDeviceLost({ reason: 'unknown', message: 'late old device callback' }, 1, mockDevice);
  assert.equal(eng.getDiagnostics().deviceLost, false, 'stale old-epoch callback must not corrupt recovered renderer');
  assert.equal(eng.getDiagnostics().deviceLostCount, 1);

  // Planned dispose() must NEVER increment deviceLostCount even if old device.lost resolves afterwards
  eng.dispose();
  resolveLostPromise({ reason: 'destroyed', message: 'planned dispose' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(eng.getDiagnostics().deviceLostCount, 1);
});
