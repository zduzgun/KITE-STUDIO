// SPDX-License-Identifier: Apache-2.0
// .kiteproj save/open/audit, workspace reset, tab switching, complex selection, and pose streaming.

export function createProjectAndNavController($c) {
  async function refreshProjectAudit() {
    if ($c.isWebEdition || typeof $c.bridge.getProjectAudit !== 'function') {
      return null;
    }
    try {
      const audit = await $c.bridge.getProjectAudit();
      $c.lastProjectAudit = audit || null;
      $c.ui.setProjectAuditSnapshot?.($c.lastProjectAudit);
      return $c.lastProjectAudit;
    } catch (err) {
      console.warn('[KiteStudio] refreshProjectAudit failed:', err);
      return null;
    }
  }

  function collectProjectBookmark() {
    const bookmarkComplex = $c.isEphemeralComplexId($c.activeComplex)
      ? $c.mdPreViewPermanentComplexId
      : $c.activeComplex;
    const hasMd = Boolean($c.mdSession?.session_id);
    const mdProv =
      $c.mdSession?.provenance_tier ||
      $c.mdReport?.provenance_tier ||
      (String($c.mdSession?.title || '').toLowerCase().includes('illustrative') ||
      String($c.mdSession?.session_id || '').toLowerCase().includes('pocket_demo')
        ? 'ILLUSTRATIVE'
        : null);
    const batchProv =
      $c.activeBatchReport?.provenance_tier ||
      (String($c.activeBatchReport?.engine_mode || '').toLowerCase().startsWith('showcase:')
        ? 'ILLUSTRATIVE'
        : null);
    const affProv =
      $c.ui?.getTab5State?.()?.lastValidationReport?.provenance_tier ||
      $c.activeAffinityValidation?.provenance_tier ||
      $c.tab5LastValidationReport?.provenance_tier ||
      null;
    const dockProv = $c.activeDockingResult?.provenance_tier || null;
    // Collect active provenance tiers without letting a cleared/superseded showcase wrongly override a fresh live run
    const activeTiers = [batchProv, mdProv, affProv, dockProv]
      .filter(Boolean)
      .map((t) => String(t).trim().toUpperCase());
    const provenanceTier = activeTiers.includes('ILLUSTRATIVE')
      ? 'ILLUSTRATIVE'
      : activeTiers.includes('REFERENCE')
        ? 'REFERENCE'
        : ($c.restoredProjectProvenanceTier || 'LIVE');
    return {
      active_tab: $c.activeTab,
      active_complex: bookmarkComplex,
      active_run_id: $c.activeDockingResult?.run_id ?? null,
      selected_pose_id: $c.activePose?.pose_id ?? null,
      active_batch_id: $c.activeBatchId ?? null,
      active_md_session_id: $c.mdSession?.session_id ?? null,
      md_view_active: hasMd ? Boolean($c.mdActiveViewMode) : null,
      active_md_frame_index: hasMd ? Math.max(0, Math.round(Number($c.mdFrameIndex) || 0)) : null,
      studio_preset: $c.activePreset || null,
      provenance_tier: provenanceTier,
      camera: $c.captureCurrentCameraSnapshot(),
      view_optics: $c.normalizeViewOptics($c.activeSceneAppearance?.viewOptics),
      residue_overrides: $c.normalizeResidueOverrides($c.activeSceneAppearance?.residueOverrides),
      scene_appearance: $c.prepareSceneAppearanceForProjectSave($c.activeSceneAppearance),
      residue_label_config: $c.normalizeResidueLabelConfig($c.activeResidueLabelConfig),
      md_storyboard:
        Array.isArray($c.mdStoryboard?.shots) && $c.mdStoryboard.shots.length > 0
          ? {
              version: Number($c.mdStoryboard.version || 1),
              title: String($c.mdStoryboard.title || 'MD Scenario'),
              templateId: $c.mdStoryboard.templateId || null,
              autoFramed: Boolean($c.mdStoryboard.autoFramed),
              provenanceTier: $c.resolveConservativeProvenanceTier
                ? $c.resolveConservativeProvenanceTier(
                    $c.mdStoryboard.provenanceTier,
                    $c.mdSession?.provenance_tier,
                    $c.mdReport?.provenance_tier,
                    mdProv,
                    provenanceTier
                  )
                : $c.mdStoryboard.provenanceTier || mdProv || provenanceTier,
              alignMode: $c.mdStoryboard.alignMode || $c.mdActiveAlignMode || null,
              referenceFrame:
                $c.mdStoryboard.referenceFrame !== undefined && $c.mdStoryboard.referenceFrame !== null
                  ? $c.mdStoryboard.referenceFrame
                  : Number($c.mdActiveRefFrame ?? 0),
              shots: $c.mdStoryboard.shots.map(({ thumbnail: _thumb, ...rest }) => rest),
            }
          : null,
      measurements: [...$c.activeMeasurements],
    };
  }

  async function applyLoadedProjectResponse(resp, { tabSeqAtOpen = $c.userTabSwitchSeq } = {}) {
    if (!resp) return null;
    $c.workspaceResetEpoch = Number($c.workspaceResetEpoch ?? 0) + 1;
    $c.ui.setWelcomeVisible?.(false);
    $c.ui.resetMdAdvancedPanels?.();
    $c.mdBindingEnergyReport = null;
    $c.mdThermodynamicsReport = null;
    $c.mdComparisonReport = null;
    $c.invalidateWorkContext('project', { clearTab5: true });
    $c.activeBatchRowFailed = null;
    $c.syncAnalyzeLigandTargetGuard();
    $c.ligandUploadRevMap.clear();
    $c.ligandLibrarySeq += 1;
    $c.receptorUploadSeq += 1;
    stopPoseStream();
    $c.stopMdPlayback();
    $c.stopMdStoryboardPreview();
    $c.mdFrameStateRev += 1;
    $c.mdPendingSeekIndex = null;
    $c.mdFrameCache.clear();
    $c.mdInflightFrames.clear();
    $c.bridge._rawPdbCache?.clear?.();
    $c.ephemeralComplexIds.clear();
    $c.mdPreViewPermanentComplexId = null;
    $c.studioLoadedEntityId = null;
    $c.receptorGridBoxes.clear();
    $c.studioComplexId = null;
    $c.studioLoadedPoseKey = null;
    $c.hasSyncedCamera = false;
    if ($c.studioInitialized && typeof $c.engine?.clearCachedBundles === 'function') {
      await $c.engine.clearCachedBundles({ preserveActive: false }).catch(() => {});
    }

    const fallbackComplexes = Array.isArray(resp.restored_complexes) ? resp.restored_complexes : [];
    const complexes = await $c.bridge.listComplexes().catch(() => fallbackComplexes);
    if (Array.isArray(complexes) && complexes.length > 0) {
      $c.complexInventory = complexes.map((c) => ({
        ...c,
        title: $c.COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
      }));
    } else if (fallbackComplexes.length > 0) {
      $c.complexInventory = fallbackComplexes.map((c) => ({
        ...c,
        title: $c.COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
      }));
    }

    await $c.refreshLigandLibrary().catch(() => []);

    const bookmark = resp.manifest?.bookmark || null;
    const bmProv = String(bookmark?.provenance_tier || '').trim().toUpperCase();
    $c.restoredProjectProvenanceTier =
      bmProv === 'ILLUSTRATIVE' || bmProv === 'REFERENCE' ? bmProv : null;
    const targetComplex =
      bookmark?.active_complex ||
      resp.active_docking_result?.complex_id ||
      $c.complexInventory[0]?.id ||
      $c.activeComplex;

    // Seed per-receptor GridBoxes strictly from THIS restored project archive (never prior project!)
    if (resp.restored_boxes && typeof resp.restored_boxes === 'object') {
      for (const [cid, gb] of Object.entries(resp.restored_boxes)) {
        if (cid && gb && Array.isArray(gb.center) && Array.isArray(gb.size)) {
          $c.receptorGridBoxes.set(String(cid).toUpperCase(), {
            center: [...gb.center],
            size: [...gb.size],
            padding_angstrom: Number(gb.padding_angstrom ?? 4.0),
            box_mode: 'custom',
          });
        }
      }
    }
    if (
      targetComplex &&
      resp.active_grid_box &&
      Array.isArray(resp.active_grid_box.center) &&
      Array.isArray(resp.active_grid_box.size)
    ) {
      $c.receptorGridBoxes.set(String(targetComplex).toUpperCase(), {
        center: [...resp.active_grid_box.center],
        size: [...resp.active_grid_box.size],
        padding_angstrom: Number(resp.active_grid_box.padding_angstrom ?? 4.0),
        box_mode: 'custom',
      });
    }

    $c.molstarShowingMd = false;
    // F01: Opening a confirmed .kiteproj archive ALWAYS begins a clean document session
    // (wipes prior Undo/Redo, A/B snapshots, pending timers, custom HDRI, residue overrides, and pre-reveal state,
    // even when opening another independent file containing the same PDB ID).
    resetDocumentStudioSession({ resetAppearance: true });
    $c.ui.setComplexOptions($c.complexInventory, targetComplex);
    await selectComplex(targetComplex, { fromProjectLoad: true });

    if (resp.active_grid_box) {
      await $c.applyGridBox({ ...resp.active_grid_box, visible: true }, { skipBackendSync: true, fromProjectLoad: true });
    }

    if (
      resp.active_batch_report &&
      (!targetComplex ||
        String(resp.active_batch_report.complex_id || '').toUpperCase() ===
          String(targetComplex).toUpperCase())
    ) {
      if (
        !resp.active_batch_report.provenance_tier &&
        String(resp.active_batch_report.engine_mode || '').toLowerCase().startsWith('showcase:')
      ) {
        resp.active_batch_report.provenance_tier = 'ILLUSTRATIVE';
      }
      $c.activeBatchReport = resp.active_batch_report;
      $c.activeBatchId = resp.active_batch_report.batch_id;
      $c.ui.setBatchReport(resp.active_batch_report);
    } else {
      $c.activeBatchReport = null;
      $c.activeBatchId = null;
      $c.ui.setBatchReport?.(null);
    }

    if (
      resp.active_docking_result &&
      (!targetComplex ||
        String(resp.active_docking_result.complex_id || '').toUpperCase() ===
          String(targetComplex).toUpperCase())
    ) {
      try {
        await $c.applyCompletedDockingResult(resp.active_docking_result, { fromProjectLoad: true });
        const bmPose = bookmark?.selected_pose_id;
        if (
          bmPose != null &&
          Number(bmPose) !== Number($c.activePose?.pose_id) &&
          resp.active_docking_result.poses?.some((p) => Number(p.pose_id) === Number(bmPose))
        ) {
          await $c.selectPose(Number(bmPose));
        }
      } catch (dockRestoreErr) {
        $c.reportError(dockRestoreErr);
      }
    }

    const userChangedTabDuringLoad = $c.userTabSwitchSeq !== tabSeqAtOpen;
    const targetTab = userChangedTabDuringLoad
      ? $c.activeTab
      : bookmark?.active_tab &&
          ['docking', 'analyze', 'studio', 'md', 'affinity'].includes(bookmark.active_tab)
        ? bookmark.active_tab
        : $c.activeTab;

    // KS-79: Never let a passive/background MD session inside a .kiteproj archive hijack a permanent
    // receptor (e.g., FEPDB / FE B:161 / HydroSite). Activate MD view ONLY when the bookmark explicitly
    // saved an active MD view or Tab 4 (MD Analysis) was active.
    const mdPlan = $c.resolveProjectMdRestorePlan(bookmark, resp.restored_md_sessions, targetTab);
    if (mdPlan.shouldAttachMd && mdPlan.targetSession) {
      // Classify restored MD session strictly from its own intrinsic markers (never contaminate a genuine MD
      // trajectory in a mixed project with an unrelated illustrative affinity/batch provenance tier).
      const reportMdProv =
        resp.active_md_report &&
        resp.active_md_report.session_id === mdPlan.targetSession.session_id
          ? resp.active_md_report.provenance_tier
          : null;
      if (!mdPlan.targetSession.provenance_tier) {
        if (reportMdProv) {
          mdPlan.targetSession.provenance_tier = reportMdProv;
        } else if (
          String(mdPlan.targetSession.title || '').toLowerCase().includes('illustrative') ||
          String(mdPlan.targetSession.session_id || '').toLowerCase().includes('pocket_demo')
        ) {
          mdPlan.targetSession.provenance_tier = 'ILLUSTRATIVE';
        }
      }
      const opened = await $c.finishOpenMdSession(mdPlan.targetSession, {
        activateView: mdPlan.activateView,
        initialFrameIndex: mdPlan.initialFrameIndex,
        fromProjectLoad: true,
      });
      if (
        opened &&
        mdPlan.allowReportAttach &&
        resp.active_md_report &&
        resp.active_md_report.session_id === mdPlan.targetSession.session_id
      ) {
        if (mdPlan.targetSession.provenance_tier && !resp.active_md_report.provenance_tier) {
          resp.active_md_report.provenance_tier = mdPlan.targetSession.provenance_tier;
        }
        $c.mdReport = resp.active_md_report;
        $c.mdActiveRefFrame = Number(resp.active_md_report.reference_frame ?? 0);
        $c.mdActiveAlignMode = resp.active_md_report.align_mode || $c.MdAlignMode.Backbone;
        $c.mdFrameStateRev += 1;
        $c.mdFrameCache.clear();
        $c.mdInflightFrames.clear();
        $c.ui.setMdAnalysisReport?.(resp.active_md_report, null, { syncInputs: true });
        await $c.seekMdFrame(mdPlan.initialFrameIndex, { uiOnly: !mdPlan.activateView }).catch(() => {});
      }
    } else if ($c.mdSession || $c.mdActiveViewMode || $c.mdTopologyPdb || $c.mdReport) {
      $c.stopMdStoryboardPreview();
      $c.workspaceResetEpoch = Number($c.workspaceResetEpoch ?? 0) + 1;
      $c.mdSession = null;
      $c.mdActiveViewMode = false;
      $c.mdSyncedFrameKey = '';
      $c.mdSyncedComplexId = '';
      $c.mdTopologyPdb = null;
      $c.mdReport = null;
      $c.mdStoryboard = { version: 1, title: 'MD Scenario', templateId: null, shots: [], totalDurationSec: 0 };
      $c.mdGeometryReport = null;
      $c.md2dOccupancyDiagram = null;
      $c.mdFrameCache.clear();
      $c.mdInflightFrames.clear();
      $c.mdLastTickMs = 0;
      $c.mdFrameIndex = 0;
      $c.mdActiveRefFrame = 0;
      $c.mdActiveAlignMode = $c.MdAlignMode.Backbone;
      $c.mdAnalyzeGuard.invalidate();
      $c.hydrositeGuard.invalidate();
      $c.ui.resetAnalysisPanels?.({ scope: 'md' });
      if ($c.molstarInitialized) void $c.molstar.setHydrositeOverlay?.([]);
      $c.mdFrameStateRev += 1;
      $c.ui.setMdSession?.(null);
      $c.ui.setMdStoryboard?.($c.mdStoryboard);
      $c.ui.setMdStoryboardKeyMoments?.([]);
    }

    if (bookmark?.md_storyboard && Array.isArray(bookmark.md_storyboard.shots) && bookmark.md_storyboard.shots.length > 0) {
      try {
        const totalFrames = Math.max(1, Number($c.mdSession?.frame_count ?? 1));
        const fallbackCamera = $c.molstarInitialized ? $c.molstar.getCameraSnapshot?.([0, 0, 0]) : null;
        $c.mdStoryboard = $c.parseMdStoryboardJson(bookmark.md_storyboard, { totalFrames, fallbackCamera });
        $c.ui.setMdStoryboard?.($c.mdStoryboard);
      } catch {
        // Ignore malformed legacy storyboard entries
      }
    }

    if (resp.manifest?.hit_triage && typeof resp.manifest.hit_triage === 'object') {
      $c.ui.setHitTriageSnapshot?.(resp.manifest.hit_triage);
    } else {
      $c.ui.setHitTriageSnapshot?.({});
    }
    if (bookmark?.residue_label_config && typeof bookmark.residue_label_config === 'object') {
      $c.setResidueLabelConfig(bookmark.residue_label_config);
    }
    if (Array.isArray(bookmark?.measurements) && bookmark.measurements.length > 0) {
      $c.activeMeasurements = [...bookmark.measurements];
      $c.ui.setMeasurements($c.activeMeasurements);
      if ($c.molstarInitialized) {
        $c.molstar.setMeasurements?.($c.activeMeasurements);
      }
      $c.syncResidueLabels();
    }

    const restoredCamera = $c.normalizeBookmarkCameraSnapshot(bookmark?.camera);
    if (restoredCamera && $c.molstarInitialized && !$c.molstarShowingMd) {
      $c.molstar.setCameraSnapshot?.(restoredCamera, $c.activeLigandCentroid);
    }

    const nextAppearance = $c.resolveSceneAppearanceFromBookmark($c.createDefaultSceneAppearance(), bookmark, {
      activeSceneSnapshot: $c.lastActiveSceneAppearance,
    });
    await $c.updateSceneAppearance(nextAppearance, {
      syncMolstar: true,
      syncStudio: targetTab !== 'studio',
    });
    $c.ui.setViewOptics?.($c.activeSceneAppearance.viewOptics);

    if (targetTab === 'studio') {
      await switchTab('studio', { cameraSnapshot: restoredCamera });
    } else {
      if (targetTab !== $c.activeTab) {
        await switchTab(targetTab);
      } else if (mdPlan.activateView && targetTab === 'analyze' && $c.mdSession && $c.mdTopologyPdb) {
        await $c.syncActiveMdFrameToWorkspace({ targetTab: 'analyze' });
        if ($c.molstarInitialized) {
          await $c.molstar.setGridBox({
            center: $c.activeGridBox.center,
            size: $c.activeGridBox.size,
            visible: false,
          });
          requestAnimationFrame(() => $c.molstar.resize());
          $c.updateMolstarPill();
        }
      } else if (mdPlan.activateView && targetTab === 'md' && $c.mdSession && $c.mdTopologyPdb && !$c.molstarShowingMd) {
        await $c.ensureMolstar();
        await $c.ensureMdIntoMolstar();
        await $c.seekMdFrame(mdPlan.initialFrameIndex).catch(() => {});
        $c.updateMolstarPill();
      }
      if (restoredCamera && $c.molstarInitialized && !$c.molstarShowingMd) {
        $c.molstar.setCameraSnapshot?.(restoredCamera, $c.activeLigandCentroid);
        const vo = $c.normalizeViewOptics($c.activeSceneAppearance?.viewOptics);
        const viewDependentSlice =
          vo.sliceMode === 'view-plane' ||
          vo.sliceMode === 'view-slab' ||
          (vo.sliceMode === 'pocket-sphere' && Math.abs(vo.sliceOffset) > 1e-4);
        if (viewDependentSlice && typeof $c.molstar.setViewOptics === 'function') {
          await $c.molstar.setViewOptics(vo, { replace: true });
        }
      }
    }

    if (resp.manifest?.campaign) {
      $c.ui.loadCampaignSpec?.(resp.manifest.campaign);
    }
    await refreshProjectAudit();
    const integ = resp.integrity;
    const hasWarnings =
      integ &&
      (!integ.verified ||
        (integ.binary_drift_warnings?.length || 0) > 0 ||
        (integ.fixture_drift_warnings?.length || 0) > 0 ||
        (integ.missing_external_trajectories?.length || 0) > 0);
    if (hasWarnings) {
      $c.ui.openProjectModal?.();
    }
    return resp;
  }

  async function saveProject(opts = {}) {
    try {
      $c.ui.clearError();
      $c.ui.setProjectBusy?.(true);
      const uiOpts = $c.ui.getProjectSaveOptions?.() || {};
      const gridBoxesObj = {};
      for (const [cid, gb] of $c.receptorGridBoxes.entries()) {
        if (cid && !$c.isEphemeralComplexId(cid) && Array.isArray(gb?.center) && Array.isArray(gb?.size)) {
          gridBoxesObj[String(cid).toUpperCase()] = {
            center: [...gb.center],
            size: [...gb.size],
            padding_angstrom: Number(gb.padding_angstrom ?? 4.0),
          };
        }
      }
      if (
        $c.activeComplex &&
        !$c.isEphemeralComplexId($c.activeComplex) &&
        Array.isArray($c.activeGridBox?.center) &&
        Array.isArray($c.activeGridBox?.size)
      ) {
        gridBoxesObj[String($c.activeComplex).toUpperCase()] = {
          center: [...$c.activeGridBox.center],
          size: [...$c.activeGridBox.size],
          padding_angstrom: Number($c.activeGridBox.padding_angstrom ?? 4.0),
        };
      }
      const req = {
        title: opts.title ?? uiOpts.title ?? 'KITE Studio Session',
        notes: opts.notes !== undefined ? opts.notes : uiOpts.notes ?? null,
        md_trajectory_policy:
          opts.md_trajectory_policy ?? opts.mdPolicy ?? uiOpts.md_trajectory_policy ?? 'auto_threshold',
        auto_embed_max_bytes: opts.auto_embed_max_bytes ?? null,
        bookmark: opts.bookmark !== undefined ? opts.bookmark : collectProjectBookmark(),
        campaign: opts.campaign !== undefined ? opts.campaign : $c.ui.getCampaignSpec?.() ?? null,
        grid_boxes: gridBoxesObj,
        hit_triage: opts.hit_triage !== undefined ? opts.hit_triage : $c.ui.getHitTriageSnapshot?.() ?? {},
      };
      const res = await $c.bridge.saveProject(req);
      if (res?.saved === false && !res?.cancelled) {
        const err = new Error(res.error || 'Failed to save .kiteproj archive.');
        $c.reportError(err);
        return res;
      }
      if (!res?.cancelled) {
        await refreshProjectAudit();
      }
      return res;
    } catch (err) {
      $c.reportError(err);
      throw err;
    } finally {
      $c.ui.setProjectBusy?.(false);
    }
  }

  async function openProject(fileOrNull = null) {
    const tabSeqAtOpen = $c.userTabSwitchSeq;
    try {
      $c.ui.clearError();
      $c.ui.setProjectBusy?.(true);
      const res = await $c.bridge.loadProject(fileOrNull);
      if (!res || res.cancelled || !res.response) {
        return res;
      }
      await applyLoadedProjectResponse(res.response, { tabSeqAtOpen });
      return res;
    } catch (err) {
      $c.reportError(err);
      throw err;
    } finally {
      $c.ui.setProjectBusy?.(false);
    }
  }

  async function clearWorkspace() {
    const activeOps = typeof $c.getActiveBlockingOperations === 'function'
      ? $c.getActiveBlockingOperations()
      : ($c.mdMovieRendering ? ['MD movie rendering in progress'] : []);
    if (activeOps.length > 0) {
      $c.reportError(new Error(`Cannot clear scene while operation is active: ${activeOps.join('; ')}.`));
      return false;
    }
    try {
      $c.ui.clearError();
      $c.ui.setProjectBusy?.(true);
      await $c.bridge.resetWorkspace();

      $c.selectComplexGuard.invalidate();
      $c.invalidateWorkContext('project', { clearTab5: true });
      stopPoseStream();
      $c.stopMdPlayback();
      $c.stopMdStoryboardPreview();

      $c.activeComplex = null;
      $c.restoredProjectProvenanceTier = null;
      $c.activeLoadedPayload = null;
      $c.activeLigandCentroid = [0, 0, 0];
      $c.activeReceptorPrep = null;
      $c.activeMutationCofactorTarget = null;
      $c.activeGridBox = { center: [0, 0, 0], size: [20, 20, 20], padding_angstrom: 4.0, visible: true };
      $c.activeDockingResult = null;
      $c.activePose = null;
      $c.showCrystalOverlay = true;
      $c.activeInteractions = [];
      $c.activeSequenceReport = null;
      $c.activeMeasurementMode = 'off';
      $c.pendingMeasureAtoms = [];
      $c.activeMeasurements = [];
      $c.activeResidueLabels = [];
      $c.activeSelectedResidue = null;
      $c.activeSelectedResidues = [];

      $c.ligandLibrary = [];
      $c.ligandUploadRevMap.clear();
      $c.ligandLibrarySeq += 1;
      $c.receptorUploadSeq += 1;
      $c.activeBatchReport = null;
      $c.activeBatchId = null;
      $c.activeBatchLigandId = null;
      $c.activeBatchLigandTopology = null;
      $c.activeBatchRowFailed = null;
      $c.receptorGridBoxes.clear();
      $c.activeMultiProteinReport = null;
      $c.activeMultiProteinMatrixId = null;
      $c.activeDiagram2dReport = null;
      $c.activePoseComparisonReport = null;
      $c.latestSurfaceMetrics = null;
      $c.latestSurfaceMetricsKey = null;
      $c.cachedLigandMeshKey = null;
      $c.cachedLigandMeshChunk = null;
      $c.ligandStyleManuallyChosen = false;
      $c.ligandStyleAutoRedock = false;

      $c.workspaceResetEpoch = Number($c.workspaceResetEpoch ?? 0) + 1;
      $c.mdSession = null;
      $c.mdActiveViewMode = false;
      $c.mdSyncedFrameKey = '';
      $c.mdSyncedComplexId = '';
      $c.mdPreViewPermanentComplexId = null;
      $c.ephemeralComplexIds.clear();
      $c.mdTopologyPdb = null;
      $c.mdReport = null;
      $c.mdFrameCache.clear();
      $c.mdInflightFrames.clear();
      $c.mdFrameIndex = 0;
      $c.mdActiveRefFrame = 0;
      $c.mdActiveAlignMode = $c.MdAlignMode.Backbone;
      $c.mdFrameStateRev += 1;
      $c.mdPendingSeekIndex = null;
      $c.mdGeometryReport = null;
      $c.md2dOccupancyDiagram = null;
      $c.mdBindingEnergyReport = null;
      $c.mdThermodynamicsReport = null;
      $c.mdComparisonReport = null;
      $c.mdRmsfHeatmapActive = false;
      $c.mdRmsfPrevResidueColors = null;
      $c.mdStoryboard = { version: 1, title: 'MD Scenario', templateId: null, shots: [], totalDurationSec: 0 };

      $c.bridge._rawPdbCache?.clear?.();
      $c.sessionMethodsLedger = $c.createEmptyMethodsLedger();
      resetDocumentStudioSession({ resetAppearance: true });

      $c.molstarLoadedComplexId = null;
      $c.molstarShowingMd = false;
      if ($c.molstarInitialized && typeof $c.molstar.clearScene === 'function') {
        await $c.molstar.clearScene().catch(() => {});
      }

      $c.studioComplexId = null;
      $c.studioLoadedEntityId = null;
      $c.studioLoadedPoseKey = null;
      $c.hasSyncedCamera = false;
      if ($c.studioInitialized && typeof $c.engine.clearScene === 'function') {
        await $c.engine.clearScene().catch(() => {});
      }

      const freshComplexes = await $c.bridge.listComplexes().catch(() => []);
      $c.complexInventory = Array.isArray(freshComplexes)
        ? freshComplexes.map((c) => ({
            ...c,
            title: $c.COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
          }))
        : [];
      $c.ui.setComplexOptions($c.complexInventory, '');
      $c.ui.setMeasurementMode?.('off');
      $c.ui.resetWorkspaceUi?.();
      $c.ui.setMdStoryboard?.($c.mdStoryboard);
      $c.ui.setMdStoryboardKeyMoments?.([]);
      $c.syncAnalyzeLigandTargetGuard();
      $c.updateMolstarPill();
      return true;
    } catch (err) {
      $c.reportError(err);
      return false;
    } finally {
      $c.ui.setProjectBusy?.(false);
    }
  }

  async function switchTab(tab, options = {}) {
    if (!['docking', 'analyze', 'studio', 'md', 'affinity'].includes(tab)) {
      throw new Error(`Invalid tab: ${tab}`);
    }
    $c.ui.hideViewerContextMenu?.();
    if (tab !== 'md' && $c.mdPlaying) {
      $c.stopMdPlayback();
    }
    if (tab !== 'md' && $c.mdStoryboardPreviewing) {
      $c.stopMdStoryboardPreview();
    }
    const explicitCameraSnap = $c.normalizeBookmarkCameraSnapshot(options?.cameraSnapshot);
    const preSwitchWorldCam =
      $c.molstarInitialized && ($c.molstarShowingMd || $c.molstarLoadedComplexId === $c.activeComplex)
        ? $c.molstar.getCameraSnapshot?.([0, 0, 0])
        : null;
    let preSwitchMolstarSnap = explicitCameraSnap;
    if (
      !preSwitchMolstarSnap &&
      tab === 'studio' &&
      $c.activeComplex &&
      $c.molstarInitialized &&
      !$c.molstarShowingMd &&
      $c.molstarLoadedComplexId === $c.activeComplex
    ) {
      const voNow = $c.normalizeViewOptics($c.activeSceneAppearance?.viewOptics);
      const viewDependentSlice =
        voNow.sliceMode === 'view-plane' ||
        voNow.sliceMode === 'view-slab' ||
        (voNow.sliceMode === 'pocket-sphere' && Math.abs(voNow.sliceOffset) > 1e-4);
      if (!$c.hasSyncedCamera || viewDependentSlice) {
        preSwitchMolstarSnap = $c.molstar.getCameraSnapshot($c.activeLigandCentroid);
      }
    }
    const useActiveMdFrame = Boolean($c.mdActiveViewMode && $c.mdSession && $c.mdTopologyPdb);
    $c.activeTab = tab;
    $c.ui.setActiveTab(tab);

    if (tab === 'docking' || tab === 'affinity') {
      // KS-33: Docking & Affinity tabs operate on permanent docking targets, never transient MD preview frames.
      $c.mdActiveViewMode = false;
      if ($c.isEphemeralComplexId($c.activeComplex)) {
        const restoreId =
          $c.mdPreViewPermanentComplexId &&
          $c.complexInventory.some((c) => c.id === $c.mdPreViewPermanentComplexId)
            ? $c.mdPreViewPermanentComplexId
            : $c.complexInventory[0]?.id || null;
        if (restoreId) {
          $c.molstarShowingMd = false;
          await selectComplex(restoreId, { preserveMdSession: true });
        }
      }
      if (!$c.activeComplex) {
        $c.ui.setWelcomeVisible?.(true);
      } else {
        $c.ui.setWelcomeVisible?.(false);
        if (!$c.molstarInitialized || $c.molstarShowingMd || $c.molstarLoadedComplexId !== $c.activeComplex) {
          $c.molstarShowingMd = false;
          await loadComplexIntoMolstar($c.activeComplex);
          await $c.molstar.applySceneAppearance?.($c.activeSceneAppearance);
        }
        await $c.molstar.setGridBox({
          center: $c.activeGridBox.center,
          size: $c.activeGridBox.size,
          visible: tab === 'docking' && $c.activeGridBox.visible,
        });
        requestAnimationFrame(() => $c.molstar.resize());
        $c.updateMolstarPill();
      }
    } else if (tab === 'analyze') {
      if (useActiveMdFrame) {
        $c.ui.setWelcomeVisible?.(false);
        await $c.syncActiveMdFrameToWorkspace({ targetTab: tab, preserveWorldCam: preSwitchWorldCam });
        if ($c.molstarInitialized) {
          await $c.molstar.setGridBox({
            center: $c.activeGridBox.center,
            size: $c.activeGridBox.size,
            visible: false,
          });
          requestAnimationFrame(() => $c.molstar.resize());
          $c.updateMolstarPill();
        }
      } else if (!$c.activeComplex) {
        $c.ui.setWelcomeVisible?.(true);
      } else {
        $c.ui.setWelcomeVisible?.(false);
        if (!$c.molstarInitialized || $c.molstarShowingMd || $c.molstarLoadedComplexId !== $c.activeComplex) {
          $c.molstarShowingMd = false;
          await loadComplexIntoMolstar($c.activeComplex);
          await $c.molstar.applySceneAppearance?.($c.activeSceneAppearance);
        }
        await $c.molstar.setGridBox({
          center: $c.activeGridBox.center,
          size: $c.activeGridBox.size,
          visible: false,
        });
        requestAnimationFrame(() => $c.molstar.resize());
        $c.updateMolstarPill();
      }
    } else if (tab === 'md' && !$c.isWebEdition) {
      if ($c.mdSession && $c.mdTopologyPdb) {
        $c.mdActiveViewMode = true;
        $c.ui.setWelcomeVisible?.(false);
      } else if (!$c.activeComplex) {
        $c.ui.setWelcomeVisible?.(true);
      }
      if ($c.activeComplex || $c.mdSession) {
        await $c.ensureMolstar();
        if ($c.mdSession && $c.mdTopologyPdb && !$c.molstarShowingMd) {
          await $c.ensureMdIntoMolstar();
          await $c.seekMdFrame($c.mdFrameIndex).catch(() => {});
          if (preSwitchWorldCam) {
            $c.molstar.setCameraSnapshot?.(preSwitchWorldCam, [0, 0, 0]);
          }
        } else if (
          !$c.mdSession &&
          $c.activeComplex &&
          ($c.molstarShowingMd || $c.molstarLoadedComplexId !== $c.activeComplex)
        ) {
          $c.molstarShowingMd = false;
          await loadComplexIntoMolstar($c.activeComplex);
          await $c.molstar.applySceneAppearance?.($c.activeSceneAppearance);
          await $c.molstar.setGridBox({
            center: $c.activeGridBox.center,
            size: $c.activeGridBox.size,
            visible: false,
          });
        } else {
          await $c.molstar.setGridBox({
            center: $c.activeGridBox.center,
            size: $c.activeGridBox.size,
            visible: false,
          });
        }
        requestAnimationFrame(() => $c.molstar.resize());
        $c.updateMolstarPill();
      }
    } else if (tab === 'studio') {
      if (useActiveMdFrame) {
        $c.ui.setWelcomeVisible?.(false);
        const syncedOk = await $c.syncActiveMdFrameToWorkspace({
          targetTab: 'studio',
          preserveWorldCam: preSwitchWorldCam,
        });
        if (syncedOk && $c.activeComplex) {
          await $c.ensureStudioReady({ cameraSnapshot: explicitCameraSnap || null });
        }
        if ($c.studioInitialized && $c.ui.canvas.parentElement) {
          const rect = $c.ui.canvas.parentElement.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0 && !$c.FIXED_WIDTH && !$c.FIXED_HEIGHT) {
            $c.engine.resize(rect.width, rect.height);
          }
        }
        if ($c.studioInitialized && explicitCameraSnap) {
          await $c.engine.applyCameraSnapshot(explicitCameraSnap);
          $c.hasSyncedCamera = true;
          $c.syncResidueLabels();
          $c.refreshSideViewProfiles('studio');
          $c.ui.setStudioSyncStatus('Restored from Project', 'ok');
        } else if ($c.studioInitialized && preSwitchWorldCam) {
          const engCentroid = $c.engine.getLigandCentroid?.() || $c.activeLigandCentroid;
          const syncedSnap = $c.crystalToStudioCamera(preSwitchWorldCam, engCentroid);
          await $c.engine.applyCameraSnapshot(syncedSnap);
          $c.hasSyncedCamera = true;
          $c.syncResidueLabels();
          $c.refreshSideViewProfiles('studio');
          $c.ui.setStudioSyncStatus('Synced from MD Frame', 'ok');
        }
      } else if (!$c.activeComplex) {
        $c.ui.setWelcomeVisible?.(true);
      } else {
        $c.ui.setWelcomeVisible?.(false);
        const prevStudioComplex = $c.studioComplexId;
        await $c.ensureStudioReady({ cameraSnapshot: preSwitchMolstarSnap });
        if ($c.ui.canvas.parentElement) {
          const rect = $c.ui.canvas.parentElement.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0 && !$c.FIXED_WIDTH && !$c.FIXED_HEIGHT) {
            $c.engine.resize(rect.width, rect.height);
          }
        }
        if (explicitCameraSnap) {
          await $c.engine.applyCameraSnapshot(explicitCameraSnap);
          $c.hasSyncedCamera = true;
          $c.syncResidueLabels();
          $c.refreshSideViewProfiles('studio');
          $c.ui.setStudioSyncStatus('Restored from Project', 'ok');
        } else if (preSwitchMolstarSnap && prevStudioComplex === $c.activeComplex) {
          const engCentroid = $c.engine.getLigandCentroid?.();
          const syncedSnap =
            $c.molstarInitialized && $c.molstarLoadedComplexId === $c.activeComplex && Array.isArray(engCentroid)
              ? $c.molstar.getCameraSnapshot(engCentroid)
              : preSwitchMolstarSnap;
          await $c.engine.applyCameraSnapshot(syncedSnap || preSwitchMolstarSnap);
          $c.hasSyncedCamera = true;
          $c.syncResidueLabels();
          $c.refreshSideViewProfiles('studio');
          $c.ui.setStudioSyncStatus('Synced from Mol*', 'ok');
        } else if (preSwitchMolstarSnap) {
          $c.refreshSideViewProfiles('studio');
        }
      }
    }
    $c.bumpUiRevision();
    return $c.activeTab;
  }

  async function loadComplexIntoMolstar(id, opts = {}) {
    await $c.ensureMolstar();
    $c.molstarShowingMd = false;
    const meta =
      $c.complexInventory.find((c) => c.id.toUpperCase() === id.toUpperCase()) ||
      $c.COMPLEX_CONFIGS[id] ||
      {};
    const ligandRes = meta.ligand_res || meta.ligandRes || undefined;
    const title = meta.title || id;

    let rawPdb = $c.activeLoadedPayload?.pdbText || null;
    if (!rawPdb && !$c.activeLoadedPayload?.parsedComplex) {
      rawPdb = await $c.bridge.loadRawPdbText(id).catch(() => null);
    }

    const molMeta = {
      complexId: id,
      ligandRes,
      title,
    };
    if (Number.isFinite(Number(opts?.mdFrameIndex))) {
      molMeta.mdFrameIndex = Math.max(0, Math.round(Number(opts.mdFrameIndex)));
    }
    const molRes = await $c.molstar.loadPdbText(rawPdb || $c.activeLoadedPayload, molMeta);
    $c.molstarLoadedComplexId = id;
    if (Array.isArray(molRes?.ligandCentroid) && molRes.ligandCentroid.length === 3) {
      $c.activeLigandCentroid = molRes.ligandCentroid;
    }
    $c.molstar.resize();
    if (typeof requestAnimationFrame === 'function') {
      requestAnimationFrame(() => $c.molstar.resize());
    }
  }

  function resetDocumentStudioSession({ resetAppearance = false } = {}) {
    $c.studioDocumentEpoch += 1;
    if ($c.studioInitialized) {
      $c.engine.resetDocumentTransientState?.();
    }
    $c.ui.resetStudioDocumentSession?.();
    if (resetAppearance) {
      $c.activeSceneAppearance = $c.resetArtisticStateForNewDocument($c.activeSceneAppearance);
      $c.activePreset = $c.activeSceneAppearance.presetId;
      if ($c.activeSceneAppearance.presetId === 'active-scene') {
        $c.lastActiveSceneAppearance = $c.normalizeSceneAppearance($c.activeSceneAppearance);
      }
      $c.ui.setSceneAppearance($c.activeSceneAppearance);
      $c.ui.setViewOptics?.($c.activeSceneAppearance.viewOptics);
    }
  }

  async function selectComplex(id, options = {}) {
    if (!id) return;
    const prevComplexId = $c.activeComplex;
    const isEph = Boolean(options?.ephemeralPreview || $c.isEphemeralComplexId(id));
    const isDistinctPermanentComplex =
      !isEph &&
      !options?.fromProjectLoad &&
      !options?.fromMdSync &&
      !options?.preserveStudioMode &&
      prevComplexId &&
      String(prevComplexId).toUpperCase() !== String(id).toUpperCase();
    const isNewDocument = Boolean(options?.forceNewDocument) || isDistinctPermanentComplex;
    if (!options?.fromMdSync && !options?.preserveMdSession) {
      $c.mdActiveViewMode = false;
    }
    if (!isEph) {
      $c.mdPreViewPermanentComplexId = id;
    }
    $c.ui.setWelcomeVisible?.(false);
    const selectRev = $c.selectComplexGuard.next();
    try {
      stopPoseStream();
      $c.ui.clearError();
      $c.ui.clearStereoConfirmPrompt?.();
      $c.activeComplex = id;
      if (isNewDocument) {
        // AR-04 + F01: Switching to a different independent complex or starting a new document
        // resets to clean Scientific default AND isolates Freestyle draft/Undo/Redo/A-B/HDRI/masks.
        resetDocumentStudioSession({ resetAppearance: true });
      }
      if (!isEph) {
        $c.ui.setSelectedComplex(id);
      }

      $c.activeDockingResult = null;
      if (
        !isEph &&
        $c.activeBatchReport &&
        String($c.activeBatchReport.complex_id || '').toUpperCase() !== String(id).toUpperCase()
      ) {
        $c.activeBatchReport = null;
        $c.activeBatchId = null;
        $c.ui.setBatchReport?.(null);
      }
      $c.invalidateWorkContext('complex', {
        reason: `Switched target to ${id}`,
        clearTab5: !isEph,
      });
      $c.activePoseComparisonReport = null;
      $c.ui.setPoseComparisonReport?.(null);
      $c.activePose = null;
      $c.showCrystalOverlay = true;
      $c.activeBatchLigandId = null;
      $c.activeBatchLigandTopology = null;
      $c.activeBatchRowFailed = null;
      $c.syncAnalyzeLigandTargetGuard();
      $c.studioLoadedPoseKey = null;
      $c.hasSyncedCamera = false;
      $c.activeMeasurements = [];
      $c.pendingMeasureAtoms = [];
      if (Object.keys($c.activeResidueLabelConfig.labelOffsets || {}).length > 0) {
        $c.activeResidueLabelConfig = $c.normalizeResidueLabelConfig({
          ...$c.activeResidueLabelConfig,
          labelOffsets: {},
        });
        $c.ui.setResidueLabelConfig($c.activeResidueLabelConfig);
      }
      if ($c.molstarInitialized) {
        void $c.molstar.setPendingMeasurementAtoms?.([]);
      }
      $c.activeSuperposeResult = null;
      $c.latestSurfaceMetrics = null;
      $c.latestSurfaceMetricsKey = null;
      $c.surfaceMetricsReqSeq += 1;
      $c.ligandSurfaceReqSeq += 1;
      $c.cachedLigandMeshKey = null;
      $c.cachedLigandMeshChunk = null;
      $c.ligandStyleManuallyChosen = false;
      $c.ligandColorManuallyChosen = false;
      $c.activeAnalyzeLigandTarget = 'pose';
      $c.ui.setAnalyzeLigandTarget?.('pose');
      if ($c.ligandStyleAutoRedock || $c.ligandColorAutoRedock) {
        const nextStyle = $c.ligandStyleAutoRedock ? 'ball-and-stick' : $c.activeSceneAppearance.ligandStyle;
        const nextLigColor = $c.ligandColorAutoRedock
          ? '#d97706'
          : $c.activeSceneAppearance.components?.ligand?.color;
        $c.ligandStyleAutoRedock = false;
        $c.ligandColorAutoRedock = false;
        $c.activeSceneAppearance = $c.normalizeSceneAppearance({
          ...$c.activeSceneAppearance,
          ligandStyle: nextStyle,
          components: {
            ...$c.activeSceneAppearance.components,
            ligand: {
              ...$c.activeSceneAppearance.components?.ligand,
              color: nextLigColor,
            },
          },
        });
        if ($c.activeSceneAppearance.presetId === 'active-scene') {
          $c.lastActiveSceneAppearance = $c.normalizeSceneAppearance($c.activeSceneAppearance);
        }
        $c.ui.setSceneAppearance($c.activeSceneAppearance);
        if ($c.molstarInitialized) {
          $c.molstar.setRepresentations?.({
            ligandStyle: nextStyle,
            ligandColor: nextLigColor,
          });
        }
      }
      $c.ui.setCrystalOverlayVisible?.(true);
      $c.ui.setDockingResult(null);
      $c.ui.setDockingProgress?.(null);
      $c.ui.setPendingMeasurementAtoms([]);
      $c.ui.setMeasurements([]);
      $c.ui.clearSuperposeResult?.();
      $c.ui.setSurfaceMetrics?.(null);
      if ($c.molstarInitialized) {
        $c.molstar.setMeasurements?.([]);
      }
      $c.ui.setStudioSyncStatus('Default View', '');

      $c.activeLoadedPayload = await $c.bridge.loadComplexPdb(id);
      if (!$c.selectComplexGuard.isCurrent(selectRev)) return;
      if (Array.isArray($c.activeLoadedPayload?.parsedComplex?.centroid)) {
        $c.activeLigandCentroid = $c.activeLoadedPayload.parsedComplex.centroid;
      }

      $c.activeSelectedResidue = null;
      $c.activeSelectedResidues = [];
      $c.ui.setSelectedResidues?.([], { emit: false });
      $c.activeSceneAppearance = $c.normalizeSceneAppearance({
        ...$c.activeSceneAppearance,
        residueOverrides: $c.createDefaultResidueOverrides(),
      });
      if ($c.activeSceneAppearance.presetId === 'active-scene') {
        $c.lastActiveSceneAppearance = $c.normalizeSceneAppearance($c.activeSceneAppearance);
      }
      $c.ui.setSceneAppearance($c.activeSceneAppearance);
      if ($c.molstarInitialized) {
        $c.molstar.setSelectedResidues?.([]);
      }

      const isMolstarTab =
        $c.activeTab === 'docking' ||
        $c.activeTab === 'analyze' ||
        $c.activeTab === 'affinity' ||
        ($c.activeTab === 'md' && !$c.isWebEdition && !($c.mdSession && $c.mdTopologyPdb));
      if (isMolstarTab || $c.molstarInitialized) {
        await loadComplexIntoMolstar(id, { mdFrameIndex: options?.mdFrameIndex });
        await $c.molstar.applySceneAppearance?.($c.activeSceneAppearance);
        if (options?.preserveMolstarWorldCam) {
          $c.molstar.setCameraSnapshot?.(options.preserveMolstarWorldCam, [0, 0, 0]);
        }
        if ($c.activeSceneAppearance.ligandStyle === 'surface') {
          void $c.refreshLigandSurfaceMesh();
        }
      }

      // Fetch deterministic Rust prep, auto grid box, interactions, sequence, and 2D diagram in parallel
      const [prep, autoBox, interactions, seqReport, diagramReport] = await Promise.all([
        $c.bridge.getReceptorPrep(id, $c.ui.getPrepConfig()).catch((err) => {
          if ($c.selectComplexGuard.isCurrent(selectRev)) $c.reportError(err);
          return null;
        }),
        $c.bridge.autoGridBox(id, 4.0).catch(() => null),
        $c.bridge.analyzeInteractions(id, null).catch(() => []),
        typeof $c.bridge.getComplexSequence === 'function'
          ? $c.bridge.getComplexSequence(id, { ligandId: null, centeredCoords: null }).catch(() => null)
          : Promise.resolve(null),
        typeof $c.bridge.getInteractionDiagram2d === 'function'
          ? $c.bridge.getInteractionDiagram2d(id, { ligandId: null, centeredCoords: null }).catch(() => null)
          : Promise.resolve(null),
      ]);
      if (!$c.selectComplexGuard.isCurrent(selectRev)) return;

      if (prep) {
        $c.activeReceptorPrep = prep;
        $c.ui.setReceptorPrep(prep);
        $c.syncAnalyzeLigandTargetGuard();
      }
      const savedBox = !isEph
        ? $c.receptorGridBoxes.get(id) || $c.receptorGridBoxes.get(String(id).toUpperCase())
        : null;
      if (savedBox) {
        await $c.applyGridBox(
          { ...savedBox, visible: true },
          { boxMode: savedBox.box_mode || 'custom', syncMode: false, ephemeralPreview: isEph }
        );
      } else if (autoBox) {
        await $c.applyGridBox(
          { ...autoBox, visible: true },
          { boxMode: 'auto', syncMode: false, skipBackendSync: true, ephemeralPreview: isEph }
        );
      } else if (prep && Number(prep.ligand_atoms || 0) === 0) {
        const blindBox = await $c.bridge.wholeReceptorGridBox(id, 4.0).catch(() => null);
        if (blindBox && $c.selectComplexGuard.isCurrent(selectRev)) {
          await $c.applyGridBox(
            { ...blindBox, visible: true },
            { boxMode: 'blind', syncMode: false, skipBackendSync: true, ephemeralPreview: isEph }
          );
        }
      }
      $c.activeInteractions = Array.isArray(interactions) ? interactions : [];
      $c.ui.setInteractions($c.activeInteractions);
      $c.activeSequenceReport = seqReport || null;
      $c.ui.setSequenceReport($c.activeSequenceReport);
      $c.activeDiagram2dReport = diagramReport || null;
      $c.ui.setDiagram2dReport($c.activeDiagram2dReport);
      $c.syncResidueLabels();
      $c.updateMolstarPill();

      if ($c.activeTab === 'studio' || $c.studioInitialized) {
        await $c.ensureStudioEngine();
        const seqMetals =
          $c.activeSequenceReport?.selectable_atoms?.filter((a) => a.source === 'metal') || [];
        const hasCanonicalMetals =
          Array.isArray($c.activeLoadedPayload?.parsedComplex?.metal_atoms) &&
          $c.activeLoadedPayload.parsedComplex.metal_atoms.length > 0;
        const metalAtoms = !hasCanonicalMetals && seqMetals.length > 0 ? seqMetals : null;
        const syncedStudioCam = options?.preserveMolstarWorldCam
          ? $c.crystalToStudioCamera(options.preserveMolstarWorldCam, $c.activeLigandCentroid)
          : null;
        const studioKey = isEph ? '__md_preview__' : id;
        await $c.engine.setComplexFromPdb(studioKey, $c.activeLoadedPayload, {
          sceneAppearance: $c.activeSceneAppearance,
          resetCamera: !syncedStudioCam,
          cameraSnapshot: syncedStudioCam,
          metalAtoms,
          forceRebuild: true,
        });
        $c.studioComplexId = studioKey;
        $c.studioLoadedEntityId = id;
        $c.studioAppliedAppearanceJson = JSON.stringify($c.activeSceneAppearance);
        const c = $c.engine.getLigandCentroid?.();
        if (Array.isArray(c) && c.length === 3) {
          $c.activeLigandCentroid = c;
        }
        $c.syncResidueLabels();
      }
      $c.notifyBlenderStudioStale();
      $c.bumpUiRevision();
    } catch (err) {
      $c.reportError(err);
    }
  }

  async function selectPreset(presetId, opts = {}) {
    try {
      $c.ui.clearError();
      const applyVisibility = Boolean(opts?.applyVisibility);
      const preserveLighting = opts?.preserveLighting !== false;
      $c.activePreset = presetId;
      if (!$c.isPresetScientificallyNeutral(presetId)) {
        $c.activeSceneAppearance = $c.recallLegacyCinematicInArtistic($c.activeSceneAppearance, presetId);
      } else if (String(presetId || '').startsWith('sci-')) {
        const sciBase =
          $c.activeSceneAppearance.studioMode === 'artistic'
            ? $c.switchStudioModeInAppearance($c.activeSceneAppearance, 'scientific')
            : $c.activeSceneAppearance;
        $c.activeSceneAppearance = $c.applyScientificPresetToAppearance(sciBase, presetId, {
          applyVisibility,
        });
      } else {
        const sciBase =
          $c.activeSceneAppearance.studioMode === 'artistic'
            ? $c.switchStudioModeInAppearance($c.activeSceneAppearance, 'scientific')
            : $c.activeSceneAppearance;
        $c.activeSceneAppearance = $c.applyStylePresetToAppearance(sciBase, presetId, {
          applyVisibility,
          activeSceneSnapshot: $c.lastActiveSceneAppearance,
          preserveLighting,
        });
      }
      if ($c.activeSceneAppearance.presetId === 'active-scene' && $c.activeSceneAppearance.studioMode === 'scientific') {
        $c.lastActiveSceneAppearance = $c.normalizeSceneAppearance($c.activeSceneAppearance);
      }
      $c.ui.setSceneAppearance($c.activeSceneAppearance);
      if ($c.molstarInitialized) {
        await $c.molstar.applySceneAppearance?.($c.extractScientificAppearanceForMolstar($c.activeSceneAppearance));
      }
      await $c.ensureStudioReady();
      await $c.engine.setSceneAppearance($c.activeSceneAppearance, {
        resetCamera: !$c.hasSyncedCamera,
      });
      $c.studioAppliedAppearanceJson = JSON.stringify($c.activeSceneAppearance);
      $c.syncResidueLabels();
      $c.bumpUiRevision();
    } catch (err) {
      $c.reportError(err);
    }
  }

  async function runIpcBench(sizeBytes = 4194304) {
    try {
      $c.ui.clearError();
      const res = await $c.bridge.benchBinaryRoundTrip(sizeBytes);
      $c.lastBenchResult = res;
      $c.ui.setBenchResult(res);
      return res;
    } catch (err) {
      $c.ui.setBenchResult(null, err);
      $c.reportError(err);
      throw err;
    }
  }

  function stopPoseStream() {
    if ($c.activeStream) {
      $c.activeStream.stop();
      $c.ui.setPoseStreamState({
        streaming: false,
        poseInfo: $c.engine.poseInfo,
        stats: $c.activeStream.getStats(),
      });
      $c.activeStream = null;
    }
  }

  async function startPoseStream(count = 60) {
    stopPoseStream();
    $c.ui.clearError();
    await $c.ensureStudioReady();
    const handle = await $c.bridge.startPoseStream(
      $c.activeComplex,
      count,
      async (pose) => {
        await $c.engine.updateLigandPose(pose.coords, pose.scoreKcal, {
          runId: pose.runId,
          poseId: pose.poseId,
          checksumOk: pose.checksumOk,
        });
        $c.ui.setPoseStreamState({
          streaming: Boolean($c.activeStream),
          poseInfo: $c.engine.poseInfo,
          stats: handle.getStats(),
        });
      },
      {
        onComplete: (stats) => {
          if ($c.activeStream === handle) $c.activeStream = null;
          $c.ui.setPoseStreamState({
            streaming: false,
            poseInfo: $c.engine.poseInfo,
            stats,
          });
        },
        onError: (err) => {
          const isDeviceLoss =
            Boolean($c.engine._deviceLost) || /WebGPU device lost/i.test(String(err?.message || err || ''));
          if (isDeviceLoss) {
            $c.ui.stopStudioWindPreview?.({ restoreFrozen: false });
          }
          $c.reportError(err, { isDeviceLoss });
        },
      }
    );
    $c.activeStream = handle;
    $c.ui.setPoseStreamState({
      streaming: true,
      poseInfo: $c.engine.poseInfo,
      stats: handle.getStats(),
    });
    return handle;
  }

  async function togglePoseStream(count = 60) {
    if ($c.activeStream) {
      stopPoseStream();
    } else {
      try {
        await startPoseStream(count);
      } catch (err) {
        $c.reportError(err);
      }
    }
  }
  return { refreshProjectAudit, collectProjectBookmark, applyLoadedProjectResponse, saveProject, openProject, clearWorkspace, switchTab, loadComplexIntoMolstar, resetDocumentStudioSession, selectComplex, selectPreset, runIpcBench, stopPoseStream, startPoseStream, togglePoseStream };
}
