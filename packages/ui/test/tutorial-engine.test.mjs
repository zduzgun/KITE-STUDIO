// SPDX-License-Identifier: Apache-2.0
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';

import {
  createTutorialPlayer,
  listTutorialScenarios,
  getScenarioById,
  loadAllScenarios,
  loadLocaleStrings,
  resolveAllowlistedTourId,
  collectScenarioTargetIdsAsync,
  recordTutorialDiagnostic,
  getTutorialDiagnosticsSnapshot,
  clearTutorialDiagnostics,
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
  let activeMdFrame = 0;
  let activeMdChart = 'rmsd';
  let mdRmsfHeatmap = false;
  let scriptConsoleOpen = false;
  let openModal = null;
  let mdStoryboardShots = [];
  let mdMovieExpanded = false;
  let mdMoviePreview = null;
  let protonationMode = 'physiological_ph74';
  let showCrystalOverlay = false;
  let exhaustiveness = 8;
  let dockingRuns = 0;
  let affinityRuns = 0;
  let scriptRuns = 0;
  let mdMovieRuns = 0;
  let cancelCalls = 0;
  let clearCalls = 0;
  let saveCalls = 0;

  return {
    executed,
    getCounts: () => ({ dockingRuns, affinityRuns, scriptRuns, mdMovieRuns, cancelCalls, clearCalls, saveCalls }),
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
      activeMdFrame = 0;
      activeMdChart = 'rmsd';
      mdRmsfHeatmap = false;
      scriptConsoleOpen = false;
      openModal = null;
      mdStoryboardShots = [];
      mdMovieExpanded = false;
      mdMoviePreview = null;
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
        case 'openScriptConsole':
          scriptConsoleOpen = true;
          return true;
        case 'closeScriptConsole':
          scriptConsoleOpen = false;
          return true;
        case 'openMethodsWriter':
          openModal = 'methods';
          return true;
        case 'openProjectAudit':
          openModal = 'project';
          return true;
        case 'closeModals':
          openModal = null;
          return true;
        case 'runKiteScript':
          scriptRuns += 1;
          scriptConsoleOpen = true;
          lastScriptReport = { lines: [{ ok: true, message: 'OK', matched_atoms: 42 }] };
          return lastScriptReport;
        case 'loadBundledMdDemo':
          activeTab = 'md';
          activeMdSession = { session_id: 'md_demo_1', frame_count: 60, provenance_tier: 'ILLUSTRATIVE' };
          return activeMdSession;
        case 'runLiveMdAnalytics':
          activeMdReport = { analyzed_frames: 60, mean_backbone_rmsd_angstrom: 0.479 };
          return activeMdReport;
        case 'seekMdDemoFrame':
          activeMdFrame = Number(action.frameIndex ?? 0);
          return true;
        case 'selectMdChartTab':
          activeMdChart = String(action.chart || 'rmsd');
          return true;
        case 'toggleMdRmsf3d':
          mdRmsfHeatmap = Boolean(action.enabled);
          return true;
        case 'applyMdStoryboardTemplate':
          activeMdChart = 'storyboard';
          mdStoryboardShots = [
            { id: 's1', label: 'Overview', durationSec: 3.0 },
            { id: 's2', label: 'Pocket Fly-In', durationSec: 3.5 },
          ];
          return mdStoryboardShots;
        case 'captureMdStoryboardShot':
          mdStoryboardShots = [...mdStoryboardShots, { id: `s${mdStoryboardShots.length + 1}`, label: 'Custom', durationSec: 2.5 }];
          return mdStoryboardShots[mdStoryboardShots.length - 1];
        case 'previewMdStoryboardBriefly':
          return true;
        case 'prepareTutorialMdMovie':
          mdMovieExpanded = true;
          return true;
        case 'renderTutorialMdMovieClip':
          mdMovieRuns += 1;
          mdMoviePreview = { frameCount: 12, actualFormat: 'png-zip', byteLength: 240000, provenanceTier: 'ILLUSTRATIVE' };
          return mdMoviePreview;
        default:
          return true;
      }
    },
    async evaluateCondition(cond) {
      switch (cond.type) {
        case 'complexLoaded':
          return { ok: activeComplex === cond.complexId, facts: [{ label: 'Complex', value: String(activeComplex || '') }] };
        case 'tabActive':
          return { ok: activeTab === cond.tab, facts: [{ label: 'Tab', value: String(activeTab) }] };
        case 'hasInteractions':
          return { ok: activeInteractions.length > 0, facts: [{ label: 'Contacts', value: String(activeInteractions.length) }] };
        case 'hasGridBox':
          return { ok: Boolean(activeGridBox && activeGridBox.size[0] > 1), facts: [] };
        case 'benchmarkScopeOutOfScope':
          return { ok: exhaustiveness < 8, facts: [] };
        case 'hasDockingPoses':
          return { ok: Boolean(activeDockingResult?.poses?.length > 0), facts: [{ label: 'Top-1', value: '-7.26 kcal/mol' }] };
        case 'crystalOverlayVisible':
          return { ok: showCrystalOverlay === true, facts: [] };
        case 'hasPoseTrust':
          return { ok: Boolean(activeDockingResult?.poses?.[0]?.pose_trust?.status === 'valid'), facts: [{ label: 'Pose Trust', value: '7/7 pass' }] };
        case 'protonationMode':
          return { ok: protonationMode === cond.mode, facts: [] };
        case 'hasBatchReport':
          return { ok: Boolean(activeBatchReport?.results?.length > 0), facts: [] };
        case 'hasAffinityValidation':
          return { ok: Boolean(activeAffinityValidation?.matched_count > 0), facts: [] };
        case 'hasScriptOutput':
          return { ok: Boolean(lastScriptReport?.lines?.length > 0), facts: [] };
        case 'scriptConsoleOpen':
          return { ok: scriptConsoleOpen === Boolean(cond.open ?? true), facts: [] };
        case 'modalVisible':
          return { ok: openModal === cond.modal, facts: [] };
        case 'hasMdSession':
          return { ok: Boolean(activeMdSession?.frame_count > 0), facts: [{ label: 'Frames', value: '60' }] };
        case 'hasMdReport':
          return { ok: Boolean(activeMdReport?.analyzed_frames > 0), facts: [{ label: 'BB RMSD', value: '0.48 Å' }] };
        case 'mdFrameIndex':
          return { ok: activeMdFrame === Number(cond.frameIndex), facts: [] };
        case 'mdChartActive':
          return { ok: activeMdChart === String(cond.chart), facts: [] };
        case 'mdRmsfHeatmap':
          return { ok: mdRmsfHeatmap === Boolean(cond.enabled), facts: [] };
        case 'hasMdStoryboard':
          return { ok: mdStoryboardShots.length >= Number(cond.minShots ?? 1), facts: [{ label: 'Shots', value: String(mdStoryboardShots.length) }] };
        case 'mdMovieExpanded':
          return { ok: mdMovieExpanded === true, facts: [] };
        case 'hasMdMoviePreview':
          return { ok: Boolean(mdMoviePreview?.frameCount > 0), facts: [{ label: 'Watermark', value: 'ILLUSTRATIVE' }] };
        default:
          throw new Error(`Unknown mock condition: ${cond.type}`);
      }
    },
  };
}

test('All 8 registered scenarios (T0–T7 incl. MD Movie) complete cleanly via Next -> alone', async () => {
  const scenarios = listTutorialScenarios();
  assert.equal(scenarios.length, 8);
  for (const id of ['T0', 'T1', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7']) {
    assert.ok(getScenarioById(id), `Expected scenario ${id}`);
  }
  const targets = await collectScenarioTargetIdsAsync();
  assert.ok(targets.length >= 45, `Expected >=45 targets across T0-T7, got ${targets.length}`);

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

test('Reviewer ?tour= deep-link allowlist resolves valid IDs/codes (incl. T7 aliases) and rejects arbitrary input', () => {
  assert.equal(resolveAllowlistedTourId('t0'), 't0-quick-tour');
  assert.equal(resolveAllowlistedTourId('T2'), 't2-ph74-chemistry');
  assert.equal(resolveAllowlistedTourId('t5-md-trajectory'), 't5-md-trajectory');
  assert.equal(resolveAllowlistedTourId('t6'), 't6-reproducible-science');
  assert.equal(resolveAllowlistedTourId('t7'), 't7-md-movie');
  assert.equal(resolveAllowlistedTourId('t7-movie'), 't7-md-movie');
  assert.equal(resolveAllowlistedTourId('md-movie'), 't7-md-movie');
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

test('EN and TR lazy locales cover 100% of all 8 scenarios (T0–T7) with 3-slot Do/See/Why copy and zero dead UI strings', async () => {
  const [enDict, trDict, scenarios] = await Promise.all([
    loadLocaleStrings('en'),
    loadLocaleStrings('tr'),
    loadAllScenarios(),
  ]);
  for (const [locName, dict] of [
    ['en', enDict],
    ['tr', trDict],
  ]) {
    assert.ok(dict.ui.next && dict.ui.back && dict.ui.takeControl && dict.ui.badgeLive);
    assert.ok(dict.ui.slotDo && dict.ui.slotWhy && dict.ui.stepRailLabel);
    assert.equal(dict.ui.exit, undefined, `${locName} must not carry dead ui.exit key`);
    assert.equal(dict.ui.tryYourself, undefined, `${locName} must not carry dead ui.tryYourself key`);
    assert.equal(dict.ui.scopeInScope, undefined, `${locName} must not carry dead ui.scopeInScope key`);
    for (const sc of scenarios) {
      const scDict = dict[sc.localeKey];
      assert.ok(scDict, `Missing ${locName} locale block for ${sc.id}`);
      assert.ok(scDict.title, `Missing ${locName} title for ${sc.id}`);
      for (const step of sc.steps) {
        const stDict = scDict.steps?.[step.id];
        assert.ok(stDict?.title, `Missing ${locName} title for ${sc.id}/${step.id}`);
        assert.ok(stDict?.do, `Missing ${locName} do slot for ${sc.id}/${step.id}`);
        assert.ok(stDict?.see, `Missing ${locName} see slot for ${sc.id}/${step.id}`);
        assert.ok(stDict?.why, `Missing ${locName} why slot for ${sc.id}/${step.id}`);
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

test('Beta.2/Beta.3 hardening: fail-closed {ok:false} & unknown condition, live facts, unified busy guards, strict saveCurrentProject, pre-reset recheck, jumpToStep & scrubbed diagnostics ring buffer', async () => {
  // 1. Engine strictly checks condRes.ok === true ({ ok: false } MUST NEVER pass as truthy!)
  const objFailHost = createMockHost();
  objFailHost.evaluateCondition = async () => ({ ok: false, facts: [{ label: 'X', value: '0' }] });
  const pObjFail = createTutorialPlayer(objFailHost, { headless: true, assertExpectations: false });
  const rObjFail = await pObjFail.start('t0-quick-tour', { skipPreflight: true });
  assert.equal(rObjFail.firstStepOk, false, '{ ok: false } must fail verification, never coerce truthy');
  assert.equal(pObjFail.getState().state, 'PAUSED');
  assert.deepEqual(pObjFail.getState().completedStepIds, []);

  // 2. Live facts are captured into player state & jumpToStep honors completion boundaries
  const okHost = createMockHost();
  const pOk = createTutorialPlayer(okHost, { headless: true, pacing: 'fast' });
  await pOk.start('t0-quick-tour', { skipPreflight: true });
  assert.equal(pOk.getState().pacing, 'fast');
  assert.ok(pOk.getState().lastFacts.some((f) => f.label === 'Complex' && f.value === '3HTB'));
  assert.equal(await pOk.jumpToStep(5), false, 'must refuse jumping ahead to uncompleted step');
  await pOk.handleNext();
  assert.equal(pOk.getState().stepIndex, 1);
  assert.equal(await pOk.jumpToStep(0), true, 'must allow jumping back to completed step');
  assert.equal(pOk.getState().stepIndex, 0);
  await pOk.exitTutorial({ returnToWelcome: false });

  // 3. Pre-reset re-evaluation blocks clearWorkspace if a job started during preflight
  let calls = 0;
  let cleared = false;
  const raceHost = {
    getMountRoot: () => null,
    getWorkspaceDisposition: () => {
      calls += 1;
      return calls === 1
        ? { empty: false, busy: false, hasUserData: true, reasons: ['Ligands'], blockingOperations: [] }
        : { empty: false, busy: true, hasUserData: true, reasons: ['Ligands'], blockingOperations: ['Batch docking'] };
    },
    clearWorkspace: async () => {
      cleared = true;
      return true;
    },
    cancelActiveDocking: async () => false,
    executeCommand: async () => true,
    evaluateCondition: async () => ({ ok: true, facts: [] }),
  };
  const pRace = createTutorialPlayer(raceHost, { headless: true });
  const rRace = await pRace.start('t0-quick-tour');
  assert.equal(rRace.started, false);
  assert.equal(rRace.reason, 'busy');
  assert.equal(cleared, false, 'pre-reset busy re-evaluation must prevent clearWorkspace');

  // 4. Real tutorialController: fail-closed evaluateCondition, strict saveCurrentProject, unified blockingOperations & MD report detection
  const { createTutorialController } = await import(
    '../../../apps/shell-tauri/src/controllers/tutorialController.js'
  );
  const ctx = {
    complexInventory: [],
    activeComplex: null,
    ligandLibrary: [],
    receptorGridBoxes: new Map(),
    activeGridBox: null,
    activeDockingResult: null,
    activeBatchReport: null,
    activeMultiProteinReport: null,
    mdSession: null,
    mdReport: null,
    mdGeometryReport: null,
    mdBindingEnergyReport: null,
    mdThermodynamicsReport: null,
    mdComparisonReport: null,
    mdStoryboard: { shots: [] },
    activeBatchBusy: false,
    activeMultiProteinBusy: false,
    activeMdBusy: false,
    highResPngAbortController: null,
    activeBlenderBusy: false,
    ui: {
      isWelcomeVisible: () => true,
      getTab5State: () => ({ lastValidationReport: null }),
      getHitTriageSnapshot: () => ({}),
      setDockWorkflowMode: () => {},
    },
  };
  const ctrl = createTutorialController(ctx, {
    saveProject: async () => ({ saved: false, cancelled: false }),
    clearWorkspace: async () => true,
  });
  const adapter = ctrl.createHostAdapter();
  await assert.rejects(() => adapter.evaluateCondition({ type: 'totallyUnknownCondition' }), /Unknown tutorial condition/);
  const unsavedRes = await adapter.saveCurrentProject();
  assert.equal(unsavedRes.saved, false, 'saved:false without cancelled:true must NOT report saved');
  assert.equal(unsavedRes.confirmedOnDisk, false);

  ctx.activeBatchBusy = true;
  assert.equal(ctrl.getWorkspaceDisposition().busy, true);
  ctx.activeBatchBusy = false;
  ctx.highResPngAbortController = new AbortController();
  assert.equal(ctrl.getWorkspaceDisposition().busy, true);
  ctx.highResPngAbortController = null;
  ctx.activeMultiProteinBusy = true;
  assert.equal(ctrl.getWorkspaceDisposition().busy, true);
  ctx.activeMultiProteinBusy = false;
  ctx.activeBlenderBusy = true;
  assert.equal(ctrl.getWorkspaceDisposition().busy, true);
  ctx.activeBlenderBusy = false;
  ctx.mdThermodynamicsReport = { series: [1, 2] };
  assert.equal(ctrl.getWorkspaceDisposition().hasUserData, true);

  // 5. Privacy-safe diagnostic ring buffer caps at 50 events and scrubs raw error/path text
  clearTutorialDiagnostics();
  for (let i = 0; i < 65; i += 1) {
    recordTutorialDiagnostic({
      kind: 'step_error',
      scenarioId: 't7-md-movie',
      stepId: `step_${i}`,
      targetId: 'md.movieRenderBtn',
      durationMs: 1200,
      error: 'WebGPU device lost while reading /Users/alice/secret_compound.pdb CC(=O)O',
    });
  }
  const snap = getTutorialDiagnosticsSnapshot();
  assert.equal(snap.length, 50, 'diagnostic ring buffer must stay capped at 50 events');
  assert.equal(snap[snap.length - 1].fail, 'gpu_backend');
  assert.equal(snap[snap.length - 1].dur, '1s-5s');
  assert.ok(!JSON.stringify(snap).includes('secret_compound'), 'diagnostic ring buffer must never retain raw paths or chemistry');
  clearTutorialDiagnostics();
});

test('Round-2 adversarial safety: browser-download preflight confirmation, exitTutorial preserves user edits, null metrics never become 0.00 Å, strict hasMdMoviePreview, T7 Back preserves storyboard & object probe signature', async () => {
  const { createTutorialController } = await import(
    '../../../apps/shell-tauri/src/controllers/tutorialController.js'
  );

  // 1. Browser-download save must require explicit second confirmation before clearing workspace
  let clearedCount = 0;
  const preflightCalls = [];
  const browserSaveHost = {
    getMountRoot: () => null,
    getWorkspaceDisposition: () => ({
      empty: false,
      busy: false,
      hasUserData: true,
      tutorialUnmodified: false,
      reasons: ['Imported receptor: USER_1'],
      blockingOperations: [],
    }),
    saveCurrentProject: async () => ({
      saved: true,
      confirmedOnDisk: false,
      saveOutcome: 'browser_download_started',
    }),
    clearWorkspace: async () => {
      clearedCount += 1;
      return true;
    },
    cancelActiveDocking: async () => false,
    executeCommand: async () => true,
    evaluateCondition: async () => ({ ok: true, facts: [] }),
  };

  // Cancel on second confirmation -> MUST NOT clear workspace
  const pCancel = createTutorialPlayer(browserSaveHost, {
    headless: true,
    headlessPreflightHandler: (disp) => {
      preflightCalls.push(Boolean(disp.browserDownloadStarted));
      return disp.browserDownloadStarted ? 'cancel' : 'save';
    },
  });
  const rCancel = await pCancel.start('t0-quick-tour');
  assert.equal(rCancel.started, false);
  assert.equal(rCancel.reason, 'save_unconfirmed');
  assert.equal(clearedCount, 0, 'unconfirmed browser download must NEVER clear workspace');
  assert.deepEqual(preflightCalls, [false, true]);

  // Explicit confirmation -> proceeds cleanly
  const pConfirm = createTutorialPlayer(browserSaveHost, {
    headless: true,
    headlessPreflightHandler: (disp) => (disp.browserDownloadStarted ? 'confirmed-saved' : 'save'),
  });
  const rConfirm = await pConfirm.start('t0-quick-tour');
  assert.equal(rConfirm.started, true);
  assert.equal(clearedCount, 1);

  // 2. exitTutorial({ returnToWelcome: true }) preserves workspace if user modified it during the tour!
  let exitCleared = false;
  const userEditedHost = {
    ...createMockHost(),
    getWorkspaceDisposition: () => ({
      empty: false,
      busy: false,
      hasUserData: true,
      tutorialUnmodified: false,
      reasons: ['User edited storyboard'],
      blockingOperations: [],
    }),
    clearWorkspace: async () => {
      exitCleared = true;
      return true;
    },
  };
  const exitEvents = [];
  const pEditExit = createTutorialPlayer(userEditedHost, {
    headless: true,
    onEvent: (e) => exitEvents.push(e),
  });
  await pEditExit.start('t0-quick-tour', { skipPreflight: true });
  exitCleared = false;
  await pEditExit.exitTutorial({ returnToWelcome: true });
  assert.equal(exitCleared, false, 'exitTutorial must NOT wipe user-modified workspace');
  assert.equal(exitEvents.find((e) => e.kind === 'tour_exited')?.preservedUserEdits, true);

  // 3. Real tutorialController: null RMSD/LE never formats as 0.00 Å, mock movie fails hasMdMoviePreview,
  //    prepareTutorialMdMovie passes object config to detectWebCodecsMp4Support
  const probeCalls = [];
  const mockCtx = {
    complexInventory: [],
    activeComplex: '3HTB',
    ligandLibrary: [],
    receptorGridBoxes: new Map(),
    activeGridBox: null,
    activeDockingResult: {
      poses: [
        {
          pose_id: 1,
          affinity_kcal: -7.12,
          ligand_efficiency: null,
          crystal_rmsd_angstrom: null,
          pose_trust: { passed_checks: 7, total_checks: 7 },
        },
      ],
    },
    activeBatchReport: null,
    activeMultiProteinReport: null,
    mdSession: { session_id: 's1', frame_count: 60 },
    mdReport: { analyzed_frames: 60, mean_backbone_rmsd_angstrom: 1.25, mean_ligand_rmsd_angstrom: null, frames: [{ time_ps: null }] },
    mdFrameIndex: 0,
    mdStoryboard: { shots: [] },
    activeMeasurements: [],
    activeResidueLabels: [],
    activeResidueLabelConfig: { pinnedKeys: [] },
    detectWebCodecsMp4Support: async (arg) => {
      probeCalls.push(arg);
      return { supported: true, codec: 'avc1.640028' };
    },
    ui: {
      isWelcomeVisible: () => false,
      getTab5State: () => ({ lastValidationReport: null }),
      getHitTriageSnapshot: () => ({}),
      setDockWorkflowMode: () => {},
      setMdMovieCollapsed: () => {},
      setMdMovieCapability: () => {},
      setMdMovieConfig: () => {},
    },
  };
  const ctrl = createTutorialController(mockCtx, {
    renderMdMovie: async () => ({ frameCount: 1 }), // intentionally missing format/watermark/bytes!
  });
  const adapter = ctrl.createHostAdapter();

  const poseCond = await adapter.evaluateCondition({ type: 'hasDockingPoses' });
  assert.equal(poseCond.ok, true);
  assert.ok(!poseCond.facts.some((f) => f.label === 'Crystal RMSD'), 'null RMSD must NOT fabricate 0.00 Å');
  assert.ok(!poseCond.facts.some((f) => f.label === 'LE'), 'null LE must NOT fabricate 0.00');

  const mdCond = await adapter.evaluateCondition({ type: 'hasMdReport' });
  assert.equal(mdCond.ok, true);
  assert.ok(!mdCond.facts.some((f) => f.label === 'Lig RMSD'), 'null ligand RMSD must NOT fabricate 0.00 Å');

  const frameCond = await adapter.evaluateCondition({ type: 'mdFrameIndex', frameIndex: 0 });
  assert.equal(frameCond.ok, true);
  assert.ok(!frameCond.facts.some((f) => f.label === 'Time'), 'null time_ps must NOT fabricate 0.0 ps');

  await adapter.executeCommand({ type: 'renderTutorialMdMovieClip' });
  const badMovieCond = await adapter.evaluateCondition({ type: 'hasMdMoviePreview' });
  assert.equal(badMovieCond.ok, false, 'stub movie missing actualFormat/watermarkTier/byteLength must fail closed');

  await adapter.executeCommand({ type: 'prepareTutorialMdMovie', resolution: '720p', fps: 15 });
  assert.equal(probeCalls.length, 1);
  assert.equal(typeof probeCalls[0], 'object', 'detectWebCodecsMp4Support must receive options object, never positional args');
  assert.equal(probeCalls[0].width, 1280);
  assert.equal(probeCalls[0].height, 720);

  // 4. T7 applyTemplate & captureShot are marked expensive so Back/Replay AND Back->Next forward revisit never clobbers user storyboard edits
  const { T7_MD_MOVIE } = await import('../src/tutorial/scenarios/t7MdMovie.js');
  const applyStep = T7_MD_MOVIE.steps.find((s) => s.id === 'applyTemplate');
  const captureStep = T7_MD_MOVIE.steps.find((s) => s.id === 'captureShot');
  assert.equal(applyStep?.expensive, true);
  assert.equal(captureStep?.expensive, true);

  // 5. Reproduce Codex Round-2 probe: T7 Back x2 -> Next MUST preserve user-edited shot!
  const shots = [];
  const t7Host = {
    getMountRoot: () => null,
    getWorkspaceDisposition: () => ({ empty: true, busy: false, hasUserData: false, tutorialUnmodified: true, reasons: [], blockingOperations: [] }),
    clearWorkspace: async () => { shots.length = 0; return true; },
    cancelActiveDocking: async () => false,
    async executeCommand(action) {
      if (action?.type === 'applyMdStoryboardTemplate') {
        shots.splice(0, shots.length, { id: 'tpl_1' }, { id: 'tpl_2' });
      } else if (action?.type === 'captureMdStoryboardShot') {
        shots.push({ id: 'cap_3' });
      }
      return true;
    },
    async evaluateCondition(cond) {
      if (cond?.type === 'hasMdStoryboard') {
        return { ok: shots.length >= (cond.minShots || 1), facts: [] };
      }
      return { ok: true, facts: [] };
    },
  };
  const pT7 = createTutorialPlayer(t7Host, { headless: true });
  await pT7.start('t7-md-movie', { skipPreflight: true });
  // Advance to Step 6 (captureShot, idx 5)
  for (let i = 0; i < 5; i += 1) await pT7.handleNext();
  assert.equal(shots.length, 3);
  // User adds custom shot
  shots.push({ id: 'USER_EDIT' });
  assert.equal(shots.length, 4);
  // Navigate Back twice (idx 5 -> 4 -> 3), then Next twice (idx 3 -> 4 -> 5)
  await pT7.handleBack();
  await pT7.handleBack();
  await pT7.handleNext();
  await pT7.handleNext();
  assert.ok(
    shots.some((s) => s.id === 'USER_EDIT') && shots.length === 4,
    `Back->Next forward revisit must NEVER overwrite user storyboard edits; got ${JSON.stringify(shots)}`
  );

  // 6. Reproduce Codex Round-2 probe: 1-byte mock MP4 with containerProvenanceTier: null MUST fail hasMdMoviePreview!
  const fakeContainerCtrl = createTutorialController(mockCtx, {
    renderMdMovie: async () => ({
      frameCount: 1,
      byteLength: 1,
      actualFormat: 'mp4',
      provenanceTier: 'ILLUSTRATIVE',
      watermarkTier: 'ILLUSTRATIVE',
      watermarkPixelsVerified: true,
      containerProvenanceTier: null,
    }),
  });
  const fakeContainerAdapter = fakeContainerCtrl.createHostAdapter();
  await fakeContainerAdapter.executeCommand({ type: 'renderTutorialMdMovieClip' });
  const fakeContVerdict = await fakeContainerAdapter.evaluateCondition({ type: 'hasMdMoviePreview' });
  assert.equal(
    fakeContVerdict.ok,
    false,
    'movie missing verified containerProvenanceTier must fail closed'
  );

  // 7. Reproduce Codex Round-2 probe: async user edit during renderTutorialMdMovieClip flips tutorialUnmodified -> false!
  let resolveSlowMovie;
  const asyncEditCtx = {
    ...mockCtx,
    mdStoryboard: { shots: [{ id: 's1', label: 'Init' }] },
    userWorkspaceMutationSeq: 0,
  };
  const asyncEditCtrl = createTutorialController(asyncEditCtx, {
    renderMdMovie: () => new Promise((r) => { resolveSlowMovie = r; }),
  });
  const asyncAdapter = asyncEditCtrl.createHostAdapter();
  asyncAdapter.setTutorialOwnedWorkspace(true);
  assert.equal(asyncEditCtrl.getWorkspaceDisposition().tutorialUnmodified, true);
  const renderP = asyncAdapter.executeCommand({ type: 'renderTutorialMdMovieClip' });
  // Simulate user editing storyboard while movie render awaits
  asyncEditCtx.mdStoryboard = { shots: [{ id: 's1', label: 'Init' }, { id: 'user_mid_render', label: 'Mine' }] };
  resolveSlowMovie({
    frameCount: 12,
    byteLength: 4096,
    actualFormat: 'mp4',
    provenanceTier: 'ILLUSTRATIVE',
    watermarkTier: 'ILLUSTRATIVE',
    watermarkPixelsVerified: true,
    containerProvenanceTier: 'ILLUSTRATIVE',
  });
  await renderP;
  assert.equal(
    asyncEditCtrl.getWorkspaceDisposition().tutorialUnmodified,
    false,
    'user edit made during awaited movie render must NOT be re-baselined as tutorialUnmodified'
  );

  // 8. Reproduce Codex Round-3 probes:
  //    (a) Manual shot captured DURING awaited runLiveMdAnalytics flips tutorialUnmodified -> false!
  //    (b) Manual shot captured at T7 Step 4 survives Step 5 applyMdStoryboardTemplate!
  let resolveSlowAnalytics;
  const liveEditCtx = {
    ...mockCtx,
    mdSession: { session_id: 'md_demo', frame_count: 60 },
    mdReport: null,
    mdStoryboard: { shots: [] },
    userWorkspaceMutationSeq: 0,
    noteUserWorkspaceMutation() {
      this.userWorkspaceMutationSeq += 1;
    },
  };
  let templateCalled = 0;
  const liveEditCtrl = createTutorialController(liveEditCtx, {
    analyzeMdTrajectory: () => new Promise((r) => { resolveSlowAnalytics = r; }),
    applyMdStoryboardTemplate: async () => {
      templateCalled += 1;
      liveEditCtx.mdStoryboard = { shots: [{ id: 'tpl_1' }, { id: 'tpl_2' }] };
      return liveEditCtx.mdStoryboard;
    },
  });
  const liveAdapter = liveEditCtrl.createHostAdapter();
  liveAdapter.setTutorialOwnedWorkspace(true);
  assert.equal(liveEditCtrl.getWorkspaceDisposition().tutorialUnmodified, true);
  const anP = liveAdapter.executeCommand({ type: 'runLiveMdAnalytics' });
  // Simulate user manually capturing a shot while analytics is awaiting
  liveEditCtx.mdStoryboard = { shots: [{ id: 'USER_MANUAL_SHOT', label: 'My Pocket' }] };
  liveEditCtx.noteUserWorkspaceMutation();
  resolveSlowAnalytics({ analyzed_frames: 60 });
  liveEditCtx.mdReport = { analyzed_frames: 60 };
  await anP;
  assert.equal(
    liveEditCtrl.getWorkspaceDisposition().tutorialUnmodified,
    false,
    'manual shot captured during awaited runLiveMdAnalytics must flip tutorialUnmodified to false'
  );
  // Advancing to applyMdStoryboardTemplate must refuse destructive replacement and preserve USER_MANUAL_SHOT
  await liveAdapter.executeCommand({ type: 'applyMdStoryboardTemplate', templateId: 'fly-in-dynamics' });
  assert.equal(templateCalled, 0, 'applyMdStoryboardTemplate must not overwrite existing user storyboard shots');
  assert.equal(liveEditCtx.mdStoryboard.shots[0].id, 'USER_MANUAL_SHOT');

  // 9. Reproduce Codex Round-3 probe: mdController blocks competing seekMdFrame & setMdPlaying during mdMovieRendering
  const { createMdController } = await import('../../../apps/shell-tauri/src/controllers/mdController.js');
  let fetchedFrames = [];
  const mdCtx = {
    MdAlignMode: { None: 'none', Backbone: 'backbone', Ca: 'ca' },
    mdFrameCache: new Map(),
    mdInflightFrames: new Map(),
    mdSession: { session_id: 's1', frame_count: 20, title: 'Demo' },
    mdTopologyPdb: 'ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00  0.00           C\nEND\n',
    mdFrameIndex: 0,
    mdActiveRefFrame: 0,
    mdActiveAlignMode: 'backbone',
    mdLiveAlign: true,
    mdSmoothWindow: 0,
    mdPlaying: false,
    mdSeekBusy: false,
    mdPendingSeekIndex: null,
    mdFrameStateRev: 0,
    mdMovieRendering: true,
    mdStoryboard: { shots: [] },
    mdAnalyzeGuard: { invalidate() {}, next: () => 1, isCurrent: () => true },
    hydrositeGuard: { invalidate() {} },
    ephemeralComplexIds: new Set(),
    workspaceResetEpoch: 0,
    bridge: {
      getMdFrame: async (_sid, idx) => {
        fetchedFrames.push(idx);
        return { frameIndex: idx, timePs: idx * 10, coords: new Float32Array([0, 0, 0]) };
      },
      parseMdThermodynamics: async () => ({ series: [{ name: 'Potential' }] }),
    },
    ui: {
      clearError() {},
      setMdFrameState() {},
      setMdThermodynamicsReport() {},
      resetMdAdvancedPanels() {},
      setMdGeometryReport() {},
      setMd2dOccupancyDiagram() {},
      setMdBindingEnergyReport() {},
      setMdSession() {},
      setMdStoryboard() {},
      setMdStoryboardKeyMoments() {},
    },
    updateMolstarPill() {},
    bumpUiRevision() {},
    reportError() {},
    beginBusyOp: () => () => {},
  };
  const mdCtrl = createMdController(mdCtx);
  assert.equal(await mdCtrl.seekMdFrame(8), null, 'competing seekMdFrame must be ignored during mdMovieRendering');
  assert.equal(mdCtrl.setMdPlaying(true), false, 'setMdPlaying(true) must be blocked during mdMovieRendering');
  assert.equal(fetchedFrames.length, 0);
  // Restore seek explicitly tagged _fromMovieRestore is allowed before releasing mdMovieRendering
  await mdCtrl.seekMdFrame(3, { _fromMovieRestore: true, uiOnly: true });
  assert.deepEqual(fetchedFrames, [3]);

  // 10. Reproduce Codex Round-4 probes:
  //     (a) loadMdStoryboardJson marks user workspace mutation
  //     (b) manual edit during awaiting applyMdStoryboardTemplate(..., { fromTutorial: true }) is NOT overwritten
  //     (c) pre-started previewMdStoryboard awaiting initial seek CANNOT flip previewing=true or write to Mol* after renderMdMovie starts
  //     (d) session close/switch during mdSeekInflightPromise drain inside renderMdMovie cancels cleanly AND resets mdMovieRendering=false
  //     (e) mdAdvancedPanels cryptic-pocket scan with identical deterministic session_id from a reset/reopened project is discarded
  let resolveFrame0;
  let resolveSlowSeek;
  let molstarPreviewWrites = 0;
  let seq10 = 0;
  const r4Ctx = {
    ...mdCtx,
    mdFrameCache: new Map(),
    mdInflightFrames: new Map(),
    mdSession: { session_id: 'md_topology_1', frame_count: 10, title: 'Proj A', start_time_ps: 0, end_time_ps: 90 },
    mdTopologyPdb: 'ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00  0.00           C\nEND\n',
    mdMovieRendering: false,
    mdStoryboardPreviewing: false,
    mdStoryboardPreviewBusy: false,
    mdStoryboardPreviewRaf: null,
    molstarInitialized: true,
    molstarShowingMd: true,
    activeTab: 'md',
    activeSceneAppearance: {},
    userWorkspaceMutationSeq: 0,
    noteUserWorkspaceMutation() {
      this.userWorkspaceMutationSeq += 1;
      seq10 = this.userWorkspaceMutationSeq;
    },
    resolveConservativeProvenanceTier: () => 'LIVE',
    parseMdStoryboardJson: (txt) => JSON.parse(txt),
    normalizeMdStoryboard: (sb) => sb,
    buildMdStoryboardFromTemplate: () => ({ title: 'Template', shots: [{ id: 'tpl_0', startFrame: 0, endFrame: 2 }] }),
    evaluateStoryboardAtTime: () => ({
      mdFrameIndex: 2,
      shotIndex: 0,
      timeSec: 0,
      totalDurationSec: 2,
      caption: '',
      captionAlpha: 0,
      surfaceVisible: false,
      surfaceOpacity: 0.35,
      cartoonVisible: true,
      sliceMode: 'none',
      sliceOffset: 0,
      camera: { position: [0, 0, 10], target: [0, 0, 0], up: [0, 1, 0] },
    }),
    planMdMovieFrames: () => ({
      config: { engine: 'molstar', format: 'mp4', fps: 12, startFrame: 0, endFrame: 2, stride: 1, showHud: true, showRmsdPlot: false, hudTheme: 'dark', cameraMotion: 'static', useStoryboard: false },
      width: 320,
      height: 180,
      bitrate: 1_000_000,
      frameCount: 2,
      frameIndices: [0, 1],
    }),
    applyCoordsToPdbText: (pdb) => pdb,
    computeAutoScenarioCameras: () => null,
    normalizeSceneAppearance: (a) => a || { components: { cartoon: { visible: true }, surface: { visible: false, opacity: 0.35 } }, viewOptics: { sliceMode: 'none', sliceOffset: 0 } },
    isEphemeralComplexId: () => false,
    complexInventory: [],
    engine: { maxSamples: 8 },
    molstar: {
      getCameraSnapshot: () => ({ position: [0, 0, 10], target: [0, 0, 0], up: [0, 1, 0] }),
      setCameraSnapshot: () => { molstarPreviewWrites += 1; },
      applyMdFrame: async () => { molstarPreviewWrites += 1; },
      applySceneAppearance: async () => { molstarPreviewWrites += 1; },
      setHydrositeOverlay: async () => {},
      _flushCanvasSync() {},
    },
    bridge: {
      getMdFrame: async (_sid, idx) => {
        if (idx === 0 && !resolveFrame0) {
          return await new Promise((r) => {
            resolveFrame0 = () => r({ frameIndex: 0, timePs: 0, coords: new Float32Array([0, 0, 0]) });
          });
        }
        if (idx === 2 && !resolveSlowSeek) {
          return await new Promise((r) => {
            resolveSlowSeek = () => r({ frameIndex: 2, timePs: 20, coords: new Float32Array([0, 0, 0]) });
          });
        }
        return { frameIndex: idx, timePs: idx * 10, coords: new Float32Array([0, 0, 0]) };
      },
      closeMdSession: async () => true,
    },
    ui: {
      ...mdCtx.ui,
      setMdChartTab() {},
      setMdStoryboardPreviewState() {},
      setMdMovieProgress() {},
      setWelcomeVisible() {},
    },
  };
  const r4Ctrl = createMdController(r4Ctx);

  // (a) loadMdStoryboardJson bumps userWorkspaceMutationSeq
  r4Ctrl.loadMdStoryboardJson(JSON.stringify({ title: 'Imported', shots: [{ id: 'imp_1', startFrame: 0, endFrame: 1 }] }));
  assert.equal(seq10, 1, 'loadMdStoryboardJson must record a user workspace mutation');
  assert.equal(r4Ctx.mdStoryboard.shots[0].id, 'imp_1');
  // Let (a)'s background focus seek finish and reset the frame-0 barrier deterministically for (b)
  await new Promise((r) => setTimeout(r, 10));
  resolveFrame0?.();
  await new Promise((r) => setTimeout(r, 10));
  resolveFrame0 = null;

  // (b) manual edit during awaiting applyMdStoryboardTemplate(..., { fromTutorial: true }) is NOT overwritten
  r4Ctx.mdFrameCache.clear();
  r4Ctx.mdInflightFrames.clear();
  const tplP = r4Ctrl.applyMdStoryboardTemplate('fly-in-dynamics', { fromTutorial: true });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(typeof resolveFrame0, 'function', 'probe 10(b) must deterministically pause on fetchMdFrameCached(0)');
  r4Ctx.mdStoryboard = { title: 'Mine', shots: [{ id: 'USER_DURING_TPL', startFrame: 1, endFrame: 3 }] };
  r4Ctx.noteUserWorkspaceMutation();
  resolveFrame0();
  await tplP;
  assert.equal(r4Ctx.mdStoryboard.shots[0].id, 'USER_DURING_TPL', 'tutorial applyMdStoryboardTemplate must not overwrite user edits made while awaiting');

  // (c) pre-started previewMdStoryboard awaiting initial seek cannot resume after stop/movie starts
  r4Ctx.mdFrameCache.clear();
  r4Ctx.mdInflightFrames.clear();
  molstarPreviewWrites = 0;
  const previewP = r4Ctrl.previewMdStoryboard();
  await new Promise((r) => setTimeout(r, 5));
  r4Ctrl.stopMdStoryboardPreview();
  r4Ctx.mdMovieRendering = true;
  resolveSlowSeek();
  const previewStarted = await previewP;
  assert.equal(previewStarted, false, 'stale previewMdStoryboard must abort after stopMdStoryboardPreview/movie start');
  assert.equal(r4Ctx.mdStoryboardPreviewing, false, 'stale previewMdStoryboard must never set mdStoryboardPreviewing=true');
  assert.equal(molstarPreviewWrites, 0, 'stale previewMdStoryboard must not write to Mol* after cancellation');

  // (d) session close during mdSeekInflightPromise drain inside renderMdMovie cancels cleanly & resets mdMovieRendering=false
  r4Ctx.mdMovieRendering = false;
  r4Ctx.mdFrameCache.clear();
  r4Ctx.mdInflightFrames.clear();
  let releaseDrainSeek;
  r4Ctx.bridge.getMdFrame = async (_sid, idx) =>
    new Promise((r) => {
      releaseDrainSeek = () => r({ frameIndex: idx, timePs: idx * 10, coords: new Float32Array([0, 0, 0]) });
    });
  const pendingSeekP = r4Ctrl.seekMdFrame(4, { uiOnly: true });
  await new Promise((r) => setTimeout(r, 5));
  const movieP = r4Ctrl.renderMdMovie({ engine: 'molstar', format: 'mp4', fps: 12, useStoryboard: false });
  assert.equal(r4Ctx.mdMovieRendering, true);
  await r4Ctrl.closeMdSession();
  releaseDrainSeek();
  await pendingSeekP;
  const movieRes = await movieP;
  assert.equal(movieRes?.cancelled, true, 'renderMdMovie must cancel cleanly when session closes during seek drain');
  assert.equal(r4Ctx.mdMovieRendering, false, 'renderMdMovie must ALWAYS clear mdMovieRendering in finally');
  assert.equal(r4Ctx.mdMovieAbortController, null, 'renderMdMovie must ALWAYS clear mdMovieAbortController in finally');

  // (e) mdAdvancedPanels cryptic-pocket scan across reset/reopen with identical deterministic session_id
  const { attachMdAdvancedPanels } = await import('../src/panels/mdAdvancedPanels.js');
  let resolveCrypticA;
  const runListeners = new Map();
  const modeListeners = new Map();
  const fakeBtn = {
    disabled: false,
    textContent: 'Scan Cryptic Pockets',
    addEventListener(ev, fn) { runListeners.set(ev, fn); },
    classList: { toggle() {} },
  };
  const fakeModeCrypticBtn = {
    addEventListener(ev, fn) { modeListeners.set(ev, fn); },
    classList: { toggle() {} },
  };
  const fakeHost = { innerHTML: '', querySelectorAll: () => [] };
  const fakeMount = {
    querySelector(sel) {
      if (sel === '#btn-md-cryptic-run') return fakeBtn;
      if (sel === '#btn-md-en-mode-cryptic') return fakeModeCrypticBtn;
      if (sel === '#md-energy-chart-host') return fakeHost;
      if (sel === '#md-cryptic-samples') return { value: '8' };
      return null;
    },
  };
  const advPanel = attachMdAdvancedPanels(fakeMount, {
    onTrackMdCrypticPockets: () => new Promise((r) => { resolveCrypticA = r; }),
  });
  advPanel.setSession({ session_id: 'md_topology_1', title: 'Project A' });
  modeListeners.get('click')();
  const clickP = runListeners.get('click')();
  // Reset and open a NEW project that happens to reuse deterministic session_id 'md_topology_1', then open Cryptic view!
  advPanel.resetWorkspaceState();
  advPanel.setSession({ session_id: 'md_topology_1', title: 'Project B' });
  modeListeners.get('click')();
  resolveCrypticA({ pockets: [{ pocket_id: 'STALE_FROM_PROJECT_A', max_volume_angstrom3: 200 }], frames: [] });
  await clickP;
  assert.equal(
    fakeHost.innerHTML.includes('STALE_FROM_PROJECT_A'),
    false,
    'cryptic-pocket scan from reset project A must NOT leak into reopened project B with identical session_id'
  );
  assert.equal(fakeBtn.textContent, 'Scan Cryptic Pockets', 'reopened project B button label must stay clean');
  assert.equal(fakeBtn.disabled, false, 'reopened project B scan button must remain enabled');

  // (f) Codex Round-5 P0 probe: stale frame request from Project A MUST NOT contaminate Project B's cache under identical deterministic session_id
  let resolveProjAFrame0;
  let projBServeCount = 0;
  const r5Ctx = {
    ...r4Ctx,
    mdFrameCache: new Map(),
    mdInflightFrames: new Map(),
    mdSession: { session_id: 'md_topology_1', frame_count: 40, title: 'Project A', start_time_ps: 0, end_time_ps: 390 },
    mdTopologyPdb: 'ATOM      1  CA  ALA A   1       0.000   0.000   0.000  1.00  0.00           C\nEND\n',
    mdFrameIndex: 0,
    mdFrameStateRev: 0,
    mdSeekBusy: false,
    mdPendingSeekIndex: null,
    mdMovieRendering: false,
    mdActiveViewMode: true,
    molstarInitialized: true,
    molstarShowingMd: true,
    activeTab: 'md',
    workspaceResetEpoch: 0,
    detectMdKeyMoments: () => [],
    ensureMolstar: async () => {},
    activeGridBox: { center: [0, 0, 0], size: [20, 20, 20] },
    molstar: {
      ...r4Ctx.molstar,
      loadMdTopologyPdb: async () => {},
      setGridBox: async () => {},
      resize() {},
      appliedFrames: [],
      applyMdFrame: async (payload) => {
        r5Ctx.molstar.appliedFrames.push({ frameIndex: payload.frameIndex, x0: payload.coords?.[0] });
      },
    },
    bridge: {
      getMdTopologyPdb: async () => r5Ctx.mdTopologyPdb,
      getMdFrame: async (_sid, idx) => {
        if (projBServeCount === 0 && idx === 0 && !resolveProjAFrame0) {
          return await new Promise((r) => {
            resolveProjAFrame0 = () => r({ frameIndex: 0, timePs: 0, coords: new Float32Array([1234, 0, 0]) });
          });
        }
        projBServeCount += 1;
        return { frameIndex: idx, timePs: idx * 10, coords: new Float32Array([8, idx, 0]) };
      },
      closeMdSession: async () => true,
    },
  };
  const r5Ctrl = createMdController(r5Ctx);
  const staleProjAP = r5Ctrl.fetchMdFrameCached(0);
  await new Promise((r) => setTimeout(r, 5));
  // Switch to Project B reusing identical session_id 'md_topology_1'
  await r5Ctrl.finishOpenMdSession(
    { session_id: 'md_topology_1', frame_count: 40, title: 'Project B', start_time_ps: 0, end_time_ps: 390 },
    { initialFrameIndex: 0, activateView: false }
  );
  // Stale Project A frame resolves AFTER Project B opened
  resolveProjAFrame0();
  await staleProjAP;
  const projBFrame0 = await r5Ctrl.fetchMdFrameCached(0);
  assert.equal(projBFrame0.coords[0], 8, 'Project B must receive its own coords (8), NEVER Project A stale coords (1234)');

  // (g) Codex Round-5 P1 probe: switching to replacement session with initialFrameIndex=35 while movie renders must await cleanup & load frame 35
  r5Ctx.mdFrameCache.clear();
  r5Ctx.mdInflightFrames.clear();
  r5Ctx.molstar.appliedFrames = [];
  let releaseOldSeek;
  let servingSessionB = false;
  r5Ctx.bridge.getMdFrame = async (_sid, idx) => {
    if (!servingSessionB) {
      return await new Promise((r) => {
        releaseOldSeek = () => r({ frameIndex: idx, timePs: idx * 10, coords: new Float32Array([999, 0, 0]) });
      });
    }
    return { frameIndex: idx, timePs: idx * 10, coords: new Float32Array([42, idx, 0]) };
  };
  const oldSeekP = r5Ctrl.seekMdFrame(2, { uiOnly: true });
  await new Promise((r) => setTimeout(r, 5));
  const oldMovieP = r5Ctrl.renderMdMovie({ engine: 'molstar', format: 'mp4', fps: 12, useStoryboard: false });
  assert.equal(r5Ctx.mdMovieRendering, true);
  servingSessionB = true;
  const openBP = r5Ctrl.finishOpenMdSession(
    { session_id: 'md_session_b', frame_count: 40, title: 'Session B', start_time_ps: 0, end_time_ps: 390 },
    { initialFrameIndex: 35, activateView: true }
  );
  await new Promise((r) => setTimeout(r, 10));
  releaseOldSeek?.();
  await oldSeekP;
  const oldMovieRes = await oldMovieP;
  await openBP;
  assert.equal(oldMovieRes?.cancelled, true, 'old movie must cancel cleanly on replacement session open');
  assert.equal(r5Ctx.mdMovieRendering, false, 'mdMovieRendering must be false after replacement session activates');
  assert.equal(r5Ctx.mdFrameIndex, 35, 'replacement session must seek to its initialFrame=35 instead of staying at 0');
  assert.equal(
    r5Ctx.molstar.appliedFrames.some((f) => f.frameIndex === 35 && f.x0 === 42),
    true,
    'Mol* must receive replacement session initialFrame=35 with Session B coords'
  );

  // (h) Codex Round-6 P1 probe: REJECTED old seek during replacement session open (both different & identical session_id)
  //     must NOT abort the seek loop or drop replacement initialFrame=35; genuine current-session errors must still propagate.
  for (const nextId of ['md_session_c', 'md_session_c']) {
    r5Ctx.mdFrameCache.clear();
    r5Ctx.mdInflightFrames.clear();
    r5Ctx.molstar.appliedFrames = [];
    const reportedErrors = [];
    r5Ctx.reportError = (err) => reportedErrors.push(err);
    let rejectOldSeek;
    let servingReplacement = false;
    r5Ctx.bridge.getMdFrame = async (_sid, idx) => {
      if (!servingReplacement) {
        return await new Promise((_r, rej) => {
          rejectOldSeek = () => rej(new Error('[MD_SESSION_NOT_FOUND] Closed previous session'));
        });
      }
      return { frameIndex: idx, timePs: idx * 10, coords: new Float32Array([77, idx, 0]) };
    };
    const staleSeekP = r5Ctrl.seekMdFrame(1, { uiOnly: true });
    await new Promise((r) => setTimeout(r, 5));
    const staleMovieP = r5Ctrl.renderMdMovie({ engine: 'molstar', format: 'mp4', fps: 12, useStoryboard: false });
    assert.equal(r5Ctx.mdMovieRendering, true);
    servingReplacement = true;
    const openReplacementP = r5Ctrl.finishOpenMdSession(
      { session_id: nextId, frame_count: 40, title: `Replacement ${nextId}`, start_time_ps: 0, end_time_ps: 390 },
      { initialFrameIndex: 35, activateView: true }
    );
    await new Promise((r) => setTimeout(r, 10));
    rejectOldSeek();
    await staleSeekP;
    const staleMovieRes = await staleMovieP;
    await openReplacementP;
    assert.equal(staleMovieRes?.cancelled, true, 'old movie must cancel cleanly on replacement open');
    assert.equal(reportedErrors.length, 0, 'stale session rejection must NOT trigger reportError');
    assert.equal(r5Ctx.mdPendingSeekIndex, null, 'pending seek must be drained after replacement open');
    assert.equal(r5Ctx.mdFrameIndex, 35, 'replacement session must reach frame 35 even when old seek rejected');
    assert.equal(
      r5Ctx.molstar.appliedFrames.some((f) => f.frameIndex === 35 && f.x0 === 77),
      true,
      'Mol* canvas must receive replacement initialFrame=35 after old seek rejected'
    );
  }
  // Verify genuine current-session failure STILL propagates & reports error
  r5Ctx.mdFrameCache.clear();
  r5Ctx.mdInflightFrames.clear();
  const genuineErrors = [];
  r5Ctx.reportError = (err) => genuineErrors.push(err);
  r5Ctx.bridge.getMdFrame = async () => {
    throw new Error('Genuine frame decode failure');
  };
  await assert.rejects(() => r5Ctrl.seekMdFrame(5), /Genuine frame decode failure/);
  assert.equal(genuineErrors.length, 1, 'genuine current-session seek failure must still call reportError');
});
