// SPDX-License-Identifier: Apache-2.0
// Permanent Round 9 Post-Beta Regression Suite covering:
// KS-45: Mixed-endpoint opt-in consent MUST reset on complex switch (not just project switch),
//        and never auto-re-enable when returning to the previous complex;
// KS-46: Tab 5 Assay Endpoint Policy selector must expose every supported Rust endpoint family (including XC50);
// KS-48: Empty/blank/invalid Active Cutoff (pK >=) must NEVER silently coerce to 0 in panel or controller,
//        while explicit `0` works and omitted programmatic field defaults to 7.0;
// KS-49: Editing/appending below `# Loaded SDF` marker must detach the stale loaded SDF immediately and
//        evaluate the visible edited text; async slow `file.text()` must not overwrite newer user edits/loads.
//
// NOTE: Uses explicit [MOCK] DOM & async stubs to force deterministic ordering. Real Rust parser tests
// live in `crates/kite-studio-core/src/apex/affinity_stats.rs`.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createWorkbenchUI } from '../src/index.js';
import { SUPPORTED_ENDPOINT_POLICY_OPTIONS } from '../src/panels/tab5AffinityPanel.js';
import { createAffinityController } from '../../../apps/shell-tauri/src/controllers/affinityController.js';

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
      contains: (c) => (this.attributes.class || '').split(/\s+/).includes(c),
    };
  }
  get id() { return this.attributes.id || ''; }
  set id(v) { this.attributes.id = String(v); }
  get className() { return this.attributes.class || ''; }
  set className(v) { this.attributes.class = String(v); }
  getAttribute(name) { return this.attributes[name.toLowerCase()] ?? null; }
  setAttribute(name, val) {
    const low = name.toLowerCase();
    this.attributes[low] = String(val);
    if (low.startsWith('data-')) this.dataset[toCamelCase(low)] = String(val);
  }
  removeAttribute(name) { delete this.attributes[name.toLowerCase()]; }
  focus() {}
  appendChild(child) {
    if (child) {
      child.parentNode = this;
      this.children.push(child);
    }
    return child;
  }
  addEventListener(type, fn) {
    const arr = this.listeners.get(type) || [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  removeEventListener(type, fn) {
    const arr = this.listeners.get(type) || [];
    this.listeners.set(type, arr.filter((f) => f !== fn));
  }
  dispatchEvent(ev) {
    const event = typeof ev === 'string' ? { type: ev } : ev;
    event.target = event.target || this;
    for (const fn of [...(this.listeners.get(event.type) || [])]) {
      fn.call(this, event);
    }
    return true;
  }
  click() {
    if (this.disabled) return;
    this.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
  }
  get textContent() {
    return this.children.map((c) => c.textContent).join('');
  }
  set textContent(v) {
    this.children = [new MockTextNode(String(v ?? ''))];
  }
  set innerHTML(html) {
    this.children = [];
    parseHtmlInto(this, String(html ?? ''));
    if (this.tagName === 'select') {
      const opts = this.querySelectorAll('option');
      const sel = opts.find((o) => Object.prototype.hasOwnProperty.call(o.attributes, 'selected')) || opts[0];
      if (sel) this.value = sel.attributes.value ?? sel.textContent;
    }
  }
  get innerHTML() { return this.textContent; }
  matches(selector) {
    const s = selector.trim();
    if (s.startsWith('#')) return this.id === s.slice(1);
    if (s.startsWith('.')) return this.classList.contains(s.slice(1));
    if (s.startsWith('[') && s.endsWith(']')) {
      const inner = s.slice(1, -1);
      const eq = inner.indexOf('=');
      if (eq < 0) return Object.prototype.hasOwnProperty.call(this.attributes, inner.toLowerCase());
      const k = inner.slice(0, eq).trim().toLowerCase();
      const v = inner.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
      return this.attributes[k] === v;
    }
    return this.tagName === s.toLowerCase();
  }
  querySelectorAll(selector) {
    const out = [];
    const walk = (node) => {
      for (const ch of node.children) {
        if (ch.nodeType === 1) {
          if (ch.matches(selector)) out.push(ch);
          walk(ch);
        }
      }
    };
    walk(this);
    return out;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] || null;
  }
}

function parseHtmlInto(parent, html) {
  const stack = [parent];
  const tokenRe = /<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)\s*>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*?)?)\s*(\/?)>|([^<]+)/g;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    const top = stack[stack.length - 1];
    if (m[0].startsWith('<!--')) continue;
    if (m[1]) {
      const closeTag = m[1].toLowerCase();
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tagName === closeTag) {
          stack.length = i;
          break;
        }
      }
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs = parseAttributes(m[3] || '');
      const el = new MockElement(tag, attrs);
      top.appendChild(el);
      if (!m[4] && !VOID_TAGS.has(tag)) {
        stack.push(el);
      }
    } else if (m[5]) {
      top.appendChild(new MockTextNode(decodeEntities(m[5])));
    }
  }
  const syncSelects = (node) => {
    for (const ch of node.children) {
      if (ch.nodeType === 1) {
        if (ch.tagName === 'select') {
          const opts = ch.querySelectorAll('option');
          const sel = opts.find((o) => Object.prototype.hasOwnProperty.call(o.attributes, 'selected')) || opts[0];
          if (sel) ch.value = sel.attributes.value ?? sel.textContent;
        }
        syncSelects(ch);
      }
    }
  };
  syncSelects(parent);
}

function withMockDom(fn) {
  const prevDoc = globalThis.document;
  const prevWin = globalThis.window;
  const root = new MockElement('div', { id: 'app' });
  const mockDoc = {
    body: root,
    documentElement: root,
    createElement: (tag) => new MockElement(tag),
    querySelector: (sel) => root.querySelector(sel),
    querySelectorAll: (sel) => root.querySelectorAll(sel),
    getElementById: (id) => root.querySelector(`#${id}`),
    addEventListener() {},
    removeEventListener() {},
  };
  globalThis.document = mockDoc;
  globalThis.window = {
    innerWidth: 1440,
    innerHeight: 900,
    addEventListener() {},
    removeEventListener() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }),
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
  };
  return Promise.resolve()
    .then(() => fn(root))
    .finally(() => {
      globalThis.document = prevDoc;
      globalThis.window = prevWin;
    });
}

function makeBenchUi(root, callbacks = {}) {
  return createWorkbenchUI({
    mount: root,
    complexes: [
      { id: '2HYY', name: '2HYY', ligand_res: 'STI' },
      { id: '4DFR', name: '4DFR', ligand_res: 'MTX' },
    ],
    presets: [{ id: 'studio-clean', name: 'Studio Clean' }],
    initialComplex: '2HYY',
    initialPreset: 'studio-clean',
    initialTab: 'affinity',
    transportKind: 'tauri',
    ...callbacks,
  });
}

test('KS-45: complex change (clearExperimental=false) MUST reset mixed_explicit opt-in back to Auto', async () => {
  await withMockDom(async (root) => {
    const requests = [];
    const ui = makeBenchUi(root, {
      onTab5EvaluateBenchmark: (req) => requests.push(req),
    });
    const epSel = root.querySelector('#aff5-endpoint-family');
    const txt = root.querySelector('#aff5-exp-textarea');
    const btn = root.querySelector('#btn-aff5-validate');

    txt.value = 'compound_id,pKi\nTest1,9\nTest2,8\nTest3,7\n';
    epSel.value = 'mixed_explicit';
    btn.click();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].allow_mixed_endpoints, true);

    // Simulate switching complex inside the same project (clearExperimental: false, resetPanel: true)
    ui.resetTab5SessionState({ clearStaged: true, clearExperimental: false });

    assert.equal(
      epSel.value,
      '',
      'KS-45: endpoint selector MUST reset to Auto ("") on complex switch even when clearExperimental=false'
    );
    // Experimental textarea data is intentionally NOT erased just to hide the bug!
    assert.ok(txt.value.includes('compound_id,pKi'), 'KS-45: experimental text retained without hiding bug');

    btn.click();
    assert.equal(requests.length, 2);
    assert.equal(
      requests[1].allow_mixed_endpoints,
      false,
      'KS-45: backend request after complex switch MUST carry allow_mixed_endpoints=false'
    );

    // Switching back to original complex (2HYY -> 4DFR -> 2HYY) must NEVER auto-re-enable old consent!
    ui.resetTab5SessionState({ clearStaged: true, clearExperimental: false });
    assert.equal(epSel.value, '', 'KS-45: returning to previous complex keeps Auto policy');

    // Plain tab switch on the SAME complex (affinity -> docking -> affinity) preserves explicit selection & data
    epSel.value = 'mixed_explicit';
    ui.setActiveTab('docking');
    ui.setActiveTab('affinity');
    assert.equal(
      epSel.value,
      'mixed_explicit',
      'KS-45: plain tab switch on the same complex preserves current endpoint selection'
    );

    // New project (clearExperimental=true) clears both consent and pasted text
    ui.resetTab5SessionState({ clearStaged: true, clearExperimental: true });
    assert.equal(epSel.value, '');
    assert.equal(txt.value, '');

    // Direct resetTab5EndpointPolicy() resets consent even when panel data is untouched
    epSel.value = 'mixed_explicit';
    ui.resetTab5EndpointPolicy();
    assert.equal(epSel.value, '');
  });
});

test('KS-46: Tab 5 Assay Endpoint Policy dropdown stays in lockstep with Rust AssayEndpointFamily::parse_filter', async () => {
  await withMockDom(async (root) => {
    const requests = [];
    makeBenchUi(root, {
      onTab5EvaluateBenchmark: (req) => requests.push(req),
    });
    const epSel = root.querySelector('#aff5-endpoint-family');
    const txt = root.querySelector('#aff5-exp-textarea');
    const btn = root.querySelector('#btn-aff5-validate');
    const optValues = epSel.querySelectorAll('option').map((o) => o.attributes.value ?? o.value);

    // Cross-layer table-driven parity against Rust `AssayEndpointFamily::parse_filter`
    const rustPath = path.resolve(
      import.meta.dirname,
      '../../../crates/kite-studio-core/src/apex/affinity_stats.rs'
    );
    const rustSrc = fs.readFileSync(rustPath, 'utf8');
    const fnMatch = rustSrc.match(/fn parse_filter\([\s\S]*?\n    \}/);
    assert.ok(fnMatch, 'Rust AssayEndpointFamily::parse_filter must exist');
    const rustFamilies = [];
    for (const m of fnMatch[0].matchAll(/=>\s*Ok\(Self::([A-Za-z0-9_]+)\)/g)) {
      if (m[1] !== 'StandardValue' && m[1] !== 'GenericPk') {
        rustFamilies.push(m[1].toLowerCase());
      }
    }
    const uniqueRustFamilies = Array.from(new Set(rustFamilies));
    assert.ok(uniqueRustFamilies.includes('xc50'), 'Rust parse_filter must include Xc50');

    for (const fam of uniqueRustFamilies) {
      assert.ok(
        optValues.includes(fam),
        `KS-46 parity violation: Rust AssayEndpointFamily::${fam} missing from Tab 5 selector (${JSON.stringify(optValues)})`
      );
      assert.ok(
        SUPPORTED_ENDPOINT_POLICY_OPTIONS.some((o) => o.value === fam),
        `KS-46: SUPPORTED_ENDPOINT_POLICY_OPTIONS missing ${fam}`
      );
    }

    // Verify selecting `xc50` submits endpoint_family="xc50", allow_mixed_endpoints=false
    txt.value = 'compound_id,pXC50\nTest1,9\n';
    epSel.value = 'xc50';
    btn.click();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].endpoint_family, 'xc50');
    assert.equal(requests[0].allow_mixed_endpoints, false);
  });
});

test('KS-48: blank/invalid Active Cutoff stops evaluation (never coerces to 0), explicit 0 is allowed, controller rejects blank', async () => {
  await withMockDom(async (root) => {
    const requests = [];
    makeBenchUi(root, {
      onTab5EvaluateBenchmark: (req) => requests.push(req),
    });
    const txt = root.querySelector('#aff5-exp-textarea');
    const cutoffEl = root.querySelector('#aff5-cutoff-pk');
    const btn = root.querySelector('#btn-aff5-validate');
    const diagEl = root.querySelector('#aff5-val-diagnostics');
    const badgeEl = root.querySelector('#aff5-val-badge');

    txt.value = 'compound_id,pKi\nTest1,9\nTest2,8\nTest3,7\n';

    // 1. Explicit 8 -> valid
    cutoffEl.value = '8';
    btn.click();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].active_cutoff_pk, 8);

    // 2. Blank "" -> MUST NOT submit active_cutoff_pk: 0! Must stop & surface error!
    cutoffEl.value = '';
    btn.click();
    assert.equal(
      requests.length,
      1,
      'KS-48: blank Active Cutoff MUST block evaluation instead of coercing "" to 0'
    );
    assert.equal(cutoffEl.getAttribute('aria-invalid'), 'true');
    assert.ok(badgeEl.classList.contains('err') || /invalid|cutoff/i.test(badgeEl.textContent));
    assert.ok(diagEl.textContent.length > 0);

    // 3. Whitespace-only "   " -> also blocked
    cutoffEl.value = '   ';
    btn.click();
    assert.equal(requests.length, 1, 'KS-48: whitespace-only Active Cutoff must be blocked');

    // 4. Explicit "0" -> ALLOWED and sends 0!
    cutoffEl.value = '0';
    btn.click();
    assert.equal(requests.length, 2, 'KS-48: explicit 0 cutoff must be accepted');
    assert.equal(requests[1].active_cutoff_pk, 0);
    assert.notEqual(cutoffEl.getAttribute('aria-invalid'), 'true');

    // 4b. Browser badInput (e.g. non-numeric text inside <input type="number">) -> blocked!
    cutoffEl.value = '';
    cutoffEl.validity = { badInput: true };
    btn.click();
    assert.equal(requests.length, 2, 'KS-48: badInput must block evaluation');
    assert.equal(cutoffEl.getAttribute('aria-invalid'), 'true');
    cutoffEl.validity = { badInput: false };

    // 4c. Recover cleanly back to 8 and 7
    cutoffEl.value = '8';
    cutoffEl.dispatchEvent('input');
    btn.click();
    assert.equal(requests.length, 3);
    assert.equal(requests[2].active_cutoff_pk, 8);
    cutoffEl.value = '7';
    btn.click();
    assert.equal(requests.length, 4);
    assert.equal(requests[3].active_cutoff_pk, 7);

    // 5. Controller API: omitted -> default 7.0; explicit 0 -> 0; explicit "" / null / bool / NaN / "abc" -> rejected!
    const sent = [];
    const ctrl = createAffinityController({
      bridge: {
        evaluateAffinityBenchmark: async (req) => {
          sent.push(req);
          return { matched_count: 3, active_cutoff_pk: req.active_cutoff_pk };
        },
      },
      getComplexId: () => '2HYY',
      getBatchId: () => null,
    });
    await ctrl.evaluateAffinityBenchmark({ experimental_csv: txt.value });
    assert.equal(sent[0].active_cutoff_pk, 7.0, 'omitted active_cutoff_pk defaults to 7.0');
    await ctrl.evaluateAffinityBenchmark({ experimental_csv: txt.value, active_cutoff_pk: 0 });
    assert.equal(sent[1].active_cutoff_pk, 0, 'explicit 0 passes through controller');
    for (const bad of ['', '   ', null, true, false, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, 'abc']) {
      await assert.rejects(
        () => ctrl.evaluateAffinityBenchmark({ experimental_csv: txt.value, active_cutoff_pk: bad }),
        /active_cutoff_pk/i,
        `KS-48 controller must reject invalid active_cutoff_pk=${JSON.stringify(bad)}`
      );
    }
  });
});

test('KS-49: full file/edit lifecycle (append, undo, detach, replace, same-name reload, rapid double load, async race)', async () => {
  await withMockDom(async (root) => {
    const requests = [];
    const ui = makeBenchUi(root, {
      onTab5EvaluateBenchmark: (req) => requests.push(req),
    });
    const fileInput = root.querySelector('#input-aff5-exp-file');
    const txt = root.querySelector('#aff5-exp-textarea');
    const btn = root.querySelector('#btn-aff5-validate');
    const btnDetach = root.querySelector('#btn-aff5-clear-exp-file');
    const sourceLabel = root.querySelector('#aff5-exp-source-label');
    const badgeEl = root.querySelector('#aff5-val-badge');
    const diagEl = root.querySelector('#aff5-val-diagnostics');

    const oneSdf =
      'Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9\n\n$$$$\n' +
      'Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n>8\n\n$$$$\n' +
      'Test3\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n7\n\n$$$$\n';
    const oneSdfV2 =
      'Test1\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n9.5\n\n$$$$\n' +
      'Test2\n  KITE\n\n  0  0  0  0  0  0  0  0  0999 V2000\nM  END\n>  <pKi>\n8.5\n\n$$$$\n';

    // 1. Load one.sdf via file input -> source bar & diagnostics reflect filename & record count
    fileInput.files = [{ name: 'one.sdf', text: async () => oneSdf }];
    fileInput.dispatchEvent('change');
    await new Promise((r) => setTimeout(r, 10));
    const markerBeforeEdit = txt.value;
    assert.match(sourceLabel.textContent, /one\.sdf.*3 records/i);
    assert.equal(ui.getTab5ExperimentalSourceState().fileName, 'one.sdf');
    assert.equal(ui.getTab5ExperimentalSourceState().recordCount, 3);

    btn.click();
    assert.equal(requests.length, 1);
    assert.equal(requests[0].experimental_sdf, oneSdf);
    assert.equal(requests[0].experimental_csv, null);
    ui.setTab5ValidationReport({
      matched_count: 2,
      total_experimental: 3,
      skipped_rows_count: 1,
      censored_rows_count: 1,
      used_value_column: 'pKi',
      used_endpoint_family: 'Ki',
      active_cutoff_pk: 7.0,
      methods: [],
      points: [],
    });
    assert.match(diagEl.textContent, /Source: SDF file "one\.sdf" \(3 records\)/);

    // 2. Keep `# Loaded SDF...` line and append bench3.csv underneath -> detaches stale SDF immediately!
    const bench3 = 'compound_id,pKi\nTest1,9\nTest2,8\nTest3,7\n';
    txt.value = `${markerBeforeEdit}\n${bench3}`;
    txt.dispatchEvent('input');
    assert.match(sourceLabel.textContent, /detached from one\.sdf/i);
    btn.click();
    assert.equal(requests.length, 2);
    assert.equal(requests[1].experimental_sdf, null);
    assert.ok(String(requests[1].experimental_csv || '').includes('compound_id,pKi'));

    // 3. Undo back to ONLY `# Loaded SDF...` placeholder -> MUST NOT silently resurrect stale one.sdf!
    txt.value = markerBeforeEdit;
    txt.dispatchEvent('input');
    btn.click();
    assert.equal(requests.length, 2, 'KS-49: undoing back to placeholder line must NOT silently reuse detached SDF');
    assert.match(badgeEl.textContent, /Detached/i);
    assert.match(diagEl.textContent, /detached after editing/i);

    // 4. Reload same-name DIFFERENT file (`one.sdf` v2 with 2 records) -> updates file & record count!
    fileInput.files = [{ name: 'one.sdf', text: async () => oneSdfV2 }];
    fileInput.dispatchEvent('change');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(ui.getTab5ExperimentalSourceState().recordCount, 2);
    btn.click();
    assert.equal(requests.length, 3);
    assert.equal(requests[2].experimental_sdf, oneSdfV2);

    // 5. Detach File button clears marker & attached file
    btnDetach.click();
    assert.equal(txt.value, '');
    assert.equal(ui.getTab5ExperimentalSourceState().mode, 'none');

    // 6. Rapid double load: slow file 1 starts first, fast file 2 finishes first, late file 1 MUST be dropped!
    let resolveSlow1;
    const pSlow1 = new Promise((res) => { resolveSlow1 = res; });
    fileInput.files = [{ name: 'slow_first.sdf', text: () => pSlow1 }];
    fileInput.dispatchEvent('change');

    fileInput.files = [{ name: 'fast_second.sdf', text: async () => oneSdfV2 }];
    fileInput.dispatchEvent('change');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(ui.getTab5ExperimentalSourceState().fileName, 'fast_second.sdf');

    resolveSlow1(oneSdf);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(
      ui.getTab5ExperimentalSourceState().fileName,
      'fast_second.sdf',
      'KS-49: late slow file 1 must NOT overwrite fast file 2'
    );

    // 7. Slow async file.text() racing with user edit -> user edit wins
    let resolveSlow2;
    const pSlow2 = new Promise((res) => { resolveSlow2 = res; });
    fileInput.files = [{ name: 'slow_old.sdf', text: () => pSlow2 }];
    fileInput.dispatchEvent('change');

    txt.value = bench3;
    txt.dispatchEvent('input');
    resolveSlow2(oneSdf);
    await new Promise((r) => setTimeout(r, 15));

    assert.equal(txt.value, bench3, 'KS-49: slow file.text() must NOT overwrite newer user textarea input');
    btn.click();
    assert.equal(requests.length, 4);
    assert.equal(requests[3].experimental_sdf, null);
    assert.equal(requests[3].experimental_csv, bench3);

    // 8. Slow async file.text() racing with project switch (resetTab5SessionState) -> dropped!
    let resolveSlow3;
    const pSlow3 = new Promise((res) => { resolveSlow3 = res; });
    fileInput.files = [{ name: 'before_project_switch.sdf', text: () => pSlow3 }];
    fileInput.dispatchEvent('change');
    ui.resetTab5SessionState({ clearStaged: true, clearExperimental: true });
    resolveSlow3(oneSdf);
    await new Promise((r) => setTimeout(r, 15));
    assert.equal(txt.value, '', 'KS-49: slow file.text() from previous project must NOT populate new project');
    assert.equal(ui.getTab5ExperimentalSourceState().mode, 'none');
  });
});
