import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { registerHooks } from 'node:module';

import {
  buildCombinedAffinitySvgSheet,
  computeSideViewMapping,
  createWorkbenchUI,
  parseQuickLigandQueries,
  parseQuickFetchQueries,
  classifyQuickFetchStructure,
  renderAffinityMethodComparisonSvg,
  renderAffinityScatterSvg,
  renderDualHeadBasinSvg,
  renderMdContactsChartSvg,
  renderMdRmsdChartSvg,
  renderMdRmsfChartSvg,
  VIEW_OPTICS_PRESETS,
  WELCOME_SCENES,
} from '../src/index.js';
import { formatGradeMeta } from '../src/panels/projectPanel.js';
import { resolveInitialTab } from '../../../apps/shell-tauri/src/startup.js';
import { createAffinityController } from '../../../apps/shell-tauri/src/controllers/affinityController.js';
import { createRevisionGuard } from '../../../apps/shell-tauri/src/controllers/revisionGuard.js';
import { buildCampaignReportHtml } from '../../../apps/shell-tauri/src/campaignReportHtml.js';

const BLENDER_CATALOG_URL = new URL('../../studio-pathtracer/src/blenderLookCatalog.js', import.meta.url).href;
const IMAGE_COMPOSITE_URL = new URL('../../studio-pathtracer/src/imageComposite.js', import.meta.url).href;
const MD_MOVIE_URL = new URL('../../studio-pathtracer/src/mdMovieExporter.js', import.meta.url).href;
const MD_STORYBOARD_URL = new URL('../../studio-pathtracer/src/mdMovieStoryboard.js', import.meta.url).href;
const MOL_GEOMETRY_URL = new URL('../../studio-pathtracer/src/molGeometry.js', import.meta.url).href;
const STUDIO_PATHTRACER_BLENDER_REEXPORTS = `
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

const VOID_TAGS = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
]);

function toCamelCase(attrName) {
  return attrName
    .slice(5)
    .replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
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
    this._value = attrs.value !== undefined ? String(attrs.value) : '';
    this._checked = Object.prototype.hasOwnProperty.call(attrs, 'checked');
    this._disabled = Object.prototype.hasOwnProperty.call(attrs, 'disabled');
    this._syncDataset();
  }

  _syncDataset() {
    const ds = {};
    for (const [k, v] of Object.entries(this.attributes)) {
      if (k.startsWith('data-')) {
        ds[toCamelCase(k)] = v;
      }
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

  get id() {
    return this.attributes.id || '';
  }
  set id(v) {
    this.attributes.id = String(v);
  }

  get className() {
    return this.attributes.class || '';
  }
  set className(v) {
    this.attributes.class = String(v);
  }

  get classList() {
    const el = this;
    const getSet = () =>
      new Set(
        (el.attributes.class || '')
          .split(/\s+/)
          .map((s) => s.trim())
          .filter(Boolean)
      );
    return {
      contains(cls) {
        return getSet().has(cls);
      },
      add(...classes) {
        const s = getSet();
        for (const c of classes) s.add(c);
        el.attributes.class = Array.from(s).join(' ');
      },
      remove(...classes) {
        const s = getSet();
        for (const c of classes) s.delete(c);
        el.attributes.class = Array.from(s).join(' ');
      },
      toggle(cls, force) {
        const s = getSet();
        const shouldAdd = force !== undefined ? Boolean(force) : !s.has(cls);
        if (shouldAdd) s.add(cls);
        else s.delete(cls);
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
  set value(v) {
    this._value = String(v);
    this.attributes.value = this._value;
  }

  get checked() {
    return this._checked;
  }
  set checked(v) {
    this._checked = Boolean(v);
  }

  get disabled() {
    return this._disabled;
  }
  set disabled(v) {
    this._disabled = Boolean(v);
  }

  get min() {
    return this.attributes.min ?? '';
  }
  set min(v) {
    this.attributes.min = String(v);
  }

  get max() {
    return this.attributes.max ?? '';
  }
  set max(v) {
    this.attributes.max = String(v);
  }

  get title() {
    return this.attributes.title ?? '';
  }
  set title(v) {
    this.attributes.title = String(v);
  }

  getAttribute(name) {
    const key = String(name).toLowerCase();
    return Object.prototype.hasOwnProperty.call(this.attributes, key)
      ? this.attributes[key]
      : null;
  }

  hasAttribute(name) {
    return Object.prototype.hasOwnProperty.call(this.attributes, String(name).toLowerCase());
  }

  setAttribute(name, value) {
    const key = String(name).toLowerCase();
    this.attributes[key] = String(value);
    if (key.startsWith('data-')) this._syncDataset();
  }

  get textContent() {
    return this.children.map((c) => c.textContent).join('');
  }
  set textContent(v) {
    this.children = [new MockTextNode(v)];
  }

  get innerHTML() {
    return this.children.map((c) => c.toHtml()).join('');
  }
  set innerHTML(html) {
    this.children = parseHtmlFragment(String(html));
    for (const c of this.children) {
      if (c && typeof c === 'object') c.parentNode = this;
    }
    if (this.tagName === 'select') {
      const opts = this.querySelectorAll('option');
      const selected = opts.find((o) => o.hasAttribute('selected'));
      this._value = selected
        ? selected.getAttribute('value') ?? selected.textContent
        : opts[0]?.getAttribute('value') ?? '';
    }
  }

  get nextSibling() {
    if (!this.parentNode) return null;
    const idx = this.parentNode.children.indexOf(this);
    return idx >= 0 && idx + 1 < this.parentNode.children.length
      ? this.parentNode.children[idx + 1]
      : null;
  }

  removeChild(node) {
    const idx = this.children.indexOf(node);
    if (idx >= 0) {
      this.children.splice(idx, 1);
      if (node && typeof node === 'object') node.parentNode = null;
    }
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
    if (idx >= 0) this.children.splice(idx, 0, node);
    else this.children.push(node);
    if (node && typeof node === 'object') node.parentNode = this;
    return node;
  }

  toHtml() {
    const attrStr = Object.entries(this.attributes)
      .map(([k, v]) => (v === '' ? k : `${k}="${v}"`))
      .join(' ');
    const open = attrStr ? `<${this.tagName} ${attrStr}>` : `<${this.tagName}>`;
    if (VOID_TAGS.has(this.tagName)) return open;
    return `${open}${this.innerHTML}</${this.tagName}>`;
  }

  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }

  dispatchEvent(type, extra = {}) {
    const fns = this.listeners.get(type) || [];
    for (const fn of fns) {
      fn({ type, target: this, currentTarget: this, ...extra });
    }
  }

  click() {
    this.dispatchEvent('click');
  }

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
      if (tok.startsWith('#')) {
        if (this.id !== tok.slice(1)) return false;
      } else if (tok.startsWith('.')) {
        if (!this.classList.contains(tok.slice(1))) return false;
      } else if (tok.startsWith('[')) {
        const inner = tok.slice(1, -1).trim();
        const eqIdx = inner.indexOf('=');
        if (eqIdx === -1) {
          if (!this.hasAttribute(inner)) return false;
        } else {
          const k = inner.slice(0, eqIdx).trim();
          const v = inner.slice(eqIdx + 1).trim().replace(/^['"]|['"]$/g, '');
          if (this.getAttribute(k) !== v) return false;
        }
      }
    }
    return consumed === rest.length;
  }

  querySelectorAll(selector) {
    const parts = selector.trim().split(/\s+/);
    const results = [];

    const matchDescendant = (node, partIdx) => {
      for (const child of node.children) {
        if (child.nodeType !== 1) continue;
        if (child._matchesSimpleSelector(parts[partIdx])) {
          if (partIdx === parts.length - 1) {
            results.push(child);
          } else {
            matchDescendant(child, partIdx + 1);
          }
        }
        matchDescendant(child, partIdx);
      }
    };

    matchDescendant(this, 0);
    return results;
  }

  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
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
        if (stack[i].tagName === closing) {
          stack.length = i;
          break;
        }
      }
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs = parseAttributes(m[3] || '');
      const el = new MockElement(tag, attrs);
      el.parentNode = parent;
      parent.children.push(el);
      const selfClosing = m[4] === '/' || VOID_TAGS.has(tag);
      if (!selfClosing) {
        stack.push(el);
      }
    } else if (m[5]) {
      const tn = new MockTextNode(decodeEntities(m[5]));
      tn.parentNode = parent;
      parent.children.push(tn);
    }
  }
  // Initialize select elements' default values from selected <option>
  for (const sel of root.querySelectorAll('select')) {
    const opts = sel.querySelectorAll('option');
    const chosen = opts.find((o) => o.hasAttribute('selected'));
    sel._value = chosen
      ? chosen.getAttribute('value') ?? chosen.textContent
      : opts[0]?.getAttribute('value') ?? '';
  }
  return root.children;
}

function createMountedWorkbench(overrides = {}) {
  const mount = new MockElement('div');
  const events = {
    prepChanges: [],
    dockRuns: [],
    selectedPoses: [],
  };

  const ui = createWorkbenchUI({
    mount,
    complexes: [
      { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' },
      { id: '3HTB', title: 'T4 Lysozyme L99A + 2-Propylphenol (3HTB)' },
    ],
    presets: [
      { id: 'studio-clay', label: 'Studio Clay' },
      { id: 'glass-pocket', label: 'Glass Pocket' },
    ],
    initialComplex: '2HYY',
    initialPreset: 'studio-clay',
    transportKind: 'tauri-ipc',
    onPrepConfigChange: (prep) => events.prepChanges.push(prep),
    onRunDocking: (spec) => events.dockRuns.push(spec),
    onSelectPose: (pose) => events.selectedPoses.push(pose),
    ...overrides,
  });

  return { mount, ui, events };
}

test('only Web Edition opens Analyze & 3D by default', () => {
  assert.equal(resolveInitialTab({ transportKind: 'vite-static' }), 'analyze');
  for (const requestedTab of ['docking', 'analyze', 'studio', 'md']) {
    assert.equal(resolveInitialTab({ transportKind: 'vite-static', requestedTab }), requestedTab);
  }
  assert.equal(resolveInitialTab({ transportKind: 'vite-static', requestedTab: 'unknown' }), 'analyze');
  assert.equal(resolveInitialTab({ transportKind: 'tauri-ipc' }), 'docking');
  assert.equal(resolveInitialTab({ transportKind: 'ws-daemon' }), 'docking');
  assert.equal(resolveInitialTab({ transportKind: 'ws-daemon', requestedTab: 'studio' }), 'studio');
  assert.equal(resolveInitialTab({ transportKind: 'tauri-ipc', selfTest: true }), 'studio');
});

test('Web Edition keeps local prep and analysis with explicit desktop requirements', () => {
  const { mount, ui } = createMountedWorkbench({ transportKind: 'vite-static', initialTab: 'analyze' });
  assert.equal(mount.querySelector('#tab-btn-analyze').getAttribute('aria-selected'), 'true');
  assert.match(mount.querySelector('#transport-badge').textContent, /Web Edition/);
  assert.equal(mount.querySelector('.kite-site-link').getAttribute('href'), '../');
  assert.ok(mount.querySelector('#btn-analyze-upload-receptor'));
  assert.ok(mount.querySelector('#btn-autobox'));
  assert.ok(mount.querySelector('#btn-blindbox'));
  assert.equal(mount.querySelector('#superpose-card').getAttribute('hidden'), '');
  assert.match(mount.querySelector('#web-docking-guide').textContent, /Local Companion Required/);
  ui.setActiveTab('md');
  assert.equal(mount.querySelector('#tab-btn-md').getAttribute('aria-selected'), 'true');
  assert.match(mount.querySelector('#web-md-guide').textContent, /Desktop App Required/);
  assert.equal(mount.querySelector('.kite-md-controls').getAttribute('hidden'), '');

  for (const transportKind of ['tauri-ipc', 'ws-daemon']) {
    const native = createMountedWorkbench({ transportKind }).mount;
    assert.equal(native.querySelector('#web-docking-guide'), null);
    assert.equal(native.querySelector('#web-md-guide'), null);
    assert.equal(native.querySelector('#superpose-card').getAttribute('hidden'), null);
  }

  // Rust WASM Web App unlocks all Rust modules, browser Vina/Vinardo docking, MD, Online DB, and .kiteproj while hiding native OS tools
  const wasm = createMountedWorkbench({ transportKind: 'wasm-local', initialTab: 'analyze' }).mount;
  assert.equal(wasm.querySelector('#transport-badge').textContent, 'Web App · Rust WASM');
  assert.match(wasm.querySelector('.kite-site-link').getAttribute('href'), /kitestudio\.duzgunlab\.com/);
  assert.equal(wasm.querySelector('#btn-online-db').getAttribute('hidden'), null);
  assert.equal(wasm.querySelector('#superpose-card').getAttribute('hidden'), null);
  assert.equal(wasm.querySelector('.kite-md-controls').getAttribute('hidden'), null);
  assert.ok(wasm.querySelector('#mutation-lab-card'));
  assert.ok(wasm.querySelector('#pocket-hunter-card'));
  assert.ok(wasm.querySelector('#density-studio-card'));
  assert.ok(wasm.querySelector('#web-docking-guide'));
  assert.ok(wasm.querySelector('#btn-web-connect-daemon'));
  assert.equal(wasm.querySelector('#card-dock-engine').getAttribute('hidden'), null);
  assert.equal(wasm.querySelector('#card-dock-results').getAttribute('hidden'), null);
  assert.equal(wasm.querySelector('#dock-engine-chips').getAttribute('hidden'), '');
  assert.match(wasm.querySelector('#btn-run-docking').textContent, /AutoDock Vina \(WASM\)/);
  assert.equal(wasm.querySelector('#blender-bridge-card').getAttribute('hidden'), '');
  assert.equal(wasm.querySelector('#btn-app-update').getAttribute('hidden'), '');
  assert.equal(wasm.querySelector('#btn-ai-bridge').getAttribute('hidden'), '');
});

test('theme.css preserves light-mode scientific tokens and has no dark-mode overrides', async () => {
  const cssUrl = new URL('../src/styles/theme.css', import.meta.url);
  const css = await fs.readFile(cssUrl, 'utf8');

  assert.match(css, /--kite-bg:\s*#f5f7fa/i);
  assert.match(css, /--kite-surface:\s*#ffffff/i);
  assert.match(css, /--kite-border:\s*#d6dde8/i);
  assert.match(css, /--kite-text:\s*#16202e/i);
  assert.match(css, /--kite-accent:\s*#0b63ce/i);

  assert.equal(/prefers-color-scheme:\s*dark/i.test(css), false, 'Must not contain dark-mode media overrides');
  assert.equal(/\.dark\b|data-theme\s*=\s*["']dark/i.test(css), false, 'Must not contain dark-mode theme overrides');

  // Newly added M4 & Batch Screening classes reference light-mode CSS variables
  for (const cls of [
    '.kite-section-label',
    '.kite-prep-details',
    '.kite-select-sm',
    '.kite-summary-meta',
    '.kite-src-pill',
    '.kite-breakdown-pill',
    '.kite-dropzone',
    '.kite-progress-wrap',
    '.kite-progress-fill',
    '.kite-icon-btn',
    '.kite-seq-bar',
    '.kite-seq-res',
    '.kite-seq-ss',
    '.kite-measure-banner',
    '.kite-measure-manual',
    '.kite-kind-pill.dist',
    '.kite-kind-pill.angle',
    '.kite-comp-row',
    '.kite-tune-panel',
    '.kite-studio-label-layer',
  ]) {
    assert.ok(css.includes(cls), `Missing CSS class ${cls}`);
  }
});

test('Tab 1 Docking exposes external KITE Apex CLI controls, blind box, pocket export, 3-CNN diagnostics, and zero legacy fake controls', async () => {
  const wbUrl = new URL('../src/workbench.js', import.meta.url);
  const wbSource = await fs.readFile(wbUrl, 'utf8');
  assert.equal(wbSource.includes('kite-preview-scorer'), false, 'Legacy kite-preview-scorer must not appear in workbench.js');

  const { mount } = createMountedWorkbench();

  const requiredSelectors = [
    '#prep-water-mode',
    '#prep-cofactor-mode',
    '#prep-metal-mode',
    '#prep-protonation-mode',
    '#prep-flex-mode',
    '#prep-flex-residues',
    '#prep-lig-strip-h',
    '#prep-lig-charges',
    '#prep-lig-torsion',
    '#btn-blindbox',
    '#btn-export-box-json',
    '#btn-export-config-txt',
    '#dock-discovered-bin',
    '#dock-kite-bin-path',
    '#btn-apex-doctor',
    '#btn-apex-calibrate',
    '#btn-apex-cite',
    '#btn-apex-licenses',
    '#apex-diag-details',
    '#dock-ligand-select',
    '#dock-pipeline-select',
    '#dock-profile-chips',
    '#dock-active-generators',
    '#dock-modes-input',
    '#dock-all-poses-chk',
    '#dock-device-select',
    '#dock-resources-select',
    '#dock-pocket-format',
    '#dock-timeout-input',
    '#dock-use-calibration',
    '#dock-prepared-details',
    '#dock-env-details',
    '#btn-apex-score',
    '#btn-apex-score-ref',
    '#btn-apex-type-raw',
    '#btn-apex-verify-scores',
    '#dock-run-meta',
    '#dock-poses-table',
    '#dock-pose-breakdown',
    '#dock-artifacts-bar',
    '#btn-upload-receptor',
    '#input-receptor-file',
    '#btn-upload-ligands',
    '#input-ligand-files',
    '#btn-clear-ligands',
    '#ligand-lib-badge',
    '#dropzone-files',
    '#ligand-lib-table',
    '#ligand-select-all',
    '#ligand-lib-tbody',
    '#btn-run-batch',
    '#btn-cancel-batch',
    '#batch-jobs-select',
    '#batch-progress-wrap',
    '#batch-progress-fill',
    '#batch-status-text',
    '#btn-export-csv',
    '#btn-export-xlsx',
    '#batch-results-table',
    '#batch-results-tbody',
  ];

  for (const sel of requiredSelectors) {
    assert.ok(mount.querySelector(sel), `Expected element ${sel} to exist in Tab 1 UI`);
  }

  for (const legacySel of [
    '#eng-kite3',
    '#dock-scoring-fn',
    '#score-term-vdw',
    '[data-dock-profile="custom"]',
    '#dock-exec-profile',
  ]) {
    assert.equal(mount.querySelector(legacySel), null, `Legacy fake control ${legacySel} must be removed`);
  }

  const modesInput = mount.querySelector('#dock-modes-input');
  assert.equal(modesInput.max, '500', '#dock-modes-input max must be 500');
  assert.equal(modesInput.min, '1');
  assert.equal(modesInput.value, '10');
});

test('Prep controls, external KITE Apex CLI config, blind box, diagnostics, capabilities, and 3-CNN results render end-to-end', () => {
  const extraEvents = {
    blindBoxes: [],
    exportedPockets: [],
    doctorReqs: [],
    calibrateReqs: [],
    citeReqs: [],
    licenseReqs: [],
    scoreReqs: [],
    typeRawReqs: [],
    verifyReqs: [],
    downloadedArtifacts: [],
  };
  const { mount, ui, events } = createMountedWorkbench({
    onBlindGridBox: (pad) => extraEvents.blindBoxes.push(pad),
    onExportPocketFile: (info) => extraEvents.exportedPockets.push(info),
    onApexDoctor: (req) => extraEvents.doctorReqs.push(req),
    onApexCalibrate: (req) => extraEvents.calibrateReqs.push(req),
    onApexCite: (req) => extraEvents.citeReqs.push(req),
    onApexLicenses: (req) => extraEvents.licenseReqs.push(req),
    onApexScore: (req) => extraEvents.scoreReqs.push(req),
    onApexTypeRaw: (req) => extraEvents.typeRawReqs.push(req),
    onApexVerifyScores: (req) => extraEvents.verifyReqs.push(req),
    onDownloadArtifact: (art) => extraEvents.downloadedArtifacts.push(art),
  });

  // Capabilities banner & discovered binary list
  ui.setDockingCapabilities({
    detected_cpu_cores: 16,
    kite_bin_path_env_set: false,
    resolved_kite_bin_path: 'D:\\kite\\bin\\windows\\kite.exe',
    binary_version: 'kite3-product 1.0.0-alpha.5.standalone.3',
    calibration_available: true,
    discovered_binaries: [
      { path: 'D:\\kite\\bin\\windows\\kite.exe', version: 'kite3-product 1.0.0', source: 'preferred_product_bin' },
    ],
    profiles_detail: [
      { id: 'hop', label: 'Hop', engines: ['kite3'], is_default: false },
      { id: 'cruise', label: 'Cruise', engines: ['qvina2', 'kite_ga'], is_default: true },
      { id: 'soar', label: 'Soar', engines: ['kite3', 'qvina2', 'kite_ga'], is_default: false },
      { id: 'apex', label: 'Apex', engines: ['kite3', 'qvina2', 'gnina', 'kite_ga'], is_default: false },
    ],
  });
  const capText = mount.querySelector('#dock-cap-info').textContent;
  assert.match(capText, /16 CPUs/);
  assert.match(capText, /Calib: ready/);
  assert.match(capText, /1\.0\.0-alpha\.5/);

  // Blind box & pocket file exports
  mount.querySelector('#btn-blindbox').click();
  assert.equal(extraEvents.blindBoxes.length, 1);
  mount.querySelector('#btn-export-box-json').click();
  mount.querySelector('#btn-export-config-txt').click();
  assert.equal(extraEvents.exportedPockets.length, 2);
  assert.ok(JSON.parse(extraEvents.exportedPockets[0].content).center_A);
  assert.match(extraEvents.exportedPockets[1].content, /center_x =/);

  // Prep config getters/setters and onPrepConfigChange event
  ui.setPrepConfig({
    water_retention: 'retain_bridging',
    cofactor_retention: 'retain_pocket_only',
    metal_retention: 'retain_passive',
    protonation_mode: 'acidic_ph55',
    flexible_side_chains: {
      mode: 'explicit_residues',
      residues: ['A:25', 'B:82'],
    },
    ligand: {
      strip_explicit_h: false,
      assign_partial_charges: true,
      allow_torsion_sampling: false,
    },
  });

  assert.equal(mount.querySelector('#prep-flex-residues').disabled, false);
  const prepCfg = ui.getPrepConfig();
  assert.equal(prepCfg.water_retention, 'retain_bridging');
  assert.deepEqual(prepCfg.flexible_side_chains, {
    mode: 'explicit_residues',
    residues: ['A:25', 'B:82'],
    max_residues: 4,
  });

  // Changing a prep control triggers onPrepConfigChange
  const waterSelect = mount.querySelector('#prep-water-mode');
  waterSelect.value = 'retain_all';
  waterSelect.dispatchEvent('change');
  assert.equal(events.prepChanges.length, 1);
  assert.equal(events.prepChanges[0].water_retention, 'retain_all');

  // Mode chip updates active generators cleanly
  mount.querySelector('[data-dock-profile="cruise"]').click();
  let dockCfg = ui.getDockingConfig();
  assert.equal(dockCfg.profile, 'cruise');
  assert.equal(mount.querySelector('#dock-active-generators').textContent, 'qvina2 + kite_ga');

  // Switching pipeline updates active generators display
  const pipeSel = mount.querySelector('#dock-pipeline-select');
  pipeSel.value = 'dock_native';
  pipeSel.dispatchEvent('change');
  assert.equal(mount.querySelector('#dock-active-generators').textContent, 'kite3 (physical)');
  pipeSel.value = 'dock';
  pipeSel.dispatchEvent('change');

  // setDockingConfig + getDockingSpec propagation
  ui.setDockingConfig({
    pipeline: 'dock',
    num_modes: 120,
    export_all_poses: false,
    seed: 9001,
    profile: 'soar',
    runtime: {
      resources_pct: 60,
      compute_device: 'cuda',
      use_calibration: true,
      ort_dylib_path: 'C:\\ort\\onnxruntime.dll',
    },
    execution: {
      kite_bin_path: 'D:\\kite\\bin',
      pocket_format: 'config_txt',
    },
  });

  const spec = ui.getDockingSpec();
  assert.equal(spec.complex_id, '2HYY');
  assert.equal(spec.num_modes, 120);
  assert.equal(spec.seed, 9001);
  assert.equal(spec.profile, 'soar');
  assert.equal(spec.runtime.resources_pct, 60);
  assert.equal(spec.runtime.compute_device, 'cuda');
  assert.equal(spec.runtime.use_calibration, true);
  assert.equal(spec.runtime.ort_dylib_path, 'C:\\ort\\onnxruntime.dll');
  assert.equal(spec.execution.kite_bin_path, 'D:\\kite\\bin');
  assert.equal(spec.execution.pocket_format, 'config_txt');

  // Utility & diagnostic callbacks
  mount.querySelector('#btn-apex-doctor').click();
  mount.querySelector('#btn-apex-calibrate').click();
  mount.querySelector('#btn-apex-cite').click();
  mount.querySelector('#btn-apex-licenses').click();
  assert.equal(extraEvents.doctorReqs.length, 1);
  assert.equal(extraEvents.calibrateReqs.length, 1);
  assert.equal(extraEvents.citeReqs.length, 1);
  assert.equal(extraEvents.licenseReqs.length, 1);

  ui.setApexDiagnostic('Doctor (kite doctor)', 'cnn_smoke_passed: true');
  assert.equal(mount.querySelector('#apex-diag-output').textContent, 'cnn_smoke_passed: true');

  mount.querySelector('#btn-apex-score').click();
  mount.querySelector('#btn-apex-score-ref').click();
  mount.querySelector('#btn-apex-type-raw').click();
  mount.querySelector('#btn-apex-verify-scores').click();
  assert.equal(extraEvents.scoreReqs.length, 2);
  assert.equal(extraEvents.scoreReqs[0].mode, 'score');
  assert.equal(extraEvents.scoreReqs[1].mode, 'score_reference');
  assert.equal(extraEvents.typeRawReqs.length, 1);
  assert.equal(extraEvents.verifyReqs.length, 1);

  // Clicking Run KITE Apex Docking emits full spec
  mount.querySelector('#btn-run-docking').click();
  assert.equal(events.dockRuns.length, 1);
  assert.equal(events.dockRuns[0].num_modes, 120);
  assert.equal(events.dockRuns[0].execution.kite_bin_path, 'D:\\kite\\bin');

  // Results rendering: CNN / pK / Native columns, 3-CNN sub-model pills, fallback warning, artifacts bar
  ui.setDockingResult({
    complex_id: '2HYY',
    engine_mode: 'kite-apex:soar',
    binary_version: 'kite3-product 1.0.0-alpha.5.standalone.3',
    compute_backend: 'cpu (8 CPU workers)',
    cuda_fallback_reason: 'CUDA EP not loaded',
    search_seconds: 2.4,
    cnn_seconds: 0.7,
    candidate_pool_size: 45,
    pool_counts_by_engine: { kite3: 15, qvina2: 15, kite_ga: 15 },
    poses: [
      {
        pose_id: 1,
        source_engine: 'KITE3',
        cnn_score: 0.9142,
        cnn_affinity_pk: 7.82,
        native_score: -10.85,
        affinity_kcal: -10.85,
        rmsd_lb: 0.0,
        rmsd_ub: 0.0,
        ligand_efficiency: 0.24,
        hbond_count: 3,
        model_scores: [0.91, 0.92, 0.912],
        model_affinities_pk: [7.8, 7.9, 7.76],
      },
      {
        pose_id: 2,
        source_engine: 'KITE-GA',
        cnn_score: 0.805,
        cnn_affinity_pk: 6.41,
        native_score: -9.9,
        affinity_kcal: -9.9,
        rmsd_lb: 1.2,
        rmsd_ub: 2.1,
        ligand_efficiency: 0.22,
        hbond_count: 2,
        model_scores: [0.8, 0.81, 0.805],
        model_affinities_pk: [6.4, 6.5, 6.33],
      },
    ],
    artifacts: {
      poses_sdf: 'MOCK SDF',
      results_csv: 'rank,cnn_score\n',
      run_json: '{"status":"complete"}',
    },
  });

  assert.equal(mount.querySelector('#dock-engine-badge').textContent, 'kite-apex:soar');
  assert.match(mount.querySelector('#dock-run-meta').textContent, /search 2\.40s/);
  assert.match(mount.querySelector('#dock-fallback-banner').textContent, /CUDA EP not loaded/);

  const tableHtml = mount.querySelector('#dock-poses-table').innerHTML;
  assert.ok(tableHtml.includes('>CNN<'), 'Table header must include CNN column');
  assert.ok(tableHtml.includes('0.914'), 'Pose 1 must display CNN score');
  assert.ok(tableHtml.includes('7.82'), 'Pose 1 must display pK');
  assert.ok(tableHtml.includes('>K3<'), 'Pose 1 must render K3 source badge');

  const breakdownHtml = mount.querySelector('#dock-pose-breakdown').innerHTML;
  assert.match(breakdownHtml, /dense_1_3/);
  assert.match(breakdownHtml, /PT_KD_3/);
  assert.match(breakdownHtml, /crossdock_KD_4/);

  // Download artifact pill click
  const sdfPill = mount.querySelector('[data-artifact-key="poses_sdf"]');
  assert.ok(sdfPill);
  sdfPill.click();
  assert.equal(extraEvents.downloadedArtifacts.length, 1);
  assert.equal(extraEvents.downloadedArtifacts[0].filename, 'poses.sdf');

  // Selecting pose #2 updates breakdown & emits onSelectPose
  const pose2Row = mount.querySelector('tr[data-pose-id="2"]');
  assert.ok(pose2Row);
  pose2Row.click();
  assert.equal(events.selectedPoses.length, 1);
  assert.equal(events.selectedPoses[0].pose_id, 2);
  assert.match(mount.querySelector('#dock-pose-breakdown').innerHTML, /0\.800/);
});

test('setDockingConfig preserves prep.flexible_side_chains.max_residues and execution.protocol/timeout_secs', () => {
  const { ui } = createMountedWorkbench();

  ui.setDockingConfig({
    prep: {
      flexible_side_chains: {
        max_residues: 6,
      },
    },
    execution: {
      protocol: 'kite_cli',
      timeout_secs: 45,
    },
  });

  const cfg = ui.getDockingConfig();
  assert.equal(cfg.prep.flexible_side_chains.max_residues, 6);
  assert.equal(cfg.execution.protocol, 'kite_cli');
  assert.equal(cfg.execution.timeout_secs, 45);

  const spec = ui.getDockingSpec();
  assert.equal(spec.prep.flexible_side_chains.max_residues, 6);
  assert.equal(spec.execution.protocol, 'kite_cli');
  assert.equal(spec.execution.timeout_secs, 45);
});

test('main.js window.__KITE_STUDIO__.runDocking({ profile: "hop" }) forwards hop preset instead of custom', async (t) => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const activeIntervals = [];

  const mountPlaceholder = null;
  void mountPlaceholder;
  const appMount = new MockElement('div');
  appMount.id = 'app';
  const capturedSpecs = [];

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === '@kite-studio/ui/theme.css' ||
        specifier === '@kite-studio/viewer-molstar' ||
        specifier === '@kite-studio/studio-pathtracer'
      ) {
        return { shortCircuit: true, url: `kite-mock:///${specifier}` };
      }
      if (specifier === '@kite-studio/bridge') {
        const bridgeUrl = new URL('../../bridge/src/index.js', import.meta.url).href;
        return { shortCircuit: true, url: `kite-bridge-spy:///${encodeURIComponent(bridgeUrl)}` };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-mock:///@kite-studio/ui/theme.css') {
        return { shortCircuit: true, format: 'module', source: 'export default "";' };
      }
      if (url === 'kite-mock:///@kite-studio/viewer-molstar') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export class MolstarViewer {
              async init() {}
              async loadPdbText() { return { ligandCentroid: [13, 22, 5.5] }; }
              async setGridBox() {}
              async applyPoseCoords() {}
              async setRepresentations() {}
              async applySceneAppearance() {}
              async setLigandSurfaceMesh() { return true; }
              async clearLigandSurfaceMesh() { return true; }
              setResidueLabels() { return 0; }
              focusLigand() { return true; }
              focusResidue() { return true; }
              highlightResidue() { return true; }
              clearHighlight() {}
              focusAtoms() { return true; }
              setMeasurementMode() {}
              setCallbacks() {}
              setMeasurements() {}
              resize() {}
              getStats() { return { fps: 60 }; }
            }
          `,
        };
      }
      if (url === 'kite-mock:///@kite-studio/studio-pathtracer') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_BLENDER_REEXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'Human ABL1 Kinase + Imatinib (2HYY)', ligandRes: 'STI' },
              '3HTB': { title: 'T4 Lysozyme L99A + 2-Propylphenol (3HTB)', ligandRes: 'JZ4' },
            };
            export const PRESET_DEFINITIONS = [
              { id: 'active-scene', label: '0. Active Scene (Exact View)' },
              { id: 'waxy-sss', label: 'Waxy SSS' },
            ];
            export class StudioEngine {
              async init() {}
              async setComplexFromPdb() {}
              async setSceneAppearance() {}
              async setPreset() {}
              setOverlayLabels() {}
              setLabelLayer() {}
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              async applyCameraSnapshot(s) { return s; }
              resize() {}
              getState() { return { stage: 'standby', complete: false }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-bridge-spy:///')) {
        const realHref = decodeURIComponent(url.slice('kite-bridge-spy:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realHref)};
            export * from ${JSON.stringify(realHref)};
            export function createKiteBridge(options) {
              const b = realBridge.createKiteBridge(options);
              b.runDockingJob = async (spec, { onProgress } = {}) => {
                const norm = realBridge.normalizeDockingSpec(spec);
                realBridge.validateDockingSpecClient(norm);
                globalThis.__KITE_TEST_CAPTURED_SPECS__.push(norm);
                onProgress?.({ percent: 25, stage: 'KITE3 search', elapsed_ms: 120, detail: null });
                onProgress?.({ percent: 100, stage: 'Complete', elapsed_ms: 480, detail: null });
                return {
                  run_id: 7,
                  complex_id: norm.complex_id,
                  ligand_id: norm.ligand_id ?? null,
                  engine_mode: 'kite-apex:' + norm.profile,
                  pipeline: norm.pipeline,
                  grid_box: norm.grid_box,
                  ligand_centroid: [13, 22, 5.5],
                  profile: norm.profile,
                  compute_backend: 'cpu',
                  binary_version: 'kite3-product 1.0.0-alpha.5.standalone.3',
                  cnn_device: 'cpu',
                  active_engines: ['kite_ga'],
                  top1_cnn_score: 0.912,
                  top1_cnn_affinity_pk: 7.45,
                  poses: [
                    {
                      pose_id: 1,
                      source_engine: 'kite_ga',
                      cnn_score: 0.912,
                      cnn_affinity_pk: 7.45,
                      native_score: -10.2,
                      affinity_kcal: -10.2,
                      rmsd_lb: 0.0,
                      rmsd_ub: 0.0,
                      ligand_efficiency: 0.23,
                      hbond_count: 1,
                      coords_centered: new Array(45 * 3).fill(0),
                    },
                  ],
                };
              };
              return b;
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  globalThis.__KITE_TEST_CAPTURED_SPECS__ = capturedSpecs;
  globalThis.window = {
    location: { search: '', origin: 'http://localhost:5180' },
    crossOriginIsolated: false,
    addEventListener() {},
  };
  globalThis.document = {
    getElementById(id) {
      return id === 'app' ? appMount : null;
    },
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) clearInterval(id);
    globalThis.setInterval = prevSetInterval;
    delete globalThis.__KITE_TEST_CAPTURED_SPECS__;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  const mainUrl = new URL('../../../apps/shell-tauri/src/main.js', import.meta.url).href;
  await import(mainUrl);

  const deadline = Date.now() + 5000;
  while (!globalThis.window.__KITE_STUDIO__ && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
  assert.ok(globalThis.window.__KITE_STUDIO__, 'window.__KITE_STUDIO__ should initialize');
  assert.equal(globalThis.window.__KITE_STUDIO__.getDockingConfig().profile, 'apex');

  const result = await globalThis.window.__KITE_STUDIO__.runDocking({ profile: 'hop' });
  assert.equal(capturedSpecs.length, 1);
  const forwarded = capturedSpecs[0];
  assert.equal(forwarded.profile, 'hop');
  assert.deepEqual(forwarded.search, {
    kite3_grid_lbfgs: false,
    qvina_mc_bfgs: false,
    gnina_physics_search: false,
    kite_ga_chemplp: true,
    kite2_diffusion: false,
  });
  assert.equal(result.profile, 'hop');
  assert.deepEqual(result.active_engines, ['kite_ga']);
});

test('Tab 1 Local Receptor & Ligand Library, Dropzone, Batch Screening, Selection, and CSV/XLSX Export callbacks work', async () => {
  const events = {
    uploadedReceptors: [],
    uploadedLigands: [],
    removedLigands: [],
    clearedCount: 0,
    batchRuns: 0,
    batchCancels: 0,
    selectedBatchLigands: [],
    exportCsvCount: 0,
    exportXlsxCount: 0,
  };

  const { mount, ui } = createMountedWorkbench({
    onUploadReceptor: (info) => events.uploadedReceptors.push(info),
    onUploadLigands: (files) => events.uploadedLigands.push(files),
    onRemoveLigand: (id) => events.removedLigands.push(id),
    onClearLigands: () => events.clearedCount++,
    onRunBatchDocking: () => events.batchRuns++,
    onCancelBatchDocking: () => events.batchCancels++,
    onSelectBatchLigand: (row) => events.selectedBatchLigands.push(row),
    onExportBatchCsv: () => events.exportCsvCount++,
    onExportBatchXlsx: () => events.exportXlsxCount++,
  });

  // Dropzone routes .cif to onUploadReceptor and .sdf to onUploadLigands
  const dropzone = mount.querySelector('#dropzone-files');
  await dropzone.listeners.get('drop')[0]({
    preventDefault() {},
    dataTransfer: {
      files: [
        { name: 'target.cif', text: async () => 'data_TARGET\n' },
        { name: 'screen.sdf', text: async () => 'Lig1\n$$$$' },
      ],
    },
  });
  assert.equal(events.uploadedReceptors.length, 1);
  assert.equal(events.uploadedReceptors[0].filename, 'target.cif');
  assert.equal(events.uploadedLigands.length, 1);
  assert.equal(events.uploadedLigands[0][0].filename, 'screen.sdf');

  // setComplexOptions updates select options and active value
  ui.setComplexOptions(
    [
      { id: '2HYY', title: '2HYY' },
      { id: 'TARGET', title: 'target.cif (MMCIF)' },
    ],
    'TARGET'
  );
  assert.equal(mount.querySelector('#complex-select').value, 'TARGET');

  // setLigandLibrary populates table, auto-selects items, updates Screen Library (N)
  ui.setLigandLibrary([
    {
      ligand_id: 'lig_1',
      name: 'HitOne',
      source_file: 'screen.sdf',
      format: 'sdf',
      heavy_atom_count: 14,
      rotatable_bonds: 3,
      molecular_weight: 210.25,
    },
    {
      ligand_id: 'lig_2',
      name: 'HitTwo',
      source_file: 'extra.mol2',
      format: 'mol2',
      heavy_atom_count: 18,
      rotatable_bonds: 5,
      molecular_weight: 265.4,
    },
  ]);

  assert.equal(mount.querySelector('#ligand-lib-badge').textContent, '2 ligands');
  assert.deepEqual(ui.getSelectedLigandIds(), ['lig_1', 'lig_2']);
  assert.equal(mount.querySelector('#btn-run-batch').textContent, 'Screen Library (2)');
  assert.equal(mount.querySelector('#btn-run-batch').disabled, false);
  assert.equal(mount.querySelector('#btn-clear-ligands').disabled, false);

  // Uncheck lig_2 -> getSelectedLigandIds returns ['lig_1'] and Screen Library (1)
  const cb2 = mount.querySelector('[data-ligand-select="lig_2"]');
  assert.ok(cb2);
  cb2.checked = false;
  cb2.dispatchEvent('change');
  assert.deepEqual(ui.getSelectedLigandIds(), ['lig_1']);
  assert.equal(mount.querySelector('#btn-run-batch').textContent, 'Screen Library (1)');

  // Remove button & Clear button callbacks
  mount.querySelector('[data-ligand-remove="lig_1"]').click();
  assert.deepEqual(events.removedLigands, ['lig_1']);
  mount.querySelector('#btn-clear-ligands').click();
  assert.equal(events.clearedCount, 1);

  // Batch busy, progress, report, row click, and exports
  mount.querySelector('#btn-run-batch').click();
  assert.equal(events.batchRuns, 1);

  ui.setBatchBusy(true);
  assert.equal(mount.querySelector('#btn-cancel-batch').disabled, false);
  mount.querySelector('#btn-cancel-batch').click();
  assert.equal(events.batchCancels, 1);

  ui.setBatchProgress({
    batch_id: 'batch_test_1',
    status: 'running',
    total_ligands: 2,
    completed_ligands: 1,
    failed_ligands: 0,
    current_ligand_name: 'HitTwo',
    elapsed_ms: 15,
  });
  assert.equal(mount.querySelector('#batch-progress-fill').style.width, '50%');
  assert.match(mount.querySelector('#batch-status-text').textContent, /1\/2/);

  ui.setBatchBusy(false);
  ui.setBatchReport({
    batch_id: 'batch_test_1',
    complex_id: 'TARGET',
    status: 'completed',
    engine_mode: 'kite-apex-static:apex',
    total_ligands: 2,
    completed_ligands: 2,
    failed_ligands: 0,
    elapsed_ms: 34,
    results: [
      {
        rank: 1,
        ligand_id: 'lig_1',
        ligand_name: 'HitOne',
        source_file: 'screen.sdf',
        format: 'sdf',
        status: 'completed',
        best_affinity_kcal: -9.45,
        best_ligand_efficiency: 0.32,
        best_hbond_count: 2,
        best_source_engine: 'KITE3',
        poses: [],
      },
      {
        rank: 2,
        ligand_id: 'lig_2',
        ligand_name: 'HitTwo',
        source_file: 'extra.mol2',
        format: 'mol2',
        status: 'completed',
        best_affinity_kcal: -8.1,
        best_ligand_efficiency: 0.25,
        best_hbond_count: 1,
        best_source_engine: 'KITE-GA',
        poses: [],
      },
    ],
  });

  assert.equal(mount.querySelector('#batch-progress-fill').style.width, '100%');
  assert.equal(mount.querySelector('#btn-export-csv').disabled, false);
  assert.equal(mount.querySelector('#btn-export-xlsx').disabled, false);

  const row2 = mount.querySelector('tr[data-batch-ligand-id="lig_2"]');
  assert.ok(row2);
  row2.click();
  assert.equal(events.selectedBatchLigands.length, 1);
  assert.equal(events.selectedBatchLigands[0].ligand_id, 'lig_2');

  mount.querySelector('#btn-export-csv').click();
  mount.querySelector('#btn-export-xlsx').click();
  assert.equal(events.exportCsvCount, 1);
  assert.equal(events.exportXlsxCount, 1);
});

test('main.js window.__KITE_STUDIO__ supports receptor/ligand upload, batch screening, and CSV/XLSX export', async (t) => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const activeIntervals = [];
  const mountPlaceholder = null;
  void mountPlaceholder;
  const appMount = new MockElement('div');
  appMount.id = 'app';
  const applyPoseCalls = [];

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === '@kite-studio/ui/theme.css' ||
        specifier === '@kite-studio/viewer-molstar' ||
        specifier === '@kite-studio/studio-pathtracer'
      ) {
        return { shortCircuit: true, url: `kite-mock-batch:///${specifier}` };
      }
      if (specifier === '@kite-studio/bridge') {
        const bridgeUrl = new URL('../../bridge/src/index.js', import.meta.url).href;
        return { shortCircuit: true, url: `kite-bridge-batch-spy:///${encodeURIComponent(bridgeUrl)}` };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url.startsWith('kite-bridge-batch-spy:///')) {
        const realHref = decodeURIComponent(url.slice('kite-bridge-batch-spy:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realHref)};
            export * from ${JSON.stringify(realHref)};
            export function createKiteBridge(options) {
              const b = realBridge.createKiteBridge(options);
              b.runBatchDocking = async (spec, opts = {}) => {
                const norm = realBridge.normalizeBatchDockingSpec(spec);
                realBridge.validateBatchDockingSpecClient(norm);
                const report = {
                  batch_id: 'batch_mock_1',
                  complex_id: norm.complex_id,
                  status: 'completed',
                  engine_mode: 'kite-apex:' + norm.profile,
                  total_ligands: norm.ligand_ids.length,
                  completed_ligands: norm.ligand_ids.length,
                  failed_ligands: 0,
                  elapsed_ms: 15,
                  ligand_centroid: [10, 20, 30],
                  results: norm.ligand_ids.map((lid, idx) => ({
                    rank: idx + 1,
                    ligand_id: lid,
                    ligand_name: 'DemoLig',
                    source_file: 'lib.sdf',
                    format: 'sdf',
                    status: 'completed',
                    heavy_atom_count: 2,
                    rotatable_bonds: 0,
                    molecular_weight: 28.01,
                    best_affinity_kcal: -7.5,
                    best_cnn_score: 0.88,
                    best_cnn_affinity_pk: 6.9,
                    best_native_score: -7.5,
                    best_ligand_efficiency: 0.45,
                    best_hbond_count: 1,
                    best_source_engine: 'kite3',
                    pose_count: 1,
                    elapsed_ms: 10,
                    poses: [
                      {
                        pose_id: 1,
                        cnn_score: 0.88,
                        cnn_affinity_pk: 6.9,
                        native_score: -7.5,
                        affinity_kcal: -7.5,
                        rmsd_lb: 0,
                        rmsd_ub: 0,
                        ligand_efficiency: 0.45,
                        hbond_count: 1,
                        source_engine: 'kite3',
                        coords_centered: [0, 0, 0, 1.4, 0, 0],
                      },
                    ],
                  })),
                };
                b.transport._batchReports.set('batch_mock_1', report);
                opts.onProgress?.({ batch_id: 'batch_mock_1', status: 'completed', total_ligands: report.total_ligands, completed_ligands: report.completed_ligands, failed_ligands: 0 });
                return report;
              };
              return b;
            }
          `,
        };
      }
      if (url === 'kite-mock-batch:///@kite-studio/ui/theme.css') {
        return { shortCircuit: true, format: 'module', source: 'export default "";' };
      }
      if (url === 'kite-mock-batch:///@kite-studio/viewer-molstar') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export class MolstarViewer {
              async init() {}
              async loadPdbText() { return { ligandCentroid: [10, 20, 30] }; }
              async setGridBox() {}
              async applyPoseCoords(coords, centroid, topology) {
                globalThis.__KITE_BATCH_POSE_CALLS__.push({ coords, centroid, topology });
                return true;
              }
              async setRepresentations() {}
              async applySceneAppearance() {}
              async setLigandSurfaceMesh() { return true; }
              async clearLigandSurfaceMesh() { return true; }
              setResidueLabels() { return 0; }
              focusLigand() { return true; }
              focusResidue() { return true; }
              highlightResidue() { return true; }
              clearHighlight() {}
              focusAtoms() { return true; }
              setMeasurementMode() {}
              setCallbacks() {}
              setMeasurements() {}
              resize() {}
              getStats() { return { fps: 60 }; }
            }
          `,
        };
      }
      if (url === 'kite-mock-batch:///@kite-studio/studio-pathtracer') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_BLENDER_REEXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'Human ABL1 Kinase + Imatinib (2HYY)', ligandRes: 'STI' },
              '3HTB': { title: 'T4 Lysozyme L99A + 2-Propylphenol (3HTB)', ligandRes: 'JZ4' },
            };
            export const PRESET_DEFINITIONS = [
              { id: 'active-scene', label: '0. Active Scene (Exact View)' },
              { id: 'waxy-sss', label: 'Waxy SSS' },
            ];
            export class StudioEngine {
              async init() {}
              async setComplexFromPdb() {}
              async setSceneAppearance() {}
              async setPreset() {}
              setOverlayLabels() {}
              setLabelLayer() {}
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              async applyCameraSnapshot(s) { return s; }
              resize() {}
              getState() { return { stage: 'standby', complete: false }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  globalThis.__KITE_BATCH_POSE_CALLS__ = applyPoseCalls;
  globalThis.window = {
    location: { search: '', origin: 'http://localhost:5180' },
    crossOriginIsolated: false,
    addEventListener() {},
  };
  globalThis.document = {
    getElementById(id) {
      return id === 'app' ? appMount : null;
    },
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) clearInterval(id);
    globalThis.setInterval = prevSetInterval;
    delete globalThis.__KITE_BATCH_POSE_CALLS__;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  const mainUrl = new URL('../../../apps/shell-tauri/src/main.js?batch_test=1', import.meta.url).href;
  await import(mainUrl);

  const deadline = Date.now() + 5000;
  while (!globalThis.window.__KITE_STUDIO__ && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
  const api = globalThis.window.__KITE_STUDIO__;
  assert.ok(api, 'window.__KITE_STUDIO__ should initialize');

  await api.switchTab('docking');
  const rec = await api.uploadReceptor({
    filename: 'my_apo.pdb',
    content: [
      'ATOM      1  N   ALA A   1      10.000  20.000  30.000  1.00 20.00           N',
      'ATOM      2  CA  ALA A   1      11.200  20.500  30.200  1.00 20.00           C',
      'END',
    ].join('\n'),
  });
  assert.equal(rec.summary.id, 'MY_APO');

  const up = await api.uploadLigands([
    {
      filename: 'lib.sdf',
      content: [
        'DemoLig',
        '  KITE',
        '',
        '  2  1  0  0  0  0  0  0  0  0999 V2000',
        '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
        '    1.4000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
        '  1  2  1  0  0  0  0',
        'M  END',
        '$$$$',
      ].join('\n'),
    },
  ]);
  assert.equal(up.added.length, 1);

  const blindBox = await api.runBlindBox(4.0);
  assert.ok(blindBox.size.every((s) => s >= 12 && s <= 200));

  const report = await api.runBatchDocking({ num_modes: 2, parallel_jobs: 2 });
  assert.equal(report.status, 'completed');
  assert.equal(report.results.length, 1);
  assert.equal(report.results[0].best_cnn_score, 0.88);
  assert.ok(applyPoseCalls.length >= 1);
  assert.ok(applyPoseCalls[applyPoseCalls.length - 1].topology?.atoms?.length === 2);

  const csv = await api.exportBatchResults('csv');
  assert.ok(csv.filename.endsWith('.csv'));
  assert.ok(new TextDecoder().decode(csv.bytes).includes('Best CNN Score'));
  const xlsx = await api.exportBatchResults('xlsx');
  assert.deepEqual(Array.from(xlsx.bytes.slice(0, 4)), [0x50, 0x4b, 0x03, 0x04]);
});

test('Tab 2 Analyze & 3D sequence strip bar, filters, hover/select sync, and visibility work end-to-end', () => {
  const events = {
    hovered: [],
    selected: [],
  };

  const { mount, ui } = createMountedWorkbench({
    onHoverSequenceResidue: (res) => events.hovered.push(res),
    onSelectSequenceResidue: (res) => events.selected.push(res),
  });

  const requiredSelectors = [
    '#sequence-strip-bar',
    '#seq-chain-select',
    '#btn-seq-pocket-only',
    '#seq-search-input',
    '#seq-status-badge',
    '#btn-seq-toggle',
    '#sequence-residues',
    '#btn-measure-off',
    '#btn-measure-dist',
    '#btn-measure-angle',
    '#btn-measure-clear',
    '#measure-pending-banner',
    '#measure-manual-row',
    '#measure-atom-a',
    '#measure-atom-b',
    '#measure-atom-c',
    '#btn-measure-add',
    '#measurements-table',
    '#measurements-tbody',
  ];
  for (const sel of requiredSelectors) {
    assert.ok(mount.querySelector(sel), `Expected element ${sel} to exist in Tab 2 UI`);
  }

  const seqBar = mount.querySelector('#sequence-strip-bar');
  assert.equal(seqBar.classList.contains('visible'), false, 'Sequence strip hidden in docking tab');

  ui.setActiveTab('analyze');
  assert.equal(seqBar.classList.contains('visible'), true, 'Sequence strip visible in analyze tab');
  ui.setActiveTab('studio');
  assert.equal(seqBar.classList.contains('visible'), false, 'Sequence strip hidden in studio tab');
  ui.setActiveTab('md');
  assert.equal(seqBar.classList.contains('visible'), false, 'Sequence strip hidden in md tab');
  ui.setActiveTab('analyze');

  const sampleReport = {
    complex_id: '2HYY',
    total_residues: 4,
    pocket_residue_count: 2,
    chains: [
      {
        chain_id: 'A',
        residue_count: 2,
        residues: [
          { chain: 'A', res_seq: 1, ins_code: '', res_name: 'PRO', code1: 'P', ss: 'coil', is_pocket: false, atom_count: 7, ca_coords: [1, 2, 3] },
          { chain: 'A', res_seq: 25, ins_code: '', res_name: 'ASP', code1: 'D', ss: 'sheet', is_pocket: true, atom_count: 8, ca_coords: [12, 22, 5] },
        ],
      },
      {
        chain_id: 'B',
        residue_count: 2,
        residues: [
          { chain: 'B', res_seq: 50, ins_code: '', res_name: 'ILE', code1: 'I', ss: 'helix', is_pocket: true, atom_count: 8, ca_coords: [14, 21, 6] },
          { chain: 'B', res_seq: 80, ins_code: '', res_name: 'THR', code1: 'T', ss: 'coil', is_pocket: false, atom_count: 7, ca_coords: [18, 25, 9] },
        ],
      },
    ],
    selectable_atoms: [
      { atom_key: 'receptor:A:25:OD1', label: 'ASP A:25.OD1', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'OD1', elem: 'O', coords: [12, 22, 5] },
      { atom_key: 'ligand:A:600:O29', label: 'STI A:600.O29', source: 'ligand', chain: 'A', res_seq: 600, res_name: 'STI', atom_name: 'O29', elem: 'O', coords: [14.74, 22, 5] },
      { atom_key: 'receptor:B:50:N', label: 'ILE B:50.N', source: 'receptor', chain: 'B', res_seq: 50, res_name: 'ILE', atom_name: 'N', elem: 'N', coords: [14.74, 24.5, 5] },
    ],
  };

  ui.setSequenceReport(sampleReport);
  assert.equal(mount.querySelector('#seq-status-badge').textContent, '4 res · 2 pocket');
  assert.equal(mount.querySelectorAll('.kite-seq-res').length, 4);

  const aspBtn = mount.querySelector('[data-seq-key="A:25"]');
  assert.ok(aspBtn);
  assert.ok(aspBtn.classList.contains('ss-sheet'));
  assert.ok(aspBtn.classList.contains('pocket'));

  // Hover & click sequence residue callbacks
  aspBtn.dispatchEvent('mouseenter');
  assert.equal(events.hovered.length, 1);
  assert.equal(events.hovered[0].res_seq, 25);
  assert.equal(mount.querySelector('#seq-status-badge').textContent, 'ASP A:25');
  aspBtn.dispatchEvent('mouseleave');
  assert.equal(events.hovered.length, 2);
  assert.equal(events.hovered[1], null);

  aspBtn.click();
  assert.equal(events.selected.length, 1);
  assert.equal(events.selected[0].res_name, 'ASP');
  assert.ok(aspBtn.classList.contains('active'));

  // External 3D sync via setActiveSequenceResidue
  ui.setActiveSequenceResidue('B', 50, { hovered: true });
  assert.equal(mount.querySelector('#seq-status-badge').textContent, 'ILE B:50');
  assert.ok(mount.querySelector('[data-seq-key="B:50"]').classList.contains('hovered'));
  ui.setActiveSequenceResidue(null, null, { hovered: true });
  assert.equal(mount.querySelector('#seq-status-badge').textContent, 'ASP A:25');

  // Chain filter
  const chainSelect = mount.querySelector('#seq-chain-select');
  chainSelect.value = 'B';
  chainSelect.dispatchEvent('change');
  assert.equal(mount.querySelectorAll('.kite-seq-res').length, 2);

  chainSelect.value = 'ALL';
  chainSelect.dispatchEvent('change');
  assert.equal(mount.querySelectorAll('.kite-seq-res').length, 4);

  // Pocket only filter
  mount.querySelector('#btn-seq-pocket-only').click();
  assert.equal(mount.querySelectorAll('.kite-seq-res').length, 2);

  // Search filter
  const searchInput = mount.querySelector('#seq-search-input');
  searchInput.value = 'ASP';
  searchInput.dispatchEvent('input');
  assert.equal(mount.querySelectorAll('.kite-seq-res').length, 1);
  assert.ok(mount.querySelector('[data-seq-key="A:25"]'));

  // Collapse toggle
  mount.querySelector('#btn-seq-toggle').click();
  assert.ok(seqBar.classList.contains('collapsed'));
  assert.equal(mount.querySelector('#btn-seq-toggle').textContent, 'Show');
});

test('Tab 2 Geometry Measurements mode switching, manual add, table actions, and clear callbacks work', () => {
  const events = {
    modes: [],
    manualAdds: [],
    focused: [],
    removed: [],
    cleared: 0,
  };

  const { mount, ui } = createMountedWorkbench({
    onMeasurementModeChange: (m) => events.modes.push(m),
    onAddManualMeasurement: (req) => events.manualAdds.push(req),
    onFocusMeasurement: (m) => events.focused.push(m),
    onRemoveMeasurement: (id) => events.removed.push(id),
    onClearMeasurements: () => events.cleared++,
  });

  ui.setSequenceReport({
    complex_id: '2HYY',
    total_residues: 2,
    pocket_residue_count: 1,
    chains: [
      {
        chain_id: 'A',
        residue_count: 2,
        residues: [
          { chain: 'A', res_seq: 25, ins_code: '', res_name: 'ASP', code1: 'D', ss: 'sheet', is_pocket: true, atom_count: 8 },
          { chain: 'A', res_seq: 27, ins_code: '', res_name: 'GLY', code1: 'G', ss: 'coil', is_pocket: false, atom_count: 4 },
        ],
      },
    ],
    selectable_atoms: [
      { atom_key: 'receptor:A:25:OD1', label: 'ASP A:25.OD1', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'OD1', elem: 'O', coords: [0, 0, 0] },
      { atom_key: 'ligand:A:600:O29', label: 'STI A:600.O29', source: 'ligand', chain: 'A', res_seq: 600, res_name: 'STI', atom_name: 'O29', elem: 'O', coords: [2.74, 0, 0] },
      { atom_key: 'receptor:A:27:CA', label: 'GLY A:27.CA', source: 'receptor', chain: 'A', res_seq: 27, res_name: 'GLY', atom_name: 'CA', elem: 'C', coords: [2.74, 2.0, 0] },
    ],
  });

  const atomC = mount.querySelector('#measure-atom-c');
  assert.equal(atomC.disabled, true);
  assert.equal(atomC.style.display, 'none');

  mount.querySelector('#btn-measure-dist').click();
  assert.deepEqual(events.modes, ['distance']);
  assert.equal(atomC.disabled, true);
  assert.equal(mount.querySelector('#measure-pending-banner').textContent, 'Select 2 atoms in 3D or pick below');

  ui.setPendingMeasurementAtoms([
    { res_name: 'ASP', chain: 'A', res_seq: 25, atom_name: 'OD1' },
  ]);
  assert.match(mount.querySelector('#measure-pending-banner').textContent, /Picked: ASP A:25\.OD1 -> select 2nd atom/);

  mount.querySelector('#btn-measure-add').click();
  assert.equal(events.manualAdds.length, 1);
  assert.equal(events.manualAdds[0].kind, 'distance');
  assert.equal(events.manualAdds[0].atomKeys.length, 2);

  mount.querySelector('#btn-measure-angle').click();
  assert.deepEqual(events.modes, ['distance', 'angle']);
  assert.equal(atomC.disabled, false);
  assert.equal(atomC.style.display, '');

  mount.querySelector('#btn-measure-add').click();
  assert.equal(events.manualAdds.length, 2);
  assert.equal(events.manualAdds[1].kind, 'angle');
  assert.equal(events.manualAdds[1].atomKeys.length, 3);

  ui.setMeasurements([
    {
      measurement_id: 'm1',
      kind: 'distance',
      value: 2.74,
      unit: 'Å',
      label: 'ASP A:25.OD1 ↔ STI A:600.O29',
      atoms: [
        { label: 'ASP A:25.OD1', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'OD1', elem: 'O', coords: [0, 0, 0] },
        { label: 'STI A:600.O29', source: 'ligand', chain: 'A', res_seq: 600, res_name: 'STI', atom_name: 'O29', elem: 'O', coords: [2.74, 0, 0] },
      ],
    },
    {
      measurement_id: 'm2',
      kind: 'angle',
      value: 109.5,
      unit: '°',
      label: 'ASP A:25.OD1 – STI A:600.O29 – GLY A:27.CA',
      atoms: [
        { label: 'ASP A:25.OD1', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'OD1', elem: 'O', coords: [0, 0, 0] },
        { label: 'STI A:600.O29', source: 'ligand', chain: 'A', res_seq: 600, res_name: 'STI', atom_name: 'O29', elem: 'O', coords: [2.74, 0, 0] },
        { label: 'GLY A:27.CA', source: 'receptor', chain: 'A', res_seq: 27, res_name: 'GLY', atom_name: 'CA', elem: 'C', coords: [2.74, 2.0, 0] },
      ],
    },
  ]);

  const tbodyHtml = mount.querySelector('#measurements-tbody').innerHTML;
  assert.ok(tbodyHtml.includes('2.74 Å'));
  assert.ok(tbodyHtml.includes('109.5°'));

  mount.querySelector('[data-measure-focus="m1"]').click();
  assert.equal(events.focused.length, 1);
  assert.equal(events.focused[0].measurement_id, 'm1');

  mount.querySelector('[data-measure-remove="m1"]').click();
  assert.deepEqual(events.removed, ['m1']);

  mount.querySelector('#btn-measure-clear').click();
  assert.equal(events.cleared, 1);
});

test('Tab 2 Dihedral 4pt, Contact 1-click Pin/Measure, and Tab 3 Quick Annotations sync cleanly', () => {
  const events = {
    modes: [],
    manualAdds: [],
    contactMeasures: [],
    labelConfigs: [],
  };
  const { mount, ui } = createMountedWorkbench({
    onMeasurementModeChange: (m) => events.modes.push(m),
    onAddManualMeasurement: (req) => events.manualAdds.push(req),
    onMeasureInteractionContact: (row) => events.contactMeasures.push(row),
    onResidueLabelConfigChange: (cfg) => events.labelConfigs.push(cfg),
  });

  ui.setSequenceReport({
    complex_id: '2HYY',
    total_residues: 2,
    pocket_residue_count: 1,
    chains: [
      {
        chain_id: 'A',
        residue_count: 2,
        residues: [
          { chain: 'A', res_seq: 318, ins_code: '', res_name: 'MET', code1: 'M', ss: 'coil', is_pocket: true, atom_count: 8 },
          { chain: 'A', res_seq: 319, ins_code: '', res_name: 'THR', code1: 'T', ss: 'coil', is_pocket: false, atom_count: 7 },
        ],
      },
    ],
    selectable_atoms: [
      { atom_key: 'r:1', label: 'MET A:318.N', source: 'receptor', chain: 'A', res_seq: 318, res_name: 'MET', atom_name: 'N', elem: 'N', coords: [0, 1, 1] },
      { atom_key: 'r:2', label: 'MET A:318.CA', source: 'receptor', chain: 'A', res_seq: 318, res_name: 'MET', atom_name: 'CA', elem: 'C', coords: [0, 0, 1] },
      { atom_key: 'r:3', label: 'MET A:318.C', source: 'receptor', chain: 'A', res_seq: 318, res_name: 'MET', atom_name: 'C', elem: 'C', coords: [0, 0, 0] },
      { atom_key: 'r:4', label: 'THR A:319.N', source: 'receptor', chain: 'A', res_seq: 319, res_name: 'THR', atom_name: 'N', elem: 'N', coords: [1, 0, 0] },
    ],
  });

  // 1. Dihedral 4pt mode unlocks Atom C & Atom D and adds 4-atom measurement
  const atomD = mount.querySelector('#measure-atom-d');
  assert.equal(atomD.disabled, true);
  mount.querySelector('#btn-measure-dihedral').click();
  assert.deepEqual(events.modes, ['dihedral']);
  assert.equal(atomD.disabled, false);
  assert.equal(atomD.style.display, '');
  mount.querySelector('#btn-measure-add').click();
  assert.equal(events.manualAdds.length, 1);
  assert.equal(events.manualAdds[0].kind, 'dihedral');
  assert.equal(events.manualAdds[0].atomKeys.length, 4);

  // 2. Dihedral badge + CSV export button enablement + Tab 3 summary sync
  const csvBtn = mount.querySelector('#btn-measure-export-csv');
  assert.equal(csvBtn.disabled, true);
  ui.setMeasurements([
    {
      measurement_id: 'dih_test',
      kind: 'dihedral',
      value: -62.4,
      unit: '°',
      label: '-62.4°',
      atoms: [
        { label: 'MET A:318.N', coords: [0, 1, 1] },
        { label: 'MET A:318.CA', coords: [0, 0, 1] },
        { label: 'MET A:318.C', coords: [0, 0, 0] },
        { label: 'THR A:319.N', coords: [1, 0, 0] },
      ],
    },
  ]);
  assert.equal(csvBtn.disabled, false);
  assert.ok(mount.querySelector('#measurements-tbody').innerHTML.includes('-62.4°'));
  assert.ok(mount.querySelector('#studio-annot-summary').textContent.includes('1 meas'));

  // 3. Contacts 1-click Pin & Measure icons
  ui.setInteractions([
    {
      kind: 'HydrogenBond',
      chain: 'A',
      res_seq: 318,
      res_name: 'MET',
      protein_atom: 'N',
      ligand_atom: 'N3',
      distance_angstrom: 2.94,
    },
  ]);
  const pinBtn = mount.querySelector('[data-contact-pin="A:318"]');
  const measBtn = mount.querySelector('[data-contact-measure="0"]');
  assert.ok(pinBtn && measBtn);
  pinBtn.click();
  assert.ok(events.labelConfigs.at(-1).pinnedKeys.includes('A:318'));
  measBtn.click();
  assert.equal(events.contactMeasures.length, 1);
  assert.equal(events.contactMeasures[0].protein_atom, 'N');

  // 4. Tab 3 Studio quick annotations sync + Reset Drag button
  ui.setResidueLabelConfig({
    scope: 'pinned',
    pinnedKeys: ['A:318'],
    style: 'halo',
    fontSize: 12,
    labelOffsets: { 'A:318': [32, -18] },
  });
  const resetDragBtn = mount.querySelector('#btn-studio-reset-label-offsets');
  assert.equal(resetDragBtn.disabled, false);
  assert.match(resetDragBtn.textContent, /Reset Drag \(1\)/);
  resetDragBtn.click();
  assert.deepEqual(events.labelConfigs.at(-1).labelOffsets, {});
  assert.equal(resetDragBtn.disabled, true);
});

test('main.js window.__KITE_STUDIO__ integrates getSequence, setMeasurementMode, measureGeometry, focusSequenceResidue, and clearMeasurements', async (t) => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const activeIntervals = [];
  const mountPlaceholder = null;
  void mountPlaceholder;
  const appMount = new MockElement('div');
  appMount.id = 'app';
  const molstarEvents = {
    modes: [],
    measurements: [],
    focusedResidues: [],
    residueLabels: [],
    studioScenes: [],
    studioOverlays: [],
    callbacks: null,
  };

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === '@kite-studio/ui/theme.css' ||
        specifier === '@kite-studio/viewer-molstar' ||
        specifier === '@kite-studio/studio-pathtracer'
      ) {
        return { shortCircuit: true, url: `kite-mock-analyze:///${specifier}` };
      }
      if (specifier === '@kite-studio/bridge') {
        const bridgeUrl = new URL('../../bridge/src/index.js', import.meta.url).href;
        return { shortCircuit: true, url: `kite-bridge-analyze:///${encodeURIComponent(bridgeUrl)}` };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-mock-analyze:///@kite-studio/ui/theme.css') {
        return { shortCircuit: true, format: 'module', source: 'export default "";' };
      }
      if (url === 'kite-mock-analyze:///@kite-studio/viewer-molstar') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export class MolstarViewer {
              async init() {}
              async loadPdbText() { return { ligandCentroid: [10, 20, 30] }; }
              async setGridBox() {}
              async applyPoseCoords() {}
              async setRepresentations(r) {
                globalThis.__KITE_ANALYZE_EVENTS__.repCalls = globalThis.__KITE_ANALYZE_EVENTS__.repCalls || [];
                globalThis.__KITE_ANALYZE_EVENTS__.repCalls.push(r);
                return r;
              }
              async applySceneAppearance(a) {
                globalThis.__KITE_ANALYZE_EVENTS__.molstarAppearances = globalThis.__KITE_ANALYZE_EVENTS__.molstarAppearances || [];
                globalThis.__KITE_ANALYZE_EVENTS__.molstarAppearances.push(a);
                return true;
              }
              setResidueLabels(labels, cfg) {
                globalThis.__KITE_ANALYZE_EVENTS__.residueLabels.push({ labels, cfg });
                return labels.length;
              }
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              focusLigand() { return true; }
              focusResidue(chain, resSeq) {
                globalThis.__KITE_ANALYZE_EVENTS__.focusedResidues.push({ chain, resSeq });
                return true;
              }
              highlightResidue() { return true; }
              clearHighlight() {}
              focusAtoms() { return true; }
              setMeasurementMode(mode) { globalThis.__KITE_ANALYZE_EVENTS__.modes.push(mode); }
              setCallbacks(cbs) { globalThis.__KITE_ANALYZE_EVENTS__.callbacks = cbs; }
              setMeasurements(list) { globalThis.__KITE_ANALYZE_EVENTS__.measurements.push(list); }
              resize() {}
              getStats() { return { fps: 60 }; }
            }
          `,
        };
      }
      if (url === 'kite-mock-analyze:///@kite-studio/studio-pathtracer') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_BLENDER_REEXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'Human ABL1 Kinase + Imatinib (2HYY)', ligandRes: 'STI' },
            };
            export const PRESET_DEFINITIONS = [
              { id: 'active-scene', label: '0. Active Scene (Exact View)' },
              { id: 'waxy-sss', label: 'Waxy SSS' },
            ];
            export class StudioEngine {
              async init({ labelLayer } = {}) {
                globalThis.__KITE_ANALYZE_EVENTS__.studioLabelLayer = labelLayer;
              }
              async setComplexFromPdb(id, payload, opts) {
                globalThis.__KITE_ANALYZE_EVENTS__.studioScenes.push({ id, opts });
              }
              async setSceneAppearance(app) {
                globalThis.__KITE_ANALYZE_EVENTS__.studioScenes.push({ setAppearance: app });
              }
              async setPreset() {}
              setOverlayLabels(spec) {
                globalThis.__KITE_ANALYZE_EVENTS__.studioOverlays.push(spec);
              }
              setLabelLayer() {}
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              async applyCameraSnapshot(s) { return s; }
              getLigandCentroid() { return [0, 0, 0]; }
              resize() {}
              getState() { return { stage: 'standby', complete: false }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-bridge-analyze:///')) {
        const realHref = decodeURIComponent(url.slice('kite-bridge-analyze:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realHref)};
            export * from ${JSON.stringify(realHref)};
            export function createKiteBridge(options) {
              const b = realBridge.createKiteBridge(options);
              if (typeof b.getComplexSequence !== 'function') {
                b.getComplexSequence = async (id) => ({
                  complex_id: id,
                  total_residues: 2,
                  pocket_residue_count: 1,
                  chains: [{
                    chain_id: 'A',
                    residue_count: 2,
                    residues: [
                      { chain: 'A', res_seq: 25, ins_code: '', res_name: 'ASP', code1: 'D', ss: 'sheet', is_pocket: true, atom_count: 8, ca_coords: [1, 2, 3] },
                      { chain: 'A', res_seq: 26, ins_code: '', res_name: 'THR', code1: 'T', ss: 'coil', is_pocket: false, atom_count: 7, ca_coords: [4, 5, 6] },
                    ],
                  }],
                  selectable_atoms: [
                    { atom_key: 'receptor:A:25:OD1', label: 'ASP A:25.OD1', source: 'receptor', chain: 'A', res_seq: 25, res_name: 'ASP', atom_name: 'OD1', elem: 'O', coords: [0, 0, 0] },
                    { atom_key: 'receptor:A:26:OG1', label: 'THR A:26.OG1', source: 'receptor', chain: 'A', res_seq: 26, res_name: 'THR', atom_name: 'OG1', elem: 'O', coords: [3.0, 0, 0] },
                  ],
                });
              }
              if (typeof b.measureGeometry !== 'function') {
                let seq = 1;
                b.measureGeometry = async (req) => ({
                  measurement_id: 'm_' + (seq++),
                  kind: req.kind,
                  value: req.kind === 'angle' ? 90.0 : 3.0,
                  unit: req.kind === 'angle' ? '°' : 'Å',
                  label: (req.atoms || []).map((a) => a.res_name + ' ' + a.chain + ':' + a.res_seq + '.' + a.atom_name).join(' ↔ '),
                  atoms: (req.atoms || []).map((a) => ({ ...a, label: a.atom_name, elem: 'C', coords: a.coords_override || [0, 0, 0] })),
                });
              }
              return b;
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  globalThis.__KITE_ANALYZE_EVENTS__ = molstarEvents;
  globalThis.window = {
    location: { search: '', origin: 'http://localhost:5180' },
    crossOriginIsolated: false,
    addEventListener() {},
  };
  globalThis.document = {
    getElementById(id) {
      return id === 'app' ? appMount : null;
    },
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) clearInterval(id);
    globalThis.setInterval = prevSetInterval;
    delete globalThis.__KITE_ANALYZE_EVENTS__;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  const mainUrl = new URL('../../../apps/shell-tauri/src/main.js?analyze_test=1', import.meta.url).href;
  await import(mainUrl);

  const deadline = Date.now() + 5000;
  while (!globalThis.window.__KITE_STUDIO__ && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
  const api = globalThis.window.__KITE_STUDIO__;
  assert.ok(api, 'window.__KITE_STUDIO__ should initialize');

  await api.switchTab('analyze');
  const seq = api.getSequence();
  assert.ok(seq && Array.isArray(seq.chains) && seq.chains.length > 0, 'getSequence returns extracted sequence');

  api.focusSequenceResidue(seq.chains[0].chain_id, seq.chains[0].residues[0].res_seq);
  assert.equal(molstarEvents.focusedResidues.length, 1);

  assert.equal(api.setMeasurementMode('distance'), 'distance');
  assert.ok(molstarEvents.modes.includes('distance'));

  // Simulate 2-atom pick from Mol* 3D callbacks
  await molstarEvents.callbacks.onPickAtom({
    source: 'receptor',
    chain: 'A',
    resSeq: 25,
    resName: 'ASP',
    atomName: 'OD1',
    coords: [0, 0, 0],
  });
  await molstarEvents.callbacks.onPickAtom({
    source: 'receptor',
    chain: 'A',
    resSeq: 26,
    resName: 'THR',
    atomName: 'OG1',
    coords: [3, 0, 0],
  });
  assert.ok(api.getMeasurements().length >= 1, '3D atom picks create measurement');

  const manualRes = await api.measureGeometry({
    kind: 'distance',
    atoms: [
      { source: 'receptor', chain: 'A', res_seq: 25, atom_name: 'OD1', res_name: 'ASP', coords_override: [0, 0, 0] },
      { source: 'receptor', chain: 'A', res_seq: 26, atom_name: 'OG1', res_name: 'THR', coords_override: [3, 0, 0] },
    ],
  });
  assert.ok(manualRes && manualRes.measurement_id);
  assert.ok(api.getMeasurements().length >= 2);

  api.clearMeasurements();
  assert.equal(api.getMeasurements().length, 0);

  // Residue labeling (default Met318-style on real 2HYY pocket), view shortcut (Pocket Focus), and WYSIWYG Studio handoff
  api.setResidueLabelConfig({ scope: 'pocket' });
  const pocketLabelTexts = api.getResidueLabels().map((l) => l.text);
  assert.ok(pocketLabelTexts.length > 0 && pocketLabelTexts.includes('Met318'));
  assert.ok(pocketLabelTexts.every((t) => /^[A-Z][a-z]{2}-?\d+$/.test(t)));
  assert.ok(molstarEvents.residueLabels.some((r) => r.labels.some((l) => l.text === 'Met318')));
  api.setResidueLabelConfig({ format: 'code1_num' });
  const shortLabelTexts = api.getResidueLabels().map((l) => l.text);
  assert.ok(shortLabelTexts.includes('M318'));
  assert.ok(shortLabelTexts.every((t) => /^[A-Z]-?\d+$/.test(t)));

  await api.applyViewShortcut('pocket-focus');
  const pocketState = api.getSceneAppearance();
  assert.equal(pocketState.components.cartoon.visible, false);
  assert.equal(pocketState.components.surface.visible, false);
  assert.equal(pocketState.components.pocket.visible, true);
  assert.equal(pocketState.components.ligand.visible, true);
  assert.equal(pocketState.components.hbonds.visible, true);

  await api.setSceneAppearance({
    ...pocketState,
    background: 'white',
    components: {
      ...pocketState.components,
      pocket: { ...pocketState.components.pocket, material: 'brushed-metal', roughness: 0.25 },
    },
  });
  await api.sendToStudio();
  assert.ok(molstarEvents.studioScenes.length >= 1);
  const lastStudioOpts = molstarEvents.studioScenes[0]?.opts;
  assert.equal(lastStudioOpts.sceneAppearance.components.cartoon.visible, false);
  assert.equal(lastStudioOpts.sceneAppearance.components.pocket.material, 'brushed-metal');
  assert.ok(molstarEvents.studioOverlays.some((o) => o.residueLabels?.some((l) => l.text === 'M318')));

  const exported2dSvg = api.exportDiagram2dSvg();
  assert.ok(exported2dSvg.includes('<svg ') && exported2dSvg.includes('Dist: Å'));
  assert.ok(!exported2dSvg.includes('kite-d2-leg-filter'), 'window.__KITE_STUDIO__.exportDiagram2dSvg strips interactive legend buttons');
});

test('Tab 2 Residue Labels controls, view shortcuts, and Tab 3 Per-Component Textures UI emit synchronized state', () => {
  const events = {
    viewShortcuts: [],
    labelConfigs: [],
    appearances: [],
    presets: [],
  };

  const { mount, ui } = createMountedWorkbench({
    presets: [
      { id: 'active-scene', label: '0. Active Scene (Exact View)' },
      { id: 'waxy-sss', label: '3. Waxy Organic SSS + Gold Metal' },
    ],
    initialPreset: 'active-scene',
    onViewShortcut: (id) => events.viewShortcuts.push(id),
    onResidueLabelConfigChange: (cfg) => events.labelConfigs.push(cfg),
    onSceneAppearanceChange: (app) => events.appearances.push(app),
    onPresetChange: (p, opts) => events.presets.push({ p, opts }),
  });

  // Tab 2: Quick views & 6 component toggles
  assert.ok(mount.querySelector('#btn-view-pocket-focus'));
  assert.ok(mount.querySelector('#rep-ligand'));
  assert.ok(mount.querySelector('#rep-hbonds'));
  assert.ok(mount.querySelector('#rep-metals'));
  mount.querySelector('#btn-view-pocket-focus').click();
  assert.deepEqual(events.viewShortcuts, ['pocket-focus']);

  // Tab 2: Residue Labels UI (default title3_num = Asp18, custom template toggle, pinning)
  assert.equal(mount.querySelector('#res-label-format').value, 'title3_num');
  assert.equal(mount.querySelector('#res-label-custom-wrap').style.display, 'none');
  mount.querySelector('#btn-rlabel-pocket').click();
  assert.equal(events.labelConfigs.at(-1).scope, 'pocket');

  mount.querySelector('#res-label-format').value = 'custom';
  mount.querySelector('#res-label-format').dispatchEvent('change');
  assert.equal(mount.querySelector('#res-label-custom-wrap').style.display, 'block');

  // Pin active residue from sequence strip
  ui.setSequenceReport({
    chains: [{
      chain_id: 'A',
      residue_count: 1,
      residues: [{ chain: 'A', res_seq: 18, ins_code: '', res_name: 'ASP', code1: 'D', ss: 'coil', is_pocket: true, ca_coords: [1, 2, 3] }],
    }],
    selectable_atoms: [],
  });
  mount.querySelector('[data-seq-key="A:18"]').click();
  mount.querySelector('#btn-rlabel-pin-selected').click();
  assert.deepEqual(events.labelConfigs.at(-1).pinnedKeys, ['A:18']);

  // Tab 3: Per-component material ("doku") selector, Tune panel sliders, and preset override flag
  const matSel = mount.querySelector('[data-comp-mat="ligand"]');
  assert.ok(matSel);
  assert.equal(matSel.querySelectorAll('option').length, 12);
  matSel.value = 'frosted-glass';
  matSel.dispatchEvent('change');
  assert.equal(events.appearances.at(-1).components.ligand.material, 'frosted-glass');
  assert.equal(mount.querySelector('#comp-tune-title').textContent.includes('Ligand'), true);

  mount.querySelector('#comp-tune-roughness').value = '0.12';
  mount.querySelector('#comp-tune-roughness').dispatchEvent('change');
  assert.equal(events.appearances.at(-1).components.ligand.roughness, 0.12);

  // Toggling surface visibility in Tab 3 mirrors Tab 2 surface chip
  const surfVis = mount.querySelector('[data-comp-vis="surface"]');
  surfVis.checked = true;
  surfVis.dispatchEvent('change');
  assert.equal(mount.querySelector('#rep-surface').classList.contains('active'), true);

  // Clicking preset without override passes applyVisibility: false
  mount.querySelector('[data-preset="waxy-sss"]').click();
  assert.deepEqual(events.presets.at(-1), { p: 'waxy-sss', opts: { applyVisibility: false } });

  // Scientific Visualization keeps neutral shader labels & hides decorative Real-World Finishes
  mount.querySelector('[data-comp-tune="cartoon"]').click();
  assert.equal(mount.querySelector('#comp-tune-title').textContent.includes('Soft Satin'), true);
  assert.equal(mount.querySelector('#comp-tune-subpresets').style.display, 'none');

  // Switching to Artistic Visualization unlocks Custom Material & Cover Lab (12x72 finishes) + cinematic lighting
  mount.querySelector('#btn-studio-mode-artistic').click();
  assert.equal(events.appearances.at(-1).studioMode, 'artistic');
  assert.equal(mount.querySelector('#comp-tune-subpresets').style.display, '');

  // Changing top Lighting stays pinned when switching contextual material sub-presets inside Tune
  const lightSel = mount.querySelector('#studio-lighting-select');
  const tuneSubSel = mount.querySelector('#comp-tune-subpreset-select');
  assert.ok(lightSel && tuneSubSel);
  lightSel.value = 'sculpted-studio';
  lightSel.dispatchEvent('change');
  assert.equal(events.appearances.at(-1).artisticProfile.lighting, 'sculpted-studio');

  // Tuning Protein Cartoon (Satin Studio) shows 6 real-world Satin finishes & preserves Chain palette when Apply tint is unchecked
  mount.querySelector('[data-comp-tune="cartoon"]').click();
  assert.equal(mount.querySelector('#comp-tune-title').textContent.includes('Satin Studio'), true);
  assert.equal(mount.querySelectorAll('#comp-tune-subpreset-chips [data-mat-subpreset]').length, 6);
  assert.equal(mount.querySelector('#comp-tune-apply-color').checked, false);
  const prevCartoonColor = events.appearances.at(-1).components.cartoon.color;
  mount.querySelector('#comp-tune-subpreset-chips [data-mat-subpreset="silk-ribbon-satin"]').click();
  assert.equal(events.appearances.at(-1).components.cartoon.subPresetId, 'silk-ribbon-satin');
  assert.equal(events.appearances.at(-1).components.cartoon.color, prevCartoonColor);
  assert.equal(events.appearances.at(-1).artisticProfile.lighting, 'sculpted-studio');
  assert.equal(lightSel.value, 'sculpted-studio');

  // Tuning Molecular Surface (Organic Waxy SSS) shows all 10 SSS presets directly in Tune & preserves Lighting
  mount.querySelector('[data-comp-tune="surface"]').click();
  assert.equal(mount.querySelector('#comp-tune-title').textContent.includes('Organic Waxy SSS'), true);
  assert.equal(mount.querySelectorAll('#comp-tune-subpreset-chips [data-mat-subpreset]').length, 10);
  assert.equal(mount.querySelector('#comp-tune-apply-color').checked, true);
  tuneSubSel.value = 'translucent-honey-gel';
  tuneSubSel.dispatchEvent('change');
  assert.equal(events.appearances.at(-1).sssPresetId, 'translucent-honey-gel');
  assert.equal(events.appearances.at(-1).components.surface.subPresetId, 'translucent-honey-gel');
  assert.equal(events.appearances.at(-1).artisticProfile.lighting, 'sculpted-studio');
  assert.equal(lightSel.value, 'sculpted-studio');

  mount.querySelector('#comp-tune-subpreset-chips [data-mat-subpreset="glazed-ivory-porcelain"]').click();
  assert.equal(events.appearances.at(-1).sssPresetId, 'glazed-ivory-porcelain');
  assert.equal(events.appearances.at(-1).artisticProfile.lighting, 'sculpted-studio');
  assert.equal(lightSel.value, 'sculpted-studio');

  // Switch back to Scientific to verify neutral shadow Strength & Cast Shadows
  mount.querySelector('#btn-studio-mode-scientific').click();
  const shadowSlider = mount.querySelector('#studio-shadow-strength');
  const shadowCb = mount.querySelector('#studio-cast-shadows');
  assert.ok(shadowSlider && shadowCb);
  shadowSlider.value = '0.85';
  shadowSlider.dispatchEvent('change');
  assert.equal(events.appearances.at(-1).shadowStrength, 0.85);
  assert.equal(mount.querySelector('#studio-shadow-strength-val').textContent, '85%');
  shadowCb.checked = false;
  shadowCb.dispatchEvent('change');
  assert.equal(shadowSlider.disabled, true);
  shadowCb.checked = true;
  shadowCb.dispatchEvent('change');
  assert.equal(shadowSlider.disabled, false);

  // Glass material & IOR / Glass Optics live inside Artistic Visualization Custom Material Lab
  mount.querySelector('#btn-studio-mode-artistic').click();
  const surfMatSel = mount.querySelector('[data-comp-mat="surface"]');
  surfMatSel.value = 'frosted-glass';
  surfMatSel.dispatchEvent('change');
  const iorField = mount.querySelector('#comp-tune-ior-field');
  const iorSlider = mount.querySelector('#comp-tune-ior');
  const glassOpticsBox = mount.querySelector('#comp-tune-glass-optics');
  assert.equal(iorField.style.display, 'flex');
  assert.equal(glassOpticsBox.style.display, 'block');
  mount.querySelector('#comp-tune-subpreset-chips [data-mat-subpreset="optical-ice-crystal"]').click();
  assert.equal(events.appearances.at(-1).components.surface.roughness, 0.02);
  assert.equal(events.appearances.at(-1).components.surface.opacity, 1.0);
  assert.equal(events.appearances.at(-1).components.surface.materialProfile.ior, 1.31);
  const fresnelSlider = mount.querySelector('#comp-tune-fresnel');
  fresnelSlider.value = '0.94';
  fresnelSlider.dispatchEvent('change');
  assert.equal(events.appearances.at(-1).components.surface.materialProfile.fresnelFalloff, 0.94);
  iorSlider.value = '1.80';
  iorSlider.dispatchEvent('change');
  assert.equal(events.appearances.at(-1).components.surface.materialProfile.ior, 1.8);
});

test('Tab 2 2D Pocket Diagram V1 renders flat 2D chemistry, Off/Polar/All, layers, 85 mm, and contact pinning', () => {
  const events = {
    selectedResidues: [],
    themes: [],
    contactClicks: [],
    waterClicks: [],
  };
  const { mount, ui } = createMountedWorkbench({
    onSelectSequenceResidue: (res) => events.selectedResidues.push(res),
    onDiagram2dThemeChange: (themeId) => events.themes.push(themeId),
    onDiagram2dContactClick: (c) => events.contactClicks.push(c),
    onDiagram2dWaterClick: (w) => events.waterClicks.push(w),
  });

  const sampleReport = {
    complex_id: '2HYY',
    ligand_res: 'STI',
    ligand_name: 'Imatinib',
    total_estimated_dg_kcal: -11.4,
    ligand_bounds: [-2.0, -1.5, 2.0, 1.5],
    diagram_bounds: [-6.0, -5.0, 6.0, 5.0],
    ligand_atoms: [
      { index: 0, atom_name: 'C1', elem: 'C', label: '', x: -1.0, y: 0.0, z_depth: 0.1, formal_charge: 0, solvent_exposure: 0.1, in_ring: true, is_aromatic: true, degree: 2 },
      { index: 1, atom_name: 'O2', elem: 'O', label: 'OH', x: 1.2, y: 0.1, z_depth: 0.0, formal_charge: 0, solvent_exposure: 0.68, in_ring: false, is_aromatic: false, degree: 1 },
    ],
    ligand_bonds: [
      { a: 0, b: 1, order: 'single', in_ring: false, is_wedge: false },
    ],
    ligand_rings: [],
    residues: [
      {
        key: 'A:25', chain: 'A', res_seq: 25, ins_code: '', res_name: 'ASP', code1: 'D',
        res_class: 'acidic', is_backbone_contact: false,
        ca_x: 3.8, ca_y: 2.2, tip_x: 2.5, tip_y: 1.1,
        tip_label: 'O', tip_elem: 'O', tip_charge: -1, angle_rad: 0.45,
        estimated_dg_kcal: -3.2, min_distance_angstrom: 2.74,
      },
      {
        key: 'B:50', chain: 'B', res_seq: 50, ins_code: '', res_name: 'ILE', code1: 'I',
        res_class: 'hydrophobic', is_backbone_contact: false,
        ca_x: -3.8, ca_y: -2.0, tip_x: -2.5, tip_y: -1.1,
        tip_label: 'C', tip_elem: 'C', tip_charge: 0, angle_rad: -2.6,
        estimated_dg_kcal: -1.2, min_distance_angstrom: 3.62,
      },
    ],
    contacts: [
      {
        id: 'hb_0', kind: 'hydrogen_bond', residue_key: 'A:25', chain: 'A', res_seq: 25,
        res_name: 'ASP', protein_atom: 'OD1', ligand_atom: 'O2', ligand_atom_index: 1,
        ligand_ring_index: null, target_x: 1.2, target_y: 0.1, donor_is_ligand: true,
        distance_angstrom: 2.74, estimated_dg_kcal: -3.2,
        protein_coords_3d: [1.0, 2.0, 3.0], ligand_coords_3d: [0.2, 0.4, 0.6],
      },
      {
        id: 'hy_0', kind: 'hydrophobic', residue_key: 'B:50', chain: 'B', res_seq: 50,
        res_name: 'ILE', protein_atom: 'CD1', ligand_atom: 'C1', ligand_atom_index: 0,
        ligand_ring_index: null, target_x: -1.0, target_y: 0.0, donor_is_ligand: null,
        distance_angstrom: 3.62, estimated_dg_kcal: -1.2,
        protein_coords_3d: [-1.0, -2.0, -3.0], ligand_coords_3d: [-0.2, -0.4, -0.6],
      },
    ],
    ribbon_segments: [
      { chain: 'A', chain_index: 0, residue_keys: ['A:25'], start_res_seq: 25, end_res_seq: 25 },
      { chain: 'B', chain_index: 1, residue_keys: ['B:50'], start_res_seq: 50, end_res_seq: 50 },
    ],
    sequence_gaps: [],
    residue_links: [
      {
        id: 'rl_sb_0',
        kind: 'salt_bridge',
        from_residue_key: 'A:25',
        to_residue_key: 'B:50',
        from_atom: 'OD2',
        to_atom: 'CD1',
        distance_angstrom: 2.82,
        is_backbone: false,
      },
    ],
    hidden_partner_count: 5,
    water_bridges: [
      {
        key: 'B:308',
        chain: 'B',
        res_seq: 308,
        x: 0.5,
        y: 2.9,
        angle_rad: 1.4,
        ligand_contacts: [
          { ligand_atom: 'O2', ligand_atom_index: 1, target_x: 1.2, target_y: 0.1, distance_angstrom: 2.68 },
        ],
        protein_contacts: [],
        coords_3d: [0.4, 2.0, -1.1],
      },
    ],
  };

  ui.setDiagram2dReport(sampleReport);
  assert.equal(mount.querySelector('#diagram-2d-badge').textContent, '2 res (+5) · Contact Score 11.4');
  assert.equal(mount.querySelector('.kite-d2-dist-btn[data-d2-dist="off"]').textContent, 'Off');
  assert.equal(mount.querySelector('.kite-d2-dist-btn[data-d2-dist="polar"]').textContent, 'Polar');
  assert.equal(mount.querySelector('.kite-d2-dist-btn[data-d2-dist="all"]').textContent, 'All');
  assert.equal(mount.querySelector('#diagram-2d-layers-menu summary').textContent, 'Layers ▾');
  assert.ok(mount.innerHTML.includes('Backbone ribbon') && mount.innerHTML.includes('Pocket links') && mount.innerHTML.includes('Solvent halo'));
  const sideHost = mount.querySelector('#diagram-2d-host');
  assert.ok(sideHost.innerHTML.includes('kd2-side-lc'));
  assert.ok(sideHost.innerHTML.includes('Asp25 (A)'));
  assert.ok(sideHost.innerHTML.includes('>2.7<'), 'Default Polar mode renders frameless 1-decimal distance');
  assert.ok(!sideHost.innerHTML.includes('>3.6<'), 'Default Polar mode hides vdW distance');
  assert.ok(!sideHost.innerHTML.includes('kite-d2-reslink"'), 'Pocket links hidden by default');
  assert.ok(sideHost.innerHTML.includes('kite-d2-water-node'), 'Bridging water rendered by default');

  // Switch across all 5 Nature/Cell themes
  for (const themeId of ['cell-botanical', 'science-powder', 'goodsell-ink', 'okabe-ito', 'nature-mineral']) {
    const btn = mount.querySelector(`.kite-d2-theme-btn[data-d2-theme="${themeId}"]`);
    assert.ok(btn, `Expected theme button ${themeId}`);
    btn.click();
    assert.equal(ui.getDiagram2dTheme(), themeId);
    assert.equal(events.themes.at(-1), themeId);
  }
  assert.equal(mount.querySelector('#diagram-2d-host').innerHTML.includes('#ffffff'), true);

  // Sync label format (Asp25 (A) -> ASP25 (A))
  const resFmt = mount.querySelector('#res-label-format');
  resFmt.value = 'upper3_num';
  resFmt.dispatchEvent('change');
  assert.ok(mount.querySelector('#diagram-2d-host').innerHTML.includes('ASP25 (A)'));

  // Distance switcher: Off hides >2.7<, then clicking a contact edge pins it & emits 3D focus callback
  mount.querySelector('.kite-d2-dist-btn[data-d2-dist="off"]').click();
  assert.ok(!mount.querySelector('#diagram-2d-host').innerHTML.includes('>2.7<'));
  const hbContact = mount.querySelector('#diagram-2d-host .kite-d2-contact');
  assert.ok(hbContact);
  hbContact.click();
  assert.equal(events.contactClicks.length, 1);
  assert.deepEqual(events.contactClicks[0].proteinCoords3d, [1, 2, 3]);
  assert.deepEqual(events.contactClicks[0].ligandCoords3d, [0.2, 0.4, 0.6]);
  assert.ok(mount.querySelector('#diagram-2d-host').innerHTML.includes('>2.7<'), 'Clicked contact stays pinned in off mode');

  // Layer checkboxes & 85 mm preview toggle
  const layerLinksChk = mount.querySelector('#diagram-2d-layer-links');
  layerLinksChk.checked = true;
  layerLinksChk.dispatchEvent('change');
  assert.ok(mount.querySelector('#diagram-2d-host').innerHTML.includes('kite-d2-reslink"'));

  const layerSolventChk = mount.querySelector('#diagram-2d-layer-solvent');
  layerSolventChk.checked = true;
  layerSolventChk.dispatchEvent('change');
  assert.ok(mount.querySelector('#diagram-2d-host').innerHTML.includes('data-itype="solvent"'));

  const layerRibbonChk = mount.querySelector('#diagram-2d-layer-ribbon');
  layerRibbonChk.checked = false;
  layerRibbonChk.dispatchEvent('change');
  assert.equal(mount.querySelector('#diagram-2d-dock-layer-ribbon').checked, false);

  mount.querySelector('#btn-diagram-2d-print85').click();
  assert.equal(mount.querySelector('#diagram-2d-host').classList.contains('is-print-85mm'), true);

  // Export SVG strips interactive legend class
  const exportSvg = ui.getDiagram2dSvg('kd2-export', { isExport: true });
  assert.ok(exportSvg.includes('kd2-export-lc'));
  assert.ok(!exportSvg.includes('kite-d2-leg-filter'));

  // Expand 2D dock & verify distinct SVG gradient prefix (`kd2-dock-lc` vs `kd2-side-lc`)
  assert.equal(mount.querySelector('#diagram-2d-dock').style.display, 'none');
  mount.querySelector('#btn-diagram-2d-expand').click();
  assert.equal(mount.querySelector('#diagram-2d-dock').style.display, 'flex');
  assert.ok(mount.querySelector('#diagram-2d-dock-host').innerHTML.includes('kd2-dock-lc'));
  assert.ok(!mount.querySelector('#diagram-2d-dock-host').innerHTML.includes('kd2-side-lc'));

  // Click water node & residue node inside expanded 2D dock -> emits Mol* focus callbacks
  const wNode = mount.querySelector('#diagram-2d-dock-host .kite-d2-water-node');
  assert.ok(wNode);
  wNode.click();
  assert.equal(events.waterClicks.length, 1);

  const resNode = mount.querySelector('#diagram-2d-dock-host .kite-d2-res-node');
  assert.ok(resNode);
  resNode.click();
  assert.deepEqual(events.selectedResidues.at(-1), {
    chain: 'A',
    res_seq: 25,
    res_name: 'ASP',
  });
});

test('Tab 2 Structural Alignment (Superpose) card renders controls, metrics, sorted residue pairs, style toggles, and export callbacks', () => {
  const events = {
    runs: [],
    cleared: 0,
    exported: 0,
    styles: [],
    focusedPairs: [],
  };
  const { mount, ui } = createMountedWorkbench({
    initialComplex: '3HTB',
    initialTab: 'analyze',
    complexes: [
      { id: '3HTB', title: 'T4 Lysozyme (3HTB)' },
      { id: '2HYY', title: 'Human ABL1 Kinase (2HYY)' },
    ],
    onRunSuperpose: (req) => events.runs.push(req),
    onClearSuperpose: () => { events.cleared += 1; },
    onSuperposeStyleChange: (st) => events.styles.push(st),
    onExportAlignedPdb: () => { events.exported += 1; },
    onFocusSuperposePair: (pair) => events.focusedPairs.push(pair),
  });

  assert.equal(mount.querySelector('#superpose-ref-label').textContent, '3HTB');
  assert.equal(mount.querySelector('#superpose-mobile-select').value, '2HYY');

  mount.querySelector('#superpose-mode-select').value = 'pocket_5a';
  mount.querySelector('#superpose-ref-chain').value = 'A';
  mount.querySelector('#superpose-mob-chain').value = 'B';
  mount.querySelector('#superpose-prune-cutoff').value = '2.5';
  mount.querySelector('#btn-superpose-run').click();

  assert.equal(events.runs.length, 1);
  assert.deepEqual(events.runs[0], {
    reference_id: '3HTB',
    mobile_id: '2HYY',
    reference_chain: 'A',
    mobile_chain: 'B',
    mode: 'pocket_5a',
    iterative_prune: true,
    prune_cutoff_angstrom: 2.5,
  });

  ui.setSuperposeResult({
    reference_id: '3HTB',
    mobile_id: '2HYY',
    reference_chain: 'A',
    mobile_chain: 'B',
    mode: 'pocket_5a',
    rmsd_angstrom: 1.42,
    all_pairs_rmsd_angstrom: 2.15,
    tm_score: 0.642,
    seq_identity_pct: 28.5,
    aligned_residues: 2,
    pruned_residues: 1,
    fitted_atom_pairs: 1,
    pairs: [
      {
        ref_chain: 'A',
        ref_res_seq: 118,
        ref_res_name: 'LEU',
        mob_chain: 'B',
        mob_res_seq: 25,
        mob_res_name: 'ASP',
        ca_distance_angstrom: 0.95,
        included_in_fit: true,
      },
      {
        ref_chain: 'A',
        ref_res_seq: 99,
        ref_res_name: 'LEU',
        mob_chain: 'B',
        mob_res_seq: 48,
        mob_res_name: 'GLY',
        ca_distance_angstrom: 3.85,
        included_in_fit: false,
      },
    ],
    aligned_pdb_text: 'ATOM      1  CA  ASP B  25      10.000  20.000   5.000  1.00 20.00           C  \nEND\n',
    warnings: [],
  });

  assert.equal(mount.querySelector('#superpose-badge').textContent, '1.42 Å');
  assert.equal(mount.querySelector('#btn-superpose-clear').disabled, false);
  assert.equal(mount.querySelector('#btn-superpose-export-pdb').disabled, false);
  assert.equal(mount.querySelector('#superpose-overlay-controls').style.display, 'flex');

  // Highest Δ sort puts 3.85 Å pruned residue first
  const tbodyEl = mount.querySelector('#superpose-pairs-tbody');
  assert.ok(tbodyEl.innerHTML.indexOf('3.85') < tbodyEl.innerHTML.indexOf('0.95'));
  const firstRow = mount.querySelector('[data-superpose-idx="0"]');
  assert.ok(firstRow.classList.contains('kite-superpose-pruned-row'));
  firstRow.click();
  assert.equal(events.focusedPairs.length, 1);
  assert.equal(events.focusedPairs[0].ref_res_seq, 99);

  // Toggle back to sequence order -> 0.95 Å (seq 118) comes first
  mount.querySelector('#superpose-sort-dev').click();
  assert.ok(tbodyEl.innerHTML.indexOf('0.95') < tbodyEl.innerHTML.indexOf('3.85'));

  // Overlay opacity & visibility controls + export + clear
  const opacitySlider = mount.querySelector('#superpose-overlay-opacity');
  opacitySlider.value = '0.6';
  opacitySlider.dispatchEvent('input');
  assert.equal(events.styles.at(-1).opacity, 0.6);

  mount.querySelector('#btn-superpose-export-pdb').click();
  assert.equal(events.exported, 1);

  mount.querySelector('#btn-superpose-clear').click();
  assert.equal(events.cleared, 1);
  ui.clearSuperposeResult();
  assert.equal(mount.querySelector('#btn-superpose-clear').disabled, true);
  assert.equal(mount.querySelector('#superpose-overlay-controls').style.display, 'none');
});

test('main.js window.__KITE_STUDIO__ integrates superposeComplexes, overlay updates, and clearSuperposeOverlay', async (t) => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const activeIntervals = [];
  const mountPlaceholder = null;
  void mountPlaceholder;
  const appMount = new MockElement('div');
  appMount.id = 'app';
  const events = {
    superposeCalls: [],
    molstarOverlays: [],
    molstarCleared: 0,
    focusedResidues: [],
  };

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === '@kite-studio/ui/theme.css' ||
        specifier === '@kite-studio/viewer-molstar' ||
        specifier === '@kite-studio/studio-pathtracer'
      ) {
        return { shortCircuit: true, url: `kite-mock-sup:///${specifier}` };
      }
      if (specifier === '@kite-studio/bridge') {
        const bridgeUrl = new URL('../../bridge/src/index.js', import.meta.url).href;
        return { shortCircuit: true, url: `kite-bridge-sup:///${encodeURIComponent(bridgeUrl)}` };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-mock-sup:///@kite-studio/ui/theme.css') {
        return { shortCircuit: true, format: 'module', source: 'export default "";' };
      }
      if (url === 'kite-mock-sup:///@kite-studio/viewer-molstar') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export class MolstarViewer {
              async init() {}
              async loadPdbText() { return { ligandCentroid: [10, 20, 30] }; }
              async setGridBox() {}
              async applyPoseCoords() {}
              async setRepresentations(r) { return r; }
              async applySceneAppearance() { return true; }
              setResidueLabels() { return 0; }
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              focusLigand() { return true; }
              focusResidue(chain, resSeq) {
                globalThis.__KITE_SUP_EVENTS__.focusedResidues.push({ chain, resSeq });
                return true;
              }
              highlightResidue() { return true; }
              clearHighlight() {}
              focusAtoms() { return true; }
              setMeasurementMode() {}
              setCallbacks() {}
              setMeasurements() {}
              async setSuperposeOverlay(pdbText, opts) {
                globalThis.__KITE_SUP_EVENTS__.molstarOverlays.push({ pdbText, opts });
                return true;
              }
              async setSuperposeOverlayStyle(style) {
                globalThis.__KITE_SUP_EVENTS__.molstarOverlays.push({ styleOnly: style });
                return style;
              }
              async clearSuperposeOverlay() {
                globalThis.__KITE_SUP_EVENTS__.molstarCleared += 1;
                return true;
              }
              resize() {}
              getStats() { return { fps: 60 }; }
            }
          `,
        };
      }
      if (url === 'kite-mock-sup:///@kite-studio/studio-pathtracer') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_BLENDER_REEXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'Human ABL1 Kinase + Imatinib (2HYY)', ligandRes: 'STI' },
              '3HTB': { title: 'T4 Lysozyme L99A + JZ4 (3HTB)', ligandRes: 'JZ4' },
            };
            export const PRESET_DEFINITIONS = [
              { id: 'active-scene', label: '0. Active Scene (Exact View)' },
              { id: 'waxy-sss', label: 'Waxy SSS' },
            ];
            export class StudioEngine {
              async init() {}
              async setComplexFromPdb(id) {
                globalThis.__KITE_MD_EVENTS__.studioLoads.push(id);
              }
              async loadPdbText() {}
              async applyPoseCoords() {}
              async setSceneAppearance() {}
              async setPreset() {}
              setOverlayLabels() {}
              setLabelLayer() {}
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              async applyCameraSnapshot(s) { return s; }
              getLigandCentroid() { return [0, 0, 0]; }
              resize() {}
              getState() { return { stage: 'complete', complete: true, triangles: 100, diagnostics: {} }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-bridge-sup:///')) {
        const realUrl = decodeURIComponent(url.slice('kite-bridge-sup:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realUrl)};
            export * from ${JSON.stringify(realUrl)};
            export function createKiteBridge() {
              const bridge = realBridge.createKiteBridge();
              bridge.superposeComplexes = async (req) => {
                globalThis.__KITE_SUP_EVENTS__.superposeCalls.push(req);
                return {
                  reference_id: req.reference_id,
                  mobile_id: req.mobile_id,
                  reference_chain: 'A',
                  mobile_chain: 'A',
                  mode: req.mode,
                  rmsd_angstrom: 0.42,
                  all_pairs_rmsd_angstrom: 0.42,
                  tm_score: 0.991,
                  seq_identity_pct: 100.0,
                  aligned_residues: 100,
                  pruned_residues: 0,
                  fitted_atom_pairs: 100,
                  pairs: [],
                  aligned_pdb_text: 'ATOM      1  CA  ALA A   1      10.000  20.000  30.000  1.00 20.00           C  \\nEND\\n',
                  warnings: [],
                };
              };
              return bridge;
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) clearInterval(id);
    globalThis.setInterval = prevSetInterval;
    delete globalThis.__KITE_SUP_EVENTS__;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  globalThis.__KITE_SUP_EVENTS__ = events;
  const fakeWindow = {
    location: { search: '?tab=analyze&complex=3HTB', origin: 'http://localhost:5180' },
    crossOriginIsolated: false,
    addEventListener: () => {},
    devicePixelRatio: 1,
    requestAnimationFrame: (cb) => { void cb; return 1; },
    cancelAnimationFrame: () => {},
  };
  globalThis.window = fakeWindow;
  globalThis.document = {
    getElementById: (id) => (id === 'app' ? appMount : null),
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };

  await import(`../../../apps/shell-tauri/src/main.js?test=${Date.now()}_sup`);
  for (let i = 0; i < 40 && !fakeWindow.__KITE_STUDIO__?.getComplexSequence; i++) {
    await new Promise((r) => setTimeout(r, 15));
  }

  const res = await fakeWindow.__KITE_STUDIO__.superposeComplexes({
    mobile_id: '2HYY',
    mode: 'ca_sequence',
  });
  assert.equal(res.rmsd_angstrom, 0.42);
  assert.equal(events.superposeCalls.length, 1);
  assert.equal(events.superposeCalls[0].reference_id, '3HTB');
  assert.equal(events.molstarOverlays.length, 1);
  assert.ok(events.molstarOverlays[0].pdbText.includes('ALA A   1'));
  assert.equal(appMount.querySelector('#superpose-badge').textContent, '0.42 Å');

  await fakeWindow.__KITE_STUDIO__.clearSuperposeOverlay();
  assert.equal(events.molstarCleared, 1);
  assert.equal(fakeWindow.__KITE_STUDIO__.getSuperposeResult(), null);
  assert.equal(appMount.querySelector('#superpose-badge').textContent, 'Idle');
});

test('Tab 1 docking live progress panel renders stage transitions, monotonic percent, CUDA fallback detail, and cleans up', () => {
  const { mount, ui } = createMountedWorkbench({ initialComplex: '3HTB', initialTab: 'docking' });
  const panel = mount.querySelector('#dock-progress-panel');
  assert.notEqual(panel.style.display, 'block');

  ui.setDockingBusy(true);
  assert.equal(panel.style.display, 'block');
  assert.equal(mount.querySelector('#dock-progress-pct').textContent, '0%');
  assert.equal(mount.querySelector('#dock-progress-stage').textContent, 'Starting KITE Apex CLI...');

  ui.setDockingProgress({ percent: 38, stage: 'Scoring poses with three CNNs', elapsed_ms: 1500, detail: null });
  assert.equal(mount.querySelector('#dock-progress-pct').textContent, '38%');
  assert.equal(mount.querySelector('#dock-progress-fill').style.width, '38%');
  assert.equal(mount.querySelector('#dock-progress-elapsed').textContent, '1.5s');

  // Monotonic clamp prevents percent regression
  ui.setDockingProgress({ percent: 12, stage: 'Ranking poses', elapsed_ms: 2100, detail: 'CUDA unavailable. Scoring on CPU.' });
  assert.equal(mount.querySelector('#dock-progress-pct').textContent, '38%');
  assert.equal(mount.querySelector('#dock-progress-note').style.display, 'block');
  assert.ok(mount.querySelector('#dock-progress-note').textContent.includes('CUDA unavailable'));

  ui.setDockingProgress({ percent: 100, stage: 'Complete', elapsed_ms: 3200, detail: null });
  ui.setDockingBusy(false);
  assert.equal(mount.querySelector('#dock-progress-pct').textContent, '100%');
  const stepsHtml = mount.querySelector('#dock-progress-steps').innerHTML;
  assert.ok(stepsHtml.includes('Scoring poses with three CNNs'));
  assert.ok(stepsHtml.includes('Ranking poses'));
  assert.ok(stepsHtml.includes('Complete'));

  ui.setDockingProgress(null);
  assert.equal(panel.style.display, 'none');
});

test('Tab 2 2D Pocket Diagram SVG export invokes artifact handler and Expanded Dock supports vertical drag-resize, 85 mm unlock, and dblclick toggle', async () => {
  const downloads = [];
  let cancelNext = false;
  const { mount, ui } = createMountedWorkbench({
    initialComplex: '2HYY',
    initialTab: 'analyze',
    onDownloadArtifact: async (payload) => {
      downloads.push(payload);
      if (cancelNext) {
        return { saved: false, cancelled: true, path: null, bytes_written: 0 };
      }
      return {
        saved: true,
        cancelled: false,
        path: `C:\\Exports\\${payload.filename}`,
        bytes_written: payload.bytes?.byteLength || 0,
      };
    },
  });

  ui.setDiagram2dReport({
    complex_id: '2HYY',
    ligand_res: 'STI',
    ligand_name: 'Imatinib',
    total_estimated_dg_kcal: -10.8,
    diagram_bounds: [-6, -5, 6, 5],
    ligand_atoms: [
      { index: 0, atom_name: 'C1', elem: 'C', label: '', x: 0, y: 0, z_depth: 0, formal_charge: 0, solvent_exposure: 0.2, in_ring: false, is_aromatic: false, degree: 1 },
      { index: 1, atom_name: 'O1', elem: 'O', label: 'OH', x: 1.2, y: 0.2, z_depth: 0, formal_charge: 0, solvent_exposure: 0.4, in_ring: false, is_aromatic: false, degree: 1 },
    ],
    ligand_bonds: [{ a: 0, b: 1, order: 'single', in_ring: false, is_wedge: false }],
    ligand_rings: [],
    residues: [],
    contacts: [],
    ribbon_segments: [],
    sequence_gaps: [],
    residue_links: [],
    hidden_partner_count: 0,
    water_bridges: [],
  });

  const dock = mount.querySelector('#diagram-2d-dock');
  const dockHost = mount.querySelector('#diagram-2d-dock-host');
  const resizer = mount.querySelector('#diagram-2d-dock-resizer');
  assert.ok(dock && dockHost && resizer);

  mount.querySelector('#btn-diagram-2d-expand').click();
  assert.equal(dock.style.display, 'flex');
  assert.equal(dock.style.height, '360px');

  // Enable 85 mm compact preview first, then drag upward to verify enlarge + auto-unlock
  mount.querySelector('#btn-diagram-2d-dock-print85').click();
  assert.equal(dockHost.classList.contains('is-print-85mm'), true);

  resizer.dispatchEvent('pointerdown', { button: 0, clientY: 500 });
  mount.dispatchEvent('pointermove', { clientY: 320 });
  mount.dispatchEvent('pointerup', { clientY: 320 });

  assert.equal(dock.style.height, '540px');
  assert.equal(dockHost.classList.contains('is-print-85mm'), false);
  assert.equal(mount.querySelector('#btn-diagram-2d-dock-print85').getAttribute('aria-pressed'), 'false');

  // Keyboard resize ArrowUp / ArrowDown
  resizer.dispatchEvent('keydown', { key: 'ArrowUp' });
  assert.equal(dock.style.height, '572px');
  resizer.dispatchEvent('keydown', { key: 'ArrowDown' });
  assert.equal(dock.style.height, '540px');

  // Double-click resets when already expanded, then expands again on second double-click
  resizer.dispatchEvent('dblclick');
  assert.equal(dock.style.height, '360px');
  resizer.dispatchEvent('dblclick');
  assert.equal(dock.style.height, '576px');

  // Export .svg from expanded dock and sidebar
  mount.querySelector('#btn-diagram-2d-dock-svg').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(downloads.length, 1);
  assert.equal(downloads[0].filename, '2HYY_nature-mineral_2d.svg');
  assert.deepEqual(downloads[0].extensions, ['svg']);
  assert.ok(downloads[0].bytes instanceof Uint8Array);
  const svgOut = new TextDecoder().decode(downloads[0].bytes);
  assert.ok(svgOut.includes('width="820" height="356"'));
  assert.equal(mount.querySelector('#diagram-2d-dock-status').textContent, 'Saved 2HYY_nature-mineral_2d.svg');

  cancelNext = true;
  mount.querySelector('#btn-diagram-2d-svg').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(downloads.length, 2);
  assert.equal(mount.querySelector('#diagram-2d-status').textContent, 'Export cancelled.');
  assert.equal(mount.querySelector('#diagram-2d-dock-status').textContent, 'Export cancelled.');
});

test('Tab 2 Molecular Surface mode, probe radius, SASA exposure colormode, and SASA readout metrics update cleanly', () => {
  const sceneChanges = [];
  const { mount, ui } = createMountedWorkbench({
    initialComplex: '2HYY',
    initialTab: 'analyze',
    onSceneAppearanceChange: (app) => sceneChanges.push(app),
  });

  const modeSel = mount.querySelector('#surface-mode-select');
  const qualSel = mount.querySelector('#surface-quality-select');
  const probeInput = mount.querySelector('#surface-probe-input');
  const smoothInput = mount.querySelector('#surface-smooth-input');
  const smoothVal = mount.querySelector('#surface-smooth-val');
  const readout = mount.querySelector('#surface-sasa-readout');
  assert.ok(modeSel, 'Missing #surface-mode-select');
  assert.ok(qualSel, 'Missing #surface-quality-select');
  assert.ok(probeInput, 'Missing #surface-probe-input');
  assert.ok(smoothInput && smoothVal, 'Missing #surface-smooth-input');
  assert.ok(readout, 'Missing #surface-sasa-readout');
  assert.equal(modeSel.value, 'ses');
  assert.equal(qualSel.value, 'high');
  assert.equal(smoothInput.value, '6');
  assert.equal(probeInput.disabled, false);

  // Switch surface quality to Publication and Smoothness to 9 from Tab 2 -> emits and syncs
  qualSel.value = 'pub';
  qualSel.dispatchEvent('change');
  assert.equal(sceneChanges.at(-1).surfaceQuality, 'pub');
  smoothInput.value = '9';
  smoothInput.dispatchEvent('change');
  assert.equal(sceneChanges.at(-1).surfaceSmoothness, 9);
  assert.equal(smoothVal.textContent, '9');

  // Switch to vdW mode -> disables probe radius input in both Tab 2 and Tab 3
  modeSel.value = 'vdw';
  modeSel.dispatchEvent('change');
  assert.equal(sceneChanges.at(-1).surfaceMode, 'vdw');
  assert.equal(probeInput.disabled, true);

  // Switch back to SES and update probe radius
  modeSel.value = 'ses';
  modeSel.dispatchEvent('change');
  assert.equal(probeInput.disabled, false);
  probeInput.value = '1.6';
  probeInput.dispatchEvent('change');
  assert.equal(sceneChanges.at(-1).surfaceMode, 'ses');
  assert.equal(sceneChanges.at(-1).surfaceProbeRadius, 1.6);

  // Surface tune panel shows SASA Exposure colormode AND Resolution/Smoothness section only for surface
  const geomPanel = mount.querySelector('#comp-tune-surface-geom');
  assert.ok(geomPanel, 'Missing #comp-tune-surface-geom');
  assert.equal(geomPanel.style.display, 'none', 'Surface geometry controls hidden for pocket component');

  mount.querySelector('[data-comp-tune="surface"]').click();
  assert.equal(geomPanel.style.display, 'block', 'Surface geometry controls visible in Tab 3 when tuning surface');
  const studioQual = mount.querySelector('#studio-surface-quality');
  const studioSmooth = mount.querySelector('#studio-surface-smooth');
  const studioSmoothVal = mount.querySelector('#studio-surface-smooth-val');
  assert.equal(studioQual.value, 'pub', 'Tab 3 Resolution stays synced with Tab 2');
  assert.equal(studioSmooth.value, '9', 'Tab 3 Smoothness stays synced with Tab 2');

  studioQual.value = 'ultra';
  studioQual.dispatchEvent('change');
  studioSmooth.value = '4';
  studioSmooth.dispatchEvent('change');
  assert.equal(qualSel.value, 'ultra', 'Tab 2 Resolution syncs from Tab 3');
  assert.equal(smoothInput.value, '4', 'Tab 2 Smoothness syncs from Tab 3');

  // Cartoon Resolution & Smoothness controls stay synchronized between Tab 2 and Tab 3 Tune panel
  const cartQualSel = mount.querySelector('#cartoon-quality-select');
  const cartSmoothIn = mount.querySelector('#cartoon-smooth-input');
  const cartGeomPanel = mount.querySelector('#comp-tune-cartoon-geom');
  const studioCartQual = mount.querySelector('#studio-cartoon-quality');
  const studioCartSmooth = mount.querySelector('#studio-cartoon-smooth');
  assert.ok(cartQualSel && cartSmoothIn && cartGeomPanel && studioCartQual && studioCartSmooth, 'Missing Cartoon geometry controls');
  assert.equal(cartGeomPanel.style.display, 'none', 'Cartoon geometry controls hidden when tuning surface');
  mount.querySelector('[data-comp-tune="cartoon"]').click();
  assert.equal(cartGeomPanel.style.display, 'block', 'Cartoon geometry controls visible when tuning cartoon');
  cartQualSel.value = 'pub';
  cartQualSel.dispatchEvent('change');
  cartSmoothIn.value = '9';
  cartSmoothIn.dispatchEvent('change');
  assert.equal(sceneChanges.at(-1).cartoonQuality, 'pub');
  assert.equal(sceneChanges.at(-1).cartoonSmoothness, 9);
  assert.equal(studioCartQual.value, 'pub', 'Tab 3 Cartoon Resolution syncs from Tab 2');
  assert.equal(studioCartSmooth.value, '9', 'Tab 3 Cartoon Smoothness syncs from Tab 2');
  studioCartQual.value = 'fast';
  studioCartQual.dispatchEvent('change');
  studioCartSmooth.value = '2';
  studioCartSmooth.dispatchEvent('change');
  assert.equal(cartQualSel.value, 'fast', 'Tab 2 Cartoon Resolution syncs from Tab 3');
  assert.equal(cartSmoothIn.value, '2', 'Tab 2 Cartoon Smoothness syncs from Tab 3');

  // 5-mode Ligand Style controls across Tab 1, Tab 2, and Tab 3 stay mutually synchronized
  const dockLigSel = mount.querySelector('#dock-ligand-style-select');
  const ligSurfWrap = mount.querySelector('#ligand-surface-controls');
  const ligSurfMode = mount.querySelector('#ligand-surface-mode');
  const ligSurfColor = mount.querySelector('#ligand-surface-colormode');
  const ligSurfOpacity = mount.querySelector('#ligand-surface-opacity');
  const ligSurfOpacityVal = mount.querySelector('#ligand-surface-opacity-val');
  const tuneLigGeom = mount.querySelector('#comp-tune-ligand-geom');
  const studioLigSel = mount.querySelector('#studio-ligand-style');
  const studioLigSurfMode = mount.querySelector('#studio-ligand-surface-mode');
  assert.ok(dockLigSel && ligSurfWrap && ligSurfMode && ligSurfColor && ligSurfOpacity && tuneLigGeom && studioLigSel);
  assert.equal(dockLigSel.value, 'ball-and-stick');
  assert.equal(ligSurfWrap.style.display, 'none');
  assert.equal(tuneLigGeom.style.display, 'none');

  // Switch via Tab 2 chip to 'surface' -> reveals #ligand-surface-controls and updates Tab 1 & Tab 3
  mount.querySelector('[data-ligand-style="surface"]').click();
  assert.equal(sceneChanges.at(-1).ligandStyle, 'surface');
  assert.equal(dockLigSel.value, 'surface');
  assert.equal(studioLigSel.value, 'surface');
  assert.equal(ligSurfWrap.style.display, 'grid');

  // Tuning Ligand shows #comp-tune-ligand-geom in Tab 3
  mount.querySelector('[data-comp-tune="ligand"]').click();
  assert.equal(tuneLigGeom.style.display, 'block');
  assert.equal(studioLigSurfMode.disabled, false);

  // Changing ligand surface controls updates appearance cleanly across tabs
  ligSurfMode.value = 'vdw';
  ligSurfMode.dispatchEvent('change');
  ligSurfColor.value = 'uniform';
  ligSurfColor.dispatchEvent('change');
  ligSurfOpacity.value = '0.45';
  ligSurfOpacity.dispatchEvent('change');
  assert.equal(sceneChanges.at(-1).ligandSurfaceMode, 'vdw');
  assert.equal(sceneChanges.at(-1).ligandSurfaceColorMode, 'uniform');
  assert.equal(sceneChanges.at(-1).ligandSurfaceOpacity, 0.45);
  assert.equal(ligSurfOpacityVal.textContent, '45%');
  assert.equal(studioLigSurfMode.value, 'vdw');

  // Switching via Tab 1 dropdown to 'sticks' hides surface envelope controls & disables Tab 3 envelope options
  dockLigSel.value = 'sticks';
  dockLigSel.dispatchEvent('change');
  assert.equal(sceneChanges.at(-1).ligandStyle, 'sticks');
  assert.equal(ligSurfWrap.style.display, 'none');
  assert.equal(studioLigSurfMode.disabled, true);
  assert.equal(studioSmoothVal.textContent, '4');

  mount.querySelector('[data-comp-tune="surface"]').click();
  const colormodeHtml = mount.querySelector('#comp-tune-colormode').innerHTML;
  assert.ok(colormodeHtml.includes('value="sasa"'), 'Missing sasa value in surface tune colormode');
  assert.ok(colormodeHtml.includes('SASA Exposure'), 'Missing SASA Exposure label');

  // setSurfaceMetrics renders ok state for 0 clashes and warn state for >0 clashes on both readouts
  ui.setSurfaceMetrics({
    mode: 'ses',
    probe_radius_angstrom: 1.4,
    total_sasa_angstrom2: 9123.4,
    buried_sasa_angstrom2: 642.1,
    min_ligand_clearance_angstrom: 0.84,
    clashing_ligand_atoms: 0,
    triangle_count: 142000,
  });
  const studioReadout = mount.querySelector('#studio-surface-readout');
  assert.ok(readout.classList.contains('ok'));
  assert.ok(readout.textContent.includes('SES 1.4 Å'));
  assert.ok(readout.textContent.includes('SASA 9123 Å²'));
  assert.ok(readout.textContent.includes('ΔSASA 642 Å²'));
  assert.ok(readout.textContent.includes('0.84 Å (0 clash)'));
  assert.ok(readout.textContent.includes('142k tris'));
  assert.equal(studioReadout.textContent, readout.textContent);

  ui.setSurfaceMetrics({
    mode: 'sas',
    probe_radius_angstrom: 1.4,
    total_sasa_angstrom2: 9500,
    buried_sasa_angstrom2: 500,
    min_ligand_clearance_angstrom: -0.25,
    clashing_ligand_atoms: 2,
  });
  assert.ok(readout.classList.contains('warn'));
  assert.ok(readout.textContent.includes('2 clash'));
});

test('Tab 4 MD Analysis UI renders session loader, analytics KPIs, interactive SVG charts, resizer, CSV/SVG export, and Studio handoff', async () => {
  const events = {
    openSessions: [],
    closeCount: 0,
    analyzes: [],
    seeks: [],
    playToggles: [],
    playbackSettings: [],
    exports: [],
    focusedResidues: [],
    studioSnapshots: [],
    analyzeSnapshots: [],
    downloads: [],
  };

  const { mount, ui } = createMountedWorkbench({
    initialComplex: '2HYY',
    initialTab: 'md',
    onMdPickFile: async () => null,
    onMdOpenSession: (req) => events.openSessions.push(req),
    onMdCloseSession: () => { events.closeCount += 1; },
    onMdAnalyze: (req) => events.analyzes.push(req),
    onMdSeekFrame: (idx) => events.seeks.push(idx),
    onMdPlayToggle: (playing) => events.playToggles.push(playing),
    onMdPlaybackSettingsChange: (opts) => events.playbackSettings.push(opts),
    onMdExportCsv: (kind) => events.exports.push(kind),
    onMdFocusResidue: (res) => events.focusedResidues.push(res),
    onMdSnapshotToStudio: (idx) => events.studioSnapshots.push(idx),
    onMdSnapshotToAnalyze: (idx) => events.analyzeSnapshots.push(idx),
    onDownloadArtifact: async (payload) => {
      events.downloads.push(payload);
      return { saved: true, cancelled: false, path: `C:\\Exports\\${payload.filename}` };
    },
  });

  // Tab 4 shares Mol* viewport while keeping Sequence strip hidden and showing #md-workbench-dock
  assert.equal(mount.querySelector('#pane-molstar').classList.contains('active'), true);
  assert.equal(mount.querySelector('#panel-md').classList.contains('active'), true);
  assert.equal(mount.querySelector('#pane-md').classList.contains('active'), false);
  assert.equal(mount.querySelector('#md-workbench-dock').style.display, 'flex');
  assert.equal(mount.querySelector('#sequence-strip-bar').classList.contains('visible'), false);

  // Open trajectory via path inputs
  mount.querySelector('#md-topo-path').value = 'C:\\md\\complex.gro';
  mount.querySelector('#md-traj-path').value = 'C:\\md\\traj.xtc';
  mount.querySelector('#md-ligand-res-input').value = 'STI';
  mount.querySelector('#btn-md-open').click();
  assert.equal(events.openSessions.length, 1);
  assert.deepEqual(events.openSessions[0], {
    topology_path: 'C:\\md\\complex.gro',
    trajectory_path: 'C:\\md\\traj.xtc',
    strip_solvent: true,
    ligand_res: 'STI',
  });

  ui.setMdSession({
    session_id: 'md_ui_1',
    title: 'complex.gro',
    total_atoms: 1200,
    solute_atoms: 420,
    protein_atoms: 390,
    ligand_atoms: 29,
    metal_atoms: 1,
    solvent_stripped: true,
    frame_count: 4,
    start_time_ps: 0,
    end_time_ps: 3000,
    dt_ps: 1000,
    has_box: true,
    chain_ids: ['A'],
    ligand_res: 'STI',
    metal_labels: ['ZN:Z:201'],
  });
  assert.equal(mount.querySelector('#md-session-badge').textContent, '4 frames');
  assert.ok(mount.querySelector('#md-session-meta').textContent.includes('420 solute atoms'));
  assert.equal(mount.querySelector('#btn-md-analyze').disabled, false);

  ui.setMdFrameState({
    frameIndex: 1,
    totalFrames: 4,
    timePs: 1000,
    rmsdAngstrom: 1.12,
    rgAngstrom: 16.3,
    playing: false,
  });
  assert.ok(mount.querySelector('#md-frame-readout').textContent.includes('Frame 2 / 4'));
  assert.ok(mount.querySelector('#md-frame-readout').textContent.includes('1000.0 ps'));

  // Run analytics button reads inputs
  mount.querySelector('#btn-md-analyze').click();
  assert.equal(events.analyzes.length, 1);
  assert.equal(events.analyzes[0].session_id, 'md_ui_1');
  assert.equal(events.analyzes[0].align_mode, 'backbone');

  ui.setMdAnalysisReport({
    session_id: 'md_ui_1',
    align_mode: 'backbone',
    reference_frame: 0,
    analyzed_frames: 4,
    total_frames: 4,
    stride: 1,
    mean_backbone_rmsd_angstrom: 1.15,
    max_backbone_rmsd_angstrom: 1.85,
    mean_ligand_rmsd_angstrom: 0.72,
    max_ligand_rmsd_angstrom: 1.1,
    mean_rg_angstrom: 16.4,
    mean_sasa_angstrom2: 8420,
    mean_buried_sasa_angstrom2: 520,
    compute_ms: 14,
    frames: [
      { frame_index: 0, step: 0, time_ps: 0, backbone_rmsd_angstrom: 0, ligand_rmsd_angstrom: 0, rg_angstrom: 16.2, total_sasa_angstrom2: 8380, buried_sasa_angstrom2: 510, hbond_count: 1, metal_coord_count: 4 },
      { frame_index: 1, step: 500, time_ps: 1000, backbone_rmsd_angstrom: 1.12, ligand_rmsd_angstrom: 0.65, rg_angstrom: 16.3, total_sasa_angstrom2: 8410, buried_sasa_angstrom2: 525, hbond_count: 1, metal_coord_count: 4 },
      { frame_index: 2, step: 1000, time_ps: 2000, backbone_rmsd_angstrom: 1.65, ligand_rmsd_angstrom: 1.1, rg_angstrom: 16.6, total_sasa_angstrom2: 8490, buried_sasa_angstrom2: 530, hbond_count: 1, metal_coord_count: 4 },
      { frame_index: 3, step: 1500, time_ps: 3000, backbone_rmsd_angstrom: 1.85, ligand_rmsd_angstrom: 0.9, rg_angstrom: 16.5, total_sasa_angstrom2: 8400, buried_sasa_angstrom2: 515, hbond_count: 1, metal_coord_count: 4 },
    ],
    rmsf: [
      { chain: 'A', res_seq: 10, res_name: 'HIS', code1: 'H', rmsf_angstrom: 0.42, is_pocket: true },
      { chain: 'A', res_seq: 11, res_name: 'CYS', code1: 'C', rmsf_angstrom: 0.95, is_pocket: false },
    ],
    hbonds: [
      { protein_chain: 'A', protein_res_seq: 10, protein_res_name: 'HIS', protein_atom: 'NE2', partner_label: 'STI:A:600', partner_atom: 'O29', is_ligand_contact: true, occupancy_pct: 95, mean_distance_angstrom: 2.8, active_frames: 4, total_frames: 4 },
    ],
    metals: [
      { metal_label: 'ZN:Z:201', element: 'ZN', mean_coord_number: 4.0, coord_numbers: [4, 4, 4, 4], donors: [{ donor_label: 'CYS A:11', donor_atom: 'SG', occupancy_pct: 100, mean_distance_angstrom: 2.31, min_distance_angstrom: 2.25, max_distance_angstrom: 2.4 }] },
    ],
  });

  assert.equal(mount.querySelector('#md-kpi-bb').textContent, '1.15 / 1.85 Å');
  assert.equal(mount.querySelector('#md-kpi-lig').textContent, '0.72 Å');
  assert.equal(mount.querySelector('#md-kpi-rg').textContent, '16.40 Å');
  assert.equal(mount.querySelector('#md-kpi-sasa').textContent, '8420 / 520 Å²');
  assert.equal(mount.querySelector('#md-kpi-hb').textContent, '95%');
  assert.equal(mount.querySelector('#md-kpi-metal').textContent, '4.0 (ZN)');

  // VMD-style playback controls: smooth range, step stride, and 24..60 fps presets
  const smoothInput = mount.querySelector('#md-smooth-input');
  const smoothValue = mount.querySelector('#md-smooth-value');
  const stepSelect = mount.querySelector('#md-step-select');
  const fpsSelect = mount.querySelector('#md-fps-select');
  assert.ok(smoothInput && smoothValue && stepSelect && fpsSelect);
  assert.equal(smoothInput.value, '0');
  assert.equal(stepSelect.value, '1');
  assert.equal(fpsSelect.value, '24');
  assert.ok(mount.querySelector('#md-fps-select option[value="60"]'));

  // In-place SVG cursor move during playback without rebuilding chart DOM
  const svgBefore = mount.querySelector('#md-chart-host svg');
  const cursorBefore = mount.querySelector('#md-chart-host line[data-md-cursor="true"]');
  assert.ok(svgBefore && cursorBefore);
  const x1Before = cursorBefore.getAttribute('x1');
  const hitFrame3Cx = mount
    .querySelector('#md-chart-host .kite-md-hit-col[data-md-frame="3"]')
    ?.getAttribute('data-md-cx');
  assert.ok(hitFrame3Cx);
  ui.setMdFrameState({
    frameIndex: 3,
    totalFrames: 4,
    timePs: 3000,
    rmsdAngstrom: 1.85,
    rgAngstrom: 16.5,
    playing: false,
  });
  assert.equal(mount.querySelector('#md-chart-host svg'), svgBefore);
  assert.equal(cursorBefore.getAttribute('x1'), hitFrame3Cx);
  assert.notEqual(cursorBefore.getAttribute('x1'), x1Before);

  // Restore frameIndex 1 before Studio snapshot check below (also tests reverse cursor move)
  ui.setMdFrameState({
    frameIndex: 1,
    totalFrames: 4,
    timePs: 1000,
    rmsdAngstrom: 1.12,
    rgAngstrom: 16.3,
    playing: false,
  });
  assert.equal(cursorBefore.getAttribute('x1'), x1Before);

  smoothInput.value = '5';
  smoothInput.dispatchEvent('input');
  assert.equal(smoothValue.textContent, '5');
  assert.equal(events.playbackSettings.at(-1)?.smoothWindow, 5);

  stepSelect.value = '5';
  stepSelect.dispatchEvent('change');
  fpsSelect.value = '60';
  fpsSelect.dispatchEvent('change');
  assert.equal(events.playbackSettings.at(-1)?.step, 5);
  assert.equal(events.playbackSettings.at(-1)?.fps, 60);

  // Interactive SVG frame seek on RMSD chart
  const hitFrame2 = mount.querySelector('#md-chart-host [data-md-frame="2"]');
  assert.ok(hitFrame2);
  hitFrame2.click();
  assert.deepEqual(events.seeks, [2]);

  // Switch charts to RMSF, Rg+SASA, Contacts and test residue click-to-focus
  mount.querySelector('.kite-md-chart-tab[data-md-chart="rmsf"]').click();
  assert.ok(mount.querySelector('#md-chart-host').innerHTML.includes('data-md-chart="rmsf"'));
  mount.querySelector('#md-chart-host [data-md-res="A:10"]').click();
  assert.deepEqual(events.focusedResidues.at(-1), { chain: 'A', res_seq: 10, key: 'A:10' });

  mount.querySelector('.kite-md-chart-tab[data-md-chart="rg_sasa"]').click();
  assert.ok(mount.querySelector('#md-chart-host').innerHTML.includes('data-md-chart="rg_sasa"'));
  mount.querySelector('.kite-md-chart-tab[data-md-chart="contacts"]').click();
  assert.ok(mount.querySelector('#md-chart-host').innerHTML.includes('data-md-chart="contacts"'));

  // Sidebar table row & metal donor chip focus callbacks
  mount.querySelector('#md-hbonds-tbody tr[data-md-res="A:10"]').click();
  assert.equal(events.focusedResidues.length, 2);
  mount.querySelector('#md-metals-list button[data-md-res="A:11"]').click();
  assert.deepEqual(events.focusedResidues.at(-1), { chain: 'A', res_seq: 11, key: 'A:11' });

  // MD dock vertical resizer drag, keyboard, and dblclick toggle
  const mdDock = mount.querySelector('#md-workbench-dock');
  const mdResizer = mount.querySelector('#md-dock-resizer');
  assert.equal(mdDock.style.height, '280px');
  mdResizer.dispatchEvent('pointerdown', { button: 0, clientY: 500 });
  mount.dispatchEvent('pointermove', { clientY: 420 });
  mount.dispatchEvent('pointerup', { clientY: 420 });
  assert.equal(mdDock.style.height, '360px');
  mdResizer.dispatchEvent('keydown', { key: 'ArrowUp' });
  assert.equal(mdDock.style.height, '392px');
  mdResizer.dispatchEvent('keydown', { key: 'ArrowDown' });
  assert.equal(mdDock.style.height, '360px');
  mdResizer.dispatchEvent('dblclick');
  assert.ok(parseInt(mdDock.style.height, 10) >= 400);
  mdResizer.dispatchEvent('dblclick');
  assert.equal(mdDock.style.height, '280px');

  // Exports & Studio handoff
  mount.querySelector('#btn-md-export-ts').click();
  mount.querySelector('#btn-md-export-rmsf').click();
  mount.querySelector('#btn-md-export-hbonds').click();
  mount.querySelector('#btn-md-export-metals').click();
  assert.deepEqual(events.exports, ['time_series', 'rmsf', 'hbonds', 'metals']);

  mount.querySelector('#btn-md-export-chart-svg').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(events.downloads.length, 1);
  assert.ok(events.downloads[0].filename.endsWith('_contacts.svg'));

  mount.querySelector('#btn-md-play').click();
  assert.deepEqual(events.playToggles, [true]);

  mount.querySelector('#btn-md-send-studio').click();
  mount.querySelector('#btn-md-open-analyze').click();
  assert.deepEqual(events.studioSnapshots, [1]);
  assert.deepEqual(events.analyzeSnapshots, [1]);

  mount.querySelector('#btn-md-close').click();
  assert.equal(events.closeCount, 1);
});

test('main.js window.__KITE_STUDIO__ integrates Tab 4 MD session lifecycle, frame seeking, analysis, and cross-tab MD frame sync', async (t) => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const activeIntervals = [];
  const mountPlaceholder = null;
  void mountPlaceholder;
  const appMount = new MockElement('div');
  appMount.id = 'app';
  const events = {
    molstarLoads: [],
    molstarMdLoads: [],
    molstarMdFrames: [],
    mdSnapshots: [],
    studioLoads: [],
    closedSessions: [],
  };

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === '@kite-studio/ui/theme.css' ||
        specifier === '@kite-studio/viewer-molstar' ||
        specifier === '@kite-studio/studio-pathtracer'
      ) {
        return { shortCircuit: true, url: `kite-mock-md:///${specifier}` };
      }
      if (specifier === '@kite-studio/bridge') {
        const bridgeUrl = new URL('../../bridge/src/index.js', import.meta.url).href;
        return { shortCircuit: true, url: `kite-bridge-md:///${encodeURIComponent(bridgeUrl)}` };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-mock-md:///@kite-studio/ui/theme.css') {
        return { shortCircuit: true, format: 'module', source: 'export default "";' };
      }
      if (url === 'kite-mock-md:///@kite-studio/viewer-molstar') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export class MolstarViewer {
              async init() {}
              async loadPdbText(_pdb, meta) {
                globalThis.__KITE_MD_EVENTS__.molstarLoads.push(meta?.complexId || 'COMPLEX');
                return { ligandCentroid: [10, 20, 30] };
              }
              async loadMdTopologyPdb(_pdb, meta) {
                globalThis.__KITE_MD_EVENTS__.molstarMdLoads.push(meta);
                return { complexId: meta?.complexId || 'MD', mdActive: true, atomCount: meta?.atomCount || 3 };
              }
              async applyMdFrame(payload) {
                globalThis.__KITE_MD_EVENTS__.molstarMdFrames.push({ frameIndex: payload.frameIndex, timePs: payload.timePs, len: payload.coords?.length || 0 });
                return true;
              }
              async setGridBox() {}
              async applyPoseCoords() {}
              async setRepresentations(r) { return r; }
              async applySceneAppearance() { return true; }
              setResidueLabels() { return 0; }
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              focusLigand() { return true; }
              focusResidue() { return true; }
              highlightResidue() { return true; }
              clearHighlight() {}
              focusAtoms() { return true; }
              setMeasurementMode() {}
              setCallbacks() {}
              setMeasurements() {}
              resize() {}
              getStats() { return { fps: 60 }; }
            }
          `,
        };
      }
      if (url === 'kite-mock-md:///@kite-studio/studio-pathtracer') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_BLENDER_REEXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'Human ABL1 Kinase + Imatinib (2HYY)', ligandRes: 'STI' },
              '3HTB': { title: 'T4 Lysozyme L99A + JZ4 (3HTB)', ligandRes: 'JZ4' },
            };
            export const PRESET_DEFINITIONS = [
              { id: 'active-scene', label: '0. Active Scene (Exact View)' },
              { id: 'waxy-sss', label: 'Waxy SSS' },
            ];
            export class StudioEngine {
              async init() {}
              async setComplexFromPdb(id) {
                globalThis.__KITE_MD_EVENTS__.studioLoads.push(id);
              }
              async loadPdbText() {}
              async applyPoseCoords() {}
              async setSceneAppearance() {}
              async setPreset() {}
              setOverlayLabels() {}
              setLabelLayer() {}
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              async applyCameraSnapshot(s) { return s; }
              getLigandCentroid() { return [0, 0, 0]; }
              resize() {}
              getState() { return { stage: 'complete', complete: true, triangles: 100, diagnostics: {} }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-bridge-md:///')) {
        const realUrl = decodeURIComponent(url.slice('kite-bridge-md:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realUrl)};
            export * from ${JSON.stringify(realUrl)};
            export function createKiteBridge() {
              const bridge = realBridge.createKiteBridge();
              Object.defineProperty(bridge, 'transportKind', { value: 'ws-daemon' });
              bridge.openMdSession = async (req) => ({
                session_id: 'md_live_1',
                title: 'demo.xtc',
                topology_format: 'gro',
                trajectory_format: 'xtc',
                total_atoms: 10,
                solute_atoms: 3,
                protein_atoms: 2,
                ligand_atoms: 1,
                metal_atoms: 0,
                solvent_stripped: Boolean(req.strip_solvent ?? true),
                frame_count: 3,
                start_time_ps: 0,
                end_time_ps: 20,
                dt_ps: 10,
                has_box: true,
                chain_ids: ['A'],
                ligand_res: 'LIG',
                metal_labels: [],
              });
              bridge.getMdTopologyPdb = async () => 'ATOM      1  CA  ALA A   1       1.000   2.000   3.000  1.00  0.00           C\\nEND\\n';
              bridge.getMdFrame = async (_id, idx) => ({
                frameIndex: idx,
                totalFrames: 3,
                step: idx * 500,
                timePs: idx * 10,
                atomCount: 3,
                rmsdAngstrom: idx * 0.4,
                rgAngstrom: 14.5 + idx * 0.1,
                coords: new Float32Array([1, 2, 3, 4, 5, 6, 7, 8, 9]),
              });
              bridge.analyzeMdTrajectory = async (req) => ({
                session_id: req.session_id,
                align_mode: req.align_mode || 'backbone',
                reference_frame: 0,
                analyzed_frames: 3,
                total_frames: 3,
                stride: 1,
                mean_backbone_rmsd_angstrom: 0.4,
                max_backbone_rmsd_angstrom: 0.8,
                mean_ligand_rmsd_angstrom: 0.25,
                max_ligand_rmsd_angstrom: 0.45,
                mean_rg_angstrom: 14.6,
                mean_sasa_angstrom2: 1200,
                mean_buried_sasa_angstrom2: 110,
                compute_ms: 5,
                frames: [
                  { frame_index: 0, step: 0, time_ps: 0, backbone_rmsd_angstrom: 0, ligand_rmsd_angstrom: 0, rg_angstrom: 14.5, total_sasa_angstrom2: 1190, buried_sasa_angstrom2: 100, hbond_count: 1, metal_coord_count: 0 },
                  { frame_index: 1, step: 500, time_ps: 10, backbone_rmsd_angstrom: 0.4, ligand_rmsd_angstrom: 0.2, rg_angstrom: 14.6, total_sasa_angstrom2: 1200, buried_sasa_angstrom2: 110, hbond_count: 1, metal_coord_count: 0 },
                  { frame_index: 2, step: 1000, time_ps: 20, backbone_rmsd_angstrom: 0.8, ligand_rmsd_angstrom: 0.45, rg_angstrom: 14.7, total_sasa_angstrom2: 1210, buried_sasa_angstrom2: 120, hbond_count: 1, metal_coord_count: 0 },
                ],
                rmsf: [{ chain: 'A', res_seq: 1, res_name: 'ALA', code1: 'A', rmsf_angstrom: 0.3, is_pocket: true }],
                hbonds: [],
                metals: [],
              });
              bridge.closeMdSession = async (id) => {
                globalThis.__KITE_MD_EVENTS__.closedSessions.push(id);
                return true;
              };
              const origLoadComplexPdb = bridge.loadComplexPdb.bind(bridge);
              const origListComplexes = bridge.listComplexes.bind(bridge);
              const mdSnapshotComplexes = new Map();
              bridge.snapshotMdFrameToComplex = async (sessionId, frameIndex) => {
                const snapId = sessionId + '_f' + frameIndex;
                globalThis.__KITE_MD_EVENTS__.mdSnapshots.push({ sessionId, frameIndex, snapId });
                const summary = {
                  id: snapId,
                  title: 'MD Snapshot Frame ' + (frameIndex + 1),
                  ligand_res: 'LIG',
                  protein_atoms: 2,
                  ligand_atoms: 1,
                };
                mdSnapshotComplexes.set(snapId, summary);
                return summary;
              };
              bridge.listComplexes = async () => {
                const base = await origListComplexes();
                return [...base, ...mdSnapshotComplexes.values()];
              };
              bridge.loadComplexPdb = async (id) => {
                if (mdSnapshotComplexes.has(id)) {
                  return {
                    pdbText: 'ATOM      1  CA  ALA A   1       1.000   2.000   3.000  1.00  0.00           C\\nEND\\n',
                    parsedComplex: null,
                  };
                }
                return origLoadComplexPdb(id);
              };
              return bridge;
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) clearInterval(id);
    globalThis.setInterval = prevSetInterval;
    delete globalThis.__KITE_MD_EVENTS__;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  globalThis.__KITE_MD_EVENTS__ = events;
  const fakeWindow = {
    location: { search: '?tab=md&complex=2HYY', origin: 'http://localhost:5180' },
    crossOriginIsolated: false,
    addEventListener: () => {},
    devicePixelRatio: 1,
    requestAnimationFrame: (cb) => { void cb; return 1; },
    cancelAnimationFrame: () => {},
  };
  globalThis.window = fakeWindow;
  globalThis.document = {
    getElementById: (id) => (id === 'app' ? appMount : null),
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };

  await import(`../../../apps/shell-tauri/src/main.js?test=${Date.now()}_md`);
  for (let i = 0; i < 40 && !fakeWindow.__KITE_STUDIO__?.openMdSession; i++) {
    await new Promise((r) => setTimeout(r, 15));
  }

  const api = fakeWindow.__KITE_STUDIO__;
  assert.equal(typeof api.openMdSession, 'function');

  const summary = await api.openMdSession({ topology_path: 'demo.gro', trajectory_path: 'demo.xtc' });
  assert.equal(summary.session_id, 'md_live_1');
  assert.equal(api.getMdSession().session_id, 'md_live_1');
  assert.equal(events.molstarMdLoads.length, 1);
  assert.equal(events.molstarMdFrames.at(-1).frameIndex, 0);

  await api.seekMdFrame(2);
  assert.equal(events.molstarMdFrames.at(-1).frameIndex, 2);
  assert.equal(events.molstarMdFrames.at(-1).timePs, 20);

  const report = await api.analyzeMdTrajectory();
  assert.equal(report.analyzed_frames, 3);
  assert.equal(api.getMdReport().session_id, 'md_live_1');

  // KS-33: Switching from MD -> Analyze/Studio views the active MD frame transiently,
  // while switching to Docking restores the permanent docking target without mutating campaigns.
  const loadsBeforeAnalyze = events.molstarLoads.length;
  appMount.querySelector('#tab-btn-analyze').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.ok(events.molstarLoads.length > loadsBeforeAnalyze, 'Switching to Analyze loads active MD frame snapshot in Mol*');
  assert.equal(events.molstarLoads.at(-1), 'md_live_1_f2');
  assert.equal(events.mdSnapshots.at(-1)?.frameIndex, 2);

  appMount.querySelector('#tab-btn-studio').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(events.studioLoads.at(-1), '__md_preview__', 'Studio Render displays active MD frame 2 in bounded preview slot');

  appMount.querySelector('#tab-btn-docking').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(events.molstarLoads.at(-1), '2HYY', 'Switching to Docking restores permanent target without MD contamination');

  const mdLoadsBeforeReturn = events.molstarMdLoads.length;
  appMount.querySelector('#tab-btn-md').click();
  await new Promise((r) => setTimeout(r, 60));
  assert.equal(events.molstarMdLoads.length, mdLoadsBeforeReturn + 1);
  assert.equal(events.molstarMdFrames.at(-1).frameIndex, 2);

  await api.closeMdSession();
  assert.deepEqual(events.closedSessions, ['md_live_1']);
  assert.equal(api.getMdSession(), null);
  assert.equal(api.getMdReport(), null);
});

test('Tab 1 Docking exposes AutoDock Vina v1.2.7 controls, capabilities auto-selection, config emission, and poses.pdbqt artifact', () => {
  const { mount, ui, events } = createMountedWorkbench();

  const pipeSel = mount.querySelector('#dock-pipeline-select');
  const vinaControls = mount.querySelector('#dock-vina-controls');
  const vinaScoringSel = mount.querySelector('#dock-vina-scoring-select');
  const exhInput = mount.querySelector('#dock-exhaustiveness-input');
  const vinaBinInput = mount.querySelector('#dock-vina-bin-path');
  const btnRunDock = mount.querySelector('#btn-run-docking');

  assert.ok(pipeSel && vinaControls && vinaScoringSel && exhInput && vinaBinInput);
  assert.match(pipeSel.innerHTML, /value="vina"/);
  assert.equal(vinaControls.style.display, 'none');

  // Auto-select Vina only when no KITE Apex binary is present and Vina is discovered
  ui.setDockingCapabilities({
    detected_cpu_cores: 8,
    resolved_kite_bin_path: null,
    resolved_vina_bin_path: 'D:\\kite\\resources\\bin\\vina.exe',
    vina_binary_version: 'AutoDock Vina v1.2.7',
    discovered_binaries: [],
    discovered_vina_binaries: [
      {
        path: 'D:\\kite\\resources\\bin\\vina.exe',
        version: 'AutoDock Vina v1.2.7',
        source: 'bundled_resource_bin',
      },
    ],
  });

  assert.equal(pipeSel.value, 'vina');
  assert.equal(vinaControls.style.display, 'block');
  assert.equal(btnRunDock.textContent, 'Run AutoDock Vina');
  assert.match(mount.querySelector('#dock-cap-info').textContent, /AutoDock Vina v1\.2\.7/);
  assert.equal(mount.querySelector('#dock-active-generators').textContent, 'AutoDock Vina (vina · exh 8)');

  // Adjust Vina scoring, exhaustiveness, and binary override and verify emitted spec
  vinaScoringSel.value = 'vinardo';
  vinaScoringSel.dispatchEvent('change');
  exhInput.value = '16';
  exhInput.dispatchEvent('change');
  vinaBinInput.value = 'C:\\custom\\vina.exe';

  assert.equal(mount.querySelector('#dock-active-generators').textContent, 'AutoDock Vina (vinardo · exh 16)');

  btnRunDock.click();
  assert.equal(events.dockRuns.length, 1);
  assert.equal(events.dockRuns[0].pipeline, 'vina');
  assert.equal(events.dockRuns[0].scoring.scoring_function, 'vinardo');
  assert.equal(events.dockRuns[0].exhaustiveness, 16);
  assert.equal(events.dockRuns[0].execution.vina_bin_path, 'C:\\custom\\vina.exe');

  // Busy state + Vinardo badge + poses.pdbqt artifact pill
  ui.setDockingBusy(true);
  assert.equal(btnRunDock.textContent, 'Running AutoDock Vina...');
  ui.setDockingBusy(false);

  ui.setDockingResult({
    complex_id: '3HTB',
    engine_mode: 'vina:vinardo',
    binary_version: 'AutoDock Vina v1.2.7',
    compute_backend: 'cpu (8 Vina threads)',
    poses: [
      {
        pose_id: 1,
        affinity_kcal: -7.12,
        rmsd_lb: 0.0,
        rmsd_ub: 0.0,
        ligand_efficiency: 0.593,
        hbond_count: 1,
        coords_centered: [0, 0, 0],
        source_engine: 'vinardo',
        engine_rank: 1,
        consensus_score: -7.12,
      },
    ],
    artifacts: {
      poses_sdf: 'MDL...',
      poses_pdbqt: 'MODEL 1\nREMARK VINA RESULT: -7.120 0.000 0.000\nENDMDL\n',
    },
  });

  const artifactsText = mount.querySelector('#dock-artifacts-bar').textContent;
  assert.match(artifactsText, /poses\.sdf/);
  assert.match(artifactsText, /poses\.pdbqt/);
  assert.match(mount.querySelector('#dock-poses-tbody').textContent, /VR/);
});

test('Tab 1 Docking 4-engine switcher chips, Browse pickers, and setDockingResult(null) badge preservation', async () => {
  const pickedKinds = [];
  const pathChanges = [];
  const { mount, ui } = createMountedWorkbench({
    onPickBinaryFile: async (kind) => {
      pickedKinds.push(kind);
      return kind === 'vina' ? 'D:\\bins\\vina.exe' : 'D:\\bins\\kite.exe';
    },
    onBinaryPathChange: (kind, p) => pathChanges.push({ kind, path: p }),
  });

  const engineChips = mount.querySelector('#dock-engine-chips');
  const pipeSel = mount.querySelector('#dock-pipeline-select');
  const btnRunDock = mount.querySelector('#btn-run-docking');
  const badgeEl = mount.querySelector('#dock-engine-badge');
  assert.ok(engineChips && pipeSel && btnRunDock && badgeEl);

  const chipFor = (pipeline) => mount.querySelector(`[data-dock-pipeline="${pipeline}"]`);
  assert.ok(chipFor('dock') && chipFor('dock_native') && chipFor('gnina_original') && chipFor('vina'));

  chipFor('dock_native').click();
  assert.equal(pipeSel.value, 'dock_native');
  assert.equal(btnRunDock.textContent, 'Run KITE Native Search');
  assert.equal(chipFor('dock_native').classList.contains('active'), true);

  chipFor('gnina_original').click();
  assert.equal(pipeSel.value, 'gnina_original');
  assert.equal(btnRunDock.textContent, 'Run GNINA v1.3.3 Original');

  chipFor('vina').click();
  assert.equal(pipeSel.value, 'vina');
  assert.equal(btnRunDock.textContent, 'Run AutoDock Vina');

  chipFor('dock').click();
  assert.equal(pipeSel.value, 'dock');
  assert.equal(btnRunDock.textContent, 'Run KITE Apex Docking');

  // Browse buttons populate override inputs and fire persistence callbacks
  mount.querySelector('#btn-browse-kite-bin').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(mount.querySelector('#dock-kite-bin-path').value, 'D:\\bins\\kite.exe');

  chipFor('vina').click();
  mount.querySelector('#btn-browse-vina-bin').click();
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(mount.querySelector('#dock-vina-bin-path').value, 'D:\\bins\\vina.exe');
  assert.deepEqual(pickedKinds, ['kite', 'vina']);
  assert.deepEqual(pathChanges, [
    { kind: 'kite', path: 'D:\\bins\\kite.exe' },
    { kind: 'vina', path: 'D:\\bins\\vina.exe' },
  ]);

  // setDockingResult(null) syncs active engine badge rather than showing stale 'External CLI'
  ui.setDockingCapabilities({
    detected_cpu_cores: 8,
    resolved_kite_bin_path: null,
    resolved_vina_bin_path: 'D:\\bins\\vina.exe',
    vina_binary_version: 'AutoDock Vina v1.2.7',
    discovered_binaries: [],
    discovered_vina_binaries: [],
  });
  ui.setDockingResult(null);
  assert.equal(badgeEl.textContent, 'AutoDock Vina v1.2.7');
  assert.notEqual(badgeEl.textContent, 'External CLI');
});

test('Tab 3 Studio HUD switches cleanly between WebGPU OIDN and WebGL2 PBR Fallback diagnostics', () => {
  const { mount, ui } = createMountedWorkbench();
  const oidnBadge = mount.querySelector('#oidn-badge');
  const pill = mount.querySelector('#viewport-pill');
  const sppEl = mount.querySelector('#diag-spp');
  const storageEl = mount.querySelector('#diag-storage');
  const featuresRow = mount.querySelector('#webgpu-features-row');

  ui.updateEngineState({
    renderBackend: 'webgl2',
    fallbackReason: 'WebGPU API (navigator.gpu) is unavailable in this browser/WebView.',
    complex: '2HYY',
    preset: 'active-scene',
    stage: 'complete',
    complete: true,
    triangles: 48210,
    buildMs: 120,
    bvhInitMs: 0,
    renderElapsedMs: 38,
    samples: null,
    targetSamples: 96,
    diagnostics: {
      renderBackend: 'webgl2',
      fallbackReason: 'WebGPU API (navigator.gpu) is unavailable in this browser/WebView.',
      gpu: {
        adapterName: 'Mesa Intel UHD (WebGL2 Fallback)',
        vendor: 'Intel',
        architecture: 'WebGL2 Raster PBR',
        limits: {
          maxStorageBufferBindingSize: 0,
          maxComputeWorkgroupStorageSize: 0,
          maxTextureDimension2D: 8192,
        },
        crossOriginIsolated: false,
      },
      oidn: { supported: false, enabled: false, complete: false, running: false, progress: 0, error: null },
      deviceLostCount: 0,
    },
  });

  assert.equal(oidnBadge.textContent, 'WebGL2 Studio');
  assert.equal(oidnBadge.className, 'kite-badge ok');
  assert.match(pill.textContent, /WEBGL2 PBR \(NO WEBGPU\)/);
  assert.doesNotMatch(pill.textContent, /COMPLETE \(OIDN\)/);
  assert.equal(sppEl.textContent, 'WebGL2 PBR (1-pass)');
  assert.equal(storageEl.textContent, 'N/A (WebGL2)');
  assert.match(featuresRow.textContent, /Three\.js WebGL2 Studio/);

  ui.updateEngineState({
    renderBackend: 'webgpu',
    complex: '2HYY',
    preset: 'active-scene',
    stage: 'complete',
    complete: true,
    triangles: 48210,
    buildMs: 120,
    bvhInitMs: 95,
    renderElapsedMs: 4200,
    samples: { avg: 96, samplesPerSecond: 24.5 },
    targetSamples: 96,
    diagnostics: {
      renderBackend: 'webgpu',
      gpu: {
        adapterName: 'RTX 4070',
        vendor: 'nvidia',
        architecture: 'ada',
        hasShaderF16: true,
        hasSubgroups: true,
        hasTimestampQuery: true,
        limits: {
          maxStorageBufferBindingSize: 134217728,
          maxComputeWorkgroupStorageSize: 32768,
          maxTextureDimension2D: 16384,
        },
        crossOriginIsolated: false,
      },
      oidn: { supported: true, enabled: true, complete: true, running: false, progress: 1, error: null },
      deviceLostCount: 0,
    },
  });

  assert.equal(oidnBadge.textContent, 'OIDN Complete');
  assert.match(pill.textContent, /COMPLETE \(OIDN\)/);
  assert.match(sppEl.textContent, /96\.0\/96/);
});

test('Tab 3 WebGPU browser handoff panel shows for Tauri WebGL2 fallback and launches URL cleanly', async () => {
  let browserLaunchCalls = 0;
  const { mount, ui } = createMountedWorkbench({
    transportKind: 'tauri-ipc',
    onOpenStudioInBrowser: () => {
      browserLaunchCalls += 1;
    },
  });

  const box = mount.querySelector('#studio-browser-handoff-box');
  const btn = mount.querySelector('#btn-open-browser-studio');
  const urlRow = mount.querySelector('#studio-browser-url-row');
  const urlInput = mount.querySelector('#studio-browser-url-input');
  const statusEl = mount.querySelector('#studio-browser-status');
  assert.ok(box && btn && urlRow && urlInput && statusEl);
  assert.notEqual(box.style.display, 'block');
  assert.match(box.getAttribute('style') || '', /display:\s*none/);

  ui.updateEngineState({
    renderBackend: 'webgl2',
    fallbackReason: 'WebGPU API unavailable',
    complex: '2HYY',
    preset: 'active-scene',
    stage: 'complete',
    complete: true,
    triangles: 42000,
    buildMs: 80,
    bvhInitMs: 0,
    renderElapsedMs: 25,
    samples: null,
    targetSamples: 96,
    diagnostics: {
      renderBackend: 'webgl2',
      gpu: {
        adapterName: 'llvmpipe (WebGL2 Fallback)',
        vendor: 'Mesa',
        architecture: 'WebGL2 Software PBR',
        limits: { maxTextureDimension2D: 8192 },
        crossOriginIsolated: false,
      },
      oidn: { supported: false, enabled: false, complete: false, running: false, progress: 0 },
      deviceLostCount: 0,
    },
  });
  assert.equal(box.style.display, 'block');

  btn.click();
  assert.equal(browserLaunchCalls, 1);

  ui.setBrowserStudioLaunch({
    url: 'http://127.0.0.1:47821/?tab=studio&handoff=1&complex=2HYY&daemon=http%3A%2F%2F127.0.0.1%3A47821&token=abc',
    launched: true,
    launched_browser: 'Google Chrome (Windows)',
  });
  assert.equal(urlRow.style.display, 'block');
  assert.match(urlInput.value, /tab=studio&handoff=1/);
  assert.match(statusEl.textContent, /Google Chrome \(Windows\)/);

  // Hidden when native WebGPU is active
  ui.updateEngineState({
    renderBackend: 'webgpu',
    complex: '2HYY',
    preset: 'active-scene',
    stage: 'complete',
    complete: true,
    triangles: 42000,
    buildMs: 80,
    bvhInitMs: 90,
    renderElapsedMs: 3200,
    samples: { avg: 96, samplesPerSecond: 30 },
    targetSamples: 96,
    diagnostics: {
      renderBackend: 'webgpu',
      gpu: {
        adapterName: 'RTX 4070',
        vendor: 'nvidia',
        architecture: 'ada',
        hasShaderF16: true,
        hasSubgroups: true,
        hasTimestampQuery: true,
        limits: {
          maxStorageBufferBindingSize: 134217728,
          maxComputeWorkgroupStorageSize: 32768,
          maxTextureDimension2D: 16384,
        },
        crossOriginIsolated: false,
      },
      oidn: { supported: true, enabled: true, complete: true, running: false, progress: 1 },
      deviceLostCount: 0,
    },
  });
  assert.equal(box.style.display, 'none');
});

test('Tab 3 streamlines to Blender Render Studio launcher + Level camera control and hides in Web Edition', async () => {
  const launchedModes = [];
  let detectCalls = 0;
  let openStudioCalls = 0;
  let levelCalls = 0;

  const { mount, ui } = createMountedWorkbench({
    transportKind: 'tauri-ipc',
    onDetectBlender: () => {
      detectCalls += 1;
    },
    onOpenBlenderStudio: () => {
      openStudioCalls += 1;
    },
    onRunBlenderRender: (mode) => {
      launchedModes.push(mode);
    },
    onLevelStudioCamera: () => {
      levelCalls += 1;
    },
  });

  const btnLevel = mount.querySelector('#btn-level-studio-camera');
  assert.ok(btnLevel, 'Level camera button should exist in Tab 3');
  btnLevel.click();
  assert.equal(levelCalls, 1);

  const card = mount.querySelector('#blender-bridge-card');
  const statusBadge = mount.querySelector('#blender-status-badge');
  const pathInfo = mount.querySelector('#blender-path-info');
  const btnDetect = mount.querySelector('#btn-detect-blender');
  const btnOpenStudio = mount.querySelector('#btn-open-blender-studio');
  const btnViewport = mount.querySelector('#btn-blender-open-viewport');
  const progressBox = mount.querySelector('#blender-progress-box');
  const progressStage = mount.querySelector('#blender-progress-stage');
  const progressPct = mount.querySelector('#blender-progress-pct');

  assert.ok(card && statusBadge && pathInfo && btnDetect && btnOpenStudio && btnViewport);
  assert.equal(card.hasAttribute('hidden'), false);
  assert.match(card.textContent, /Render with Blender/i);
  assert.equal(card.textContent.includes('Blender Studio'), false);
  // Cluttered Tab 3 sub-controls moved into KITE Render with Blender window
  assert.equal(mount.querySelector('#blender-samples-input'), null);

  ui.setBlenderCapabilities({
    available: true,
    resolved_path: 'C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe',
    version: 'Blender 5.3.1',
    candidates: [],
    env_override_set: false,
  });
  assert.equal(statusBadge.textContent, 'Blender 5.3.1');
  assert.equal(statusBadge.className, 'kite-badge ok');
  assert.match(pathInfo.textContent, /Blender 5\.3/);

  const updatedCfg = ui.setBlenderConfig({
    blender_bin_path: 'C:\\Custom\\blender.exe',
  });
  assert.equal(updatedCfg.blender_bin_path, 'C:\\Custom\\blender.exe');

  btnDetect.click();
  btnOpenStudio.click();
  btnViewport.click();
  assert.equal(detectCalls, 1);
  assert.equal(openStudioCalls, 1);
  assert.deepEqual(launchedModes, ['open_viewport']);

  ui.setBlenderRunning(true, 'mini_studio');
  assert.equal(btnOpenStudio.disabled, true);
  assert.equal(progressBox.style.display, 'block');

  ui.setBlenderProgress({
    stage: 'exporting',
    percent: 45,
    message: 'Staging .glb for Blender Studio...',
  });
  assert.equal(progressStage.textContent, 'Staging .glb for Blender Studio...');
  assert.equal(progressPct.textContent, '45%');

  ui.setBlenderRunning(false);
  assert.equal(btnOpenStudio.disabled, false);
  assert.equal(progressBox.style.display, 'none');

  // Hidden in Web Edition
  const webEnv = createMountedWorkbench({ transportKind: 'vite-static' });
  const webCard = webEnv.mount.querySelector('#blender-bridge-card');
  assert.equal(webCard.hasAttribute('hidden'), true);
});

test('Topbar AI Bridge button defaults OFF, fires toggle callback, updates status badge, and hides in Web Edition', () => {
  const toggledValues = [];
  const { mount, ui } = createMountedWorkbench({
    onToggleAiBridge: (next) => {
      toggledValues.push(next);
    },
  });

  const btn = mount.querySelector('#btn-ai-bridge');
  assert.ok(btn, 'Topbar #btn-ai-bridge button should exist in desktop mode');
  assert.equal(btn.hasAttribute('hidden'), false);
  assert.equal(btn.getAttribute('aria-pressed'), 'false');
  assert.equal(btn.textContent.trim(), 'AI Bridge: OFF');

  btn.click();
  assert.deepEqual(toggledValues, [true]);

  ui.setAiBridgeBadge({ enabled: true, connected: false });
  assert.equal(btn.getAttribute('aria-pressed'), 'true');
  assert.equal(btn.textContent.trim(), 'AI Bridge: Connecting');
  assert.ok(btn.className.includes('active'));

  ui.setAiBridgeBadge({ enabled: true, connected: true });
  assert.equal(btn.textContent.trim(), 'AI Bridge: ON');
  assert.ok(btn.className.includes('connected'));

  ui.setAiBridgeBadge({ enabled: true, connected: true, activeTool: 'apply_view' });
  assert.equal(btn.textContent.trim(), 'AI: apply_view');
  assert.ok(btn.className.includes('busy'));

  btn.click();
  assert.deepEqual(toggledValues, [true, false]);

  ui.setAiBridgeBadge({ enabled: false, connected: false });
  assert.equal(btn.getAttribute('aria-pressed'), 'false');
  assert.equal(btn.textContent.trim(), 'AI Bridge: OFF');

  const webEnv = createMountedWorkbench({ transportKind: 'vite-static' });
  const webBtn = webEnv.mount.querySelector('#btn-ai-bridge');
  assert.ok(webBtn);
  assert.equal(webBtn.hasAttribute('hidden'), true);
});

test('Tab 1 redocking comparison bar, dual-color legend, crystal RMSD display, and Crystal Overlay toggle work end-to-end', () => {
  const overlayToggles = [];
  const { mount, ui, events } = createMountedWorkbench({
    onToggleCrystalOverlay: (visible) => {
      overlayToggles.push(visible);
    },
  });

  const redockBar = mount.querySelector('#dock-redock-bar');
  const redockRmsdBadge = mount.querySelector('#dock-redock-rmsd');
  const btnToggleOverlay = mount.querySelector('#btn-toggle-crystal-overlay');
  const btnAnalyzeOverlay = mount.querySelector('#btn-analyze-crystal-overlay');
  const analyzeBadge = mount.querySelector('#analyze-pose-badge');
  const legendEl = mount.querySelector('#molstar-legend');

  assert.ok(redockBar);
  assert.equal(redockBar.style.display, 'none');
  assert.equal(btnAnalyzeOverlay.style.display, 'none');

  // 1. Redocking result displays Crystal Ref + Redocked #1 + RMSD 0.58 A across Tab 1, Tab 2, and Legend
  ui.setDockingResult({
    run_id: 42,
    complex_id: '2HYY',
    ligand_id: null,
    is_redocking: true,
    crystal_ligand_res: 'STI',
    best_crystal_rmsd_angstrom: 0.58,
    engine_mode: 'vina:vina',
    binary_version: 'AutoDock Vina v1.2.7',
    compute_backend: 'cpu (8 Vina threads)',
    poses: [
      {
        pose_id: 1,
        source_engine: 'vina',
        affinity_kcal: -11.4,
        native_score: -11.4,
        rmsd_lb: 0.0,
        rmsd_ub: 0.0,
        crystal_rmsd_angstrom: 0.58,
        crystal_rmsd_raw_angstrom: 1.42,
        ligand_efficiency: 0.308,
        hbond_count: 5,
      },
      {
        pose_id: 2,
        source_engine: 'vina',
        affinity_kcal: -10.1,
        native_score: -10.1,
        rmsd_lb: 2.3,
        rmsd_ub: 3.1,
        crystal_rmsd_angstrom: 2.65,
        crystal_rmsd_raw_angstrom: 2.9,
        ligand_efficiency: 0.273,
        hbond_count: 3,
      },
    ],
  });

  assert.equal(redockBar.style.display, 'flex');
  assert.equal(btnAnalyzeOverlay.style.display, 'inline-flex');
  assert.equal(mount.querySelector('#dock-redock-crystal-label').textContent, 'Crystal STI');
  assert.equal(mount.querySelector('#dock-redock-pose-label').textContent, 'Redocked #1');
  assert.equal(redockRmsdBadge.textContent, 'RMSD 0.58 Å');
  assert.equal(redockRmsdBadge.className, 'kite-badge ok');
  assert.match(mount.querySelector('#dock-poses-tbody').innerHTML, /0\.58 Å/);
  assert.match(mount.querySelector('#dock-pose-breakdown').innerHTML, /Crystal RMSD.*0\.58 Å/);
  assert.match(analyzeBadge.textContent, /Pose #1 .*RMSD 0\.58 Å/);
  assert.match(legendEl.innerHTML, /#d97706/);
  assert.match(legendEl.innerHTML, /#10b981/);
  assert.match(legendEl.innerHTML, /Crystal STI/);
  assert.match(legendEl.innerHTML, /Redocked #1/);
  assert.match(legendEl.innerHTML, /RMSD 0\.58 Å/);

  // 2. Selecting Pose #2 updates RMSD badge and pose breakdown
  const pose2Row = mount.querySelector('tr[data-pose-id="2"]');
  pose2Row.click();
  assert.equal(events.selectedPoses.length, 1);
  assert.equal(redockRmsdBadge.textContent, 'RMSD 2.65 Å');
  assert.equal(redockRmsdBadge.className, 'kite-badge accent');
  assert.equal(mount.querySelector('#dock-redock-pose-label').textContent, 'Redocked #2');
  assert.match(analyzeBadge.textContent, /Pose #2 .*RMSD 2\.65 Å/);

  // 3. Toggling Crystal Overlay independently hides Crystal STI while keeping Redocked #2 visible
  btnToggleOverlay.click();
  assert.deepEqual(overlayToggles, [false]);
  assert.equal(btnToggleOverlay.getAttribute('aria-pressed'), 'false');
  assert.equal(btnAnalyzeOverlay.getAttribute('aria-pressed'), 'false');
  assert.doesNotMatch(legendEl.innerHTML, /#d97706/);
  assert.doesNotMatch(legendEl.innerHTML, /Crystal STI/);
  assert.match(legendEl.innerHTML, /#10b981/);
  assert.match(legendEl.innerHTML, /Redocked #2/);

  btnAnalyzeOverlay.click();
  assert.deepEqual(overlayToggles, [false, true]);
  assert.equal(btnToggleOverlay.getAttribute('aria-pressed'), 'true');
  assert.match(legendEl.innerHTML, /#d97706/);
  assert.match(legendEl.innerHTML, /Crystal STI/);
  assert.match(legendEl.innerHTML, /#10b981/);

  // 4. External library ligand docking hides redocking bar and falls back to rmsd_lb
  ui.setDockingResult({
    run_id: 43,
    complex_id: '2HYY',
    ligand_id: 'lig_01',
    is_redocking: false,
    engine_mode: 'vina:vina',
    poses: [
      {
        pose_id: 1,
        source_engine: 'vina',
        affinity_kcal: -8.5,
        rmsd_lb: 0.0,
        rmsd_ub: 0.0,
        ligand_efficiency: 0.28,
        hbond_count: 2,
      },
    ],
  });
  assert.equal(redockBar.style.display, 'none');
  assert.equal(btnAnalyzeOverlay.style.display, 'none');
  assert.doesNotMatch(mount.querySelector('#dock-poses-tbody').textContent, /0\.58 Å/);
  assert.doesNotMatch(legendEl.innerHTML, /Crystal STI/);
});

test('Tab 2 & Tab 3 independent Crystal vs Redocked ligand controls, styling, and Analysis Target work end-to-end', () => {
  const repChanges = [];
  const sceneChanges = [];
  const targetSelections = [];
  const { mount, ui } = createMountedWorkbench({
    onRepresentationChange: (reps) => repChanges.push(reps),
    onSceneAppearanceChange: (app) => sceneChanges.push(app),
    onSelectAnalyzeLigandTarget: (target) => targetSelections.push(target),
  });

  assert.equal(mount.querySelector('#comp-mat-badge').textContent, '7 layers');
  assert.equal(mount.querySelector('#analyze-ligand-target-bar').style.display, 'none');
  assert.equal(mount.querySelector('#rep-crystal-ligand').style.display, 'none');
  assert.equal(mount.querySelector('#analyze-crystal-appearance').style.display, 'none');

  ui.setDockingResult({
    run_id: 77,
    complex_id: '2HYY',
    ligand_id: null,
    is_redocking: true,
    crystal_ligand_res: 'STI',
    best_crystal_rmsd_angstrom: 0.45,
    poses: [
      {
        pose_id: 1,
        source_engine: 'vina',
        affinity_kcal: -10.5,
        crystal_rmsd_angstrom: 0.45,
        hbond_count: 6,
      },
    ],
  });

  assert.equal(mount.querySelector('#analyze-ligand-target-bar').style.display, 'flex');
  assert.equal(mount.querySelector('#rep-crystal-ligand').style.display, 'inline-flex');
  assert.equal(mount.querySelector('#analyze-crystal-appearance').style.display, 'block');
  assert.equal(mount.querySelector('#rep-ligand').textContent, 'Redocked Ligand');
  assert.equal(mount.querySelector('#btn-analyze-target-crystal').textContent, 'Crystal STI');

  // Toggle Redocked Ligand OFF -> Crystal Ligand remains ON
  mount.querySelector('#rep-ligand').click();
  assert.equal(repChanges.at(-1).ligand, false);
  assert.equal(repChanges.at(-1).crystalLigand, true);

  // Customize Redocked Ligand texture/color independently
  const ligMatSel = mount.querySelector('#analyze-ligand-material');
  ligMatSel.value = 'polished-metal';
  ligMatSel.dispatchEvent('change');
  const ligColMode = mount.querySelector('#analyze-ligand-colormode');
  ligColMode.value = 'uniform';
  ligColMode.dispatchEvent('change');
  const ligColInp = mount.querySelector('#analyze-ligand-color');
  ligColInp.value = '#2563eb';
  ligColInp.dispatchEvent('input');

  assert.equal(sceneChanges.at(-1).components.ligand.material, 'polished-metal');
  assert.equal(sceneChanges.at(-1).components.ligand.colorMode, 'uniform');
  assert.equal(sceneChanges.at(-1).components.ligand.color, '#2563eb');
  assert.equal(mount.querySelector('#dock-pose-color').value, '#2563eb');
  assert.equal(sceneChanges.at(-1).components.crystalLigand.color, '#d97706');

  // Customize Crystal Reference style/texture/color independently
  const crystStyleSel = mount.querySelector('#analyze-crystal-style');
  crystStyleSel.value = 'ball-and-stick';
  crystStyleSel.dispatchEvent('change');
  const crystMatSel = mount.querySelector('#analyze-crystal-material');
  crystMatSel.value = 'matte-clay';
  crystMatSel.dispatchEvent('change');
  const crystColMode = mount.querySelector('#analyze-crystal-colormode');
  crystColMode.value = 'cpk';
  crystColMode.dispatchEvent('change');
  const crystColInp = mount.querySelector('#analyze-crystal-color');
  crystColInp.value = '#f59e0b';
  crystColInp.dispatchEvent('input');

  const lastApp = sceneChanges.at(-1);
  assert.equal(lastApp.crystalLigandStyle, 'ball-and-stick');
  assert.equal(lastApp.components.crystalLigand.material, 'matte-clay');
  assert.equal(lastApp.components.crystalLigand.colorMode, 'cpk');
  assert.equal(lastApp.components.crystalLigand.color, '#f59e0b');
  assert.equal(mount.querySelector('#dock-crystal-color').value, '#f59e0b');
  assert.equal(mount.querySelector('[data-comp-mat="crystalLigand"]').value, 'matte-clay');

  // Tab 3 Tune crystalLigand syncs back to Tab 2 style dropdown
  mount.querySelector('[data-comp-tune="crystalLigand"]').click();
  assert.equal(mount.querySelector('#comp-tune-crystal-geom').style.display, 'block');
  const studioCrystStyle = mount.querySelector('#studio-crystal-ligand-style');
  studioCrystStyle.value = 'spacefill';
  studioCrystStyle.dispatchEvent('change');
  assert.equal(mount.querySelector('#analyze-crystal-style').value, 'spacefill');

  // Analysis Target switcher
  mount.querySelector('#btn-analyze-target-crystal').click();
  mount.querySelector('#btn-analyze-target-pose').click();
  assert.deepEqual(targetSelections, ['crystal', 'pose']);
});

test('main.js window.__KITE_STUDIO__ forwards dual Crystal Overlay options for redocking vs library ligands', async (t) => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const activeIntervals = [];

  const appMount = new MockElement('div');
  appMount.id = 'app';
  const poseCalls = [];
  const overlayToggleCalls = [];

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === '@kite-studio/ui/theme.css' ||
        specifier === '@kite-studio/viewer-molstar' ||
        specifier === '@kite-studio/studio-pathtracer'
      ) {
        return { shortCircuit: true, url: `kite-redock-mock:///${specifier}` };
      }
      if (specifier === '@kite-studio/bridge') {
        const bridgeUrl = new URL('../../bridge/src/index.js', import.meta.url).href;
        return { shortCircuit: true, url: `kite-redock-bridge:///${encodeURIComponent(bridgeUrl)}` };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-redock-mock:///@kite-studio/ui/theme.css') {
        return { shortCircuit: true, format: 'module', source: 'export default "";' };
      }
      if (url === 'kite-redock-mock:///@kite-studio/viewer-molstar') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export class MolstarViewer {
              async init() {}
              async loadPdbText() { return { ligandCentroid: [13, 22, 5.5] }; }
              async setGridBox() {}
              async applyPoseCoords(coords, centroid, topology, poseOptions) {
                globalThis.__KITE_REDOCK_POSE_CALLS__.push({ coords, centroid, topology, poseOptions });
                return true;
              }
              async setShowCrystalReference(v) {
                globalThis.__KITE_REDOCK_TOGGLE_CALLS__.push(v);
                return true;
              }
              async setRepresentations() {}
              async applySceneAppearance() {}
              async setLigandSurfaceMesh() { return true; }
              async clearLigandSurfaceMesh() { return true; }
              setResidueLabels() { return 0; }
              focusLigand() { return true; }
              focusResidue() { return true; }
              highlightResidue() { return true; }
              clearHighlight() {}
              focusAtoms() { return true; }
              setMeasurementMode() {}
              setCallbacks() {}
              setMeasurements() {}
              resize() {}
              getStats() { return { fps: 60 }; }
            }
          `,
        };
      }
      if (url === 'kite-redock-mock:///@kite-studio/studio-pathtracer') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_BLENDER_REEXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'Human ABL1 Kinase + Imatinib (2HYY)', ligandRes: 'STI' },
            };
            export const PRESET_DEFINITIONS = [{ id: 'active-scene', label: '0. Active Scene' }];
            export class StudioEngine {
              async init() {}
              async setComplexFromPdb() {}
              async setSceneAppearance() {}
              async setPreset() {}
              async setLigandPoseStatic() {}
              async setShowCrystalReference() {}
              setOverlayLabels() {}
              setLabelLayer() {}
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              async applyCameraSnapshot(s) { return s; }
              resize() {}
              getState() { return { stage: 'standby', complete: false }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-redock-bridge:///')) {
        const realHref = decodeURIComponent(url.slice('kite-redock-bridge:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realHref)};
            export * from ${JSON.stringify(realHref)};
            export function createKiteBridge(options) {
              const b = realBridge.createKiteBridge(options);
              b.runDockingJob = async (spec) => {
                const isRedock = !spec.ligand_id;
                return {
                  run_id: isRedock ? 11 : 12,
                  complex_id: spec.complex_id,
                  ligand_id: spec.ligand_id ?? null,
                  is_redocking: isRedock,
                  crystal_ligand_res: isRedock ? 'STI' : null,
                  best_crystal_rmsd_angstrom: isRedock ? 0.64 : null,
                  engine_mode: 'vina:vina',
                  pipeline: spec.pipeline,
                  grid_box: spec.grid_box,
                  ligand_centroid: [14.2514, 15.2825, 17.6323],
                  poses: [{
                    pose_id: 1,
                    source_engine: 'vina',
                    affinity_kcal: -10.8,
                    rmsd_lb: 0.0,
                    rmsd_ub: 0.0,
                    crystal_rmsd_angstrom: isRedock ? 0.64 : null,
                    crystal_rmsd_raw_angstrom: isRedock ? 1.52 : null,
                    ligand_efficiency: 0.29,
                    hbond_count: 4,
                    coords_centered: isRedock ? new Array(37 * 3).fill(0) : [0, 0, 0, 1.4, 0, 0],
                  }],
                };
              };
              return b;
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  globalThis.__KITE_REDOCK_POSE_CALLS__ = poseCalls;
  globalThis.__KITE_REDOCK_TOGGLE_CALLS__ = overlayToggleCalls;
  globalThis.window = {
    location: { search: '', origin: 'http://localhost:5181' },
    crossOriginIsolated: false,
    addEventListener() {},
  };
  globalThis.document = {
    getElementById(id) {
      return id === 'app' ? appMount : null;
    },
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) clearInterval(id);
    globalThis.setInterval = prevSetInterval;
    delete globalThis.__KITE_REDOCK_POSE_CALLS__;
    delete globalThis.__KITE_REDOCK_TOGGLE_CALLS__;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  const mainUrl = `${new URL('../../../apps/shell-tauri/src/main.js', import.meta.url).href}?redockTest=1`;
  await import(mainUrl);

  const deadline = Date.now() + 5000;
  while (!globalThis.window.__KITE_STUDIO__ && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }

  const api = globalThis.window.__KITE_STUDIO__;
  assert.ok(api);

  // 1. Bound crystal redocking -> showCrystalReference=true + crystalRmsd=0.64 + auto-sticks
  assert.equal(appMount.querySelector('#dock-ligand-style-select').value, 'ball-and-stick');
  await api.runDocking({ pipeline: 'vina', ligand_id: null });
  assert.equal(poseCalls.length, 1);
  assert.equal(poseCalls[0].poseOptions.showCrystalReference, true);
  assert.equal(poseCalls[0].poseOptions.crystalRmsd, 0.64);
  assert.equal(appMount.querySelector('#dock-ligand-style-select').value, 'sticks');
  assert.match(appMount.querySelector('#molstar-pill').textContent, /RMSD 0\.64 Å/);

  // 2. Toggle overlay OFF -> ON, switch Analysis Target, and verify dual-ligand API
  await api.setCrystalOverlayVisible(false);
  await api.setCrystalOverlayVisible(true);
  assert.deepEqual(overlayToggleCalls, [false, true]);
  assert.ok(api.getSequence()?.selectable_atoms?.some((a) => a.source === 'crystal_ligand'));
  await api.setAnalyzeLigandTarget('crystal');
  assert.equal(api.getAnalyzeLigandTarget(), 'crystal');
  assert.equal(appMount.querySelector('#btn-analyze-target-crystal').classList.contains('active'), true);
  await api.setAnalyzeLigandTarget('pose');
  assert.equal(api.getAnalyzeLigandTarget(), 'pose');
  await api.setRepresentations({
    ligand: false,
    crystalLigand: true,
    crystalLigandStyle: 'spacefill',
    crystalLigandColor: '#2563eb',
    crystalLigandMaterial: 'polished-metal',
  });
  const dualApp = api.getSceneAppearance();
  assert.equal(dualApp.components.ligand.visible, false);
  assert.equal(dualApp.components.crystalLigand.visible, true);
  assert.equal(dualApp.crystalLigandStyle, 'spacefill');
  assert.equal(dualApp.components.crystalLigand.color, '#2563eb');
  assert.equal(dualApp.components.crystalLigand.material, 'polished-metal');
  assert.equal(appMount.querySelector('#analyze-crystal-style').value, 'spacefill');
  await api.setRepresentations({ ligand: true });

  // 3. External library ligand docking -> showCrystalReference=false + crystalRmsd=null
  const up = await api.uploadLigands([
    {
      filename: 'ext_lib.sdf',
      content: [
        'ExtLig',
        '  KITE',
        '',
        '  2  1  0  0  0  0  0  0  0  0999 V2000',
        '    0.0000    0.0000    0.0000 C   0  0  0  0  0  0  0  0  0  0  0  0',
        '    1.4000    0.0000    0.0000 O   0  0  0  0  0  0  0  0  0  0  0  0',
        '  1  2  1  0  0  0  0',
        'M  END',
        '$$$$',
      ].join('\n'),
    },
  ]);
  const extLigId = up.added[0].ligand_id;
  await api.runDocking({ pipeline: 'vina', ligand_id: extLigId });
  assert.equal(poseCalls.length, 2);
  assert.equal(poseCalls[1].poseOptions.showCrystalReference, false);
  assert.equal(poseCalls[1].poseOptions.crystalRmsd, null);
});

test('Tab 1 Apex+ preset, Boltz-2 Affinity controls, hybrid anchor badge, and 1-click rescore work', () => {
  let rescorePayload = null;
  const { mount, ui } = createMountedWorkbench({
    onRunApexRescore: (req) => {
      rescorePayload = req;
    },
  });

  ui.setDockingCapabilities({
    detected_cpu_cores: 16,
    resolved_kite_bin_path: 'C:\\tools\\kite.exe',
    binary_version: '1.0.0',
    supports_apex_plus: true,
    supports_boltz2_affinity: true,
    supports_universal_rescore: true,
    resolved_affinity_bin_path: 'C:\\tools\\kite_affinity.exe',
    affinity_binary_version: '2.0.0',
    discovered_binaries: [{ path: 'C:\\tools\\kite.exe', version: '1.0.0', source: 'path' }],
  });

  const tierText = mount.querySelector('#dock-tier-badges').textContent;
  assert.match(tierText, /Affinity GPU: 2\.0\.0/);
  assert.match(tierText, /Apex\+ \+ Boltz-2/);

  const apexPlusBtn = mount.querySelector('[data-dock-profile="apex_plus"]');
  assert.ok(apexPlusBtn);
  apexPlusBtn.click();

  assert.equal(mount.querySelector('#dock-affinity-enabled').checked, true);
  assert.match(mount.querySelector('#dock-active-generators').textContent, /kite2/);

  const msaSel = mount.querySelector('#dock-affinity-msa-mode');
  msaSel.value = 'auto_mmseqs2';
  msaSel.dispatchEvent('change');
  assert.equal(mount.querySelector('#dock-affinity-msa-network-warn').style.display, 'block');

  msaSel.value = 'local_a3m';
  msaSel.dispatchEvent('change');
  assert.equal(mount.querySelector('#dock-affinity-a3m-row').style.display, 'block');

  const cfg = ui.getDockingConfig();
  assert.equal(cfg.profile, 'apex_plus');
  assert.equal(cfg.affinity.enabled, true);
  assert.equal(cfg.affinity.msa_mode, 'local_a3m');

  ui.setDockingResult({
    run_id: 7,
    complex_id: '2HYY',
    engine_mode: 'kite-apex+:hybrid',
    hybrid_extra_pose_count: 1,
    boltz2_affinity: {
      affinity_mode: 'hybrid',
      gpu_device: 'cuda:0',
      n_poses_scored: 11,
      msa_source: 'query_only',
      hybrid_s_rank: 0.912,
      hybrid_pk: 8.65,
      best_p_bind: 0.94,
      warnings: [],
    },
    poses: [
      ...Array.from({ length: 10 }, (_, idx) => ({
        pose_id: idx + 1,
        source_engine: 'KITE3',
        cnn_score: 0.9 - idx * 0.02,
        cnn_affinity_pk: 8.1,
        native_score: -10.2,
        affinity_kcal: -10.2,
        rmsd_lb: idx * 0.4,
        hbond_count: 3,
        coords_centered: [0, 0, 0],
        origin: 'exported_top_n',
      })),
      {
        pose_id: 11,
        source_engine: 'KITE2',
        cnn_score: 0.85,
        cnn_affinity_pk: 8.65,
        native_score: -11.4,
        affinity_kcal: -11.4,
        rmsd_lb: 2.1,
        hbond_count: 4,
        coords_centered: [0, 0, 0],
        origin: 'appended_hybrid_candidate',
        boltz2_affinity: {
          affinity_rank: 1,
          input_pose_rank: 11,
          s_rank: 0.912,
          y_hat_log10_um: -2.65,
          est_pk: 8.65,
          p_bind: 0.94,
          in_anchor_basin: true,
        },
      },
    ],
  });

  assert.equal(mount.querySelector('#dock-poses-badge').textContent, '10 poses + 1 hybrid anchor');
  assert.match(mount.querySelector('#dock-boltz2-summary').textContent, /Hybrid pK/);
  assert.match(mount.querySelector('#dock-boltz2-summary').textContent, /8\.650/);

  const rescoreBtn = mount.querySelector('#btn-dock-boltz2-rescore');
  assert.equal(rescoreBtn.disabled, false);
  rescoreBtn.click();
  assert.ok(rescorePayload?.affinity?.enabled);
});

test('Tab 1 Stage B Rescore Top-N, Affinity CSV export, and Tab 2 Comparative Pose & IFP Explorer work', async () => {
  let topNReq = null;
  let affinityCsvClicked = 0;
  const focused = [];
  const { mount, ui } = createMountedWorkbench({
    onRunBatchRescoreTop: (req) => {
      topNReq = req;
    },
    onExportBatchAffinityCsv: () => {
      affinityCsvClicked += 1;
    },
    onSelectSequenceResidue: (res) => {
      focused.push(res);
    },
  });

  ui.setBatchReport({
    batch_id: 'batch_stage_b',
    complex_id: '2HYY',
    status: 'completed',
    total_ligands: 1,
    completed_ligands: 1,
    failed_ligands: 0,
    boltz2_affinity_enabled: true,
    results: [
      {
        rank: 1,
        ligand_id: 'lig_1',
        ligand_name: 'STI',
        status: 'completed',
        best_cnn_score: 0.92,
        best_cnn_affinity_pk: 8.2,
        best_affinity_kcal: -11.1,
        best_source_engine: 'KITE3',
        boltz2_affinity_rank: 1,
        boltz2_hybrid_pk: 8.75,
      },
    ],
  });

  mount.querySelector('#batch-rescore-top-n').value = '5';
  mount.querySelector('#btn-batch-rescore-top').click();
  assert.equal(topNReq.batch_id, 'batch_stage_b');
  assert.equal(topNReq.top_n_ligands, 5);
  assert.equal(topNReq.affinity.enabled, true);

  mount.querySelector('#btn-export-affinity-csv').click();
  assert.equal(affinityCsvClicked, 1);
  assert.match(mount.querySelector('#batch-results-tbody').textContent, /B2 8\.75/);

  ui.setPoseComparisonReport({
    complex_id: '2HYY',
    run_id: 7,
    cutoff_schema: 'kite-ifp-v2',
    candidates: [
      {
        candidate_index: 0,
        label: 'Crystal Reference',
        roles: ['crystal_reference'],
        is_crystal: true,
        source_engine: 'Crystal',
        crystal_rmsd_angstrom: 0,
        total_contacts: 3,
      },
      {
        candidate_index: 1,
        label: 'CNN Top-1',
        roles: ['cnn_top1', 'boltz2_top1'],
        pose_id: 1,
        is_crystal: false,
        source_engine: 'KITE3',
        crystal_rmsd_angstrom: 0.58,
        cnn_score: 0.93,
        est_pk: 8.75,
        total_contacts: 3,
      },
    ],
    pairwise: [
      { cand_a: 0, cand_b: 0, sym_rmsd_angstrom: 0, ifp_tanimoto: 1, shared_contacts: 2, unique_a: 0, unique_b: 0 },
      { cand_a: 0, cand_b: 1, sym_rmsd_angstrom: 0.58, ifp_tanimoto: 1, shared_contacts: 2, unique_a: 0, unique_b: 0 },
      { cand_a: 1, cand_b: 0, sym_rmsd_angstrom: 0.58, ifp_tanimoto: 1, shared_contacts: 2, unique_a: 0, unique_b: 0 },
      { cand_a: 1, cand_b: 1, sym_rmsd_angstrom: 0, ifp_tanimoto: 1, shared_contacts: 2, unique_a: 0, unique_b: 0 },
    ],
    residue_matrix: [
      {
        chain: 'A',
        res_seq: 25,
        ins_code: ' ',
        res_name: 'ASP',
        cells: [['HydrogenBond'], ['HydrogenBond']],
        is_conserved: true,
      },
    ],
  });

  assert.match(mount.querySelector('#pose-compare-schema-badge').textContent, /kite-ifp-v2 · 2 poses/);
  assert.match(mount.querySelector('#pose-compare-pairwise-table').textContent, /0\.58Å \/ 1\.00/);
  const row = mount.querySelector('.kite-ifp-row');
  assert.ok(row);
  row.click();
  assert.deepEqual(focused, [{ chain: 'A', res_seq: 25 }]);
});

test('main.js openMdSession open-then-close preserves prior MD session if opening fails and exposes comparePoses', async (t) => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const activeIntervals = [];

  const appMount = new MockElement('div');
  appMount.id = 'app';
  const closed = [];
  let openAttempts = 0;

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (
        specifier === '@kite-studio/ui/theme.css' ||
        specifier === '@kite-studio/viewer-molstar' ||
        specifier === '@kite-studio/studio-pathtracer'
      ) {
        return { shortCircuit: true, url: `kite-mdcmp-mock:///${specifier}` };
      }
      if (specifier === '@kite-studio/bridge') {
        const bridgeUrl = new URL('../../bridge/src/index.js', import.meta.url).href;
        return { shortCircuit: true, url: `kite-mdcmp-bridge:///${encodeURIComponent(bridgeUrl)}` };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-mdcmp-mock:///@kite-studio/ui/theme.css') {
        return { shortCircuit: true, format: 'module', source: 'export default "";' };
      }
      if (url === 'kite-mdcmp-mock:///@kite-studio/viewer-molstar') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            export class MolstarViewer {
              async init() {}
              async loadPdbText() { return { ligandCentroid: [13, 22, 5.5] }; }
              async loadMdTopologyPdb(_pdb, meta) {
                return { complexId: meta?.complexId || 'MD', mdActive: true, atomCount: meta?.atomCount || 1 };
              }
              async applyMdFrame() { return true; }
              async setGridBox() {}
              async applyPoseCoords() { return true; }
              async setShowCrystalReference() { return true; }
              async setRepresentations() {}
              async applySceneAppearance() {}
              async setLigandSurfaceMesh() { return true; }
              async clearLigandSurfaceMesh() { return true; }
              setResidueLabels() { return 0; }
              focusLigand() { return true; }
              focusResidue() { return true; }
              highlightResidue() { return true; }
              clearHighlight() {}
              focusAtoms() { return true; }
              setMeasurementMode() {}
              setCallbacks() {}
              setMeasurements() {}
              resize() {}
              getStats() { return { fps: 60 }; }
            }
          `,
        };
      }
      if (url === 'kite-mdcmp-mock:///@kite-studio/studio-pathtracer') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_BLENDER_REEXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'Human ABL1 Kinase + Imatinib (2HYY)', ligandRes: 'STI' },
            };
            export const PRESET_DEFINITIONS = [{ id: 'active-scene', label: '0. Active Scene' }];
            export class StudioEngine {
              async init() {}
              async setComplexFromPdb() {}
              async setSceneAppearance() {}
              async setPreset() {}
              async setLigandPoseStatic() {}
              async setShowCrystalReference() {}
              setOverlayLabels() {}
              setLabelLayer() {}
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              async applyCameraSnapshot(s) { return s; }
              resize() {}
              getState() { return { stage: 'standby', complete: false }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-mdcmp-bridge:///')) {
        const realHref = decodeURIComponent(url.slice('kite-mdcmp-bridge:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realHref)};
            export * from ${JSON.stringify(realHref)};
            export function createKiteBridge(options) {
              const b = realBridge.createKiteBridge(options);
              b.transport.openMdSession = async (req) => {
                globalThis.__KITE_MDCMP_STATE__.attempts += 1;
                if (globalThis.__KITE_MDCMP_STATE__.attempts === 1) {
                  return { session_id: 'md_first', topology_path: req.topology_path, frame_count: 2, atom_count: 1, dt_ps: 10 };
                }
                throw new Error('bad xtc');
              };
              b.transport.closeMdSession = async (sid) => {
                globalThis.__KITE_MDCMP_STATE__.closed.push(sid);
                return true;
              };
              b.transport.getMdTopologyPdb = async () => 'ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00 20.00           C\\nEND\\n';
              b.transport.getMdFrame = async () => ({ coords: new Float32Array([0, 0, 0]), timePs: 0, rmsdAngstrom: 0, rgAngstrom: 0 });
              return b;
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  globalThis.__KITE_MDCMP_STATE__ = { attempts: 0, closed };
  globalThis.window = {
    location: { search: '', origin: 'http://localhost:5181' },
    crossOriginIsolated: false,
    addEventListener() {},
  };
  globalThis.document = {
    getElementById(id) {
      return id === 'app' ? appMount : null;
    },
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) clearInterval(id);
    globalThis.setInterval = prevSetInterval;
    delete globalThis.__KITE_MDCMP_STATE__;
    if (prevWindow === undefined) delete globalThis.window;
    else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document;
    else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame;
    else globalThis.requestAnimationFrame = prevRaf;
  });

  const mainUrl = `${new URL('../../../apps/shell-tauri/src/main.js', import.meta.url).href}?mdCmpTest=1`;
  await import(mainUrl);

  const deadline = Date.now() + 5000;
  while (!globalThis.window.__KITE_STUDIO__ && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }

  const api = globalThis.window.__KITE_STUDIO__;
  assert.ok(api);

  await api.openMdSession({ topology_path: 'ok.gro' });
  assert.equal(api.getMdSession().session_id, 'md_first');

  await assert.rejects(() => api.openMdSession({ topology_path: 'broken.gro' }), /bad xtc/);
  assert.deepEqual(closed, [], 'Old MD session must NOT be closed if opening the new one fails');
  assert.equal(api.getMdSession().session_id, 'md_first');

  const cmp = await api.comparePoses();
  assert.equal(cmp.cutoff_schema, 'kite-ifp-v2');
  assert.equal(api.getPoseComparisonReport().complex_id, '2HYY');
  assert.match(appMount.querySelector('#pose-compare-schema-badge').textContent, /kite-ifp-v2 · 1 poses/);
});

test('createAffinityController prevents batch string run_id, run leakage on poses_file, and supports revisionGuard invalidation', async () => {
  const calls = [];
  let activeDockRes = {
    run_id: 'batch_0001_deadbeef',
    batch_id: 'batch_0001_deadbeef',
    ligand_id: 'lig_1',
    poses: [
      { pose_id: 1, source_engine: 'vina', coords_centered: [1, 2, 3, 4, 5, 6] },
      { pose_id: 2, source_engine: 'vina', coords_centered: [2, 3, 4, 5, 6, 7] },
    ],
  };
  let activeLigId = 'lig_1';
  const ctl = createAffinityController({
    bridge: {
      async runApexRescore(req) { calls.push({ kind: 'rescore', req }); return { ok: true }; },
      async runBatchRescoreTop(req) { calls.push({ kind: 'batch_rescore', req }); return { ok: true }; },
      async comparePoses(req) { calls.push({ kind: 'compare', req }); return { ok: true }; },
    },
    getComplexId: () => '2HYY',
    getDockingConfig: () => ({ affinity: { mode: 'hybrid' }, execution: { kite_bin_path: 'C:\\kite\\kite.exe' } }),
    getDockingResult: () => activeDockRes,
    getBatchId: () => 'batch_0001_deadbeef',
    getActiveLigandId: () => activeLigId,
  });

  await ctl.comparePoses();
  assert.equal(calls[0].req.run_id, null);
  assert.equal(calls[0].req.ligand_id, 'lig_1');
  assert.equal(calls[0].req.candidates.length, 2);
  assert.equal(calls[0].req.candidates[0].role, 'Top-1');

  activeDockRes = { run_id: 99, ligand_id: null, poses: [] };
  await ctl.runApexRescore({ poses_file: { filename: 'u.sdf', content: 'SDF' } });
  assert.equal(calls[1].req.run_id, null);
  assert.equal(calls[1].req.ligand_id, null);
  assert.ok(calls[1].req.poses_file);

  const guard = createRevisionGuard();
  const r1 = guard.next();
  assert.equal(guard.isCurrent(r1), true);
  guard.invalidate();
  assert.equal(guard.isCurrent(r1), false);
});

test('Faz 4.1 UI renders .kiteproj controls, RunManifest SHA-256 digests, drift warnings, and desktopOnly gating', async () => {
  const desktopMount = new MockElement('div');
  const events = { save: [], open: [], auditRequests: 0 };

  const desktopUi = createWorkbenchUI({
    mount: desktopMount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
    onSaveProject: (opts) => events.save.push(opts),
    onOpenProject: (file) => events.open.push(file),
    onRequestProjectAudit: () => {
      events.auditRequests += 1;
    },
  });

  const toolbarDesktop = desktopMount.querySelector('.kite-project-toolbar');
  const modalDesktop = desktopMount.querySelector('#project-audit-modal');
  assert.ok(toolbarDesktop);
  assert.equal(toolbarDesktop.hasAttribute('hidden'), false);
  assert.equal(modalDesktop.style.display, 'none');

  // Topbar Audit button opens modal and fires audit callback
  desktopMount.querySelector('#btn-project-audit').click();
  assert.equal(events.auditRequests, 1);
  assert.equal(modalDesktop.style.display, 'flex');

  // Updating form fields feeds onSaveProject callback
  desktopMount.querySelector('#project-title-input').value = '2HYY Apex+ Bundle';
  desktopMount.querySelector('#project-notes-input').value = 'Validated seed 42';
  desktopMount.querySelector('#project-md-policy').value = 'external_ref_only';
  desktopMount.querySelector('#btn-modal-save-project').click();
  assert.deepEqual(events.save, [
    {
      title: '2HYY Apex+ Bundle',
      notes: 'Validated seed 42',
      md_trajectory_policy: 'external_ref_only',
    },
  ]);

  // Desktop Open button delegates to native picker (null)
  desktopMount.querySelector('#btn-open-project').click();
  assert.deepEqual(events.open, [null]);

  // Populate full RunManifest + ProjectIntegrityReport with drift warnings
  desktopUi.setProjectAuditSnapshot({
    active_project: {
      project_id: 'proj_test_01',
      title: '2HYY Apex+ Bundle',
      schema_version: 'kiteproj-v1',
      manifest_sha256: 'a1'.repeat(32),
      blobs: [{ sha256: 'b2'.repeat(32), bytes: 4096, kind: 'receptor' }],
    },
    integrity: {
      verified: true,
      manifest_sha256_ok: true,
      verified_blob_count: 1,
      tampered_blobs: [],
      fixture_drift_warnings: [],
      binary_drift_warnings: ['Run #3 docking binary SHA-256 differs from current host.'],
      missing_external_trajectories: ['traj.xtc not found locally; loaded detached cached report.'],
    },
    run_manifests: [
      {
        run_id: 3,
        complex_id: '2HYY',
        ligand_id: 'STI',
        pipeline: 'dock',
        profile: 'apex_plus',
        effective_seed: 42,
        reproducibility_grade: 'gpu_stochastic_seeded',
        receptor_sha256: 'c3'.repeat(32),
        ligand_sha256: 'd4'.repeat(32),
        prep_sha256: 'e5'.repeat(32),
        grid_box_sha256: 'f6'.repeat(32),
        output_poses_sha256: '07'.repeat(32),
        binaries: [
          {
            role: 'docking',
            binary_path: 'C:\\kite\\kite.exe',
            binary_version: 'kite3-1.0.0',
            sha256: '88'.repeat(32),
            host_os: 'windows',
            host_arch: 'x86_64',
            gpu_device: 'RTX 4070',
          },
        ],
      },
    ],
    uploaded_receptors: 1,
    ligands: 2,
    batch_reports: 1,
    md_sessions: 1,
    provenance_entries: 4,
  });

  assert.equal(
    desktopMount.querySelector('#project-integrity-badge').textContent,
    'Verified (Drift Warnings)'
  );
  assert.match(desktopMount.querySelector('#project-integrity-body').textContent, /Host Binary Drift/);
  assert.match(
    desktopMount.querySelector('#project-integrity-body').textContent,
    /Detached External MD Trajectories/
  );
  assert.match(
    desktopMount.querySelector('#project-run-manifests-list').textContent,
    /GPU Stochastic Seeded/
  );
  assert.match(
    desktopMount.querySelector('#project-run-manifests-list').textContent,
    /c3c3c3c3c3c3/
  );
  assert.match(
    desktopMount.querySelector('#project-run-manifests-list').textContent,
    /RTX 4070/
  );

  desktopMount.querySelector('#btn-close-project-modal').click();
  assert.equal(modalDesktop.style.display, 'none');

  // Web Edition hides desktopOnly .kiteproj controls & modal
  const webMount = new MockElement('div');
  createWorkbenchUI({
    mount: webMount,
    complexes: [{ id: '2HYY', title: '2HYY' }],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'docking',
    transportKind: 'vite-static',
  });
  assert.equal(webMount.querySelector('.kite-project-toolbar').hasAttribute('hidden'), true);
  assert.equal(webMount.querySelector('#project-audit-modal').hasAttribute('hidden'), true);
});

test('Tab 5 Affinity workbench panel, 4-mode workflow switcher, benchmark dock KPIs, and pure-SVG charts', () => {
  const mount = new MockElement('div');
  const apexPlusPayloads = [];
  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
    onTab5RunApexPlus: (payload) => apexPlusPayloads.push(payload),
  });

  const tabBtn = mount.querySelector('#tab-btn-affinity');
  const panelAff = mount.querySelector('#panel-affinity');
  const dockEl = mount.querySelector('#affinity-workbench-dock');
  const paneMolstar = mount.querySelector('#pane-molstar');
  assert.ok(tabBtn);
  assert.ok(panelAff);
  assert.ok(dockEl);
  assert.ok(mount.querySelector('#aff5-gpu-card'));
  assert.ok(mount.querySelector('#aff5-mode-card'));
  assert.ok(mount.querySelector('#aff5-validation-card'));

  ui.setActiveTab('affinity');
  assert.equal(tabBtn.classList.contains('active'), true);
  assert.notEqual(panelAff.style.display, 'none');
  assert.notEqual(dockEl.style.display, 'none');
  assert.notEqual(paneMolstar.style.display, 'none');

  const subpaneIds = {
    universal_rescore: '#aff5-pane-universal_rescore',
    kite2_diffusion: '#aff5-pane-kite2_diffusion',
    external_docker: '#aff5-pane-external_docker',
    apex_plus: '#aff5-pane-apex_plus',
  };
  for (const mode of Object.keys(subpaneIds)) {
    ui.setTab5WorkflowMode(mode);
    for (const [k, sel] of Object.entries(subpaneIds)) {
      const pane = mount.querySelector(sel);
      assert.ok(pane, `missing ${sel}`);
      assert.equal(pane.style.display, k === mode ? 'block' : 'none');
    }
  }

  const sampleReport = {
    matched_count: 3,
    total_candidates: 3,
    total_experimental: 3,
    source_label: '5Q0D Sample',
    primary_method_id: 'hybrid_pk',
    methods: [
      {
        method_id: 'hybrid_pk',
        label: 'Boltz-2 Hybrid pK',
        higher_is_better: true,
        unit: 'pK',
        n_matched: 3,
        spearman_rho: 0.901,
        pearson_r: 0.923,
        kendall_tau_b: 0.851,
        rmse_pk: 0.342,
        mae_pk: 0.281,
        roc_auc: 0.947,
        ef_5_pct: 1.5,
        ef_10_pct: 1.2,
      },
      {
        method_id: 'cnn_affinity_pk',
        label: '3-CNN pK',
        higher_is_better: true,
        unit: 'pK',
        n_matched: 3,
        spearman_rho: 0.612,
        pearson_r: 0.644,
        kendall_tau_b: 0.5,
        rmse_pk: 0.88,
        mae_pk: 0.72,
        roc_auc: 0.78,
        ef_5_pct: 1.0,
        ef_10_pct: 1.0,
      },
    ],
    points: [
      {
        compound_id: 'LIG1',
        ligand_id: 'LIG1',
        run_id: 1,
        pose_id: 1,
        experimental_pk: 8.5,
        hybrid_pk: 8.2,
        cnn_affinity_pk: 7.4,
        hybrid_s_rank: 3.1,
        binder_probability: 0.94,
        head1: -2.1,
        head2: -2.3,
        prob1: 0.92,
        prob2: 0.96,
        rmsd_to_anchor_a: 1.2,
      },
      {
        compound_id: 'LIG2',
        ligand_id: 'LIG2',
        run_id: 2,
        pose_id: 1,
        experimental_pk: 7.2,
        hybrid_pk: 7.0,
        cnn_affinity_pk: 6.9,
        hybrid_s_rank: 1.4,
        binder_probability: 0.81,
        head1: -1.1,
        head2: -1.3,
        prob1: 0.79,
        prob2: 0.83,
        rmsd_to_anchor_a: 1.6,
      },
      {
        compound_id: 'LIG3',
        ligand_id: 'LIG3',
        run_id: 3,
        pose_id: 1,
        experimental_pk: 5.4,
        hybrid_pk: 5.7,
        cnn_affinity_pk: 6.2,
        hybrid_s_rank: -0.4,
        binder_probability: 0.35,
        head1: 0.5,
        head2: 0.7,
        prob1: 0.31,
        prob2: 0.39,
        rmsd_to_anchor_a: 2.8,
      },
    ],
  };

  ui.setTab5ValidationReport(sampleReport);
  assert.equal(mount.querySelector('#aff5-kpi-n').textContent, '3');
  assert.equal(mount.querySelector('#aff5-kpi-rho').textContent, '0.901');
  assert.equal(mount.querySelector('#aff5-kpi-r').textContent, '0.923');
  assert.equal(mount.querySelector('#aff5-kpi-rmse').textContent, '0.342');
  const rows = mount.querySelector('#aff5-telemetry-tbody').querySelectorAll('tr');
  assert.equal(rows.length, 3);

  const scatterSvg = renderAffinityScatterSvg(sampleReport);
  const compSvg = renderAffinityMethodComparisonSvg(sampleReport);
  const dualSvg = renderDualHeadBasinSvg(sampleReport.points);
  const sheetSvg = buildCombinedAffinitySvgSheet(sampleReport, sampleReport.points);

  assert.match(scatterSvg, /<svg[^>]*data-aff-chart="scatter"/);
  assert.match(compSvg, /<svg[^>]*data-aff-chart="comparison"/);
  assert.match(dualSvg, /<svg[^>]*data-aff-chart="dualhead"/);
  assert.match(sheetSvg, /<svg[^>]*width="1180"/);

  const profSel = mount.querySelector('#aff5-apex-profile');
  const genBadge = mount.querySelector('#aff5-active-generators');
  const runApexBtn = mount.querySelector('#btn-aff5-run-apex');
  assert.ok(profSel);
  assert.ok(genBadge);
  assert.ok(runApexBtn);

  profSel.value = 'hop';
  profSel.dispatchEvent('change');
  assert.equal(genBadge.textContent, 'kite_ga');
  runApexBtn.click();

  profSel.value = 'dock_native';
  profSel.dispatchEvent('change');
  assert.equal(genBadge.textContent, 'kite3 (physical)');
  runApexBtn.click();

  assert.equal(apexPlusPayloads.length, 2);
  assert.equal(apexPlusPayloads[0].pipeline, 'dock');
  assert.equal(apexPlusPayloads[0].profile, 'hop');
  assert.equal(apexPlusPayloads[1].pipeline, 'dock_native');
  assert.equal(apexPlusPayloads[1].profile, 'apex');

  const affProgressPanel = mount.querySelector('#aff5-progress-panel');
  const affProgressPct = mount.querySelector('#aff5-progress-pct');
  const affProgressFill = mount.querySelector('#aff5-progress-fill');
  const affProgressStage = mount.querySelector('#aff5-progress-stage');
  const affProgressSteps = mount.querySelector('#aff5-progress-steps');
  const affRunStatusBadge = mount.querySelector('#aff5-run-status-badge');

  ui.setTab5Busy(true, 'Starting KITE3 Native + Affinity...', { action: 'apex' });
  assert.equal(runApexBtn.disabled, true);
  assert.equal(affProgressPanel.style.display, 'block');
  assert.equal(affProgressPct.textContent, '0%');
  assert.match(runApexBtn.textContent, /^0% ·/);

  ui.setTab5Progress({ percent: 48, stage: 'QuickVina 2 and GNINA search', elapsed_ms: 4200 });
  assert.equal(affProgressPct.textContent, '48%');
  assert.equal(affProgressFill.style.width, '48%');
  assert.equal(affProgressStage.textContent, 'QuickVina 2 and GNINA search');
  assert.match(runApexBtn.textContent, /^48% · QuickVina 2 and GNINA/);
  assert.match(runApexBtn.textContent, /\(4\.2s\)$/);

  ui.setTab5Progress({
    percent: 86,
    stage: 'Running Boltz-2 GPU Affinity inference',
    elapsed_ms: 9800,
  });
  assert.equal(affProgressPct.textContent, '86%');
  assert.equal(affProgressSteps.querySelectorAll('.kite-dock-progress-step').length, 2);

  ui.setTab5Busy(false);
  assert.equal(runApexBtn.disabled, false);
  assert.equal(runApexBtn.textContent, 'Run KITE3 Native + Boltz-2 Affinity');
  assert.equal(affProgressPct.textContent, '100%');
  assert.match(affRunStatusBadge.textContent, /^Complete ·/);
});

test('Welcome overlay renders scientific docking pocket scene, empty complex placeholder, and leukemia/lysozyme sample launch', () => {
  const mount = new MockElement('div');
  const changed = [];
  const openedProjects = [];
  const openedUrls = [];
  const ui = createWorkbenchUI({
    mount,
    complexes: [
      { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' },
      { id: '3HTB', title: 'T4 Lysozyme L99A/M102Q (3HTB)' },
      { id: '4DFR', title: 'E. coli DHFR + Methotrexate (4DFR)' },
    ],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
    onComplexChange: (id) => changed.push(id),
    onOpenProject: () => openedProjects.push(true),
    onOpenExternalUrl: (url) => openedUrls.push(url),
  });

  const overlay = mount.querySelector('#kite-welcome-overlay');
  assert.ok(overlay);
  assert.equal(ui.isWelcomeVisible(), false);
  assert.equal(overlay.classList.contains('is-paused'), true);
  assert.deepEqual(
    ui.getWelcomeScenes().map((s) => s.id),
    ['antigravity']
  );
  assert.equal(ui.getWelcomeScene(), 'antigravity');
  assert.equal(overlay.querySelector('#kite-welcome-switcher'), null);
  assert.equal(overlay.querySelector('#kite-welcome-scene-caption'), null);
  assert.ok(overlay.querySelector('svg.ag-scene'));
  assert.ok(overlay.querySelector('svg .kite-svg-kite-group'));

  const artEl = mount.querySelector('#kite-welcome-art');
  const assertSceneSemantics = (markup, id) => {
    const styleMatch = markup.match(/<style>([\s\S]*?)<\/style>/);
    assert.ok(styleMatch, `${id} should include a <style> block`);
    assert.equal(/[<>]/.test(styleMatch[1]), false, `${id} <style> must not contain < or >`);
    for (const token of [
      'KITE3',
      'GNINA',
      'KITE-GA',
      'QVINA2',
      'Boltz-2',
      'pK',
      'kite-bridle-3pt',
      'data-bridle-targets="QVINA2,KITE3,GNINA"',
      'ABL1',
      'Met318',
      'Thr315',
      'Asp381',
      'Imatinib (STI)',
      'Dasatinib (1N1)',
      'Methotrexate (MTX)',
      'Erlotinib (AQ4)',
      'agx-s1-line',
      'agx-s2-bridle',
      'agx-s3-cnn',
      'agx-s4-stem',
      'agx-s5-tail',
      'agx-gate-2',
      'agx-cnn-leader',
    ]) {
      assert.ok(markup.includes(token), `${id} should render "${token}"`);
    }
    for (const excluded of [
      'PROPOFOL',
      'KETAMINE',
      'SILDENAFIL',
      'CODEINE',
    ]) {
      assert.equal(markup.includes(excluded), false, `${id} should exclude non-pocket token "${excluded}"`);
    }
    assert.equal(markup.includes('#141e2c'), false, `${id} should use light scientific vector artwork instead of dark #141e2c fill`);
  };
  for (const scene of WELCOME_SCENES) {
    assertSceneSemantics(scene.svg, scene.id);
    assert.ok(scene.svg.includes('kite-svg-kite-group'), `${scene.id} should preserve kite group hook`);
  }

  const communityCard = mount.querySelector('#kite-welcome-community');
  assert.ok(communityCard, 'welcome overlay should render community welcome note & validation card');
  assert.ok(communityCard.textContent.includes('Thank you for using KITE Studio'));
  assert.ok(communityCard.textContent.includes('under active development'));
  assert.ok(communityCard.textContent.includes('Acknowledgments'));
  assert.ok(communityCard.textContent.includes('co-authors'));
  assert.equal(overlay.textContent.includes('—'), false, 'welcome screen copy should avoid em dashes');
  const validationBox = mount.querySelector('#kite-welcome-validation');
  assert.ok(validationBox, 'welcome overlay should render collapsible module validation summary');
  assert.ok(validationBox.textContent.includes('MedChem 2D/3D'));
  assert.ok(validationBox.textContent.includes('Density Studio'));
  assert.ok(validationBox.textContent.includes('Discovery (Beta)'));
  const contributorsBar = mount.querySelector('#kite-welcome-contributors');
  assert.ok(contributorsBar && contributorsBar.textContent.includes('Zekeriya Düzgün'));
  const citationBox = mount.querySelector('#kite-welcome-citations');
  assert.ok(citationBox, 'welcome overlay should render collapsible module citation guide');
  assert.ok(citationBox.textContent.includes('10.26434/chemrxiv.15015297/v1'));
  assert.ok(!citationBox.textContent.includes('10.5281/zenodo.25691064'));
  assert.ok(citationBox.textContent.includes('Eberhardt'));
  assert.ok(citationBox.textContent.includes('KITE Apex / KITE3 / KITE-GA'));
  assert.ok(citationBox.textContent.includes('Trott & Olson'));
  assert.ok(citationBox.textContent.includes('Alhossary'));
  assert.ok(citationBox.textContent.includes('Koes'));
  assert.ok(citationBox.textContent.includes('McNutt'));
  assert.ok(citationBox.textContent.includes('Passaro'));
  assert.ok(citationBox.textContent.includes('Sehnal'));
  assert.ok(mount.querySelector('#btn-welcome-copy-bibtex'));
  const externalBtns = mount.querySelectorAll('[data-welcome-external-url]');
  assert.equal(externalBtns.length, 5);
  const expectedExternalUrls = [
    'https://github.com/zduzgun/KITE-STUDIO/issues',
    'https://github.com/zduzgun/KITE-STUDIO/blob/main/docs/08_SCIENTIFIC_VALIDATION_REPORT.md',
    'https://github.com/zduzgun/KITE-STUDIO/blob/main/CONTRIBUTING.md',
    'https://doi.org/10.26434/chemrxiv.15015297/v1',
    'https://github.com/zduzgun/KITE-STUDIO/blob/main/CITATION.cff',
  ];
  externalBtns.forEach((btn) => btn.click());
  assert.deepEqual(openedUrls, expectedExternalUrls);

  // Every clickable reference DOI link inside Citation Guide must trigger onOpenExternalUrl
  const refLinks = mount.querySelectorAll('[data-ref-external-url]');
  assert.ok(refLinks.length >= 25, `Expected >=25 clickable citation DOI links, got ${refLinks.length}`);
  const refBefore = openedUrls.length;
  refLinks[0].click();
  refLinks[2].click();
  assert.equal(openedUrls.length, refBefore + 2);
  assert.equal(openedUrls[refBefore], 'https://doi.org/10.26434/chemrxiv.15015297/v1');
  assert.equal(openedUrls[refBefore + 1], 'https://doi.org/10.1021/acs.jcim.1c00203');

  ui.setComplexOptions(
    [
      { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' },
      { id: '3HTB', title: 'T4 Lysozyme L99A/M102Q (3HTB)' },
      { id: '4DFR', title: 'E. coli DHFR + Methotrexate (4DFR)' },
    ],
    ''
  );
  const selectEl = mount.querySelector('#complex-select');
  assert.equal(selectEl.value, '');
  assert.equal(selectEl.children[0].value, '');

  ui.setWelcomeVisible(true);
  assert.equal(ui.isWelcomeVisible(), true);
  assert.equal(overlay.classList.contains('is-paused'), false);
  assert.equal(mount.querySelector('#prep-status-badge').textContent, 'Standby');
  assertSceneSemantics(artEl.innerHTML, 'antigravity-rendered');

  const welcomeSampleIds = mount
    .querySelectorAll('[data-welcome-sample]')
    .map((el) => el.getAttribute('data-welcome-sample'));
  assert.deepEqual(welcomeSampleIds, ['2HYY', '3HTB', '4DFR']);
  assert.ok(mount.querySelector('[data-welcome-sample="2HYY"]'));
  assert.ok(mount.querySelector('[data-welcome-sample="3HTB"]'));
  assert.ok(mount.querySelector('[data-welcome-sample="4DFR"]'));

  mount.querySelector('#btn-welcome-open-project').click();
  assert.equal(openedProjects.length, 1);

  mount.querySelector('[data-welcome-sample="2HYY"]').click();
  assert.deepEqual(changed, ['2HYY']);

  ui.setWelcomeVisible(false);
  assert.equal(ui.isWelcomeVisible(), false);
  assert.equal(overlay.classList.contains('is-paused'), true);
});

test('Tab 2 & Tab 3 View, Slice & Depth Fog cards and Side View HUD sync two-way', () => {
  const mapping = computeSideViewMapping(320, 180, {
    camDist: 42,
    nearOffset: -10,
    farOffset: 10,
    points: [
      [-8, 6],
      [0, 0],
      [12, -5],
    ],
  });
  const xNeg = mapping.zToX(-10);
  const xZero = mapping.zToX(0);
  const xPos = mapping.zToX(10);
  assert.ok(xNeg < xZero && xZero < xPos, 'zToX must map depth monotonically');
  assert.ok(Math.abs(mapping.xToZ(xNeg) - -10) < 1e-6);
  assert.ok(Math.abs(mapping.xToZ(xPos) - 10) < 1e-6);
  assert.ok(mapping.yToPy(6) < mapping.yToPy(0));

  const mount = new MockElement('div');
  let currentOptics = null;
  const opticsChanges = [];
  let autoPocketCount = 0;
  const sideViewToggles = [];

  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'analyze',
    transportKind: 'tauri-ipc',
    onViewOpticsChange: (nextVo) => {
      currentOptics = nextVo;
      opticsChanges.push(nextVo);
      ui.setViewOptics(nextVo);
    },
    onAutoPocketSlab: () => {
      autoPocketCount += 1;
    },
    onToggleSideView: (evt) => {
      sideViewToggles.push(evt);
    },
  });

  assert.ok(mount.querySelector('#analyze-view-optics-card'));
  assert.ok(mount.querySelector('#studio-view-optics-card'));
  assert.ok(mount.querySelector('#btn-molstar-sideview'));
  assert.ok(mount.querySelector('#btn-studio-sideview'));
  assert.ok(VIEW_OPTICS_PRESETS.some((p) => p.id === 'tomography-ct'));

  const ctBtn = mount.querySelector('#analyze-vopt-presets [data-vopt-preset="tomography-ct"]');
  assert.ok(ctBtn);
  ctBtn.click();

  assert.equal(currentOptics?.slabEnabled, true);
  assert.equal(currentOptics?.slabNearOffset, -4);
  assert.equal(currentOptics?.slabFarOffset, 4);
  assert.equal(currentOptics?.fogEnabled, true);
  assert.equal(mount.querySelector('#studio-vopt-slab-enabled').checked, true);
  assert.equal(mount.querySelector('#studio-vopt-fog-enabled').checked, true);
  assert.equal(mount.querySelector('#studio-vopt-badge').textContent, '2 active');

  const studioSliceSelect = mount.querySelector('#studio-vopt-slice-mode');
  studioSliceSelect.value = 'view-slab';
  studioSliceSelect.dispatchEvent('change');
  assert.equal(currentOptics?.sliceMode, 'view-slab');
  assert.equal(mount.querySelector('#analyze-vopt-slice-mode').value, 'view-slab');
  assert.equal(mount.querySelector('#studio-vopt-slice-thick').disabled, false);

  const orthoBtn = mount.querySelector('#analyze-view-optics-card [data-vopt-proj="orthographic"]');
  orthoBtn.click();
  assert.equal(currentOptics?.projection, 'orthographic');
  assert.equal(mount.querySelector('#studio-vopt-ortho-row').style.display, 'grid');
  assert.equal(mount.querySelector('#studio-vopt-fov-row').style.display, 'none');

  mount.querySelector('#analyze-vopt-autopocket').click();
  assert.equal(autoPocketCount, 1);

  assert.equal(ui.getSideViewVisible('molstar'), false);
  mount.querySelector('#btn-molstar-sideview').click();
  assert.deepEqual(sideViewToggles, [{ visible: true, pane: 'molstar' }]);
  assert.equal(ui.getSideViewVisible('molstar'), true);
  assert.equal(mount.querySelector('#btn-molstar-sideview').getAttribute('aria-pressed'), 'true');
  assert.equal(mount.querySelector('#analyze-vopt-sideview-btn').getAttribute('aria-pressed'), 'true');

  ui.setSideViewProfile({ camDist: 38, nearOffset: -6, farOffset: 6, points: [[0, 0]] }, 'molstar');
  ui.setSideViewVisible(false, 'molstar');
  assert.equal(ui.getSideViewVisible('molstar'), false);

  mount.querySelector('#analyze-vopt-reset').click();
  assert.equal(currentOptics?.projection, 'perspective');
  assert.equal(currentOptics?.slabEnabled, false);
  assert.equal(currentOptics?.fogEnabled, false);
  assert.equal(currentOptics?.sliceMode, 'none');
  assert.ok(opticsChanges.length >= 4);
});

test('Tab 2 persistent multi-residue selection, Shift+Click range, per-residue overrides, and HalogenBond/PiStacking filters', () => {
  const mount = new MockElement('div');
  const selections = [];
  const overridesEvents = [];
  const focusCalls = [];
  let labelCfg = null;

  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'analyze',
    transportKind: 'tauri-ipc',
    onResidueSelectionChange: (keys) => selections.push([...keys]),
    onResidueOverridesChange: (ov) => overridesEvents.push(ov),
    onFocusResidues: (keys) => focusCalls.push([...keys]),
    onResidueLabelConfigChange: (cfg) => {
      labelCfg = cfg;
    },
  });

  const seqReport = {
    complex_id: '2HYY',
    total_residues: 4,
    pocket_residue_count: 2,
    chains: [
      {
        chain_id: 'A',
        residue_count: 4,
        residues: [
          { chain: 'A', res_seq: 25, ins_code: '', res_name: 'ASP', code1: 'D', ss: 'sheet', is_pocket: true, atom_count: 8, ca_coords: [10, 20, 5] },
          { chain: 'A', res_seq: 27, ins_code: '', res_name: 'GLY', code1: 'G', ss: 'coil', is_pocket: true, atom_count: 4, ca_coords: [12, 21, 5] },
          { chain: 'A', res_seq: 28, ins_code: '', res_name: 'ALA', code1: 'A', ss: 'coil', is_pocket: false, atom_count: 5, ca_coords: [15, 22, 5] },
          { chain: 'A', res_seq: 29, ins_code: '', res_name: 'VAL', code1: 'V', ss: 'helix', is_pocket: false, atom_count: 7, ca_coords: [18, 23, 5] },
        ],
      },
    ],
    selectable_atoms: [],
  };
  ui.setSequenceReport(seqReport);

  ui.setInteractions([
    { chain: 'A', res_seq: 25, res_name: 'ASP', protein_atom: 'OD1', ligand_atom: 'O2', distance_angstrom: 2.65, kind: 'HydrogenBond' },
    { chain: 'A', res_seq: 27, res_name: 'GLY', protein_atom: 'O', ligand_atom: 'CL1', distance_angstrom: 3.12, kind: 'HalogenBond' },
    { chain: 'A', res_seq: 29, res_name: 'VAL', protein_atom: 'CG1', ligand_atom: 'C14', distance_angstrom: 4.10, kind: 'PiStacking' },
  ]);

  assert.ok(mount.querySelector('#residue-selection-card'));
  assert.equal(mount.querySelector('#interactions-count-badge').textContent, '3 / 3 contacts');
  assert.ok(mount.querySelector('#interactions-tbody .kite-kind-pill.halogen'));
  assert.ok(mount.querySelector('#interactions-tbody .kite-kind-pill.pi'));
  const xbFilterBtn = mount.querySelector('.kite-chip[data-ifilter="HalogenBond"]');
  assert.ok(xbFilterBtn);
  xbFilterBtn.click();
  assert.equal(mount.querySelector('#interactions-count-badge').textContent, '1 / 3 contacts');
  assert.equal(mount.querySelectorAll('#interactions-tbody tr').length, 1);
  const piFilterBtn = mount.querySelector('.kite-chip[data-ifilter="PiStacking"]');
  assert.ok(piFilterBtn);
  piFilterBtn.click();
  assert.equal(mount.querySelector('#interactions-count-badge').textContent, '1 / 3 contacts');
  assert.equal(mount.querySelectorAll('#interactions-tbody tr').length, 1);

  // Persistent multi-select accumulation across sequence strip clicks
  const btn25 = mount.querySelector('[data-seq-key="A:25"]');
  const btn27 = mount.querySelector('[data-seq-key="A:27"]');
  const btn29 = mount.querySelector('[data-seq-key="A:29"]');
  assert.ok(btn25 && btn27 && btn29);

  btn25.click();
  assert.deepEqual(ui.getSelectedResidues(), ['A:25']);
  btn27.click();
  assert.deepEqual(ui.getSelectedResidues(), ['A:25', 'A:27']);
  assert.equal(mount.querySelector('#res-sel-count-badge').textContent, '2 selected');
  assert.equal(mount.querySelector('#seq-status-badge').textContent, 'GLY A:27 (+1)');

  // Shift+Click range from A:27 to A:29 adds A:28 and A:29
  btn29.dispatchEvent('click', { shiftKey: true });
  assert.deepEqual(ui.getSelectedResidues(), ['A:25', 'A:27', 'A:28', 'A:29']);

  // Clear and select just A:25 for action buttons
  mount.querySelector('#btn-res-quick-clear').click();
  assert.deepEqual(ui.getSelectedResidues(), []);
  btn25.click();

  mount.querySelector('#btn-res-sticks-on').click();
  assert.ok(overridesEvents.at(-1).sticks.includes('A:25'));
  assert.ok(mount.querySelector('[data-seq-key="A:25"]').classList.contains('has-sticks'));

  mount.querySelector('#btn-res-hide').click();
  assert.ok(overridesEvents.at(-1).hidden.includes('A:25'));
  assert.ok(mount.querySelector('[data-seq-key="A:25"]').classList.contains('is-hidden'));

  // Swatch coloring
  const firstSwatch = mount.querySelector('[data-res-color-swatch]');
  assert.ok(firstSwatch);
  firstSwatch.click();
  assert.equal(overridesEvents.at(-1).colors['A:25'], firstSwatch.dataset.resColorSwatch);

  // Pin label & Focus
  mount.querySelector('#btn-res-pin-label').click();
  assert.ok(labelCfg?.pinnedKeys.includes('A:25'));
  mount.querySelector('#btn-res-focus').click();
  assert.deepEqual(focusCalls, [['A:25']]);

  // Isolate (+Ligand) hides everything except A:25
  mount.querySelector('#btn-res-isolate').click();
  assert.deepEqual(overridesEvents.at(-1).hidden, ['A:27', 'A:28', 'A:29']);

  // Show All restores hidden residues
  mount.querySelector('#btn-res-show-all').click();
  assert.deepEqual(overridesEvents.at(-1).hidden, []);
  assert.ok(selections.length >= 4);
});

test('Apo receptor auto-targets uploaded library ligands so primary Run Docking button supports both batch and single-ligand runs', () => {
  const mount = new MockElement('div');
  const singleRuns = [];
  let batchRuns = 0;

  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '6ULB_RECEPTOR', title: '6ULB_RECEPTOR' }],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '6ULB_RECEPTOR',
    initialPreset: 'active-scene',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
    onRunDocking: (req) => singleRuns.push(req),
    onRunBatchDocking: () => {
      batchRuns += 1;
    },
  });

  // Switch engine to KITE Native (dock_native)
  mount.querySelector('[data-dock-pipeline="dock_native"]').click();
  const ligSel = mount.querySelector('#dock-ligand-select');
  const btnRun = mount.querySelector('#btn-run-docking');
  assert.ok(ligSel && btnRun);

  // Mark receptor as apo (0 bound crystal ligand atoms) and upload 2 library ligands
  ui.setReceptorPrep({
    protein_atoms: 1333,
    ligand_atoms: 0,
    water_count: 0,
    metal_cofactors: [],
    warnings: [],
  });
  ui.setLigandLibrary([
    { ligand_id: 'P000413', name: 'P000413', format: 'sdf', heavy_atom_count: 24, rotatable_bonds: 1, molecular_weight: 300.2 },
    { ligand_id: 'P000414', name: 'P000414', format: 'sdf', heavy_atom_count: 20, rotatable_bonds: 0, molecular_weight: 248.2 },
  ]);

  // With 2 selected ligands on an apo receptor, Target Ligand auto-picks batch mode and primary Run button triggers batch screening
  assert.equal(ligSel.value, '__selected_library_batch__');
  assert.equal(btnRun.textContent, 'Run KITE Native Search (2 ligands)');
  assert.equal(ui.getDockingConfig().ligand_id, null); // sentinel must never leak into DockingSpec
  btnRun.click();
  assert.equal(batchRuns, 1);
  assert.equal(singleRuns.length, 0);

  // Selecting an individual ligand in Target Ligand routes primary Run button to single-ligand docking
  ligSel.value = 'P000414';
  ligSel.dispatchEvent('change');
  assert.equal(btnRun.textContent, 'Run KITE Native Search');
  btnRun.click();
  assert.equal(singleRuns.length, 1);
  assert.equal(singleRuns[0].ligand_id, 'P000414');
  assert.equal(singleRuns[0].pipeline, 'dock_native');

  // When only 1 ligand remains checked after removing/deselecting, auto-target resolves cleanly to that ligand
  ui.setLigandLibrary([
    { ligand_id: 'P000413', name: 'P000413', format: 'sdf', heavy_atom_count: 24, rotatable_bonds: 1, molecular_weight: 300.2 },
  ]);
  assert.equal(ligSel.value, 'P000413');
  btnRun.click();
  assert.equal(singleRuns.length, 2);
  assert.equal(singleRuns[1].ligand_id, 'P000413');
});

test('Tab 1 Multi-Protein Matrix mode: target pockets, selectivity heatmap, and clickable cell inspection', () => {
  const mount = new MockElement('div');
  const multiRuns = [];
  const editedBoxes = [];
  const clickedCells = [];
  let cancelCount = 0;
  let csvExports = 0;
  let xlsxExports = 0;

  const ui = createWorkbenchUI({
    mount,
    complexes: [
      { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' },
      { id: '3HTB', title: 'T4 Lysozyme (3HTB)' },
      { id: '4DFR', title: 'E. coli DHFR + Methotrexate (4DFR)' },
    ],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
    onRunMultiProteinBatch: (targets) => multiRuns.push(targets),
    onCancelMultiProteinBatch: () => {
      cancelCount += 1;
    },
    onExportMultiProteinCsv: () => {
      csvExports += 1;
    },
    onExportMultiProteinXlsx: () => {
      xlsxExports += 1;
    },
    onEditMultiProteinTargetBox: (cid) => editedBoxes.push(cid),
    onSelectMultiProteinCell: (cell) => clickedCells.push(cell),
  });

  // Switch Batch Virtual Screening card into Multi-Protein Matrix mode
  const btnMulti = mount.querySelector('#btn-batch-mode-multi');
  const paneSingle = mount.querySelector('#batch-single-pane');
  const paneMulti = mount.querySelector('#batch-multi-pane');
  const btnRunMatrix = mount.querySelector('#btn-run-multi-batch');
  const btnClearTargets = mount.querySelector('#btn-multi-clear-receptors');
  assert.ok(btnMulti && paneSingle && paneMulti && btnRunMatrix && btnClearTargets);
  btnMulti.click();
  assert.equal(ui.getBatchScreeningMode(), 'multi');
  assert.equal(paneSingle.style.display, 'none');
  assert.equal(paneMulti.style.display, '');

  // Built-in quick examples (2HYY, 3HTB, 4DFR) are NOT pre-populated in Multi-Protein Matrix
  assert.equal(mount.querySelector('#multi-target-count-badge').textContent, '0 proteins');
  assert.equal(btnClearTargets.disabled, true);
  assert.equal(btnRunMatrix.disabled, true);
  assert.equal(btnRunMatrix.textContent, 'Screen Matrix (0×0)');
  assert.match(mount.querySelector('#multi-targets-tbody').innerHTML, /No target proteins added/);

  // Upload 3 user proteins -> auto-added to Multi-Protein Matrix (while 2HYY/3HTB/4DFR stay excluded)
  ui.setComplexOptions(
    [
      { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' },
      { id: '3HTB', title: 'T4 Lysozyme (3HTB)' },
      { id: '4DFR', title: 'E. coli DHFR + Methotrexate (4DFR)' },
      { id: 'PROT1', title: 'Kinase 1 (PROT1)' },
      { id: 'PROT2', title: 'Kinase 2 (PROT2)' },
      { id: 'PROT3', title: 'Kinase 3 (PROT3)' },
    ],
    'PROT1'
  );
  assert.equal(mount.querySelector('#multi-target-count-badge').textContent, '3 proteins');
  assert.equal(btnClearTargets.disabled, false);
  assert.equal(mount.querySelector('[data-multi-target-row="2HYY"]'), null);
  assert.equal(mount.querySelector('[data-multi-target-row="3HTB"]'), null);
  assert.equal(mount.querySelector('[data-multi-target-row="4DFR"]'), null);

  // Load 2 ligands -> 3 user proteins × 2 ligands
  ui.setLigandLibrary([
    { ligand_id: 'L1', name: 'Lead_A', format: 'sdf', heavy_atom_count: 20, rotatable_bonds: 2, molecular_weight: 280.1 },
    { ligand_id: 'L2', name: 'Lead_B', format: 'sdf', heavy_atom_count: 22, rotatable_bonds: 3, molecular_weight: 312.4 },
  ]);
  assert.equal(btnRunMatrix.disabled, false);
  assert.equal(btnRunMatrix.textContent, 'Screen Matrix (3×2)');

  // Edit pocket box on PROT2 -> sets mode to custom and fires callback
  const btnEditProt2 = mount.querySelector('[data-multi-target-edit="PROT2"]');
  assert.ok(btnEditProt2);
  btnEditProt2.click();
  assert.deepEqual(editedBoxes, ['PROT2']);

  ui.setMultiProteinTargetBoxes(
    new Map([
      ['PROT2', { center: [12, 8, 4], size: [24, 22, 20], padding_angstrom: 4.0, box_mode: 'custom' }],
    ]),
    { updatedComplexId: 'PROT2' }
  );

  // Set PROT3 to blind mode and run matrix
  const modeSel3 = mount.querySelector('[data-multi-target-mode="PROT3"]');
  assert.ok(modeSel3);
  modeSel3.value = 'blind';
  modeSel3.dispatchEvent('change');

  btnRunMatrix.click();
  assert.equal(multiRuns.length, 1);
  assert.equal(multiRuns[0].length, 3);
  assert.equal(multiRuns[0][0].complex_id, 'PROT1');
  assert.equal(multiRuns[0][0].box_mode, 'auto');
  assert.equal(multiRuns[0][1].complex_id, 'PROT2');
  assert.equal(multiRuns[0][1].box_mode, 'custom');
  assert.deepEqual(multiRuns[0][1].grid_box.size, [24, 22, 20]);
  assert.equal(multiRuns[0][2].complex_id, 'PROT3');
  assert.equal(multiRuns[0][2].box_mode, 'blind');

  // Remove a single protein via row × button, clear all via Clear, and re-add explicitly
  const btnRemoveProt3 = mount.querySelector('[data-multi-target-remove="PROT3"]');
  assert.ok(btnRemoveProt3);
  btnRemoveProt3.click();
  assert.equal(mount.querySelector('#multi-target-count-badge').textContent, '2 proteins');
  assert.equal(btnRunMatrix.textContent, 'Screen Matrix (2×2)');
  assert.equal(mount.querySelector('[data-multi-target-row="PROT3"]'), null);

  btnClearTargets.click();
  assert.equal(mount.querySelector('#multi-target-count-badge').textContent, '0 proteins');
  assert.equal(btnClearTargets.disabled, true);
  assert.equal(btnRunMatrix.disabled, true);

  ui.addMultiProteinTarget('PROT1');
  assert.equal(mount.querySelector('#multi-target-count-badge').textContent, '1 protein');
  assert.equal(btnRunMatrix.textContent, 'Screen Matrix (1×2)');

  // Busy + Progress + Cancel
  ui.setMultiProteinBusy(true);
  assert.equal(mount.querySelector('#btn-cancel-multi-batch').disabled, false);
  mount.querySelector('#btn-cancel-multi-batch').click();
  assert.equal(cancelCount, 1);
  ui.setMultiProteinProgress({
    matrix_id: 'matrix_test_1',
    status: 'running',
    total_targets: 3,
    completed_targets: 1,
    current_target_index: 1,
    current_complex_id: '3HTB',
    total_pairs: 6,
    completed_pairs: 3,
    failed_pairs: 0,
    current_ligand_name: 'Lead_A',
    elapsed_ms: 120,
  });
  assert.equal(mount.querySelector('#multi-progress-fill').style.width, '50%');

  // Render completed selectivity matrix + click a heatmap cell + trigger CSV/XLSX exports
  ui.setMultiProteinBusy(false);
  ui.setMultiProteinReport({
    matrix_id: 'matrix_test_1',
    status: 'completed',
    engine_mode: 'vina',
    total_targets: 2,
    completed_targets: 2,
    total_ligands: 2,
    total_pairs: 4,
    completed_pairs: 4,
    failed_pairs: 0,
    elapsed_ms: 350,
    targets: [
      {
        complex_id: '2HYY',
        batch_id: 'b_2hyy',
        status: 'completed',
        box_source: 'auto_ligand',
        results: [
          { ligand_id: 'L1', ligand_name: 'Lead_A', status: 'completed', best_affinity_kcal: -10.1, poses: [{ pose_id: 1, affinity_kcal: -10.1 }] },
          { ligand_id: 'L2', ligand_name: 'Lead_B', status: 'completed', best_affinity_kcal: -7.5, poses: [{ pose_id: 1, affinity_kcal: -7.5 }] },
        ],
      },
      {
        complex_id: '3HTB',
        batch_id: 'b_3htb',
        status: 'completed',
        box_source: 'custom',
        results: [
          { ligand_id: 'L1', ligand_name: 'Lead_A', status: 'completed', best_affinity_kcal: -8.3, poses: [{ pose_id: 1, affinity_kcal: -8.3 }] },
          { ligand_id: 'L2', ligand_name: 'Lead_B', status: 'completed', best_affinity_kcal: -9.4, poses: [{ pose_id: 1, affinity_kcal: -9.4 }] },
        ],
      },
    ],
    matrix_rows: [
      {
        ligand_id: 'L1',
        ligand_name: 'Lead_A',
        best_complex_id: '2HYY',
        best_affinity_kcal: -10.1,
        selectivity_delta_kcal: 1.8,
        cells: [
          { complex_id: '2HYY', ligand_id: 'L1', status: 'completed', best_affinity_kcal: -10.1, best_hbond_count: 3 },
          { complex_id: '3HTB', ligand_id: 'L1', status: 'completed', best_affinity_kcal: -8.3, best_hbond_count: 1 },
        ],
      },
      {
        ligand_id: 'L2',
        ligand_name: 'Lead_B',
        best_complex_id: '3HTB',
        best_affinity_kcal: -9.4,
        selectivity_delta_kcal: 1.9,
        cells: [
          { complex_id: '2HYY', ligand_id: 'L2', status: 'completed', best_affinity_kcal: -7.5, best_hbond_count: 1 },
          { complex_id: '3HTB', ligand_id: 'L2', status: 'completed', best_affinity_kcal: -9.4, best_hbond_count: 2 },
        ],
      },
    ],
  });

  const matrixHtml = mount.querySelector('#multi-matrix-tbody').innerHTML;
  assert.match(matrixHtml, /\+1\.80/);
  assert.match(matrixHtml, /-10\.10/);
  assert.match(matrixHtml, /-9\.40/);

  const cell3htbL2 = mount.querySelector('[data-matrix-complex="3HTB"][data-matrix-ligand="L2"]');
  assert.ok(cell3htbL2);
  cell3htbL2.click();
  assert.equal(clickedCells.length, 1);
  assert.equal(clickedCells[0].complexId, '3HTB');
  assert.equal(clickedCells[0].ligandId, 'L2');
  assert.equal(clickedCells[0].ligandResult.best_affinity_kcal, -9.4);

  mount.querySelector('#btn-export-multi-csv').click();
  mount.querySelector('#btn-export-multi-xlsx').click();
  assert.equal(csvExports, 1);
  assert.equal(xlsxExports, 1);
});

test('Tab 1 Single/Batch top workflow switcher declutters panel and exposes precision batch engine tuning', () => {
  const mount = new MockElement('div');
  const ui = createWorkbenchUI({
    mount,
    complexes: [
      { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' },
      { id: '3HTB', title: 'T4 Lysozyme (3HTB)' },
      { id: '4DFR', title: 'E. coli DHFR + Methotrexate (4DFR)' },
    ],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
  });

  // Starts in Single Docking mode: clean inputs, hidden ligand library table & hidden batch card
  assert.equal(ui.getDockWorkflowMode(), 'single');
  assert.equal(mount.querySelector('#dock-single-ligand-row').style.display, '');
  assert.equal(mount.querySelector('#ligand-lib-table-wrap').style.display, 'none');
  assert.equal(mount.querySelector('#dock-single-run-wrap').style.display, '');
  assert.equal(mount.querySelector('#card-dock-batch').style.display, 'none');
  assert.equal(mount.querySelector('#dock-batch-tuning-wrap').style.display, 'none');

  // Switch to Batch Docking via top mode button
  mount.querySelector('#btn-dock-mode-batch').click();
  assert.equal(ui.getDockWorkflowMode(), 'batch');
  assert.equal(mount.querySelector('#dock-single-ligand-row').style.display, 'none');
  assert.equal(mount.querySelector('#ligand-lib-table-wrap').style.display, '');
  assert.equal(mount.querySelector('#dock-single-run-wrap').style.display, 'none');
  assert.equal(mount.querySelector('#card-dock-batch').style.display, '');
  assert.equal(mount.querySelector('#dock-batch-tuning-wrap').style.display, '');

  // Engine fine-tuning in Batch mode updates live Batch Plan preview + config payload
  const planEl = mount.querySelector('#dock-batch-engine-summary');
  mount.querySelector('[data-dock-profile="soar"]').click();
  const devSel = mount.querySelector('#dock-device-select');
  devSel.value = 'cuda';
  devSel.dispatchEvent('change');
  const resSel = mount.querySelector('#dock-resources-select');
  resSel.value = '100';
  resSel.dispatchEvent('change');
  assert.match(planEl.textContent, /KITE Apex \(soar\)/);
  assert.match(planEl.textContent, /CUDA/);
  assert.match(planEl.textContent, /100% CPU/);

  // Switch engine to Vina 1.2.7: Vinardo + exhaustiveness 16 + 4 jobs × 4 CPUs/job
  mount.querySelector('[data-dock-pipeline="vina"]').click();
  const sfSel = mount.querySelector('#dock-vina-scoring-select');
  sfSel.value = 'vinardo';
  sfSel.dispatchEvent('change');
  const exhIn = mount.querySelector('#dock-exhaustiveness-input');
  exhIn.value = '16';
  exhIn.dispatchEvent('change');
  const thrSel = mount.querySelector('#dock-threads-select');
  thrSel.value = '4';
  thrSel.dispatchEvent('change');
  const jobsSel = mount.querySelector('#batch-jobs-select');
  jobsSel.value = '4';
  jobsSel.dispatchEvent('change');
  assert.equal(ui.getDockingConfig().runtime.threads, 4);
  assert.equal(ui.getBatchParallelJobs(), 4);
  assert.match(planEl.textContent, /Vina 1\.2\.7 \(Vinardo\)/);
  assert.match(planEl.textContent, /exh 16/);
  assert.match(planEl.textContent, /4 jobs × 4 CPUs\/job/);

  // Switch engine to GNINA v1.3.3 Original
  mount.querySelector('[data-dock-pipeline="gnina_original"]').click();
  assert.match(planEl.textContent, /GNINA v1\.3\.3 Original/);

  // GridBox 1-line summary updates and openGridBoxEditor opens details
  ui.setGridBox({ center: [11.5, 22.0, 5.5], size: [24.0, 20.0, 18.0], padding_angstrom: 4.0 });
  assert.match(mount.querySelector('#gridbox-summary-line').textContent, /11\.5, 22\.0, 5\.5/);
  assert.match(mount.querySelector('#gridbox-summary-line').textContent, /24\.0 × 20\.0 × 18\.0/);
  ui.openGridBoxEditor();
  assert.equal(mount.querySelector('#gridbox-coords-details').open, true);

  // Switch back to Single Docking cleanly
  mount.querySelector('#btn-dock-mode-single').click();
  assert.equal(ui.getDockWorkflowMode(), 'single');
  assert.equal(mount.querySelector('#card-dock-batch').style.display, 'none');
  assert.equal(mount.querySelector('#dock-single-run-wrap').style.display, '');
});

test('Draggable left inspector resizer and per-protein ligand selection with single/subset/all protein runs', () => {
  const mount = new MockElement('div');
  const multiRuns = [];
  const resizeEvents = [];

  // Minimal window event bus for testing mouse drag in Node headless environment
  const winListeners = new Map();
  const prevWindow = globalThis.window;
  globalThis.window = {
    addEventListener(type, fn) {
      if (!winListeners.has(type)) winListeners.set(type, new Set());
      winListeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      winListeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      for (const fn of Array.from(winListeners.get(ev.type) || [])) fn(ev);
    },
  };

  try {
    const ui = createWorkbenchUI({
      mount,
      complexes: [
        { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' },
        { id: '3HTB', title: 'T4 Lysozyme (3HTB)' },
        { id: '4DFR', title: 'E. coli DHFR + Methotrexate (4DFR)' },
        { id: 'PROT_A', title: 'Target A (PROT_A)' },
        { id: 'PROT_B', title: 'Target B (PROT_B)' },
      ],
      presets: [{ id: 'active-scene', label: '0. Active Scene' }],
      initialComplex: 'PROT_A',
      initialPreset: 'active-scene',
      initialTab: 'docking',
      transportKind: 'tauri-ipc',
      onRunMultiProteinBatch: (targets) => multiRuns.push(targets),
      onLayoutResize: (w) => resizeEvents.push(w),
    });

    // 1. Mouse-draggable left inspector panel resizer
    const inspector = mount.querySelector('#kite-inspector');
    const resizer = mount.querySelector('#kite-inspector-resizer');
    assert.ok(inspector && resizer);
    assert.equal(ui.getInspectorWidth(), 376);

    resizer.dispatchEvent('mousedown', { button: 0, clientX: 376, preventDefault() {} });
    globalThis.window.dispatchEvent({ type: 'mousemove', clientX: 520 });
    globalThis.window.dispatchEvent({ type: 'mouseup' });
    assert.equal(ui.getInspectorWidth(), 520);
    assert.equal(inspector.style.width, '520px');
    assert.equal(resizer.getAttribute('aria-valuenow'), '520');
    assert.ok(resizeEvents.includes(520));

    // Clamp bounds (min 280, max 760) + double-click reset + keyboard arrows
    assert.equal(ui.setInspectorWidth(120), 280);
    assert.equal(ui.setInspectorWidth(9999), 760);
    resizer.dispatchEvent('dblclick');
    assert.equal(ui.getInspectorWidth(), 376);
    resizer.dispatchEvent('keydown', { key: 'ArrowRight', preventDefault() {} });
    assert.equal(ui.getInspectorWidth(), 400);
    resizer.dispatchEvent('keydown', { key: 'ArrowLeft', preventDefault() {} });
    assert.equal(ui.getInspectorWidth(), 376);

    // 2. Per-protein custom ligand assignment & flexible single/dual execution
    mount.querySelector('#btn-dock-mode-batch').click();
    mount.querySelector('#btn-batch-mode-multi').click();
    ui.setLigandLibrary([
      { ligand_id: 'L1', name: 'Lead_1', format: 'sdf', heavy_atom_count: 18, rotatable_bonds: 2, molecular_weight: 260.0 },
      { ligand_id: 'L2', name: 'Lead_2', format: 'sdf', heavy_atom_count: 20, rotatable_bonds: 3, molecular_weight: 295.0 },
      { ligand_id: 'L3', name: 'Lead_3', format: 'sdf', heavy_atom_count: 22, rotatable_bonds: 4, molecular_weight: 330.0 },
    ]);

    const btnRunMatrix = mount.querySelector('#btn-run-multi-batch');
    assert.equal(btnRunMatrix.textContent, 'Screen Matrix (2×3)');

    // Assign custom subset [L1] ONLY to PROT_A while PROT_B inherits all 3 shared ligands
    const btnLigA = mount.querySelector('[data-multi-target-ligands="PROT_A"]');
    assert.ok(btnLigA);
    assert.equal(btnLigA.textContent, 'All (3)');
    btnLigA.click();
    assert.equal(mount.querySelector('#multi-target-ligand-picker').style.display, '');

    mount.querySelector('#btn-multi-lig-select-none').click();
    assert.equal(btnRunMatrix.disabled, true); // PROT_A currently has 0 custom ligands

    const cbL1 = mount.querySelector('[data-multi-lig-item="L1"]');
    assert.ok(cbL1);
    cbL1.checked = true;
    cbL1.dispatchEvent('change');

    assert.equal(mount.querySelector('[data-multi-target-ligands="PROT_A"]').textContent, '1/3');
    assert.equal(mount.querySelector('[data-multi-target-ligands="PROT_B"]').textContent, 'All (3)');
    assert.equal(btnRunMatrix.disabled, false);
    assert.equal(btnRunMatrix.textContent, 'Screen Matrix (2 · 4 pairs)');

    // Run ONLY PROT_A via per-row ▶ button (carries custom ['L1'])
    mount.querySelector('[data-multi-target-run="PROT_A"]').click();
    assert.equal(multiRuns.length, 1);
    assert.equal(multiRuns[0].length, 1);
    assert.equal(multiRuns[0][0].complex_id, 'PROT_A');
    assert.deepEqual(multiRuns[0][0].ligand_ids, ['L1']);

    // Run ONLY PROT_B via per-row ▶ button (inherits shared library, no custom ligand_ids)
    mount.querySelector('[data-multi-target-run="PROT_B"]').click();
    assert.equal(multiRuns.length, 2);
    assert.equal(multiRuns[1].length, 1);
    assert.equal(multiRuns[1][0].complex_id, 'PROT_B');
    assert.equal(multiRuns[1][0].ligand_ids, undefined);

    // Run BOTH checked proteins via Screen Matrix -> PROT_A gets ['L1'], PROT_B inherits shared
    btnRunMatrix.click();
    assert.equal(multiRuns.length, 3);
    assert.equal(multiRuns[2].length, 2);
    assert.deepEqual(multiRuns[2][0].ligand_ids, ['L1']);
    assert.equal(multiRuns[2][1].ligand_ids, undefined);

    // Uncheck PROT_B -> main Screen Matrix runs ONLY PROT_A (1 pair)
    const cbProtB = mount.querySelector('[data-multi-target-select="PROT_B"]');
    cbProtB.checked = false;
    cbProtB.dispatchEvent('change');
    assert.equal(btnRunMatrix.textContent, 'Screen Matrix (1 · 1 pair)');
    btnRunMatrix.click();
    assert.equal(multiRuns.length, 4);
    assert.equal(multiRuns[3].length, 1);
    assert.equal(multiRuns[3][0].complex_id, 'PROT_A');

    // Reset PROT_A back to Shared library + re-check PROT_B -> Screen Matrix (2×3)
    cbProtB.checked = true;
    cbProtB.dispatchEvent('change');
    mount.querySelector('#btn-multi-lig-mode-shared').click();
    assert.equal(mount.querySelector('[data-multi-target-ligands="PROT_A"]').textContent, 'All (3)');
    assert.equal(btnRunMatrix.textContent, 'Screen Matrix (2×3)');
  } finally {
    globalThis.window = prevWindow;
  }
});

test('Multi-Protein Batch Setup Wizard (4 steps), inline ligand import bar, apo gate, and N/A vs ERR matrix cells', async () => {
  const mount = new MockElement('div');
  const launchedRuns = [];
  const exportedFiles = [];
  const bundleExports = [];
  const openedFolders = [];

  const ui = createWorkbenchUI({
    mount,
    complexes: [
      { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)', ligand_atom_count: 37 },
      { id: '3HTB', title: 'T4 Lysozyme (3HTB)', ligand_atom_count: 9 },
      { id: '4DFR', title: 'E. coli DHFR + Methotrexate (4DFR)', ligand_atom_count: 33 },
    ],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
    onRunMultiProteinBatch: (targets, extra) => launchedRuns.push({ targets, extra }),
    onDownloadArtifact: (payload) => exportedFiles.push(payload),
    onPickCampaignOutputDir: async () => 'D:/KITE_Results',
    onExportCampaignBundle: (opts) => bundleExports.push(opts),
    onOpenOutputFolder: (dir) => openedFolders.push(dir),
  });

  // Switch to Batch Docking -> Setup Wizard button visible even with 0 user proteins
  mount.querySelector('#btn-dock-mode-batch').click();
  const btnOpenWiz = mount.querySelector('#btn-open-batch-wizard');
  assert.ok(btnOpenWiz);
  assert.equal(mount.querySelector('#batch-wizard-launch-row').style.display, '');

  // 1) Inline ligand import bar rules:
  // With 0 proteins, importing ligands does NOT pop up the assign bar
  const ligItemsA = [
    { ligand_id: 'L1', name: 'Comp_1', source_file: 'kinase_a.sdf', format: 'sdf', heavy_atom_count: 18, rotatable_bonds: 2, molecular_weight: 260.0 },
    { ligand_id: 'L2', name: 'Comp_2', source_file: 'kinase_a.sdf', format: 'sdf', heavy_atom_count: 20, rotatable_bonds: 3, molecular_weight: 295.0 },
  ];
  ui.setLigandLibrary(ligItemsA);
  ui.notifyLigandsImported({ addedItems: ligItemsA, sourceFiles: ['kinase_a.sdf'] });
  assert.equal(mount.querySelector('#ligand-import-assign-bar').style.display, 'none');

  // Upload 3 user proteins (2 holo + 1 apo)
  ui.setComplexOptions(
    [
      { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)', ligand_atom_count: 37 },
      { id: '3HTB', title: 'T4 Lysozyme (3HTB)', ligand_atom_count: 9 },
      { id: '4DFR', title: 'E. coli DHFR + Methotrexate (4DFR)', ligand_atom_count: 33 },
      { id: 'HOLO_A', title: 'Holo Kinase A', ligand_atom_count: 28 },
      { id: 'HOLO_B', title: 'Holo Kinase B', ligand_atom_count: 31 },
      { id: 'APO_C', title: 'Apo Off-Target C', ligand_atom_count: 0 },
    ],
    'HOLO_A'
  );

  // Import second ligand batch with 3 proteins loaded -> non-blocking inline bar opens with Unassigned default (Apply disabled!)
  const ligItemsB = [
    { ligand_id: 'L3', name: 'Ctrl_1', source_file: 'controls.sdf', format: 'sdf', heavy_atom_count: 15, rotatable_bonds: 1, molecular_weight: 215.0 },
  ];
  ui.setLigandLibrary([...ligItemsA, ...ligItemsB]);
  ui.notifyLigandsImported({ addedItems: ligItemsB, sourceFiles: ['controls.sdf'] });
  const assignBar = mount.querySelector('#ligand-import-assign-bar');
  const btnApplyImport = mount.querySelector('#btn-import-assign-apply');
  assert.equal(assignBar.style.display, '');
  assert.equal(btnApplyImport.disabled, true); // Safe Option A: never silently pre-selects All

  // Click "Active: HOLO_A" quick chip and Apply -> assigns controls set to HOLO_A and closes bar
  mount.querySelector('[data-imp-quick="active"]').click();
  assert.equal(btnApplyImport.disabled, false);
  btnApplyImport.click();
  assert.equal(assignBar.style.display, 'none');

  // 2) Open 4-Step Non-Modal Setup Wizard -> widens inspector (>= 460px) & activates wizard class
  assert.equal(ui.getInspectorWidth(), 376);
  btnOpenWiz.click();
  assert.equal(ui.isBatchWizardOpen(), true);
  assert.ok(ui.getInspectorWidth() >= 460);
  assert.equal(mount.querySelector('#panel-docking').classList.contains('wizard-active'), true);

  // Step 1: Create Protein Group "Kinases" and toggle HOLO_A + HOLO_B into it
  const grpInput = mount.querySelector('#wiz-new-group-name');
  grpInput.value = 'Kinases';
  mount.querySelector('#btn-wiz-create-group').click();
  assert.equal(mount.querySelector('#wiz-groups-count').textContent, '1 group');
  const grpCard = mount.querySelector('[data-wiz-grp-id]');
  const grpId = grpCard.dataset.wizGrpId;
  mount.querySelector(`[data-wiz-grp-toggle="${grpId}::HOLO_A"]`).click();
  mount.querySelector(`[data-wiz-grp-toggle="${grpId}::HOLO_B"]`).click();

  // Step 2: Pockets -> APO_C on Auto triggers apo_unconfirmed blocker until user clicks Confirm Blind Mode
  mount.querySelector('#btn-wiz-next').click();
  assert.match(mount.querySelector('#wiz-step2-pockets').innerHTML, /Apo — Confirm Box/);
  const btnConfirmBlind = mount.querySelector('[data-wiz2-confirm-blind="APO_C"]');
  assert.ok(btnConfirmBlind);
  btnConfirmBlind.click();
  await Promise.resolve();
  assert.doesNotMatch(mount.querySelector('#wiz-step2-pockets').innerHTML, /Apo — Confirm Box/);

  // Step 3: Ligands & Mapping -> All × All assigns both sets to all 3 targets (3 × 3 = 9 pairs)
  mount.querySelector('#btn-wiz-next').click();
  mount.querySelector('#btn-wiz-map-all').click();
  await Promise.resolve();
  assert.match(mount.querySelector('#wiz-footer-summary').textContent, /3 targets · 2 sets · 9 pairs/);

  // Step 4: Engine & Preflight -> live #card-dock-engine mounted directly in Step 4 with Apex+, components, & Boltz-2 scorer!
  mount.querySelector('#btn-wiz-next').click();
  await Promise.resolve();
  const step4Slot = mount.querySelector('#wiz-step4-engine-slot');
  const engineCard = mount.querySelector('#card-dock-engine');
  assert.equal(engineCard.parentNode, step4Slot);
  assert.equal(engineCard.classList.contains('in-wizard-step4'), true);

  // Switch engines live inside Step 4 without throwing: KITE Native -> Vina (+ Vinardo) -> KITE Apex -> Apex+ & Boltz-2
  mount.querySelector('[data-dock-pipeline="dock_native"]').click();
  assert.equal(mount.querySelector('#btn-dock-scorer-base').textContent, 'KITE3 Physical');
  mount.querySelector('[data-dock-pipeline="vina"]').click();
  assert.equal(mount.querySelector('#btn-dock-scorer-vinardo').style.display, '');
  mount.querySelector('#btn-dock-scorer-vinardo').click();
  assert.equal(mount.querySelector('#dock-vina-scoring-select').value, 'vinardo');
  mount.querySelector('[data-dock-pipeline="dock"]').click();
  assert.equal(mount.querySelector('#btn-dock-scorer-base').textContent, '3-CNN Ensemble');

  // Click KITE2 (Apex+) component chip -> selects Apex+ preset, activates all 5 components & auto-enables Boltz-2 Hybrid!
  mount.querySelector('[data-dock-comp="kite2"]').click();
  assert.equal(mount.querySelector('[data-dock-profile="apex_plus"]').classList.contains('active'), true);
  assert.equal(mount.querySelector('[data-dock-comp="kite2"]').classList.contains('active'), true);
  assert.equal(mount.querySelector('#dock-affinity-enabled').checked, true);
  assert.equal(mount.querySelector('#btn-dock-scorer-boltz-hybrid').classList.contains('active'), true);

  // Switch Boltz-2 mode to Standard -> back to 3-CNN only -> back to Boltz-2 Hybrid
  mount.querySelector('#btn-dock-scorer-boltz-std').click();
  assert.equal(mount.querySelector('#dock-affinity-mode').value, 'standard');
  assert.equal(mount.querySelector('#btn-dock-scorer-boltz-std').classList.contains('active'), true);
  mount.querySelector('#btn-dock-scorer-base').click();
  assert.equal(mount.querySelector('#dock-affinity-enabled').checked, false);
  mount.querySelector('#btn-dock-scorer-boltz-hybrid').click();
  assert.equal(mount.querySelector('#dock-affinity-enabled').checked, true);
  assert.equal(mount.querySelector('#dock-affinity-mode').value, 'hybrid');

  // Step 4 Output Folder & Deliverables presets, Browse picker, and checkboxes
  assert.equal(mount.querySelector('#wiz-out-enabled').checked, true);
  assert.equal(mount.querySelector('#wiz-out-pdb').checked, true);
  assert.equal(mount.querySelector('#wiz-out-sdf').checked, true);
  assert.equal(mount.querySelector('#wiz-out-2d-svg').checked, true);
  assert.equal(mount.querySelector('#wiz-out-3d-molstar').checked, true);
  assert.equal(mount.querySelector('#wiz-out-3d-clay').checked, true);
  assert.equal(mount.querySelector('#wiz-out-3d-labels').checked, true);
  mount.querySelector('[data-wiz-out-preset="full_archive"]').click();
  assert.equal(mount.querySelector('#wiz-out-all-sdf').checked, true);
  assert.equal(mount.querySelector('#wiz-out-2d-png').checked, true);
  assert.equal(mount.querySelector('#wiz-out-3d-studio').checked, true);
  assert.equal(mount.querySelector('#wiz-out-3d-glb').checked, true);
  assert.equal(mount.querySelector('#wiz-out-kiteproj').checked, true);
  mount.querySelector('[data-wiz-out-preset="data_struct"]').click();
  assert.equal(mount.querySelector('#wiz-out-2d-svg').checked, false);
  assert.equal(mount.querySelector('#wiz-out-3d-molstar').checked, false);
  assert.equal(mount.querySelector('#wiz-out-pdb').checked, true);
  mount.querySelector('[data-wiz-out-preset="publication"]').click();
  assert.equal(mount.querySelector('#wiz-out-2d-svg').checked, true);
  assert.equal(mount.querySelector('#wiz-out-3d-molstar').checked, true);
  assert.equal(mount.querySelector('#wiz-out-3d-clay').checked, true);
  assert.equal(mount.querySelector('#wiz-out-3d-labels').checked, true);
  assert.equal(mount.querySelector('#wiz-out-html').checked, true);
  mount.querySelector('#btn-wiz-out-browse').click();
  await Promise.resolve();
  assert.equal(mount.querySelector('#wiz-out-dir').value, 'D:/KITE_Results');

  const btnLaunch = mount.querySelector('#btn-wiz-launch');
  assert.equal(btnLaunch.disabled, false);
  assert.match(btnLaunch.textContent, /9 pairs/);

  // Export .kitecampaign.json template -> persists full output deliverable config
  mount.querySelector('#btn-wizard-export-json').click();
  assert.equal(exportedFiles.length, 1);
  assert.match(exportedFiles[0].filename, /\.kitecampaign\.json$/);
  const exportedSpec = JSON.parse(exportedFiles[0].content);
  assert.equal(exportedSpec.protein_groups.length, 1);
  assert.equal(exportedSpec.ligand_sets.length, 2);
  assert.equal(exportedSpec.output.enabled, true);
  assert.equal(exportedSpec.output.output_dir, 'D:/KITE_Results');
  assert.equal(exportedSpec.output.top1_complexes_pdb, true);
  assert.equal(exportedSpec.output.diagrams_2d_svg, true);
  assert.equal(exportedSpec.output.renders_3d_molstar_png, true);

  // Launch campaign -> closes wizard, restores #card-dock-engine home & inspector width (376px), fires onRunMultiProteinBatch!
  btnLaunch.click();
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(ui.isBatchWizardOpen(), false);
  assert.equal(engineCard.classList.contains('in-wizard-step4'), false);
  assert.equal(engineCard.parentNode, mount.querySelector('#card-dock-engine-home').parentNode);
  assert.equal(ui.getInspectorWidth(), 376);
  assert.equal(launchedRuns.length, 1);
  assert.equal(launchedRuns[0].targets.length, 3);
  assert.ok(launchedRuns[0].extra?.campaign);
  assert.equal(launchedRuns[0].extra.campaign.protein_groups[0].name, 'Kinases');
  assert.equal(launchedRuns[0].extra.campaign.output.output_dir, 'D:/KITE_Results');

  // 3) Matrix results render honest N/A vs ERR and partial coverage % pill
  ui.setMultiProteinReport({
    matrix_id: 'matrix_cov_1',
    status: 'completed',
    engine_mode: 'vina',
    total_targets: 3,
    completed_targets: 3,
    total_ligands: 1,
    total_pairs: 2,
    completed_pairs: 1,
    failed_pairs: 1,
    elapsed_ms: 100,
    targets: [
      { complex_id: 'HOLO_A', status: 'completed', box_source: 'auto_ligand', results: [] },
      { complex_id: 'HOLO_B', status: 'completed', box_source: 'auto_ligand', results: [] },
      { complex_id: 'APO_C', status: 'completed', box_source: 'blind', results: [] },
    ],
    matrix_rows: [
      {
        ligand_id: 'L1',
        ligand_name: 'Comp_1',
        best_complex_id: 'HOLO_A',
        best_affinity_kcal: -9.5,
        selectivity_delta_kcal: null,
        scored_target_count: 1,
        total_target_count: 3,
        coverage_pct: 33.3,
        cells: [
          { complex_id: 'HOLO_A', ligand_id: 'L1', status: 'completed', best_affinity_kcal: -9.5 },
          { complex_id: 'HOLO_B', ligand_id: 'L1', status: 'failed', best_affinity_kcal: null, error: 'timeout' },
          { complex_id: 'APO_C', ligand_id: 'L1', status: 'skipped', best_affinity_kcal: null },
        ],
      },
    ],
  });
  const tbodyHtml = mount.querySelector('#multi-matrix-tbody').innerHTML;
  assert.match(tbodyHtml, />ERR</);
  assert.match(tbodyHtml, />N\/A</);
  assert.match(tbodyHtml, /33%/);

  // 4) Post-run Output Folder button, Open Folder banner, and offline HTML report builder
  const btnBundle = mount.querySelector('#btn-export-multi-bundle');
  assert.equal(btnBundle.disabled, false);
  const wizSssSel = mount.querySelector('#wiz-out-3d-sss-preset');
  assert.ok(wizSssSel, 'Step 4 should expose 3D SSS Surface Finish selector');
  assert.equal(wizSssSel.value, 'warm-beeswax');
  // Real-World SSS Surface Finish selector lives in Artistic Custom Material & Cover Lab
  mount.querySelector('#btn-studio-mode-artistic').click();
  mount.querySelector('[data-comp-tune="surface"]').click();
  const tuneSssSel = mount.querySelector('#comp-tune-subpreset-select');
  assert.ok(tuneSssSel, 'Tab 3 Tune should expose 10-preset SSS selector when Organic Waxy SSS is active in Artistic Lab');
  assert.equal(tuneSssSel.value, 'warm-beeswax');
  const tuneSssChips = mount.querySelectorAll('#comp-tune-subpreset-chips [data-mat-subpreset]');
  assert.equal(tuneSssChips.length, 10, 'Tab 3 Tune should render all 10 SSS surface preset chips');
  btnBundle.click();
  assert.equal(bundleExports.length, 1);
  assert.equal(bundleExports[0].output.enabled, true);
  assert.equal(bundleExports[0].output.renders_3d_sss_preset, 'warm-beeswax');

  ui.setCampaignBundleStatus({
    text: '✓ Output folder saved (18 files)',
    bundleDir: 'D:/KITE_Results/run_1',
    busy: false,
    kind: 'ok',
  });
  assert.equal(mount.querySelector('#multi-bundle-status-bar').style.display, 'flex');
  mount.querySelector('#btn-multi-open-bundle-dir').click();
  assert.deepEqual(openedFolders, ['D:/KITE_Results/run_1']);

  const html = buildCampaignReportHtml({
    report: {
      matrix_id: 'matrix_cov_1',
      engine_mode: 'vina',
      total_targets: 1,
      total_ligands: 1,
      total_pairs: 1,
      completed_pairs: 1,
      targets: [{ complex_id: 'HOLO_A' }],
      matrix_rows: [
        {
          ligand_id: 'L1',
          ligand_name: 'Comp_<1>',
          best_complex_id: 'HOLO_A',
          scored_target_count: 1,
          total_target_count: 1,
          coverage_pct: 100,
          cells: [{ complex_id: 'HOLO_A', status: 'completed', best_affinity_kcal: -9.5 }],
        },
      ],
    },
    bundleReport: {
      written_files: [{ rel_path: '01_top1_complexes/HOLO_A__r01_Comp_1_top1.pdb' }],
      visual_targets: [
        {
          complex_id: 'HOLO_A',
          ligand_name: 'Comp_<1>',
          safe_stem: 'HOLO_A__r01_Comp_1',
          rank_in_target: 1,
          affinity_kcal: -9.5,
          hbond_count: 2,
        },
      ],
    },
    generatedMedia: new Map([
      ['HOLO_A__r01_Comp_1', { diagramSvg: '04_diagrams_2d/HOLO_A__r01_Comp_1_2d.svg', molstarPng: '05_renders_3d/HOLO_A__r01_Comp_1_molstar.png' }],
    ]),
  });
  assert.match(html, /Comp_&lt;1&gt;/);
  assert.match(html, /04_diagrams_2d\/HOLO_A__r01_Comp_1_2d\.svg/);
  assert.match(html, /05_renders_3d\/HOLO_A__r01_Comp_1_molstar\.png/);
  assert.match(html, /01_top1_complexes\/HOLO_A__r01_Comp_1_top1\.pdb/);
});

test('Tab 3 Manual Light Rig 2D Light Dome Pad, templates, per-light sliders & lighting reset', async () => {
  const { lightToDomeCoords, domeCoordsToLight } = await import('../src/panels/lightRigPanel.js');

  // Verify exact top-down Light Dome Pad coordinate projection & inverse
  const frontHoriz = lightToDomeCoords({ azimuthDeg: 0, elevationDeg: 0 });
  assert.equal(frontHoriz.x, 110);
  assert.ok(frontHoriz.y > 190, 'az=0° (Camera) should sit at bottom of dome');
  const backHoriz = lightToDomeCoords({ azimuthDeg: 180, elevationDeg: 0 });
  assert.equal(backHoriz.x, 110);
  assert.ok(backHoriz.y < 30, 'az=180° (Back) should sit at top of dome');
  const overhead = lightToDomeCoords({ azimuthDeg: 45, elevationDeg: 85 });
  assert.equal(overhead.x, 110);
  assert.equal(overhead.y, 110);
  const roundTrip = domeCoordsToLight(
    lightToDomeCoords({ azimuthDeg: -52, elevationDeg: 38 }).x,
    lightToDomeCoords({ azimuthDeg: -52, elevationDeg: 38 }).y
  );
  assert.ok(Math.abs(roundTrip.azimuthDeg - (-52)) < 0.5);
  assert.ok(Math.abs(roundTrip.elevationDeg - 38) < 0.5);

  const mount = new MockElement('div');
  const emitted = [];
  createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase (2HYY)', ligand_atom_count: 37 }],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'studio',
    transportKind: 'tauri-ipc',
    onSceneAppearanceChange(app) {
      emitted.push(structuredClone(app));
    },
  });

  const rigRoot = mount.querySelector('#studio-manual-light-rig');
  const toggleBtn = mount.querySelector('#btn-toggle-light-rig');
  const modeBadge = mount.querySelector('#light-rig-mode-badge');
  const domeSvg = mount.querySelector('#light-rig-dome');
  assert.ok(rigRoot && toggleBtn && modeBadge && domeSvg, 'Tab 3 should render Manual Light Rig section, quick toggle button, and 2D Light Dome Pad');
  assert.equal(modeBadge.textContent, 'Auto');
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
  toggleBtn.click();
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(Boolean(rigRoot.open), true);

  // In Scientific mode: colored light controls & cinematic templates (Rembrandt / Backlit Glass) are hidden
  assert.equal(mount.querySelector('#light-rig-color-field').style.display, 'none');
  assert.equal(mount.querySelector('[data-light-rig-tpl="rembrandt"]').style.display, 'none');
  assert.equal(mount.querySelector('[data-light-rig-tpl="backlit-glass"]').style.display, 'none');

  // Switch to Artistic mode to test full colored 3-Point Light Dome, Backlit Glass, Rembrandt & dark-jewel
  mount.querySelector('#btn-studio-mode-artistic').click();
  assert.equal(mount.querySelector('#light-rig-color-field').style.display, '');
  assert.equal(mount.querySelector('[data-light-rig-tpl="backlit-glass"]').style.display, '');

  // 1) Quick template selection ("Backlit Glass")
  mount.querySelector('[data-light-rig-tpl="backlit-glass"]').click();
  assert.equal(modeBadge.textContent, 'Backlit Glass');
  assert.equal(emitted.at(-1).artisticProfile.lightRig.enabled, true);
  assert.equal(emitted.at(-1).artisticProfile.lightRig.template, 'backlit-glass');

  // 2) Switch to Rim slot (index 1) and disable it
  mount.querySelector('[data-light-slot="1"]').click();
  const slotEnabled = mount.querySelector('#light-rig-slot-enabled');
  slotEnabled.checked = false;
  slotEnabled.dispatchEvent('change');
  assert.equal(modeBadge.textContent, 'Custom');
  assert.equal(emitted.at(-1).artisticProfile.lightRig.lights[1].enabled, false);

  // 3) Dragging in the 2D Light Dome Pad moves active light (Rim) and re-enables it
  domeSvg.dispatchEvent('pointerdown', { clientX: 165, clientY: 75, pointerId: 1 });
  domeSvg.dispatchEvent('pointermove', { clientX: 172, clientY: 68, pointerId: 1 });
  domeSvg.dispatchEvent('pointerup', { clientX: 172, clientY: 68, pointerId: 1 });
  const draggedRim = emitted.at(-1).artisticProfile.lightRig.lights[1];
  assert.equal(draggedRim.enabled, true);
  assert.ok(draggedRim.azimuthDeg > 90 && draggedRim.azimuthDeg < 165, `Expected back-right azimuth, got ${draggedRim.azimuthDeg}`);

  // 4) Per-light physical sliders: Elevation, Intensity, Softness/Size, Distance, Color Temp & Color
  const elev = mount.querySelector('#light-rig-elevation');
  elev.value = '-20';
  elev.dispatchEvent('input');
  assert.equal(emitted.at(-1).artisticProfile.lightRig.lights[1].elevationDeg, -20);

  const inten = mount.querySelector('#light-rig-intensity');
  inten.value = '2.25';
  inten.dispatchEvent('input');
  assert.equal(emitted.at(-1).artisticProfile.lightRig.lights[1].intensity, 2.25);

  const size = mount.querySelector('#light-rig-size');
  size.value = '1.80';
  size.dispatchEvent('input');
  assert.equal(emitted.at(-1).artisticProfile.lightRig.lights[1].size, 1.8);

  const dist = mount.querySelector('#light-rig-distance');
  dist.value = '1.50';
  dist.dispatchEvent('input');
  assert.equal(emitted.at(-1).artisticProfile.lightRig.lights[1].distance, 1.5);

  const kelvin = mount.querySelector('#light-rig-kelvin');
  kelvin.value = '3200';
  kelvin.dispatchEvent('input');
  assert.equal(mount.querySelector('#light-rig-kelvin-val').textContent, '3200K');
  assert.match(emitted.at(-1).artisticProfile.lightRig.lights[1].color, /^#[0-9a-f]{6}$/);

  const col = mount.querySelector('#light-rig-color');
  col.value = '#38bdf8';
  col.dispatchEvent('change');
  assert.equal(emitted.at(-1).artisticProfile.lightRig.lights[1].color, '#38bdf8');

  // 5) Reset returns rig to Auto preset mode
  mount.querySelector('#btn-light-rig-reset').click();
  assert.equal(modeBadge.textContent, 'Auto');
  assert.equal(emitted.at(-1).artisticProfile.lightRig.enabled, false);
  assert.equal(emitted.at(-1).artisticProfile.lightRig.template, 'preset');

  // 6) Changing top Lighting preset resets manual lightRig cleanly to new preset dome defaults
  mount.querySelector('[data-light-rig-tpl="rembrandt"]').click();
  assert.equal(emitted.at(-1).artisticProfile.lightRig.enabled, true);
  const lightingSel = mount.querySelector('#studio-lighting-select');
  lightingSel.value = 'dark-jewel';
  lightingSel.dispatchEvent('change');
  assert.equal(emitted.at(-1).artisticProfile.lighting, 'dark-jewel');
  assert.equal(emitted.at(-1).artisticProfile.lightRig.enabled, false);
  assert.equal(modeBadge.textContent, 'Auto');
});

test('KS-03b/KS-04/KS-05/KS-06/KS-07/KS-11 UI regressions: seed honesty, CPU/GPU grade separation, ChemPLP units, 6-state MD, single-run export', () => {
  // KS-04: formatGradeMeta must never mislabel CPU or unknown grades as GPU
  assert.equal(formatGradeMeta('exact_deterministic').label, 'Exact Deterministic (CPU)');
  assert.equal(formatGradeMeta('cpu_seeded').label, 'CPU Seeded');
  assert.equal(formatGradeMeta('mixed_cpu_gpu_seeded').label, 'CPU Docking + GPU Affinity (Seeded)');
  assert.equal(formatGradeMeta('gpu_stochastic_seeded').label, 'GPU Stochastic Seeded');
  assert.equal(formatGradeMeta('external_unpinned').label, 'External Unpinned');
  assert.doesNotMatch(formatGradeMeta('unknown_device_seeded').label, /GPU/i);
  assert.doesNotMatch(formatGradeMeta('future_unrecognized_grade').label, /GPU/i);
  assert.doesNotMatch(formatGradeMeta('').label, /GPU/i);

  const exportCalls = [];
  const { mount, ui } = createMountedWorkbench({
    onTab5ExportAffinityCsv: (target) => exportCalls.push({ fmt: 'affinity_csv', target }),
    onTab5ExportXlsx: (target) => exportCalls.push({ fmt: 'xlsx', target }),
  });

  // KS-03b: Seed input disabled with engine-managed note for KITE Apex, enabled for AutoDock Vina
  const seedInput = mount.querySelector('#dock-seed-input');
  const seedHint = mount.querySelector('#dock-seed-hint');
  assert.equal(seedInput.disabled, true, 'KITE Apex dock does not support --seed and must disable input');
  assert.equal(seedHint.style.display, 'block');
  ui.setDockingConfig({ pipeline: 'vina', seed: 1337 });
  assert.equal(seedInput.disabled, false, 'AutoDock Vina supports --seed and must enable input');
  assert.equal(seedHint.style.display, 'none');
  assert.equal(ui.getDockingConfig().seed, 1337);
  ui.setDockingConfig({ pipeline: 'dock', profile: 'hop' });
  assert.equal(seedInput.disabled, true);
  assert.deepEqual(ui.getDockingConfig().search, {
    kite3_grid_lbfgs: false,
    qvina_mc_bfgs: false,
    gnina_physics_search: false,
    kite_ga_chemplp: true,
    kite2_diffusion: false,
  });

  // KS-05: kite_ga ChemPLP native score must NOT show bogus 'kcal' suffix in breakdown
  ui.setDockingResult({
    run_id: 1,
    complex_id: '2HYY',
    pipeline: 'dock',
    profile: 'hop',
    engine_mode: 'kite-apex:hop',
    active_engines: ['kite_ga'],
    cnn_device: 'cpu',
    compute_backend: 'cpu (25 CPU workers)',
    seed: 20261201,
    poses: [
      {
        pose_id: 1,
        source_engine: 'kite_ga',
        cnn_score: 0.855,
        cnn_affinity_pk: 8.4315,
        native_score: -79.49,
        affinity_kcal: -11.5,
        ligand_efficiency: 0.31,
        crystal_rmsd_angstrom: 0.88,
        hbond_count: 3,
        boltz2_affinity: {
          affinity_rank: 1,
          est_pk: 7.42,
          s_rank: 0.81,
          p_bind: 0.94,
          y_hat_log10_um: -1.42,
          head1: -1.4,
          head2: -1.44,
          prob1: 0.95,
          prob2: 0.93,
          msa_source: 'query_only',
        },
      },
    ],
  });
  const breakdownHtml = mount.querySelector('#dock-pose-breakdown').innerHTML;
  assert.match(breakdownHtml, /Native \(ChemPLP\)<\/span>-79\.49<\/span>/);
  assert.doesNotMatch(breakdownHtml, /-79\.49\s*kcal/i);
  assert.match(breakdownHtml, /ΔG_CNN<\/span>-11\.50 kcal\/mol/);
  const analyzeBadge = mount.querySelector('#analyze-pose-badge').textContent;
  assert.match(analyzeBadge, /CNN 0\.855/);
  assert.match(analyzeBadge, /pK 8\.43/);

  // KS-07: Single-run rescore enables Tab 5 Affinity CSV & Excel .xlsx targeting run_id=1
  const affCsvBtn = mount.querySelector('#btn-aff5-export-csv');
  const affXlsxBtn = mount.querySelector('#btn-aff5-export-xlsx');
  assert.equal(affCsvBtn.disabled, false, 'Single-run rescore should enable Affinity CSV');
  assert.equal(affXlsxBtn.disabled, false, 'Single-run rescore should enable Excel .xlsx');
  affCsvBtn.click();
  affXlsxBtn.click();
  assert.deepEqual(exportCalls[0], {
    fmt: 'affinity_csv',
    target: {
      kind: 'run',
      runId: 1,
      csvLabel: 'Run Affinity CSV',
      xlsxLabel: 'Run Excel .xlsx',
      hint: 'Active export target: Run #1 (1 poses, 1 Boltz-2 scored).',
    },
  });
  assert.equal(exportCalls[1].fmt, 'xlsx');
  assert.equal(exportCalls[1].target.kind, 'run');
  assert.equal(exportCalls[1].target.runId, 1);

  // KS-07 + KS-09: Batch then newer Single-Run Rescore must NOT silently export the stale batch!
  ui.setBatchReport({
    batch_id: 'batch_old_0001',
    complex_id: '2HYY',
    total_ligands: 2,
    completed_ligands: 2,
    boltz2_affinity_enabled: true,
    results: [{ ligand_id: 'L1', ligand_name: 'L1', poses: [] }],
  });
  affCsvBtn.click();
  assert.equal(exportCalls.at(-1).target.kind, 'batch');
  assert.equal(exportCalls.at(-1).target.batchId, 'batch_old_0001');

  ui.setDockingResult({
    run_id: 2,
    complex_id: '2HYY',
    pipeline: 'dock',
    profile: 'hop',
    poses: [{ pose_id: 1, source_engine: 'kite_ga', affinity_kcal: -11.0, boltz2_affinity: { est_pk: 7.5, s_rank: 0.8, p_bind: 0.9 } }],
  });
  affCsvBtn.click();
  assert.equal(exportCalls.at(-1).target.kind, 'run');
  assert.equal(exportCalls.at(-1).target.runId, 2);

  // KS-07: Universal score batch disables CSV/XLSX with explicit explanatory hint
  ui.setTab5UniversalBatchReport({
    total_items: 1,
    completed_items: 1,
    items: [{ case_id: 'ext_1', hybrid_pk: 7.1 }],
  });
  assert.equal(affCsvBtn.disabled, true);
  assert.equal(affXlsxBtn.disabled, true);
  assert.match(mount.querySelector('#aff5-export-hint').textContent, /external Score-Batch/i);

  // KS-09: resetTab5SessionState clears stale state
  ui.resetTab5SessionState();
  assert.equal(affCsvBtn.disabled, true);
  assert.equal(mount.querySelector('#aff5-dock-source-badge').textContent, 'Standby');

  // KS-11: Tab 5 seed=0 must not be silently replaced by 20261201
  const aff5Seed = mount.querySelector('#aff5-seed-input');
  aff5Seed.value = '0';
  assert.equal(ui.getTab5AffinityConfig().affinity_seed, 0);

  // KS-06: 6-state MD empty/loading/error/zero-findings/findings separation
  const hbBody = mount.querySelector('#md-hbonds-tbody');
  const metalList = mount.querySelector('#md-metals-list');
  // State 1: Unloaded
  assert.doesNotMatch(hbBody.innerHTML, /No persistent H-bonds found/);
  assert.doesNotMatch(metalList.innerHTML, /No coordinated metals in solute/);
  assert.match(renderMdContactsChartSvg(null, { emptyState: { hasSession: false, busy: false, error: null } }), /Load a topology/);
  // State 2: Loaded (1 Zn metal), NOT analyzed yet -> must NOT claim "No coordinated metals in solute"
  ui.setMdSession({
    session_id: 'md_ca1',
    title: 'CA1',
    frame_count: 1001,
    solute_atoms: 3989,
    protein_atoms: 3964,
    ligand_atoms: 24,
    metal_atoms: 1,
    start_time_ps: 0,
    end_time_ps: 100000,
    has_box: true,
  });
  assert.doesNotMatch(hbBody.innerHTML, /No persistent H-bonds found/);
  assert.doesNotMatch(metalList.innerHTML, /No coordinated metals in solute/);
  assert.match(metalList.innerHTML, /1 loaded metal atom/);
  assert.match(renderMdRmsdChartSvg(null, { emptyState: { hasSession: true, busy: false, error: null } }), /Run Trajectory Analytics/);
  assert.match(renderMdRmsfChartSvg(null, { emptyState: { hasSession: true, busy: false, error: null } }), /Run Trajectory Analytics/);
  // State 3: Running
  ui.setMdBusy(true, 'Analyzing...');
  assert.match(hbBody.innerHTML, /Running trajectory analytics/);
  assert.match(metalList.innerHTML, /Running trajectory analytics/);
  // State 4: Failed
  ui.setMdBusy(false);
  ui.setMdAnalyzeError('corrupt XTC header');
  assert.match(hbBody.innerHTML, /Trajectory analysis failed: corrupt XTC header/);
  assert.doesNotMatch(metalList.innerHTML, /No coordinated metals in solute/);
  // State 5: Completed with 0 findings -> ONLY NOW show negative scientific messages
  ui.setMdAnalysisReport({
    session_id: 'md_ca1',
    analyzed_frames: 10,
    compute_ms: 42,
    frames: [{ frame_index: 0, time_ps: 0, backbone_rmsd_angstrom: 0, rg_angstrom: 17.5 }],
    rmsf: [],
    hbonds: [],
    metals: [],
  });
  assert.match(hbBody.innerHTML, /No persistent H-bonds found above cutoff/);
  assert.match(metalList.innerHTML, /No coordinated metals in solute/);
  // State 6: Completed with findings
  ui.setMdAnalysisReport({
    session_id: 'md_ca1',
    analyzed_frames: 10,
    compute_ms: 55,
    frames: [{ frame_index: 0, time_ps: 0, backbone_rmsd_angstrom: 1.2, rg_angstrom: 17.6 }],
    rmsf: [],
    hbonds: [{ protein_res_name: 'HIS', protein_chain: 'A', protein_res_seq: 96, protein_atom: 'NE2', partner_label: 'LIG:262', partner_atom: 'N1', occupancy_pct: 88, mean_distance_angstrom: 2.9 }],
    metals: [{ metal_label: 'ZN:L:261', element: 'ZN', mean_coord_number: 2.0, donors: [{ donor_label: 'HIS A:96', donor_atom: 'NE2', occupancy_pct: 100 }] }],
  });
  assert.match(hbBody.innerHTML, /HIS A:96/);
  assert.match(metalList.innerHTML, /Mean CN 2\.00/);
});

test('KS-01/KS-02/KS-10 main.js end-to-end: 3x consecutive rescores, cancel/delayed stale response, and campaign/non-campaign saveProject', async (t) => {
  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const activeIntervals = [];
  const clearedIntervals = [];
  const appMount = new MockElement('div', { id: 'app' });

  const bridgeRealUrl = new URL('../../bridge/src/index.js', import.meta.url).href;
  const uiRealUrl = new URL('../src/index.js', import.meta.url).href;
  const sceneRealUrl = new URL('../../scene/src/index.js', import.meta.url).href;

  const state = {
    rescoreResolvers: [],
    rescoreCalls: 0,
    saveCalls: [],
    saveMode: 'ok',
    auditCalls: 0,
    runExportCalls: [],
    molstarPill: '',
  };

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@kite-studio/ui/theme.css') return { shortCircuit: true, url: 'kite-ks-mock:///theme.css' };
      if (specifier === '@kite-studio/ui') return { shortCircuit: true, url: uiRealUrl };
      if (specifier === '@kite-studio/scene') return { shortCircuit: true, url: sceneRealUrl };
      if (specifier === '@kite-studio/viewer-molstar') return { shortCircuit: true, url: 'kite-ks-mock:///molstar' };
      if (specifier === '@kite-studio/studio-pathtracer') return { shortCircuit: true, url: 'kite-ks-mock:///studio' };
      if (specifier === '@kite-studio/bridge') return { shortCircuit: true, url: `kite-ks-bridge:///${encodeURIComponent(bridgeRealUrl)}` };
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-ks-mock:///theme.css') return { shortCircuit: true, format: 'module', source: 'export default "";' };
      if (url === 'kite-ks-mock:///molstar') {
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
              resize() {}
              getStats() { return { fps: 60 }; }
              getCameraSnapshot() { return { position: [0,0,40], target: [0,0,0], up: [0,1,0], fovDeg: 40 }; }
              setCameraSnapshot() {}
            }
          `,
        };
      }
      if (url === 'kite-ks-mock:///studio') {
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            ${STUDIO_PATHTRACER_BLENDER_REEXPORTS}
            export const COMPLEX_CONFIGS = { '2HYY': { title: 'Human ABL1 Kinase (2HYY)', ligandRes: 'STI' }, '3HTB': { title: 'T4 Lysozyme (3HTB)', ligandRes: 'JZ4' } };
            export const PRESET_DEFINITIONS = [{ id: 'active-scene', label: 'Active Scene' }];
            export class StudioEngine {
              async init() {}
              async setComplexFromPdb() {}
              async setSceneAppearance() {}
              async setPreset() {}
              setOverlayLabels() {}
              setLabelLayer() {}
              getCameraSnapshot() { return { position: [0,0,40], target: [0,0,0], up: [0,1,0], fovDeg: 40 }; }
              async applyCameraSnapshot(s) { return s; }
              resize() {}
              getState() { return { stage: 'standby', complete: false }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-ks-bridge:///')) {
        const realHref = decodeURIComponent(url.slice('kite-ks-bridge:///'.length));
        return {
          shortCircuit: true,
          format: 'module',
          source: `
            import * as realBridge from ${JSON.stringify(realHref)};
            export * from ${JSON.stringify(realHref)};
            export function createKiteBridge(options) {
              const b = realBridge.createKiteBridge(options);
              Object.defineProperty(b, 'transportKind', { get: () => 'ws', configurable: true });
              const S = globalThis.__KS_TEST_STATE__;
              b.runDockingJob = async (spec) => ({
                run_id: 1,
                complex_id: spec.complex_id || '2HYY',
                pipeline: 'dock',
                profile: 'hop',
                engine_mode: 'kite-apex:hop',
                active_engines: ['kite_ga'],
                cnn_device: 'cpu',
                compute_backend: 'cpu (25 CPU workers)',
                seed: 20261201,
                grid_box: spec.grid_box,
                ligand_centroid: [14.8, 16.8, 17.2],
                poses: [{
                  pose_id: 1,
                  source_engine: 'kite_ga',
                  cnn_score: 0.855,
                  cnn_affinity_pk: 8.4315,
                  native_score: -79.49,
                  affinity_kcal: -11.5,
                  crystal_rmsd_angstrom: 0.88,
                  hbond_count: 3,
                  coords_centered: new Array(37 * 3).fill(0),
                }],
              });
              b.runApexRescore = async (req, { onProgress } = {}) => {
                S.rescoreCalls += 1;
                const callNum = S.rescoreCalls;
                onProgress?.({ percent: 50, stage: 'Boltz-2 scoring', elapsed_ms: 500 });
                if (S.deferNextRescore) {
                  S.deferNextRescore = false;
                  return await new Promise((resolve, reject) => {
                    S.rescoreResolvers.push({ callNum, resolve, reject });
                  });
                }
                if (S.failNextRescore) {
                  S.failNextRescore = false;
                  throw new Error('simulated GPU OOM');
                }
                onProgress?.({ percent: 100, stage: 'Complete', elapsed_ms: 900 });
                return {
                  updated_run: {
                    run_id: 1,
                    complex_id: '2HYY',
                    pipeline: 'dock',
                    profile: 'hop',
                    engine_mode: 'kite-apex:hop',
                    active_engines: ['kite_ga'],
                    cnn_device: 'cpu',
                    seed: 20261201,
                    grid_box: { center: [14.8, 16.8, 17.2], size: [20, 20, 20], padding_angstrom: 4 },
                    ligand_centroid: [14.8, 16.8, 17.2],
                    boltz2_affinity: { n_poses_scored: 1, hybrid_pk: 7.4 + callNum * 0.01, gpu_device: 'RTX 4070' },
                    poses: [{
                      pose_id: 1,
                      source_engine: 'kite_ga',
                      cnn_score: 0.855,
                      cnn_affinity_pk: 8.4315,
                      native_score: -79.49,
                      affinity_kcal: -11.5,
                      crystal_rmsd_angstrom: 0.88,
                      hbond_count: 3,
                      coords_centered: new Array(37 * 3).fill(0),
                      boltz2_affinity: { affinity_rank: 1, est_pk: 7.4 + callNum * 0.01, s_rank: 0.81, p_bind: 0.94 },
                    }],
                  },
                };
              };
              b.saveProject = async (req) => {
                S.saveCalls.push(req);
                if (S.saveMode === 'cancel') return { saved: false, cancelled: true };
                if (S.saveMode === 'fail') throw new Error('disk full');
                return { saved: true, cancelled: false, path: 'C:/tmp/test.kiteproj', summary: { archive_bytes: 1234 } };
              };
              b.getProjectAudit = async () => {
                S.auditCalls += 1;
                return { active_project: null, integrity: null, run_manifests: [] };
              };
              b.exportRunAffinityResults = async (runId, format) => {
                S.runExportCalls.push({ runId, format });
                return { filename: 'run_0001_affinity.csv', mimeType: 'text/csv', bytes: new Uint8Array([65, 66]) };
              };
              return b;
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  globalThis.__KS_TEST_STATE__ = state;
  globalThis.window = {
    location: { search: '', origin: 'http://localhost:5180' },
    crossOriginIsolated: false,
    addEventListener() {},
  };
  globalThis.document = {
    getElementById(id) { return id === 'app' ? appMount : null; },
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  const prevClearInterval = globalThis.clearInterval;
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };
  globalThis.clearInterval = (id) => {
    clearedIntervals.push(id);
    return prevClearInterval(id);
  };

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) prevClearInterval(id);
    globalThis.setInterval = prevSetInterval;
    globalThis.clearInterval = prevClearInterval;
    delete globalThis.__KS_TEST_STATE__;
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRaf;
  });

  const mainUrl = new URL('../../../apps/shell-tauri/src/main.js?ksBetaFixTest=1', import.meta.url).href;
  await import(mainUrl);
  const deadline = Date.now() + 5000;
  while (!globalThis.window.__KITE_STUDIO__ && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
  const api = globalThis.window.__KITE_STUDIO__;
  assert.ok(api, 'window.__KITE_STUDIO__ should initialize');

  await api.runDocking({ profile: 'hop' });
  // KS-05: 3D Mol* pill must show explicit CNN + pK + ΔG_CNN provenance (not bare kcal/mol)
  const molPill = appMount.querySelector('#molstar-pill')?.textContent || '';
  assert.match(molPill, /CNN 0\.855/);
  assert.match(molPill, /ΔG_CNN -11\.50 kcal\/mol/);

  // KS-01: 3 consecutive Tab 5 Rescore Active Run calls must NEVER lock buttons or leave interval running
  const btnRescore = appMount.querySelector('#btn-aff5-rescore-active-run');
  const btnValidate = appMount.querySelector('#btn-aff5-validate');
  const runBadge = appMount.querySelector('#aff5-run-status-badge');
  for (let i = 1; i <= 3; i += 1) {
    const preCleared = clearedIntervals.length;
    await api.runApexRescore({ fromTab5: true });
    assert.equal(btnRescore.disabled, false, `Rescore #${i} must re-enable Rescore Active Run button`);
    assert.equal(btnValidate.disabled, false, `Rescore #${i} must re-enable Evaluate Benchmark button`);
    assert.match(runBadge.textContent, /^Complete/, `Rescore #${i} badge must reach Complete`);
    assert.ok(clearedIntervals.length > preCleared, `Rescore #${i} must clear progress setInterval`);
  }

  // KS-01 error path: failure must release busy state cleanly
  state.failNextRescore = true;
  await assert.rejects(() => api.runApexRescore({ fromTab5: true }), /simulated GPU OOM/);
  assert.equal(btnRescore.disabled, false);
  assert.equal(runBadge.textContent, 'Failed');

  // KS-01/KS-10 cancel + delayed stale response: cancelled op releases UI immediately and delayed settlement does not break newer op
  state.deferNextRescore = true;
  const stalePromise = api.runApexRescore({ fromTab5: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(btnRescore.disabled, true, 'in-flight rescore must disable buttons');
  api.cancelRescoreState('User cancelled test');
  assert.equal(btnRescore.disabled, false, 'cancellation must immediately re-enable buttons');
  assert.equal(runBadge.textContent, 'Cancelled');

  // Start a newer deferred rescore (#2) while #1 is still unresolved
  state.deferNextRescore = true;
  const freshPromise = api.runApexRescore({ fromTab5: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(btnRescore.disabled, true, 'newer rescore #2 must hold busy lock');
  // Resolve stale #1 first -> MUST NOT unlock #2 or overwrite run result!
  state.rescoreResolvers[0].resolve({
    updated_run: {
      run_id: 1,
      complex_id: '2HYY',
      pipeline: 'dock',
      profile: 'hop',
      poses: [{ pose_id: 1, source_engine: 'kite_ga', affinity_kcal: -99.9, coords_centered: new Array(37 * 3).fill(0) }],
    },
  });
  await stalePromise;
  assert.equal(btnRescore.disabled, true, 'stale rescore #1 finishing must NOT unlock active rescore #2');
  assert.notEqual(api.getDockingResult().poses[0].affinity_kcal, -99.9, 'stale rescore #1 must NOT overwrite result');

  // Now resolve fresh #2 -> unlocks cleanly
  state.rescoreResolvers[1].resolve({
    updated_run: {
      run_id: 1,
      complex_id: '2HYY',
      pipeline: 'dock',
      profile: 'hop',
      poses: [{ pose_id: 1, source_engine: 'kite_ga', cnn_score: 0.855, cnn_affinity_pk: 8.4315, affinity_kcal: -11.5, coords_centered: new Array(37 * 3).fill(0), boltz2_affinity: { affinity_rank: 1, est_pk: 7.99, s_rank: 0.85, p_bind: 0.97 } }],
    },
  });
  await freshPromise;
  assert.equal(btnRescore.disabled, false, 'fresh rescore #2 completion must re-enable buttons');
  assert.equal(api.getDockingResult().poses[0].boltz2_affinity.est_pk, 7.99);

  // KS-02: saveProject (non-campaign, campaign, cancel, and error propagation — zero ReferenceError!)
  const auditBefore = state.auditCalls;
  const resNoCamp = await api.saveProject({ title: 'No Campaign', campaign: null });
  assert.equal(resNoCamp.saved, true);
  assert.equal(state.auditCalls, auditBefore + 1);

  const resWithCamp = await api.saveProject({ title: 'With Campaign', campaign: { name: 'C1' } });
  assert.equal(resWithCamp.saved, true);
  assert.equal(state.auditCalls, auditBefore + 2);

  state.saveMode = 'cancel';
  const resCancel = await api.saveProject({ title: 'Cancelled' });
  assert.equal(resCancel.cancelled, true);
  assert.equal(state.auditCalls, auditBefore + 2, 'cancelled save must not trigger audit refresh');

  state.saveMode = 'fail';
  await assert.rejects(() => api.saveProject({ title: 'Fails' }), /disk full/);
});

test('3D ergonomic interactions: sequence double-click focuses separately from click, label pin toggles, and viewer context menu runs actions', () => {
  const mount = new MockElement('div');
  const prevDoc = globalThis.document;
  const docListeners = new Map();
  globalThis.document = {
    createElement: (tag) => new MockElement(tag),
    body: mount,
    addEventListener(type, fn) {
      if (!docListeners.has(type)) docListeners.set(type, []);
      docListeners.get(type).push(fn);
    },
    removeEventListener(type, fn) {
      const arr = docListeners.get(type);
      if (!arr) return;
      const idx = arr.indexOf(fn);
      if (idx >= 0) arr.splice(idx, 1);
    },
  };
  try {
    const selectedEvents = [];
    const dblFocusedEvents = [];
    const labelCfgs = [];
    const ui = createWorkbenchUI({
      mount,
      complexes: [{ id: '2HYY', title: '2HYY' }],
      presets: [{ id: 'active-scene', label: 'Active' }],
      initialComplex: '2HYY',
      initialPreset: 'active-scene',
      initialTab: 'analyze',
      onSelectSequenceResidue: (r) => selectedEvents.push(r),
      onDoubleClickSequenceResidue: (r) => dblFocusedEvents.push(r),
      onResidueLabelConfigChange: (cfg) => labelCfgs.push(cfg),
    });

    ui.setSequenceReport({
      complex_id: '2HYY',
      chains: [
        {
          chain: 'A',
          residues: [
            { chain: 'A', res_seq: 315, res_name: 'THR', code1: 'T', ss: 'coil', is_pocket: true },
            { chain: 'A', res_seq: 318, res_name: 'MET', code1: 'M', ss: 'helix', is_pocket: true },
          ],
        },
      ],
      selectable_atoms: [],
    });

    const thrBtn = mount.querySelector('[data-seq-key="A:315"]');
    assert.ok(thrBtn);
    thrBtn.click();
    assert.equal(selectedEvents.length, 1, 'single click on sequence strip selects residue');
    assert.equal(dblFocusedEvents.length, 0, 'single click on sequence strip must NOT trigger double-click focus');

    thrBtn.dispatchEvent('dblclick');
    assert.equal(dblFocusedEvents.length, 1, 'double-click on sequence strip triggers focus callback');
    assert.equal(dblFocusedEvents[0].res_seq, 315);

    // Toggle pin labels ON then OFF cleanly
    assert.equal(ui.togglePinResidueLabels(['A:315']), true);
    assert.ok(labelCfgs.at(-1).pinnedKeys.includes('A:315'));
    assert.equal(ui.togglePinResidueLabels(['A:315']), false);
    assert.ok(!labelCfgs.at(-1).pinnedKeys.includes('A:315'));

    // 3D quick context menu opens, executes clicked item, and auto-dismisses
    let ctxRan = 0;
    ui.showViewerContextMenu({
      title: 'A:THR315',
      subtitle: 'Residue',
      clientX: 120,
      clientY: 160,
      items: [
        { label: 'Focus A:THR315', shortcut: 'Dbl-Click', onClick: () => { ctxRan += 1; } },
      ],
    });
    assert.equal(ui.isViewerContextMenuOpen(), true);
    const menuItem = mount.querySelector('[data-ctx-idx="0"]');
    assert.ok(menuItem);
    menuItem.click();
    assert.equal(ctxRan, 1);
    assert.equal(ui.isViewerContextMenuOpen(), false);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('KS-99: createWorkbenchUI cleans up topbar focus and resize listeners on remount and dispose', () => {
  const prevWin = globalThis.window;
  const winResizeListeners = new Set();
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 960,
    addEventListener(type, fn) {
      if (type === 'resize') winResizeListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'resize') winResizeListeners.delete(fn);
    },
  };
  try {
    const mount = new MockElement('div');
    const baseOpts = {
      mount,
      complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
      presets: [{ id: 'studio-clay', label: 'Studio Clay' }],
      initialComplex: '2HYY',
      initialPreset: 'studio-clay',
      transportKind: 'tauri-ipc',
    };

    const ui1 = createWorkbenchUI(baseOpts);
    assert.equal(winResizeListeners.size, 1, 'First mount attaches exactly one window resize listener');
    const toolbar1 = mount.querySelector('.kite-toolbar-controls');
    assert.ok(toolbar1);

    // Remount on the same mount container: old listener MUST be cleaned up, count remains 1!
    const ui2 = createWorkbenchUI(baseOpts);
    assert.equal(winResizeListeners.size, 1, 'Remount replaces previous resize listener instead of leaking');

    // Disposing the stale handle must not break the active remounted handle
    ui1.dispose();
    assert.equal(winResizeListeners.size, 1, 'Disposing superseded handle leaves active remount intact');

    // Disposing the active handle removes all listeners cleanly (idempotent)
    ui2.dispose();
    assert.equal(winResizeListeners.size, 0, 'Active dispose removes window resize listener');
    ui2.dispose();
    assert.equal(winResizeListeners.size, 0, 'Second dispose is idempotent');
  } finally {
    globalThis.window = prevWin;
  }
});

test('Tab 2 4-group segmented navigation maps Analyze cards cleanly and syncs Contacts badge', () => {
  const mount = new MockElement('div');
  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'studio-clay', label: 'Studio Clay' }],
    initialComplex: '2HYY',
    initialPreset: 'studio-clay',
    initialTab: 'analyze',
    transportKind: 'tauri-ipc',
  });

  const panel = mount.querySelector('#panel-analyze');
  assert.equal(panel.dataset.analyzeSection, 'view');
  assert.equal(ui.getAnalyzeSection(), 'view');

  const expectedGroups = [
    ['#residue-labels-card', 'view'],
    ['#analyze-view-optics-card', 'view'],
    ['#diagram-2d-card', 'contacts'],
    ['#pose-comparison-card', 'contacts'],
    ['#superpose-card', 'validate'],
    ['#density-studio-card', 'validate'],
    ['#medchem-lab-card', 'validate'],
    ['#pharmacophore-card', 'validate'],
    ['#pocket-hunter-card', 'explore'],
    ['#mutation-lab-card', 'explore'],
    ['#hydrosite-card', 'explore'],
    ['#trust-shield-card', 'explore'],
  ];
  for (const [sel, expected] of expectedGroups) {
    const el = mount.querySelector(sel);
    assert.ok(el, `Expected ${sel} in #panel-analyze`);
    assert.equal(el.dataset.analyzeGroup, expected, `Expected ${sel} in group ${expected}`);
  }

  for (const sec of ['contacts', 'validate', 'explore', 'view']) {
    const btn = mount.querySelector(`[data-analyze-tab="${sec}"]`);
    assert.ok(btn);
    btn.click();
    assert.equal(panel.dataset.analyzeSection, sec);
    assert.equal(ui.getAnalyzeSection(), sec);
    assert.equal(btn.getAttribute('aria-selected'), 'true');
  }

  ui.setInteractions([
    { kind: 'HydrogenBond', residue: 'ASP 81', protein_atom: 'OD1', ligand_atom: 'N1', distance_angstrom: 2.8 },
    { kind: 'Hydrophobic', residue: 'LEU 42', protein_atom: 'CD1', ligand_atom: 'C5', distance_angstrom: 3.6 },
  ]);
  assert.equal(mount.querySelector('#analyze-contacts-tab-pill').textContent, '2');

  ui.dispose();
});

test('Tab 1 3-step badges, compact Auto-Prep, smart installed-engine filter, and contextual Next-Step bar', () => {
  const mount = new MockElement('div');
  const tabsSeen = [];
  let sentToStudio = 0;
  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'studio-clay', label: 'Studio Clay' }],
    initialComplex: '2HYY',
    initialPreset: 'studio-clay',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
    onTabChange: (t) => tabsSeen.push(t),
    onSendToStudio: () => {
      sentToStudio += 1;
    },
  });

  // 1-2-3 step badges
  const steps = Array.from(mount.querySelectorAll('#panel-docking .kite-step-num')).map((n) => n.textContent.trim());
  assert.deepEqual(steps, ['1', '2', '3']);

  // Clean receptor auto-collapses Auto-Prep card with 1-line summary
  const prepCard = mount.querySelector('#card-dock-prep');
  ui.setReceptorPrep({
    protein_atoms: 2140,
    ligand_atoms: 32,
    water_count: 0,
    metal_cofactors: [],
    warnings: [],
    het_group_decisions: [],
    stripped_buffer_atoms: 0,
  });
  assert.equal(prepCard.dataset.prepCollapsed, '1');
  assert.match(mount.querySelector('#prep-compact-summary').textContent, /2,140 protein atoms/);

  // Warning / metal cofactor auto-expands prep card for scientific safety
  ui.setReceptorPrep({
    protein_atoms: 2140,
    ligand_atoms: 32,
    water_count: 4,
    metal_cofactors: ['ZN A:301'],
    warnings: ['Preserved catalytic metal ZN A:301'],
    het_group_decisions: [],
    stripped_buffer_atoms: 0,
  });
  assert.equal(prepCard.dataset.prepCollapsed, '0');

  // Manual toggle collapses back cleanly
  const prepToggle = mount.querySelector('#btn-prep-details-toggle');
  prepToggle.click();
  assert.equal(prepCard.dataset.prepCollapsed, '1');
  assert.equal(prepToggle.getAttribute('aria-expanded'), 'false');

  // Smart installed-engine filtering hides uninstalled non-active engines until + More is clicked
  mount.querySelector('[data-dock-pipeline="vina"]').click();
  ui.setEngineCatalog([
    { id: 'vina', name: 'AutoDock Vina', state: 'bundled' },
    { id: 'kite_apex', name: 'KITE Apex', state: 'available_to_install' },
    { id: 'qvina2', name: 'QuickVina 2', state: 'available_to_install' },
    { id: 'qvina_w', name: 'QuickVina-W', state: 'available_to_install' },
    { id: 'smina', name: 'smina', state: 'available_to_install' },
    { id: 'gnina_standalone', name: 'GNINA', state: 'available_to_install' },
    { id: 'autodock_gpu', name: 'AutoDock-GPU', state: 'manual_download_only' },
  ]);
  const toggleEnginesBtn = mount.querySelector('#btn-dock-toggle-all-engines');
  assert.notEqual(toggleEnginesBtn.style.display, 'none');
  assert.match(toggleEnginesBtn.textContent, /\+ More \(8\)/);
  assert.equal(mount.querySelector('[data-dock-pipeline="vina"]').dataset.engineHidden, '0');
  assert.equal(mount.querySelector('[data-dock-pipeline="qvina2"]').dataset.engineHidden, '1');

  toggleEnginesBtn.click();
  assert.equal(toggleEnginesBtn.textContent, 'Ready Only');
  assert.equal(mount.querySelector('[data-dock-pipeline="qvina2"]').dataset.engineHidden, '0');

  // Contextual Next-Step bar routes directly from ranked poses into Tab 2 Contacts or Studio Render
  const nextBar = mount.querySelector('#dock-next-step-bar');
  assert.match(nextBar.getAttribute('style') || '', /display:\s*none/i);
  ui.setDockingResult({
    engine_mode: 'vina',
    poses: [{ pose_id: 1, rank: 1, affinity_kcal_mol: -9.4, rmsd_lb: 0.0, hbond_count: 3 }],
  }, 1);
  assert.equal(nextBar.style.display, 'flex');

  mount.querySelector('#btn-dock-next-contacts').click();
  assert.equal(ui.getActiveTab(), 'analyze');
  assert.equal(ui.getAnalyzeSection(), 'contacts');
  assert.ok(tabsSeen.includes('analyze'));

  mount.querySelector('#btn-dock-next-studio').click();
  assert.equal(sentToStudio, 1);

  ui.setDockingResult(null);
  assert.equal(nextBar.style.display, 'none');

  ui.dispose();
});

test('Tab 3 Studio Render uses single fluid flow: presets up top, on-demand Tune panel, collapsible secondary cards, zero extra tab bars', () => {
  const mount = new MockElement('div');
  let exported = 0;
  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'studio-clay', label: 'Studio Clay' }],
    initialComplex: '2HYY',
    initialPreset: 'studio-clay',
    initialTab: 'studio',
    transportKind: 'tauri-ipc',
    onExportPng: () => {
      exported += 1;
    },
  });

  // No nested Look/Scene/Layers tab bar or duplicate quick-sync buttons
  assert.equal(mount.querySelector('#studio-section-bar'), null);
  assert.equal(mount.querySelector('#studio-quick-actions-bar'), null);

  // Presets card appears BEFORE Camera/Lighting and Layers in natural workflow order
  const panel = mount.querySelector('#panel-studio');
  const childIds = panel.children.map((c) => c.id).filter(Boolean);
  assert.ok(
    childIds.indexOf('studio-style-presets-card') < childIds.indexOf('card-studio-scene-sync'),
    'Scientific/Legacy presets should precede Active Scene & Camera Sync'
  );
  assert.ok(
    childIds.indexOf('card-studio-scene-sync') < childIds.indexOf('component-materials-card'),
    'Active Scene & Camera Sync should precede Representation & Coloring'
  );
  assert.ok(
    childIds.indexOf('component-materials-card') < childIds.indexOf('studio-view-optics-card'),
    'Representation & Coloring should precede secondary View/Slice/Fog card'
  );
  assert.ok(
    childIds.indexOf('studio-view-optics-card') < childIds.indexOf('blender-bridge-card'),
    'View/Slice/Fog should precede External Blender bridge'
  );

  // Tune panel starts collapsed until user clicks any layer's Tune button, then closes via Done ×
  const tunePanel = mount.querySelector('#comp-tune-panel');
  assert.equal(tunePanel.dataset.tuneOpen, '0');
  mount.querySelector('[data-comp-tune="cartoon"]').click();
  assert.equal(tunePanel.dataset.tuneOpen, '1');
  mount.querySelector('#btn-comp-tune-close').click();
  assert.equal(tunePanel.dataset.tuneOpen, '0');

  // External Blender card starts compactly collapsed and expands in 1 click
  const blenderCard = mount.querySelector('#blender-bridge-card');
  const blenderToggle = mount.querySelector('#btn-blender-card-toggle');
  assert.equal(blenderCard.dataset.studioCardCollapsed, '1');
  blenderToggle.click();
  assert.equal(blenderCard.dataset.studioCardCollapsed, '0');
  assert.equal(blenderToggle.getAttribute('aria-expanded'), 'true');

  // View Optics starts collapsed when inactive and expands in 1 click
  const voptCard = mount.querySelector('#studio-view-optics-card');
  const voptToggle = mount.querySelector('#btn-studio-vopt-toggle');
  assert.equal(voptCard.dataset.studioCardCollapsed, '1');
  voptToggle.click();
  assert.equal(voptCard.dataset.studioCardCollapsed, '0');
  assert.equal(voptToggle.getAttribute('aria-expanded'), 'true');

  // Sticky bottom Export PNG button delegates cleanly to PNG export handler
  mount.querySelector('#btn-studio-sticky-export-png').click();
  assert.equal(exported, 1);

  // Inline Surface Coloring dropdown exposes Electrostatic, Hydrophobic/Hydrophilic, SASA, pLDDT directly on layer row & syncs with Tab 2
  const inlineSurfColor = mount.querySelector('[data-comp-colormode="surface"]');
  const tab2SurfColor = mount.querySelector('#surface-colormode-select');
  assert.ok(inlineSurfColor && tab2SurfColor);
  assert.ok(inlineSurfColor.innerHTML.includes('Electrostatic (ESP)'));
  assert.ok(inlineSurfColor.innerHTML.includes('Hydrophobic / Hydrophilic (MLP)'));
  assert.ok(inlineSurfColor.innerHTML.includes('SASA Exposure'));

  inlineSurfColor.value = 'electrostatic';
  inlineSurfColor.dispatchEvent('change');
  assert.equal(ui.getSceneAppearance().components.surface.colorMode, 'electrostatic');
  assert.equal(ui.getSceneAppearance().components.surface.visible, true);
  assert.equal(tab2SurfColor.value, 'electrostatic');

  tab2SurfColor.value = 'lipophilicity';
  tab2SurfColor.dispatchEvent('change');
  assert.equal(ui.getSceneAppearance().components.surface.colorMode, 'lipophilicity');
  assert.equal(inlineSurfColor.value, 'lipophilicity');

  ui.dispose();
});

test('Tab 4 MD Analysis 3-step guided flow, collapsible cutoffs/raw-exports/movie card, and Welcome Fetch PDB shortcut work', () => {
  const mount = new MockElement('div');
  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'studio-clay', label: 'Studio Clay' }],
    initialComplex: '2HYY',
    initialPreset: 'studio-clay',
    initialTab: 'md',
    transportKind: 'tauri-ipc',
  });

  // Tab 4 has 1-2-3 guided steps
  const mdSteps = Array.from(mount.querySelectorAll('#panel-md .kite-step-num')).map((n) => n.textContent.trim());
  assert.deepEqual(mdSteps, ['1', '2', '3']);

  // Advanced cutoffs and 9 raw CSV/PDB/SVG exports are neatly housed in <details> while keeping all IDs intact
  const advParams = mount.querySelector('#md-advanced-params-details');
  assert.ok(advParams && advParams.querySelector('#md-hbond-cutoff') && advParams.querySelector('#md-fel-temp'));
  const rawExports = mount.querySelector('#md-raw-exports-details');
  assert.ok(rawExports && rawExports.querySelector('#btn-md-export-ts') && rawExports.querySelector('#btn-md-export-medoids'));

  // MD Movie card starts collapsed and expands in 1 click
  const movieCard = mount.querySelector('#md-movie-card');
  const movieToggle = mount.querySelector('#btn-md-movie-toggle');
  assert.equal(movieCard.dataset.mdCardCollapsed, '1');
  movieToggle.click();
  assert.equal(movieCard.dataset.mdCardCollapsed, '0');
  assert.equal(movieToggle.getAttribute('aria-expanded'), 'true');

  // Welcome screen exposes Fetch PDB / AlphaFold shortcut
  const welcomeOnlineBtn = mount.querySelector('#btn-welcome-online-db');
  assert.ok(welcomeOnlineBtn);
  welcomeOnlineBtn.click();
  assert.equal(mount.querySelector('#online-hub-backdrop').style.display, 'flex');

  ui.dispose();
});

test('Tab 5 Affinity 3-step guided flow, collapsible GPU/MSA cards, batch-only cap, endpoint drawer, and dock auto-expand work', () => {
  const mount = new MockElement('div');
  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'studio-clay', label: 'Studio Clay' }],
    initialComplex: '2HYY',
    initialPreset: 'studio-clay',
    initialTab: 'affinity',
    transportKind: 'tauri-ipc',
  });

  // Tab 5 exposes 1-2-3 guided steps
  const affSteps = Array.from(mount.querySelectorAll('#panel-affinity .kite-step-num')).map((n) => n.textContent.trim());
  assert.deepEqual(affSteps, ['1', '2', '3']);

  // Top GPU card & Step 2 Scoring/MSA card start compactly collapsed and expand in 1 click,
  // while #aff5-engine-installer-slot stays outside the collapsible body
  const gpuCard = mount.querySelector('#aff5-gpu-card');
  const gpuToggle = mount.querySelector('#btn-aff5-gpu-toggle');
  const gpuBody = mount.querySelector('#aff5-gpu-details-body');
  assert.equal(gpuCard.dataset.affCardCollapsed, '1');
  assert.ok(gpuCard.querySelector('#aff5-engine-installer-slot'));
  assert.equal(gpuBody.querySelector('#aff5-engine-installer-slot'), null);
  gpuToggle.click();
  assert.equal(gpuCard.dataset.affCardCollapsed, '0');
  assert.equal(gpuToggle.getAttribute('aria-expanded'), 'true');

  const featCard = mount.querySelector('#aff5-featurizer-card');
  const featToggle = mount.querySelector('#btn-aff5-featurizer-toggle');
  const basinBadge = mount.querySelector('#aff5-basin-badge');
  assert.equal(featCard.dataset.affCardCollapsed, '1');
  assert.equal(basinBadge.textContent, 'Hybrid · Top-3 · Offline');
  featToggle.click();
  assert.equal(featCard.dataset.affCardCollapsed, '0');
  const topKSel = mount.querySelector('#aff5-top-k-select');
  topKSel.value = '5';
  topKSel.dispatchEvent('change');
  assert.equal(basinBadge.textContent, 'Hybrid · Top-5 · Offline');

  // Stage-B Batch Cap hides on single scope and shows on batch scope
  const scopeSel = mount.querySelector('#aff5-apex-scope');
  const topNRow = mount.querySelector('#aff5-top-n-row');
  assert.equal(topNRow.style.display, 'none');
  scopeSel.value = 'batch';
  scopeSel.dispatchEvent('change');
  assert.notEqual(topNRow.style.display, 'none');

  // Mode hint updates on mode switch & External Docker binary override/flags sit in collapsible details
  const modeHint = mount.querySelector('#aff5-mode-hint');
  ui.setTab5WorkflowMode('external_docker');
  assert.match(modeHint.textContent, /external docking engine/i);
  const dockerAdv = mount.querySelector('#aff5-docker-advanced-details');
  assert.ok(dockerAdv && dockerAdv.querySelector('#aff5-docker-bin') && dockerAdv.querySelector('#aff5-docker-extra-args'));

  // Endpoint policy sits in <details> with live summary and auto-opens on mixed-endpoint error
  const epDetails = mount.querySelector('#aff5-endpoint-policy-details');
  const epSummary = mount.querySelector('#aff5-endpoint-summary');
  const epSel = mount.querySelector('#aff5-endpoint-family');
  assert.ok(epDetails && epSummary && epSel);
  assert.match(epSummary.textContent, /Auto \(Single Endpoint\)/);
  epSel.value = 'ki';
  epSel.dispatchEvent('change');
  assert.match(epSummary.textContent, /Ki \/ pKi only/);
  ui.setTab5ValidationReport(null, { failed: true, errorMessage: 'Mixed endpoints detected (Ki + IC50)' });
  assert.equal(epDetails.open, true);

  // Telemetry dock starts collapsed on empty session and auto-expands when results arrive
  const dockBody = mount.querySelector('#aff5-dock-body');
  const dockToggle = mount.querySelector('#btn-aff5-dock-toggle');
  assert.equal(dockBody.style.display, 'none');
  assert.equal(dockToggle.textContent, 'Expand');
  ui.setTab5ValidationReport({
    matched_count: 2,
    total_candidates: 2,
    total_experimental: 2,
    source_label: 'Demo',
    primary_method_id: 'hybrid_pk',
    methods: [],
    points: [
      { compound_id: 'A', experimental_pk: 8.1, hybrid_pk: 8.0, hybrid_s_rank: 2.0 },
      { compound_id: 'B', experimental_pk: 6.2, hybrid_pk: 6.4, hybrid_s_rank: 1.0 },
    ],
  });
  assert.equal(dockBody.style.display, 'flex');
  assert.equal(dockToggle.textContent, 'Collapse');

  ui.dispose();
});

test('Cold-start Welcome -> Tab 5 Affinity (and Tab 3 Studio -> Tab 4 MD -> Tab 1) always loads structure into Mol* across all tabs', async (t) => {
  const state = {
    molstarInits: 0,
    molstarLoads: [],
    studioLoads: [],
    studioCamSnapshots: [],
  };

  const prevWindow = globalThis.window;
  const prevDocument = globalThis.document;
  const prevRaf = globalThis.requestAnimationFrame;
  const prevSetInterval = globalThis.setInterval;
  const prevClearInterval = globalThis.clearInterval;
  const activeIntervals = [];
  const appMount = new MockElement('div', { id: 'app' });
  const uiRealUrl = new URL('../src/index.js', import.meta.url).href;
  const sceneRealUrl = new URL('../../scene/src/index.js', import.meta.url).href;
  const bridgeRealUrl = new URL('../../bridge/src/index.js', import.meta.url).href;

  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === '@kite-studio/ui/theme.css' || specifier.endsWith('.css')) {
        return { url: 'kite-coldaff-css:///theme.css', shortCircuit: true };
      }
      if (specifier === '@kite-studio/ui') return { url: uiRealUrl, shortCircuit: true };
      if (specifier === '@kite-studio/scene') return { url: sceneRealUrl, shortCircuit: true };
      if (specifier === '@kite-studio/viewer-molstar') {
        return { url: 'kite-coldaff-molstar:///' + encodeURIComponent(context.parentURL), shortCircuit: true };
      }
      if (specifier === '@kite-studio/studio-pathtracer') {
        return { url: 'kite-coldaff-studio:///' + encodeURIComponent(context.parentURL), shortCircuit: true };
      }
      if (specifier === '@kite-studio/bridge') {
        return { url: `kite-coldaff-bridge:///${encodeURIComponent(bridgeRealUrl)}`, shortCircuit: true };
      }
      return nextResolve(specifier, context);
    },
    load(url, context, nextLoad) {
      if (url === 'kite-coldaff-css:///theme.css') {
        return { format: 'module', shortCircuit: true, source: 'export default "";' };
      }
      if (url.startsWith('kite-coldaff-molstar:///')) {
        return {
          format: 'module',
          shortCircuit: true,
          source: `
            export class MolstarViewer {
              async init() { globalThis.__COLD_AFF_STATE__.molstarInits += 1; }
              setCallbacks() {}
              async loadPdbText(_pdb, meta) {
                globalThis.__COLD_AFF_STATE__.molstarLoads.push(meta?.complexId || 'unknown');
                return { ligandCentroid: [14.8, 16.8, 17.2] };
              }
              async applySceneAppearance() {}
              async setGridBox() {}
              async applyPoseCoords() {}
              setSelectedResidues() {}
              setMeasurements() {}
              setRepresentations() {}
              setViewOptics() {}
              setResidueLabels() {}
              resize() {}
              getCameraSnapshot() { return { position: [10, 10, 10], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 45 }; }
              setCameraSnapshot() {}
              getStats() { return { fps: 60, loaded: globalThis.__COLD_AFF_STATE__.molstarLoads.length > 0 }; }
            }
          `,
        };
      }
      if (url.startsWith('kite-coldaff-studio:///')) {
        return {
          format: 'module',
          shortCircuit: true,
          source: `
            ${STUDIO_PATHTRACER_BLENDER_REEXPORTS}
            export const COMPLEX_CONFIGS = {
              '2HYY': { title: 'ABL1 Kinase + Imatinib (2HYY)', ligandRes: 'STI' },
              '3HTB': { title: 'T4 Lysozyme (3HTB)', ligandRes: 'JZ4' },
            };
            export const PRESET_DEFINITIONS = [{ id: 'active-scene', label: 'Active Scene' }];
            export class StudioEngine {
              async init() {}
              getState() { return { stage: 'complete', complete: true, samples: { avg: 1 }, targetSamples: 1 }; }
              getDiagnostics() { return { gpu: null, oidn: null, deviceLostCount: 0 }; }
              async setComplexFromPdb(id, _payload, opts) {
                globalThis.__COLD_AFF_STATE__.studioLoads.push(id);
                globalThis.__COLD_AFF_STATE__.studioCamSnapshots.push(opts?.cameraSnapshot || null);
              }
              async setSceneAppearance() {}
              async setPreset() {}
              async applyCameraSnapshot(s) { return s; }
              setOverlayLabels() {}
              setLabelLayer() {}
              setResidueLabels() {}
              resetDocumentTransientState() {}
              getCameraSnapshot() { return { position: [0, 0, 40], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 40 }; }
              getLigandCentroid() { return [14.8, 16.8, 17.2]; }
              resize() {}
            }
          `,
        };
      }
      if (url.startsWith('kite-coldaff-bridge:///')) {
        const realHref = decodeURIComponent(url.slice('kite-coldaff-bridge:///'.length));
        return {
          format: 'module',
          shortCircuit: true,
          source: `
            import * as realBridge from ${JSON.stringify(realHref)};
            export * from ${JSON.stringify(realHref)};
            export function createKiteBridge(options) {
              const b = realBridge.createKiteBridge(options);
              Object.defineProperty(b, 'transportKind', { get: () => 'tauri-ipc', configurable: true });
              b.getManifest = async () => ({ version: '0.3.17' });
              b.listComplexes = async () => [
                { id: '2HYY', title: 'ABL1 Kinase + Imatinib (2HYY)', ligand_res: 'STI' },
                { id: '3HTB', title: 'T4 Lysozyme (3HTB)', ligand_res: 'JZ4' },
              ];
              b.loadComplexPdb = async () => ({
                pdbText: 'ATOM      1  CA  ALA A   1       1.000   2.000   3.000  1.00 20.00           C\\nEND\\n',
                parsedComplex: { centroid: [14.8, 16.8, 17.2], metal_atoms: [] },
              });
              b.getReceptorPrep = async () => ({
                receptor_atoms: 100, ligand_atoms: 37, water_atoms: 0, warnings: [],
                cofactors_retained: [], metals_retained: [], buffers_removed: [],
              });
              b.autoGridBox = async () => ({ center: [14.8, 16.8, 17.2], size: [20, 20, 20], padding_angstrom: 4.0 });
              b.analyzeInteractions = async () => [];
              b.getComplexSequence = async () => ({ chains: [], selectable_atoms: [] });
              b.getInteractionDiagram2d = async () => null;
              b.getDockingCapabilities = async () => ({ engines: [], managed_engines: [] });
              b.getOfflinePolicyStatus = async () => ({ offline_enforced: true, previous_crash_detected: false });
              b.isCopilotSupported = () => false;
              return b;
            }
          `,
        };
      }
      return nextLoad(url, context);
    },
  });

  globalThis.__COLD_AFF_STATE__ = state;
  globalThis.window = {
    location: { search: '', origin: 'http://localhost:5180' },
    crossOriginIsolated: false,
    addEventListener() {},
  };
  globalThis.document = {
    getElementById(id) { return id === 'app' ? appMount : null; },
  };
  globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
  globalThis.setInterval = (...args) => {
    const id = prevSetInterval(...args);
    if (id && typeof id.unref === 'function') id.unref();
    activeIntervals.push(id);
    return id;
  };

  t.after(() => {
    hooks.deregister();
    for (const id of activeIntervals) prevClearInterval(id);
    globalThis.setInterval = prevSetInterval;
    delete globalThis.__COLD_AFF_STATE__;
    if (prevWindow === undefined) delete globalThis.window; else globalThis.window = prevWindow;
    if (prevDocument === undefined) delete globalThis.document; else globalThis.document = prevDocument;
    if (prevRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = prevRaf;
  });

  const mainUrl = new URL('../../../apps/shell-tauri/src/main.js?coldAffLoadTest=1', import.meta.url).href;
  await import(mainUrl);
  const deadline = Date.now() + 5000;
  while (!globalThis.window.__KITE_STUDIO__ && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 15));
  }
  const api = globalThis.window.__KITE_STUDIO__;
  assert.ok(api, 'window.__KITE_STUDIO__ should initialize at Welcome screen');

  // Verify cold start at Welcome: Mol* has NOT been initialized yet
  assert.equal(state.molstarInits, 0);
  assert.deepEqual(state.molstarLoads, []);

  // Switch to Tab 5 (Affinity) while still at Welcome, then open example 2HYY
  await api.switchTab('affinity');
  assert.equal(state.molstarInits, 0, 'Welcome on Affinity should not init empty Mol*');

  await api.setComplex('2HYY');
  assert.equal(state.molstarInits, 1, 'Opening example on Tab 5 Affinity must initialize Mol*');
  assert.deepEqual(state.molstarLoads, ['2HYY'], 'Opening example on Tab 5 Affinity must load 2HYY into Mol* immediately');

  // Switch across MD -> Docking -> Analyze -> Studio and ensure everything renders cleanly
  await api.switchTab('md');
  await api.switchTab('docking');
  await api.switchTab('analyze');
  await api.switchTab('studio');
  assert.deepEqual(state.studioLoads, ['2HYY'], 'Tab 3 Studio must load 2HYY with synced camera');
  assert.ok(state.studioCamSnapshots[0], 'Tab 3 Studio should receive valid camera snapshot from loaded Mol*');

  // Switching complex while on Tab 3 Studio then visiting Tab 4 MD must reload Mol* with the new complex (3HTB)
  await api.setComplex('3HTB');
  await api.switchTab('md');
  assert.equal(state.molstarLoads[state.molstarLoads.length - 1], '3HTB', 'Mol* must stay synced with 3HTB on Tab 4 MD');
});

test('Workbench DOM has zero duplicate IDs (Desktop & Web) and 3-way syncs Surface Coloring across Tab 2, Tab 3 inline, and Tab 3 Tune', () => {
  for (const transportKind of ['tauri-ipc', 'wasm-local']) {
    const mount = new MockElement('div');
    const ui = createWorkbenchUI({
      mount,
      complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
      presets: [{ id: 'studio-clay', label: 'Studio Clay' }],
      initialComplex: '2HYY',
      initialPreset: 'studio-clay',
      initialTab: 'analyze',
      transportKind,
    });

    const idCounts = new Map();
    const walk = (n) => {
      if (!n) return;
      if (n.id) idCounts.set(n.id, (idCounts.get(n.id) || 0) + 1);
      for (const ch of n.children || []) walk(ch);
    };
    walk(mount);
    const dups = [...idCounts.entries()].filter(([, c]) => c > 1);
    assert.deepEqual(dups, [], `Duplicate DOM IDs found in ${transportKind}: ${JSON.stringify(dups)}`);

    const tab2Surf = mount.querySelector('#surface-colormode-select');
    const inlineSurf = mount.querySelector('[data-comp-colormode="surface"]');
    const tuneSurf = mount.querySelector('#studio-surface-colormode');
    assert.ok(tab2Surf && inlineSurf && tuneSurf, 'All 3 Surface Coloring dropdowns must exist');

    // Change via Tab 3 Tune -> must sync to Tab 2 & Tab 3 inline AND auto-enable surface
    tuneSurf.value = 'sasa';
    tuneSurf.dispatchEvent('change');
    assert.equal(ui.getSceneAppearance().components.surface.colorMode, 'sasa');
    assert.equal(ui.getSceneAppearance().components.surface.visible, true);
    assert.equal(tab2Surf.value, 'sasa');
    assert.equal(inlineSurf.value, 'sasa');

    // Change via Tab 2 -> must sync to Tab 3 inline & Tab 3 Tune
    tab2Surf.value = 'electrostatic';
    tab2Surf.dispatchEvent('change');
    assert.equal(inlineSurf.value, 'electrostatic');
    assert.equal(tuneSurf.value, 'electrostatic');

    // Change via Tab 3 inline -> must sync to Tab 2 & Tab 3 Tune
    inlineSurf.value = 'lipophilicity';
    inlineSurf.dispatchEvent('change');
    assert.equal(tab2Surf.value, 'lipophilicity');
    assert.equal(tuneSurf.value, 'lipophilicity');

    ui.dispose();
  }
});

test('theme.css keeps guided simplification rules strictly before mobile <= 780px media query', async () => {
  const css = await fs.readFile(new URL('../src/styles/theme.css', import.meta.url), 'utf8');
  const subtabIdx = css.indexOf('.kite-subtab-bar');
  const mobileIdx = css.lastIndexOf('@media (max-width: 780px)');
  assert.ok(subtabIdx > 0, 'Missing .kite-subtab-bar styles');
  assert.ok(mobileIdx > subtabIdx, 'Mobile @media (max-width: 780px) must stay at end of theme.css');
  assert.match(
    css,
    /\.kite-aff-kpi-strip\s*\{[^}]*repeat\(auto-fit,\s*minmax\(84px,\s*1fr\)\)/,
    'Tab 5 KPI strip must use responsive auto-fit grid so narrow viewports never clip'
  );
  assert.match(
    css,
    /\.kite-select\s*\{[^}]*appearance:\s*none;/,
    'Topbar .kite-select must render single-line with custom chevron arrow'
  );
  assert.match(
    css,
    /\.kite-select:hover,\s*\.kite-btn:hover:not\(:disabled\)\s*\{[^}]*background-color:\s*#f0f4fa;/,
    '.kite-select:hover must use background-color so the inline SVG chevron stays visible on hover'
  );
});

test('parseQuickLigandQueries parses drug names, CIDs, bare/labeled SMILES, multi-entry batches, and preserves IUPAC commas', () => {
  assert.deepEqual(parseQuickLigandQueries('Dasatinib').entries, [
    { query: 'Dasatinib', query_kind: 'auto' },
  ]);
  assert.deepEqual(parseQuickLigandQueries('5291').entries, [
    { query: '5291', query_kind: 'auto' },
  ]);
  assert.deepEqual(parseQuickLigandQueries('CC(=O)Oc1ccccc1C(=O)O').entries, [
    { query: 'CC(=O)Oc1ccccc1C(=O)O', query_kind: 'smiles' },
  ]);
  assert.deepEqual(parseQuickLigandQueries('c1ccccc1').entries, [
    { query: 'c1ccccc1', query_kind: 'smiles' },
  ]);
  // Daylight .smi `<SMILES> <Label>` and `<SMILES>\t<Label>`
  assert.deepEqual(parseQuickLigandQueries('CC(=O)Oc1ccccc1C(=O)O Aspirin').entries, [
    { query: 'CC(=O)Oc1ccccc1C(=O)O', query_kind: 'smiles', label: 'Aspirin' },
  ]);
  assert.deepEqual(parseQuickLigandQueries('c1ccccc1\tBenzene').entries, [
    { query: 'c1ccccc1', query_kind: 'smiles', label: 'Benzene' },
  ]);
  // Multi-word & IUPAC comma names must NOT be split or misclassified as SMILES
  assert.deepEqual(parseQuickLigandQueries('Acetylsalicylic acid').entries, [
    { query: 'Acetylsalicylic acid', query_kind: 'auto' },
  ]);
  assert.deepEqual(parseQuickLigandQueries('2,4-dichlorophenoxyacetic acid').entries, [
    { query: '2,4-dichlorophenoxyacetic acid', query_kind: 'auto' },
  ]);
  assert.deepEqual(parseQuickLigandQueries('(R)-ibuprofen').entries, [
    { query: '(R)-ibuprofen', query_kind: 'auto' },
  ]);
  assert.deepEqual(parseQuickLigandQueries('N-(2-chloro-6-methylphenyl)acetamide').entries, [
    { query: 'N-(2-chloro-6-methylphenyl)acetamide', query_kind: 'auto' },
  ]);
  // Semicolon + newline batch separation, dedup, and 12-entry cap
  const batch = parseQuickLigandQueries('Dasatinib; Imatinib\nDasatinib; Nilotinib');
  assert.deepEqual(
    batch.entries.map((e) => e.query),
    ['Dasatinib', 'Imatinib', 'Nilotinib']
  );
  assert.equal(batch.truncatedCount, 0);

  const overCap = parseQuickLigandQueries(
    Array.from({ length: 15 }, (_, i) => `Drug_${i + 1}`).join('; ')
  );
  assert.equal(overCap.entries.length, 12);
  assert.equal(overCap.truncatedCount, 3);
});

test('Tab 1 Quick Fetch 3D (Drug Name / CID / SMILES) fetches, auto-selects Target Ligand in Single Docking, handles 2D fallback/errors, and opens Online DB Hub', async () => {
  const mount = new MockElement('div');
  const fetchedCalls = [];
  let nextMode = '3d';
  let uiRef = null;
  let libItems = [];

  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' }],
    presets: [{ id: 'studio-clay', label: 'Studio Clay' }],
    initialComplex: '2HYY',
    initialPreset: 'studio-clay',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
    onFetchOnlineLigand: async (req) => {
      fetchedCalls.push(req);
      if (nextMode === 'error') {
        throw new Error('Offline policy active');
      }
      const id = `lig_${fetchedCalls.length}`;
      const name = req.label || req.query;
      libItems = [
        ...libItems,
        {
          ligand_id: id,
          name,
          format: 'sdf',
          heavy_atom_count: 33,
          rotatable_bonds: 7,
          molecular_weight: 488.0,
          source_file: `${name}.sdf`,
        },
      ];
      uiRef.setLigandLibrary(libItems);
      return {
        query: req.query,
        is_3d_conformer: nextMode === '3d',
        added_count: 1,
        ligand_ids: [id],
        compute_ms: 120,
      };
    },
  });
  uiRef = ui;

  const input = mount.querySelector('#dock-quick-ligand-input');
  const btn = mount.querySelector('#btn-dock-quick-ligand-fetch');
  const status = mount.querySelector('#dock-quick-ligand-status');
  const targetSel = mount.querySelector('#dock-ligand-select');
  const moreBtn = mount.querySelector('#btn-dock-open-online-hub');
  const presetDasatinib = mount.querySelector('[data-quick-lig="Dasatinib"]');
  assert.ok(input && btn && status && targetSel && moreBtn && presetDasatinib);

  // 1) Click quick preset chip -> fetches Dasatinib 3D & auto-selects it in Target Ligand
  presetDasatinib.dispatchEvent('click');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetchedCalls.length, 1);
  assert.equal(fetchedCalls[0].query, 'Dasatinib');
  assert.equal(targetSel.value, 'lig_1', 'Single Docking must auto-select newly fetched ligand');
  assert.match(status.textContent, /Added Dasatinib \(3D SDF\)/);
  assert.match(status.className, /\bis-ok\b/);
  assert.equal(input.value, '');

  // 2) Type labeled SMILES with 2D fallback -> honest amber warning
  nextMode = '2d';
  input.value = 'CC(=O)Oc1ccccc1C(=O)O Aspirin';
  btn.dispatchEvent('click');
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(fetchedCalls.length, 2);
  assert.deepEqual(fetchedCalls[1], {
    query: 'CC(=O)Oc1ccccc1C(=O)O',
    query_kind: 'smiles',
    label: 'Aspirin',
  });
  assert.equal(targetSel.value, 'lig_2');
  assert.match(status.textContent, /2D fallback/i);
  assert.match(status.className, /\bis-warn\b/);

  // 3) Offline / error path -> shows error and cleanly re-enables button
  nextMode = 'error';
  input.value = 'NonexistentDrugXYZ';
  btn.dispatchEvent('click');
  await new Promise((r) => setTimeout(r, 20));
  assert.match(status.textContent, /Offline policy active/);
  assert.match(status.className, /\bis-error\b/);
  assert.equal(btn.disabled, false);
  assert.equal(input.disabled, false);

  // 4) Multi-query semicolon batch in Single mode -> adds all and switches Target Ligand to Batch
  nextMode = '3d';
  input.value = 'Imatinib; Nilotinib';
  btn.dispatchEvent('click');
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(fetchedCalls.length, 5);
  assert.equal(targetSel.value, '__selected_library_batch__');
  assert.match(status.textContent, /Added 2\/2 ligands \(2 3D\)/);

  // 5) "More DBs..." opens Online Hub modal on PubChem 3D tab
  moreBtn.dispatchEvent('click');
  assert.equal(mount.querySelector('#online-hub-backdrop').style.display, 'flex');
  assert.equal(
    mount.querySelector('[data-hub-pane="pubchem"]').style.display,
    'block',
    'More DBs shortcut should open Online Hub directly on PubChem 3D tab'
  );

  ui.dispose();
});

test('Multi-Panel Publication Figure Composer opens from Topbar Export & Tab 3, updates print spec, and invokes render callback', async () => {
  const previewCalls = [];
  const renderCalls = [];

  const { mount, ui } = createMountedWorkbench({
    onGetStudioPngCapabilities: () => ({ maxTextureDimension2D: 4096, viewportWidth: 1064, viewportHeight: 868 }),
    onFetchPubFigurePreview: async () => {
      previewCalls.push(1);
      return {
        defaultTitle: '2HYY — Imatinib Binding Mode',
        defaultSubtitle: '2HYY · Imatinib · -11.40 kcal/mol',
        studioPngDataUrl: null,
        diagram2dSvg: null,
        summaryData: {
          metrics: [{ key: 'Complex', value: '2HYY' }],
          tableRows: [{ kind: 'H-Bond', pair: 'A:MET318 (N–N3)', value: '2.94 Å' }],
        },
        footerText: 'Generated with KITE Studio',
      };
    },
    onRenderPubFigure: async (opts, hooks) => {
      renderCalls.push(opts);
      hooks?.onProgress?.({ stage: 'Encoding PNG (600 DPI)…', percent: 94 });
      return {
        saved: true,
        cancelled: false,
        filename: 'kite_figure_2HYY_three_panel_4252x3100_600dpi.png',
        width: opts.plan.width,
        height: opts.plan.height,
        dpi: opts.plan.dpi,
        byteLength: 245760,
      };
    },
  });

  const modal = mount.querySelector('#pubfig-modal');
  assert.ok(modal);
  assert.equal(modal.style.display, 'none');

  // Open from Topbar Export dropdown item
  mount.querySelector('#btn-pub-figure').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(modal.style.display, 'flex');
  assert.equal(previewCalls.length, 1);
  assert.equal(mount.querySelector('#pubfig-title').value, '2HYY — Imatinib Binding Mode');

  // Switch preset to 600 DPI Nature Double Column & layout to A | B + C Table
  const presetSel = mount.querySelector('#pubfig-preset');
  presetSel.value = 'nature_2col_600';
  presetSel.dispatchEvent('change');
  mount.querySelector('[data-pubfig-layout="three_panel"]').click();
  const labelSel = mount.querySelector('#pubfig-label-style');
  labelSel.value = 'lower';
  labelSel.dispatchEvent('change');

  const specNote = mount.querySelector('#pubfig-spec-note').textContent;
  assert.match(specNote, /4252 × \d+ px/);
  assert.match(specNote, /600 DPI/);

  // Export
  mount.querySelector('#btn-pubfig-export').click();
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(renderCalls.length, 1);
  assert.equal(renderCalls[0].presetId, 'nature_2col_600');
  assert.equal(renderCalls[0].layout, 'three_panel');
  assert.equal(renderCalls[0].labelStyle, 'lower');
  assert.equal(renderCalls[0].plan.dpi, 600);
  assert.ok(renderCalls[0].plan.panelC, 'three_panel must include Panel C summary table');
  assert.match(mount.querySelector('#pubfig-status').textContent, /Saved kite_figure_2HYY/);

  // Close and re-open from Tab 3 sticky shortcut button
  mount.querySelector('#btn-pubfig-close').click();
  assert.equal(modal.style.display, 'none');
  mount.querySelector('#btn-studio-sticky-pub-figure').click();
  assert.equal(modal.style.display, 'flex');

  ui.dispose();
});

test('Tab 1 Docking Comparison & Booktabs Publication Table modal syncs with Single & Batch results and exports LaTeX / Word / SVG', async () => {
  const savedExports = [];
  const { mount, ui } = createMountedWorkbench({
    onSaveExportFile: async (payload) => {
      savedExports.push(payload);
      return { saved: true, cancelled: false, filename: payload.filename };
    },
  });

  const btnSingle = mount.querySelector('#btn-dock-pub-table');
  const btnBatch = mount.querySelector('#btn-batch-pub-table');
  const modal = mount.querySelector('#docktable-modal');
  assert.equal(btnSingle.disabled, true);
  assert.equal(btnBatch.disabled, true);
  assert.equal(modal.style.display, 'none');

  // Populate single docking result -> enables #btn-dock-pub-table
  ui.setDockingResult({
    run_id: 1,
    complex_id: '2HYY',
    pipeline: 'auto_dock_vina',
    poses: [
      { pose_id: 1, source_engine: 'vina', affinity_kcal: -12.8, native_score: -12.8, crystal_rmsd_angstrom: 0.42, hbond_count: 3 },
      { pose_id: 2, source_engine: 'vina', affinity_kcal: -11.5, native_score: -11.5, crystal_rmsd_angstrom: 2.31, hbond_count: 1 },
    ],
  });
  assert.equal(btnSingle.disabled, false);

  btnSingle.click();
  assert.equal(modal.style.display, 'flex');
  assert.match(mount.querySelector('#docktable-code-out').value, /\\toprule/);
  assert.match(mount.querySelector('#docktable-code-out').value, /\\textbf\{-12\.80\}/);

  // Switch format to Word HTML and save
  const fmtSel = mount.querySelector('#docktable-format');
  fmtSel.value = 'word';
  fmtSel.dispatchEvent('change');
  assert.match(mount.querySelector('#docktable-code-out').value, /<!DOCTYPE html>/);
  mount.querySelector('#btn-docktable-save').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(savedExports.length, 1);
  assert.match(savedExports[0].filename, /\.html$/);

  // Switch to SAR & Score Chart view and save SVG
  mount.querySelector('#btn-dt-view-chart').click();
  assert.equal(mount.querySelector('#docktable-pane-chart').style.display, 'flex');
  assert.match(mount.querySelector('#docktable-svg-stage').innerHTML, /<svg /);
  mount.querySelector('#btn-dt-save-svg').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(savedExports.length, 2);
  assert.match(savedExports[1].filename, /\.svg$/);

  // Populate batch report -> enables #btn-batch-pub-table and switches cleanly to Batch source
  mount.querySelector('#btn-docktable-close').click();
  ui.setBatchReport({
    batch_id: 'b1',
    complex_id: '2HYY',
    results: [
      { rank: 1, ligand_id: 'lig_1', ligand_name: 'Imatinib', best_affinity_kcal: -12.4, best_source_engine: 'vina', status: 'completed' },
      { rank: 2, ligand_id: 'lig_2', ligand_name: 'Dasatinib', best_affinity_kcal: -11.1, best_source_engine: 'vina', status: 'completed' },
    ],
  });
  assert.equal(btnBatch.disabled, false);
  btnBatch.click();
  assert.equal(modal.style.display, 'flex');
  assert.match(mount.querySelector('#docktable-html-preview').innerHTML, /Imatinib/);

  ui.dispose();
});

test('Tab 4 MD Publication Studio modal composes 300/600 DPI multi-panel figures & LaTeX/Word Booktabs summary tables', async () => {
  const savedExports = [];
  const { mount, ui } = createMountedWorkbench({
    onDownloadArtifact: async (payload) => {
      savedExports.push(payload);
      return { saved: true, cancelled: false, filename: payload.filename };
    },
  });

  const btnStudio = mount.querySelector('#btn-md-pub-studio');
  const modal = mount.querySelector('#md-pubstudio-modal');
  assert.equal(btnStudio.disabled, true);
  assert.equal(modal.style.display, 'none');

  ui.setMdSession({
    session_id: 'md_pub_1',
    title: 'hCA2_100ns',
    frame_count: 3,
    atom_count: 100,
    start_time_ps: 0,
    end_time_ps: 100000,
  });
  ui.setMdAnalysisReport({
    session_id: 'md_pub_1',
    align_mode: 'backbone',
    analyzed_frames: 3,
    total_frames: 3,
    mean_backbone_rmsd_angstrom: 1.2,
    max_backbone_rmsd_angstrom: 1.6,
    mean_rg_angstrom: 17.4,
    mean_sasa_angstrom2: 11200,
    frames: [
      { frame_index: 0, time_ps: 0, backbone_rmsd_angstrom: 0.0, rg_angstrom: 17.3, total_sasa_angstrom2: 11100, hbond_count: 2 },
      { frame_index: 1, time_ps: 50000, backbone_rmsd_angstrom: 1.2, rg_angstrom: 17.4, total_sasa_angstrom2: 11200, hbond_count: 3 },
      { frame_index: 2, time_ps: 100000, backbone_rmsd_angstrom: 1.6, rg_angstrom: 17.5, total_sasa_angstrom2: 11300, hbond_count: 3 },
    ],
    rmsf: [
      { chain: 'A', res_seq: 94, res_name: 'HIS', rmsf_angstrom: 0.45, is_pocket: true },
      { chain: 'A', res_seq: 199, res_name: 'THR', rmsf_angstrom: 0.85, is_pocket: true },
    ],
    hbonds: [
      { protein_chain: 'A', protein_res_seq: 199, protein_res_name: 'THR', protein_atom: 'OG1', partner_label: 'LIG:B:1', partner_atom: 'O1', is_ligand_contact: true, occupancy_pct: 91.5, mean_distance_angstrom: 2.88 },
    ],
    clustering: {
      cutoff_angstrom: 1.5,
      clusters: [
        { cluster_id: 1, size: 3, population_pct: 100.0, medoid_frame_index: 1, medoid_time_ps: 50000, mean_intra_rmsd_angstrom: 0.35 },
      ],
    },
  });

  assert.equal(btnStudio.disabled, false);
  btnStudio.click();
  assert.equal(modal.style.display, 'flex');
  assert.match(mount.querySelector('#mdpub-svg-stage').innerHTML, /<svg /);

  // Switch preset to Nature 600 DPI & layout to 4-Panel + Booktabs
  const presetSel = mount.querySelector('#mdpub-preset');
  presetSel.value = 'nature_600';
  presetSel.dispatchEvent('change');
  mount.querySelector('#btn-mdpub-lay-core4tbl').click();
  assert.match(mount.querySelector('#mdpub-spec-badge').textContent, /4252 × \d+ px/);
  assert.match(mount.querySelector('#mdpub-spec-badge').textContent, /600 DPI/);
  assert.match(mount.querySelector('#mdpub-svg-stage').innerHTML, /booktabs_summary/);

  // Export SVG and HTML report
  mount.querySelector('#btn-mdpub-save-svg').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(savedExports.length, 1);
  assert.match(savedExports[0].filename, /_md_core_4_table\.svg$/);

  mount.querySelector('#btn-mdpub-save-html').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(savedExports.length, 2);
  assert.match(savedExports[1].filename, /_md_publication_report\.html$/);

  // Switch to Booktabs Tables view and verify LaTeX + Word + save .tex
  mount.querySelector('#btn-mdpub-view-table').click();
  assert.equal(mount.querySelector('#mdpub-pane-table').style.display, 'flex');
  assert.match(mount.querySelector('#mdpub-tbl-code-out').value, /\\toprule/);
  assert.match(mount.querySelector('#mdpub-tbl-code-out').value, /Backbone RMSD/);

  // Switch to Clusters & Basins table and save .tex
  mount.querySelector('#btn-mdpub-tbl-clusters').click();
  assert.match(mount.querySelector('#mdpub-tbl-html-preview').innerHTML, /Cluster #1/);
  mount.querySelector('#btn-mdpub-save-table').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(savedExports.length, 3);
  assert.match(savedExports[2].filename, /_md_clusters_table\.tex$/);

  mount.querySelector('#btn-mdpub-close').click();
  assert.equal(modal.style.display, 'none');
  ui.dispose();
});

test('Tab 5 Affinity Publication Studio modal composes 300/600 DPI benchmark/ROC figures & LaTeX/Word Booktabs tables', async () => {
  const savedExports = [];
  const { mount, ui } = createMountedWorkbench({
    onDownloadArtifact: async (payload) => {
      savedExports.push(payload);
      return { saved: true, cancelled: false, filename: payload.filename };
    },
  });

  const btnStudio = mount.querySelector('#btn-aff5-pub-studio');
  const modal = mount.querySelector('#aff-pubstudio-modal');
  assert.equal(btnStudio.disabled, true);
  assert.equal(modal.style.display, 'none');

  ui.setTab5ValidationReport({
    source_label: 'TYK2',
    matched_count: 4,
    active_cutoff_pk: 7.0,
    primary_method_id: 'hybrid_pk',
    methods: [
      { method_id: 'hybrid_pk', label: 'Boltz-2 Hybrid pK', unit: 'pK', higher_is_better: true, n: 4, spearman_rho: 0.95, pearson_r: 0.94, kendall_tau_b: 0.88, rmse_pk: 0.42, mae_pk: 0.35, roc_auc: 1.0, ef_5pct: 2.0, ef_10pct: 2.0 },
      { method_id: 'native_score_kcal', label: 'Vina Native', unit: 'kcal/mol', higher_is_better: false, n: 4, spearman_rho: 0.6, pearson_r: 0.58, kendall_tau_b: 0.5, rmse_pk: null, mae_pk: null, roc_auc: 0.75, ef_5pct: 1.0, ef_10pct: 1.0 },
    ],
    points: [
      { compound_id: 'A1', experimental_pk: 8.8, is_active: true, hybrid_pk: 8.6, hybrid_s_rank: 0.95, binder_probability: 0.96, native_score_kcal: -10.8, head1: -2.6, head2: -2.5, rmsd_to_anchor_a: 0.9 },
      { compound_id: 'A2', experimental_pk: 7.9, is_active: true, hybrid_pk: 7.7, hybrid_s_rank: 0.84, binder_probability: 0.88, native_score_kcal: -9.5, head1: -1.8, head2: -1.7, rmsd_to_anchor_a: 1.3 },
      { compound_id: 'I1', experimental_pk: 6.1, is_active: false, hybrid_pk: 6.3, hybrid_s_rank: 0.45, binder_probability: 0.32, native_score_kcal: -8.8, head1: -0.3, head2: -0.4, rmsd_to_anchor_a: 1.9 },
      { compound_id: 'I2', experimental_pk: 5.2, is_active: false, hybrid_pk: 5.4, hybrid_s_rank: 0.25, binder_probability: 0.14, native_score_kcal: -7.9, head1: 0.6, head2: 0.7, rmsd_to_anchor_a: 2.4 },
    ],
  });

  assert.equal(btnStudio.disabled, false);
  btnStudio.click();
  assert.equal(modal.style.display, 'flex');
  assert.match(mount.querySelector('#affpub-svg-stage').innerHTML, /data-aff-pub-panel="roc"/);
  assert.match(mount.querySelector('#affpub-svg-stage').innerHTML, /ROC Enrichment Curves/);

  // Switch preset to Nature 600 DPI & layout to 4-Panel + Booktabs
  const presetSel = mount.querySelector('#affpub-preset');
  presetSel.value = 'nature_600';
  presetSel.dispatchEvent('change');
  mount.querySelector('#btn-affpub-lay-quad4tbl').click();
  assert.match(mount.querySelector('#affpub-spec-badge').textContent, /4252 × \d+ px/);
  assert.match(mount.querySelector('#affpub-spec-badge').textContent, /600 DPI/);
  assert.match(mount.querySelector('#affpub-svg-stage').innerHTML, /booktabs_summary/);

  // Save SVG & HTML report
  mount.querySelector('#btn-affpub-save-svg').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(savedExports.length, 1);
  assert.match(savedExports[0].filename, /_affinity_quad_4_table\.svg$/);

  mount.querySelector('#btn-affpub-save-html').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(savedExports.length, 2);
  assert.match(savedExports[1].filename, /_affinity_publication_report\.html$/);

  // Switch to Booktabs Tables view and verify Method Benchmark + Compound Predictions LaTeX export
  mount.querySelector('#btn-affpub-view-table').click();
  assert.equal(mount.querySelector('#affpub-pane-table').style.display, 'flex');
  assert.match(mount.querySelector('#affpub-tbl-code-out').value, /\\toprule/);
  assert.match(mount.querySelector('#affpub-tbl-code-out').value, /Spearman \$\\rho\$/);

  mount.querySelector('#btn-affpub-tbl-predictions').click();
  assert.match(mount.querySelector('#affpub-tbl-html-preview').innerHTML, /A1/);
  mount.querySelector('#btn-affpub-save-table').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(savedExports.length, 3);
  assert.match(savedExports[2].filename, /_affinity_predictions_table\.tex$/);

  mount.querySelector('#btn-affpub-close').click();
  assert.equal(modal.style.display, 'none');
  ui.dispose();
});

test('Tab 1 Quick Fetch 3D auto-detects RCSB PDB IDs (e.g. 3sre), AlphaFold/UniProt IDs, and mixed receptor + ligand queries', async () => {
  assert.deepEqual(classifyQuickFetchStructure('3sre'), { source: 'pdb', query: '3SRE' });
  assert.deepEqual(classifyQuickFetchStructure('pdb:2hyy'), { source: 'pdb', query: '2HYY' });
  assert.deepEqual(classifyQuickFetchStructure('pdb_00003sre'), { source: 'pdb', query: '3SRE' });
  assert.deepEqual(classifyQuickFetchStructure('P00519'), { source: 'alphafold', query: 'P00519' });
  assert.deepEqual(classifyQuickFetchStructure('AF-P00918-F1'), { source: 'alphafold', query: 'P00918' });
  assert.equal(classifyQuickFetchStructure('5291'), null, '4-digit PubChem CID must never route to PDB');
  assert.equal(classifyQuickFetchStructure('C1CCC1'), null, 'Cyclic SMILES must never route to AlphaFold');
  assert.equal(classifyQuickFetchStructure('pubchem:3sre'), null, 'Explicit pubchem: prefix forces ligand');

  const mixed = parseQuickFetchQueries('3sre; P00519; Dasatinib; 5291; pubchem:3sre');
  assert.deepEqual(mixed.entries, [
    { target_kind: 'structure', source: 'pdb', query: '3SRE' },
    { target_kind: 'structure', source: 'alphafold', query: 'P00519' },
    { target_kind: 'ligand', query: 'Dasatinib', query_kind: 'auto' },
    { target_kind: 'ligand', query: '5291', query_kind: 'auto' },
    { target_kind: 'ligand', query: '3sre', query_kind: 'auto' },
  ]);

  const structCalls = [];
  const ligCalls = [];
  let uiRef = null;
  const { mount, ui } = createMountedWorkbench({
    onFetchOnlineStructure: async (req) => {
      structCalls.push(req);
      return {
        source: req.source,
        resolved_id: req.source === 'alphafold' ? `AF_${req.query}` : req.query,
        title: `${req.query} structure`,
        is_alphafold: req.source === 'alphafold',
        compute_ms: 95,
      };
    },
    onFetchOnlineLigand: async (req) => {
      ligCalls.push(req);
      const id = `lig_${ligCalls.length}`;
      uiRef.setLigandLibrary([{ ligand_id: id, name: req.query, format: 'sdf' }]);
      return { query: req.query, is_3d_conformer: true, added_count: 1, ligand_ids: [id], compute_ms: 80 };
    },
  });
  uiRef = ui;

  const input = mount.querySelector('#dock-quick-ligand-input');
  const btn = mount.querySelector('#btn-dock-quick-ligand-fetch');
  const status = mount.querySelector('#dock-quick-ligand-status');

  // 1) Bare PDB ID `3sre` -> routes cleanly to RCSB PDB (NOT PubChem!)
  input.value = '3sre';
  btn.dispatchEvent('click');
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(structCalls, [{ source: 'pdb', query: '3SRE' }]);
  assert.equal(ligCalls.length, 0);
  assert.match(status.textContent, /Loaded receptor 3SRE \(RCSB PDB\)/);
  assert.equal(input.value, '');

  // 2) Mixed `3sre; Dasatinib` -> loads BOTH receptor and ligand in one click
  input.value = '3sre; Dasatinib';
  btn.dispatchEvent('click');
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(structCalls.length, 2);
  assert.equal(ligCalls.length, 1);
  assert.equal(ligCalls[0].query, 'Dasatinib');
  assert.match(status.textContent, /Loaded receptor 3SRE \+ added 1 ligand/);

  // 3) AlphaFold UniProt ID `P00519`
  input.value = 'P00519';
  btn.dispatchEvent('click');
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(structCalls[2], { source: 'alphafold', query: 'P00519' });
  assert.match(status.textContent, /AlphaFold DB/);

  ui.dispose();
});

test('Tab 1 Search Components allow independent per-engine toggle, solo KITE2, dblclick solo, and custom persistence', () => {
  const { mount, ui } = createMountedWorkbench();
  ui.setDockingCapabilities({
    resolved_kite_bin_path: '/opt/kite/kite-apex-plus-aff',
    supports_apex_plus: true,
    supports_boltz2_affinity: true,
  });

  const activeGen = mount.querySelector('#dock-active-generators');
  const compBtn = (k) => mount.querySelector(`[data-dock-comp="${k}"]`);
  const profBtn = (p) => mount.querySelector(`[data-dock-profile="${p}"]`);

  // 1) Start on Apex+, then click KITE3, QVina2, GNINA, KITE-GA off one by one -> ONLY KITE2 remains active!
  profBtn('apex_plus').click();
  assert.equal(ui.getDockingConfig().profile, 'apex_plus');
  assert.equal(activeGen.textContent, 'kite3 + qvina2 + gnina + kite_ga + kite2');

  compBtn('kite3').click();
  compBtn('qvina2').click();
  compBtn('gnina').click();
  compBtn('kite_ga').click();

  const soloKite2Cfg = ui.getDockingConfig();
  assert.equal(soloKite2Cfg.profile, 'custom');
  assert.deepEqual(soloKite2Cfg.search, {
    kite3_grid_lbfgs: false,
    qvina_mc_bfgs: false,
    gnina_physics_search: false,
    kite_ga_chemplp: false,
    kite2_diffusion: true,
  });
  assert.equal(compBtn('kite2').classList.contains('active'), true);
  assert.equal(compBtn('kite3').classList.contains('active'), false);
  assert.equal(compBtn('qvina2').classList.contains('active'), false);
  assert.equal(compBtn('gnina').classList.contains('active'), false);
  assert.equal(compBtn('kite_ga').classList.contains('active'), false);
  assert.equal(profBtn('apex_plus').classList.contains('active'), false);
  assert.equal(activeGen.textContent, 'kite2');

  // 2) Clicking the last remaining active chip keeps it active (never 0 components)
  compBtn('kite2').click();
  assert.equal(compBtn('kite2').classList.contains('active'), true);
  assert.equal(activeGen.textContent, 'kite2');

  // 3) Toggle KITE3 on alongside KITE2 -> custom two-engine subset
  compBtn('kite3').click();
  assert.equal(ui.getDockingConfig().profile, 'custom');
  assert.equal(activeGen.textContent, 'kite3 + kite2');

  // 4) Double-click GNINA -> immediately solos GNINA
  compBtn('gnina').dispatchEvent('dblclick');
  assert.equal(ui.getDockingConfig().profile, 'custom');
  assert.deepEqual(ui.getDockingConfig().search, {
    kite3_grid_lbfgs: false,
    qvina_mc_bfgs: false,
    gnina_physics_search: true,
    kite_ga_chemplp: false,
    kite2_diffusion: false,
  });
  assert.equal(activeGen.textContent, 'gnina');

  // 5) Restore custom solo KITE2 config via setDockingConfig
  ui.setDockingConfig({
    pipeline: 'dock',
    profile: 'custom',
    search: {
      kite3_grid_lbfgs: false,
      qvina_mc_bfgs: false,
      gnina_physics_search: false,
      kite_ga_chemplp: false,
      kite2_diffusion: true,
    },
  });
  assert.equal(ui.getDockingConfig().profile, 'custom');
  assert.equal(ui.getDockingConfig().search.kite2_diffusion, true);
  assert.equal(activeGen.textContent, 'kite2');

  ui.dispose();
});

test('Clear Scene topbar button and Project menu item fire onClearWorkspace and resetWorkspaceUi clears all state', () => {
  let clearCalls = 0;
  const { mount, ui } = createMountedWorkbench({
    onClearWorkspace: () => {
      clearCalls += 1;
      ui.setComplexOptions([{ id: '2HYY', title: '2HYY' }], '');
      ui.resetWorkspaceUi();
    },
  });

  // Populate ligands, docking result, interactions, measurements, and hide Welcome
  ui.setWelcomeVisible(false);
  ui.setLigandLibrary([
    { ligand_id: 'lig_1', name: 'Dasatinib', format: 'sdf', heavy_atoms: 33, rotatable_bonds: 7, mw: 488.0 },
  ]);
  ui.setDockingResult({
    run_id: 7,
    complex_id: '3SRE',
    pipeline: 'dock',
    profile: 'apex',
    poses: [{ pose_id: 1, affinity_kcal: -9.8, cnn_score: 0.91, cnn_affinity_pk: 8.1, source_engine: 'kite3' }],
  });
  ui.setInteractions([
    { id: 'hb1', kind: 'hbond', distance_angstrom: 2.8, receptor_residue: 'A:MET318', ligand_atom: 'N1' },
  ]);
  ui.setMeasurements([
    { id: 'm1', kind: 'distance', value: 3.12, unit: 'Å', label: 'A:MET318:N — LIG:N1' },
  ]);
  assert.equal(ui.isWelcomeVisible(), false);
  assert.equal(mount.querySelector('#ligand-lib-badge').textContent, '1 ligand');

  // 1) Click Topbar Clear Scene button
  const btnTopbar = mount.querySelector('#btn-topbar-clear-scene');
  assert.ok(btnTopbar, 'Topbar should render #btn-topbar-clear-scene');
  btnTopbar.click();
  assert.equal(clearCalls, 1);
  assert.equal(ui.isWelcomeVisible(), true);
  assert.equal(mount.querySelector('#complex-select').value, '');
  assert.equal(mount.querySelector('#ligand-lib-badge').textContent, '0 ligands');
  assert.equal(mount.querySelector('#prep-status-badge').textContent, 'Standby');
  assert.equal(mount.querySelector('#prep-protein-atoms').textContent, '—');

  // 2) Click Project menu Clear Scene item
  const btnMenuClear = mount.querySelector('#btn-clear-workspace');
  assert.ok(btnMenuClear, 'Project dropdown should render #btn-clear-workspace');
  btnMenuClear.click();
  assert.equal(clearCalls, 2);

  ui.dispose();
});

test('Methods & Citations Writer modal opens from Export menu and Docking card, switches citation styles, and exports .bib/.ris/.md', () => {
  const savedFiles = [];
  const { mount, ui } = createMountedWorkbench({
    onSaveExportFile: (payload) => {
      savedFiles.push(payload);
      return { saved: true, filename: payload.filename };
    },
    getMethodsSessionSnapshot: () => ({
      fetchedPdbIds: ['3SRE'],
      fetchedPubchemCount: 1,
      analysisUsed: { interactions: true, surfaceSasa: true },
      studioRenderUsed: { rendered: true, backend: 'webgpu', exportedDpi: 300 },
    }),
  });

  ui.setDockingResult({
    run_id: 12,
    complex_id: '3SRE',
    pipeline: 'dock',
    profile: 'custom',
    active_engines: ['kite2'],
    poses: [{ pose_id: 1, affinity_kcal: -10.2, cnn_score: 0.92 }],
  });

  // Open from Export menu item
  const btnExportMethods = mount.querySelector('#btn-methods-writer');
  assert.ok(btnExportMethods, 'Export dropdown should include #btn-methods-writer');
  btnExportMethods.click();
  const modal = mount.querySelector('#methods-writer-modal');
  assert.equal(modal.style.display, 'flex');

  const methodsTa = mount.querySelector('#mw-methods-text');
  assert.match(methodsTa.value, /3SRE/);
  assert.match(methodsTa.value, /KITE2 Boltz-2 RePaint AtomDiffusion/);
  assert.match(methodsTa.value, /\[1\]/);

  // Switch citation style to Author-Year and LaTeX
  mount.querySelector('[data-mw-style="author_year"]').click();
  assert.match(methodsTa.value, /\(Berman et al\., 2000\)/);
  mount.querySelector('[data-mw-style="latex"]').click();
  assert.match(methodsTa.value, /\\cite\{/);

  // Export .bib, .ris, and .md
  mount.querySelector('#btn-mw-dl-bib').click();
  mount.querySelector('#btn-mw-dl-ris').click();
  mount.querySelector('#btn-mw-dl-md').click();
  assert.deepEqual(
    savedFiles.map((f) => f.filename),
    ['kite_studio_references.bib', 'kite_studio_references.ris', 'kite_studio_methods.md']
  );

  // Close cleanly
  mount.querySelector('#btn-close-methods-writer').click();
  assert.equal(modal.style.display, 'none');

  ui.dispose();
});

test('Tab 1 Ligand Chemical Audit box renders non-blocking pre-docking warnings and protocol version', () => {
  const mount = new MockElement('div');
  const ui = createWorkbenchUI({
    mount,
    complexes: [{ id: '4DFR', title: 'DHFR + Methotrexate (4DFR)' }],
    presets: [{ id: 'studio-clay', label: 'Studio Clay' }],
    initialComplex: '4DFR',
    initialPreset: 'studio-clay',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
  });

  ui.setReceptorPrep({
    complex_id: '4DFR',
    protein_atoms: 1268,
    ligand_atoms: 33,
    water_count: 14,
    metal_cofactors: [],
    warnings: [],
    prep_protocol_version: 'prep-v2-chemgraph',
    chemical_audit: {
      prep_protocol_version: 'prep-v2-chemgraph',
      protonation_engine: 'rule_based_ph74_chemgraph',
      charge_model: 'gasteiger_marsili_peoe_6iter',
      heavy_atoms: 33,
      explicit_h_atoms: 0,
      polar_h_count: 5,
      net_formal_charge: -2,
      net_partial_charge: -2.0,
      connected_components: 1,
      aromatic_rings: 3,
      chiral_center_count: 1,
      detected_functional_groups: ['Carboxylate / Carboxylic Acid', 'Amide'],
      ad4_type_counts: { A: 14, C: 6, N: 4, NA: 4, OA: 5, HD: 5 },
      unsupported_ad4_elements: [],
      atom_inspector: [
        { atom_index: 0, atom_name: 'C1', elem: 'C', ad4_type: 'C', formal_charge: 0, partial_charge: 0.042, polar_h_count: 0, polar_h_charge: 0.0, is_aromatic: false, role_tags: ['Hydrophobic'] },
        { atom_index: 18, atom_name: 'OE1', elem: 'O', ad4_type: 'OA', formal_charge: -1, partial_charge: -0.612, polar_h_count: 0, polar_h_charge: 0.0, is_aromatic: false, role_tags: ['Ionized(-1)', 'HBA'] },
        { atom_index: 21, atom_name: 'N', elem: 'N', ad4_type: 'N', formal_charge: 0, partial_charge: -0.281, polar_h_count: 1, polar_h_charge: 0.245, is_aromatic: false, role_tags: ['HBD'] },
      ],
      warnings: [
        {
          code: 'missing_explicit_h',
          severity: 'warn',
          message: 'No explicit ligand hydrogens supplied; polar HD placement uses unified chemical-graph valence & pH rules.',
          atom_indices: [],
        },
        {
          code: 'ph_ionization_applied',
          severity: 'info',
          message: 'Applied 2 rule-based ionization adjustment(s) (net formal charge -2): carboxylate_deprotonated_c18, carboxylate_deprotonated_c25.',
          atom_indices: [18, 25],
        },
        {
          code: 'chiral_centers_detected',
          severity: 'info',
          message: 'Detected 1 tetrahedral stereocenter(s).',
          atom_indices: [14],
        },
      ],
    },
  });

  const auditBox = mount.querySelector('#prep-chemical-audit');
  assert.ok(auditBox);
  assert.equal(auditBox.style.display, 'block');
  assert.equal(auditBox.dataset.auditWarnings, '1');
  assert.match(auditBox.innerHTML, /prep-v2-chemgraph/);
  assert.match(auditBox.innerHTML, /Net -2 \(q=-2\.00e\)/);
  assert.match(auditBox.innerHTML, /5 polar HD/);
  assert.match(auditBox.innerHTML, /Gasteiger-Marsili PEOE/);
  assert.match(auditBox.innerHTML, /Carboxylate \/ Carboxylic Acid/);
  assert.match(auditBox.innerHTML, /ph_ionization_applied/);
  assert.match(auditBox.innerHTML, /chiral_centers_detected/);

  const drawer = auditBox.querySelector('#prep-atom-inspector-drawer');
  const tbody = auditBox.querySelector('#prep-atom-inspector-tbody');
  assert.ok(drawer, 'Chemical Prep Inspector collapsible drawer must render');
  assert.ok(tbody, 'Chemical Prep Inspector table body must render');
  assert.match(tbody.innerHTML, /OE1/);
  assert.match(tbody.innerHTML, /Ionized\(-1\)/);
  const chargedBtn = auditBox.querySelector('[data-prep-atom-filter="charged"]');
  assert.ok(chargedBtn);
  chargedBtn.click();
  assert.doesNotMatch(tbody.innerHTML, />C1</);
  assert.match(tbody.innerHTML, /OE1/);

  // Empty ligand (apo receptor) hides the chemical audit box cleanly
  ui.setReceptorPrep({
    complex_id: 'APO',
    protein_atoms: 1200,
    ligand_atoms: 0,
    water_count: 0,
    metal_cofactors: [],
    warnings: [],
    chemical_audit: { heavy_atoms: 0, warnings: [] },
  });
  assert.equal(auditBox.style.display, 'none');

  // Pose Trust column + breakdown pill render cleanly in Tab 1 pose table
  ui.setDockingResult({
    complex_id: '2HYY',
    pipeline: 'vina',
    poses: [
      {
        pose_id: 1,
        source_engine: 'vina',
        affinity_kcal: -13.79,
        native_score: -13.79,
        crystal_rmsd_angstrom: 0.37,
        ligand_efficiency: 0.37,
        hbond_count: 3,
        pose_trust: {
          status: 'valid',
          passed_checks: 7,
          total_checks: 7,
          min_protein_vdw_ratio: 0.89,
          checks: [{ name: 'protein_clash', passed: true, severity: 'pass', detail: 'No clashes' }],
        },
      },
      {
        pose_id: 2,
        source_engine: 'vina',
        affinity_kcal: -11.4,
        native_score: -11.4,
        crystal_rmsd_angstrom: 3.1,
        ligand_efficiency: 0.31,
        hbond_count: 1,
        pose_trust: {
          status: 'invalid',
          passed_checks: 5,
          total_checks: 7,
          min_protein_vdw_ratio: 0.62,
          checks: [{ name: 'protein_clash', passed: false, severity: 'fail', detail: '2 severe clashes' }],
        },
      },
    ],
  });
  const posesHtml = mount.querySelector('#dock-poses-tbody').innerHTML;
  assert.match(posesHtml, /data-trust-status="valid"/);
  assert.match(posesHtml, /7\/7/);
  assert.match(posesHtml, /data-trust-status="invalid"/);
  assert.match(posesHtml, /5\/7/);
  assert.match(mount.querySelector('#dock-pose-breakdown').innerHTML, /PB-Valid 7\/7/);

  ui.dispose();
});

test('v0.4.1 Welcome Sample Studies Gallery, Interactive Hit Triage, and Checkpoint Resume controls', async () => {
  const mount = new MockElement('div');
  const selectedComplexes = [];
  const inspectedDirs = [];
  const ui = createWorkbenchUI({
    mount,
    complexes: [
      { id: '2HYY', title: 'Human ABL1 Kinase + Imatinib (2HYY)' },
      { id: '3HTB', title: 'T4 Lysozyme (3HTB)' },
      { id: '4DFR', title: 'DHFR + Methotrexate (4DFR)' },
    ],
    presets: [{ id: 'active-scene', label: '0. Active Scene' }],
    initialComplex: '2HYY',
    initialPreset: 'active-scene',
    initialTab: 'docking',
    transportKind: 'tauri-ipc',
    onComplexChange: (cid) => {
      selectedComplexes.push(cid);
      return Promise.resolve();
    },
    onInspectCampaignCheckpoint: async (dir) => {
      inspectedDirs.push(dir);
      return {
        kind: 'single_batch',
        completed_items: 2,
        total_items: 4,
        remaining_items: 2,
        failed_items: 0,
        seed: 42,
        exhaustiveness: 8,
      };
    },
  });

  // 1. Welcome Sample Studies Gallery renders all 4 curated study cards + 5 classroom teaching labs (9 total)
  const studyCards = mount.querySelectorAll('[data-welcome-study]');
  assert.equal(studyCards.length, 9);
  assert.equal(mount.querySelectorAll('#kite-welcome-teaching-labs [data-welcome-study]').length, 5);
  const showcaseBtn = mount.querySelector('[data-welcome-study="kinase-triage-showcase"]');
  assert.ok(showcaseBtn);
  showcaseBtn.click();
  await new Promise((r) => setTimeout(r, 15));

  assert.ok(selectedComplexes.includes('2HYY'));
  assert.equal(ui.getDockWorkflowMode(), 'batch');
  assert.equal(mount.querySelector('#btn-triage-filter-all').textContent, 'All (4)');
  assert.equal(mount.querySelector('#btn-triage-filter-keep').textContent, 'Keep (2)');
  assert.equal(mount.querySelector('#btn-triage-filter-review').textContent, 'Review (1)');
  assert.equal(mount.querySelector('#btn-triage-filter-reject').textContent, 'Reject (1)');
  assert.equal(mount.querySelectorAll('#batch-results-tbody tr[data-batch-ligand-id]').length, 4);

  // 2. Filtering to Keep shows strictly the 2 kept hits
  mount.querySelector('#btn-triage-filter-keep').click();
  assert.equal(mount.querySelectorAll('#batch-results-tbody tr[data-batch-ligand-id]').length, 2);

  // 3. Updating note on selected hit persists into getHitTriageSnapshot()
  const noteInput = mount.querySelector('#batch-triage-note-input');
  noteInput.value = 'Confirmed hinge MET318 + DFG-out H-bonds';
  mount.querySelector('#btn-batch-triage-note-save').click();
  const snap = ui.getHitTriageSnapshot();
  assert.equal(snap['batch:2HYY:DEMO_STI_01'].status, 'keep');
  assert.equal(snap['batch:2HYY:DEMO_STI_01'].note, 'Confirmed hinge MET318 + DFG-out H-bonds');

  // 4. Crash-Safe Checkpoint & Resume config + inspect callback
  const cpInput = mount.querySelector('#batch-checkpoint-dir');
  cpInput.value = '/tmp/kite-v041-campaign';
  mount.querySelector('#btn-batch-checkpoint-inspect').click();
  await new Promise((r) => setTimeout(r, 15));
  assert.deepEqual(inspectedDirs, ['/tmp/kite-v041-campaign']);
  assert.match(mount.querySelector('#batch-checkpoint-summary').textContent, /2\/4 completed/);
  assert.deepEqual(ui.getBatchCheckpointConfig(), {
    checkpoint_dir: '/tmp/kite-v041-campaign',
    resume_from_checkpoint: true,
  });

  // 5. Reset clears hit triage cleanly
  ui.resetWorkspaceUi();
  assert.deepEqual(ui.getHitTriageSnapshot(), {});

  ui.dispose();
});

test('v0.4.1 WASM Web App (wasm-local) keeps Batch Hit Triage card visible for curated showcase & .kiteproj', async () => {
  const switchedTabs = [];
  const selectedComplexes = [];
  const { mount, ui } = createMountedWorkbench({
    transportKind: 'wasm-local',
    initialTab: 'analyze',
    onTabChange: (tab) => switchedTabs.push(tab),
    onComplexChange: (id) => {
      selectedComplexes.push(id);
      return Promise.resolve();
    },
  });

  // Batch tab button and card must NOT carry nativeDesktopOnly hidden attribute on wasm-local
  assert.equal(mount.querySelector('#btn-dock-mode-batch').getAttribute('hidden'), null);
  assert.equal(mount.querySelector('#card-dock-batch').getAttribute('hidden'), null);
  // Desktop-only multi-protein switcher and filesystem checkpoint stay hidden on wasm-local
  assert.equal(mount.querySelector('.kite-batch-mode-tabs').getAttribute('hidden'), '');
  assert.equal(mount.querySelector('#batch-checkpoint-details').getAttribute('hidden'), '');

  const showcaseBtn = mount.querySelector('[data-welcome-study="kinase-triage-showcase"]');
  assert.ok(showcaseBtn);
  showcaseBtn.click();
  await new Promise((r) => setTimeout(r, 20));

  assert.ok(selectedComplexes.includes('2HYY'));
  assert.ok(switchedTabs.includes('docking'));
  assert.equal(ui.getDockWorkflowMode(), 'batch');
  assert.equal(mount.querySelector('#card-dock-batch').style.display, '');
  assert.equal(mount.querySelector('#batch-triage-bar').style.display, 'flex');
  assert.equal(mount.querySelector('#btn-triage-filter-all').textContent, 'All (4)');
  assert.equal(mount.querySelector('#btn-triage-filter-keep').textContent, 'Keep (2)');
  assert.equal(mount.querySelectorAll('#batch-results-tbody tr[data-batch-ligand-id]').length, 4);
  assert.equal(mount.querySelector('#btn-batch-pub-table').disabled, false);
  assert.equal(mount.querySelector('#btn-export-triage-csv').disabled, false);
  assert.equal(mount.querySelector('#btn-export-csv').disabled, true);

  // PB-Valid filter hides the 1 invalid decoy row -> 3 rows remain
  const pbChk = mount.querySelector('#chk-batch-triage-pbvalid');
  pbChk.checked = true;
  pbChk.dispatchEvent('change');
  assert.equal(mount.querySelectorAll('#batch-results-tbody tr[data-batch-ligand-id]').length, 3);

  ui.dispose();
});

test('v0.5.0 Prep Inspector Before/After diff, revertable FC overrides, dynamic protocol badge, KITE Script console & offline SMILES->3D', async () => {
  const prepChanges = [];
  const generatedSmiles = [];
  const ranScripts = [];
  const { mount, ui } = createMountedWorkbench({
    transportKind: 'wasm-local',
    initialTab: 'docking',
    onPrepConfigChange: (prep) => prepChanges.push(prep),
    onGenerate3dConformer: async (req) => {
      generatedSmiles.push(req);
      return {
        name: req.name || 'Aspirin_3D',
        smiles: req.smiles,
        added_ligand_id: 'lig_smiles_01',
        ligand_ids: ['lig_smiles_01'],
        added_count: 1,
        is_3d_conformer: true,
        elapsed_ms: 12,
      };
    },
    onRunKiteScript: async (script) => {
      ranScripts.push(script);
      return {
        protocol_version: 'kite-script-v1',
        ok: true,
        statements_executed: 1,
        elapsed_ms: 2,
        lines: [
          {
            line_number: 1,
            command: script,
            ok: true,
            message: 'Selected 37 atoms across 1 residues.',
            matched_atoms: 37,
            matched_residues: 1,
          },
        ],
      };
    },
  });

  // 1. Dynamic protocol badge starts in_scope on wasm-local Vina + pH 7.4 + exh 8
  ui.setReceptorPrep({
    complex_id: '4DFR',
    protein_atoms: 1200,
    ligand_atoms: 33,
    protonation_mode: 'physiological_ph74',
    prep_protocol_version: 'prep-v2-chemgraph',
    chemical_audit: {
      prep_protocol_version: 'prep-v2-chemgraph',
      charge_model: 'gasteiger_marsili_peoe_6iter',
      heavy_atoms: 33,
      net_formal_charge: -2,
      net_partial_charge: -2.0,
      polar_h_count: 5,
      user_override_count: 0,
      warnings: [],
      atom_inspector: [
        {
          atom_index: 5,
          atom_name: 'O1',
          elem: 'O',
          ad4_type: 'OA',
          formal_charge: -1,
          before_formal_charge: 0,
          before_ad4_type: 'OA',
          before_polar_h_count: 1,
          partial_charge: -0.612,
          polar_h_count: 0,
          polar_h_charge: 0,
          changed: true,
          user_overridden: false,
          role_tags: ['Ionized(-1)', 'HBA'],
        },
        {
          atom_index: 6,
          atom_name: 'C1',
          elem: 'C',
          ad4_type: 'C',
          formal_charge: 0,
          before_formal_charge: 0,
          before_ad4_type: 'C',
          before_polar_h_count: 0,
          partial_charge: 0.251,
          polar_h_count: 0,
          polar_h_charge: 0,
          changed: false,
          user_overridden: false,
          role_tags: [],
        },
      ],
    },
  });

  const badge = mount.querySelector('#prep-audit-benchmark-pill');
  assert.ok(badge);
  assert.equal(badge.dataset.benchmarkScope, 'in_scope');
  assert.match(badge.textContent, /Astex85/);

  // Filter to Changed (1) shows strictly the ionized carboxylate atom
  const changedFilter = mount.querySelector('[data-prep-atom-filter="changed"]');
  assert.ok(changedFilter);
  assert.match(changedFilter.textContent, /Changed \(1\)/);
  changedFilter.click();
  assert.equal(mount.querySelectorAll('#prep-atom-inspector-tbody tr.kite-prep-atom-row').length, 1);

  // Clicking FC override '0' on atom 5 emits atom_charge_overrides and drops benchmark scope honestly
  const ovBtn = mount.querySelector('[data-prep-fc-atom="5"][data-prep-fc-val="0"]');
  assert.ok(ovBtn);
  ovBtn.click();
  assert.equal(prepChanges.length, 1);
  assert.deepEqual(prepChanges[0].ligand.atom_charge_overrides, { '5': 0 });
  assert.equal(badge.dataset.benchmarkScope, 'out_of_scope');

  // 2. Quick Fetch 3D routes SMILES offline to pure-Rust 3D conformer generator
  const qInput = mount.querySelector('#dock-quick-ligand-input');
  qInput.value = 'CC(=O)Oc1ccccc1C(=O)O';
  mount.querySelector('#btn-dock-quick-ligand-fetch').click();
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(generatedSmiles.length, 1);
  assert.equal(generatedSmiles[0].smiles, 'CC(=O)Oc1ccccc1C(=O)O');
  assert.match(mount.querySelector('#dock-quick-ligand-status').textContent, /Offline Pure-Rust 3D Conformer/);

  // 3. KITE Script console toggles open and executes commands cleanly
  const scriptBtn = mount.querySelector('#btn-script-console-toggle');
  assert.ok(scriptBtn);
  scriptBtn.click();
  assert.equal(mount.querySelector('#kite-script-console').style.display, 'flex');
  await ui.runKiteScript('select ligand');
  assert.deepEqual(ranScripts, ['select ligand']);
  assert.match(mount.querySelector('#script-console-log').textContent, /Selected 37 atoms/);
  assert.match(mount.querySelector('#script-console-badge').textContent, /1 ok/);

  ui.dispose();
});

test('KITE Script console never hangs on Running when backend returns malformed payload', async () => {
  const { mount, ui } = createMountedWorkbench({
    transportKind: 'wasm-local',
    initialTab: 'docking',
    onRunKiteScript: async () => ({ unexpected: true }),
  });
  mount.querySelector('#btn-script-console-toggle').click();
  await ui.runKiteScript('help');
  assert.equal(mount.querySelector('#script-console-badge').textContent, 'No output');
  assert.match(mount.querySelector('#script-console-log').textContent, /no structured output/i);
  ui.dispose();
});
