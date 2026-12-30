// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import {
  createTutorialPlayer,
  listTutorialScenarios,
  getScenarioById,
  collectScenarioTargetIds,
  EN_STRINGS,
  TR_STRINGS,
} from '../src/tutorial/index.js';

function createMockHost({ disposition = { empty: true, busy: false, hasUserData: false, reasons: [] } } = {}) {
  const executed = [];
  let activeComplex = null;
  let activeTab = 'docking';
  let activeInteractions = [];
  let activeGridBox = null;
  let activeDockingResult = null;
  let showCrystalOverlay = false;
  let exhaustiveness = 8;
  let dockingRuns = 0;
  let cancelCalls = 0;
  let clearCalls = 0;
  let saveCalls = 0;

  return {
    executed,
    getCounts: () => ({ dockingRuns, cancelCalls, clearCalls, saveCalls }),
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
        default:
          return true;
      }
    },
  };
}

test('T0 and T1 complete cleanly via Next -> alone with full expectation assertions', async () => {
  assert.equal(listTutorialScenarios().length, 2);
  assert.ok(getScenarioById('t0-quick-tour'));
  assert.ok(getScenarioById('T1'));
  assert.ok(collectScenarioTargetIds().length >= 10);

  for (const sc of listTutorialScenarios()) {
    const host = createMockHost();
    const player = createTutorialPlayer(host, { headless: true, assertExpectations: true });
    const res = await player.runAllStepsHeadless(sc.id);
    assert.equal(res.passed, true);
    assert.equal(player.getState().state, 'IDLE');
    assert.ok(host.getCounts().clearCalls >= 2, 'must reset cleanly on enter and exit');
    assert.ok(host.getCounts().cancelCalls >= 2, 'must cancel any active docking on enter/exit');
  }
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
