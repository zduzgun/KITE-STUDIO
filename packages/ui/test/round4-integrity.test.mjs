// SPDX-License-Identifier: Apache-2.0
// Permanent Round 4 Post-Beta Regression Suite covering:
// KS-21 (Matched KPI shows '—' before validation / after edit / clear / error / reset,
//        shows '2' for 2-of-3 match, '0' ONLY on true 0-match completed validation,
//        while Candidates KPI separately shows predicted row count),
// KS-19 (Density Studio populated map -> receptor switch / ligand-pose switch / mid-load
//        target switch discards late success & late error, clears 3D overlay & disables Clear),
// KS-22 (Density Studio preserves exact uploaded map_filename including spaces & Turkish chars),
// KS-10 (Controlled reverse-order comparePoses race: stale success AND stale rejection
//        never overwrite newer comparison, show stale errors, or leave busy stuck),
// KS-25 (StudioEngine cachedBundles LRU eviction & clearCachedBundles disposal).
//
// NOTE: This JS controller suite uses explicit [MOCK] bridge & viewer stubs to force
// deterministic async race orderings. Real Rust store isolation (KS-18), mass-weighted
// Rg (KS-26), and live desktop GPU/WebGPU checks are verified in Rust + live EXE tests.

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
  get textContent() { return this.text; }
  toHtml() { return this.text; }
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

const DEFAULT_COMPLEXES = [
  { id: '2HYY', name: 'ABL1 (2HYY)', ligand_res: 'STI', ligand_atom_count: 37 },
  { id: '3HTB', name: 'T4L (3HTB)', ligand_res: 'JZ4', ligand_atom_count: 10 },
];
const DEFAULT_PRESETS = [{ id: 'active-scene', label: 'Active Scene' }];

test('KS-21 Round 4: Matched KPI shows em-dash before validation / after edit / clear / error, 2 on 2-of-3 match, and 0 only on true 0-match', async () => {
  const mount = new MockElement('div');
  let nextValidationMode = 'match2';

  const ui = createWorkbenchUI({
    mount,
    complexes: DEFAULT_COMPLEXES,
    presets: DEFAULT_PRESETS,
    onTab5EvaluateBenchmark: async () => {
      if (nextValidationMode === 'fail') {
        ui.setTab5ValidationReport(null, { failed: true });
        return null;
      }
      if (nextValidationMode === 'zero') {
        const rep = {
          matched_count: 0,
          total_experimental: 3,
          active_cutoff_pk: 7.0,
          primary_method_id: 'hybrid_pk',
          methods: [{
            method_id: 'hybrid_pk',
            label: 'Boltz-2 Hybrid pK',
            n_matched: 0,
            spearman_rho: null,
            pearson_r: null,
            kendall_tau_b: null,
            rmse_pk: null,
            mae_pk: null,
            roc_auc: null,
            ef_5pct: null,
            ef_10pct: null,
          }],
          points: [],
        };
        ui.setTab5ValidationReport(rep);
        return rep;
      }
      const rep = {
        matched_count: 2,
        total_experimental: 2,
        active_cutoff_pk: 7.0,
        primary_method_id: 'hybrid_pk',
        methods: [{
          method_id: 'hybrid_pk',
          label: 'Boltz-2 Hybrid pK',
          n_matched: 2,
          spearman_rho: 1.0,
          pearson_r: 0.995,
          kendall_tau_b: 1.0,
          rmse_pk: 0.18,
          mae_pk: 0.15,
          roc_auc: 1.0,
          ef_5pct: null,
          ef_10pct: null,
        }],
        points: [
          { compound_id: 'Test1', experimental_pk: 8.5, hybrid_pk: 8.35, is_active: true },
          { compound_id: 'Test2', experimental_pk: 6.2, hybrid_pk: 6.05, is_active: false },
        ],
      };
      ui.setTab5ValidationReport(rep);
      return rep;
    },
  });

  const kpiCandidates = mount.querySelector('#aff5-kpi-candidates');
  const kpiMatched = mount.querySelector('#aff5-kpi-n');
  const kpiRho = mount.querySelector('#aff5-kpi-rho');
  const expText = mount.querySelector('#aff5-exp-textarea');
  const btnVal = mount.querySelector('#btn-aff5-validate');

  assert.equal(kpiCandidates.textContent, '—');
  assert.equal(kpiMatched.textContent, '—');

  // Load 3 Score Batch predictions WITHOUT running benchmark validation
  ui.setTab5UniversalBatchReport({
    complex_id: '2HYY',
    mode: 'hybrid',
    total_items: 3,
    completed_items: 3,
    elapsed_ms: 500,
    gpu_device: 'RTX 4070',
    items: [
      { item_id: 'Test1', name: 'Test1', status: 'completed', est_pk: 8.35, hybrid_pk: 8.35, s_rank: 0.9, p_bind: 0.95, head1: 0.1, head2: 0.1 },
      { item_id: 'Test2', name: 'Test2', status: 'completed', est_pk: 6.05, hybrid_pk: 6.05, s_rank: 0.6, p_bind: 0.72, head1: 0.2, head2: 0.2 },
      { item_id: 'Test3', name: 'Test3', status: 'completed', est_pk: 5.10, hybrid_pk: 5.10, s_rank: 0.3, p_bind: 0.41, head1: 0.3, head2: 0.3 },
    ],
  });
  assert.equal(kpiCandidates.textContent, '3', 'Candidates KPI must show predicted row count (3)');
  assert.equal(kpiMatched.textContent, '—', 'KS-21: Matched KPI must be em-dash when no benchmark validation ran');

  // Run 2-of-3 match validation
  expText.value = 'compound_id,pK\nTest1,8.5\nTest2,6.2\n';
  btnVal.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(kpiCandidates.textContent, '3');
  assert.equal(kpiMatched.textContent, '2', 'KS-21: 2-of-3 match must show Candidates=3 and Matched=2');
  assert.equal(kpiRho.textContent, '1.000');

  // Edit experimental textarea -> Matched resets immediately to '—' (NEVER falls back to 3!)
  expText.value = 'compound_id,pK\nTest1,8.5\n';
  expText.dispatchEvent('input');
  assert.equal(kpiCandidates.textContent, '3');
  assert.equal(kpiMatched.textContent, '—', 'KS-21: Edit must clear Matched to em-dash');
  assert.equal(kpiRho.textContent, '—');

  // Clear textarea -> still '—'
  expText.value = '';
  expText.dispatchEvent('input');
  assert.equal(kpiMatched.textContent, '—', 'KS-21: Clear must keep Matched at em-dash');

  // Failed benchmark -> Matched stays '—' (never 3, never stale 2)
  nextValidationMode = 'fail';
  expText.value = 'bad_input';
  btnVal.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(kpiMatched.textContent, '—', 'KS-21: Failed validation must keep Matched at em-dash');

  // Completed benchmark with genuinely 0 matched compounds -> shows '0'
  nextValidationMode = 'zero';
  expText.value = 'compound_id,pK\nUNRELATED_X,7.5\n';
  btnVal.click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(kpiMatched.textContent, '0', 'KS-21: Completed 0-match validation must show 0');

  // Reset on target switch -> both Candidates and Matched return to '—'
  ui.resetTab5SessionState?.({ clearStaged: true, clearExperimental: false });
  assert.equal(kpiCandidates.textContent, '—');
  assert.equal(kpiMatched.textContent, '—');
});

test('KS-19 Density Studio + KS-22 map_filename + KS-10 reverse-order comparePoses (success & rejection) [MOCK bridge/viewer]', async (t) => {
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
    densityCalls: [],
    densityDeferreds: [],
    deferNextDensity: false,
    densityMeshCalls: [],
    compareDeferreds: [],
    deferNextCompare: false,
  };

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@kite-studio/ui/theme.css') return { shortCircuit: true, url: 'kite-r4-mock:///theme.css' };
      if (specifier === '@kite-studio/ui') return { shortCircuit: true, url: uiRealUrl };
      if (specifier === '@kite-studio/scene') return { shortCircuit: true, url: sceneRealUrl };
      if (specifier === '@kite-studio/viewer-molstar') return { shortCircuit: true, url: 'kite-r4-mock:///molstar' };
      if (specifier === '@kite-studio/studio-pathtracer') return { shortCircuit: true, url: 'kite-r4-mock:///studio' };
      if (specifier === '@kite-studio/bridge') return { shortCircuit: true, url: `kite-r4-bridge:///${encodeURIComponent(bridgeRealUrl)}` };
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-r4-mock:///theme.css') return { shortCircuit: true, format: 'module', source: 'export default "";' };
      if (url === 'kite-r4-mock:///molstar') {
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
              setPocketOverlay() {}
              setMutantOverlay() {}
              setPharmacophoreOverlay() {}
              setDensityOverlay(report) { globalThis.__R4_TEST_STATE__.densityMeshCalls.push(report ? 1 : 0); }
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
      if (url === 'kite-r4-mock:///studio') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_STUB_EXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'Human ABL1 Kinase (2HYY)', ligandRes: 'STI' },
              '3HTB': { title: 'T4 Lysozyme (3HTB)', ligandRes: 'JZ4' },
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
              projectBoundsToNdc() { return { clipped: false }; }
              getPngExportCapabilities() { return { renderBackend: 'webgl2', maxTextureDimension2D: 8192, maxPixels: 20000000, viewportWidth: 1064, viewportHeight: 868 }; }
              resize() {}
              getState() { return { stage: 'standby', complete: false }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-r4-bridge:///')) {
        const realHref = decodeURIComponent(url.slice('kite-r4-bridge:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realHref)};
            export * from ${JSON.stringify(realHref)};
            export function createKiteBridge(options) {
              const b = realBridge.createKiteBridge(options);
              Object.defineProperty(b, 'transportKind', { get: () => 'ws', configurable: true });
              const S = globalThis.__R4_TEST_STATE__;
              b.loadDensityMap = async (req) => {
                S.densityCalls.push(req);
                if (S.deferNextDensity) {
                  S.deferNextDensity = false;
                  return await new Promise((resolve, reject) => S.densityDeferreds.push({ req, resolve, reject }));
                }
                return {
                  map_id: 'map_2hyy_1',
                  complex_id: req.complex_id,
                  verdict: 'excellent',
                  ligand_rscc: 0.912,
                  ligand_rsr: 0.118,
                  mean_sigma_2fofc: 2.34,
                  unsupported_atom_count: 0,
                  total_heavy_atoms: 37,
                  map_source: req.map_filename || 'local.ccp4',
                  compute_ms: 12,
                  has_diff_map: false,
                  grid_dims: [24, 24, 24],
                  voxel_spacing: [0.5, 0.5, 0.5],
                  sigma_2fofc: req.sigma_2fofc ?? 1.5,
                  sigma_fofc: req.sigma_fofc ?? 3.0,
                  mesh_2fofc_edges: [0, 0, 0, 1, 1, 1],
                  mesh_fofc_pos_edges: [],
                  mesh_fofc_neg_edges: [],
                  atoms: [
                    { atom_name: 'C1', elem: 'C', sigma_2fofc: 2.34, sigma_fofc: 0.2, edia_score: 0.94, status: 'strong' },
                  ],
                  diff_peaks: [],
                  pose_scores: [],
                  verdict_summary: 'Strong ligand density fit (RSCC 0.91)',
                };
              };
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
              b.comparePoses = async (req) => {
                if (S.deferNextCompare) {
                  S.deferNextCompare = false;
                  return await new Promise((resolve, reject) => S.compareDeferreds.push({ req, resolve, reject }));
                }
                return { complex_id: req.complex_id, reference_label: 'Crystal', candidates: [] };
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

  globalThis.__R4_TEST_STATE__ = S;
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
    delete globalThis.__R4_TEST_STATE__;
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRaf;
  });

  await import(new URL('../../../apps/shell-tauri/src/main.js?r4IntegrityTest=1', import.meta.url).href);
  const deadline = Date.now() + 5000;
  while (!globalThis.window.__KITE_STUDIO__ && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
  const api = globalThis.window.__KITE_STUDIO__;
  assert.ok(api, 'window.__KITE_STUDIO__ must initialize');

  // --- KS-19 + KS-22: Density Studio map upload -> filename forwarding -> receptor switch -> pose switch -> mid-load switch ---
  const mapInput = appMount.querySelector('#density-file-input');
  const densityBadge = appMount.querySelector('#density-status-badge');
  const densityMetrics = appMount.querySelector('#density-results-body');
  const densityClearBtn = appMount.querySelector('#density-clear-3d-btn');
  const errorBox = appMount.querySelector('#error-banner');

  assert.equal(densityClearBtn.disabled, true, 'Clear 3D Mesh must start disabled before any map loads');

  const fakeMapFile = {
    name: 'bozuk harita ğüş.ccp4',
    async arrayBuffer() { return new Uint8Array([1, 2, 3, 4]).buffer; },
  };
  mapInput.files = [fakeMapFile];
  mapInput.dispatchEvent('change');
  await new Promise((r) => setTimeout(r, 25));

  assert.equal(S.densityCalls.length, 1);
  assert.equal(S.densityCalls[0].map_filename, 'bozuk harita ğüş.ccp4', 'KS-22: exact map_filename must reach backend');
  assert.match(densityBadge.textContent, /RSCC 0\.91/);
  assert.match(densityMetrics.textContent, /0\.91/);
  assert.equal(densityClearBtn.disabled, false, 'Clear 3D Mesh enables after map loads');

  // Switch receptor 2HYY -> 3HTB: Density Studio MUST clear stats, reset badge, disable Clear, clear 3D overlay
  await api.setComplex('3HTB');
  assert.match(densityBadge.textContent, /Ready/i, 'KS-19: 2HYY density badge must reset on 3HTB');
  assert.doesNotMatch(densityMetrics.textContent, /0\.91/, 'KS-19: 2HYY RSCC must clear on 3HTB');
  assert.equal(densityClearBtn.disabled, true, 'KS-19: Clear 3D Mesh must disable after receptor switch');
  assert.equal(S.densityMeshCalls[S.densityMeshCalls.length - 1], 0, 'KS-19: 3D density overlay must clear on receptor switch');

  // Load map on 2HYY with docking poses, then switch pose -> Density Studio must invalidate ligand-specific RSCC
  await api.setComplex('2HYY');
  await api.runDocking({ profile: 'hop' });
  mapInput.files = [fakeMapFile];
  mapInput.dispatchEvent('change');
  await new Promise((r) => setTimeout(r, 25));
  assert.match(densityBadge.textContent, /RSCC 0\.91/);
  await api.selectPose(2);
  assert.match(densityBadge.textContent, /Ready/i, 'KS-19: switching active pose must clear stale pose RSCC');
  assert.equal(densityClearBtn.disabled, true);

  // Mid-load target switch: start deferred map load on 2HYY -> switch to 3HTB -> late success & late error BOTH discarded!
  S.deferNextDensity = true;
  mapInput.files = [fakeMapFile];
  mapInput.dispatchEvent('change');
  await new Promise((r) => setTimeout(r, 15));
  await api.setComplex('3HTB');
  S.densityDeferreds[0].resolve({
    map_id: 'stale_2hyy_map',
    complex_id: '2HYY',
    verdict: 'excellent',
    ligand_rscc: 0.999,
    ligand_rsr: 0.01,
    mean_sigma_2fofc: 3.1,
    unsupported_atom_count: 0,
    total_heavy_atoms: 37,
    map_source: 'stale.ccp4',
    compute_ms: 8,
    has_diff_map: false,
    grid_dims: [10, 10, 10],
    voxel_spacing: [0.5, 0.5, 0.5],
    sigma_2fofc: 1.5,
    sigma_fofc: 3.0,
    mesh_2fofc_edges: [0, 0, 0, 1, 1, 1],
    mesh_fofc_pos_edges: [],
    mesh_fofc_neg_edges: [],
    atoms: [],
    diff_peaks: [],
    pose_scores: [],
    verdict_summary: 'STALE 2HYY',
  });
  await new Promise((r) => setTimeout(r, 25));
  assert.match(densityBadge.textContent, /Ready/i, 'KS-19: late 2HYY map response must NOT populate 3HTB');
  assert.equal(densityClearBtn.disabled, true);

  S.deferNextDensity = true;
  mapInput.files = [fakeMapFile];
  mapInput.dispatchEvent('change');
  await new Promise((r) => setTimeout(r, 15));
  await api.setComplex('2HYY');
  S.densityDeferreds[1].reject(new Error('stale 3HTB density parse error'));
  await new Promise((r) => setTimeout(r, 25));
  assert.match(densityBadge.textContent, /Ready/i, 'KS-19: late 3HTB map error must NOT overwrite 2HYY badge');
  assert.equal((errorBox?.textContent || '').trim(), '', 'KS-19: late 3HTB map error must NOT show error banner on 2HYY');

  // --- KS-10: Reverse-order comparePoses race — BOTH stale success AND stale rejection! ---
  await api.runDocking({ profile: 'hop' });
  const btnCompare = appMount.querySelector('#btn-refresh-pose-compare');

  // Case A: cmp1 started -> cmp2 started -> cmp2 resolves FIRST -> cmp1 resolves LATER
  S.deferNextCompare = true;
  const cmp1 = api.comparePoses({ candidates: [{ label: 'OldA', pose_id: 1 }] });
  await new Promise((r) => setTimeout(r, 10));
  S.deferNextCompare = true;
  const cmp2 = api.comparePoses({ candidates: [{ label: 'NewB', pose_id: 2 }] });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(btnCompare.disabled, true);
  S.compareDeferreds[1].resolve({
    complex_id: '2HYY', reference_label: 'Crystal',
    candidates: [{ label: 'NewB', rmsd_angstrom: 0.42, tanimoto_ifp: 0.91, hbond_count: 4, conserved_residues: ['A:318'], gained_residues: [], lost_residues: [] }],
  });
  await cmp2;
  assert.equal(btnCompare.disabled, false);
  S.compareDeferreds[0].resolve({
    complex_id: '2HYY', reference_label: 'Crystal',
    candidates: [{ label: 'OldA', rmsd_angstrom: 8.88, tanimoto_ifp: 0.12, hbond_count: 0, conserved_residues: [], gained_residues: [], lost_residues: [] }],
  });
  await cmp1;
  assert.equal(api.getPoseComparisonReport()?.candidates?.[0]?.label, 'NewB', 'KS-10A: stale success must NOT overwrite NewB');
  assert.equal(btnCompare.disabled, false);

  // Case B: cmp3 started -> cmp4 started -> cmp4 resolves FIRST -> cmp3 REJECTS LATER -> NO error banner, NO throw, NewD preserved!
  S.deferNextCompare = true;
  const cmp3 = api.comparePoses({ candidates: [{ label: 'StaleErrC', pose_id: 1 }] });
  await new Promise((r) => setTimeout(r, 10));
  S.deferNextCompare = true;
  const cmp4 = api.comparePoses({ candidates: [{ label: 'WinnerD', pose_id: 2 }] });
  await new Promise((r) => setTimeout(r, 10));
  S.compareDeferreds[3].resolve({
    complex_id: '2HYY', reference_label: 'Crystal',
    candidates: [{ label: 'WinnerD', rmsd_angstrom: 0.55, tanimoto_ifp: 0.88, hbond_count: 3, conserved_residues: ['A:318'], gained_residues: [], lost_residues: [] }],
  });
  await cmp4;
  S.compareDeferreds[2].reject(new Error('Stale comparePoses C backend timeout'));
  const cmp3Result = await cmp3; // Must resolve cleanly without throwing unhandled rejection!
  assert.equal(cmp3Result?.candidates?.[0]?.label, 'WinnerD');
  assert.equal(api.getPoseComparisonReport()?.candidates?.[0]?.label, 'WinnerD', 'KS-10B: stale error must NOT wipe WinnerD');
  assert.equal((errorBox?.textContent || '').trim(), '', 'KS-10B: stale comparePoses rejection must NOT show error banner');
  assert.equal(btnCompare.disabled, false, 'KS-10B: busy state must stay false');

  // Case C: cmp5 started -> target switched to 3HTB -> cmp5 rejects late -> 3HTB stays null with zero error
  S.deferNextCompare = true;
  const cmp5 = api.comparePoses({ candidates: [{ label: 'CrossTarget', pose_id: 1 }] });
  await new Promise((r) => setTimeout(r, 10));
  await api.setComplex('3HTB');
  S.compareDeferreds[4].reject(new Error('Late cross-target compare error'));
  await cmp5;
  assert.equal(api.getPoseComparisonReport(), null, 'KS-10C: cross-target comparePoses must stay null on 3HTB');
  assert.equal((errorBox?.textContent || '').trim(), '', 'KS-10C: late cross-target compare error must NOT show on 3HTB');
});

test('KS-25: StudioEngine cachedBundles enforces LRU eviction cap (<= 3) and disposes evicted bundles', async (t) => {
  const studioHooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === 'oidn-webgpu' || specifier === 'three-gpu-pathtracer/webgpu' || specifier === 'three-gpu-pathtracer') {
        return { shortCircuit: true, url: `kite-r4-stub:///${specifier}` };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-r4-stub:///oidn-webgpu') {
        return { shortCircuit: true, format: 'module', source: 'export function initUNetFromURL() {}' };
      }
      if (url === 'kite-r4-stub:///three-gpu-pathtracer') {
        return { shortCircuit: true, format: 'module', source: 'export class PhysicalCamera {}; export class ShapedAreaLight {}; export class ProceduralEquirectTexture {};' };
      }
      if (url === 'kite-r4-stub:///three-gpu-pathtracer/webgpu') {
        return { shortCircuit: true, format: 'module', source: 'export class WebGPUPathTracer {}; export class OIDNDenoiser {}; export const RANDOM_SOBOL = 1; export const TRANSMISSIVE_BACKGROUND_ENVIRONMENT = 1;' };
      }
      return nextLoad(url, context);
    },
  });
  t.after(() => studioHooks.deregister());

  const { StudioEngine } = await import('../../studio-pathtracer/src/studioEngine.js');
  const disposedKeys = [];
  const fake = {
    complexKey: 'C4',
    cachedBundles: new Map(),
    _disposeBundle(b) { disposedKeys.push(b.complexKey); },
  };
  const put = StudioEngine.prototype._putCachedBundle.bind(fake);
  const clear = StudioEngine.prototype.clearCachedBundles.bind(fake);

  put('C1', { complexKey: 'C1' });
  put('C2', { complexKey: 'C2' });
  put('C3', { complexKey: 'C3' });
  assert.equal(fake.cachedBundles.size, 3);
  assert.deepEqual(disposedKeys, []);

  // Adding a 4th distinct complex MUST evict & dispose C1
  put('C4', { complexKey: 'C4' });
  assert.equal(fake.cachedBundles.size, 3);
  assert.deepEqual(disposedKeys, ['C1']);
  assert.equal(fake.cachedBundles.has('C1'), false);

  // clearCachedBundles({ preserveActive: true }) disposes C2 and C3, keeping active C4
  await clear({ preserveActive: true });
  assert.equal(fake.cachedBundles.size, 1);
  assert.equal(fake.cachedBundles.has('C4'), true);
  assert.deepEqual(disposedKeys, ['C1', 'C2', 'C3']);
});
