// SPDX-License-Identifier: Apache-2.0
// Permanent Round 3 Post-Beta Regression Suite covering:
// KS-15 (MD pause metadata preservation),
// KS-16 (stale Pocket Hunter / foreign GridBox rejection),
// KS-18 / KS-09 (Score Batch & Affinity deterministic async race matrix + cross-project isolation),
// KS-10 (comparePoses deterministic out-of-order race),
// KS-19 (all 7 analysis panels reset + late async rejection),
// KS-20 (cancelled MP4/ZIP export never reports green Saved),
// KS-21 (pasted SDF dispatch + stale benchmark invalidation on edit & error),
// KS-24 (Batch Setup Wizard 6-pair persistence across Step 1 -> Step 2),
// KS-13 (honoring early user tab switch during async openProject).
//
// NOTE: This unit/controller suite uses explicit mock bridge & viewer stubs (labeled [MOCK])
// to deterministically force async race orderings. Real scientific calculations are verified
// separately via Rust tests and live desktop acceptance tests with real KITE Apex & Boltz-2.

import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

import { createWorkbenchUI } from '../src/index.js';

const BLENDER_CATALOG_URL = new URL('../../studio-pathtracer/src/blenderLookCatalog.js', import.meta.url).href;
const IMAGE_COMPOSITE_URL = new URL('../../studio-pathtracer/src/imageComposite.js', import.meta.url).href;
const MD_MOVIE_URL = new URL('../../studio-pathtracer/src/mdMovieExporter.js', import.meta.url).href;
const MD_STORYBOARD_URL = new URL('../../studio-pathtracer/src/mdMovieStoryboard.js', import.meta.url).href;
const MOL_GEOMETRY_URL = new URL('../../studio-pathtracer/src/molGeometry.js', import.meta.url).href;
const STUDIO_PATHTRACER_STUB_EXPORTS = `
  export * from ${JSON.stringify(BLENDER_CATALOG_URL)};
  export * from ${JSON.stringify(IMAGE_COMPOSITE_URL)};
  export * from ${JSON.stringify(MD_MOVIE_URL)};
  export * from ${JSON.stringify(MD_STORYBOARD_URL)};
  export { parsePDB } from ${JSON.stringify(MOL_GEOMETRY_URL)};
  export function computeBasisFromSnapshot() {
    return { right: { x: 1, y: 0, z: 0 }, up: { x: 0, y: 1, z: 0 }, forward: { x: 0, y: 0, z: 1 } };
  }
  export function levelUpVector() {
    return [0, 1, 0];
  }
`;

const VOID_TAGS = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);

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
  get textContent() {
    return this.text;
  }
  toHtml() {
    return this.text;
  }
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
    this._value = attrs.value !== undefined ? String(attrs.value) : '';
    this._checked = Object.prototype.hasOwnProperty.call(attrs, 'checked');
    this._disabled = Object.prototype.hasOwnProperty.call(attrs, 'disabled');
    this._syncDataset();
  }

  _syncDataset() {
    const ds = {};
    for (const [k, v] of Object.entries(this.attributes)) {
      if (k.startsWith('data-')) ds[toCamelCase(k)] = v;
    }
    this.dataset = new Proxy(ds, {
      set: (target, prop, val) => {
        target[prop] = String(val);
        const kebab = String(prop).replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
        this.attributes[`data-${kebab}`] = String(val);
        return true;
      },
    });
  }

  get id() { return this.attributes.id || ''; }
  set id(v) { this.attributes.id = String(v); }
  get className() { return this.attributes.class || ''; }
  set className(v) { this.attributes.class = String(v); }
  get classList() {
    const el = this;
    const getSet = () => new Set((el.attributes.class || '').split(/\s+/).map((s) => s.trim()).filter(Boolean));
    return {
      contains: (cls) => getSet().has(cls),
      add: (...classes) => { const s = getSet(); for (const c of classes) s.add(c); el.attributes.class = Array.from(s).join(' '); },
      remove: (...classes) => { const s = getSet(); for (const c of classes) s.delete(c); el.attributes.class = Array.from(s).join(' '); },
      toggle: (cls, force) => {
        const s = getSet();
        const shouldAdd = force !== undefined ? Boolean(force) : !s.has(cls);
        if (shouldAdd) s.add(cls); else s.delete(cls);
        el.attributes.class = Array.from(s).join(' ');
        return shouldAdd;
      },
    };
  }
  get value() {
    if (this.tagName === 'select') {
      if (this._value !== '') return this._value;
      const opts = this.querySelectorAll('option');
      const selected = opts.find((o) => o.hasAttribute('selected'));
      return selected ? selected.getAttribute('value') ?? selected.textContent : opts[0]?.getAttribute('value') ?? '';
    }
    return this._value;
  }
  set value(v) { this._value = String(v); this.attributes.value = this._value; }
  get checked() { return this._checked; }
  set checked(v) { this._checked = Boolean(v); }
  get disabled() { return this._disabled; }
  set disabled(v) { this._disabled = Boolean(v); }
  get min() { return this.attributes.min ?? ''; }
  set min(v) { this.attributes.min = String(v); }
  get max() { return this.attributes.max ?? ''; }
  set max(v) { this.attributes.max = String(v); }
  get title() { return this.attributes.title ?? ''; }
  set title(v) { this.attributes.title = String(v); }
  getAttribute(name) {
    const key = String(name).toLowerCase();
    return Object.prototype.hasOwnProperty.call(this.attributes, key) ? this.attributes[key] : null;
  }
  hasAttribute(name) { return Object.prototype.hasOwnProperty.call(this.attributes, String(name).toLowerCase()); }
  setAttribute(name, value) {
    const key = String(name).toLowerCase();
    this.attributes[key] = String(value);
    if (key.startsWith('data-')) this._syncDataset();
  }
  removeAttribute(name) { delete this.attributes[String(name).toLowerCase()]; }
  get textContent() { return this.children.map((c) => c.textContent).join(''); }
  set textContent(v) { this.children = [new MockTextNode(v)]; }
  get innerHTML() { return this.children.map((c) => c.toHtml()).join(''); }
  set innerHTML(html) {
    this.children = parseHtmlFragment(String(html));
    for (const c of this.children) {
      if (c && typeof c === 'object') c.parentNode = this;
    }
    if (this.tagName === 'select') {
      const opts = this.querySelectorAll('option');
      const selected = opts.find((o) => o.hasAttribute('selected'));
      this._value = selected ? selected.getAttribute('value') ?? selected.textContent : opts[0]?.getAttribute('value') ?? '';
    }
  }
  get nextSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.children.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentNode.children.length ? this.parentNode.children[idx + 1] : null;
  }
  removeChild(node) {
    const idx = this.children.indexOf(node);
    if (idx >= 0) { this.children.splice(idx, 1); if (node && typeof node === 'object') node.parentNode = null; }
    return node;
  }
  appendChild(node) {
    if (node?.parentNode) node.parentNode.removeChild(node);
    this.children.push(node);
    if (node && typeof node === 'object') node.parentNode = this;
    return node;
  }
  insertBefore(node, refNode) {
    if (node?.parentNode) node.parentNode.removeChild(node);
    const idx = refNode ? this.children.indexOf(refNode) : -1;
    if (idx >= 0) this.children.splice(idx, 0, node); else this.children.push(node);
    if (node && typeof node === 'object') node.parentNode = this;
    return node;
  }
  toHtml() {
    const attrStr = Object.entries(this.attributes).map(([k, v]) => (v === '' ? k : `${k}="${v}"`)).join(' ');
    const open = attrStr ? `<${this.tagName} ${attrStr}>` : `<${this.tagName}>`;
    if (VOID_TAGS.has(this.tagName)) return open;
    return `${open}${this.innerHTML}</${this.tagName}>`;
  }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  removeEventListener(type, fn) {
    if (!this.listeners.has(type)) return;
    this.listeners.set(type, this.listeners.get(type).filter((f) => f !== fn));
  }
  dispatchEvent(type, extra = {}) {
    const evt = {
      type,
      target: extra.target || this,
      currentTarget: this,
      preventDefault() {},
      stopPropagation() { this._stopped = true; },
      ...extra,
    };
    let cur = this;
    while (cur) {
      const fns = cur.listeners?.get(type) || [];
      for (const fn of fns) fn({ ...evt, currentTarget: cur });
      if (evt._stopped || type === 'change' || type === 'input') break;
      cur = cur.parentNode;
    }
  }
  click() { this.dispatchEvent('click'); }
  _matchesSimpleSelector(sel) {
    let rest = sel.trim();
    if (!rest) return false;
    const tagMatch = /^([a-zA-Z][a-zA-Z0-9-]*)/.exec(rest);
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
    sel._value = chosen ? chosen.getAttribute('value') ?? chosen.textContent : opts[0]?.getAttribute('value') ?? '';
  }
  return root.children;
}

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

const DEFAULT_COMPLEXES = [
  { id: '2HYY', name: 'ABL1 (2HYY)', ligand_res: 'STI', ligand_atom_count: 37 },
  { id: '3HTB', name: 'T4L (3HTB)', ligand_res: 'JZ4', ligand_atom_count: 10 },
  { id: '4DFR', name: 'DHFR (4DFR)', ligand_res: 'MTX', ligand_atom_count: 33 },
];
const DEFAULT_PRESETS = [{ id: 'active-scene', label: 'Active Scene' }];

test('KS-15: MD Pause preserves time, RMSD, and Rg while explicit null and frame change clear stale metrics', () => {
  const mount = new MockElement('div');
  const ui = createWorkbenchUI({ mount, complexes: DEFAULT_COMPLEXES, presets: DEFAULT_PRESETS });

  // Active playback frame 255/1001 (0-based frameIndex 254)
  ui.setMdFrameState({
    frameIndex: 254,
    totalFrames: 1001,
    timePs: 25400.0,
    rmsdAngstrom: 1.25,
    rgAngstrom: 17.58,
    playing: true,
  });
  const readout = mount.querySelector('#md-frame-readout');
  assert.match(readout.textContent, /Frame 255 \/ 1001/);
  assert.match(readout.textContent, /25400\.0 ps/);
  assert.match(readout.textContent, /RMSD 1\.25 Å/);
  assert.match(readout.textContent, /Rg 17\.58 Å/);

  // Pause passes partial state (playing: false without timePs/rmsd/rg) -> MUST preserve all 3 values!
  ui.setMdFrameState({ playing: false, frameIndex: 254, totalFrames: 1001 });
  assert.match(readout.textContent, /Frame 255 \/ 1001/);
  assert.match(readout.textContent, /25400\.0 ps/, 'KS-15: pause must NEVER collapse time to 0.0 ps');
  assert.match(readout.textContent, /RMSD 1\.25 Å/, 'KS-15: pause must preserve RMSD');
  assert.match(readout.textContent, /Rg 17\.58 Å/, 'KS-15: pause must preserve Rg');

  // Genuine frame 0 with 0.0 ps renders Frame 1 / 1001 · 0.0 ps accurately
  ui.setMdFrameState({ frameIndex: 0, totalFrames: 1001, timePs: 0.0, rmsdAngstrom: 0.0, rgAngstrom: 17.12, playing: false });
  assert.match(readout.textContent, /Frame 1 \/ 1001/);
  assert.match(readout.textContent, /0\.0 ps/);
  assert.match(readout.textContent, /RMSD 0\.00 Å/);

  // Explicit null clears optional metrics
  ui.setMdFrameState({ frameIndex: 0, totalFrames: 1001, rmsdAngstrom: null, rgAngstrom: null });
  assert.doesNotMatch(readout.textContent, /RMSD/);
  assert.doesNotMatch(readout.textContent, /Rg/);

  // Moving to a different frame without metrics must NOT carry over prior frame's RMSD/Rg
  ui.setMdFrameState({ frameIndex: 10, totalFrames: 1001, timePs: 1000.0, rmsdAngstrom: 1.42, rgAngstrom: 17.80 });
  assert.match(readout.textContent, /RMSD 1\.42 Å/);
  ui.setMdFrameState({ frameIndex: 11, totalFrames: 1001, timePs: 1100.0 });
  assert.match(readout.textContent, /Frame 12 \/ 1001/);
  assert.match(readout.textContent, /1100\.0 ps/);
  assert.doesNotMatch(readout.textContent, /1\.42/, 'Frame advance must not leak prior frame RMSD');
});

test('KS-20: Cancelled MP4/ZIP export never displays green Saved message', () => {
  const mount = new MockElement('div');
  const ui = createWorkbenchUI({ mount, complexes: DEFAULT_COMPLEXES, presets: DEFAULT_PRESETS });
  const badge = mount.querySelector('#md-movie-badge');
  const progress = mount.querySelector('#md-movie-progress-text');

  ui.setMdMovieProgress({ active: false, percent: 100, saved: false, saveCancelled: true, stage: 'MP4 save cancelled — file was not written.' });
  assert.match(badge.textContent, /Save Cancelled/i);
  assert.doesNotMatch(badge.textContent, /^Saved/i);
  assert.doesNotMatch(progress.textContent, /Saved \.mp4/i);

  ui.setMdMovieProgress({ active: false, percent: 100, saved: false, encodedOnly: true, stage: 'Encoded in memory (not written to disk).' });
  assert.match(badge.textContent, /Encoded/i);
  assert.doesNotMatch(badge.textContent, /^Saved/i);

  ui.setMdMovieProgress({ active: false, done: true, percent: 100, saved: true, savedLabel: 'Saved .mp4', message: 'Saved movie.mp4 (420 KB)' });
  assert.match(badge.textContent, /Saved/i);
});

test('KS-21 UI: Pasted raw SDF routes to experimental_sdf and edits/errors immediately invalidate stale benchmark KPIs', async () => {
  const mount = new MockElement('div');
  let receivedPayload = null;
  let shouldFail = false;

  const ui = createWorkbenchUI({
    mount,
    complexes: DEFAULT_COMPLEXES,
    presets: DEFAULT_PRESETS,
    onTab5EvaluateBenchmark: async (payload) => {
      receivedPayload = payload;
      if (shouldFail) {
        ui.setTab5ValidationReport(null, { failed: true });
        return null;
      }
      const rep = {
        matched_count: 3,
        total_experimental: 3,
        active_cutoff_pk: 7.0,
        primary_method_id: 'hybrid_pk',
        methods: [{
          method_id: 'hybrid_pk',
          label: 'Boltz-2 Hybrid pK',
          n_matched: 3,
          spearman_rho: 0.991,
          pearson_r: 0.988,
          kendall_tau_b: 0.950,
          rmse_pk: 0.42,
          mae_pk: 0.31,
          roc_auc: 1.0,
          ef_5pct: 2.0,
          ef_10pct: 2.0,
        }],
        points: [
          { compound_id: 'LIG1', experimental_pk: 8.5, hybrid_pk: 8.2, is_active: true },
          { compound_id: 'LIG2', experimental_pk: 7.1, hybrid_pk: 7.0, is_active: true },
          { compound_id: 'LIG3', experimental_pk: 5.2, hybrid_pk: 5.5, is_active: false },
        ],
      };
      ui.setTab5ValidationReport(rep);
      return rep;
    },
  });

  const expText = mount.querySelector('#aff5-exp-textarea');
  const btnVal = mount.querySelector('#btn-aff5-validate');
  const kpiRho = mount.querySelector('#aff5-kpi-rho');
  const valBadge = mount.querySelector('#aff5-val-badge');

  // Paste raw multi-record SDF directly WITHOUT "# Loaded SDF" comment!
  expText.value = 'LIG1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n> <pK>\n8.5\n\n$$$$\nLIG2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n> <pK>\n7.1\n\n$$$$\n';
  btnVal.click();
  await new Promise((r) => setTimeout(r, 15));

  assert.ok(receivedPayload, 'Expected benchmark handler call');
  assert.ok(receivedPayload.experimental_sdf, 'Raw pasted SDF must be sent as experimental_sdf');
  assert.equal(receivedPayload.experimental_csv, null);
  assert.equal(kpiRho.textContent, '0.991');

  // Editing textarea immediately invalidates stale benchmark KPIs
  expText.value = 'corrupt_only_one_column';
  expText.dispatchEvent('input');
  assert.equal(kpiRho.textContent, '—', 'Editing benchmark input must clear stale Spearman rho immediately');

  // Failed evaluation must NEVER restore previous valid metrics
  shouldFail = true;
  btnVal.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(kpiRho.textContent, '—', 'Failed benchmark must leave stale metrics cleared');
  assert.match(valBadge.textContent, /Error/i);
});

test('KS-24: Batch Setup Wizard preserves 6 pairs from Step 1 to Step 2 and clears only on explicit Clear Matrix', async () => {
  const mount = new MockElement('div');
  const resolveCalls = [];
  const customTargets = [
    { id: 'PROT_A', name: 'Target A', ligand_res: 'LIG', ligand_atom_count: 20 },
    { id: 'PROT_B', name: 'Target B', ligand_res: 'LIG', ligand_atom_count: 15 },
    { id: 'PROT_C', name: 'Target C', ligand_res: 'LIG', ligand_atom_count: 25 },
  ];
  const ui = createWorkbenchUI({
    mount,
    complexes: customTargets,
    presets: DEFAULT_PRESETS,
    onResolveCampaign: async ({ campaign: spec, targets }) => {
      resolveCalls.push({ spec: structuredClone(spec), targetCount: targets.length });
      const totalPairs = spec.assignments.length === 0 ? 0 : targets.length * 2;
      return {
        targets: targets.map((t) => ({
          complex_id: t.complex_id,
          ligand_ids: totalPairs > 0 ? ['LIG_1', 'LIG_2'] : [],
        })),
        total_pairs: totalPairs,
        unique_ligand_count: totalPairs > 0 ? 2 : 0,
        deduped_pair_count: 0,
        plan_digest: 'abc12345',
        warnings: [],
        blockers: totalPairs === 0 ? ['No pairs assigned'] : [],
      };
    },
  });

  ui.setLigandLibrary([
    { ligand_id: 'LIG_1', name: 'Imatinib', atom_count: 37, format: 'sdf' },
    { ligand_id: 'LIG_2', name: 'Dasatinib', atom_count: 33, format: 'sdf' },
  ]);

  const btnOpen = mount.querySelector('#btn-open-batch-wizard');
  btnOpen.click();
  await new Promise((r) => setTimeout(r, 20));

  const spec1 = ui.getCampaignSpec();
  assert.ok(spec1.assignments.length > 0, 'KS-24: Opening wizard with 3 targets & 2 ligands must seed default assignments');
  const summary = mount.querySelector('#wiz-footer-summary');
  assert.match(summary.textContent, /6 pairs/, `Step 1 must show 6 pairs, got: ${summary.textContent}`);

  // Advance to Step 2 (Pockets) -> MUST STILL show 6 pairs (zero drop to 0!)
  const nextBtn = mount.querySelector('#btn-wiz-next');
  nextBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.match(summary.textContent, /6 pairs/, `KS-24: Step 2 must still show 6 pairs, got: ${summary.textContent}`);
  assert.ok(resolveCalls.length >= 1 && resolveCalls.every((c) => c.spec.assignments.length > 0));

  // Advance to Step 3 (Ligands), click Clear Matrix -> drops cleanly to 0 pairs
  nextBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  const clearBtn = mount.querySelector('#btn-wiz-map-clear');
  clearBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.match(summary.textContent, /0 pairs/, `Clear Matrix must drop cleanly to 0 pairs, got: ${summary.textContent}`);

  // All x All restores 6 pairs
  const allBtn = mount.querySelector('#btn-wiz-map-all');
  allBtn.click();
  await new Promise((r) => setTimeout(r, 20));
  assert.match(summary.textContent, /6 pairs/, `All x All must restore 6 pairs, got: ${summary.textContent}`);
});

test('KS-16 / KS-18 / KS-09 / KS-10 / KS-19 / KS-13 main.js controller data-integrity & deterministic async race matrix [MOCK bridge/viewer]', async (t) => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const prevClearInterval = globalThis.clearInterval;
  const activeIntervals = [];
  const appMount = new MockElement('div', { id: 'app' });

  const bridgeRealUrl = new URL('../../bridge/src/index.js', import.meta.url).href;
  const uiRealUrl = new URL('../src/index.js', import.meta.url).href;
  const sceneRealUrl = new URL('../../scene/src/index.js', import.meta.url).href;

  const S = {
    pocketDeferreds: [],
    medchemDeferreds: [],
    scoreBatchDeferreds: [],
    rescoreDeferreds: [],
    compareDeferreds: [],
    openProjectDeferreds: [],
    setGridBoxCalls: [],
    deferNextPocket: false,
    deferNextMedchem: false,
    deferNextScoreBatch: false,
    deferNextRescore: false,
    deferNextCompare: false,
    deferNextOpenProject: false,
    pocketOverlayCleared: 0,
  };

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@kite-studio/ui/theme.css') return { shortCircuit: true, url: 'kite-r3-mock:///theme.css' };
      if (specifier === '@kite-studio/ui') return { shortCircuit: true, url: uiRealUrl };
      if (specifier === '@kite-studio/scene') return { shortCircuit: true, url: sceneRealUrl };
      if (specifier === '@kite-studio/viewer-molstar') return { shortCircuit: true, url: 'kite-r3-mock:///molstar' };
      if (specifier === '@kite-studio/studio-pathtracer') return { shortCircuit: true, url: 'kite-r3-mock:///studio' };
      if (specifier === '@kite-studio/bridge') return { shortCircuit: true, url: `kite-r3-bridge:///${encodeURIComponent(bridgeRealUrl)}` };
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-r3-mock:///theme.css') return { shortCircuit: true, format: 'module', source: 'export default "";' };
      if (url === 'kite-r3-mock:///molstar') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export class MolstarViewer {
              async init() {}
              async loadPdbText() { return { ligandCentroid: [14.8, 16.8, 17.2] }; }
              async applyPoseCoords() {}
              setRepresentations() {}
              setViewOptics() {}
              setGridBox() {}
              setMeasurements() {}
              setResidueLabels() {}
              applySceneAppearance() {}
              setPocketOverlay(p) { if (!p || p.length === 0) globalThis.__R3_TEST_STATE__.pocketOverlayCleared += 1; }
              setMutantOverlay() {}
              setPharmacophoreOverlay() {}
              setDensityMesh() {}
              setHydrositeOverlay() {}
              setStrainOverlay() {}
              resize() {}
              getStats() { return { fps: 60 }; }
              getCameraSnapshot() { return { position: [0,0,40], target: [0,0,0], up: [0,1,0], fovDeg: 40 }; }
              setCameraSnapshot() {}
            }
          `,
        };
      }
      if (url === 'kite-r3-mock:///studio') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_STUB_EXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'Human ABL1 Kinase (2HYY)', ligandRes: 'STI' },
              '3HTB': { title: 'T4 Lysozyme (3HTB)', ligandRes: 'JZ4' },
              '4DFR': { title: 'DHFR (4DFR)', ligandRes: 'MTX' },
            };
            export const PRESET_DEFINITIONS = [{ id: 'active-scene', label: 'Active Scene' }];
            export class StudioEngine {
              async init() {}
              async setComplexFromPdb() {}
              async setLigandPoseStatic() {}
              async setSceneAppearance() {}
              async setPreset() {}
              setOverlayLabels() {}
              setLabelLayer() {}
              getCameraSnapshot() { return { position: [0,0,40], target: [0,0,0], up: [0,1,0], fovDeg: 40 }; }
              async applyCameraSnapshot(s) { return s; }
              fitFullView() { return { position: [0,0,60], target: [0,0,0], up: [0,1,0], fovDeg: 36 }; }
              focusPocketView() { return { position: [0,0,20], target: [0,0,0], up: [0,1,0], fovDeg: 36 }; }
              projectBoundsToNdc() { return { clipped: false, marginTopPct: 12, marginBottomPct: 12, marginLeftPct: 12, marginRightPct: 12 }; }
              getPngExportCapabilities() { return { renderBackend: 'webgl2', maxTextureDimension2D: 8192, maxPixels: 20000000, viewportWidth: 1064, viewportHeight: 868 }; }
              resize() {}
              getState() { return { stage: 'standby', complete: false }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-r3-bridge:///')) {
        const realHref = decodeURIComponent(url.slice('kite-r3-bridge:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realHref)};
            export * from ${JSON.stringify(realHref)};
            export function createKiteBridge(options) {
              const b = realBridge.createKiteBridge(options);
              Object.defineProperty(b, 'transportKind', { get: () => 'ws', configurable: true });
              const S = globalThis.__R3_TEST_STATE__;
              b.setGridBox = async (id, gbox) => { S.setGridBoxCalls.push({ id, gbox }); return gbox; };
              b.autoGridBox = async (id) => {
                if (id === '3HTB') return { center: [22.9235, -25.375, -2.7595], size: [15.4, 14.0, 14.0], padding_angstrom: 4.0 };
                return { center: [14.8775, 16.836, 17.241], size: [23.9, 21.6, 16.8], padding_angstrom: 4.0 };
              };
              b.discoverPockets = async (req) => {
                if (S.deferNextPocket) {
                  S.deferNextPocket = false;
                  return await new Promise((resolve, reject) => S.pocketDeferreds.push({ req, resolve, reject }));
                }
                if (req.complex_id === '2HYY') {
                  return {
                    complex_id: '2HYY',
                    druggable_count: 1,
                    pockets: [{
                      pocket_id: 1,
                      rank: 1,
                      druggability_score: 0.91,
                      volume_angstrom3: 612,
                      center: [14.683445, 15.079635, 17.935152],
                      box_size: [20, 20, 20],
                      lining_residues: ['A:318'],
                      alpha_spheres: [],
                    }],
                  };
                }
                return {
                  complex_id: req.complex_id,
                  druggable_count: 1,
                  pockets: [{
                    pocket_id: 1,
                    rank: 1,
                    druggability_score: 0.72,
                    volume_angstrom3: 280,
                    center: [22.9, -25.3, -2.7],
                    box_size: [16, 16, 16],
                    lining_residues: ['A:99'],
                    alpha_spheres: [],
                  }],
                };
              };
              b.analyzeMedchem = async (req) => {
                if (S.deferNextMedchem) {
                  S.deferNextMedchem = false;
                  return await new Promise((resolve, reject) => S.medchemDeferreds.push({ req, resolve, reject }));
                }
                return {
                  complex_id: req.complex_id,
                  ligand_name: req.complex_id === '2HYY' ? 'Imatinib' : 'JZ4',
                  ligand_efficiency: 0.34,
                  admet: {
                    formula: req.complex_id === '2HYY' ? 'C29H31N7O' : 'C9H10O',
                    mw_da: req.complex_id === '2HYY' ? 493.6 : 134.2,
                    clogp: req.complex_id === '2HYY' ? 4.59 : 1.35,
                    hbd: 2,
                    hba: 7,
                    tpsa_a2: 86.3,
                    rotatable_bonds: 7,
                    qed: 0.39,
                    lipinski_violations: 0,
                    cns_mpo: 3.8,
                    pains_alerts: [],
                  },
                  exit_vectors: [],
                };
              };
              b.runPointMutation = async (req) => ({
                complex_id: req.complex_id,
                mutation_label: 'T315I',
                ddg_kcal_mol: 2.15,
                clash_count: 3,
                mutant_atoms: [],
                summary: 'Steric clash at gatekeeper',
              });
              b.runDockingJob = async (spec) => ({
                run_id: 1,
                complex_id: spec.complex_id || '2HYY',
                pipeline: 'dock',
                profile: 'hop',
                engine_mode: 'kite-apex:hop',
                active_engines: ['kite_ga'],
                cnn_device: 'cpu',
                seed: 20261201,
                grid_box: spec.grid_box,
                ligand_centroid: [14.8, 16.8, 17.2],
                poses: [
                  { pose_id: 1, source_engine: 'kite_ga', cnn_score: 0.85, cnn_affinity_pk: 8.4, native_score: -79.4, affinity_kcal: -11.5, coords_centered: new Array(37 * 3).fill(0) },
                  { pose_id: 2, source_engine: 'kite_ga', cnn_score: 0.72, cnn_affinity_pk: 7.8, native_score: -70.1, affinity_kcal: -10.6, coords_centered: new Array(37 * 3).fill(0.1) },
                ],
              });
              b.runApexRescore = async (req) => {
                if (S.deferNextRescore) {
                  S.deferNextRescore = false;
                  return await new Promise((resolve, reject) => S.rescoreDeferreds.push({ req, resolve, reject }));
                }
                return { updated_run: { run_id: req.run_id, complex_id: '2HYY', poses: [] } };
              };
              b.runUniversalScoreBatch = async (req, { onProgress } = {}) => {
                onProgress?.({ percent: 30, stage: 'Scoring batch' });
                if (S.deferNextScoreBatch) {
                  S.deferNextScoreBatch = false;
                  return await new Promise((resolve, reject) => S.scoreBatchDeferreds.push({ req, resolve, reject }));
                }
                return {
                  complex_id: req.complex_id,
                  mode: 'hybrid',
                  total_items: 1,
                  completed_items: 1,
                  elapsed_ms: 400,
                  gpu_device: 'RTX 4070',
                  items: [{ item_id: 'P1', name: 'P1', status: 'completed', est_pk: 8.1, hybrid_pk: 8.1, s_rank: 0.88, p_bind: 0.95, head1: 0.1, head2: 0.1 }],
                };
              };
              b.comparePoses = async (req) => {
                if (S.deferNextCompare) {
                  S.deferNextCompare = false;
                  return await new Promise((resolve, reject) => S.compareDeferreds.push({ req, resolve, reject }));
                }
                return {
                  complex_id: req.complex_id,
                  reference_label: 'Crystal',
                  candidates: [{ label: 'Pose 1', rmsd_angstrom: 0.9, tanimoto_ifp: 0.85, hbond_count: 3, conserved_residues: ['A:318'], gained_residues: [], lost_residues: [] }],
                };
              };
              b.loadProject = async () => {
                if (S.deferNextOpenProject) {
                  S.deferNextOpenProject = false;
                  return await new Promise((resolve, reject) => S.openProjectDeferreds.push({ resolve, reject }));
                }
                return { opened: false, cancelled: true };
              };
              b.getProjectAudit = async () => ({ active_project: null, integrity: null, run_manifests: [] });
              return b;
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  globalThis.__R3_TEST_STATE__ = S;
  globalThis.window = { location: { search: '', origin: 'http://localhost:5180' }, crossOriginIsolated: false, addEventListener() {} };
  globalThis.document = {
    getElementById(id) { return id === 'app' ? appMount : null; },
    createElement(tag) { return new MockElement(tag); },
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };
  globalThis.clearInterval = (id) => prevClearInterval(id);

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) prevClearInterval(id);
    globalThis.setInterval = prevSetInterval;
    globalThis.clearInterval = prevClearInterval;
    delete globalThis.__R3_TEST_STATE__;
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRaf;
  });

  await import(new URL('../../../apps/shell-tauri/src/main.js?r3IntegrityTest=1', import.meta.url).href);
  const deadline = Date.now() + 5000;
  while (!globalThis.window.__KITE_STUDIO__ && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
  const api = globalThis.window.__KITE_STUDIO__;
  assert.ok(api, 'window.__KITE_STUDIO__ must initialize');

  // --- KS-16 & KS-19: Populate Pocket Hunter + MedChem on 2HYY, switch to 3HTB ---
  const btnScanPockets = appMount.querySelector('#btn-discover-pockets');
  btnScanPockets.click();
  await new Promise((r) => setTimeout(r, 25));
  assert.match(appMount.querySelector('#pocket-hunter-badge')?.textContent || '', /1 pocket/i);

  const btnMedchem = appMount.querySelector('#btn-medchem-analyze');
  btnMedchem.click();
  await new Promise((r) => setTimeout(r, 25));
  assert.match(appMount.querySelector('#medchem-admet-host')?.textContent || '', /4\.59/);

  // Launch late-resolving Pocket Hunter & MedChem requests on 2HYY right before switching to 3HTB
  S.deferNextPocket = true;
  btnScanPockets.click();
  S.deferNextMedchem = true;
  btnMedchem.click();
  await new Promise((r) => setTimeout(r, 15));

  // Switch to 3HTB
  await api.setComplex('3HTB');
  const box3htbBefore = api.getGridBox();
  assert.ok(Math.abs(box3htbBefore.center[0] - 22.9235) < 0.05, `3HTB GridBox center should be ~22.92, got ${box3htbBefore.center[0]}`);

  // All panels cleared immediately on switch
  assert.match(appMount.querySelector('#pocket-hunter-badge')?.textContent || '', /Idle/i);
  assert.doesNotMatch(appMount.querySelector('#medchem-admet-host')?.textContent || '', /4\.59/, 'KS-19: 2HYY cLogP 4.59 must be cleared on 3HTB');

  // Late 2HYY pocket & MedChem responses resolve AFTER switch -> MUST NOT populate 3HTB!
  S.pocketDeferreds[0].resolve({
    complex_id: '2HYY',
    druggable_count: 1,
    pockets: [{ pocket_id: 99, rank: 1, druggability_score: 0.99, volume_angstrom3: 900, center: [14.683445, 15.079635, 17.935152], box_size: [20, 20, 20], lining_residues: ['A:318'], alpha_spheres: [] }],
  });
  S.medchemDeferreds[0].resolve({
    complex_id: '2HYY',
    ligand_name: 'StaleImatinib',
    ligand_efficiency: 0.34,
    admet: { formula: 'C29H31N7O', mw_da: 493.6, clogp: 4.59, hbd: 2, hba: 7, tpsa_a2: 86.3, rotatable_bonds: 7, qed: 0.39, lipinski_violations: 0, cns_mpo: 3.8, pains_alerts: [] },
    exit_vectors: [],
  });
  await new Promise((r) => setTimeout(r, 25));
  assert.match(appMount.querySelector('#pocket-hunter-badge')?.textContent || '', /Idle/i, 'KS-16: late 2HYY pocket scan must NOT repopulate 3HTB');
  assert.doesNotMatch(appMount.querySelector('#medchem-admet-host')?.textContent || '', /4\.59/, 'KS-19: late 2HYY MedChem must NOT repopulate 3HTB');

  // Direct foreign pocket -> GridBox injection MUST be rejected and leave 3HTB box intact!
  const stalePocketRejection = api.sendPocketToGridBox({
    pocket_id: 1,
    center: [14.683445, 15.079635, 17.935152],
    box_size: [20, 20, 20],
    _context: { complexId: '2HYY', complexEpoch: 1, projectEpoch: 1 },
  });
  assert.equal(stalePocketRejection, false, 'KS-16: stale 2HYY pocket transfer to 3HTB MUST return false');
  const box3htbAfter = api.getGridBox();
  assert.deepEqual(box3htbAfter.center, box3htbBefore.center, 'KS-16: 3HTB GridBox must remain untouched');

  // --- KS-18 / KS-09: Deterministic Score Batch async race matrix ---
  await api.setComplex('2HYY');
  // Race 1: Start Score Batch A on 2HYY -> switch to 3HTB -> A resolves late -> 3HTB stays clean!
  S.deferNextScoreBatch = true;
  const race1P = api.runTab5UniversalScoreBatch({
    items: [{ name: 'lig_2hyy.sdf', content: 'MOCK_SDF' }],
  });
  await new Promise((r) => setTimeout(r, 15));
  await api.setComplex('3HTB');
  S.scoreBatchDeferreds[0].resolve({
    complex_id: '2HYY',
    mode: 'hybrid',
    total_items: 1,
    completed_items: 1,
    elapsed_ms: 500,
    gpu_device: 'RTX 4070',
    items: [{ item_id: 'STALE_2HYY_POSE', name: 'STALE_2HYY_POSE', status: 'completed', est_pk: 9.99, hybrid_pk: 9.99, s_rank: 0.99, p_bind: 0.99 }],
  });
  await race1P;
  assert.equal(api.getTab5State()?.lastUniversalReport, null, 'KS-18 Race 1: late 2HYY Score Batch must NEVER overwrite 3HTB');
  assert.equal(api.getTab5State()?.activeTelemetrySource, null, 'KS-18 Race 1: 3HTB export telemetry target must remain null');

  // Race 2: Start A -> Start B -> A resolves FIRST, then B resolves -> B stays busy during A & lands cleanly!
  S.deferNextScoreBatch = true;
  const race2A = api.runTab5UniversalScoreBatch({ items: [{ name: 'a.sdf', content: 'A' }] });
  await new Promise((r) => setTimeout(r, 10));
  S.deferNextScoreBatch = true;
  const race2B = api.runTab5UniversalScoreBatch({ items: [{ name: 'b.sdf', content: 'B' }] });
  await new Promise((r) => setTimeout(r, 10));
  const btnScoreBatch = appMount.querySelector('#btn-aff5-run-universal');
  S.scoreBatchDeferreds[1].resolve({
    complex_id: '3HTB', mode: 'hybrid', total_items: 1, completed_items: 1, elapsed_ms: 200, gpu_device: 'RTX 4070',
    items: [{ item_id: 'OLD_A_POSE', name: 'OLD_A_POSE', status: 'completed', est_pk: 5.0, hybrid_pk: 5.0, s_rank: 0.1, p_bind: 0.1 }],
  });
  await race2A;
  assert.equal(btnScoreBatch.disabled, true, 'KS-18 Race 2: older A settling must NOT release B busy lock');
  S.scoreBatchDeferreds[2].resolve({
    complex_id: '3HTB', mode: 'hybrid', total_items: 1, completed_items: 1, elapsed_ms: 250, gpu_device: 'RTX 4070',
    items: [{ item_id: 'FRESH_B_POSE', name: 'FRESH_B_POSE', status: 'completed', est_pk: 8.88, hybrid_pk: 8.88, s_rank: 0.91, p_bind: 0.96 }],
  });
  await race2B;
  assert.equal(btnScoreBatch.disabled, false, 'KS-18 Race 2: B settling releases busy lock cleanly');
  assert.equal(api.getTab5State()?.lastUniversalReport?.items?.[0]?.item_id, 'FRESH_B_POSE');

  // Race 3: Start A -> Start B -> B resolves FIRST, then A REJECTS late -> B results & badge survive!
  S.deferNextScoreBatch = true;
  const race3A = api.runTab5UniversalScoreBatch({ items: [{ name: 'a3.sdf', content: 'A3' }] }).catch(() => null);
  await new Promise((r) => setTimeout(r, 10));
  S.deferNextScoreBatch = true;
  const race3B = api.runTab5UniversalScoreBatch({ items: [{ name: 'b3.sdf', content: 'B3' }] });
  await new Promise((r) => setTimeout(r, 10));
  S.scoreBatchDeferreds[4].resolve({
    complex_id: '3HTB', mode: 'hybrid', total_items: 1, completed_items: 1, elapsed_ms: 150, gpu_device: 'RTX 4070',
    items: [{ item_id: 'WINNER_B3', name: 'WINNER_B3', status: 'completed', est_pk: 7.77, hybrid_pk: 7.77, s_rank: 0.85, p_bind: 0.92 }],
  });
  await race3B;
  S.scoreBatchDeferreds[3].reject(new Error('stale A3 GPU failure'));
  await race3A;
  assert.equal(api.getTab5State()?.lastUniversalReport?.items?.[0]?.item_id, 'WINNER_B3', 'KS-18 Race 3: late A3 failure must NOT wipe B3');
  assert.notEqual(appMount.querySelector('#aff5-run-status-badge')?.textContent, 'Failed', 'KS-18 Race 3: late A3 failure must NOT overwrite B3 status badge');

  // Race 4: A -> switch to 2HYY -> switch BACK to 3HTB -> stale A resolves -> MUST be rejected by complexEpoch!
  S.deferNextScoreBatch = true;
  const race4A = api.runTab5UniversalScoreBatch({ items: [{ name: 'a4.sdf', content: 'A4' }] });
  await new Promise((r) => setTimeout(r, 10));
  await api.setComplex('2HYY');
  await api.setComplex('3HTB');
  S.scoreBatchDeferreds[5].resolve({
    complex_id: '3HTB', mode: 'hybrid', total_items: 1, completed_items: 1, elapsed_ms: 150, gpu_device: 'RTX 4070',
    items: [{ item_id: 'ZOMBIE_SAME_COMPLEX', name: 'ZOMBIE_SAME_COMPLEX', status: 'completed', est_pk: 6.66, hybrid_pk: 6.66, s_rank: 0.5, p_bind: 0.5 }],
  });
  await race4A;
  assert.equal(api.getTab5State()?.lastUniversalReport, null, 'KS-18 Race 4: returning to same complex ID must NOT accept stale epoch result');

  // --- KS-10: Deterministic out-of-order comparePoses race ---
  await api.setComplex('2HYY');
  await api.runDocking({ profile: 'hop' });
  S.deferNextCompare = true;
  const cmp1 = api.comparePoses({ candidates: [{ label: 'Slow1', pose_id: 1 }] });
  await new Promise((r) => setTimeout(r, 10));
  S.deferNextCompare = true;
  const cmp2 = api.comparePoses({ candidates: [{ label: 'Fast2', pose_id: 2 }] });
  await new Promise((r) => setTimeout(r, 10));
  // Resolve #2 first, then #1 late
  S.compareDeferreds[1].resolve({
    complex_id: '2HYY', reference_label: 'Crystal',
    candidates: [{ label: 'Fast2', rmsd_angstrom: 0.44, tanimoto_ifp: 0.92, hbond_count: 4, conserved_residues: ['A:318'], gained_residues: [], lost_residues: [] }],
  });
  await cmp2;
  S.compareDeferreds[0].resolve({
    complex_id: '2HYY', reference_label: 'Crystal',
    candidates: [{ label: 'Slow1', rmsd_angstrom: 9.99, tanimoto_ifp: 0.11, hbond_count: 0, conserved_residues: [], gained_residues: [], lost_residues: [] }],
  });
  await cmp1;
  assert.equal(api.getPoseComparisonReport()?.candidates?.[0]?.label, 'Fast2', 'KS-10: newer comparePoses #2 must stay displayed and not be overwritten by late #1');

  // --- KS-13: Early user tab switch to Studio during async openProject must be honored ---
  S.deferNextOpenProject = true;
  const openP = api.openProject();
  await new Promise((r) => setTimeout(r, 10));
  // User explicitly switches to Studio Render while project load is still in flight
  appMount.querySelector('#tab-btn-studio')?.click();
  S.openProjectDeferreds[0].resolve({
    opened: true,
    cancelled: false,
    path: 'C:/tmp/test.kiteproj',
    response: {
      manifest: {
        title: 'Early Studio Tab Test',
        bookmark: { active_tab: 'docking', active_complex: '2HYY', active_run_id: null },
      },
      integrity: { verified: true, warnings: [], missing_external_trajectories: [] },
      restored_receptors: [],
      restored_ligands_count: 0,
      restored_run_ids: [],
      restored_batch_ids: [],
      restored_md_sessions: [],
      restored_boxes: {},
      active_grid_box: { center: [14.8775, 16.836, 17.241], size: [23.9, 21.6, 16.8], padding_angstrom: 4.0 },
      active_docking_result: null,
      active_batch_report: null,
      active_md_report: null,
    },
  });
  await openP;
  assert.equal(api.getActiveTab(), 'studio', 'KS-13: Early user tab switch to Studio during openProject MUST be honored');

  // --- KS-18 Cross-project same run_id=1 race: Rescore on Project A (run_id=1) resolving after Project B opens (run_id=1) MUST be rejected! ---
  await api.setComplex('2HYY');
  await api.runDocking({ profile: 'hop' });
  S.deferNextRescore = true;
  const projARescore = api.runApexRescore({ fromTab5: true }).catch(() => null);
  await new Promise((r) => setTimeout(r, 15));
  S.deferNextOpenProject = true;
  const projBOpen = api.openProject();
  await new Promise((r) => setTimeout(r, 10));
  S.openProjectDeferreds[1].resolve({
    opened: true,
    cancelled: false,
    path: 'C:/tmp/project_b.kiteproj',
    response: {
      manifest: {
        title: 'Project B Same Run ID',
        bookmark: { active_tab: 'affinity', active_complex: '2HYY', active_run_id: 1 },
      },
      integrity: { verified: true, warnings: [], missing_external_trajectories: [] },
      restored_receptors: [],
      restored_ligands_count: 0,
      restored_run_ids: [1],
      restored_batch_ids: [],
      restored_md_sessions: [],
      restored_boxes: {},
      active_grid_box: { center: [14.8775, 16.836, 17.241], size: [23.9, 21.6, 16.8], padding_angstrom: 4.0 },
      active_docking_result: {
        run_id: 1,
        complex_id: '2HYY',
        pipeline: 'dock',
        profile: 'hop',
        poses: [{ pose_id: 1, source_engine: 'kite_ga', affinity_kcal: -8.11, coords_centered: new Array(37 * 3).fill(0) }],
      },
      active_batch_report: null,
      active_md_report: null,
    },
  });
  await projBOpen;
  // Now resolve Project A's stale rescore (also run_id=1, complex_id='2HYY') -> MUST NOT overwrite Project B!
  S.rescoreDeferreds[0].resolve({
    updated_run: {
      run_id: 1,
      complex_id: '2HYY',
      pipeline: 'dock',
      profile: 'hop',
      poses: [{ pose_id: 1, source_engine: 'kite_ga', affinity_kcal: -99.99, coords_centered: new Array(37 * 3).fill(0), boltz2_affinity: { est_pk: 12.34 } }],
    },
  });
  await projARescore;
  assert.notEqual(
    api.getDockingResult()?.poses?.[0]?.affinity_kcal,
    -99.99,
    'KS-18 cross-project race: Project A rescore (run_id=1) must NEVER overwrite Project B (run_id=1)'
  );
});
