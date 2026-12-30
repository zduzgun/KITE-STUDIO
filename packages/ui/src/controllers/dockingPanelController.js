// SPDX-License-Identifier: Apache-2.0
// Tab visuals, GridBox/Prep controls, Engine Installer, and Docking/Interactions UI.

export function createDockingPanelController($c) {
  function applyTabVisuals(tab) {
    $c.activeTab = tab;
    $c.mount.querySelectorAll('.kite-tab').forEach((btn) => {
      const isActive = btn.dataset.tab === tab;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', String(isActive));
    });
    $c.mount.querySelectorAll?.('[data-mobile-tab]')?.forEach?.((btn) => {
      const isActive = btn.dataset?.mobileTab === tab;
      btn.classList?.toggle?.('active', isActive);
      btn.setAttribute?.('aria-pressed', String(isActive));
    });
    const mobileSheetTitle = $c.mount.querySelector?.('#mobile-sheet-title');
    if (mobileSheetTitle) {
      const labels = {
        docking: 'Docking & Grid Controls',
        analyze: '3D & Interaction Controls',
        studio: 'Studio Render Controls',
        md: 'MD Trajectory Controls',
        affinity: 'Boltz-2 Affinity Controls',
      };
      mobileSheetTitle.textContent = labels[tab] || 'Controls';
    }
    $c.mount.querySelectorAll('.kite-tab-panel').forEach((panel) => {
      panel.classList.toggle('active', panel.dataset.panel === tab);
    });

    const showMolstar =
      tab === 'docking' ||
      tab === 'analyze' ||
      (tab === 'md' && !$c.isWebEdition) ||
      tab === 'affinity';
    $c.mount.querySelector('#pane-molstar').classList.toggle('active', showMolstar);
    $c.mount.querySelector('#pane-studio').classList.toggle('active', tab === 'studio');
    $c.mount.querySelector('#pane-md')?.classList.toggle('active', false);
    $c.sequenceStripBar.classList.toggle('visible', tab === 'analyze');
    if ($c.diagram2dDock) {
      $c.diagram2dDock.style.display = tab === 'analyze' && $c.diagram2dExpanded ? 'flex' : 'none';
    }
    const mdDock = $c.mount.querySelector('#md-workbench-dock');
    if (mdDock) {
      mdDock.style.display = tab === 'md' && !$c.isWebEdition ? 'flex' : 'none';
      if (tab === 'md' && !$c.isWebEdition) {
        mdDock.style.height = `${$c.mdDockHeight}px`;
      }
    }
    const affDock = $c.mount.querySelector('#affinity-workbench-dock');
    if (affDock) {
      affDock.style.display = tab === 'affinity' ? 'flex' : 'none';
    }
  }

  function syncPresetButtons(activePreset) {
    $c.presetBadge.textContent = activePreset;
    $c.mount.querySelectorAll('[data-preset]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.preset === activePreset);
    });
  }

  function syncGridBoxInputs(box) {
    $c.gridBoxState = {
      center: [Number(box.center[0]), Number(box.center[1]), Number(box.center[2])],
      size: [Number(box.size[0]), Number(box.size[1]), Number(box.size[2])],
      padding_angstrom: Number(box.padding_angstrom ?? $c.gridBoxState.padding_angstrom ?? 4.0),
      visible: box.visible !== undefined ? Boolean(box.visible) : $c.gridBoxState.visible,
    };

    // Expand range slider bounds cleanly around crystal coordinates (which can be anywhere in [-200, 200])
    const setAxis = (pair, val, isCenter) => {
      const [rangeEl, numEl] = pair;
      if (isCenter) {
        const minBound = Math.min(-60, Math.floor(val - 40));
        const maxBound = Math.max(60, Math.ceil(val + 40));
        if (val < Number(rangeEl.min) + 5 || val > Number(rangeEl.max) - 5) {
          rangeEl.min = String(minBound);
          rangeEl.max = String(maxBound);
        }
      }
      rangeEl.value = val.toFixed(2);
      numEl.value = val.toFixed(1);
    };

    setAxis($c.gbControls.cx, $c.gridBoxState.center[0], true);
    setAxis($c.gbControls.cy, $c.gridBoxState.center[1], true);
    setAxis($c.gbControls.cz, $c.gridBoxState.center[2], true);
    setAxis($c.gbControls.sx, $c.gridBoxState.size[0], false);
    setAxis($c.gbControls.sy, $c.gridBoxState.size[1], false);
    setAxis($c.gbControls.sz, $c.gridBoxState.size[2], false);
    $c.paddingInput.value = $c.gridBoxState.padding_angstrom.toFixed(1);

    $c.btnGridBoxToggle.textContent = $c.gridBoxState.visible ? 'Box: Visible' : 'Box: Hidden';
    $c.btnGridBoxToggle.classList.toggle('active', $c.gridBoxState.visible);
    if ($c.gridboxSummaryLine) {
      const c = $c.gridBoxState.center.map((v) => Number(v).toFixed(1)).join(', ');
      const s = $c.gridBoxState.size.map((v) => Number(v).toFixed(1)).join(' × ');
      $c.gridboxSummaryLine.textContent = `Center (${c}) · Size ${s} Å`;
    }
  }

  function emitGridBoxFromInputs() {
    const next = {
      center: [
        parseFloat($c.gbControls.cx[1].value) || 0,
        parseFloat($c.gbControls.cy[1].value) || 0,
        parseFloat($c.gbControls.cz[1].value) || 0,
      ],
      size: [
        Math.max(12, Math.min(200, parseFloat($c.gbControls.sx[1].value) || 20)),
        Math.max(12, Math.min(200, parseFloat($c.gbControls.sy[1].value) || 20)),
        Math.max(12, Math.min(200, parseFloat($c.gbControls.sz[1].value) || 20)),
      ],
      padding_angstrom: Math.max(0, Math.min(40, parseFloat($c.paddingInput.value) || 4.0)),
      visible: $c.gridBoxState.visible,
    };
    $c.gridBoxState = next;
    if ($c.gridboxSummaryLine) {
      const c = next.center.map((v) => Number(v).toFixed(1)).join(', ');
      const s = next.size.map((v) => Number(v).toFixed(1)).join(' × ');
      $c.gridboxSummaryLine.textContent = `Center (${c}) · Size ${s} Å`;
    }
    $c.onGridBoxChange?.({ ...next, center: [...next.center], size: [...next.size] });
  }

  function wireAxisPair([rangeEl, numEl]) {
    rangeEl.addEventListener('input', () => {
      numEl.value = Number(rangeEl.value).toFixed(1);
      emitGridBoxFromInputs();
    });
    numEl.addEventListener('change', () => {
      const val = parseFloat(numEl.value);
      if (Number.isFinite(val)) {
        if (val < Number(rangeEl.min)) rangeEl.min = String(Math.floor(val - 20));
        if (val > Number(rangeEl.max)) rangeEl.max = String(Math.ceil(val + 20));
        rangeEl.value = String(val);
        emitGridBoxFromInputs();
      }
    });
  }

  Object.values($c.gbControls).forEach(wireAxisPair);

  function engineSupportsFlexibleSideChains(pipeline) {
    const p = String(pipeline || $c.dockPipeline || '').toLowerCase();
    // AutoDock Vina desktop supports real _flex.pdbqt + --flex execution (v0.7.0).
    return p === 'vina' && !$c.isWasmWeb;
  }

  function syncFlexResiduesState() {
    const isExplicit = $c.prepFlexMode.value === 'explicit_residues';
    $c.prepFlexResidues.disabled = !isExplicit;
    const noteEl = $c.mount.querySelector('#prep-flex-capability-note');
    if (noteEl) {
      const wantsFlex = $c.prepFlexMode.value && $c.prepFlexMode.value !== 'rigid';
      const supported = engineSupportsFlexibleSideChains($c.dockPipeline);
      if (wantsFlex && !supported) {
        noteEl.style.display = 'block';
        noteEl.textContent =
          'Engine Capability Notice: Flexible receptor side chains are not executed by the active engine yet — rigid receptor docking will be run and recorded honestly in Methods.';
      } else {
        noteEl.style.display = 'none';
        noteEl.textContent = '';
      }
    }
  }

  function readPrepConfig() {
    return {
      water_retention: $c.prepWaterMode.value || 'strip_bulk',
      cofactor_retention: $c.prepCofactorMode.value || 'retain_all',
      metal_retention: $c.prepMetalMode.value || 'retain_and_coordinate',
      protonation_mode: $c.prepProtonationMode.value || 'physiological_ph74',
      flexible_side_chains: {
        mode: $c.prepFlexMode.value || 'rigid',
        residues: $c.parseResidueList($c.prepFlexResidues.value),
        max_residues: $c.prepMaxResidues,
      },
      ligand: {
        strip_explicit_h: Boolean($c.prepLigStripH.checked),
        assign_partial_charges: Boolean($c.prepLigCharges.checked),
        allow_torsion_sampling: Boolean($c.prepLigTorsion.checked),
        coordinate_mode: $c.prepLigCoordMode?.value || 'preserve_original',
        allow_lossy_stereo_h_strip: Boolean($c.prepLigAllowLossyStereoH?.checked),
        atom_charge_overrides: { ...$c.prepAtomChargeOverrides },
      },
    };
  }

  function applyPrepConfig(prep) {
    if (!prep || typeof prep !== 'object') return;
    if (prep.water_retention !== undefined) $c.prepWaterMode.value = String(prep.water_retention);
    if (prep.cofactor_retention !== undefined) $c.prepCofactorMode.value = String(prep.cofactor_retention);
    if (prep.metal_retention !== undefined) $c.prepMetalMode.value = String(prep.metal_retention);
    if (prep.protonation_mode !== undefined) $c.prepProtonationMode.value = String(prep.protonation_mode);
    const flex = prep.flexible_side_chains || prep.flexibleSideChains;
    if (flex && typeof flex === 'object') {
      if (flex.mode !== undefined) $c.prepFlexMode.value = String(flex.mode);
      if (Array.isArray(flex.residues)) {
        $c.prepFlexResidues.value = flex.residues.join(', ');
      } else if (typeof flex.residues === 'string') {
        $c.prepFlexResidues.value = flex.residues;
      }
      if (flex.max_residues !== undefined) {
        $c.prepMaxResidues = Number(flex.max_residues);
      } else if (flex.maxResidues !== undefined) {
        $c.prepMaxResidues = Number(flex.maxResidues);
      }
    }
    const lig = prep.ligand;
    if (lig && typeof lig === 'object') {
      if (lig.strip_explicit_h !== undefined) $c.prepLigStripH.checked = Boolean(lig.strip_explicit_h);
      if (lig.assign_partial_charges !== undefined) {
        $c.prepLigCharges.checked = Boolean(lig.assign_partial_charges);
      }
      if (lig.allow_torsion_sampling !== undefined) {
        $c.prepLigTorsion.checked = Boolean(lig.allow_torsion_sampling);
      }
      if ($c.prepLigCoordMode && (lig.coordinate_mode !== undefined || lig.coordinateMode !== undefined)) {
        $c.prepLigCoordMode.value = String(lig.coordinate_mode ?? lig.coordinateMode);
      }
      if (
        $c.prepLigAllowLossyStereoH &&
        (lig.allow_lossy_stereo_h_strip !== undefined || lig.allowLossyStereoHStrip !== undefined)
      ) {
        $c.prepLigAllowLossyStereoH.checked = Boolean(
          lig.allow_lossy_stereo_h_strip ?? lig.allowLossyStereoHStrip
        );
      }
      const rawOverrides = lig.atom_charge_overrides ?? lig.atomChargeOverrides;
      if (rawOverrides && typeof rawOverrides === 'object' && !Array.isArray(rawOverrides)) {
        const cleanOv = {};
        for (const [k, v] of Object.entries(rawOverrides)) {
          const idx = Number(k);
          const fc = Number(v);
          if (Number.isInteger(idx) && idx >= 0 && Number.isInteger(fc) && fc >= -2 && fc <= 2) {
            cleanOv[String(idx)] = fc;
          }
        }
        $c.prepAtomChargeOverrides = cleanOv;
      } else if (rawOverrides !== undefined) {
        $c.prepAtomChargeOverrides = {};
      }
    }
    syncFlexResiduesState();
    $c.notifyDockingSettingsChanged('prep config updated');
  }

  function getEffectiveBinPath() {
    const manual = String($c.dockKiteBinInput?.value ?? '').trim();
    if (manual.length > 0) return manual;
    const picked = String($c.dockDiscoveredBinSelect?.value ?? '').trim();
    return picked.length > 0 ? picked : null;
  }

  const btnDockToggleAllEngines = $c.mount.querySelector('#btn-dock-toggle-all-engines');
  const cardDockPrep = $c.mount.querySelector('#card-dock-prep');
  const btnPrepDetailsToggle = $c.mount.querySelector('#btn-prep-details-toggle');
  const prepCompactSummaryEl = $c.mount.querySelector('#prep-compact-summary');
  const dockNextStepBar = $c.mount.querySelector('#dock-next-step-bar');
  const btnDockNextContacts = $c.mount.querySelector('#btn-dock-next-contacts');
  const btnDockNextStudio = $c.mount.querySelector('#btn-dock-next-studio');
  const panelAnalyzeEl = $c.mount.querySelector('#panel-analyze');
  const analyzeContactsTabPill = $c.mount.querySelector('#analyze-contacts-tab-pill');
  const compTunePanelEl = $c.mount.querySelector('#comp-tune-panel');
  const btnCompTuneClose = $c.mount.querySelector('#btn-comp-tune-close');
  const studioViewOpticsCard = $c.mount.querySelector('#studio-view-optics-card');
  const blenderBridgeCard = $c.mount.querySelector('#blender-bridge-card');
  const btnBlenderCardToggle = $c.mount.querySelector('#btn-blender-card-toggle');
  $c.showAllDockingEngines = false;
  $c.userPinnedPrepExpanded = false;
  $c.activeAnalyzeSection = 'view';

  function assignAnalyzeSectionGroups() {
    const groupMap = [
      ['#analyze-view-optics-card', 'view'],
      ['#pose-comparison-card', 'contacts'],
      ['#density-studio-card', 'validate'],
      ['#medchem-lab-card', 'validate'],
      ['#pharmacophore-card', 'validate'],
      ['#pocket-hunter-card', 'explore'],
      ['#mutation-lab-card', 'explore'],
      ['#hydrosite-card', 'explore'],
      ['#trust-shield-card', 'explore'],
    ];
    for (const [sel, group] of groupMap) {
      const node = $c.mount.querySelector(sel);
      if (node) node.dataset.analyzeGroup = group;
    }
  }
  assignAnalyzeSectionGroups();

  btnCompTuneClose?.addEventListener('click', () => {
    if (compTunePanelEl) compTunePanelEl.dataset.tuneOpen = '0';
  });

  const btnStudioVoptToggle = $c.mount.querySelector('#btn-studio-vopt-toggle');
  btnStudioVoptToggle?.addEventListener('click', () => {
    if (!studioViewOpticsCard) return;
    const nextCollapsed = studioViewOpticsCard.dataset.studioCardCollapsed !== '1';
    studioViewOpticsCard.dataset.studioCardCollapsed = nextCollapsed ? '1' : '0';
    btnStudioVoptToggle.textContent = nextCollapsed ? 'Expand ▾' : 'Hide';
    btnStudioVoptToggle.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
  });

  btnBlenderCardToggle?.addEventListener('click', () => {
    if (!blenderBridgeCard) return;
    const nextCollapsed = blenderBridgeCard.dataset.studioCardCollapsed !== '1';
    blenderBridgeCard.dataset.studioCardCollapsed = nextCollapsed ? '1' : '0';
    btnBlenderCardToggle.textContent = nextCollapsed ? 'Expand ▾' : 'Hide';
    btnBlenderCardToggle.setAttribute('aria-expanded', nextCollapsed ? 'false' : 'true');
  });

  $c.mount.querySelector('#btn-studio-sticky-export-png')?.addEventListener('click', () => {
    $c.mount.querySelector('#btn-png')?.click?.();
  });
  $c.mount.querySelector('#btn-studio-sticky-pub-figure')?.addEventListener('click', () => {
    $c.pubFigureModal.open();
  });

  function setAnalyzeSection(sectionId, { scrollTop = false } = {}) {
    const allowed = new Set(['view', 'contacts', 'validate', 'explore']);
    let next = allowed.has(sectionId) ? sectionId : 'view';
    if ($c.isWebEdition && (next === 'validate' || next === 'explore')) {
      next = 'view';
    }
    $c.activeAnalyzeSection = next;
    if (panelAnalyzeEl) {
      panelAnalyzeEl.dataset.analyzeSection = next;
    }
    $c.mount.querySelectorAll('[data-analyze-tab]').forEach((btn) => {
      const active = btn.dataset.analyzeTab === next;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-selected', active ? 'true' : 'false');
    });
    if (scrollTop) {
      const inspector = $c.mount.querySelector('.kite-inspector');
      if (inspector) inspector.scrollTop = 0;
    }
  }
  $c.mount.querySelectorAll('[data-analyze-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      setAnalyzeSection(btn.dataset.analyzeTab || 'view', { scrollTop: true });
    });
  });

  function setPrepCollapsed(collapsed) {
    if (!cardDockPrep) return;
    cardDockPrep.dataset.prepCollapsed = collapsed ? '1' : '0';
    if (btnPrepDetailsToggle) {
      btnPrepDetailsToggle.textContent = collapsed ? 'Details ▾' : 'Hide';
      btnPrepDetailsToggle.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
    }
  }
  btnPrepDetailsToggle?.addEventListener('click', () => {
    const nextCollapsed = cardDockPrep?.dataset?.prepCollapsed !== '1';
    $c.userPinnedPrepExpanded = !nextCollapsed;
    setPrepCollapsed(nextCollapsed);
  });

  btnDockToggleAllEngines?.addEventListener('click', () => {
    $c.showAllDockingEngines = !$c.showAllDockingEngines;
    renderEngineInstallerUI();
  });

  btnDockNextContacts?.addEventListener('click', () => {
    applyTabVisuals('analyze');
    $c.onTabChange?.('analyze');
    setAnalyzeSection('contacts', { scrollTop: true });
  });
  btnDockNextStudio?.addEventListener('click', () => {
    const sendBtn = $c.mount.querySelector('#btn-send-to-studio');
    if (sendBtn && typeof sendBtn.click === 'function') {
      sendBtn.click();
    } else {
      applyTabVisuals('studio');
      $c.onTabChange?.('studio');
    }
  });

  function findCatalogEntryById(engineId) {
    return $c.engineCatalog.find((e) => e.id === engineId) || null;
  }

  function renderEngineInstallerUI() {
    let installedChipCount = 0;
    let missingChipCount = 0;
    const chipMeta = [];
    $c.mount.querySelectorAll('#dock-engine-chips [data-dock-pipeline]').forEach((chip) => {
      const dot = chip.querySelector('[data-engine-dot]');
      const id = dot?.dataset?.engineDot;
      const entry = id ? findCatalogEntryById(id) : null;
      const chipPipeline = chip.dataset.dockPipeline || null;
      const dotClass = $c.getEngineStatusDotClass(entry, { pipeline: chipPipeline });
      if (dot) dot.className = `kite-engine-dot ${dotClass}`;
      const isInstalled = dotClass === 'ready' || dotClass === 'update';
      const isMissing = dotClass === 'installable' || dotClass === 'missing' || dotClass === 'unsupported';
      if (isInstalled) installedChipCount += 1;
      if (isMissing) missingChipCount += 1;
      chipMeta.push({ chip, chipPipeline, isInstalled, isMissing });
    });

    const canCompactEngines = installedChipCount > 0 && missingChipCount > 0;
    if (btnDockToggleAllEngines) {
      btnDockToggleAllEngines.style.display = canCompactEngines ? '' : 'none';
      btnDockToggleAllEngines.textContent = $c.showAllDockingEngines
        ? 'Ready Only'
        : `+ More (${missingChipCount})`;
      btnDockToggleAllEngines.setAttribute('aria-expanded', $c.showAllDockingEngines ? 'true' : 'false');
    }
    for (const item of chipMeta) {
      const isActiveChip = item.chipPipeline === $c.dockPipeline;
      const hideChip = canCompactEngines && !$c.showAllDockingEngines && !item.isInstalled && !isActiveChip;
      item.chip.dataset.engineHidden = hideChip ? '1' : '0';
    }

    const selectedEngineId = $c.pipelineToEngineId($c.dockPipeline);
    const selectedEntry = findCatalogEntryById(selectedEngineId);
    if ($c.dockEngineInstallerSlot) {
      $c.dockEngineInstallerSlot.innerHTML = $c.renderInlineEngineInstallCardHtml(
        selectedEntry,
        $c.engineInstallProgress.get(selectedEngineId) || null,
        {
          isWebEdition: $c.isWebEdition,
          allowAlternatives: true,
          registryRefreshing: $c.engineRegistryRefreshing,
          mmffPreparing: $c.kiteMmffPreparing,
          pipeline: $c.dockPipeline,
        }
      );
    }
    if ($c.dockManagedEnginesSlot) {
      $c.dockManagedEnginesSlot.innerHTML = $c.renderManagedEnginesListHtml(
        $c.engineCatalog,
        $c.engineInstallProgress,
        { isWebEdition: $c.isWebEdition }
      );
    }
    $c.tab5AffinityPanel?.setEngineCatalog?.($c.engineCatalog, $c.engineInstallProgress);
    syncRunDockingButtonLabel();
    $c.refreshLigandAuditTargetNote();
  }

  function focusInlineEngineInstallerCard() {
    if (!$c.dockEngineInstallerSlot) return false;
    const card = $c.dockEngineInstallerSlot.querySelector('.kite-engine-install-card');
    if (!card) return false;
    if ($c.errorBanner) $c.errorBanner.style.display = 'none';
    if (typeof card.scrollIntoView === 'function') {
      card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
    card.classList.add('is-attention');
    if ($c.engineInstallerAttentionTimer) clearTimeout($c.engineInstallerAttentionTimer);
    if (typeof setTimeout === 'function') {
      $c.engineInstallerAttentionTimer = setTimeout(() => {
        card.classList.remove('is-attention');
      }, 1400);
      $c.engineInstallerAttentionTimer?.unref?.();
    }
    return true;
  }

  async function handleInstallEngine(engineId, opts = {}) {
    if (!$c.onInstallDockingEngine) return;
    if ($c.errorBanner) $c.errorBanner.style.display = 'none';
    $c.engineInstallProgress.set(engineId, {
      active: true,
      percent: 2,
      message: 'Preparing download...',
      error: '',
    });
    renderEngineInstallerUI();
    try {
      await $c.onInstallDockingEngine(
        {
          engine_id: engineId,
          use_wsl2: Boolean(opts?.use_wsl2),
        },
        (evt) => {
          if (!evt) return;
          $c.engineInstallProgress.set(engineId, {
            active: evt.stage !== 'complete' && evt.stage !== 'cancelled' && evt.stage !== 'failed',
            percent: Number(evt.percent ?? 0),
            message: evt.message || evt.stage || 'Installing...',
            error: '',
          });
          renderEngineInstallerUI();
        }
      );
      $c.engineInstallProgress.delete(engineId);
      await $c.onRefreshCapabilities?.();
      renderEngineInstallerUI();
    } catch (err) {
      const msg = err?.message || String(err || 'Installation failed');
      const isCancelled =
        err?.code === 'ENGINE_INSTALL_CANCELLED' || /cancel/i.test(msg);
      if (isCancelled) {
        $c.engineInstallProgress.delete(engineId);
      } else {
        $c.engineInstallProgress.set(engineId, {
          active: false,
          percent: 0,
          message: '',
          error: msg,
        });
      }
      renderEngineInstallerUI();
    }
  }

  async function handleCancelEngineInstall(engineId) {
    try {
      await $c.onCancelEngineInstall?.(engineId);
    } catch (_) {}
  }

  async function handleUninstallEngine(engineId) {
    if (!$c.onUninstallDockingEngine) return;
    try {
      await $c.onUninstallDockingEngine(engineId);
      $c.engineInstallProgress.delete(engineId);
      await $c.onRefreshCapabilities?.();
    } catch (err) {
      $c.engineInstallProgress.set(engineId, {
        active: false,
        percent: 0,
        message: '',
        error: err?.message || String(err || 'Uninstall failed'),
      });
      renderEngineInstallerUI();
    }
  }

  async function handleBrowseEngineBinary(engineId) {
    if (!$c.onPickBinaryFile) return;
    const picked = await $c.onPickBinaryFile(engineId);
    if (!picked) return;
    try {
      if ($c.onSetEngineBinaryOverride) {
        await $c.onSetEngineBinaryOverride(engineId, picked);
      }
      if (engineId === 'vina' && $c.dockVinaBinInput) {
        $c.dockVinaBinInput.value = picked;
        $c.onBinaryPathChange?.('vina', picked);
      } else if (engineId === 'kite_apex' && $c.dockKiteBinInput) {
        $c.dockKiteBinInput.value = picked;
        $c.onBinaryPathChange?.('kite', picked);
      }
      $c.engineInstallProgress.delete(engineId);
      await $c.onRefreshCapabilities?.();
      renderEngineInstallerUI();
    } catch (err) {
      $c.engineInstallProgress.set(engineId, {
        active: false,
        percent: 0,
        message: '',
        error: err?.message || String(err || 'Invalid binary path'),
      });
      renderEngineInstallerUI();
    }
  }

  async function handleClearEngineOverride(engineId) {
    if (!$c.onSetEngineBinaryOverride) return;
    try {
      await $c.onSetEngineBinaryOverride(engineId, null);
      $c.engineInstallProgress.delete(engineId);
      await $c.onRefreshCapabilities?.();
    } catch (_) {}
  }

  function handleSwitchAlternativeEngine(altEngineId) {
    const pipelineMap = {
      vina: 'vina',
      qvina2: 'qvina2',
      qvina_w: 'qvina_w',
      smina: 'smina',
      kite_apex: 'dock',
      dock_native: 'dock_native',
    };
    const nextPipe = pipelineMap[altEngineId];
    if (!nextPipe) return;
    if ($c.errorBanner) $c.errorBanner.style.display = 'none';
    $c.dockUserTouchedPipeline = true;
    $c.dockPipeline = nextPipe;
    syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged(`switched to ${nextPipe}`);
  }

  async function handlePrepareKiteMmff94() {
    if (!$c.onPrepareKiteApexMmff94 || $c.kiteMmffPreparing) return;
    if ($c.errorBanner) $c.errorBanner.style.display = 'none';
    $c.kiteMmffPreparing = true;
    $c.engineInstallProgress.set('kite_apex', {
      active: false,
      percent: 0,
      message: 'Fetching pinned RDKit Params.cpp & compiling MMFF94 data...',
      error: '',
    });
    renderEngineInstallerUI();
    try {
      await $c.onPrepareKiteApexMmff94();
      $c.engineInstallProgress.delete('kite_apex');
      await $c.onRefreshCapabilities?.();
    } catch (err) {
      $c.engineInstallProgress.set('kite_apex', {
        active: false,
        percent: 0,
        message: '',
        error: err?.message || String(err || 'Failed to prepare MMFF94 parameter file'),
      });
    } finally {
      $c.kiteMmffPreparing = false;
      renderEngineInstallerUI();
    }
  }

  async function handleLinkKiteModels() {
    if (!$c.onSetKiteApexModelsDir) return;
    if ($c.errorBanner) $c.errorBanner.style.display = 'none';
    let picked = null;
    if ($c.onPickBinaryFile) {
      picked = await $c.onPickBinaryFile('kite_models_dir');
    }
    if (!picked) {
      focusInlineEngineInstallerCard();
      return;
    }
    $c.engineInstallProgress.set('kite_apex', {
      active: false,
      percent: 0,
      message: 'Verifying SHA-256 of GNINA v1.3.3 ONNX models...',
      error: '',
    });
    renderEngineInstallerUI();
    try {
      await $c.onSetKiteApexModelsDir(picked);
      $c.engineInstallProgress.delete('kite_apex');
      await $c.onRefreshCapabilities?.();
    } catch (err) {
      $c.engineInstallProgress.set('kite_apex', {
        active: false,
        percent: 0,
        message: '',
        error: err?.message || String(err || 'Failed to verify ONNX models folder'),
      });
    } finally {
      renderEngineInstallerUI();
    }
  }

  async function handleRefreshEngineRegistry(targetEngineId = null) {
    if (!$c.onRefreshEngineRegistry || $c.engineRegistryRefreshing) return;
    $c.engineRegistryRefreshing = true;
    if ($c.btnRefreshEngineRegistry) $c.btnRefreshEngineRegistry.disabled = true;
    if ($c.dockRegistryRefreshStatus) {
      $c.dockRegistryRefreshStatus.textContent = 'Checking verified engine catalog...';
    }
    renderEngineInstallerUI();
    try {
      const res = await $c.onRefreshEngineRegistry();
      if (Array.isArray(res?.engines)) {
        $c.engineCatalog = res.engines;
      }
      await $c.onRefreshCapabilities?.();
      const shaShort = res?.manifest_sha256 ? res.manifest_sha256.slice(0, 10) : '';
      const summary = `Registry checked (${res?.installable_count ?? 0} installable${shaShort ? ` · ${shaShort}…` : ''})`;
      if ($c.dockRegistryRefreshStatus) {
        $c.dockRegistryRefreshStatus.textContent = summary;
      }
      // If the user triggered Check Repo Updates and the engine is now installable, start inline install immediately.
      const targetEntry = targetEngineId ? findCatalogEntryById(targetEngineId) : null;
      if (targetEntry?.can_install) {
        $c.engineRegistryRefreshing = false;
        if ($c.btnRefreshEngineRegistry) $c.btnRefreshEngineRegistry.disabled = false;
        renderEngineInstallerUI();
        await handleInstallEngine(targetEntry.id, {
          use_wsl2: Boolean(targetEntry.requires_wsl2),
        });
        return;
      }
    } catch (err) {
      const errText =
        err?.message || 'Remote registry unavailable (using pinned manifest)';
      if ($c.dockRegistryRefreshStatus) {
        $c.dockRegistryRefreshStatus.textContent = errText;
      }
    } finally {
      $c.engineRegistryRefreshing = false;
      if ($c.btnRefreshEngineRegistry) $c.btnRefreshEngineRegistry.disabled = false;
      renderEngineInstallerUI();
    }
  }

  const engineActionHandlers = {
    onInstall: (id, opts) => handleInstallEngine(id, opts),
    onCancel: (id) => handleCancelEngineInstall(id),
    onUninstall: (id) => handleUninstallEngine(id),
    onBrowse: (id) => handleBrowseEngineBinary(id),
    onClearOverride: (id) => handleClearEngineOverride(id),
    onSwitchAlternative: (altId) => handleSwitchAlternativeEngine(altId),
    onRefreshRegistry: (id) => handleRefreshEngineRegistry(id),
    onPrepareKiteMmff94: () => handlePrepareKiteMmff94(),
    onLinkKiteModels: () => handleLinkKiteModels(),
  };
  $c.bindEngineInstallerActions($c.dockEngineInstallerSlot, engineActionHandlers);
  $c.bindEngineInstallerActions($c.dockManagedEnginesSlot, engineActionHandlers);

  $c.btnRefreshEngineRegistry?.addEventListener('click', () => {
    handleRefreshEngineRegistry(null);
  });

  function syncScorerChips() {
    const isVina = $c.dockPipeline === 'vina';
    const isSmina = $c.dockPipeline === 'smina';
    const isQvina2 = $c.dockPipeline === 'qvina2';
    const isQvinaW = $c.dockPipeline === 'qvina_w';
    const isGninaStandalone = $c.dockPipeline === 'gnina_standalone';
    const isAutoDockGpu = $c.dockPipeline === 'autodock_gpu';
    const isNative = $c.dockPipeline === 'dock_native';
    const isGnina = $c.dockPipeline === 'gnina_original' || isGninaStandalone;
    const supportsVinardo = isVina || isSmina;
    const vinaSf = $c.dockVinaScoringSelect?.value === 'vinardo' ? 'vinardo' : 'vina_empirical';
    const affCfg = $c.affinityPanel.getAffinityConfig();
    const affOn = Boolean(affCfg?.enabled);
    const affMode = affCfg?.mode === 'standard' ? 'standard' : 'hybrid';

    if ($c.btnDockScorerBase) {
      $c.btnDockScorerBase.textContent = isVina
        ? 'Vina Empirical'
        : isSmina
          ? 'smina (Vina)'
          : isQvina2
            ? 'QuickVina 2'
            : isQvinaW
              ? 'QuickVina-W'
              : isAutoDockGpu
                ? 'AutoDock4 FF'
                : isNative
                  ? 'KITE3 Physical'
                  : isGnina
                    ? 'GNINA CNN'
                    : '3-CNN Ensemble';
      $c.btnDockScorerBase.classList.toggle('active', supportsVinardo ? vinaSf !== 'vinardo' : !affOn);
    }
    if ($c.btnDockScorerVinardo) {
      $c.btnDockScorerVinardo.style.display = supportsVinardo ? '' : 'none';
      $c.btnDockScorerVinardo.classList.toggle('active', supportsVinardo && vinaSf === 'vinardo');
    }
    const kiteBinaryLacksBoltz2 =
      Boolean($c.lastCapabilities?.resolved_kite_bin_path) &&
      !$c.lastCapabilities.supports_boltz2_affinity &&
      !$c.supportsUniversalRescore($c.lastCapabilities);
    const showBoltzScorers =
      ($c.dockPipeline === 'dock' && !kiteBinaryLacksBoltz2) ||
      $c.supportsUniversalRescore($c.lastCapabilities);
    if ($c.btnDockScorerBoltzHybrid) {
      $c.btnDockScorerBoltzHybrid.style.display = showBoltzScorers ? '' : 'none';
      $c.btnDockScorerBoltzHybrid.classList.toggle('active', showBoltzScorers && affOn && affMode === 'hybrid');
    }
    if ($c.btnDockScorerBoltzStd) {
      $c.btnDockScorerBoltzStd.style.display = showBoltzScorers ? '' : 'none';
      $c.btnDockScorerBoltzStd.classList.toggle('active', showBoltzScorers && affOn && affMode === 'standard');
    }
    if ($c.dockAffinityDetails) {
      $c.dockAffinityDetails.style.display = showBoltzScorers ? '' : 'none';
    }
  }

  function syncDockProfileAndPipeline() {
    const isDock = $c.dockPipeline === 'dock';
    const kiteBinaryLacksApexPlus =
      Boolean($c.lastCapabilities?.resolved_kite_bin_path) &&
      !$c.lastCapabilities.supports_apex_plus;
    const kiteBinaryLacksBoltz2 =
      Boolean($c.lastCapabilities?.resolved_kite_bin_path) &&
      !$c.lastCapabilities.supports_boltz2_affinity &&
      !$c.supportsUniversalRescore($c.lastCapabilities);
    // Apex+ / KITE2 diffusion requires both `dock` pipeline AND a binary advertising `apex+` (`kite-apex-plus-aff`).
    if ((!isDock || kiteBinaryLacksApexPlus) && $c.dockProfile === 'apex_plus') {
      $c.dockProfile = 'apex';
      $c.dockSearch = { ...$c.PROFILE_ENGINE_PRESETS.apex };
    }
    if (kiteBinaryLacksApexPlus && $c.dockSearch.kite2_diffusion) {
      $c.dockSearch = { ...$c.dockSearch, kite2_diffusion: false };
      if ($c.dockProfile === $c.KiteProfile.Custom) {
        if ($c.searchConfigToEngineNames($c.dockSearch).length === 0) {
          $c.dockProfile = 'apex';
          $c.dockSearch = { ...$c.PROFILE_ENGINE_PRESETS.apex };
        } else {
          $c.dockProfile = $c.matchPresetForSearchConfig($c.dockSearch) || $c.KiteProfile.Custom;
        }
      }
    }
    if ((!isDock || kiteBinaryLacksBoltz2) && !$c.supportsUniversalRescore($c.lastCapabilities)) {
      if ($c.affinityPanel.getAffinityConfig()?.enabled) {
        $c.affinityPanel.setAffinityEnabledAndMode({ enabled: false, openDetails: false });
      }
    }
    const isVina = $c.dockPipeline === 'vina';
    const isVinaStyle = $c.isVinaStylePipeline($c.dockPipeline);
    const isAutoDockGpu = $c.dockPipeline === 'autodock_gpu';
    const supportsVinardoSelect = $c.dockPipeline === 'vina' || $c.dockPipeline === 'smina';
    const isGninaStandalone = $c.dockPipeline === 'gnina_standalone';
    $c.mount.querySelectorAll('[data-dock-pipeline]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.dockPipeline === $c.dockPipeline);
    });
    $c.mount.querySelectorAll('[data-dock-profile]').forEach((btn) => {
      const profKey = btn.dataset.dockProfile;
      const apexPlusBlocked = profKey === 'apex_plus' && kiteBinaryLacksApexPlus;
      btn.classList.toggle('active', profKey === $c.dockProfile);
      btn.disabled = !isDock || apexPlusBlocked;
      if (profKey === 'apex_plus') {
        btn.title = apexPlusBlocked
          ? 'Apex+ requires kite-apex-plus-aff (CUDA or Apple Silicon Metal); installed KITE Apex supports hop / cruise / soar / apex.'
          : 'Apex+ (adds KITE2 diffusion + Boltz-2 GPU affinity)';
      }
    });
    const capIdForComps = $c.dockProfile === 'apex_plus' ? 'apex+' : $c.dockProfile;
    const capMatchForComps =
      $c.dockProfile !== $c.KiteProfile.Custom && Array.isArray($c.lastCapabilities?.profiles_detail)
        ? $c.lastCapabilities.profiles_detail.find(
            (p) => p.id === $c.dockProfile || p.id === capIdForComps
          )
        : null;
    if ($c.dockProfile !== $c.KiteProfile.Custom) {
      const syncedPreset =
        capMatchForComps?.engines?.length > 0
          ? $c.enginesToSearchConfig(capMatchForComps.engines)
          : $c.PROFILE_ENGINE_PRESETS[$c.dockProfile] || $c.PROFILE_ENGINE_PRESETS.apex;
      $c.dockSearch = { ...syncedPreset };
    } else if ($c.searchConfigToEngineNames($c.dockSearch).length === 0) {
      $c.dockProfile = 'apex';
      $c.dockSearch = { ...$c.PROFILE_ENGINE_PRESETS.apex };
    }
    const activeGenList = isDock
      ? $c.dockProfile === $c.KiteProfile.Custom
        ? $c.searchConfigToEngineNames($c.dockSearch)
        : capMatchForComps?.engines?.length > 0
          ? capMatchForComps.engines
          : $c.PROFILE_GENERATOR_NAMES[$c.dockProfile] || $c.PROFILE_GENERATOR_NAMES.apex
      : [];
    $c.mount.querySelectorAll('[data-dock-comp]').forEach((btn) => {
      const compKey = String(btn.dataset.dockComp || '').toLowerCase();
      const searchKey = $c.DOCK_COMP_TO_SEARCH_KEY[compKey];
      const kite2Blocked = compKey === 'kite2' && kiteBinaryLacksApexPlus;
      const isCompActive = isDock && Boolean(searchKey && $c.dockSearch[searchKey]);
      btn.classList.toggle('active', isCompActive);
      btn.setAttribute('aria-pressed', isCompActive ? 'true' : 'false');
      btn.disabled = !isDock || kite2Blocked;
      if (compKey === 'kite2') {
        btn.title = kite2Blocked
          ? 'KITE2 diffusion requires kite-apex-plus-aff; installed KITE Apex supports KITE3 / QVina2 / GNINA / KITE-GA.'
          : 'KITE2 Boltz-2 diffusion generator (Apex+) — Click to toggle · Double-click (or Shift+click) to solo';
      }
    });
    if ($c.dockCompSectionLabel) {
      $c.dockCompSectionLabel.textContent =
        $c.dockProfile === $c.KiteProfile.Custom
          ? 'Search Components (Custom · Click Toggle · Dbl-Click Solo)'
          : 'Search Components (Click Toggle · Dbl-Click Solo)';
    }
    if ($c.dockPipelineSelect) {
      $c.dockPipelineSelect.value = $c.dockPipeline;
    }
    if ($c.dockKiteBinSection) {
      $c.dockKiteBinSection.style.display = isVinaStyle || isAutoDockGpu ? 'none' : 'block';
    }
    if ($c.dockModePresetSection) {
      $c.dockModePresetSection.style.display = isDock ? 'block' : 'none';
    }
    if ($c.dockVinaControls) {
      $c.dockVinaControls.style.display = isVinaStyle ? 'block' : 'none';
    }
    if ($c.dockAdgpuControls) {
      $c.dockAdgpuControls.style.display = isAutoDockGpu ? 'block' : 'none';
    }
    const vinaScoringField = $c.dockVinaScoringSelect?.closest?.('.kite-field');
    if (vinaScoringField) {
      vinaScoringField.style.display = supportsVinardoSelect ? '' : 'none';
    }
    if ($c.dockCnnDeviceField) {
      $c.dockCnnDeviceField.style.display =
        (isVinaStyle && !isGninaStandalone) || isAutoDockGpu || $c.dockPipeline === 'dock_native'
          ? 'none'
          : '';
    }
    if ($c.dockCpuBudgetField) {
      $c.dockCpuBudgetField.style.display = isDock ? '' : 'none';
    }
    if ($c.dockActiveGenerators) {
      const exh = readNumericInput($c.dockExhaustivenessInput, 8);
      if ($c.dockPipeline === 'dock_native') {
        $c.dockActiveGenerators.textContent = 'kite3 (physical)';
      } else if ($c.dockPipeline === 'gnina_original') {
        $c.dockActiveGenerators.textContent = 'gnina v1.3.3 (original parity)';
      } else if (isVina) {
        const sf = $c.dockVinaScoringSelect?.value === 'vinardo' ? 'vinardo' : 'vina';
        $c.dockActiveGenerators.textContent = $c.isWasmWeb
          ? `Vina WASM (${sf} · exh ${exh} · Web Worker)`
          : `AutoDock Vina (${sf} · exh ${exh})`;
      } else if ($c.dockPipeline === 'qvina2') {
        $c.dockActiveGenerators.textContent = `QuickVina 2 (MC+BFGS · exh ${exh})`;
      } else if ($c.dockPipeline === 'qvina_w') {
        $c.dockActiveGenerators.textContent = `QuickVina-W (wide/blind · exh ${exh})`;
      } else if ($c.dockPipeline === 'smina') {
        const sf = $c.dockVinaScoringSelect?.value === 'vinardo' ? 'vinardo' : 'vina';
        $c.dockActiveGenerators.textContent = `smina (${sf} · exh ${exh})`;
      } else if (isGninaStandalone) {
        const dev = String($c.dockDeviceSelect?.value || 'auto').toUpperCase();
        $c.dockActiveGenerators.textContent = `GNINA v1.3 Standalone (${dev} · exh ${exh})`;
      } else if (isAutoDockGpu) {
        const devnum = readNumericInput($c.dockAdgpuDevnumSelect, 1);
        const nrun = readNumericInput($c.dockAdgpuNrunInput, 20);
        $c.dockActiveGenerators.textContent = `AutoDock-GPU (Device #${devnum} · ${nrun} LGA runs)`;
      } else {
        $c.dockActiveGenerators.textContent = activeGenList.join(' + ');
      }
    }
    if ($c.dockGninaPdbqtHint) {
      $c.dockGninaPdbqtHint.style.display = $c.dockPipeline === 'gnina_original' ? 'block' : 'none';
    }
    if ($c.dockModesInput) {
      $c.dockModesInput.disabled = Boolean($c.dockExportAllPoses);
    }
    const seedSupported = $c.pipelineSupportsUserSeed($c.dockPipeline);
    if ($c.dockSeedInput) {
      $c.dockSeedInput.disabled = !seedSupported;
      $c.dockSeedInput.title = seedSupported
        ? 'RNG seed passed directly to the docking engine (0 = random)'
        : 'KITE Apex CLI manages its own internal docking seed (e.g. 20261201) and does not accept --seed on dock; actual effective_seed is recorded in RunManifest.';
    }
    if ($c.dockSeedLabel) {
      $c.dockSeedLabel.textContent = seedSupported ? 'Seed' : 'Seed (Engine)';
    }
    if ($c.dockSeedHint) {
      $c.dockSeedHint.style.display = seedSupported ? 'none' : 'block';
    }
    if ($c.prepLigStripHNote) {
      $c.prepLigStripHNote.textContent =
        isVinaStyle || isAutoDockGpu
          ? 'Vina-family & AutoDock-GPU engines honor Strip H: unchecked retains explicit polar H coordinates in PDBQT; checked strips explicit H (stereo-defining H still requires explicit confirmation).'
          : 'KITE Apex requires heavy-atom SDF: unchecking Strip H rejects ligands with explicit H instead of silently stripping; stereo-defining H (e.g. C=N–H) blocks by default unless confirmed.';
    }
    if ($c.dockCalibrationWrap) {
      $c.dockCalibrationWrap.style.display = $c.dockUseCalibrationChk?.checked ? 'flex' : 'none';
    }
    if ($c.btnRunDocking && !$c.dockingBusy) {
      syncRunDockingButtonLabel();
    }
    const badgeEl = $c.mount.querySelector('#dock-engine-badge');
    if (badgeEl && !$c.lastDockingResult && !$c.btnRunDocking?.disabled) {
      const catEntry = findCatalogEntryById($c.pipelineToEngineId($c.dockPipeline));
      if (isVina) {
        const hasVina = Boolean(
          readOptionalText($c.dockVinaBinInput) || $c.lastCapabilities?.resolved_vina_bin_path
        );
        badgeEl.textContent =
          $c.lastCapabilities?.vina_binary_version || (hasVina ? 'Vina Ready' : 'No Vina');
        badgeEl.className = `kite-badge ${hasVina ? 'ok' : 'warn'}`;
      } else if (isVinaStyle || isAutoDockGpu) {
        const ready = Boolean(catEntry && $c.isEngineReadyState(catEntry.state));
        badgeEl.textContent = ready
          ? `${catEntry.short_label} Ready${catEntry.execution_mode === 'wsl2' ? ' (WSL2)' : ''}`
          : catEntry?.state === 'unsupported_platform'
            ? 'Unsupported OS'
            : 'Install Needed';
        badgeEl.className = `kite-badge ${ready ? 'ok' : 'warn'}`;
      } else {
        const manualKite = getEffectiveBinPath();
        const modelNeeds = $c.getEngineModelSetupNeeds(catEntry, $c.dockPipeline);
        if (modelNeeds.needsSetup) {
          badgeEl.textContent = 'Models Needed';
          badgeEl.className = 'kite-badge warn';
        } else if ($c.lastCapabilities?.binary_version) {
          badgeEl.textContent = $c.lastCapabilities.binary_version;
          badgeEl.className = 'kite-badge ok';
        } else if (manualKite) {
          badgeEl.textContent = 'Custom KITE Path';
          badgeEl.className = 'kite-badge ok';
        } else if ($c.lastCapabilities?.resolved_kite_bin_path) {
          badgeEl.textContent = 'CLI Ready';
          badgeEl.className = 'kite-badge ok';
        } else {
          badgeEl.textContent = 'KITE CLI Missing';
          badgeEl.className = 'kite-badge warn';
        }
      }
    }
    renderEngineInstallerUI();
    syncScorerChips();
    syncBatchEngineSummary();
    $c.campaignWizard?.onEngineChanged?.();
  }

  function syncBatchEngineSummary() {
    if (!$c.dockBatchEngineSummary) return;
    const posesLabel = $c.dockExportAllPoses
      ? 'All poses'
      : `Top ${readNumericInput($c.dockModesInput, 10)}`;
    const jobsRaw = String($c.batchJobsSelect?.value ?? '').trim();
    const jobsLabel = jobsRaw ? `${jobsRaw} job${jobsRaw === '1' ? '' : 's'}` : 'Auto jobs';
    const devRaw = String($c.dockDeviceSelect?.value || 'auto').toUpperCase();
    const resPct = Number($c.dockResourcesSelect?.value || 80);
    const threadsVal = Math.max(0, Math.trunc(readNumericInput($c.dockThreadsSelect, 0)));
    const affCfg = $c.affinityPanel.getAffinityConfig();
    const affTag = affCfg?.enabled ? ` · Boltz-2 ${affCfg.mode === 'standard' ? 'Std' : 'Hybrid'}` : '';

    if ($c.dockPipeline === 'vina') {
      const sf = $c.dockVinaScoringSelect?.value === 'vinardo' ? 'Vinardo' : 'Vina';
      const exh = readNumericInput($c.dockExhaustivenessInput, 8);
      const thrLabel = threadsVal > 0 ? `${threadsVal} CPUs/job` : 'Auto CPUs';
      $c.dockBatchEngineSummary.textContent = `Batch Plan: Vina 1.2.7 (${sf}) · exh ${exh} · ${jobsLabel} × ${thrLabel} · ${posesLabel}${affTag}`;
    } else if ($c.dockPipeline === 'qvina2' || $c.dockPipeline === 'qvina_w' || $c.dockPipeline === 'smina') {
      const exh = readNumericInput($c.dockExhaustivenessInput, 8);
      const thrLabel = threadsVal > 0 ? `${threadsVal} CPUs/job` : 'Auto CPUs';
      const engLabel =
        $c.dockPipeline === 'qvina2'
          ? 'QuickVina 2'
          : $c.dockPipeline === 'qvina_w'
            ? 'QuickVina-W'
            : `smina (${$c.dockVinaScoringSelect?.value === 'vinardo' ? 'Vinardo' : 'Vina'})`;
      $c.dockBatchEngineSummary.textContent = `Batch Plan: ${engLabel} · exh ${exh} · ${jobsLabel} × ${thrLabel} · ${posesLabel}${affTag}`;
    } else if ($c.dockPipeline === 'gnina_standalone') {
      const exh = readNumericInput($c.dockExhaustivenessInput, 8);
      $c.dockBatchEngineSummary.textContent = `Batch Plan: GNINA v1.3 Standalone · ${devRaw} · exh ${exh} · ${posesLabel}${affTag}`;
    } else if ($c.dockPipeline === 'autodock_gpu') {
      const devnum = readNumericInput($c.dockAdgpuDevnumSelect, 1);
      const nrun = readNumericInput($c.dockAdgpuNrunInput, 20);
      $c.dockBatchEngineSummary.textContent = `Batch Plan: AutoDock-GPU (Device #${devnum} · ${nrun} LGA runs) · shared AutoGrid4 maps · ${posesLabel}${affTag}`;
    } else if ($c.dockPipeline === 'dock_native') {
      $c.dockBatchEngineSummary.textContent = `Batch Plan: KITE3 Native (physical) · ${posesLabel} · per-ligand search${affTag}`;
    } else if ($c.dockPipeline === 'gnina_original') {
      $c.dockBatchEngineSummary.textContent = `Batch Plan: GNINA v1.3.3 Original · ${devRaw} · --cnn-receptor-pdb · ${posesLabel}${affTag}`;
    } else {
      const customGens =
        $c.dockProfile === $c.KiteProfile.Custom ? $c.searchConfigToEngineNames($c.dockSearch) : [];
      const prof =
        $c.dockProfile === 'apex_plus'
          ? 'Apex+'
          : $c.dockProfile === $c.KiteProfile.Custom
            ? `Custom (${customGens.join('+')})`
            : $c.dockProfile;
      const calTag = $c.dockUseCalibrationChk?.checked ? ' · Calibrated' : '';
      const runnerTag =
        $c.dockProfile === 'apex_plus' ||
        $c.dockProfile === $c.KiteProfile.Custom ||
        devRaw === 'CUDA' ||
        $c.dockUseCalibrationChk?.checked ||
        resPct <= 60
          ? `per-ligand (${devRaw} · ${resPct}% CPU)`
          : `${jobsLabel} · ${resPct}% CPU`;
      $c.dockBatchEngineSummary.textContent = `Batch Plan: KITE Apex (${prof}) · ${runnerTag} · ${posesLabel}${calTag}${affTag}`;
    }
  }

  function applyDockWorkflowMode(mode) {
    $c.dockWorkflowMode = mode === 'batch' && !$c.isWebEdition ? 'batch' : 'single';
    const isBatch = $c.dockWorkflowMode === 'batch';

    if ($c.btnDockModeSingle) {
      $c.btnDockModeSingle.classList.toggle('active', !isBatch);
      $c.btnDockModeSingle.setAttribute('aria-selected', !isBatch ? 'true' : 'false');
    }
    if ($c.btnDockModeBatch) {
      $c.btnDockModeBatch.classList.toggle('active', isBatch);
      $c.btnDockModeBatch.setAttribute('aria-selected', isBatch ? 'true' : 'false');
    }
    if ($c.dockInputsTitle) {
      $c.dockInputsTitle.textContent = isBatch
        ? 'Ligand Screening Library'
        : 'Receptor & Target Ligand';
    }
    if ($c.dockSingleLigandRow) {
      $c.dockSingleLigandRow.style.display = isBatch ? 'none' : '';
    }
    if ($c.ligandLibTableWrap) {
      $c.ligandLibTableWrap.style.display = isBatch ? '' : 'none';
    }
    if ($c.dockEngineTitle) {
      $c.dockEngineTitle.textContent = isBatch ? 'Batch Docking Engine' : 'Docking Engine';
    }
    if ($c.dockBatchJobsField) {
      $c.dockBatchJobsField.style.display = isBatch ? '' : 'none';
    }
    if ($c.dockBatchEngineSummary) {
      $c.dockBatchEngineSummary.style.display = isBatch ? '' : 'none';
    }
    if ($c.dockBatchTuningWrap) {
      $c.dockBatchTuningWrap.style.display =
        isBatch || Boolean($c.dockAdvancedDetails?.open) ? '' : 'none';
    }
    if ($c.dockSingleRunWrap) {
      $c.dockSingleRunWrap.style.display = isBatch ? 'none' : '';
    }
    if ($c.cardDockBatch && !$c.isWebEdition) {
      $c.cardDockBatch.style.display = isBatch ? '' : 'none';
    }
    if ($c.batchWizardLaunchRow && !$c.isWebEdition) {
      $c.batchWizardLaunchRow.style.display = isBatch ? '' : 'none';
    }
    if (!isBatch && $c.campaignWizard?.isWizardOpen?.()) {
      $c.campaignWizard.closeWizard();
    }
    $c.notifyDockingSettingsChanged(`workflow mode changed to ${$c.dockWorkflowMode}`);
    if (isBatch) {
      $c.syncMultiTargetInventory();
      $c.renderMultiTargetsTable();
      syncBatchEngineSummary();
    }
  }

  function readNumericInput(inputEl, fallback) {
    const raw = String(inputEl?.value ?? '').trim();
    if (raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) ? n : fallback;
  }

  function readOptionalText(inputEl) {
    const raw = String(inputEl?.value ?? '').trim();
    return raw.length > 0 ? raw : null;
  }

  function readDockingConfig() {
    const binPath = getEffectiveBinPath();
    const resPct = Number($c.dockResourcesSelect?.value || 80);
    const timeoutVal = readNumericInput($c.dockTimeoutInput, $c.execTimeoutSecs || 600);
    const livePipeline =
      $c.dockPipelineSelect && String($c.dockPipelineSelect.value || '').trim()
        ? String($c.dockPipelineSelect.value).trim()
        : $c.dockPipeline;
    const kiteBinaryLacksApexPlus =
      Boolean($c.lastCapabilities?.resolved_kite_bin_path) &&
      !$c.lastCapabilities.supports_apex_plus;
    const kiteBinaryLacksBoltz2 =
      Boolean($c.lastCapabilities?.resolved_kite_bin_path) &&
      !$c.lastCapabilities.supports_boltz2_affinity &&
      !$c.supportsUniversalRescore($c.lastCapabilities);
    let effectiveProfile =
      livePipeline === 'dock' && !kiteBinaryLacksApexPlus
        ? $c.dockProfile
        : $c.dockProfile === 'apex_plus'
          ? 'apex'
          : $c.dockProfile;
    const capId = effectiveProfile === 'apex_plus' ? 'apex+' : effectiveProfile;
    const capMatch =
      effectiveProfile !== $c.KiteProfile.Custom && Array.isArray($c.lastCapabilities?.profiles_detail)
        ? $c.lastCapabilities.profiles_detail.find((p) => p.id === effectiveProfile || p.id === capId)
        : null;
    const presetSearch =
      capMatch?.engines?.length > 0
        ? $c.enginesToSearchConfig(capMatch.engines)
        : $c.PROFILE_ENGINE_PRESETS[effectiveProfile] || $c.PROFILE_ENGINE_PRESETS.apex;
    let effectiveSearch = { ...presetSearch };
    if (livePipeline === 'dock' && effectiveProfile === $c.KiteProfile.Custom) {
      const candidateSearch = {
        kite3_grid_lbfgs: Boolean($c.dockSearch.kite3_grid_lbfgs),
        qvina_mc_bfgs: Boolean($c.dockSearch.qvina_mc_bfgs),
        gnina_physics_search: Boolean($c.dockSearch.gnina_physics_search),
        kite_ga_chemplp: Boolean($c.dockSearch.kite_ga_chemplp),
        kite2_diffusion: kiteBinaryLacksApexPlus ? false : Boolean($c.dockSearch.kite2_diffusion),
      };
      if ($c.searchConfigToEngineNames(candidateSearch).length > 0) {
        effectiveSearch = candidateSearch;
        const matched = $c.matchPresetForSearchConfig(candidateSearch);
        if (matched) effectiveProfile = matched;
      } else {
        effectiveProfile = $c.KiteProfile.Apex;
        effectiveSearch = { ...$c.PROFILE_ENGINE_PRESETS.apex };
      }
    }
    const liveLigRaw = $c.dockLigandSelect
      ? String($c.dockLigandSelect.value || '').trim()
      : String($c.dockTargetLigandId || '').trim();
    const liveLigandId =
      liveLigRaw && liveLigRaw !== $c.TARGET_SELECTED_LIBRARY_BATCH ? liveLigRaw : null;
    const liveExportAllPoses = $c.dockAllPosesChk
      ? Boolean($c.dockAllPosesChk.checked)
      : Boolean($c.dockExportAllPoses);
    const isVina = livePipeline === 'vina';
    const isSmina = livePipeline === 'smina';
    const isVinaStyle = $c.isVinaStylePipeline(livePipeline);
    const vinaBinPath = readOptionalText($c.dockVinaBinInput);
    const rawAffinity = $c.affinityPanel.getAffinityConfig();
    const effectiveAffinity =
      (livePipeline === 'dock' && !kiteBinaryLacksBoltz2) ||
      $c.supportsUniversalRescore($c.lastCapabilities)
        ? rawAffinity
        : { ...rawAffinity, enabled: false };
    return {
      ligand_id: liveLigandId,
      pipeline: livePipeline,
      num_modes: readNumericInput($c.dockModesInput, 10),
      export_all_poses: liveExportAllPoses,
      exhaustiveness: readNumericInput($c.dockExhaustivenessInput, 8),
      seed: readNumericInput($c.dockSeedInput, 42),
      profile: effectiveProfile,
      search: { ...effectiveSearch },
      scoring: {
        scoring_function:
          isVina || isSmina
            ? $c.dockVinaScoringSelect?.value || 'vina_empirical'
            : isVinaStyle
              ? 'vina_empirical'
              : 'apex_consensus',
        vdw_dispersion: true,
        hbond: true,
        hydrophobic: true,
        electrostatic: true,
        metal_coordination: true,
        torsional_penalty: true,
      },
      runtime: {
        threads: Math.max(0, Math.min(64, Math.trunc(readNumericInput($c.dockThreadsSelect, 0)))),
        resources_pct: [60, 80, 100].includes(resPct) ? resPct : 80,
        compute_device: $c.dockDeviceSelect?.value || 'auto',
        use_calibration: Boolean($c.dockUseCalibrationChk?.checked),
        calibration_file: readOptionalText($c.dockCalibrationPathInput),
        ort_dylib_path: readOptionalText($c.dockOrtDylibInput),
        cuda_visible_devices: readOptionalText($c.dockCudaDevicesInput),
        cnn_model_dir: readOptionalText($c.dockCnnModelDirInput),
        mmff94_data_path: readOptionalText($c.dockMmff94DataInput),
        gpu_device_index:
          livePipeline === 'autodock_gpu'
            ? Math.max(1, Math.min(16, Math.trunc(readNumericInput($c.dockAdgpuDevnumSelect, 1))))
            : null,
        autogrid_bin_path:
          livePipeline === 'autodock_gpu' ? readOptionalText($c.dockAutogridBinInput) : null,
        autodock_nrun:
          livePipeline === 'autodock_gpu'
            ? Math.max(1, Math.min(1000, Math.trunc(readNumericInput($c.dockAdgpuNrunInput, 20))))
            : null,
      },
      prep: readPrepConfig(),
      prepared_inputs: {
        vina_receptor_pdbqt: $c.preparedInputsState.vina_receptor_pdbqt,
        vina_ligand_pdbqt: $c.preparedInputsState.vina_ligand_pdbqt,
        ga_receptor_pdbqt: $c.preparedInputsState.ga_receptor_pdbqt,
        gnina_reference_sdf: $c.preparedInputsState.gnina_reference_sdf,
        ga_reference_sdf: $c.preparedInputsState.ga_reference_sdf,
        pass_cnn_receptor_pdb: Boolean($c.dockPassCnnPdbChk?.checked ?? true),
      },
      execution: {
        profile: binPath ? 'external_binary' : 'auto',
        kite_bin_path: binPath,
        vina_bin_path: vinaBinPath,
        protocol: $c.execProtocol || 'kite_cli',
        timeout_secs: timeoutVal,
        pocket_format: $c.dockPocketFormatSelect?.value || 'box_json',
      },
      affinity: effectiveAffinity,
    };
  }

  function applyPreparedBadge(badgeId, payload, fallbackLabel) {
    const el = $c.mount.querySelector(badgeId);
    if (!el) return;
    if (payload && payload.filename) {
      el.textContent = payload.filename;
      el.className = 'kite-badge ok';
    } else {
      el.textContent = fallbackLabel;
      el.className = 'kite-badge';
    }
  }

  function applyDockingConfig(cfg) {
    if (!cfg || typeof cfg !== 'object') return;
    if (cfg.ligand_id !== undefined || cfg.ligandId !== undefined) {
      const lid = cfg.ligand_id !== undefined ? cfg.ligand_id : cfg.ligandId;
      $c.dockTargetLigandId = lid ? String(lid).trim() || null : null;
      if ($c.dockLigandSelect) $c.dockLigandSelect.value = $c.dockTargetLigandId || '';
    }
    if (cfg.pipeline !== undefined) {
      $c.dockPipeline = String(cfg.pipeline).trim().toLowerCase() || 'dock';
    }
    if (cfg.num_modes !== undefined) $c.dockModesInput.value = String(cfg.num_modes);
    else if (cfg.numModes !== undefined) $c.dockModesInput.value = String(cfg.numModes);
    if (cfg.export_all_poses !== undefined || cfg.exportAllPoses !== undefined) {
      $c.dockExportAllPoses = Boolean(
        cfg.export_all_poses !== undefined ? cfg.export_all_poses : cfg.exportAllPoses
      );
      if ($c.dockAllPosesChk) $c.dockAllPosesChk.checked = $c.dockExportAllPoses;
    }
    if (cfg.seed !== undefined && $c.dockSeedInput) $c.dockSeedInput.value = String(cfg.seed);
    if (cfg.exhaustiveness !== undefined && $c.dockExhaustivenessInput) {
      $c.dockExhaustivenessInput.value = String(cfg.exhaustiveness);
    }

    let explicitNamedProfile = false;
    if (cfg.profile !== undefined) {
      const nextProf = String(cfg.profile).trim().toLowerCase();
      if ($c.PROFILE_ENGINE_PRESETS[nextProf]) {
        $c.dockProfile = nextProf;
        $c.dockSearch = { ...$c.PROFILE_ENGINE_PRESETS[nextProf] };
        explicitNamedProfile = true;
      } else if (nextProf === $c.KiteProfile.Custom) {
        $c.dockProfile = $c.KiteProfile.Custom;
      }
    }
    if (!explicitNamedProfile && cfg.search && typeof cfg.search === 'object') {
      const nextSearch = {
        kite3_grid_lbfgs: Boolean(cfg.search.kite3_grid_lbfgs),
        qvina_mc_bfgs: Boolean(cfg.search.qvina_mc_bfgs),
        gnina_physics_search: Boolean(cfg.search.gnina_physics_search),
        kite_ga_chemplp: Boolean(cfg.search.kite_ga_chemplp),
        kite2_diffusion: Boolean(cfg.search.kite2_diffusion),
      };
      if ($c.searchConfigToEngineNames(nextSearch).length > 0) {
        $c.dockSearch = nextSearch;
        $c.dockProfile = $c.matchPresetForSearchConfig(nextSearch) || $c.KiteProfile.Custom;
      } else if ($c.dockProfile === $c.KiteProfile.Custom) {
        $c.dockProfile = $c.KiteProfile.Apex;
        $c.dockSearch = { ...$c.PROFILE_ENGINE_PRESETS.apex };
      }
    }

    if (cfg.scoring && typeof cfg.scoring === 'object') {
      const rawSf = cfg.scoring.scoring_function ?? cfg.scoring.scoringFunction;
      if (rawSf !== undefined && $c.dockVinaScoringSelect) {
        const sf = String(rawSf).trim().toLowerCase();
        if (sf === 'vina_empirical' || sf === 'vinardo') {
          $c.dockVinaScoringSelect.value = sf;
        }
      }
    }

    if (cfg.runtime && typeof cfg.runtime === 'object') {
      if (cfg.runtime.threads !== undefined && $c.dockThreadsSelect) {
        const t = Math.max(0, Math.min(64, Math.trunc(Number(cfg.runtime.threads) || 0)));
        $c.dockThreadsSelect.value = String(t);
      }
      if (cfg.runtime.resources_pct !== undefined && $c.dockResourcesSelect) {
        $c.dockResourcesSelect.value = String(cfg.runtime.resources_pct);
      }
      if (cfg.runtime.compute_device !== undefined && $c.dockDeviceSelect) {
        const dev = String(cfg.runtime.compute_device).toLowerCase();
        $c.dockDeviceSelect.value = dev === 'gpu' ? 'cuda' : dev;
      }
      if (cfg.runtime.use_calibration !== undefined && $c.dockUseCalibrationChk) {
        $c.dockUseCalibrationChk.checked = Boolean(cfg.runtime.use_calibration);
      }
      if (cfg.runtime.calibration_file !== undefined && $c.dockCalibrationPathInput) {
        $c.dockCalibrationPathInput.value = cfg.runtime.calibration_file || '';
      }
      if (cfg.runtime.ort_dylib_path !== undefined && $c.dockOrtDylibInput) {
        $c.dockOrtDylibInput.value = cfg.runtime.ort_dylib_path || '';
      }
      if (cfg.runtime.cuda_visible_devices !== undefined && $c.dockCudaDevicesInput) {
        $c.dockCudaDevicesInput.value = cfg.runtime.cuda_visible_devices || '';
      }
      if (cfg.runtime.cnn_model_dir !== undefined && $c.dockCnnModelDirInput) {
        $c.dockCnnModelDirInput.value = cfg.runtime.cnn_model_dir || '';
      }
      if (cfg.runtime.mmff94_data_path !== undefined && $c.dockMmff94DataInput) {
        $c.dockMmff94DataInput.value = cfg.runtime.mmff94_data_path || '';
      }
    }

    if (cfg.prep && typeof cfg.prep === 'object') {
      applyPrepConfig(cfg.prep);
    }

    if (cfg.prepared_inputs && typeof cfg.prepared_inputs === 'object') {
      const pi = cfg.prepared_inputs;
      for (const k of [
        'vina_receptor_pdbqt',
        'vina_ligand_pdbqt',
        'ga_receptor_pdbqt',
        'gnina_reference_sdf',
        'ga_reference_sdf',
      ]) {
        if (pi[k] !== undefined) $c.preparedInputsState[k] = pi[k];
      }
      if (pi.pass_cnn_receptor_pdb !== undefined) {
        $c.preparedInputsState.pass_cnn_receptor_pdb = Boolean(pi.pass_cnn_receptor_pdb);
        if ($c.dockPassCnnPdbChk) $c.dockPassCnnPdbChk.checked = $c.preparedInputsState.pass_cnn_receptor_pdb;
      }
      applyPreparedBadge('#pi-vina-rec-badge', $c.preparedInputsState.vina_receptor_pdbqt, 'Auto');
      applyPreparedBadge('#pi-vina-lig-badge', $c.preparedInputsState.vina_ligand_pdbqt, 'Auto');
      applyPreparedBadge('#pi-ga-rec-badge', $c.preparedInputsState.ga_receptor_pdbqt, 'Auto');
      applyPreparedBadge('#pi-gnina-ref-badge', $c.preparedInputsState.gnina_reference_sdf, 'None');
      applyPreparedBadge('#pi-ga-ref-badge', $c.preparedInputsState.ga_reference_sdf, 'None');
    }

    if (cfg.execution && typeof cfg.execution === 'object') {
      if (cfg.execution.kite_bin_path !== undefined) {
        $c.dockKiteBinInput.value = cfg.execution.kite_bin_path || '';
      } else if (cfg.execution.kiteBinPath !== undefined) {
        $c.dockKiteBinInput.value = cfg.execution.kiteBinPath || '';
      }
      if ($c.dockVinaBinInput) {
        if (cfg.execution.vina_bin_path !== undefined) {
          $c.dockVinaBinInput.value = cfg.execution.vina_bin_path || '';
        } else if (cfg.execution.vinaBinPath !== undefined) {
          $c.dockVinaBinInput.value = cfg.execution.vinaBinPath || '';
        }
      }
      if (cfg.execution.protocol !== undefined) {
        $c.execProtocol = String(cfg.execution.protocol);
      }
      if (cfg.execution.timeout_secs !== undefined) {
        $c.execTimeoutSecs = Number(cfg.execution.timeout_secs);
        if ($c.dockTimeoutInput) $c.dockTimeoutInput.value = String($c.execTimeoutSecs);
      } else if (cfg.execution.timeoutSecs !== undefined) {
        $c.execTimeoutSecs = Number(cfg.execution.timeoutSecs);
        if ($c.dockTimeoutInput) $c.dockTimeoutInput.value = String($c.execTimeoutSecs);
      }
      if (cfg.execution.pocket_format !== undefined && $c.dockPocketFormatSelect) {
        $c.dockPocketFormatSelect.value = String(cfg.execution.pocket_format);
      }
    }

    if (cfg.affinity !== undefined) {
      $c.affinityPanel.setAffinityConfig(cfg.affinity);
    }

    syncDockProfileAndPipeline();
    $c.notifyDockingSettingsChanged('docking config updated');
  }

  function renderPoseBreakdown(pose) {
    if (!$c.dockPoseBreakdown) return;
    if (!pose) {
      $c.dockPoseBreakdown.innerHTML = '';
      return;
    }
    const pills = [];
    if (pose.crystal_rmsd_angstrom != null && Number.isFinite(Number(pose.crystal_rmsd_angstrom))) {
      const cryVal = Number(pose.crystal_rmsd_angstrom);
      const rawNote =
        pose.crystal_rmsd_raw_angstrom != null && Number.isFinite(Number(pose.crystal_rmsd_raw_angstrom))
          ? ` (1:1 ${Number(pose.crystal_rmsd_raw_angstrom).toFixed(2)} Å)`
          : '';
      pills.push(
        `<span class="kite-breakdown-pill" title="Heavy-atom symmetry-corrected RMSD vs crystal ligand${$c.escapeHtml(rawNote)}"><span>Crystal RMSD</span>${cryVal.toFixed(2)} Å</span>`
      );
    }
    if (Array.isArray(pose.model_scores) && pose.model_scores.length === 3) {
      const modelNames = ['dense_1_3', 'PT_KD_3', 'crossdock_KD_4'];
      pose.model_scores.forEach((sc, idx) => {
        const pk = Array.isArray(pose.model_affinities_pk) ? pose.model_affinities_pk[idx] : null;
        const pkStr = pk != null && Number.isFinite(Number(pk)) ? ` / pK ${Number(pk).toFixed(2)}` : '';
        pills.push(
          `<span class="kite-breakdown-pill"><span>${modelNames[idx]}</span>${Number(sc).toFixed(3)}${pkStr}</span>`
        );
      });
    }
    if (pose.cnn_affinity_pk != null && Number.isFinite(Number(pose.cnn_affinity_pk)) && Number(pose.cnn_affinity_pk) > 0 && $c.lastDockingResult?.pipeline !== 'dock_native' && $c.lastDockingResult?.pipeline !== 'vina') {
      const dgCnn =
        pose.affinity_kcal != null && Number.isFinite(Number(pose.affinity_kcal))
          ? Number(pose.affinity_kcal)
          : -1.364 * Number(pose.cnn_affinity_pk);
      pills.push(
        `<span class="kite-breakdown-pill" title="Derived from 3-CNN Affinity pK via ΔG_CNN = −1.364 × pK (kcal/mol)"><span>ΔG_CNN</span>${dgCnn.toFixed(2)} kcal/mol</span>`
      );
    }
    if (pose.native_score != null && Number.isFinite(Number(pose.native_score))) {
      const natMeta = $c.getNativeScoreUnitMeta(pose.source_engine, $c.lastDockingResult?.pipeline);
      const unitSuffix = natMeta.unit ? ` ${natMeta.unit}` : '';
      pills.push(
        `<span class="kite-breakdown-pill" title="${$c.escapeHtml(natMeta.tooltip)}"><span>${$c.escapeHtml(natMeta.label)}</span>${Number(pose.native_score).toFixed(2)}${$c.escapeHtml(unitSuffix)}</span>`
      );
    }
    if (pose.ligand_efficiency != null && Number.isFinite(Number(pose.ligand_efficiency))) {
      pills.push(
        `<span class="kite-breakdown-pill" title="Ligand Efficiency = −ΔG / N_heavy"><span>LE</span>${Number(pose.ligand_efficiency).toFixed(2)}</span>`
      );
    }
    if (pose.pose_trust && typeof pose.pose_trust === 'object') {
      const pt = pose.pose_trust;
      const st = String(pt.status || 'valid').toLowerCase();
      const passed = Number(pt.passed_checks ?? 0);
      const total = Number(pt.total_checks ?? 7);
      const issues = Array.isArray(pt.checks)
        ? pt.checks.filter((c) => c.severity !== 'pass').map((c) => `${c.name}: ${c.detail}`)
        : [];
      const tip = issues.length
        ? issues.join(' | ')
        : `All ${total} PoseBusters-inspired physical validity checks passed (min protein vdW ratio ${Number(pt.min_protein_vdw_ratio ?? 1).toFixed(2)})`;
      const stBg =
        st === 'invalid'
          ? 'background:#fee2e2;color:#991b1b;border-color:#fca5a5;'
          : st === 'caution'
            ? 'background:#fef3c7;color:#92400e;border-color:#fcd34d;'
            : 'background:#dcfce7;color:#15803d;border-color:#86efac;';
      const stLbl = st === 'invalid' ? 'Invalid' : st === 'caution' ? 'Caution' : 'PB-Valid';
      pills.push(
        `<span class="kite-breakdown-pill kite-pose-trust-pill" data-trust-status="${$c.escapeHtml(st)}" style="${stBg}" title="${$c.escapeHtml(tip)}"><span>Pose Trust</span>${stLbl} ${passed}/${total}</span>`
      );
    }
    if (pose.boltz2_affinity && typeof pose.boltz2_affinity === 'object') {
      const b2 = pose.boltz2_affinity;
      if (b2.est_pk != null && Number.isFinite(Number(b2.est_pk))) {
        pills.push(`<span class="kite-breakdown-pill"><span>Boltz-2 pK</span>${Number(b2.est_pk).toFixed(3)}</span>`);
      }
      if (b2.s_rank != null && Number.isFinite(Number(b2.s_rank))) {
        pills.push(`<span class="kite-breakdown-pill"><span>S_rank</span>${Number(b2.s_rank).toFixed(3)}</span>`);
      }
      if (b2.p_bind != null && Number.isFinite(Number(b2.p_bind))) {
        pills.push(`<span class="kite-breakdown-pill"><span>P(bind)</span>${(Number(b2.p_bind) * 100).toFixed(1)}%</span>`);
      }
      if (b2.in_anchor_basin) {
        pills.push('<span class="kite-breakdown-pill"><span>Basin</span>2.0 Å Anchor</span>');
      }
    }
    const poseCid = String($c.lastDockingResult?.complex_id || $c.activeReferenceComplexId || '').toUpperCase();
    const poseRunId = Number($c.lastDockingResult?.run_id || 0);
    const poseKey = $c.buildPoseTriageKey(poseCid, poseRunId, pose.pose_id ?? 1);
    const poseTriage = $c.getTriageEntry($c.hitTriageMap, poseKey);
    const poseSt = poseTriage?.status || 'unreviewed';
    pills.push(
      `<span class="kite-breakdown-pill kite-pose-triage-inline" data-pose-triage-key="${$c.escapeHtml(poseKey)}"><span>Triage</span>` +
        `<button type="button" class="kite-triage-mini${poseSt === 'keep' ? ' is-keep' : ''}" data-pose-triage-set="keep" title="Mark pose Keep">&#10003;</button>` +
        `<button type="button" class="kite-triage-mini${poseSt === 'review' ? ' is-review' : ''}" data-pose-triage-set="review" title="Mark pose Review">?</button>` +
        `<button type="button" class="kite-triage-mini${poseSt === 'reject' ? ' is-reject' : ''}" data-pose-triage-set="reject" title="Mark pose Reject">&#10005;</button>` +
        `</span>`
    );
    if (pills.length === 1 && pose.breakdown) {
      const b = pose.breakdown;
      const fmt = (v) => (Number.isFinite(Number(v)) ? Number(v).toFixed(2) : '0.00');
      $c.dockPoseBreakdown.innerHTML = `
        <span class="kite-breakdown-pill"><span>vdW</span>${fmt(b.vdw_kcal)}</span>
        <span class="kite-breakdown-pill"><span>H-B</span>${fmt(b.hbond_kcal)}</span>
        <span class="kite-breakdown-pill"><span>Hyd</span>${fmt(b.hydrophobic_kcal)}</span>
        <span class="kite-breakdown-pill"><span>Elec</span>${fmt(b.electrostatic_kcal)}</span>
        <span class="kite-breakdown-pill"><span>Met</span>${fmt(b.metal_kcal)}</span>
        ${pills[0]}
      `;
    } else {
      $c.dockPoseBreakdown.innerHTML = pills.join('');
    }
    $c.dockPoseBreakdown.querySelectorAll('[data-pose-triage-set]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        const targetStatus = btn.dataset.poseTriageSet;
        const nextStatus = poseSt === targetStatus ? 'unreviewed' : targetStatus;
        $c.hitTriageMap = $c.setTriageDecision($c.hitTriageMap, {
          key: poseKey,
          complexId: poseCid,
          ligandId: String($c.lastDockingResult?.ligand_id || 'crystal_ligand'),
          poseId: Number(pose.pose_id ?? 1),
          status: nextStatus,
        });
        renderPoseBreakdown(pose);
      });
    });
  }

  function renderDockProgressSteps() {
    if (!$c.dockProgressSteps) return;
    $c.dockProgressSteps.innerHTML = $c.dockProgressStepsList
      .map(
        (step) => `
          <div class="kite-dock-progress-step ${step.done ? 'is-done' : 'is-active'}">
            <span>${step.done ? '&#10003;' : '&#9679;'} ${$c.escapeHtml(step.stage)}</span>
            <span class="kite-mono-meta">${$c.escapeHtml(step.elapsedSec)}</span>
          </div>`
      )
      .join('');
  }

  function renderDockingArtifactsBar(artifacts) {
    if (!$c.dockArtifactsBar) return;
    if (!artifacts || typeof artifacts !== 'object') {
      $c.dockArtifactsBar.innerHTML = '';
      return;
    }
    const entries = [
      { key: 'poses_sdf', label: 'poses.sdf', filename: 'poses.sdf', mime: 'chemical/x-mdl-sdfile' },
      { key: 'poses_pdbqt', label: 'poses.pdbqt', filename: 'poses.pdbqt', mime: 'text/plain' },
      { key: 'results_csv', label: 'results.csv', filename: 'results.csv', mime: 'text/csv' },
      { key: 'results_txt', label: 'results.txt', filename: 'results.txt', mime: 'text/plain' },
      { key: 'complex_top1_pdb', label: 'complex_top1.pdb', filename: 'complex_top1.pdb', mime: 'chemical/x-pdb' },
      { key: 'run_json', label: 'run.json', filename: 'run.json', mime: 'application/json' },
      {
        key: 'pocket_text',
        label: String(artifacts.pocket_text || '').trim().startsWith('{') ? 'box.json' : 'config.txt',
        filename: String(artifacts.pocket_text || '').trim().startsWith('{') ? 'box.json' : 'config.txt',
        mime: String(artifacts.pocket_text || '').trim().startsWith('{') ? 'application/json' : 'text/plain',
      },
      { key: 'citations_txt', label: 'CITATIONS.txt', filename: 'CITATIONS.txt', mime: 'text/plain' },
    ].filter((it) => typeof artifacts[it.key] === 'string' && artifacts[it.key].length > 0);

    if (!entries.length) {
      $c.dockArtifactsBar.innerHTML = '';
      return;
    }

    $c.dockArtifactsBar.innerHTML = entries
      .map(
        (it) =>
          `<button class="kite-artifact-pill" type="button" data-artifact-key="${it.key}">${$c.escapeHtml(it.label)}</button>`
      )
      .join('');

    $c.dockArtifactsBar.querySelectorAll('[data-artifact-key]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const meta = entries.find((e) => e.key === btn.dataset.artifactKey);
        if (!meta) return;
        const content = artifacts[meta.key];
        $c.onDownloadArtifact?.({ filename: meta.filename, mimeType: meta.mime, content });
        if (!$c.onDownloadArtifact) {
          $c.triggerTextDownload(meta.filename, meta.mime, content);
        }
      });
    });
  }

  function isRedockingActiveState() {
    const activePose = $c.currentPoses.find((p) => p.pose_id === $c.selectedPoseId) || $c.currentPoses[0] || null;
    return Boolean(
      $c.lastDockingResult &&
        !$c.lastDockingResult.ligand_id &&
        activePose &&
        ($c.lastDockingResult.is_redocking || activePose.crystal_rmsd_angstrom != null)
    );
  }

  function syncRedockingDisplay() {
    const activePose = $c.currentPoses.find((p) => p.pose_id === $c.selectedPoseId) || $c.currentPoses[0] || null;
    const isRedocking = isRedockingActiveState();
    const crystalComp = $c.sceneAppearanceState.components?.crystalLigand || {};
    const ligComp = $c.sceneAppearanceState.components?.ligand || {};
    const crystColor = crystalComp.color || '#d97706';
    const rawLigColor = ligComp.color || '#d97706';
    const poseColor =
      isRedocking && rawLigColor.toLowerCase() === '#d97706' ? '#10b981' : rawLigColor;
    const isCrystalVis = Boolean(crystalComp.visible && $c.crystalOverlayVisible);
    const isLigVis = Boolean(ligComp.visible);
    const crystalResName = $c.lastDockingResult?.crystal_ligand_res
      ? String($c.lastDockingResult.crystal_ligand_res)
      : 'Ref';

    const analyzePoseBadge = $c.mount.querySelector('#analyze-pose-badge');
    if (analyzePoseBadge) {
      if (activePose) {
        const scoreSummary = $c.formatPoseScoreSummary(activePose, $c.lastDockingResult);
        const rmsdSuffix =
          activePose.crystal_rmsd_angstrom != null &&
          Number.isFinite(Number(activePose.crystal_rmsd_angstrom))
            ? ` · RMSD ${Number(activePose.crystal_rmsd_angstrom).toFixed(2)} Å`
            : '';
        analyzePoseBadge.textContent = `Pose #${activePose.pose_id} (${scoreSummary.badgeMetric}${rmsdSuffix})`;
        analyzePoseBadge.title = scoreSummary.affinityTooltip;
      } else {
        const failedBatch =
          $c.lastDockingResult &&
          (!Array.isArray($c.lastDockingResult.poses) || $c.lastDockingResult.poses.length === 0) &&
          ($c.lastDockingResult.status === 'failed' || Boolean($c.lastDockingResult.error) || $c.lastDockingResult.batch_id != null)
            ? {
                ligand_id: $c.lastDockingResult.ligand_id,
                ligand_name: $c.lastDockingResult.ligand_id,
                statusLabel: $c.lastDockingResult.status === 'failed' || $c.lastDockingResult.error ? 'Failed' : '0 Poses',
              }
            : null;
        analyzePoseBadge.textContent = $c.resolveMolstarPosePillLabel({
          activePose: null,
          activeBatchRowFailed: failedBatch,
          hasCrystalLigand: $c.activeReceptorHasCrystalLigand,
        });
        analyzePoseBadge.title = failedBatch && $c.lastDockingResult?.error ? String($c.lastDockingResult.error) : '';
      }
    }

    for (const btn of [$c.btnToggleCrystalOverlay, $c.btnAnalyzeCrystalOverlay]) {
      if (!btn) continue;
      btn.classList.toggle('active', isCrystalVis);
      btn.setAttribute('aria-pressed', isCrystalVis ? 'true' : 'false');
    }

    if ($c.analyzeLigandTargetBar) {
      $c.analyzeLigandTargetBar.style.display = isRedocking ? 'flex' : 'none';
    }
    if ($c.btnAnalyzeTargetPose) {
      $c.btnAnalyzeTargetPose.textContent = activePose ? `Redocked #${activePose.pose_id}` : 'Redocked';
      const isPoseAct = $c.analyzeLigandTarget !== 'crystal';
      $c.btnAnalyzeTargetPose.classList.toggle('active', isPoseAct);
      $c.btnAnalyzeTargetPose.setAttribute('aria-pressed', isPoseAct ? 'true' : 'false');
    }
    if ($c.btnAnalyzeTargetCrystal) {
      $c.btnAnalyzeTargetCrystal.textContent = `Crystal ${crystalResName}`;
      const isCrystAct = $c.analyzeLigandTarget === 'crystal';
      $c.btnAnalyzeTargetCrystal.classList.toggle('active', isCrystAct);
      $c.btnAnalyzeTargetCrystal.setAttribute('aria-pressed', isCrystAct ? 'true' : 'false');
    }
    if ($c.repLigandBtn) {
      $c.repLigandBtn.textContent = isRedocking ? 'Redocked Ligand' : 'Ligand';
    }
    if ($c.repCrystalLigandBtn) {
      $c.repCrystalLigandBtn.style.display = isRedocking ? 'inline-flex' : 'none';
      $c.repCrystalLigandBtn.classList.toggle('active', isCrystalVis);
      $c.repCrystalLigandBtn.setAttribute('aria-pressed', isCrystalVis ? 'true' : 'false');
    }
    if ($c.analyzeLigandStyleLabel) {
      $c.analyzeLigandStyleLabel.textContent = isRedocking ? 'Redocked Ligand' : 'Ligand Style';
    }
    if ($c.analyzeCrystalAppearance) {
      $c.analyzeCrystalAppearance.style.display = isRedocking ? 'block' : 'none';
    }
    const tab3LigName = $c.mount.querySelector('[data-comp-row="ligand"] .kite-comp-name');
    if (tab3LigName) {
      tab3LigName.textContent = isRedocking ? 'Redocked Ligand' : 'Ligand';
    }

    if ($c.dockCrystalColor) $c.dockCrystalColor.value = crystColor;
    if ($c.dockPoseColor) $c.dockPoseColor.value = poseColor;

    if ($c.dockRedockBar) {
      if (isRedocking) {
        $c.dockRedockBar.style.display = 'flex';
        const crystalRes = $c.lastDockingResult?.crystal_ligand_res
          ? `Crystal ${$c.lastDockingResult.crystal_ligand_res}`
          : 'Crystal Ref';
        if ($c.dockRedockCrystalLabel) $c.dockRedockCrystalLabel.textContent = crystalRes;
        if ($c.dockRedockPoseLabel) $c.dockRedockPoseLabel.textContent = `Redocked #${activePose.pose_id}`;
        if ($c.btnAnalyzeCrystalOverlay) $c.btnAnalyzeCrystalOverlay.style.display = 'inline-flex';
        if ($c.dockRedockRmsdBadge) {
          const sym = activePose.crystal_rmsd_angstrom;
          if (sym != null && Number.isFinite(Number(sym))) {
            const val = Number(sym);
            $c.dockRedockRmsdBadge.textContent = `RMSD ${val.toFixed(2)} Å`;
            $c.dockRedockRmsdBadge.className = `kite-badge ${
              val <= 2.0 ? 'ok' : val <= 3.0 ? 'accent' : 'warn'
            }`;
            const rawPart =
              activePose.crystal_rmsd_raw_angstrom != null &&
              Number.isFinite(Number(activePose.crystal_rmsd_raw_angstrom))
                ? ` · 1:1 atom-order RMSD: ${Number(activePose.crystal_rmsd_raw_angstrom).toFixed(3)} Å`
                : '';
            const bestPart =
              $c.lastDockingResult?.best_crystal_rmsd_angstrom != null &&
              Number.isFinite(Number($c.lastDockingResult.best_crystal_rmsd_angstrom))
                ? ` · Best pose: ${Number($c.lastDockingResult.best_crystal_rmsd_angstrom).toFixed(3)} Å`
                : '';
            $c.dockRedockRmsdBadge.title = `Symmetry-corrected crystal RMSD: ${val.toFixed(3)} Å${rawPart}${bestPart}`;
          } else {
            $c.dockRedockRmsdBadge.textContent = 'RMSD —';
            $c.dockRedockRmsdBadge.className = 'kite-badge';
            $c.dockRedockRmsdBadge.title = '';
          }
        }
      } else {
        $c.dockRedockBar.style.display = 'none';
        if ($c.btnAnalyzeCrystalOverlay) $c.btnAnalyzeCrystalOverlay.style.display = 'none';
      }
    }

    if ($c.molstarLegendEl) {
      if (isRedocking) {
        const cRes = $c.lastDockingResult?.crystal_ligand_res
          ? ` ${$c.escapeHtml($c.lastDockingResult.crystal_ligand_res)}`
          : '';
        const rItem =
          (isCrystalVis || isLigVis) &&
          activePose.crystal_rmsd_angstrom != null &&
          Number.isFinite(Number(activePose.crystal_rmsd_angstrom))
            ? `<span>RMSD ${Number(activePose.crystal_rmsd_angstrom).toFixed(2)} Å</span>`
            : '';
        $c.molstarLegendEl.innerHTML = [
          '<span><i class="kite-legend-dot" style="background:#0f766e;"></i>Chain A</span>',
          '<span><i class="kite-legend-dot" style="background:#c28b4e;"></i>Chain B</span>',
          isCrystalVis
            ? `<span><i class="kite-legend-dot" style="background:${$c.escapeHtml(crystColor)};"></i>Crystal${cRes}</span>`
            : '',
          isLigVis
            ? `<span><i class="kite-legend-dot" style="background:${$c.escapeHtml(poseColor)};"></i>Redocked #${activePose.pose_id}</span>`
            : '',
          rItem,
          '<span><i class="kite-legend-dot" style="background:#0284c7;"></i>Grid Box</span>',
        ]
          .filter(Boolean)
          .join('');
      } else {
        const ligDot = rawLigColor.toLowerCase() === '#d97706' ? '#0b63ce' : rawLigColor;
        $c.molstarLegendEl.innerHTML = [
          '<span><i class="kite-legend-dot" style="background:#0f766e;"></i>Chain A</span>',
          '<span><i class="kite-legend-dot" style="background:#c28b4e;"></i>Chain B</span>',
          isLigVis
            ? `<span><i class="kite-legend-dot" style="background:${$c.escapeHtml(ligDot)};"></i>Ligand</span>`
            : '',
          '<span><i class="kite-legend-dot" style="background:#0284c7;"></i>Grid Box</span>',
        ]
          .filter(Boolean)
          .join('');
      }
    }
  }

  function renderDockingTable() {
    const tbody = $c.mount.querySelector('#dock-poses-tbody');
    const countBadge = $c.mount.querySelector('#dock-poses-badge');
    const hybridExtra = Number($c.lastDockingResult?.hybrid_extra_pose_count ?? 0);
    const appendedCount = $c.currentPoses.filter((p) => p?.origin === 'appended_hybrid_candidate').length;
    const primaryCount = appendedCount > 0 ? Math.max(0, $c.currentPoses.length - appendedCount) : $c.currentPoses.length;
    const extraAnchors = appendedCount > 0 ? appendedCount : hybridExtra;
    countBadge.textContent =
      extraAnchors > 0
        ? `${primaryCount} poses + ${extraAnchors} hybrid anchor`
        : `${$c.currentPoses.length} poses`;
    countBadge.className = `kite-badge ${$c.currentPoses.length > 0 ? 'ok' : ''}`;

    const hasCrystalRmsdCol = $c.currentPoses.some(
      (p) => p.crystal_rmsd_angstrom != null && Number.isFinite(Number(p.crystal_rmsd_angstrom))
    );
    if ($c.dockRmsdTh) {
      $c.dockRmsdTh.title = hasCrystalRmsdCol
        ? 'Heavy-atom symmetry-corrected RMSD vs. bound crystal reference pose (Å)'
        : 'RMSD lower-bound relative to top-ranked Pose #1 (Å)';
    }

    if (!$c.currentPoses.length) {
      tbody.innerHTML =
        '<tr><td colspan="8" class="kite-empty-row">Run docking to generate ranked binding poses.</td></tr>';
      renderPoseBreakdown(null);
      syncRedockingDisplay();
      return;
    }

    tbody.innerHTML = $c.currentPoses
      .map((p) => {
        const isActive = p.pose_id === $c.selectedPoseId;
        const srcBadge = $c.formatSourceEngineBadge(p.source_engine);
        const cnnScore =
          p.cnn_score != null && Number.isFinite(Number(p.cnn_score))
            ? Number(p.cnn_score).toFixed(3)
            : '—';
        const cnnPk =
          p.cnn_affinity_pk != null && Number.isFinite(Number(p.cnn_affinity_pk))
            ? Number(p.cnn_affinity_pk).toFixed(2)
            : '—';
        const natMeta = $c.getNativeScoreUnitMeta(p.source_engine, $c.lastDockingResult?.pipeline);
        const natScore =
          p.native_score != null && Number.isFinite(Number(p.native_score))
            ? Number(p.native_score).toFixed(2)
            : p.affinity_kcal != null
              ? Number(p.affinity_kcal).toFixed(2)
              : '—';
        const natTitle =
          p.native_score != null && Number.isFinite(Number(p.native_score))
            ? ` title="${$c.escapeHtml(`${natMeta.label}: ${Number(p.native_score).toFixed(3)}${natMeta.unit ? ` ${natMeta.unit}` : ''} (${natMeta.unitDescription})`)}"`
            : '';
        const pkTitle =
          p.cnn_affinity_pk != null && Number.isFinite(Number(p.cnn_affinity_pk))
            ? ` title="3-CNN pK ${Number(p.cnn_affinity_pk).toFixed(3)} → ΔG_CNN ${(Number(p.affinity_kcal ?? -1.364 * Number(p.cnn_affinity_pk))).toFixed(2)} kcal/mol"`
            : '';
        const hasCry =
          p.crystal_rmsd_angstrom != null && Number.isFinite(Number(p.crystal_rmsd_angstrom));
        const rmsd = hasCry
          ? `${Number(p.crystal_rmsd_angstrom).toFixed(2)} Å`
          : `${Number(p.rmsd_lb || 0).toFixed(2)}`;
        const rmsdCls = hasCry && Number(p.crystal_rmsd_angstrom) <= 2.0 ? 'num kite-rmsd-ok' : 'num';
        const rmsdTitle = hasCry
          ? ` title="Crystal RMSD (sym): ${Number(p.crystal_rmsd_angstrom).toFixed(3)} Å${p.crystal_rmsd_raw_angstrom != null ? ` · raw 1:1: ${Number(p.crystal_rmsd_raw_angstrom).toFixed(3)} Å` : ''}"`
          : '';
        const pt = p.pose_trust && typeof p.pose_trust === 'object' ? p.pose_trust : null;
        let trustCell = '<span style="color:#94a3b8;">—</span>';
        if (pt) {
          const st = String(pt.status || 'valid').toLowerCase();
          const passed = Number(pt.passed_checks ?? 0);
          const total = Number(pt.total_checks ?? 7);
          const failedList = Array.isArray(pt.checks)
            ? pt.checks.filter((c) => c.severity !== 'pass').map((c) => `${c.name}: ${c.detail}`)
            : [];
          const tip = failedList.length
            ? failedList.join(' | ')
            : `PB-Valid (${passed}/${total} checks passed)`;
          const pillStyle =
            st === 'invalid'
              ? 'background:#fee2e2;color:#991b1b;border:1px solid #fca5a5;'
              : st === 'caution'
                ? 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;'
                : 'background:#dcfce7;color:#15803d;border:1px solid #86efac;';
          const glyph = st === 'invalid' ? '✕' : st === 'caution' ? '⚠' : '✓';
          trustCell = `<span class="kite-pose-trust-badge" data-trust-status="${$c.escapeHtml(st)}" style="display:inline-block;padding:0 5px;border-radius:4px;font-size:10px;font-weight:700;white-space:nowrap;${pillStyle}" title="${$c.escapeHtml(tip)}">${glyph} ${passed}/${total}</span>`;
        }
        return `
          <tr data-pose-id="${p.pose_id}" class="${isActive ? 'active' : ''}">
            <td>#${p.pose_id}</td>
            <td><span class="kite-src-pill" title="${$c.escapeHtml(p.source_engine || '')}">${$c.escapeHtml(srcBadge)}</span></td>
            <td class="num kite-affinity-val">${cnnScore}</td>
            <td class="num"${pkTitle}>${cnnPk}</td>
            <td class="num"${natTitle}>${natScore}</td>
            <td class="${rmsdCls}"${rmsdTitle}>${rmsd}</td>
            <td class="num">${p.hbond_count ?? 0}</td>
            <td>${trustCell}</td>
          </tr>
        `;
      })
      .join('');

    const activePose = $c.currentPoses.find((p) => p.pose_id === $c.selectedPoseId) || $c.currentPoses[0];
    renderPoseBreakdown(activePose);
    syncRedockingDisplay();

    tbody.querySelectorAll('tr[data-pose-id]').forEach((row) => {
      row.addEventListener('click', () => {
        const poseId = parseInt(row.dataset.poseId, 10);
        const pose = $c.currentPoses.find((p) => p.pose_id === poseId);
        if (pose) {
          $c.selectedPoseId = poseId;
          renderDockingTable();
          $c.onSelectPose?.(pose);
        }
      });
    });
  }

  function renderInteractionsTable() {
    const tbody = $c.mount.querySelector('#interactions-tbody');
    const countBadge = $c.mount.querySelector('#interactions-count-badge');

    const filtered = $c.allInteractions.filter((row) => {
      if ($c.interactionFilter === 'ALL') return true;
      return $c.normalizeInteractionKind(row.kind).key === $c.interactionFilter;
    });

    countBadge.textContent = `${filtered.length} / ${$c.allInteractions.length} contacts`;
    countBadge.className = `kite-badge ${$c.allInteractions.length > 0 ? 'ok' : ''}`;
    if (analyzeContactsTabPill) {
      analyzeContactsTabPill.textContent = String($c.allInteractions.length);
    }

    if (!filtered.length) {
      tbody.innerHTML = `<tr><td colspan="5" class="kite-empty-row">${
        $c.allInteractions.length === 0
          ? 'No non-covalent interactions detected within cutoffs.'
          : 'No contacts match the selected filter.'
      }</td></tr>`;
      return;
    }

    const pinnedSet = new Set($c.residueLabelConfig.pinnedKeys || []);
    tbody.innerHTML = filtered
      .map((row, idx) => {
        const meta = $c.normalizeInteractionKind(row.kind);
        const resLabel = `${row.chain}:${row.res_name}${row.res_seq}`;
        const atomsLabel = `${row.protein_atom}–${row.ligand_atom}`;
        const dist = Number(row.distance_angstrom).toFixed(2);
        const isActive = idx === $c.selectedInteractionIdx;
        const rk = $c.normalizeResidueKey(`${row.chain}:${row.res_seq}`) || `${row.chain}:${row.res_seq}`;
        const isPinned = pinnedSet.has(rk);
        return `
          <tr data-iidx="${idx}" class="${isActive ? 'active' : ''}">
            <td><span class="kite-kind-pill ${meta.cls}">${$c.escapeHtml(meta.label)}</span></td>
            <td>${$c.escapeHtml(resLabel)}</td>
            <td>${$c.escapeHtml(atomsLabel)}</td>
            <td class="num">${dist}</td>
            <td class="num kite-contact-actions">
              <button type="button" class="kite-icon-btn${isPinned ? ' is-pinned' : ''}" data-contact-pin="${$c.escapeHtml(rk)}" title="${isPinned ? 'Unpin 3D residue label' : 'Pin 3D residue label'}">&#128204;</button>
              <button type="button" class="kite-icon-btn" data-contact-measure="${idx}" title="Add 3D distance measurement (shown in 3D &amp; Studio Render)">&#8596;</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-contact-pin]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const rk = btn.dataset.contactPin;
        if (rk) $c.togglePinResidueLabels([rk]);
      });
    });

    tbody.querySelectorAll('[data-contact-measure]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const idx = parseInt(btn.dataset.contactMeasure, 10);
        const item = filtered[idx];
        if (item) $c.onMeasureInteractionContact?.(item);
      });
    });

    tbody.querySelectorAll('tr[data-iidx]').forEach((tr) => {
      tr.addEventListener('click', () => {
        const idx = parseInt(tr.dataset.iidx, 10);
        $c.selectedInteractionIdx = idx;
        renderInteractionsTable();
        const item = filtered[idx];
        if (item) {
          const rk = $c.normalizeResidueKey(`${item.chain}:${item.res_seq}`);
          if (rk) {
            if (!$c.selectedResiduesSet.has(rk)) {
              const next = $c.multiSelectMode ? [...$c.selectedResiduesList, rk] : [rk];
              $c.applySelectedResiduesList(next, { emit: true });
            }
            $c.lastClickedSeqKey = rk;
          }
          $c.onFocusInteraction?.(item);
        }
      });
    });
  }

  function getSelectedLibraryIds() {
    return $c.ligandLibraryItems
      .filter((item) => $c.selectedLigandIds.has(item.ligand_id))
      .map((item) => item.ligand_id);
  }

  function syncRunDockingButtonLabel() {
    if (!$c.btnRunDocking) return;
    if ($c.dockingBusy) {
      $c.btnRunDocking.disabled = true;
      $c.btnRunDocking.dataset.actionMode = 'busy';
      $c.btnRunDocking.classList.remove('is-engine-setup');
      $c.btnRunDocking.textContent = $c.isWasmWeb ? 'Running Vina WASM...' : $c.dockBusyRunLabel($c.dockPipeline);
      return;
    }
    const selCount = getSelectedLibraryIds().length;
    if ($c.batchBusy && $c.dockTargetLigandId === $c.TARGET_SELECTED_LIBRARY_BATCH) {
      $c.btnRunDocking.disabled = true;
      $c.btnRunDocking.dataset.actionMode = 'busy';
      $c.btnRunDocking.classList.remove('is-engine-setup');
      $c.btnRunDocking.textContent = `Screening (${selCount} ligands)...`;
      return;
    }
    const baseIdle = $c.isWasmWeb
      ? $c.dockVinaScoringSelect?.value === 'vinardo'
        ? 'Run Vinardo (WASM)'
        : 'Run AutoDock Vina (WASM)'
      : $c.dockIdleRunLabel($c.dockPipeline);
    const defaultLabel =
      !$c.isWasmWeb && $c.dockTargetLigandId === $c.TARGET_SELECTED_LIBRARY_BATCH && selCount > 1
        ? `${baseIdle} (${selCount} ligands)`
        : baseIdle;
    const selectedEngineId = $c.pipelineToEngineId($c.dockPipeline);
    const selectedEntry = findCatalogEntryById(selectedEngineId);
    const meta = $c.getPrimaryDockButtonMeta(
      selectedEntry,
      $c.engineInstallProgress.get(selectedEngineId) || null,
      defaultLabel,
      { isWebEdition: $c.isWebEdition, pipeline: $c.dockPipeline, mmffPreparing: $c.kiteMmffPreparing }
    );
    $c.btnRunDocking.disabled = Boolean(meta.disabled);
    $c.btnRunDocking.dataset.actionMode = meta.mode;
    $c.btnRunDocking.classList.toggle(
      'is-engine-setup',
      meta.mode === 'setup' || meta.mode === 'link_models' || meta.mode === 'prepare_mmff94'
    );
    $c.btnRunDocking.textContent = meta.label;
  }

  function syncDockLigandSelector() {
    const selectedIds = getSelectedLibraryIds();
    if ($c.dockLigandSelect) {
      const prevTarget = $c.dockTargetLigandId || $c.dockLigandSelect.value || '';
      const hasPrevSingle =
        Boolean(prevTarget) &&
        prevTarget !== $c.TARGET_SELECTED_LIBRARY_BATCH &&
        $c.ligandLibraryItems.some((it) => it.ligand_id === prevTarget);

      let nextTarget = null;
      if (hasPrevSingle) {
        nextTarget = prevTarget;
      } else if (prevTarget === $c.TARGET_SELECTED_LIBRARY_BATCH) {
        if (selectedIds.length > 1) {
          nextTarget = $c.TARGET_SELECTED_LIBRARY_BATCH;
        } else if (selectedIds.length === 1) {
          nextTarget = selectedIds[0];
        } else if (!$c.activeReceptorHasCrystalLigand && $c.ligandLibraryItems.length > 0) {
          nextTarget = $c.ligandLibraryItems[0].ligand_id;
        }
      } else if (!$c.activeReceptorHasCrystalLigand && $c.ligandLibraryItems.length > 0) {
        if (selectedIds.length > 1) {
          nextTarget = $c.TARGET_SELECTED_LIBRARY_BATCH;
        } else if (selectedIds.length === 1) {
          nextTarget = selectedIds[0];
        } else {
          nextTarget = $c.ligandLibraryItems[0].ligand_id;
        }
      }

      const crystalLabel = $c.activeReceptorHasCrystalLigand
        ? 'Bound Crystal Ligand'
        : 'Bound Crystal Ligand (None in receptor)';
      const optionsHtml = [`<option value="">${crystalLabel}</option>`];
      if (!$c.isWasmWeb && selectedIds.length > 1) {
        optionsHtml.push(
          `<option value="${$c.TARGET_SELECTED_LIBRARY_BATCH}" ${
            nextTarget === $c.TARGET_SELECTED_LIBRARY_BATCH ? 'selected' : ''
          }>Selected Library (${selectedIds.length} ligands · Batch)</option>`
        );
      }
      for (const it of $c.ligandLibraryItems) {
        optionsHtml.push(
          `<option value="${$c.escapeHtml(it.ligand_id)}" ${
            it.ligand_id === nextTarget ? 'selected' : ''
          }>${$c.escapeHtml(it.name || it.ligand_id)} (${$c.escapeHtml(String(it.format || 'sdf').toUpperCase())})</option>`
        );
      }
      $c.dockLigandSelect.innerHTML = optionsHtml.join('');
      $c.dockTargetLigandId = nextTarget;
      $c.dockLigandSelect.value = $c.dockTargetLigandId || '';
    }
    syncRunDockingButtonLabel();
    $c.refreshLigandAuditTargetNote();
  }

  function updateBatchActionButtons() {
    const selectedCount = getSelectedLibraryIds().length;
    $c.btnRunBatch.textContent = $c.batchBusy ? 'Screening...' : `Screen Library (${selectedCount})`;
    $c.btnRunBatch.disabled = $c.batchBusy || selectedCount === 0;
    $c.btnCancelBatch.disabled = !$c.batchBusy;
    const isShowcase = String($c.currentBatchReport?.batch_id || '').startsWith('showcase_');
    const hasBackendReport = Boolean($c.currentBatchReport && $c.currentBatchReport.batch_id && !isShowcase);
    $c.btnExportCsv.disabled = !hasBackendReport;
    if ($c.btnExportAffinityCsv) $c.btnExportAffinityCsv.disabled = !hasBackendReport;
    $c.btnExportXlsx.disabled = !hasBackendReport;
    if ($c.btnBatchPubTable) {
      $c.btnBatchPubTable.disabled = !(
        Array.isArray($c.currentBatchReport?.results) && $c.currentBatchReport.results.length > 0
      );
    }
    if ($c.btnBatchRescoreTop) $c.btnBatchRescoreTop.disabled = $c.batchBusy || !hasBackendReport;
    syncDockLigandSelector();
    $c.syncMultiTargetLigandOverrides();
    $c.renderMultiTargetsTable();
    $c.renderMultiTargetLigandPicker();
    $c.campaignWizard?.refresh?.();
  }

  function renderLigandLibrary() {
    const tbody = $c.mount.querySelector('#ligand-lib-tbody');
    $c.ligandLibBadge.textContent = `${$c.ligandLibraryItems.length} ${
      $c.ligandLibraryItems.length === 1 ? 'ligand' : 'ligands'
    }`;
    $c.ligandLibBadge.className = `kite-badge ${$c.ligandLibraryItems.length > 0 ? 'accent' : ''}`;
    if ($c.dockModeBatchPill) {
      $c.dockModeBatchPill.textContent = String($c.ligandLibraryItems.length);
      $c.dockModeBatchPill.classList.toggle('has-items', $c.ligandLibraryItems.length > 0);
    }
    $c.btnClearLigands.disabled = $c.ligandLibraryItems.length === 0;

    if (!$c.ligandLibraryItems.length) {
      $c.ligandSelectAll.checked = false;
      tbody.innerHTML =
        '<tr><td colspan="6" class="kite-empty-row">Add .sdf or .mol2 ligands for batch virtual screening.</td></tr>';
      updateBatchActionButtons();
      return;
    }

    const allChecked = $c.ligandLibraryItems.every((item) => $c.selectedLigandIds.has(item.ligand_id));
    $c.ligandSelectAll.checked = allChecked;

    tbody.innerHTML = $c.ligandLibraryItems
      .map((item) => {
        const lid = item.ligand_id;
        const isChecked = $c.selectedLigandIds.has(lid);
        const fmt = String(item.format || 'sdf').toUpperCase();
        const mw = Number(item.molecular_weight || 0).toFixed(1);
        return `
          <tr data-ligand-id="${$c.escapeHtml(lid)}">
            <td class="chk"><input type="checkbox" data-ligand-select="${$c.escapeHtml(lid)}" ${isChecked ? 'checked' : ''} /></td>
            <td title="${$c.escapeHtml(item.source_file || lid)}">${$c.escapeHtml(item.name || lid)}</td>
            <td><span class="kite-src-pill">${$c.escapeHtml(fmt)}</span></td>
            <td class="num">${Number(item.heavy_atom_count || 0)}/${Number(item.rotatable_bonds || 0)}</td>
            <td class="num">${mw}</td>
            <td class="num"><button class="kite-icon-btn" type="button" data-ligand-remove="${$c.escapeHtml(lid)}" title="Remove ligand">&times;</button></td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-ligand-select]').forEach((cb) => {
      cb.addEventListener('change', () => {
        const lid = cb.dataset.ligandSelect;
        if (cb.checked) $c.selectedLigandIds.add(lid);
        else $c.selectedLigandIds.delete(lid);
        $c.ligandSelectAll.checked =
          $c.ligandLibraryItems.length > 0 &&
          $c.ligandLibraryItems.every((it) => $c.selectedLigandIds.has(it.ligand_id));
        updateBatchActionButtons();
        $c.notifyDockingSettingsChanged('ligand selection changed');
      });
    });

    tbody.querySelectorAll('[data-ligand-remove]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const lid = btn.dataset.ligandRemove;
        $c.onRemoveLigand?.(lid);
      });
    });

    updateBatchActionButtons();
  }

  function renderBatchRowErrorDetail(row) {
    if (!$c.batchRowErrorDetail) return;
    const detail = $c.formatBatchRowErrorDetail(row);
    if (!detail.hasError) {
      $c.batchRowErrorDetail.style.display = 'none';
      $c.batchRowErrorDetail.innerHTML = '';
      return;
    }
    $c.batchRowErrorDetail.style.display = 'block';
    $c.batchRowErrorDetail.innerHTML = `
      <div style="font-weight:700;margin-bottom:3px;">${$c.escapeHtml(detail.title)}</div>
      <div style="white-space:pre-wrap;word-break:break-word;">${$c.escapeHtml(detail.message)}</div>
    `;
  }

  $c.hitTriageMap = {};
  $c.activeBatchTriageFilter = 'all';
  $c.batchTriagePbValidOnly = false;
  const batchTriageBarEl = $c.mount.querySelector('#batch-triage-bar');
  const batchTriagePbValidChk = $c.mount.querySelector('#chk-batch-triage-pbvalid');
  const batchTriageNoteBarEl = $c.mount.querySelector('#batch-triage-note-bar');
  const batchTriageNoteTitleEl = $c.mount.querySelector('#batch-triage-note-title');
  return { applyTabVisuals, syncPresetButtons, syncGridBoxInputs, emitGridBoxFromInputs, wireAxisPair, engineSupportsFlexibleSideChains, syncFlexResiduesState, readPrepConfig, applyPrepConfig, getEffectiveBinPath, btnDockToggleAllEngines, cardDockPrep, btnPrepDetailsToggle, prepCompactSummaryEl, dockNextStepBar, btnDockNextContacts, btnDockNextStudio, panelAnalyzeEl, analyzeContactsTabPill, compTunePanelEl, btnCompTuneClose, studioViewOpticsCard, blenderBridgeCard, btnBlenderCardToggle, assignAnalyzeSectionGroups, btnStudioVoptToggle, setAnalyzeSection, setPrepCollapsed, findCatalogEntryById, renderEngineInstallerUI, focusInlineEngineInstallerCard, handleInstallEngine, handleCancelEngineInstall, handleUninstallEngine, handleBrowseEngineBinary, handleClearEngineOverride, handleSwitchAlternativeEngine, handlePrepareKiteMmff94, handleLinkKiteModels, handleRefreshEngineRegistry, engineActionHandlers, syncScorerChips, syncDockProfileAndPipeline, syncBatchEngineSummary, applyDockWorkflowMode, readNumericInput, readOptionalText, readDockingConfig, applyPreparedBadge, applyDockingConfig, renderPoseBreakdown, renderDockProgressSteps, renderDockingArtifactsBar, isRedockingActiveState, syncRedockingDisplay, renderDockingTable, renderInteractionsTable, getSelectedLibraryIds, syncRunDockingButtonLabel, syncDockLigandSelector, updateBatchActionButtons, renderLigandLibrary, renderBatchRowErrorDetail, batchTriageBarEl, batchTriagePbValidChk, batchTriageNoteBarEl, batchTriageNoteTitleEl };
}
