// SPDX-License-Identifier: Apache-2.0
// MD session lifecycle, frame playback/caching, RMSF/occupancy/energy analysis, storyboard & H.264 movie export.

export function createMdController($c) {
  let mdSeekInflightPromise = null;
  let mdSessionEpoch = 0;
  let mdStoryboardPreviewGen = 0;
  let mdStoryboardPreviewInflightPromise = null;
  let mdStoryboardPreviewAppearanceTouched = false;
  let mdMovieInflightPromise = null;

  function mdCacheKey(sessionId, alignMode, smoothWindow, refFrame, idx) {
    return `${sessionId}:${alignMode}:${smoothWindow}:${refFrame}:${idx}`;
  }

  function cacheMdFrame(key, frame) {
    if ($c.mdFrameCache.has(key)) $c.mdFrameCache.delete(key);
    $c.mdFrameCache.set(key, frame);
    while ($c.mdFrameCache.size > 256) {
      const oldestKey = $c.mdFrameCache.keys().next().value;
      $c.mdFrameCache.delete(oldestKey);
    }
  }

  function currentMdAlignMode() {
    if (!$c.mdLiveAlign) return $c.MdAlignMode.None;
    return $c.mdActiveAlignMode || $c.MdAlignMode.Backbone;
  }

  async function fetchMdFrameCached(
    idx,
    { sessionIdOverride = null, alignModeOverride = null, refFrameOverride = null, smoothWindowOverride = null } = {}
  ) {
    const sessionId = sessionIdOverride || $c.mdSession?.session_id;
    if (!sessionId) return null;
    const reqSessionEpoch = mdSessionEpoch;
    const reqResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    const reqFrameRev = $c.mdFrameStateRev;
    const alignMode = alignModeOverride || currentMdAlignMode();
    const smoothWindow =
      smoothWindowOverride !== null && smoothWindowOverride !== undefined
        ? Math.max(0, Math.min(15, Math.round(Number(smoothWindowOverride) || 0)))
        : $c.mdSmoothWindow;
    const refFrame =
      refFrameOverride !== null && refFrameOverride !== undefined
        ? Math.max(0, Math.trunc(Number(refFrameOverride) || 0))
        : $c.mdActiveRefFrame;
    const key = mdCacheKey(sessionId, alignMode, smoothWindow, refFrame, idx);
    const cached = $c.mdFrameCache.get(key);
    if (cached) {
      cacheMdFrame(key, cached);
      return cached;
    }
    let pending = $c.mdInflightFrames.get(key);
    if (!pending) {
      let ownPromise = null;
      ownPromise = $c.bridge
        .getMdFrame(sessionId, idx, alignMode, smoothWindow, refFrame)
        .then((frame) => {
          if (
            frame &&
            mdSessionEpoch === reqSessionEpoch &&
            Number($c.workspaceResetEpoch ?? 0) === reqResetEpoch &&
            $c.mdFrameStateRev === reqFrameRev &&
            $c.mdSession?.session_id === sessionId
          ) {
            cacheMdFrame(key, frame);
          }
          return frame;
        })
        .finally(() => {
          if ($c.mdInflightFrames.get(key) === ownPromise) {
            $c.mdInflightFrames.delete(key);
          }
        });
      pending = ownPromise;
      $c.mdInflightFrames.set(key, pending);
    }
    return pending;
  }

  function prefetchMdFrames(centerIdx, lookahead = 8) {
    if (!$c.mdSession) return;
    const total = Number($c.mdSession.frame_count ?? 0);
    if (total <= 1) return;
    const alignMode = currentMdAlignMode();
    const smoothWindow = $c.mdSmoothWindow;
    const refFrame = $c.mdActiveRefFrame;
    const step = Math.max(1, $c.mdPlaybackStep);
    for (let k = 1; k <= lookahead; k++) {
      let nextIdx = centerIdx + k * step;
      if (nextIdx >= total) {
        if (!$c.mdPlaybackLoop) break;
        nextIdx %= total;
      }
      const key = mdCacheKey($c.mdSession.session_id, alignMode, smoothWindow, refFrame, nextIdx);
      if (!$c.mdFrameCache.has(key) && !$c.mdInflightFrames.has(key)) {
        void fetchMdFrameCached(nextIdx).catch(() => {});
      }
    }
  }

  async function ensureMdIntoMolstar() {
    if (!$c.mdSession || !$c.mdTopologyPdb) return false;
    await $c.ensureMolstar();
    await $c.molstar.loadMdTopologyPdb($c.mdTopologyPdb, {
      complexId: $c.mdSession.title || $c.mdSession.session_id,
      ligandRes: $c.mdSession.ligand_res || undefined,
      atomCount: $c.mdSession.solute_atoms,
    });
    $c.molstarShowingMd = true;
    $c.molstarLoadedComplexId = null;
    await $c.molstar.setGridBox({
      center: $c.activeGridBox.center,
      size: $c.activeGridBox.size,
      visible: false,
    });
    $c.molstar.resize();
    return true;
  }

  function stopMdPlayback() {
    $c.mdPlaying = false;
    $c.mdLastTickMs = 0;
    if ($c.mdPlayRaf) {
      if (typeof globalThis.cancelAnimationFrame === 'function') {
        globalThis.cancelAnimationFrame($c.mdPlayRaf);
      }
      $c.mdPlayRaf = null;
    }
    if ($c.mdPlayTimer) {
      clearTimeout($c.mdPlayTimer);
      $c.mdPlayTimer = null;
    }
    $c.ui.setMdFrameState?.({
      frameIndex: $c.mdFrameIndex,
      totalFrames: Number($c.mdSession?.frame_count ?? 0),
      playing: false,
    });
    $c.updateMolstarPill();
  }

  function scheduleNextMdTick() {
    if (!$c.mdPlaying || !$c.mdSession) return;
    const total = Number($c.mdSession.frame_count ?? 0);
    if (total <= 1) {
      stopMdPlayback();
      return;
    }
    const advanceFrame = async (nowMs) => {
      $c.mdPlayRaf = null;
      $c.mdPlayTimer = null;
      if (!$c.mdPlaying || !$c.mdSession) return;
      const curTotal = Number($c.mdSession.frame_count ?? 0);
      if (curTotal <= 1) {
        stopMdPlayback();
        return;
      }
      const intervalMs = 1000 / Math.max(1, $c.mdPlaybackFps);
      if ($c.mdLastTickMs && nowMs - $c.mdLastTickMs < intervalMs * 0.92) {
        scheduleNextMdTick();
        return;
      }
      $c.mdLastTickMs =
        !$c.mdLastTickMs || nowMs - $c.mdLastTickMs > intervalMs * 2 ? nowMs : $c.mdLastTickMs + intervalMs;

      if (!$c.mdSeekBusy) {
        let nextIdx = $c.mdFrameIndex + Math.max(1, $c.mdPlaybackStep);
        if (nextIdx >= curTotal) {
          if (!$c.mdPlaybackLoop) {
            stopMdPlayback();
            return;
          }
          nextIdx %= curTotal;
        }
        await seekMdFrame(nextIdx, { isPlaybackTick: true }).catch(() => {});
      }
      if ($c.mdPlaying && $c.mdSession) {
        scheduleNextMdTick();
      }
    };

    if (typeof globalThis.requestAnimationFrame === 'function') {
      $c.mdPlayRaf = globalThis.requestAnimationFrame((ts) => {
        void advanceFrame(Number.isFinite(ts) ? ts : performance.now());
      });
    } else {
      const delayMs = Math.max(16, Math.round(1000 / Math.max(1, $c.mdPlaybackFps)));
      $c.mdPlayTimer = setTimeout(() => {
        void advanceFrame(performance.now());
      }, delayMs);
    }
  }

  function setMdPlaying(shouldPlay) {
    if (!shouldPlay) {
      stopMdPlayback();
      return false;
    }
    if ($c.mdMovieRendering) {
      stopMdPlayback();
      return false;
    }
    if (!$c.mdSession || Number($c.mdSession.frame_count ?? 0) <= 1) {
      stopMdPlayback();
      return false;
    }
    if ($c.mdPlaying) return true;
    $c.mdPlaying = true;
    $c.mdLastTickMs = 0;
    prefetchMdFrames($c.mdFrameIndex, 8);
    $c.ui.setMdFrameState?.({
      frameIndex: $c.mdFrameIndex,
      totalFrames: Number($c.mdSession.frame_count ?? 0),
      playing: true,
    });
    scheduleNextMdTick();
    return true;
  }

  function updateMdPlaybackSettings(opts = {}) {
    let invalidateCache = false;
    if (opts.fps != null && Number.isFinite(Number(opts.fps))) {
      $c.mdPlaybackFps = Math.max(1, Math.min(60, Number(opts.fps)));
    }
    if (opts.step != null && Number.isFinite(Number(opts.step))) {
      $c.mdPlaybackStep = Math.max(1, Math.min(20, Math.round(Number(opts.step))));
    }
    if (opts.smoothWindow != null && Number.isFinite(Number(opts.smoothWindow))) {
      const nextSmooth = Math.max(0, Math.min(15, Math.round(Number(opts.smoothWindow))));
      if (nextSmooth !== $c.mdSmoothWindow) {
        $c.mdSmoothWindow = nextSmooth;
        invalidateCache = true;
      }
    }
    if (typeof opts.loop === 'boolean') $c.mdPlaybackLoop = opts.loop;
    if (typeof opts.liveAlign === 'boolean' && opts.liveAlign !== $c.mdLiveAlign) {
      $c.mdLiveAlign = opts.liveAlign;
      invalidateCache = true;
    }
    if (
      typeof opts.alignMode === 'string' &&
      Object.values($c.MdAlignMode).includes(opts.alignMode) &&
      opts.alignMode !== $c.mdActiveAlignMode
    ) {
      $c.mdActiveAlignMode = opts.alignMode;
      invalidateCache = true;
    }
    if (opts.referenceFrame !== undefined && opts.referenceFrame !== null) {
      const nextRef = Number(opts.referenceFrame);
      const total = Number($c.mdSession?.frame_count ?? 0);
      if (Number.isInteger(nextRef) && nextRef >= 0 && (total <= 0 || nextRef < total)) {
        if (nextRef !== $c.mdActiveRefFrame) {
          $c.mdActiveRefFrame = nextRef;
          invalidateCache = true;
        }
      }
    }
    if (invalidateCache) {
      $c.mdAnalyzeGuard.invalidate();
      $c.mdFrameStateRev += 1;
      $c.mdFrameCache.clear();
      $c.mdInflightFrames.clear();
      if ($c.mdSession) {
        void seekMdFrame($c.mdFrameIndex).catch(() => {});
      }
    }
  }

  let mdPendingSeekUiOnly = true;

  async function seekMdFrame(
    targetIdx,
    { isPlaybackTick = false, uiOnly: initialUiOnly = false, _fromMovieRestore = false } = {}
  ) {
    if ($c.mdMovieRendering && !_fromMovieRestore) return null;
    if (!$c.mdSession) return null;
    const total = Number($c.mdSession.frame_count ?? 0);
    if (total <= 0) return null;
    const clamped = Math.max(0, Math.min(total - 1, Math.round(Number(targetIdx) || 0)));
    const wasPending = $c.mdPendingSeekIndex !== null;
    $c.mdPendingSeekIndex = clamped;
    mdPendingSeekUiOnly = wasPending ? (mdPendingSeekUiOnly && Boolean(initialUiOnly)) : Boolean(initialUiOnly);
    if ($c.mdSeekBusy) {
      return mdSeekInflightPromise ? await mdSeekInflightPromise.catch(() => null) : null;
    }

    $c.mdSeekBusy = true;
    let runSeek = null;
    runSeek = (async () => {
      let lastDecoded = null;
      let appliedFullSeek = false;
      try {
        while ($c.mdPendingSeekIndex !== null && $c.mdSession) {
          const idx = $c.mdPendingSeekIndex;
          const uiOnly = mdPendingSeekUiOnly;
          $c.mdPendingSeekIndex = null;
          mdPendingSeekUiOnly = true;
          const reqSessionId = $c.mdSession.session_id;
          const reqSessionEpoch = mdSessionEpoch;
          const reqRev = $c.mdFrameStateRev;
          const reqRefFrame = $c.mdActiveRefFrame;
          const reqTotal = Math.max(1, Number($c.mdSession.frame_count ?? total));
          let frame = null;
          try {
            frame = await fetchMdFrameCached(idx);
          } catch (fetchErr) {
            const isStaleSession =
              !$c.mdSession ||
              $c.mdSession.session_id !== reqSessionId ||
              mdSessionEpoch !== reqSessionEpoch ||
              reqRev !== $c.mdFrameStateRev;
            if (isStaleSession) {
              if ($c.mdPendingSeekIndex !== null) continue;
              break;
            }
            throw fetchErr;
          }
          if (
            !frame ||
            !$c.mdSession ||
            $c.mdSession.session_id !== reqSessionId ||
            mdSessionEpoch !== reqSessionEpoch ||
            reqRev !== $c.mdFrameStateRev
          ) {
            if ($c.mdPendingSeekIndex !== null) continue;
            break;
          }
          $c.mdFrameIndex = idx;
          lastDecoded = frame;
          if (!uiOnly) {
            appliedFullSeek = true;
            prefetchMdFrames(idx, $c.mdPlaying ? 8 : 3);
          }
          $c.ui.setMdFrameState?.({
            frameIndex: idx,
            totalFrames: reqTotal,
            timePs: frame.timePs,
            rmsdAngstrom: frame.rmsdAngstrom,
            ligandRmsdAngstrom: frame.ligandRmsdAngstrom ?? null,
            rgAngstrom: frame.rgAngstrom,
            referenceFrame: frame.referenceFrame ?? reqRefFrame,
            playing: $c.mdPlaying,
          });
          if (
            !uiOnly &&
            $c.mdActiveViewMode &&
            $c.molstarInitialized &&
            $c.molstarShowingMd &&
            $c.mdSession?.session_id === reqSessionId &&
            mdSessionEpoch === reqSessionEpoch &&
            reqRev === $c.mdFrameStateRev
          ) {
            await $c.molstar.applyMdFrame({
              frameIndex: idx,
              timePs: frame.timePs,
              coords: frame.coords,
            });
            if (!isPlaybackTick || $c.mdPillTickCounter++ % 12 === 0) {
              $c.updateMolstarPill();
            }
          }
        }
        if (!isPlaybackTick && appliedFullSeek) {
          $c.bumpUiRevision();
        }
        return lastDecoded;
      } catch (err) {
        stopMdPlayback();
        $c.reportError(err);
        throw err;
      } finally {
        if (mdSeekInflightPromise === runSeek) {
          $c.mdSeekBusy = false;
          mdSeekInflightPromise = null;
        }
      }
    })();
    mdSeekInflightPromise = runSeek;
    return runSeek;
  }

  function classifyMdSessionProvenance(summary, req = null) {
    if (!summary || typeof summary !== 'object') return summary;
    const explicitReqTier = req?.provenance_tier ? String(req.provenance_tier).trim().toUpperCase() : '';
    const existingTier = summary.provenance_tier ? String(summary.provenance_tier).trim().toUpperCase() : '';
    const hintText = [
      summary.title,
      summary.session_id,
      summary.topology_name,
      summary.trajectory_name,
      req?.topology_filename,
      req?.trajectory_filename,
      req?.topology_path,
      req?.trajectory_path,
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    const inferredTier =
      hintText.includes('illustrative') || hintText.includes('pocket_demo')
        ? 'ILLUSTRATIVE'
        : null;
    const resolved =
      $c.resolveConservativeProvenanceTier?.(explicitReqTier || null, existingTier || null, inferredTier) ||
      explicitReqTier ||
      existingTier ||
      inferredTier ||
      null;
    if (resolved && (resolved !== 'LIVE' || explicitReqTier === 'LIVE' || existingTier === 'LIVE')) {
      summary.provenance_tier = resolved;
    }
    if (req?.provenance_note && !summary.provenance_note) {
      summary.provenance_note = String(req.provenance_note);
    }
    return summary;
  }

  let mdMovieProbeSeq = 0;

  async function probeMdMovieCapability(rawCfg = null) {
    if (typeof $c.detectWebCodecsMp4Support !== 'function') return null;
    const seq = ++mdMovieProbeSeq;
    const totalFrames = Math.max(1, Number($c.mdSession?.frame_count ?? 1));
    const userCfg = rawCfg && typeof rawCfg === 'object' ? rawCfg : $c.ui.getMdMovieConfig?.() || {};
    const plan = $c.planMdMovieFrames(userCfg, { totalFrames });
    const probe = await $c
      .detectWebCodecsMp4Support({
        width: plan.width,
        height: plan.height,
        fps: plan.config.fps,
        bitrate: plan.bitrate,
      })
      .catch(() => null);
    if (probe && seq === mdMovieProbeSeq) {
      $c.ui.setMdMovieCapability?.(probe);
    }
    return probe;
  }

  async function finishOpenMdSession(
    summary,
    { activateView = true, initialFrameIndex = 0, fromProjectLoad = false } = {}
  ) {
    if (!fromProjectLoad || activateView) {
      $c.ui.setWelcomeVisible?.(false);
    }
    stopMdStoryboardPreview();
    if ($c.activeComplex && !$c.isEphemeralComplexId($c.activeComplex)) {
      $c.mdPreViewPermanentComplexId = $c.activeComplex;
    }
    const totalFrames = Math.max(1, Number(summary?.frame_count ?? 1));
    const clampedFrame = Math.max(
      0,
      Math.min(totalFrames - 1, Math.round(Number(initialFrameIndex) || 0))
    );
    $c.mdSession = summary;
    $c.mdActiveViewMode = Boolean(activateView);
    $c.mdSyncedFrameKey = '';
    $c.mdSyncedComplexId = '';
    $c.mdFrameIndex = clampedFrame;
    $c.mdActiveRefFrame = 0;
    $c.mdActiveAlignMode = $c.MdAlignMode.Backbone;
    $c.mdAnalyzeGuard.invalidate();
    if (activateView || !fromProjectLoad) {
      $c.hydrositeGuard.invalidate();
      $c.ui.resetAnalysisPanels?.({ scope: 'md' });
      if ($c.molstarInitialized) void $c.molstar.setHydrositeOverlay?.([]);
    }
    const openRev = ++$c.mdFrameStateRev;
    const openSessionEpoch = ++mdSessionEpoch;
    const openResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    const prevMovieP = mdMovieInflightPromise;
    if ($c.mdMovieRendering) {
      $c.mdMovieAbortController?.abort?.();
    }
    classifyMdSessionProvenance(summary);
    $c.mdPendingSeekIndex = null;
    $c.mdReport = null;
    $c.mdGeometryReport = null;
    $c.md2dOccupancyDiagram = null;
    $c.mdBindingEnergyReport = null;
    $c.mdThermodynamicsReport = null;
    if (fromProjectLoad) {
      $c.mdComparisonReport = null;
    }
    $c.ui.resetMdAdvancedPanels?.({ preservePinnedRuns: !fromProjectLoad });
    $c.ui.setMdGeometryReport?.(null);
    $c.ui.setMd2dOccupancyDiagram?.(null);
    $c.ui.setMdBindingEnergyReport?.(null);
    const initialProvTier =
      $c.resolveConservativeProvenanceTier?.(summary?.provenance_tier) || 'LIVE';
    $c.mdStoryboard = $c.normalizeMdStoryboard(
      {
        title: summary.title || 'MD Scenario',
        provenanceTier: initialProvTier,
        alignMode: $c.mdActiveAlignMode,
        referenceFrame: $c.mdActiveRefFrame,
        shots: [],
      },
      { totalFrames }
    );
    $c.mdFrameCache.clear();
    $c.mdInflightFrames.clear();
    $c.mdLastTickMs = 0;
    const fetchedTopoPdb = await $c.bridge.getMdTopologyPdb(summary.session_id);
    if (prevMovieP) {
      await prevMovieP.catch(() => {});
    }
    if (
      openRev !== $c.mdFrameStateRev ||
      mdSessionEpoch !== openSessionEpoch ||
      Number($c.workspaceResetEpoch ?? 0) !== openResetEpoch ||
      $c.mdSession?.session_id !== summary.session_id
    ) {
      return null;
    }
    $c.mdTopologyPdb = fetchedTopoPdb;
    $c.ui.setMdSession?.(summary);
    $c.ui.setMdStoryboard?.($c.mdStoryboard);
    $c.ui.setMdStoryboardKeyMoments?.($c.detectMdKeyMoments(null, totalFrames));
    void probeMdMovieCapability($c.ui.getMdMovieConfig?.() || {}).catch(() => {});
    if (activateView) {
      if ($c.activeTab === 'md' || $c.molstarInitialized) {
        await ensureMdIntoMolstar();
        if (prevMovieP && $c.molstarInitialized) {
          await $c.molstar.applySceneAppearance?.($c.activeSceneAppearance).catch(() => {});
        }
      }
      await seekMdFrame(clampedFrame);
      $c.updateMolstarPill();
    } else {
      $c.ui.setMdFrameState?.({
        frameIndex: clampedFrame,
        totalFrames,
        playing: false,
      });
    }
    return summary;
  }

  async function openMdSession(req) {
    const releaseMdBusy = $c.beginBusyOp?.('md') || (() => {});
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    try {
      $c.ui.clearError();
      stopMdPlayback();
      const prevId = $c.mdSession?.session_id;
      $c.ui.setMdBusy?.(true, 'Opening...');
      const summary = await $c.bridge.openMdSession(req);
      classifyMdSessionProvenance(summary, req);
      if (Number($c.workspaceResetEpoch ?? 0) !== startResetEpoch) {
        if (summary?.session_id) {
          await $c.bridge.closeMdSession(summary.session_id).catch(() => false);
        }
        return null;
      }
      if (prevId && prevId !== summary.session_id) {
        if ($c.mdMovieRendering) {
          $c.mdMovieAbortController?.abort?.();
        }
        await $c.bridge.closeMdSession(prevId).catch(() => false);
      }
      return await finishOpenMdSession(summary);
    } catch (err) {
      $c.reportError(err);
      throw err;
    } finally {
      releaseMdBusy();
      $c.ui.setMdBusy?.(false);
    }
  }

  async function uploadMdSession(req) {
    const releaseMdBusy = $c.beginBusyOp?.('md') || (() => {});
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    try {
      $c.ui.clearError();
      stopMdPlayback();
      const prevId = $c.mdSession?.session_id;
      $c.ui.setMdBusy?.(true, 'Uploading...');
      const summary = await $c.bridge.uploadMdSession(req);
      classifyMdSessionProvenance(summary, req);
      if (Number($c.workspaceResetEpoch ?? 0) !== startResetEpoch) {
        if (summary?.session_id) {
          await $c.bridge.closeMdSession(summary.session_id).catch(() => false);
        }
        return null;
      }
      if (prevId && prevId !== summary.session_id) {
        if ($c.mdMovieRendering) {
          $c.mdMovieAbortController?.abort?.();
        }
        await $c.bridge.closeMdSession(prevId).catch(() => false);
      }
      return await finishOpenMdSession(summary);
    } catch (err) {
      $c.reportError(err);
      throw err;
    } finally {
      releaseMdBusy();
      $c.ui.setMdBusy?.(false);
    }
  }

  async function closeMdSession() {
    try {
      $c.ui.clearError();
      stopMdPlayback();
      stopMdStoryboardPreview();
      if ($c.mdMovieRendering) {
        $c.mdMovieAbortController?.abort?.();
      }
      const prevId = $c.mdSession?.session_id;
      const wasViewingEphemeral = $c.isEphemeralComplexId($c.activeComplex);
      for (const ephId of Array.from($c.ephemeralComplexIds)) {
        $c.bridge._rawPdbCache?.delete?.(ephId);
        $c.bridge._rawPdbCache?.delete?.(ephId.toLowerCase());
      }
      $c.ephemeralComplexIds.clear();
      $c.mdSession = null;
      $c.mdActiveViewMode = false;
      $c.mdSyncedFrameKey = '';
      $c.mdSyncedComplexId = '';
      $c.mdTopologyPdb = null;
      $c.mdReport = null;
      $c.mdStoryboard = { version: 1, title: 'MD Scenario', templateId: null, shots: [], totalDurationSec: 0 };
      $c.mdGeometryReport = null;
      $c.md2dOccupancyDiagram = null;
      $c.mdBindingEnergyReport = null;
      $c.mdThermodynamicsReport = null;
      $c.mdComparisonReport = null;
      if ($c.mdRmsfHeatmapActive) {
        await setMdRmsfHeatmap(false);
      }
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
      mdSessionEpoch += 1;
      $c.ui.setMdSession?.(null);
      $c.ui.setMdStoryboard?.($c.mdStoryboard);
      $c.ui.setMdStoryboardKeyMoments?.([]);
      if (prevId) {
        await $c.bridge.closeMdSession(prevId).catch(() => false);
      }
      if ($c.studioInitialized && ($c.studioComplexId === '__md_live__' || $c.studioComplexId === '__md_preview__' || wasViewingEphemeral)) {
        await $c.engine.clearCachedBundles?.({ preserveActive: false });
        $c.studioComplexId = null;
        $c.studioLoadedEntityId = null;
      }
      if (wasViewingEphemeral) {
        const restoreId =
          $c.mdPreViewPermanentComplexId &&
          $c.complexInventory.some((c) => c.id === $c.mdPreViewPermanentComplexId)
            ? $c.mdPreViewPermanentComplexId
            : $c.complexInventory[0]?.id || null;
        if (restoreId) {
          $c.molstarShowingMd = false;
          await $c.selectComplex(restoreId);
        } else {
          $c.activeComplex = null;
          $c.molstarLoadedComplexId = null;
          $c.ui.setWelcomeVisible?.(true);
        }
      } else if ($c.molstarInitialized && $c.molstarShowingMd) {
        $c.molstarShowingMd = false;
        if ($c.activeComplex) {
          await $c.loadComplexIntoMolstar($c.activeComplex);
        } else {
          $c.ui.setWelcomeVisible?.(true);
        }
      }
      $c.updateMolstarPill();
      return true;
    } catch (err) {
      $c.reportError(err);
      return false;
    }
  }

  async function analyzeMdTrajectory(req = {}) {
    if (!$c.mdSession?.session_id) return null;
    const reqSessionId = $c.mdSession.session_id;
    const analyzeRev = $c.mdAnalyzeGuard.next();
    let releaseMdBusy = null;
    try {
      $c.ui.clearError();
      $c.ui.setMdAnalyzeError?.(null);
      const baseCfg = $c.ui.getMdAnalyzeConfig ? $c.ui.getMdAnalyzeConfig() : {};
      const merged = {
        ...baseCfg,
        ...req,
        session_id: reqSessionId,
      };
      // KS-29 & KS-36: validate all ranges/cutoffs/temperature/SASA strictly BEFORE starting analysis or invoking Rust.
      const normalizedReq = $c.normalizeMdAnalyzeRequest(merged, {
        totalFrames: Number($c.mdSession.frame_count ?? 0) || null,
      });
      // KS-41: Sync any explicit programmatic overrides to the form BEFORE invoking async analysis so
      // subsequent user edits during execution are preserved and never overwritten on completion.
      if (req && typeof req === 'object' && Object.keys(req).length > 0) {
        $c.ui.syncMdAnalyzeInputs?.(req);
      }
      $c.ui.setMdFieldErrors?.([]);
      releaseMdBusy = $c.beginBusyOp?.('md') || (() => {});
      $c.ui.setMdBusy?.(true, 'Analyzing...');
      const report = await $c.bridge.analyzeMdTrajectory(normalizedReq);
      if (!$c.mdAnalyzeGuard.isCurrent(analyzeRev) || !$c.mdSession || $c.mdSession.session_id !== reqSessionId) {
        return null;
      }
      if ($c.mdSession?.provenance_tier && report && typeof report === 'object' && !report.provenance_tier) {
        report.provenance_tier = $c.mdSession.provenance_tier;
      }
      $c.mdReport = report;
      const nextRef = Number(report?.reference_frame ?? 0);
      const nextAlign = report?.align_mode || $c.MdAlignMode.Backbone;
      const refOrAlignChanged =
        nextRef !== $c.mdActiveRefFrame ||
        nextAlign !== $c.mdActiveAlignMode ||
        (nextAlign === $c.MdAlignMode.None && $c.mdLiveAlign);
      $c.mdActiveRefFrame = nextRef;
      $c.mdActiveAlignMode = nextAlign;
      if (refOrAlignChanged) {
        $c.mdFrameStateRev += 1;
        $c.mdFrameCache.clear();
        $c.mdInflightFrames.clear();
      }
      $c.ui.setMdAnalysisReport?.(report, normalizedReq, { syncInputs: false });
      $c.ui.setMdStoryboardKeyMoments?.($c.detectMdKeyMoments(report, $c.mdSession.frame_count || 1));
      if ($c.mdSession && $c.mdSession.session_id === reqSessionId && $c.mdAnalyzeGuard.isCurrent(analyzeRev)) {
        await seekMdFrame($c.mdFrameIndex).catch(() => {});
      }
      if ($c.mdRmsfHeatmapActive && $c.mdAnalyzeGuard.isCurrent(analyzeRev)) {
        void setMdRmsfHeatmap(true);
      }
      return report;
    } catch (err) {
      if ($c.mdAnalyzeGuard.isCurrent(analyzeRev) && $c.mdSession?.session_id === reqSessionId) {
        const fieldErrors = Array.isArray(err?.fieldErrors) && err.fieldErrors.length
          ? err.fieldErrors
          : err?.field
            ? [{ field: err.field, message: err?.message || String(err) }]
            : [];
        if (fieldErrors.length > 0) {
          $c.ui.setMdFieldErrors?.(fieldErrors);
        }
        // KS-29 & KS-36: invalidate stale report & disable CSV export when analysis request is rejected or fails.
        $c.mdReport = null;
        $c.ui.setMdAnalysisReport?.(null);
        $c.ui.setMdAnalyzeError?.(err?.message || String(err));
        $c.reportError(err);
      }
      throw err;
    } finally {
      if (releaseMdBusy) {
        releaseMdBusy();
      }
      if (releaseMdBusy && $c.mdAnalyzeGuard.isCurrent(analyzeRev)) {
        $c.ui.setMdBusy?.(false);
      }
    }
  }

  async function computeMdGeometrySeries(req = {}) {
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    const reqSessionId = $c.mdSession?.session_id || null;
    if (!reqSessionId) return null;
    if (req?.autoPresetOnly) {
      if ($c.mdGeometryReport && $c.mdGeometryReport.session_id === reqSessionId) {
        return $c.mdGeometryReport;
      }
      const firstPreset = $c.mdSession.geometry_presets?.[0];
      if (!firstPreset) return null;
      req = {
        session_id: reqSessionId,
        kind: firstPreset.kind,
        atoms: firstPreset.atoms,
        label: firstPreset.label,
      };
    }
    if (typeof $c.bridge.computeMdGeometrySeries !== 'function') return null;
    const releaseMdBusy = $c.beginBusyOp?.('md') || (() => {});
    try {
      $c.ui.clearError();
      const baseCfg = $c.ui.getMdAnalyzeConfig ? $c.ui.getMdAnalyzeConfig() : {};
      const safeNonNegInt = (v, fallback) => {
        const n = Number(v);
        return v !== '' && v !== null && v !== undefined && Number.isInteger(n) && n >= 0 ? n : fallback;
      };
      const safePosInt = (v, fallback) => {
        const n = Number(v);
        return v !== '' && v !== null && v !== undefined && Number.isInteger(n) && n >= 1 ? n : fallback;
      };
      const report = await $c.bridge.computeMdGeometrySeries({
        align_mode: baseCfg.align_mode || currentMdAlignMode(),
        start_frame: safeNonNegInt(baseCfg.start_frame, 0),
        end_frame:
          baseCfg.end_frame === null || baseCfg.end_frame === undefined || baseCfg.end_frame === ''
            ? null
            : safePosInt(baseCfg.end_frame, null),
        stride: safePosInt(baseCfg.stride, 1),
        ...req,
        session_id: reqSessionId,
      });
      if (Number($c.workspaceResetEpoch ?? 0) !== startResetEpoch || $c.mdSession?.session_id !== reqSessionId) {
        return null;
      }
      const tagged = report && typeof report === 'object' ? { ...report, session_id: reqSessionId } : report;
      $c.mdGeometryReport = tagged;
      $c.ui.setMdGeometryReport?.(tagged);
      return tagged;
    } catch (err) {
      if (Number($c.workspaceResetEpoch ?? 0) === startResetEpoch && $c.mdSession?.session_id === reqSessionId) {
        $c.reportError(err);
      }
      throw err;
    } finally {
      releaseMdBusy();
    }
  }

  async function setMdRmsfHeatmap(enabled = true) {
    const want = Boolean(enabled);
    if (want) {
      if (!$c.mdReport?.rmsf?.length) return false;
      const hm = $c.computeRmsfHeatmapColors($c.mdReport);
      if (!$c.mdRmsfHeatmapActive) {
        $c.mdRmsfPrevResidueColors = { ...($c.activeSceneAppearance?.residueOverrides?.colors || {}) };
      }
      $c.mdRmsfHeatmapActive = true;
      $c.activeSceneAppearance = $c.normalizeSceneAppearance({
        ...$c.activeSceneAppearance,
        residueOverrides: {
          ...($c.activeSceneAppearance?.residueOverrides || $c.createDefaultResidueOverrides()),
          colors: hm.colors,
        },
      });
      if ($c.molstarInitialized) {
        const camBefore = $c.molstar.getCameraSnapshot?.([0, 0, 0]);
        await $c.molstar.applySceneAppearance?.($c.activeSceneAppearance).catch(() => {});
        if (camBefore) $c.molstar.setCameraSnapshot?.(camBefore, [0, 0, 0]);
      }
      $c.ui.setMdRmsfHeatmapState?.({ active: true, minRmsf: hm.p05, maxRmsf: hm.p95 });
      return hm;
    }
    if (!$c.mdRmsfHeatmapActive) {
      $c.ui.setMdRmsfHeatmapState?.({ active: false });
      return false;
    }
    $c.mdRmsfHeatmapActive = false;
    $c.activeSceneAppearance = $c.normalizeSceneAppearance({
      ...$c.activeSceneAppearance,
      residueOverrides: {
        ...($c.activeSceneAppearance?.residueOverrides || $c.createDefaultResidueOverrides()),
        colors: $c.mdRmsfPrevResidueColors || {},
      },
    });
    $c.mdRmsfPrevResidueColors = null;
    if ($c.molstarInitialized) {
      const camBefore = $c.molstar.getCameraSnapshot?.([0, 0, 0]);
      await $c.molstar.applySceneAppearance?.($c.activeSceneAppearance).catch(() => {});
      if (camBefore) $c.molstar.setCameraSnapshot?.(camBefore, [0, 0, 0]);
    }
    $c.ui.setMdRmsfHeatmapState?.({ active: false });
    return true;
  }

  async function refreshMd2dOccupancyDiagram({ autoOnly = false } = {}) {
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    const reqSessionId = $c.mdSession?.session_id || null;
    if (!reqSessionId) return null;
    if (autoOnly && $c.md2dOccupancyDiagram && $c.md2dOccupancyDiagram._sessionId === reqSessionId) {
      return $c.md2dOccupancyDiagram;
    }
    if (
      typeof $c.bridge.snapshotMdFrameToComplex !== 'function' ||
      typeof $c.bridge.getInteractionDiagram2d !== 'function'
    ) {
      return null;
    }
    const releaseMdBusy = $c.beginBusyOp?.('md') || (() => {});
    try {
      $c.ui.clearError();
      const targetIdx = Math.max(0, Number($c.mdFrameIndex) || 0);
      const snap = await $c.bridge.snapshotMdFrameToComplex(
        reqSessionId,
        targetIdx,
        currentMdAlignMode(),
        { ephemeral: true }
      );
      if (!snap?.id || Number($c.workspaceResetEpoch ?? 0) !== startResetEpoch || $c.mdSession?.session_id !== reqSessionId) {
        return null;
      }
      if (snap.is_ephemeral) {
        $c.ephemeralComplexIds.add(String(snap.id).toUpperCase());
      }
      const diagram = await $c.bridge.getInteractionDiagram2d(snap.id, {
        ligandId: null,
        centeredCoords: null,
      });
      if (Number($c.workspaceResetEpoch ?? 0) !== startResetEpoch || $c.mdSession?.session_id !== reqSessionId) {
        return null;
      }
      $c.md2dOccupancyDiagram = diagram ? { ...diagram, _sessionId: reqSessionId } : null;
      $c.ui.setMd2dOccupancyDiagram?.($c.md2dOccupancyDiagram, { frameIndex: targetIdx });
      return $c.md2dOccupancyDiagram;
    } catch (err) {
      if (Number($c.workspaceResetEpoch ?? 0) === startResetEpoch && $c.mdSession?.session_id === reqSessionId) {
        $c.reportError(err);
      }
      return null;
    } finally {
      releaseMdBusy();
    }
  }

  async function scoreMdBindingEnergy(req = {}) {
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    const reqSessionId = $c.mdSession?.session_id || null;
    if (!reqSessionId || typeof $c.bridge.scoreMdBindingEnergy !== 'function') return null;
    const releaseMdBusy = $c.beginBusyOp?.('md') || (() => {});
    try {
      $c.ui.clearError();
      $c.ui.setMdBusy?.(true, 'Scoring ΔG...');
      const rep = await $c.bridge.scoreMdBindingEnergy({
        session_id: reqSessionId,
        engine: req?.engine || 'built_in_vina_empirical',
        sample_count: Number(req?.sample_count ?? 12) || 12,
        use_cluster_medoids: Boolean(req?.use_cluster_medoids),
        align_mode: currentMdAlignMode(),
      });
      if (Number($c.workspaceResetEpoch ?? 0) !== startResetEpoch || $c.mdSession?.session_id !== reqSessionId) {
        return null;
      }
      $c.mdBindingEnergyReport = rep || null;
      $c.ui.setMdBindingEnergyReport?.(rep);
      return rep;
    } catch (err) {
      if (Number($c.workspaceResetEpoch ?? 0) === startResetEpoch && $c.mdSession?.session_id === reqSessionId) {
        $c.reportError(err);
      }
      return null;
    } finally {
      releaseMdBusy();
      $c.ui.setMdBusy?.(false);
    }
  }

  async function loadMdThermodynamics(opts = {}) {
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    const startSessionEpoch = mdSessionEpoch;
    const startSessionId = $c.mdSession?.session_id || null;
    const isStillCurrent = () =>
      Number($c.workspaceResetEpoch ?? 0) === startResetEpoch &&
      mdSessionEpoch === startSessionEpoch &&
      ($c.mdSession?.session_id || null) === startSessionId;
    if (typeof $c.bridge.parseMdThermodynamics !== 'function') return null;
    const releaseMdBusy = $c.beginBusyOp?.('md') || (() => {});
    try {
      $c.ui.clearError();
      if (opts?.openPicker) {
        if (typeof $c.bridge.pickMdFile === 'function') {
          const pickedPath = await $c.bridge.pickMdFile('thermodynamics');
          if (!pickedPath || !isStillCurrent()) return null;
          const rep = await $c.bridge.parseMdThermodynamics({ path: pickedPath });
          if (!isStillCurrent()) return null;
          $c.mdThermodynamicsReport = rep || null;
          $c.ui.setMdThermodynamicsReport?.(rep);
          return rep;
        }
        opts.fileInput?.click?.();
        return null;
      }
      const rep = await $c.bridge.parseMdThermodynamics({
        path: opts?.path || null,
        filename: opts?.filename || null,
        content_base64: opts?.content_base64 || null,
      });
      if (!isStillCurrent()) return null;
      $c.mdThermodynamicsReport = rep || null;
      $c.ui.setMdThermodynamicsReport?.(rep);
      return rep;
    } catch (err) {
      if (isStillCurrent()) {
        $c.reportError(err);
      }
      return null;
    } finally {
      releaseMdBusy();
    }
  }

  async function compareMdRuns(req = {}) {
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    const startSessionEpoch = mdSessionEpoch;
    if (typeof $c.bridge.compareMdReports !== 'function') return null;
    const runs = Array.isArray(req?.runs) ? req.runs : [];
    if (runs.length < 2) return null;
    const releaseMdBusy = $c.beginBusyOp?.('md') || (() => {});
    try {
      $c.ui.clearError();
      const rep = await $c.bridge.compareMdReports({
        runs,
        base_run_id: req?.base_run_id || null,
        target_run_id: req?.target_run_id || null,
      });
      if (Number($c.workspaceResetEpoch ?? 0) !== startResetEpoch || mdSessionEpoch !== startSessionEpoch) {
        return null;
      }
      $c.mdComparisonReport = rep || null;
      $c.ui.setMdComparisonReport?.(rep);
      return rep;
    } catch (err) {
      if (Number($c.workspaceResetEpoch ?? 0) === startResetEpoch && mdSessionEpoch === startSessionEpoch) {
        $c.reportError(err);
      }
      return null;
    } finally {
      releaseMdBusy();
    }
  }

  async function exportMdCsv(kind = $c.MdExportKind.TimeSeries) {
    try {
      if (!$c.mdSession?.session_id) return null;
      $c.ui.clearError();
      const map = {
        hbonds: $c.MdExportKind.Contacts,
        metals: $c.MdExportKind.Contacts,
        interaction_timeline: $c.MdExportKind.InteractionTimeline,
        sid: $c.MdExportKind.InteractionTimeline,
        pca: $c.MdExportKind.Pca,
        clusters: $c.MdExportKind.Clusters,
        cluster_medoids_pdb: $c.MdExportKind.ClusterMedoidsPdb,
        dssp: $c.MdExportKind.Dssp,
        dccm: $c.MdExportKind.Dccm,
        binding_energy: $c.MdExportKind.BindingEnergy,
      };
      const mappedKind = map[kind] || kind;
      // KS-36 & KS-39: block stale/outdated analysis exports AND assert exact cached report revision in Rust.
      let expectedReportRevision = null;
      if (mappedKind !== $c.MdExportKind.BindingEnergy) {
        const refMismatch =
          $c.mdReport && Number($c.mdReport.reference_frame ?? 0) !== Number($c.mdActiveRefFrame ?? 0);
        if (!$c.mdReport || $c.ui.isMdReportStale?.() || refMismatch) {
          throw new Error(
            'MD analysis report is missing or outdated for the current parameters/reference; run Trajectory Analytics before exporting.'
          );
        }
        if ($c.mdReport.report_revision != null && Number.isFinite(Number($c.mdReport.report_revision))) {
          expectedReportRevision = Math.trunc(Number($c.mdReport.report_revision));
        }
      }
      const exportSessionId = $c.mdSession.session_id;
      const mdProv = String(
        $c.mdSession?.provenance_tier ||
          $c.mdReport?.provenance_tier ||
          (String($c.mdSession?.title || '').toLowerCase().includes('illustrative') ||
          String(exportSessionId || '').toLowerCase().includes('pocket_demo')
            ? 'ILLUSTRATIVE'
            : 'LIVE')
      )
        .trim()
        .toUpperCase();
      const out = await $c.bridge.exportMdCsv(exportSessionId, mappedKind, {
        expectedReportRevision,
      });
      const isPdb = mappedKind === $c.MdExportKind.ClusterMedoidsPdb;
      let payloadBytes = out.bytes;
      if ((mdProv === 'ILLUSTRATIVE' || mdProv === 'REFERENCE') && payloadBytes) {
        const prefix = isPdb
          ? `REMARK 999 KITE-PROVENANCE: ${mdProv} (Teaching/reference fixture — not an experimental simulation)\n`
          : `# provenance_tier=${mdProv}; note=Teaching/reference fixture - metrics computed live by Rust kite-md\n`;
        const enc = new TextEncoder().encode(prefix);
        const body = payloadBytes instanceof Uint8Array ? payloadBytes : new Uint8Array(payloadBytes);
        const merged = new Uint8Array(enc.length + body.length);
        merged.set(enc, 0);
        merged.set(body, enc.length);
        payloadBytes = merged;
      }
      return await $c.downloadBinaryFile(
        out.filename,
        out.mimeType || (isPdb ? 'chemical/x-pdb; charset=utf-8' : 'text/csv; charset=utf-8'),
        payloadBytes,
        isPdb
          ? { filterName: 'Multi-MODEL PDB Structure', extensions: ['pdb'] }
          : { filterName: 'CSV Spreadsheet', extensions: ['csv'] }
      );
    } catch (err) {
      const msg = String(err?.message || err || '');
      if (
        msg.includes('no valid cached MD analysis report') ||
        msg.includes('MD analysis report changed')
      ) {
        $c.mdReport = null;
        $c.ui.setMdAnalysisReport?.(null);
        $c.ui.setMdAnalyzeError?.(msg);
      }
      $c.reportError(err);
      throw err;
    }
  }

  async function syncActiveMdFrameToWorkspace({ targetTab = $c.activeTab, preserveWorldCam = null } = {}) {
    if (!$c.mdSession?.session_id || !$c.mdTopologyPdb) return false;
    const alignMode = currentMdAlignMode();
    const frameIdx = Math.max(0, Number($c.mdFrameIndex) || 0);
    const desiredKey = `${$c.mdSession.session_id}:${frameIdx}:${alignMode}:${$c.mdActiveRefFrame}`;

    if ($c.activeComplex && !$c.isEphemeralComplexId($c.activeComplex)) {
      $c.mdPreViewPermanentComplexId = $c.activeComplex;
    }

    // Already synced to this exact MD frame & alignment: just ensure target renderer shows it.
    if (desiredKey === $c.mdSyncedFrameKey && $c.mdSyncedComplexId && $c.activeComplex === $c.mdSyncedComplexId) {
      $c.ui.setWelcomeVisible?.(false);
      if (targetTab !== 'studio' && (!$c.molstarInitialized || $c.molstarShowingMd)) {
        $c.molstarShowingMd = false;
        await $c.loadComplexIntoMolstar($c.activeComplex);
        await $c.molstar.applySceneAppearance?.($c.activeSceneAppearance);
        if (preserveWorldCam) {
          $c.molstar.setCameraSnapshot?.(preserveWorldCam, [0, 0, 0]);
        }
      }
      return true;
    }

    if (typeof $c.bridge.snapshotMdFrameToComplex === 'function') {
      try {
        const prevSyncedId = $c.mdSyncedComplexId;
        // KS-33: transient MD frame inspection NEVER registers a permanent docking receptor or mutates campaign targets.
        const summary = await $c.bridge.snapshotMdFrameToComplex(
          $c.mdSession.session_id,
          frameIdx,
          alignMode,
          { ephemeral: true }
        );
        if (summary?.id) {
          if (prevSyncedId && prevSyncedId !== summary.id && $c.isEphemeralComplexId(prevSyncedId)) {
            $c.bridge._rawPdbCache?.delete?.(prevSyncedId);
            $c.bridge._rawPdbCache?.delete?.(prevSyncedId.toLowerCase());
            $c.ephemeralComplexIds.delete(String(prevSyncedId).toUpperCase());
          }
          $c.ephemeralComplexIds.add(String(summary.id).toUpperCase());
          $c.mdSyncedFrameKey = desiredKey;
          $c.mdSyncedComplexId = summary.id;
          $c.molstarShowingMd = false;
          await $c.selectComplex(summary.id, {
            fromMdSync: true,
            ephemeralPreview: true,
            preserveMolstarWorldCam: preserveWorldCam,
          });
          return true;
        }
      } catch {
        // Fall back to direct live MD frame projection below if snapshot endpoint is unavailable.
      }
    }

    // Fallback: keep current MD frame directly visible in Mol* / Studio without blanking viewport
    $c.ui.setWelcomeVisible?.(false);
    if (targetTab === 'studio') {
      const frame = await fetchMdFrameCached(frameIdx).catch(() => null);
      if (frame?.coords) {
        await $c.ensureStudioEngine();
        const framePdb = $c.applyCoordsToPdbText($c.mdTopologyPdb, frame.coords);
        await $c.engine.setComplexFromPdb(
          '__md_live__',
          { pdbText: framePdb, ligandRes: $c.mdSession.ligand_res || undefined },
          {
            sceneAppearance: $c.activeSceneAppearance,
            resetCamera: !preserveWorldCam,
            forceRebuild: true,
          }
        );
        $c.studioComplexId = '__md_live__';
        $c.studioAppliedAppearanceJson = JSON.stringify($c.activeSceneAppearance);
        const c = $c.engine.getLigandCentroid?.();
        if (Array.isArray(c) && c.length === 3) {
          $c.activeLigandCentroid = c;
        }
        if (preserveWorldCam) {
          const studioCam = $c.crystalToStudioCamera(preserveWorldCam, $c.activeLigandCentroid);
          await $c.engine.applyCameraSnapshot?.(studioCam);
          $c.hasSyncedCamera = true;
          $c.ui.setStudioSyncStatus('Synced from MD Frame', 'ok');
        }
      }
    } else if (!$c.molstarShowingMd) {
      await ensureMdIntoMolstar();
      await seekMdFrame(frameIdx).catch(() => {});
      if (preserveWorldCam) {
        $c.molstar.setCameraSnapshot?.(preserveWorldCam, [0, 0, 0]);
      }
    }
    return false;
  }

  async function snapshotMdFrameToComplex(
    frameIdx = $c.mdFrameIndex,
    targetTab = 'studio',
    { promoteToLibrary = false } = {}
  ) {
    try {
      if (!$c.mdSession?.session_id) return null;
      $c.ui.clearError();
      stopMdPlayback();
      const targetIdx = Number(frameIdx ?? $c.mdFrameIndex) || 0;
      const alignMode = currentMdAlignMode();
      const prevWorldCam = $c.molstarInitialized ? $c.molstar.getCameraSnapshot?.([0, 0, 0]) : null;
      if ($c.activeComplex && !$c.isEphemeralComplexId($c.activeComplex)) {
        $c.mdPreViewPermanentComplexId = $c.activeComplex;
      }
      const prevSyncedId = $c.mdSyncedComplexId;
      const summary = await $c.bridge.snapshotMdFrameToComplex(
        $c.mdSession.session_id,
        targetIdx,
        alignMode,
        { ephemeral: !promoteToLibrary }
      );
      if (promoteToLibrary) {
        const complexes = await $c.bridge.listComplexes().catch(() => []);
        if (Array.isArray(complexes) && complexes.length > 0) {
          $c.complexInventory = complexes.map((c) => ({
            ...c,
            title: $c.COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
          }));
        }
        $c.ui.setComplexOptions($c.complexInventory, summary.id);
        $c.mdPreViewPermanentComplexId = summary.id;
      } else {
        if (prevSyncedId && prevSyncedId !== summary.id && $c.isEphemeralComplexId(prevSyncedId)) {
          $c.bridge._rawPdbCache?.delete?.(prevSyncedId);
          $c.bridge._rawPdbCache?.delete?.(prevSyncedId.toLowerCase());
          $c.ephemeralComplexIds.delete(String(prevSyncedId).toUpperCase());
        }
        $c.ephemeralComplexIds.add(String(summary.id).toUpperCase());
      }
      $c.mdActiveViewMode = !promoteToLibrary;
      $c.mdFrameIndex = targetIdx;
      $c.mdSyncedFrameKey = `${$c.mdSession.session_id}:${targetIdx}:${alignMode}:${$c.mdActiveRefFrame}`;
      $c.mdSyncedComplexId = summary.id;
      $c.molstarShowingMd = false;
      await $c.selectComplex(summary.id, {
        fromMdSync: !promoteToLibrary,
        ephemeralPreview: !promoteToLibrary,
        preserveMolstarWorldCam: prevWorldCam,
        mdFrameIndex: targetIdx,
      });
      if (targetTab === 'studio') {
        await $c.sendToStudio();
      } else {
        await $c.switchTab(targetTab);
      }
      return summary;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  function cancelMdMovie() {
    if ($c.mdMovieAbortController) {
      $c.mdMovieAbortController.abort();
      return true;
    }
    return false;
  }

  function captureMolstarThumbnailDataUrl() {
    if (!$c.molstarInitialized || !$c.molstar.canvasEl || typeof document === 'undefined') return null;
    try {
      $c.molstar._flushCanvasSync?.();
      const cv = document.createElement('canvas');
      cv.width = 160;
      cv.height = 90;
      const ctx = cv.getContext('2d');
      if (!ctx) return null;
      ctx.fillStyle = '#f5f7fa';
      ctx.fillRect(0, 0, 160, 90);
      const sw = $c.molstar.canvasEl.width || 160;
      const sh = $c.molstar.canvasEl.height || 90;
      const scale = Math.min(160 / sw, 90 / sh);
      const dw = Math.round(sw * scale);
      const dh = Math.round(sh * scale);
      ctx.drawImage($c.molstar.canvasEl, Math.round((160 - dw) * 0.5), Math.round((90 - dh) * 0.5), dw, dh);
      return cv.toDataURL('image/jpeg', 0.72);
    } catch {
      return null;
    }
  }

  function buildShotAppearanceFromEval(baseAppearance, ev, { forStudio = false } = {}) {
    const base = $c.normalizeSceneAppearance(baseAppearance);
    const nextSurfVis = Boolean(ev.surfaceVisible);
    const nextSurfOp = nextSurfVis ? Math.max(0.08, Math.min(1.0, Number(ev.surfaceOpacity ?? 0.35))) : 0;
    const nextSliceMode = ev.sliceMode === 'view-plane' ? 'view-plane' : 'none';
    const nextSliceOffset = Number(ev.sliceOffset ?? 0) || 0;
    const useGlassVeil = forStudio && nextSurfVis && nextSurfOp < 0.85;
    let nextSurface;
    if (useGlassVeil) {
      const { sssProfile: _dropSss, ...surfaceRest } = base.components.surface;
      nextSurface = {
        ...surfaceRest,
        visible: true,
        material: 'frosted-glass',
        subPresetId: 'ghost-pocket-veil',
        color: '#f4f8fc',
        roughness: 0.02,
        metalness: 0.0,
        opacity: 0.82,
        textureScale: 1.5,
        materialProfile: {
          ior: 1.16,
          transmission: 0.98,
          thickness: 0.0,
          attenuationDistance: 22.0,
          fresnelFalloff: 0.92,
          dispersion: 0.0,
          clearcoat: 0.88,
          clearcoatRoughness: 0.04,
        },
      };
    } else {
      nextSurface = {
        ...base.components.surface,
        visible: nextSurfVis,
        opacity: nextSurfVis ? nextSurfOp : base.components.surface.opacity,
      };
    }
    return $c.normalizeSceneAppearance({
      ...base,
      components: {
        ...base.components,
        cartoon: {
          ...base.components.cartoon,
          visible: ev.cartoonVisible !== false,
        },
        surface: nextSurface,
      },
      viewOptics: {
        ...base.viewOptics,
        sliceMode: nextSliceMode,
        sliceOffset: nextSliceOffset,
      },
    });
  }

  async function syncMolstarStoryboardShotAppearance(shotOrEv) {
    if (!$c.molstarInitialized || !shotOrEv) return;
    const curSurf = $c.molstar._sceneAppearance?.components?.surface;
    const curVo = $c.molstar._sceneAppearance?.viewOptics;
    const wantVis = Boolean(shotOrEv.surfaceVisible && (shotOrEv.surfaceOpacity ?? 0.35) > 0.015);
    const wantOp = wantVis ? Math.max(0.08, Math.min(1.0, Number(shotOrEv.surfaceOpacity ?? 0.35))) : 0;
    const wantSlice = shotOrEv.sliceMode === 'view-plane' ? 'view-plane' : 'none';
    const wantSliceOff = Number(shotOrEv.sliceOffset ?? 0) || 0;
    const curVis = Boolean(curSurf?.visible);
    const curOp = Number(curSurf?.opacity ?? 0.35);
    const curSlice = curVo?.sliceMode === 'view-plane' ? 'view-plane' : 'none';
    const curSliceOff = Number(curVo?.sliceOffset ?? 0) || 0;
    const changed =
      wantVis !== curVis ||
      (wantVis && Math.abs(wantOp - curOp) > 0.05) ||
      wantSlice !== curSlice ||
      (wantSlice !== 'none' && Math.abs(wantSliceOff - curSliceOff) > 0.5);
    if (changed) {
      await $c.molstar.applySceneAppearance?.(buildShotAppearanceFromEval($c.activeSceneAppearance, shotOrEv));
    }
  }

  function syncMdStoryboardToUi(selectShotId = null) {
    const totalFrames = Math.max(1, Number($c.mdSession?.frame_count ?? 1));
    $c.mdStoryboard = $c.normalizeMdStoryboard($c.mdStoryboard, { totalFrames });
    $c.ui.setMdStoryboard?.($c.mdStoryboard, selectShotId ? { selectShotId } : {});
    return $c.mdStoryboard;
  }

  async function applyMdStoryboardTemplate(templateId = 'fly-in-dynamics', { fromTutorial = false } = {}) {
    if ($c.mdMovieRendering) return null;
    if (!$c.mdSession?.session_id || !$c.mdTopologyPdb) return null;
    const startMutationSeq = Number($c.userWorkspaceMutationSeq ?? 0);
    const startSessionEpoch = mdSessionEpoch;
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    const startSessionId = $c.mdSession.session_id;
    const isSessionStillValid = () =>
      Boolean($c.mdSession?.session_id) &&
      $c.mdSession.session_id === startSessionId &&
      mdSessionEpoch === startSessionEpoch &&
      Number($c.workspaceResetEpoch ?? 0) === startResetEpoch;

    stopMdPlayback();
    stopMdStoryboardPreview();
    const totalFrames = Math.max(1, Number($c.mdSession.frame_count ?? 1));
    if (!$c.molstarShowingMd) {
      await ensureMdIntoMolstar();
    }
    let autoCameras = null;
    try {
      const f0 = await fetchMdFrameCached(0);
      const pdb0 = f0?.coords ? $c.applyCoordsToPdbText($c.mdTopologyPdb, f0.coords) : $c.mdTopologyPdb;
      const { parsePDB } = await import('@kite-studio/studio-pathtracer');
      const parsed0 = parsePDB(pdb0, $c.mdSession?.ligand_res || undefined);
      autoCameras = $c.computeAutoScenarioCameras(parsed0, { fovDeg: 36 });
    } catch {}

    if (!isSessionStillValid()) {
      return null;
    }
    if (fromTutorial && Number($c.userWorkspaceMutationSeq ?? 0) !== startMutationSeq) {
      return $c.mdStoryboard;
    }

    const fallbackCam = $c.molstarInitialized ? $c.molstar.getCameraSnapshot?.([0, 0, 0]) : null;
    const tplProvTier =
      $c.resolveConservativeProvenanceTier?.(
        $c.mdSession?.provenance_tier,
        $c.mdReport?.provenance_tier,
        $c.mdStoryboard?.provenanceTier
      ) || 'LIVE';
    $c.mdStoryboard = {
      ...$c.buildMdStoryboardFromTemplate(templateId, {
        totalFrames,
        autoCameras,
        baseCamera: autoCameras?.overviewCamera || fallbackCam,
        pocketCenter: autoCameras?.pocketCenter || null,
        mdReport: $c.mdReport,
        title: $c.mdSession.title || $c.mdSession.session_id || 'MD Trajectory',
      }),
      provenanceTier: tplProvTier,
      alignMode: currentMdAlignMode(),
      referenceFrame: $c.mdActiveRefFrame,
    };
    if (!fromTutorial) {
      $c.noteUserWorkspaceMutation?.();
    }

    const shot0 = $c.mdStoryboard.shots[0];
    if (shot0 && !$c.mdMovieRendering) {
      await seekMdFrame(shot0.startFrame).catch(() => {});
      if (!isSessionStillValid() || $c.mdMovieRendering) {
        return isSessionStillValid() ? syncMdStoryboardToUi(shot0?.id || null) : null;
      }
      await syncMolstarStoryboardShotAppearance(shot0).catch(() => {});
      if (!isSessionStillValid()) {
        return null;
      }
      if (fromTutorial && Number($c.userWorkspaceMutationSeq ?? 0) !== startMutationSeq) {
        return $c.mdStoryboard;
      }
      if ($c.mdMovieRendering) {
        return syncMdStoryboardToUi(shot0?.id || null);
      }
      if (shot0.camera && $c.molstarInitialized) {
        $c.molstar.setCameraSnapshot?.(shot0.camera, [0, 0, 0]);
        $c.molstar._flushCanvasSync?.();
        await new Promise((r) =>
          typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => r()) : setTimeout(r, 16)
        );
      }
      if (!isSessionStillValid()) {
        return null;
      }
      if (fromTutorial && Number($c.userWorkspaceMutationSeq ?? 0) !== startMutationSeq) {
        return $c.mdStoryboard;
      }
      if ($c.mdMovieRendering) {
        return syncMdStoryboardToUi(shot0?.id || null);
      }
      const thumb = captureMolstarThumbnailDataUrl();
      if (thumb) {
        shot0.thumbnail = thumb;
      }
    }

    $c.ui.setMdChartTab?.('storyboard');
    return syncMdStoryboardToUi(shot0?.id || null);
  }

  async function captureMdStoryboardShot(customPatch = {}, { fromTutorial = false } = {}) {
    if (!$c.mdSession?.session_id || !$c.mdTopologyPdb) return null;
    stopMdStoryboardPreview();
    const totalFrames = Math.max(1, Number($c.mdSession.frame_count ?? 1));
    if (!$c.molstarShowingMd) {
      await ensureMdIntoMolstar();
    }
    const cam = $c.molstarInitialized ? $c.molstar.getCameraSnapshot?.([0, 0, 0]) : null;
    const thumb = captureMolstarThumbnailDataUrl();
    const idx = $c.mdStoryboard.shots.length;
    const prev = idx > 0 ? $c.mdStoryboard.shots[idx - 1] : null;
    const isRangeFromPrev = prev && $c.mdFrameIndex !== prev.endFrame && $c.mdFrameIndex !== prev.startFrame;
    const newShot = $c.createStoryboardShot(
      {
        label: `${idx + 1}. ${isRangeFromPrev ? `Dynamics #${prev.endFrame + 1}→#${$c.mdFrameIndex + 1}` : `View Frame #${$c.mdFrameIndex + 1}`}`,
        caption: `${$c.mdSession.title || 'MD'} · Shot ${idx + 1}`,
        durationSec: isRangeFromPrev ? 4.0 : 2.5,
        mdMode: isRangeFromPrev ? 'play' : 'hold',
        startFrame: isRangeFromPrev ? Math.min(prev.endFrame, $c.mdFrameIndex) : $c.mdFrameIndex,
        endFrame: isRangeFromPrev ? Math.max(prev.endFrame, $c.mdFrameIndex) : $c.mdFrameIndex,
        camera: cam,
        cameraTransition: 'arc',
        cameraOrbit: 'none',
        surfaceVisible: Boolean($c.activeSceneAppearance?.components?.surface?.visible),
        surfaceOpacity: Number($c.activeSceneAppearance?.components?.surface?.opacity ?? 0.35),
        thumbnail: thumb,
        ...customPatch,
      },
      { totalFrames, fallbackCamera: cam, index: idx }
    );
    const isFirstManualShot = idx === 0;
    const provTier =
      $c.resolveConservativeProvenanceTier?.(
        $c.mdSession?.provenance_tier,
        $c.mdReport?.provenance_tier,
        $c.mdStoryboard?.provenanceTier
      ) || 'LIVE';
    $c.mdStoryboard = {
      ...$c.mdStoryboard,
      provenanceTier: provTier,
      alignMode: isFirstManualShot ? currentMdAlignMode() : ($c.mdStoryboard.alignMode || currentMdAlignMode()),
      referenceFrame: isFirstManualShot
        ? $c.mdActiveRefFrame
        : ($c.mdStoryboard.referenceFrame ?? $c.mdActiveRefFrame),
      shots: [...$c.mdStoryboard.shots, newShot],
    };
    if (!fromTutorial) {
      $c.noteUserWorkspaceMutation?.();
    }
    $c.ui.setMdChartTab?.('storyboard');
    syncMdStoryboardToUi(newShot.id);
    return newShot;
  }

  async function focusMdStoryboardShot(shotId) {
    if ($c.mdMovieRendering) return false;
    const shot = $c.mdStoryboard.shots.find((s) => s.id === shotId);
    if (!shot || !$c.mdSession) return false;
    const focusSessionId = $c.mdSession.session_id;
    const focusSessionEpoch = mdSessionEpoch;
    stopMdStoryboardPreview();
    if (!$c.molstarShowingMd) {
      await ensureMdIntoMolstar();
    }
    if ($c.mdMovieRendering || $c.mdSession?.session_id !== focusSessionId || mdSessionEpoch !== focusSessionEpoch) {
      return false;
    }
    await seekMdFrame(shot.startFrame).catch(() => {});
    if ($c.mdMovieRendering || $c.mdSession?.session_id !== focusSessionId || mdSessionEpoch !== focusSessionEpoch) {
      return false;
    }
    await syncMolstarStoryboardShotAppearance(shot).catch(() => {});
    if ($c.mdMovieRendering || $c.mdSession?.session_id !== focusSessionId || mdSessionEpoch !== focusSessionEpoch) {
      return false;
    }
    if (shot.camera && $c.molstarInitialized) {
      $c.molstar.setCameraSnapshot?.(shot.camera, [0, 0, 0]);
    }
    return true;
  }

  function updateMdStoryboardShot(shotId, patch = {}) {
    const idx = $c.mdStoryboard.shots.findIndex((s) => s.id === shotId);
    if (idx < 0) return null;
    const totalFrames = Math.max(1, Number($c.mdSession?.frame_count ?? 1));
    const cur = $c.mdStoryboard.shots[idx];
    const updated = $c.createStoryboardShot({ ...cur, ...patch, id: cur.id }, { totalFrames, fallbackCamera: cur.camera, index: idx });
    const nextShots = [...$c.mdStoryboard.shots];
    nextShots[idx] = updated;
    $c.mdStoryboard = { ...$c.mdStoryboard, shots: nextShots };
    $c.noteUserWorkspaceMutation?.();
    return syncMdStoryboardToUi(cur.id);
  }

  async function recaptureMdStoryboardShotCamera(shotId) {
    if (!$c.molstarInitialized) return null;
    const cam = $c.molstar.getCameraSnapshot?.([0, 0, 0]);
    const thumb = captureMolstarThumbnailDataUrl();
    return updateMdStoryboardShot(shotId, { camera: cam, ...(thumb ? { thumbnail: thumb } : {}) });
  }

  function moveMdStoryboardShot(shotId, delta) {
    const idx = $c.mdStoryboard.shots.findIndex((s) => s.id === shotId);
    const target = idx + delta;
    if (idx < 0 || target < 0 || target >= $c.mdStoryboard.shots.length) return null;
    const next = [...$c.mdStoryboard.shots];
    const [item] = next.splice(idx, 1);
    next.splice(target, 0, item);
    $c.mdStoryboard = { ...$c.mdStoryboard, shots: next };
    $c.noteUserWorkspaceMutation?.();
    return syncMdStoryboardToUi(shotId);
  }

  function duplicateMdStoryboardShot(shotId) {
    const idx = $c.mdStoryboard.shots.findIndex((s) => s.id === shotId);
    if (idx < 0) return null;
    const src = $c.mdStoryboard.shots[idx];
    const copy = {
      ...src,
      id: `shot_${Date.now()}_${$c.mdStoryboard.shots.length + 1}`,
      label: `${src.label} (Copy)`.slice(0, 64),
      camera: { ...src.camera, position: [...src.camera.position], target: [...src.camera.target], up: [...src.camera.up] },
    };
    const next = [...$c.mdStoryboard.shots];
    next.splice(idx + 1, 0, copy);
    $c.mdStoryboard = { ...$c.mdStoryboard, shots: next };
    $c.noteUserWorkspaceMutation?.();
    return syncMdStoryboardToUi(copy.id);
  }

  function deleteMdStoryboardShot(shotId) {
    const next = $c.mdStoryboard.shots.filter((s) => s.id !== shotId);
    $c.mdStoryboard = { ...$c.mdStoryboard, shots: next };
    $c.noteUserWorkspaceMutation?.();
    return syncMdStoryboardToUi(next[0]?.id || null);
  }

  function clearMdStoryboard() {
    stopMdStoryboardPreview();
    $c.mdStoryboard = { ...$c.mdStoryboard, templateId: null, autoFramed: false, shots: [], totalDurationSec: 0 };
    $c.noteUserWorkspaceMutation?.();
    if (!$c.mdMovieRendering && $c.molstarInitialized && $c.molstarShowingMd) {
      void $c.molstar.applySceneAppearance?.($c.activeSceneAppearance).catch(() => {});
    }
    return syncMdStoryboardToUi(null);
  }

  async function saveMdStoryboardJson() {
    if (!$c.mdStoryboard.shots.length) return null;
    const provTier =
      $c.resolveConservativeProvenanceTier?.(
        $c.mdSession?.provenance_tier,
        $c.mdReport?.provenance_tier,
        $c.mdStoryboard?.provenanceTier
      ) || 'LIVE';
    const jsonText = $c.serializeMdStoryboard($c.mdStoryboard, {
      provenanceTier: provTier,
      alignMode: $c.mdStoryboard?.alignMode || currentMdAlignMode(),
      referenceFrame:
        $c.mdStoryboard?.referenceFrame !== null && $c.mdStoryboard?.referenceFrame !== undefined
          ? $c.mdStoryboard.referenceFrame
          : $c.mdActiveRefFrame,
    });
    const stem = String($c.mdStoryboard.title || $c.mdSession?.title || 'md_scenario')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .slice(0, 42) || 'md_scenario';
    return $c.downloadBinaryFile(
      `${stem}.kitemovie.json`,
      'application/json; charset=utf-8',
      new TextEncoder().encode(jsonText),
      { filterName: 'KITE Movie Storyboard JSON', extensions: ['json'] }
    );
  }

  function loadMdStoryboardJson(jsonText) {
    try {
      stopMdStoryboardPreview();
      const totalFrames = Math.max(1, Number($c.mdSession?.frame_count ?? 1));
      const fallbackCamera = $c.molstarInitialized ? $c.molstar.getCameraSnapshot?.([0, 0, 0]) : null;
      const parsed = $c.parseMdStoryboardJson(jsonText, { totalFrames, fallbackCamera });
      const conservativeProv =
        $c.resolveConservativeProvenanceTier?.(
          parsed?.provenanceTier,
          $c.mdSession?.provenance_tier,
          $c.mdReport?.provenance_tier
        ) || 'LIVE';
      $c.mdStoryboard = {
        ...parsed,
        provenanceTier: conservativeProv,
      };
      $c.noteUserWorkspaceMutation?.();
      if (parsed?.alignMode || parsed?.referenceFrame !== null) {
        updateMdPlaybackSettings({
          ...(parsed.alignMode ? { alignMode: parsed.alignMode, liveAlign: parsed.alignMode !== $c.MdAlignMode.None } : {}),
          ...(parsed.referenceFrame !== null && parsed.referenceFrame !== undefined
            ? { referenceFrame: parsed.referenceFrame }
            : {}),
        });
      }
      $c.ui.setMdChartTab?.('storyboard');
      const firstId = $c.mdStoryboard.shots[0]?.id || null;
      const synced = syncMdStoryboardToUi(firstId);
      if (firstId) {
        void focusMdStoryboardShot(firstId).catch(() => {});
      }
      return synced;
    } catch (err) {
      $c.reportError(err);
      return null;
    }
  }

  function stopMdStoryboardPreview({ restoreCamera = false } = {}) {
    mdStoryboardPreviewGen += 1;
    if ($c.mdStoryboardPreviewRaf !== null) {
      cancelAnimationFrame($c.mdStoryboardPreviewRaf);
      $c.mdStoryboardPreviewRaf = null;
    }
    const wasPreviewing = $c.mdStoryboardPreviewing;
    const touchedAppearance = mdStoryboardPreviewAppearanceTouched;
    mdStoryboardPreviewAppearanceTouched = false;
    $c.mdStoryboardPreviewing = false;
    $c.mdStoryboardPreviewBusy = false;
    $c.ui.setMdStoryboardPreviewState?.({ active: false });
    if ((wasPreviewing || touchedAppearance) && $c.molstarInitialized) {
      const prevInflight = mdStoryboardPreviewInflightPromise;
      const runRestore = () => Promise.resolve($c.molstar.applySceneAppearance?.($c.activeSceneAppearance)).catch(() => {});
      let tracked = null;
      tracked = (prevInflight ? prevInflight.catch(() => {}).then(runRestore) : runRestore()).finally(() => {
        if (mdStoryboardPreviewInflightPromise === tracked) {
          mdStoryboardPreviewInflightPromise = null;
        }
      });
      mdStoryboardPreviewInflightPromise = tracked;
      if (wasPreviewing && restoreCamera && $c.mdStoryboardPreviewOrigCam) {
        $c.molstar.setCameraSnapshot?.($c.mdStoryboardPreviewOrigCam, [0, 0, 0]);
      }
    }
    $c.mdStoryboardPreviewOrigCam = null;
  }

  async function previewMdStoryboard() {
    if ($c.mdMovieRendering) return false;
    if (!$c.mdSession?.session_id || !$c.mdTopologyPdb || !$c.mdStoryboard.shots.length) return false;
    stopMdPlayback();
    stopMdStoryboardPreview();
    const previewGen = ++mdStoryboardPreviewGen;
    const previewSessionId = $c.mdSession.session_id;
    const previewSessionEpoch = mdSessionEpoch;
    const isPreviewAlive = () =>
      previewGen === mdStoryboardPreviewGen &&
      !$c.mdMovieRendering &&
      $c.mdSession?.session_id === previewSessionId &&
      mdSessionEpoch === previewSessionEpoch;

    if (!$c.molstarShowingMd) {
      await ensureMdIntoMolstar();
      if (!isPreviewAlive()) return false;
    }
    $c.mdStoryboardPreviewOrigCam = $c.molstarInitialized ? $c.molstar.getCameraSnapshot?.([0, 0, 0]) : null;
    const ev0 = $c.evaluateStoryboardAtTime($c.mdStoryboard, 0);
    if (ev0) {
      await seekMdFrame(ev0.mdFrameIndex).catch(() => {});
      if (!isPreviewAlive()) return false;
      mdStoryboardPreviewAppearanceTouched = true;
      let initAppOp = null;
      initAppOp = Promise.resolve(syncMolstarStoryboardShotAppearance(ev0))
        .catch(() => {})
        .finally(() => {
          if (mdStoryboardPreviewInflightPromise === initAppOp) {
            mdStoryboardPreviewInflightPromise = null;
          }
        });
      mdStoryboardPreviewInflightPromise = initAppOp;
      await initAppOp;
      if (!isPreviewAlive()) return false;
      if ($c.molstarInitialized && ev0.camera) {
        $c.molstar.setCameraSnapshot?.(ev0.camera, [0, 0, 0]);
      }
    }
    if (!isPreviewAlive()) return false;
    $c.mdStoryboardPreviewing = true;
    $c.mdStoryboardPreviewStartMs = performance.now();
    let lastAppliedFrame = ev0 ? ev0.mdFrameIndex : -1;
    let lastAppSig = ev0
      ? `${ev0.surfaceVisible ? 1 : 0}:${Math.round(ev0.surfaceOpacity * 10)}:${ev0.cartoonVisible ? 1 : 0}:${ev0.sliceMode}:${Math.round(ev0.sliceOffset)}`
      : '';

    const tick = () => {
      if (!isPreviewAlive() || !$c.mdStoryboardPreviewing || !$c.mdSession) return;
      const elapsedSec = (performance.now() - $c.mdStoryboardPreviewStartMs) / 1000;
      const ev = $c.evaluateStoryboardAtTime($c.mdStoryboard, elapsedSec);
      if (!ev) {
        stopMdStoryboardPreview();
        return;
      }

      if ($c.molstarInitialized && ev.camera) {
        $c.molstar.setCameraSnapshot?.(ev.camera, [0, 0, 0]);
      }
      $c.ui.setMdStoryboardPreviewState?.({
        active: true,
        shotIndex: ev.shotIndex,
        timeSec: ev.timeSec,
        totalDurationSec: ev.totalDurationSec,
        caption: ev.caption,
        captionAlpha: ev.captionAlpha,
      });

      const appSig = `${ev.surfaceVisible ? 1 : 0}:${Math.round(ev.surfaceOpacity * 10)}:${ev.cartoonVisible ? 1 : 0}:${ev.sliceMode}:${Math.round(ev.sliceOffset)}`;
      const needFrame = ev.mdFrameIndex !== lastAppliedFrame;
      const needApp = appSig !== lastAppSig;
      if (!$c.mdStoryboardPreviewBusy && (needFrame || needApp)) {
        $c.mdStoryboardPreviewBusy = true;
        const targetFrame = ev.mdFrameIndex;
        if (needFrame) lastAppliedFrame = targetFrame;
        if (needApp) lastAppSig = appSig;
        let tickOp = null;
        tickOp = (async () => {
          try {
            if (needFrame) {
              const frame = await fetchMdFrameCached(targetFrame);
              if (frame && isPreviewAlive() && $c.mdStoryboardPreviewing && $c.molstarInitialized && $c.molstarShowingMd) {
                $c.mdFrameIndex = targetFrame;
                await $c.molstar.applyMdFrame({
                  frameIndex: targetFrame,
                  timePs: frame.timePs,
                  coords: frame.coords,
                });
                prefetchMdFrames(targetFrame, 6);
              }
            }
            if (needApp && isPreviewAlive() && $c.mdStoryboardPreviewing && $c.molstarInitialized) {
              mdStoryboardPreviewAppearanceTouched = true;
              const previewApp = buildShotAppearanceFromEval($c.activeSceneAppearance, ev);
              await $c.molstar.applySceneAppearance?.(previewApp);
            }
          } catch {} finally {
            $c.mdStoryboardPreviewBusy = false;
            if (mdStoryboardPreviewInflightPromise === tickOp) {
              mdStoryboardPreviewInflightPromise = null;
            }
          }
        })();
        mdStoryboardPreviewInflightPromise = tickOp;
      }

      if (elapsedSec >= ev.totalDurationSec) {
        stopMdStoryboardPreview();
        return;
      }
      if (!isPreviewAlive() || !$c.mdStoryboardPreviewing) return;
      $c.mdStoryboardPreviewRaf = requestAnimationFrame(tick);
    };
    $c.mdStoryboardPreviewRaf = requestAnimationFrame(tick);
    return true;
  }

  async function toggleMdStoryboardPreview() {
    if ($c.mdStoryboardPreviewing) {
      stopMdStoryboardPreview();
      return false;
    }
    return previewMdStoryboard();
  }

  function buildMdMovieRmsdSeries(frameIndices, { activeRefFrame = $c.mdActiveRefFrame, activeAlignMode = currentMdAlignMode() } = {}) {
    const frames = [];
    const reportMatchesActive =
      Boolean($c.mdReport && Array.isArray($c.mdReport.frames) && $c.mdReport.frames.length > 0) &&
      !$c.ui.isMdReportStale?.() &&
      Number($c.mdReport.reference_frame ?? 0) === activeRefFrame &&
      ($c.mdReport.align_mode || $c.MdAlignMode.Backbone) === activeAlignMode;
    if (reportMatchesActive) {
      for (const f of $c.mdReport.frames) {
        frames.push({
          frameIndex: Number(f.frame_index ?? 0),
          timePs: Number(f.time_ps ?? 0),
          backbone:
            f.backbone_rmsd_angstrom !== null &&
            f.backbone_rmsd_angstrom !== undefined &&
            Number.isFinite(Number(f.backbone_rmsd_angstrom))
              ? Number(f.backbone_rmsd_angstrom)
              : null,
          ligand:
            f.ligand_rmsd_angstrom !== null &&
            f.ligand_rmsd_angstrom !== undefined &&
            Number.isFinite(Number(f.ligand_rmsd_angstrom))
              ? Number(f.ligand_rmsd_angstrom)
              : null,
        });
      }
      return { frames, fromReport: true, reportMatchesActive: true };
    }
    return { frames, fromReport: false, reportMatchesActive: false, plannedCount: frameIndices.length };
  }

  function formatMovieEta(ms) {
    const sec = Math.max(0, Math.round(ms / 1000));
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m}m ${s}s`;
  }

  async function renderMdMovie(rawConfig = null, opts = {}) {
    if ($c.mdMovieRendering) {
      return null;
    }
    if (!$c.mdSession?.session_id || !$c.mdTopologyPdb) {
      const err = new Error('Open an MD trajectory session in Tab 4 before rendering a video.');
      $c.reportError(err);
      throw err;
    }

    // Snapshot all session-scoped invariants synchronously BEFORE any await or flag mutation.
    const movieSessionId = $c.mdSession.session_id;
    const movieSessionEpoch = mdSessionEpoch;
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    const movieTopologyPdb = $c.mdTopologyPdb;
    const movieLigandRes = $c.mdSession.ligand_res || undefined;
    const movieSmoothWindow = $c.mdSmoothWindow;
    const totalFrames = Math.max(1, Number($c.mdSession.frame_count ?? 1));
    const userCfg = rawConfig || $c.ui.getMdMovieConfig?.() || {};
    const plan = $c.planMdMovieFrames(userCfg, { totalFrames });
    const cfg = plan.config;
    const activeSbInput = opts.storyboard || (userCfg.useStoryboard !== false && $c.mdStoryboard.shots.length > 0 ? $c.mdStoryboard : null);
    const sbPlan =
      activeSbInput && Array.isArray(activeSbInput.shots) && activeSbInput.shots.length > 0
        ? $c.planStoryboardFrames(activeSbInput, { fps: cfg.fps, totalFrames })
        : null;
    const outputFrameCount = sbPlan ? sbPlan.frameCount : plan.frameCount;
    const plannedMdIndices = sbPlan ? sbPlan.schedule.map((s) => s.mdFrameIndex) : plan.frameIndices;
    const totalDurationPs = Math.max(
      0,
      Number($c.mdSession.end_time_ps ?? 0) - Number($c.mdSession.start_time_ps ?? 0)
    );
    const movieTitle =
      cfg.title ||
      (sbPlan ? sbPlan.storyboard.title : null) ||
      $c.mdSession.title ||
      movieSessionId ||
      'MD Trajectory';
    const movieRefFrame =
      sbPlan?.storyboard?.referenceFrame !== null && sbPlan?.storyboard?.referenceFrame !== undefined
        ? sbPlan.storyboard.referenceFrame
        : $c.mdActiveRefFrame;
    const movieAlignMode = sbPlan?.storyboard?.alignMode || currentMdAlignMode();
    const movieProvenanceTier =
      $c.resolveConservativeProvenanceTier?.(
        $c.mdSession?.provenance_tier,
        $c.mdReport?.provenance_tier,
        sbPlan?.storyboard?.provenanceTier,
        $c.mdStoryboard?.provenanceTier
      ) || 'LIVE';
    const origFrameIdx = $c.mdFrameIndex;
    const origTab = $c.activeTab;
    let origMolstarCam = null;
    let origStudioSamples = $c.engine?.maxSamples;
    let origStudioComplex = $c.studioComplexId;
    let studioResized = false;
    let sink = null;

    const rmsdSeries = buildMdMovieRmsdSeries(plannedMdIndices, {
      activeRefFrame: movieRefFrame,
      activeAlignMode: movieAlignMode,
    });
    const reportByFrame = new Map();
    if (rmsdSeries.reportMatchesActive && Array.isArray($c.mdReport?.frames)) {
      for (const rf of $c.mdReport.frames) {
        reportByFrame.set(Number(rf.frame_index), rf);
      }
    }
    const resolveMovieFrameMetrics = (frameIdx, frame) => {
      const repRow = reportByFrame.get(frameIdx);
      const pickMetric = (primary, fallback) => {
        if (primary !== null && primary !== undefined && Number.isFinite(Number(primary))) {
          return Number(primary);
        }
        if (fallback !== null && fallback !== undefined && Number.isFinite(Number(fallback))) {
          return Number(fallback);
        }
        return null;
      };
      return {
        bbRmsd: pickMetric(repRow?.backbone_rmsd_angstrom, frame?.rmsdAngstrom),
        ligRmsd: pickMetric(repRow?.ligand_rmsd_angstrom, frame?.ligandRmsdAngstrom),
        rgVal: pickMetric(repRow?.rg_angstrom, frame?.rgAngstrom),
      };
    };

    const fetchMovieFrame = (idx) =>
      fetchMdFrameCached(idx, {
        sessionIdOverride: movieSessionId,
        alignModeOverride: movieAlignMode,
        refFrameOverride: movieRefFrame,
        smoothWindowOverride: movieSmoothWindow,
      });

    $c.ui.clearError();
    const abortCtrl = new AbortController();
    $c.mdMovieAbortController = abortCtrl;
    $c.mdMovieRendering = true;
    let resolveMovieCleanup;
    const movieCleanupP = new Promise((r) => {
      resolveMovieCleanup = r;
    });
    mdMovieInflightPromise = movieCleanupP;

    const raceWithAbort = (promise) => {
      if (!promise) return Promise.resolve();
      if (abortCtrl.signal.aborted) return Promise.resolve();
      return new Promise((resolve) => {
        const onAbort = () => resolve();
        abortCtrl.signal.addEventListener('abort', onAbort, { once: true });
        Promise.resolve(promise)
          .catch(() => {})
          .finally(() => {
            abortCtrl.signal.removeEventListener('abort', onAbort);
            resolve();
          });
      });
    };

    const isMovieSessionStillCurrent = () =>
      Number($c.workspaceResetEpoch ?? 0) === startResetEpoch &&
      mdSessionEpoch === movieSessionEpoch &&
      $c.mdSession?.session_id === movieSessionId;

    const assertMovieSessionAlive = () => {
      if (abortCtrl.signal.aborted) {
        throw new Error('MD movie rendering cancelled');
      }
      if (!isMovieSessionStillCurrent()) {
        abortCtrl.abort();
        throw new Error('MD movie rendering cancelled (trajectory session changed)');
      }
    };

    const tStart = performance.now();
    let confirmedWatermarkFrames = 0;
    let confirmedWatermarkBurnedFrames = 0;

    try {
      stopMdPlayback();
      stopMdStoryboardPreview();
      // Drain any already in-flight seek or preview async tick before taking exclusive Mol* canvas ownership.
      if (mdSeekInflightPromise) {
        await raceWithAbort(mdSeekInflightPromise);
      }
      if (mdStoryboardPreviewInflightPromise) {
        await raceWithAbort(mdStoryboardPreviewInflightPromise);
      }
      $c.mdPendingSeekIndex = null;
      assertMovieSessionAlive();

      const compCanvas = document.createElement('canvas');
      compCanvas.width = plan.width;
      compCanvas.height = plan.height;
      const compCtx = compCanvas.getContext('2d');
      if (!compCtx) {
        throw new Error('Failed to create 2D compositor canvas for MD movie export.');
      }

      const previewCanvas = document.createElement('canvas');
      previewCanvas.width = 320;
      previewCanvas.height = Math.max(180, Math.round((320 * plan.height) / Math.max(1, plan.width)));
      const previewCtx = previewCanvas.getContext('2d');

      const modeTag = sbPlan ? `Scenario (${sbPlan.storyboard.shots.length} shots)` : 'Linear';
      $c.ui.setMdMovieProgress?.({
        active: true,
        percent: 0,
        message: `Initializing ${cfg.engine === 'studio' ? 'Studio WebGPU' : 'Mol*'} ${modeTag} (${outputFrameCount} frames @ ${plan.width}×${plan.height})...`,
      });

      sink = await $c.createMdVideoSink({
        format: cfg.format,
        width: plan.width,
        height: plan.height,
        fps: cfg.fps,
        bitrate: plan.bitrate,
        signal: abortCtrl.signal,
        manifest: {
          title: movieTitle,
          session_id: movieSessionId,
          provenance_tier: movieProvenanceTier,
          reference_frame: movieRefFrame,
          engine: cfg.engine,
          mode: sbPlan ? 'storyboard' : 'linear',
          storyboard_shots: sbPlan ? sbPlan.storyboard.shots.length : 0,
          camera_motion: sbPlan ? 'storyboard' : cfg.cameraMotion,
          start_frame: cfg.startFrame,
          end_frame: cfg.endFrame,
          stride: cfg.stride,
          align_mode: movieAlignMode,
          smooth_window: movieSmoothWindow,
          visualization_mode: $c.resolveEffectiveStudioAppearance($c.activeSceneAppearance, { forEngine: false }).effectiveStudioMode,
          artistic_style_id: $c.resolveEffectiveStudioAppearance($c.activeSceneAppearance, { forEngine: false }).activeArtisticStyleId,
          artistic_style_name: $c.resolveEffectiveStudioAppearance($c.activeSceneAppearance, { forEngine: false }).activeArtisticStyleName,
        },
      });

      const reportProgress = (completedCount, curFrameIdx, previewDataUrl = null, shotTag = '') => {
        const pct = Math.round((completedCount / Math.max(1, outputFrameCount)) * 100);
        const elapsed = performance.now() - tStart;
        const avgPerFrame = completedCount > 0 ? elapsed / completedCount : 0;
        const remaining = Math.max(0, (outputFrameCount - completedCount) * avgPerFrame);
        const etaTxt = completedCount > 0 && completedCount < outputFrameCount ? ` · ETA ${formatMovieEta(remaining)}` : '';
        const shotPrefix = shotTag ? `${shotTag} · ` : '';
        const msg = `${shotPrefix}Frame ${completedCount}/${outputFrameCount} (MD #${curFrameIdx + 1})${etaTxt}`;
        $c.ui.setMdMovieProgress?.({
          active: true,
          percent: pct,
          message: msg,
          ...(previewDataUrl ? { previewDataUrl } : {}),
        });
        opts.onProgress?.({
          completed: completedCount,
          total: outputFrameCount,
          frameIndex: curFrameIdx,
          percent: pct,
          elapsedMs: Math.round(elapsed),
        });
      };

      const capturePreviewDataUrl = () => {
        if (!previewCtx) return null;
        previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
        previewCtx.drawImage(compCanvas, 0, 0, previewCanvas.width, previewCanvas.height);
        try {
          return previewCanvas.toDataURL('image/jpeg', 0.78);
        } catch {
          return null;
        }
      };

      if (cfg.engine === 'studio') {
        await $c.ensureStudioEngine();
        origStudioSamples = $c.engine.maxSamples;
        origStudioComplex = $c.studioComplexId;

        const firstIdx = plannedMdIndices[0];
        const firstFrame = await fetchMovieFrame(firstIdx);
        assertMovieSessionAlive();
        if (!firstFrame) throw new Error(`Failed to decode initial MD frame ${firstIdx}`);
        const firstPdb = $c.applyCoordsToPdbText(movieTopologyPdb, firstFrame.coords);
        const { parsePDB } = await import('@kite-studio/studio-pathtracer');
        const firstParsed = parsePDB(firstPdb, movieLigandRes);
        const fixedCenter = [
          firstParsed.originalCentroid.x,
          firstParsed.originalCentroid.y,
          firstParsed.originalCentroid.z,
        ];
        const lockedSecondaryStructure = firstParsed.secondaryStructure || null;

        let baseCam = null;
        if ($c.molstarInitialized && $c.molstarShowingMd && typeof $c.molstar.getCameraSnapshot === 'function') {
          baseCam = $c.molstar.getCameraSnapshot(fixedCenter);
        } else if (typeof $c.engine.getCameraSnapshot === 'function') {
          baseCam = $c.engine.getCameraSnapshot();
        }

        const baseMovieAppearance = $c.normalizeSceneAppearance(opts.sceneAppearance || $c.activeSceneAppearance);
        if (!baseMovieAppearance.components.cartoon.visible && !baseMovieAppearance.components.surface.visible) {
          baseMovieAppearance.components.cartoon.visible = true;
        }
        const bgHex = baseMovieAppearance.backgroundHex || '#ffffff';

        $c.engine.setMaxSamples(cfg.studioSamples);
        $c.engine.setOverrideRenderSize(plan.width, plan.height);
        studioResized = true;

        let lastRenderedMdIdx = -1;
        let lastStudioAppSig = '';

        for (let k = 0; k < outputFrameCount; k += 1) {
          assertMovieSessionAlive();
          const sbEv = sbPlan ? sbPlan.schedule[k] : null;
          const frameIdx = sbEv ? sbEv.mdFrameIndex : plannedMdIndices[k];
          const frame = k === 0 && frameIdx === firstIdx ? firstFrame : await fetchMovieFrame(frameIdx);
          assertMovieSessionAlive();
          if (!frame) throw new Error(`Failed to decode MD frame ${frameIdx}`);
          prefetchMdFrames(frameIdx, 4);

          const { bbRmsd, ligRmsd, rgVal } = resolveMovieFrameMetrics(frameIdx, frame);
          if (!rmsdSeries.fromReport) {
            rmsdSeries.frames.push({
              frameIndex: frameIdx,
              timePs: Number(frame.timePs ?? 0),
              backbone: bbRmsd,
              ligand: ligRmsd,
            });
          }

          const frameAppearance = sbEv
            ? buildShotAppearanceFromEval(baseMovieAppearance, sbEv, { forStudio: true })
            : baseMovieAppearance;
          const studioAppSig = sbEv
            ? `${sbEv.surfaceVisible ? 1 : 0}:${Math.round(sbEv.surfaceOpacity * 10)}:${sbEv.cartoonVisible ? 1 : 0}:${sbEv.sliceMode}:${Math.round(sbEv.sliceOffset)}`
            : 'base';

          let frameCam = null;
          if (sbEv?.camera) {
            frameCam = $c.crystalToStudioCamera(sbEv.camera, fixedCenter);
          } else if (baseCam) {
            const progress01 = outputFrameCount > 1 ? k / outputFrameCount : 0;
            frameCam = $c.computeMovieCameraSnapshot(baseCam, cfg.cameraMotion, progress01, {
              rockAmplitudeDeg: cfg.rockAmplitudeDeg,
            });
          }

          // Smart BVH Reuse: during Hold/Fly-In/Turntable frames with unchanged MD geometry,
          // skip full PDB + cartoon + BVH rebuild and update only camera/material (3-4x faster!).
          if (k === 0 || frameIdx !== lastRenderedMdIdx) {
            const framePdb = k === 0 && frameIdx === firstIdx ? firstPdb : $c.applyCoordsToPdbText(movieTopologyPdb, frame.coords);
            await $c.engine.setComplexFromPdb(
              '__md_movie__',
              {
                pdbText: framePdb,
                ligandRes: movieLigandRes,
                fixedCenter,
                secondaryStructure: lockedSecondaryStructure,
              },
              {
                sceneAppearance: frameAppearance,
                resetCamera: !frameCam && k === 0,
                cameraSnapshot: frameCam,
                forceRebuild: true,
                fixedCenter,
                secondaryStructure: lockedSecondaryStructure,
              }
            );
            lastRenderedMdIdx = frameIdx;
            lastStudioAppSig = studioAppSig;
          } else if (studioAppSig !== lastStudioAppSig) {
            await $c.engine.setSceneAppearance(frameAppearance, { resetCamera: false });
            if (frameCam) {
              await $c.engine.applyCameraSnapshot(frameCam);
            }
            lastStudioAppSig = studioAppSig;
          } else if (frameCam) {
            await $c.engine.applyCameraSnapshot(frameCam);
          }

          if (!baseCam && k === 0 && typeof $c.engine.getCameraSnapshot === 'function') {
            baseCam = $c.engine.getCameraSnapshot();
          }

          await $c.engine.waitForRenderComplete({ timeoutMs: 120000, signal: abortCtrl.signal });
          if ($c.engine.renderBackend === 'webgpu' && $c.engine.pathTracer?.scene && $c.engine.triangles > 0) {
            $c.engine.pathTracer.renderTo(null);
          }

          const compMeta = $c.compositeMdMovieFrame(
            compCtx,
            $c.engine.canvas,
            {
              frameIndex: frameIdx,
              totalFrames,
              timePs: frame.timePs,
              totalDurationPs,
              rmsdAngstrom: bbRmsd,
              ligandRmsdAngstrom: ligRmsd,
              rgAngstrom: rgVal,
            },
            {
              width: plan.width,
              height: plan.height,
              backgroundHex: bgHex,
              showHud: sbEv ? (cfg.showHud && sbEv.showHud) : cfg.showHud,
              showRmsdPlot: sbEv ? (cfg.showRmsdPlot && sbEv.showRmsdPlot) : cfg.showRmsdPlot,
              hudTheme: cfg.hudTheme,
              title: movieTitle,
              rmsdSeries,
              caption: sbEv?.caption || '',
              captionAlpha: sbEv?.captionAlpha ?? 0,
              provenanceTier: movieProvenanceTier,
              alignMode: movieAlignMode,
              referenceFrame: movieRefFrame,
            }
          );
          if (compMeta?.watermarkTier === movieProvenanceTier) {
            confirmedWatermarkFrames += 1;
            if (compMeta.watermarkBurned) confirmedWatermarkBurnedFrames += 1;
          }

          await sink.addFrame(compCanvas, k, abortCtrl.signal);
          reportProgress(
            k + 1,
            frameIdx,
            capturePreviewDataUrl(),
            sbEv ? `Shot ${sbEv.shotIndex + 1}/${sbEv.shotCount}` : ''
          );
        }
      } else {
        // Fast Mol* WebGL2 3D MD movie capture
        if (!$c.molstarShowingMd) {
          await ensureMdIntoMolstar();
        }
        origMolstarCam = $c.molstar.getCameraSnapshot?.([0, 0, 0]) || null;
        const baseCam = origMolstarCam;
        let lastMolstarAppSig = '';
        let lastMolstarMdIdx = -1;

        for (let k = 0; k < outputFrameCount; k += 1) {
          assertMovieSessionAlive();
          const sbEv = sbPlan ? sbPlan.schedule[k] : null;
          const frameIdx = sbEv ? sbEv.mdFrameIndex : plannedMdIndices[k];
          const frame = await fetchMovieFrame(frameIdx);
          assertMovieSessionAlive();
          if (!frame) throw new Error(`Failed to decode MD frame ${frameIdx}`);
          prefetchMdFrames(frameIdx, 6);

          const { bbRmsd, ligRmsd, rgVal } = resolveMovieFrameMetrics(frameIdx, frame);
          if (!rmsdSeries.fromReport) {
            rmsdSeries.frames.push({
              frameIndex: frameIdx,
              timePs: Number(frame.timePs ?? 0),
              backbone: bbRmsd,
              ligand: ligRmsd,
            });
          }

          if (frameIdx !== lastMolstarMdIdx) {
            await $c.molstar.applyMdFrame({
              frameIndex: frameIdx,
              timePs: frame.timePs,
              coords: frame.coords,
            });
            lastMolstarMdIdx = frameIdx;
          }
          assertMovieSessionAlive();

          if (sbEv) {
            const molAppSig = `${sbEv.surfaceVisible ? 1 : 0}:${Math.round(sbEv.surfaceOpacity * 10)}:${sbEv.cartoonVisible ? 1 : 0}:${sbEv.sliceMode}:${Math.round(sbEv.sliceOffset)}`;
            if (molAppSig !== lastMolstarAppSig) {
              const frameApp = buildShotAppearanceFromEval($c.activeSceneAppearance, sbEv);
              await $c.molstar.applySceneAppearance?.(frameApp);
              lastMolstarAppSig = molAppSig;
            }
            if (sbEv.camera) {
              $c.molstar.setCameraSnapshot?.(sbEv.camera, [0, 0, 0]);
            }
          } else if (baseCam && cfg.cameraMotion !== 'static') {
            const progress01 = outputFrameCount > 1 ? k / outputFrameCount : 0;
            const frameCam = $c.computeMovieCameraSnapshot(baseCam, cfg.cameraMotion, progress01, {
              rockAmplitudeDeg: cfg.rockAmplitudeDeg,
            });
            if (frameCam) {
              $c.molstar.setCameraSnapshot?.(frameCam, [0, 0, 0]);
            }
          }

          $c.molstar._flushCanvasSync?.();
          assertMovieSessionAlive();
          // Confirm the canvas frame identity still matches `frameIdx` right before compositing HUD labels.
          if (lastMolstarMdIdx !== frameIdx) {
            await $c.molstar.applyMdFrame({
              frameIndex: frameIdx,
              timePs: frame.timePs,
              coords: frame.coords,
            });
            lastMolstarMdIdx = frameIdx;
            $c.molstar._flushCanvasSync?.();
          }
          await new Promise((resolve, reject) => {
            if (abortCtrl.signal.aborted) {
              reject(new Error('MD movie rendering cancelled'));
              return;
            }
            let settled = false;
            let handle = null;
            const onAbort = () => {
              if (settled) return;
              settled = true;
              if (typeof cancelAnimationFrame === 'function' && handle !== null) {
                cancelAnimationFrame(handle);
              }
              reject(new Error('MD movie rendering cancelled'));
            };
            abortCtrl.signal.addEventListener('abort', onAbort, { once: true });
            const done = () => {
              if (settled) return;
              settled = true;
              abortCtrl.signal.removeEventListener('abort', onAbort);
              resolve();
            };
            handle =
              typeof requestAnimationFrame === 'function'
                ? requestAnimationFrame(done)
                : setTimeout(done, 16);
          });
          assertMovieSessionAlive();

          const compMeta = $c.compositeMdMovieFrame(
            compCtx,
            $c.molstar.canvasEl,
            {
              frameIndex: frameIdx,
              totalFrames,
              timePs: frame.timePs,
              totalDurationPs,
              rmsdAngstrom: bbRmsd,
              ligandRmsdAngstrom: ligRmsd,
              rgAngstrom: rgVal,
            },
            {
              width: plan.width,
              height: plan.height,
              backgroundHex: '#ffffff',
              showHud: sbEv ? (cfg.showHud && sbEv.showHud) : cfg.showHud,
              showRmsdPlot: sbEv ? (cfg.showRmsdPlot && sbEv.showRmsdPlot) : cfg.showRmsdPlot,
              hudTheme: cfg.hudTheme,
              title: movieTitle,
              rmsdSeries,
              caption: sbEv?.caption || '',
              captionAlpha: sbEv?.captionAlpha ?? 0,
              provenanceTier: movieProvenanceTier,
              alignMode: movieAlignMode,
              referenceFrame: movieRefFrame,
            }
          );
          if (compMeta?.watermarkTier === movieProvenanceTier) {
            confirmedWatermarkFrames += 1;
            if (compMeta.watermarkBurned) confirmedWatermarkBurnedFrames += 1;
          }

          await sink.addFrame(compCanvas, k, abortCtrl.signal);
          const wantPreview = k === 0 || k === outputFrameCount - 1 || k % 6 === 0;
          reportProgress(
            k + 1,
            frameIdx,
            wantPreview ? capturePreviewDataUrl() : null,
            sbEv ? `Shot ${sbEv.shotIndex + 1}/${sbEv.shotCount}` : ''
          );
        }
      }

      $c.ui.setMdMovieProgress?.({
        active: true,
        percent: 99,
        message: 'Finalizing video container...',
      });
      assertMovieSessionAlive();
      const encoded = await sink.finalize(abortCtrl.signal);
      assertMovieSessionAlive();
      // Independently verify embedded container provenance metadata directly from the finalized bytes
      // (MP4 ISO-BMFF `free` box, or O(entries) PKZIP Central Directory manifest lookup — zero full-ZIP string decode).
      let verifiedContainerProvenance = null;
      if (encoded.actualFormat === 'mp4' && typeof $c.extractMp4ProvenanceBox === 'function') {
        verifiedContainerProvenance = $c.extractMp4ProvenanceBox(encoded.bytes);
      } else if (encoded.actualFormat === 'png-zip' && typeof $c.extractStoredZipEntryText === 'function') {
        const manifestText = $c.extractStoredZipEntryText(encoded.bytes, 'movie_manifest.json');
        if (manifestText) {
          try {
            verifiedContainerProvenance = JSON.parse(manifestText);
          } catch {}
        }
      }
      const containerProvenanceTier = verifiedContainerProvenance?.provenance_tier
        ? String(verifiedContainerProvenance.provenance_tier).trim().toUpperCase()
        : null;
      const watermarkPixelsVerified =
        confirmedWatermarkFrames === outputFrameCount &&
        (movieProvenanceTier === 'LIVE' || confirmedWatermarkBurnedFrames === outputFrameCount);
      const verifiedWatermarkTier = watermarkPixelsVerified ? movieProvenanceTier : null;
      const elapsedMs = Math.round(performance.now() - tStart);
      const safeStem = String(movieTitle || 'md_trajectory')
        .toLowerCase()
        .replace(/[^a-z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 48) || 'md_trajectory';
      const filename = `kite_md_${safeStem}_${cfg.engine}_${cfg.resolution}_${cfg.fps}fps.${encoded.extension}`;

      let saveRes = { saved: false, cancelled: false, path: null, bytes_written: 0, save_outcome: 'none' };
      const sizeMb = (encoded.bytes.byteLength / (1024 * 1024)).toFixed(2);
      const noticeTxt = encoded.fallbackNotice ? ` (${encoded.fallbackNotice})` : '';
      const fmtExt = encoded.actualFormat === 'mp4' ? '.mp4' : '.zip';

      if (opts.skipDownload) {
        $c.ui.setMdMovieProgress?.({
          active: false,
          done: true,
          saved: false,
          encodedOnly: true,
          percent: 100,
          savedLabel: `Encoded ${fmtExt} (not saved)`,
          message: `Encoded in memory (not written to disk): ${encoded.frameCount} frames · ${encoded.durationSec}s · ${sizeMb} MB (${(elapsedMs / 1000).toFixed(1)}s)${noticeTxt}`,
        });
      } else {
        $c.ui.setMdMovieProgress?.({
          active: true,
          percent: 99,
          stageBadge: 'Saving…',
          message: `Encoding complete (${sizeMb} MB) · awaiting save location...`,
        });
        assertMovieSessionAlive();
        saveRes = await $c.downloadBinaryFile(filename, encoded.mimeType, encoded.bytes, {
          filterName: encoded.actualFormat === 'mp4' ? 'MP4 Video (H.264)' : 'ZIP PNG Sequence',
          extensions: [encoded.extension],
        });
        const isBrowserDownload = saveRes?.save_outcome === 'browser_download_started';
        const trulySaved = Boolean(
          saveRes?.saved === true &&
            !saveRes?.cancelled &&
            (isBrowserDownload || Number(saveRes?.bytes_written ?? 0) > 0)
        );
        if (trulySaved) {
          $c.ui.setMdMovieProgress?.({
            active: false,
            done: true,
            saved: true,
            percent: 100,
            savedLabel: isBrowserDownload
              ? `Downloaded ${fmtExt}`
              : encoded.actualFormat === 'mp4'
                ? 'Saved .mp4'
                : 'Saved .zip',
            message: `${isBrowserDownload ? 'Browser download started' : 'Saved'} ${encoded.frameCount} frames · ${encoded.durationSec}s · ${sizeMb} MB (${(elapsedMs / 1000).toFixed(1)}s)${noticeTxt}`,
          });
        } else if (saveRes?.cancelled) {
          $c.ui.setMdMovieProgress?.({
            active: false,
            done: false,
            saved: false,
            saveCancelled: true,
            percent: 100,
            message: `Save cancelled — encoded ${fmtExt} (${sizeMb} MB) was not written to disk.`,
          });
        } else {
          $c.ui.setMdMovieProgress?.({
            active: false,
            done: false,
            saved: false,
            error: true,
            errorBadge: 'Save Failed',
            percent: 0,
            message: `Save failed — ${fmtExt} file could not be saved.`,
          });
        }
      }

      const finalSaved = Boolean(
        !opts.skipDownload &&
          saveRes?.saved === true &&
          !saveRes?.cancelled &&
          (saveRes?.save_outcome === 'browser_download_started' || Number(saveRes?.bytes_written ?? 0) > 0)
      );
      return {
        filename,
        ...encoded,
        provenanceTier: movieProvenanceTier,
        watermarkTier: verifiedWatermarkTier,
        watermarkPixelsVerified,
        containerProvenanceTier,
        elapsedMs,
        saved: finalSaved,
        cancelled: Boolean(saveRes?.cancelled),
        encodedOnly: Boolean(opts.skipDownload),
        saveResult: saveRes,
        byteLength: encoded.bytes.byteLength,
        ...(opts.returnBytes ? {} : { bytes: undefined }),
      };
    } catch (err) {
      sink?.abort?.();
      const cancelled = abortCtrl.signal.aborted || /cancelled/i.test(String(err?.message || ''));
      if (cancelled) {
        $c.ui.setMdMovieProgress?.({
          active: false,
          cancelled: true,
          percent: 0,
          message: 'Video render cancelled.',
        });
        return { cancelled: true };
      }
      $c.ui.setMdMovieProgress?.({
        active: false,
        error: true,
        percent: 0,
        message: `Render failed: ${err?.message || err}`,
      });
      $c.reportError(err);
      throw err;
    } finally {
      if (studioResized) {
        try {
          $c.engine.setMaxSamples(origStudioSamples);
          $c.engine.setOverrideRenderSize(null, null);
          if ($c.studioComplexId === '__md_movie__' || origStudioComplex !== '__md_movie__') {
            $c.studioComplexId = null;
            $c.studioLoadedEntityId = null;
          }
          if (typeof $c.engine?.evictCachedComplex === 'function') {
            $c.engine.evictCachedComplex('__md_movie__');
          } else if ($c.engine?.complexKey === '__md_movie__') {
            $c.engine.cachedBundles?.delete?.('__md_movie__');
            $c.engine.complexKey = null;
          }
        } catch {}
      }
      if (origMolstarCam && $c.molstarInitialized && $c.molstarShowingMd && isMovieSessionStillCurrent()) {
        try {
          await $c.molstar.applySceneAppearance?.($c.activeSceneAppearance).catch(() => {});
          if (isMovieSessionStillCurrent() && $c.molstarInitialized && $c.molstarShowingMd) {
            $c.molstar.setCameraSnapshot?.(origMolstarCam, [0, 0, 0]);
          }
        } catch {}
      }
      if (isMovieSessionStillCurrent() && origTab === 'md') {
        await seekMdFrame(origFrameIdx, { _fromMovieRestore: true }).catch(() => {});
      }
      $c.mdMovieRendering = false;
      $c.mdMovieAbortController = null;
      if (mdMovieInflightPromise === movieCleanupP) {
        mdMovieInflightPromise = null;
      }
      resolveMovieCleanup();
    }
  }
  return { mdCacheKey, cacheMdFrame, currentMdAlignMode, fetchMdFrameCached, prefetchMdFrames, ensureMdIntoMolstar, stopMdPlayback, scheduleNextMdTick, setMdPlaying, updateMdPlaybackSettings, seekMdFrame, probeMdMovieCapability, finishOpenMdSession, openMdSession, uploadMdSession, closeMdSession, analyzeMdTrajectory, computeMdGeometrySeries, setMdRmsfHeatmap, refreshMd2dOccupancyDiagram, scoreMdBindingEnergy, loadMdThermodynamics, compareMdRuns, exportMdCsv, syncActiveMdFrameToWorkspace, snapshotMdFrameToComplex, cancelMdMovie, captureMolstarThumbnailDataUrl, buildShotAppearanceFromEval, syncMolstarStoryboardShotAppearance, syncMdStoryboardToUi, applyMdStoryboardTemplate, captureMdStoryboardShot, focusMdStoryboardShot, updateMdStoryboardShot, recaptureMdStoryboardShotCamera, moveMdStoryboardShot, duplicateMdStoryboardShot, deleteMdStoryboardShot, clearMdStoryboard, saveMdStoryboardJson, loadMdStoryboardJson, stopMdStoryboardPreview, previewMdStoryboard, toggleMdStoryboardPreview, buildMdMovieRmsdSeries, formatMovieEta, renderMdMovie };
}
