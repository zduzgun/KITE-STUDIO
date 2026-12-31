// SPDX-License-Identifier: Apache-2.0
// Scene appearance sync, Studio cameras, High-Res PNG & Publication Figure Composer, and Blender bridge.

export function createStudioAndBlenderHandlers($c) {
  function resolveEffectiveLigandColor(appearance = $c.activeSceneAppearance) {
    return String(appearance?.components?.ligand?.color || '#d97706').trim().toLowerCase();
  }

  async function refreshLigandSurfaceMesh() {
    if (!$c.molstarInitialized || !$c.activeComplex) return false;
    const wantsSurface =
      $c.activeSceneAppearance?.ligandStyle === 'surface' &&
      $c.activeSceneAppearance?.components?.ligand?.visible !== false;
    if (!wantsSurface) {
      $c.ligandSurfaceReqSeq += 1;
      await $c.molstar.clearLigandSurfaceMesh?.();
      return false;
    }
    const ligSurfMode = $c.activeSceneAppearance.ligandSurfaceMode === 'vdw' ? 'vdw' : 'ses';
    const colorMode =
      $c.activeSceneAppearance.components?.ligand?.colorMode === 'uniform'
        ? 'uniform'
        : ($c.activeSceneAppearance.ligandSurfaceColorMode || 'polarity');
    const uniformColor = resolveEffectiveLigandColor($c.activeSceneAppearance);
    const opacity = Math.min(
      Number($c.activeSceneAppearance.components?.ligand?.opacity ?? 1.0),
      Number($c.activeSceneAppearance.ligandSurfaceOpacity ?? 1.0)
    );
    const vo = $c.normalizeViewOptics($c.activeSceneAppearance?.viewOptics);
    let ligSliceNormal = [0, 0, 1];
    if (vo.sliceMode === 'plane-x') ligSliceNormal = [1, 0, 0];
    else if (vo.sliceMode === 'plane-y') ligSliceNormal = [0, 1, 0];
    else if (vo.sliceMode === 'view-plane' || vo.sliceMode === 'view-slab' || vo.sliceMode === 'pocket-sphere') {
      const snap = $c.molstar.getCameraSnapshot?.($c.activeLigandCentroid);
      if (snap?.position && snap?.target) {
        const fx = snap.target[0] - snap.position[0];
        const fy = snap.target[1] - snap.position[1];
        const fz = snap.target[2] - snap.position[2];
        const len = Math.hypot(fx, fy, fz) || 1;
        ligSliceNormal = [-fx / len, -fy / len, -fz / len];
      }
    }
    const ligRustSliceMode = vo.sliceMode === 'none'
      ? null
      : vo.sliceMode === 'view-slab'
        ? 'slab'
        : vo.sliceMode === 'pocket-sphere'
          ? 'sphere'
          : 'plane';
    const poseKey = $c.activePose
      ? `${$c.activeDockingResult?.run_id ?? 0}:${$c.activePose.pose_id}:${$c.activePose.coords_centered?.length || 0}`
      : 'crystal';
    const sliceKey = vo.sliceMode !== 'none'
      ? `|sl:${vo.sliceMode}:${vo.sliceOffset}:${vo.sliceThickness}:${vo.sliceInvert ? 1 : 0}`
      : '';
    const key = `${$c.activeComplex}|${ligSurfMode}|${$c.activeBatchLigandId || 'native'}|${poseKey}${sliceKey}`;

    if ($c.cachedLigandMeshChunk && $c.cachedLigandMeshKey === key) {
      return await $c.molstar.setLigandSurfaceMesh?.($c.cachedLigandMeshChunk, {
        centroid: $c.activeLigandCentroid,
        colorMode,
        uniformColor,
        opacity,
      });
    }
    if (typeof $c.bridge.computeMolecularSurface !== 'function') {
      return false;
    }
    const ligTarget = $c.resolveActiveAnalyzeLigandRequest();
    if (ligTarget.requires_target_selection || !ligTarget.has_valid_ligand) {
      $c.cachedLigandMeshKey = null;
      $c.cachedLigandMeshChunk = null;
      if ($c.molstarInitialized) {
        await $c.molstar.setLigandSurfaceMesh?.(null);
      }
      return false;
    }
    const seq = ++$c.ligandSurfaceReqSeq;
    try {
      const chunk = await $c.bridge.computeMolecularSurface({
        complex_id: $c.activeComplex,
        scope: 'ligand',
        mode: ligSurfMode,
        probe_radius: ligSurfMode === 'vdw' ? 0.0 : 1.4,
        resolution: 0.22,
        carve_mode: 'none',
        centered_ligand_coords: ligTarget.centered_ligand_coords,
        ligand_id: ligTarget.ligand_id,
        ligand_target_mode: ligTarget.ligand_target_mode,
        smooth_passes: 6,
        slice_mode: ligRustSliceMode,
        slice_normal: ligRustSliceMode ? ligSliceNormal : null,
        slice_center: [0, 0, 0],
        slice_offset: vo.sliceOffset,
        slice_thickness: vo.sliceThickness,
        slice_invert: Boolean(vo.sliceInvert),
      });
      if (seq !== $c.ligandSurfaceReqSeq || !chunk?.positions?.length || !chunk?.indices?.length) {
        return false;
      }
      $c.cachedLigandMeshKey = key;
      $c.cachedLigandMeshChunk = chunk;
      return await $c.molstar.setLigandSurfaceMesh?.(chunk, {
        centroid: $c.activeLigandCentroid,
        colorMode,
        uniformColor,
        opacity,
      });
    } catch (err) {
      console.warn('[KiteStudio] refreshLigandSurfaceMesh failed:', err);
      return false;
    }
  }

  async function updateSceneAppearance(
    nextAppearance,
    { syncMolstar = true, syncStudio = true, fromAutoRedock = false } = {}
  ) {
    try {
      $c.ui.clearError?.();
      const normalized = $c.normalizeSceneAppearance(nextAppearance);
      if (!fromAutoRedock && normalized.ligandStyle !== $c.activeSceneAppearance.ligandStyle) {
        $c.ligandStyleManuallyChosen = true;
        $c.ligandStyleAutoRedock = false;
      }
      if (
        !fromAutoRedock &&
        String(normalized.components?.ligand?.color || '').toLowerCase() !==
          String($c.activeSceneAppearance.components?.ligand?.color || '').toLowerCase()
      ) {
        $c.ligandColorManuallyChosen = true;
        $c.ligandColorAutoRedock = false;
      }
      const prevOverlay = $c.showCrystalOverlay;
      $c.showCrystalOverlay = Boolean(normalized.components?.crystalLigand?.visible ?? true);
      $c.activeSceneAppearance = normalized;
      $c.activePreset = $c.activeSceneAppearance.presetId;
      if ($c.activeSceneAppearance.presetId === 'active-scene') {
        $c.lastActiveSceneAppearance = $c.normalizeSceneAppearance($c.activeSceneAppearance);
      }
      $c.ui.setCrystalOverlayVisible?.($c.showCrystalOverlay);
      $c.ui.setSceneAppearance($c.activeSceneAppearance);
      const hasLigAtoms = Boolean(
        $c.activePose?.coords_centered?.length ||
          $c.activeLoadedPayload?.parsedComplex?.ligand_atoms?.length ||
          Number($c.activeReceptorPrep?.ligand_atoms || 0) > 0
      );
      $c.ui.setStudioSceneContext?.({
        hasStructure: Boolean($c.activeComplex && $c.activeLoadedPayload),
        hasLigandAtoms: hasLigAtoms,
      });
      if (syncMolstar && $c.molstarInitialized) {
        const sciForMolstar = $c.extractScientificAppearanceForMolstar($c.activeSceneAppearance);
        if (typeof $c.molstar.applySceneAppearance === 'function') {
          await $c.molstar.applySceneAppearance(sciForMolstar);
        } else {
          await $c.molstar.setRepresentations?.($c.extractRepresentationsFromAppearance(sciForMolstar));
        }
        if (prevOverlay !== $c.showCrystalOverlay && $c.activePose) {
          const overlayOpts = $c.getPoseOverlayOptions($c.activePose, $c.activeDockingResult);
          await $c.molstar.setShowCrystalReference?.(overlayOpts.showCrystalReference);
        }
        void refreshLigandSurfaceMesh();
      }
      if (syncStudio && $c.studioInitialized) {
        const targetJson = JSON.stringify($c.activeSceneAppearance);
        if ($c.studioAppliedAppearanceJson !== targetJson) {
          await $c.engine.setSceneAppearance?.($c.activeSceneAppearance, { resetCamera: false });
          $c.studioAppliedAppearanceJson = targetJson;
        }
      }
      $c.syncResidueLabels();
      const effNow = $c.resolveEffectiveStudioAppearance($c.activeSceneAppearance, { forEngine: false });
      if (effNow.scientificScalesAllowed && effNow.components?.surface?.visible) {
        void $c.refreshSurfaceMetrics();
      }
      notifyBlenderStudioStale();
      refreshSideViewProfiles();
    } catch (err) {
      $c.reportError(err);
    }
    return $c.activeSceneAppearance;
  }

  async function switchStudioMode(targetMode) {
    const nextMode = String(targetMode || '').trim().toLowerCase() === 'artistic' ? 'artistic' : 'scientific';
    if (nextMode === 'scientific') {
      $c.ui.stopStudioWindPreview?.({ restoreFrozen: false });
    }
    if ($c.activeSceneAppearance.studioMode === nextMode) {
      return $c.activeSceneAppearance;
    }
    const nextApp = $c.switchStudioModeInAppearance($c.activeSceneAppearance, nextMode);
    await updateSceneAppearance(nextApp, { syncMolstar: false, syncStudio: true });
    if ($c.activeTab === 'studio') {
      await $c.ensureStudioReady();
      const targetJson = JSON.stringify($c.activeSceneAppearance);
      if ($c.studioAppliedAppearanceJson !== targetJson) {
        await $c.engine.setSceneAppearance?.($c.activeSceneAppearance, { resetCamera: false });
        $c.studioAppliedAppearanceJson = targetJson;
      }
    }
    $c.bumpUiRevision();
    return $c.activeSceneAppearance;
  }

  async function selectArtisticStyle(styleId, opts = {}) {
    const nextApp = $c.applyArtisticStyleToAppearance($c.activeSceneAppearance, styleId, {
      overrideVisibility: opts?.overrideVisibility !== false,
    });
    await updateSceneAppearance(nextApp, { syncMolstar: false, syncStudio: true });
    if ($c.activeTab === 'studio') {
      await $c.ensureStudioReady();
      const targetJson = JSON.stringify($c.activeSceneAppearance);
      if ($c.studioAppliedAppearanceJson !== targetJson) {
        await $c.engine.setSceneAppearance?.($c.activeSceneAppearance, { resetCamera: false });
        $c.studioAppliedAppearanceJson = targetJson;
      }
    }
    $c.bumpUiRevision();
    return $c.activeSceneAppearance;
  }

  function refreshSideViewProfiles(pane = 'all') {
    if ((pane === 'molstar' || pane === 'all') && $c.molstarInitialized && typeof $c.molstar.getSideViewDepthProfile === 'function') {
      $c.ui.setSideViewProfile?.($c.molstar.getSideViewDepthProfile(), 'molstar');
    }
    if ((pane === 'studio' || pane === 'all') && $c.studioInitialized && typeof $c.engine.getSideViewDepthProfile === 'function') {
      $c.ui.setSideViewProfile?.($c.engine.getSideViewDepthProfile(), 'studio');
    }
  }

  async function applyViewOptics(patchOrFull, { replace = false, fromEngine = null } = {}) {
    try {
      const prevVo = $c.normalizeViewOptics($c.activeSceneAppearance?.viewOptics);
      const nextVo = $c.normalizeViewOptics(
        replace ? patchOrFull : { ...prevVo, ...(patchOrFull || {}) }
      );
      $c.activeSceneAppearance = $c.normalizeSceneAppearance({
        ...$c.activeSceneAppearance,
        viewOptics: nextVo,
      });
      if ($c.activeSceneAppearance.presetId === 'active-scene') {
        $c.lastActiveSceneAppearance = $c.normalizeSceneAppearance($c.activeSceneAppearance);
      }
      $c.ui.setViewOptics?.(nextVo);

      const sliceChanged =
        prevVo.sliceMode !== nextVo.sliceMode ||
        Math.abs(prevVo.sliceOffset - nextVo.sliceOffset) > 1e-4 ||
        Math.abs(prevVo.sliceThickness - nextVo.sliceThickness) > 1e-4 ||
        prevVo.sliceInvert !== nextVo.sliceInvert ||
        prevVo.sliceAffectAtoms !== nextVo.sliceAffectAtoms;

      if (fromEngine !== 'molstar' && $c.molstarInitialized && typeof $c.molstar.setViewOptics === 'function') {
        await $c.molstar.setViewOptics(nextVo, { replace: true });
      }
      if ($c.molstarInitialized && sliceChanged && $c.activeSceneAppearance?.ligandStyle === 'surface') {
        void refreshLigandSurfaceMesh();
      }
      if (fromEngine !== 'studio' && $c.studioInitialized && typeof $c.engine.setViewOptics === 'function') {
        await $c.engine.setViewOptics(nextVo, { replace: true });
        $c.studioAppliedAppearanceJson = JSON.stringify($c.activeSceneAppearance);
      }

      refreshSideViewProfiles();

      if ($c.blenderStudioOpened && !$c.isBrowserOnly) {
        if (sliceChanged) {
          notifyBlenderStudioStale();
        } else {
          void $c.bridge
            .updateBlenderRenderWindow({
              type: 'view_optics_sync',
              view_optics: nextVo,
              appearance: $c.normalizeSceneAppearance($c.activeSceneAppearance),
            })
            .catch(() => {});
        }
      }

      if (!$c.aiBridgeRelaySuppress) {
        $c.uiRevision += 1;
        $c.pushAiUiState();
      }
      return nextVo;
    } catch (err) {
      $c.reportError(err);
      return $c.normalizeViewOptics($c.activeSceneAppearance?.viewOptics);
    }
  }

  async function autoFitPocketSlab() {
    let patch = null;
    if ($c.activeTab === 'studio' && $c.studioInitialized && typeof $c.engine.computeAutoPocketSlab === 'function') {
      patch = $c.engine.computeAutoPocketSlab();
    } else if ($c.molstarInitialized && typeof $c.molstar.computeAutoPocketSlab === 'function') {
      patch = $c.molstar.computeAutoPocketSlab();
    } else if ($c.studioInitialized && typeof $c.engine.computeAutoPocketSlab === 'function') {
      patch = $c.engine.computeAutoPocketSlab();
    }
    if (!patch) {
      patch = {
        slabEnabled: true,
        slabNearOffset: -10.0,
        slabFarOffset: 10.0,
        focusOffset: 0.0,
        fogClearHalfWidth: 7.0,
      };
    }
    return applyViewOptics(patch);
  }

  async function applyViewShortcut(shortcutId) {
    const reps = $c.VIEW_SHORTCUTS[shortcutId];
    if (!reps) return $c.activeSceneAppearance;
    $c.activeSceneAppearance = $c.mergeRepresentationsIntoAppearance($c.activeSceneAppearance, reps);
    if ($c.activeSceneAppearance.presetId === 'active-scene') {
      $c.lastActiveSceneAppearance = $c.normalizeSceneAppearance($c.activeSceneAppearance);
    }
    $c.ui.setSceneAppearance($c.activeSceneAppearance);
    if ($c.molstarInitialized) {
      $c.molstar.setRepresentations?.(reps);
      void refreshLigandSurfaceMesh();
    }
    if ($c.studioInitialized) {
      await $c.engine.setSceneAppearance?.($c.activeSceneAppearance, { resetCamera: false });
      $c.studioAppliedAppearanceJson = JSON.stringify($c.activeSceneAppearance);
    }
    $c.syncResidueLabels();
    if ($c.activeSceneAppearance.components?.surface?.visible) {
      void $c.refreshSurfaceMetrics();
    }
    return $c.activeSceneAppearance;
  }

  async function setRepresentations(reps) {
    const merged = $c.mergeRepresentationsIntoAppearance($c.activeSceneAppearance, reps);
    await updateSceneAppearance(merged);
    return $c.extractRepresentationsFromAppearance($c.activeSceneAppearance);
  }

  function focusLigand() {
    if ($c.molstarInitialized) {
      return $c.molstar.focusLigand();
    }
    return false;
  }

  function focusResidue(chain, resSeq) {
    if ($c.molstarInitialized) {
      return $c.molstar.focusResidue(chain, Number(resSeq));
    }
    return false;
  }

  function focusSequenceResidue(chain, resSeq) {
    const seqNum = Number(resSeq);
    $c.ui.setActiveSequenceResidue(chain, seqNum, { hovered: false });
    $c.activeSelectedResidues = $c.ui.getSelectedResidues?.() || [];
    if ($c.molstarInitialized) {
      $c.molstar.setSelectedResidues?.($c.activeSelectedResidues);
    }
    return focusResidue(chain, seqNum);
  }

  async function syncFromMolstar() {
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      if (!$c.molstarInitialized) {
        $c.ui.setStudioSyncStatus('Mol* not loaded', 'warn');
        return null;
      }
      const centroid = $c.engine.getLigandCentroid?.() || $c.activeLigandCentroid;
      const snap = $c.molstar.getCameraSnapshot(centroid);
      if (!snap) {
        $c.ui.setStudioSyncStatus('Camera unavailable', 'warn');
        return null;
      }
      const applied = await $c.engine.applyCameraSnapshot(snap);
      await $c.engine.setViewOptics?.($c.activeSceneAppearance.viewOptics, { replace: true });
      $c.hasSyncedCamera = true;
      $c.syncResidueLabels();
      refreshSideViewProfiles('studio');
      $c.ui.setStudioSyncStatus('Synced from Mol*', 'ok');
      return applied;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function levelStudioCamera() {
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      const snapped = $c.engine.levelCamera?.({ durationMs: 250 }) || null;
      $c.syncResidueLabels();
      return snapped;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function fitStudioFullView(opts = {}) {
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      const snapped = $c.engine.fitFullView?.(opts) || null;
      $c.hasSyncedCamera = true;
      $c.ui.setStudioSyncStatus('Full View', 'ok');
      $c.syncResidueLabels();
      return snapped;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function focusStudioPocketView(opts = {}) {
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      const snapped = $c.engine.focusPocketView?.(opts) || null;
      $c.hasSyncedCamera = true;
      $c.ui.setStudioSyncStatus(snapped?.autoRevealed ? 'Pocket View (Revealed)' : 'Pocket View', 'ok');
      $c.syncResidueLabels();
      refreshSideViewProfiles('studio');
      return snapped;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function revealStudioPocketView(opts = {}) {
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      const res = $c.engine.revealPocketView?.(opts) || null;
      if (res?.ok) {
        $c.hasSyncedCamera = true;
        const visPct = Number.isFinite(res.visibleRatioAfter)
          ? Math.round(res.visibleRatioAfter * 100)
          : Number.isFinite(res.occlusionAfter)
            ? Math.round((1 - res.occlusionAfter) * 100)
            : null;
        if (res.surfaceOccluded) {
          $c.ui.setStudioSyncStatus(
            visPct != null ? `Pocket Occluded (${visPct}% visible)` : 'Pocket Occluded by Surface',
            'warn'
          );
          $c.ui.setStudioRevealNotice?.(res);
        } else {
          $c.ui.setStudioSyncStatus(
            visPct != null ? `Pocket Revealed (${visPct}% visible)` : 'Pocket Revealed',
            'ok'
          );
          $c.ui.setStudioRevealNotice?.(null);
        }
        $c.syncResidueLabels();
        refreshSideViewProfiles('studio');
      } else {
        $c.ui.setStudioRevealNotice?.(null);
        $c.ui.setStudioSyncStatus(res?.available === false ? 'Apo (no ligand)' : 'Pocket View', 'warn');
      }
      return res;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function exposeStudioLigandCavity() {
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      const cur = $c.normalizeSceneAppearance($c.activeSceneAppearance);
      let nextApp = cur;
      if (cur.studioMode === 'artistic') {
        const prof = cur.artisticProfile || {};
        if (prof.subMode === 'freestyle' && prof.freestyle) {
          const nextDraft = $c.normalizeFreestyleDraft({
            ...prof.freestyle,
            cameraOptics: {
              ...(prof.freestyle.cameraOptics || {}),
              carveLigandCavity: true,
            },
          });
          nextApp = $c.patchFreestyleDraftInAppearance(cur, nextDraft, { markDirty: true });
        } else {
          nextApp = $c.normalizeSceneAppearance({
            ...cur,
            artisticProfile: {
              ...(cur.artisticProfile || {}),
              carveLigandCavity: true,
            },
          });
        }
      } else {
        // Scientific mode: make molecular surface semi-transparent so the enclosed ligand is visible without altering geometry
        nextApp = $c.normalizeSceneAppearance({
          ...cur,
          components: {
            ...cur.components,
            surface: {
              ...(cur.components?.surface || {}),
              opacity: Math.min(Number(cur.components?.surface?.opacity ?? 1), 0.32),
            },
          },
        });
      }
      await updateSceneAppearance(nextApp, { syncMolstar: false, syncStudio: true });
      const res = $c.engine.revealPocketView?.({ rememberPrevious: false }) || null;
      $c.ui.setStudioRevealNotice?.(res?.surfaceOccluded ? res : null);
      if (res?.ok && !res.surfaceOccluded) {
        const visPct = Math.round(Number(res.visibleRatioAfter ?? 1) * 100);
        $c.ui.setStudioSyncStatus(`Ligand Exposed (${visPct}% visible)`, 'ok');
      }
      return { ok: true, reveal: res, appearance: $c.activeSceneAppearance };
    } catch (err) {
      $c.reportError(err);
      return { ok: false, error: String(err?.message || err) };
    }
  }

  async function restoreStudioPreRevealView() {
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      const res = (await $c.engine.restorePreRevealView?.()) || null;
      $c.ui.setStudioRevealNotice?.(null);
      if (res) {
        $c.ui.setStudioSyncStatus('View Restored', 'ok');
        $c.syncResidueLabels();
        refreshSideViewProfiles('studio');
      }
      return res;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function loadStudioCustomHdri(dataUrl, filename = 'custom.hdr') {
    const epochAtStart = $c.studioDocumentEpoch;
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      if (epochAtStart !== $c.studioDocumentEpoch) {
        return { ok: false, cancelled: true, error: 'Document changed during HDRI load' };
      }
      const res = await $c.engine.loadCustomHdriDataUrl?.(dataUrl, filename);
      if (epochAtStart !== $c.studioDocumentEpoch) {
        $c.engine.clearCustomHdri?.();
        return { ok: false, cancelled: true, error: 'Document changed during HDRI load' };
      }
      return res || { ok: false, error: 'Custom HDRI loader unavailable' };
    } catch (err) {
      if (epochAtStart === $c.studioDocumentEpoch) $c.reportError(err);
      return { ok: false, error: String(err?.message || err) };
    }
  }

  function toggleStudioClickToFocus(armed, onPicked) {
    if ($c.clickToFocusCleanup) {
      $c.clickToFocusCleanup();
      $c.clickToFocusCleanup = null;
    }
    const canvas = $c.ui.canvas;
    if (!armed || !canvas) return false;
    const prevCursor = canvas.style.cursor;
    canvas.style.cursor = 'crosshair';
    const handlePointerDown = (ev) => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      const picked = $c.studioInitialized ? $c.engine.pickFocusDistanceAtClientPoint?.(ev.clientX, ev.clientY) : null;
      if ($c.clickToFocusCleanup) {
        $c.clickToFocusCleanup();
        $c.clickToFocusCleanup = null;
      }
      onPicked?.(picked || null);
    };
    canvas.addEventListener('pointerdown', handlePointerDown, { capture: true });
    $c.clickToFocusCleanup = () => {
      canvas.removeEventListener('pointerdown', handlePointerDown, { capture: true });
      canvas.style.cursor = prevCursor || '';
    };
    return true;
  }

  async function setStudioCameraRoll(deg) {
    try {
      await $c.ensureStudioReady();
      const applied = $c.engine.setCameraRoll?.(deg);
      $c.syncResidueLabels();
      return applied;
    } catch (err) {
      $c.reportError(err);
      return null;
    }
  }

  async function exportStudioAuxiliaryPasses(opts = {}) {
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      const out = await $c.engine.exportAuxiliaryPasses?.(opts);
      if (!out || !out.passes) return null;
      const base = `kite_${$c.engine.complexKey || $c.activeComplex || 'scene'}_pass`;
      if (!opts.skipDownload) {
        for (const [passName, passData] of Object.entries(out.passes)) {
          if (passData?.bytes?.byteLength) {
            await $c.downloadBinaryFile(`${base}_${passName}.png`, 'image/png', passData.bytes, {
              filterName: 'PNG Image',
              extensions: ['png'],
            });
          }
        }
      }
      return out;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  function getStudioPngExportCapabilities() {
    if ($c.studioInitialized && typeof $c.engine.getPngExportCapabilities === 'function') {
      return $c.engine.getPngExportCapabilities();
    }
    const w = Math.max(320, Math.round($c.ui.canvas?.clientWidth || $c.ui.canvas?.width || 1064));
    const h = Math.max(240, Math.round($c.ui.canvas?.clientHeight || $c.ui.canvas?.height || 868));
    const hasWebGpu = typeof navigator !== 'undefined' && Boolean(navigator.gpu);
    return {
      viewportWidth: w,
      viewportHeight: h,
      maxTextureDimension2D: 8192,
      renderBackend: hasWebGpu && !$c.FORCE_WEBGL2 ? 'webgpu' : 'webgl2',
      targetSamples: 64,
    };
  }

  function cancelHighResStudioPng() {
    if ($c.highResPngAbortController) {
      $c.highResPngAbortController.abort();
      $c.highResPngAbortController = null;
      return true;
    }
    return false;
  }

  async function renderHighResStudioPng(opts = {}, { onProgress = null } = {}) {
    if ($c.highResPngAbortController) {
      if (opts.requireWebGPU) throw new Error('A high-resolution export is already in progress.');
      $c.highResPngAbortController.abort();
    }
    const abortCtrl = new AbortController();
    $c.highResPngAbortController = abortCtrl;
    try {
      $c.ui.clearError();
      await $c.ensureStudioReady();
      const rendered = await $c.engine.renderHighResPng({
        presetId: opts.presetId || 'fhd',
        width: opts.width ?? null,
        height: opts.height ?? null,
        dpi: opts.dpi ?? 300,
        background: opts.background || 'current',
        samples: opts.samples ?? null,
        timeoutMs: opts.timeoutMs ?? 240000,
        requireWebGPU: opts.requireWebGPU === true,
        onProgress,
        signal: abortCtrl.signal,
      });
      const filename = `kite_${$c.engine.complexKey || $c.activeComplex || 'scene'}_${rendered.width}x${rendered.height}_${rendered.dpi}dpi.png`;
      if (opts.skipDownload) {
        return {
          saved: false,
          cancelled: false,
          encodedOnly: true,
          filename,
          width: rendered.width,
          height: rendered.height,
          dpi: rendered.dpi,
          renderMs: rendered.renderMs,
          backend: rendered.backend,
          sampleCounts: rendered.sampleCounts,
          bytesWritten: 0,
          byteLength: rendered.bytes.byteLength,
          ...(opts.returnBytes ? { bytes: rendered.bytes } : {}),
        };
      }
      onProgress?.({ stage: 'Awaiting save location…', percent: 99, width: rendered.width, height: rendered.height });
      const saveRes = await $c.downloadBinaryFile(filename, 'image/png', rendered.bytes, {
        filterName: 'PNG Image',
        extensions: ['png'],
      });
      const trulySaved = Boolean(
        saveRes?.saved === true && !saveRes?.cancelled && Number(saveRes?.bytes_written ?? 0) > 0
      );
      return {
        saved: trulySaved,
        cancelled: Boolean(saveRes?.cancelled),
        encodedOnly: false,
        path: saveRes?.path || null,
        filename,
        width: rendered.width,
        height: rendered.height,
        dpi: rendered.dpi,
        renderMs: rendered.renderMs,
        backend: rendered.backend,
        bytesWritten: Number(saveRes?.bytes_written ?? 0),
        byteLength: rendered.bytes.byteLength,
        ...(opts.returnBytes ? { bytes: rendered.bytes } : {}),
      };
    } finally {
      if ($c.highResPngAbortController === abortCtrl) {
        $c.highResPngAbortController = null;
      }
    }
  }

  function buildActivePublicationMetadata() {
    const complexMeta =
      $c.complexInventory.find((c) => String(c.id).toUpperCase() === String($c.activeComplex).toUpperCase()) ||
      $c.COMPLEX_CONFIGS[$c.activeComplex] ||
      null;
    const complexTitle = complexMeta?.title || $c.activeComplex || 'Structure';
    const ligItem = $c.activeBatchLigandId
      ? $c.ligandLibrary.find((l) => l.ligand_id === $c.activeBatchLigandId)
      : null;
    const ligandLabel =
      ligItem?.name ||
      $c.activeDiagram2dReport?.ligand_name ||
      $c.activeDiagram2dReport?.ligand_res_name ||
      complexMeta?.ligand_res ||
      'Bound Ligand';
    const subtitleParts = [$c.activeComplex || 'Structure', ligandLabel];
    if ($c.activePose && Number.isFinite(Number($c.activePose.affinity_kcal))) {
      subtitleParts.push(`${Number($c.activePose.affinity_kcal).toFixed(2)} kcal/mol`);
    }
    if (Array.isArray($c.activeInteractions) && $c.activeInteractions.length > 0) {
      subtitleParts.push(`${$c.activeInteractions.length} contacts`);
    }
    const summaryData = $c.buildPublicationSummaryData({
      complexId: $c.activeComplex || '',
      complexTitle,
      ligandLabel,
      pose: $c.activePose,
      dockingResult: $c.activeDockingResult,
      interactions: $c.activeInteractions,
      measurements: $c.activeMeasurements,
    });
    return {
      defaultTitle: `${$c.activeComplex || 'KITE'} — ${ligandLabel} Binding Mode`,
      defaultSubtitle: subtitleParts.join(' · '),
      summaryData,
      footerText: 'Generated with KITE Studio',
    };
  }

  async function collectPublicationFigurePreview() {
    await $c.ensureStudioReady();
    if (!$c.activeDiagram2dReport && $c.activeComplex) {
      const targetCoords =
        $c.activeAnalyzeLigandTarget === 'crystal' ? null : ($c.activePose?.coords_centered ?? null);
      const targetLigId = $c.activeAnalyzeLigandTarget === 'crystal' ? null : $c.activeBatchLigandId;
      await $c.refreshDiagram2d(targetCoords, targetLigId).catch(() => null);
    }
    $c.syncResidueLabels();
    const studioPngDataUrl = $c.engine.exportPngDataUrl?.() || null;
    const diagram2dSvg = $c.ui.getDiagram2dSvg?.('kd2-pub-preview', { isExport: true }) || null;
    return {
      studioPngDataUrl,
      diagram2dSvg,
      ...buildActivePublicationMetadata(),
    };
  }

  async function loadImageForFigure(src) {
    if (!src || typeof Image === 'undefined') return null;
    return await new Promise((resolve, reject) => {
      const im = new Image();
      im.onload = () => resolve(im);
      im.onerror = () => reject(new Error('Failed to decode figure panel image'));
      im.src = src;
    });
  }

  async function loadSvgImageForFigure(svgMarkup) {
    if (!svgMarkup || typeof Image === 'undefined') return null;
    const { svg } = $c.normalizeSvgMarkupForRaster(svgMarkup);
    try {
      return await loadImageForFigure(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    } catch (err) {
      if (typeof Blob === 'undefined' || typeof URL === 'undefined' || typeof URL.createObjectURL !== 'function') {
        throw err;
      }
      const blobUrl = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
      try {
        return await loadImageForFigure(blobUrl);
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    }
  }

  async function renderAndSavePublicationFigure(opts = {}, { onProgress = null } = {}) {
    if ($c.highResPngAbortController) {
      $c.highResPngAbortController.abort();
    }
    const abortCtrl = new AbortController();
    $c.highResPngAbortController = abortCtrl;
    try {
      $c.ui.clearError();
      onProgress?.({ stage: 'Preparing Studio scene & 2D diagram…', percent: 5 });
      await $c.ensureStudioReady();
      if (!$c.activeDiagram2dReport && $c.activeComplex) {
        const targetCoords =
          $c.activeAnalyzeLigandTarget === 'crystal' ? null : ($c.activePose?.coords_centered ?? null);
        const targetLigId = $c.activeAnalyzeLigandTarget === 'crystal' ? null : $c.activeBatchLigandId;
        await $c.refreshDiagram2d(targetCoords, targetLigId).catch(() => null);
      }
      $c.syncResidueLabels();

      const meta = buildActivePublicationMetadata();
      const caps = getStudioPngExportCapabilities();
      const plan =
        opts.plan ||
        $c.resolvePublicationFigureLayout({
          presetId: opts.presetId || 'nature_2col_300',
          layout: opts.layout || 'side_by_side',
          dpi: opts.dpi || 300,
          labelStyle: opts.labelStyle || 'upper',
          includeTitle: opts.includeTitle !== false,
          includeSummary: opts.layout === 'three_panel',
          includeBorders: opts.includeBorders !== false,
          includeFooter: Boolean(opts.includeFooter),
          summaryRowCount: Math.max(
            4,
            meta.summaryData?.metrics?.length || 0,
            meta.summaryData?.tableRows?.length || 0
          ),
          maxTextureDimension2D: caps.maxTextureDimension2D || 4096,
        });

      let img3d = null;
      if (opts.highRes3d !== false && typeof $c.engine.renderHighResPng === 'function') {
        const rendered3d = await $c.engine.renderHighResPng({
          presetId: 'custom',
          width: plan.render3dWidth,
          height: plan.render3dHeight,
          dpi: plan.dpi,
          background: 'white',
          signal: abortCtrl.signal,
          onProgress: (p) => {
            const pct = 8 + Math.round((Number(p?.percent || 0) / 100) * 68);
            onProgress?.({ stage: p?.stage || 'Rendering Panel A (3D Studio)…', percent: Math.min(76, pct) });
          },
        });
        const blob3d = new Blob([rendered3d.bytes], { type: 'image/png' });
        const url3d = URL.createObjectURL(blob3d);
        try {
          img3d = await loadImageForFigure(url3d);
        } finally {
          URL.revokeObjectURL(url3d);
        }
      } else {
        onProgress?.({ stage: 'Capturing live 3D Studio frame…', percent: 45 });
        const url3d = $c.engine.exportPngDataUrl?.() || null;
        if (url3d) img3d = await loadImageForFigure(url3d);
      }

      if (abortCtrl.signal.aborted) {
        throw new Error('Publication figure export cancelled');
      }

      onProgress?.({ stage: 'Rasterizing Panel B (2D Pocket Diagram)…', percent: 80 });
      const svg2d = $c.ui.getDiagram2dSvg?.('kd2-pub-export', { isExport: true }) || null;
      const img2d = svg2d ? await loadSvgImageForFigure(svg2d).catch(() => null) : null;

      onProgress?.({ stage: `Compositing ${plan.width}×${plan.height} @ ${plan.dpi} DPI…`, percent: 88 });
      const outCanvas = document.createElement('canvas');
      outCanvas.width = plan.width;
      outCanvas.height = plan.height;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Unable to initialize 2D composition canvas');

      $c.drawPublicationFigureToCanvas(ctx, plan, {
        image3d: img3d,
        image2d: img2d,
        title: opts.title ?? meta.defaultTitle,
        subtitle: opts.subtitle ?? meta.defaultSubtitle,
        panelATitle: opts.panelATitle || '3D Binding Mode',
        panelBTitle: opts.panelBTitle || '2D Pocket Interactions',
        summaryData: meta.summaryData,
        footerText: meta.footerText,
      });

      const fmt = String(opts.format || 'png').toLowerCase() === 'tiff' ? 'tiff' : 'png';
      onProgress?.({ stage: `Encoding ${fmt.toUpperCase()} (${plan.dpi} DPI)…`, percent: 94 });
      const encoded = await $c.encodeComposedFigureCanvas(outCanvas, { format: fmt, dpi: plan.dpi });

      const filename = `kite_figure_${$c.engine.complexKey || $c.activeComplex || 'complex'}_${plan.layout}_${encoded.width}x${encoded.height}_${encoded.dpi}dpi.${encoded.ext}`;
      if (opts.skipDownload) {
        return {
          saved: false,
          cancelled: false,
          filename,
          width: encoded.width,
          height: encoded.height,
          dpi: encoded.dpi,
          byteLength: encoded.bytes.byteLength,
          ...(opts.returnBytes ? { bytes: encoded.bytes } : {}),
        };
      }

      onProgress?.({ stage: 'Awaiting save location…', percent: 98 });
      const saveRes = await $c.downloadBinaryFile(filename, encoded.mime, encoded.bytes, {
        filterName: encoded.ext === 'tiff' ? 'TIFF Image' : 'PNG Image',
        extensions: [encoded.ext],
      });
      const trulySaved = Boolean(
        saveRes?.saved === true && !saveRes?.cancelled && Number(saveRes?.bytes_written ?? 0) > 0
      );
      return {
        saved: trulySaved,
        cancelled: Boolean(saveRes?.cancelled),
        path: saveRes?.path || null,
        filename,
        width: encoded.width,
        height: encoded.height,
        dpi: encoded.dpi,
        bytesWritten: Number(saveRes?.bytes_written ?? 0),
        byteLength: encoded.bytes.byteLength,
      };
    } finally {
      if ($c.highResPngAbortController === abortCtrl) {
        $c.highResPngAbortController = null;
      }
    }
  }

  async function sendToStudio() {
    try {
      $c.ui.clearError();
      let snap = null;
      if ($c.molstarInitialized) {
        snap = $c.molstar.getCameraSnapshot($c.activeLigandCentroid);
      }
      $c.activeTab = 'studio';
      $c.ui.setActiveTab('studio');
      await $c.ensureStudioReady({ cameraSnapshot: snap });

      if (snap) {
        // Re-derive with engine's exact centroid if available for 0.0000 alignment
        const engCentroid = $c.engine.getLigandCentroid?.();
        const syncedSnap =
          $c.molstarInitialized && Array.isArray(engCentroid)
            ? $c.molstar.getCameraSnapshot(engCentroid)
            : snap;
        await $c.engine.applyCameraSnapshot(syncedSnap || snap);
        await $c.engine.setViewOptics?.($c.activeSceneAppearance.viewOptics, { replace: true });
        $c.hasSyncedCamera = true;
        $c.syncResidueLabels();
        refreshSideViewProfiles('studio');
        $c.ui.setStudioSyncStatus('Synced from Mol*', 'ok');
        return { camera: syncedSnap || snap, poseId: $c.activePose?.pose_id ?? null };
      }
      $c.syncResidueLabels();
      return { camera: $c.engine.getCameraSnapshot(), poseId: $c.activePose?.pose_id ?? null };
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function openStudioInBrowser() {
    try {
      $c.ui.clearError();
      let cameraSnapshot = null;
      if ($c.studioInitialized && typeof $c.engine.getCameraSnapshot === 'function') {
        cameraSnapshot = $c.engine.getCameraSnapshot();
      } else if ($c.molstarInitialized) {
        cameraSnapshot = $c.molstar.getCameraSnapshot($c.activeLigandCentroid);
      }
      const handoff = {
        complexId: $c.activeComplex,
        presetId: $c.activePreset,
        sceneAppearance: $c.normalizeSceneAppearance($c.activeSceneAppearance),
        cameraSnapshot,
        residueLabelConfig: {
          ...$c.activeResidueLabelConfig,
          pinnedKeys: [...$c.activeResidueLabelConfig.pinnedKeys],
        },
        measurements: [...$c.activeMeasurements],
        pose: $c.activePose
          ? {
              coords_centered: $c.activePose.coords_centered,
              affinity_kcal: $c.activePose.affinity_kcal,
              run_id: $c.activeDockingResult?.run_id ?? 0,
              pose_id: $c.activePose.pose_id,
              ligand_id: $c.activeBatchLigandId ?? null,
            }
          : null,
      };
      const info = await $c.bridge.openStudioInBrowser(handoff);
      if (info) {
        $c.ui.setBrowserStudioLaunch?.(info);
      }
      return info;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  function saveBlenderPathPreference(pathStr) {
    try {
      const storage = globalThis.localStorage;
      if (!storage) return;
      const trimmed = typeof pathStr === 'string' ? pathStr.trim() : '';
      if (trimmed) storage.setItem('kite_studio.blender_bin_path', trimmed);
      else storage.removeItem('kite_studio.blender_bin_path');
    } catch (_) {}
  }

  async function refreshBlenderCapabilities(overridePath = null) {
    if ($c.isBrowserOnly) return null;
    try {
      const targetPath =
        overridePath !== null && overridePath !== undefined
          ? overridePath
          : $c.ui.getBlenderConfig?.().blender_bin_path || null;
      const caps = await $c.bridge.getBlenderCapabilities(targetPath || null);
      $c.activeBlenderCapabilities = caps;
      $c.ui.setBlenderCapabilities?.(caps);
      return caps;
    } catch (_) {
      return null;
    }
  }

  async function browseBlenderBinary() {
    try {
      $c.ui.clearError();
      const picked = await $c.bridge.pickBinaryFile('blender');
      if (typeof picked === 'string' && picked.trim().length > 0) {
        const clean = picked.trim();
        saveBlenderPathPreference(clean);
        $c.ui.setBlenderConfig?.({ blender_bin_path: clean });
        await refreshBlenderCapabilities(clean);
        return clean;
      }
      return null;
    } catch (err) {
      $c.reportError(err);
      return null;
    }
  }

  async function openBlenderResultWindow() {
    return openBlenderStudio();
  }

  function currentPoseLabel() {
    const hasCrystalLigand = Number($c.activeReceptorPrep?.ligand_atoms || 0) > 0;
    return $c.resolveMolstarPosePillLabel({
      activePose: $c.activePose,
      scoreSummary: null,
      rmsdStr: '',
      activeBatchRowFailed: $c.activeBatchRowFailed,
      hasCrystalLigand,
    });
  }

  function buildBlenderGeometryKey() {
    const effVo = $c.normalizeViewOptics(
      $c.resolveEffectiveStudioAppearance($c.activeSceneAppearance, { forEngine: true })?.viewOptics ??
        $c.activeSceneAppearance?.viewOptics
    );
    return [
      $c.activeComplex || '',
      $c.activeDockingResult?.run_id ?? 0,
      $c.activeBatchLigandId ?? 'native',
      $c.activePose?.pose_id ?? 0,
      $c.activeSceneAppearance?.ligandStyle || 'ball-and-stick',
      $c.activeSceneAppearance?.crystalLigandStyle || 'sticks',
      $c.activeSceneAppearance?.ligandSurfaceMode || 'ses',
      $c.activeSceneAppearance?.surfaceMode || 'ses',
      $c.activeSceneAppearance?.surfaceQuality || 'high',
      $c.activeSceneAppearance?.surfaceSmoothness ?? 6,
      $c.activeSceneAppearance?.surfaceProbeRadius ?? 1.4,
      effVo.sliceMode || 'none',
      effVo.sliceOffset ?? 0,
      effVo.sliceThickness ?? 14,
      effVo.sliceInvert ? 1 : 0,
      effVo.sliceAffectAtoms ? 1 : 0,
    ].join('|');
  }

  function notifyBlenderStudioStale() {
    if (!$c.blenderStudioOpened || $c.isBrowserOnly) return;
    $c.blenderSceneRev += 1;
    const effVo = $c.normalizeViewOptics(
      $c.resolveEffectiveStudioAppearance($c.activeSceneAppearance, { forEngine: true })?.viewOptics ??
        $c.activeSceneAppearance?.viewOptics
    );
    void $c.bridge
      .updateBlenderRenderWindow({
        type: 'scene_stale',
        complex_id: $c.activeComplex,
        pose_label: currentPoseLabel(),
        scene_rev: $c.blenderSceneRev,
        geometry_key: buildBlenderGeometryKey(),
        appearance: $c.normalizeSceneAppearance($c.activeSceneAppearance),
        view_optics: effVo,
      })
      .catch(() => {});
  }

  async function stageCurrentSceneForMiniStudio() {
    await $c.ensureStudioReady();
    if (typeof $c.engine.exportGlbBlob !== 'function') {
      throw new Error('StudioEngine is not initialized for Blender export.');
    }
    const glbBlob = await $c.engine.exportGlbBlob({ includeAllComponents: true });
    const glbBytes = new Uint8Array(await glbBlob.arrayBuffer());
    const staged = await $c.bridge.stageBlenderScene(glbBytes);
    $c.blenderSceneRev += 1;
    const centroid = $c.studioInitialized
      ? ($c.engine.getLigandCentroid?.() || $c.activeLigandCentroid)
      : $c.activeLigandCentroid;
    const camSnap =
      ($c.studioInitialized && typeof $c.engine.getCameraSnapshot === 'function'
        ? $c.engine.getCameraSnapshot()
        : null) ||
      ($c.molstarInitialized ? $c.molstar.getCameraSnapshot(centroid) : null);
    const cfg = $c.ui.getBlenderConfig ? $c.ui.getBlenderConfig() : {};
    return {
      stage_id: staged.stage_id,
      scene_rev: $c.blenderSceneRev,
      geometry_key: buildBlenderGeometryKey(),
      complex_id: $c.activeComplex,
      pose_label: currentPoseLabel(),
      camera: camSnap,
      appearance: $c.normalizeSceneAppearance($c.activeSceneAppearance),
      view_optics: $c.normalizeViewOptics(
        $c.resolveEffectiveStudioAppearance($c.activeSceneAppearance, { forEngine: true })?.viewOptics ??
          $c.activeSceneAppearance?.viewOptics
      ),
      blender_bin_path: cfg.blender_bin_path || $c.activeBlenderCapabilities?.resolved_path || null,
      capabilities: $c.activeBlenderCapabilities,
    };
  }

  function uint8ArrayToBase64(bytes) {
    let bin = '';
    const chunk = 0x8000;
    for (let i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
    }
    return btoa(bin);
  }

  async function renderBlenderGalleryShot(stageId, spec = {}) {
    if (!stageId) throw new Error('renderBlenderGalleryShot requires stageId');
    const lookRecipe = spec.lookRecipe || {};
    const world = lookRecipe.world || {};
    const lighting = lookRecipe.lighting || {};
    const bgSpec = spec.bgSpec || {
      mode: world.bg_mode || 'white',
      colorHex: world.bg_color_hex || '#ffffff',
      gradientTopHex: world.bg_top_hex || '#1d283a',
      gradientBottomHex: world.bg_bottom_hex || '#0c111b',
    };
    const baseCamSnap =
      spec.cameraSnapshot ||
      ($c.studioInitialized && typeof $c.engine.getCameraSnapshot === 'function'
        ? $c.engine.getCameraSnapshot()
        : null) ||
      { position: [0, 0, 56], target: [0, 0, 0], up: [0, 1, 0], fovDeg: 36 };
    const projection = String(spec.projection || 'perspective').toLowerCase();
    const isOrtho = projection === 'orthographic';
    const baseFov = Number(baseCamSnap.fovDeg ?? baseCamSnap.fov_deg ?? 36);
    const targetFov = Number(spec.fovDeg ?? lookRecipe.camera?.fov_deg ?? baseFov);
    let camPos = [...(baseCamSnap.position || [0, 0, 56])];
    const camTarget = [...(baseCamSnap.target || [0, 0, 0])];
    if (!isOrtho && Math.abs(targetFov - baseFov) > 0.25 && targetFov >= 5 && targetFov <= 120) {
      const scaleDist = Math.tan((baseFov * Math.PI) / 360) / Math.tan((targetFov * Math.PI) / 360);
      camPos = [
        camTarget[0] + (camPos[0] - camTarget[0]) * scaleDist,
        camTarget[1] + (camPos[1] - camTarget[1]) * scaleDist,
        camTarget[2] + (camPos[2] - camTarget[2]) * scaleDist,
      ];
    }
    const camSnap = {
      ...baseCamSnap,
      position: camPos,
      target: camTarget,
      fovDeg: targetFov,
    };
    const { computeBasisFromSnapshot } = await import('@kite-studio/studio-pathtracer');
    const camBasis = computeBasisFromSnapshot({
      position: camSnap.position,
      target: camSnap.target,
      up: camSnap.up,
    });
    const lightBasis = lighting.pinned_to_world
      ? { right: [1, 0, 0], up: [0, 1, 0], forward: [0, 0, 1], target: camSnap.target }
      : {
          right: [camBasis.right.x, camBasis.right.y, camBasis.right.z],
          up: [camBasis.up.x, camBasis.up.y, camBasis.up.z],
          forward: [camBasis.forward.x, camBasis.forward.y, camBasis.forward.z],
          target: camSnap.target,
        };
    const sceneRadius = Number(spec.sceneRadius || 28);
    const lights = $c.computeStudioLightsFromRecipe(lighting, lightBasis, sceneRadius);
    const bgHex =
      bgSpec.mode === 'radial'
        ? bgSpec.centerHex || bgSpec.gradientTopHex || '#161b26'
        : bgSpec.mode === 'gradient'
          ? bgSpec.gradientTopHex || '#1d283a'
          : bgSpec.mode === 'solid'
            ? bgSpec.colorHex || '#faf7f2'
            : '#ffffff';
    const dofBlur = Number(spec.dofBlur || 0);
    const explicitFstop = spec.dofFstop ?? lookRecipe.camera?.dof_fstop ?? null;
    const dofFocusPoint = spec.dofFocusPoint ?? lookRecipe.camera?.dof_focus_point ?? [0, 0, 0];
    const width = Math.max(128, Math.round(Number(spec.width || 1440)));
    const height = Math.max(128, Math.round(Number(spec.height || 1080)));
    const samples = Math.max(1, Math.round(Number(spec.samples || 192)));
    const dpi = Math.max(72, Math.round(Number(spec.dpi || 300)));

    const hdriPreset = String(lighting.hdri_preset || 'none').toLowerCase().trim();
    const showHdriBg =
      Boolean(world.hdri_show_background || lighting.hdri_show_background) &&
      hdriPreset !== '' &&
      hdriPreset !== 'none' &&
      hdriPreset !== 'procedural_dome';
    const useBlenderBackdrop = showHdriBg || Boolean(world.use_blender_backdrop);
    const effectiveBgSpec = useBlenderBackdrop ? { mode: 'transparent' } : bgSpec;

    const manifestPayload = {
      complex_id: String(spec.complexId || $c.activeComplex || '2HYY'),
      preset_id: String(spec.presetId || lookRecipe.preset_id || 'blender_gallery'),
      engine: 'cycles',
      device: 'auto',
      mode: 'headless_png',
      width,
      height,
      samples,
      denoise: true,
      denoiser: 'OPENIMAGEDENOISE',
      always_transparent_film: !useBlenderBackdrop,
      transparent_bg: false,
      background_hex: bgHex,
      lighting_preset: String(lighting.rig_id || 'soft_studio'),
      env_intensity: Number(lighting.env_strength ?? 1.0),
      exposure: Number(world.exposure ?? 1.0),
      view_transform: String(world.view_transform || 'AgX'),
      agx_look: String(world.agx_look || 'AgX - Punchy'),
      output_format: 'png',
      render_job_tag: 'gallery',
      look_recipe: lookRecipe,
      cycles_max_bounces: 16,
      cycles_transmission_bounces: 16,
      cycles_transparent_bounces: 20,
      cycles_adaptive_sampling: true,
      cycles_adaptive_threshold: 0.008,
      png_fast: false,
      camera: {
        position: camSnap.position,
        target: camSnap.target,
        up: camSnap.up,
        fov_deg: targetFov,
        projection: isOrtho ? 'orthographic' : 'perspective',
        ortho_scale: isOrtho ? Number(camSnap.ortho_scale ?? 32) : null,
        dof_enabled:
          Boolean(spec.dofEnabled ?? lookRecipe.camera?.dof_enabled) &&
          !isOrtho &&
          (explicitFstop != null || dofBlur > 0.5),
        dof_fstop: explicitFstop != null ? Number(explicitFstop) : $c.blurToFstop(dofBlur, sceneRadius),
        dof_focus_point: dofFocusPoint,
        aperture_blades: Number(spec.apertureBlades || 7),
      },
      lights,
      blender_bin_path: $c.activeBlenderCapabilities?.resolved_path || null,
    };

    const res = await $c.bridge.runBlenderRender(stageId, manifestPayload);
    const rawBytes = await $c.bridge.getBlenderRenderOutput(res.render_id);
    const comp = await $c.compositePngBytesInBrowser(rawBytes, effectiveBgSpec, { dpi });
    return {
      result: res,
      width: comp.width,
      height: comp.height,
      pngBase64: uint8ArrayToBase64(comp.pngBytes),
    };
  }

  async function openBlenderStudio() {
    const releaseBlenderBusy = $c.beginBusyOp?.('blender') || (() => {});
    try {
      $c.ui.clearError();
      $c.ui.setBlenderRunning?.(true, 'mini_studio');
      $c.ui.setBlenderProgress?.({
        stage: 'exporting',
        percent: 25,
        message: 'Exporting 3D scene (.glb)...',
      });
      const payload = await stageCurrentSceneForMiniStudio();
      $c.ui.setBlenderProgress?.({
        stage: 'opening',
        percent: 90,
        message: 'Opening Render with Blender window...',
      });
      $c.blenderStudioOpened = true;
      await $c.bridge.openBlenderRenderWindow({
        type: 'ready',
        status: 'ready',
        ...payload,
      });
      $c.ui.setBlenderProgress?.({
        stage: 'ready',
        percent: 100,
        message: 'Render with Blender window open',
      });
      return payload;
    } catch (err) {
      $c.reportError(err);
      throw err;
    } finally {
      releaseBlenderBusy();
      $c.ui.setBlenderRunning?.(false);
    }
  }

  async function runBlenderRender(mode = 'open_render_window') {
    const cleanMode = ['open_render_window', 'open_viewport', 'headless_png'].includes(mode)
      ? mode
      : 'open_render_window';
    const initialCfg = $c.ui.getBlenderConfig ? $c.ui.getBlenderConfig() : {};
    const initialViewerState = {
      status: 'rendering',
      complex_id: $c.activeComplex,
      preset_id: $c.activePreset,
      config: initialCfg,
      progress: {
        stage: 'exporting',
        percent: 5,
        message: 'Exporting 3D scene (.glb)...',
      },
      result: null,
      error: null,
    };
    let lastWindowPushMs = 0;
    const releaseBlenderBusy = $c.beginBusyOp?.('blender') || (() => {});

    try {
      $c.ui.clearError();
      $c.ui.setBlenderRunning?.(true, cleanMode);
      $c.ui.setBlenderProgress?.(initialViewerState.progress);

      if (cleanMode === 'headless_png') {
        await $c.bridge.openBlenderRenderWindow(initialViewerState).catch(() => false);
      }

      await $c.ensureStudioReady();
      if (typeof $c.engine.exportGlbBlob !== 'function' || typeof $c.engine.getBlenderScenePayload !== 'function') {
        throw new Error('StudioEngine is not initialized for Blender export.');
      }
      const glbBlob = await $c.engine.exportGlbBlob({ includeAllComponents: false });
      const glbBytes = new Uint8Array(await glbBlob.arrayBuffer());
      const sceneMeta = $c.engine.getBlenderScenePayload();
      const cfg = $c.ui.getBlenderConfig ? $c.ui.getBlenderConfig() : {};

      const stagingProgress = {
        stage: 'staging',
        percent: 15,
        message: 'Staging binary .glb for external Blender...',
      };
      $c.ui.setBlenderProgress?.(stagingProgress);
      if (cleanMode === 'headless_png') {
        void $c.bridge
          .updateBlenderRenderWindow({
            ...initialViewerState,
            complex_id: sceneMeta.complex_id,
            preset_id: sceneMeta.preset_id,
            config: cfg,
            progress: stagingProgress,
          })
          .catch(() => {});
      }

      const staged = await $c.bridge.stageBlenderScene(glbBytes);

      const renderManifest = {
        ...sceneMeta,
        engine: cfg.engine || 'cycles',
        device: cfg.device || 'auto',
        mode: cleanMode,
        width: cfg.width || 1920,
        height: cfg.height || 1080,
        samples: cfg.samples || 64,
        denoise: Boolean(cfg.denoise ?? true),
        transparent_bg: Boolean(cfg.transparent_bg ?? false),
        blender_bin_path: cfg.blender_bin_path || $c.activeBlenderCapabilities?.resolved_path || null,
      };

      const res = await $c.bridge.runBlenderRender(staged.stage_id, renderManifest, {
        onProgress: (evt) => {
          $c.ui.setBlenderProgress?.(evt);
          if (cleanMode === 'headless_png') {
            const now = Date.now();
            if (evt?.percent === 100 || now - lastWindowPushMs >= 80) {
              lastWindowPushMs = now;
              void $c.bridge
                .updateBlenderRenderWindow({
                  status: 'rendering',
                  complex_id: renderManifest.complex_id,
                  preset_id: renderManifest.preset_id,
                  config: cfg,
                  progress: evt,
                  result: null,
                  error: null,
                })
                .catch(() => {});
            }
          }
        },
      });

      if (cleanMode === 'headless_png' && res?.render_id) {
        $c.latestBlenderRenderResult = res;
        $c.latestBlenderPngFilename = `kite_${renderManifest.complex_id}_${renderManifest.preset_id}_${renderManifest.engine}.png`;
        await $c.bridge
          .updateBlenderRenderWindow({
            status: 'complete',
            complex_id: renderManifest.complex_id,
            preset_id: renderManifest.preset_id,
            config: cfg,
            filename: $c.latestBlenderPngFilename,
            result: res,
            progress: { stage: 'complete', percent: 100, message: 'Render complete' },
            error: null,
          })
          .catch(() => {});

        const pngBytes = await $c.bridge.getBlenderRenderPng(res.render_id);
        $c.latestBlenderPngBytes = pngBytes;
        if ($c.latestBlenderPreviewUrl && typeof URL?.revokeObjectURL === 'function') {
          URL.revokeObjectURL($c.latestBlenderPreviewUrl);
          $c.latestBlenderPreviewUrl = null;
        }
        if (typeof Blob !== 'undefined' && typeof URL?.createObjectURL === 'function') {
          $c.latestBlenderPreviewUrl = URL.createObjectURL(
            new Blob([pngBytes], { type: 'image/png' })
          );
        }
        $c.ui.setBlenderResult?.(res, $c.latestBlenderPreviewUrl);
      } else {
        $c.ui.setBlenderResult?.(res, null);
      }
      return res;
    } catch (err) {
      if (err?.code === 'BATCH_CANCELLED') {
        const cancelProg = {
          stage: 'cancelled',
          percent: 0,
          message: 'Blender render cancelled.',
        };
        $c.ui.setBlenderProgress?.(cancelProg);
        if (cleanMode === 'headless_png') {
          void $c.bridge
            .updateBlenderRenderWindow({
              status: 'cancelled',
              complex_id: $c.activeComplex,
              preset_id: $c.activePreset,
              config: initialCfg,
              progress: cancelProg,
              result: null,
              error: 'Render cancelled by user.',
            })
            .catch(() => {});
        }
        return null;
      }
      if (cleanMode === 'headless_png') {
        void $c.bridge
          .updateBlenderRenderWindow({
            status: 'error',
            complex_id: $c.activeComplex,
            preset_id: $c.activePreset,
            config: initialCfg,
            progress: { stage: 'error', percent: 0, message: 'Blender render failed' },
            result: null,
            error: $c.formatError(err),
          })
          .catch(() => {});
      }
      $c.reportError(err);
      throw err;
    } finally {
      releaseBlenderBusy();
      $c.ui.setBlenderRunning?.(false);
    }
  }

  async function cancelBlenderRender() {
    try {
      return await $c.bridge.cancelBlenderRender();
    } catch (_) {
      return false;
    }
  }

  async function saveBlenderPng() {
    if (!$c.latestBlenderPngBytes || $c.latestBlenderPngBytes.byteLength === 0) return null;
    try {
      $c.ui.clearError();
      return await $c.downloadBinaryFile(
        $c.latestBlenderPngFilename,
        'image/png',
        $c.latestBlenderPngBytes,
        {
          filterName: 'PNG Image',
          extensions: ['png'],
        }
      );
    } catch (err) {
      $c.reportError(err);
      return null;
    }
  }

  async function pickMdFile(kind = 'topology') {
    try {
      $c.ui.clearError();
      const picked = await $c.bridge.pickMdFile(kind);
      if (picked) {
        $c.ui.setMdPickedPath?.(kind, picked);
      }
      return picked;
    } catch (err) {
      $c.reportError(err);
      return null;
    }
  }
  return { resolveEffectiveLigandColor, refreshLigandSurfaceMesh, updateSceneAppearance, switchStudioMode, selectArtisticStyle, refreshSideViewProfiles, applyViewOptics, autoFitPocketSlab, applyViewShortcut, setRepresentations, focusLigand, focusResidue, focusSequenceResidue, syncFromMolstar, levelStudioCamera, fitStudioFullView, focusStudioPocketView, revealStudioPocketView, exposeStudioLigandCavity, restoreStudioPreRevealView, loadStudioCustomHdri, toggleStudioClickToFocus, setStudioCameraRoll, exportStudioAuxiliaryPasses, getStudioPngExportCapabilities, cancelHighResStudioPng, renderHighResStudioPng, buildActivePublicationMetadata, collectPublicationFigurePreview, loadImageForFigure, loadSvgImageForFigure, renderAndSavePublicationFigure, sendToStudio, openStudioInBrowser, saveBlenderPathPreference, refreshBlenderCapabilities, browseBlenderBinary, openBlenderResultWindow, currentPoseLabel, buildBlenderGeometryKey, notifyBlenderStudioStale, stageCurrentSceneForMiniStudio, uint8ArrayToBase64, renderBlenderGalleryShot, openBlenderStudio, runBlenderRender, cancelBlenderRender, saveBlenderPng, pickMdFile };
}
