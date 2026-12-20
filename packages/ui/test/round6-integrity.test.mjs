// SPDX-License-Identifier: Apache-2.0
// Permanent Round 6 Post-Beta Regression Suite covering:
// KS-30/31: Tab 5 Affinity benchmark provenance (used_value_column, used_unit_summary),
//           skipped/censored row diagnostics, warning badge, and stale-clearing on failure;
// KS-27/29: MD active reference frame readout, Pause preservation, strict un-clamped UI
//           input capture + bridge rejection for inverted/empty/out-of-bounds/negative/float ranges;
// KS-33:    Transient ephemeral MD previews never mutate Multi-Protein Matrix / Wizard pool,
//           and explicit permanent target promotion stays synchronized across main panel & Wizard;
// KS-32:    Superpose invalidation on failed alignment & alignment-input edits (while visual-only
//           overlay style tweaks preserve result), plus controlled reverse-order race guard.
//
// NOTE: This JS UI/controller suite uses explicit [MOCK] DOM & async stubs to force
// deterministic ordering. Real Rust numerical/archive tests live in kite-md & kite-studio-core.

import test from 'node:test';
import assert from 'node:assert/strict';

import { createWorkbenchUI } from '../src/index.js';
import {
  KiteErrorCode,
  KiteStudioError,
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
    initialTab: 'docking',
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

test('KS-30/KS-31: Tab 5 Affinity displays provenance & skipped/censored diagnostics and clears on failure', () => {
  const { ui, mount, cleanup } = makeMockWorkbench();
  try {
    ui.setTab5UniversalBatchReport({
      batch_id: 'ub_1',
      total_items: 3,
      completed_items: 3,
      failed_items: 0,
      items: [
        { case_id: 'Test1', filename: 'Test1.sdf', n_poses_scored: 1, hybrid_pk: 6.278, hybrid_s_rank: 0.278 },
        { case_id: 'Test2', filename: 'Test2.sdf', n_poses_scored: 1, hybrid_pk: 6.293, hybrid_s_rank: 0.293 },
        { case_id: 'Test3', filename: 'Test3.sdf', n_poses_scored: 1, hybrid_pk: 6.202, hybrid_s_rank: 0.202 },
      ],
    });

    ui.setTab5ValidationReport({
      source_label: 'run:1+run:2+run:3',
      total_predictions: 3,
      total_experimental: 2,
      matched_count: 2,
      active_cutoff_pk: 7.0,
      primary_method_id: 'hybrid_pk',
      used_value_column: 'Ki_nM',
      used_unit_summary: 'nM → pK (from header \'Ki_nM\')',
      skipped_rows_count: 1,
      censored_rows_count: 1,
      skipped_row_samples: ["row 3 (Test2): censored value '<10'"],
      warnings: ["Skipped 1 experimental row(s) (1 censored): row 3 (Test2): censored value '<10'"],
      methods: [{ method_id: 'hybrid_pk', label: 'Boltz-2 Hybrid pK', unit: 'pK', n_matched: 2, spearman_rho: 1.0, pearson_r: 1.0, kendall_tau_b: 1.0, rmse_pk: 2.006, mae_pk: 1.760 }],
      points: [
        { compound_id: 'Test1', experimental_pk: 9.0, hybrid_pk: 6.278, hybrid_s_rank: 0.278 },
        { compound_id: 'Test3', experimental_pk: 7.0, hybrid_pk: 6.202, hybrid_s_rank: 0.202 },
      ],
    });

    const valBadge = mount.querySelector('#aff5-val-badge');
    const valDiag = mount.querySelector('#aff5-val-diagnostics');
    assert.ok(valBadge.textContent.includes('2 matched') && valBadge.textContent.includes('1 skipped'));
    assert.ok(valDiag.textContent.includes('Ki_nM'));
    assert.ok(valDiag.textContent.includes("Test2") && valDiag.textContent.includes("<10"));
    assert.equal(mount.querySelector('#aff5-kpi-candidates').textContent, '3');
    assert.equal(mount.querySelector('#aff5-kpi-n').textContent, '2');

    // Failed evaluation clears stale KPIs and surfaces exact error message
    ui.setTab5ValidationReport(null, { failed: true, errorMessage: 'unrecognized activity unit "foo"' });
    assert.equal(valBadge.textContent, 'Error');
    assert.ok(valDiag.textContent.includes('foo'));
    assert.equal(mount.querySelector('#aff5-kpi-n').textContent, '—');
    assert.equal(mount.querySelector('#aff5-kpi-rho').textContent, '—');
  } finally {
    cleanup();
  }
});

test('KS-27/KS-29: MD readout shows active reference frame, preserves Pause state, and UI never clamps invalid ranges', () => {
  const analyzedConfigs = [];
  const { ui, mount, cleanup } = makeMockWorkbench({
    onMdAnalyze: (cfg) => analyzedConfigs.push(cfg),
  });
  try {
    ui.setMdSession({
      session_id: 'md_ca1',
      title: 'CA1_comp1',
      frame_count: 1001,
      solute_atoms: 4135,
      protein_atoms: 4100,
      ligand_atoms: 34,
      metal_atoms: 1,
      start_time_ps: 0,
      end_time_ps: 100000,
      ligand_res: 'LIG',
    });

    ui.setMdFrameState({
      frameIndex: 242,
      totalFrames: 1001,
      timePs: 24200,
      rmsdAngstrom: 0.0,
      ligandRmsdAngstrom: 0.0,
      rgAngstrom: 17.51,
      referenceFrame: 242,
      playing: true,
    });
    const readout1 = mount.querySelector('#md-frame-readout').textContent;
    assert.ok(readout1.includes('Frame 243 / 1001'), readout1);
    assert.ok(readout1.includes('RMSD 0.00 Å'), readout1);
    assert.ok(readout1.includes('Lig 0.00 Å'), readout1);
    assert.ok(readout1.includes('Ref #243 (idx 242)'), readout1);

    // Pause partial update preserves time, RMSD, Lig, Rg, and Ref (KS-15 + KS-27)
    ui.setMdFrameState({ frameIndex: 242, totalFrames: 1001, playing: false });
    const readout2 = mount.querySelector('#md-frame-readout').textContent;
    assert.equal(readout2, readout1);

    // KS-29: Typing invalid inverted/zero/out-of-bounds inputs MUST NOT be silently clamped by UI
    mount.querySelector('#md-start-frame').value = '300';
    mount.querySelector('#md-end-frame').value = '200';
    mount.querySelector('#md-stride').value = '0';
    mount.querySelector('#md-ref-frame').value = '5000';
    const rawCfg = ui.getMdAnalyzeConfig();
    assert.equal(rawCfg.start_frame, 300);
    assert.equal(rawCfg.end_frame, 200);
    assert.equal(rawCfg.stride, 0);
    assert.equal(rawCfg.reference_frame, 5000);
    assert.throws(
      () => normalizeMdAnalyzeRequest(rawCfg, { totalFrames: 1001 }),
      (err) => err instanceof KiteStudioError && err.code === KiteErrorCode.InvalidMdInput
    );
  } finally {
    cleanup();
  }
});

test('KS-33: Ephemeral MD previews never mutate Multi-Protein campaign & explicit promotion stays synced with Wizard', () => {
  const { ui, mount, cleanup } = makeMockWorkbench();
  try {
    const baseCampaignComplexes = [
      { id: '2HYY', title: '2HYY' },
      { id: '3HTB', title: '3HTB' },
      { id: '4DFR', title: '4DFR' },
      { id: 'A', title: 'Target A' },
      { id: 'B', title: 'Target B' },
      { id: 'C', title: 'Target C' },
    ];
    ui.setComplexOptions(baseCampaignComplexes, 'A');
    ui.setLigandLibrary([
      { ligand_id: 'L1', name: 'Lig1', source_file: 'mini.sdf', heavy_atom_count: 20, rotatable_bonds: 2, molecular_weight: 300 },
      { ligand_id: 'L2', name: 'Lig2', source_file: 'mini.sdf', heavy_atom_count: 22, rotatable_bonds: 3, molecular_weight: 320 },
    ]);
    ui.loadCampaignSpec({
      campaign_id: 'camp_ks33',
      name: 'Three-Target Campaign',
      ligand_sets: [{ set_id: 'set_mini', name: 'mini', origin: { kind: 'file', source_file: 'mini.sdf' }, ligand_ids: ['L1', 'L2'] }],
      assignments: [{ set_id: 'set_mini', targets: { kind: 'complex_ids', complex_ids: ['A', 'B', 'C'] } }],
    });

    const countPairs = (targets) =>
      targets.reduce((s, t) => s + (Array.isArray(t.ligand_ids) ? t.ligand_ids.length : 0), 0);

    const targetsBefore = ui.getMultiProteinSelection();
    assert.equal(targetsBefore.length, 3);
    assert.equal(countPairs(targetsBefore), 6);

    // Even if an ephemeral entry were passed in complex list, syncMultiTargetInventory skips is_ephemeral=true!
    ui.setComplexOptions(
      [...baseCampaignComplexes, { id: 'MD_PREVIEW_F42', title: 'MD Frame 43', is_ephemeral: true }],
      'A'
    );
    const targetsAfterEph = ui.getMultiProteinSelection();
    assert.equal(targetsAfterEph.length, 3);
    assert.equal(countPairs(targetsAfterEph), 6);

    // Explicit permanent target promotion (is_ephemeral = false) on an explicit complex_ids campaign:
    // Main panel and Wizard MUST agree (0 ligands assigned to D until user assigns, NOT main=8 vs wizard=6!)
    ui.setComplexOptions(
      [...baseCampaignComplexes, { id: 'D_PROMOTED', title: 'Promoted MD Frame', is_ephemeral: false }],
      'D_PROMOTED'
    );
    const targetsAfterExplicit = ui.getMultiProteinSelection();
    const promotedSpec = targetsAfterExplicit.find((t) => t.complex_id === 'D_PROMOTED');
    assert.ok(promotedSpec, 'explicitly promoted permanent target is in target pool');
    assert.equal(
      promotedSpec.ligand_ids.length,
      0,
      'KS-33: main panel must stay in exact parity with Wizard explicit assignments (0 ligands on D_PROMOTED, not implicit 2)'
    );
    assert.equal(countPairs(targetsAfterExplicit), 6);

    // On an `all_targets` campaign, explicitly promoting a permanent target assigns it consistently on BOTH surfaces
    ui.loadCampaignSpec({
      campaign_id: 'camp_ks33_all',
      name: 'All-Targets Campaign',
      ligand_sets: [{ set_id: 'set_mini', name: 'mini', origin: { kind: 'file', source_file: 'mini.sdf' }, ligand_ids: ['L1', 'L2'] }],
      assignments: [{ set_id: 'set_mini', targets: { kind: 'all_targets' } }],
    });
    ui.setComplexOptions(
      [...baseCampaignComplexes, { id: 'D_PROMOTED', title: 'Promoted', is_ephemeral: false }, { id: 'E_PROMOTED', title: 'Promoted 2', is_ephemeral: false }],
      'E_PROMOTED'
    );
    const targetsAll = ui.getMultiProteinSelection();
    assert.equal(targetsAll.length, 5);
    assert.equal(countPairs(targetsAll), 10);
  } finally {
    cleanup();
  }
});

test('KS-32: Superpose invalidates stale result on failure & input edits, preserves on visual style tweaks, and blocks reverse-order race', async () => {
  let inputInvalidationCount = 0;
  let styleChangeCount = 0;
  const { ui, mount, cleanup } = makeMockWorkbench({
    onSuperposeInputsChange: () => {
      inputInvalidationCount += 1;
      ui.clearSuperposeResult({ statusMessage: 'Alignment inputs changed — click Align & Overlay to compute updated fit.' });
    },
    onSuperposeStyleChange: () => {
      styleChangeCount += 1;
    },
  });

  try {
    ui.setComplexOptions([
      { id: '2HYY', title: '2HYY' },
      { id: 'SPIN', title: 'SPIN' },
      { id: '4DFR', title: '4DFR' },
    ], '2HYY');

    // Populate a valid alignment result
    ui.setSuperposeResult({
      reference_id: '2HYY',
      mobile_id: 'SPIN',
      reference_chain: 'A',
      mobile_chain: 'A',
      rmsd_angstrom: 0.0,
      all_pairs_rmsd_angstrom: 0.0,
      tm_score: 1.0,
      aligned_residues: 263,
      pruned_residues: 0,
      fitted_atom_pairs: 263,
      seq_identity_pct: 100.0,
      aligned_pdb_text: 'ATOM      1  CA  ALA A   1       0.000   0.000   0.000\nEND\n',
      pairs: [],
      warnings: [],
    });
    const exportBtn = mount.querySelector('#btn-superpose-export-pdb');
    const metricsEl = mount.querySelector('#superpose-metrics');
    assert.equal(exportBtn.disabled, false);
    assert.ok(metricsEl.textContent.includes('0.00'));

    // Visual-only overlay style tweak MUST NOT invalidate the alignment!
    mount.querySelector('#superpose-overlay-opacity').value = '0.55';
    mount.querySelector('#superpose-overlay-opacity').dispatchEvent({ type: 'input' });
    assert.equal(styleChangeCount, 1);
    assert.equal(inputInvalidationCount, 0);
    assert.equal(exportBtn.disabled, false);

    // Changing mobile chain or mobile structure MUST invalidate stale result & disable Export PDB
    mount.querySelector('#superpose-mob-chain').value = 'Z';
    mount.querySelector('#superpose-mob-chain').dispatchEvent({ type: 'input' });
    assert.equal(inputInvalidationCount, 1);
    assert.equal(exportBtn.disabled, true);
    assert.equal(metricsEl.innerHTML, '');

    // Re-populate then fail -> clearSuperposeResult({ badgeText: 'Error', badgeCls: 'err' }) disables export & wipes metrics
    ui.setSuperposeResult({
      reference_id: '2HYY',
      mobile_id: 'SPIN',
      reference_chain: 'A',
      mobile_chain: 'A',
      rmsd_angstrom: 0.0,
      all_pairs_rmsd_angstrom: 0.0,
      tm_score: 1.0,
      aligned_residues: 263,
      pruned_residues: 0,
      fitted_atom_pairs: 263,
      seq_identity_pct: 100.0,
      aligned_pdb_text: 'ATOM      1  CA  ALA A   1       0.000   0.000   0.000\nEND\n',
      pairs: [],
      warnings: [],
    });
    ui.clearSuperposeResult({
      statusMessage: 'mobile chain "Z" not found in SPIN',
      badgeText: 'Error',
      badgeCls: 'err',
    });
    assert.equal(exportBtn.disabled, true);
    assert.equal(mount.querySelector('#superpose-badge').textContent, 'Error');
    assert.equal(metricsEl.innerHTML, '');

    // Controlled reverse-order race guard check: A starts slow, B finishes first, late A (success or error) is ignored
    const guard = createRevisionGuard();
    let activeRes = null;
    const deferred = () => {
      let resolve, reject;
      const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
      return { promise, resolve, reject };
    };
    const dA = deferred();
    const dB = deferred();
    const runRace = async (label, d) => {
      const rev = guard.next();
      try {
        const out = await d.promise;
        if (!guard.isCurrent(rev)) return null;
        activeRes = out;
        return out;
      } catch (e) {
        if (guard.isCurrent(rev)) activeRes = { error: e.message };
        return null;
      }
    };
    const pA = runRace('A', dA);
    const pB = runRace('B', dB);
    dB.resolve({ mobile_id: '4DFR', rmsd_angstrom: 1.2 });
    await pB;
    assert.equal(activeRes.mobile_id, '4DFR');
    dA.reject(new Error('stale chain Z failure'));
    await pA;
    assert.equal(activeRes.mobile_id, '4DFR', 'late stale failure A must never clobber newer valid B');
  } finally {
    cleanup();
  }
});
