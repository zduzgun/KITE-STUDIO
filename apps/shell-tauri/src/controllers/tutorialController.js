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

function sleepAbortable(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted || ms <= 0) return resolve();
    const timer = setTimeout(() => {
      signal?.removeEventListener?.('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    signal?.addEventListener?.('abort', onAbort, { once: true });
  });
}

function isFiniteNum(v) {
  return v !== null && v !== undefined && v !== '' && typeof v !== 'boolean' && Number.isFinite(Number(v));
}

function fmtNum(v, digits = 2) {
  return isFiniteNum(v) ? Number(v).toFixed(digits) : '—';
}

function isElementVisible(el) {
  if (!el || el.hidden) return false;
  const disp = el.style?.display;
  if (disp === 'none') return false;
  return true;
}

function qs(sel) {
  return typeof document !== 'undefined' && typeof document.querySelector === 'function'
    ? document.querySelector(sel)
    : null;
}

function formatFailureToken(evt) {
  const sc = String(evt?.scenarioId || 'TOUR')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .toUpperCase()
    .slice(0, 20);
  const kind = String(evt?.kind || 'ERROR')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .toUpperCase()
    .slice(0, 24);
  const code = `TOUR_${sc}_${kind}`.replace(/_+/g, '_').slice(0, 64);
  return /^[A-Z0-9_]{3,64}$/.test(code) ? code : 'TOUR_STEP_ERROR';
}

export function createTutorialController($c, actions = {}) {
  let activePlayer = null;
  let playerInitPromise = null;
  let tutorialModRef = null;
  let dockingBusy = false;
  let mdMovieBusy = false;
  let lastTutorialFingerprint = null;
  let lastAffinityValidation = null;
  let lastScriptReport = null;
  let lastMdMovieResult = null;
  let lastMdChartTab = 'rmsd';
  let lastScriptConsoleOpen = false;
  let lastMdMovieExpanded = false;
  let lastOpenModal = null;
  let lastTutorialFailureCode = null;
  let lastMdMovieProbe = null;

  function computeWorkspaceFingerprint() {
    const inv = Array.isArray($c.complexInventory)
      ? $c.complexInventory
          .map((c) => String(c?.id || c || '').trim().toUpperCase())
          .filter(Boolean)
          .sort()
      : [];
    const ligs = Array.isArray($c.ligandLibrary)
      ? $c.ligandLibrary
          .map((l) => String(l?.ligand_id || l?.id || l?.name || '').trim())
          .sort()
      : [];
    const gridBoxes =
      $c.receptorGridBoxes && typeof $c.receptorGridBoxes.entries === 'function'
        ? Array.from($c.receptorGridBoxes.entries())
            .map(([k, v]) => [
              String(k).toUpperCase(),
              Array.isArray(v?.center) ? v.center.map((n) => Number(n).toFixed(3)) : null,
              Array.isArray(v?.size) ? v.size.map((n) => Number(n).toFixed(3)) : null,
            ])
            .sort((a, b) => a[0].localeCompare(b[0]))
        : [];
    const tab5Val =
      $c.ui?.getTab5State?.()?.lastValidationReport ||
      $c.activeAffinityValidation ||
      $c.tab5LastValidationReport ||
      null;
    const triageSnap = $c.ui?.getHitTriageSnapshot?.();
    const triageEntries =
      triageSnap && typeof triageSnap === 'object'
        ? Object.keys(triageSnap)
            .sort()
            .map((k) => [k, triageSnap[k]])
        : [];
    const rawSbShots = Array.isArray($c.mdStoryboard?.shots)
      ? $c.mdStoryboard.shots
      : Array.isArray($c.mdStoryboardShots)
        ? $c.mdStoryboardShots
        : [];
    const storyboard = rawSbShots.map((s) => {
      if (!s || typeof s !== 'object') return s;
      const { thumbnail: _omitThumb, ...rest } = s;
      return rest;
    });
    const safeCloneList = (list) => (Array.isArray(list) ? list : []);
    return JSON.stringify({
      inv,
      activeComplex: $c.activeComplex ? String($c.activeComplex).toUpperCase() : null,
      ligs,
      gridBoxes,
      customGrid:
        $c.activeGridBox?.box_mode === 'custom'
          ? { center: $c.activeGridBox.center, size: $c.activeGridBox.size }
          : null,
      dock: $c.activeDockingResult
        ? {
            run_id: $c.activeDockingResult.run_id ?? null,
            complex_id: $c.activeDockingResult.complex_id ?? null,
            ligand_id: $c.activeDockingResult.ligand_id ?? null,
            poses: $c.activeDockingResult.poses?.length || 0,
            prov: $c.activeDockingResult.provenance_tier || null,
          }
        : null,
      batch: $c.activeBatchReport
        ? {
            batch_id: $c.activeBatchReport.batch_id ?? null,
            total: $c.activeBatchReport.total_ligands ?? 0,
            mode: $c.activeBatchReport.engine_mode ?? null,
            prov: $c.activeBatchReport.provenance_tier || null,
          }
        : null,
      multi: $c.activeMultiProteinReport
        ? { id: $c.activeMultiProteinReport.matrix_id ?? true }
        : null,
      aff: tab5Val || null,
      triage: triageEntries,
      md: $c.mdSession
        ? {
            id: $c.mdSession.session_id ?? null,
            frames: $c.mdSession.frame_count ?? 0,
            prov: $c.mdSession.provenance_tier || null,
          }
        : null,
      mdRep: $c.mdReport
        ? {
            rev: $c.mdReport.report_revision ?? null,
            frames: $c.mdReport.analyzed_frames ?? 0,
            prov: $c.mdReport.provenance_tier || null,
          }
        : null,
      mdGeom: $c.mdGeometryReport
        ? { kind: $c.mdGeometryReport.kind ?? null, label: $c.mdGeometryReport.label ?? null }
        : null,
      mdDg: $c.mdBindingEnergyReport
        ? {
            engine: $c.mdBindingEnergyReport.engine ?? null,
            samples: $c.mdBindingEnergyReport.samples?.length || $c.mdBindingEnergyReport.sample_count || 0,
          }
        : null,
      mdThermo: Boolean($c.mdThermodynamicsReport),
      mdCmp: Boolean($c.mdComparisonReport),
      storyboard,
      meas: safeCloneList($c.activeMeasurements),
      labels: safeCloneList($c.activeResidueLabels),
      pinned: safeCloneList($c.activeResidueLabelConfig?.pinnedKeys),
    });
  }

  const callAction = (name) => actions[name] || $c[name];

  function closeTutorialModals() {
    lastOpenModal = null;
    $c.ui?.closeDockingTableModal?.();
    $c.ui?.closeMethodsWriterModal?.();
    $c.ui?.closePublicationFigureModal?.();
    $c.ui?.closeMdPubStudioModal?.();
    const projModal = qs('#project-audit-modal');
    if (projModal && projModal.style.display !== 'none') {
      qs('#btn-close-project-modal')?.click?.();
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
    const blockingSet = new Set();

    const sharedBlocking =
      typeof $c.getActiveBlockingOperations === 'function'
        ? $c.getActiveBlockingOperations()
        : [];
    for (const op of Array.isArray(sharedBlocking) ? sharedBlocking : []) {
      if (op) blockingSet.add(String(op));
    }
    if ($c.mdMovieRendering || mdMovieBusy) {
      blockingSet.add('MD movie rendering in progress');
    }
    if (dockingBusy || $c.activeDockingBusy) {
      blockingSet.add('Docking calculation in progress');
    }
    if ($c.activeBatchBusy) {
      blockingSet.add('Batch docking campaign in progress');
    }
    if ($c.activeMultiProteinBusy) {
      blockingSet.add('Multi-protein selectivity docking in progress');
    }
    if ($c.activeMdBusy) {
      blockingSet.add('MD trajectory analysis in progress');
    }
    if ($c.highResPngAbortController) {
      blockingSet.add('Studio high-resolution render in progress');
    }
    if ($c.activeBlenderBusy) {
      blockingSet.add('Blender render in progress');
    }
    const blockingOperations = Array.from(blockingSet);

    // Check ALL loaded complexes (including inactive imported receptors)
    const inventory = Array.isArray($c.complexInventory) ? $c.complexInventory : [];
    const importedReceptors = inventory
      .map((c) => String(c?.id || c || '').trim())
      .filter((id) => id && !BUILTIN_IDS.has(id.toUpperCase()) && !$c.isEphemeralComplexId?.(id));
    if (importedReceptors.length > 0) {
      reasons.push(`Imported receptor(s): ${importedReceptors.slice(0, 3).join(', ')}`);
    }

    const activeComplex = $c.activeComplex;
    const isWelcomeHidden =
      typeof $c.ui?.isWelcomeVisible === 'function' ? !$c.ui.isWelcomeVisible() : Boolean(activeComplex);
    if (activeComplex && isWelcomeHidden) {
      if (
        !BUILTIN_IDS.has(String(activeComplex).toUpperCase()) &&
        !importedReceptors.includes(String(activeComplex))
      ) {
        reasons.push(`Imported receptor: ${activeComplex}`);
      } else if (
        $c.activeDockingResult ||
        $c.activeMeasurements?.length ||
        $c.activeResidueLabels?.length ||
        $c.activeResidueLabelConfig?.pinnedKeys?.length
      ) {
        reasons.push(`Active session on ${activeComplex}`);
      }
    }
    if ($c.receptorGridBoxes && $c.receptorGridBoxes.size > 0) {
      reasons.push(`Saved grid box(es) (${$c.receptorGridBoxes.size})`);
    } else if ($c.activeGridBox && $c.activeGridBox.box_mode === 'custom') {
      reasons.push('Custom 3D GridBox');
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
    const tab5Validation =
      $c.ui?.getTab5State?.()?.lastValidationReport ||
      $c.activeAffinityValidation ||
      $c.tab5LastValidationReport ||
      null;
    if (tab5Validation) {
      reasons.push('Affinity benchmark validation report');
    }
    const triageSnap = $c.ui?.getHitTriageSnapshot?.();
    if (triageSnap && typeof triageSnap === 'object' && Object.keys(triageSnap).length > 0) {
      reasons.push(`Hit triage decisions (${Object.keys(triageSnap).length})`);
    }
    if ($c.mdSession) {
      reasons.push(`MD trajectory session (${$c.mdSession.frame_count || 0} frame(s))`);
    }
    if ($c.mdGeometryReport) {
      reasons.push('MD geometry time-series report');
    }
    if ($c.mdBindingEnergyReport) {
      reasons.push('MD binding energy (ΔG) report');
    }
    if ($c.mdThermodynamicsReport) {
      reasons.push('MD thermodynamics report');
    }
    if ($c.mdComparisonReport) {
      reasons.push('MD run comparison report');
    }
    const storyboardShots = Array.isArray($c.mdStoryboard?.shots)
      ? $c.mdStoryboard.shots
      : Array.isArray($c.mdStoryboardShots)
        ? $c.mdStoryboardShots
        : [];
    if (storyboardShots.length > 0) {
      reasons.push(`MD storyboard (${storyboardShots.length} shot(s))`);
    }

    const currentFp = computeWorkspaceFingerprint();
    const tutorialUnmodified = Boolean(
      lastTutorialFingerprint !== null && currentFp === lastTutorialFingerprint
    );

    return {
      empty: reasons.length === 0 && blockingOperations.length === 0,
      busy: blockingOperations.length > 0,
      hasUserData: reasons.length > 0,
      tutorialUnmodified,
      tutorialOwned: tutorialUnmodified,
      blockingOperations,
      reasons,
    };
  }

  function buildPoseFacts() {
    const poses = Array.isArray($c.activeDockingResult?.poses) ? $c.activeDockingResult.poses : [];
    const top = poses[0];
    if (!top) return [];
    const facts = [];
    if (isFiniteNum(top.affinity_kcal)) {
      facts.push({ label: 'Top-1 Score', value: `${fmtNum(top.affinity_kcal, 2)} kcal/mol` });
    }
    if (isFiniteNum(top.ligand_efficiency)) {
      facts.push({ label: 'LE', value: fmtNum(top.ligand_efficiency, 2) });
    }
    if (isFiniteNum(top.crystal_rmsd_angstrom)) {
      facts.push({ label: 'Crystal RMSD', value: `${fmtNum(top.crystal_rmsd_angstrom, 2)} Å` });
    }
    const pt = top.pose_trust;
    if (pt && typeof pt === 'object') {
      const checks = Array.isArray(pt.checks) ? pt.checks : [];
      const total = isFiniteNum(pt.total_checks) ? Number(pt.total_checks) : checks.length || 7;
      const passed = isFiniteNum(pt.passed_checks)
        ? Number(pt.passed_checks)
        : checks.length > 0
          ? checks.filter((c) => c?.passed === true || c?.status === 'pass').length
          : pt.all_passed
            ? total
            : 0;
      facts.push({ label: 'Pose Trust', value: `${passed}/${total} pass` });
    }
    return facts;
  }

  function createHostAdapter() {
    return {
      getMountRoot() {
        return actions.mount || $c.mount || document.getElementById('app') || document.body;
      },
      getWorkspaceDisposition,
      async saveCurrentProject() {
        const res = await callAction('saveProject')?.();
        if (!res || res.cancelled || res.saved !== true) {
          return {
            saved: false,
            confirmedOnDisk: false,
            saveOutcome: res?.cancelled ? 'cancelled' : res?.save_outcome || 'failed',
          };
        }
        const isBrowserDownload =
          res.save_outcome === 'browser_download_started' || res.persisted_confirmed === false;
        return {
          saved: true,
          confirmedOnDisk: !isBrowserDownload,
          saveOutcome: isBrowserDownload ? 'browser_download_started' : res.save_outcome || 'saved',
        };
      },
      async clearWorkspace() {
        const fn = callAction('clearWorkspace');
        if (typeof fn !== 'function') return false;
        const ok = await fn();
        if (ok === false) return false;
        lastAffinityValidation = null;
        lastScriptReport = null;
        lastMdMovieResult = null;
        lastMdChartTab = 'rmsd';
        lastScriptConsoleOpen = false;
        lastMdMovieExpanded = false;
        lastOpenModal = null;
        // Explicitly restore single-docking UI mode so T4 -> T1 never hides the single-dock target
        $c.ui?.setDockWorkflowMode?.('single');
        lastTutorialFingerprint = computeWorkspaceFingerprint();
        return true;
      },
      setTutorialOwnedWorkspace(owned) {
        lastTutorialFingerprint = owned ? computeWorkspaceFingerprint() : null;
      },
      async cancelActiveDocking() {
        let cancelled = false;
        if (mdMovieBusy) {
          try {
            cancelled = Boolean(callAction('cancelMdMovie')?.()) || cancelled;
          } catch {}
        }
        // Only cancel tutorial-owned docking so entering/exiting a tour never kills unrelated MCP/agent jobs
        if (dockingBusy) {
          try {
            cancelled = Boolean(await $c.bridge?.cancelDockingJob?.()) || cancelled;
          } catch {}
        }
        return cancelled;
      },
      async executeCommand(action, { signal } = {}) {
        if (!action || action.type === 'noop') return null;
        if (signal?.aborted) return null;

        const wasUnmodified =
          lastTutorialFingerprint !== null &&
          computeWorkspaceFingerprint() === lastTutorialFingerprint;
        const startUserMutationSeq = Number($c.userWorkspaceMutationSeq ?? 0);
        const startFpBeforeCmd = computeWorkspaceFingerprint();
        try {
          switch (action.type) {
            case 'loadComplex': {
              await $c.selectComplex(action.complexId);
              return true;
            }
            case 'loadComplexForDocking': {
              await $c.selectComplex(action.complexId);
              await $c.switchTab('docking');
              $c.ui?.setDockWorkflowMode?.('single');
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
                const prepCard = qs('#card-dock-prep');
                const toggleBtn = qs('#btn-prep-details-toggle');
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
              $c.ui?.setDockWorkflowMode?.('single');
              $c.ui?.setDockingConfig?.({
                pipeline: 'vina',
                scoring: {
                  scoring_function: 'vina_empirical',
                  vdw_dispersion: true,
                  hbond: true,
                  hydrophobic: true,
                  electrostatic: true,
                  metal_coordination: true,
                  torsional_penalty: true,
                },
                exhaustiveness: exh,
                num_modes: topN,
                seed,
              });
              const scoringSel = qs('#dock-vina-scoring-select');
              if (scoringSel) {
                scoringSel.value = 'vina_empirical';
                scoringSel.dispatchEvent(new Event('change', { bubbles: true }));
              }
              const exhInput = qs('#dock-exhaustiveness-input');
              if (exhInput) {
                exhInput.value = String(exh);
                exhInput.dispatchEvent(new Event('change', { bubbles: true }));
              }
              const seedInput = qs('#dock-seed-input');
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
                  scoring: {
                    scoring_function: 'vina_empirical',
                    vdw_dispersion: true,
                    hbond: true,
                    hydrophobic: true,
                    electrostatic: true,
                    metal_coordination: true,
                    torsional_penalty: true,
                  },
                  exhaustiveness: Number(action.exhaustiveness ?? 4),
                  num_modes: Number(action.topN ?? 5),
                  seed: Number(action.seed ?? 42),
                });
                if (signal?.aborted || !res) {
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
              const drawer = qs('#prep-atom-inspector-drawer');
              if (drawer) drawer.open = Boolean(action.open ?? true);
              return true;
            }
            case 'openDetails': {
              const node = action.selector ? qs(action.selector) : null;
              if (node && node.tagName === 'DETAILS') {
                node.open = Boolean(action.open ?? true);
              }
              return true;
            }
            case 'setProtonationMode': {
              const sel = qs('#prep-protonation-mode');
              const details = qs('#prep-advanced-details');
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
              const batchCard = qs('#card-dock-batch');
              if (batchCard) batchCard.hidden = false;
              $c.ui?.setHitTriageSnapshot?.(triageMap);
              $c.ui?.setBatchReport?.(batchReport, batchReport.results?.[0]?.ligand_id ?? null);
              return true;
            }
            case 'setBatchTriageFilter': {
              const filt = String(action.filter || 'all').toLowerCase();
              const btn = qs(`#btn-triage-filter-${filt}`);
              btn?.click?.();
              return true;
            }
            case 'openDockingTableModal': {
              closeTutorialModals();
              lastOpenModal = 'dockingTable';
              $c.ui?.openDockingTableModal?.(action.source || 'batch');
              return true;
            }
            case 'openMethodsWriter': {
              closeTutorialModals();
              lastOpenModal = 'methods';
              $c.ui?.openMethodsWriterModal?.();
              return true;
            }
            case 'openPublicationFigure': {
              closeTutorialModals();
              lastOpenModal = 'pubFigure';
              $c.ui?.openPublicationFigureModal?.();
              return true;
            }
            case 'openProjectAudit': {
              closeTutorialModals();
              lastOpenModal = 'project';
              await $c.refreshProjectAudit?.();
              qs('#btn-project-audit')?.click?.();
              return true;
            }
            case 'closeModals': {
              closeTutorialModals();
              return true;
            }
            case 'runLiveTutorialAffinityBenchmark': {
              const expArea = qs('#aff5-exp-textarea');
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
              const res = await evalFn({
                batch_id: null,
                experimental_csv: T4_TUTORIAL_EXPERIMENTAL_CSV,
                active_cutoff_pk: 7.0,
                predicted_entries: predictedEntries,
                provenance_tier: 'ILLUSTRATIVE',
              });
              if (signal?.aborted) return null;
              if (res && typeof res === 'object' && !res.provenance_tier) {
                res.provenance_tier = 'ILLUSTRATIVE';
              }
              lastAffinityValidation = res;
              return lastAffinityValidation;
            }
            case 'openScriptConsole': {
              closeTutorialModals();
              $c.ui?.openScriptConsole?.();
              lastScriptConsoleOpen = true;
              return true;
            }
            case 'closeScriptConsole': {
              $c.ui?.closeScriptConsole?.();
              lastScriptConsoleOpen = false;
              return true;
            }
            case 'runKiteScript': {
              $c.ui?.openScriptConsole?.();
              lastScriptConsoleOpen = true;
              const scriptText = String(action.script || '').trim();
              const inp = qs('#script-console-input');
              if (inp) inp.value = scriptText;
              lastScriptReport = await $c.ui?.runKiteScript?.(scriptText);
              return lastScriptReport;
            }
            case 'loadBundledMdDemo': {
              const [groRes, xtcRes, provRes] = await Promise.all([
                fetch('./samples/md/pocket_demo.gro', { signal }),
                fetch('./samples/md/pocket_demo.xtc', { signal }),
                fetch('./samples/md/provenance.json', { signal }).catch(() => null),
              ]);
              if (signal?.aborted) return null;
              if (!groRes.ok || !xtcRes.ok) {
                throw new Error(
                  `Failed to load bundled MD demo fixture (gro=${groRes.status}, xtc=${xtcRes.status})`
                );
              }
              const [groText, xtcBuf, provMeta] = await Promise.all([
                groRes.text(),
                xtcRes.arrayBuffer(),
                provRes && provRes.ok ? provRes.json().catch(() => null) : Promise.resolve(null),
              ]);
              if (signal?.aborted) return null;
              const provenanceTier = String(provMeta?.provenance_tier || 'ILLUSTRATIVE')
                .trim()
                .toUpperCase();
              const provenanceNote = String(
                provMeta?.note ||
                  'Compact deterministic collective-mode teaching trajectory (3HTB L99A/M102Q + JZ4).'
              );
              const xtcBytes = new Uint8Array(xtcBuf);
              const uploadFn = callAction('uploadMdSession');
              if (typeof uploadFn !== 'function') {
                throw new Error('MD session uploader unavailable');
              }
              await $c.switchTab('md');
              if (signal?.aborted) return null;
              const summary = await uploadFn({
                topology_filename: 'pocket_demo.gro',
                topology_content: groText,
                trajectory_filename: 'pocket_demo.xtc',
                trajectory_base64: bytesToBase64(xtcBytes),
                trajectory_bytes: xtcBytes,
                strip_solvent: true,
                ligand_res: 'JZ4',
                provenance_tier: provenanceTier,
                provenance_note: provenanceNote,
              });
              const uploadedSessionId = summary?.session_id || null;
              if (signal?.aborted) {
                if (uploadedSessionId) {
                  await $c.bridge?.closeMdSession?.(uploadedSessionId).catch(() => {});
                }
                return null;
              }
              if (
                uploadedSessionId &&
                $c.mdSession &&
                typeof $c.mdSession === 'object' &&
                $c.mdSession.session_id === uploadedSessionId
              ) {
                $c.mdSession.provenance_tier = provenanceTier;
                $c.mdSession.provenance_note = provenanceNote;
              }
              if (summary && typeof summary === 'object') {
                summary.provenance_tier = provenanceTier;
                summary.provenance_note = provenanceNote;
              }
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
              if (signal?.aborted) return null;
              const mdProv = $c.mdSession?.provenance_tier || null;
              if (mdProv && $c.mdReport && typeof $c.mdReport === 'object') {
                $c.mdReport.provenance_tier = mdProv;
              }
              if (mdProv && report && typeof report === 'object') {
                report.provenance_tier = mdProv;
              }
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
              lastMdChartTab = chart;
              $c.ui?.setMdChartTab?.(chart);
              const btn = qs(`[data-md-chart="${chart}"]`);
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
              lastOpenModal = 'mdPubStudio';
              $c.ui?.openMdPubStudioModal?.();
              return true;
            }
            case 'applyMdStoryboardTemplate': {
              const fn = callAction('applyMdStoryboardTemplate');
              if (typeof fn !== 'function') {
                throw new Error('MD storyboard template action unavailable');
              }
              lastMdChartTab = 'storyboard';
              // Never destructively replace existing user-authored storyboard shots!
              const existingShots = Array.isArray($c.mdStoryboard?.shots) ? $c.mdStoryboard.shots : [];
              if (!wasUnmodified && existingShots.length > 0) {
                return $c.mdStoryboard;
              }
              return await fn(action.templateId || 'fly-in-dynamics', { fromTutorial: true });
            }
            case 'captureMdStoryboardShot': {
              const fn = callAction('captureMdStoryboardShot');
              if (typeof fn !== 'function') {
                throw new Error('MD storyboard capture action unavailable');
              }
              lastMdChartTab = 'storyboard';
              return await fn(
                {
                  label: action.label || 'Pocket Inspection Shot',
                  durationSec: Number(action.durationSec ?? 2.5),
                },
                { fromTutorial: true }
              );
            }
            case 'previewMdStoryboardBriefly': {
              const startFn = callAction('previewMdStoryboard');
              const stopFn = callAction('stopMdStoryboardPreview');
              if (typeof startFn === 'function') {
                await startFn();
                await sleepAbortable(Math.min(1200, Number(action.durationMs ?? 800)), signal);
                stopFn?.({ restoreCamera: false });
              }
              return true;
            }
            case 'prepareTutorialMdMovie': {
              $c.ui?.setMdMovieCollapsed?.(false);
              lastMdMovieExpanded = true;
              const probeCfg = {
                engine: action.engine || 'molstar',
                resolution: action.resolution || '720p',
                fps: Number(action.fps ?? 15),
                stride: Number(action.stride ?? 4),
                useStoryboard: Boolean(action.useStoryboard),
                showHud: true,
                showRmsdPlot: true,
              };
              const probeFn = callAction('probeMdMovieCapability');
              if (typeof probeFn === 'function') {
                lastMdMovieProbe = await probeFn(probeCfg).catch(() => null);
              } else if (typeof $c.detectWebCodecsMp4Support === 'function') {
                lastMdMovieProbe = await $c
                  .detectWebCodecsMp4Support({
                    width: 1280,
                    height: 720,
                    fps: probeCfg.fps,
                    bitrate: 6_500_000,
                  })
                  .catch(() => null);
                if (lastMdMovieProbe) {
                  $c.ui?.setMdMovieCapability?.(lastMdMovieProbe);
                }
              }
              $c.ui?.setMdMovieConfig?.(probeCfg);
              return true;
            }
            case 'renderTutorialMdMovieClip': {
              const renderFn = callAction('renderMdMovie');
              if (typeof renderFn !== 'function') {
                throw new Error('MD movie renderer unavailable');
              }
              $c.ui?.setMdMovieCollapsed?.(false);
              lastMdMovieExpanded = true;
              mdMovieBusy = true;
              const onAbort = () => {
                try {
                  callAction('cancelMdMovie')?.();
                } catch {}
              };
              signal?.addEventListener?.('abort', onAbort, { once: true });
              try {
                const res = await renderFn(
                  {
                    engine: action.engine || 'molstar',
                    resolution: action.resolution || '720p',
                    fps: Number(action.fps ?? 15),
                    stride: Number(action.stride ?? 5),
                    useStoryboard: Boolean(action.useStoryboard),
                    showHud: true,
                    showRmsdPlot: true,
                  },
                  { skipDownload: true }
                );
                if (signal?.aborted || !res || res.cancelled) {
                  throw new Error('MD movie rendering cancelled');
                }
                lastMdMovieResult = res;
                return res;
              } finally {
                signal?.removeEventListener?.('abort', onAbort);
                mdMovieBusy = false;
              }
            }
            case 'saveMdStoryboardRecipe': {
              const fn = callAction('saveMdStoryboardJson');
              if (typeof fn === 'function') {
                return await fn();
              }
              return null;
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
                await this.executeCommand({ type: 'setSurfaceMode', mode: cp.surfaceMode }, { signal });
              }
              if (cp.protonationMode) {
                await this.executeCommand({ type: 'setProtonationMode', mode: cp.protonationMode }, { signal });
              }
              if (cp.autoBox && !($c.activeGridBox?.size?.[0] > 1)) {
                await this.executeCommand({ type: 'autoGridBox', padding: 4.0 }, { signal });
              }
              if (cp.tutorialProfile) {
                await this.executeCommand({ type: 'configureTutorialVina', exhaustiveness: 4, topN: 5, seed: 42 }, { signal });
              }
              if (typeof cp.crystalOverlay === 'boolean') {
                await this.executeCommand({ type: 'setCrystalOverlay', visible: cp.crystalOverlay }, { signal });
              }
              if (cp.showcaseBatch && !$c.activeBatchReport) {
                await this.executeCommand({ type: 'seedCuratedTriageShowcase' }, { signal });
              }
              if (cp.triageFilter) {
                await this.executeCommand({ type: 'setBatchTriageFilter', filter: cp.triageFilter }, { signal });
              }
              if (cp.mdDemo && !$c.mdSession) {
                await this.executeCommand({ type: 'loadBundledMdDemo' }, { signal });
              }
              if (cp.mdAnalyzed && $c.mdSession && !$c.mdReport) {
                await this.executeCommand({ type: 'runLiveMdAnalytics' }, { signal });
              }
              if (isFiniteNum(cp.mdFrameIndex) && $c.mdSession) {
                await this.executeCommand({ type: 'seekMdDemoFrame', frameIndex: Number(cp.mdFrameIndex) }, { signal });
              }
              if (cp.mdChart) {
                await this.executeCommand({ type: 'selectMdChartTab', chart: cp.mdChart }, { signal });
              }
              if (typeof cp.mdRmsf3d === 'boolean' && $c.mdReport) {
                await this.executeCommand({ type: 'toggleMdRmsf3d', enabled: cp.mdRmsf3d }, { signal });
              }
              if (cp.mdStoryboardTemplate && wasUnmodified && !($c.mdStoryboard?.shots?.length > 0)) {
                await this.executeCommand(
                  { type: 'applyMdStoryboardTemplate', templateId: cp.mdStoryboardTemplate },
                  { signal }
                );
              }
              if (typeof cp.mdMovieExpanded === 'boolean') {
                $c.ui?.setMdMovieCollapsed?.(!cp.mdMovieExpanded);
                lastMdMovieExpanded = cp.mdMovieExpanded;
              }
              if (cp.scriptOpen === true) {
                $c.ui?.openScriptConsole?.();
                lastScriptConsoleOpen = true;
              } else if (cp.scriptOpen === false) {
                $c.ui?.closeScriptConsole?.();
                lastScriptConsoleOpen = false;
              }
              return true;
            }
            default:
              throw new Error(`Unsupported tutorial command: ${action.type}`);
          }
        } finally {
          const userMutatedDuringAwait = Number($c.userWorkspaceMutationSeq ?? 0) !== startUserMutationSeq;
          const isReadOnlyComputeCmd =
            action.type === 'renderTutorialMdMovieClip' ||
            action.type === 'previewMdStoryboardBriefly' ||
            action.type === 'prepareTutorialMdMovie';
          const mutatedDuringReadOnlyCmd =
            isReadOnlyComputeCmd && computeWorkspaceFingerprint() !== startFpBeforeCmd;
          if (wasUnmodified && !signal?.aborted && !userMutatedDuringAwait && !mutatedDuringReadOnlyCmd) {
            lastTutorialFingerprint = computeWorkspaceFingerprint();
          }
        }
      },
      async evaluateCondition(cond) {
        if (!cond) return { ok: true, facts: [] };
        switch (cond.type) {
          case 'complexLoaded': {
            const want = String(cond.complexId || '').toUpperCase();
            const got = String($c.activeComplex || '').toUpperCase();
            const ok = got === want;
            const facts = ok ? [{ label: 'Complex', value: got }] : [];
            if (ok && $c.activePrepSummary?.ligand_formula) {
              facts.push({ label: 'Ligand', value: String($c.activePrepSummary.ligand_formula) });
            }
            return { ok, facts };
          }
          case 'tabActive': {
            const ok = $c.activeTab === cond.tab;
            return { ok, facts: ok ? [{ label: 'Tab', value: String(cond.tab).toUpperCase() }] : [] };
          }
          case 'hasInteractions': {
            const list = Array.isArray($c.activeInteractions) ? $c.activeInteractions : [];
            const ok = list.length > 0;
            const hb = list.filter((x) => String(x?.kind || x?.type || '').toLowerCase().includes('hbond')).length;
            const facts = ok
              ? [
                  { label: 'Contacts', value: String(list.length) },
                  { label: 'H-bonds', value: String(hb) },
                ]
              : [];
            return { ok, facts };
          }
          case 'hasGridBox': {
            const sz = $c.activeGridBox?.size;
            const ok = Array.isArray(sz) && Number(sz[0]) > 1;
            const facts = ok
              ? [{ label: 'GridBox', value: `${fmtNum(sz[0], 1)} × ${fmtNum(sz[1], 1)} × ${fmtNum(sz[2], 1)} Å` }]
              : [];
            return { ok, facts };
          }
          case 'benchmarkScopeOutOfScope': {
            const pill = qs('#prep-audit-benchmark-pill');
            const exhVal = Number(qs('#dock-exhaustiveness-input')?.value ?? 8);
            const ok = pill?.dataset?.benchmarkScope
              ? pill.dataset.benchmarkScope === 'out_of_scope'
              : exhVal < 8;
            return {
              ok,
              facts: ok
                ? [
                    { label: 'Protocol', value: `exh=${exhVal}, seed=42` },
                    { label: 'Scope', value: 'Tutorial (exh < 8)' },
                  ]
                : [],
            };
          }
          case 'hasDockingPoses': {
            const poses = Array.isArray($c.activeDockingResult?.poses) ? $c.activeDockingResult.poses : [];
            return { ok: poses.length > 0, facts: poses.length > 0 ? buildPoseFacts() : [] };
          }
          case 'crystalOverlayVisible': {
            const ok = Boolean($c.showCrystalOverlay);
            return { ok, facts: ok ? buildPoseFacts() : [] };
          }
          case 'hasPoseTrust': {
            const ok = Boolean($c.activeDockingResult?.poses?.[0]?.pose_trust);
            return { ok, facts: ok ? buildPoseFacts() : [] };
          }
          case 'protonationMode': {
            const sel = qs('#prep-protonation-mode');
            const ok = Boolean(sel && sel.value === String(cond.mode || ''));
            const facts = ok ? [{ label: 'Protonation', value: String(cond.mode) }] : [];
            const netQ = $c.activePrepSummary?.ligand_net_formal_charge;
            if (ok && isFiniteNum(netQ)) {
              facts.push({ label: 'Ligand Charge', value: `${Number(netQ) > 0 ? '+' : ''}${netQ}` });
            }
            return { ok, facts };
          }
          case 'hasBatchReport': {
            const rows = Array.isArray($c.activeBatchReport?.results) ? $c.activeBatchReport.results : [];
            const ok = rows.length > 0;
            const triageSnap = $c.ui?.getHitTriageSnapshot?.() || {};
            const keepCount = Object.values(triageSnap).filter((v) => String(v?.status || v) === 'keep').length;
            return {
              ok,
              facts: ok
                ? [
                    { label: 'Ligands', value: String(rows.length) },
                    ...(keepCount > 0 ? [{ label: 'Keep Shortlist', value: String(keepCount) }] : []),
                    { label: 'Provenance', value: String($c.activeBatchReport?.provenance_tier || 'LIVE') },
                  ]
                : [],
            };
          }
          case 'hasAffinityValidation': {
            const v = lastAffinityValidation;
            const ok = Boolean(v && Number(v.matched_count || 0) > 0);
            const primary = Array.isArray(v?.methods) ? v.methods[0] : v;
            const facts = ok
              ? [
                  { label: 'Matched', value: String(v.matched_count) },
                  ...(isFiniteNum(primary?.spearman_rho)
                    ? [{ label: 'Spearman ρ', value: fmtNum(primary.spearman_rho, 2) }]
                    : []),
                  ...(isFiniteNum(primary?.roc_auc)
                    ? [{ label: 'ROC-AUC', value: fmtNum(primary.roc_auc, 2) }]
                    : []),
                ]
              : [];
            return { ok, facts };
          }
          case 'hasScriptOutput': {
            const r = lastScriptReport;
            const ok = Boolean(
              r &&
                r.ok !== false &&
                !r.error &&
                Array.isArray(r.lines) &&
                r.lines.length > 0 &&
                !r.lines.some((l) => String(l?.level || l?.kind || '').toLowerCase() === 'error')
            );
            const lastText = ok
              ? String(r.lines[r.lines.length - 1]?.text || r.lines[r.lines.length - 1] || '').slice(0, 44)
              : '';
            return {
              ok,
              facts: ok
                ? [
                    { label: 'Log Lines', value: String(r.lines.length) },
                    ...(lastText ? [{ label: 'Result', value: lastText }] : []),
                  ]
                : [],
            };
          }
          case 'scriptConsoleOpen': {
            const want = Boolean(cond.open ?? true);
            const el = qs('#kite-script-console, [data-tour-id="script.consolePanel"]');
            const isOpen = el ? isElementVisible(el) : Boolean(lastScriptConsoleOpen);
            return {
              ok: isOpen === want,
              facts: [{ label: 'KITE Script', value: isOpen ? 'Open' : 'Closed' }],
            };
          }
          case 'modalVisible': {
            const map = {
              methods: '#methods-writer-modal',
              project: '#project-audit-modal',
              dockingTable: '#docking-table-modal',
              pubFigure: '#pub-figure-modal',
              mdPubStudio: '#md-pubstudio-modal',
            };
            const modalKey = String(cond.modal || '');
            const sel = map[modalKey];
            if (!sel) {
              throw new Error(`Unknown tutorial modal condition target: ${cond.modal}`);
            }
            const node = qs(sel);
            const ok = node ? isElementVisible(node) : typeof document === 'undefined' && lastOpenModal === modalKey;
            return { ok, facts: ok ? [{ label: 'Modal', value: modalKey }] : [] };
          }
          case 'hasMdSession': {
            const s = $c.mdSession;
            const ok = Boolean(s && Number(s.frame_count || 0) > 0);
            const durNs = s
              ? ((Number(s.end_time_ps ?? 0) - Number(s.start_time_ps ?? 0)) / 1000).toFixed(2)
              : '0.00';
            return {
              ok,
              facts: ok
                ? [
                    { label: 'Frames', value: String(s.frame_count) },
                    { label: 'Span', value: `${durNs} ns` },
                    { label: 'Provenance', value: String(s.provenance_tier || 'LIVE') },
                  ]
                : [],
            };
          }
          case 'hasMdReport': {
            const r = $c.mdReport;
            const ok = Boolean(r && Number(r.analyzed_frames || 0) > 0);
            const facts = ok ? [{ label: 'Analyzed', value: `${r.analyzed_frames} frames` }] : [];
            if (ok && isFiniteNum(r.mean_backbone_rmsd_angstrom)) {
              facts.push({ label: 'BB RMSD', value: `${fmtNum(r.mean_backbone_rmsd_angstrom, 2)} Å` });
            }
            if (ok && isFiniteNum(r.mean_ligand_rmsd_angstrom)) {
              facts.push({ label: 'Lig RMSD', value: `${fmtNum(r.mean_ligand_rmsd_angstrom, 2)} Å` });
            }
            return { ok, facts };
          }
          case 'mdFrameIndex': {
            const want = Number(cond.frameIndex ?? 0);
            const got = Number($c.mdFrameIndex ?? -1);
            const ok = got === want;
            const timePs = $c.mdReport?.frames?.[got]?.time_ps;
            return {
              ok,
              facts: ok
                ? [
                    { label: 'Frame', value: `#${got + 1} / ${$c.mdSession?.frame_count || 60}` },
                    ...(isFiniteNum(timePs) ? [{ label: 'Time', value: `${fmtNum(timePs, 1)} ps` }] : []),
                  ]
                : [],
            };
          }
          case 'mdChartActive': {
            const want = String(cond.chart || 'rmsd');
            const btn = qs(`[data-md-chart="${want}"]`);
            const ok = btn
              ? btn.classList.contains('active') || btn.getAttribute('aria-selected') === 'true'
              : lastMdChartTab === want;
            return { ok, facts: ok ? [{ label: 'MD Panel', value: want.toUpperCase() }] : [] };
          }
          case 'mdRmsfHeatmap': {
            const want = Boolean(cond.enabled);
            const ok = Boolean($c.mdRmsfHeatmapActive) === want;
            return { ok, facts: [{ label: '3D RMSF Map', value: want ? 'Active' : 'Off' }] };
          }
          case 'hasMdStoryboard': {
            const shots = Array.isArray($c.mdStoryboard?.shots) ? $c.mdStoryboard.shots : [];
            const minShots = Math.max(1, Number(cond.minShots ?? 1));
            const ok = shots.length >= minShots;
            const totalDur = Number($c.mdStoryboard?.totalDurationSec ?? 0);
            return {
              ok,
              facts: ok
                ? [
                    { label: 'Shots', value: String(shots.length) },
                    { label: 'Duration', value: `${fmtNum(totalDur, 1)} s` },
                  ]
                : [],
            };
          }
          case 'mdMovieExpanded': {
            const card = qs('#md-movie-card');
            const ok = card ? card.dataset.mdCardCollapsed !== '1' : Boolean(lastMdMovieExpanded);
            const fmtLabel =
              lastMdMovieProbe?.supported === false ? 'PNG-ZIP (no H.264)' : 'MP4 H.264 / PNG-ZIP';
            return {
              ok,
              facts: ok
                ? [
                    { label: 'Engine', value: 'Mol* (Fast)' },
                    { label: 'Codec', value: fmtLabel },
                  ]
                : [],
            };
          }
          case 'hasMdMoviePreview': {
            const res = lastMdMovieResult;
            const fmt = String(res?.actualFormat || '').toLowerCase();
            const tier = String(res?.provenanceTier || '').trim().toUpperCase();
            const wmTier = String(res?.watermarkTier || '').trim().toUpperCase();
            const containerTier = res?.containerProvenanceTier
              ? String(res.containerProvenanceTier).trim().toUpperCase()
              : null;
            const validTiers = new Set(['LIVE', 'REFERENCE', 'ILLUSTRATIVE']);
            const byteLen = Number(res?.byteLength ?? res?.bytes?.byteLength ?? 0);
            const ok = Boolean(
              res &&
                !res.cancelled &&
                Number(res.frameCount || 0) > 0 &&
                byteLen > 0 &&
                (fmt === 'mp4' || fmt === 'png-zip') &&
                validTiers.has(tier) &&
                wmTier === tier &&
                res.watermarkPixelsVerified !== false &&
                containerTier === tier
            );
            const mb = ok ? `${(byteLen / (1024 * 1024)).toFixed(2)} MB` : '—';
            return {
              ok,
              facts: ok
                ? [
                    { label: 'Frames', value: String(res.frameCount) },
                    { label: 'Format', value: fmt.toUpperCase() },
                    { label: 'Size', value: mb },
                    { label: 'Watermark', value: wmTier },
                  ]
                : [],
            };
          }
          default:
            throw new Error(`Unknown tutorial condition: ${cond.type}`);
        }
      },
    };
  }

  async function loadTutorialModule() {
    if (!playerInitPromise) {
      playerInitPromise = Promise.all([
        import('@kite-studio/ui/tutorial'),
        import('@kite-studio/ui/tutorial.css').catch(() => null),
      ])
        .then(([mod]) => {
          tutorialModRef = mod;
          return mod;
        })
        .catch((err) => {
          playerInitPromise = null;
          throw err;
        });
    }
    return playerInitPromise;
  }

  async function ensurePlayer() {
    if (activePlayer) return activePlayer;
    const mod = await loadTutorialModule();
    if (!activePlayer) {
      activePlayer = mod.createTutorialPlayer(createHostAdapter(), {
        onEvent(evt) {
          mod.recordTutorialDiagnostic?.(evt);
          if (
            evt?.kind === 'target_missing' ||
            evt?.kind === 'expect_failed' ||
            evt?.kind === 'step_error' ||
            evt?.kind === 'reset_failed'
          ) {
            lastTutorialFailureCode = formatFailureToken(evt);
          } else if (evt?.kind === 'tour_started') {
            lastTutorialFailureCode = null;
          }
        },
      });
    }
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

  function getTutorialDiagnostics() {
    return tutorialModRef?.getTutorialDiagnosticsSnapshot?.() || [];
  }

  function getLastTutorialFailureCode() {
    return lastTutorialFailureCode;
  }

  function stripTourQueryParam() {
    try {
      const win = globalThis.window;
      if (!win?.location || !win?.history?.replaceState) return;
      const url = new URL(win.location.href);
      if (!url.searchParams.has('tour')) return;
      url.searchParams.delete('tour');
      const nextUrl = `${url.pathname}${url.search}${url.hash}`;
      win.history.replaceState(win.history.state, '', nextUrl);
    } catch {
      // Ignore history errors in restricted environments.
    }
  }

  async function maybeAutoStartFromUrl() {
    try {
      const params = new URLSearchParams(globalThis.window?.location?.search || '');
      const raw = String(params.get('tour') || '').trim();
      if (!raw) return null;
      // Always strip ?tour= immediately (preserving other query params & hash) so reloading never re-wipes user work
      stripTourQueryParam();
      const mod = await loadTutorialModule();
      const allowedId = mod.resolveAllowlistedTourId?.(raw) || null;
      if (!allowedId) return null;
      // Never silently overwrite an existing non-empty workspace — only skip preflight if verified empty
      const disp = getWorkspaceDisposition();
      return await startTutorial(allowedId, { skipPreflight: Boolean(disp?.empty) });
    } catch {
      return null;
    }
  }

  return {
    startTutorial,
    stopTutorial,
    getWorkspaceDisposition,
    maybeAutoStartFromUrl,
    getTutorialDiagnostics,
    getLastTutorialFailureCode,
    createHostAdapter,
  };
}
