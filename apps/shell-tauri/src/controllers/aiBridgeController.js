// SPDX-License-Identifier: Apache-2.0
// Error reporting, Studio WebGPU recovery, AI Co-Pilot/MCP relay, and Mol* viewer init.

export function createAiBridgeController($c) {
  function formatError(err) {
    if (err && typeof err === 'object' && typeof err.code === 'string') {
      const fieldPart = err.field ? ` (${err.field})` : '';
      const detailPart = err.detail ? ` — ${err.detail}` : '';
      return `[${err.code}] ${err.message || 'Backend request failed'}${fieldPart}${detailPart}`;
    }
    if (err && typeof err === 'object' && typeof err.message === 'string' && err.message) {
      const header = err.name && !err.message.startsWith(err.name) ? `${err.name}: ${err.message}` : err.message;
      if (typeof err.stack === 'string' && err.stack) {
        return err.stack.includes(err.message) ? err.stack : `${header}\n${err.stack}`;
      }
      return header;
    }
    return err?.stack || err?.message || String(err);
  }

  $c.activeDeviceLossErrorMsg = null;
  $c.studioRecoveryInFlight = null;
  $c.clickToFocusCleanup = null;

  function reportError(err, opts = {}) {
    const msg = formatError(err);
    console.error(msg);
    window.__KITE_ERROR__ = msg;
    if (opts?.isDeviceLoss || /WebGPU device lost/i.test(msg)) {
      $c.activeDeviceLossErrorMsg = msg;
    } else {
      $c.activeDeviceLossErrorMsg = null;
    }
    $c.ui.showError(msg);
  }

  function clearDeviceLossErrorIfCurrent() {
    if ($c.activeDeviceLossErrorMsg && window.__KITE_ERROR__ === $c.activeDeviceLossErrorMsg) {
      window.__KITE_ERROR__ = null;
      $c.activeDeviceLossErrorMsg = null;
      $c.ui.clearError?.();
      return true;
    }
    return false;
  }

  async function performSingleFlightStudioRecovery(reason = 'manual') {
    if (!$c.studioInitialized) {
      await $c.ensureStudioReady();
      return $c.engine.getDiagnostics?.() || null;
    }
    if ($c.studioRecoveryInFlight) {
      return await $c.studioRecoveryInFlight;
    }
    $c.studioRecoveryInFlight = (async () => {
      $c.ui.stopStudioWindPreview?.({ restoreFrozen: false });
      const res = await $c.engine.recoverDevice({ reason });
      if (res?.recovered && !$c.engine._deviceLost) {
        if (!$c.engine.complexKey || $c.studioComplexId !== $c.engine.complexKey) {
          $c.studioComplexId = null;
          $c.studioLoadedEntityId = null;
          $c.studioLoadedPoseKey = null;
          $c.studioAppliedAppearanceJson = null;
          await $c.ensureStudioReady();
        } else {
          const targetJson = JSON.stringify($c.activeSceneAppearance);
          if ($c.studioAppliedAppearanceJson !== targetJson) {
            await $c.engine.setSceneAppearance?.($c.activeSceneAppearance, { resetCamera: false });
            $c.studioAppliedAppearanceJson = targetJson;
          }
        }
        clearDeviceLossErrorIfCurrent();
      }
      return res;
    })();
    try {
      return await $c.studioRecoveryInFlight;
    } finally {
      $c.studioRecoveryInFlight = null;
    }
  }

  function captureCurrentCameraSnapshot() {
    try {
      if ($c.activeTab === 'studio' && $c.studioInitialized && typeof $c.engine.getCameraSnapshot === 'function') {
        return $c.engine.getCameraSnapshot() || null;
      }
      if ($c.molstarInitialized && typeof $c.molstar.getCameraSnapshot === 'function') {
        return $c.molstar.getCameraSnapshot($c.activeLigandCentroid) || null;
      }
      if ($c.studioInitialized && typeof $c.engine.getCameraSnapshot === 'function') {
        return $c.engine.getCameraSnapshot() || null;
      }
    } catch (_) {}
    return null;
  }

  function collectWorkbenchUiState() {
    return {
      window_id: 'main',
      ui_revision: $c.uiRevision,
      active_tab: $c.activeTab,
      active_complex: $c.activeComplex || null,
      active_run_id: $c.activeDockingResult?.run_id ?? null,
      selected_pose_id: $c.activePose?.pose_id ?? null,
      analyze_ligand_target: $c.activeAnalyzeLigandTarget,
      crystal_overlay_visible: $c.showCrystalOverlay,
      selected_residue: $c.activeSelectedResidue,
      selected_residues: [...$c.activeSelectedResidues],
      residue_overrides: $c.normalizeResidueOverrides($c.activeSceneAppearance?.residueOverrides),
      grid_box: $c.activeGridBox
        ? {
            center: [...$c.activeGridBox.center],
            size: [...$c.activeGridBox.size],
            padding_angstrom: Number($c.activeGridBox.padding_angstrom ?? 4.0),
          }
        : null,
      measurements_count: Array.isArray($c.activeMeasurements) ? $c.activeMeasurements.length : 0,
      md_session_id: $c.mdSession?.session_id ?? null,
      md_frame_index: $c.mdSession ? Number($c.mdFrameIndex ?? 0) : null,
      studio_preset: $c.activePreset || null,
      camera: captureCurrentCameraSnapshot(),
      view_optics: $c.normalizeViewOptics($c.activeSceneAppearance?.viewOptics),
      scene_appearance: $c.normalizeSceneAppearance($c.activeSceneAppearance),
      residue_label_config: $c.normalizeResidueLabelConfig($c.activeResidueLabelConfig),
      updated_at_ms: Date.now(),
    };
  }

  function sendAiRelayMsg(payload, source = 'both') {
    let sent = false;
    if (
      (source === 'direct' || source === 'both') &&
      $c.inAppRelay.active &&
      $c.inAppRelay.epoch > 0 &&
      $c.tauriInvoke
    ) {
      $c.tauriInvoke('send_in_app_ui_relay_msg', {
        connectionEpoch: $c.inAppRelay.epoch,
        msg: payload,
      }).catch(() => {});
      sent = true;
    }
    if (
      (source === 'ws' || source === 'both') &&
      $c.aiBridgeClient.ws &&
      $c.aiBridgeClient.ws.readyState === WebSocket.OPEN
    ) {
      try {
        $c.aiBridgeClient.ws.send(JSON.stringify(payload));
        sent = true;
      } catch (_) {}
    }
    return sent;
  }

  function pushAiUiState() {
    const hasWs = $c.aiBridgeClient.enabled && $c.aiBridgeClient.connected;
    if ((!hasWs && !$c.inAppRelay.active) || $c.aiBridgeRelaySuppress) return;
    sendAiRelayMsg(
      {
        type: 'state',
        window_id: 'main',
        state: collectWorkbenchUiState(),
      },
      'both'
    );
  }

  function pushAiHumanEvent(action, eventParams = {}) {
    const hasWs = $c.aiBridgeClient.enabled && $c.aiBridgeClient.connected;
    if ((!hasWs && !$c.inAppRelay.active) || $c.aiBridgeRelaySuppress) return;
    $c.uiRevision += 1;
    sendAiRelayMsg(
      {
        type: 'human_event',
        action: String(action),
        params: eventParams,
      },
      'both'
    );
    pushAiUiState();
  }

  function bumpUiRevision() {
    if ($c.aiBridgeRelaySuppress) return;
    $c.uiRevision += 1;
    pushAiUiState();
  }

  async function syncInAppUiRelay(shouldBeActive) {
    if (!$c.tauriInvoke) return false;
    $c.inAppRelay.syncQueue = $c.inAppRelay.syncQueue.then(async () => {
      if (shouldBeActive) {
        if (!$c.inAppRelay.unlisten) {
          const { listen } = await import('@tauri-apps/api/event');
          $c.inAppRelay.unlisten = await listen('kite-in-app-ui-cmd', (evt) => {
            const msg = evt?.payload;
            if (msg && msg.type === 'command') {
              const isWebGpuRender =
                msg.action === 'render_figure' &&
                String(msg.payload?.backend || 'studio_webgpu') === 'studio_webgpu';
              const queueTimeoutMs = isWebGpuRender ? 195000 : 35000;
              $c.aiCommandQueue = $c.aiCommandQueue
                .then(() => {
                  let timerId = null;
                  const timeoutPromise = new Promise((_, reject) => {
                    timerId = setTimeout(() => {
                      if (isWebGpuRender) {
                        $c.cancelHighResStudioPng?.();
                      }
                      reject(new Error(`Direct AI UI command '${msg.action || 'unknown'}' timed out after ${queueTimeoutMs} ms`));
                    }, queueTimeoutMs);
                  });
                  return Promise.race([handleAiServerCommand(msg, 'direct'), timeoutPromise]).finally(() => {
                    if (timerId) clearTimeout(timerId);
                  });
                })
                .catch((err) => console.warn('[KiteStudio] Direct UI command error:', err));
            }
          });
        }
        if (!$c.inAppRelay.active) {
          const epoch = await $c.tauriInvoke('enroll_in_app_ui_relay', {
            initialState: collectWorkbenchUiState(),
          });
          $c.inAppRelay.epoch = Number(epoch || 0);
          $c.inAppRelay.active = $c.inAppRelay.epoch > 0;
        }
        return $c.inAppRelay.active;
      }
      if ($c.inAppRelay.active) {
        const prevEpoch = $c.inAppRelay.epoch;
        $c.inAppRelay.active = false;
        $c.inAppRelay.epoch = 0;
        await $c.tauriInvoke('disconnect_in_app_ui_relay', {
          connectionEpoch: prevEpoch || null,
        }).catch(() => {});
      }
      return false;
    });
    return $c.inAppRelay.syncQueue;
  }

  function disconnectAiBridgeWs() {
    if ($c.aiBridgeClient.reconnectTimer) {
      clearTimeout($c.aiBridgeClient.reconnectTimer);
      $c.aiBridgeClient.reconnectTimer = null;
    }
    const prev = $c.aiBridgeClient.ws;
    $c.aiBridgeClient.ws = null;
    $c.aiBridgeClient.connected = false;
    if (prev) {
      try {
        prev.close();
      } catch (_) {}
    }
    $c.ui.setAiBridgeBadge?.({ enabled: $c.aiBridgeClient.enabled, connected: false });
  }

  async function handleAiServerCommand(msg, source = 'ws') {
    const reqId = String(msg.request_id || '');
    const action = String(msg.action || '');
    const payload = msg.payload && typeof msg.payload === 'object' ? msg.payload : {};
    const isNotify = reqId.startsWith('notify_');

    if (source === 'ws' || $c.aiBridgeClient.enabled) {
      $c.ui.setAiBridgeBadge?.({
        enabled: $c.aiBridgeClient.enabled,
        connected: $c.aiBridgeClient.connected,
        activeTool: isNotify ? null : action,
      });
    }

    const sendAck = (ok, data = null, error = null) => {
      if (isNotify || !reqId) return;
      sendAiRelayMsg(
        {
          type: 'ack',
          request_id: reqId,
          ok,
          ui_revision: $c.uiRevision,
          state: collectWorkbenchUiState(),
          ...(data !== null ? { data } : {}),
          ...(error !== null ? { error } : {}),
        },
        source
      );
    };

    try {
      if (action === 'apply_view') {
        if (
          payload.expected_revision != null &&
          Number(payload.expected_revision) !== $c.uiRevision
        ) {
          sendAck(false, null, {
            code: 'REVISION_CONFLICT',
            message: `UI revision mismatch (expected ${payload.expected_revision}, current ${$c.uiRevision}).`,
            field: 'expected_revision',
          });
          return;
        }
        $c.aiBridgeRelaySuppress = true;
        try {
          if (payload.docking_result && typeof payload.docking_result === 'object') {
            const runComplex = payload.docking_result.complex_id;
            if (runComplex && runComplex !== $c.activeComplex) {
              await $c.selectComplex(runComplex);
            }
            if (Number(payload.docking_result.run_id) !== Number($c.activeDockingResult?.run_id)) {
              await $c.applyCompletedDockingResult(payload.docking_result);
            }
          } else if (payload.complex_id && payload.complex_id !== $c.activeComplex) {
            await $c.selectComplex(payload.complex_id);
          }
          if (payload.tab && payload.tab !== $c.activeTab) {
            await $c.switchTab(payload.tab);
          }
          if (payload.pose_id != null && $c.activeDockingResult?.poses?.length) {
            await $c.selectPose(Number(payload.pose_id));
          }
          if (payload.studio_preset) {
            await $c.selectPreset(String(payload.studio_preset), { applyVisibility: false });
          }
          if (payload.view_shortcut) {
            await $c.applyViewShortcut(String(payload.view_shortcut));
          }
          if (payload.representations && typeof payload.representations === 'object') {
            await $c.setRepresentations(payload.representations);
          }
          if (typeof payload.crystal_overlay_visible === 'boolean') {
            await $c.setRepresentations({ crystalOverlay: payload.crystal_overlay_visible });
          }
          if (payload.scene_appearance && typeof payload.scene_appearance === 'object') {
            await $c.updateSceneAppearance({
              ...$c.activeSceneAppearance,
              ...payload.scene_appearance,
            });
          }
          if (payload.residue_label_config && typeof payload.residue_label_config === 'object') {
            $c.setResidueLabelConfig(payload.residue_label_config);
          }
          const reqTarget =
            payload.analyze_ligand_target ??
            payload.representations?.analyze_ligand_target ??
            payload.representations?.analyzeTarget;
          if (reqTarget) {
            await $c.selectAnalyzeLigandTarget(String(reqTarget));
          }
          if (payload.focus_ligand) {
            $c.focusLigand();
          }
          if (payload.focus_residue?.chain && payload.focus_residue?.res_seq != null) {
            $c.activeSelectedResidue = {
              chain: String(payload.focus_residue.chain),
              res_seq: Number(payload.focus_residue.res_seq),
              res_name: payload.focus_residue.res_name || null,
              atom_name: null,
              source: 'agent_patch',
            };
            $c.focusSequenceResidue(payload.focus_residue.chain, payload.focus_residue.res_seq);
          }
          if (payload.md_frame != null && $c.mdSession) {
            await $c.seekMdFrame(Number(payload.md_frame));
          }
          if (payload.auto_pocket_slab) {
            await $c.autoFitPocketSlab();
          }
          if (payload.view_optics && typeof payload.view_optics === 'object') {
            await $c.applyViewOptics(payload.view_optics);
          }
          if (typeof payload.side_view === 'boolean') {
            const targetPane = $c.activeTab === 'studio' ? 'studio' : 'molstar';
            $c.ui.setSideViewVisible?.(payload.side_view, targetPane);
            $c.refreshSideViewProfiles(targetPane);
          }
          if (Array.isArray(payload.selected_residues)) {
            $c.activeSelectedResidues =
              $c.ui.setSelectedResidues?.(payload.selected_residues, {
                emit: false,
                scrollSelected: true,
              }) || [];
            if ($c.activeSelectedResidues.length === 0) {
              $c.activeSelectedResidue = null;
            }
            if ($c.molstarInitialized) {
              $c.molstar.setSelectedResidues?.($c.activeSelectedResidues);
            }
          }
          if (payload.residue_overrides && typeof payload.residue_overrides === 'object') {
            const prevRo = $c.normalizeResidueOverrides($c.activeSceneAppearance?.residueOverrides);
            const patchRo = payload.residue_overrides;
            const nextRo = $c.normalizeResidueOverrides({
              hidden: patchRo.hidden !== undefined ? patchRo.hidden : prevRo.hidden,
              sticks: patchRo.sticks !== undefined ? patchRo.sticks : prevRo.sticks,
              hiddenSticks:
                patchRo.hiddenSticks !== undefined
                  ? patchRo.hiddenSticks
                  : patchRo.hidden_sticks !== undefined
                    ? patchRo.hidden_sticks
                    : prevRo.hiddenSticks,
              colors: patchRo.colors !== undefined ? patchRo.colors : prevRo.colors,
            });
            await $c.updateSceneAppearance({
              ...$c.activeSceneAppearance,
              residueOverrides: nextRo,
            });
          }
          if (payload.sync_camera_from_molstar && $c.activeTab === 'studio') {
            await $c.syncFromMolstar();
          }
          $c.uiRevision += 1;
        } finally {
          $c.aiBridgeRelaySuppress = false;
        }
        const stateSnap = collectWorkbenchUiState();
        sendAck(true, stateSnap);
        pushAiUiState();
        return;
      }

      if (action === 'export_diagram_2d_svg') {
        if (payload.complex_id && payload.complex_id !== $c.activeComplex) {
          await $c.selectComplex(payload.complex_id);
        }
        if (payload.diagram_report && typeof payload.diagram_report === 'object') {
          $c.activeDiagram2dReport = payload.diagram_report;
          $c.ui.setDiagram2dReport?.($c.activeDiagram2dReport);
        } else if (!$c.activeDiagram2dReport && $c.activeComplex) {
          await $c.refreshDiagram2d();
        }
        const svg = $c.ui.getDiagram2dSvg('kd2-export', {
          isExport: true,
          themeId: payload.theme || undefined,
        });
        if (!svg || !String(svg).trim().startsWith('<svg')) {
          sendAck(false, null, {
            code: 'INVALID_DOCKING_CONFIG',
            message: '2D interaction diagram SVG is unavailable for the requested complex/pose.',
            field: 'complex_id',
          });
          return;
        }
        sendAck(true, { svg });
        return;
      }

      if (action === 'render_figure') {
        if ($c.highResPngAbortController) throw new Error('A high-resolution export is already in progress.');
        if (payload.complex_id && payload.complex_id !== $c.activeComplex) {
          await $c.selectComplex(payload.complex_id);
        }
        if (!$c.activeComplex) {
          sendAck(false, null, {
            code: 'INVALID_DOCKING_CONFIG',
            message: 'No structure is currently open in the live window; load a structure first or pass complex_id.',
            field: 'complex_id',
          });
          return;
        }
        const backend = String(payload.backend || 'studio_webgpu');
        const width = Math.max(256, Math.min(3840, Number(payload.width) || 1440));
        const height = Math.max(256, Math.min(2160, Number(payload.height) || 1080));
        const samples = Math.max(1, Math.min(512, Number(payload.samples) || 96));

        if (backend === 'blender_cycles' || backend === 'blender_eevee') {
          await $c.ensureStudioReady();
          const glbBlob = await $c.engine.exportGlbBlob({ includeAllComponents: false });
          const glbBytes = new Uint8Array(await glbBlob.arrayBuffer());
          const sceneMeta = $c.engine.getBlenderScenePayload();
          const staged = await $c.bridge.stageBlenderScene(glbBytes);
          const res = await $c.bridge.runBlenderRender(staged.stage_id, {
            ...sceneMeta,
            engine: backend === 'blender_eevee' ? 'eevee' : 'cycles',
            device: 'auto',
            mode: 'headless_png',
            width,
            height,
            samples,
            denoise: true,
            transparent_bg: false,
            blender_bin_path: $c.activeBlenderCapabilities?.resolved_path || null,
          });
          const pngBytes = await $c.bridge.getBlenderRenderPng(res.render_id);
          sendAck(true, {
            png_base64: $c.uint8ArrayToBase64(pngBytes),
            width,
            height,
          });
          return;
        }

        let dataUrl = null;
        let outW = width;
        let outH = height;

        if (backend === 'workbench_capture' && $c.activeTab !== 'studio' && $c.molstarInitialized && $c.molstar.canvasEl) {
          $c.molstar._flushCanvasSync?.();
          dataUrl = $c.molstar.canvasEl.toDataURL('image/png');
          outW = $c.molstar.canvasEl.width || width;
          outH = $c.molstar.canvasEl.height || height;
        } else {
          if ($c.activeTab !== 'studio') {
            await $c.switchTab('studio');
          }
          await $c.ensureStudioReady();
          if (payload.preset) {
            await $c.selectPreset(String(payload.preset));
          }
          if (backend === 'studio_webgpu') {
            const renderTimeoutMs = Math.min(180000, Math.max(45000, samples * 1500));
            const rendered = await $c.renderHighResStudioPng({
              width,
              height,
              samples,
              timeoutMs: renderTimeoutMs,
              requireWebGPU: true,
              skipDownload: true,
              returnBytes: true,
            });
            if (rendered.backend !== 'webgpu' || rendered.width !== width || rendered.height !== height ||
                rendered.sampleCounts?.min !== samples || rendered.sampleCounts?.max !== samples) {
              throw new Error('Studio did not produce the requested WebGPU dimensions and sample count.');
            }
            sendAck(true, {
              png_base64: $c.uint8ArrayToBase64(rendered.bytes),
              width: rendered.width, height: rendered.height, render_backend: rendered.backend,
              sample_counts: rendered.sampleCounts, render_ms: rendered.renderMs,
            });
            return;
          }
          // A workbench capture is an immediate viewport snapshot; if WebGPU shaders are still
          // compiling on an occluded WKWebView window, wait briefly for >=1 traced sample so we
          // never return an empty solid clear buffer.
          await $c.engine.waitForFirstSample?.({ minSamples: 1, timeoutMs: 12000 }).catch(() => {});
          dataUrl = $c.engine.exportPngDataUrl?.();
          outW = $c.ui.canvas?.width || width;
          outH = $c.ui.canvas?.height || height;
        }

        if (!dataUrl || !dataUrl.includes(',')) {
          sendAck(false, null, {
            code: 'INTERNAL_ERROR',
            message: 'Canvas PNG capture returned empty image.',
          });
          return;
        }
        const pngBase64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
        sendAck(true, {
          png_base64: pngBase64,
          width: outW,
          height: outH,
        });
        return;
      }

      // Non-blocking sync notifications pushed by AgentBroker
      $c.aiBridgeRelaySuppress = true;
      try {
        if (action === 'sync_complex' && payload.complex_id) {
          const complexes = await $c.bridge.listComplexes().catch(() => null);
          if (Array.isArray(complexes) && complexes.length > 0) {
            $c.complexInventory = complexes;
            $c.ui.setComplexOptions(complexes, payload.select ? payload.complex_id : $c.activeComplex);
            if (payload.complex_id !== '2HYY' && payload.complex_id !== '3HTB' && payload.complex_id !== '4DFR') {
              $c.ui.addMultiProteinTarget?.(payload.complex_id);
            }
          }
          if (payload.select && payload.complex_id !== $c.activeComplex) {
            await $c.selectComplex(payload.complex_id);
          }
        } else if (action === 'sync_ligands') {
          await $c.refreshLigandLibrary().catch(() => []);
        } else if (action === 'sync_grid_box' && payload.grid_box) {
          const boxCid = payload.complex_id || $c.activeComplex;
          if (boxCid) {
            const clamped = $c.clampGridBox(payload.grid_box, { minSize: 12.0, maxSize: 200.0 });
            $c.receptorGridBoxes.set(boxCid, {
              center: [...clamped.center],
              size: [...clamped.size],
              padding_angstrom: Number(payload.grid_box.padding_angstrom ?? 4.0),
              box_mode: payload.mode === 'blind' ? 'blind' : payload.mode === 'auto' ? 'auto' : 'custom',
            });
            $c.ui.setMultiProteinTargetBoxes?.($c.receptorGridBoxes, { updatedComplexId: boxCid });
          }
          if (!payload.complex_id || payload.complex_id === $c.activeComplex) {
            await $c.applyGridBox(
              { ...payload.grid_box, visible: true },
              {
                boxMode:
                  payload.mode === 'blind' ? 'blind' : payload.mode === 'auto' ? 'auto' : 'custom',
                syncMode: true,
              }
            );
          }
        } else if (action === 'sync_surface' && payload.request) {
          if (payload.request.complex_id === $c.activeComplex) {
            if (payload.request.scope === 'ligand') {
              await $c.setRepresentations({ ligand: true, ligandStyle: 'surface' });
            } else {
              await $c.updateSceneAppearance({
                ...$c.activeSceneAppearance,
                surfaceMode: payload.request.mode || $c.activeSceneAppearance.surfaceMode,
                surfaceProbeRadius:
                  payload.request.probe_radius ?? $c.activeSceneAppearance.surfaceProbeRadius,
                surfaceSmoothness:
                  payload.request.smooth_passes ?? $c.activeSceneAppearance.surfaceSmoothness,
                components: {
                  ...$c.activeSceneAppearance.components,
                  surface: {
                    ...$c.activeSceneAppearance.components?.surface,
                    visible: true,
                  },
                },
              });
            }
          }
        } else if (action === 'sync_docking_result' && payload.result) {
          if (!payload.result.complex_id || payload.result.complex_id === $c.activeComplex) {
            await $c.applyCompletedDockingResult(payload.result);
          }
        } else if (action === 'sync_batch_progress' && payload.event) {
          if (payload.event.batch_id) $c.activeBatchId = payload.event.batch_id;
          $c.ui.setDockWorkflowMode?.('batch');
          $c.ui.setBatchScreeningMode?.('single');
          $c.ui.setBatchBusy?.(true);
          $c.ui.setBatchProgress?.(payload.event);
        } else if (action === 'sync_batch_result' && payload.report) {
          $c.activeBatchReport = payload.report;
          $c.activeBatchId = payload.report.batch_id;
          $c.ui.setDockWorkflowMode?.('batch');
          $c.ui.setBatchScreeningMode?.('single');
          $c.ui.setBatchBusy?.(false);
          $c.ui.setBatchReport?.(payload.report);
          const topRes =
            payload.report.results?.find((r) => r.status === 'completed' && r.poses?.length > 0) ||
            payload.report.results?.[0] ||
            null;
          if (topRes) {
            await $c.selectBatchLigand(topRes);
          }
        } else if (action === 'sync_multi_protein_progress' && payload.event) {
          if (payload.event.matrix_id) $c.activeMultiProteinMatrixId = payload.event.matrix_id;
          $c.ui.setDockWorkflowMode?.('batch');
          $c.ui.setBatchScreeningMode?.('multi');
          $c.ui.setMultiProteinBusy?.(true);
          $c.ui.setMultiProteinProgress?.(payload.event);
        } else if (action === 'sync_multi_protein_result' && payload.report) {
          $c.activeMultiProteinReport = payload.report;
          $c.activeMultiProteinMatrixId = payload.report.matrix_id;
          $c.ui.setDockWorkflowMode?.('batch');
          $c.ui.setBatchScreeningMode?.('multi');
          $c.ui.setMultiProteinBusy?.(false);
          $c.ui.setMultiProteinReport?.(payload.report);
          const bestHit = $c.findBestMultiProteinCell(payload.report);
          if (bestHit) {
            await $c.selectMultiProteinCell(bestHit);
          }
        } else if (action === 'sync_md_session' && payload.summary) {
          await $c.finishOpenMdSession(payload.summary);
        } else if (action === 'seek_md_frame' && payload.frame_index != null && $c.mdSession) {
          await $c.seekMdFrame(Number(payload.frame_index));
        } else if (action === 'sync_project_loaded' && payload.response) {
          await $c.applyLoadedProjectResponse(payload.response);
        } else if (action === 'sync_affinity_validation' && payload.report) {
          $c.ui.setTab5ValidationReport?.(payload.report);
        } else if (action === 'sync_universal_score_batch' && payload.report) {
          $c.ui.setTab5UniversalBatchReport?.(payload.report);
        } else if (action === 'sync_measurement' && payload.measurement) {
          const m = payload.measurement;
          const exists = $c.activeMeasurements.some(
            (item) => m.measurement_id && item.measurement_id === m.measurement_id
          );
          $c.activeMeasurements = exists
            ? $c.activeMeasurements.map((item) =>
                item.measurement_id === m.measurement_id ? m : item
              )
            : [...$c.activeMeasurements, m];
          $c.ui.setMeasurements?.($c.activeMeasurements);
          if ($c.molstarInitialized) {
            $c.molstar.setMeasurements?.($c.activeMeasurements);
          }
          $c.syncResidueLabels();
        } else if (action === 'apply_superpose' && payload.result) {
          const res = payload.result;
          $c.activeSuperposeResult = res;
          $c.ui.setSuperposeResult?.(res);
          if ($c.molstarInitialized && res?.aligned_pdb_text) {
            await $c.molstar.setSuperposeOverlay?.(res.aligned_pdb_text, {
              ...$c.activeSuperposeStyle,
              showLigand: true,
              label: `Aligned ${res.mobile_id}`,
            });
          }
        } else if (action === 'clear_superpose') {
          await $c.clearSuperpose();
        } else if (action === 'clear_measurements') {
          $c.clearMeasurements();
        } else if (action === 'pending_approval' && payload.approval) {
          const appr = payload.approval;
          if (appr?.approval_id) {
            $c.pendingApprovals.set(appr.approval_id, appr);
            $c.ui.onPendingAgentApproval?.(appr);
          }
        }
        $c.uiRevision += 1;
      } finally {
        $c.aiBridgeRelaySuppress = false;
      }
      sendAck(true, collectWorkbenchUiState());
      pushAiUiState();
    } catch (err) {
      sendAck(false, null, {
        code: 'INTERNAL_ERROR',
        message: formatError(err),
      });
    } finally {
      if (source === 'ws' || $c.aiBridgeClient.enabled) {
        $c.ui.setAiBridgeBadge?.({
          enabled: $c.aiBridgeClient.enabled,
          connected: $c.aiBridgeClient.connected,
          activeTool: null,
        });
      }
    }
  }

  function connectAiBridgeWs(wsUrl, token) {
    if (!wsUrl || !token) return;
    disconnectAiBridgeWs();
    $c.aiBridgeClient.wsUrl = wsUrl;
    $c.aiBridgeClient.uiToken = token;
    $c.ui.setAiBridgeBadge?.({ enabled: true, connected: false });

    const ws = new WebSocket(wsUrl);
    $c.aiBridgeClient.ws = ws;

    ws.addEventListener('open', () => {
      ws.send(
        JSON.stringify({
          type: 'hello',
          token,
          window_id: 'main',
          state: collectWorkbenchUiState(),
        })
      );
    });

    ws.addEventListener('message', (ev) => {
      let msg;
      try {
        msg = JSON.parse(String(ev.data || '{}'));
      } catch (_) {
        return;
      }
      if (msg.type === 'welcome') {
        $c.aiBridgeClient.connected = true;
        $c.ui.setAiBridgeBadge?.({ enabled: true, connected: true });
      } else if (msg.type === 'command') {
        const isWebGpuRender =
          msg.action === 'render_figure' &&
          String(msg.payload?.backend || 'studio_webgpu') === 'studio_webgpu';
        const queueTimeoutMs = isWebGpuRender ? 195000 : 35000;
        $c.aiCommandQueue = $c.aiCommandQueue
          .then(() => {
            let timerId = null;
            const timeoutPromise = new Promise((_, reject) => {
              timerId = setTimeout(() => {
                if (isWebGpuRender) {
                  $c.cancelHighResStudioPng?.();
                }
                reject(new Error(`AI UI command '${msg.action || 'unknown'}' timed out after ${queueTimeoutMs} ms`));
              }, queueTimeoutMs);
            });
            return Promise.race([handleAiServerCommand(msg, 'ws'), timeoutPromise]).finally(() => {
              if (timerId) clearTimeout(timerId);
            });
          })
          .catch((err) => console.warn('[KiteStudio] AI command queue error:', err));
      }
    });

    ws.addEventListener('close', () => {
      if ($c.aiBridgeClient.ws !== ws) return;
      $c.aiBridgeClient.ws = null;
      $c.aiBridgeClient.connected = false;
      $c.ui.setAiBridgeBadge?.({ enabled: $c.aiBridgeClient.enabled, connected: false });
      if ($c.aiBridgeClient.enabled) {
        $c.aiBridgeClient.reconnectTimer = setTimeout(() => {
          if ($c.aiBridgeClient.enabled) {
            connectAiBridgeWs($c.aiBridgeClient.wsUrl, $c.aiBridgeClient.uiToken);
          }
        }, 1500);
      }
    });

    ws.addEventListener('error', () => {
      // Close listener handles reconnect cleanly
    });
  }

  async function toggleAiBridge(nextEnabled) {
    if (!$c.tauriInvoke) return null;
    try {
      $c.ui.clearError?.();
      const st = await $c.tauriInvoke('set_ai_bridge_enabled', {
        enabled: Boolean(nextEnabled),
        extraRoots: null,
      });
      $c.aiBridgeClient.enabled = Boolean(st?.enabled);
      if ($c.aiBridgeClient.enabled && st?.ws_url && st?.ui_token) {
        connectAiBridgeWs(st.ws_url, st.ui_token);
      } else {
        disconnectAiBridgeWs();
      }
      return st;
    } catch (err) {
      reportError(err);
      $c.ui.setAiBridgeBadge?.({
        enabled: $c.aiBridgeClient.enabled,
        connected: $c.aiBridgeClient.connected,
        error: formatError(err),
      });
      throw err;
    }
  }

  function isRedockingPose(pose, result = $c.activeDockingResult) {
    if (!result || $c.activeBatchLigandId) return false;
    return Boolean(result.is_redocking || pose?.crystal_rmsd_angstrom != null);
  }

  function getPoseOverlayOptions(pose, result = $c.activeDockingResult) {
    const isRedock = isRedockingPose(pose, result);
    return {
      isRedock,
      isExternalLigand: Boolean($c.activeBatchLigandId || result?.ligand_id),
      showCrystalReference: isRedock && $c.showCrystalOverlay,
      crystalRmsd: pose?.crystal_rmsd_angstrom ?? null,
    };
  }

  async function setCrystalOverlayVisible(nextVisible) {
    $c.showCrystalOverlay = nextVisible === undefined ? !$c.showCrystalOverlay : Boolean(nextVisible);
    $c.activeSceneAppearance = $c.normalizeSceneAppearance({
      ...$c.activeSceneAppearance,
      components: {
        ...$c.activeSceneAppearance.components,
        crystalLigand: {
          ...$c.activeSceneAppearance.components?.crystalLigand,
          visible: $c.showCrystalOverlay,
        },
      },
    });
    if ($c.activeSceneAppearance.presetId === 'active-scene') {
      $c.lastActiveSceneAppearance = $c.normalizeSceneAppearance($c.activeSceneAppearance);
    }
    $c.ui.setCrystalOverlayVisible?.($c.showCrystalOverlay);
    $c.ui.setSceneAppearance?.($c.activeSceneAppearance);
    const overlayOpts = getPoseOverlayOptions($c.activePose, $c.activeDockingResult);
    if ($c.molstarInitialized && $c.activePose) {
      await $c.molstar.setShowCrystalReference?.(overlayOpts.showCrystalReference);
      if ($c.activeSceneAppearance.ligandStyle === 'surface') {
        void $c.refreshLigandSurfaceMesh();
      }
    }
    if ($c.studioInitialized && $c.activePose) {
      if ($c.activeTab === 'studio') {
        await $c.engine.setShowCrystalReference?.(overlayOpts.showCrystalReference);
        $c.studioAppliedAppearanceJson = JSON.stringify($c.activeSceneAppearance);
        if ($c.activeDockingResult) {
          $c.studioLoadedPoseKey = `${$c.activeDockingResult.run_id ?? 0}:${$c.activeBatchLigandId ?? 'native'}:${$c.activePose.pose_id}:${overlayOpts.isRedock ? 1 : 0}`;
        }
      } else {
        $c.studioLoadedPoseKey = null;
      }
    }
    updateMolstarPill();
    $c.notifyBlenderStudioStale();
    bumpUiRevision();
    return $c.showCrystalOverlay;
  }

  function updateMolstarPill() {
    if (!$c.molstarInitialized) return;
    const stats = $c.molstar.getStats();
    const fps = stats?.fps ? `${Math.round(stats.fps)} FPS` : 'Live WebGL2';
    if ($c.molstarShowingMd && $c.mdSession) {
      const total = Number($c.mdSession.frame_count ?? 0);
      const idx = total > 0 ? Math.min(total, $c.mdFrameIndex + 1) : 0;
      $c.ui.setMolstarPill(`${$c.mdSession.title || $c.mdSession.session_id} · MD · ${fps} · Frame ${idx}/${total}`);
      return;
    }
    const rmsdStr =
      $c.activePose?.crystal_rmsd_angstrom != null &&
      Number.isFinite(Number($c.activePose.crystal_rmsd_angstrom))
        ? ` · RMSD ${Number($c.activePose.crystal_rmsd_angstrom).toFixed(2)} Å`
        : '';
    const scoreSummary = $c.formatPoseScoreSummary($c.activePose, $c.activeDockingResult);
    const hasCrystalLigand = Number($c.activeReceptorPrep?.ligand_atoms || 0) > 0;
    const poseStr = $c.resolveMolstarPosePillLabel({
      activePose: $c.activePose,
      scoreSummary,
      rmsdStr,
      activeBatchRowFailed: $c.activeBatchRowFailed,
      hasCrystalLigand,
    });
    const boxStr =
      $c.activeTab === 'docking'
        ? $c.activeGridBox.visible
          ? ' · Grid Box ON'
          : ' · Grid Box OFF'
        : ` · ${$c.activeInteractions.length} contacts`;
    $c.ui.setMolstarPill(`${$c.activeComplex} · Mol* · ${fps} · ${poseStr}${boxStr}`);
  }

  function openMolstarContextMenu({ info = null, clientX = 0, clientY = 0 } = {}) {
    const ro = $c.normalizeResidueOverrides($c.activeSceneAppearance?.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const sticksSet = new Set(ro.sticks);
    const pinnedSet = new Set($c.activeResidueLabelConfig?.pinnedKeys || []);

    if (info && info.source === 'receptor' && info.chain != null && Number.isFinite(Number(info.resSeq))) {
      const chain = String(info.chain).trim() || 'A';
      const resSeq = Number(info.resSeq);
      const resKey = $c.normalizeResidueKey(`${chain}:${resSeq}`) || `${chain}:${resSeq}`;
      const label = `${chain}:${info.resName || 'RES'}${resSeq}`;
      const isSelected = $c.activeSelectedResidues.includes(resKey);
      const actionKeys = isSelected && $c.activeSelectedResidues.length > 1 ? [...$c.activeSelectedResidues] : [resKey];
      const allSticks = actionKeys.every((k) => sticksSet.has(k));
      const allHidden = actionKeys.every((k) => hiddenSet.has(k));
      const allPinned = actionKeys.every((k) => pinnedSet.has(k));
      const multiSuffix = actionKeys.length > 1 ? ` (${actionKeys.length})` : '';

      const items = [
        {
          label: `Focus ${label}`,
          shortcut: 'Dbl-Click',
          onClick: () => $c.focusResidue(chain, resSeq),
        },
        {
          label: isSelected ? `Deselect ${label}` : `Select ${label}`,
          shortcut: 'Ctrl+Click',
          checked: isSelected,
          onClick: () => {
            $c.ui.setActiveSequenceResidue(chain, resSeq, {
              hovered: false,
              modifiers: { ctrl: true, shift: false },
              fromViewer: true,
            });
          },
        },
        { separator: true },
        {
          label: `${allSticks ? 'Hide Sticks' : 'Show Sticks'}${multiSuffix}`,
          shortcut: 'S',
          checked: allSticks,
          onClick: () =>
            $c.ui.applyResidueOverrideAction?.({
              type: allSticks ? 'sticks-off' : 'sticks-on',
              keys: actionKeys,
            }),
        },
        {
          label: `${allPinned ? 'Unpin 3D Label' : 'Pin 3D Label'}${multiSuffix}`,
          shortcut: 'P',
          checked: allPinned,
          onClick: () => $c.ui.togglePinResidueLabels?.(actionKeys),
        },
        {
          label: `${allHidden ? 'Show Residue' : 'Hide Residue'}${multiSuffix}`,
          shortcut: 'H',
          onClick: () =>
            $c.ui.applyResidueOverrideAction?.({
              type: allHidden ? 'show' : 'hide',
              keys: actionKeys,
            }),
        },
        {
          label: `Isolate${multiSuffix} (+Ligand)`,
          onClick: () => $c.ui.applyResidueOverrideAction?.({ type: 'isolate', keys: actionKeys }),
        },
      ];
      if (info.atomName && Array.isArray(info.coords)) {
        const pickedAtomPayload = {
          source: info.source,
          chain,
          resSeq,
          resName: info.resName,
          atomName: info.atomName,
          elem: info.elem,
          coords: info.coords,
          atomIndex: info.atomIndex ?? null,
        };
        items.push({ separator: true });
        items.push({
          label: `Measure Distance (2pt) from ${info.atomName}`,
          onClick: () => {
            $c.setMeasurementMode($c.MeasurementKind.Distance);
            void $c.handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        items.push({
          label: `Measure Angle (3pt) from ${info.atomName}`,
          onClick: () => {
            $c.setMeasurementMode($c.MeasurementKind.Angle);
            void $c.handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        items.push({
          label: `Measure Dihedral (4pt) from ${info.atomName}`,
          onClick: () => {
            $c.setMeasurementMode($c.MeasurementKind.Dihedral);
            void $c.handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
      }
      $c.ui.showViewerContextMenu?.({
        title: label,
        subtitle: info.atomName ? `Atom ${info.atomName}` : 'Residue',
        clientX,
        clientY,
        items,
      });
      return;
    }

    if (info && (info.source === 'ligand' || info.source === 'crystal-ligand')) {
      const chain = String(info.chain || 'A').trim() || 'A';
      const resSeq = Number.isFinite(Number(info.resSeq)) ? Number(info.resSeq) : 1;
      const ligKey = $c.normalizeResidueKey(`${chain}:${resSeq}`) || `${chain}:${resSeq}`;
      const ligTitle = `${chain}:${info.resName || 'LIG'}${resSeq}`;
      const isSelected = $c.activeSelectedResidues.includes(ligKey);
      const actionKeys = isSelected && $c.activeSelectedResidues.length > 1 ? [...$c.activeSelectedResidues] : [ligKey];
      const allHidden = actionKeys.every((k) => hiddenSet.has(k));
      const allPinned = actionKeys.every((k) => pinnedSet.has(k));
      const multiSuffix = actionKeys.length > 1 ? ` (${actionKeys.length})` : '';

      const ligItems = [
        {
          label: 'Focus Ligand',
          shortcut: 'Dbl-Click · L',
          onClick: () => $c.focusLigand(),
        },
        {
          label: isSelected ? `Deselect ${ligTitle}` : `Select ${ligTitle}`,
          shortcut: 'Ctrl+Click',
          checked: isSelected,
          onClick: () => {
            $c.ui.setActiveSequenceResidue(chain, resSeq, {
              hovered: false,
              modifiers: { ctrl: true, shift: false },
              fromViewer: true,
            });
          },
        },
        { separator: true },
        {
          label: `${allPinned ? 'Unpin 3D Label' : 'Pin 3D Label'}${multiSuffix}`,
          shortcut: 'P',
          checked: allPinned,
          onClick: () => $c.ui.togglePinResidueLabels?.(actionKeys),
        },
        {
          label: `${allHidden ? 'Show Ligand' : 'Hide Ligand'}${multiSuffix}`,
          shortcut: 'H',
          onClick: () =>
            $c.ui.applyResidueOverrideAction?.({
              type: allHidden ? 'show' : 'hide',
              keys: actionKeys,
            }),
        },
        { separator: true },
        {
          label: 'Select Pocket 5 Å',
          onClick: () => $c.ui.triggerQuickSelect?.('pocket'),
        },
        {
          label: 'Select Contacts',
          onClick: () => $c.ui.triggerQuickSelect?.('contacts'),
        },
        {
          label: 'Auto Pocket Slab',
          onClick: () => $c.autoFitPocketSlab(),
        },
        {
          label: 'Full Complex View',
          shortcut: 'R',
          onClick: () => $c.molstar.resetCamera?.(),
        },
      ];
      if (info.atomName && Array.isArray(info.coords)) {
        const pickedAtomPayload = {
          source: info.source,
          chain,
          resSeq,
          resName: info.resName,
          atomName: info.atomName,
          elem: info.elem,
          coords: info.coords,
          atomIndex: info.atomIndex ?? null,
        };
        ligItems.push({ separator: true });
        ligItems.push({
          label: `Measure Distance (2pt) from ${info.atomName}`,
          onClick: () => {
            $c.setMeasurementMode($c.MeasurementKind.Distance);
            void $c.handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        ligItems.push({
          label: `Measure Angle (3pt) from ${info.atomName}`,
          onClick: () => {
            $c.setMeasurementMode($c.MeasurementKind.Angle);
            void $c.handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        ligItems.push({
          label: `Measure Dihedral (4pt) from ${info.atomName}`,
          onClick: () => {
            $c.setMeasurementMode($c.MeasurementKind.Dihedral);
            void $c.handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
      }
      $c.ui.showViewerContextMenu?.({
        title: ligTitle,
        subtitle: info.source === 'crystal-ligand' ? 'Crystal Reference' : (info.atomName ? `Ligand · ${info.atomName}` : 'Ligand'),
        clientX,
        clientY,
        items: ligItems,
      });
      return;
    }

    if (info && info.source === 'metal' && info.chain != null && Number.isFinite(Number(info.resSeq))) {
      const chain = String(info.chain).trim() || 'A';
      const resSeq = Number(info.resSeq);
      const ionKey = $c.normalizeResidueKey(`${chain}:${resSeq}`) || `${chain}:${resSeq}`;
      const ionTitle = `${chain}:${info.resName || 'ION'}${resSeq}`;
      const isSelected = $c.activeSelectedResidues.includes(ionKey);
      const actionKeys = isSelected && $c.activeSelectedResidues.length > 1 ? [...$c.activeSelectedResidues] : [ionKey];
      const allHidden = actionKeys.every((k) => hiddenSet.has(k));
      const allPinned = actionKeys.every((k) => pinnedSet.has(k));
      const multiSuffix = actionKeys.length > 1 ? ` (${actionKeys.length})` : '';

      const ionItems = [
        {
          label: `Focus ${ionTitle}`,
          shortcut: 'Dbl-Click',
          onClick: () => (Array.isArray(info.coords) ? $c.molstar.focusAtoms?.([info.coords]) : $c.focusResidue(chain, resSeq)),
        },
        {
          label: isSelected ? `Deselect ${ionTitle}` : `Select ${ionTitle}`,
          shortcut: 'Ctrl+Click',
          checked: isSelected,
          onClick: () => {
            $c.ui.setActiveSequenceResidue(chain, resSeq, {
              hovered: false,
              modifiers: { ctrl: true, shift: false },
              fromViewer: true,
            });
          },
        },
        { separator: true },
        {
          label: `${allPinned ? 'Unpin 3D Label' : 'Pin 3D Label'}${multiSuffix}`,
          shortcut: 'P',
          checked: allPinned,
          onClick: () => $c.ui.togglePinResidueLabels?.(actionKeys),
        },
        {
          label: `${allHidden ? 'Show Ion' : 'Hide Ion'}${multiSuffix}`,
          shortcut: 'H',
          onClick: () =>
            $c.ui.applyResidueOverrideAction?.({
              type: allHidden ? 'show' : 'hide',
              keys: actionKeys,
            }),
        },
      ];
      if (info.atomName && Array.isArray(info.coords)) {
        const pickedAtomPayload = {
          source: info.source,
          chain,
          resSeq,
          resName: info.resName,
          atomName: info.atomName,
          elem: info.elem,
          coords: info.coords,
          atomIndex: info.atomIndex ?? null,
        };
        ionItems.push({ separator: true });
        ionItems.push({
          label: `Measure Distance (2pt) from ${info.atomName}`,
          onClick: () => {
            $c.setMeasurementMode($c.MeasurementKind.Distance);
            void $c.handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        ionItems.push({
          label: `Measure Angle (3pt) from ${info.atomName}`,
          onClick: () => {
            $c.setMeasurementMode($c.MeasurementKind.Angle);
            void $c.handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
        ionItems.push({
          label: `Measure Dihedral (4pt) from ${info.atomName}`,
          onClick: () => {
            $c.setMeasurementMode($c.MeasurementKind.Dihedral);
            void $c.handlePickAtomFrom3D(pickedAtomPayload);
          },
        });
      }
      $c.ui.showViewerContextMenu?.({
        title: ionTitle,
        subtitle: info.atomName ? `Metal / Ion · ${info.atomName}` : 'Metal / Ion',
        clientX,
        clientY,
        items: ionItems,
      });
      return;
    }

    const hasSel = $c.activeSelectedResidues.length > 0;
    const hiddenCount = ro.hidden.length;
    $c.ui.showViewerContextMenu?.({
      title: $c.activeComplex || '3D Viewport',
      subtitle: 'Quick Actions',
      clientX,
      clientY,
      items: [
        {
          label: 'Full Complex View',
          shortcut: 'Dbl-Click · R',
          onClick: () => $c.molstar.resetCamera?.(),
        },
        {
          label: 'Focus Ligand',
          shortcut: 'L',
          onClick: () => $c.focusLigand(),
        },
        {
          label: hasSel ? `Focus Selected (${$c.activeSelectedResidues.length})` : 'Focus Selected',
          shortcut: 'F',
          disabled: !hasSel,
          onClick: () => $c.molstar.focusResidues?.($c.activeSelectedResidues),
        },
        { separator: true },
        {
          label: `Show All Hidden (${hiddenCount})`,
          disabled: hiddenCount === 0,
          onClick: () => $c.ui.applyResidueOverrideAction?.({ type: 'show-all' }),
        },
        {
          label: 'Clear Selection',
          shortcut: 'Esc',
          disabled: !hasSel,
          onClick: () => $c.ui.triggerQuickSelect?.('clear'),
        },
      ],
    });
  }

  async function ensureMolstar() {
    if ($c.molstarInitialized) return;
    await $c.molstar.init($c.ui.molstarHost);
    $c.molstarInitialized = true;
    $c.molstar.setCallbacks?.({
      onHoverResidue: (info) => {
        if (!info || info.chain == null || info.resSeq == null) {
          $c.ui.setActiveSequenceResidue(null, null, { hovered: true });
          return;
        }
        $c.ui.setActiveSequenceResidue(info.chain, info.resSeq, { hovered: true });
      },
      onClickResidue: () => {
        // Plain single left-click is passive inspect only (never moves camera or alters selection).
        $c.ui.hideViewerContextMenu?.();
      },
      onSelectResidue: (info) => {
        if (!info || info.chain == null || info.resSeq == null) return;
        $c.ui.hideViewerContextMenu?.();
        $c.ui.setActiveSequenceResidue(info.chain, info.resSeq, {
          hovered: false,
          modifiers: info.modifiers || { ctrl: true, shift: false },
          fromViewer: true,
        });
      },
      onBoxSelectResidues: ({ selectedKeys } = {}) => {
        $c.ui.hideViewerContextMenu?.();
        if (!Array.isArray(selectedKeys)) return;
        $c.ui.setSelectedResidues?.(selectedKeys, { emit: true, scrollSelected: true });
      },
      onClearSelection: () => {
        $c.ui.hideViewerContextMenu?.();
        if ($c.activeSelectedResidues.length > 0) {
          $c.ui.triggerQuickSelect?.('clear');
        }
      },
      onDoubleClickResidue: (info) => {
        if (!info || info.chain == null || info.resSeq == null) return;
        $c.ui.hideViewerContextMenu?.();
        $c.activeSelectedResidue = {
          chain: String(info.chain || 'A'),
          res_seq: Number(info.resSeq),
          res_name: info.resName || null,
          atom_name: info.atomName || null,
          source: '3d_double_click',
        };
        pushAiHumanEvent('focus_residue', { ...$c.activeSelectedResidue });
      },
      onDoubleClickLigand: () => {
        $c.ui.hideViewerContextMenu?.();
      },
      onDoubleClickEmpty: () => {
        $c.ui.hideViewerContextMenu?.();
      },
      onContextMenu: (ctx) => openMolstarContextMenu(ctx),
      onDismissContextMenu: () => $c.ui.hideViewerContextMenu?.(),
      onPickAtom: (atomInfo) => $c.handlePickAtomFrom3D(atomInfo),
      onCameraChanged: () => {
        if ($c.ui.getSideViewVisible?.('molstar')) {
          $c.refreshSideViewProfiles('molstar');
        }
      },
      onViewOpticsSync: (nextVo) => {
        void $c.applyViewOptics(nextVo, { replace: true, fromEngine: 'molstar' });
      },
    });
    $c.molstar.setMeasurementMode?.($c.activeMeasurementMode);
    if ($c.activeMeasurements.length > 0) {
      $c.molstar.setMeasurements?.($c.activeMeasurements);
    }
    $c.molstar.setResidueLabels?.($c.activeResidueLabels, $c.activeResidueLabelConfig);
    $c.molstar.applySceneAppearance?.($c.activeSceneAppearance);
    if ($c.activeSelectedResidues.length > 0) {
      $c.molstar.setSelectedResidues?.($c.activeSelectedResidues);
    }
    if ($c.ui.getSideViewVisible?.('molstar')) {
      $c.refreshSideViewProfiles('molstar');
    }
    if (!$c.molstarPillTimer) {
      $c.molstarPillTimer = setInterval(() => {
        if ($c.activeTab === 'docking' || $c.activeTab === 'analyze') {
          updateMolstarPill();
        }
      }, 1000);
    }
  }
  return { formatError, reportError, clearDeviceLossErrorIfCurrent, performSingleFlightStudioRecovery, captureCurrentCameraSnapshot, collectWorkbenchUiState, sendAiRelayMsg, pushAiUiState, pushAiHumanEvent, bumpUiRevision, syncInAppUiRelay, disconnectAiBridgeWs, handleAiServerCommand, connectAiBridgeWs, toggleAiBridge, isRedockingPose, getPoseOverlayOptions, setCrystalOverlayVisible, updateMolstarPill, openMolstarContextMenu, ensureMolstar };
}
