// SPDX-License-Identifier: Apache-2.0
// Orchestrates lazy-loaded Guided Virtual-Cursor Tutorials over KITE Studio's real controllers.
// Dynamically imports `@kite-studio/ui/tutorial` only when a user launches a tour so the eager
// bundle stays untouched.

const BUILTIN_IDS = new Set(['2HYY', '3HTB', '4DFR']);

export function createTutorialController($c, actions = {}) {
  let activePlayer = null;
  let dockingBusy = false;

  const callAction = (name) => actions[name] || $c[name];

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
          case 'restoreCheckpoint': {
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

  return {
    startTutorial,
    stopTutorial,
    getWorkspaceDisposition,
  };
}
