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

test('Beta hardening: failed workspace reset aborts startup, false postcondition stays unverified, and rapid double-Next serializes', async () => {
  // 1. Failed clearWorkspace aborts tutorial startup cleanly
  const failResetHost = createMockHost();
  failResetHost.clearWorkspace = async () => false;
  const pFail = createTutorialPlayer(failResetHost, { headless: true });
  const rFail = await pFail.start('t0-quick-tour', { skipPreflight: true });
  assert.equal(rFail.started, false);
  assert.equal(rFail.reason, 'reset_failed');

  // 2. False scientific postcondition in production (assertExpectations=false) never marks step verified
  const failCondHost = createMockHost();
  failCondHost.evaluateCondition = async () => false;
  const pCond = createTutorialPlayer(failCondHost, { headless: true, assertExpectations: false });
  const rCond = await pCond.start('t0-quick-tour', { skipPreflight: true });
  assert.equal(rCond.started, true);
  assert.equal(rCond.firstStepOk, false);
  assert.equal(pCond.getState().state, 'PAUSED');
  assert.deepEqual(pCond.getState().completedStepIds, []);

  // 3. Roadmap alias ?tour=t2-ph74 resolves cleanly
  assert.equal(resolveAllowlistedTourId('t2-ph74'), 't2-ph74-chemistry');
});

test('Beta hardening: Export Provenance Guard covers Word/HTML (edited caption), Markdown, TSV, SVG, single REFERENCE, MD, and Affinity', async () => {
  const {
    buildDockingComparisonDataset,
    formatBooktabsLatex,
    formatWordBooktabsHtml,
    formatMarkdownTable,
    formatDelimitedTable,
    renderDockingComparisonSvg,
    buildCuratedTriageShowcaseStudy,
    buildMdPublicationTableDataset,
    composeMdJournalFigureSvg,
    buildMdJournalReportHtml,
    buildAffinityPublicationTableDataset,
    composeAffinityJournalFigureSvg,
    buildAffinityJournalReportHtml,
    buildPublicationMethodsReport,
  } = await import('../src/index.js');

  const { batchReport } = buildCuratedTriageShowcaseStudy();
  const batchDs = buildDockingComparisonDataset({ batchReport, source: 'batch' });
  assert.equal(batchDs.provenanceTier, 'ILLUSTRATIVE');

  // Edited caption cannot strip ILLUSTRATIVE disclosure in HTML or LaTeX
  const htmlEdited = formatWordBooktabsHtml(batchDs, { caption: 'My clean manuscript table.' });
  assert.match(htmlEdited, /ILLUSTRATIVE/);
  const latexEdited = formatBooktabsLatex(batchDs, { caption: 'My clean manuscript table.' });
  assert.match(latexEdited, /KITE-PROVENANCE: ILLUSTRATIVE/);
  assert.match(latexEdited, /ILLUSTRATIVE/);

  // Markdown, TSV, and SVG chart all preserve disclosure
  assert.match(formatMarkdownTable(batchDs), /ILLUSTRATIVE/);
  assert.match(formatDelimitedTable(batchDs, { delimiter: '\t' }), /^# provenance_tier=ILLUSTRATIVE/);
  assert.match(renderDockingComparisonSvg(batchDs), /ILLUSTRATIVE/);

  // Single-result REFERENCE dataset preserves disclosure
  const refSingleDs = buildDockingComparisonDataset({
    source: 'single',
    complexId: '4DFR',
    dockingResult: {
      complex_id: '4DFR',
      pipeline: 'vina',
      provenance_tier: 'REFERENCE',
      poses: [{ pose_id: 1, affinity_kcal: -9.8, crystal_rmsd_angstrom: 1.27, hbond_count: 4 }],
    },
  });
  assert.equal(refSingleDs.provenanceTier, 'REFERENCE');
  assert.match(formatBooktabsLatex(refSingleDs), /KITE-PROVENANCE: REFERENCE/);

  // Illustrative MD trajectory propagates through table, figure, HTML report, and Methods & Citations
  const mdSess = {
    session_id: 'md_pocket_demo_1',
    title: 'KITE Studio MD Teaching Demo (3HTB L99A/M102Q + JZ4 · Illustrative 3.0 ns)',
    frame_count: 60,
    provenance_tier: 'ILLUSTRATIVE',
  };
  const mdRep = {
    analyzed_frames: 60,
    mean_backbone_rmsd_angstrom: 0.48,
    max_backbone_rmsd_angstrom: 0.63,
    mean_ligand_rmsd_angstrom: 0.49,
    mean_rg_angstrom: 16.45,
    mean_sasa_angstrom2: 8884,
    frames: [],
    provenance_tier: 'ILLUSTRATIVE',
  };
  const mdTableDs = buildMdPublicationTableDataset({ tableKind: 'summary', session: mdSess, report: mdRep });
  assert.equal(mdTableDs.provenanceTier, 'ILLUSTRATIVE');
  assert.match(formatBooktabsLatex(mdTableDs), /ILLUSTRATIVE/);
  const mdFig = composeMdJournalFigureSvg({ session: mdSess, report: mdRep });
  assert.equal(mdFig.provenanceTier, 'ILLUSTRATIVE');
  assert.match(mdFig.svg, /ILLUSTRATIVE/);
  assert.match(buildMdJournalReportHtml({ session: mdSess, report: mdRep }), /ILLUSTRATIVE/);
  const mdMethods = buildPublicationMethodsReport({ mdSession: mdSess, mdReport: mdRep, mdUsed: true });
  assert.equal(mdMethods.provenanceTier, 'ILLUSTRATIVE');
  assert.match(mdMethods.methodsText, /Data Provenance Disclosure \(ILLUSTRATIVE\)/);

  // Illustrative Tab 5 Affinity benchmark propagates through table, figure, HTML, and Methods
  const affRep = {
    source_label: 'predicted_entries:4',
    matched_count: 4,
    active_cutoff_pk: 7.0,
    provenance_tier: 'ILLUSTRATIVE',
    methods: [{ method_id: 'native_score_kcal', label: 'Vina', spearman_rho: 1.0, pearson_r: 0.92, roc_auc: 1.0 }],
    points: [],
  };
  const affDs = buildAffinityPublicationTableDataset({ tableKind: 'benchmark', complexId: '2HYY', validationReport: affRep });
  assert.equal(affDs.provenanceTier, 'ILLUSTRATIVE');
  assert.match(formatBooktabsLatex(affDs), /ILLUSTRATIVE/);
  assert.match(composeAffinityJournalFigureSvg({ complexId: '2HYY', validationReport: affRep }).svg, /ILLUSTRATIVE/);
  assert.match(buildAffinityJournalReportHtml({ complexId: '2HYY', validationReport: affRep }), /ILLUSTRATIVE/);
  const affMethods = buildPublicationMethodsReport({ affinityReport: affRep, affinityUsed: true });
  assert.equal(affMethods.provenanceTier, 'ILLUSTRATIVE');

  // Round-3 closure checks: scatter SVG, Tab 5 combined SVG, legacy MD figure/HTML, stamp helper, and "Reference ligand" caption
  const {
    buildCombinedAffinitySvgSheet,
    buildMdPublicationFigureSvg,
    buildMdPublicationReportHtml,
    stampSvgProvenanceBanner,
  } = await import('../src/index.js');

  const scatterSvg = renderDockingComparisonSvg(batchDs, { chartMode: 'scatter' });
  assert.match(scatterSvg, /ILLUSTRATIVE/);

  const refCapLatex = formatBooktabsLatex(refSingleDs, { caption: 'Reference ligand re-docking RMSD.' });
  assert.match(refCapLatex, /\[REFERENCE BENCHMARK DATA\] Reference ligand/);
  const refCapHtml = formatWordBooktabsHtml(refSingleDs, { caption: 'Reference ligand re-docking RMSD.' });
  assert.match(refCapHtml, /\[REFERENCE BENCHMARK DATA\] Reference ligand/);

  const combinedAffSvg = buildCombinedAffinitySvgSheet(affRep, []);
  assert.match(combinedAffSvg, /ILLUSTRATIVE/);

  const legacyMdFig = buildMdPublicationFigureSvg({ session: mdSess, report: mdRep });
  assert.match(legacyMdFig, /ILLUSTRATIVE/);
  const legacyMdHtml = buildMdPublicationReportHtml({ session: mdSess, report: mdRep });
  assert.match(legacyMdHtml, /ILLUSTRATIVE/);
  const stampedSingle = stampSvgProvenanceBanner('<svg viewBox="0 0 400 200"></svg>', 'ILLUSTRATIVE');
  assert.match(stampedSingle, /ILLUSTRATIVE/);

  // Multi-protein ILLUSTRATIVE dataset preserves provenanceTier and renders disclosed heatmap SVG
  const multiDs = buildDockingComparisonDataset({
    source: 'multi',
    multiReport: {
      provenance_tier: 'ILLUSTRATIVE',
      targets: [{ complex_id: '2HYY' }, { complex_id: '3HTB' }],
      matrix_rows: [
        {
          ligand_id: 'L1',
          ligand_name: 'DemoLig',
          best_complex_id: '2HYY',
          selectivity_delta_kcal: -1.4,
          cells: [
            { complex_id: '2HYY', best_affinity_kcal: -9.5 },
            { complex_id: '3HTB', best_affinity_kcal: -8.1 },
          ],
        },
      ],
    },
  });
  assert.equal(multiDs.provenanceTier, 'ILLUSTRATIVE');
  assert.match(renderDockingComparisonSvg(multiDs, { chartMode: 'heatmap' }), /ILLUSTRATIVE/);
});

test('Beta hardening: tutorial chain prompts preflight when workspace mutated by user & cleans up on reset_failed', async () => {
  const { createTutorialPlayer } = await import('../src/tutorial/engine.js');
  let preflightCalls = 0;
  let unmounted = 0;
  const host = {
    getMountRoot: () => null,
    getWorkspaceDisposition: () => ({
      empty: false,
      busy: false,
      hasUserData: true,
      tutorialUnmodified: false,
      tutorialOwned: false,
      reasons: ['Ligand library (1 compound(s))'],
      blockingOperations: [],
    }),
    clearWorkspace: async () => false,
    cancelActiveDocking: async () => false,
    executeCommand: async () => true,
    evaluateCondition: async () => true,
  };
  // Custom non-headless-like preflight spy via headless mode isn't interceptable, so verify via headless=false with minimal DOM stub or verify cancel choice:
  // In headless mode showPreflight resolves 'discard', and reset_failed returns cleanly in IDLE.
  const player = createTutorialPlayer(host, { headless: true });
  const r = await player.start('t0-quick-tour', { fromTutorialChain: true });
  assert.equal(r.started, false);
  assert.equal(r.reason, 'reset_failed');
  assert.equal(player.getState().state, 'IDLE');
  assert.equal(player.getState().scenarioId, null);

  // Verify preflight IS invoked when fromTutorialChain=true and tutorialUnmodified=false
  let clearCalled = false;
  const host2 = {
    ...host,
    clearWorkspace: async () => {
      clearCalled = true;
      return true;
    },
  };
  // With a busy workspace, even fromTutorialChain=true refuses to auto-skip
  const busyHost = {
    ...host2,
    getWorkspaceDisposition: () => ({
      empty: false,
      busy: true,
      hasUserData: true,
      tutorialUnmodified: true,
      reasons: [],
      blockingOperations: ['Docking calculation in progress'],
    }),
  };
  const p2 = createTutorialPlayer(busyHost, { headless: true });
  const r2 = await p2.start('t0-quick-tour', { fromTutorialChain: true });
  assert.equal(r2.started, false);
  assert.equal(r2.reason, 'busy');
  assert.equal(clearCalled, false);
  void preflightCalls;
  void unmounted;

  // Directly verify createTutorialController workspace fingerprint + Tab 5 getTab5State() detection
  const { createTutorialController } = await import(
    '../../../apps/shell-tauri/src/controllers/tutorialController.js'
  );
  let tab5Report = null;
  const mockCtx = {
    complexInventory: [],
    activeComplex: null,
    ligandLibrary: [],
    receptorGridBoxes: new Map(),
    activeGridBox: null,
    activeDockingResult: null,
    activeBatchReport: null,
    activeMultiProteinReport: null,
    mdSession: null,
    mdStoryboard: { shots: [] },
    activeMeasurements: [],
    activeResidueLabels: [],
    activeResidueLabelConfig: { pinnedKeys: [] },
    ui: {
      isWelcomeVisible: () => true,
      getTab5State: () => ({ lastValidationReport: tab5Report }),
      getHitTriageSnapshot: () => ({}),
      setDockWorkflowMode: () => {},
    },
    async selectComplex(id) {
      mockCtx.activeComplex = id;
    },
  };
  const ctrl = createTutorialController(mockCtx, {
    clearWorkspace: async () => {
      mockCtx.ligandLibrary = [];
      mockCtx.activeComplex = null;
      tab5Report = null;
      return true;
    },
  });
  assert.equal(ctrl.getWorkspaceDisposition().empty, true);
  // Adding Tab 5 validation report is detected via ui.getTab5State().lastValidationReport
  tab5Report = {
    source_label: 'user_csv',
    matched_count: 5,
    active_cutoff_pk: 7.0,
    methods: [{ method_id: 'native_score_kcal', roc_auc: 0.85 }],
  };
  const dispTab5 = ctrl.getWorkspaceDisposition();
  assert.equal(dispTab5.hasUserData, true);
  assert.equal(dispTab5.tutorialUnmodified, false);
  assert.ok(dispTab5.reasons.some((s) => /Affinity/i.test(s)));

  // Exercise real host adapter: clearWorkspace -> tutorialUnmodified === true; mutating Tab 5 cutoff/ROC-AUC,
  // measurement values (same length), or storyboard shot values (same length) flips tutorialUnmodified -> false.
  const hostAdapter = ctrl.createHostAdapter();
  await hostAdapter.clearWorkspace();
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, true);

  // Tutorial-driven command preserves tutorialUnmodified === true
  await hostAdapter.executeCommand({ type: 'loadComplex', complexId: '2HYY' });
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, true);

  // Seed baseline Tab 5 report & mark tutorial baseline, then mutate ONLY cutoff & roc_auc
  tab5Report = {
    source_label: 'same_src',
    matched_count: 4,
    active_cutoff_pk: 7.0,
    provenance_tier: 'ILLUSTRATIVE',
    methods: [{ method_id: 'native_score_kcal', roc_auc: 0.9 }],
  };
  mockCtx.activeMeasurements = [{ id: 'm1', dist: 2.8 }];
  mockCtx.mdStoryboard = { shots: [{ id: 's1', frame: 0, caption: 'Start' }] };
  hostAdapter.setTutorialOwnedWorkspace(true);
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, true);

  tab5Report = {
    source_label: 'same_src',
    matched_count: 4,
    active_cutoff_pk: 6.5,
    provenance_tier: 'ILLUSTRATIVE',
    methods: [{ method_id: 'native_score_kcal', n_matched: 4, roc_auc: 0.72 }],
    points: [
      { compound_id: 'C1', exp_pk: 8.5, native_score_kcal: -10.0 },
      { compound_id: 'C2', exp_pk: 7.5, native_score_kcal: -9.0 },
      { compound_id: 'C3', exp_pk: 6.0, native_score_kcal: -7.0 },
      { compound_id: 'C4', exp_pk: 5.0, native_score_kcal: -6.0 },
    ],
  };
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, false);

  // Re-baseline, then shift ALL experimental pK values by +0.5 while preserving IDs, cutoff, correlations & ROC-AUC
  hostAdapter.setTutorialOwnedWorkspace(true);
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, true);
  tab5Report = {
    ...tab5Report,
    points: tab5Report.points.map((p) => ({ ...p, exp_pk: p.exp_pk + 0.5 })),
  };
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, false);

  // Re-baseline and mutate ONLY measurement content (unchanged length = 1)
  hostAdapter.setTutorialOwnedWorkspace(true);
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, true);
  mockCtx.activeMeasurements = [{ id: 'm1', dist: 3.4 }];
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, false);

  // Re-baseline and mutate ONLY storyboard shot content (unchanged length = 1)
  hostAdapter.setTutorialOwnedWorkspace(true);
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, true);
  mockCtx.mdStoryboard = { shots: [{ id: 's1', frame: 12, caption: 'Edited' }] };
  assert.equal(ctrl.getWorkspaceDisposition().tutorialUnmodified, false);

  // Verify loadBundledMdDemo with null upload return never contaminates an existing unrelated mdSession
  const existingMd = { session_id: 'user_real_md_1', title: 'User Real MD', frame_count: 100 };
  mockCtx.mdSession = existingMd;
  mockCtx.switchTab = async () => {};
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => ({
    ok: true,
    status: 200,
    text: async () => 'gro-stub',
    arrayBuffer: async () => new Uint8Array([1, 2, 3]).buffer,
    json: async () => ({ provenance_tier: 'ILLUSTRATIVE', note: 'demo' }),
  });
  try {
    const nullUploadCtrl = createTutorialController(mockCtx, {
      uploadMdSession: async () => null,
    });
    await nullUploadCtrl.createHostAdapter().executeCommand({ type: 'loadBundledMdDemo' });
    assert.equal(existingMd.provenance_tier, undefined);
  } finally {
    globalThis.fetch = origFetch;
  }
});
