// SPDX-License-Identifier: Apache-2.0
// Studio init, GridBox, Interactions, Measurements, Superpose, Discovery modules, Online Fetch, and KITE Script.

export function createAnalyzeHandlers($c) {
  async function ensureStudioEngine() {
    if ($c.studioInitialized) {
      if ($c.engine._deviceLost && !$c.studioRecoveryInFlight) {
        await $c.performSingleFlightStudioRecovery('studio_ready');
      }
      return;
    }
    if ($c.studioInitPromise) return $c.studioInitPromise;

    $c.studioInitPromise = (async () => {
      await $c.logStage('initializing StudioEngine...');
      if (!$c.isWebEdition) {
        $c.engine.setSurfaceProvider?.(async (req) => {
          if (req?.complex_id === '__md_movie__') {
            return null;
          }
          const surfaceReq =
            req?.scope === 'ligand'
              ? req
              : {
                  ...(req || {}),
                  exclude_residues: Array.isArray(req?.exclude_residues)
                    ? req.exclude_residues
                    : $c.activeSceneAppearance.residueOverrides?.hidden || [],
                };
          const chunk = await $c.bridge.computeMolecularSurface(surfaceReq);
          if (chunk?.metrics && surfaceReq?.scope !== 'ligand') {
            $c.latestSurfaceMetrics = chunk.metrics;
            $c.latestSurfaceMetricsKey = $c.buildSurfaceMetricsKey();
            $c.ui.setSurfaceMetrics?.($c.latestSurfaceMetrics);
          }
          return chunk;
        });
      }
      await $c.engine.init({
        canvas: $c.ui.canvas,
        labelLayer: $c.ui.studioLabelLayer,
        useOidn: $c.USE_OIDN,
        maxSamples: $c.TARGET_SAMPLES,
        width: $c.FIXED_WIDTH,
        height: $c.FIXED_HEIGHT,
        dynamicLowRes: !$c.HIDE_HUD && !$c.isWeek1SelfTest,
        adaptiveBudgetTargetMs: $c.HIDE_HUD || $c.isWeek1SelfTest ? 40 : 18,
        preferWebGL: $c.FORCE_WEBGL2,
        forceWebGPU: $c.FORCE_WEBGPU,
        onCanvasReplaced: (nextCanvas) => {
          $c.ui.canvas = nextCanvas;
        },
        onUpdate: (state) => {
          $c.ui.updateEngineState(state);
          if (state?.surfaceMetrics && state.surfaceMetrics !== $c.latestSurfaceMetrics) {
            $c.latestSurfaceMetrics = state.surfaceMetrics;
            $c.latestSurfaceMetricsKey = $c.buildSurfaceMetricsKey();
            $c.ui.setSurfaceMetrics?.($c.latestSurfaceMetrics);
          }
          if ($c.ui.getSideViewVisible?.('studio')) {
            $c.refreshSideViewProfiles('studio');
          }
        },
        onViewOpticsSync: (nextVo) => {
          void $c.applyViewOptics(nextVo, { replace: true, fromEngine: 'studio' });
        },
        onLabelOffsetChange: (offsetKey, nextPair) => {
          if (!offsetKey) return;
          const nextOffsets = { ...($c.activeResidueLabelConfig.labelOffsets || {}) };
          if (Array.isArray(nextPair) && nextPair.length >= 2) {
            nextOffsets[offsetKey] = [Number(nextPair[0]), Number(nextPair[1])];
          } else {
            delete nextOffsets[offsetKey];
          }
          setResidueLabelConfig({ labelOffsets: nextOffsets });
        },
        onError: (err) => {
          const isDeviceLoss =
            Boolean($c.engine._deviceLost) || /WebGPU device lost/i.test(String(err?.message || err || ''));
          if (isDeviceLoss) {
            $c.ui.stopStudioWindPreview?.({ restoreFrozen: false });
          }
          $c.reportError(err, { isDeviceLoss });
        },
      });
      $c.studioInitialized = true;
      $c.ui.clearError();
      await $c.logStage(
        `engine.init ok! backend=${$c.engine.renderBackend} adapter=${$c.engine.getDiagnostics()?.gpu?.adapterName}`
      );

      if (!$c.FIXED_WIDTH && !$c.FIXED_HEIGHT && $c.ui.canvas.parentElement) {
        const ro = new ResizeObserver((entries) => {
          for (const entry of entries) {
            const { width, height } = entry.contentRect;
            if (width > 0 && height > 0) {
              $c.engine.resize(width, height);
            }
          }
        });
        ro.observe($c.ui.canvas.parentElement);
      }
    })();

    try {
      await $c.studioInitPromise;
    } catch (err) {
      $c.studioInitPromise = null;
      throw err;
    }
  }

  async function ensureStudioReady(options = {}) {
    if (!$c.activeComplex) return;
    let cameraSnapshot = options?.cameraSnapshot ?? null;
    if (
      !cameraSnapshot &&
      !$c.hasSyncedCamera &&
      $c.molstarInitialized &&
      !$c.molstarShowingMd &&
      $c.molstarLoadedComplexId === $c.activeComplex
    ) {
      cameraSnapshot = $c.molstar.getCameraSnapshot($c.activeLigandCentroid);
    }
    await ensureStudioEngine();
    if (!$c.activeLoadedPayload) {
      $c.activeLoadedPayload = await $c.bridge.loadComplexPdb($c.activeComplex);
    }
    const seqMetals =
      $c.activeSequenceReport?.selectable_atoms?.filter((a) => a.source === 'metal') || [];
    const hasCanonicalMetals =
      Array.isArray($c.activeLoadedPayload?.parsedComplex?.metal_atoms) &&
      $c.activeLoadedPayload.parsedComplex.metal_atoms.length > 0;
    const metalAtoms = !hasCanonicalMetals && seqMetals.length > 0 ? seqMetals : null;
    const isEph = $c.isEphemeralComplexId($c.activeComplex);
    const desiredStudioKey = isEph ? '__md_preview__' : $c.activeComplex;
    if ($c.studioComplexId !== desiredStudioKey || $c.studioLoadedEntityId !== $c.activeComplex) {
      await $c.engine.setComplexFromPdb(desiredStudioKey, $c.activeLoadedPayload, {
        sceneAppearance: $c.activeSceneAppearance,
        resetCamera: !cameraSnapshot && !$c.hasSyncedCamera,
        cameraSnapshot,
        metalAtoms,
        forceRebuild: isEph,
      });
      $c.studioComplexId = desiredStudioKey;
      $c.studioLoadedEntityId = $c.activeComplex;
      $c.studioAppliedAppearanceJson = JSON.stringify($c.activeSceneAppearance);
      $c.studioLoadedPoseKey = null;
      if (cameraSnapshot) {
        $c.hasSyncedCamera = true;
        $c.ui.setStudioSyncStatus('Synced from Mol*', 'ok');
      }
      const c = $c.engine.getLigandCentroid?.();
      if (Array.isArray(c) && c.length === 3) {
        $c.activeLigandCentroid = c;
      }
    } else {
      const targetJson = JSON.stringify($c.activeSceneAppearance);
      if ($c.studioAppliedAppearanceJson !== targetJson) {
        await $c.engine.setSceneAppearance?.($c.activeSceneAppearance, { resetCamera: false });
        $c.studioAppliedAppearanceJson = targetJson;
      }
    }
    const overlayOpts = $c.getPoseOverlayOptions($c.activePose, $c.activeDockingResult);
    const desiredPoseKey = $c.activePose
      ? `${$c.activeDockingResult?.run_id ?? 0}:${$c.activeBatchLigandId ?? 'native'}:${$c.activePose.pose_id}:${overlayOpts.isRedock ? 1 : 0}`
      : null;
    if ($c.activePose && desiredPoseKey !== $c.studioLoadedPoseKey) {
      await $c.engine.setLigandPoseStatic(
        $c.activePose.coords_centered,
        $c.activePose.affinity_kcal,
        {
          runId: $c.activeDockingResult?.run_id ?? 1,
          poseId: $c.activePose.pose_id,
          ligandId: $c.activeBatchLigandId,
          checksumOk: true,
          ligandTopology: $c.activeBatchLigandTopology,
          isRedock: overlayOpts.isRedock,
          showCrystalReference: overlayOpts.showCrystalReference,
          crystalRmsd: overlayOpts.crystalRmsd,
        }
      );
      $c.studioLoadedPoseKey = desiredPoseKey;
    } else if (!$c.activePose && ($c.activeBatchRowFailed || ($c.studioLoadedPoseKey && $c.studioLoadedPoseKey !== '__cleared_no_pose__'))) {
      const restoreCrystal = !$c.activeBatchRowFailed && Number($c.activeReceptorPrep?.ligand_atoms || 0) > 0;
      await $c.engine.clearDockedLigandPose?.({ restoreCrystal });
      $c.studioLoadedPoseKey = $c.activeBatchRowFailed ? '__cleared_no_pose__' : null;
    }
    syncResidueLabels();
  }

  async function applyGridBox(box, opts = {}) {
    if (!opts?.fromProjectLoad && !opts?.ephemeralPreview) {
      $c.invalidatePendingStereoConfirm('search box changed');
    }
    const clamped = $c.clampGridBox(box, { minSize: 12.0, maxSize: 200.0 });
    $c.activeGridBox = {
      center: clamped.center,
      size: clamped.size,
      padding_angstrom: Number(box.padding_angstrom ?? clamped.padding_angstrom ?? 4.0),
      visible: box.visible !== undefined ? Boolean(box.visible) : $c.activeGridBox.visible,
    };
    if ($c.activeComplex && !$c.isEphemeralComplexId($c.activeComplex) && !opts.ephemeralPreview) {
      const prevSaved = $c.receptorGridBoxes.get($c.activeComplex);
      const nextMode = opts.boxMode || prevSaved?.box_mode || 'custom';
      $c.receptorGridBoxes.set($c.activeComplex, {
        center: [...$c.activeGridBox.center],
        size: [...$c.activeGridBox.size],
        padding_angstrom: $c.activeGridBox.padding_angstrom,
        box_mode: nextMode,
      });
      $c.ui.setMultiProteinTargetBoxes?.($c.receptorGridBoxes, {
        updatedComplexId: opts.syncMode ? $c.activeComplex : null,
      });
      if (!opts.skipBackendSync && typeof $c.bridge.setGridBox === 'function') {
        void $c.bridge
          .setGridBox($c.activeComplex, {
            center: [...$c.activeGridBox.center],
            size: [...$c.activeGridBox.size],
            padding_angstrom: $c.activeGridBox.padding_angstrom,
          })
          .catch(() => {});
      }
    }
    $c.ui.setGridBox($c.activeGridBox);
    if ($c.molstarInitialized) {
      await $c.molstar.setGridBox({
        center: $c.activeGridBox.center,
        size: $c.activeGridBox.size,
        visible: $c.activeTab === 'docking' && $c.activeGridBox.visible,
      });
      $c.updateMolstarPill();
    }
    return $c.activeGridBox;
  }

  async function runAutoBox(padding = 4.0) {
    if (!$c.activeComplex) {
      $c.reportError(new Error('Please open a receptor structure (.pdb / .cif) first.'));
      return null;
    }
    try {
      $c.ui.clearError();
      const box = await $c.bridge.autoGridBox($c.activeComplex, padding);
      return await applyGridBox({ ...box, visible: true }, { boxMode: 'auto', syncMode: true });
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function runBlindBox(padding = 4.0) {
    if (!$c.activeComplex) {
      $c.reportError(new Error('Please open a receptor structure (.pdb / .cif) first.'));
      return null;
    }
    try {
      $c.ui.clearError();
      const box = await $c.bridge.wholeReceptorGridBox($c.activeComplex, padding);
      return await applyGridBox({ ...box, visible: true }, { boxMode: 'blind', syncMode: true });
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function refreshInteractions(centeredCoords = null, ligandId = $c.activeBatchLigandId) {
    if (!$c.activeComplex) return [];
    const rev = $c.interactionsGuard.next();
    const rows = await $c.bridge.analyzeInteractions($c.activeComplex, centeredCoords, ligandId);
    if (!$c.interactionsGuard.isCurrent(rev)) return $c.activeInteractions;
    $c.activeInteractions = Array.isArray(rows) ? rows : [];
    $c.ui.setInteractions($c.activeInteractions);
    $c.updateMolstarPill();
    return $c.activeInteractions;
  }

  async function refreshSequence(centeredCoords = null, ligandId = $c.activeBatchLigandId) {
    if (typeof $c.bridge.getComplexSequence !== 'function') {
      return null;
    }
    const rev = $c.sequenceGuard.next();
    const report = await $c.bridge.getComplexSequence($c.activeComplex, {
      ligandId,
      centeredCoords,
    });
    if (!$c.sequenceGuard.isCurrent(rev)) return $c.activeSequenceReport;
    $c.activeSequenceReport = report || null;
    $c.ui.setSequenceReport($c.activeSequenceReport);
    syncResidueLabels();
    return $c.activeSequenceReport;
  }

  async function selectAnalyzeLigandTarget(target) {
    const isRedock = $c.isRedockingPose($c.activePose, $c.activeDockingResult);
    const nextTarget = target === 'crystal' && isRedock ? 'crystal' : 'pose';
    $c.activeAnalyzeLigandTarget = nextTarget;
    $c.ui.setAnalyzeLigandTarget?.(nextTarget);
    $c.invalidateWorkContext('pose');
    const targetCoords =
      nextTarget === 'crystal' ? null : ($c.activePose?.coords_centered ?? null);
    const targetLigId = nextTarget === 'crystal' ? null : $c.activeBatchLigandId;
    await Promise.all([
      refreshInteractions(targetCoords, targetLigId),
      refreshSequence(targetCoords, targetLigId).catch(() => null),
      refreshDiagram2d(targetCoords, targetLigId).catch(() => null),
    ]);
    syncResidueLabels();
    $c.updateMolstarPill();
    $c.bumpUiRevision();
    return nextTarget;
  }

  async function refreshDiagram2d(centeredCoords = null, ligandId = $c.activeBatchLigandId) {
    if (typeof $c.bridge.getInteractionDiagram2d !== 'function') {
      return null;
    }
    const rev = $c.diagram2dGuard.next();
    const report = await $c.bridge.getInteractionDiagram2d($c.activeComplex, {
      ligandId,
      centeredCoords,
    });
    if (!$c.diagram2dGuard.isCurrent(rev)) return $c.activeDiagram2dReport;
    $c.activeDiagram2dReport = report || null;
    $c.ui.setDiagram2dReport($c.activeDiagram2dReport);
    return $c.activeDiagram2dReport;
  }

  function syncResidueLabels() {
    $c.activeResidueLabels = $c.resolveResidueLabels(
      $c.activeSequenceReport,
      $c.activeInteractions,
      {
        ...$c.activeResidueLabelConfig,
        hiddenResidues: $c.activeSceneAppearance?.residueOverrides?.hidden || [],
      },
      {
        hiddenResidues: $c.activeSceneAppearance?.residueOverrides?.hidden || [],
        extraEntities: $c.molstarInitialized ? ($c.molstar.getSelectableEntities?.() || []) : [],
      }
    );
    $c.ui.setResidueLabelCount($c.activeResidueLabels.length, $c.activeResidueLabelConfig);
    if ($c.molstarInitialized) {
      $c.molstar.setResidueLabels?.($c.activeResidueLabels, $c.activeResidueLabelConfig);
    }
    if ($c.studioInitialized) {
      const effStudioLbl = $c.resolveEffectiveStudioAppearance($c.activeSceneAppearance, { forEngine: false });
      const showStudioLbl = Boolean(effStudioLbl.includeLabels);
      const studioRes =
        $c.activeResidueLabelConfig.showInStudio && showStudioLbl
          ? $c.activeResidueLabels
          : [];
      const studioMeas = showStudioLbl ? $c.activeMeasurements : [];
      $c.engine.setOverlayLabels?.({
        residueLabels: studioRes,
        measurements: studioMeas,
        labelOffsets: $c.activeResidueLabelConfig.labelOffsets || {},
        style: $c.activeResidueLabelConfig.style,
        fontSize: $c.activeResidueLabelConfig.fontSize,
        color: $c.activeResidueLabelConfig.color,
        visible: showStudioLbl,
      });
    }
    return $c.activeResidueLabels;
  }

  function setResidueLabelConfig(cfg = {}) {
    $c.activeResidueLabelConfig = $c.normalizeResidueLabelConfig({
      ...$c.activeResidueLabelConfig,
      ...(cfg && typeof cfg === 'object' ? cfg : {}),
    });
    $c.ui.setResidueLabelConfig($c.activeResidueLabelConfig);
    return syncResidueLabels();
  }

  function setMeasurementMode(mode = 'off') {
    const normalized = ['off', 'distance', 'angle', 'dihedral'].includes(mode) ? mode : 'off';
    $c.activeMeasurementMode = normalized;
    $c.pendingMeasureAtoms = [];
    $c.ui.setMeasurementMode(normalized);
    $c.ui.setPendingMeasurementAtoms([]);
    if ($c.molstarInitialized) {
      $c.molstar.setMeasurementMode?.(normalized);
      void $c.molstar.setPendingMeasurementAtoms?.([]);
    }
    return $c.activeMeasurementMode;
  }

  async function measureGeometry(req = {}) {
    try {
      $c.ui.clearError();
      if (typeof $c.bridge.measureGeometry !== 'function') {
        throw new Error('bridge.measureGeometry is unavailable');
      }
      const kind = String(
        req.kind ||
          ($c.activeMeasurementMode === $c.MeasurementKind.Dihedral
            ? $c.MeasurementKind.Dihedral
            : $c.activeMeasurementMode === $c.MeasurementKind.Angle
              ? $c.MeasurementKind.Angle
              : $c.MeasurementKind.Distance)
      ).toLowerCase();
      let resolvedAtoms = Array.isArray(req.atoms) ? req.atoms : null;
      if ((!resolvedAtoms || resolvedAtoms.length === 0) && Array.isArray(req.atomKeys)) {
        const lookup = new Map(
          ($c.activeSequenceReport?.selectable_atoms || []).map((a) => [a.atom_key, a])
        );
        resolvedAtoms = req.atomKeys
          .map((k) => lookup.get(k))
          .filter(Boolean)
          .map((a) => ({
            source: a.source,
            chain: a.chain,
            res_seq: a.res_seq,
            atom_name: a.atom_name,
            res_name: a.res_name,
            coords_override: a.coords,
          }));
      }
      const result = await $c.bridge.measureGeometry({
        complex_id: req.complex_id ?? $c.activeComplex,
        kind,
        atoms: resolvedAtoms || [],
        ligand_id: req.ligand_id ?? $c.activeBatchLigandId,
        centered_ligand_coords:
          req.centered_ligand_coords ??
          ($c.activePose?.coords_centered ? Array.from($c.activePose.coords_centered) : null),
      });
      const alreadyExists =
        Boolean(req.dedupe) &&
        $c.activeMeasurements.some((m) => m.measurement_id === result.measurement_id);
      $c.activeMeasurements = alreadyExists
        ? $c.activeMeasurements.map((m) => (m.measurement_id === result.measurement_id ? result : m))
        : [...$c.activeMeasurements, result];
      $c.ui.setMeasurements($c.activeMeasurements);
      if ($c.molstarInitialized) {
        $c.molstar.setMeasurements?.($c.activeMeasurements);
      }
      syncResidueLabels();
      return result;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function measureInteractionContact(row) {
    if (!row || typeof row !== 'object') return null;
    const isMetal = String(row.kind || '').toLowerCase().includes('metal');
    const chain = String(row.chain || 'A').trim() || 'A';
    const resSeq = Number(row.res_seq);
    const resName = String(row.res_name || '').trim();
    const protAtomName = String(row.protein_atom || '').trim();
    const ligAtomName = String(row.ligand_atom || '').trim();

    const selectable = Array.isArray($c.activeSequenceReport?.selectable_atoms)
      ? $c.activeSequenceReport.selectable_atoms
      : [];
    const matchedProt = selectable.find(
      (a) =>
        String(a.chain || '').trim() === chain &&
        Number(a.res_seq) === resSeq &&
        String(a.atom_name || '').trim().toUpperCase() === protAtomName.toUpperCase()
    );
    const matchedLig = selectable.find(
      (a) =>
        String(a.source || '').toLowerCase() === 'ligand' &&
        String(a.atom_name || '').trim().toUpperCase() === ligAtomName.toUpperCase()
    );

    const diagramContact = ($c.activeDiagram2dReport?.contacts || []).find(
      (c) =>
        String(c.chain || '').trim() === chain &&
        Number(c.res_seq) === resSeq &&
        String(c.protein_atom || '').trim().toUpperCase() === protAtomName.toUpperCase() &&
        String(c.ligand_atom || '').trim().toUpperCase() === ligAtomName.toUpperCase()
    );

    const protCoords =
      matchedProt?.coords ||
      (Array.isArray(diagramContact?.protein_coords_3d) ? diagramContact.protein_coords_3d : null);
    const ligCoords =
      matchedLig?.coords ||
      (Array.isArray(diagramContact?.ligand_coords_3d) ? diagramContact.ligand_coords_3d : null);

    const atoms = [
      {
        source: matchedProt?.source || (isMetal ? 'metal' : 'receptor'),
        chain,
        res_seq: resSeq,
        res_name: resName || matchedProt?.res_name || null,
        atom_name: protAtomName,
        coords_override: protCoords,
      },
      {
        source: 'ligand',
        chain: matchedLig?.chain || 'L',
        res_seq: matchedLig?.res_seq ?? 1,
        res_name: matchedLig?.res_name || null,
        atom_name: ligAtomName,
        coords_override: ligCoords,
      },
    ];

    const res = await measureGeometry({
      kind: $c.MeasurementKind.Distance,
      atoms,
      dedupe: true,
    });
    if (res?.atoms?.length && $c.molstarInitialized) {
      $c.molstar.focusAtoms?.(res.atoms.map((a) => a.coords));
    }
    return res;
  }

  async function handlePickAtomFrom3D(atomInfo) {
    if ($c.activeMeasurementMode === 'off' || !atomInfo) return null;
    const selector = {
      source: atomInfo.source || 'receptor',
      chain: atomInfo.chain ?? 'A',
      res_seq: Number(atomInfo.res_seq ?? atomInfo.resSeq ?? 0),
      atom_name: atomInfo.atom_name ?? atomInfo.atomName ?? '',
      res_name: atomInfo.res_name ?? atomInfo.resName ?? null,
      atom_index: atomInfo.atom_index ?? atomInfo.atomIndex ?? null,
      coords_override: Array.isArray(atomInfo.coords_override)
        ? atomInfo.coords_override
        : Array.isArray(atomInfo.coords)
          ? atomInfo.coords
          : null,
      label: atomInfo.label ?? null,
    };
    $c.pendingMeasureAtoms = [...$c.pendingMeasureAtoms, selector];
    $c.ui.setPendingMeasurementAtoms($c.pendingMeasureAtoms);
    if ($c.molstarInitialized) {
      void $c.molstar.setPendingMeasurementAtoms?.($c.pendingMeasureAtoms);
    }

    const needed =
      $c.activeMeasurementMode === $c.MeasurementKind.Dihedral
        ? 4
        : $c.activeMeasurementMode === $c.MeasurementKind.Angle
          ? 3
          : 2;
    if ($c.pendingMeasureAtoms.length < needed) {
      return null;
    }
    const picked = $c.pendingMeasureAtoms.slice(0, needed);
    $c.pendingMeasureAtoms = [];
    $c.ui.setPendingMeasurementAtoms([]);
    if ($c.molstarInitialized) {
      void $c.molstar.setPendingMeasurementAtoms?.([]);
    }
    return await measureGeometry({
      kind: $c.activeMeasurementMode,
      atoms: picked,
    });
  }

  function removeMeasurement(measurementId) {
    $c.activeMeasurements = $c.activeMeasurements.filter((m) => m.measurement_id !== measurementId);
    $c.ui.setMeasurements($c.activeMeasurements);
    if ($c.molstarInitialized) {
      $c.molstar.setMeasurements?.($c.activeMeasurements);
    }
    syncResidueLabels();
    return $c.activeMeasurements;
  }

  function clearMeasurements() {
    $c.activeMeasurements = [];
    $c.pendingMeasureAtoms = [];
    $c.ui.setPendingMeasurementAtoms([]);
    $c.ui.setMeasurements([]);
    if ($c.molstarInitialized) {
      $c.molstar.setMeasurements?.([]);
      void $c.molstar.setPendingMeasurementAtoms?.([]);
    }
    syncResidueLabels();
    return [];
  }

  function superposeRequestKey(req) {
    if (!req || typeof req !== 'object') return '';
    const refId = String(req.reference_id || '').trim().toUpperCase();
    const mobId = String(req.mobile_id || '').trim().toUpperCase();
    const refCh = String(req.reference_chain || '').trim().toUpperCase();
    const mobCh = String(req.mobile_chain || '').trim().toUpperCase();
    const mode = String(req.mode || 'ca_sequence').trim().toLowerCase();
    const prune = Boolean(req.iterative_prune ?? true) ? '1' : '0';
    const cut = Number.isFinite(Number(req.prune_cutoff_angstrom))
      ? Number(req.prune_cutoff_angstrom).toFixed(2)
      : '2.00';
    return `${refId}|${mobId}|${refCh}|${mobCh}|${mode}|${prune}|${cut}`;
  }

  async function runSuperpose(opts = {}) {
    const ctx = $c.snapshotWorkContext();
    const rev = $c.superposeGuard.next();
    try {
      $c.ui.clearError();
      if (typeof $c.bridge.superposeComplexes !== 'function') {
        throw new Error('bridge.superposeComplexes is unavailable');
      }
      const mode = opts.mode || 'ca_sequence';
      const req = {
        reference_id: opts.reference_id ?? $c.activeComplex,
        mobile_id: opts.mobile_id ?? $c.activeComplex,
        reference_chain: opts.reference_chain ?? null,
        mobile_chain: opts.mobile_chain ?? null,
        mode,
        iterative_prune: opts.iterative_prune ?? true,
        prune_cutoff_angstrom: opts.prune_cutoff_angstrom ?? 2.0,
        reference_ligand_id:
          opts.reference_ligand_id !== undefined
            ? opts.reference_ligand_id
            : mode === 'pocket_5a'
              ? $c.activeBatchLigandId
              : null,
        reference_centered_ligand_coords:
          opts.reference_centered_ligand_coords !== undefined
            ? opts.reference_centered_ligand_coords
            : mode === 'pocket_5a' && $c.activePose?.coords_centered
              ? Array.from($c.activePose.coords_centered)
              : null,
      };
      const reqKey = superposeRequestKey(req);
      // KS-32: immediately invalidate any previous alignment result, 3D overlay, and PDB export before starting.
      const hadPrevSuperpose = Boolean($c.activeSuperposeResult);
      $c.activeSuperposeResult = null;
      $c.activeSuperposeInputKey = null;
      $c.ui.clearSuperposeResult?.({
        statusMessage: `Aligning ${req.mobile_id} onto ${req.reference_id}...`,
      });
      if ($c.molstarInitialized && hadPrevSuperpose) {
        await $c.molstar.clearSuperposeOverlay?.();
      }
      if (!$c.superposeGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      $c.ui.setSuperposeBusy?.(true, `Aligning ${req.mobile_id} onto ${req.reference_id}...`);
      const res = await $c.bridge.superposeComplexes(req);
      if (!$c.superposeGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      $c.activeSuperposeResult = res;
      $c.activeSuperposeInputKey = reqKey;
      if ($c.molstarInitialized && res?.aligned_pdb_text) {
        await $c.molstar.setSuperposeOverlay?.(res.aligned_pdb_text, {
          ...$c.activeSuperposeStyle,
          showLigand: true,
          label: `Aligned ${res.mobile_id}`,
        });
      }
      if (!$c.superposeGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
        return null;
      }
      $c.ui.setSuperposeResult?.(res);
      return res;
    } catch (err) {
      if ($c.superposeGuard.isCurrent(rev) && $c.isWorkContextCurrent(ctx, 'complex')) {
        $c.activeSuperposeResult = null;
        $c.activeSuperposeInputKey = null;
        if ($c.molstarInitialized) {
          await $c.molstar.clearSuperposeOverlay?.().catch(() => {});
        }
        $c.ui.clearSuperposeResult?.({
          statusMessage: $c.formatError(err),
          badgeText: 'Error',
          badgeCls: 'err',
        });
        $c.reportError(err);
      }
      throw err;
    }
  }

  async function clearSuperpose(opts = {}) {
    $c.superposeGuard.next();
    $c.activeSuperposeResult = null;
    $c.activeSuperposeInputKey = null;
    $c.ui.clearSuperposeResult?.(opts);
    if ($c.molstarInitialized) {
      await $c.molstar.clearSuperposeOverlay?.();
    }
    return true;
  }

  async function applySuperposeOverlayStyle(style = {}) {
    $c.activeSuperposeStyle = { ...$c.activeSuperposeStyle, ...style };
    if ($c.molstarInitialized && $c.activeSuperposeResult) {
      await $c.molstar.setSuperposeOverlayStyle?.($c.activeSuperposeStyle);
    }
    return { ...$c.activeSuperposeStyle };
  }

  function exportAlignedPdb() {
    if (!$c.activeSuperposeResult?.aligned_pdb_text) return false;
    if ($c.activeSuperposeInputKey && typeof $c.ui.getSuperposeRequest === 'function') {
      const currentKey = superposeRequestKey($c.ui.getSuperposeRequest());
      if (currentKey && currentKey !== $c.activeSuperposeInputKey) {
        return false;
      }
    }
    const filename = `${$c.activeSuperposeResult.mobile_id}_aligned_to_${$c.activeSuperposeResult.reference_id}.pdb`;
    void downloadBinaryFile(
      filename,
      'chemical/x-pdb;charset=utf-8',
      new TextEncoder().encode($c.activeSuperposeResult.aligned_pdb_text),
      { filterName: 'PDB Structure', extensions: ['pdb'] }
    ).catch($c.reportError);
    return true;
  }

  function focusSuperposePair(pair) {
    if (!pair) return false;
    return $c.focusResidue(pair.ref_chain, pair.ref_res_seq);
  }

  async function runPointMutationHandler(spec, { register = false, includePdb = true } = {}) {
    $c.ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running Mutation Lab.');
    }
    const useCofactor = !target.has_valid_ligand && Boolean($c.activeMutationCofactorTarget);
    if (!target.has_valid_ligand && !useCofactor) {
      throw new Error(
        `Complex "${$c.activeComplex || 'receptor'}" contains no active ligand atoms for Mutation Lab ΔΔG scoring.`
      );
    }
    const ctx = $c.snapshotWorkContext();
    const rev = $c.mutationGuard.next();
    const req = {
      complex_id: $c.activeComplex,
      mutation: spec,
      ligand_id: useCofactor ? $c.activeMutationCofactorTarget.selector : target.ligand_id,
      centered_ligand_coords: useCofactor ? null : target.centered_ligand_coords,
      ligand_target_mode: useCofactor ? $c.LIGAND_TARGET_MODES.COFACTOR : target.ligand_target_mode,
      register_mutant_complex: Boolean(register),
      include_pdb: Boolean(includePdb),
    };
    const report = await $c.bridge.mutateResidue(req);
    if (!$c.mutationGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'ligand')) {
      return null;
    }
    if ($c.molstarInitialized) {
      await $c.molstar.setMutationOverlay?.(report);
      $c.focusResidue(report.chain, report.res_seq);
    }
    return report;
  }

  async function runAlanineScanHandler(opts = {}) {
    $c.ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running Alanine Scan.');
    }
    const useCofactor = !target.has_valid_ligand && Boolean($c.activeMutationCofactorTarget);
    if (!target.has_valid_ligand && !useCofactor) {
      throw new Error(
        `Complex "${$c.activeComplex || 'receptor'}" contains no active ligand atoms for Alanine Scan.`
      );
    }
    const ctx = $c.snapshotWorkContext();
    const rev = $c.mutationGuard.next();
    const report = await $c.bridge.runAlanineScan({
      complex_id: $c.activeComplex,
      ligand_id: useCofactor ? $c.activeMutationCofactorTarget.selector : target.ligand_id,
      centered_ligand_coords: useCofactor ? null : target.centered_ligand_coords,
      ligand_target_mode: useCofactor ? $c.LIGAND_TARGET_MODES.COFACTOR : target.ligand_target_mode,
      pocket_radius_angstrom: Number(opts.pocket_radius_angstrom ?? 5.0),
      target_res_name: String(opts.target_res_name || 'ALA'),
    });
    if (!$c.mutationGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'ligand')) {
      return null;
    }
    return report;
  }

  async function loadRegisteredMutantHandler(report) {
    if (!report) return;
    try {
      $c.ui.clearError();
      let targetId = report.registered_complex_id;
      if (!targetId) {
        const regReport = await runPointMutationHandler(
          {
            chain: report.chain,
            res_seq: report.res_seq,
            ins_code: '',
            target_res_name: report.mut_res_name,
          },
          { register: true, includePdb: false },
        );
        targetId = regReport?.registered_complex_id;
      }
      if (!targetId) return;
      const complexes = await $c.bridge.listComplexes().catch(() => []);
      if (Array.isArray(complexes) && complexes.length > 0) {
        $c.complexInventory = complexes.map((c) => ({
          ...c,
          title: $c.COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
        }));
      }
      $c.ui.setComplexOptions($c.complexInventory, targetId);
      if ($c.molstarInitialized) await $c.molstar.clearMutationOverlay?.();
      await $c.selectComplex(targetId);
    } catch (err) {
      $c.reportError(err);
    }
  }

  function saveMutantPdbHandler(report) {
    if (!report?.mutant_pdb_text) return false;
    const slug = String(report.short_label || 'mutant').replace(/[^A-Za-z0-9_-]+/g, '_');
    const filename = `${report.complex_id || $c.activeComplex}_${slug}.pdb`;
    void downloadBinaryFile(
      filename,
      'chemical/x-pdb;charset=utf-8',
      new TextEncoder().encode(report.mutant_pdb_text),
      { filterName: 'PDB Structure', extensions: ['pdb'] }
    ).catch($c.reportError);
    return true;
  }

  async function discoverPocketsHandler() {
    $c.ui.clearError();
    const ctx = $c.snapshotWorkContext();
    const rev = $c.pocketGuard.next();
    const target = resolveActiveAnalyzeLigandRequest();
    const report = await $c.bridge.discoverPockets({
      complex_id: $c.activeComplex,
      grid_spacing_angstrom: 1.0,
      min_volume_angstrom3: 45.0,
      max_pockets: 10,
      ligand_id: target.ligand_id,
      centered_ligand_coords: target.centered_ligand_coords,
      ligand_target_mode: target.ligand_target_mode,
    });
    if (!$c.pocketGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'complex')) {
      return null;
    }
    const ctxTag = { ...ctx, analysisRev: rev };
    const taggedReport = {
      ...report,
      _context: ctxTag,
      pockets: (report.pockets || []).map((p) => ({ ...p, _context: ctxTag })),
    };
    if ($c.molstarInitialized) {
      await $c.molstar.setPocketOverlay?.(taggedReport.pockets);
    }
    return taggedReport;
  }

  function validatePocketContext(pocket, actionLabel = 'apply pocket') {
    const curComplex = $c.activeComplex ? String($c.activeComplex).toUpperCase() : '';
    const ctx = pocket?._context || null;
    if (ctx) {
      if (!$c.isWorkContextCurrent(ctx, 'complex')) {
        const src = ctx.complexId || 'previous receptor';
        return {
          ok: false,
          reason: `Cannot ${actionLabel}: pocket belongs to "${src}" (stale context), while active target is "${curComplex || 'none'}". Re-scan pockets on ${curComplex || 'the active receptor'} first.`,
        };
      }
      return { ok: true };
    }
    const explicitCid = pocket?.complex_id ? String(pocket.complex_id).toUpperCase() : '';
    if (explicitCid && explicitCid !== curComplex) {
      return {
        ok: false,
        reason: `Cannot ${actionLabel}: pocket belongs to "${explicitCid}", while active target is "${curComplex || 'none'}".`,
      };
    }
    if (!explicitCid && !ctx) {
      return {
        ok: false,
        reason: `Cannot ${actionLabel}: pocket payload is missing receptor context metadata for "${curComplex || 'active target'}". Re-scan pockets first.`,
      };
    }
    return { ok: true };
  }

  function focusPocketHandler(pocket) {
    if (!pocket || !$c.molstarInitialized) return false;
    const check = validatePocketContext(pocket, 'focus 3D pocket');
    if (!check.ok) {
      $c.reportError(new Error(check.reason));
      return false;
    }
    void $c.molstar.setPocketOverlay?.([pocket]);
    if (Array.isArray(pocket.center)) {
      $c.molstar.focusAtoms?.([pocket.center]);
    }
    return true;
  }

  function sendPocketToGridBoxHandler(pocket) {
    if (!pocket || !Array.isArray(pocket.center)) return false;
    const check = validatePocketContext(pocket, 'transfer pocket to Docking GridBox');
    if (!check.ok) {
      $c.reportError(new Error(check.reason));
      return false;
    }
    const size = Array.isArray(pocket.grid_box_size) ? pocket.grid_box_size : [20, 20, 20];
    void applyGridBox(
      {
        center: [...pocket.center],
        size: [...size],
        padding_angstrom: 4.0,
        visible: true,
      },
      { boxMode: 'custom', syncMode: true }
    );
    void $c.switchTab('docking');
    return true;
  }

  async function analyzeMedchemHandler() {
    $c.ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running MedChem profiling.');
    }
    const ctx = $c.snapshotWorkContext();
    const rev = $c.medchemGuard.next();
    const report = await $c.bridge.analyzeMedchem({
      complex_id: $c.activeComplex,
      ligand_id: target.ligand_id,
      centered_ligand_coords: target.centered_ligand_coords,
      ligand_target_mode: target.ligand_target_mode,
    });
    if (!$c.medchemGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'pose')) {
      return null;
    }
    return report;
  }

  async function mutateRgroupHandler(opts = {}) {
    $c.ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running R-Group design.');
    }
    const ctx = $c.snapshotWorkContext();
    const rev = $c.medchemGuard.next();
    const design = await $c.bridge.mutateLigandRgroup({
      complex_id: $c.activeComplex,
      ligand_id: target.ligand_id,
      centered_ligand_coords: target.centered_ligand_coords,
      ligand_target_mode: target.ligand_target_mode,
      anchor_atom_index: Number(opts.anchor_atom_index ?? 0),
      substituent_id: String(opts.substituent_id || 'ALL'),
      register_in_library: Boolean(opts.register_in_library),
    });
    if (!$c.medchemGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'pose')) {
      return null;
    }
    return design;
  }

  async function saveAnalogSdfHandler(analog, design) {
    try {
      let sdf = analog?.analog_sdf_text;
      if (!sdf && design) {
        const res = await mutateRgroupHandler({
          anchor_atom_index: design.anchor_atom_index,
          substituent_id: analog.substituent_id,
          register_in_library: false,
        });
        sdf = res?.analogs?.[0]?.analog_sdf_text;
      }
      if (!sdf) return;
      const fname = `${String(analog.analog_name || 'analog').replace(/[^A-Za-z0-9_-]+/g, '_')}.sdf`;
      await downloadBinaryFile(
        fname,
        'chemical/x-mdl-sdfile;charset=utf-8',
        new TextEncoder().encode(sdf),
        { filterName: 'SDF Molecule', extensions: ['sdf'] }
      );
    } catch (err) {
      $c.reportError(err);
    }
  }

  async function registerAnalogLibraryHandler(analog, design) {
    try {
      const res = await mutateRgroupHandler({
        anchor_atom_index: design.anchor_atom_index,
        substituent_id: analog.substituent_id,
        register_in_library: true,
      });
      await refreshLigandLibrary().catch(() => []);
      return Boolean(res?.analogs?.[0]?.registered_ligand_id);
    } catch (err) {
      $c.reportError(err);
      return false;
    }
  }

  async function extractPharmacophoreHandler({ fromMd = false } = {}) {
    $c.ui.clearError();
    const ctx = $c.snapshotWorkContext();
    const rev = $c.pharmacophoreGuard.next();
    if (fromMd) {
      if (!$c.mdSession?.session_id) {
        throw new Error('Load and analyze an MD trajectory in Tab 4 before extracting an MD dynamic pharmacophore.');
      }
      const model = await $c.bridge.extractPharmacophore({
        md_session_id: $c.mdSession.session_id,
        min_occupancy_pct: 45.0,
      });
      if (!$c.pharmacophoreGuard.isCurrent(rev) || ctx.mdSessionId !== ($c.mdSession?.session_id || null)) {
        return null;
      }
      return model;
    }
    const target = resolveActiveAnalyzeLigandRequest();
    if (target.requires_target_selection) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before extracting a 3D pharmacophore.');
    }
    const model = await $c.bridge.extractPharmacophore({
      complex_id: $c.activeComplex,
      ligand_id: target.ligand_id,
      centered_ligand_coords: target.centered_ligand_coords,
      ligand_target_mode: target.ligand_target_mode,
    });
    if (!$c.pharmacophoreGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'pose')) {
      return null;
    }
    return model;
  }

  function collectCandidatePosesForAudit() {
    if ($c.activeBatchRowFailed) return [];
    const poses = Array.isArray($c.activeDockingResult?.poses) ? $c.activeDockingResult.poses : [];
    return poses
      .slice(0, 10)
      .filter((p) => Array.isArray(p?.coords_centered) || ArrayBuffer.isView(p?.coords_centered))
      .map((p, idx) => ({
        pose_rank: Number(p.rank ?? idx + 1),
        label: `Pose #${Number(p.rank ?? idx + 1)}${Number.isFinite(Number(p.score_kcal_mol ?? p.native_score_kcal_mol)) ? ` (${Number(p.score_kcal_mol ?? p.native_score_kcal_mol).toFixed(1)})` : ''}`,
        score_kcal_mol: Number.isFinite(Number(p.score_kcal_mol ?? p.native_score_kcal_mol))
          ? Number(p.score_kcal_mol ?? p.native_score_kcal_mol)
          : null,
        centered_coords: Array.from(p.coords_centered),
      }));
  }

  function resolveActiveCrystalLigandResName() {
    if ($c.activeDockingResult?.crystal_ligand_res) {
      const s = String($c.activeDockingResult.crystal_ligand_res).trim();
      if (s) return s;
    }
    const curId = $c.activeComplex ? String($c.activeComplex).toUpperCase() : '';
    const meta =
      $c.complexInventory.find((c) => String(c.id || '').toUpperCase() === curId) ||
      $c.COMPLEX_CONFIGS[$c.activeComplex] ||
      $c.COMPLEX_CONFIGS[curId] ||
      {};
    const fromMeta = String(meta.ligand_res || meta.ligandRes || '').trim();
    if (fromMeta) return fromMeta;
    const fromPayload = String(
      $c.activeLoadedPayload?.parsedComplex?.summary?.ligand_res_name ||
        $c.activeLoadedPayload?.summary?.ligand_res_name ||
        $c.activeLoadedPayload?.parsedComplex?.ligand_res ||
        ''
    ).trim();
    if (fromPayload) return fromPayload;
    if (Number($c.activeReceptorPrep?.ligand_atoms || 0) > 0) return 'Ligand';
    return null;
  }

  function resolveActiveAnalyzeLigandRequest() {
    const isRedock = Boolean($c.activePose && $c.isRedockingPose($c.activePose, $c.activeDockingResult));
    const crystalLigRes = resolveActiveCrystalLigandResName();
    return $c.resolveAnalyzeLigandTargetState({
      activePose: $c.activePose,
      activeBatchRowFailed: $c.activeBatchRowFailed,
      activeBatchLigandId: $c.activeBatchLigandId,
      activeAnalyzeLigandTarget: $c.activeAnalyzeLigandTarget,
      isRedock,
      crystalLigandResName: crystalLigRes,
      mdActiveViewMode: $c.mdActiveViewMode,
    });
  }

  async function selectCrystalLigandForAnalyze() {
    const crystalLigRes = resolveActiveCrystalLigandResName();
    if (!crystalLigRes) return false;
    $c.activeBatchRowFailed = null;
    $c.activeBatchLigandId = null;
    $c.activeBatchLigandTopology = null;
    $c.activePose = null;
    $c.activeDockingResult = null;
    $c.activePoseComparisonReport = null;
    $c.ui.setPoseComparisonReport?.(null);
    $c.ui.setSelectedBatchLigandId?.(null);
    $c.ui.setDockingResult?.(null, null);
    $c.invalidateWorkContext('ligand');
    syncAnalyzeLigandTargetGuard();
    if ($c.molstarInitialized) {
      await $c.molstar.applyPoseCoords(null);
    }
    if ($c.studioInitialized) {
      await $c.engine.clearDockedLigandPose?.({ restoreCrystal: true });
      $c.studioLoadedPoseKey = null;
    }
    await Promise.all([
      refreshInteractions(null, null),
      refreshSequence(null, null).catch(() => null),
      refreshDiagram2d(null, null).catch(() => null),
    ]);
    syncResidueLabels();
    $c.updateMolstarPill();
    $c.bumpUiRevision();
    return true;
  }

  function resolveActiveOrganicCofactors() {
    const groups = Array.isArray($c.activeReceptorPrep?.het_groups) ? $c.activeReceptorPrep.het_groups : [];
    const seen = new Set();
    const out = [];
    for (const g of groups) {
      if (String(g?.role || '').toLowerCase() !== 'cofactor') continue;
      const resName = String(g.res_name || '').trim().toUpperCase();
      const chain = String(g.chain || 'A').trim();
      const resSeq = Number(g.res_seq);
      const ins = String(g.ins_code || '').trim();
      if (!resName || !Number.isFinite(resSeq)) continue;
      const selector = `${resName} ${chain}:${resSeq}${ins}`;
      if (seen.has(selector)) continue;
      seen.add(selector);
      out.push({ selector, label: selector, resName, chain, resSeq });
    }
    return out;
  }

  function syncAnalyzeLigandTargetGuard() {
    const target = resolveActiveAnalyzeLigandRequest();
    const crystalLigRes = resolveActiveCrystalLigandResName();
    if (target.requires_target_selection) {
      $c.activeMutationCofactorTarget = null;
      $c.ui.setAnalysisLigandTargetGuard?.({
        blocked: true,
        badge: 'No Pose',
        reason: target.block_reason,
        canSelectCrystal: Boolean(crystalLigRes),
        crystalLabel: crystalLigRes ? `Crystal ${crystalLigRes}` : 'Crystal Ligand',
        onSelectCrystal: () => {
          void selectCrystalLigandForAnalyze();
        },
      });
      return;
    }
    $c.ui.setAnalysisLigandTargetGuard?.(null);
    if (!target.has_valid_ligand) {
      const cofactors = resolveActiveOrganicCofactors();
      if ($c.activeMutationCofactorTarget) {
        const stillValid = cofactors.some((c) => c.selector === $c.activeMutationCofactorTarget.selector);
        if (!stillValid) $c.activeMutationCofactorTarget = null;
      }
      if ($c.activeMutationCofactorTarget) {
        $c.ui.setMutationLabLigandTargetGuard?.({
          blocked: false,
          cofactorTarget: $c.activeMutationCofactorTarget,
          onClearCofactor: () => {
            $c.activeMutationCofactorTarget = null;
            syncAnalyzeLigandTargetGuard();
          },
        });
      } else {
        const cofNote =
          cofactors.length > 0
            ? ` Retained organic cofactor(s) (${cofactors.map((c) => c.label).join(', ')}) remain part of the receptor — dock/load a ligand or explicitly target a cofactor below to score ΔΔG.`
            : ' Dock or load a ligand to compute binding ΔΔG and pocket Alanine scan.';
        $c.ui.setMutationLabLigandTargetGuard?.({
          blocked: true,
          badge: 'No Ligand',
          reason: `Complex "${$c.activeComplex || 'receptor'}" contains no active ligand atoms.${cofNote}`,
          canSelectCrystal: false,
          cofactors,
          onSelectCofactor: (cof) => {
            $c.activeMutationCofactorTarget = cof;
            syncAnalyzeLigandTargetGuard();
          },
        });
      }
    } else if ($c.activeMutationCofactorTarget) {
      $c.activeMutationCofactorTarget = null;
    }
  }

  async function loadDensityMapHandler(req = {}) {
    $c.ui.clearError();
    const ctx = $c.snapshotWorkContext();
    const rev = $c.densityGuard.next();
    const target = resolveActiveAnalyzeLigandRequest();
    const hasExplicitTargetOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined;
    const ligandId = req.ligand_id !== undefined ? req.ligand_id : target.ligand_id;
    const activeCoords =
      req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords;
    const ligandTargetMode =
      req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode;
    const targetLabel = req.target_label !== undefined ? req.target_label : target.target_label;
    const candidatePoses =
      target.requires_target_selection && !hasExplicitTargetOverride ? [] : req.candidate_poses;
    const isStillCurrent = () =>
      $c.densityGuard.isCurrent(rev) &&
      $c.isWorkContextCurrent(ctx, 'pose') &&
      ctx.analyzeLigandTarget === $c.activeAnalyzeLigandTarget;
    try {
      const report = await $c.bridge.loadDensityMap({
        ...req,
        ...(candidatePoses !== undefined ? { candidate_poses: candidatePoses } : {}),
        complex_id: req.complex_id || $c.activeComplex,
        ligand_id: ligandId,
        centered_ligand_coords: activeCoords,
        ligand_target_mode: ligandTargetMode,
        target_label: targetLabel,
      });
      if (!isStillCurrent()) return null;
      return report;
    } catch (err) {
      if (!isStillCurrent()) return null;
      throw err;
    }
  }

  async function recontourDensityMapHandler(req = {}) {
    $c.ui.clearError();
    const ctx = $c.snapshotWorkContext();
    const rev = $c.densityGuard.next();
    const target = resolveActiveAnalyzeLigandRequest();
    const hasExplicitTargetOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined;
    const ligandId = req.ligand_id !== undefined ? req.ligand_id : target.ligand_id;
    const activeCoords =
      req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords;
    const ligandTargetMode =
      req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode;
    const targetLabel = req.target_label !== undefined ? req.target_label : target.target_label;
    const candidatePoses =
      target.requires_target_selection && !hasExplicitTargetOverride ? [] : req.candidate_poses;
    const isStillCurrent = () =>
      $c.densityGuard.isCurrent(rev) &&
      $c.isWorkContextCurrent(ctx, 'pose') &&
      ctx.analyzeLigandTarget === $c.activeAnalyzeLigandTarget;
    try {
      const report = await $c.bridge.recontourDensityMap({
        ...req,
        ...(candidatePoses !== undefined ? { candidate_poses: candidatePoses } : {}),
        complex_id: req.complex_id || $c.activeComplex,
        ligand_id: ligandId,
        centered_ligand_coords: activeCoords,
        ligand_target_mode: ligandTargetMode,
        target_label: targetLabel,
      });
      if (!isStillCurrent()) return null;
      return report;
    } catch (err) {
      if (!isStillCurrent()) return null;
      throw err;
    }
  }

  async function analyzeHydrositeHandler(req = {}) {
    $c.ui.clearError();
    const ctx = $c.snapshotWorkContext();
    const rev = $c.hydrositeGuard.next();
    const target = resolveActiveAnalyzeLigandRequest();
    const effectiveMdSessionId =
      req.md_session_id !== undefined
        ? req.md_session_id
        : ($c.mdActiveViewMode && $c.mdSession?.session_id ? $c.mdSession.session_id : null);
    const hasExplicitOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined ||
      req.center_angstrom !== undefined ||
      Boolean(effectiveMdSessionId);
    if (target.requires_target_selection && !hasExplicitOverride) {
      throw new Error(target.block_reason || 'Select a valid pose, Crystal ligand, or MD trajectory before mapping pocket waters.');
    }
    const activeCoords =
      req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords;
    const activeLigId = req.ligand_id !== undefined ? req.ligand_id : target.ligand_id;
    const ligandTargetMode =
      req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode;
    const isStillCurrent = () =>
      $c.hydrositeGuard.isCurrent(rev) &&
      $c.isWorkContextCurrent(ctx, 'pose') &&
      ctx.analyzeLigandTarget === $c.activeAnalyzeLigandTarget &&
      ctx.mdSessionId === ($c.mdSession?.session_id || null);
    try {
      const report = await $c.bridge.analyzeHydrosite({
        ...req,
        complex_id: req.complex_id || $c.activeComplex,
        md_session_id: effectiveMdSessionId,
        ligand_id: activeLigId,
        centered_ligand_coords: activeCoords,
        ligand_target_mode: ligandTargetMode,
      });
      if (!isStillCurrent()) return null;
      return report;
    } catch (err) {
      if (!isStillCurrent()) return null;
      throw err;
    }
  }

  async function analyzePoseStrainHandler(req = {}) {
    $c.ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    const hasExplicitOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined;
    if (target.requires_target_selection && !hasExplicitOverride) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before checking pose strain.');
    }
    const ctx = $c.snapshotWorkContext();
    const rev = $c.trustShieldGuard.next();
    const report = await $c.bridge.analyzePoseStrain({
      ...req,
      complex_id: req.complex_id || $c.activeComplex,
      ligand_id: req.ligand_id !== undefined ? req.ligand_id : target.ligand_id,
      centered_ligand_coords:
        req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords,
      ligand_target_mode:
        req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode,
      candidate_poses: target.requires_target_selection && !hasExplicitOverride ? [] : req.candidate_poses,
    });
    if (!$c.trustShieldGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'pose')) return null;
    return report;
  }

  async function analyzeProtonationSensitivityHandler(req = {}) {
    $c.ui.clearError();
    const target = resolveActiveAnalyzeLigandRequest();
    const hasExplicitOverride =
      req.ligand_target_mode !== undefined ||
      req.ligand_id !== undefined ||
      req.centered_ligand_coords !== undefined;
    if (target.requires_target_selection && !hasExplicitOverride) {
      throw new Error(target.block_reason || 'Select a valid pose or Crystal ligand before running the pH matrix.');
    }
    const ctx = $c.snapshotWorkContext();
    const rev = $c.trustShieldGuard.next();
    const report = await $c.bridge.analyzeProtonationSensitivity({
      ...req,
      complex_id: req.complex_id || $c.activeComplex,
      ligand_id: req.ligand_id !== undefined ? req.ligand_id : target.ligand_id,
      centered_ligand_coords:
        req.centered_ligand_coords !== undefined ? req.centered_ligand_coords : target.centered_ligand_coords,
      ligand_target_mode:
        req.ligand_target_mode !== undefined ? req.ligand_target_mode : target.ligand_target_mode,
    });
    if (!$c.trustShieldGuard.isCurrent(rev) || !$c.isWorkContextCurrent(ctx, 'pose')) return null;
    return report;
  }

  async function sendMdMedoidsToEnsembleMatrixHandler() {
    if (!$c.mdSession?.session_id) return;
    try {
      $c.ui.clearError();
      const rep = await $c.bridge.exportMdMedoidsToEnsemble({
        session_id: $c.mdSession.session_id,
        max_conformations: 5,
        include_ligand_in_snapshot: false,
      });
      const complexes = await $c.bridge.listComplexes().catch(() => []);
      if (Array.isArray(complexes) && complexes.length > 0) {
        $c.complexInventory = complexes.map((c) => ({
          ...c,
          title: $c.COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
        }));
      }
      $c.ui.setComplexOptions($c.complexInventory, $c.activeComplex);
      $c.ui.clearMultiProteinTargets?.();
      for (const conf of rep.conformations || []) {
        $c.ui.addMultiProteinTarget?.(conf.complex_id);
        if (rep.shared_grid_box) {
          $c.receptorGridBoxes.set(conf.complex_id, {
            ...rep.shared_grid_box,
            box_mode: 'custom',
          });
        }
      }
      if (rep.shared_grid_box) {
        $c.ui.setMultiProteinTargetBoxes?.($c.receptorGridBoxes);
      }
      $c.ui.openEnsembleMatrixMode?.();
      await $c.switchTab('docking');
    } catch (err) {
      $c.reportError(err);
    }
  }

  async function fetchOnlineStructureHandler(req) {
    $c.ui.clearError();
    const rep = await $c.bridge.fetchOnlineStructure(req);
    if (rep?.is_alphafold) {
      $c.sessionMethodsLedger.fetchedAlphafoldIds.add(String(rep.resolved_id || req?.query || '').toUpperCase());
    } else if (rep?.resolved_id) {
      $c.sessionMethodsLedger.fetchedPdbIds.add(String(rep.resolved_id).toUpperCase());
    }
    const complexes = await $c.bridge.listComplexes().catch(() => []);
    if (Array.isArray(complexes) && complexes.length > 0) {
      $c.complexInventory = complexes.map((c) => ({
        ...c,
        title: $c.COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
      }));
    }
    $c.ui.setWelcomeVisible?.(false);
    $c.ui.setComplexOptions($c.complexInventory, rep.resolved_id);
    $c.ui.addMultiProteinTarget?.(rep.resolved_id);
    await $c.selectComplex(rep.resolved_id, { forceNewDocument: true });
    if (rep.is_alphafold) {
      const nextApp = $c.normalizeSceneAppearance({
        ...$c.activeSceneAppearance,
        components: {
          ...$c.activeSceneAppearance.components,
          surface: {
            ...$c.activeSceneAppearance.components?.surface,
            visible: true,
            colorMode: 'plddt',
          },
        },
      });
      await $c.updateSceneAppearance(nextApp);
    }
    return rep;
  }

  async function fetchOnlineLigandHandler(req) {
    $c.ui.clearError();
    const rep = await $c.bridge.fetchOnlineLigand(req);
    if (Array.isArray(rep?.ligand_ids)) {
      for (const lid of rep.ligand_ids) {
        $c.ligandLibrarySeq += 1;
        $c.ligandUploadRevMap.set(lid, $c.ligandLibrarySeq);
      }
      $c.invalidatePendingStereoConfirm('ligand library updated');
    }
    const libs = await refreshLigandLibrary().catch(() => []);
    if (Number(rep?.added_count || 0) > 0) {
      const src = String(req?.source || '').toLowerCase();
      if (src.includes('chembl')) {
        $c.sessionMethodsLedger.fetchedChemblCount += Number(rep.added_count || 0);
      } else {
        $c.sessionMethodsLedger.fetchedPubchemCount += Number(rep.added_count || 0);
      }
    }
    if (Array.isArray(rep?.ligand_ids) && rep.ligand_ids.length > 0) {
      const idSet = new Set(rep.ligand_ids);
      const addedItems = libs.filter((it) => idSet.has(it.ligand_id));
      if (addedItems.length > 0) {
        $c.ui.notifyLigandsImported?.({
          addedItems,
          sourceFiles: [rep.query ? `${rep.query}.sdf` : 'online_pubchem.sdf'],
        });
      }
    }
    return rep;
  }

  async function generate3dConformerHandler(req) {
    $c.ui.clearError();
    const rep = await $c.bridge.generate3dConformer(req);
    const ids = rep?.added_ligand_id ? [rep.added_ligand_id] : [];
    for (const lid of ids) {
      $c.ligandLibrarySeq += 1;
      $c.ligandUploadRevMap.set(lid, $c.ligandLibrarySeq);
    }
    if (ids.length > 0) {
      $c.invalidatePendingStereoConfirm('offline 3D conformer generated');
    }
    const libs = await refreshLigandLibrary().catch(() => []);
    if (ids.length > 0) {
      const idSet = new Set(ids);
      const addedItems = libs.filter((it) => idSet.has(it.ligand_id));
      if (addedItems.length > 0) {
        $c.ui.notifyLigandsImported?.({
          addedItems,
          sourceFiles: [`${rep.name || 'smiles_3d'}.sdf`],
        });
      }
    }
    return {
      ...rep,
      ligand_ids: ids,
      added_count: ids.length,
      is_3d_conformer: true,
      compute_ms: rep?.elapsed_ms ?? 0,
    };
  }

  async function runKiteScriptHandler(scriptText) {
    const rep = await $c.bridge.runKiteScript({
      script: String(scriptText || ''),
      complex_id: $c.activeComplex || null,
    });
    const actions = Array.isArray(rep?.actions) ? rep.actions : [];
    for (const act of actions) {
      if (!act || typeof act !== 'object') continue;
      if (act.kind === 'select' && Array.isArray(act.residue_keys) && $c.molstarInitialized) {
        if (act.residue_keys.length > 0) {
          $c.molstar.focusResidue?.(act.residue_keys[0]);
        }
      } else if (act.kind === 'zoom' && $c.molstarInitialized) {
        if (Array.isArray(act.residue_keys) && act.residue_keys.length > 0) {
          $c.molstar.focusResidue?.(act.residue_keys[0]);
        } else {
          $c.molstar.resetCamera?.();
        }
      } else if (act.kind === 'show' || act.kind === 'hide') {
        const visible = act.kind === 'show';
        const t = String(act.target || '').toLowerCase();
        const nextApp = $c.normalizeSceneAppearance($c.activeSceneAppearance);
        if (t === 'surface') {
          nextApp.showSurface = visible;
          if (nextApp.components?.surface) nextApp.components.surface.visible = visible;
        } else if (t === 'cartoon') {
          nextApp.proteinStyle = visible ? 'cartoon' : 'hidden';
          if (nextApp.components?.protein) nextApp.components.protein.visible = visible;
        } else if (t === 'water') {
          nextApp.showWater = visible;
          if (nextApp.components?.water) nextApp.components.water.visible = visible;
        } else if (t === 'ligand') {
          if (nextApp.components?.ligand) nextApp.components.ligand.visible = visible;
        }
        $c.activeSceneAppearance = nextApp;
        $c.ui.setSceneAppearance?.($c.activeSceneAppearance);
        if ($c.molstarInitialized) {
          await $c.molstar.applySceneAppearance?.($c.extractScientificAppearanceForMolstar($c.activeSceneAppearance));
        }
      } else if (act.kind === 'color' && act.value) {
        const val = String(act.value);
        const tgt = String(act.target || '').toLowerCase();
        const sciMaps = new Set(['electrostatic', 'hydrophobic', 'sasa', 'plddt', 'chain']);
        const nextApp = $c.normalizeSceneAppearance($c.activeSceneAppearance);
        if (sciMaps.has(val) || tgt === 'surface') {
          nextApp.showSurface = true;
          nextApp.surfaceColorMode = sciMaps.has(val) ? val : 'uniform';
          if (nextApp.components?.surface) {
            nextApp.components.surface.visible = true;
            if (!sciMaps.has(val) && val.startsWith('#')) {
              nextApp.components.surface.color = val;
            }
          }
        } else if (val.startsWith('#')) {
          if (tgt === 'ligand' && nextApp.components?.ligand) {
            nextApp.components.ligand.color = val;
          } else if (nextApp.components?.protein) {
            nextApp.components.protein.color = val;
          }
        }
        $c.activeSceneAppearance = nextApp;
        $c.ui.setSceneAppearance?.($c.activeSceneAppearance);
        if ($c.molstarInitialized) {
          await $c.molstar.applySceneAppearance?.($c.extractScientificAppearanceForMolstar($c.activeSceneAppearance));
        }
      } else if (act.kind === 'box_auto') {
        const pad = Number(act.numbers?.[0] ?? 4.0);
        await runAutoBox(pad);
      } else if (act.kind === 'box_blind') {
        const pad = Number(act.numbers?.[0] ?? 4.0);
        await runBlindBox(pad);
      } else if (act.kind === 'box_set' && Array.isArray(act.numbers) && act.numbers.length >= 6) {
        await applyGridBox(
          {
            center: [act.numbers[0], act.numbers[1], act.numbers[2]],
            size: [act.numbers[3], act.numbers[4], act.numbers[5]],
            padding_angstrom: 4.0,
            visible: true,
          },
          { boxMode: 'custom', syncMode: true }
        );
      } else if (act.kind === 'preset' && act.value) {
        await $c.selectPreset(act.value, { applyVisibility: true });
      } else if (act.kind === 'tab' && act.value) {
        await $c.switchTab(act.value);
      } else if (act.kind === 'triage' && act.target && act.value) {
        $c.ui.setBatchHitTriage?.(act.target, act.value, act.note ?? undefined);
      } else if (act.kind === 'add_conformer') {
        await refreshLigandLibrary().catch(() => []);
      } else if (act.kind === 'clear' && act.target === 'scene') {
        await clearWorkspaceHandler();
      }
    }
    return rep;
  }

  async function uploadMobileReceptorFile(fileInfo) {
    try {
      $c.ui.clearError();
      const res = await $c.bridge.uploadReceptor(fileInfo);
      if (fileInfo?.filename) {
        $c.sessionMethodsLedger.uploadedReceptorNames.add(String(fileInfo.filename));
      }
      const complexes = await $c.bridge.listComplexes().catch(() => []);
      if (Array.isArray(complexes) && complexes.length > 0) {
        $c.complexInventory = complexes.map((c) => ({
          ...c,
          title: $c.COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
        }));
      }
      $c.ui.setComplexOptions($c.complexInventory, $c.activeComplex);
      $c.ui.setSuperposeMobileSelection?.(res.summary.id);
      return res;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  function inferFileFilter(filename) {
    const extMatch = String(filename || '').toLowerCase().match(/\.([a-z0-9]+)$/);
    const ext = extMatch ? extMatch[1] : '';
    const map = {
      svg: { filterName: 'SVG Vector Image', extensions: ['svg'] },
      png: { filterName: 'PNG Image', extensions: ['png'] },
      csv: { filterName: 'CSV Spreadsheet', extensions: ['csv'] },
      xlsx: { filterName: 'Excel Workbook', extensions: ['xlsx'] },
      pdb: { filterName: 'PDB Structure', extensions: ['pdb'] },
      json: { filterName: 'JSON File', extensions: ['json'] },
      txt: { filterName: 'Text File', extensions: ['txt'] },
      glb: { filterName: 'glTF Binary Model', extensions: ['glb'] },
      mp4: { filterName: 'MP4 Video (H.264)', extensions: ['mp4'] },
      zip: { filterName: 'ZIP Archive', extensions: ['zip'] },
    };
    return map[ext] || (ext ? { filterName: `${ext.toUpperCase()} File`, extensions: [ext] } : {});
  }

  async function downloadBinaryFile(filename, mimeType, bytes, opts = {}) {
    const payload = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
    const inferred = inferFileFilter(filename);
    const filterName = opts.filterName ?? inferred.filterName ?? null;
    const extensions = opts.extensions ?? inferred.extensions ?? [];

    if (typeof $c.bridge.saveExportedFile === 'function') {
      const nativeRes = await $c.bridge.saveExportedFile({
        filename,
        bytes: payload,
        filterName,
        extensions,
      });
      if (nativeRes !== null && nativeRes !== undefined) {
        return nativeRes;
      }
    }

    if (typeof document === 'undefined' || typeof Blob === 'undefined' || typeof URL === 'undefined') {
      return { saved: false, cancelled: false, path: null, bytes_written: 0 };
    }
    if (typeof document.createElement !== 'function' || typeof URL.createObjectURL !== 'function') {
      return { saved: false, cancelled: false, path: null, bytes_written: 0 };
    }
    const blob = new Blob([payload], { type: mimeType });
    const href = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = href;
    a.download = filename;
    document.body?.appendChild?.(a);
    a.click();
    a.remove?.();
    setTimeout(() => URL.revokeObjectURL(href), 1000);
    return { saved: true, cancelled: false, path: filename, bytes_written: payload.byteLength };
  }

  async function refreshLigandLibrary() {
    const items = await $c.bridge.listLigands();
    $c.ligandLibrary = Array.isArray(items) ? items : [];
    $c.ui.setLigandLibrary($c.ligandLibrary);
    return $c.ligandLibrary;
  }

  async function uploadReceptorFile(fileInfo) {
    try {
      $c.ui.clearError();
      const res = await $c.bridge.uploadReceptor(fileInfo);
      if (fileInfo?.filename) {
        $c.sessionMethodsLedger.uploadedReceptorNames.add(String(fileInfo.filename));
      }
      $c.receptorUploadSeq += 1;
      $c.invalidatePendingStereoConfirm('receptor uploaded', { showNotice: false });
      const complexes = await $c.bridge.listComplexes().catch(() => []);
      if (Array.isArray(complexes) && complexes.length > 0) {
        $c.complexInventory = complexes.map((c) => ({
          ...c,
          title: $c.COMPLEX_CONFIGS[c.id]?.title || c.title || c.id,
        }));
      }
      $c.ui.setComplexOptions($c.complexInventory, res.summary.id);
      $c.ui.addMultiProteinTarget?.(res.summary.id);
      // MOD-01: A newly uploaded independent receptor scene starts cleanly in Scientific mode.
      if (!fileInfo?.preserveStudioMode && $c.activeSceneAppearance.studioMode !== 'scientific') {
        await $c.switchStudioMode('scientific');
      }
      await $c.selectComplex(res.summary.id, { forceNewDocument: true });
      return res;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function uploadLigandFiles(files) {
    try {
      $c.ui.clearError();
      const list = Array.isArray(files) ? files : [files];
      const added = [];
      const skipped = [];
      let totalCount = $c.ligandLibrary.length;
      for (const f of list) {
        if (!f) continue;
        const res = await $c.bridge.uploadLigands(f);
        if (Array.isArray(res?.added)) {
          added.push(...res.added);
          for (const item of res.added) {
            if (item?.ligand_id) {
              $c.ligandLibrarySeq += 1;
              $c.ligandUploadRevMap.set(item.ligand_id, $c.ligandLibrarySeq);
            }
          }
        }
        if (Array.isArray(res?.skipped)) skipped.push(...res.skipped);
        if (res?.total_library_count !== undefined) totalCount = res.total_library_count;
      }
      if (added.length > 0) {
        $c.sessionMethodsLedger.uploadedLigandCount += added.length;
        $c.invalidatePendingStereoConfirm('ligand uploaded or updated');
      }
      await refreshLigandLibrary();
      if (added.length > 0) {
        $c.ui.notifyLigandsImported?.({
          addedItems: added,
          sourceFiles: list.map((f) => f?.filename || '').filter(Boolean),
        });
      }
      if (skipped.length > 0) {
        $c.ui.showError(`Skipped ligand records: ${skipped.join('; ')}`);
      }
      return { added, skipped, total_library_count: totalCount };
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function removeLigandItem(ligandId) {
    try {
      $c.ui.clearError();
      const removed = await $c.bridge.removeLigand(ligandId);
      $c.ligandLibrarySeq += 1;
      $c.ligandUploadRevMap.delete(ligandId);
      $c.invalidatePendingStereoConfirm('ligand removed');
      if ($c.activeBatchLigandId === ligandId) {
        $c.activeBatchLigandId = null;
        $c.activeBatchLigandTopology = null;
      }
      await refreshLigandLibrary();
      return removed;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function clearLigandLibrary() {
    try {
      $c.ui.clearError();
      const cleared = await $c.bridge.clearLigands();
      $c.ligandLibrarySeq += 1;
      $c.ligandUploadRevMap.clear();
      $c.invalidatePendingStereoConfirm('ligand library cleared');
      $c.activeBatchLigandId = null;
      $c.activeBatchLigandTopology = null;
      await refreshLigandLibrary();
      return cleared;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }

  async function refreshReceptorPrep(prepConfig = $c.ui.getPrepConfig()) {
    if (!$c.activeComplex) return null;
    try {
      $c.ui.clearError();
      const gb =
        $c.activeGridBox && Array.isArray($c.activeGridBox.center) && Array.isArray($c.activeGridBox.size)
          ? $c.activeGridBox
          : null;
      const prep = await $c.bridge.getReceptorPrep($c.activeComplex, prepConfig, gb);
      $c.activeReceptorPrep = prep;
      $c.ui.setReceptorPrep(prep);
      syncAnalyzeLigandTargetGuard();
      return prep;
    } catch (err) {
      $c.reportError(err);
      return null;
    }
  }

  async function runApexDoctor(req = {}) {
    let failed = false;
    let errorMessage = '';
    try {
      $c.ui.clearError();
      $c.ui.setTab5Busy?.(true, 'Verifying GPU & weights...', { action: 'doctor' });
      const report = await $c.bridge.runApexDoctor(req);
      const summaryLines = [
        `binary: ${report.binary_path}`,
        `version: ${report.version} (${report.os}/${report.arch})`,
        `device: requested=${report.requested_device}, selected=${report.cnn_device} (cuda_build=${report.cuda_build_enabled})`,
        report.onnx_runtime ? `onnx_runtime: ${report.onnx_runtime}` : null,
        `cpu_workers: ${report.default_cpu_workers} (${report.default_cpu_resource_percentage}%)`,
        `cnn_smoke_passed: ${report.cnn_smoke_passed} (${report.status})`,
        report.cuda_fallback_reason ? `cuda_fallback_reason: ${report.cuda_fallback_reason}` : null,
        report.error ? `error: ${report.error}` : null,
      ]
        .filter(Boolean)
        .join('\n');
      $c.ui.setApexDiagnostic('Doctor (kite doctor)', summaryLines);
      $c.ui.setDoctorReport?.(report);
      return report;
    } catch (err) {
      failed = true;
      errorMessage = err?.message || String(err);
      $c.reportError(err);
      throw err;
    } finally {
      $c.ui.setTab5Busy?.(false, '', failed ? { failed: true, errorMessage } : {});
    }
  }

  async function runApexCalibrate(req = {}) {
    try {
      $c.ui.clearError();
      const merged = {
        complex_id: req.complex_id ?? $c.activeComplex,
        ...req,
      };
      const report = await $c.bridge.runApexCalibrate(merged);
      $c.activeCapabilities = await $c.bridge.getDockingCapabilities().catch(() => $c.activeCapabilities);
      $c.ui.setCapabilities($c.activeCapabilities);
      const summary = [
        `version: ${report.kite_version}`,
        `saved_path: ${report.saved_path}`,
        `cnn_device: ${report.cnn_device} · logical_cpus: ${report.logical_cpus}`,
        `recommended_resources: [${(report.recommended_resources || []).join(', ')}]%`,
        `cnn_smoke_seconds: ${Number(report.cnn_smoke_seconds || 0).toFixed(2)}s`,
        report.cuda_fallback_reason ? `cuda_fallback_reason: ${report.cuda_fallback_reason}` : null,
      ]
        .filter(Boolean)
        .join('\n');
      $c.ui.setApexDiagnostic('Host Calibration (kite calibrate)', summary);
      return report;
    } catch (err) {
      $c.reportError(err);
      throw err;
    }
  }
  return { ensureStudioEngine, ensureStudioReady, applyGridBox, runAutoBox, runBlindBox, refreshInteractions, refreshSequence, selectAnalyzeLigandTarget, refreshDiagram2d, syncResidueLabels, setResidueLabelConfig, setMeasurementMode, measureGeometry, measureInteractionContact, handlePickAtomFrom3D, removeMeasurement, clearMeasurements, superposeRequestKey, runSuperpose, clearSuperpose, applySuperposeOverlayStyle, exportAlignedPdb, focusSuperposePair, runPointMutationHandler, runAlanineScanHandler, loadRegisteredMutantHandler, saveMutantPdbHandler, discoverPocketsHandler, validatePocketContext, focusPocketHandler, sendPocketToGridBoxHandler, analyzeMedchemHandler, mutateRgroupHandler, saveAnalogSdfHandler, registerAnalogLibraryHandler, extractPharmacophoreHandler, collectCandidatePosesForAudit, resolveActiveCrystalLigandResName, resolveActiveAnalyzeLigandRequest, selectCrystalLigandForAnalyze, resolveActiveOrganicCofactors, syncAnalyzeLigandTargetGuard, loadDensityMapHandler, recontourDensityMapHandler, analyzeHydrositeHandler, analyzePoseStrainHandler, analyzeProtonationSensitivityHandler, sendMdMedoidsToEnsembleMatrixHandler, fetchOnlineStructureHandler, fetchOnlineLigandHandler, generate3dConformerHandler, runKiteScriptHandler, uploadMobileReceptorFile, inferFileFilter, downloadBinaryFile, refreshLigandLibrary, uploadReceptorFile, uploadLigandFiles, removeLigandItem, clearLigandLibrary, refreshReceptorPrep, runApexDoctor, runApexCalibrate };
}
