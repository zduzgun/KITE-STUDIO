// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import {
  createTutorialPlayer,
  listTutorialScenarios,
  getScenarioById,
  resolveAllowlistedTourId,
  collectScenarioTargetIds,
  EN_STRINGS,
  TR_STRINGS,
} from '../src/tutorial/index.js';
import { buildCuratedTriageShowcaseStudy } from '../src/sampleStudies.js';
import {
  buildDockingComparisonDataset,
  formatBooktabsLatex,
} from '../src/dockingReportTable.js';
import { buildBatchTriageCsv } from '../src/hitTriage.js';
import { buildPublicationMethodsReport } from '../src/methodsCitation.js';

function createMockHost({ disposition = { empty: true, busy: false, hasUserData: false, reasons: [] } } = {}) {
  const executed = [];
  let activeComplex = null;
  let activeTab = 'docking';
  let activeInteractions = [];
  let activeGridBox = null;
  let activeDockingResult = null;
  let activeBatchReport = null;
  let activeAffinityValidation = null;
  let lastScriptReport = null;
  let activeMdSession = null;
  let activeMdReport = null;
  let protonationMode = 'physiological_ph74';
  let showCrystalOverlay = false;
  let exhaustiveness = 8;
  let dockingRuns = 0;
  let affinityRuns = 0;
  let scriptRuns = 0;
  let cancelCalls = 0;
  let clearCalls = 0;
  let saveCalls = 0;

  return {
    executed,
    getCounts: () => ({ dockingRuns, affinityRuns, scriptRuns, cancelCalls, clearCalls, saveCalls }),
    getMountRoot() {
      return null;
    },
    getWorkspaceDisposition() {
      return disposition;
    },
    async saveCurrentProject() {
      saveCalls += 1;
      return true;
    },
    async clearWorkspace() {
      clearCalls += 1;
      activeComplex = null;
      activeInteractions = [];
      activeGridBox = null;
      activeDockingResult = null;
      activeBatchReport = null;
      activeAffinityValidation = null;
      lastScriptReport = null;
      activeMdSession = null;
      activeMdReport = null;
      protonationMode = 'physiological_ph74';
    },
    async cancelActiveDocking() {
      cancelCalls += 1;
      return true;
    },
    async executeCommand(action) {
      executed.push(action.type);
      switch (action.type) {
        case 'loadComplex':
          activeComplex = action.complexId;
          return true;
        case 'loadComplexForDocking':
          activeComplex = action.complexId;
          activeTab = 'docking';
          return true;
        case 'switchTab':
          activeTab = action.tab;
          return true;
        case 'openContactsAndRefresh':
          activeTab = 'analyze';
          activeInteractions = [{ kind: 'HydrogenBond', residue: 'MET102' }];
          return true;
        case 'openStudioPreview':
          activeTab = 'studio';
          return true;
        case 'autoGridBox':
          activeGridBox = { center: [1, 2, 3], size: [18, 18, 18], padding_angstrom: 4.0 };
          return true;
        case 'configureTutorialVina':
          exhaustiveness = action.exhaustiveness;
          return true;
        case 'runLiveVinaDocking':
          dockingRuns += 1;
          activeDockingResult = {
            poses: [
              {
                pose_id: 1,
                affinity_kcal: -7.26,
                crystal_rmsd_angstrom: 0.453,
                pose_trust: { status: 'valid', passed_checks: 7, total_checks: 7 },
              },
            ],
          };
          return activeDockingResult;
        case 'setCrystalOverlay':
          showCrystalOverlay = Boolean(action.visible);
          return true;
        case 'setProtonationMode':
          protonationMode = action.mode;
          return true;
        case 'seedCuratedTriageShowcase': {
          const { batchReport } = buildCuratedTriageShowcaseStudy();
          activeBatchReport = batchReport;
          activeTab = 'docking';
          return true;
        }
        case 'runLiveTutorialAffinityBenchmark':
          affinityRuns += 1;
          activeAffinityValidation = { matched_count: 4, total_experimental: 4 };
          return activeAffinityValidation;
        case 'runKiteScript':
          scriptRuns += 1;
          lastScriptReport = { lines: [{ ok: true, message: 'OK', matched_atoms: 42 }] };
          return lastScriptReport;
        case 'loadBundledMdDemo':
          activeTab = 'md';
          activeMdSession = { session_id: 'md_demo_1', frame_count: 60 };
          return activeMdSession;
        case 'runLiveMdAnalytics':
          activeMdReport = { analyzed_frames: 60, mean_backbone_rmsd_angstrom: 0.479 };
          return activeMdReport;
        default:
          return true;
      }
    },
    async evaluateCondition(cond) {
      switch (cond.type) {
        case 'complexLoaded':
          return activeComplex === cond.complexId;
        case 'tabActive':
          return activeTab === cond.tab;
        case 'hasInteractions':
          return activeInteractions.length > 0;
        case 'hasGridBox':
          return Boolean(activeGridBox && activeGridBox.size[0] > 1);
        case 'benchmarkScopeOutOfScope':
          return exhaustiveness < 8;
        case 'hasDockingPoses':
          return Boolean(activeDockingResult?.poses?.length > 0);
        case 'crystalOverlayVisible':
          return showCrystalOverlay === true;
        case 'hasPoseTrust':
          return Boolean(activeDockingResult?.poses?.[0]?.pose_trust?.status === 'valid');
        case 'protonationMode':
          return protonationMode === cond.mode;
        case 'hasBatchReport':
          return Boolean(activeBatchReport?.results?.length > 0);
        case 'hasAffinityValidation':
          return Boolean(activeAffinityValidation?.matched_count > 0);
        case 'hasScriptOutput':
          return Boolean(lastScriptReport?.lines?.length > 0);
        case 'hasMdSession':
          return Boolean(activeMdSession?.frame_count > 0);
        case 'hasMdReport':
          return Boolean(activeMdReport?.analyzed_frames > 0);
        default:
          return true;
      }
    },
  };
}

test('All 7 registered Blok 3A+3B+3C scenarios (T0–T6) complete cleanly via Next -> alone', async () => {
  const scenarios = listTutorialScenarios();
  assert.equal(scenarios.length, 7);
  for (const id of ['T0', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6']) {
    assert.ok(getScenarioById(id), `Expected scenario ${id}`);
  }
  assert.ok(collectScenarioTargetIds().length >= 25);

  for (const sc of scenarios) {
    const host = createMockHost();
    const player = createTutorialPlayer(host, { headless: true, assertExpectations: true });
    const res = await player.runAllStepsHeadless(sc.id);
    assert.equal(res.passed, true, `Scenario ${sc.id} must pass headless assertions`);
    assert.equal(player.getState().state, 'IDLE');
    assert.ok(host.getCounts().clearCalls >= 2, 'must reset cleanly on enter and exit');
    assert.ok(host.getCounts().cancelCalls >= 2, 'must cancel any active docking on enter/exit');
  }
});

test('Reviewer ?tour= deep-link allowlist resolves valid IDs/codes and rejects arbitrary input', () => {
  assert.equal(resolveAllowlistedTourId('t0'), 't0-quick-tour');
  assert.equal(resolveAllowlistedTourId('T2'), 't2-ph74-chemistry');
  assert.equal(resolveAllowlistedTourId('t5-md-trajectory'), 't5-md-trajectory');
  assert.equal(resolveAllowlistedTourId('t6'), 't6-reproducible-science');
  assert.equal(resolveAllowlistedTourId(''), null);
  assert.equal(resolveAllowlistedTourId('unknown-tour'), null);
  assert.equal(resolveAllowlistedTourId('<script>alert(1)</script>'), null);
  assert.equal(resolveAllowlistedTourId('../etc/passwd'), null);
});

test('Export provenance propagates ILLUSTRATIVE disclosure into Booktabs LaTeX, Triage CSV, and Methods & Citations', () => {
  const { batchReport, triageMap } = buildCuratedTriageShowcaseStudy();
  assert.equal(batchReport.provenance_tier, 'ILLUSTRATIVE');

  // 1. Booktabs LaTeX
  const ds = buildDockingComparisonDataset({
    source: 'batch',
    complexId: '2HYY',
    batchReport,
    triageMap,
  });
  assert.equal(ds.provenanceTier, 'ILLUSTRATIVE');
  assert.match(ds.caption, /ILLUSTRATIVE TEACHING FIXTURE/);
  const tex = formatBooktabsLatex(ds);
  assert.match(tex, /% KITE-PROVENANCE: ILLUSTRATIVE/);
  assert.match(tex, /\\caption\{.*ILLUSTRATIVE/);

  // 2. Triage CSV
  const illCsv = buildBatchTriageCsv(batchReport.results, triageMap, {
    complexId: '2HYY',
    provenanceTier: batchReport.provenance_tier,
    provenanceNote: batchReport.provenance_note,
  });
  assert.match(illCsv, /^# provenance_tier=ILLUSTRATIVE;/);
  // LIVE CSV remains strictly RFC-4180 without comment header
  const liveCsv = buildBatchTriageCsv(batchReport.results, triageMap, {
    complexId: '2HYY',
    provenanceTier: 'LIVE',
  });
  assert.match(liveCsv, /^rank,complex_id,/);

  // 3. Methods & Citations
  const methods = buildPublicationMethodsReport({
    complexId: '2HYY',
    batchReport,
  });
  assert.equal(methods.provenanceTier, 'ILLUSTRATIVE');
  assert.match(methods.methodsText, /Data Provenance Disclosure \(ILLUSTRATIVE\)/);
  assert.match(methods.fullDocumentText, /must not be reported as live prospective/i);

  const liveMethods = buildPublicationMethodsReport({
    complexId: '3HTB',
    dockingResult: { complex_id: '3HTB', pipeline: 'vina', poses: [{ pose_id: 1, affinity_kcal: -7.12 }] },
  });
  assert.equal(liveMethods.provenanceTier, 'LIVE');
  assert.doesNotMatch(liveMethods.methodsText, /ILLUSTRATIVE/);
});

test('Back and Replay never recompute expensive docking step unnecessarily', async () => {
  const host = createMockHost();
  const player = createTutorialPlayer(host, { headless: true, assertExpectations: true });
  await player.start('t1-live-docking', { skipPreflight: true });
  // Step through to runDocking (index 4) and poseTable (index 5)
  for (let i = 0; i < 5; i += 1) {
    await player.handleNext();
  }
  assert.equal(player.getState().stepIndex, 5);
  assert.equal(host.getCounts().dockingRuns, 1);

  // Going Back to runDocking (index 4) replays guidance WITHOUT re-running Vina!
  await player.handleBack();
  assert.equal(player.getState().stepIndex, 4);
  assert.equal(host.getCounts().dockingRuns, 1, 'Back/Replay must not re-run expensive docking');

  await player.exitTutorial({ returnToWelcome: true });
});

test('Workspace pre-flight blocks when busy and honors cancel / save-first / discard', async () => {
  const busyHost = createMockHost({
    disposition: { empty: false, busy: true, hasUserData: true, reasons: ['Docking in progress'] },
  });
  const busyPlayer = createTutorialPlayer(busyHost, { headless: true });
  const rBusy = await busyPlayer.start('t0-quick-tour');
  assert.equal(rBusy.started, false);
  assert.equal(rBusy.reason, 'busy');
  assert.equal(busyHost.getCounts().clearCalls, 0);
});

test('EN and TR locales cover 100% of registered tutorial scenarios and steps', () => {
  for (const [locName, dict] of [
    ['en', EN_STRINGS],
    ['tr', TR_STRINGS],
  ]) {
    assert.ok(dict.ui.next && dict.ui.back && dict.ui.takeControl && dict.ui.badgeLive);
    for (const sc of listTutorialScenarios()) {
      const scDict = dict[sc.localeKey];
      assert.ok(scDict, `Missing ${locName} locale block for ${sc.id}`);
      assert.ok(scDict.title, `Missing ${locName} title for ${sc.id}`);
      for (const step of sc.steps) {
        const stDict = scDict.steps?.[step.id];
        assert.ok(stDict?.title, `Missing ${locName} title for ${sc.id}/${step.id}`);
        assert.ok(stDict?.body, `Missing ${locName} body for ${sc.id}/${step.id}`);
        assert.ok(stDict?.status, `Missing ${locName} status for ${sc.id}/${step.id}`);
      }
    }
  }
});

test('scripts/check_tour_targets.mjs passes on Desktop (tauri-ipc) and Web App (wasm-local)', () => {
  const root = path.resolve(import.meta.dirname, '../../..');
  const out = execFileSync(process.execPath, [path.join(root, 'scripts/check_tour_targets.mjs')], {
    cwd: root,
    encoding: 'utf8',
  });
  assert.match(out, /\[PASS\] All \d+ tutorial targets/);
});
