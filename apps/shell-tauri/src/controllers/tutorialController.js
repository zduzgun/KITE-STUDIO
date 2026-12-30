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
  let playerInitPromise = null;
  let dockingBusy = false;
  let lastTutorialFingerprint = null;
  let lastAffinityValidation = null;
  let lastScriptReport = null;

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
    const storyboardShots = Array.isArray($c.mdStoryboard?.shots)
      ? $c.mdStoryboard.shots
      : Array.isArray($c.mdStoryboardShots)
        ? $c.mdStoryboardShots
        : [];
    const safeCloneList = (list) =>
      Array.isArray(list) ? list : [];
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
      storyboard: storyboardShots,
      meas: safeCloneList($c.activeMeasurements),
      labels: safeCloneList($c.activeResidueLabels),
      pinned: safeCloneList($c.activeResidueLabelConfig?.pinnedKeys),
    });
  }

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

    // Check ALL loaded complexes (including inactive imported receptors)
    const inventory = Array.isArray($c.complexInventory) ? $c.complexInventory : [];
    const importedReceptors = inventory
      .map((c) => String(c?.id || c || '').trim())
      .filter((id) => id && !BUILTIN_IDS.has(id.toUpperCase()) && !$c.isEphemeralComplexId?.(id));
    if (importedReceptors.length > 0) {
      reasons.push(`Imported receptor(s): ${importedReceptors.slice(0, 3).join(', ')}`);
    }

    const activeComplex = $c.activeComplex;
    const isWelcomeHidden = typeof $c.ui?.isWelcomeVisible === 'function' ? !$c.ui.isWelcomeVisible() : Boolean(activeComplex);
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
        const fn = callAction('clearWorkspace');
        if (typeof fn !== 'function') return false;
        const ok = await fn();
        if (ok === false) return false;
        // Explicitly restore single-docking UI mode so T4 -> T1 never hides the single-dock target
        $c.ui?.setDockWorkflowMode?.('single');
        lastTutorialFingerprint = computeWorkspaceFingerprint();
        return true;
      },
      setTutorialOwnedWorkspace(owned) {
        lastTutorialFingerprint = owned ? computeWorkspaceFingerprint() : null;
      },
      async cancelActiveDocking() {
        // Only cancel tutorial-owned docking so entering/exiting a tour never kills unrelated MCP/agent jobs
        if (!dockingBusy) return false;
        try {
          return await $c.bridge?.cancelDockingJob?.();
        } catch {
          return false;
        }
      },
      async executeCommand(action, { signal } = {}) {
        if (!action || action.type === 'noop') return null;
        if (signal?.aborted) return null;

        const wasUnmodified =
          lastTutorialFingerprint !== null &&
          computeWorkspaceFingerprint() === lastTutorialFingerprint;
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
            const scoringSel = document.querySelector('#dock-vina-scoring-select');
            if (scoringSel) {
              scoringSel.value = 'vina_empirical';
              scoringSel.dispatchEvent(new Event('change', { bubbles: true }));
            }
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
              if (signal?.aborted) {
                throw new Error('Docking cancelled');
              }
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
        } finally {
          if (wasUnmodified && !signal?.aborted) {
            lastTutorialFingerprint = computeWorkspaceFingerprint();
          }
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
            return Boolean(sel && sel.value === String(cond.mode || ''));
          }
          case 'hasBatchReport':
            return Array.isArray($c.activeBatchReport?.results) && $c.activeBatchReport.results.length > 0;
          case 'hasAffinityValidation':
            return Boolean(lastAffinityValidation && Number(lastAffinityValidation.matched_count || 0) > 0);
          case 'hasScriptOutput':
            return Boolean(
              lastScriptReport &&
                lastScriptReport.ok !== false &&
                !lastScriptReport.error &&
                Array.isArray(lastScriptReport.lines) &&
                lastScriptReport.lines.length > 0 &&
                !lastScriptReport.lines.some((l) => String(l?.level || l?.kind || '').toLowerCase() === 'error')
            );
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

  async function loadTutorialModule() {
    if (!playerInitPromise) {
      playerInitPromise = Promise.all([
        import('@kite-studio/ui/tutorial'),
        import('@kite-studio/ui/tutorial.css').catch(() => null),
      ])
        .then(([mod]) => mod)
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
      activePlayer = mod.createTutorialPlayer(createHostAdapter());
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
    createHostAdapter,
  };
}
