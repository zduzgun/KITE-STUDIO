// SPDX-License-Identifier: Apache-2.0
// Panel resets, custom search wiring, residue labels, tune panel, and Studio appearance controls.

export function createStudioAppearanceController($c) {
  function resetAllAnalysisPanels({ scope = 'complex' } = {}) {
    if (scope === 'complex') {
      $c.pocketHunterCtrl?.reset?.();
      $c.mutationLabCtrl?.reset?.({ clearResidues: true });
      $c.medchemLabCtrl?.reset?.();
      $c.pharmacophoreCtrl?.reset?.();
      $c.densityStudioCtrl?.reset?.();
      $c.hydrositeCtrl?.reset?.();
      $c.trustShieldCtrl?.reset?.();
      $c.poseComparisonPanel?.setReport?.(null);
      $c.poseComparisonPanel?.setBusy?.(false);
    } else if (scope === 'ligand') {
      $c.mutationLabCtrl?.reset?.({ clearResidues: false });
      $c.medchemLabCtrl?.reset?.();
      $c.pharmacophoreCtrl?.reset?.();
      $c.densityStudioCtrl?.reset?.();
      $c.hydrositeCtrl?.reset?.();
      $c.trustShieldCtrl?.reset?.();
    } else if (scope === 'pose') {
      $c.mutationLabCtrl?.reset?.({ clearResidues: false });
      $c.medchemLabCtrl?.reset?.();
      $c.pharmacophoreCtrl?.reset?.();
      $c.densityStudioCtrl?.reset?.();
      $c.hydrositeCtrl?.reset?.({ reason: 'pose_changed' });
      $c.trustShieldCtrl?.reset?.();
    } else if (scope === 'md') {
      $c.hydrositeCtrl?.reset?.({ reason: 'md_changed' });
    }
  }

  // Complex selector
  $c.complexSelect.addEventListener('change', () => {
    if ($c.complexSelect.value) {
      resetAllAnalysisPanels({ scope: 'complex' });
      $c.onComplexChange?.($c.complexSelect.value);
    }
  });

  // Grid Box actions
  $c.btnGridBoxToggle.addEventListener('click', () => {
    $c.gridBoxState.visible = !$c.gridBoxState.visible;
    $c.btnGridBoxToggle.textContent = $c.gridBoxState.visible ? 'Box: Visible' : 'Box: Hidden';
    $c.btnGridBoxToggle.classList.toggle('active', $c.gridBoxState.visible);
    $c.onGridBoxChange?.({
      ...$c.gridBoxState,
      center: [...$c.gridBoxState.center],
      size: [...$c.gridBoxState.size],
    });
  });

  $c.btnAutoBox.addEventListener('click', () => {
    const pad = Math.max(0, Math.min(40, parseFloat($c.paddingInput.value) || 4.0));
    $c.onAutoGridBox?.(pad);
  });

  $c.btnBlindBox?.addEventListener('click', () => {
    const pad = Math.max(0, Math.min(40, parseFloat($c.paddingInput.value) || 4.0));
    $c.onBlindGridBox?.(pad);
  });

  $c.btnExportBoxJson?.addEventListener('click', () => {
    const content = `${JSON.stringify(
      {
        center_A: $c.gridBoxState.center.map((v) => Number(v.toFixed(3))),
        size_A: $c.gridBoxState.size.map((v) => Number(v.toFixed(3))),
      },
      null,
      2
    )}\n`;
    $c.onExportPocketFile?.({
      format: 'box_json',
      filename: 'box.json',
      mimeType: 'application/json',
      content,
    });
    if (!$c.onExportPocketFile) $c.triggerTextDownload('box.json', 'application/json', content);
  });

  $c.btnExportConfigTxt?.addEventListener('click', () => {
    const [cx, cy, cz] = $c.gridBoxState.center.map((v) => Number(v).toFixed(3));
    const [sx, sy, sz] = $c.gridBoxState.size.map((v) => Number(v).toFixed(3));
    const content = [
      `center_x = ${cx}`,
      `center_y = ${cy}`,
      `center_z = ${cz}`,
      `size_x = ${sx}`,
      `size_y = ${sy}`,
      `size_z = ${sz}`,
      '',
    ].join('\n');
    $c.onExportPocketFile?.({
      format: 'config_txt',
      filename: 'config.txt',
      mimeType: 'text/plain',
      content,
    });
    if (!$c.onExportPocketFile) $c.triggerTextDownload('config.txt', 'text/plain', content);
  });

  // Prep Settings change wiring
  [
    $c.prepWaterMode,
    $c.prepCofactorMode,
    $c.prepMetalMode,
    $c.prepProtonationMode,
    $c.prepFlexMode,
    $c.prepFlexResidues,
    $c.prepLigStripH,
    $c.prepLigCharges,
    $c.prepLigTorsion,
    $c.prepLigCoordMode,
    $c.prepLigAllowLossyStereoH,
  ]
    .filter(Boolean)
    .forEach((el) => {
      el.addEventListener('change', () => {
        $c.syncFlexResiduesState();
        $c.notifyDockingSettingsChanged('preparation settings changed');
        $c.onPrepConfigChange?.($c.readPrepConfig());
      });
    });

  // Discovered binary selector & explicit paths
  $c.dockDiscoveredBinSelect?.addEventListener('change', () => {
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('docking binary changed');
  });

  $c.dockKiteBinInput?.addEventListener('change', () => {
    $c.onBinaryPathChange?.('kite', $c.readOptionalText($c.dockKiteBinInput));
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('KITE binary path changed');
  });

  $c.dockVinaBinInput?.addEventListener('change', () => {
    $c.onBinaryPathChange?.('vina', $c.readOptionalText($c.dockVinaBinInput));
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('Vina binary path changed');
  });

  $c.btnBrowseKiteBin?.addEventListener('click', async () => {
    const picked = await $c.onPickBinaryFile?.('kite');
    if (typeof picked === 'string' && picked.trim().length > 0 && $c.dockKiteBinInput) {
      $c.dockKiteBinInput.value = picked.trim();
      $c.onBinaryPathChange?.('kite', picked.trim());
      $c.syncDockProfileAndPipeline();
      $c.notifyDockingSettingsChanged('KITE binary path changed');
    }
  });

  $c.btnBrowseVinaBin?.addEventListener('click', async () => {
    const picked = await $c.onPickBinaryFile?.('vina');
    if (typeof picked === 'string' && picked.trim().length > 0 && $c.dockVinaBinInput) {
      $c.dockVinaBinInput.value = picked.trim();
      $c.onBinaryPathChange?.('vina', picked.trim());
      $c.syncDockProfileAndPipeline();
      $c.notifyDockingSettingsChanged('Vina binary path changed');
    }
  });

  $c.dockLigandSelect?.addEventListener('change', () => {
    const val = String($c.dockLigandSelect.value || '').trim();
    $c.dockTargetLigandId = val.length > 0 ? val : null;
    $c.syncRunDockingButtonLabel();
    $c.refreshLigandAuditTargetNote();
    $c.notifyDockingSettingsChanged('target ligand changed');
  });

  $c.mount.querySelectorAll('[data-dock-pipeline]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $c.dockUserTouchedPipeline = true;
      $c.dockPipeline = btn.dataset.dockPipeline || 'dock';
      if ($c.errorBanner) $c.errorBanner.style.display = 'none';
      $c.syncDockProfileAndPipeline();
      $c.notifyDockingSettingsChanged(`engine pipeline changed to ${$c.dockPipeline}`);
    });
  });

  $c.dockPipelineSelect?.addEventListener('change', () => {
    $c.dockUserTouchedPipeline = true;
    $c.dockPipeline = $c.dockPipelineSelect.value || 'dock';
    if ($c.errorBanner) $c.errorBanner.style.display = 'none';
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged(`engine pipeline changed to ${$c.dockPipeline}`);
  });

  $c.dockVinaScoringSelect?.addEventListener('change', () => {
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('Vina scoring function changed');
  });

  $c.dockExhaustivenessInput?.addEventListener('input', () => {
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('exhaustiveness changed');
  });

  $c.dockExhaustivenessInput?.addEventListener('change', () => {
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('exhaustiveness changed');
  });

  $c.dockAdgpuDevnumSelect?.addEventListener('change', () => {
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('AutoDock-GPU device changed');
  });
  $c.dockAdgpuNrunInput?.addEventListener('change', () => {
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('AutoDock-GPU nrun changed');
  });
  $c.btnBrowseAutogridBin?.addEventListener('click', async () => {
    if (!$c.onPickBinaryFile || !$c.dockAutogridBinInput) return;
    const picked = await $c.onPickBinaryFile('autogrid4');
    if (picked) {
      $c.dockAutogridBinInput.value = picked;
      $c.notifyDockingSettingsChanged('AutoGrid4 binary path changed');
    }
  });

  $c.dockSeedInput?.addEventListener('input', () => {
    $c.notifyDockingSettingsChanged('docking seed changed');
  });
  $c.dockSeedInput?.addEventListener('change', () => {
    $c.notifyDockingSettingsChanged('docking seed changed');
  });

  $c.dockAllPosesChk?.addEventListener('change', () => {
    $c.dockExportAllPoses = Boolean($c.dockAllPosesChk.checked);
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('export-all-poses changed');
  });

  $c.dockUseCalibrationChk?.addEventListener('change', () => {
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('calibration setting changed');
  });

  $c.dockThreadsSelect?.addEventListener('change', () => {
    $c.syncScorerChips();
    $c.syncBatchEngineSummary();
    $c.campaignWizard?.onEngineChanged?.();
    $c.notifyDockingSettingsChanged('threads changed');
  });
  $c.dockDeviceSelect?.addEventListener('change', () => {
    $c.syncScorerChips();
    $c.syncBatchEngineSummary();
    $c.campaignWizard?.onEngineChanged?.();
    $c.notifyDockingSettingsChanged('compute device changed');
  });
  $c.dockResourcesSelect?.addEventListener('change', () => {
    $c.syncScorerChips();
    $c.syncBatchEngineSummary();
    $c.campaignWizard?.onEngineChanged?.();
    $c.notifyDockingSettingsChanged('resources limit changed');
  });
  $c.dockModesInput?.addEventListener('input', () => {
    $c.syncScorerChips();
    $c.syncBatchEngineSummary();
    $c.campaignWizard?.onEngineChanged?.();
    $c.notifyDockingSettingsChanged('num_modes changed');
  });
  $c.dockModesInput?.addEventListener('change', () => {
    $c.syncScorerChips();
    $c.syncBatchEngineSummary();
    $c.campaignWizard?.onEngineChanged?.();
    $c.notifyDockingSettingsChanged('num_modes changed');
  });
  $c.batchJobsSelect?.addEventListener('change', () => {
    $c.syncScorerChips();
    $c.syncBatchEngineSummary();
    $c.campaignWizard?.onEngineChanged?.();
    $c.notifyDockingSettingsChanged('batch jobs changed');
  });
  $c.mount.querySelector('#dock-affinity-enabled')?.addEventListener('change', () => {
    $c.syncScorerChips();
    $c.syncBatchEngineSummary();
    $c.campaignWizard?.onEngineChanged?.();
    $c.notifyDockingSettingsChanged('affinity scoring toggled');
  });
  $c.mount.querySelector('#dock-affinity-mode')?.addEventListener('change', () => {
    $c.syncScorerChips();
    $c.syncBatchEngineSummary();
    $c.campaignWizard?.onEngineChanged?.();
    $c.notifyDockingSettingsChanged('affinity mode changed');
  });

  $c.btnDockModeSingle?.addEventListener('click', () => $c.applyDockWorkflowMode('single'));
  $c.btnDockModeBatch?.addEventListener('click', () => $c.applyDockWorkflowMode('batch'));
  $c.dockAdvancedDetails?.addEventListener('toggle', () => {
    if ($c.dockWorkflowMode !== 'batch' && $c.dockBatchTuningWrap) {
      $c.dockBatchTuningWrap.style.display = $c.dockAdvancedDetails.open ? '' : 'none';
    }
  });

  // Docking profile preset chips
  $c.mount.querySelectorAll('[data-dock-profile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      const p = btn.dataset.dockProfile;
      if (!$c.PROFILE_ENGINE_PRESETS[p]) return;
      $c.dockProfile = p;
      $c.dockSearch = { ...$c.PROFILE_ENGINE_PRESETS[p] };
      $c.affinityPanel.onProfileSelected(p);
      $c.syncDockProfileAndPipeline();
      $c.notifyDockingSettingsChanged(`docking profile changed to ${p}`);
    });
  });

  // Search component chips -> independent per-component toggle (click) & solo (dblclick or Shift/Alt+click)
  function applyCustomSearchSelection(nextSearch, reason) {
    if ($c.searchConfigToEngineNames(nextSearch).length === 0) {
      return false;
    }
    $c.dockSearch = { ...nextSearch };
    const matchedPreset = $c.matchPresetForSearchConfig($c.dockSearch);
    $c.dockProfile = matchedPreset || $c.KiteProfile.Custom;
    if (matchedPreset) {
      $c.affinityPanel.onProfileSelected(matchedPreset);
    }
    $c.syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged(reason);
    return true;
  }

  $c.mount.querySelectorAll('[data-dock-comp]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      if (btn.disabled || $c.dockPipeline !== 'dock') return;
      const comp = String(btn.dataset.dockComp || '').toLowerCase();
      const searchKey = $c.DOCK_COMP_TO_SEARCH_KEY[comp];
      if (!searchKey) return;
      const soloRequested = Boolean(e?.shiftKey || e?.altKey);
      const nextSearch = soloRequested
        ? {
            kite3_grid_lbfgs: false,
            qvina_mc_bfgs: false,
            gnina_physics_search: false,
            kite_ga_chemplp: false,
            kite2_diffusion: false,
            [searchKey]: true,
          }
        : {
            ...$c.dockSearch,
            [searchKey]: !$c.dockSearch[searchKey],
          };
      applyCustomSearchSelection(
        nextSearch,
        soloRequested
          ? `solo search component ${comp}`
          : `toggled search component ${comp} ${nextSearch[searchKey] ? 'on' : 'off'}`
      );
    });
    btn.addEventListener('dblclick', () => {
      if (btn.disabled || $c.dockPipeline !== 'dock') return;
      const comp = String(btn.dataset.dockComp || '').toLowerCase();
      const searchKey = $c.DOCK_COMP_TO_SEARCH_KEY[comp];
      if (!searchKey) return;
      const soloSearch = {
        kite3_grid_lbfgs: false,
        qvina_mc_bfgs: false,
        gnina_physics_search: false,
        kite_ga_chemplp: false,
        kite2_diffusion: false,
        [searchKey]: true,
      };
      applyCustomSearchSelection(soloSearch, `solo search component ${comp}`);
    });
  });

  // Pose Scorer & Boltz-2 GPU Affinity quick chips
  $c.mount.querySelectorAll('[data-dock-scorer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const kind = btn.dataset.dockScorer;
      if (kind === 'base') {
        if (($c.dockPipeline === 'vina' || $c.dockPipeline === 'smina') && $c.dockVinaScoringSelect) {
          $c.dockVinaScoringSelect.value = 'vina_empirical';
        } else {
          $c.affinityPanel.setAffinityEnabledAndMode({ enabled: false, openDetails: false });
        }
        $c.syncDockProfileAndPipeline();
        $c.notifyDockingSettingsChanged('pose scorer changed');
      } else if (kind === 'vinardo') {
        if (($c.dockPipeline === 'vina' || $c.dockPipeline === 'smina') && $c.dockVinaScoringSelect) {
          $c.dockVinaScoringSelect.value = 'vinardo';
        }
        $c.syncDockProfileAndPipeline();
        $c.notifyDockingSettingsChanged('pose scorer changed');
      } else if (kind === 'boltz2_hybrid' || kind === 'boltz2_standard') {
        const wantMode = kind === 'boltz2_standard' ? 'standard' : 'hybrid';
        const cur = $c.affinityPanel.getAffinityConfig();
        const togglingOff = Boolean(cur?.enabled) && cur?.mode === wantMode;
        $c.affinityPanel.setAffinityEnabledAndMode({
          enabled: !togglingOff,
          mode: wantMode,
          openDetails: !togglingOff,
        });
        $c.syncDockProfileAndPipeline();
        $c.notifyDockingSettingsChanged('Boltz-2 affinity scorer changed');
      }
    });
  });

  // Inline prepared PDBQT/SDF override upload pickers
  const wirePreparedPicker = (btnId, clrId, inputId, badgeId, stateKey, fallbackBadge) => {
    const pickBtn = $c.mount.querySelector(btnId);
    const clrBtn = $c.mount.querySelector(clrId);
    const fileIn = $c.mount.querySelector(inputId);
    pickBtn?.addEventListener('click', () => fileIn?.click());
    clrBtn?.addEventListener('click', () => {
      $c.preparedInputsState[stateKey] = null;
      $c.applyPreparedBadge(badgeId, null, fallbackBadge);
      $c.notifyDockingSettingsChanged(`prepared input ${stateKey} cleared`);
    });
    fileIn?.addEventListener('change', async () => {
      const f = fileIn.files?.[0];
      if (f) {
        const payload = await $c.readBrowserFile(f);
        if (payload) {
          $c.preparedInputsState[stateKey] = payload;
          $c.applyPreparedBadge(badgeId, payload, fallbackBadge);
          $c.notifyDockingSettingsChanged(`prepared input ${stateKey} updated`);
        }
      }
      fileIn.value = '';
    });
  };
  wirePreparedPicker('#btn-pi-vina-rec', '#btn-pi-vina-rec-clear', '#pi-vina-rec-input', '#pi-vina-rec-badge', 'vina_receptor_pdbqt', 'Auto');
  wirePreparedPicker('#btn-pi-vina-lig', '#btn-pi-vina-lig-clear', '#pi-vina-lig-input', '#pi-vina-lig-badge', 'vina_ligand_pdbqt', 'Auto');
  wirePreparedPicker('#btn-pi-ga-rec', '#btn-pi-ga-rec-clear', '#pi-ga-rec-input', '#pi-ga-rec-badge', 'ga_receptor_pdbqt', 'Auto');
  wirePreparedPicker('#btn-pi-gnina-ref', '#btn-pi-gnina-ref-clear', '#pi-gnina-ref-input', '#pi-gnina-ref-badge', 'gnina_reference_sdf', 'None');
  wirePreparedPicker('#btn-pi-ga-ref', '#btn-pi-ga-ref-clear', '#pi-ga-ref-input', '#pi-ga-ref-badge', 'ga_reference_sdf', 'None');

  // CLI utility buttons (Doctor, Calibrate Host, Citations, Licenses)
  const buildUtilityReqBase = () => {
    const cfg = $c.readDockingConfig();
    return {
      kite_bin_path: cfg.execution.kite_bin_path,
      compute_device: cfg.runtime.compute_device,
      resources_pct: cfg.runtime.resources_pct,
      ort_dylib_path: cfg.runtime.ort_dylib_path,
      cuda_visible_devices: cfg.runtime.cuda_visible_devices,
      cnn_model_dir: cfg.runtime.cnn_model_dir,
      mmff94_data_path: cfg.runtime.mmff94_data_path,
    };
  };

  $c.btnApexDoctor?.addEventListener('click', () => {
    const base = buildUtilityReqBase();
    $c.onApexDoctor?.({
      kite_bin_path: base.kite_bin_path,
      compute_device: base.compute_device,
      resources_pct: base.resources_pct,
      ort_dylib_path: base.ort_dylib_path,
      cuda_visible_devices: base.cuda_visible_devices,
      cnn_model_dir: base.cnn_model_dir,
    });
  });

  $c.btnApexCalibrate?.addEventListener('click', () => {
    const cfg = $c.readDockingConfig();
    const base = buildUtilityReqBase();
    $c.onApexCalibrate?.({
      complex_id: $c.complexSelect.value,
      ligand_id: cfg.ligand_id,
      grid_box: {
        center: [...$c.gridBoxState.center],
        size: [...$c.gridBoxState.size],
        padding_angstrom: $c.gridBoxState.padding_angstrom,
      },
      profile: cfg.profile,
      prep: cfg.prep,
      prepared_inputs: cfg.prepared_inputs,
      kite_bin_path: base.kite_bin_path,
      compute_device: base.compute_device,
      output_path: cfg.runtime.calibration_file,
      ort_dylib_path: base.ort_dylib_path,
      cuda_visible_devices: base.cuda_visible_devices,
      cnn_model_dir: base.cnn_model_dir,
      mmff94_data_path: base.mmff94_data_path,
      timeout_secs: cfg.execution.timeout_secs,
    });
  });

  $c.btnApexCite?.addEventListener('click', () => {
    const cfg = $c.readDockingConfig();
    $c.onApexCite?.({
      mode: cfg.pipeline === 'dock' ? cfg.profile : null,
      kite_bin_path: cfg.execution.kite_bin_path,
    });
  });

  $c.btnApexLicenses?.addEventListener('click', () => {
    const cfg = $c.readDockingConfig();
    $c.onApexLicenses?.({
      full: false,
      kite_bin_path: cfg.execution.kite_bin_path,
    });
  });

  // 3-CNN Rescoring & Voxel Diagnostics controls
  $c.btnDiagPosesSdf?.addEventListener('click', () => $c.diagPosesSdfInput?.click());
  $c.btnDiagPosesClear?.addEventListener('click', () => {
    $c.diagPosesSdfPayload = null;
    $c.applyPreparedBadge('#diag-poses-sdf-badge', null, 'Current');
  });
  $c.diagPosesSdfInput?.addEventListener('change', async () => {
    const f = $c.diagPosesSdfInput.files?.[0];
    if (f) {
      const payload = await $c.readBrowserFile(f);
      if (payload) {
        $c.diagPosesSdfPayload = payload;
        $c.applyPreparedBadge('#diag-poses-sdf-badge', payload, 'Current');
      }
    }
    $c.diagPosesSdfInput.value = '';
  });

  $c.btnDiagRecPdbqt?.addEventListener('click', () => $c.diagRecPdbqtInput?.click());
  $c.btnDiagRecClear?.addEventListener('click', () => {
    $c.diagRecPdbqtPayload = null;
    $c.applyPreparedBadge('#diag-rec-pdbqt-badge', null, 'PDB');
  });
  $c.diagRecPdbqtInput?.addEventListener('change', async () => {
    const f = $c.diagRecPdbqtInput.files?.[0];
    if (f) {
      const payload = await $c.readBrowserFile(f);
      if (payload) {
        $c.diagRecPdbqtPayload = payload;
        $c.applyPreparedBadge('#diag-rec-pdbqt-badge', payload, 'PDB');
      }
    }
    $c.diagRecPdbqtInput.value = '';
  });

  const buildDiagScorePayload = (mode) => {
    const cfg = $c.readDockingConfig();
    const fallbackSdf =
      !$c.diagPosesSdfPayload && $c.lastDockingResult?.artifacts?.poses_sdf
        ? { filename: 'poses.sdf', content: $c.lastDockingResult.artifacts.poses_sdf }
        : null;
    return {
      complex_id: $c.complexSelect.value,
      mode,
      ligand_id: cfg.ligand_id,
      poses_sdf: $c.diagPosesSdfPayload || fallbackSdf,
      receptor_pdbqt: $c.diagRecPdbqtPayload,
      prep: cfg.prep,
      runtime: cfg.runtime,
      kite_bin_path: cfg.execution.kite_bin_path,
    };
  };

  $c.btnApexScore?.addEventListener('click', () => {
    $c.onApexScore?.(buildDiagScorePayload('score'));
  });
  $c.btnApexScoreRef?.addEventListener('click', () => {
    $c.onApexScore?.(buildDiagScorePayload('score_reference'));
  });
  $c.btnApexTypeRaw?.addEventListener('click', () => {
    const payload = buildDiagScorePayload('score');
    $c.onApexTypeRaw?.({
      complex_id: payload.complex_id,
      ligand_id: payload.ligand_id,
      poses_sdf: payload.poses_sdf,
      receptor_pdbqt: payload.receptor_pdbqt,
      prep: payload.prep,
      runtime: payload.runtime,
      kite_bin_path: payload.kite_bin_path,
    });
  });

  $c.btnApexVerifyScores?.addEventListener('click', () => {
    const cfg = $c.readDockingConfig();
    const tol = parseFloat($c.diagScoreTolInput?.value || '0.0001');
    const actualText = String($c.diagActualJsonInput?.value || '').trim() || $c.lastApexScoreRawJson;
    $c.onApexVerifyScores?.({
      expected_json: String($c.diagExpectedJsonInput?.value || ''),
      actual_json: actualText,
      max_score_diff: Number.isFinite(tol) ? tol : 1e-4,
      max_affinity_diff: Number.isFinite(tol) ? tol : 1e-4,
      kite_bin_path: cfg.execution.kite_bin_path,
    });
  });

  function interceptUninstalledSelectedEngine() {
    if ($c.isWebEdition) return false;
    const engineId = $c.pipelineToEngineId($c.dockPipeline);
    const entry = $c.findCatalogEntryById(engineId);
    if (!entry) return false;

    const readyOrUpdate =
      $c.isEngineReadyState(entry.state) ||
      entry.state === $c.EngineInstallState.UpdateAvailable;
    if (readyOrUpdate) {
      const modelNeeds = $c.getEngineModelSetupNeeds(entry, $c.dockPipeline);
      if (!modelNeeds.needsSetup) {
        return false;
      }
      if ($c.errorBanner) $c.errorBanner.style.display = 'none';
      if (modelNeeds.needsCnn) {
        $c.handleLinkKiteModels();
      } else if (modelNeeds.needsMmff94) {
        $c.handlePrepareKiteMmff94();
      }
      return true;
    }

    if ($c.errorBanner) $c.errorBanner.style.display = 'none';
    if (entry.can_install) {
      $c.handleInstallEngine(engineId, { use_wsl2: Boolean(entry.requires_wsl2) });
    } else {
      $c.focusInlineEngineInstallerCard();
    }
    return true;
  }

  function triggerSingleOrBatchDocking() {
    if (interceptUninstalledSelectedEngine()) {
      return;
    }
    const selectedIds = $c.getSelectedLibraryIds();
    if (
      $c.dockTargetLigandId === $c.TARGET_SELECTED_LIBRARY_BATCH ||
      (!$c.dockTargetLigandId && !$c.activeReceptorHasCrystalLigand && selectedIds.length > 1)
    ) {
      $c.onRunBatchDocking?.();
      return;
    }
    const cfg = $c.readDockingConfig();
    const resolvedLigandId =
      cfg.ligand_id ||
      (!$c.activeReceptorHasCrystalLigand && $c.ligandLibraryItems.length > 0
        ? selectedIds[0] || $c.ligandLibraryItems[0].ligand_id
        : null);
    $c.onRunDocking?.({
      complex_id: $c.complexSelect.value,
      grid_box: {
        center: [...$c.gridBoxState.center],
        size: [...$c.gridBoxState.size],
        padding_angstrom: $c.gridBoxState.padding_angstrom,
      },
      ...cfg,
      ligand_id: resolvedLigandId,
      gridBox: {
        center: [...$c.gridBoxState.center],
        size: [...$c.gridBoxState.size],
        padding_angstrom: $c.gridBoxState.padding_angstrom,
      },
      numModes: cfg.num_modes,
    });
  }

  // Run Docking (or 1-click Install / Setup when the selected engine is not yet installed)
  const btnCancelDocking = $c.mount.querySelector('#btn-cancel-docking');
  $c.btnRunDocking.addEventListener('click', () => {
    triggerSingleOrBatchDocking();
  });
  btnCancelDocking?.addEventListener('click', () => {
    btnCancelDocking.disabled = true;
    btnCancelDocking.textContent = 'Cancelling…';
    Promise.resolve($c.onCancelDocking?.()).catch(() => {});
  });

  // Representation toggles
  $c.mount.querySelectorAll('[data-rep]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.rep;
      const nextVal = !$c.repState[key];
      const patch = { [key]: nextVal };
      if (key === 'pocketSticks') patch.pocket = nextVal;
      if (key === 'crystalLigand') $c.crystalOverlayVisible = nextVal;
      $c.sceneAppearanceState = $c.mergeRepresentationsIntoAppearance($c.sceneAppearanceState, patch);
      $c.repState = $c.extractRepresentationsFromAppearance($c.sceneAppearanceState);
      syncAppearanceControls();
      $c.onRepresentationChange?.({ ...$c.repState });
    });
  });

  $c.mount.querySelectorAll('[data-analyze-target]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.analyzeTarget === 'crystal' ? 'crystal' : 'pose';
      $c.analyzeLigandTarget = target;
      $c.syncRedockingDisplay();
      $c.onSelectAnalyzeLigandTarget?.(target);
    });
  });

  // View shortcuts (Pocket Focus / Full Complex / Surface + Pocket)
  $c.mount.querySelectorAll('[data-view-shortcut]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $c.onViewShortcut?.(btn.dataset.viewShortcut);
    });
  });

  function syncResidueLabelControls() {
    $c.mount.querySelectorAll('[data-rlabel-scope]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.rlabelScope === $c.residueLabelConfig.scope);
    });
    $c.mount.querySelectorAll('[data-studio-rlabel-scope]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.studioRlabelScope === $c.residueLabelConfig.scope);
    });
    $c.resLabelFormat.value = $c.residueLabelConfig.format;
    $c.resLabelStyle.value = $c.residueLabelConfig.style;
    $c.resLabelSize.value = String($c.residueLabelConfig.fontSize);
    $c.resLabelCustomTemplate.value = $c.residueLabelConfig.customTemplate;
    $c.resLabelCustomWrap.style.display = $c.residueLabelConfig.format === 'custom' ? 'block' : 'none';
    $c.resLabelStudioSync.checked = Boolean($c.residueLabelConfig.showInStudio);
    if ($c.studioRlabelStyle) $c.studioRlabelStyle.value = $c.residueLabelConfig.style;
    if ($c.studioRlabelSize) $c.studioRlabelSize.value = String($c.residueLabelConfig.fontSize);
    const customOffsetCount = Object.keys($c.residueLabelConfig.labelOffsets || {}).length;
    if ($c.btnStudioResetLabelOffsets) {
      $c.btnStudioResetLabelOffsets.disabled = customOffsetCount === 0;
      $c.btnStudioResetLabelOffsets.textContent =
        customOffsetCount > 0 ? `Reset Drag (${customOffsetCount})` : 'Reset Drag';
    }
    if ($c.studioAnnotSummary) {
      const measCount = $c.measurementsList.length;
      const lblPart = $c.residueLabelConfig.scope === 'off' ? '0 labels' : `${$c.residueLabelCount} labels`;
      $c.studioAnnotSummary.textContent = measCount > 0 ? `${lblPart} · ${measCount} meas` : lblPart;
      $c.studioAnnotSummary.className = `kite-badge ${
        ($c.residueLabelConfig.scope !== 'off' && $c.residueLabelCount > 0) || measCount > 0 ? 'ok' : ''
      }`;
    }
    if ($c.studioAnnotationsQuick) {
      $c.studioAnnotationsQuick.style.display = $c.studioIncludeLabels?.checked ? '' : 'none';
    }
    if ($c.residueLabelConfig.scope === 'off') {
      $c.resLabelsBadge.textContent = 'Off';
      $c.resLabelsBadge.className = 'kite-badge';
    } else {
      $c.resLabelsBadge.textContent = `${$c.residueLabelCount} labels`;
      $c.resLabelsBadge.className = `kite-badge ${$c.residueLabelCount > 0 ? 'ok' : 'accent'}`;
    }
  }

  function emitResidueLabelChange() {
    $c.residueLabelConfig = $c.normalizeResidueLabelConfig($c.residueLabelConfig);
    syncResidueLabelControls();
    $c.renderInteractionsTable();
    $c.renderDiagram2dViews();
    $c.onResidueLabelConfigChange?.({
      ...$c.residueLabelConfig,
      pinnedKeys: [...$c.residueLabelConfig.pinnedKeys],
      labelOffsets: { ...($c.residueLabelConfig.labelOffsets || {}) },
    });
  }

  $c.mount.querySelectorAll('[data-rlabel-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $c.residueLabelConfig.scope = btn.dataset.rlabelScope || 'off';
      emitResidueLabelChange();
    });
  });
  $c.mount.querySelectorAll('[data-studio-rlabel-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $c.residueLabelConfig.scope = btn.dataset.studioRlabelScope || 'off';
      if ($c.residueLabelConfig.scope !== 'off') {
        $c.residueLabelConfig.showInStudio = true;
      }
      emitResidueLabelChange();
    });
  });
  $c.studioRlabelStyle?.addEventListener('change', () => {
    $c.residueLabelConfig.style = $c.studioRlabelStyle.value;
    emitResidueLabelChange();
  });
  $c.studioRlabelSize?.addEventListener('change', () => {
    $c.residueLabelConfig.fontSize = Number($c.studioRlabelSize.value) || 12;
    emitResidueLabelChange();
  });
  $c.btnStudioResetLabelOffsets?.addEventListener('click', () => {
    $c.residueLabelConfig.labelOffsets = {};
    emitResidueLabelChange();
  });
  $c.resLabelFormat.addEventListener('change', () => {
    $c.residueLabelConfig.format = $c.resLabelFormat.value;
    emitResidueLabelChange();
  });
  $c.resLabelStyle.addEventListener('change', () => {
    $c.residueLabelConfig.style = $c.resLabelStyle.value;
    emitResidueLabelChange();
  });
  $c.resLabelSize.addEventListener('change', () => {
    $c.residueLabelConfig.fontSize = Number($c.resLabelSize.value) || 12;
    emitResidueLabelChange();
  });
  $c.resLabelCustomTemplate.addEventListener('input', () => {
    $c.residueLabelConfig.customTemplate = $c.resLabelCustomTemplate.value;
    if ($c.residueLabelConfig.format === 'custom') {
      emitResidueLabelChange();
    }
  });
  $c.resLabelStudioSync.addEventListener('change', () => {
    $c.residueLabelConfig.showInStudio = Boolean($c.resLabelStudioSync.checked);
    emitResidueLabelChange();
  });
  $c.btnRlabelPinSelected.addEventListener('click', () => {
    const targets = $c.selectedResiduesList.length > 0
      ? $c.selectedResiduesList
      : $c.selectedSeqKey
        ? [$c.selectedSeqKey]
        : [];
    if (targets.length === 0) return;
    const pinnedSet = new Set($c.residueLabelConfig.pinnedKeys);
    for (const rawK of targets) {
      const nk = $c.normalizeResidueKey(rawK) || String(rawK);
      pinnedSet.add(nk);
    }
    $c.residueLabelConfig.pinnedKeys = [...pinnedSet];
    if ($c.residueLabelConfig.scope === 'off') {
      $c.residueLabelConfig.scope = 'pinned';
    }
    emitResidueLabelChange();
  });
  $c.btnRlabelClearPinned.addEventListener('click', () => {
    $c.residueLabelConfig.pinnedKeys = [];
    emitResidueLabelChange();
  });

  function resolveTuneApplyColor(cid, comp) {
    if ($c.tuneApplyColorOverrides.has(cid)) {
      return Boolean($c.tuneApplyColorOverrides.get(cid));
    }
    if (
      cid === 'ligand' &&
      $c.sceneAppearanceState.ligandStyle === 'surface' &&
      $c.sceneAppearanceState.ligandSurfaceColorMode === 'uniform'
    ) {
      return true;
    }
    return comp?.colorMode === 'uniform';
  }

  function applyTuneSubPreset(subId) {
    const cid = $c.SCENE_COMPONENT_IDS.includes($c.activeTuneComponent) ? $c.activeTuneComponent : 'surface';
    const comp = $c.sceneAppearanceState.components[cid];
    if (!comp) return;
    const applyColor = $c.compTuneApplyColor
      ? Boolean($c.compTuneApplyColor.checked)
      : resolveTuneApplyColor(cid, comp);
    $c.sceneAppearanceState = $c.applyMaterialSubPresetToComponent($c.sceneAppearanceState, cid, subId, {
      applyColor,
    });
    if (cid === 'ligand' && applyColor && $c.sceneAppearanceState.ligandStyle === 'surface') {
      $c.sceneAppearanceState.ligandSurfaceColorMode = 'uniform';
      $c.sceneAppearanceState.components.ligand.colorMode = 'uniform';
    }
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState = $c.applyManualComponentOverrideInArtistic(
        $c.sceneAppearanceState,
        cid,
        { ...$c.sceneAppearanceState.components[cid] }
      );
    }
    emitSceneAppearanceChange();
  }

  function syncTunePanel() {
    const cid = $c.SCENE_COMPONENT_IDS.includes($c.activeTuneComponent) ? $c.activeTuneComponent : 'surface';
    const meta = $c.SCENE_COMPONENT_META[cid];
    const effStudio = $c.resolveEffectiveStudioAppearance($c.sceneAppearanceState, { forEngine: false });
    const isArtisticMode = effStudio.effectiveStudioMode === 'artistic';
    const comp = isArtisticMode ? $c.sceneAppearanceState.components[cid] : effStudio.components[cid];
    const matDef = $c.MATERIAL_TEXTURE_DEFINITIONS[comp.material] || $c.MATERIAL_TEXTURE_DEFINITIONS['satin-studio'];
    const displayLabel =
      cid === 'ligand' && $c.isRedockingActiveState() ? 'Redocked Ligand' : meta.label;
    const matDisplayLabel = !isArtisticMode && $c.SCIENTIFIC_MATERIAL_LABELS[comp.material]
      ? $c.SCIENTIFIC_MATERIAL_LABELS[comp.material]
      : matDef.label;
    $c.compTuneTitle.textContent = `${displayLabel} · ${matDisplayLabel}`;
    $c.mount.querySelectorAll('[data-comp-tune]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.compTune === cid);
    });
    if ($c.compTuneSubpresetsBox) {
      $c.compTuneSubpresetsBox.style.display = isArtisticMode ? '' : 'none';
    }
    if ($c.compTuneMetalnessField) {
      $c.compTuneMetalnessField.style.display = isArtisticMode ? '' : 'none';
    }
    if ($c.compTuneScaleField) {
      $c.compTuneScaleField.style.display = isArtisticMode ? '' : 'none';
    }
    const subList = $c.getMaterialSubPresets(comp.material);
    const activeSub = $c.resolveMaterialSubPreset(
      comp.material,
      comp.subPresetId || (cid === 'surface' && comp.material === 'organic-sss' ? $c.sceneAppearanceState.sssPresetId : null)
    );
    if ($c.compTuneSubpresetTitle) {
      $c.compTuneSubpresetTitle.textContent = `${matDef.label} Finishes (${subList.length})`;
    }
    if ($c.compTuneApplyColor) {
      $c.compTuneApplyColor.checked = resolveTuneApplyColor(cid, comp);
    }
    if ($c.activeTuneRenderedMatId !== comp.material) {
      $c.activeTuneRenderedMatId = comp.material;
      if ($c.compTuneSubpresetSelect) {
        $c.compTuneSubpresetSelect.innerHTML = subList
          .map(
            (p) =>
              `<option value="${$c.escapeHtml(p.id)}" ${p.id === activeSub.id ? 'selected' : ''}>${$c.escapeHtml(p.label)}</option>`
          )
          .join('');
      }
      if ($c.compTuneSubpresetChips) {
        $c.compTuneSubpresetChips.innerHTML = subList
          .map(
            (p) =>
              `<button type="button" class="kite-chip sm ${p.id === activeSub.id ? 'active' : ''}" data-mat-subpreset="${$c.escapeHtml(p.id)}" title="${$c.escapeHtml(p.label)}" style="display:inline-flex;align-items:center;gap:5px;"><span style="width:9px;height:9px;border-radius:999px;background:radial-gradient(circle at 35% 35%, ${$c.escapeHtml(p.swatch)}, ${$c.escapeHtml(p.accent)});border:1px solid rgba(22,32,46,0.25);display:inline-block;flex-shrink:0;"></span><span>${$c.escapeHtml(p.shortLabel)}</span></button>`
          )
          .join('');
        $c.compTuneSubpresetChips.querySelectorAll('[data-mat-subpreset]').forEach((btn) => {
          btn.addEventListener('click', () => {
            applyTuneSubPreset(btn.dataset.matSubpreset);
          });
        });
      }
    }
    if ($c.compTuneSubpresetSelect) {
      $c.compTuneSubpresetSelect.value = activeSub.id;
    }
    $c.compTuneSubpresetChips?.querySelectorAll('[data-mat-subpreset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.matSubpreset === activeSub.id);
    });
    $c.compTuneColormode.innerHTML = meta.allowColorModes
      .map(
        (m) =>
          `<option value="${m}" ${m === comp.colorMode ? 'selected' : ''}>${$c.COMPONENT_COLOR_MODE_LABELS[m] || m}</option>`
      )
      .join('');
    $c.compTuneColormode.value = comp.colorMode;
    $c.compTuneRoughness.value = comp.roughness.toFixed(2);
    $c.compTuneRoughnessVal.textContent = comp.roughness.toFixed(2);
    $c.compTuneMetalness.value = comp.metalness.toFixed(2);
    $c.compTuneMetalnessVal.textContent = comp.metalness.toFixed(2);
    $c.compTuneOpacity.value = comp.opacity.toFixed(2);
    $c.compTuneOpacityVal.textContent = comp.opacity.toFixed(2);
    $c.compTuneScale.value = comp.textureScale.toFixed(2);
    $c.compTuneScaleVal.textContent = comp.textureScale.toFixed(1);
    const showIor =
      isArtisticMode &&
      (comp.material === 'frosted-glass' ||
        comp.material === 'organic-sss' ||
        comp.material === 'iridescent-pearl');
    if ($c.compTuneIorField) {
      $c.compTuneIorField.style.display = showIor ? 'flex' : 'none';
    }
    if (showIor && $c.compTuneIor) {
      const rawIor =
        comp.material === 'organic-sss'
          ? (comp.sssProfile?.ior ?? matDef.defaults?.ior ?? 1.38)
          : comp.material === 'iridescent-pearl'
            ? (comp.materialProfile?.iridescenceIOR ?? matDef.defaults?.iridescenceIOR ?? 1.42)
            : (comp.materialProfile?.ior ?? matDef.defaults?.ior ?? 1.48);
      const curIor = Math.round(Math.min(2.4, Math.max(1.0, Number(rawIor) || 1.48)) * 100) / 100;
      $c.compTuneIor.value = curIor.toFixed(2);
      if ($c.compTuneIorVal) {
        const tag =
          curIor <= 1.05
            ? 'Air'
            : curIor <= 1.24
              ? 'Veil'
              : curIor <= 1.35
                ? 'Ice/Water'
                : curIor <= 1.45
                  ? 'Wax/Gel'
                  : curIor <= 1.56
                    ? 'Glass/Quartz'
                    : curIor <= 1.85
                      ? 'Crystal'
                      : 'Diamond';
        $c.compTuneIorVal.textContent = `${curIor.toFixed(2)} · ${tag}`;
      }
    }
    const isGlassMat = isArtisticMode && comp.material === 'frosted-glass';
    if ($c.compTuneGlassOptics) {
      $c.compTuneGlassOptics.style.display = isGlassMat ? 'block' : 'none';
    }
    if (isGlassMat) {
      const mp = comp.materialProfile || {};
      const defs = matDef.defaults || {};
      const curFres = Math.min(1, Math.max(0, Number(mp.fresnelFalloff ?? defs.fresnelFalloff ?? 0.72)));
      const curTrans = Math.min(1, Math.max(0, Number(mp.transmission ?? defs.transmission ?? 0.94)));
      const curThick = Math.min(6, Math.max(0, Number(mp.thickness ?? defs.thickness ?? 0.0)));
      const curDisp = Math.min(3, Math.max(0, Number(mp.dispersion ?? defs.dispersion ?? 0.0)));
      if ($c.compTuneFresnel) $c.compTuneFresnel.value = curFres.toFixed(2);
      if ($c.compTuneFresnelVal) $c.compTuneFresnelVal.textContent = `${Math.round(curFres * 100)}%`;
      if ($c.compTuneTransmission) $c.compTuneTransmission.value = curTrans.toFixed(2);
      if ($c.compTuneTransmissionVal) $c.compTuneTransmissionVal.textContent = `${Math.round(curTrans * 100)}%`;
      if ($c.compTuneThickness) $c.compTuneThickness.value = curThick.toFixed(1);
      if ($c.compTuneThicknessVal) {
        $c.compTuneThicknessVal.textContent = curThick <= 0.05 ? 'Thin-Wall' : `${curThick.toFixed(1)} Solid`;
      }
      if ($c.compTuneDispersion) $c.compTuneDispersion.value = curDisp.toFixed(2);
      if ($c.compTuneDispersionVal) $c.compTuneDispersionVal.textContent = curDisp.toFixed(2);
    }
    if ($c.compTuneCartoonGeom) {
      $c.compTuneCartoonGeom.style.display = cid === 'cartoon' ? 'block' : 'none';
    }
    const cartQualId = $c.sceneAppearanceState.cartoonQuality || 'high';
    const cartSmoothNum = Number($c.sceneAppearanceState.cartoonSmoothness ?? 5);
    const cartSpec = $c.resolveCartoonQualitySpec(cartQualId);
    if ($c.studioCartoonQuality) $c.studioCartoonQuality.value = cartQualId;
    if ($c.studioCartoonSmooth) $c.studioCartoonSmooth.value = String(cartSmoothNum);
    if ($c.studioCartoonSmoothVal) $c.studioCartoonSmoothVal.textContent = String(cartSmoothNum);
    if ($c.studioCartoonReadout) {
      $c.studioCartoonReadout.textContent = `Ribbon · ${cartSpec.label} · ${cartSpec.subPerRes}×${cartSpec.ringSegs} segs · Smooth ${cartSmoothNum}`;
    }
    if ($c.compTuneSurfaceGeom) {
      $c.compTuneSurfaceGeom.style.display = cid === 'surface' ? 'block' : 'none';
    }
    if ($c.studioSurfaceMode) $c.studioSurfaceMode.value = $c.sceneAppearanceState.surfaceMode || 'ses';
    if ($c.studioSurfaceColormode) {
      $c.studioSurfaceColormode.value = $c.sceneAppearanceState.components?.surface?.colorMode || 'chain';
    }
    if ($c.studioSurfaceQuality) $c.studioSurfaceQuality.value = $c.sceneAppearanceState.surfaceQuality || 'high';
    if ($c.studioSurfaceProbe) {
      $c.studioSurfaceProbe.value = Number($c.sceneAppearanceState.surfaceProbeRadius ?? 1.4).toFixed(1);
      $c.studioSurfaceProbe.disabled = $c.sceneAppearanceState.surfaceMode === 'vdw';
    }
    const smoothStr = String(Number($c.sceneAppearanceState.surfaceSmoothness ?? 6));
    if ($c.studioSurfaceSmooth) $c.studioSurfaceSmooth.value = smoothStr;
    if ($c.studioSurfaceSmoothVal) $c.studioSurfaceSmoothVal.textContent = smoothStr;
    if ($c.compTuneLigandGeom) {
      $c.compTuneLigandGeom.style.display = cid === 'ligand' ? 'block' : 'none';
    }
    const curLigStyle = $c.sceneAppearanceState.ligandStyle || 'ball-and-stick';
    const isLigSurf = curLigStyle === 'surface';
    if ($c.studioLigandStyle) $c.studioLigandStyle.value = curLigStyle;
    if ($c.studioLigandSurfaceMode) {
      $c.studioLigandSurfaceMode.value = $c.sceneAppearanceState.ligandSurfaceMode || 'ses';
      $c.studioLigandSurfaceMode.disabled = !isLigSurf;
    }
    if ($c.studioLigandSurfaceColormode) {
      $c.studioLigandSurfaceColormode.value = $c.sceneAppearanceState.ligandSurfaceColorMode || 'polarity';
      $c.studioLigandSurfaceColormode.disabled = !isLigSurf;
    }
    const ligOp = Number($c.sceneAppearanceState.ligandSurfaceOpacity ?? 1.0);
    if ($c.studioLigandSurfaceOpacity) {
      $c.studioLigandSurfaceOpacity.value = ligOp.toFixed(2);
      $c.studioLigandSurfaceOpacity.disabled = !isLigSurf;
    }
    if ($c.studioLigandSurfaceOpacityVal) {
      $c.studioLigandSurfaceOpacityVal.textContent = `${Math.round(ligOp * 100)}%`;
    }
    if ($c.compTuneCrystalGeom) {
      $c.compTuneCrystalGeom.style.display = cid === 'crystalLigand' ? 'block' : 'none';
    }
    if ($c.studioCrystalLigandStyle) {
      $c.studioCrystalLigandStyle.value = $c.sceneAppearanceState.crystalLigandStyle || 'sticks';
    }
  }

  function syncAppearanceControls() {
    $c.repState = $c.extractRepresentationsFromAppearance($c.sceneAppearanceState);
    $c.crystalOverlayVisible = Boolean($c.sceneAppearanceState.components?.crystalLigand?.visible ?? true);
    $c.mount.querySelectorAll('[data-rep]').forEach((btn) => {
      btn.classList.toggle('active', Boolean($c.repState[btn.dataset.rep]));
    });
    const curLigStyle = $c.sceneAppearanceState.ligandStyle || 'ball-and-stick';
    if ($c.dockLigandStyleSelect) $c.dockLigandStyleSelect.value = curLigStyle;
    $c.mount.querySelectorAll('[data-ligand-style]').forEach((btn) => {
      const isAct = btn.dataset.ligandStyle === curLigStyle;
      btn.classList.toggle('active', isAct);
      btn.setAttribute('aria-pressed', isAct ? 'true' : 'false');
    });
    if ($c.ligandSurfaceControls) {
      $c.ligandSurfaceControls.style.display = curLigStyle === 'surface' ? 'grid' : 'none';
    }
    if ($c.ligandSurfaceMode) {
      $c.ligandSurfaceMode.value = $c.sceneAppearanceState.ligandSurfaceMode || 'ses';
    }
    if ($c.ligandSurfaceColormode) {
      $c.ligandSurfaceColormode.value = $c.sceneAppearanceState.ligandSurfaceColorMode || 'polarity';
    }
    const ligOp = Number($c.sceneAppearanceState.ligandSurfaceOpacity ?? 1.0);
    if ($c.ligandSurfaceOpacity) $c.ligandSurfaceOpacity.value = ligOp.toFixed(2);
    if ($c.ligandSurfaceOpacityVal) $c.ligandSurfaceOpacityVal.textContent = `${Math.round(ligOp * 100)}%`;

    const ligComp = $c.sceneAppearanceState.components.ligand;
    if ($c.analyzeLigandMaterial) $c.analyzeLigandMaterial.value = ligComp.material;
    if ($c.analyzeLigandColormode) $c.analyzeLigandColormode.value = ligComp.colorMode;
    if ($c.analyzeLigandColor) $c.analyzeLigandColor.value = ligComp.color;

    const crystComp = $c.sceneAppearanceState.components.crystalLigand;
    if ($c.analyzeCrystalStyle) {
      $c.analyzeCrystalStyle.value = $c.sceneAppearanceState.crystalLigandStyle || 'sticks';
    }
    if ($c.analyzeCrystalMaterial) $c.analyzeCrystalMaterial.value = crystComp.material;
    if ($c.analyzeCrystalColormode) $c.analyzeCrystalColormode.value = crystComp.colorMode;
    if ($c.analyzeCrystalColor) $c.analyzeCrystalColor.value = crystComp.color;
    const effStudio = $c.resolveEffectiveStudioAppearance($c.sceneAppearanceState, { forEngine: false });
    const isArtisticMode = effStudio.effectiveStudioMode === 'artistic';
    const isFreestyleMode = Boolean(effStudio.freestyleActive);
    if ($c.studioBgSelect) {
      for (const opt of $c.studioBgSelect.options || []) {
        if (opt.value === 'custom') {
          opt.disabled = !isArtisticMode;
          opt.hidden = !isArtisticMode;
          opt.textContent = `Custom (${String(effStudio.backgroundHex || '#0b1a36').toUpperCase()})`;
          continue;
        }
        const bgDef = $c.STUDIO_BACKGROUND_OPTIONS.find((b) => b.id === opt.value);
        const sciOk = $c.SCIENTIFIC_BACKGROUND_IDS.includes(opt.value);
        opt.disabled = !isArtisticMode && !sciOk;
        opt.hidden = !isArtisticMode && !sciOk;
        if (bgDef) {
          opt.textContent = !isArtisticMode && $c.SCIENTIFIC_BACKGROUND_LABELS[opt.value]
            ? $c.SCIENTIFIC_BACKGROUND_LABELS[opt.value]
            : bgDef.label;
        }
      }
      const bgVal = effStudio.background;
      if (bgVal === 'custom' && isArtisticMode) {
        $c.studioBgSelect.value = 'custom';
      } else if ($c.STUDIO_BACKGROUND_OPTIONS.some((b) => b.id === bgVal)) {
        $c.studioBgSelect.value = bgVal;
      }
    }
    if ($c.studioBgCustomColor) {
      $c.studioBgCustomColor.style.display = isArtisticMode && effStudio.background === 'custom' ? '' : 'none';
      if (/^#[0-9a-fA-F]{6}$/.test(String(effStudio.backgroundHex || ''))) {
        $c.studioBgCustomColor.value = effStudio.backgroundHex;
      }
    }
    if ($c.studioLightingSelect) {
      for (const opt of $c.studioLightingSelect.options || []) {
        const lDef = $c.STUDIO_LIGHTING_OPTIONS.find((l) => l.id === opt.value);
        const sciOk = $c.SCIENTIFIC_LIGHTING_IDS.includes(opt.value);
        opt.disabled = !isArtisticMode && !sciOk;
        opt.hidden = !isArtisticMode && !sciOk;
        if (lDef) {
          opt.textContent = !isArtisticMode && $c.SCIENTIFIC_LIGHTING_LABELS[opt.value]
            ? $c.SCIENTIFIC_LIGHTING_LABELS[opt.value]
            : lDef.label;
        }
      }
      $c.studioLightingSelect.value = effStudio.lighting;
    }
    const aoNum = Number(effStudio.ambientOcclusion ?? 0.62);
    if ($c.studioAoSlider) $c.studioAoSlider.value = aoNum.toFixed(2);
    if ($c.studioAoVal) $c.studioAoVal.textContent = `${Math.round(aoNum * 100)}%`;
    if ($c.studioCastShadows) $c.studioCastShadows.checked = effStudio.castShadows !== false;
    const shStrNum = Number(effStudio.shadowStrength ?? 0.5);
    if ($c.studioShadowStrength) {
      $c.studioShadowStrength.value = shStrNum.toFixed(2);
      $c.studioShadowStrength.disabled = effStudio.castShadows === false;
    }
    if ($c.studioShadowStrengthVal) $c.studioShadowStrengthVal.textContent = `${Math.round(shStrNum * 100)}%`;
    $c.studioIncludeLabels.checked = Boolean(effStudio.includeLabels);
    if ($c.studioAnnotationsQuick) {
      $c.studioAnnotationsQuick.style.display = $c.studioIncludeLabels.checked ? '' : 'none';
    }
    if ($c.surfaceModeSelect) $c.surfaceModeSelect.value = $c.sceneAppearanceState.surfaceMode || 'ses';
    if ($c.surfaceColormodeSelect) {
      $c.surfaceColormodeSelect.value = effStudio.components.surface.colorMode || 'chain';
    }
    if ($c.studioSurfaceColormode) {
      $c.studioSurfaceColormode.value = effStudio.components.surface.colorMode || 'chain';
    }
    if ($c.surfaceQualitySelect) $c.surfaceQualitySelect.value = $c.sceneAppearanceState.surfaceQuality || 'high';
    if ($c.surfaceProbeInput) {
      $c.surfaceProbeInput.value = Number($c.sceneAppearanceState.surfaceProbeRadius ?? 1.4).toFixed(1);
      $c.surfaceProbeInput.disabled = $c.sceneAppearanceState.surfaceMode === 'vdw';
    }
    const smoothStr = String(Number($c.sceneAppearanceState.surfaceSmoothness ?? 6));
    if ($c.surfaceSmoothInput) $c.surfaceSmoothInput.value = smoothStr;
    if ($c.surfaceSmoothVal) $c.surfaceSmoothVal.textContent = smoothStr;
    const cartQual = $c.sceneAppearanceState.cartoonQuality || 'high';
    const cartSmoothStr = String(Number($c.sceneAppearanceState.cartoonSmoothness ?? 5));
    if ($c.cartoonQualitySelect) $c.cartoonQualitySelect.value = cartQual;
    if ($c.cartoonSmoothInput) $c.cartoonSmoothInput.value = cartSmoothStr;
    if ($c.cartoonSmoothVal) $c.cartoonSmoothVal.textContent = cartSmoothStr;
    renderSurfaceSasaReadout();
    if ($c.compMatCardTitle) {
      $c.compMatCardTitle.textContent = isArtisticMode
        ? 'Custom Material & Cover Lab (12 × 72)'
        : 'Representation & Coloring';
    }
    if ($c.btnCompMatLabToggle) {
      $c.btnCompMatLabToggle.style.display = isArtisticMode ? '' : 'none';
      $c.btnCompMatLabToggle.textContent = $c.compMatLabExpandedInArtistic ? 'Collapse Lab' : 'Expand Lab';
      $c.btnCompMatLabToggle.setAttribute('aria-expanded', $c.compMatLabExpandedInArtistic ? 'true' : 'false');
    }
    if ($c.compMatCardBody) {
      $c.compMatCardBody.style.display = !isArtisticMode || $c.compMatLabExpandedInArtistic ? '' : 'none';
    }
    if ($c.blenderCardDesc) {
      $c.blenderCardDesc.textContent = isArtisticMode
        ? "Assign native Cycles/EEVEE cover shaders (Porcelain, Random-Walk SSS, Ghost/Glass, AO), dramatic studio lights & DPI print framing in KITE's external Blender render window."
        : "Export neutral publication geometry, ambient occlusion, shadows & DPI print framing to KITE's external Blender Cycles/EEVEE render window.";
    }
    for (const cid of $c.SCENE_COMPONENT_IDS) {
      const comp = effStudio.components[cid];
      const visEl = $c.mount.querySelector(`[data-comp-vis="${cid}"]`);
      const matEl = $c.mount.querySelector(`[data-comp-mat="${cid}"]`);
      const colModeEl = $c.mount.querySelector(`[data-comp-colormode="${cid}"]`);
      const colEl = $c.mount.querySelector(`[data-comp-color="${cid}"]`);
      if (visEl) visEl.checked = Boolean(comp.visible);
      if (matEl) {
        matEl.value = comp.material;
        // MOD-04: In Scientific mode expose ONLY the 3 texture-free neutral publication shaders
        for (const opt of matEl.options || []) {
          const nonSci = $c.NON_SCIENTIFIC_MATERIAL_IDS.includes(opt.value);
          opt.disabled = !isArtisticMode && nonSci;
          opt.hidden = !isArtisticMode && nonSci;
          const mDef = $c.MATERIAL_TEXTURE_DEFINITIONS[opt.value];
          if (mDef) {
            opt.textContent = !isArtisticMode && $c.SCIENTIFIC_MATERIAL_LABELS[opt.value]
              ? $c.SCIENTIFIC_MATERIAL_LABELS[opt.value]
              : mDef.label;
          }
        }
      }
      if (colModeEl) {
        colModeEl.value = comp.colorMode;
      }
      if (colEl) {
        colEl.value = comp.color;
        colEl.style.opacity = comp.colorMode === 'uniform' ? '' : '0.45';
        colEl.title =
          comp.colorMode === 'uniform'
            ? `${$c.SCENE_COMPONENT_META[cid]?.label || cid} custom color`
            : `${$c.SCENE_COMPONENT_META[cid]?.label || cid} custom color (switch coloring to Uniform Color to apply)`;
      }
    }
    const compMatCard = $c.mount.querySelector('#component-materials-card');
    if (compMatCard) {
      compMatCard.style.display = isFreestyleMode ? 'none' : '';
    }
    const stylePresetsCard = $c.mount.querySelector('#studio-style-presets-card');
    if (stylePresetsCard) {
      stylePresetsCard.style.display = isFreestyleMode ? 'none' : '';
      if ($c.studioPresetsCardTitle) {
        $c.studioPresetsCardTitle.textContent = isArtisticMode
          ? 'Legacy Cinematic Presets (7)'
          : 'Scientific Figure Presets';
      }
      stylePresetsCard.querySelectorAll('[data-preset]').forEach((btn) => {
        const pid = btn.dataset.preset;
        const neutral = $c.isPresetScientificallyNeutral(pid);
        btn.style.display = isArtisticMode ? (neutral ? 'none' : '') : (neutral ? '' : 'none');
      });
    }
    const studioDofChk = $c.mount.querySelector('#studio-vopt-dof-enabled');
    const studioDofRow = studioDofChk?.closest?.('.kite-check-label, .kite-vopt-group, .kite-check-row, .kite-field');
    if (studioDofChk) {
      studioDofChk.dataset.scientificDisabled = isArtisticMode ? '0' : '1';
      studioDofChk.disabled = !isArtisticMode;
      if (!isArtisticMode) studioDofChk.checked = false;
    }
    if (studioDofRow) {
      studioDofRow.style.display = isArtisticMode ? '' : 'none';
    }
    if ($c.studioSurfaceReadout) {
      $c.studioSurfaceReadout.style.display = isArtisticMode ? 'none' : '';
    }
    // AR-01: Visually lock & announce Quantitative Color Protection on Studio Depth Fog controls
    studioViewOpticsCtrl?.setQuantitativeProtection?.(Boolean(effStudio.quantitativeColorProtectionActive));
    $c.studioArtisticCtrl.sync($c.sceneAppearanceState);
    $c.studioFreestyleCtrl.sync($c.sceneAppearanceState, { engineState: $c.lastStudioEngineState });
    syncTunePanel();
    $c.syncRedockingDisplay();
    syncViewOpticsAll();
    $c.manualLightRigCtrl?.sync?.();
  }

  function renderSurfaceSasaReadout() {
    let text = '';
    let cls = 'kite-sasa-readout';
    if (!$c.surfaceMetricsState) {
      const mOpt = $c.SURFACE_MODE_OPTIONS.find((m) => m.id === $c.sceneAppearanceState.surfaceMode);
      const qOpt = $c.SURFACE_QUALITY_OPTIONS.find((q) => q.id === $c.sceneAppearanceState.surfaceQuality);
      const label = mOpt ? mOpt.label : 'SES (Connolly)';
      const qLabel = qOpt ? qOpt.label : 'High (0.35 Å)';
      const smoothNum = Number($c.sceneAppearanceState.surfaceSmoothness ?? 6);
      const pStr =
        $c.sceneAppearanceState.surfaceMode === 'vdw'
          ? '0.0 Å'
          : `${Number($c.sceneAppearanceState.surfaceProbeRadius ?? 1.4).toFixed(1)} Å`;
      text = `Surface standby · ${label} ${pStr} · ${qLabel} · Smooth ${smoothNum}`;
    } else {
      const m = $c.surfaceMetricsState;
      const modeTag = String(m.mode || 'ses').toUpperCase();
      const total = Number(m.total_sasa_angstrom2 || 0).toFixed(0);
      const buried = Number(m.buried_sasa_angstrom2 || 0).toFixed(0);
      const clearStr =
        m.min_ligand_clearance_angstrom !== null && m.min_ligand_clearance_angstrom !== undefined
          ? ` · Clear ${Number(m.min_ligand_clearance_angstrom).toFixed(2)} Å (${m.clashing_ligand_atoms} clash)`
          : '';
      const triStr = Number(m.triangle_count) > 0 ? ` · ${Math.round(Number(m.triangle_count) / 1000)}k tris` : '';
      text = `${modeTag} ${Number(m.probe_radius_angstrom || 0).toFixed(1)} Å · SASA ${total} Å² · ΔSASA ${buried} Å²${clearStr}${triStr}`;
      cls = m.clashing_ligand_atoms > 0 ? 'kite-sasa-readout warn' : 'kite-sasa-readout ok';
    }
    for (const el of [$c.surfaceSasaReadout, $c.studioSurfaceReadout]) {
      if (el) {
        el.textContent = text;
        el.className = cls;
      }
    }
  }

  function emitSceneAppearanceChange() {
    $c.sceneAppearanceState = $c.normalizeSceneAppearance($c.sceneAppearanceState);
    syncAppearanceControls();
    $c.syncSequenceResidueClasses(false);
    $c.residueSelectionCtrl?.sync();
    $c.onSceneAppearanceChange?.($c.normalizeSceneAppearance($c.sceneAppearanceState));
  }

  const updateSurfaceModeFromControl = (val) => {
    $c.sceneAppearanceState.surfaceMode = val;
    $c.surfaceMetricsState = null;
    emitSceneAppearanceChange();
  };
  const updateSurfaceQualityFromControl = (val) => {
    $c.sceneAppearanceState.surfaceQuality = val;
    $c.surfaceMetricsState = null;
    emitSceneAppearanceChange();
  };
  const updateSurfaceProbeFromControl = (val) => {
    $c.sceneAppearanceState.surfaceProbeRadius = Number(val);
    $c.surfaceMetricsState = null;
    emitSceneAppearanceChange();
  };
  const updateSurfaceSmoothFromControl = (val) => {
    $c.sceneAppearanceState.surfaceSmoothness = Math.round(Number(val));
    $c.surfaceMetricsState = null;
    emitSceneAppearanceChange();
  };
  const updateCartoonQualityFromControl = (val) => {
    $c.sceneAppearanceState.cartoonQuality = val;
    emitSceneAppearanceChange();
  };
  const updateCartoonSmoothFromControl = (val) => {
    $c.sceneAppearanceState.cartoonSmoothness = Math.max(0, Math.min(10, Math.round(Number(val))));
    emitSceneAppearanceChange();
  };

  $c.sideViewVisibleMolstar = false;
  $c.sideViewVisibleStudio = false;
  $c.sideViewProfileMolstar = null;
  $c.sideViewProfileStudio = null;

  const btnMolstarSideView = $c.mount.querySelector('#btn-molstar-sideview');
  const btnStudioSideView = $c.mount.querySelector('#btn-studio-sideview');
  const molstarSideViewHud = new $c.SideViewHud($c.mount.querySelector('#molstar-sideview-mount'), {
    title: 'Side View',
    onOpticsChange: (nextVo) => applyViewOpticsFromUi(nextVo, { replace: true }),
    onAutoPocketSlab: () => $c.onAutoPocketSlab?.(),
    onReset: () => applyViewOpticsFromUi($c.createDefaultViewOptics(), { replace: true }),
    onClose: () => setSideViewHudVisible(false, 'molstar'),
  });
  const studioSideViewHud = new $c.SideViewHud($c.mount.querySelector('#studio-sideview-mount'), {
    title: 'Studio Side View',
    onOpticsChange: (nextVo) => applyViewOpticsFromUi(nextVo, { replace: true }),
    onAutoPocketSlab: () => $c.onAutoPocketSlab?.(),
    onReset: () => applyViewOpticsFromUi($c.createDefaultViewOptics(), { replace: true }),
    onClose: () => setSideViewHudVisible(false, 'studio'),
  });

  function setSideViewHudVisible(visible, pane = 'all') {
    const show = Boolean(visible);
    if (pane === 'molstar' || pane === 'all') {
      $c.sideViewVisibleMolstar = show;
      molstarSideViewHud.setVisible(show);
      if (btnMolstarSideView) {
        btnMolstarSideView.classList.toggle('active', show);
        btnMolstarSideView.setAttribute('aria-pressed', show ? 'true' : 'false');
      }
      analyzeViewOpticsCtrl.setSideViewActive(show);
    }
    if (pane === 'studio' || pane === 'all') {
      $c.sideViewVisibleStudio = show;
      studioSideViewHud.setVisible(show);
      if (btnStudioSideView) {
        btnStudioSideView.classList.toggle('active', show);
        btnStudioSideView.setAttribute('aria-pressed', show ? 'true' : 'false');
      }
      studioViewOpticsCtrl.setSideViewActive(show);
    }
    if (show) {
      $c.onToggleSideView?.({ visible: show, pane });
    }
  }

  function applyViewOpticsFromUi(patchOrFull, { replace = false } = {}) {
    const prevVo = $c.normalizeViewOptics($c.sceneAppearanceState.viewOptics);
    const nextVo = $c.normalizeViewOptics(
      replace ? patchOrFull : { ...prevVo, ...(patchOrFull || {}) }
    );
    $c.sceneAppearanceState = $c.normalizeSceneAppearance({
      ...$c.sceneAppearanceState,
      viewOptics: nextVo,
    });
    syncViewOpticsAll();
    $c.onViewOpticsChange?.({ ...nextVo }, { replace });
  }

  const analyzeViewOpticsCtrl = $c.createViewOpticsPanelController({
    mount: $c.mount,
    prefix: 'analyze',
    getOptics: () => $c.sceneAppearanceState.viewOptics,
    onPatchOptics: (patch, opts) => applyViewOpticsFromUi(patch, opts),
    onAutoPocketSlab: () => $c.onAutoPocketSlab?.(),
    onToggleSideView: () => setSideViewHudVisible(!$c.sideViewVisibleMolstar, 'molstar'),
  });
  const studioViewOpticsCtrl = $c.createViewOpticsPanelController({
    mount: $c.mount,
    prefix: 'studio',
    getOptics: () => $c.sceneAppearanceState.viewOptics,
    onPatchOptics: (patch, opts) => applyViewOpticsFromUi(patch, opts),
    onAutoPocketSlab: () => $c.onAutoPocketSlab?.(),
    onToggleSideView: () => setSideViewHudVisible(!$c.sideViewVisibleStudio, 'studio'),
  });
  analyzeViewOpticsCtrl.bind();
  studioViewOpticsCtrl.bind();

  btnMolstarSideView?.addEventListener('click', () => {
    setSideViewHudVisible(!$c.sideViewVisibleMolstar, 'molstar');
  });
  btnStudioSideView?.addEventListener('click', () => {
    setSideViewHudVisible(!$c.sideViewVisibleStudio, 'studio');
  });

  function syncViewOpticsAll() {
    const vo = $c.normalizeViewOptics($c.sceneAppearanceState.viewOptics);
    analyzeViewOpticsCtrl.sync(vo);
    studioViewOpticsCtrl.sync(vo);
    molstarSideViewHud.setState(vo, $c.sideViewProfileMolstar);
    studioSideViewHud.setState(vo, $c.sideViewProfileStudio);
  }
  syncViewOpticsAll();

  const updateSurfaceColorModeFromControl = (nextMode) => {
    const isScientificMap = ['electrostatic', 'lipophilicity', 'sasa', 'plddt'].includes(nextMode);
    const wasHidden = !$c.sceneAppearanceState.components.surface.visible;
    commitLabComponentEdit('surface', (comp) => {
      comp.colorMode = nextMode;
      if (isScientificMap) comp.visible = true;
    });
    if (isScientificMap && wasHidden) {
      const surfRepBtn = $c.mount.querySelector('#rep-surface');
      if (surfRepBtn && !surfRepBtn.classList.contains('active')) {
        surfRepBtn.classList.add('active');
        onToggleRep?.('surface', true);
      }
    }
  };
  $c.surfaceModeSelect?.addEventListener('change', () => updateSurfaceModeFromControl($c.surfaceModeSelect.value));
  $c.surfaceColormodeSelect?.addEventListener('change', () => updateSurfaceColorModeFromControl($c.surfaceColormodeSelect.value));
  $c.studioSurfaceColormode?.addEventListener('change', () => updateSurfaceColorModeFromControl($c.studioSurfaceColormode.value));
  $c.studioSurfaceMode?.addEventListener('change', () => updateSurfaceModeFromControl($c.studioSurfaceMode.value));
  $c.surfaceQualitySelect?.addEventListener('change', () => updateSurfaceQualityFromControl($c.surfaceQualitySelect.value));
  $c.studioSurfaceQuality?.addEventListener('change', () => updateSurfaceQualityFromControl($c.studioSurfaceQuality.value));
  $c.surfaceProbeInput?.addEventListener('change', () => updateSurfaceProbeFromControl($c.surfaceProbeInput.value));
  $c.studioSurfaceProbe?.addEventListener('change', () => updateSurfaceProbeFromControl($c.studioSurfaceProbe.value));
  $c.surfaceSmoothInput?.addEventListener('input', () => {
    if ($c.surfaceSmoothVal) $c.surfaceSmoothVal.textContent = String(Math.round(Number($c.surfaceSmoothInput.value)));
    if ($c.studioSurfaceSmoothVal) $c.studioSurfaceSmoothVal.textContent = String(Math.round(Number($c.surfaceSmoothInput.value)));
  });
  $c.studioSurfaceSmooth?.addEventListener('input', () => {
    if ($c.studioSurfaceSmoothVal) $c.studioSurfaceSmoothVal.textContent = String(Math.round(Number($c.studioSurfaceSmooth.value)));
    if ($c.surfaceSmoothVal) $c.surfaceSmoothVal.textContent = String(Math.round(Number($c.studioSurfaceSmooth.value)));
  });
  $c.surfaceSmoothInput?.addEventListener('change', () => updateSurfaceSmoothFromControl($c.surfaceSmoothInput.value));
  $c.studioSurfaceSmooth?.addEventListener('change', () => updateSurfaceSmoothFromControl($c.studioSurfaceSmooth.value));

  $c.cartoonQualitySelect?.addEventListener('change', () => updateCartoonQualityFromControl($c.cartoonQualitySelect.value));
  $c.studioCartoonQuality?.addEventListener('change', () => updateCartoonQualityFromControl($c.studioCartoonQuality.value));
  $c.cartoonSmoothInput?.addEventListener('input', () => {
    const v = String(Math.round(Number($c.cartoonSmoothInput.value)));
    if ($c.cartoonSmoothVal) $c.cartoonSmoothVal.textContent = v;
    if ($c.studioCartoonSmoothVal) $c.studioCartoonSmoothVal.textContent = v;
  });
  $c.studioCartoonSmooth?.addEventListener('input', () => {
    const v = String(Math.round(Number($c.studioCartoonSmooth.value)));
    if ($c.studioCartoonSmoothVal) $c.studioCartoonSmoothVal.textContent = v;
    if ($c.cartoonSmoothVal) $c.cartoonSmoothVal.textContent = v;
  });
  $c.cartoonSmoothInput?.addEventListener('change', () => updateCartoonSmoothFromControl($c.cartoonSmoothInput.value));
  $c.studioCartoonSmooth?.addEventListener('change', () => updateCartoonSmoothFromControl($c.studioCartoonSmooth.value));

  const updateLigandStyleFromControl = (val) => {
    $c.sceneAppearanceState.ligandStyle = val;
    emitSceneAppearanceChange();
  };
  const updateLigandSurfModeFromControl = (val) => {
    $c.sceneAppearanceState.ligandSurfaceMode = val;
    emitSceneAppearanceChange();
  };
  const updateLigandSurfColorFromControl = (val) => {
    $c.sceneAppearanceState.ligandSurfaceColorMode = val;
    if ($c.sceneAppearanceState.components?.ligand) {
      $c.sceneAppearanceState.components.ligand.colorMode = val === 'uniform' ? 'uniform' : 'cpk';
    }
    emitSceneAppearanceChange();
  };
  const updateLigandSurfOpacityFromControl = (val) => {
    $c.sceneAppearanceState.ligandSurfaceOpacity = Number(val);
    emitSceneAppearanceChange();
  };

  $c.dockLigandStyleSelect?.addEventListener('change', () => updateLigandStyleFromControl($c.dockLigandStyleSelect.value));
  $c.studioLigandStyle?.addEventListener('change', () => updateLigandStyleFromControl($c.studioLigandStyle.value));
  $c.mount.querySelectorAll('[data-ligand-style]').forEach((btn) => {
    btn.addEventListener('click', () => updateLigandStyleFromControl(btn.dataset.ligandStyle));
  });

  const updateCrystalLigandStyleFromControl = (val) => {
    $c.sceneAppearanceState.crystalLigandStyle = val;
    emitSceneAppearanceChange();
  };
  $c.analyzeCrystalStyle?.addEventListener('change', () =>
    updateCrystalLigandStyleFromControl($c.analyzeCrystalStyle.value)
  );
  $c.studioCrystalLigandStyle?.addEventListener('change', () =>
    updateCrystalLigandStyleFromControl($c.studioCrystalLigandStyle.value)
  );

  function setComponentMaterialKeepColor(cid, matId) {
    const matDef = $c.MATERIAL_TEXTURE_DEFINITIONS[matId];
    if (!$c.sceneAppearanceState.components[cid] || !matDef) return;
    const d = matDef.defaults;
    const defSub = $c.resolveMaterialSubPreset(matId, null);
    const nextComp = {
      ...$c.sceneAppearanceState.components[cid],
      material: matId,
      subPresetId: defSub?.id || null,
      roughness: d.roughness,
      metalness: d.metalness,
      opacity: d.opacity ?? 1.0,
      textureScale: d.textureScale ?? 1.5,
    };
    if (matId === 'organic-sss' && defSub?.surface?.sssProfile) {
      nextComp.sssProfile = { ...defSub.surface.sssProfile };
      delete nextComp.materialProfile;
    } else if (defSub?.materialProfile) {
      nextComp.materialProfile = { ...defSub.materialProfile };
      delete nextComp.sssProfile;
    } else {
      delete nextComp.sssProfile;
      delete nextComp.materialProfile;
    }
    $c.sceneAppearanceState.components[cid] = nextComp;
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState = $c.applyManualComponentOverrideInArtistic($c.sceneAppearanceState, cid, { ...nextComp });
    }
    $c.activeTuneComponent = cid;
    emitSceneAppearanceChange();
  }

  function bindComponentAppearanceControls(cid, { materialEl, colorModeEl, colorEl, extraColorEls = [] } = {}) {
    materialEl?.addEventListener('change', () => {
      setComponentMaterialKeepColor(cid, materialEl.value);
    });
    colorModeEl?.addEventListener('change', () => {
      if ($c.sceneAppearanceState.components[cid]) {
        $c.sceneAppearanceState.components[cid].colorMode = colorModeEl.value;
        $c.activeTuneComponent = cid;
        emitSceneAppearanceChange();
      }
    });
    for (const el of [colorEl, ...extraColorEls].filter(Boolean)) {
      el.addEventListener('input', () => {
        if ($c.sceneAppearanceState.components[cid]) {
          $c.sceneAppearanceState.components[cid].color = el.value;
          $c.activeTuneComponent = cid;
          emitSceneAppearanceChange();
        }
      });
    }
  }
  bindComponentAppearanceControls('ligand', {
    materialEl: $c.analyzeLigandMaterial,
    colorModeEl: $c.analyzeLigandColormode,
    colorEl: $c.analyzeLigandColor,
    extraColorEls: [$c.dockPoseColor],
  });
  bindComponentAppearanceControls('crystalLigand', {
    materialEl: $c.analyzeCrystalMaterial,
    colorModeEl: $c.analyzeCrystalColormode,
    colorEl: $c.analyzeCrystalColor,
    extraColorEls: [$c.dockCrystalColor],
  });
  $c.ligandSurfaceMode?.addEventListener('change', () => updateLigandSurfModeFromControl($c.ligandSurfaceMode.value));
  $c.studioLigandSurfaceMode?.addEventListener('change', () => updateLigandSurfModeFromControl($c.studioLigandSurfaceMode.value));
  $c.ligandSurfaceColormode?.addEventListener('change', () => updateLigandSurfColorFromControl($c.ligandSurfaceColormode.value));
  $c.studioLigandSurfaceColormode?.addEventListener('change', () => updateLigandSurfColorFromControl($c.studioLigandSurfaceColormode.value));
  $c.ligandSurfaceOpacity?.addEventListener('input', () => {
    const pct = `${Math.round(Number($c.ligandSurfaceOpacity.value) * 100)}%`;
    if ($c.ligandSurfaceOpacityVal) $c.ligandSurfaceOpacityVal.textContent = pct;
    if ($c.studioLigandSurfaceOpacityVal) $c.studioLigandSurfaceOpacityVal.textContent = pct;
  });
  $c.studioLigandSurfaceOpacity?.addEventListener('input', () => {
    const pct = `${Math.round(Number($c.studioLigandSurfaceOpacity.value) * 100)}%`;
    if ($c.studioLigandSurfaceOpacityVal) $c.studioLigandSurfaceOpacityVal.textContent = pct;
    if ($c.ligandSurfaceOpacityVal) $c.ligandSurfaceOpacityVal.textContent = pct;
  });
  $c.ligandSurfaceOpacity?.addEventListener('change', () => updateLigandSurfOpacityFromControl($c.ligandSurfaceOpacity.value));
  $c.studioLigandSurfaceOpacity?.addEventListener('change', () => updateLigandSurfOpacityFromControl($c.studioLigandSurfaceOpacity.value));

  $c.studioBgSelect.addEventListener('change', () => {
    const opt = $c.STUDIO_BACKGROUND_OPTIONS.find((b) => b.id === $c.studioBgSelect.value);
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState.artisticProfile = $c.normalizeArtisticProfile({
        ...$c.sceneAppearanceState.artisticProfile,
        background: $c.studioBgSelect.value,
        ...(opt ? { backgroundHex: opt.hex } : {}),
      });
    } else {
      $c.sceneAppearanceState.background = $c.studioBgSelect.value;
      if (opt) $c.sceneAppearanceState.backgroundHex = opt.hex;
    }
    emitSceneAppearanceChange();
  });
  $c.studioBgCustomColor?.addEventListener('change', () => {
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState.artisticProfile = $c.normalizeArtisticProfile({
        ...$c.sceneAppearanceState.artisticProfile,
        background: 'custom',
        backgroundHex: $c.studioBgCustomColor.value,
      });
      emitSceneAppearanceChange();
    }
  });
  $c.studioLightingSelect.addEventListener('change', () => {
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState.artisticProfile = $c.normalizeArtisticProfile({
        ...$c.sceneAppearanceState.artisticProfile,
        lighting: $c.studioLightingSelect.value,
        lightRig: $c.createDefaultLightRig($c.studioLightingSelect.value),
      });
    } else {
      $c.sceneAppearanceState.lighting = $c.studioLightingSelect.value;
      $c.sceneAppearanceState.lightRig = $c.createDefaultLightRig($c.sceneAppearanceState.lighting);
    }
    emitSceneAppearanceChange();
  });
  $c.studioAoSlider?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number($c.studioAoSlider.value) || 0));
    if ($c.studioAoVal) $c.studioAoVal.textContent = `${Math.round(v * 100)}%`;
  });
  $c.studioAoSlider?.addEventListener('change', () => {
    const v = Math.min(1, Math.max(0, Number($c.studioAoSlider.value) || 0));
    const rounded = Math.round(v * 100) / 100;
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState.artisticProfile = $c.normalizeArtisticProfile({
        ...$c.sceneAppearanceState.artisticProfile,
        ambientOcclusion: rounded,
      });
    } else {
      $c.sceneAppearanceState.ambientOcclusion = rounded;
    }
    if ($c.studioAoVal) $c.studioAoVal.textContent = `${Math.round(v * 100)}%`;
    emitSceneAppearanceChange();
  });
  $c.studioCastShadows?.addEventListener('change', () => {
    const checked = Boolean($c.studioCastShadows.checked);
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState.artisticProfile = $c.normalizeArtisticProfile({
        ...$c.sceneAppearanceState.artisticProfile,
        castShadows: checked,
      });
    } else {
      $c.sceneAppearanceState.castShadows = checked;
    }
    emitSceneAppearanceChange();
  });
  $c.studioShadowStrength?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number($c.studioShadowStrength.value) || 0));
    if ($c.studioShadowStrengthVal) $c.studioShadowStrengthVal.textContent = `${Math.round(v * 100)}%`;
  });
  $c.studioShadowStrength?.addEventListener('change', () => {
    const v = Math.min(1, Math.max(0, Number($c.studioShadowStrength.value) || 0));
    const rounded = Math.round(v * 100) / 100;
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState.artisticProfile = $c.normalizeArtisticProfile({
        ...$c.sceneAppearanceState.artisticProfile,
        shadowStrength: rounded,
      });
    } else {
      $c.sceneAppearanceState.shadowStrength = rounded;
    }
    if ($c.studioShadowStrengthVal) $c.studioShadowStrengthVal.textContent = `${Math.round(v * 100)}%`;
    emitSceneAppearanceChange();
  });
  $c.compTuneApplyColor?.addEventListener('change', () => {
    const cid = $c.SCENE_COMPONENT_IDS.includes($c.activeTuneComponent) ? $c.activeTuneComponent : 'surface';
    $c.tuneApplyColorOverrides.set(cid, Boolean($c.compTuneApplyColor.checked));
  });
  $c.compTuneSubpresetSelect?.addEventListener('change', () => {
    applyTuneSubPreset($c.compTuneSubpresetSelect.value);
  });
  $c.studioIncludeLabels.addEventListener('change', () => {
    const checked = Boolean($c.studioIncludeLabels.checked);
    if ($c.studioAnnotationsQuick) {
      $c.studioAnnotationsQuick.style.display = checked ? '' : 'none';
    }
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState.artisticProfile = $c.normalizeArtisticProfile({
        ...$c.sceneAppearanceState.artisticProfile,
        includeLabels: checked,
      });
    } else {
      $c.sceneAppearanceState.includeLabels = checked;
    }
    emitSceneAppearanceChange();
  });

  $c.mount.querySelectorAll('[data-comp-vis]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const cid = cb.dataset.compVis;
      const checked = Boolean(cb.checked);
      if ($c.sceneAppearanceState.studioMode === 'artistic') {
        const curArt = $c.normalizeArtisticProfile($c.sceneAppearanceState.artisticProfile);
        curArt.componentVisibility = { ...curArt.componentVisibility, [cid]: checked };
        curArt.userTouchedVisibility = true;
        $c.sceneAppearanceState.artisticProfile = curArt;
        emitSceneAppearanceChange();
      } else if ($c.sceneAppearanceState.components[cid]) {
        $c.sceneAppearanceState.components[cid].visible = checked;
        emitSceneAppearanceChange();
      }
    });
  });

  $c.mount.querySelectorAll('[data-comp-mat]').forEach((sel) => {
    sel.addEventListener('change', () => {
      setComponentMaterialKeepColor(sel.dataset.compMat, sel.value);
    });
  });

  $c.mount.querySelectorAll('[data-comp-colormode]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const cid = sel.dataset.compColormode;
      const nextMode = sel.value;
      const autoShowSurface =
        cid === 'surface' && ['electrostatic', 'lipophilicity', 'sasa', 'plddt'].includes(nextMode);
      const wasHidden = autoShowSurface && !$c.sceneAppearanceState.components.surface.visible;
      commitLabComponentEdit(cid, (comp) => {
        comp.colorMode = nextMode;
        if (autoShowSurface) comp.visible = true;
      });
      if (wasHidden) {
        const surfRepBtn = $c.mount.querySelector('#rep-surface');
        if (surfRepBtn && !surfRepBtn.classList.contains('active')) {
          surfRepBtn.classList.add('active');
          onToggleRep?.('surface', true);
        }
      }
    });
  });

  function commitLabComponentEdit(cid, mutatorFn) {
    const comp = $c.sceneAppearanceState.components[cid];
    if (!comp) return;
    mutatorFn(comp);
    if ($c.sceneAppearanceState.studioMode === 'artistic') {
      $c.sceneAppearanceState = $c.applyManualComponentOverrideInArtistic($c.sceneAppearanceState, cid, { ...comp });
    }
    emitSceneAppearanceChange();
  }

  $c.mount.querySelectorAll('[data-comp-color]').forEach((inp) => {
    inp.addEventListener('input', () => {
      const cid = inp.dataset.compColor;
      commitLabComponentEdit(cid, (comp) => {
        comp.color = inp.value;
      });
    });
  });

  $c.mount.querySelectorAll('[data-comp-tune]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $c.activeTuneComponent = btn.dataset.compTune;
      if ($c.compTunePanelEl) $c.compTunePanelEl.dataset.tuneOpen = '1';
      syncTunePanel();
    });
  });

  $c.compTuneColormode.addEventListener('change', () => {
    commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      comp.colorMode = $c.compTuneColormode.value;
    });
  });
  $c.compTuneRoughness.addEventListener('change', () => {
    commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      comp.roughness = Number($c.compTuneRoughness.value);
    });
  });
  $c.compTuneMetalness.addEventListener('change', () => {
    commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      comp.metalness = Number($c.compTuneMetalness.value);
    });
  });
  $c.compTuneOpacity.addEventListener('change', () => {
    commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      comp.opacity = Number($c.compTuneOpacity.value);
    });
  });
  $c.compTuneScale.addEventListener('change', () => {
    commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      comp.textureScale = Number($c.compTuneScale.value);
    });
  });
  $c.compTuneIor?.addEventListener('input', () => {
    const v = Math.round(Math.min(2.4, Math.max(1.0, Number($c.compTuneIor.value) || 1.48)) * 100) / 100;
    if ($c.compTuneIorVal) {
      const tag =
        v <= 1.05
          ? 'Air'
          : v <= 1.24
            ? 'Veil'
            : v <= 1.35
              ? 'Ice/Water'
              : v <= 1.45
                ? 'Wax/Gel'
                : v <= 1.56
                  ? 'Glass/Quartz'
                  : v <= 1.85
                    ? 'Crystal'
                    : 'Diamond';
      $c.compTuneIorVal.textContent = `${v.toFixed(2)} · ${tag}`;
    }
  });
  $c.compTuneIor?.addEventListener('change', () => {
    const v = Math.round(Math.min(2.4, Math.max(1.0, Number($c.compTuneIor.value) || 1.48)) * 100) / 100;
    commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      if (comp.material === 'organic-sss') {
        comp.sssProfile = { ...(comp.sssProfile || {}), ior: v };
      } else if (comp.material === 'iridescent-pearl') {
        comp.materialProfile = { ...(comp.materialProfile || {}), iridescenceIOR: v };
      } else {
        comp.materialProfile = { ...(comp.materialProfile || {}), ior: v };
      }
    });
  });
  $c.compTuneFresnel?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number($c.compTuneFresnel.value) || 0));
    if ($c.compTuneFresnelVal) $c.compTuneFresnelVal.textContent = `${Math.round(v * 100)}%`;
  });
  $c.compTuneFresnel?.addEventListener('change', () => {
    const v = Math.round(Math.min(1, Math.max(0, Number($c.compTuneFresnel.value) || 0)) * 100) / 100;
    commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      comp.materialProfile = { ...(comp.materialProfile || {}), fresnelFalloff: v };
    });
  });
  $c.compTuneTransmission?.addEventListener('input', () => {
    const v = Math.min(1, Math.max(0, Number($c.compTuneTransmission.value) || 0));
    if ($c.compTuneTransmissionVal) $c.compTuneTransmissionVal.textContent = `${Math.round(v * 100)}%`;
  });
  return { resetAllAnalysisPanels, applyCustomSearchSelection, wirePreparedPicker, buildUtilityReqBase, buildDiagScorePayload, interceptUninstalledSelectedEngine, triggerSingleOrBatchDocking, btnCancelDocking, syncResidueLabelControls, emitResidueLabelChange, resolveTuneApplyColor, applyTuneSubPreset, syncTunePanel, syncAppearanceControls, renderSurfaceSasaReadout, emitSceneAppearanceChange, updateSurfaceModeFromControl, updateSurfaceQualityFromControl, updateSurfaceProbeFromControl, updateSurfaceSmoothFromControl, updateCartoonQualityFromControl, updateCartoonSmoothFromControl, btnMolstarSideView, btnStudioSideView, molstarSideViewHud, studioSideViewHud, setSideViewHudVisible, applyViewOpticsFromUi, analyzeViewOpticsCtrl, studioViewOpticsCtrl, syncViewOpticsAll, updateSurfaceColorModeFromControl, updateLigandStyleFromControl, updateLigandSurfModeFromControl, updateLigandSurfColorFromControl, updateLigandSurfOpacityFromControl, updateCrystalLigandStyleFromControl, setComponentMaterialKeepColor, bindComponentAppearanceControls, commitLabComponentEdit };
}
