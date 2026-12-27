// SPDX-License-Identifier: Apache-2.0
// Permanent regression tests for Codex Round 17 findings:
//   - KS-92 (P1): Explicit LigandTargetMode contract & Analyze panel target guards (zero hidden crystal fallback)
//   - KS-93 (P2): Studio acceptance verification probe contract (positive-first + BLOCKED on missing probe)
//   - KS-94 (P1): StudioEngine complete pose teardown across clearDockedLigandPose, style rebuild, surface, and recovery

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { linkSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { registerHooks } from 'node:module';
import * as THREE from 'three';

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

import {
  LIGAND_TARGET_MODES,
  resolveAnalyzeLigandTargetState,
  normalizeMolecularSurfaceRequest,
} from '../../bridge/src/index.js';
import {
  probeStudioState,
  validateProbeSnapshot,
  evaluateExternalPoseStage,
  evaluateClearedStage,
  evaluateCrystalStage,
  evaluateStudioProbeSequence,
  isLegacyTur18Snapshot,
} from '../../../scripts/studio_probe_contract.mjs';
import { parseAssessmentCliArgs, pathsReferToSameFile } from '../../../scripts/ks95_assessment_runner.mjs';
const { StudioEngine } = await import('../../studio-pathtracer/src/studioEngine.js');
import { createDensityStudioController } from '../src/panels/densityStudioPanel.js';
import { createTrustShieldController } from '../src/panels/trustShieldPanel.js';
import { createMutationLabController } from '../src/panels/mutationLabPanel.js';
import { createHydrositeController } from '../src/panels/hydrositePanel.js';
import { createMedchemLabController } from '../src/panels/medchemLabPanel.js';
import { createPharmacophoreController } from '../src/panels/pharmacophorePanel.js';
import { ensureToolbarControlVisible, bindToolbarFocusVisibility } from '../src/workbench.js';

// ---------------------------------------------------------------------------
// Minimal DOM stub for headless panel controller verification
// ---------------------------------------------------------------------------
function makeFakeEl(id = '', tag = 'div') {
  const listeners = new Map();
  let _innerHTML = '';
  const el = {
    id,
    tagName: tag.toUpperCase(),
    value: '',
    textContent: '',
    innerText: '',
    disabled: false,
    checked: true,
    open: true,
    style: {},
    className: '',
    dataset: {},
    children: [],
    _attrs: {},
    setAttribute(k, v) {
      this._attrs[k] = String(v);
    },
    getAttribute(k) {
      return this._attrs[k] ?? null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    dispatchEvent(evt) {
      const fns = listeners.get(evt?.type || evt) || [];
      for (const fn of fns) fn(evt);
    },
    click() {
      if (this.disabled) return;
      this.dispatchEvent({ type: 'click', preventDefault() {}, stopPropagation() {} });
    },
    querySelector(sel) {
      if (sel === '.kite-switch-crystal-btn' && _innerHTML.includes('kite-switch-crystal-btn')) {
        if (!this._switchBtn) this._switchBtn = makeFakeEl('switch-crystal', 'button');
        return this._switchBtn;
      }
      if (sel === '.kite-clear-cofactor-btn' && _innerHTML.includes('kite-clear-cofactor-btn')) {
        if (!this._clearCofBtn) this._clearCofBtn = makeFakeEl('clear-cofactor', 'button');
        return this._clearCofBtn;
      }
      if (sel === '.kite-target-cofactor-btn' && _innerHTML.includes('kite-target-cofactor-btn')) {
        return this.querySelectorAll('.kite-target-cofactor-btn')[0] || null;
      }
      if (sel === '[role="status"]' && _innerHTML.includes('role="status"')) {
        return { tagName: 'DIV' };
      }
      return null;
    },
    querySelectorAll(sel) {
      if (sel === '.kite-target-cofactor-btn' && _innerHTML.includes('kite-target-cofactor-btn')) {
        if (!this._cofBtns) {
          this._cofBtns = [];
          const re = /data-cofactor-selector="([^"]+)"/g;
          let m;
          while ((m = re.exec(_innerHTML)) !== null) {
            const b = makeFakeEl('target-cofactor', 'button');
            b.setAttribute('data-cofactor-selector', m[1]);
            this._cofBtns.push(b);
          }
        }
        return this._cofBtns;
      }
      return [];
    },
    get innerHTML() {
      return _innerHTML;
    },
    set innerHTML(v) {
      _innerHTML = String(v ?? '');
      this._switchBtn = null;
      this._clearCofBtn = null;
      this._cofBtns = null;
    },
  };
  return el;
}

function makeFakeRoot(ids) {
  const map = new Map();
  for (const [id, tag] of ids) {
    map.set(id, makeFakeEl(id, tag));
  }
  return {
    map,
    querySelector(sel) {
      if (typeof sel === 'string' && sel.startsWith('#')) {
        return map.get(sel.slice(1)) || null;
      }
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
}

// ===========================================================================
// KS-92: Explicit LigandTargetMode & Analyze Panel Guards
// ===========================================================================
test('KS-92: resolveAnalyzeLigandTargetState separates failed row, crystal, pose, library, apo, and MD', () => {
  // 1. Failed batch row on a crystal-bearing receptor (2HYY + STI): MUST be mode=no_pose, ligand_target_mode='none'
  const failedOnCrystal = resolveAnalyzeLigandTargetState({
    activePose: null,
    activeBatchRowFailed: { ligand_id: '7ZYS_KNR_B_201', ligand_name: '7ZYS_KNR_B_201', statusLabel: 'Failed' },
    activeBatchLigandId: null,
    activeAnalyzeLigandTarget: 'pose',
    isRedock: false,
    crystalLigandResName: 'STI',
    mdActiveViewMode: false,
  });
  assert.equal(failedOnCrystal.mode, 'no_pose');
  assert.equal(failedOnCrystal.ligand_target_mode, LIGAND_TARGET_MODES.NONE);
  assert.equal(failedOnCrystal.ligand_id, null);
  assert.equal(failedOnCrystal.centered_ligand_coords, null);
  assert.equal(failedOnCrystal.has_valid_ligand, false);
  assert.equal(failedOnCrystal.requires_target_selection, true);
  assert.match(failedOnCrystal.block_reason, /Crystal STI/);
  assert.match(failedOnCrystal.target_label, /No Pose \(7ZYS_KNR_B_201/);

  // 2. Intentional Crystal STI (no failed row, no pose)
  const crystal = resolveAnalyzeLigandTargetState({
    activePose: null,
    activeBatchRowFailed: null,
    activeBatchLigandId: null,
    crystalLigandResName: 'STI',
  });
  assert.equal(crystal.mode, 'crystal');
  assert.equal(crystal.ligand_target_mode, LIGAND_TARGET_MODES.CRYSTAL);
  assert.equal(crystal.has_valid_ligand, true);
  assert.equal(crystal.requires_target_selection, false);
  assert.equal(crystal.target_label, 'Crystal STI');

  // 3. Docked pose
  const docked = resolveAnalyzeLigandTargetState({
    activePose: { pose_id: 1, rank: 1, coords_centered: new Float32Array([1, 2, 3]) },
    activeBatchRowFailed: null,
    activeBatchLigandId: '5S8I_2LY_A_1501',
    crystalLigandResName: 'STI',
  });
  assert.equal(docked.mode, 'docked');
  assert.equal(docked.ligand_target_mode, LIGAND_TARGET_MODES.POSE);
  assert.equal(docked.ligand_id, '5S8I_2LY_A_1501');
  assert.deepEqual(docked.centered_ligand_coords, [1, 2, 3]);
  assert.equal(docked.requires_target_selection, false);

  // 4. Registered library ligand (no pose yet)
  const lib = resolveAnalyzeLigandTargetState({
    activePose: null,
    activeBatchRowFailed: null,
    activeBatchLigandId: '5S8I_2LY_A_1501',
    crystalLigandResName: null,
  });
  assert.equal(lib.mode, 'library');
  assert.equal(lib.ligand_target_mode, LIGAND_TARGET_MODES.LIBRARY);
  assert.equal(lib.ligand_id, '5S8I_2LY_A_1501');

  // 5. Genuine apo receptor
  const apo = resolveAnalyzeLigandTargetState({
    activePose: null,
    activeBatchRowFailed: null,
    activeBatchLigandId: null,
    crystalLigandResName: null,
    mdActiveViewMode: true,
  });
  assert.equal(apo.mode, 'apo');
  assert.equal(apo.ligand_target_mode, LIGAND_TARGET_MODES.APO);
  assert.equal(apo.has_valid_ligand, false);
  assert.equal(apo.requires_target_selection, false);
  assert.equal(apo.md_active, true);

  // 6. Surface normalizer forwards explicit ligand_target_mode
  const normSurf = normalizeMolecularSurfaceRequest({
    complex_id: '2HYY',
    scope: 'ligand',
    ligand_target_mode: 'none',
  });
  assert.equal(normSurf.ligand_target_mode, 'none');
});

test('KS-92: Analyze panels block pose-requiring runs under failed batch row, clear prior CSV/results, and recover on Crystal switch', async () => {
  let switchCalls = 0;
  let strainInvoked = 0;
  let phInvoked = 0;
  let scanInvoked = 0;
  let hydroInvoked = 0;
  let medchemInvoked = 0;
  let pharmInvoked = 0;

  const guardPayload = {
    blocked: true,
    reason: 'No active pose for 7ZYS_KNR_B_201 (Failed). Select a completed batch pose or explicitly switch to Crystal STI first.',
    canSelectCrystal: true,
    crystalLabel: 'Crystal STI',
    onSelectCrystal: () => {
      switchCalls += 1;
    },
  };

  // Trust Shield
  const tsRoot = makeFakeRoot([
    ['trust-shield-badge', 'span'],
    ['trust-tab-strain-btn', 'button'],
    ['trust-tab-ph-btn', 'button'],
    ['trust-strain-pane', 'div'],
    ['trust-ph-pane', 'div'],
    ['trust-run-strain-btn', 'button'],
    ['trust-clear-3d-btn', 'button'],
    ['trust-strain-results', 'div'],
    ['trust-ph-slider', 'input'],
    ['trust-ph-label', 'span'],
    ['trust-include-his', 'input'],
    ['trust-run-ph-btn', 'button'],
    ['trust-ph-results', 'div'],
  ]);
  const tsCtrl = createTrustShieldController({
    rootEl: tsRoot,
    getComplexId: () => '2HYY',
    onAnalyzePoseStrain: async () => { strainInvoked += 1; return {}; },
    onAnalyzeProtonationSensitivity: async () => { phInvoked += 1; return {}; },
  });
  tsCtrl.setLigandTargetGuard(guardPayload);
  assert.equal(tsRoot.map.get('trust-run-strain-btn').disabled, true);
  assert.equal(tsRoot.map.get('trust-run-ph-btn').disabled, true);
  assert.equal(tsRoot.map.get('trust-shield-badge').textContent, 'No Pose');
  tsRoot.map.get('trust-run-strain-btn').click();
  tsRoot.map.get('trust-run-ph-btn').click();
  assert.equal(strainInvoked, 0);
  assert.equal(phInvoked, 0);
  tsRoot.map.get('trust-strain-results').querySelector('.kite-switch-crystal-btn').click();
  assert.equal(switchCalls, 1);
  tsCtrl.setLigandTargetGuard(null);
  assert.equal(tsRoot.map.get('trust-run-strain-btn').disabled, false);
  assert.equal(tsRoot.map.get('trust-run-ph-btn').disabled, false);

  // Mutation Lab (also clears prior scan report & CSV button, and keeps runBtn blocked across populateResidues)
  const mutRoot = makeFakeRoot([
    ['mut-lab-badge', 'span'],
    ['mut-residue-select', 'select'],
    ['mut-target-aa', 'select'],
    ['btn-run-point-mutation', 'button'],
    ['btn-clear-mutation-overlay', 'button'],
    ['mut-result-host', 'div'],
    ['btn-run-alanine-scan', 'button'],
    ['btn-export-alascan-csv', 'button'],
    ['mut-alascan-host', 'div'],
  ]);
  const mutCtrl = createMutationLabController({
    root: mutRoot,
    onMutateResidue: async () => ({}),
    onRunAlanineScan: async () => { scanInvoked += 1; return {}; },
  });
  mutCtrl.renderAlanineScanReport({
    complex_id: '2HYY',
    wt_score_kcal_mol: -15.17,
    hotspot_count: 1,
    compute_ms: 5,
    rows: [{ chain: 'A', res_seq: 315, wt_res_name: 'THR', mut_res_name: 'ALA', mutation_label: 'T315A', min_ligand_dist_angstrom: 2.8, ddg_kcal_mol: 1.2, delta_hbond: 0.5, delta_hydrophobic: 0.2, delta_repulsion: 0.1, lost_contact_count: 1, gained_contact_count: 0, clash_count: 0, is_hotspot: true }],
  });
  assert.equal(mutRoot.map.get('btn-export-alascan-csv').disabled, false);
  mutCtrl.setLigandTargetGuard(guardPayload);
  mutCtrl.populateResidues({
    chains: [{ residues: [{ chain: 'A', res_seq: 315, ins_code: '', res_name: 'THR', code1: 'T', is_pocket: false }] }],
  });
  assert.equal(mutRoot.map.get('btn-run-alanine-scan').disabled, true);
  assert.equal(mutRoot.map.get('btn-run-point-mutation').disabled, true);
  assert.equal(mutRoot.map.get('btn-export-alascan-csv').disabled, true, 'prior CSV export MUST be cleared under failed row');
  assert.equal(mutCtrl.getLastAlanineScanReport(), null);
  mutRoot.map.get('btn-run-alanine-scan').click();
  assert.equal(scanInvoked, 0);

  // HydroSite (blocked without MD, stays open when MD session active)
  let mdSid = null;
  const hsRoot = makeFakeRoot([
    ['hydrosite-status-badge', 'span'],
    ['hydrosite-radius-input', 'input'],
    ['hydrosite-temp-input', 'input'],
    ['hydrosite-run-btn', 'button'],
    ['hydrosite-clear-3d-btn', 'button'],
    ['hydrosite-show-unhappy', 'input'],
    ['hydrosite-show-happy', 'input'],
    ['hydrosite-show-neutral', 'input'],
    ['hydrosite-results-body', 'div'],
    ['hydrosite-radius-err', 'div'],
    ['hydrosite-temp-err', 'div'],
  ]);
  hsRoot.map.get('hydrosite-radius-input').value = '6.5';
  hsRoot.map.get('hydrosite-temp-input').value = '300';
  const hsCtrl = createHydrositeController({
    rootEl: hsRoot,
    getComplexId: () => '2HYY',
    getMdSessionId: () => mdSid,
    onAnalyzeHydrosite: async () => { hydroInvoked += 1; return {}; },
  });
  hsCtrl.setLigandTargetGuard(guardPayload);
  assert.equal(hsRoot.map.get('hydrosite-run-btn').disabled, true);
  hsRoot.map.get('hydrosite-run-btn').click();
  assert.equal(hydroInvoked, 0);
  mdSid = 'md_session_1';
  hsCtrl.setLigandTargetGuard(guardPayload);
  assert.equal(hsRoot.map.get('hydrosite-run-btn').disabled, false, 'MD HydroSite remains open when MD session is active');

  // MedChem
  const mcRoot = makeFakeRoot([
    ['medchem-badge', 'span'],
    ['btn-medchem-analyze', 'button'],
    ['medchem-admet-host', 'div'],
    ['medchem-rgroup-controls', 'div'],
    ['medchem-vector-select', 'select'],
    ['medchem-sub-select', 'select'],
    ['btn-medchem-grow', 'button'],
    ['btn-medchem-clear', 'button'],
    ['medchem-mmp-host', 'div'],
  ]);
  const mcCtrl = createMedchemLabController({
    root: mcRoot,
    onAnalyzeMedchem: async () => { medchemInvoked += 1; return {}; },
  });
  mcCtrl.setLigandTargetGuard(guardPayload);
  assert.equal(mcRoot.map.get('btn-medchem-analyze').disabled, true);
  assert.equal(mcRoot.map.get('btn-medchem-grow').disabled, true);
  mcRoot.map.get('btn-medchem-analyze').click();
  assert.equal(medchemInvoked, 0);

  // Pharmacophore (complex extract blocked, MD extract remains open)
  const phRoot = makeFakeRoot([
    ['pharm-badge', 'span'],
    ['btn-pharm-extract', 'button'],
    ['btn-pharm-extract-md', 'button'],
    ['btn-pharm-clear', 'button'],
    ['pharm-features-host', 'div'],
    ['btn-pharm-screen', 'button'],
    ['btn-pharm-send-batch', 'button'],
    ['pharm-hits-host', 'div'],
  ]);
  const phCtrl = createPharmacophoreController({
    root: phRoot,
    onExtractPharmacophore: async () => { pharmInvoked += 1; return {}; },
  });
  phCtrl.setLigandTargetGuard(guardPayload);
  assert.equal(phRoot.map.get('btn-pharm-extract').disabled, true);
  assert.equal(phRoot.map.get('btn-pharm-extract-md').disabled, false);
  phRoot.map.get('btn-pharm-extract').click();
  assert.equal(pharmInvoked, 0);

  // Density Studio (map-only viewing allowed, distinguishes No Pose vs Apo badge)
  const denRoot = makeFakeRoot([
    ['density-status-badge', 'span'],
    ['density-pdb-input', 'input'],
    ['density-fetch-btn', 'button'],
    ['density-upload-btn', 'button'],
    ['density-file-input', 'input'],
    ['density-sigma-2fofc', 'input'],
    ['density-sigma-2fofc-label', 'span'],
    ['density-sigma-fofc', 'input'],
    ['density-sigma-fofc-label', 'span'],
    ['density-style-select', 'select'],
    ['density-show-2fofc', 'input'],
    ['density-show-fofc', 'input'],
    ['density-show-fofc-label', 'span'],
    ['density-show-peaks', 'input'],
    ['density-show-peaks-label', 'span'],
    ['density-clear-3d-btn', 'button'],
    ['density-results-body', 'div'],
    ['density-recontour-warning', 'div'],
  ]);
  denRoot.map.get('density-sigma-2fofc').value = '1.0';
  denRoot.map.get('density-sigma-fofc').value = '3.0';
  const denCtrl = createDensityStudioController({
    rootEl: denRoot,
    getComplexId: () => '2HYY',
    onLoadDensityMap: async () => ({
      complex_id: '2HYY',
      map_key: 'local:qa14',
      map_source: 'Local Map (qa14.mrc)',
      map_status: 'loaded',
      scoring_status: 'not_applicable',
      scoring_reason: 'no_active_ligand_target',
      target_label: 'No Pose (7ZYS_KNR_B_201 · Failed)',
      has_diff_map: false,
      grid_dims: [36, 36, 36],
      sigma_2fofc: 1.0,
      sigma_fofc: 3.0,
      ligand_rscc: null,
      ligand_rsr: null,
      mean_sigma_2fofc: null,
      unsupported_atom_count: null,
      total_heavy_atoms: 0,
      covered_atom_count: 0,
      valid_sample_count: 0,
      verdict: 'not_applicable',
      verdict_summary: 'Map loaded with no active ligand pose.',
      atom_supports: [],
      diff_peaks: [],
      pose_scores: [],
      contour_2fofc: { vertices: [0, 0, 0, 1, 0, 0, 0, 1, 0], indices: [0, 1, 2] },
      compute_ms: 4,
    }),
  });
  denCtrl.setLigandTargetGuard(guardPayload);
  assert.equal(denRoot.map.get('density-status-badge').textContent, 'No Pose');
  assert.equal(denRoot.map.get('density-upload-btn').disabled, false, 'map-only upload stays available');
  // Simulate local file load -> badge MUST show No Pose (N/A), NEVER Poor or RSCC 0.16
  denRoot.map.get('density-file-input').files = [{
    name: 'qa14.mrc',
    arrayBuffer: async () => new Uint8Array([1, 2, 3, 4]).buffer,
  }];
  denRoot.map.get('density-file-input').dispatchEvent({ type: 'change' });
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(denRoot.map.get('density-status-badge').textContent, 'Map Loaded · No Pose (N/A)');
  assert.doesNotMatch(denRoot.map.get('density-results-body').innerHTML, /0\.16|0\.155|Poor/);
});

// ===========================================================================
// KS-94: StudioEngine complete pose teardown (clear, style, surface, recovery, same-atom-count)
// ===========================================================================
function makeMockStudioEngine({ withCrystalAtoms = 0 } = {}) {
  const eng = new StudioEngine({ canvas: null, autoStart: false });
  eng.renderBackend = 'webgl2';
  eng.scene = new THREE.Scene();
  eng.camera = new THREE.PerspectiveCamera();
  eng.renderer = { render() {}, dispose() {} };
  eng.activeSceneGroup = new THREE.Group();
  eng.scene.add(eng.activeSceneGroup);
  eng.complexKey = withCrystalAtoms > 0 ? '2HYY' : '7ZYS_KNR';
  eng._renderWebGLNow = () => {};
  eng._renderStudioOverlayLabels = () => {};
  eng._renderStudioFogOverlay = () => {};
  eng._emitUpdate = () => {};

  const proteinAtoms = [
    { rec: 'ATOM', name: 'N', resName: 'SER', chain: 'B', resSeq: 135, x: 0, y: 0, z: 0, elem: 'N' },
    { rec: 'ATOM', name: 'CA', resName: 'SER', chain: 'B', resSeq: 135, x: 1.4, y: 0, z: 0, elem: 'C' },
    { rec: 'ATOM', name: 'OG', resName: 'SER', chain: 'B', resSeq: 135, x: 2.0, y: 1.2, z: 0, elem: 'O' },
  ];
  const crystalLigandAtoms = Array.from({ length: withCrystalAtoms }, (_, i) => ({
    rec: 'HETATM',
    name: i % 3 === 0 ? `O${i + 1}` : `C${i + 1}`,
    resName: 'STI',
    chain: 'A',
    resSeq: 600,
    x: 4.0 + i * 0.35,
    y: 1.2,
    z: 0,
    elem: i % 3 === 0 ? 'O' : 'C',
  }));
  const crystalLigandByElem = new Map();
  if (withCrystalAtoms > 0) {
    crystalLigandByElem.set('C', new THREE.BoxGeometry(1, 1, 1));
  }
  const bundle = {
    complexKey: eng.complexKey,
    parsed: {
      proteinAtoms,
      ligandAtoms: crystalLigandAtoms,
      chains: new Map(),
      metalAtoms: [],
      center: [0, 0, 0],
      originalCentroid: [0, 0, 0],
      radius: 20,
      helices: [],
      sheets: [],
    },
    ligandByElem: crystalLigandByElem,
    activeLigandByElem: null,
    activePoseAtoms: null,
    activeLigandSurfaceGeo: null,
    ligandSurfaceCache: new Map(),
    surfaceCache: new Map(),
    pocketByElem: new Map(),
    metalsByElem: new Map(),
    ribbonsByChain: new Map(),
    ribbonOverrides: [],
    hbondGeometry: null,
    hbondCount: 0,
    hbondFromPose: false,
    builtLigandStyle: 'ball-and-stick',
    builtOverridesSig: '',
    activePocketKeySig: '',
    suppressCrystalLigand: false,
    hasCrystalReference: false,
    showCrystalReference: false,
    fogCoords: new Float32Array(0),
  };
  eng.cachedBundles.set(eng.complexKey, bundle);
  return { eng, bundle };
}

test('KS-94: clearDockedLigandPose zeroes activePoseAtoms, coords, H-bonds, caches, and blocks style/recovery resurrection', async () => {
  const { eng, bundle } = makeMockStudioEngine({ withCrystalAtoms: 0 });
  const ligTopo = {
    atoms: Array.from({ length: 13 }, (_, i) => ({
      name: i === 0 ? 'O1' : `C${i + 1}`,
      elem: i === 0 ? 'O' : 'C',
      resName: 'LIG',
      chain: 'L',
      resSeq: 1,
    })),
  };
  const coords = new Float32Array(13 * 3);
  for (let i = 0; i < 13; i++) {
    coords[i * 3] = 2.0 + (i === 0 ? 0.8 : i * 0.4);
    coords[i * 3 + 1] = 1.2 + (i === 0 ? 1.8 : 0.2);
    coords[i * 3 + 2] = 0;
  }

  // 1. Positive control: apply valid pose #1
  const ok = await eng.setLigandPoseStatic(coords, -6.5, {
    runId: 1,
    poseId: 1,
    ligandId: '5S8I_2LY_A_1501',
    ligandTopology: ligTopo,
  });
  assert.equal(ok, true);
  assert.equal(bundle.activePoseAtoms?.length, 13);
  assert.equal(eng._activeCenteredLigandCoords?.length, 39);
  assert.equal(eng.poseInfo?.poseId, 1);
  assert.equal(eng.poseInfo?.atomCount, 13);
  assert.ok(eng.activeLigandGroup.children.length > 0, 'positive pose produces visible meshes');

  // Seed a pose-specific ligand surface cache entry to prove clearDockedLigandPose evicts it
  const poseSurfGeo = new THREE.BoxGeometry(1, 1, 1);
  bundle.ligandSurfaceCache.set('ses|pol|ao0|1:5S8I_2LY_A_1501:1|5S8I_2LY_A_1501', poseSurfGeo);
  bundle.activeLigandSurfaceGeo = poseSurfGeo;

  // 2. Clear pose (failed batch row): ALL pose state must be zeroed
  const cleared = await eng.clearDockedLigandPose({ restoreCrystal: false });
  assert.equal(cleared, true);
  assert.equal(eng.poseInfo, null);
  assert.equal(eng._activePoseMeta, null);
  assert.equal(eng._activeCenteredLigandCoords, null);
  assert.equal(eng._activeLigandId, null);
  assert.equal(bundle.activePoseAtoms, null);
  assert.equal(bundle.activeLigandByElem, null);
  assert.equal(bundle.hbondGeometry, null);
  assert.equal(bundle.hbondCount, 0);
  assert.equal(bundle.hbondFromPose, false);
  assert.equal(bundle.activeLigandSurfaceGeo, null);
  assert.equal(bundle.ligandSurfaceCache.size, 0, 'pose ligand surfaces evicted from cache');
  assert.equal(eng.activeLigandGroup.children.length, 0);
  assert.equal(bundle.suppressCrystalLigand, true);

  // 3. Style rebuild (sticks, ball-and-stick, surface) MUST NOT recreate any ligand mesh!
  for (const style of ['sticks', 'ball-and-stick', 'surface']) {
    const nextApp = { ...eng.sceneAppearance, ligandStyle: style };
    await eng._ensureLigandGeometryForAppearance(bundle, nextApp);
    const rebuiltGroup = eng._buildLigandGroup(bundle, nextApp);
    assert.equal(rebuiltGroup.children.length, 0, `rebuilt group for style=${style} MUST remain empty after clear`);
    assert.equal(bundle.activePoseAtoms, null);
    assert.equal(bundle.activeLigandSurfaceGeo, null);
  }

  // 4. Recovery snapshot condition MUST report NO active pose (cannot resurrect runId=0/poseId=0/13 atoms)
  const wouldRestoreOnRecovery = Boolean(
    eng.poseInfo && Array.isArray(eng._activeCenteredLigandCoords) && eng._activeCenteredLigandCoords.length >= 3
  );
  assert.equal(wouldRestoreOnRecovery, false);

  // 5. Early-return branch (no activeSceneGroup) MUST ALSO clear coords, poseMeta, and bundle pose atoms
  eng._activeCenteredLigandCoords = [1, 2, 3];
  eng._activePoseMeta = { runId: 9, poseId: 9 };
  eng.poseInfo = { runId: 9, poseId: 9 };
  bundle.activePoseAtoms = [{ x: 1, y: 2, z: 3 }];
  bundle.hbondCount = 4;
  eng.activeSceneGroup = null;
  await eng.clearDockedLigandPose({ restoreCrystal: false });
  assert.equal(eng._activeCenteredLigandCoords, null);
  assert.equal(eng._activePoseMeta, null);
  assert.equal(eng.poseInfo, null);
  assert.equal(bundle.activePoseAtoms, null);
  assert.equal(bundle.hbondCount, 0);
});

test('KS-94: crystal-bearing receptor suppresses crystal on restoreCrystal=false, restores on restoreCrystal=true, and preserves same-atom-count external ligand identity', async () => {
  const { eng, bundle } = makeMockStudioEngine({ withCrystalAtoms: 37 });
  const ext37Topo = {
    atoms: Array.from({ length: 37 }, (_, i) => ({
      name: `N${i + 1}`,
      elem: 'N',
      resName: 'EXT',
      chain: 'L',
      resSeq: 1,
    })),
  };
  const coords37 = new Float32Array(37 * 3);
  for (let i = 0; i < 37; i++) {
    coords37[i * 3] = 3.0 + i * 0.25;
    coords37[i * 3 + 1] = 1.0;
    coords37[i * 3 + 2] = 0.0;
  }

  // Apply external 37-atom ligand on 37-atom crystal receptor
  await eng.setLigandPoseStatic(coords37, -7.2, {
    runId: 2,
    poseId: 1,
    ligandId: 'EXT_37_SAME_COUNT',
    ligandTopology: ext37Topo,
  });
  assert.equal(eng._activePoseMeta?.ligandId, 'EXT_37_SAME_COUNT');
  assert.equal(eng._activePoseMeta?.ligandTopology?.atoms?.length, 37);
  assert.equal(bundle.activePoseAtoms?.[0]?.elem, 'N', 'external 37-atom ligand MUST NOT adopt crystal STI element O');

  // Clear with restoreCrystal=false -> crystal STI MUST stay suppressed even across style/surface/override sync!
  await eng.clearDockedLigandPose({ restoreCrystal: false });
  assert.equal(bundle.suppressCrystalLigand, true);
  assert.equal(eng.activeLigandGroup.children.length, 0);
  eng._syncBundleResidueOverrides(bundle, eng.sceneAppearance);
  assert.equal(bundle.hbondCount, 0, 'suppressed crystal MUST NOT regenerate crystal H-bonds');
  for (const style of ['sticks', 'ball-and-stick', 'surface']) {
    const app = { ...eng.sceneAppearance, ligandStyle: style };
    await eng._ensureLigandGeometryForAppearance(bundle, app);
    assert.equal(eng._buildLigandGroup(bundle, app).children.length, 0, `suppressed crystal stays hidden under style=${style}`);
  }

  // Explicit restoreCrystal=true -> crystal STI cleanly returns!
  await eng.clearDockedLigandPose({ restoreCrystal: true });
  assert.equal(bundle.suppressCrystalLigand, false);
  assert.ok(eng.activeLigandGroup.children.length > 0, 'explicit restoreCrystal=true restores crystal geometry');

  // Late epoch pose MUST NOT apply after clearDockedLigandPose incremented _poseOpEpoch
  const staleEpoch = eng._poseOpEpoch - 1;
  const appliedStale = await eng._applyLigandPoseInternal(coords37, -7.2, {
    runId: 2,
    poseId: 1,
    ligandId: 'EXT_37_SAME_COUNT',
    ligandTopology: ext37Topo,
    _poseOpEpoch: staleEpoch,
  });
  assert.equal(appliedStale, false, 'stale-epoch pose must be rejected after clear');
});

// ===========================================================================
// KS-93 & KS-95: Canonical Studio Probe & Decision Contract (single source of truth)
// Imports directly from scripts/studio_probe_contract.mjs (zero duplicate verifier logic).
// ===========================================================================
function makeCanonicalProbeSnapshot(kind, { atoms = 37, ligandId = 'PROBE37', firstElem = 'N', crystalAtoms = 37 } = {}) {
  if (kind === 'cleared') {
    return {
      status: 'OK',
      apiCheck: {
        status: 'OK',
        hasGetState: true,
        hasGetWorkContext: true,
        hasExportPng: true,
        legacyGetStudioState: 'undefined',
        legacyGetActivePose: 'undefined',
      },
      app: {
        activeTab: 'studio',
        complexKey: null,
        activePoseId: null,
        studioReady: true,
        workContextPoseId: null,
        workContextLigandId: null,
        workContextComplexId: '2HYY',
        dockingResultLigandId: '7ZYS_KNR_B_201',
        dockingResultPosesLen: 0,
        ligandStyle: 'ball-and-stick',
      },
      engine: {
        exists: true,
        renderBackend: 'webgpu',
        complexKey: '2HYY',
        poseOpEpoch: 11,
        pendingPosePresent: false,
        poseInfo: null,
        activePoseMeta: null,
        activeCenteredCoordsLen: 0,
        activeLigandId: null,
        activeHasExternalTopology: false,
        ligandGroupChildrenCount: 0,
        ligandGroupVisible: true,
        ligandVisibleMeshCount: 0,
        ligandMeshDetails: [],
        pocketMeshCount: 0,
        receptorMeshCount: 4,
        bundle: {
          builtLigandStyle: 'ball-and-stick',
          activePoseAtomsLen: 0,
          activePoseAtomsFirstElem: null,
          typoActiveLigandAtomsPropPresent: false,
          activeLigandByElemSize: 0,
          crystalLigandAtomsLen: crystalAtoms,
          suppressCrystalLigand: crystalAtoms > 0,
          hbondCount: 0,
          hbondFromPose: false,
          hasHbondGeo: false,
          hasActiveLigandSurfaceGeo: false,
          ligandSurfaceCacheKeys: crystalAtoms > 0 ? ['2HYY|crystal|ses'] : [],
        },
      },
    };
  }
  if (kind === 'crystal') {
    return {
      status: 'OK',
      apiCheck: {
        status: 'OK',
        hasGetState: true,
        hasGetWorkContext: true,
        hasExportPng: true,
      },
      app: {
        activeTab: 'studio',
        complexKey: null,
        activePoseId: null,
        studioReady: true,
        workContextPoseId: null,
        workContextLigandId: null,
        workContextComplexId: '2HYY',
        dockingResultLigandId: null,
        dockingResultPosesLen: 0,
        ligandStyle: 'ball-and-stick',
      },
      engine: {
        exists: true,
        renderBackend: 'webgpu',
        complexKey: '2HYY',
        poseOpEpoch: 1,
        pendingPosePresent: false,
        poseInfo: null,
        activePoseMeta: null,
        activeCenteredCoordsLen: 0,
        activeLigandId: null,
        activeHasExternalTopology: false,
        ligandGroupChildrenCount: 4,
        ligandGroupVisible: true,
        ligandVisibleMeshCount: 4,
        ligandMeshDetails: [
          { visible: true, posCount: 20391, comp: 'ligand' },
          { visible: true, posCount: 4935, comp: 'ligand' },
        ],
        pocketMeshCount: 4,
        receptorMeshCount: 4,
        bundle: {
          builtLigandStyle: 'ball-and-stick',
          activePoseAtomsLen: 0,
          activePoseAtomsFirstElem: null,
          typoActiveLigandAtomsPropPresent: false,
          activeLigandByElemSize: 0,
          crystalLigandAtomsLen: crystalAtoms,
          suppressCrystalLigand: false,
          hbondCount: 8,
          hbondFromPose: false,
          hasHbondGeo: true,
          hasActiveLigandSurfaceGeo: false,
          ligandSurfaceCacheKeys: [],
        },
      },
    };
  }
  return {
    status: 'OK',
    apiCheck: {
      status: 'OK',
      hasGetState: true,
      hasGetWorkContext: true,
      hasExportPng: true,
      legacyGetStudioState: 'undefined',
      legacyGetActivePose: 'undefined',
    },
    app: {
      activeTab: 'studio',
      complexKey: null,
      activePoseId: 1,
      studioReady: true,
      workContextPoseId: 1,
      workContextLigandId: ligandId,
      workContextComplexId: '2HYY',
      dockingResultLigandId: ligandId,
      dockingResultPosesLen: 10,
      ligandStyle: 'ball-and-stick',
    },
    engine: {
      exists: true,
      renderBackend: 'webgpu',
      complexKey: '2HYY',
      poseOpEpoch: kind === 'restored' ? 9 : 6,
      pendingPosePresent: false,
      poseInfo: {
        runId: 1,
        poseId: 1,
        scoreKcal: -9.45,
        atomCount: atoms,
        hbondCount: 0,
        poseUpdateMs: 800,
        checksumOk: true,
        staticPose: true,
      },
      activePoseMeta: {
        runId: 1,
        poseId: 1,
        ligandId,
        hasTopology: true,
        topologyAtomCount: atoms,
      },
      activeCenteredCoordsLen: atoms * 3,
      activeLigandId: ligandId,
      activeHasExternalTopology: true,
      ligandGroupChildrenCount: 2,
      ligandGroupVisible: true,
      ligandVisibleMeshCount: 2,
      ligandMeshDetails: [
        { visible: true, posCount: 651, comp: 'ligand' },
        { visible: true, posCount: 24906, comp: 'ligand' },
      ],
      pocketMeshCount: 4,
      receptorMeshCount: 4,
      bundle: {
        builtLigandStyle: 'ball-and-stick',
        activePoseAtomsLen: atoms,
        activePoseAtomsFirstElem: firstElem,
        typoActiveLigandAtomsPropPresent: false,
        activeLigandByElemSize: 2,
        crystalLigandAtomsLen: crystalAtoms,
        suppressCrystalLigand: false,
        hbondCount: 0,
        hbondFromPose: true,
        hasHbondGeo: false,
        hasActiveLigandSurfaceGeo: false,
        ligandSurfaceCacheKeys: [],
      },
    },
  };
}

function makeMockProbeCdp(kImpl, engineValue = null) {
  return {
    ev: async (code) => {
      const fn = new Function('k', `return (async () => { ${code} })();`);
      return fn(kImpl);
    },
    rpc: async (method) => {
      if (method === 'Runtime.evaluate') {
        return engineValue ? { result: { objectId: 'fn1' } } : { result: { type: 'undefined' } };
      }
      if (method === 'Runtime.getProperties') {
        return {
          internalProperties: [{ name: '[[Scopes]]', value: { objectId: 'sc1' } }],
          result: [{ name: 'studioEngine', value: { objectId: 'eng1', type: 'object', description: 'StudioEngine' } }],
        };
      }
      if (method === 'Runtime.callFunctionOn') {
        return { result: { value: engineValue ? structuredClone(engineValue) : null } };
      }
      return { result: {} };
    },
  };
}

test('KS-93 & KS-95: probeStudioState blocks missing functions, missing/undefined keys, wrong types, missing scope, and missing bundle without coercing to null', async () => {
  const realCleared = makeCanonicalProbeSnapshot('cleared');
  const realPos = makeCanonicalProbeSnapshot('positive');
  const realRest = makeCanonicalProbeSnapshot('restored');
  const goodK = {
    getState: () => ({ activePoseId: null, studioReady: true, activeTab: 'studio' }),
    getWorkContext: () => ({ poseId: null, ligandId: null, complexId: '2HYY' }),
    exportStudioPngDataUrl: () => 'data:image/png;base64,AA==',
  };

  // 1. Genuine explicit-null cleared observation passes cleanly (valid receptor meshes & crystal source NOT mistaken for stale!)
  const okCleared = await probeStudioState(makeMockProbeCdp(goodK, realCleared.engine), { stage: 'cleared' });
  assert.equal(okCleared.status, 'OK');
  const okSeq = evaluateStudioProbeSequence({
    positive: realPos,
    cleared: okCleared,
    restored: realRest,
    expectPositiveAtoms: 37,
    expectCrystalSuppressed: true,
  });
  assert.equal(okSeq.status, 'PASS', `Expected PASS for valid explicit-null transition, got: ${JSON.stringify(okSeq)}`);

  // 2. Missing functions (k = {}) vs missing keys on present functions (with real engine visible!) -> BOTH MUST BE BLOCKED!
  const blockedCases = [
    ['absent_functions', {}, realCleared.engine],
    ['missing_getState_only', { getWorkContext: goodK.getWorkContext, exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['missing_getWorkContext_only', { getState: goodK.getState, exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['missing_both_keys_engine_visible', { getState: () => ({ studioReady: true }), getWorkContext: () => ({}), exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['missing_activePoseId_in_getState_only', { getState: () => ({ studioReady: true }), getWorkContext: goodK.getWorkContext, exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['missing_poseId_in_workContext_only', { getState: goodK.getState, getWorkContext: () => ({ ligandId: null, complexId: '2HYY' }), exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['undefined_activePoseId', { getState: () => ({ activePoseId: undefined, studioReady: true }), getWorkContext: goodK.getWorkContext, exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['undefined_workContext_poseId', { getState: goodK.getState, getWorkContext: () => ({ poseId: undefined, ligandId: null, complexId: '2HYY' }), exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['empty_objects_both', { getState: () => ({}), getWorkContext: () => ({}), exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['non_object_getState', { getState: () => null, getWorkContext: goodK.getWorkContext, exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['non_object_getWorkContext', { getState: goodK.getState, getWorkContext: () => [], exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['wrong_type_activePoseId_string', { getState: () => ({ activePoseId: '1', studioReady: true }), getWorkContext: goodK.getWorkContext, exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['wrong_type_activePoseId_NaN', { getState: () => ({ activePoseId: Number.NaN, studioReady: true }), getWorkContext: goodK.getWorkContext, exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['wrong_type_workContext_poseId_string', { getState: goodK.getState, getWorkContext: () => ({ poseId: '1', ligandId: null, complexId: '2HYY' }), exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['wrong_type_studioReady', { getState: () => ({ activePoseId: null, studioReady: 'yes' }), getWorkContext: goodK.getWorkContext, exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['studioReady_false', { getState: () => ({ activePoseId: null, studioReady: false }), getWorkContext: goodK.getWorkContext, exportStudioPngDataUrl: goodK.exportStudioPngDataUrl }, realCleared.engine],
    ['missing_engine_scope', goodK, null],
    ['missing_engine_bundle', goodK, { ...realCleared.engine, bundle: null }],
  ];

  for (const [name, kImpl, engVal] of blockedCases) {
    const pr = await probeStudioState(makeMockProbeCdp(kImpl, engVal), { stage: 'cleared' });
    assert.equal(pr.status, 'BLOCKED', `${name}: probeStudioState must return BLOCKED, got ${JSON.stringify(pr)}`);
    assert.ok(Array.isArray(pr.blockedPaths) && pr.blockedPaths.length > 0, `${name}: must report concrete blockedPaths`);
    const seq = evaluateStudioProbeSequence({ positive: realPos, cleared: pr, restored: realRest, expectPositiveAtoms: 37 });
    assert.equal(seq.status, 'BLOCKED', `${name}: sequence must return BLOCKED, never PASS/FAIL`);
    assert.ok(seq.failures.length > 0 && seq.blockedPaths.length > 0, `${name}: must include concrete reason and path`);
  }

  // 3. Missing required sequence stage (restored omitted / null) -> BLOCKED!
  const missingRestored = evaluateStudioProbeSequence({ positive: realPos, cleared: realCleared, restored: null, expectPositiveAtoms: 37 });
  assert.equal(missingRestored.status, 'BLOCKED');
  assert.ok(missingRestored.blockedPaths.some((p) => p.startsWith('restored')));

  // 4. Direct offline snapshot missing-key / undefined-key mutations -> BLOCKED!
  const deletedKeyCleared = structuredClone(realCleared);
  delete deletedKeyCleared.app.activePoseId;
  assert.equal(validateProbeSnapshot(deletedKeyCleared, 'cleared').status, 'BLOCKED');
  assert.equal(
    evaluateStudioProbeSequence({ positive: realPos, cleared: deletedKeyCleared, restored: realRest, expectPositiveAtoms: 37 }).status,
    'BLOCKED',
  );
});

test('KS-95: evaluateStudioProbeSequence enforces all 21 Codex assessment rows + extended single-variable mutations with 0 false-PASS', () => {
  const base = {
    positive: makeCanonicalProbeSnapshot('positive', { atoms: 37, ligandId: 'PROBE37', firstElem: 'N' }),
    cleared: makeCanonicalProbeSnapshot('cleared', { crystalAtoms: 37 }),
    restored: makeCanonicalProbeSnapshot('restored', { atoms: 37, ligandId: 'PROBE37', firstElem: 'N' }),
    expectPositiveAtoms: 37,
  };

  // Baseline clean 37-atom external ligand transition -> PASS
  assert.equal(evaluateStudioProbeSequence(base).status, 'PASS');

  // Helper to apply single-field mutation cleanly
  const runCase = (fieldPath, mutateFn, expectedStatus) => {
    const sample = structuredClone(base);
    mutateFn(sample);
    const res = evaluateStudioProbeSequence(sample);
    assert.equal(
      res.status,
      expectedStatus,
      `KS-95 case "${fieldPath}" expected ${expectedStatus}, got ${res.status} (failures=${JSON.stringify(res.failures)})`,
    );
    if (expectedStatus !== 'PASS') {
      assert.ok(res.failures.length > 0 && res.diagnostics.length > 0, `KS-95 case "${fieldPath}" must report concrete diagnostic`);
    }
  };

  // Codex's 3 BLOCKED stage checks + missing bundle
  runCase('positive.status=BLOCKED', (s) => { s.positive.status = 'BLOCKED'; }, 'BLOCKED');
  runCase('cleared.status=BLOCKED', (s) => { s.cleared.status = 'BLOCKED'; }, 'BLOCKED');
  runCase('restored.status=BLOCKED', (s) => { s.restored.status = 'BLOCKED'; }, 'BLOCKED');
  runCase('restored.engine.bundle=null', (s) => { s.restored.engine.bundle = null; }, 'BLOCKED');

  // Codex's 4 original FAIL checks + 13 previously-false-PASS rows + extra single-variable guards
  runCase('cleared.engine.activeCenteredCoordsLen=39', (s) => { s.cleared.engine.activeCenteredCoordsLen = 39; }, 'FAIL');
  runCase('cleared.engine.bundle.activePoseAtomsLen=13', (s) => { s.cleared.engine.bundle.activePoseAtomsLen = 13; }, 'FAIL');
  runCase('cleared.engine.ligandVisibleMeshCount=1', (s) => { s.cleared.engine.ligandVisibleMeshCount = 1; }, 'FAIL');
  runCase('cleared.engine.bundle.hbondCount=4', (s) => { s.cleared.engine.bundle.hbondCount = 4; }, 'FAIL');
  runCase('cleared.engine.bundle.hasHbondGeo=true', (s) => { s.cleared.engine.bundle.hasHbondGeo = true; }, 'FAIL');
  runCase('cleared.engine.bundle.hbondFromPose=true', (s) => { s.cleared.engine.bundle.hbondFromPose = true; }, 'FAIL');
  runCase('cleared.engine.pocketMeshCount=7', (s) => { s.cleared.engine.pocketMeshCount = 7; }, 'FAIL');
  runCase('cleared.engine.pendingPosePresent=true', (s) => { s.cleared.engine.pendingPosePresent = true; }, 'FAIL');
  runCase('cleared.engine.bundle.stalePoseSurfaceKey', (s) => { s.cleared.engine.bundle.ligandSurfaceCacheKeys = ['2HYY|pose:1|ses']; }, 'FAIL');
  runCase('positive.app.workContextPoseId=24', (s) => { s.positive.app.workContextPoseId = 24; }, 'FAIL');
  runCase('positive.engine.activeCenteredCoordsLen=39', (s) => { s.positive.engine.activeCenteredCoordsLen = 39; }, 'FAIL');
  runCase('positive.emptyBaseline', (s) => { s.positive = makeCanonicalProbeSnapshot('cleared'); }, 'FAIL');
  runCase('restored.app.workContextPoseId=null', (s) => { s.restored.app.workContextPoseId = null; }, 'FAIL');
  runCase('restored.app.workContextPoseId=45', (s) => { s.restored.app.workContextPoseId = 45; }, 'FAIL');
  runCase('restored.engine.poseInfo=null', (s) => { s.restored.engine.poseInfo = null; }, 'FAIL');
  runCase('restored.engine.activeCenteredCoordsLen=39', (s) => { s.restored.engine.activeCenteredCoordsLen = 39; }, 'FAIL');
  runCase('restored.engine.activeCenteredCoordsLen=0', (s) => { s.restored.engine.activeCenteredCoordsLen = 0; }, 'FAIL');
  runCase('restored.engine.bundle.activePoseAtomsLen=13', (s) => { s.restored.engine.bundle.activePoseAtomsLen = 13; }, 'FAIL');
  runCase('restored.engine.activeLigandId=STI', (s) => { s.restored.engine.activeLigandId = 'STI'; }, 'FAIL');
  runCase('restored.engine.activePoseMeta=null', (s) => { s.restored.engine.activePoseMeta = null; }, 'FAIL');
  runCase('restored.engine.activeHasExternalTopology=false', (s) => { s.restored.engine.activeHasExternalTopology = false; }, 'FAIL');
  runCase('restored.sameAtomCountFirstElemMismatch', (s) => { s.restored.engine.bundle.activePoseAtomsFirstElem = 'O'; }, 'FAIL');
  runCase('restored.zeroVertexMeshes', (s) => { s.restored.engine.ligandMeshDetails = [{ visible: true, posCount: 0, comp: 'ligand' }]; }, 'FAIL');

  // Separate Crystal expectation (poseId=null is VALID for genuine crystal display!)
  const cryOk = makeCanonicalProbeSnapshot('crystal', { crystalAtoms: 37 });
  assert.equal(evaluateCrystalStage(cryOk, 'crystal', { expectCrystalAtoms: 37 }).status, 'PASS');
  const crySuppressed = structuredClone(cryOk);
  crySuppressed.engine.bundle.suppressCrystalLigand = true;
  assert.equal(evaluateCrystalStage(crySuppressed, 'crystal', { expectCrystalAtoms: 37 }).status, 'FAIL');
  const cryStalePoseId = structuredClone(cryOk);
  cryStalePoseId.app.activePoseId = 1;
  assert.equal(evaluateCrystalStage(cryStalePoseId, 'crystal', { expectCrystalAtoms: 37 }).status, 'FAIL');

  // Standalone stage evaluators also work cleanly
  assert.equal(evaluateExternalPoseStage(base.positive, 'positive', { expectAtoms: 37, expectLigandId: 'PROBE37' }).status, 'PASS');
  assert.equal(evaluateClearedStage(base.cleared, 'cleared', { expectCrystalSuppressed: true }).status, 'PASS');
});

test('KS-96: probeStudioState raw Runtime.callFunctionOn rejects every missing/undefined/unreadable raw StudioEngine & bundle field (14 fields) as BLOCKED', async () => {
  const realPos = makeCanonicalProbeSnapshot('positive', { atoms: 13, ligandId: '5S8I_2LY_A_1501', firstElem: 'C', crystalAtoms: 0 });
  const realRest = makeCanonicalProbeSnapshot('restored', { atoms: 13, ligandId: '5S8I_2LY_A_1501', firstElem: 'C', crystalAtoms: 0 });
  const goodAppCheck = {
    status: 'OK',
    blockedPaths: [],
    hasGetState: true,
    hasGetWorkContext: true,
    hasExportPng: true,
    legacyGetStudioState: 'undefined',
    legacyGetActivePose: 'undefined',
    app: {
      activeTab: 'studio',
      complexKey: null,
      activePoseId: null,
      studioReady: true,
      workContextPoseId: null,
      workContextLigandId: null,
      workContextComplexId: '7ZYS_KNR',
      dockingResultLigandId: '7ZYS_KNR_B_201',
      dockingResultPosesLen: 0,
      ligandStyle: 'ball-and-stick',
    },
  };

  const makeRawCdp = (engineObj) => ({
    ev: async () => structuredClone(goodAppCheck),
    rpc: async (method, params) => {
      if (method === 'Runtime.evaluate') return { result: { objectId: 'fn' } };
      if (method === 'Runtime.getProperties') {
        if (params.objectId === 'fn') return { internalProperties: [{ name: '[[Scopes]]', value: { objectId: 'scopes' } }] };
        if (params.objectId === 'scopes') return { result: [{ value: { description: 'Closure', objectId: 'scope' } }] };
        if (params.objectId === 'scope') return { result: [{ name: 'engine', value: { type: 'object', objectId: 'renderer' } }] };
      }
      if (method === 'Runtime.callFunctionOn' && params.objectId === 'renderer') {
        const value = runInNewContext(`(${params.functionDeclaration}).call(engine)`, { engine: engineObj }, { timeout: 1500 });
        return JSON.parse(JSON.stringify({ result: { value } }));
      }
      if (method === 'Runtime.releaseObjectGroup') return {};
      throw new Error(`Unexpected CDP method: ${method}`);
    },
  });

  const makeCleanRawEngine = () => {
    const B = {
      parsed: { ligandAtoms: [] },
      builtLigandStyle: 'ball-and-stick',
      suppressCrystalLigand: true,
      activePoseAtoms: null,
      activeLigandByElem: null,
      hbondCount: 0,
      hbondFromPose: false,
      hbondGeometry: null,
      activeLigandSurfaceGeo: null,
      ligandSurfaceCache: new Map(),
    };
    const engine = {
      renderBackend: 'webgpu',
      complexKey: '7ZYS_KNR',
      cachedBundles: new Map([['7ZYS_KNR', B]]),
      poseInfo: null,
      _activeCenteredLigandCoords: null,
      _activePoseMeta: null,
      _pendingPose: null,
      _activeLigandId: null,
      _activeHasExternalTopology: false,
      activeLigandGroup: { visible: true, children: [] },
      activeSceneGroup: { children: [] },
      exportPngDataUrl() {},
    };
    return { engine, B };
  };

  // Control: explicit clean null/0/false/Map values MUST pass
  const { engine: ctrlEngine } = makeCleanRawEngine();
  const ctrlProbe = await probeStudioState(makeRawCdp(ctrlEngine), { stage: 'cleared' });
  assert.equal(ctrlProbe.status, 'OK', `Clean raw engine control failed: ${JSON.stringify(ctrlProbe)}`);
  assert.equal(ctrlProbe.schemaVersion, 2);
  const ctrlSeq = evaluateStudioProbeSequence({
    positive: realPos,
    cleared: ctrlProbe,
    restored: realRest,
    expectPositiveAtoms: 13,
    expectLigandId: '5S8I_2LY_A_1501',
    expectCrystalSuppressed: true,
  });
  assert.equal(ctrlSeq.status, 'PASS', `Control sequence failed: ${JSON.stringify(ctrlSeq)}`);

  // All 14 mandatory raw fields (7 on engine + 7 on bundle): both delete AND undefined must return BLOCKED
  const rawFields = [
    ['engine', '_activeCenteredLigandCoords'],
    ['engine', '_activePoseMeta'],
    ['engine', '_pendingPose'],
    ['engine', '_activeLigandId'],
    ['engine', '_activeHasExternalTopology'],
    ['engine', 'activeLigandGroup'],
    ['engine', 'activeSceneGroup'],
    ['bundle', 'activePoseAtoms'],
    ['bundle', 'activeLigandByElem'],
    ['bundle', 'hbondCount'],
    ['bundle', 'hbondFromPose'],
    ['bundle', 'hbondGeometry'],
    ['bundle', 'activeLigandSurfaceGeo'],
    ['bundle', 'ligandSurfaceCache'],
  ];

  for (const [place, key] of rawFields) {
    for (const mode of ['delete', 'undefined']) {
      const { engine, B } = makeCleanRawEngine();
      const target = place === 'bundle' ? B : engine;
      assert.ok(key in target, `Control must contain ${place}.${key}`);
      if (mode === 'delete') delete target[key];
      else target[key] = undefined;

      const pr = await probeStudioState(makeRawCdp(engine), { stage: 'cleared' });
      assert.equal(pr.status, 'BLOCKED', `${place}.${key} (${mode}) must produce BLOCKED probe, got ${JSON.stringify(pr)}`);
      assert.ok(
        pr.blockedPaths.some((p) => p.includes(key)),
        `${place}.${key} (${mode}) blockedPaths must name ${key}, got ${JSON.stringify(pr.blockedPaths)}`,
      );
      const seq = evaluateStudioProbeSequence({
        positive: realPos,
        cleared: pr,
        restored: realRest,
        expectPositiveAtoms: 13,
        expectLigandId: '5S8I_2LY_A_1501',
        expectCrystalSuppressed: true,
      });
      assert.equal(seq.status, 'BLOCKED', `${place}.${key} (${mode}) sequence must return BLOCKED, got ${seq.status}`);
    }
  }

  // Unreadable getter throwing on live engine MUST also return BLOCKED (never crash/fabricate)
  const { engine: throwingEngine } = makeCleanRawEngine();
  Object.defineProperty(throwingEngine, '_activeLigandId', {
    configurable: true,
    enumerable: true,
    get() {
      throw new Error('simulated getter failure');
    },
  });
  const throwProbe = await probeStudioState(makeRawCdp(throwingEngine), { stage: 'cleared' });
  assert.equal(throwProbe.status, 'BLOCKED');
  assert.ok(throwProbe.blockedPaths.some((p) => p.includes('_activeLigandId')));
});

test('KS-96: external ligand ID, visibility, pendingPosePresent, legacy Tur 18 schema separation, and crystal vertex/group/poseAtom guards', () => {
  const base = {
    positive: makeCanonicalProbeSnapshot('positive', { atoms: 37, ligandId: 'PROBE37', firstElem: 'N', crystalAtoms: 37 }),
    cleared: makeCanonicalProbeSnapshot('cleared', { crystalAtoms: 37 }),
    restored: makeCanonicalProbeSnapshot('restored', { atoms: 37, ligandId: 'PROBE37', firstElem: 'N', crystalAtoms: 37 }),
    expectPositiveAtoms: 37,
    expectLigandId: 'PROBE37',
    expectFirstElem: 'N',
    expectExternalTopology: true,
    expectCrystalSuppressed: true,
  };
  base.positive.stage = 'positive';
  base.cleared.stage = 'cleared';
  base.restored.stage = 'restored';
  assert.equal(evaluateStudioProbeSequence(base).status, 'PASS');

  // External ligand ID: null / "" / "   " / "OTHER" => FAIL; deleted => BLOCKED on both positive & restored
  for (const phase of ['positive', 'restored']) {
    for (const badId of [null, '', '   ', 'OTHER']) {
      const s = structuredClone(base);
      s[phase].app.workContextLigandId = badId;
      assert.equal(evaluateStudioProbeSequence(s).status, 'FAIL', `${phase}.workContextLigandId=${JSON.stringify(badId)} must FAIL`);
    }
    const delId = structuredClone(base);
    delete delId[phase].app.workContextLigandId;
    assert.equal(evaluateStudioProbeSequence(delId).status, 'BLOCKED', `deleted ${phase}.workContextLigandId must BLOCK`);

    const hiddenGroup = structuredClone(base);
    hiddenGroup[phase].engine.ligandGroupVisible = false;
    assert.equal(evaluateStudioProbeSequence(hiddenGroup).status, 'FAIL', `${phase}.ligandGroupVisible=false must FAIL`);

    const delGroupVis = structuredClone(base);
    delete delGroupVis[phase].engine.ligandGroupVisible;
    assert.equal(evaluateStudioProbeSequence(delGroupVis).status, 'BLOCKED', `deleted ${phase}.ligandGroupVisible must BLOCK`);

    const emptyDetails = structuredClone(base);
    emptyDetails[phase].engine.ligandMeshDetails = [];
    assert.equal(evaluateStudioProbeSequence(emptyDetails).status, 'FAIL', `${phase}.ligandMeshDetails=[] must FAIL`);

    const delDetails = structuredClone(base);
    delete delDetails[phase].engine.ligandMeshDetails;
    assert.equal(evaluateStudioProbeSequence(delDetails).status, 'BLOCKED', `deleted ${phase}.ligandMeshDetails must BLOCK`);

    const boolDetails = structuredClone(base);
    boolDetails[phase].engine.ligandMeshDetails = false;
    assert.equal(evaluateStudioProbeSequence(boolDetails).status, 'BLOCKED', `${phase}.ligandMeshDetails=false must BLOCK`);
  }

  // Cleared pendingPosePresent: true => FAIL; deleted in modern schema => BLOCKED
  const pendingTrue = structuredClone(base);
  pendingTrue.cleared.engine.pendingPosePresent = true;
  assert.equal(evaluateStudioProbeSequence(pendingTrue).status, 'FAIL');
  const pendingDeleted = structuredClone(base);
  delete pendingDeleted.cleared.engine.pendingPosePresent;
  assert.equal(evaluateStudioProbeSequence(pendingDeleted).status, 'BLOCKED');

  // Explicit legacy Tur 18 v1 snapshot (no schemaVersion, no stage, no apiCheck.blockedPaths, no receptorMeshCount) is distinguished
  const legacyCleared = structuredClone(base.cleared);
  delete legacyCleared.stage;
  delete legacyCleared.engine.pendingPosePresent;
  delete legacyCleared.engine.receptorMeshCount;
  assert.equal(isLegacyTur18Snapshot(legacyCleared), true);
  assert.equal(validateProbeSnapshot(legacyCleared, 'cleared').schemaMode, 'legacy-tur18-v1');
  assert.equal(validateProbeSnapshot(legacyCleared, 'cleared', { allowLegacyTur18Schema: false }).status, 'BLOCKED');

  // Crystal stage guards (KS-96.4): activePoseAtomsLen=37, ligandGroupVisible=false, ligandMeshDetails=[], all posCount=0 => FAIL; missing keys => BLOCKED
  const cry = makeCanonicalProbeSnapshot('crystal', { crystalAtoms: 37 });
  cry.stage = 'crystal';
  assert.equal(evaluateCrystalStage(cry, 'crystal', { expectCrystalAtoms: 37 }).status, 'PASS');

  const crystalFailMutations = [
    ['activePoseAtomsLen=37', (c) => { c.engine.bundle.activePoseAtomsLen = 37; }],
    ['ligandGroupVisible=false', (c) => { c.engine.ligandGroupVisible = false; }],
    ['ligandMeshDetails=[]', (c) => { c.engine.ligandMeshDetails = []; }],
    ['all posCount=0', (c) => { c.engine.ligandMeshDetails = c.engine.ligandMeshDetails.map((m) => ({ ...m, posCount: 0 })); }],
    ['ligandVisibleMeshCount=0', (c) => { c.engine.ligandVisibleMeshCount = 0; }],
    ['suppressCrystalLigand=true', (c) => { c.engine.bundle.suppressCrystalLigand = true; }],
    ['activeCenteredCoordsLen=111', (c) => { c.engine.activeCenteredCoordsLen = 111; }],
    ['activeHasExternalTopology=true', (c) => { c.engine.activeHasExternalTopology = true; }],
    ['hbondFromPose=true', (c) => { c.engine.bundle.hbondFromPose = true; }],
  ];
  for (const [label, fn] of crystalFailMutations) {
    const c = structuredClone(cry);
    fn(c);
    assert.equal(evaluateCrystalStage(c, 'crystal', { expectCrystalAtoms: 37 }).status, 'FAIL', `crystal ${label} must FAIL`);
  }
  const cryDelVis = structuredClone(cry);
  delete cryDelVis.engine.ligandGroupVisible;
  assert.equal(evaluateCrystalStage(cryDelVis, 'crystal', { expectCrystalAtoms: 37 }).status, 'BLOCKED');
  const cryDelMeshes = structuredClone(cry);
  delete cryDelMeshes.engine.ligandMeshDetails;
  assert.equal(evaluateCrystalStage(cryDelMeshes, 'crystal', { expectCrystalAtoms: 37 }).status, 'BLOCKED');
});

test('KS-97: ks95_assessment_runner CLI enforces single 6-arg contract, rejects invalid/numeric/input-overwrite args without writing files, and fails on wrong ligand ID', () => {
  const runnerPath = fileURLToPath(new URL('../../../scripts/ks95_assessment_runner.mjs', import.meta.url));
  const workDir = mkdtempSync(join(tmpdir(), 'kite_ks97_cli_'));
  try {
    const posFile = join(workDir, 'pos.json');
    const clrFile = join(workDir, 'clr.json');
    const rstFile = join(workDir, 'rst.json');
    const pos = makeCanonicalProbeSnapshot('positive', { atoms: 37, ligandId: 'EXT37_SAME_COUNT', firstElem: 'N', crystalAtoms: 37 });
    const clr = makeCanonicalProbeSnapshot('cleared', { crystalAtoms: 37 });
    const rst = makeCanonicalProbeSnapshot('restored', { atoms: 37, ligandId: 'EXT37_SAME_COUNT', firstElem: 'N', crystalAtoms: 37 });
    pos.stage = 'positive';
    clr.stage = 'cleared';
    rst.stage = 'restored';
    writeFileSync(posFile, JSON.stringify(pos, null, 2));
    writeFileSync(clrFile, JSON.stringify(clr, null, 2));
    writeFileSync(rstFile, JSON.stringify(rst, null, 2));
    const hashFile = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
    const inHashesBefore = [hashFile(posFile), hashFile(clrFile), hashFile(rstFile)];

    // 1. Valid 6-arg invocation -> exit 0, 28/28, 0 wrong, writes ONLY out.json
    const outOk = join(workDir, 'ext37_out.json');
    const okRun = spawnSync(process.execPath, [runnerPath, posFile, clrFile, rstFile, outOk, '37', 'EXT37_SAME_COUNT'], {
      cwd: workDir,
      encoding: 'utf8',
    });
    assert.equal(okRun.status, 0, `Valid 6-arg CLI failed: ${okRun.stderr || okRun.stdout}`);
    const outData = JSON.parse(readFileSync(outOk, 'utf8'));
    assert.equal(outData.total_rows, 28);
    assert.equal(outData.wrong_count, 0);
    assert.equal(outData.false_pass_count, 0);
    assert.equal(outData.expect_atoms, 37);
    assert.equal(outData.expect_ligand_id, 'EXT37_SAME_COUNT');

    // 2. Old broken 5-arg invocation -> exit 2, writes NO stray file named "37"
    const negDir = join(workDir, 'neg');
    const negArgsList = [
      ['old_5arg', [posFile, clrFile, rstFile, '37', 'EXT37_SAME_COUNT']],
      ['non_numeric_atoms', [posFile, clrFile, rstFile, join(negDir, 'bad1.json'), 'EXT37', 'EXT37_SAME_COUNT']],
      ['zero_atoms', [posFile, clrFile, rstFile, join(negDir, 'bad2.json'), '0', 'EXT37_SAME_COUNT']],
      ['negative_atoms', [posFile, clrFile, rstFile, join(negDir, 'bad3.json'), '-5', 'EXT37_SAME_COUNT']],
      ['numeric_out_path', [posFile, clrFile, rstFile, '37', '37', 'EXT37_SAME_COUNT']],
      ['overwrite_input', [posFile, clrFile, rstFile, posFile, '37', 'EXT37_SAME_COUNT']],
      ['blank_ligand', [posFile, clrFile, rstFile, join(negDir, 'bad4.json'), '37', '   ']],
    ];
    for (const [label, cliArgs] of negArgsList) {
      const parsed = parseAssessmentCliArgs(cliArgs);
      assert.equal(parsed.ok, false, `parseAssessmentCliArgs should reject ${label}`);
      const r = spawnSync(process.execPath, [runnerPath, ...cliArgs], { cwd: workDir, encoding: 'utf8' });
      assert.equal(r.status, 2, `${label} should exit 2, got ${r.status}`);
      assert.match(r.stderr, /KS97_CLI_USAGE_ERROR/, `${label} should print usage error`);
    }
    const filesNow = readdirSync(workDir).sort();
    assert.deepEqual(filesNow, ['clr.json', 'ext37_out.json', 'pos.json', 'rst.json'], `No stray files allowed; found ${filesNow}`);

    // 3. Wrong expected ligand ID -> passes CLI validation, FAILS baseline positive control (exit 1)
    const outWrongLig = join(workDir, 'wrong_lig.json');
    const wrongLigRun = spawnSync(process.execPath, [runnerPath, posFile, clrFile, rstFile, outWrongLig, '37', 'WRONG_LIGAND_ID'], {
      cwd: workDir,
      encoding: 'utf8',
    });
    assert.equal(wrongLigRun.status, 1, 'Wrong expected ligand ID must exit 1');
    const wrongLigData = JSON.parse(readFileSync(outWrongLig, 'utf8'));
    assert.equal(wrongLigData.rows[0].status, 'FAIL');
    assert.ok(wrongLigData.wrong_count >= 1);

    // Input files completely untouched
    assert.deepEqual([hashFile(posFile), hashFile(clrFile), hashFile(rstFile)], inHashesBefore);
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

test('KS-98: ks95_assessment_runner blocks exact, case-variant (same-FS-id), and hard-link output collisions across all three inputs while preserving distinct files and Unicode/space paths', () => {
  const runnerPath = fileURLToPath(new URL('../../../scripts/ks95_assessment_runner.mjs', import.meta.url));
  const workDir = mkdtempSync(join(tmpdir(), 'kite_ks98_fs_'));
  try {
    const hashFile = (f) => createHash('sha256').update(readFileSync(f)).digest('hex');
    const posFile = join(workDir, 'Positive.json');
    const clrFile = join(workDir, 'Cleared.json');
    const rstFile = join(workDir, 'Restored.json');
    const pos = makeCanonicalProbeSnapshot('positive', { atoms: 13, ligandId: '5S8I_2LY_A_1501', firstElem: 'C', crystalAtoms: 0 });
    const clr = makeCanonicalProbeSnapshot('cleared', { crystalAtoms: 0 });
    const rst = makeCanonicalProbeSnapshot('restored', { atoms: 13, ligandId: '5S8I_2LY_A_1501', firstElem: 'C', crystalAtoms: 0 });
    pos.stage = 'positive';
    clr.stage = 'cleared';
    rst.stage = 'restored';
    writeFileSync(posFile, JSON.stringify(pos, null, 2));
    writeFileSync(clrFile, JSON.stringify(clr, null, 2));
    writeFileSync(rstFile, JSON.stringify(rst, null, 2));

    const beforeHashes = {
      Positive: hashFile(posFile),
      Cleared: hashFile(clrFile),
      Restored: hashFile(rstFile),
    };

    // 1. Exact collisions on all 3 inputs MUST exit 2 without writing or modifying any file
    for (const [label, exactDest] of [
      ['Positive', 'Positive.json'],
      ['Cleared', 'Cleared.json'],
      ['Restored', 'Restored.json'],
    ]) {
      const r = spawnSync(
        process.execPath,
        [runnerPath, 'Positive.json', 'Cleared.json', 'Restored.json', exactDest, '13', '5S8I_2LY_A_1501'],
        { cwd: workDir, encoding: 'utf8' },
      );
      assert.equal(r.status, 2, `Exact collision on ${label} must exit 2, got ${r.status}`);
      assert.match(r.stderr, /KS97_CLI_USAGE_ERROR/, `Exact collision on ${label} must report usage error`);
    }

    // 2. Case-only variants on all 3 inputs: probe REAL filesystem identity first!
    // On case-insensitive FS (Windows NTFS / macOS APFS) -> same dev+ino -> MUST exit 2 and keep inputs intact.
    // On case-sensitive FS (Linux / case-sensitive dir) -> distinct file -> MUST succeed (exit 0) without altering originals!
    for (const [origName, variantName] of [
      ['Positive.json', 'positive.JSON'],
      ['Cleared.json', 'CLEARED.json'],
      ['Restored.json', 'restored.JSON'],
    ]) {
      const origPath = join(workDir, origName);
      const varPath = join(workDir, variantName);
      let fsResolvesSame = false;
      try {
        const sOrig = statSync(origPath, { bigint: true });
        const sVar = statSync(varPath, { bigint: true });
        fsResolvesSame = sOrig.ino !== 0n && sOrig.dev === sVar.dev && sOrig.ino === sVar.ino;
      } catch {
        fsResolvesSame = false;
      }
      assert.equal(pathsReferToSameFile(origPath, varPath).same, fsResolvesSame, `pathsReferToSameFile must match real FS identity for ${origName} vs ${variantName}`);

      const r = spawnSync(
        process.execPath,
        [runnerPath, 'Positive.json', 'Cleared.json', 'Restored.json', variantName, '13', '5S8I_2LY_A_1501'],
        { cwd: workDir, encoding: 'utf8' },
      );
      if (fsResolvesSame) {
        assert.equal(r.status, 2, `Case-variant collision ${variantName} on case-insensitive FS must exit 2, got ${r.status}`);
        assert.match(r.stderr, /KS97_CLI_USAGE_ERROR/);
      } else {
        assert.equal(r.status, 0, `Distinct case-variant ${variantName} on case-sensitive FS must exit 0, got ${r.status}`);
        rmSync(varPath, { force: true });
      }
    }

    // 3. Hard-link alias pointing to Positive.json (tests real dev+ino identity on EVERY OS including Linux!)
    const hardLinkDest = join(workDir, 'hardlink_alias.json');
    let hardLinkCreated = false;
    try {
      linkSync(posFile, hardLinkDest);
      hardLinkCreated = true;
    } catch {
      hardLinkCreated = false;
    }
    if (hardLinkCreated) {
      assert.equal(pathsReferToSameFile(posFile, hardLinkDest).same, true, 'Hard link must be detected as same file');
      const rLink = spawnSync(
        process.execPath,
        [runnerPath, 'Positive.json', 'Cleared.json', 'Restored.json', 'hardlink_alias.json', '13', '5S8I_2LY_A_1501'],
        { cwd: workDir, encoding: 'utf8' },
      );
      assert.equal(rLink.status, 2, 'Hard-link output colliding with input must exit 2');
      assert.match(rLink.stderr, /KS97_CLI_USAGE_ERROR/);
      rmSync(hardLinkDest, { force: true });
    }

    // 4. All three inputs remain byte-identical AND valid snapshots
    assert.deepEqual(
      { Positive: hashFile(posFile), Cleared: hashFile(clrFile), Restored: hashFile(rstFile) },
      beforeHashes,
      'All three input snapshots must remain byte-identical after collision rejections',
    );
    assert.deepEqual(readdirSync(workDir).sort(), ['Cleared.json', 'Positive.json', 'Restored.json']);
    assert.equal(JSON.parse(readFileSync(posFile, 'utf8')).status, 'OK');

    // 5. Distinct output path with Turkish Unicode & spaces MUST still succeed (exit 0, 28/28)
    const unicodeRel = 'ölçüm 21/örnek çıktı.json';
    const rUni = spawnSync(
      process.execPath,
      [runnerPath, 'Positive.json', 'Cleared.json', 'Restored.json', unicodeRel, '13', '5S8I_2LY_A_1501'],
      { cwd: workDir, encoding: 'utf8' },
    );
    assert.equal(rUni.status, 0, `Unicode/space output path failed: ${rUni.stderr || rUni.stdout}`);
    const uniOut = JSON.parse(readFileSync(join(workDir, unicodeRel), 'utf8'));
    assert.equal(uniOut.total_rows, 28);
    assert.equal(uniOut.wrong_count, 0);
    assert.equal(uniOut.false_pass_count, 0);
    assert.deepEqual(
      { Positive: hashFile(posFile), Cleared: hashFile(clrFile), Restored: hashFile(rstFile) },
      beforeHashes,
    );
  } finally {
    rmSync(workDir, { recursive: true, force: true });
  }
});

// ===========================================================================
// KS-99: Topbar `.kite-toolbar-controls` keyboard focus visibility (both
// forward & backward directions, resize retention, no-op when visible, and
// listener/observer lifecycle teardown on dispose/remount/detach)
// ===========================================================================
test('KS-99: ensureToolbarControlVisible & bindToolbarFocusVisibility keep focused topbar controls fully visible in both directions at 1440x960 and 1024x700 with clean resize and teardown', () => {
  // Real control widths matching desktop toolbar layout (3px horizontal padding on each end)
  const CONTROL_SPECS = [
    ['complex-select', 150],
    ['btn-open-project', 91.91],
    ['btn-save-project', 87.58],
    ['btn-project-audit', 83.45],
    ['btn-online-db', 65.64],
    ['btn-copilot-chat', 63.91],
    ['btn-ai-bridge', 99.69],
    ['btn-png', 82.61],
    ['btn-glb', 69.91],
  ];

  function createToolbarHarness({ innerWidth = 1440, toolbarLeft = 735.15, clientWidth = 695 }) {
    const gap = 5;
    const padX = 3;
    let cursor = padX;
    const itemOffsets = new Map();
    for (const [id, w] of CONTROL_SPECS) {
      itemOffsets.set(id, { offsetLeft: cursor, width: w });
      cursor += w + gap;
    }
    const scrollWidth = Math.ceil(cursor - gap + padX);

    let scrollLeft = 0;
    let curInnerWidth = innerWidth;
    let curClientWidth = clientWidth;
    let windowScrollCalls = 0;
    const toolbarListeners = new Map();
    const winListeners = new Map();
    const rafQueue = new Map();
    let rafSeq = 0;
    let activeResizeObservers = 0;
    let lastResizeObserverCb = null;

    const doc = { activeElement: null };
    const win = {
      get innerWidth() { return curInnerWidth; },
      scrollTo() { windowScrollCalls += 1; },
      addEventListener(type, fn) {
        if (!winListeners.has(type)) winListeners.set(type, new Set());
        winListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        winListeners.get(type)?.delete(fn);
      },
      dispatch(type) {
        for (const fn of [...(winListeners.get(type) || [])]) fn({ type });
      },
    };
    doc.defaultView = win;

    class MockResizeObserver {
      constructor(cb) {
        this._cb = cb;
        this._connected = false;
      }
      observe() {
        if (!this._connected) {
          this._connected = true;
          activeResizeObservers += 1;
          lastResizeObserverCb = this._cb;
        }
      }
      disconnect() {
        if (this._connected) {
          this._connected = false;
          activeResizeObservers -= 1;
          if (lastResizeObserverCb === this._cb) lastResizeObserverCb = null;
        }
      }
    }

    const items = [];
    const toolbar = {
      isConnected: true,
      ownerDocument: doc,
      get scrollWidth() { return scrollWidth; },
      get clientWidth() { return curClientWidth; },
      get scrollLeft() { return scrollLeft; },
      set scrollLeft(v) {
        const max = Math.max(0, scrollWidth - curClientWidth);
        scrollLeft = Math.max(0, Math.min(max, Number(v) || 0));
      },
      getBoundingClientRect() {
        return {
          left: toolbarLeft,
          right: toolbarLeft + curClientWidth,
          top: 6,
          bottom: 44,
          width: curClientWidth,
          height: 38,
        };
      },
      contains(node) {
        return node === toolbar || items.includes(node);
      },
      addEventListener(type, fn) {
        if (!toolbarListeners.has(type)) toolbarListeners.set(type, new Set());
        toolbarListeners.get(type).add(fn);
      },
      removeEventListener(type, fn) {
        toolbarListeners.get(type)?.delete(fn);
      },
      dispatchFocusIn(target) {
        doc.activeElement = target;
        for (const fn of [...(toolbarListeners.get('focusin') || [])]) {
          fn({ type: 'focusin', target });
        }
      },
    };

    const byId = new Map();
    for (const [id] of CONTROL_SPECS) {
      const meta = itemOffsets.get(id);
      const node = {
        id,
        ownerDocument: doc,
        getBoundingClientRect() {
          const left = toolbarLeft + meta.offsetLeft - scrollLeft;
          return { left, right: left + meta.width, top: 10, bottom: 40, width: meta.width, height: 30 };
        },
      };
      items.push(node);
      byId.set(id, node);
    }

    function visibleWidth(id) {
      const r = toolbar.getBoundingClientRect();
      const a = byId.get(id).getBoundingClientRect();
      return Math.max(0, Math.min(a.right, r.right, curInnerWidth) - Math.max(a.left, r.left, 0));
    }

    function flushRaf() {
      const entries = [...rafQueue.entries()];
      rafQueue.clear();
      for (const [, cb] of entries) cb();
    }

    const dispose = bindToolbarFocusVisibility(toolbar, {
      win,
      doc,
      ResizeObserverCtor: MockResizeObserver,
      requestFrame: (cb) => {
        const id = ++rafSeq;
        rafQueue.set(id, cb);
        return id;
      },
      cancelFrame: (id) => {
        rafQueue.delete(id);
      },
    });

    return {
      toolbar,
      doc,
      win,
      byId,
      items,
      visibleWidth,
      flushRaf,
      dispose,
      setViewport(nextInnerWidth, nextClientWidth) {
        curInnerWidth = nextInnerWidth;
        curClientWidth = nextClientWidth;
        // Clamp scrollLeft just like Chromium layout does on container growth
        toolbar.scrollLeft = toolbar.scrollLeft;
      },
      triggerResizeObserver() {
        lastResizeObserverCb?.();
      },
      stats() {
        return {
          focusinListeners: toolbarListeners.get('focusin')?.size || 0,
          winResizeListeners: winListeners.get('resize')?.size || 0,
          activeResizeObservers,
          pendingRafs: rafQueue.size,
          windowScrollCalls,
        };
      },
    };
  }

  // 1) Forward + backward sweeps at BOTH 1440x960 (client=695) and 1024x700 (client=279)
  for (const cfg of [
    { label: '1440x960', innerWidth: 1440, clientWidth: 695 },
    { label: '1024x700', innerWidth: 1024, clientWidth: 279 },
  ]) {
    const h = createToolbarHarness(cfg);
    // Forward (all 9 controls)
    for (const [id, expectedW] of CONTROL_SPECS) {
      h.toolbar.dispatchFocusIn(h.byId.get(id));
      h.flushRaf();
      const vis = h.visibleWidth(id);
      assert.ok(
        expectedW - vis <= 1,
        `${cfg.label} forward ${id} clipped: visible=${vis.toFixed(2)} / ${expectedW}`
      );
      assert.equal(h.doc.activeElement, h.byId.get(id), `${cfg.label} forward must preserve activeElement`);
    }
    // Backward (8 controls back to complex-select)
    for (const [id, expectedW] of [...CONTROL_SPECS].slice(0, -1).reverse()) {
      h.toolbar.dispatchFocusIn(h.byId.get(id));
      h.flushRaf();
      const vis = h.visibleWidth(id);
      assert.ok(
        expectedW - vis <= 1,
        `${cfg.label} backward ${id} clipped: visible=${vis.toFixed(2)} / ${expectedW}`
      );
      assert.equal(h.doc.activeElement, h.byId.get(id), `${cfg.label} backward must preserve activeElement`);
    }
    assert.equal(h.toolbar.scrollLeft, 0, `${cfg.label} returning to complex-select must settle at scrollLeft=0`);
    assert.equal(h.stats().windowScrollCalls, 0, `${cfg.label} must never scroll window`);
    h.dispose();
    assert.equal(h.stats().focusinListeners, 0);
    assert.equal(h.stats().winResizeListeners, 0);
    assert.equal(h.stats().activeResizeObservers, 0);
    assert.equal(h.stats().pendingRafs, 0);
  }

  // 2) Already-visible controls in wide area MUST NOT change scrollLeft
  const wideH = createToolbarHarness({ innerWidth: 1920, clientWidth: 1000 });
  const resNoOverflow = ensureToolbarControlVisible(wideH.toolbar, wideH.byId.get('btn-png'), { win: wideH.win });
  assert.equal(resNoOverflow.scrolled, false);
  assert.equal(resNoOverflow.reason, 'no_overflow');
  assert.equal(wideH.toolbar.scrollLeft, 0);
  wideH.dispose();

  // In 1440x960 (overflowing), focusing already-visible controls (complex-select .. btn-ai-bridge) must keep scrollLeft === 0
  const normH = createToolbarHarness({ innerWidth: 1440, clientWidth: 695 });
  for (const id of ['complex-select', 'btn-open-project', 'btn-save-project', 'btn-project-audit', 'btn-online-db', 'btn-copilot-chat', 'btn-ai-bridge']) {
    normH.toolbar.dispatchFocusIn(normH.byId.get(id));
    normH.flushRaf();
    assert.equal(normH.toolbar.scrollLeft, 0, `Already-visible ${id} at 1440x960 must not drift scrollLeft`);
  }

  // 3) Focus btn-png -> shrink window to 1024x700 -> resize keeps btn-png focused & 100% visible
  normH.toolbar.dispatchFocusIn(normH.byId.get('btn-png'));
  normH.flushRaf();
  assert.ok(82.61 - normH.visibleWidth('btn-png') <= 1);
  normH.setViewport(1024, 279);
  normH.win.dispatch('resize');
  assert.equal(normH.doc.activeElement, normH.byId.get('btn-png'));
  assert.ok(82.61 - normH.visibleWidth('btn-png') <= 1, 'Focused btn-png must remain fully visible after shrink');

  // Expanding back to 1440x960 preserves focus and visibility
  normH.setViewport(1440, 695);
  normH.triggerResizeObserver();
  assert.equal(normH.doc.activeElement, normH.byId.get('btn-png'));
  assert.ok(82.61 - normH.visibleWidth('btn-png') <= 1, 'Focused btn-png must remain visible after expand');

  // Focus outside toolbar + resize must NOT move toolbar.scrollLeft
  const scrollBeforeOutside = normH.toolbar.scrollLeft;
  normH.doc.activeElement = { id: 'outside-btn' };
  normH.win.dispatch('resize');
  assert.equal(normH.toolbar.scrollLeft, scrollBeforeOutside);

  // 4) Detached toolbar auto-cleans listeners on next resize, and explicit dispose is idempotent
  normH.toolbar.isConnected = false;
  normH.win.dispatch('resize');
  assert.equal(normH.stats().focusinListeners, 0);
  assert.equal(normH.stats().winResizeListeners, 0);
  assert.equal(normH.stats().activeResizeObservers, 0);
  normH.dispose();
  assert.equal(normH.stats().activeResizeObservers, 0);
});

test('S22-1 / S22-4 / S22-6: Mutation Lab blocks ligand-free complexes, supports explicit cofactor targeting, and clears error state', () => {
  assert.equal(LIGAND_TARGET_MODES.COFACTOR, 'cofactor');

  let mutateInvoked = 0;
  let scanInvoked = 0;
  let chosenCofactor = null;
  let clearedCofactor = 0;

  const mutRoot = makeFakeRoot([
    ['mut-lab-badge', 'span'],
    ['mut-residue-select', 'select'],
    ['mut-target-aa', 'select'],
    ['btn-run-point-mutation', 'button'],
    ['btn-clear-mutation-overlay', 'button'],
    ['mut-result-host', 'div'],
    ['btn-run-alanine-scan', 'button'],
    ['btn-export-alascan-csv', 'button'],
    ['mut-alascan-host', 'div'],
  ]);
  const mutCtrl = createMutationLabController({
    root: mutRoot,
    onMutateResidue: async () => { mutateInvoked += 1; return {}; },
    onRunAlanineScan: async () => { scanInvoked += 1; return {}; },
  });
  mutCtrl.populateResidues({
    chains: [
      {
        residues: [
          { chain: 'A', res_seq: 248, ins_code: '', res_name: 'LEU', code1: 'L', is_pocket: true },
          { chain: 'A', res_seq: 315, ins_code: '', res_name: 'THR', code1: 'T', is_pocket: true },
        ],
      },
    ],
  });

  // S22-4: selectResidue moves selector from default A:248 to A:315
  assert.equal(mutRoot.map.get('mut-residue-select').value, 'A:248:');
  mutCtrl.selectResidue('A', 315);
  assert.equal(mutRoot.map.get('mut-residue-select').value, 'A:315:');

  // S22-1: Ligand-free cofactor-only complex blocks BOTH Mutate and Scan with No Ligand badge + cofactor option
  mutCtrl.setLigandTargetGuard({
    blocked: true,
    badge: 'No Ligand',
    reason: 'Complex "3IJW" contains no active ligand atoms. Retained organic cofactor(s) (ACO A:266) remain part of the receptor.',
    canSelectCrystal: false,
    cofactors: [{ selector: 'ACO A:266', label: 'ACO A:266', resName: 'ACO' }],
    onSelectCofactor: (c) => { chosenCofactor = c; },
  });
  assert.equal(mutRoot.map.get('mut-lab-badge').textContent, 'No Ligand');
  assert.equal(mutRoot.map.get('btn-run-point-mutation').disabled, true);
  assert.equal(mutRoot.map.get('btn-run-alanine-scan').disabled, true);
  assert.match(mutRoot.map.get('mut-result-host').innerHTML, /contains no active ligand atoms/);
  mutRoot.map.get('btn-run-point-mutation').click();
  mutRoot.map.get('btn-run-alanine-scan').click();
  assert.equal(mutateInvoked, 0);
  assert.equal(scanInvoked, 0);

  // Explicit cofactor opt-in triggers callback and unblocks Mutation Lab with visible badge & exit control
  const cofBtn = mutRoot.map.get('mut-result-host').querySelector('.kite-target-cofactor-btn');
  assert.ok(cofBtn, 'Target Cofactor button should render in guard notice');
  cofBtn.click();
  assert.equal(chosenCofactor?.selector, 'ACO A:266');

  mutCtrl.setLigandTargetGuard({
    blocked: false,
    cofactorTarget: chosenCofactor,
    onClearCofactor: () => { clearedCofactor += 1; },
  });
  assert.equal(mutRoot.map.get('btn-run-point-mutation').disabled, false);
  assert.equal(mutRoot.map.get('btn-run-alanine-scan').disabled, false);
  assert.equal(mutRoot.map.get('mut-lab-badge').textContent, 'Cofactor ACO');
  assert.match(mutRoot.map.get('mut-result-host').innerHTML, /Explicit cofactor target/);
  mutRoot.map.get('mut-result-host').querySelector('.kite-clear-cofactor-btn').click();
  assert.equal(clearedCofactor, 1);
});
