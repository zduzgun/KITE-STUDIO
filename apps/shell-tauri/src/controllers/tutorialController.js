// SPDX-License-Identifier: Apache-2.0
// Orchestrates lazy-loaded Guided Virtual-Cursor Tutorials over KITE Studio's real controllers.
// Dynamically imports `@kite-studio/ui/tutorial` only when a user launches a tour so the eager
// bundle stays untouched.

import { buildCuratedTriageShowcaseStudy } from '@kite-studio/ui';

const BUILTIN_IDS = new Set(['2HYY', '3HTB', '4DFR']);

// Curated ABL1 reference experimental pKi panel matching the 4-ligand showcase IDs
// (evaluated LIVE via Rust `evaluateAffinityBenchmark` in T4 Step 9).
const T4_TUTORIAL_EXPERIMENTAL_CSV = [
  'compound_id,pKi',
  'DEMO_STI_01,8.96',
  'DEMO_NIL_02,8.52',
  'DEMO_DAS_03,7.60',
  'DEMO_DEC_04,5.40',
].join('\n');

export function createTutorialController($c, actions = {}) {
  let activePlayer = null;
  let dockingBusy = false;
  let lastAffinityValidation = null;
  let lastScriptReport = null;

  const callAction = (name) => actions[name] || $c[name];

  function closeTutorialModals() {
    $c.ui?.closeDockingTableModal?.();
    $c.ui?.closeMethodsWriterModal?.();
    $c.ui?.closePublicationFigureModal?.();
    $c.ui?.closeMdPubStudioModal?.();
    const projModal = document.querySelector('#project-audit-modal');
    if (projModal && projModal.style.display !== 'none') {
      document.querySelector('#btn-close-project-modal')?.click?.();
    }
  }

  function bytesToBase64(u8) {
    if (typeof $c.uint8ArrayToBase64 === 'function') {
      return $c.uint8ArrayToBase64(u8);
    }
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < u8.length; i += chunk) {
      bin += String.fromCharCode(...u8.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  function getWorkspaceDisposition() {
    const reasons = [];
    const blockingOperations = [];

    if ($c.mdMovieRendering) {
      blockingOperations.push('MD movie rendering in progress');
    }
    if (dockingBusy) {
      blockingOperations.push('Docking calculation in progress');
    }

    const activeComplex = $c.activeComplex;
    const isWelcomeHidden = typeof $c.ui?.isWelcomeVisible === 'function' ? !$c.ui.isWelcomeVisible() : Boolean(activeComplex);
    if (activeComplex && isWelcomeHidden) {
      if (!BUILTIN_IDS.has(String(activeComplex).toUpperCase())) {
        reasons.push(`Imported receptor: ${activeComplex}`);
      } else if ($c.activeDockingResult || $c.activeMeasurements?.length || $c.activeResidueLabels?.length) {
        reasons.push(`Active session on ${activeComplex}`);
      }
    }
    if (Array.isArray($c.ligandLibrary) && $c.ligandLibrary.length > 0) {
      reasons.push(`Ligand library (${$c.ligandLibrary.length} compound(s))`);
    }
    if ($c.activeDockingResult) {
      reasons.push(`Docking run (${$c.activeDockingResult.poses?.length || 0} pose(s))`);
    }
    if ($c.activeBatchReport) {
      reasons.push(`Batch screening report (${$c.activeBatchReport.total_ligands || 0} ligand(s))`);
    }
    if ($c.activeMultiProteinReport) {
      reasons.push('Multi-protein selectivity matrix');
    }
    if ($c.mdSession) {
      reasons.push(`MD trajectory session (${$c.mdSession.frame_count || 0} frame(s))`);
    }
    if (Array.isArray($c.mdStoryboardShots) && $c.mdStoryboardShots.length > 0) {
      reasons.push(`MD storyboard (${$c.mdStoryboardShots.length} shot(s))`);
    }

    return {
      empty: reasons.length === 0 && blockingOperations.length === 0,
      busy: blockingOperations.length > 0,
      hasUserData: reasons.length > 0,
      blockingOperations,
      reasons,
    };
  }

  function createHostAdapter() {
    return {
      getMountRoot() {
        return actions.mount || $c.mount || document.getElementById('app') || document.body;
      },
      getWorkspaceDisposition,
      async saveCurrentProject() {
        const res = await callAction('saveProject')?.();
        return Boolean(res && !res.cancelled);
      },
      async clearWorkspace() {
        const ok = await callAction('clearWorkspace')?.();
        return ok;
      },
      async cancelActiveDocking() {
        try {
          return await $c.bridge?.cancelDockingJob?.();
        } catch {
          return false;
        }
      },
      async executeCommand(action, { signal } = {}) {
        if (!action || action.type === 'noop') return null;
        if (signal?.aborted) return null;

        switch (action.type) {
          case 'loadComplex': {
            await $c.selectComplex(action.complexId);
            return true;
          }
          case 'loadComplexForDocking': {
            await $c.selectComplex(action.complexId);
            await $c.switchTab('docking');
            return true;
          }
          case 'switchTab': {
            await $c.switchTab(action.tab);
            return true;
          }
          case 'setAnalyzeSection': {
            $c.ui?.setAnalyzeSection?.(action.section || 'view');
            return true;
          }
          case 'focusLigand': {
            await $c.focusLigand?.();
            return true;
          }
          case 'openContactsAndRefresh': {
            await $c.switchTab('analyze');
            $c.ui?.setAnalyzeSection?.('contacts');
            await $c.refreshInteractions?.();
            await $c.refreshDiagram2d?.();
            return true;
          }
          case 'setSurfaceMode': {
            const nextMode = action.mode || 'ses';
            const nextApp = {
              ...$c.activeSceneAppearance,
              surfaceMode: nextMode,
              components: {
                ...$c.activeSceneAppearance?.components,
                surface: {
                  ...$c.activeSceneAppearance?.components?.surface,
                  visible: nextMode !== 'off',
                },
              },
            };
            await $c.updateSceneAppearance?.(nextApp);
            return true;
          }
          case 'openStudioPreview': {
            await $c.switchTab('studio');
            if (action.preset) {
              await $c.selectPreset?.(action.preset);
            }
            return true;
          }
          case 'inspectPrep': {
            await callAction('refreshReceptorPrep')?.();
            if (action.expandCard) {
              const prepCard = document.querySelector('#card-dock-prep');
              const toggleBtn = document.querySelector('#btn-prep-details-toggle');
              if (prepCard?.dataset?.prepCollapsed === '1' && toggleBtn) {
                toggleBtn.click();
              }
            }
            return true;
          }
          case 'autoGridBox': {
            await callAction('runAutoBox')?.(Number(action.padding ?? 4.0));
            return true;
          }
          case 'configureTutorialVina': {
            const exh = Number(action.exhaustiveness ?? 4);
            const topN = Number(action.topN ?? 5);
            const seed = Number(action.seed ?? 42);
            $c.ui?.setDockingConfig?.({
              pipeline: 'vina',
              scoring: 'vina',
              exhaustiveness: exh,
              num_modes: topN,
              seed,
            });
            // Ensure benchmark scope pill recomputes on live DOM inputs
            const exhInput = document.querySelector('#dock-exhaustiveness-input');
            if (exhInput) {
              exhInput.value = String(exh);
              exhInput.dispatchEvent(new Event('change', { bubbles: true }));
            }
            const seedInput = document.querySelector('#dock-seed-input');
            if (seedInput) {
              seedInput.value = String(seed);
              seedInput.dispatchEvent(new Event('change', { bubbles: true }));
            }
            return true;
          }
          case 'runLiveVinaDocking': {
            dockingBusy = true;
            try {
              const runFn = callAction('runDocking');
              if (typeof runFn !== 'function') {
                throw new Error('Docking handler unavailable');
              }
              const res = await runFn({
                complex_id: action.complexId || $c.activeComplex,
                pipeline: 'vina',
                scoring: 'vina',
                exhaustiveness: Number(action.exhaustiveness ?? 4),
                num_modes: Number(action.topN ?? 5),
                seed: Number(action.seed ?? 42),
              });
              if (!res) {
                throw new Error('Docking cancelled');
              }
              return res;
            } finally {
              dockingBusy = false;
            }
          }
          case 'selectDockingPose': {
            await callAction('selectPose')?.(Number(action.poseId ?? 1));
            return true;
          }
          case 'setCrystalOverlay': {
            await callAction('setCrystalOverlayVisible')?.(Boolean(action.visible));
            return true;
          }
          case 'togglePrepAtomInspector': {
            const drawer = document.querySelector('#prep-atom-inspector-drawer');
            if (drawer) drawer.open = Boolean(action.open ?? true);
            return true;
          }
          case 'openDetails': {
            const node = action.selector ? document.querySelector(action.selector) : null;
            if (node && node.tagName === 'DETAILS') {
              node.open = Boolean(action.open ?? true);
            }
            return true;
          }
          case 'setProtonationMode': {
            const sel = document.querySelector('#prep-protonation-mode');
            const details = document.querySelector('#prep-advanced-details');
            if (details) details.open = true;
            if (sel && action.mode) {
              sel.value = String(action.mode);
              sel.dispatchEvent(new Event('change', { bubbles: true }));
            }
            await callAction('refreshReceptorPrep')?.();
            return true;
          }
          case 'seedCuratedTriageShowcase': {
            const { batchReport, triageMap } = buildCuratedTriageShowcaseStudy();
            $c.activeBatchReport = batchReport;
            $c.activeBatchId = batchReport.batch_id;
            await $c.switchTab('docking');
            $c.ui?.setDockWorkflowMode?.('batch');
            $c.ui?.setBatchScreeningMode?.('single');
            const batchCard = document.querySelector('#card-dock-batch');
            if (batchCard) batchCard.hidden = false;
            $c.ui?.setHitTriageSnapshot?.(triageMap);
            $c.ui?.setBatchReport?.(batchReport, batchReport.results?.[0]?.ligand_id ?? null);
            return true;
          }
          case 'setBatchTriageFilter': {
            const filt = String(action.filter || 'all').toLowerCase();
            const btn = document.querySelector(`#btn-triage-filter-${filt}`);
            btn?.click?.();
            return true;
          }
          case 'openDockingTableModal': {
            closeTutorialModals();
            $c.ui?.openDockingTableModal?.(action.source || 'batch');
            return true;
          }
          case 'openMethodsWriter': {
            closeTutorialModals();
            $c.ui?.openMethodsWriterModal?.();
            return true;
          }
          case 'openPublicationFigure': {
            closeTutorialModals();
            $c.ui?.openPublicationFigureModal?.();
            return true;
          }
          case 'openProjectAudit': {
            closeTutorialModals();
            await $c.refreshProjectAudit?.();
            document.querySelector('#btn-project-audit')?.click?.();
            return true;
          }
          case 'closeModals': {
            closeTutorialModals();
            return true;
          }
          case 'runLiveTutorialAffinityBenchmark': {
            const expArea = document.querySelector('#aff5-exp-textarea');
            if (expArea) {
              expArea.value = T4_TUTORIAL_EXPERIMENTAL_CSV;
              expArea.dispatchEvent(new Event('input', { bubbles: true }));
            }
            const sourceRows = Array.isArray($c.activeBatchReport?.results)
              ? $c.activeBatchReport.results
              : buildCuratedTriageShowcaseStudy().batchReport.results;
            const predictedEntries = sourceRows.map((r) => ({
              compound_id: r.ligand_id,
              ligand_id: r.ligand_id,
              native_score_kcal: Number(r.best_affinity_kcal),
              source_engine: r.best_source_engine || 'vina',
            }));
            const evalFn = callAction('evaluateTab5Benchmark');
            if (typeof evalFn !== 'function') {
              throw new Error('Tab 5 benchmark evaluator unavailable');
            }
            lastAffinityValidation = await evalFn({
              batch_id: null,
              experimental_csv: T4_TUTORIAL_EXPERIMENTAL_CSV,
              active_cutoff_pk: 7.0,
              predicted_entries: predictedEntries,
            });
            return lastAffinityValidation;
          }
          case 'openScriptConsole': {
            closeTutorialModals();
            $c.ui?.openScriptConsole?.();
            return true;
          }
          case 'closeScriptConsole': {
            $c.ui?.closeScriptConsole?.();
            return true;
          }
          case 'runKiteScript': {
            $c.ui?.openScriptConsole?.();
            const scriptText = String(action.script || '').trim();
            const inp = document.querySelector('#script-console-input');
            if (inp) inp.value = scriptText;
            lastScriptReport = await $c.ui?.runKiteScript?.(scriptText);
            return lastScriptReport;
          }
          case 'loadBundledMdDemo': {
            const [groRes, xtcRes] = await Promise.all([
              fetch('./samples/md/pocket_demo.gro'),
              fetch('./samples/md/pocket_demo.xtc'),
            ]);
            if (!groRes.ok || !xtcRes.ok) {
              throw new Error(
                `Failed to load bundled MD demo fixture (gro=${groRes.status}, xtc=${xtcRes.status})`
              );
            }
            const [groText, xtcBuf] = await Promise.all([groRes.text(), xtcRes.arrayBuffer()]);
            const xtcBytes = new Uint8Array(xtcBuf);
            const uploadFn = callAction('uploadMdSession');
            if (typeof uploadFn !== 'function') {
              throw new Error('MD session uploader unavailable');
            }
            await $c.switchTab('md');
            const summary = await uploadFn({
              topology_filename: 'pocket_demo.gro',
              topology_content: groText,
              trajectory_filename: 'pocket_demo.xtc',
              trajectory_base64: bytesToBase64(xtcBytes),
              trajectory_bytes: xtcBytes,
              strip_solvent: true,
              ligand_res: 'JZ4',
            });
            return summary;
          }
          case 'runLiveMdAnalytics': {
            const analyzeFn = callAction('analyzeMdTrajectory');
            if (typeof analyzeFn !== 'function') {
              throw new Error('MD analytics runner unavailable');
            }
            const report = await analyzeFn({
              align_mode: 'backbone',
              reference_frame: 0,
              stride: 1,
              start_frame: 0,
              hbond_cutoff_angstrom: 3.5,
              metal_cutoff_angstrom: 2.8,
              compute_sasa: true,
              sasa_max_samples: 20,
              compute_advanced_dynamics: true,
              cluster_cutoff_angstrom: 1.0,
              fel_temperature_k: 300.0,
            });
            return report;
          }
          case 'seekMdDemoFrame': {
            const seekFn = callAction('seekMdFrame');
            if (typeof seekFn === 'function') {
              await seekFn(Number(action.frameIndex ?? 0));
            }
            return true;
          }
          case 'selectMdChartTab': {
            const chart = String(action.chart || 'rmsd');
            const btn = document.querySelector(`[data-md-chart="${chart}"]`);
            btn?.click?.();
            return true;
          }
          case 'toggleMdRmsf3d': {
            const fn = callAction('setMdRmsfHeatmap');
            if (typeof fn === 'function') {
              await fn(Boolean(action.enabled));
            }
            return true;
          }
          case 'openMdPubStudio': {
            closeTutorialModals();
            $c.ui?.openMdPubStudioModal?.();
            return true;
          }
          case 'restoreCheckpoint': {
            closeTutorialModals();
            const cp = action.checkpoint || {};
            if (cp.complexId && $c.activeComplex !== cp.complexId) {
              await $c.selectComplex(cp.complexId);
            }
            if (cp.tab) {
              await $c.switchTab(cp.tab);
            }
            if (cp.analyzeSection) {
              $c.ui?.setAnalyzeSection?.(cp.analyzeSection);
            }
            if (cp.surfaceMode) {
              await this.executeCommand({ type: 'setSurfaceMode', mode: cp.surfaceMode });
            }
            if (cp.protonationMode) {
              await this.executeCommand({ type: 'setProtonationMode', mode: cp.protonationMode });
            }
            if (cp.showcaseBatch && !$c.activeBatchReport) {
              await this.executeCommand({ type: 'seedCuratedTriageShowcase' });
            }
            if (cp.triageFilter) {
              await this.executeCommand({ type: 'setBatchTriageFilter', filter: cp.triageFilter });
            }
            if (cp.scriptOpen === true) {
              $c.ui?.openScriptConsole?.();
            } else if (cp.scriptOpen === false) {
              $c.ui?.closeScriptConsole?.();
            }
            return true;
          }
          default:
            throw new Error(`Unsupported tutorial command: ${action.type}`);
        }
      },
      async evaluateCondition(cond) {
        if (!cond) return true;
        switch (cond.type) {
          case 'complexLoaded':
            return String($c.activeComplex || '').toUpperCase() === String(cond.complexId || '').toUpperCase();
          case 'tabActive':
            return $c.activeTab === cond.tab;
          case 'hasInteractions':
            return Array.isArray($c.activeInteractions) && $c.activeInteractions.length > 0;
          case 'hasGridBox':
            return Array.isArray($c.activeGridBox?.size) && Number($c.activeGridBox.size[0]) > 1;
          case 'benchmarkScopeOutOfScope': {
            const pill = document.querySelector('#prep-audit-benchmark-pill');
            if (pill?.dataset?.benchmarkScope) {
              return pill.dataset.benchmarkScope === 'out_of_scope';
            }
            const exhVal = Number(document.querySelector('#dock-exhaustiveness-input')?.value ?? 8);
            return exhVal < 8;
          }
          case 'hasDockingPoses':
            return Array.isArray($c.activeDockingResult?.poses) && $c.activeDockingResult.poses.length > 0;
          case 'crystalOverlayVisible':
            return Boolean($c.showCrystalOverlay);
          case 'hasPoseTrust':
            return Boolean($c.activeDockingResult?.poses?.[0]?.pose_trust);
          case 'protonationMode': {
            const sel = document.querySelector('#prep-protonation-mode');
            return !sel || sel.value === String(cond.mode || '');
          }
          case 'hasBatchReport':
            return Array.isArray($c.activeBatchReport?.results) && $c.activeBatchReport.results.length > 0;
          case 'hasAffinityValidation':
            return Boolean(lastAffinityValidation && Number(lastAffinityValidation.matched_count || 0) > 0);
          case 'hasScriptOutput':
            return Boolean(lastScriptReport && Array.isArray(lastScriptReport.lines) && lastScriptReport.lines.length > 0);
          case 'hasMdSession':
            return Boolean($c.mdSession && Number($c.mdSession.frame_count || 0) > 0);
          case 'hasMdReport':
            return Boolean($c.mdReport && Number($c.mdReport.analyzed_frames || 0) > 0);
          default:
            return true;
        }
      },
    };
  }

  async function ensurePlayer() {
    if (activePlayer) return activePlayer;
    const [mod] = await Promise.all([
      import('@kite-studio/ui/tutorial'),
      import('@kite-studio/ui/tutorial.css').catch(() => null),
    ]);
    activePlayer = mod.createTutorialPlayer(createHostAdapter());
    return activePlayer;
  }

  async function startTutorial(scenarioId, opts = {}) {
    const player = await ensurePlayer();
    return player.start(scenarioId, opts);
  }

  async function stopTutorial(opts = {}) {
    if (!activePlayer) return;
    await activePlayer.exitTutorial(opts);
  }

  const ALLOWLISTED_TOURS = Object.freeze({
    t0: 't0-quick-tour',
    't0-quick-tour': 't0-quick-tour',
    t1: 't1-live-docking',
    't1-live-docking': 't1-live-docking',
    t2: 't2-ph74-chemistry',
    't2-ph74-chemistry': 't2-ph74-chemistry',
    t3: 't3-publication-figure',
    't3-publication-figure': 't3-publication-figure',
    t4: 't4-virtual-screening',
    't4-virtual-screening': 't4-virtual-screening',
    t5: 't5-md-trajectory',
    't5-md-trajectory': 't5-md-trajectory',
    t6: 't6-reproducible-science',
    't6-reproducible-science': 't6-reproducible-science',
  });

  async function maybeAutoStartFromUrl() {
    try {
      const params = new URLSearchParams(globalThis.window?.location?.search || '');
      const raw = String(params.get('tour') || '').trim().toLowerCase();
      const allowedId = ALLOWLISTED_TOURS[raw] || null;
      if (!allowedId) return null;
      return await startTutorial(allowedId, { skipPreflight: true });
    } catch {
      return null;
    }
  }

  return {
    startTutorial,
    stopTutorial,
    getWorkspaceDisposition,
    maybeAutoStartFromUrl,
  };
}
