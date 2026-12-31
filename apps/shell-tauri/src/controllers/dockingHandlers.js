// SPDX-License-Identifier: Apache-2.0
// Docking, Batch Screening, Multi-Protein Matrix campaigns, Rescoring, and Tab 5 Affinity handlers.

export function createDockingHandlers($c) {
  async function getApexCitations(req = {}) {
    try {
      $c.ui.clearError();
      const resp = await $c.bridge.getApexCitations(req);
      $c.ui.setApexDiagnostic(`Citations${resp?.mode ? ` (${resp.mode})` : ''}`, resp?.text || '');
      return resp;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function getApexLicenses(req = {}) {
    try {
      $c.ui.clearError();
      const resp = await $c.bridge.getApexLicenses(req);
      $c.ui.setApexDiagnostic('Third-Party Licenses (kite licenses)', resp?.text || '');
      return resp;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function runApexScore(req = {}) {
    try {
      $c.ui.clearError();
      const report = await $c.bridge.runApexScore({
        complex_id: req.complex_id ?? $c.activeComplex,
        ...req,
      });
      $c.ui.setApexScoreResult(report);
      return report;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function runApexTypeRaw(req = {}) {
    try {
      $c.ui.clearError();
      const report = await $c.bridge.runApexTypeRaw({
        complex_id: req.complex_id ?? $c.activeComplex,
        ...req,
      });
      $c.ui.setApexTypeRawResult(report);
      return report;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function runApexVerifyScores(req = {}) {
    try {
      $c.ui.clearError();
      const report = await $c.bridge.runApexVerifyScores(req);
      $c.ui.setApexVerifyResult(report);
      return report;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function resolveLigandTopology(ligandId) {
    if (!ligandId) return null;
    let libItem = $c.ligandLibrary.find((l) => l.ligand_id === ligandId);
    if (!libItem || !Array.isArray(libItem.atoms) || libItem.atoms.length === 0) {
      const refreshed = await $c.refreshLigandLibrary().catch(() => []);
      libItem = refreshed.find((l) => l.ligand_id === ligandId) || libItem;
    }
    return libItem && Array.isArray(libItem.atoms) && libItem.atoms.length > 0
      ? { atoms: libItem.atoms, bonds: Array.isArray(libItem.bonds) ? libItem.bonds : [] }
      : null;
  }

  async function applyCompletedDockingResult(
    result,
    { dockedLigIdOverride = null, preserveRescoreGuard = false, fromProjectLoad = false } = {}
  ) {
    const dockedLigId = result?.ligand_id || dockedLigIdOverride || null;
    $c.activeBatchRowFailed = null;
    $c.syncAnalyzeLigandTargetGuard();
    $c.batchSelectGuard.invalidate();
    if (dockedLigId) {
      $c.activeBatchLigandId = dockedLigId;
      $c.activeBatchLigandTopology = await resolveLigandTopology(dockedLigId);
    } else {
      $c.activeBatchLigandId = null;
      $c.activeBatchLigandTopology = null;
    }

    $c.activeDockingResult = result;
    // Prevent a leftover ILLUSTRATIVE tutorial showcase batch from sticking onto a genuine live docking run
    if (!fromProjectLoad) {
      if (
        !result?.provenance_tier &&
        $c.activeBatchReport &&
        (String($c.activeBatchReport.provenance_tier || '').toUpperCase() === 'ILLUSTRATIVE' ||
          String($c.activeBatchReport.engine_mode || '').toLowerCase().startsWith('showcase:'))
      ) {
        $c.activeBatchReport = null;
        $c.activeBatchId = null;
        $c.ui.setBatchReport?.(null);
      }
      if (!result?.provenance_tier) {
        $c.restoredProjectProvenanceTier = null;
      }
    }
    if (!preserveRescoreGuard) {
      $c.invalidateRescoreGuard();
    }
    $c.invalidatePoseCompareGuard();
    $c.activePoseComparisonReport = null;
    $c.ui.setPoseComparisonReport?.(null);
    if (Array.isArray(result?.ligand_centroid) && result.ligand_centroid.length === 3) {
      $c.activeLigandCentroid = result.ligand_centroid;
    }
    const firstPose = result?.poses?.[0] ?? null;
    $c.activePose = firstPose;
    $c.invalidateWorkContext('pose');
    $c.studioLoadedPoseKey = null;
    $c.activeAnalyzeLigandTarget = 'pose';
    $c.ui.setAnalyzeLigandTarget?.('pose');
    if ($c.isRedockingPose(firstPose, result)) {
      $c.showCrystalOverlay = true;
      const patch = {
        ...$c.activeSceneAppearance,
        components: {
          ...$c.activeSceneAppearance.components,
          crystalLigand: {
            ...$c.activeSceneAppearance.components?.crystalLigand,
            visible: true,
          },
          ligand: { ...$c.activeSceneAppearance.components?.ligand },
        },
      };
      if (!$c.ligandStyleManuallyChosen && $c.activeSceneAppearance.ligandStyle === 'ball-and-stick') {
        $c.ligandStyleAutoRedock = true;
        patch.ligandStyle = 'sticks';
      }
      if (
        !$c.ligandColorManuallyChosen &&
        String($c.activeSceneAppearance.components?.ligand?.color || '').toLowerCase() === '#d97706'
      ) {
        $c.ligandColorAutoRedock = true;
        patch.components.ligand.color = '#10b981';
      }
      await $c.updateSceneAppearance(patch, { fromAutoRedock: true });
    }
    $c.ui.setCrystalOverlayVisible?.($c.showCrystalOverlay);
    $c.ui.setDockingResult(result, firstPose?.pose_id ?? null);

    if (firstPose) {
      const overlayOpts = $c.getPoseOverlayOptions(firstPose, result);
      if ($c.molstarInitialized) {
        await $c.molstar.applyPoseCoords(
          firstPose.coords_centered,
          $c.activeLigandCentroid,
          $c.activeBatchLigandTopology,
          overlayOpts
        );
        if ($c.activeSceneAppearance.ligandStyle === 'surface') {
          void $c.refreshLigandSurfaceMesh();
        }
      }
      if ($c.studioInitialized && $c.activeTab === 'studio') {
        await $c.engine.setLigandPoseStatic(firstPose.coords_centered, firstPose.affinity_kcal, {
          runId: result?.run_id ?? 1,
          poseId: firstPose.pose_id,
          ligandId: $c.activeBatchLigandId,
          checksumOk: true,
          ligandTopology: $c.activeBatchLigandTopology,
          isRedock: overlayOpts.isRedock,
          showCrystalReference: overlayOpts.showCrystalReference,
          crystalRmsd: overlayOpts.crystalRmsd,
        });
        $c.studioLoadedPoseKey = `${result?.run_id ?? 0}:${$c.activeBatchLigandId ?? 'native'}:${firstPose.pose_id}:${overlayOpts.isRedock ? 1 : 0}`;
      }
      await Promise.all([
        $c.refreshInteractions(firstPose.coords_centered, $c.activeBatchLigandId),
        $c.refreshSequence(firstPose.coords_centered, $c.activeBatchLigandId).catch(() => null),
        $c.refreshDiagram2d(firstPose.coords_centered, $c.activeBatchLigandId).catch(() => null),
      ]);
    }
    $c.updateMolstarPill();
    $c.notifyBlenderStudioStale();
    void $c.refreshProjectAudit();
    return result;
  }

  function resolveEffectiveDockingSpec(opts = {}) {
    const baseSpec = $c.ui.getDockingSpec();
    const rawGridBox = opts.grid_box || opts.gridBox || baseSpec.grid_box;
    const explicitLigand = opts.ligand_id !== undefined || opts.ligandId !== undefined;
    let effectiveLigandId =
      opts.ligand_id !== undefined
        ? opts.ligand_id
        : opts.ligandId !== undefined
          ? opts.ligandId
          : baseSpec.ligand_id;
    const receptorIsApo =
      $c.activeReceptorPrep && Number($c.activeReceptorPrep.ligand_atoms || 0) === 0;
    if (!explicitLigand && !effectiveLigandId && receptorIsApo) {
      const selectedIds = $c.ui.getSelectedLigandIds?.() || [];
      if (selectedIds.length === 1) {
        effectiveLigandId = selectedIds[0];
      } else if (selectedIds.length === 0 && $c.ligandLibrary.length > 0) {
        effectiveLigandId = $c.ligandLibrary[0].ligand_id;
      }
    }
    const mergedInput = {
      ...baseSpec,
      ...opts,
      complex_id: opts.complex_id ?? opts.complexId ?? $c.activeComplex,
      ligand_id: effectiveLigandId,
      pipeline: opts.pipeline ?? baseSpec.pipeline,
      grid_box: {
        center: rawGridBox.center,
        size: rawGridBox.size,
        padding_angstrom:
          rawGridBox.padding_angstrom ?? rawGridBox.paddingAngstrom ?? 4.0,
      },
      num_modes: opts.num_modes ?? opts.numModes ?? baseSpec.num_modes,
      export_all_poses: opts.export_all_poses ?? opts.exportAllPoses ?? baseSpec.export_all_poses,
      exhaustiveness: opts.exhaustiveness ?? baseSpec.exhaustiveness,
      seed: opts.seed ?? baseSpec.seed,
      search: opts.search ? { ...baseSpec.search, ...opts.search } : baseSpec.search,
      scoring: opts.scoring ? { ...baseSpec.scoring, ...opts.scoring } : baseSpec.scoring,
      runtime: opts.runtime ? { ...baseSpec.runtime, ...opts.runtime } : baseSpec.runtime,
      prep: opts.prep
        ? {
            ...baseSpec.prep,
            ...opts.prep,
            flexible_side_chains:
              opts.prep.flexible_side_chains || opts.prep.flexibleSideChains
                ? {
                    ...baseSpec.prep.flexible_side_chains,
                    ...(opts.prep.flexible_side_chains || opts.prep.flexibleSideChains),
                  }
                : baseSpec.prep.flexible_side_chains,
            ligand: opts.prep.ligand
              ? { ...baseSpec.prep.ligand, ...opts.prep.ligand }
              : baseSpec.prep.ligand,
          }
        : baseSpec.prep,
      prepared_inputs: opts.prepared_inputs
        ? { ...baseSpec.prepared_inputs, ...opts.prepared_inputs }
        : opts.preparedInputs
          ? { ...baseSpec.prepared_inputs, ...opts.preparedInputs }
          : baseSpec.prepared_inputs,
      execution: opts.execution
        ? { ...baseSpec.execution, ...opts.execution }
        : opts.kite_bin_path !== undefined ||
            opts.kiteBinPath !== undefined ||
            opts.vina_bin_path !== undefined ||
            opts.vinaBinPath !== undefined
          ? {
              ...baseSpec.execution,
              kite_bin_path: opts.kite_bin_path ?? opts.kiteBinPath ?? baseSpec.execution.kite_bin_path,
              vina_bin_path: opts.vina_bin_path ?? opts.vinaBinPath ?? baseSpec.execution.vina_bin_path,
            }
          : baseSpec.execution,
    };
    return $c.normalizeDockingSpec(mergedInput);
  }

  function snapshotDockingJobFingerprint(spec) {
    return $c.computeDockingJobFingerprint(spec, {
      projectEpoch: $c.projectEpoch,
      complexEpoch: $c.complexEpoch,
      complexId: $c.activeComplex,
      receptorRevision: $c.getCurrentReceptorRevision(),
      workflowMode: $c.ui.getDockWorkflowMode?.() || 'single',
      ligandRevision: $c.getCurrentLigandRevision(spec?.ligand_id || null),
      selectedLigandIds: $c.ui.getSelectedLigandIds?.() || [],
    });
  }

  async function runDocking(opts = {}) {
    const targetComplex = opts.complex_id ?? opts.complexId ?? $c.activeComplex;
    if (!targetComplex) {
      $c.reportError(new Error('Please open a receptor structure (.pdb / .cif) first.'));
      return null;
    }
    const releaseDockBusy = $c.beginBusyOp?.('docking') || (() => {});
    try {
      $c.ui.clearError();
      $c.invalidatePendingStereoConfirm('starting new docking run', { showNotice: false });
      $c.ui.clearStereoConfirmPrompt?.();
      $c.ui.setDockingBusy(true);
      const baseSpec = $c.ui.getDockingSpec();
      const explicitLigand = opts.ligand_id !== undefined || opts.ligandId !== undefined;
      const effectiveLigandHint =
        opts.ligand_id !== undefined
          ? opts.ligand_id
          : opts.ligandId !== undefined
            ? opts.ligandId
            : baseSpec.ligand_id;
      const receptorIsApo =
        $c.activeReceptorPrep && Number($c.activeReceptorPrep.ligand_atoms || 0) === 0;
      if (!explicitLigand && !effectiveLigandHint && receptorIsApo) {
        const selectedIds = $c.ui.getSelectedLigandIds?.() || [];
        if (selectedIds.length > 1) {
          releaseDockBusy();
          $c.ui.setDockingBusy(false);
          return await runBatchDocking({ ...opts, ligand_ids: selectedIds });
        }
      }
      const spec = resolveEffectiveDockingSpec(opts);
      const startFingerprint = snapshotDockingJobFingerprint(spec);
      const startStereoEpoch = $c.stereoConfirmCtrl.getEpoch();
      const dockCtx = $c.snapshotWorkContext();
      const dockRev = $c.dockingGuard.next();
      $c.invalidateRescoreGuard();
      $c.invalidatePoseCompareGuard();
      try {
        const result = await $c.bridge.runDockingJob(spec, {
          onProgress: (evt) => {
            if ($c.dockingGuard.isCurrent(dockRev) && $c.isWorkContextCurrent(dockCtx, 'complex')) {
              $c.ui.setDockingProgress?.(evt);
            }
          },
        });
        if (!$c.dockingGuard.isCurrent(dockRev) || !$c.isWorkContextCurrent(dockCtx, 'complex')) {
          return result;
        }
        return await applyCompletedDockingResult(result, {
          dockedLigIdOverride: spec.ligand_id || null,
        });
      } catch (dockErr) {
        if ($c.dockingGuard.isCurrent(dockRev) && $c.isWorkContextCurrent(dockCtx, 'complex')) {
          const errCode = dockErr?.code || dockErr?.error?.code || '';
          const errMsg = dockErr?.message || String(dockErr);
          if (errCode === 'CANCELLED' || errCode === 'BATCH_CANCELLED' || /cancelled/i.test(errMsg)) {
            return null;
          }
          $c.reportError(dockErr);
          if (
            errCode === 'STEREO_DEFINING_H_LOSS' ||
            errMsg.includes('STEREO_DEFINING_H_LOSS')
          ) {
            // KS-90: Never arm a delayed stereo prompt if any docking setting already changed while failing!
            const curLiveSpec = resolveEffectiveDockingSpec({});
            const curLiveFp = snapshotDockingJobFingerprint(curLiveSpec);
            const unchangedSinceStart =
              $c.stereoConfirmCtrl.getEpoch() === startStereoEpoch &&
              curLiveFp === startFingerprint;
            if (unchangedSinceStart) {
              const armed = $c.stereoConfirmCtrl.arm({
                jobFingerprint: startFingerprint,
                dockRev,
                label: `${spec.complex_id}:${spec.ligand_id || 'crystal'}:${spec.pipeline}`,
                message: errMsg,
              });
              $c.ui.showStereoConfirmPrompt?.(errMsg, {
                onCancel: () => {
                  $c.stereoConfirmCtrl.invalidate('cancelled by user');
                  $c.ui.clearStereoConfirmPrompt?.();
                },
                onConfirm: () => {
                  // KS-90: Always re-evaluate the CURRENT live docking setup (never replay stale captured opts!)
                  const liveSpecAtConfirm = resolveEffectiveDockingSpec({});
                  const liveFpAtConfirm = snapshotDockingJobFingerprint(liveSpecAtConfirm);
                  const verdict = $c.stereoConfirmCtrl.tryConsume({
                    token: armed.token,
                    currentFingerprint: liveFpAtConfirm,
                    isContextValid: () =>
                      $c.dockingGuard.isCurrent(dockRev) &&
                      $c.isWorkContextCurrent(dockCtx, 'complex'),
                  });
                  if (!verdict.ok) {
                    $c.ui.showStereoInvalidatedNotice?.(verdict.reason);
                    return;
                  }
                  // Strictly single-run opt-in on the verified current job (never modifies UI checkbox).
                  const confirmedSpec = {
                    ...liveSpecAtConfirm,
                    prep: {
                      ...liveSpecAtConfirm.prep,
                      ligand: {
                        ...liveSpecAtConfirm.prep.ligand,
                        strip_explicit_h: true,
                        allow_lossy_stereo_h_strip: true,
                      },
                    },
                  };
                  void runDocking(confirmedSpec).catch(() => {});
                },
              });
            }
          }
        }
        dockErr._kiteHandled = true;
        throw dockErr;
      } finally {
        releaseDockBusy();
        if ($c.dockingGuard.isCurrent(dockRev) && $c.isWorkContextCurrent(dockCtx, 'complex')) {
          $c.ui.setDockingBusy(false);
        }
      }
    } catch (err) {
      releaseDockBusy();
      if (!err?._kiteHandled) {
        $c.reportError(err);
        $c.ui.setDockingBusy(false);
      }
      throw err;
    }
  }

  async function selectBatchLigand(row) {
    const rowRev = $c.batchSelectGuard.next();
    try {
      $c.ui.clearError();
      if (!row) return null;
      $c.invalidatePendingStereoConfirm('selected batch ligand row', { showNotice: false });
      $c.invalidateWorkContext('ligand');
      $c.invalidateRescoreGuard();
      $c.invalidatePoseCompareGuard();
      $c.interactionsGuard.invalidate();
      $c.sequenceGuard.invalidate();
      $c.diagram2dGuard.invalidate();

      const centroid =
        Array.isArray($c.activeBatchReport?.ligand_centroid) &&
        $c.activeBatchReport.ligand_centroid.length === 3
          ? $c.activeBatchReport.ligand_centroid
          : $c.activeLigandCentroid;
      $c.activeLigandCentroid = centroid;

      const hasPoses = $c.isBatchRowPoseAvailable(row);
      const synthResult = {
        run_id: null,
        batch_id: $c.activeBatchReport?.batch_id ?? null,
        complex_id: $c.activeComplex,
        ligand_id: row.ligand_id,
        engine_mode: $c.activeBatchReport?.engine_mode || 'kite-apex-batch',
        grid_box: $c.activeBatchReport?.grid_box || $c.activeGridBox,
        ligand_centroid: centroid,
        poses: hasPoses ? row.poses : [],
        status: row.status || (hasPoses ? 'completed' : 'failed'),
        error: row.error || null,
        profile: $c.activeBatchReport?.profile,
        scoring_function: $c.activeBatchReport?.scoring_function,
        seed: $c.activeBatchReport?.seed,
        elapsed_ms: row.elapsed_ms,
      };

      $c.activePoseComparisonReport = null;
      $c.ui.setPoseComparisonReport?.(null);
      $c.activeAnalyzeLigandTarget = 'pose';
      $c.ui.setAnalyzeLigandTarget?.('pose');

      if (!hasPoses) {
        // KS-91: Failed or 0-pose batch row — completely clear previous ligand's 3D pose, Studio pose,
        // contacts, 2D diagram, sequence pocket highlights, and derived panels; never leave phantom Crystal Pose.
        const errDetail = $c.formatBatchRowErrorDetail(row);
        $c.activeBatchRowFailed = {
          ligand_id: row.ligand_id,
          ligand_name: row.ligand_name || row.ligand_id,
          status: row.status || 'failed',
          statusLabel: errDetail.statusLabel || 'Failed',
          error: errDetail.message,
        };
        $c.activeBatchLigandId = null;
        $c.activeBatchLigandTopology = null;
        $c.activeDockingResult = synthResult;
        $c.activePose = null;
        $c.activeInteractions = [];
        $c.activeDiagram2dReport = null;
        $c.cachedLigandMeshKey = null;
        $c.cachedLigandMeshChunk = null;
        $c.latestSurfaceMetrics = null;
        $c.latestSurfaceMetricsKey = null;
        $c.surfaceMetricsReqSeq += 1;
        $c.ligandSurfaceReqSeq += 1;
        $c.syncAnalyzeLigandTargetGuard();
        $c.ui.setSelectedBatchLigandId(row.ligand_id);
        $c.ui.setDockingResult(synthResult, null);
        $c.ui.setInteractions([]);
        $c.ui.setDiagram2dReport(null);
        if ($c.molstarInitialized) {
          await $c.molstar.applyPoseCoords(null, null, null, { suppressCrystal: true });
        }
        if (!$c.batchSelectGuard.isCurrent(rowRev)) return null;
        if ($c.studioInitialized) {
          await $c.engine.clearDockedLigandPose?.({ restoreCrystal: false });
          $c.studioLoadedPoseKey = '__cleared_no_pose__';
        } else {
          $c.studioLoadedPoseKey = null;
        }
        if (!$c.batchSelectGuard.isCurrent(rowRev)) return null;
        if (typeof $c.bridge.getComplexSequence === 'function' && $c.activeComplex) {
          const seqRev = $c.sequenceGuard.next();
          const cleanSeq = await $c.bridge
            .getComplexSequence($c.activeComplex, {
              ligandId: null,
              centeredCoords: null,
              ligandTargetMode: 'none',
            })
            .catch(() => null);
          if ($c.batchSelectGuard.isCurrent(rowRev) && $c.sequenceGuard.isCurrent(seqRev)) {
            if (cleanSeq && Array.isArray(cleanSeq.chains)) {
              // Ensure failed batch row displays receptor sequence only, never inherited pocket highlights.
              $c.activeSequenceReport = {
                ...cleanSeq,
                pocket_residues: [],
                chains: cleanSeq.chains.map((ch) => ({
                  ...ch,
                  residues: Array.isArray(ch.residues)
                    ? ch.residues.map((r) => ({ ...r, is_pocket: false, interaction_kinds: [] }))
                    : [],
                })),
              };
            } else {
              $c.activeSequenceReport = cleanSeq || null;
            }
            $c.ui.setSequenceReport($c.activeSequenceReport);
          }
        }
        if (!$c.batchSelectGuard.isCurrent(rowRev)) return null;
        $c.syncResidueLabels();
        $c.updateMolstarPill();
        $c.notifyBlenderStudioStale();
        $c.bumpUiRevision();
        return synthResult;
      }

      const resolvedTopo = await resolveLigandTopology(row.ligand_id);
      if (!$c.batchSelectGuard.isCurrent(rowRev)) return null;

      $c.activeBatchRowFailed = null;
      $c.syncAnalyzeLigandTargetGuard();
      $c.activeBatchLigandId = row.ligand_id;
      $c.activeBatchLigandTopology = resolvedTopo;
      $c.activeDockingResult = synthResult;
      const firstPose = synthResult.poses[0];
      $c.activePose = firstPose;
      $c.studioLoadedPoseKey = null;
      $c.ui.setSelectedBatchLigandId(row.ligand_id);
      $c.ui.setDockingResult(synthResult, firstPose?.pose_id ?? null);

      if ($c.molstarInitialized) {
        await $c.molstar.applyPoseCoords(
          firstPose.coords_centered,
          centroid,
          $c.activeBatchLigandTopology,
          { isRedock: false, isExternalLigand: true, showCrystalReference: false, crystalRmsd: null }
        );
      }
      if (!$c.batchSelectGuard.isCurrent(rowRev)) return null;
      if ($c.studioInitialized && $c.activeTab === 'studio') {
        await $c.ensureStudioReady();
      }
      if (!$c.batchSelectGuard.isCurrent(rowRev)) return null;
      await Promise.all([
        $c.refreshInteractions(firstPose.coords_centered, row.ligand_id),
        $c.refreshSequence(firstPose.coords_centered, row.ligand_id).catch(() => null),
        $c.refreshDiagram2d(firstPose.coords_centered, row.ligand_id).catch(() => null),
      ]);
      if (!$c.batchSelectGuard.isCurrent(rowRev)) return null;
      $c.syncResidueLabels();
      $c.updateMolstarPill();
      $c.notifyBlenderStudioStale();
      $c.bumpUiRevision();
      return synthResult;
    } catch (err) {
      if ($c.batchSelectGuard.isCurrent(rowRev)) {
        $c.reportError(err);
      }
      throw err;
    }
  }

  async function runBatchDocking(opts = {}) {
    const releaseBatchBusy = $c.beginBusyOp?.('batch') || (() => {});
    try {
      $c.ui.clearError();
      $c.invalidatePendingStereoConfirm('starting batch docking', { showNotice: false });
      $c.ui.setBatchBusy(true);
      const baseSpec = $c.ui.getDockingSpec();
      const rawGridBox = opts.grid_box || opts.gridBox || baseSpec.grid_box;
      const ligandIds = opts.ligand_ids ?? opts.ligandIds ?? $c.ui.getSelectedLigandIds();
      const cpCfg = $c.ui.getBatchCheckpointConfig?.() || {};
      const mergedBatch = $c.normalizeBatchDockingSpec({
        ...baseSpec,
        ...cpCfg,
        ...opts,
        complex_id: opts.complex_id ?? opts.complexId ?? $c.activeComplex,
        ligand_ids: ligandIds,
        parallel_jobs:
          opts.parallel_jobs !== undefined
            ? opts.parallel_jobs
            : opts.parallelJobs !== undefined
              ? opts.parallelJobs
              : $c.ui.getBatchParallelJobs?.() ?? null,
        grid_box: {
          center: rawGridBox.center,
          size: rawGridBox.size,
          padding_angstrom:
            rawGridBox.padding_angstrom ?? rawGridBox.paddingAngstrom ?? 4.0,
        },
      });
      const batchCtx = $c.snapshotWorkContext();
      const batchRev = $c.batchGuard.next();
      const report = await $c.bridge.runBatchDocking(mergedBatch, {
        onProgress: (evt) => {
          if (!$c.batchGuard.isCurrent(batchRev) || !$c.isWorkContextCurrent(batchCtx, 'complex')) return;
          if (evt?.batch_id) $c.activeBatchId = evt.batch_id;
          $c.ui.setBatchProgress(evt);
        },
      });
      if (!$c.batchGuard.isCurrent(batchRev) || !$c.isWorkContextCurrent(batchCtx, 'complex')) {
        return report;
      }
      $c.activeBatchReport = report;
      $c.activeBatchId = report.batch_id;
      $c.ui.setBatchReport(report);
      const topResult =
        report.results?.find((r) => $c.isBatchRowPoseAvailable(r)) ||
        report.results?.[0] ||
        null;
      if (topResult) {
        await selectBatchLigand(topResult);
      } else {
        $c.activeBatchRowFailed = null;
        $c.syncAnalyzeLigandTargetGuard();
        $c.activeBatchLigandId = null;
        $c.activeBatchLigandTopology = null;
        $c.activePose = null;
        $c.activeInteractions = [];
        $c.activeDiagram2dReport = null;
        $c.ui.setInteractions([]);
        $c.ui.setDiagram2dReport(null);
        if ($c.molstarInitialized) await $c.molstar.applyPoseCoords(null);
        if ($c.studioInitialized) await $c.engine.clearDockedLigandPose?.({ restoreCrystal: false });
        $c.updateMolstarPill();
      }
      return report;
    } catch (err) {
      $c.reportError(err);
      throw err;
    } finally {
      releaseBatchBusy();
      $c.ui.setBatchBusy(false);
    }
  }

  async function cancelBatchDocking(batchId = $c.activeBatchId) {
    try {
      return await $c.bridge.cancelBatchDocking(batchId);
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function exportBatchResults(format = $c.BatchExportFormat.Csv) {
    try {
      $c.ui.clearError();
      if (!$c.activeBatchId) {
        throw new Error('No batch screening report available to export.');
      }
      const out = await $c.bridge.exportBatchResults($c.activeBatchId, format);
      await $c.downloadBinaryFile(out.filename, out.mimeType, out.bytes);
      return out;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function exportTab5AffinityResults(format = $c.BatchExportFormat.AffinityCsv, target = null) {
    try {
      $c.ui.clearError();
      if (target?.kind === 'batch') {
        const bid = target.batchId || $c.activeBatchId;
        if (!bid) {
          throw new Error('No batch screening report available to export.');
        }
        const out = await $c.bridge.exportBatchResults(bid, format);
        await $c.downloadBinaryFile(out.filename, out.mimeType, out.bytes);
        return out;
      }
      if (target?.kind === 'run') {
        const rid = target.runId ?? $c.activeDockingResult?.run_id;
        if (rid == null) {
          throw new Error('No active docking run available to export.');
        }
        const out = await $c.bridge.exportRunAffinityResults(rid, format);
        await $c.downloadBinaryFile(out.filename, out.mimeType, out.bytes);
        return out;
      }
      if ($c.activeBatchId) {
        const out = await $c.bridge.exportBatchResults($c.activeBatchId, format);
        await $c.downloadBinaryFile(out.filename, out.mimeType, out.bytes);
        return out;
      }
      if ($c.activeDockingResult?.run_id != null) {
        const out = await $c.bridge.exportRunAffinityResults($c.activeDockingResult.run_id, format);
        await $c.downloadBinaryFile(out.filename, out.mimeType, out.bytes);
        return out;
      }
      throw new Error('No active batch report or docking run available to export.');
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  function findBestMultiProteinCell(report) {
    if (!report || !Array.isArray(report.matrix_rows) || !Array.isArray(report.targets)) {
      return null;
    }
    for (const row of report.matrix_rows) {
      const bestCid = row.best_complex_id;
      if (!bestCid) continue;
      const targetReport = report.targets.find((t) => t.complex_id === bestCid);
      const ligandResult = targetReport?.results?.find(
        (r) => r.ligand_id === row.ligand_id && r.status === 'completed' && r.poses?.length > 0
      );
      if (targetReport && ligandResult) {
        return {
          matrixId: report.matrix_id,
          complexId: bestCid,
          ligandId: row.ligand_id,
          targetReport,
          ligandResult,
        };
      }
    }
    return null;
  }

  async function editMultiProteinTargetBox(complexId) {
    if (!complexId) return null;
    try {
      $c.ui.clearError();
      if ($c.activeTab !== 'docking') {
        await $c.switchTab('docking');
      }
      if ($c.activeComplex !== complexId) {
        await $c.selectComplex(complexId);
      }
      if (!$c.activeGridBox.visible) {
        await $c.applyGridBox({ ...$c.activeGridBox, visible: true }, { syncMode: false });
      }
      $c.ui.openGridBoxEditor?.();
      return $c.activeGridBox;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function selectMultiProteinCell({ matrixId, complexId, ligandId, targetReport, ligandResult, report } = {}) {
    try {
      $c.ui.clearError();
      if (!complexId || !ligandId) return null;
      const srcReport = report || $c.activeMultiProteinReport;
      const resolvedTarget =
        targetReport ||
        (srcReport?.targets || []).find(
          (t) => String(t?.complex_id || '').toUpperCase() === String(complexId).toUpperCase()
        ) ||
        null;
      const resolvedLigand =
        ligandResult ||
        (resolvedTarget?.results || []).find((r) => r?.ligand_id === ligandId) ||
        null;
      if (!resolvedTarget || !resolvedLigand) return null;
      if ($c.activeComplex !== complexId) {
        await $c.selectComplex(complexId);
      }
      $c.activeBatchReport = {
        batch_id: resolvedTarget.batch_id || matrixId || '',
        complex_id: complexId,
        status: resolvedTarget.status || 'completed',
        engine_mode: srcReport?.engine_mode || 'kite-apex-matrix',
        profile: srcReport?.profile,
        scoring_function: srcReport?.scoring_function,
        seed: srcReport?.seed,
        grid_box: resolvedTarget.grid_box || $c.activeGridBox,
        ligand_centroid:
          Array.isArray(resolvedTarget.ligand_centroid) && resolvedTarget.ligand_centroid.length === 3
            ? resolvedTarget.ligand_centroid
            : $c.activeLigandCentroid,
        total_ligands: resolvedTarget.total_ligands ?? (resolvedTarget.results?.length || 0),
        completed_ligands: resolvedTarget.completed_ligands ?? 0,
        failed_ligands: resolvedTarget.failed_ligands ?? 0,
        elapsed_ms: resolvedTarget.elapsed_ms ?? 0,
        results: Array.isArray(resolvedTarget.results) ? resolvedTarget.results : [],
      };
      $c.activeBatchId = $c.activeBatchReport.batch_id;
      if (resolvedTarget.grid_box) {
        await $c.applyGridBox(
          { ...resolvedTarget.grid_box, visible: $c.activeTab === 'docking' && $c.activeGridBox.visible },
          { boxMode: resolvedTarget.box_source === 'blind' ? 'blind' : 'custom', syncMode: false }
        );
      }
      const res = await selectBatchLigand(resolvedLigand);
      if (srcReport) {
        $c.ui.setMultiProteinReport?.(srcReport, `${complexId}::${ligandId}`);
      }
      return res;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function resolveCampaignDryRun(opts = {}) {
    try {
      const baseSpec = $c.ui.getDockingSpec();
      const rawTargets = Array.isArray(opts.targets)
        ? opts.targets
        : $c.ui.getMultiProteinSelection?.() || [];
      const resolvedTargets = rawTargets.map((t) => {
        const cid = typeof t === 'string' ? t : t.complex_id;
        const mode = typeof t === 'string' ? 'auto' : t.box_mode || 'auto';
        const saved = $c.receptorGridBoxes.get(cid) || null;
        const explicitBox =
          typeof t === 'object' && t.grid_box
            ? t.grid_box
            : mode === 'custom' && saved
              ? {
                  center: [...saved.center],
                  size: [...saved.size],
                  padding_angstrom: saved.padding_angstrom ?? 4.0,
                }
              : null;
        const explicitTargetLigs =
          typeof t === 'object' && Array.isArray(t.ligand_ids) && t.ligand_ids.length > 0
            ? [...t.ligand_ids]
            : null;
        return {
          complex_id: cid,
          box_mode: explicitBox ? 'custom' : mode,
          grid_box: explicitBox,
          padding_angstrom: explicitBox?.padding_angstrom ?? saved?.padding_angstrom ?? 4.0,
          ...(explicitTargetLigs ? { ligand_ids: explicitTargetLigs } : {}),
        };
      });
      const ligandIds = opts.ligand_ids ?? opts.ligandIds ?? $c.ui.getSelectedLigandIds();
      const merged = $c.normalizeMultiProteinBatchSpec({
        ...baseSpec,
        targets: resolvedTargets,
        ligand_ids: ligandIds,
        campaign: opts.campaign ?? null,
      });
      return await $c.bridge.resolveCampaign(merged);
    } catch {
      return null;
    }
  }

  async function runMultiProteinBatchDocking(opts = {}) {
    const releaseMultiBusy = $c.beginBusyOp?.('multi_protein') || (() => {});
    const startResetEpoch = Number($c.workspaceResetEpoch ?? 0);
    try {
      $c.ui.clearError();
      $c.invalidatePendingStereoConfirm('starting multi-protein batch docking', { showNotice: false });
      $c.ui.setMultiProteinBusy?.(true);
      const baseSpec = $c.ui.getDockingSpec();
      const rawTargets = Array.isArray(opts.targets)
        ? opts.targets
        : $c.ui.getMultiProteinSelection?.() || [];
      const resolvedTargets = rawTargets.map((t) => {
        const cid = typeof t === 'string' ? t : t.complex_id;
        const mode = typeof t === 'string' ? 'auto' : t.box_mode || 'auto';
        const saved = $c.receptorGridBoxes.get(cid) || null;
        const explicitBox =
          typeof t === 'object' && t.grid_box
            ? t.grid_box
            : mode === 'custom' && saved
              ? {
                  center: [...saved.center],
                  size: [...saved.size],
                  padding_angstrom: saved.padding_angstrom ?? 4.0,
                }
              : null;
        const explicitTargetLigs =
          typeof t === 'object' && Array.isArray(t.ligand_ids) && t.ligand_ids.length > 0
            ? [...t.ligand_ids]
            : null;
        return {
          complex_id: cid,
          box_mode: explicitBox ? 'custom' : mode,
          grid_box: explicitBox,
          padding_angstrom: explicitBox?.padding_angstrom ?? saved?.padding_angstrom ?? 4.0,
          ...(explicitTargetLigs ? { ligand_ids: explicitTargetLigs } : {}),
        };
      });
      const ligandIds = opts.ligand_ids ?? opts.ligandIds ?? $c.ui.getSelectedLigandIds();
      const cpCfg = $c.ui.getBatchCheckpointConfig?.() || {};
      const merged = $c.normalizeMultiProteinBatchSpec({
        ...baseSpec,
        ...cpCfg,
        ...opts,
        targets: resolvedTargets,
        ligand_ids: ligandIds,
        campaign: opts.campaign ?? null,
        parallel_jobs:
          opts.parallel_jobs !== undefined
            ? opts.parallel_jobs
            : opts.parallelJobs !== undefined
              ? opts.parallelJobs
              : $c.ui.getBatchParallelJobs?.() ?? null,
      });
      const report = await $c.bridge.runMultiProteinBatchDocking(merged, {
        onProgress: (evt) => {
          if (Number($c.workspaceResetEpoch ?? 0) !== startResetEpoch) return;
          if (evt?.matrix_id) $c.activeMultiProteinMatrixId = evt.matrix_id;
          $c.ui.setMultiProteinProgress?.(evt);
        },
      });
      if (Number($c.workspaceResetEpoch ?? 0) !== startResetEpoch) {
        return null;
      }
      $c.activeMultiProteinReport = report;
      $c.activeMultiProteinMatrixId = report.matrix_id;
      for (const t of report.targets || []) {
        if (t?.complex_id && t?.grid_box) {
          $c.receptorGridBoxes.set(t.complex_id, {
            center: [...t.grid_box.center],
            size: [...t.grid_box.size],
            padding_angstrom: Number(t.grid_box.padding_angstrom ?? 4.0),
            box_mode:
              t.box_source === 'blind' || t.box_source === 'blind_fallback'
                ? 'blind'
                : t.box_source === 'custom'
                  ? 'custom'
                  : 'auto',
          });
        }
      }
      $c.ui.setMultiProteinTargetBoxes?.($c.receptorGridBoxes);
      const bestHit = findBestMultiProteinCell(report);
      $c.ui.setMultiProteinReport?.(
        report,
        bestHit ? `${bestHit.complexId}::${bestHit.ligandId}` : null
      );
      if (bestHit) {
        await selectMultiProteinCell(bestHit);
      }
      const autoOutCfg = opts.campaign?.output || opts.output || null;
      if (autoOutCfg?.enabled && (report.completed_pairs || 0) > 0) {
        await exportMultiProteinCampaignBundle({
          matrixId: report.matrix_id,
          report,
          output: autoOutCfg,
          campaign: opts.campaign || report.campaign_snapshot || null,
          pickFolderIfEmpty: false,
        });
      }
      return report;
    } catch (err) {
      $c.reportError(err);
      throw err;
    } finally {
      releaseMultiBusy();
      $c.ui.setMultiProteinBusy?.(false);
    }
  }

  async function cancelMultiProteinBatchDocking(matrixId = $c.activeMultiProteinMatrixId) {
    try {
      return await $c.bridge.cancelBatchDocking(matrixId);
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function exportMultiProteinResults(format = $c.BatchExportFormat.Csv) {
    try {
      $c.ui.clearError();
      if (!$c.activeMultiProteinMatrixId) {
        throw new Error('No multi-protein matrix report available to export.');
      }
      const out = await $c.bridge.exportMultiProteinResults($c.activeMultiProteinMatrixId, format);
      await $c.downloadBinaryFile(out.filename, out.mimeType, out.bytes, {
        filterName: format === $c.BatchExportFormat.Xlsx ? 'Excel Workbook' : 'CSV Spreadsheet',
        extensions: [format === $c.BatchExportFormat.Xlsx ? 'xlsx' : 'csv'],
      });
      return out;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function exportMultiProteinCampaignBundle(opts = {}) {
    const matrixId = opts.matrixId || $c.activeMultiProteinMatrixId;
    const report = opts.report || $c.activeMultiProteinReport;
    if (!matrixId || !report) {
      throw new Error('No completed multi-protein campaign report available to export.');
    }
    const output = $c.normalizeCampaignOutputConfig(
      opts.output || $c.ui.getCampaignOutputConfig?.() || { enabled: true }
    );
    output.enabled = true;

    try {
      $c.ui.clearError();
      if (opts.pickFolderIfEmpty && !output.output_dir) {
        const picked = await $c.bridge.pickCampaignOutputDir();
        if (!picked) return null;
        output.output_dir = picked;
      }

      $c.ui.setCampaignBundleStatus?.({
        text: 'Writing Top-1 PDB complexes, single SDF ligands, tables & scripts...',
        busy: true,
      });

      const bundleReport = await $c.bridge.exportCampaignBundle({
        matrix_id: matrixId,
        output,
        campaign: opts.campaign || report.campaign_snapshot || null,
      });

      let extraFilesWritten = 0;
      const generatedMedia = new Map();
      const visualTargets = Array.isArray(bundleReport?.visual_targets)
        ? bundleReport.visual_targets
        : [];
      const want2d = Boolean(output.diagrams_2d_svg || output.diagrams_2d_png);
      const want3dMolstar = Boolean(output.renders_3d_molstar_png);
      const want3dStudio = Boolean(output.renders_3d_studio_png);
      const wantGlb = Boolean(output.export_glb);

      // 1) 2D pocket interaction diagrams (SVG & optional PNG)
      if (want2d && visualTargets.length > 0 && typeof $c.bridge.getInteractionDiagram2d === 'function') {
        for (let i = 0; i < visualTargets.length; i += 1) {
          const vt = visualTargets[i];
          $c.ui.setCampaignBundleStatus?.({
            text: `Rendering 2D interaction diagrams (${i + 1}/${visualTargets.length})...`,
            bundleDir: bundleReport.bundle_dir,
            busy: true,
          });
          try {
            const d2 = await $c.bridge.getInteractionDiagram2d(vt.complex_id, {
              ligandId: vt.ligand_id,
              centeredCoords: vt.pose_coords_centered,
            });
            if (!d2) continue;
            const svg = $c.renderInteractionDiagram2dSvg(d2, {
              themeId: output.diagram_2d_theme || 'nature-mineral',
              isExport: true,
              prefix: `kd2_${i}`,
            });
            const entryMedia = generatedMedia.get(vt.safe_stem) || {};
            if (output.diagrams_2d_svg && svg) {
              const svgBytes = new TextEncoder().encode(svg);
              const rel = `04_diagrams_2d/${vt.safe_stem}_2d.svg`;
              await $c.bridge.writeCampaignBundleArtifact({
                bundle_dir: bundleReport.bundle_dir,
                rel_path: rel,
                category: 'diagram_2d_svg',
                content_base64: $c.uint8ArrayToBase64(svgBytes),
              });
              entryMedia.diagramSvg = rel;
              extraFilesWritten += 1;
            }
            if (output.diagrams_2d_png && svg && typeof $c.svgMarkupToPngBytes === 'function') {
              const pngBytes = await $c.svgMarkupToPngBytes(svg, { scale: 2 });
              if (pngBytes?.length) {
                const rel = `04_diagrams_2d/${vt.safe_stem}_2d.png`;
                await $c.bridge.writeCampaignBundleArtifact({
                  bundle_dir: bundleReport.bundle_dir,
                  rel_path: rel,
                  category: 'diagram_2d_png',
                  content_base64: $c.uint8ArrayToBase64(pngBytes),
                });
                entryMedia.diagramPng = rel;
                extraFilesWritten += 1;
              }
            }
            generatedMedia.set(vt.safe_stem, entryMedia);
          } catch {
            // Continue packaging remaining targets cleanly
          }
        }
      }

      // 2) 3D visual snapshots (Mol* PNG, Studio Path-Traced PNG, 3D .glb)
      // Always renders each unique (protein, ligand) pair cleanly with Matte Clay surface cutaway,
      // contacting pocket sticks, H-bonds, and crisp contacting residue labels (restored in finally).
      if ((want3dMolstar || want3dStudio || wantGlb) && visualTargets.length > 0) {
        const prevTab = $c.activeTab;
        const prevComplex = $c.activeComplex;
        const prevAppearance = $c.normalizeSceneAppearance($c.activeSceneAppearance);
        const prevLabelCfg = $c.normalizeResidueLabelConfig($c.activeResidueLabelConfig);
        const prevGridVisible = Boolean($c.activeGridBox.visible);
        const prevMaxSamples = Number($c.engine?.maxSamples) || $c.TARGET_SAMPLES;
        const wantClaySurface = output.renders_3d_clay_surface !== false;
        const sssPresetId = output.renders_3d_sss_preset || 'warm-beeswax';
        const wantContactLabels = output.renders_3d_contact_labels !== false;

        const waitFrames = (n = 3) =>
          new Promise((resolve) => {
            const step = (rem) => {
              if (rem <= 0) resolve();
              else requestAnimationFrame(() => step(rem - 1));
            };
            step(n);
          });

        const baseExportApp = wantClaySurface
          ? $c.applySssSurfacePresetToAppearance(prevAppearance, sssPresetId, {
              applyVisibility: true,
              preserveLighting: false,
            })
          : $c.mergeRepresentationsIntoAppearance(prevAppearance, {
              cartoon: true,
              surface: false,
              pocket: true,
              ligand: true,
              crystalLigand: false,
              hbonds: true,
              metals: true,
            });
        const exportAppearance = $c.normalizeSceneAppearance({
          ...baseExportApp,
          ligandStyle: 'sticks',
          includeLabels: wantContactLabels,
          components: {
            ...baseExportApp.components,
            crystalLigand: { ...baseExportApp.components.crystalLigand, visible: false },
            pocket: { ...baseExportApp.components.pocket, visible: true },
            ligand: { ...baseExportApp.components.ligand, visible: true },
            hbonds: { ...baseExportApp.components.hbonds, visible: true },
          },
          viewOptics: wantClaySurface
            ? {
                ...$c.normalizeViewOptics(baseExportApp.viewOptics),
                sliceMode: 'view-plane',
                sliceOffset: 0.5,
                sliceAffectAtoms: false,
                fogEnabled: false,
              }
            : $c.normalizeViewOptics(baseExportApp.viewOptics),
        });

        try {
          $c.activeGridBox.visible = false;
          if (wantContactLabels) {
            $c.setResidueLabelConfig({
              scope: 'interacting',
              format: prevLabelCfg.format || 'title3_num',
              style: 'pill',
              fontSize: 13,
              color: '#16202e',
              showInStudio: true,
            });
          } else {
            $c.setResidueLabelConfig({ scope: 'off', showInStudio: false });
          }

          for (let i = 0; i < visualTargets.length; i += 1) {
            const vt = visualTargets[i];
            $c.ui.setCampaignBundleStatus?.({
              text: `Capturing 3D figures (${i + 1}/${visualTargets.length}): ${vt.complex_id} × ${vt.ligand_name}...`,
              bundleDir: bundleReport.bundle_dir,
              busy: true,
            });
            const entryMedia = generatedMedia.get(vt.safe_stem) || {};
            try {
              const targetReport = (report.targets || []).find(
                (t) => String(t?.complex_id || '').toUpperCase() === String(vt.complex_id).toUpperCase()
              );
              const ligandResult = (targetReport?.results || []).find(
                (r) => r?.ligand_id === vt.ligand_id
              );
              if (!targetReport || !ligandResult) continue;

              // Always switch to Analyze tab first so Mol* canvas is visible and docking GridBox is hidden
              if ($c.activeTab !== 'analyze') {
                await $c.switchTab('analyze');
              }
              await selectMultiProteinCell({
                matrixId,
                complexId: vt.complex_id,
                ligandId: vt.ligand_id,
                targetReport,
                ligandResult,
                report,
              });
              await $c.updateSceneAppearance(exportAppearance);
              if (exportAppearance.components?.surface?.visible) {
                await $c.refreshSurfaceMetrics({ force: true }).catch(() => null);
              }
              $c.syncResidueLabels();

              if ($c.molstarInitialized) {
                await $c.molstar.setGridBox({
                  center: $c.activeGridBox.center,
                  size: $c.activeGridBox.size,
                  visible: false,
                });
                $c.molstar.focusLigand?.({ durationMs: 0, extraRadius: 7.5 });
                await $c.molstar.flushViewOpticsClip?.();
                await waitFrames(3);
                $c.molstar._renderResidueLabels?.();
              }
              const focusedMolstarSnap = $c.molstarInitialized
                ? $c.molstar.getCameraSnapshot($c.activeLigandCentroid)
                : null;

              if (want3dMolstar && $c.molstarInitialized && $c.molstar.canvasEl) {
                const dataUrl =
                  $c.molstar.exportPngDataUrl?.({
                    includeLabels: wantContactLabels,
                    backgroundHex: exportAppearance.backgroundHex || '#ffffff',
                  }) || $c.molstar.canvasEl.toDataURL('image/png');
                if (dataUrl && dataUrl.includes(',')) {
                  const rel = `05_renders_3d/${vt.safe_stem}_molstar.png`;
                  await $c.bridge.writeCampaignBundleArtifact({
                    bundle_dir: bundleReport.bundle_dir,
                    rel_path: rel,
                    category: 'render_3d_molstar',
                    content_base64: dataUrl.slice(dataUrl.indexOf(',') + 1),
                  });
                  entryMedia.molstarPng = rel;
                  extraFilesWritten += 1;
                }
              }

              if (want3dStudio || wantGlb) {
                // Force Studio to load THIS exact complex + ligand pose + Beige SSS Clay + AO Shadows
                $c.hasSyncedCamera = false;
                $c.studioLoadedPoseKey = null;
                $c.studioAppliedAppearanceJson = '';
                $c.engine.setMaxSamples?.(48);
                await $c.switchTab('studio', { cameraSnapshot: focusedMolstarSnap });
                await $c.ensureStudioReady({ cameraSnapshot: focusedMolstarSnap });
                if (exportAppearance.components?.surface?.visible) {
                  await $c.refreshSurfaceMetrics({ force: false }).catch(() => null);
                }
                if (focusedMolstarSnap) {
                  const engCentroid = $c.engine.getLigandCentroid?.();
                  const exactSnap =
                    $c.molstarInitialized && Array.isArray(engCentroid)
                      ? $c.molstar.getCameraSnapshot(engCentroid)
                      : focusedMolstarSnap;
                  await $c.engine.applyCameraSnapshot(exactSnap || focusedMolstarSnap);
                }
                await $c.engine.setViewOptics?.(exportAppearance.viewOptics, { replace: true });
                $c.syncResidueLabels();

                // Wait for full path-trace convergence + Intel OIDN denoising so SSS clay is silky smooth
                const deadline = Date.now() + 24000;
                while (Date.now() < deadline) {
                  const st = $c.engine.getState?.();
                  if (st?.complete && (!st?.useOidn || st?.oidnComplete || st?.oidnError)) break;
                  await new Promise((r) => setTimeout(r, 140));
                }
                await waitFrames(3);

                if (want3dStudio) {
                  const dataUrl = $c.engine.exportPngDataUrl?.();
                  if (dataUrl && dataUrl.includes(',')) {
                    const rel = `05_renders_3d/${vt.safe_stem}_studio.png`;
                    await $c.bridge.writeCampaignBundleArtifact({
                      bundle_dir: bundleReport.bundle_dir,
                      rel_path: rel,
                      category: 'render_3d_studio',
                      content_base64: dataUrl.slice(dataUrl.indexOf(',') + 1),
                    });
                    entryMedia.studioPng = rel;
                    extraFilesWritten += 1;
                  }
                }
                if (wantGlb && typeof $c.engine.exportGlbBlob === 'function') {
                  const glbBlob = await $c.engine.exportGlbBlob({ includeAllComponents: false });
                  const glbBytes = new Uint8Array(await glbBlob.arrayBuffer());
                  if (glbBytes.length > 0) {
                    const rel = `05_renders_3d/${vt.safe_stem}.glb`;
                    await $c.bridge.writeCampaignBundleArtifact({
                      bundle_dir: bundleReport.bundle_dir,
                      rel_path: rel,
                      category: 'model_3d_glb',
                      content_base64: $c.uint8ArrayToBase64(glbBytes),
                    });
                    entryMedia.glb = rel;
                    extraFilesWritten += 1;
                  }
                }
              }
            } catch {
              // Continue packaging remaining 3D targets
            }
            generatedMedia.set(vt.safe_stem, entryMedia);
          }
        } finally {
          $c.engine.setMaxSamples?.(prevMaxSamples);
          $c.activeGridBox.visible = prevGridVisible;
          $c.setResidueLabelConfig(prevLabelCfg);
          await $c.updateSceneAppearance(prevAppearance).catch(() => {});
          if ($c.activeTab !== prevTab) {
            await $c.switchTab(prevTab).catch(() => {});
          }
          const bestHit = findBestMultiProteinCell(report);
          if (bestHit && ($c.activeComplex !== bestHit.complexId || $c.activeBatchLigandId !== bestHit.ligandId)) {
            await selectMultiProteinCell({ ...bestHit, report }).catch(() => {});
          } else if (prevComplex && $c.activeComplex !== prevComplex) {
            await $c.selectComplex(prevComplex).catch(() => {});
          }
        }
      }

      // 3) Self-contained offline HTML report with selectivity table & 2D/3D gallery
      if (output.html_report) {
        const html = $c.buildCampaignReportHtml({ report, bundleReport, generatedMedia });
        const htmlBytes = new TextEncoder().encode(html);
        await $c.bridge.writeCampaignBundleArtifact({
          bundle_dir: bundleReport.bundle_dir,
          rel_path: '00_summary/REPORT.html',
          category: 'html_report',
          content_base64: $c.uint8ArrayToBase64(htmlBytes),
        });
        extraFilesWritten += 1;
      }

      const totalCount = (bundleReport.total_files || 0) + extraFilesWritten;
      $c.ui.setCampaignBundleStatus?.({
        text: `✓ Output folder saved (${totalCount} files)`,
        bundleDir: bundleReport.bundle_dir,
        busy: false,
        kind: 'ok',
      });
      return { ...bundleReport, total_files: totalCount };
    } catch (err) {
      $c.ui.setCampaignBundleStatus?.({
        text: `Output export failed: ${err?.message || String(err)}`,
        busy: false,
        kind: 'err',
      });
      $c.reportError(err);
      throw err;
    }
  }

  const affinityController = $c.createAffinityController({
    bridge: $c.bridge,
    getComplexId: () => $c.activeComplex,
    getDockingConfig: () => $c.ui.getDockingConfig(),
    getDockingResult: () => $c.activeDockingResult,
    getBatchId: () => $c.activeBatchId,
    getActiveLigandId: () => $c.activeBatchLigandId,
  });

  async function runApexRescore(opts = {}) {
    const ctx = $c.snapshotWorkContext();
    const rev = $c.rescoreGuard.next();
    const capturedRunId = $c.activeDockingResult?.run_id ?? null;
    const capturedLigId = $c.activeBatchLigandId;
    const fromTab5 = Boolean(opts?.fromTab5);
    $c.activeRescoreOp = { rev, fromTab5 };
    let failed = false;
    let errorMessage = '';
    try {
      $c.ui.clearError();
      $c.ui.setRescoreBusy?.(true);
      if (fromTab5) {
        $c.ui.setTab5Busy?.(true, 'Starting Boltz-2 GPU Rescore...', { action: 'rescore_active' });
      }
      const report = await affinityController.runApexRescore(opts, {
        onProgress: (evt) => {
          if (fromTab5 && $c.rescoreGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
            $c.ui.setTab5Progress?.(evt);
          }
        },
      });
      if (
        report?.updated_run &&
        $c.rescoreGuard.isCurrent(rev) &&
        $c.isWorkContextCurrent(ctx, 'complex') &&
        $c.activeDockingResult?.run_id === capturedRunId
      ) {
        await applyCompletedDockingResult(report.updated_run, {
          dockedLigIdOverride: capturedLigId,
          preserveRescoreGuard: true,
        });
      }
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (!$c.rescoreGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      $c.reportError(err);
      throw err;
    } finally {
      if ($c.rescoreGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
        $c.activeRescoreOp = null;
        $c.ui.setRescoreBusy?.(false);
        if (fromTab5) {
          $c.ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
        }
      }
    }
  }

  async function runBatchRescoreTop(opts = {}) {
    const ctx = $c.snapshotWorkContext();
    const rev = $c.batchGuard.next();
    const releaseBatchBusy = $c.beginBusyOp?.('batch') || (() => {});
    try {
      $c.ui.clearError();
      $c.ui.setBatchBusy(true);
      const report = await affinityController.runBatchRescoreTop(opts, {
        onProgress: (evt) => {
          if (!$c.batchGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) return;
          if (evt?.batch_id) $c.activeBatchId = evt.batch_id;
          $c.ui.setBatchProgress(evt);
        },
      });
      if (!$c.batchGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      if (report) {
        $c.activeBatchReport = report;
        $c.activeBatchId = report.batch_id;
        $c.ui.setBatchReport(report);
        const topResult =
          report.results?.find((r) => r.status === 'completed' && r.poses?.length > 0) ||
          report.results?.[0] ||
          null;
        if (topResult) {
          await selectBatchLigand(topResult);
        }
      }
      return report;
    } catch (err) {
      if ($c.batchGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) $c.reportError(err);
      throw err;
    } finally {
      releaseBatchBusy();
      if ($c.batchGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
        $c.ui.setBatchBusy(false);
      }
    }
  }

  async function comparePoses(opts = {}) {
    const ctx = $c.snapshotWorkContext();
    const rev = $c.poseCompareGuard.next();
    $c.activePoseCompareRev = rev;
    const isStillCurrent = () =>
      $c.poseCompareGuard.isCurrent(rev) &&
      $c.isWorkContextCurrent(ctx, 'complex') &&
      ctx.runId === ($c.activeDockingResult?.run_id ?? null);
    try {
      $c.ui.clearError();
      $c.ui.setPoseComparisonBusy?.(true);
      const report = await affinityController.comparePoses(opts);
      if (!isStillCurrent()) {
        return $c.activePoseComparisonReport;
      }
      $c.activePoseComparisonReport = report || null;
      $c.ui.setPoseComparisonReport?.($c.activePoseComparisonReport);
      return $c.activePoseComparisonReport;
    } catch (err) {
      if (!isStillCurrent()) {
        return $c.activePoseComparisonReport;
      }
      $c.reportError(err);
      throw err;
    } finally {
      if (isStillCurrent()) {
        $c.activePoseCompareRev = null;
        $c.ui.setPoseComparisonBusy?.(false);
      }
    }
  }

  async function runTab5ApexPlus(opts = {}) {
    const ctx = $c.snapshotWorkContext();
    const rev = $c.tab5OpGuard.next();
    const releaseTab5Busy = $c.beginBusyOp?.('docking') || (() => {});
    $c.activeTab5Op = { rev, kind: 'apex' };
    let failed = false;
    let errorMessage = '';
    try {
      $c.ui.clearError();
      const pipeline = opts.pipeline === 'dock_native' ? 'dock_native' : 'dock';
      const profile = pipeline === 'dock_native' ? 'apex' : opts.profile || 'apex_plus';
      const startLabel =
        pipeline === 'dock_native'
          ? 'Starting KITE3 Native + Affinity...'
          : `Starting ${profile} + Affinity...`;
      $c.ui.setTab5Busy?.(true, startLabel, { action: 'apex' });
      const aff = opts.affinity || $c.ui.getTab5AffinityConfig?.() || { enabled: true };
      if (opts.scope === 'batch') {
        return await runBatchDocking({
          pipeline,
          profile,
          affinity: { ...aff, enabled: true },
        });
      }
      return await runDocking({
        pipeline,
        profile,
        affinity: { ...aff, enabled: true },
      });
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) $c.reportError(err);
      throw err;
    } finally {
      releaseTab5Busy();
      if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
        $c.activeTab5Op = null;
        $c.ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function runTab5UniversalScoreBatch(opts = {}) {
    const ctx = $c.snapshotWorkContext();
    const rev = $c.tab5OpGuard.next();
    const releaseBatchBusy = $c.beginBusyOp?.('batch') || (() => {});
    $c.activeTab5Op = { rev, kind: 'universal' };
    let failed = false;
    let errorMessage = '';
    try {
      $c.ui.clearError();
      $c.ui.setTab5Busy?.(true, 'Starting Score Batch...', { action: 'universal' });
      const report = await affinityController.runUniversalScoreBatch(opts, {
        onProgress: (evt) => {
          if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
            $c.ui.setTab5Progress?.(evt);
          }
        },
      });
      if (!$c.tab5OpGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      $c.ui.setTab5UniversalBatchReport?.(report);
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (!$c.tab5OpGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      $c.reportError(err);
      throw err;
    } finally {
      releaseBatchBusy();
      if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
        $c.activeTab5Op = null;
        $c.ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function runTab5Kite2Diffusion(opts = {}) {
    const ctx = $c.snapshotWorkContext();
    const rev = $c.tab5OpGuard.next();
    const releaseTab5Busy = $c.beginBusyOp?.('docking') || (() => {});
    $c.activeTab5Op = { rev, kind: 'kite2' };
    let failed = false;
    let errorMessage = '';
    try {
      $c.ui.clearError();
      $c.ui.setTab5Busy?.(true, 'Starting kite2 Diffusion...', { action: 'kite2' });
      const baseSpec = $c.ui.getDockingSpec();
      const report = await affinityController.runApexSupport(
        {
          ...opts,
          grid_box: opts.grid_box || baseSpec.grid_box || $c.activeGridBox,
          prep: baseSpec.prep,
        },
        {
          onProgress: (evt) => {
            if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
              $c.ui.setTab5Progress?.(evt);
            }
          },
        }
      );
      if (!$c.tab5OpGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      if (report?.updated_run) {
        await applyCompletedDockingResult(report.updated_run);
      }
      $c.ui.setTab5ApexSupportReport?.(report);
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (!$c.tab5OpGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      $c.reportError(err);
      throw err;
    } finally {
      releaseTab5Busy();
      if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
        $c.activeTab5Op = null;
        $c.ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function runTab5ExternalDocker(opts = {}) {
    const ctx = $c.snapshotWorkContext();
    const rev = $c.tab5OpGuard.next();
    const releaseTab5Busy = $c.beginBusyOp?.('docking') || (() => {});
    $c.activeTab5Op = { rev, kind: 'docker' };
    let failed = false;
    let errorMessage = '';
    try {
      $c.ui.clearError();
      $c.ui.setTab5Busy?.(true, 'Starting External Docker...', { action: 'docker' });
      const baseSpec = $c.ui.getDockingSpec();
      const report = await affinityController.runExternalDockerAffinity(
        {
          ...opts,
          grid_box: opts.grid_box || baseSpec.grid_box || $c.activeGridBox,
          prep: baseSpec.prep,
        },
        {
          onProgress: (evt) => {
            if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
              $c.ui.setTab5Progress?.(evt);
            }
          },
        }
      );
      if (!$c.tab5OpGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      if (report?.updated_run) {
        await applyCompletedDockingResult(report.updated_run);
      }
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if (!$c.tab5OpGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      $c.reportError(err);
      throw err;
    } finally {
      releaseTab5Busy();
      if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
        $c.activeTab5Op = null;
        $c.ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function evaluateTab5Benchmark(opts = {}) {
    const ctx = $c.snapshotWorkContext();
    const rev = $c.tab5OpGuard.next();
    const releaseTab5Busy = $c.beginBusyOp?.('docking') || (() => {});
    $c.activeTab5Op = { rev, kind: 'validate' };
    let failed = false;
    let errorMessage = '';
    try {
      $c.ui.clearError();
      $c.ui.setTab5Busy?.(true, 'Evaluating benchmark stats...', { action: 'validate' });
      const report = await affinityController.evaluateAffinityBenchmark(opts);
      if (!$c.tab5OpGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      $c.ui.setTab5ValidationReport?.(report);
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
        // Clear any stale benchmark stats so failed evaluation never shows old figures (KS-21).
        $c.ui.setTab5ValidationReport?.(null, { failed: true, errorMessage });
        $c.reportError(err);
      }
      throw err;
    } finally {
      releaseTab5Busy();
      if ($c.tab5OpGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
        $c.activeTab5Op = null;
        $c.ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
      }
    }
  }

  async function focusTab5TelemetryTarget(target) {
    if (!target) return null;
    try {
      if (target.ligand_id && $c.activeBatchReport?.results?.length) {
        const row = $c.activeBatchReport.results.find(
          (r) =>
            r.ligand_id === target.ligand_id ||
            (target.compound_id &&
              String(r.ligand_name || '').toLowerCase() ===
                String(target.compound_id).toLowerCase())
        );
        if (row) {
          await selectBatchLigand(row);
          if (target.pose_id != null && Number(target.pose_id) !== Number($c.activePose?.pose_id)) {
            await selectPose(Number(target.pose_id)).catch(() => null);
          }
          $c.focusLigand();
          return row;
        }
      }
      if (
        target.pose_id != null &&
        $c.activeDockingResult?.poses?.some((p) => Number(p.pose_id) === Number(target.pose_id))
      ) {
        await selectPose(Number(target.pose_id));
        $c.focusLigand();
      }
      return null;
    } catch (err) {
      $c.reportError(err);
      return null;
    }
  }

  async function selectPose(poseId) {
    try {
      $c.ui.clearError();
      if (!$c.activeDockingResult?.poses?.length) {
        throw new Error('No docking poses available; run docking first.');
      }
      const pose = $c.activeDockingResult.poses.find((p) => p.pose_id === Number(poseId));
      if (!pose) {
        throw new Error(`Pose #${poseId} not found`);
      }
      $c.activePose = pose;
      $c.invalidateWorkContext('pose');
      if ($c.activeSuperposeResult?.mode === 'pocket_5a') {
        void $c.clearSuperpose({
          statusMessage: 'Active pose changed — click Align & Overlay to refresh Pocket 5 Å alignment.',
        });
      }
      $c.ui.setSelectedPoseId(pose.pose_id);

      const overlayOpts = $c.getPoseOverlayOptions(pose, $c.activeDockingResult);
      if ($c.molstarInitialized) {
        await $c.molstar.applyPoseCoords(
          pose.coords_centered,
          $c.activeLigandCentroid,
          $c.activeBatchLigandTopology,
          overlayOpts
        );
        if ($c.activeSceneAppearance.ligandStyle === 'surface') {
          void $c.refreshLigandSurfaceMesh();
        }
      }
      const analyzeCrystal =
        $c.activeAnalyzeLigandTarget === 'crystal' && $c.isRedockingPose(pose, $c.activeDockingResult);
      const analyzeCoords = analyzeCrystal ? null : pose.coords_centered;
      const analyzeLigId = analyzeCrystal ? null : $c.activeBatchLigandId;
      const [interactions] = await Promise.all([
        $c.refreshInteractions(analyzeCoords, analyzeLigId),
        $c.refreshSequence(analyzeCoords, analyzeLigId).catch(() => null),
        $c.refreshDiagram2d(analyzeCoords, analyzeLigId).catch(() => null),
      ]);

      if ($c.studioInitialized && $c.activeTab === 'studio') {
        await $c.engine.setLigandPoseStatic(pose.coords_centered, pose.affinity_kcal, {
          runId: $c.activeDockingResult.run_id,
          poseId: pose.pose_id,
          ligandId: $c.activeBatchLigandId,
          checksumOk: true,
          ligandTopology: $c.activeBatchLigandTopology,
          isRedock: overlayOpts.isRedock,
          showCrystalReference: overlayOpts.showCrystalReference,
          crystalRmsd: overlayOpts.crystalRmsd,
        });
        $c.studioLoadedPoseKey = `${$c.activeDockingResult.run_id}:${$c.activeBatchLigandId ?? 'native'}:${pose.pose_id}:${overlayOpts.isRedock ? 1 : 0}`;
      } else {
        $c.studioLoadedPoseKey = null;
      }

      $c.syncResidueLabels();
      $c.updateMolstarPill();
      $c.notifyBlenderStudioStale();
      $c.bumpUiRevision();
      return { pose, interactions };
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }
  return { getApexCitations, getApexLicenses, runApexScore, runApexTypeRaw, runApexVerifyScores, resolveLigandTopology, applyCompletedDockingResult, resolveEffectiveDockingSpec, snapshotDockingJobFingerprint, runDocking, selectBatchLigand, runBatchDocking, cancelBatchDocking, exportBatchResults, exportTab5AffinityResults, findBestMultiProteinCell, editMultiProteinTargetBox, selectMultiProteinCell, resolveCampaignDryRun, runMultiProteinBatchDocking, cancelMultiProteinBatchDocking, exportMultiProteinResults, exportMultiProteinCampaignBundle, affinityController, runApexRescore, runBatchRescoreTop, comparePoses, runTab5ApexPlus, runTab5UniversalScoreBatch, runTab5Kite2Diffusion, runTab5ExternalDocker, evaluateTab5Benchmark, focusTab5TelemetryTarget, selectPose };
}
