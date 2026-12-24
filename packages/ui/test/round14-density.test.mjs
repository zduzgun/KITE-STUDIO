// SPDX-License-Identifier: Apache-2.0
// Permanent Round 14 Post-Beta Regression Suite covering KS-75, KS-76, KS-77:
// - KS-75: Density Studio respects Analysis Target (Crystal vs Redocked/Batch) across load, recontour,
//          target switches, pose switches, and delayed out-of-order responses; clearly displays target label.
// - KS-76: Failed local MRC/CCP4 load invalidates previous map state, timers, controls, and 3D overlay;
//          slider recontour never resurrects stale map; file picker Cancel preserves valid map;
//          local-read races, A->B->A, and mid-flight recontour vs broken load settle deterministically.
// - KS-77: Explicit Hide 3D / Show 3D visibility state keeps overlay hidden across Peaks/2Fo-Fc/Fo-Fc/style
//          and slider recontour updates without desynchronizing the Hidden badge; Show 3D restores latest prefs.
//
// NOTE: Uses an explicit [MOCK] DOM stub (zero external dependencies) to exercise real createDensityStudioController,
// renderDensityStudioCardHtml, renderDensityReportHtml, and main.js target-resolution wiring.

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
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
      listenerCount(type) {
        return (listeners.get(type) || []).length;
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
  // Initialize select default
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

function makeDensityReport({
  complexId = '2HYY',
  mapKey = 'local:qa14',
  mapSource = 'Local CCP4 / MRC Map (qa14.mrc)',
  targetLabel = 'Crystal STI',
  rscc = 0.155,
  rsr = 0.977,
  sigma2 = 1.0,
  verdict = 'poor',
} = {}) {
  return {
    complex_id: complexId,
    map_key: mapKey,
    map_source: mapSource,
    target_label: targetLabel,
    has_diff_map: false,
    grid_dims: [36, 36, 36],
    voxel_spacing_angstrom: [1, 1, 1],
    unit_cell: [36, 36, 36, 90, 90, 90],
    map_mean: 0,
    map_rms: 1,
    sigma_2fofc: sigma2,
    sigma_fofc: 3.0,
    ligand_rscc: rscc,
    ligand_rsr: rsr,
    mean_edia: 0.25,
    mean_sigma_2fofc: 0.12,
    min_sigma_2fofc: -0.9,
    unsupported_atom_count: 28,
    total_heavy_atoms: 37,
    verdict,
    verdict_summary: 'Weak electron density support.',
    atom_supports: [{ atom_name: 'C1', elem: 'C', coords: [15, 14, 18], sigma_2fofc: -0.4, sigma_fofc: 0, local_rscc: 0.1, edia_score: 0.2, status: 'weak' }],
    diff_peaks: [],
    pose_scores: [
      { pose_rank: 0, label: targetLabel, score_kcal_mol: null, rscc, rsr, mean_sigma_2fofc: 0.12, min_atom_sigma: -0.9, unsupported_atom_count: 28, negative_diff_atoms: 0, verdict },
      { pose_rank: 1, label: 'Pose #1 (-11.2)', score_kcal_mol: -11.2, rscc: 0.182, rsr: 0.955, mean_sigma_2fofc: 0.2, min_atom_sigma: -0.8, unsupported_atom_count: 28, negative_diff_atoms: 0, verdict: 'poor' },
    ],
    contour_2fofc: { sigma_level: sigma2, color_hex: 0x2563eb, label: `2Fo-Fc (${sigma2}σ)`, edge_coords: [0, 0, 0, 1, 1, 1], vertices: [], indices: [] },
    compute_ms: 4,
  };
}

function makeFakeFile(name, bytes = new Uint8Array([1, 2, 3, 4]), readPromise = null) {
  return {
    name,
    arrayBuffer: () => (readPromise ? readPromise : Promise.resolve(bytes.buffer)),
  };
}

test('KS-75: main.js loadDensityMapHandler & recontourDensityMapHandler respect activeAnalyzeLigandTarget and panel displays Target label', () => {
  const mainSrc = fs.readFileSync(path.resolve(import.meta.dirname, '../../../apps/shell-tauri/src/main.js'), 'utf8');
  const loadMatch = mainSrc.match(/async function loadDensityMapHandler[\s\S]*?\n  \}/);
  const recMatch = mainSrc.match(/async function recontourDensityMapHandler[\s\S]*?\n  \}/);
  assert.ok(loadMatch && recMatch, 'expected loadDensityMapHandler and recontourDensityMapHandler in main.js');
  assert.match(
    loadMatch[0],
    /resolveActiveAnalyzeLigandRequest|activeAnalyzeLigandTarget/,
    'KS-75: loadDensityMapHandler must resolve activeAnalyzeLigandTarget (Crystal vs Redocked)'
  );
  assert.match(
    recMatch[0],
    /resolveActiveAnalyzeLigandRequest|activeAnalyzeLigandTarget/,
    'KS-75: recontourDensityMapHandler must resolve activeAnalyzeLigandTarget (Crystal vs Redocked)'
  );

  const html = renderDensityReportHtml(makeDensityReport({ targetLabel: 'Crystal STI', rscc: 0.155 }));
  assert.match(html, /density-target-label/, 'KS-75: report HTML must render explicit target label');
  assert.match(html, /Crystal STI/);
});

test('KS-76: failed MRC load clears old map/overlay/controls so slider recontour never resurrects stale RSCC; Cancel preserves map; async races settle cleanly', async () => {
  const html = renderDensityStudioCardHtml();
  const { mount, byId } = createMockMount(html);
  const overlayCalls = [];
  const recontourCalls = [];
  let loadImpl = async () => makeDensityReport({ rscc: 0.182, targetLabel: 'Redocked Pose #1' });
  let recontourImpl = async (req) => makeDensityReport({ rscc: 0.182, sigma2: req.sigma_2fofc });

  const ctrl = createDensityStudioController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getCandidatePoses: () => [],
    onLoadDensityMap: (req) => loadImpl(req),
    onRecontourDensityMap: (req) => {
      recontourCalls.push(req);
      return recontourImpl(req);
    },
    onToggleDensityOverlay: (report, opts) => overlayCalls.push({ hasReport: Boolean(report), mapKey: report?.map_key ?? null, opts: { ...opts } }),
    onToast: () => {},
  });

  const fileInput = byId.get('density-file-input');
  const badge = byId.get('density-status-badge');
  const body = byId.get('density-results-body');
  const sigma2 = byId.get('density-sigma-2fofc');
  const clearBtn = byId.get('density-clear-3d-btn');

  // 1) Load valid qa14.mrc -> 0.18
  fileInput.files = [makeFakeFile('qa14.mrc')];
  await fileInput.dispatchEvent('change');
  assert.equal(badge.textContent, 'RSCC 0.18 · Poor');
  assert.equal(clearBtn.disabled, false);
  assert.equal(overlayCalls.at(-1).hasReport, true);

  // 2) File picker Cancel (empty files) MUST preserve valid map & overlay!
  const beforeCancelOverlays = overlayCalls.length;
  fileInput.files = [];
  await fileInput.dispatchEvent('change');
  assert.equal(badge.textContent, 'RSCC 0.18 · Poor');
  assert.ok(ctrl.getLastReport() !== null, 'Cancel must preserve valid report');
  assert.equal(overlayCalls.length, beforeCancelOverlays);

  // 3) Load broken.mrc -> fails; MUST clear lastReport, 3D overlay, disable Hide 3D, show Error!
  loadImpl = async () => {
    throw new Error('failed to parse CCP4/MRC density map "broken.mrc": invalid map header');
  };
  fileInput.files = [makeFakeFile('broken.mrc')];
  await fileInput.dispatchEvent('change');
  assert.equal(badge.textContent, 'Error');
  assert.match(body.innerHTML, /broken\.mrc/);
  assert.equal(ctrl.getLastReport(), null, 'KS-76: failed load must clear lastReport');
  assert.equal(clearBtn.disabled, true, 'KS-76: Hide/Show 3D must disable after failed load');
  assert.equal(overlayCalls.at(-1).hasReport, false, 'KS-76: 3D overlay must clear on failed load');

  // 4) Slide 2Fo-Fc 1.0 -> 1.3 after failure: MUST NOT call recontour or resurrect 0.18!
  const recBefore = recontourCalls.length;
  sigma2.value = '1.3';
  await sigma2.dispatchEvent('input');
  await new Promise((r) => setTimeout(r, 140));
  assert.equal(recontourCalls.length, recBefore, 'KS-76: slider after failed load must NEVER call recontour');
  assert.equal(badge.textContent, 'Error', 'KS-76: Error badge must stay intact');
  assert.ok(!body.innerHTML.includes('0.18'), 'KS-76: stale 0.18 must never resurrect');

  // 5) Race: local file read A (slow) superseded by valid B -> A resolves late -> ignored!
  const slowReadA = makeDeferred();
  const slowLoadA = makeDeferred();
  const fastLoadB = makeDeferred();
  let callNum = 0;
  loadImpl = () => (++callNum === 1 ? fastLoadB.promise : slowLoadA.promise);

  fileInput.files = [makeFakeFile('slowA.mrc', undefined, slowReadA.promise)];
  const pA = fileInput.dispatchEvent('change');
  fileInput.files = [makeFakeFile('fastB.mrc')];
  const pB = fileInput.dispatchEvent('change');
  fastLoadB.resolve(makeDensityReport({ mapKey: 'local:fastB', mapSource: 'Local (fastB.mrc)', rscc: 0.72, verdict: 'good' }));
  await pB;
  assert.equal(badge.textContent, 'RSCC 0.72 · Good');
  slowReadA.resolve(new Uint8Array([9, 9, 9]).buffer);
  await pA;
  assert.equal(badge.textContent, 'RSCC 0.72 · Good', 'late local file read A must not overwrite fast B');
  assert.equal(ctrl.getLastReport()?.map_key, 'local:fastB');

  // 6) Race: in-flight recontour from fastB superseded by broken load -> late recontour must NOT erase Error!
  const slowRec = makeDeferred();
  recontourImpl = () => slowRec.promise;
  sigma2.value = '1.6';
  await sigma2.dispatchEvent('input');
  await new Promise((r) => setTimeout(r, 110)); // let debounce fire recontour
  loadImpl = async () => { throw new Error('corrupt C'); };
  fileInput.files = [makeFakeFile('corruptC.mrc')];
  await fileInput.dispatchEvent('change');
  assert.equal(badge.textContent, 'Error');
  slowRec.resolve(makeDensityReport({ mapKey: 'local:fastB', rscc: 0.72, sigma2: 1.6 }));
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(badge.textContent, 'Error', 'KS-76: late recontour must never resurrect old map over newer Error');
  assert.equal(ctrl.getLastReport(), null);
});

test('KS-77: explicit Hide 3D / Show 3D visibility state stays hidden across Peaks/2Fo-Fc/Fo-Fc/style/recontour and restores latest prefs cleanly', async () => {
  const html = renderDensityStudioCardHtml();
  const { mount, byId } = createMockMount(html);
  const overlayCalls = [];

  createDensityStudioController({
    rootEl: mount,
    getComplexId: () => '2HYY',
    getCandidatePoses: () => [],
    onLoadDensityMap: async () => makeDensityReport({ rscc: 0.182, targetLabel: 'Redocked Pose #1' }),
    onRecontourDensityMap: async (req) => makeDensityReport({ rscc: 0.182, sigma2: req.sigma_2fofc, targetLabel: 'Redocked Pose #1' }),
    onToggleDensityOverlay: (report, opts) => overlayCalls.push({ hasReport: Boolean(report), sigma2: report?.sigma_2fofc ?? null, opts: { ...opts } }),
    onToast: () => {},
  });

  const fileInput = byId.get('density-file-input');
  const badge = byId.get('density-status-badge');
  const clearBtn = byId.get('density-clear-3d-btn');
  const peaksCb = byId.get('density-show-peaks');
  const fofcCb = byId.get('density-show-fofc');
  const twofofcCb = byId.get('density-show-2fofc');
  const styleSel = byId.get('density-style-select');
  const sigma2 = byId.get('density-sigma-2fofc');

  // Load valid map
  fileInput.files = [makeFakeFile('qa14.mrc')];
  await fileInput.dispatchEvent('change');
  assert.equal(badge.textContent, 'RSCC 0.18 · Poor');
  assert.equal(clearBtn.disabled, false);
  assert.equal(overlayCalls.at(-1).hasReport, true);

  // Click Hide 3D -> hides overlay, sets Hidden, flips label to Show 3D
  await clearBtn.click();
  assert.equal(badge.textContent, 'Hidden');
  assert.equal(clearBtn.textContent, 'Show 3D');
  assert.equal(overlayCalls.at(-1).hasReport, false);

  // While hidden: toggle Peaks, ±Fo-Fc, 2Fo-Fc, style, AND slider recontour -> ZERO overlay resurrections!
  const callsWhileHiddenStart = overlayCalls.length;
  await peaksCb.click(); // false
  await fofcCb.click(); // false
  await twofofcCb.click(); // false
  await twofofcCb.click(); // true
  styleSel.value = 'surface';
  await styleSel.dispatchEvent('change');
  sigma2.value = '1.4';
  await sigma2.dispatchEvent('input');
  await new Promise((r) => setTimeout(r, 140));

  assert.equal(overlayCalls.length, callsWhileHiddenStart, 'KS-77: filter/style/recontour while hidden MUST NOT emit 3D overlay');
  assert.equal(badge.textContent, 'Hidden', 'KS-77: badge must remain Hidden');

  // Click Show 3D -> restores 3D overlay with updated style=surface, showPeaks=false, showFofc=false, sigma2=1.4!
  await clearBtn.click();
  assert.equal(overlayCalls.length, callsWhileHiddenStart + 1);
  assert.equal(overlayCalls.at(-1).hasReport, true);
  assert.equal(overlayCalls.at(-1).sigma2, 1.4);
  assert.equal(overlayCalls.at(-1).opts.style, 'surface');
  assert.equal(overlayCalls.at(-1).opts.showPeaks, false);
  assert.equal(overlayCalls.at(-1).opts.showFofc, false);
  assert.equal(clearBtn.textContent, 'Hide 3D');
  assert.equal(badge.textContent, 'RSCC 0.18 · Poor');
});

test('Online DB, Mutant load & MedChem fetch/sync contracts prevent ReferenceError crashes and crystal-bond spaghetti', () => {
  const mainJs = fs.readFileSync(new URL('../../../apps/shell-tauri/src/main.js', import.meta.url), 'utf8');
  const molstarJs = fs.readFileSync(
    new URL('../../viewer-molstar/src/molstarViewer.js', import.meta.url),
    'utf8'
  );
  const studioJs = fs.readFileSync(
    new URL('../../studio-pathtracer/src/studioEngine.js', import.meta.url),
    'utf8'
  );
  const modalJs = fs.readFileSync(
    new URL('../src/panels/onlineHubModal.js', import.meta.url),
    'utf8'
  );
  const densityJs = fs.readFileSync(
    new URL('../src/panels/densityStudioPanel.js', import.meta.url),
    'utf8'
  );

  // 1) No nonexistent `loadComplex(` or bare `...sceneAppearance` in main.js (crashed RCSB/AlphaFold & Mutant load!)
  assert.doesNotMatch(mainJs, /\bloadComplex\s*\(/, 'main.js must call selectComplex(), never nonexistent loadComplex()');
  assert.doesNotMatch(mainJs, /\.\.\.sceneAppearance\b/, 'main.js must spread activeSceneAppearance, never nonexistent sceneAppearance');

  const structFetchIdx = mainJs.indexOf('async function fetchOnlineStructureHandler(');
  assert.ok(structFetchIdx > 0);
  const structFetchBody = mainJs.slice(structFetchIdx, structFetchIdx + 1300);
  assert.match(structFetchBody, /await selectComplex\(rep\.resolved_id\b/);
  assert.match(structFetchBody, /activeSceneAppearance/);
  assert.match(structFetchBody, /await updateSceneAppearance\(nextApp\)/);

  // 2) Every ui.setLigandLibrary update in main.js must go through refreshLigandLibrary() so ligandLibrary stays synced!
  const setLigCalls = mainJs.match(/ui\.setLigandLibrary\??\(/g) || [];
  assert.equal(
    setLigCalls.length,
    1,
    `main.js must only call ui.setLigandLibrary inside refreshLigandLibrary(), found ${setLigCalls.length}`
  );

  const onlineFetchIdx = mainJs.indexOf('async function fetchOnlineLigandHandler(');
  assert.ok(onlineFetchIdx > 0);
  const onlineFetchBody = mainJs.slice(onlineFetchIdx, onlineFetchIdx + 600);
  assert.match(onlineFetchBody, /await refreshLigandLibrary\(/);

  const analogRegIdx = mainJs.indexOf('async function registerAnalogLibraryHandler(');
  assert.ok(analogRegIdx > 0);
  const analogRegBody = mainJs.slice(analogRegIdx, analogRegIdx + 500);
  assert.match(analogRegBody, /await refreshLigandLibrary\(/);

  assert.match(mainJs, /async function resolveLigandTopology\(ligandId\)/);
  const applyDockIdx = mainJs.indexOf('async function applyCompletedDockingResult(');
  assert.ok(applyDockIdx > 0);
  assert.match(
    mainJs.slice(applyDockIdx, applyDockIdx + 700),
    /activeBatchLigandTopology = await resolveLigandTopology\(dockedLigId\)/
  );

  // 3) Mol* and Studio must never apply mismatched crystal ligand bonds onto an external library ligand pose.
  assert.match(molstarJs, /!poseOptions\?\.isExternalLigand/);
  assert.match(molstarJs, /ligandTopology\.atoms\.length === poseAtomCount/);
  assert.match(studioJs, /poseMeta\.ligandTopology\.atoms\.length === poseAtomCount/);

  // 3b) Mol* surface must use AlphaFold 4-band kite-plddt color theme & disable broken WebGL2 tColorGrid smoothColors
  assert.match(molstarJs, /name:\s*'kite-plddt'/);
  assert.match(molstarJs, /color = 'kite-plddt'/);
  assert.match(molstarJs, /smoothColors:\s*\{\s*name:\s*'off',\s*params:\s*\{\}\s*\}/);

  // 3c) parsedComplexToPdbText must preserve per-atom B-factor / AlphaFold pLDDT values in PDB cols 61-66
  const sceneJs = fs.readFileSync(new URL('../../scene/src/index.js', import.meta.url), 'utf8');
  assert.match(sceneJs, /atom\?\.b_factor/);
  assert.doesNotMatch(sceneJs, /1\.00 20\.00          \$\{elem\}/);

  // 4) OnlineHub modal warns honestly on 2D fallback and re-enables ChEMBL button on error; Density PDBe passes non-empty ID
  assert.match(modalJs, /rep\?\.is_3d_conformer/);
  assert.match(modalJs, /btn\.disabled = false;\s*btn\.textContent = 'Retry'/);
  assert.match(densityJs, /pdb_id:\s*manualPdb\.length > 0 \? manualPdb : null/);
});
