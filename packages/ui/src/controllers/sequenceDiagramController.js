// SPDX-License-Identifier: Apache-2.0
// Sequence strip, context menu, measurements, Blender/Superpose UI, Quick Ligand Fetch, and 2D diagrams.

export function createSequenceDiagramController($c) {
  $c.compTuneTransmission?.addEventListener('change', () => {
    const v = Math.round(Math.min(1, Math.max(0, Number($c.compTuneTransmission.value) || 0)) * 100) / 100;
    $c.commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      comp.materialProfile = { ...(comp.materialProfile || {}), transmission: v };
    });
  });
  $c.compTuneThickness?.addEventListener('input', () => {
    const v = Math.min(6, Math.max(0, Number($c.compTuneThickness.value) || 0));
    if ($c.compTuneThicknessVal) {
      $c.compTuneThicknessVal.textContent = v <= 0.05 ? 'Thin-Wall' : `${v.toFixed(1)} Solid`;
    }
  });
  $c.compTuneThickness?.addEventListener('change', () => {
    const v = Math.round(Math.min(6, Math.max(0, Number($c.compTuneThickness.value) || 0)) * 10) / 10;
    $c.commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      comp.materialProfile = { ...(comp.materialProfile || {}), thickness: v };
    });
  });
  $c.compTuneDispersion?.addEventListener('input', () => {
    const v = Math.min(3, Math.max(0, Number($c.compTuneDispersion.value) || 0));
    if ($c.compTuneDispersionVal) $c.compTuneDispersionVal.textContent = v.toFixed(2);
  });
  $c.compTuneDispersion?.addEventListener('change', () => {
    const v = Math.round(Math.min(3, Math.max(0, Number($c.compTuneDispersion.value) || 0)) * 100) / 100;
    $c.commitLabComponentEdit($c.activeTuneComponent, (comp) => {
      comp.materialProfile = { ...(comp.materialProfile || {}), dispersion: v };
    });
  });

  // Interaction filter chips
  $c.mount.querySelectorAll('[data-ifilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $c.interactionFilter = btn.dataset.ifilter;
      $c.selectedInteractionIdx = -1;
      $c.mount.querySelectorAll('[data-ifilter]').forEach((b) => {
        b.classList.toggle('active', b.dataset.ifilter === $c.interactionFilter);
      });
      $c.renderInteractionsTable();
    });
  });

  function formatPickedAtomLabel(atom) {
    if (!atom || typeof atom !== 'object') return 'Atom';
    if (atom.label) return String(atom.label);
    const resPart = [atom.res_name || atom.resName || '', `${atom.chain ?? ''}:${atom.res_seq ?? atom.resSeq ?? ''}`]
      .filter(Boolean)
      .join(' ');
    const atomPart = atom.atom_name || atom.atomName || '';
    return atomPart ? `${resPart}.${atomPart}` : resPart || 'Atom';
  }

  function normalizeSsKind(ss) {
    const raw = String(ss || 'coil').toLowerCase();
    if (raw === 'helix' || raw === 'h') return 'helix';
    if (raw === 'sheet' || raw === 'e') return 'sheet';
    return 'coil';
  }

  function resolveSeqEntryByKey(rawKey) {
    if (!rawKey) return null;
    const direct = $c.sequenceResidueMap.get(rawKey);
    if (direct) return direct;
    const norm = $c.normalizeResidueKey(rawKey);
    if (!norm) return null;
    return $c.sequenceResidueMap.get(norm) || null;
  }

  function resolveEntityMetaByKey(rawKey) {
    const seq = resolveSeqEntryByKey(rawKey);
    if (seq) return seq;
    const norm = $c.normalizeResidueKey(rawKey);
    if (!norm) return null;
    const extra = typeof $c.getExtraEntityMeta === 'function' ? $c.getExtraEntityMeta(norm) : null;
    if (!extra || typeof extra !== 'object') return null;
    return {
      chain: String(extra.chain || 'A').trim() || 'A',
      res_seq: Number(extra.res_seq ?? extra.resSeq ?? 0),
      res_name: String(extra.res_name ?? extra.resName ?? 'LIG').trim() || 'LIG',
      source: extra.source || 'ligand',
    };
  }

  function applySelectedResiduesList(keys = [], { emit = true, scrollSelected = false } = {}) {
    const clean = [];
    const seen = new Set();
    for (const raw of Array.isArray(keys) ? keys : []) {
      const k = $c.normalizeResidueKey(raw);
      if (k && !seen.has(k)) {
        seen.add(k);
        clean.push(k);
      }
    }
    $c.selectedResiduesList = clean;
    $c.selectedResiduesSet = seen;
    $c.selectedSeqKey = clean.length > 0 ? clean[clean.length - 1] : null;
    if ($c.selectedSeqKey) {
      const [selChain, selResSeqStr] = $c.selectedSeqKey.split(':');
      const selResSeq = Number.parseInt(selResSeqStr, 10);
      if (selChain && Number.isFinite(selResSeq)) {
        $c.mutationLabCtrl?.selectResidue?.(selChain, selResSeq);
      }
    }
    syncSequenceResidueClasses(scrollSelected);
    updateSequenceStatusBadge();
    $c.residueSelectionCtrl?.sync();
    if (emit) {
      $c.onResidueSelectionChange?.([...clean]);
    }
    return [...clean];
  }

  function toggleOrSelectResidueKey(rawKey, { shift = false, ctrl = false, allowToggleOff = true, emitSelectCallback = true } = {}) {
    const normKey = $c.normalizeResidueKey(rawKey);
    if (!normKey) return null;
    let nextKeys;
    if (shift && $c.lastClickedSeqKey && $c.orderedSeqKeys.includes($c.lastClickedSeqKey) && $c.orderedSeqKeys.includes(normKey)) {
      const idxA = $c.orderedSeqKeys.indexOf($c.lastClickedSeqKey);
      const idxB = $c.orderedSeqKeys.indexOf(normKey);
      const [lo, hi] = idxA <= idxB ? [idxA, idxB] : [idxB, idxA];
      const rangeKeys = $c.orderedSeqKeys.slice(lo, hi + 1);
      if ($c.multiSelectMode || ctrl) {
        const union = new Set($c.selectedResiduesList);
        for (const rk of rangeKeys) union.add(rk);
        nextKeys = [...union];
      } else {
        nextKeys = rangeKeys;
      }
    } else if ($c.multiSelectMode || ctrl) {
      if ($c.selectedResiduesSet.has(normKey)) {
        nextKeys = allowToggleOff
          ? $c.selectedResiduesList.filter((k) => k !== normKey)
          : [...$c.selectedResiduesList];
      } else {
        nextKeys = [...$c.selectedResiduesList, normKey];
      }
    } else {
      nextKeys = [normKey];
    }
    $c.lastClickedSeqKey = normKey;
    applySelectedResiduesList(nextKeys, { emit: true, scrollSelected: false });
    const entry = resolveSeqEntryByKey(normKey);
    if (emitSelectCallback && entry) {
      $c.onSelectSequenceResidue?.(entry);
    }
    return entry;
  }

  function applyResidueOverrideAction(action = {}) {
    const ro = $c.normalizeResidueOverrides($c.sceneAppearanceState.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const sticksSet = new Set(ro.sticks);
    const hiddenSticksSet = new Set(ro.hiddenSticks);
    const colors = { ...(ro.colors || {}) };
    const actionKeys = (Array.isArray(action.keys) ? action.keys : [])
      .map((k) => $c.normalizeResidueKey(k))
      .filter(Boolean);

    switch (action.type) {
      case 'hide': {
        for (const k of actionKeys) hiddenSet.add(k);
        break;
      }
      case 'show': {
        for (const k of actionKeys) hiddenSet.delete(k);
        break;
      }
      case 'isolate': {
        if (actionKeys.length === 0) return;
        const keep = new Set(actionKeys);
        const allKeys = $c.orderedSeqKeys.length > 0
          ? $c.orderedSeqKeys
          : [...$c.sequenceResidueMap.keys()].map((k) => $c.normalizeResidueKey(k)).filter(Boolean);
        hiddenSet.clear();
        for (const k of allKeys) {
          if (!keep.has(k)) hiddenSet.add(k);
        }
        break;
      }
      case 'show-all': {
        hiddenSet.clear();
        break;
      }
      case 'sticks-on': {
        for (const k of actionKeys) {
          sticksSet.add(k);
          hiddenSticksSet.delete(k);
          hiddenSet.delete(k);
        }
        break;
      }
      case 'sticks-off': {
        for (const k of actionKeys) {
          sticksSet.delete(k);
          hiddenSticksSet.add(k);
        }
        break;
      }
      case 'color': {
        const hex = String(action.color || '').trim();
        if (/^#[0-9a-fA-F]{6}$/.test(hex)) {
          for (const k of actionKeys) {
            colors[k] = hex.toLowerCase();
          }
        }
        break;
      }
      case 'color-reset': {
        for (const k of actionKeys) {
          delete colors[k];
        }
        break;
      }
      case 'reset-all': {
        $c.sceneAppearanceState.residueOverrides = $c.createDefaultResidueOverrides();
        $c.emitSceneAppearanceChange();
        $c.onResidueOverridesChange?.($c.normalizeResidueOverrides($c.sceneAppearanceState.residueOverrides));
        return;
      }
      default:
        return;
    }

    const nextOverrides = $c.normalizeResidueOverrides({
      hidden: [...hiddenSet],
      sticks: [...sticksSet],
      hiddenSticks: [...hiddenSticksSet],
      colors,
    });
    $c.sceneAppearanceState.residueOverrides = nextOverrides;
    $c.emitSceneAppearanceChange();
    $c.onResidueOverridesChange?.(nextOverrides);
  }

  function handleQuickSelectAction(kind) {
    if (kind === 'clear') {
      applySelectedResiduesList([], { emit: true });
      return;
    }
    const chains = Array.isArray($c.sequenceReport?.chains) ? $c.sequenceReport.chains : [];
    if (kind === 'pocket') {
      const keys = [];
      for (const ch of chains) {
        for (const res of ch.residues || []) {
          if (res.is_pocket) {
            const k = $c.normalizeResidueKey(`${res.chain}:${res.res_seq}`);
            if (k) keys.push(k);
          }
        }
      }
      applySelectedResiduesList(keys, { emit: true });
      return;
    }
    if (kind === 'contacts') {
      const keys = $c.allInteractions
        .map((r) => $c.normalizeResidueKey(`${r.chain}:${r.res_seq}`))
        .filter(Boolean);
      applySelectedResiduesList(keys, { emit: true });
      return;
    }
    if (kind === 'chain') {
      let targetChain = $c.seqChainFilter !== 'ALL' ? $c.seqChainFilter.toUpperCase() : null;
      if (!targetChain && $c.selectedSeqKey) {
        const idx = $c.selectedSeqKey.indexOf(':');
        if (idx > 0) targetChain = $c.selectedSeqKey.slice(0, idx).toUpperCase();
      }
      if (!targetChain && chains[0]?.chain_id) {
        targetChain = String(chains[0].chain_id).toUpperCase();
      }
      const keys = [];
      for (const ch of chains) {
        for (const res of ch.residues || []) {
          if (String(res.chain || '').toUpperCase() === targetChain) {
            const k = $c.normalizeResidueKey(`${res.chain}:${res.res_seq}`);
            if (k) keys.push(k);
          }
        }
      }
      applySelectedResiduesList(keys, { emit: true });
      return;
    }
    if (kind === 'invert') {
      const keys = $c.orderedSeqKeys.filter((k) => !$c.selectedResiduesSet.has(k));
      applySelectedResiduesList(keys, { emit: true });
    }
  }

  function togglePinResidueLabels(keys) {
    const list = Array.isArray(keys) ? keys.map((k) => $c.normalizeResidueKey(k) || String(k)).filter(Boolean) : [];
    if (list.length === 0) return false;
    const pinnedSet = new Set($c.residueLabelConfig.pinnedKeys);
    const allAlreadyPinned = list.every((k) => pinnedSet.has(k));
    if (allAlreadyPinned) {
      for (const k of list) pinnedSet.delete(k);
    } else {
      for (const k of list) pinnedSet.add(k);
      if ($c.residueLabelConfig.scope === 'off') {
        $c.residueLabelConfig.scope = 'pinned';
      }
    }
    $c.residueLabelConfig.pinnedKeys = [...pinnedSet];
    $c.emitResidueLabelChange();
    return !allAlreadyPinned;
  }

  $c.viewerCtxMenuEl = null;
  $c.viewerCtxOutsideHandler = null;
  $c.viewerCtxKeyHandler = null;

  function hideViewerContextMenu() {
    if ($c.viewerCtxMenuEl && $c.viewerCtxMenuEl.parentNode) {
      $c.viewerCtxMenuEl.parentNode.removeChild($c.viewerCtxMenuEl);
    }
    $c.viewerCtxMenuEl = null;
    if ($c.viewerCtxOutsideHandler && typeof document !== 'undefined') {
      document.removeEventListener('pointerdown', $c.viewerCtxOutsideHandler, true);
      $c.viewerCtxOutsideHandler = null;
    }
    if ($c.viewerCtxKeyHandler && typeof document !== 'undefined') {
      document.removeEventListener('keydown', $c.viewerCtxKeyHandler, true);
      $c.viewerCtxKeyHandler = null;
    }
  }

  function showViewerContextMenu({ title = '', subtitle = '', clientX = 0, clientY = 0, items = [] } = {}) {
    hideViewerContextMenu();
    if (typeof document === 'undefined' || !Array.isArray(items) || items.length === 0) {
      return null;
    }
    const menu = document.createElement('div');
    menu.className = 'kite-ctx-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', title || '3D Viewer Actions');

    const headerHtml = title
      ? `<div class="kite-ctx-header"><span class="kite-ctx-title">${$c.escapeHtml(title)}</span>${subtitle ? `<span class="kite-ctx-sub">${$c.escapeHtml(subtitle)}</span>` : ''}</div>`
      : '';
    const bodyHtml = items
      .map((item, idx) => {
        if (item.separator) return '<div class="kite-ctx-sep" role="separator"></div>';
        const dis = item.disabled ? ' disabled' : '';
        const kbd = item.shortcut ? `<span class="kite-ctx-kbd">${$c.escapeHtml(item.shortcut)}</span>` : '';
        const activeMark = item.checked ? '<span class="kite-ctx-check">&#10003;</span>' : '';
        return `<button type="button" class="kite-ctx-item" role="menuitem" data-ctx-idx="${idx}"${dis}><span>${activeMark}${$c.escapeHtml(item.label)}</span>${kbd}</button>`;
      })
      .join('');
    menu.innerHTML = `${headerHtml}${bodyHtml}`;

    const hostParent = document.body || $c.mount;
    hostParent.appendChild(menu);

    const vw = typeof window !== 'undefined' ? window.innerWidth || 1280 : 1280;
    const vh = typeof window !== 'undefined' ? window.innerHeight || 800 : 800;
    const rect = menu.getBoundingClientRect ? menu.getBoundingClientRect() : { width: 220, height: 240 };
    const w = Math.max(180, rect.width || 220);
    const h = Math.max(80, rect.height || 240);
    const left = Math.max(8, Math.min(Number(clientX) || 0, vw - w - 8));
    const top = Math.max(8, Math.min(Number(clientY) || 0, vh - h - 8));
    menu.style.left = `${Math.round(left)}px`;
    menu.style.top = `${Math.round(top)}px`;

    menu.querySelectorAll('[data-ctx-idx]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev.stopPropagation?.();
        const idx = Number(btn.dataset.ctxIdx);
        const entry = items[idx];
        hideViewerContextMenu();
        if (entry && !entry.disabled && typeof entry.onClick === 'function') {
          entry.onClick();
        }
      });
    });

    $c.viewerCtxOutsideHandler = (ev) => {
      if (!$c.viewerCtxMenuEl) return;
      const t = ev?.target;
      if (t && typeof $c.viewerCtxMenuEl.contains === 'function' && $c.viewerCtxMenuEl.contains(t)) {
        return;
      }
      hideViewerContextMenu();
    };
    $c.viewerCtxKeyHandler = (ev) => {
      if (ev?.key === 'Escape') {
        ev.preventDefault?.();
        ev.stopPropagation?.();
        hideViewerContextMenu();
      }
    };
    document.addEventListener('pointerdown', $c.viewerCtxOutsideHandler, true);
    document.addEventListener('keydown', $c.viewerCtxKeyHandler, true);
    $c.viewerCtxMenuEl = menu;
    return menu;
  }

  $c.residueSelectionCtrl = $c.createResidueSelectionController({
    mount: $c.mount,
    escapeHtml: $c.escapeHtml,
    getResidueMeta: (k) => resolveEntityMetaByKey(k),
    getSelectedKeys: () => $c.selectedResiduesList,
    getOverrides: () => $c.sceneAppearanceState.residueOverrides,
    getMultiSelect: () => $c.multiSelectMode,
    onSetMultiSelect: (next) => {
      $c.multiSelectMode = Boolean(next);
    },
    onQuickSelect: handleQuickSelectAction,
    onDeselectKey: (k) => {
      const nk = $c.normalizeResidueKey(k);
      applySelectedResiduesList(
        $c.selectedResiduesList.filter((item) => item !== nk),
        { emit: true }
      );
    },
    onOverrideAction: applyResidueOverrideAction,
    onPinLabels: (keys) => {
      togglePinResidueLabels(keys);
    },
    onFocusSelected: (keys) => {
      const list = Array.isArray(keys) ? keys : $c.selectedResiduesList;
      if (list.length === 0) return;
      if ($c.onFocusResidues) {
        $c.onFocusResidues([...list]);
      } else {
        const last = resolveSeqEntryByKey(list[list.length - 1]);
        if (last) ($c.onDoubleClickSequenceResidue || $c.onSelectSequenceResidue)?.(last);
      }
    },
  });
  $c.residueSelectionCtrl.bind();

  $c.mutationLabCtrl = $c.createMutationLabController({
    root: $c.mount,
    onMutateResidue: $c.onMutateResidue,
    onRunAlanineScan: $c.onRunAlanineScan,
    onClearOverlay: $c.onClearMutationOverlay,
    onFocusResidue: (chain, resSeq) => ($c.onDoubleClickSequenceResidue || $c.onSelectSequenceResidue)?.({ chain, res_seq: resSeq }),
    onLoadRegisteredMutant: $c.onLoadRegisteredMutant,
    onSaveMutantPdb: $c.onSaveMutantPdb,
    onExportCsv: $c.onExportDiscoveryCsv,
  });

  $c.pocketHunterCtrl = $c.createPocketHunterController({
    root: $c.mount,
    onDiscoverPockets: $c.onDiscoverPockets,
    onFocusPocket: $c.onFocusPocket,
    onSendPocketToGridBox: $c.onSendPocketToGridBox,
    onTogglePocketOverlay: $c.onTogglePocketOverlay,
  });

  $c.medchemLabCtrl = $c.createMedchemLabController({
    root: $c.mount,
    onAnalyzeMedchem: $c.onAnalyzeMedchem,
    onMutateRgroup: $c.onMutateRgroup,
    onPreviewAnalog3d: $c.onPreviewRgroup3d,
    onClearAnalog3d: $c.onClearRgroup3d,
    onSaveAnalogSdf: $c.onSaveAnalogSdf,
    onRegisterAnalogLibrary: $c.onRegisterAnalogLibrary,
    onFocusCoords: $c.onFocusDiscoveryCoords,
  });

  $c.pharmacophoreCtrl = $c.createPharmacophoreController({
    root: $c.mount,
    onExtractPharmacophore: $c.onExtractPharmacophore,
    onScreenLibrary: $c.onScreenPharmacophore,
    onToggleOverlay: $c.onTogglePharmacophoreOverlay,
    onFocusFeature: (f) => f?.coords && $c.onFocusDiscoveryCoords?.(f.coords),
    onSendHitsToBatch: $c.onSendPharmacophoreHitsToBatch,
  });

  if (!$c.isWebEdition) {
    const showDiscoveryToast = (msg, level) => {
      if (level === 'error' && $c.errorBanner) {
        $c.errorBanner.textContent = String(msg || 'Analysis error');
        $c.errorBanner.style.display = 'block';
      }
    };

    $c.densityStudioCtrl = $c.createDensityStudioController({
      rootEl: $c.mount,
      getComplexId: () => $c.getActiveComplexId?.() || $c.complexSelect?.value || '',
      getCandidatePoses: () => (typeof $c.getActiveCandidatePoses === 'function' ? $c.getActiveCandidatePoses() : []),
      onLoadDensityMap: $c.onLoadDensityMap,
      onRecontourDensityMap: $c.onRecontourDensityMap,
      onToggleDensityOverlay: $c.onToggleDensityOverlay,
      onInvalidateDensity: $c.onInvalidateDensity,
      onToast: showDiscoveryToast,
    });

    $c.hydrositeCtrl = $c.createHydrositeController({
      rootEl: $c.mount,
      getComplexId: () => $c.getActiveComplexId?.() || $c.complexSelect?.value || '',
      getMdSessionId: () => $c.getActiveMdSessionId?.() || null,
      onAnalyzeHydrosite: $c.onAnalyzeHydrosite,
      onToggleHydrositeOverlay: $c.onToggleHydrositeOverlay,
      onInvalidateHydrosite: $c.onInvalidateHydrosite,
      onToast: showDiscoveryToast,
    });

    $c.trustShieldCtrl = $c.createTrustShieldController({
      rootEl: $c.mount,
      getComplexId: () => $c.getActiveComplexId?.() || $c.complexSelect?.value || '',
      getCandidatePoses: () => (typeof $c.getActiveCandidatePoses === 'function' ? $c.getActiveCandidatePoses() : []),
      onAnalyzePoseStrain: $c.onAnalyzePoseStrain,
      onAnalyzeProtonationSensitivity: $c.onAnalyzeProtonationSensitivity,
      onToggleStrainOverlay: $c.onToggleStrainOverlay,
      onToast: showDiscoveryToast,
    });
  }

  function updateSequenceStatusBadge() {
    const displayKey = $c.hoveredSeqKey || $c.selectedSeqKey;
    if (displayKey) {
      const res = resolveEntityMetaByKey(displayKey);
      const baseLabel = res ? `${res.res_name} ${res.chain}:${res.res_seq}` : displayKey;
      const label =
        !$c.hoveredSeqKey && $c.selectedResiduesList.length > 1
          ? `${baseLabel} (+${$c.selectedResiduesList.length - 1})`
          : baseLabel;
      $c.seqStatusBadge.textContent = label;
      $c.seqStatusBadge.className = $c.hoveredSeqKey ? 'kite-badge accent' : 'kite-badge ok';
      return;
    }
    const total = $c.sequenceReport?.total_residues ?? $c.sequenceResidueMap.size;
    const pocket = $c.sequenceReport?.pocket_residue_count ?? 0;
    $c.seqStatusBadge.textContent = `${total} res · ${pocket} pocket`;
    $c.seqStatusBadge.className = `kite-badge ${pocket > 0 ? 'accent' : ''}`;
  }

  function syncSequenceResidueClasses(scrollSelected = false) {
    const ro = $c.normalizeResidueOverrides($c.sceneAppearanceState.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const sticksSet = new Set(ro.sticks);
    const colors = ro.colors || {};
    $c.sequenceResiduesEl.querySelectorAll('.kite-seq-res').forEach((btn) => {
      const key = btn.dataset.seqKey;
      const normKey = $c.normalizeResidueKey(key) || key;
      const isSelected = $c.selectedResiduesSet.has(normKey) || Boolean($c.selectedSeqKey && key === $c.selectedSeqKey);
      const isHovered = Boolean($c.hoveredSeqKey && (key === $c.hoveredSeqKey || normKey === $c.normalizeResidueKey($c.hoveredSeqKey)));
      const isHidden = hiddenSet.has(normKey);
      const hasSticks = sticksSet.has(normKey);
      const ovColor = colors[normKey] || '';
      btn.classList.toggle('active', isSelected);
      btn.classList.toggle('is-selected', isSelected);
      btn.classList.toggle('hovered', isHovered);
      btn.classList.toggle('is-hidden', isHidden);
      btn.classList.toggle('has-sticks', hasSticks);
      const ovBar = btn.querySelector('.kite-seq-ov-color');
      if (ovColor) {
        if (ovBar) {
          ovBar.style.background = ovColor;
          ovBar.style.display = 'block';
        }
      } else if (ovBar) {
        ovBar.style.display = 'none';
      }
      if (scrollSelected && isSelected) {
        btn.scrollIntoView?.({ block: 'nearest', inline: 'center' });
      }
    });
  }

  function renderSequenceStrip() {
    const chains = Array.isArray($c.sequenceReport?.chains) ? $c.sequenceReport.chains : [];
    if (!chains.length) {
      $c.sequenceResiduesEl.innerHTML = '<span class="kite-seq-empty">No sequence residues available for current complex.</span>';
      updateSequenceStatusBadge();
      return;
    }

    const q = $c.seqSearchQuery;
    const visibleChains = $c.seqChainFilter === 'ALL'
      ? chains
      : chains.filter((c) => c.chain_id === $c.seqChainFilter);
    const showChainTags = $c.seqChainFilter === 'ALL' && visibleChains.length > 1;
    const ro = $c.normalizeResidueOverrides($c.sceneAppearanceState.residueOverrides);
    const hiddenSet = new Set(ro.hidden);
    const sticksSet = new Set(ro.sticks);
    const colors = ro.colors || {};
    const fragments = [];

    for (const ch of visibleChains) {
      const residues = Array.isArray(ch.residues) ? ch.residues : [];
      const filtered = residues.filter((res) => {
        if ($c.seqPocketOnly && !res.is_pocket) return false;
        if (!q) return true;
        const seqStr = String(res.res_seq);
        const name3 = String(res.res_name || '').toLowerCase();
        const code1 = String(res.code1 || '').toLowerCase();
        const combo = `${res.chain}:${seqStr}`.toLowerCase();
        const resCombo = `${name3}${seqStr}`;
        return (
          seqStr.includes(q) ||
          name3.includes(q) ||
          code1 === q ||
          combo.includes(q) ||
          resCombo.includes(q)
        );
      });
      if (!filtered.length) continue;
      if (showChainTags) {
        fragments.push(`<span class="kite-seq-chain-tag">${$c.escapeHtml(ch.chain_id)}</span>`);
      }
      for (const res of filtered) {
        const ss = normalizeSsKind(res.ss);
        const key = `${res.chain}:${res.res_seq}`;
        const normKey = $c.normalizeResidueKey(key) || key;
        const showTick = res.res_seq === 1 || res.res_seq % 10 === 0;
        const isSelected = $c.selectedResiduesSet.has(normKey) || Boolean($c.selectedSeqKey && key === $c.selectedSeqKey);
        const isHovered = Boolean($c.hoveredSeqKey && key === $c.hoveredSeqKey);
        const isHidden = hiddenSet.has(normKey);
        const hasSticks = sticksSet.has(normKey);
        const ovColor = colors[normKey] || '';
        const title = `${res.res_name} ${key} (${ss}${res.is_pocket ? ', 5Å pocket' : ''}${isHidden ? ', hidden' : ''})`;
        fragments.push(
          `<button type="button" class="kite-seq-res ss-${ss} ${res.is_pocket ? 'pocket' : ''} ${isSelected ? 'active is-selected' : ''} ${isHovered ? 'hovered' : ''} ${isHidden ? 'is-hidden' : ''} ${hasSticks ? 'has-sticks' : ''}" data-seq-chain="${$c.escapeHtml(res.chain)}" data-seq-num="${res.res_seq}" data-seq-key="${$c.escapeHtml(key)}" title="${$c.escapeHtml(title)}">` +
            `<span class="kite-seq-tick">${showTick ? $c.escapeHtml(String(res.res_seq)) : ''}</span>` +
            `<span class="kite-seq-code">${$c.escapeHtml(res.code1 || '?')}</span>` +
            `${res.is_pocket ? '<span class="kite-seq-dot"></span>' : ''}` +
            `<span class="kite-seq-ss ss-${ss}"></span>` +
            `<span class="kite-seq-ov-color" style="${ovColor ? `background:${$c.escapeHtml(ovColor)};display:block;` : 'display:none;'}"></span>` +
          `</button>`
        );
      }
    }

    if (!fragments.length) {
      $c.sequenceResiduesEl.innerHTML = '<span class="kite-seq-empty">No residues match current filter.</span>';
      updateSequenceStatusBadge();
      return;
    }

    $c.sequenceResiduesEl.innerHTML = fragments.join('');
    updateSequenceStatusBadge();

    $c.sequenceResiduesEl.querySelectorAll('.kite-seq-res').forEach((btn) => {
      const key = btn.dataset.seqKey;
      const res = $c.sequenceResidueMap.get(key);
      if (!res) return;
      btn.addEventListener('mouseenter', () => {
        $c.hoveredSeqKey = key;
        syncSequenceResidueClasses(false);
        updateSequenceStatusBadge();
        $c.onHoverSequenceResidue?.(res);
      });
      btn.addEventListener('mouseleave', () => {
        if ($c.hoveredSeqKey === key) $c.hoveredSeqKey = null;
        syncSequenceResidueClasses(false);
        updateSequenceStatusBadge();
        $c.onHoverSequenceResidue?.(null);
      });
      btn.addEventListener('click', (ev) => {
        toggleOrSelectResidueKey(key, {
          shift: Boolean(ev?.shiftKey),
          ctrl: Boolean(ev?.ctrlKey || ev?.metaKey),
          allowToggleOff: true,
          emitSelectCallback: true,
        });
      });
      btn.addEventListener('dblclick', (ev) => {
        ev?.preventDefault?.();
        $c.onDoubleClickSequenceResidue?.(res);
      });
    });
  }

  function renderPendingMeasureBanner() {
    if ($c.measurementMode === 'off') {
      $c.measurePendingBanner.textContent =
        'Inspect mode · Select Distance 2pt, Angle 3pt, or Dihedral 4pt to pick atoms in 3D or below.';
      $c.measurePendingBanner.classList.remove('active');
      return;
    }
    $c.measurePendingBanner.classList.add('active');
    const pickedStr = $c.pendingMeasureAtoms.map(formatPickedAtomLabel).join(', ');
    if ($c.measurementMode === 'distance') {
      if ($c.pendingMeasureAtoms.length === 0) {
        $c.measurePendingBanner.textContent = 'Select 2 atoms in 3D or pick below';
      } else if ($c.pendingMeasureAtoms.length === 1) {
        $c.measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 2nd atom`;
      } else {
        $c.measurePendingBanner.textContent = `Measuring distance (${pickedStr})...`;
      }
    } else if ($c.measurementMode === 'angle') {
      if ($c.pendingMeasureAtoms.length === 0) {
        $c.measurePendingBanner.textContent = 'Select 3 atoms in 3D (A - vertex B - C) or pick below';
      } else if ($c.pendingMeasureAtoms.length === 1) {
        $c.measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 2nd (vertex) atom`;
      } else if ($c.pendingMeasureAtoms.length === 2) {
        $c.measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 3rd atom`;
      } else {
        $c.measurePendingBanner.textContent = `Measuring angle (${pickedStr})...`;
      }
    } else {
      if ($c.pendingMeasureAtoms.length === 0) {
        $c.measurePendingBanner.textContent = 'Select 4 atoms in 3D (A - B - C - D torsion) or pick below';
      } else if ($c.pendingMeasureAtoms.length === 1) {
        $c.measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 2nd atom (B)`;
      } else if ($c.pendingMeasureAtoms.length === 2) {
        $c.measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 3rd atom (C)`;
      } else if ($c.pendingMeasureAtoms.length === 3) {
        $c.measurePendingBanner.textContent = `Picked: ${pickedStr} -> select 4th atom (D)`;
      } else {
        $c.measurePendingBanner.textContent = `Measuring dihedral (${pickedStr})...`;
      }
    }
  }

  function syncMeasurementControls() {
    const isAngle = $c.measurementMode === 'angle';
    const isDihedral = $c.measurementMode === 'dihedral';
    $c.btnMeasureOff.classList.toggle('active', $c.measurementMode === 'off');
    $c.btnMeasureDist.classList.toggle('active', $c.measurementMode === 'distance');
    $c.btnMeasureAngle.classList.toggle('active', isAngle);
    $c.btnMeasureDihedral?.classList.toggle('active', isDihedral);

    $c.measureAtomC.disabled = !(isAngle || isDihedral);
    $c.measureAtomC.style.display = isAngle || isDihedral ? '' : 'none';
    if ($c.measureAtomD) {
      $c.measureAtomD.disabled = !isDihedral;
      $c.measureAtomD.style.display = isDihedral ? '' : 'none';
    }
    $c.measureManualRow.classList.toggle('angle-mode', isAngle);
    $c.measureManualRow.classList.toggle('dihedral-mode', isDihedral);

    const atoms = Array.isArray($c.sequenceReport?.selectable_atoms)
      ? $c.sequenceReport.selectable_atoms
      : [];
    const needed = isDihedral ? 4 : isAngle ? 3 : 2;
    $c.btnMeasureAdd.disabled = atoms.length < needed;
    renderPendingMeasureBanner();
  }

  function populateSelectableAtoms(atoms) {
    const list = Array.isArray(atoms) ? atoms : [];
    const prevA = $c.measureAtomA.value;
    const prevB = $c.measureAtomB.value;
    const prevC = $c.measureAtomC.value;
    const prevD = $c.measureAtomD ? $c.measureAtomD.value : '';
    const validKeys = new Set(list.map((a) => a.atom_key));

    const optionsHtml = list.length
      ? list
          .map(
            (a) =>
              `<option value="${$c.escapeHtml(a.atom_key)}">${$c.escapeHtml(
                a.label || formatPickedAtomLabel(a)
              )}</option>`
          )
          .join('')
      : '<option value="">No atoms loaded</option>';

    $c.measureAtomA.innerHTML = optionsHtml;
    $c.measureAtomB.innerHTML = optionsHtml;
    $c.measureAtomC.innerHTML = optionsHtml;
    if ($c.measureAtomD) $c.measureAtomD.innerHTML = optionsHtml;

    if (list.length > 0) {
      $c.measureAtomA.value = validKeys.has(prevA) ? prevA : list[0].atom_key;
      $c.measureAtomB.value = validKeys.has(prevB)
        ? prevB
        : list[Math.min(1, list.length - 1)].atom_key;
      $c.measureAtomC.value = validKeys.has(prevC)
        ? prevC
        : list[Math.min(2, list.length - 1)].atom_key;
      if ($c.measureAtomD) {
        $c.measureAtomD.value = validKeys.has(prevD)
          ? prevD
          : list[Math.min(3, list.length - 1)].atom_key;
      }
    }
  }

  function renderMeasurementsTable() {
    const tbody = $c.mount.querySelector('#measurements-tbody');
    $c.measurementsCountBadge.textContent = String($c.measurementsList.length);
    $c.measurementsCountBadge.className = `kite-badge ${$c.measurementsList.length > 0 ? 'ok' : ''}`;
    if ($c.btnMeasureExportCsv) {
      $c.btnMeasureExportCsv.disabled = $c.measurementsList.length === 0;
    }
    $c.syncResidueLabelControls();

    if (!$c.measurementsList.length) {
      tbody.innerHTML =
        '<tr><td colspan="4" class="kite-empty-row">No geometry measurements yet. Pick atoms in 3D or select below.</td></tr>';
      return;
    }

    tbody.innerHTML = $c.measurementsList
      .map((m) => {
        const rawKind = String(m.kind || '').toLowerCase();
        const isDihedral = rawKind === 'dihedral';
        const isAngle = rawKind === 'angle';
        const kindLabel = isDihedral ? 'Dih' : isAngle ? 'Angle' : 'Dist';
        const kindCls = isDihedral ? 'dihedral' : isAngle ? 'angle' : 'dist';
        const numVal = Number(m.value);
        const valText = isDihedral
          ? (Math.abs(numVal) < 0.05 ? '0.0°' : `${numVal > 0 ? '+' : ''}${numVal.toFixed(1)}°`)
          : isAngle
            ? `${numVal.toFixed(1)}°`
            : `${numVal.toFixed(2)} Å`;
        const atomsText =
          Array.isArray(m.atoms) && m.atoms.length > 0
            ? m.atoms.map(formatPickedAtomLabel).join(isDihedral || isAngle ? ' – ' : ' ↔ ')
            : (m.label || '');
        return `
          <tr data-measurement-id="${$c.escapeHtml(m.measurement_id)}">
            <td><span class="kite-kind-pill ${kindCls}">${kindLabel}</span></td>
            <td title="${$c.escapeHtml(atomsText)}">${$c.escapeHtml(atomsText)}</td>
            <td class="num">${$c.escapeHtml(valText)}</td>
            <td class="num kite-measure-actions">
              <button type="button" class="kite-icon-btn" data-measure-focus="${$c.escapeHtml(m.measurement_id)}" title="Focus atoms in 3D">◎</button>
              <button type="button" class="kite-icon-btn" data-measure-remove="${$c.escapeHtml(m.measurement_id)}" title="Remove measurement">&times;</button>
            </td>
          </tr>
        `;
      })
      .join('');

    tbody.querySelectorAll('[data-measure-focus]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const mid = btn.dataset.measureFocus;
        const item = $c.measurementsList.find((m) => m.measurement_id === mid);
        if (item) $c.onFocusMeasurement?.(item);
      });
    });

    tbody.querySelectorAll('[data-measure-remove]').forEach((btn) => {
      btn.addEventListener('click', (ev) => {
        ev?.stopPropagation?.();
        const mid = btn.dataset.measureRemove;
        $c.onRemoveMeasurement?.(mid);
      });
    });
  }

  const handleCrystalOverlayToggle = () => {
    $c.crystalOverlayVisible = !$c.crystalOverlayVisible;
    $c.sceneAppearanceState = $c.normalizeSceneAppearance({
      ...$c.sceneAppearanceState,
      components: {
        ...$c.sceneAppearanceState.components,
        crystalLigand: {
          ...$c.sceneAppearanceState.components.crystalLigand,
          visible: $c.crystalOverlayVisible,
        },
      },
    });
    $c.syncAppearanceControls();
    $c.onToggleCrystalOverlay?.($c.crystalOverlayVisible);
  };
  $c.btnToggleCrystalOverlay?.addEventListener('click', handleCrystalOverlayToggle);
  $c.btnAnalyzeCrystalOverlay?.addEventListener('click', handleCrystalOverlayToggle);
  $c.syncRedockingDisplay();

  $c.btnFocusLigand.addEventListener('click', () => $c.onFocusLigand?.());
  $c.btnSendToStudio.addEventListener('click', () => $c.onSendToStudio?.());
  $c.btnSyncFromMolstar.addEventListener('click', () => $c.onSyncFromMolstar?.());
  $c.btnLevelStudioCamera?.addEventListener('click', () => $c.onLevelStudioCamera?.());
  $c.btnStudioFullView?.addEventListener('click', () => $c.onStudioFullView?.());
  $c.btnStudioPocketView?.addEventListener('click', () => $c.onStudioPocketView?.());
  $c.btnStudioRevealPocket?.addEventListener('click', () => $c.onStudioRevealPocket?.());
  $c.btnStudioRestoreCam?.addEventListener('click', () => $c.onStudioRestorePreReveal?.());
  $c.btnStudioRevealExposeLigand?.addEventListener('click', () => $c.onStudioExposeLigandCavity?.());
  $c.btnStudioRevealDismiss?.addEventListener('click', () => {
    if ($c.studioRevealNotice) $c.studioRevealNotice.style.display = 'none';
  });
  $c.btnOpenBrowserStudio?.addEventListener('click', () => $c.onOpenStudioInBrowser?.());
  $c.btnCopyBrowserUrl?.addEventListener('click', async () => {
    const urlVal = $c.studioBrowserUrlInput?.value || '';
    if (!urlVal) return;
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(urlVal);
        if ($c.studioBrowserStatus) {
          $c.studioBrowserStatus.textContent = 'Copied URL — open in Chrome or Edge with WebGPU.';
        }
        return;
      }
    } catch (_) {
      // fall back to text selection
    }
    $c.studioBrowserUrlInput?.select?.();
  });

  function readBlenderConfigFromUI() {
    const manualPath = $c.readOptionalText($c.blenderBinInput);
    return {
      engine: 'cycles',
      device: 'auto',
      width: 1920,
      height: 1080,
      samples: 64,
      denoise: true,
      transparent_bg: false,
      blender_bin_path: manualPath || $c.detectedBlenderPath || null,
    };
  }

  $c.blenderBinInput?.addEventListener('change', () => {
    $c.onBlenderPathChange?.($c.readOptionalText($c.blenderBinInput));
  });
  $c.btnBrowseBlenderBin?.addEventListener('click', async () => {
    const picked = await $c.onBrowseBlenderBin?.();
    if (typeof picked === 'string' && picked.trim().length > 0 && $c.blenderBinInput) {
      $c.blenderBinInput.value = picked.trim();
      $c.onBlenderPathChange?.(picked.trim());
    }
  });
  $c.btnDetectBlender?.addEventListener('click', () => {
    $c.onDetectBlender?.($c.readOptionalText($c.blenderBinInput));
  });
  $c.btnOpenBlenderStudio?.addEventListener('click', () => {
    $c.onOpenBlenderStudio?.();
  });
  $c.btnBlenderOpenViewport?.addEventListener('click', () => {
    $c.onRunBlenderRender?.('open_viewport');
  });

  // Sequence strip bar controls
  $c.seqChainSelect.addEventListener('change', () => {
    $c.seqChainFilter = $c.seqChainSelect.value || 'ALL';
    renderSequenceStrip();
  });
  $c.btnSeqPocketOnly.addEventListener('click', () => {
    $c.seqPocketOnly = !$c.seqPocketOnly;
    $c.btnSeqPocketOnly.classList.toggle('active', $c.seqPocketOnly);
    $c.btnSeqPocketOnly.setAttribute('aria-pressed', String($c.seqPocketOnly));
    renderSequenceStrip();
  });
  $c.seqSearchInput.addEventListener('input', () => {
    $c.seqSearchQuery = String($c.seqSearchInput.value || '').trim().toLowerCase();
    renderSequenceStrip();
  });
  $c.btnSeqToggle.addEventListener('click', () => {
    $c.seqCollapsed = !$c.seqCollapsed;
    $c.sequenceStripBar.classList.toggle('collapsed', $c.seqCollapsed);
    $c.btnSeqToggle.textContent = $c.seqCollapsed ? 'Show' : 'Hide';
    $c.btnSeqToggle.setAttribute('aria-expanded', String(!$c.seqCollapsed));
  });

  // Geometry measurement controls
  [$c.btnMeasureOff, $c.btnMeasureDist, $c.btnMeasureAngle, $c.btnMeasureDihedral].filter(Boolean).forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextMode = btn.dataset.measureMode || 'off';
      $c.measurementMode = nextMode;
      $c.pendingMeasureAtoms = [];
      syncMeasurementControls();
      $c.onMeasurementModeChange?.(nextMode);
    });
  });

  $c.btnMeasureClear.addEventListener('click', () => {
    $c.pendingMeasureAtoms = [];
    renderPendingMeasureBanner();
    $c.onClearMeasurements?.();
  });

  $c.btnMeasureExportCsv?.addEventListener('click', async () => {
    if (!$c.measurementsList.length) return;
    const csvEsc = (v) => {
      const s = String(v ?? '');
      return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const header = 'Type,Atom1,Atom2,Atom3,Atom4,Value,Unit';
    const rows = $c.measurementsList.map((m) => {
      const atoms = Array.isArray(m.atoms) ? m.atoms.map(formatPickedAtomLabel) : [];
      return [
        m.kind || 'distance',
        atoms[0] || '',
        atoms[1] || '',
        atoms[2] || '',
        atoms[3] || '',
        Number.isFinite(Number(m.value)) ? Number(m.value).toFixed(3) : '',
        m.unit || (m.kind === 'distance' ? 'Å' : '°'),
      ]
        .map(csvEsc)
        .join(',');
    });
    const csvText = [header, ...rows].join('\n');
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(csvText);
      }
      const prevText = $c.btnMeasureExportCsv.textContent;
      $c.btnMeasureExportCsv.textContent = 'Copied!';
      setTimeout(() => {
        if ($c.btnMeasureExportCsv) $c.btnMeasureExportCsv.textContent = prevText || 'Copy CSV';
      }, 1400);
    } catch (_) {
      // Fallback: download CSV blob
      if (typeof Blob !== 'undefined' && typeof URL !== 'undefined') {
        const blob = new Blob([csvText], { type: 'text/csv;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `kite_measurements_${$c.activeReferenceComplexId || 'complex'}.csv`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }
  });

  $c.btnMeasureAdd.addEventListener('click', () => {
    const kind =
      $c.measurementMode === 'dihedral'
        ? 'dihedral'
        : $c.measurementMode === 'angle'
          ? 'angle'
          : 'distance';
    const atomKeys =
      kind === 'dihedral'
        ? [$c.measureAtomA.value, $c.measureAtomB.value, $c.measureAtomC.value, $c.measureAtomD?.value]
        : kind === 'angle'
          ? [$c.measureAtomA.value, $c.measureAtomB.value, $c.measureAtomC.value]
          : [$c.measureAtomA.value, $c.measureAtomB.value];
    $c.onAddManualMeasurement?.({ kind, atomKeys });
  });

  if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
    document.addEventListener('keydown', (ev) => {
      if (ev?.key !== 'Escape' || $c.measurementMode === 'off') return;
      const tag = String(ev?.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      if ($c.pendingMeasureAtoms.length > 0) {
        $c.pendingMeasureAtoms = [];
        renderPendingMeasureBanner();
        $c.onMeasurementModeChange?.($c.measurementMode);
      } else {
        $c.measurementMode = 'off';
        $c.pendingMeasureAtoms = [];
        syncMeasurementControls();
        $c.onMeasurementModeChange?.('off');
      }
    });
  }

  function readSuperposeRequestFromUI() {
    const cutoffRaw = parseFloat($c.superposePruneCutoff.value || '2.0');
    const refChain = String($c.superposeRefChain.value || '').trim();
    const mobChain = String($c.superposeMobChain.value || '').trim();
    return {
      reference_id: $c.activeReferenceComplexId,
      mobile_id: $c.superposeMobileSelect.value || $c.activeReferenceComplexId,
      reference_chain: refChain || null,
      mobile_chain: mobChain || null,
      mode: $c.superposeModeSelect.value || 'ca_sequence',
      iterative_prune: Boolean($c.superposePruneCheck.checked),
      prune_cutoff_angstrom: Number.isFinite(cutoffRaw) ? cutoffRaw : 2.0,
    };
  }

  function renderSuperposeResult() {
    const res = $c.superposeResultState;
    if (!res) {
      $c.superposeBadge.textContent = $c.superposeBusy ? 'Aligning...' : 'Idle';
      $c.superposeBadge.className = `kite-badge ${$c.superposeBusy ? 'accent' : ''}`;
      $c.btnSuperposeClear.disabled = true;
      $c.btnSuperposeExportPdb.disabled = true;
      $c.superposeOverlayControls.style.display = 'none';
      $c.superposeMetricsEl.style.display = 'none';
      $c.superposeMetricsEl.innerHTML = '';
      $c.superposePairsWrap.style.display = 'none';
      $c.superposePairsTbody.innerHTML = '';
      return;
    }

    $c.superposeBadge.textContent = `${res.rmsd_angstrom.toFixed(2)} Å`;
    $c.superposeBadge.className = `kite-badge ${res.rmsd_angstrom <= 2.5 ? 'ok' : 'accent'}`;
    $c.btnSuperposeClear.disabled = false;
    $c.btnSuperposeExportPdb.disabled = !res.aligned_pdb_text;
    $c.superposeOverlayControls.style.display = 'flex';
    $c.superposeMetricsEl.style.display = 'grid';
    $c.superposeMetricsEl.innerHTML = `
      <div class="kite-superpose-metric">
        <span class="kite-superpose-metric-label">Core RMSD</span>
        <span class="kite-superpose-metric-val">${res.rmsd_angstrom.toFixed(2)} &Aring;</span>
      </div>
      <div class="kite-superpose-metric">
        <span class="kite-superpose-metric-label">TM-score</span>
        <span class="kite-superpose-metric-val">${res.tm_score.toFixed(3)}</span>
      </div>
      <div class="kite-superpose-metric">
        <span class="kite-superpose-metric-label">Aligned / Pruned</span>
        <span class="kite-superpose-metric-val">${res.aligned_residues} / ${res.pruned_residues}</span>
      </div>
      <div class="kite-superpose-metric">
        <span class="kite-superpose-metric-label">${$c.escapeHtml(res.mobile_chain)} &rarr; ${$c.escapeHtml(res.reference_chain)}</span>
        <span class="kite-superpose-metric-val">${res.seq_identity_pct.toFixed(1)}% id</span>
      </div>
    `;

    const warnMsg = Array.isArray(res.warnings) && res.warnings.length > 0 ? res.warnings[0] : '';
    $c.superposeStatusEl.textContent =
      warnMsg ||
      `${res.mobile_id}:${res.mobile_chain} -> ${res.reference_id}:${res.reference_chain} · ${res.fitted_atom_pairs} atoms · all-pair RMSD ${res.all_pairs_rmsd_angstrom.toFixed(2)} Å`;

    const pairs = Array.isArray(res.pairs) ? [...res.pairs] : [];
    if ($c.superposeSortByDeviation) {
      pairs.sort((a, b) => b.ca_distance_angstrom - a.ca_distance_angstrom);
    }
    $c.superposeSortDevBtn.textContent = $c.superposeSortByDeviation ? 'Highest Δ' : 'Sequence';
    $c.superposeSortDevBtn.classList.toggle('active', $c.superposeSortByDeviation);

    if (pairs.length > 0) {
      $c.superposePairsWrap.style.display = 'block';
      $c.superposePairsTbody.innerHTML = pairs
        .map(
          (p, idx) => `
          <tr class="kite-superpose-pair-row ${p.included_in_fit ? '' : 'kite-superpose-pruned-row'}" data-superpose-idx="${idx}">
            <td>${$c.escapeHtml(p.ref_res_name)} ${$c.escapeHtml(p.ref_chain)}:${p.ref_res_seq}</td>
            <td>${$c.escapeHtml(p.mob_res_name)} ${$c.escapeHtml(p.mob_chain)}:${p.mob_res_seq}</td>
            <td class="num">${p.ca_distance_angstrom.toFixed(2)}</td>
            <td>${p.included_in_fit ? '&#10003;' : 'Pruned'}</td>
          </tr>`
        )
        .join('');
      $c.superposePairsTbody.querySelectorAll('tr[data-superpose-idx]').forEach((row) => {
        row.addEventListener('click', () => {
          const i = parseInt(row.dataset.superposeIdx || '-1', 10);
          if (i >= 0 && pairs[i]) {
            $c.onFocusSuperposePair?.(pairs[i]);
          }
        });
      });
    } else {
      $c.superposePairsWrap.style.display = 'none';
      $c.superposePairsTbody.innerHTML = '';
    }
  }

  const handleSuperposeInputChange = () => {
    // KS-32: invalidate stale alignment result, 3D overlay, and PDB export whenever any alignment input changes.
    if ($c.superposeResultState || $c.superposeBusy) {
      $c.onSuperposeInputsChange?.(readSuperposeRequestFromUI());
    }
  };
  $c.superposeMobileSelect.addEventListener('change', handleSuperposeInputChange);
  $c.superposeRefChain.addEventListener('input', handleSuperposeInputChange);
  $c.superposeRefChain.addEventListener('change', handleSuperposeInputChange);
  $c.superposeMobChain.addEventListener('input', handleSuperposeInputChange);
  $c.superposeMobChain.addEventListener('change', handleSuperposeInputChange);
  $c.superposeModeSelect.addEventListener('change', handleSuperposeInputChange);
  $c.superposePruneCheck.addEventListener('change', handleSuperposeInputChange);
  $c.superposePruneCutoff.addEventListener('input', handleSuperposeInputChange);
  $c.superposePruneCutoff.addEventListener('change', handleSuperposeInputChange);

  $c.btnSuperposeRun.addEventListener('click', () => {
    $c.onRunSuperpose?.(readSuperposeRequestFromUI());
  });
  $c.btnSuperposeClear.addEventListener('click', () => {
    $c.onClearSuperpose?.();
  });
  $c.btnSuperposeExportPdb.addEventListener('click', () => {
    $c.onExportAlignedPdb?.();
  });
  $c.btnSuperposeUploadMobile.addEventListener('click', () => $c.superposeMobileFileInput.click());
  $c.superposeMobileFileInput.addEventListener('change', async () => {
    const file = $c.superposeMobileFileInput.files?.[0];
    if (file) {
      const parsed = await $c.readBrowserFile(file);
      if (parsed) await $c.onUploadMobileReceptor?.(parsed);
    }
    $c.superposeMobileFileInput.value = '';
  });

  const emitSuperposeStyle = () => {
    const opacityVal = Math.min(1, Math.max(0.2, parseFloat($c.superposeOverlayOpacity.value || '0.88')));
    $c.superposeOverlayOpacityVal.textContent = opacityVal.toFixed(2);
    $c.onSuperposeStyleChange?.({
      visible: Boolean($c.superposeOverlayVisible.checked),
      colorHex: $c.superposeOverlayColor.value || '#d97706',
      opacity: opacityVal,
    });
  };
  $c.superposeOverlayVisible.addEventListener('change', emitSuperposeStyle);
  $c.superposeOverlayColor.addEventListener('input', emitSuperposeStyle);
  $c.superposeOverlayOpacity.addEventListener('input', emitSuperposeStyle);

  $c.superposeSortDevBtn.addEventListener('click', () => {
    $c.superposeSortByDeviation = !$c.superposeSortByDeviation;
    renderSuperposeResult();
  });

  // Presets & Studio actions
  $c.mount.querySelectorAll('[data-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.preset;
      $c.syncPresetButtons(p);
      $c.onPresetChange?.(p, { applyVisibility: Boolean($c.studioPresetApplyVis?.checked) });
    });
  });

  $c.poseBtn.addEventListener('click', () => {
    const count = Math.max(5, Math.min(600, parseInt($c.poseCountInput.value || '60', 10)));
    $c.onTogglePoseStream?.(count);
  });

  $c.benchBtn.addEventListener('click', () => $c.onRunBench?.());
  $c.pngBtn.addEventListener('click', () => {
    if (typeof $c.onRenderHighResStudioPng === 'function') {
      $c.studioPngModal.open($c.onGetStudioPngCapabilities?.());
    } else {
      $c.onExportPng?.();
    }
  });
  $c.mount.querySelector('#btn-pub-figure')?.addEventListener('click', () => {
    $c.pubFigureModal.open();
  });
  $c.glbBtn.addEventListener('click', () => $c.onExportGlb?.());
  const onlineHubCtrl = $c.createOnlineHubController({
    root: $c.mount,
    onFetchStructure: $c.onFetchOnlineStructure,
    onFetchLigand: $c.onFetchOnlineLigand,
    onSearchChembl: $c.onSearchChemblActives,
  });
  $c.onlineDbBtn?.addEventListener('click', () => onlineHubCtrl.open());
  $c.mount.querySelector('#btn-welcome-online-db')?.addEventListener('click', () => onlineHubCtrl.open());
  $c.btnDockOpenOnlineHub?.addEventListener('click', () => onlineHubCtrl.open('pubchem'));

  $c.quickLigBusy = false;
  function setQuickLigandStatus(msg, kind = 'info') {
    if (!$c.dockQuickLigandStatus) return;
    const text = String(msg || '').trim();
    if (!text) {
      $c.dockQuickLigandStatus.style.display = 'none';
      $c.dockQuickLigandStatus.textContent = '';
      $c.dockQuickLigandStatus.className = 'kite-quick-lig-status';
      return;
    }
    $c.dockQuickLigandStatus.style.display = 'block';
    $c.dockQuickLigandStatus.textContent = text;
    $c.dockQuickLigandStatus.className = `kite-quick-lig-status${
      kind === 'ok' ? ' is-ok' : kind === 'warn' ? ' is-warn' : kind === 'error' ? ' is-error' : ''
    }`;
  }

  function setQuickLigandControlsBusy(busy) {
    $c.quickLigBusy = Boolean(busy);
    if ($c.btnDockQuickLigandFetch) {
      $c.btnDockQuickLigandFetch.disabled = $c.quickLigBusy;
      $c.btnDockQuickLigandFetch.textContent = $c.quickLigBusy ? 'Fetching…' : 'Fetch 3D';
    }
    if ($c.dockQuickLigandInput) $c.dockQuickLigandInput.disabled = $c.quickLigBusy;
    for (const chip of $c.dockQuickLigandPresetBtns) {
      chip.disabled = $c.quickLigBusy;
    }
  }

  async function runQuickLigandFetch(rawOverride = null) {
    if ($c.quickLigBusy) return;
    const rawText = rawOverride !== null ? String(rawOverride) : String($c.dockQuickLigandInput?.value || '');
    if (rawOverride !== null && $c.dockQuickLigandInput) {
      $c.dockQuickLigandInput.value = rawText;
    }
    const { entries, truncatedCount } = $c.parseQuickFetchQueries(rawText, {
      maxEntries: $c.MAX_QUICK_LIGAND_BATCH,
    });
    if (entries.length === 0) {
      setQuickLigandStatus('Enter a PDB ID (e.g. 3sre), AlphaFold ID (P00519), drug name, CID, or SMILES.', 'warn');
      return;
    }
    const hasStructEntries = entries.some((e) => e.target_kind === 'structure');
    const hasLigEntries = entries.some((e) => e.target_kind === 'ligand');
    if (hasStructEntries && typeof $c.onFetchOnlineStructure !== 'function') {
      setQuickLigandStatus('Online RCSB PDB / AlphaFold fetch is unavailable in this environment.', 'error');
      return;
    }
    if (hasLigEntries && typeof $c.onFetchOnlineLigand !== 'function' && typeof $c.onGenerate3dConformer !== 'function') {
      setQuickLigandStatus('Online PubChem fetch and offline 3D conformer generation are unavailable in this environment.', 'error');
      return;
    }

    setQuickLigandControlsBusy(true);
    const loadedStructures = [];
    const addedIds = [];
    let count3d = 0;
    let countOffline3d = 0;
    let count2d = 0;
    let failed = 0;
    let totalMs = 0;
    let lastErr = '';
    try {
      for (let idx = 0; idx < entries.length; idx += 1) {
        const entry = entries[idx];
        if (entry.target_kind === 'structure') {
          const dbName = entry.source === 'alphafold' ? 'AlphaFold DB' : 'RCSB PDB';
          setQuickLigandStatus(
            entries.length === 1
              ? `Fetching receptor "${entry.query}" from ${dbName}…`
              : `Fetching ${idx + 1}/${entries.length}: receptor "${entry.query}" from ${dbName}…`,
            'info'
          );
          try {
            const rep = await $c.onFetchOnlineStructure({
              source: entry.source,
              query: entry.query,
            });
            totalMs += Number(rep?.compute_ms || 0);
            loadedStructures.push({
              id: rep?.resolved_id || entry.query,
              dbName,
              isAlphaFold: Boolean(rep?.is_alphafold || entry.source === 'alphafold'),
            });
          } catch (err) {
            failed += 1;
            lastErr = err?.message || String(err);
          }
          continue;
        }

        const ligReq = entry.label
          ? { query: entry.query, query_kind: entry.query_kind, label: entry.label }
          : { query: entry.query, query_kind: entry.query_kind };
        const disp = entry.label || entry.query;
        if (entry.query_kind === 'smiles' && typeof $c.onGenerate3dConformer === 'function') {
          setQuickLigandStatus(
            entries.length === 1
              ? `Generating 3D conformer offline in pure Rust for "${disp}"…`
              : `Generating ${idx + 1}/${entries.length}: offline 3D conformer for "${disp}"…`,
            'info'
          );
          try {
            const rep = await $c.onGenerate3dConformer({
              smiles: entry.query,
              name: entry.label || null,
              seed: 42,
              num_conformers: 5,
              add_explicit_hydrogens: true,
              add_to_library: true,
            });
            totalMs += Number(rep?.elapsed_ms ?? rep?.compute_ms ?? 0);
            const ids = Array.isArray(rep?.ligand_ids)
              ? rep.ligand_ids.filter(Boolean)
              : rep?.added_ligand_id
                ? [rep.added_ligand_id]
                : [];
            for (const lid of ids) addedIds.push(lid);
            count3d += Math.max(1, ids.length);
            countOffline3d += Math.max(1, ids.length);
            continue;
          } catch (err) {
            if (typeof $c.onFetchOnlineLigand !== 'function') {
              failed += 1;
              lastErr = err?.message || String(err);
              continue;
            }
          }
        }
        setQuickLigandStatus(
          entries.length === 1
            ? `Fetching "${disp}" (3D SDF) from PubChem…`
            : `Fetching ${idx + 1}/${entries.length}: "${disp}" from PubChem…`,
          'info'
        );
        try {
          const rep = await $c.onFetchOnlineLigand(ligReq);
          totalMs += Number(rep?.compute_ms || 0);
          const ids = Array.isArray(rep?.ligand_ids) ? rep.ligand_ids.filter(Boolean) : [];
          for (const lid of ids) addedIds.push(lid);
          if (rep?.is_3d_conformer) count3d += Math.max(1, ids.length || Number(rep?.added_count || 0));
          else count2d += Math.max(1, ids.length || Number(rep?.added_count || 0));
        } catch (err) {
          failed += 1;
          lastErr = err?.message || String(err);
        }
      }

      if (addedIds.length > 0 && $c.dockWorkflowMode === 'single') {
        if (addedIds.length === 1) {
          $c.dockTargetLigandId = addedIds[0];
          $c.syncDockLigandSelector();
          $c.notifyDockingSettingsChanged('target ligand fetched from PubChem');
        } else if ($c.getSelectedLibraryIds().length > 1) {
          $c.dockTargetLigandId = $c.TARGET_SELECTED_LIBRARY_BATCH;
          $c.syncDockLigandSelector();
          $c.notifyDockingSettingsChanged('batch ligands fetched from PubChem');
        }
      }

      const truncNote = truncatedCount > 0 ? ` · ${truncatedCount} extra skipped (max ${$c.MAX_QUICK_LIGAND_BATCH})` : '';
      if (loadedStructures.length > 0 || addedIds.length > 0) {
        if (failed === 0 && $c.dockQuickLigandInput) {
          $c.dockQuickLigandInput.value = '';
        }

        if (loadedStructures.length > 0 && addedIds.length === 0) {
          const idsTxt = loadedStructures.map((s) => s.id).join(', ');
          if (loadedStructures.length === 1 && failed === 0) {
            const s0 = loadedStructures[0];
            const afHint = s0.isAlphaFold ? ' · colored by pLDDT' : '';
            setQuickLigandStatus(
              `✓ Loaded receptor ${s0.id} (${s0.dbName}) in ${totalMs} ms${afHint}.${truncNote}`,
              'ok'
            );
          } else {
            const failNote = failed > 0 ? ` · ${failed} failed` : '';
            setQuickLigandStatus(
              `${failed > 0 ? '⚠' : '✓'} Loaded ${loadedStructures.length} receptor(s): ${idsTxt}${failNote}.${truncNote}`,
              failed > 0 ? 'warn' : 'ok'
            );
          }
        } else if (loadedStructures.length > 0 && addedIds.length > 0) {
          const idsTxt = loadedStructures.map((s) => s.id).join(', ');
          const targetHint = $c.dockWorkflowMode === 'single' && addedIds.length === 1 ? ' · selected as Target Ligand' : '';
          const failNote = failed > 0 ? ` · ${failed} failed` : '';
          setQuickLigandStatus(
            `${count2d > 0 || failed > 0 ? '⚠' : '✓'} Loaded receptor ${idsTxt} + added ${addedIds.length} ligand(s)${targetHint}${failNote}.${truncNote}`,
            count2d > 0 || failed > 0 ? 'warn' : 'ok'
          );
        } else {
          const firstLig = entries.find((e) => e.target_kind === 'ligand');
          const firstLabel = firstLig?.label || firstLig?.query || 'ligand';
          if (entries.length === 1 && failed === 0) {
            if (count2d > 0 && count3d === 0) {
              setQuickLigandStatus(
                `⚠ Added ${firstLabel} as 2D fallback (flat Z=0 coords) in ${totalMs} ms — convert to 3D before docking.${truncNote}`,
                'warn'
              );
            } else {
              const targetHint = $c.dockWorkflowMode === 'single' ? ' · selected as Target Ligand' : ' · added to Batch Library';
              setQuickLigandStatus(
                `✓ ${countOffline3d > 0 ? `Generated ${firstLabel} (Offline Pure-Rust 3D Conformer)` : `Added ${firstLabel} (3D SDF)`} in ${totalMs} ms${targetHint}.${truncNote}`,
                'ok'
              );
            }
          } else {
            const detailParts = [];
            if (count3d > 0) detailParts.push(`${count3d} 3D`);
            if (count2d > 0) detailParts.push(`${count2d} 2D fallback`);
            if (failed > 0) detailParts.push(`${failed} failed`);
            setQuickLigandStatus(
              `${count2d > 0 || failed > 0 ? '⚠' : '✓'} Added ${addedIds.length}/${entries.length} ligands (${detailParts.join(', ')})${truncNote}.`,
              count2d > 0 || failed > 0 ? 'warn' : 'ok'
            );
          }
        }
      } else {
        setQuickLigandStatus(lastErr || 'Online 3D fetch failed.', 'error');
      }
    } finally {
      setQuickLigandControlsBusy(false);
    }
  }

  $c.btnDockQuickLigandFetch?.addEventListener('click', () => {
    void runQuickLigandFetch();
  });
  $c.dockQuickLigandInput?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      void runQuickLigandFetch();
    }
  });
  for (const chip of $c.dockQuickLigandPresetBtns) {
    chip.addEventListener('click', () => {
      const q = chip.getAttribute?.('data-quick-lig') || chip.dataset?.quickLig || '';
      if (q) void runQuickLigandFetch(q);
    });
  }
  $c.btnAiBridge?.addEventListener('click', () => $c.onToggleAiBridge?.(!$c.aiBridgeEnabled));

  // Local receptor & ligand library upload wiring
  $c.btnUploadReceptor.addEventListener('click', () => $c.inputReceptorFile.click());
  $c.mount.querySelector('#btn-analyze-upload-receptor')?.addEventListener('click', () => $c.inputReceptorFile.click());
  $c.inputReceptorFile.addEventListener('change', async () => {
    const files = Array.from($c.inputReceptorFile.files || []);
    for (const file of files) {
      const parsed = await $c.readBrowserFile(file);
      if (parsed) await $c.onUploadReceptor?.(parsed);
    }
    $c.inputReceptorFile.value = '';
  });

  $c.btnUploadLigands.addEventListener('click', () => $c.inputLigandFiles.click());
  $c.inputLigandFiles.addEventListener('change', async () => {
    const files = Array.from($c.inputLigandFiles.files || []);
    if (files.length > 0) {
      const parsedList = [];
      for (const f of files) {
        const parsed = await $c.readBrowserFile(f);
        if (parsed) parsedList.push(parsed);
      }
      if (parsedList.length > 0) {
        await $c.onUploadLigands?.(parsedList);
      }
    }
    $c.inputLigandFiles.value = '';
  });

  $c.btnClearLigands.addEventListener('click', () => $c.onClearLigands?.());

  $c.ligandSelectAll.addEventListener('change', () => {
    const checked = Boolean($c.ligandSelectAll.checked);
    for (const item of $c.ligandLibraryItems) {
      if (checked) $c.selectedLigandIds.add(item.ligand_id);
      else $c.selectedLigandIds.delete(item.ligand_id);
    }
    $c.renderLigandLibrary();
  });

  $c.dropzoneFiles.addEventListener('click', () => $c.inputLigandFiles.click());
  $c.btnWelcomeOpenReceptor?.addEventListener('click', () => $c.inputReceptorFile.click());
  $c.btnWelcomeAddLigands?.addEventListener('click', () => $c.inputLigandFiles.click());
  $c.btnWelcomeOpenProject?.addEventListener('click', () => $c.onOpenProject?.());
  $c.mount.querySelectorAll('[data-welcome-tour]').forEach((btn) => {
    btn.addEventListener('click', (ev) => {
      ev.stopPropagation?.();
      const parentMenu = btn.closest?.('.kite-topbar-menu');
      if (parentMenu) {
        parentMenu.hidden = true;
        const trigger = parentMenu.id
          ? $c.mount.querySelector(`[data-topbar-menu-trigger="${parentMenu.id}"]`)
          : null;
        trigger?.setAttribute?.('aria-expanded', 'false');
      }
      const tourId = btn.dataset.welcomeTour;
      if (tourId) {
        Promise.resolve($c.onStartTutorial?.(tourId)).catch(() => {});
      }
    });
  });
  $c.mount.querySelectorAll('[data-welcome-study]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const study = $c.getSampleStudyById(btn.dataset.welcomeStudy);
      const sampleId = study?.complexId || btn.dataset.welcomeSample;
      if (!sampleId) return;
      Promise.resolve($c.onComplexChange?.(sampleId)).then(() => {
        if (!study) return;
        if (study.seedShowcaseBatch) {
          const { batchReport, triageMap } = $c.buildCuratedTriageShowcaseStudy();
          $c.applyTabVisuals('docking');
          $c.onTabChange?.('docking');
          $c.applyDockWorkflowMode('batch');
          $c.applyBatchScreeningMode('single');
          if ($c.cardDockBatch) $c.cardDockBatch.hidden = false;
          $c.hitTriageMap = $c.normalizeTriageMap(triageMap);
          $c.activeBatchTriageFilter = 'all';
          $c.batchTriagePbValidOnly = false;
          if ($c.batchTriagePbValidChk) $c.batchTriagePbValidChk.checked = false;
          $c.currentBatchReport = batchReport;
          $c.selectedBatchLigandId = batchReport.results[0]?.ligand_id ?? null;
          if ($c.batchProgressFill) $c.batchProgressFill.style.width = '100%';
          if ($c.batchStatusBadge) {
            $c.batchStatusBadge.textContent = '4 showcase hits';
            $c.batchStatusBadge.className = 'kite-badge ok';
          }
          if ($c.batchStatusText) {
            $c.batchStatusText.textContent =
              'Curated Showcase Study (2HYY · ABL1 Kinase) · Keep/Review/Reject, Pose Trust, SAR & .kiteproj ready';
          }
          $c.renderBatchResultsTable();
          setTimeout(() => {
            $c.cardDockBatch?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
          }, 120);
        } else {
          if (study.targetTab) {
            $c.applyTabVisuals(study.targetTab);
            $c.onTabChange?.(study.targetTab);
          }
          if (study.openPrepInspector) {
            setTimeout(() => {
              const drawer = $c.mount.querySelector('#prep-atom-inspector-drawer');
              if (drawer) drawer.open = true;
            }, 350);
          }
          if (study.starterScript && $c.scriptConsole) {
            $c.scriptConsole.setScript?.(study.starterScript);
            $c.scriptConsole.open?.();
          }
        }
      }).catch(() => {});
    });
  });
  $c.mount.querySelectorAll('[data-welcome-external-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = btn.getAttribute?.('data-welcome-external-url') || btn.dataset?.welcomeExternalUrl;
      if (!url) return;
      const flashBlocked = (detail = '') => {
        const prev = btn.textContent;
        btn.textContent = 'Link blocked';
        if (detail && 'title' in btn) btn.title = detail;
        setTimeout(() => {
          if (btn.textContent === 'Link blocked') btn.textContent = prev;
        }, 2200);
      };
      if (typeof $c.onOpenExternalUrl === 'function') {
        Promise.resolve($c.onOpenExternalUrl(url))
          .then((opened) => {
            if (opened === false) {
              flashBlocked(`Could not open ${url}. Check offline mode or copy the URL directly.`);
            }
          })
          .catch((err) => {
            const msg = err?.message || String(err || 'External link blocked');
            flashBlocked(`Could not open external link: ${msg}`);
          });
      } else {
        globalThis.open?.(url, '_blank', 'noopener,noreferrer');
      }
    });
  });
  $c.mount.querySelectorAll('[data-ref-external-url]').forEach((link) => {
    link.addEventListener('click', (ev) => {
      const url = link.getAttribute?.('data-ref-external-url') || link.dataset?.refExternalUrl || link.getAttribute?.('href');
      if (!url) return;
      if (typeof $c.onOpenExternalUrl === 'function') {
        ev?.preventDefault?.();
        Promise.resolve($c.onOpenExternalUrl(url))
          .then((opened) => {
            if (opened === false && 'title' in link) {
              link.title = `Could not open ${url}. Check offline mode or copy the DOI URL.`;
            }
          })
          .catch((err) => {
            if ('title' in link) {
              link.title = err?.message || `Could not open ${url}.`;
            }
          });
      }
    });
  });
  const btnWelcomeCopyBibtex = $c.mount.querySelector('#btn-welcome-copy-bibtex');
  btnWelcomeCopyBibtex?.addEventListener('click', () => {
    const bibtex = [
      '@article{duzgun_kite_studio_2026,',
      '  title   = {KITE Studio 1.0 for molecular docking and analysis of protein-ligand structures and trajectories},',
      '  author  = {Düzgün, Zekeriya},',
      '  journal = {ChemRxiv},',
      '  year    = {2026},',
      '  doi     = {10.26434/chemrxiv.15015297/v1},',
      '  url     = {https://doi.org/10.26434/chemrxiv.15015297/v1},',
      '  note    = {Preprint}',
      '}',
    ].join('\n');
    const flashCopied = () => {
      const prev = btnWelcomeCopyBibtex.textContent;
      btnWelcomeCopyBibtex.textContent = 'Copied!';
      setTimeout(() => {
        if (btnWelcomeCopyBibtex.textContent === 'Copied!') {
          btnWelcomeCopyBibtex.textContent = prev || 'Copy BibTeX';
        }
      }, 1600);
    };
    if (globalThis.navigator?.clipboard?.writeText) {
      Promise.resolve(globalThis.navigator.clipboard.writeText(bibtex)).then(flashCopied).catch(() => {});
    } else {
      flashCopied();
    }
  });
  $c.welcomeSwitcherEl?.querySelectorAll('[data-welcome-scene]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextId = btn.dataset.welcomeScene;
      if (nextId) $c.setWelcomeScene(nextId);
    });
  });
  $c.welcomeSwitcherEl?.addEventListener('keydown', (e) => {
    const key = e?.key;
    if (key !== 'ArrowRight' && key !== 'ArrowLeft') return;
    e.preventDefault?.();
    const idx = $c.WELCOME_SCENES.findIndex((s) => s.id === $c.activeWelcomeSceneId);
    const dir = key === 'ArrowRight' ? 1 : -1;
    const nextIdx = (idx + dir + $c.WELCOME_SCENES.length) % $c.WELCOME_SCENES.length;
    const nextScene = $c.WELCOME_SCENES[nextIdx];
    if (nextScene) {
      $c.setWelcomeScene(nextScene.id);
      $c.welcomeSwitcherEl.querySelector(`[data-welcome-scene="${nextScene.id}"]`)?.focus?.();
    }
  });
  if ($c.welcomeOverlay) {
    $c.welcomeOverlay.addEventListener('dragenter', (e) => {
      e.preventDefault();
      $c.welcomeOverlay.classList.add('dragover');
    });
    $c.welcomeOverlay.addEventListener('dragover', (e) => {
      e.preventDefault();
      $c.welcomeOverlay.classList.add('dragover');
    });
    $c.welcomeOverlay.addEventListener('dragleave', (e) => {
      if (e.target === $c.welcomeOverlay) {
        $c.welcomeOverlay.classList.remove('dragover');
      }
    });
    $c.welcomeOverlay.addEventListener('drop', (e) => {
      e.preventDefault();
      $c.welcomeOverlay.classList.remove('dragover');
      void $c.handleDroppedOrSelectedFiles(e.dataTransfer?.files);
    });
  }
  $c.dropzoneFiles.addEventListener('dragover', (ev) => {
    ev?.preventDefault?.();
    $c.dropzoneFiles.classList.add('dragover');
  });
  $c.dropzoneFiles.addEventListener('dragleave', () => {
    $c.dropzoneFiles.classList.remove('dragover');
  });
  $c.dropzoneFiles.addEventListener('drop', async (ev) => {
    ev?.preventDefault?.();
    $c.dropzoneFiles.classList.remove('dragover');
    const files = ev?.dataTransfer?.files;
    if (files && files.length > 0) {
      await $c.handleDroppedOrSelectedFiles(files);
    }
  });

  $c.btnRunBatch.addEventListener('click', () => {
    if ($c.interceptUninstalledSelectedEngine()) {
      return;
    }
    $c.onRunBatchDocking?.();
  });
  $c.btnCancelBatch.addEventListener('click', () => {
    $c.onCancelBatchDocking?.();
  });
  $c.btnExportCsv.addEventListener('click', () => $c.onExportBatchCsv?.());
  $c.btnExportAffinityCsv?.addEventListener('click', () => $c.onExportBatchAffinityCsv?.());
  $c.btnExportXlsx.addEventListener('click', () => $c.onExportBatchXlsx?.());
  $c.btnBatchRescoreTop?.addEventListener('click', () => {
    const topN = $c.readNumericInput($c.batchRescoreTopNInput, 10);
    $c.onRunBatchRescoreTop?.({
      batch_id: $c.currentBatchReport?.batch_id || null,
      top_n_ligands: Math.max(1, Math.min(500, Math.trunc(topN))),
      affinity: $c.affinityPanel.getAffinityConfig(true),
    });
  });

  $c.btnBatchModeSingle?.addEventListener('click', () => $c.applyBatchScreeningMode('single'));
  $c.btnBatchModeMulti?.addEventListener('click', () => $c.applyBatchScreeningMode('multi'));
  $c.btnMultiAddReceptors?.addEventListener('click', () => $c.inputReceptorFile.click());
  $c.btnMultiClearReceptors?.addEventListener('click', () => {
    for (const id of $c.multiPoolTargetIds) {
      $c.dismissedMultiTargetIds.add(id);
    }
    $c.multiPoolTargetIds.clear();
    $c.multiSelectedTargetIds.clear();
    $c.multiTargetLigandOverrides.clear();
    $c.activeMultiLigandPickerComplexId = null;
    $c.renderMultiTargetsTable();
    $c.renderMultiTargetLigandPicker();
  });
  $c.btnMultiLigPickerClose?.addEventListener('click', () => {
    $c.activeMultiLigandPickerComplexId = null;
    $c.renderMultiTargetsTable();
    $c.renderMultiTargetLigandPicker();
  });
  $c.btnMultiLigModeShared?.addEventListener('click', () => {
    if (!$c.activeMultiLigandPickerComplexId) return;
    $c.multiTargetLigandOverrides.delete($c.activeMultiLigandPickerComplexId);
    $c.renderMultiTargetsTable();
    $c.renderMultiTargetLigandPicker();
  });
  $c.btnMultiLigModeCustom?.addEventListener('click', () => {
    if (!$c.activeMultiLigandPickerComplexId) return;
    if (!$c.multiTargetLigandOverrides.has($c.activeMultiLigandPickerComplexId)) {
      $c.multiTargetLigandOverrides.set(
        $c.activeMultiLigandPickerComplexId,
        new Set($c.getSelectedLibraryIds())
      );
    }
    $c.renderMultiTargetsTable();
    $c.renderMultiTargetLigandPicker();
  });
  $c.btnMultiLigSelectAll?.addEventListener('click', () => {
    if (!$c.activeMultiLigandPickerComplexId) return;
    $c.multiTargetLigandOverrides.set(
      $c.activeMultiLigandPickerComplexId,
      new Set($c.ligandLibraryItems.map((it) => it.ligand_id))
    );
    $c.renderMultiTargetsTable();
    $c.renderMultiTargetLigandPicker();
  });
  $c.btnMultiLigSelectNone?.addEventListener('click', () => {
    if (!$c.activeMultiLigandPickerComplexId) return;
    $c.multiTargetLigandOverrides.set($c.activeMultiLigandPickerComplexId, new Set());
    $c.renderMultiTargetsTable();
    $c.renderMultiTargetLigandPicker();
  });
  $c.multiLigPickerSearch?.addEventListener('input', () => {
    $c.multiLigandPickerFilter = String($c.multiLigPickerSearch.value || '');
    $c.renderMultiTargetLigandPicker();
  });
  $c.multiTargetSelectAll?.addEventListener('change', () => {
    const checked = Boolean($c.multiTargetSelectAll.checked);
    for (const c of $c.getVisibleMultiTargets()) {
      if (checked) $c.multiSelectedTargetIds.add(c.id);
      else $c.multiSelectedTargetIds.delete(c.id);
    }
    $c.renderMultiTargetsTable();
  });
  $c.btnRunMultiBatch?.addEventListener('click', () => {
    $c.onRunMultiProteinBatch?.($c.getMultiProteinTargetsSelection());
  });
  $c.btnCancelMultiBatch?.addEventListener('click', () => {
    $c.onCancelMultiProteinBatch?.();
  });
  $c.btnExportMultiCsv?.addEventListener('click', () => $c.onExportMultiProteinCsv?.());
  $c.btnExportMultiXlsx?.addEventListener('click', () => $c.onExportMultiProteinXlsx?.());
  $c.btnExportMultiBundle?.addEventListener('click', () => {
    const outCfg = $c.campaignWizard?.getOutputConfig?.() || {};
    const campSpec = $c.campaignWizard?.buildCampaignSpec?.({ enforceExplicitApoBox: false }) || null;
    $c.onExportCampaignBundle?.({
      output: { ...outCfg, enabled: true },
      campaign: campSpec,
      pickFolderIfEmpty: true,
    });
  });
  $c.btnMultiOpenBundleDir?.addEventListener('click', () => {
    if ($c.lastCampaignBundleDir) $c.onOpenOutputFolder?.($c.lastCampaignBundleDir);
  });

  // Mouse & keyboard draggable left inspector panel resizer
  const INSPECTOR_WIDTH_STORAGE_KEY = 'kite-studio.inspectorWidth';
  const INSPECTOR_DEFAULT_WIDTH = 376;
  const INSPECTOR_MIN_WIDTH = 280;
  const INSPECTOR_MAX_WIDTH = 760;
  $c.currentInspectorWidth = INSPECTOR_DEFAULT_WIDTH;
  $c.inspectorResizeRaf = null;

  function clampInspectorWidth(rawPx) {
    const num = Number(rawPx);
    if (!Number.isFinite(num)) return INSPECTOR_DEFAULT_WIDTH;
    const wsRect = $c.workspaceEl?.getBoundingClientRect?.();
    const dynamicMax =
      wsRect && wsRect.width > 640
        ? Math.min(INSPECTOR_MAX_WIDTH, Math.max(360, Math.round(wsRect.width - 320)))
        : INSPECTOR_MAX_WIDTH;
    return Math.round(Math.max(INSPECTOR_MIN_WIDTH, Math.min(dynamicMax, num)));
  }

  function notifyLayoutResize() {
    const fire = () => {
      $c.inspectorResizeRaf = null;
      $c.onLayoutResize?.($c.currentInspectorWidth);
      try {
        if (typeof window !== 'undefined' && typeof Event !== 'undefined' && window.dispatchEvent) {
          window.dispatchEvent(new Event('resize'));
        }
      } catch {
        // Headless/mock test environment
      }
    };
    if (typeof requestAnimationFrame === 'function') {
      if ($c.inspectorResizeRaf == null) {
        $c.inspectorResizeRaf = requestAnimationFrame(fire);
      }
    } else {
      fire();
    }
  }

  function applyInspectorWidth(rawPx, { persist = true, notify = true } = {}) {
    $c.currentInspectorWidth = clampInspectorWidth(rawPx);
    if ($c.inspectorEl) {
      $c.inspectorEl.style.width = `${$c.currentInspectorWidth}px`;
    }
    if ($c.workspaceEl?.style?.setProperty) {
      $c.workspaceEl.style.setProperty('--kite-inspector-width', `${$c.currentInspectorWidth}px`);
    }
    if ($c.inspectorResizer) {
      $c.inspectorResizer.setAttribute('aria-valuenow', String($c.currentInspectorWidth));
    }
    if (persist) {
      try {
        if (typeof localStorage !== 'undefined') {
          localStorage.setItem(INSPECTOR_WIDTH_STORAGE_KEY, String($c.currentInspectorWidth));
        }
      } catch {
        // Ignore storage errors
      }
    }
    if (notify) {
      notifyLayoutResize();
    }
    return $c.currentInspectorWidth;
  }

  try {
    const storedW =
      typeof localStorage !== 'undefined' ? localStorage.getItem(INSPECTOR_WIDTH_STORAGE_KEY) : null;
    if (storedW) {
      applyInspectorWidth(Number(storedW), { persist: false, notify: false });
    } else {
      applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: false, notify: false });
    }
  } catch {
    applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: false, notify: false });
  }

  if ($c.inspectorResizer) {
    let dragActive = false;
    let dragStartX = 0;
    let dragStartWidth = $c.currentInspectorWidth;

    const handleDragMove = (ev) => {
      if (!dragActive) return;
      const clientX = Number(ev?.clientX);
      if (!Number.isFinite(clientX)) return;
      applyInspectorWidth(dragStartWidth + (clientX - dragStartX), {
        persist: false,
        notify: true,
      });
    };

    const handleDragEnd = () => {
      if (!dragActive) return;
      dragActive = false;
      $c.inspectorResizer.classList.remove('dragging');
      if (typeof document !== 'undefined' && document.body?.classList) {
        document.body.classList.remove('kite-resizing-inspector');
      }
      if (typeof window !== 'undefined' && window.removeEventListener) {
        window.removeEventListener('pointermove', handleDragMove);
        window.removeEventListener('pointerup', handleDragEnd);
        window.removeEventListener('pointercancel', handleDragEnd);
        window.removeEventListener('mousemove', handleDragMove);
        window.removeEventListener('mouseup', handleDragEnd);
      }
      applyInspectorWidth($c.currentInspectorWidth, { persist: true, notify: true });
    };

    const handleDragStart = (ev) => {
      if (dragActive) return;
      if (typeof ev?.button === 'number' && ev.button !== 0) return;
      ev?.preventDefault?.();
      dragActive = true;
      dragStartX = Number(ev?.clientX) || 0;
      const rectW = $c.inspectorEl?.getBoundingClientRect?.()?.width;
      dragStartWidth =
        Number.isFinite(rectW) && rectW >= INSPECTOR_MIN_WIDTH ? rectW : $c.currentInspectorWidth;
      $c.inspectorResizer.classList.add('dragging');
      if (typeof document !== 'undefined' && document.body?.classList) {
        document.body.classList.add('kite-resizing-inspector');
      }
      if (typeof window !== 'undefined' && window.addEventListener) {
        window.addEventListener('pointermove', handleDragMove);
        window.addEventListener('pointerup', handleDragEnd);
        window.addEventListener('pointercancel', handleDragEnd);
        window.addEventListener('mousemove', handleDragMove);
        window.addEventListener('mouseup', handleDragEnd);
      }
    };

    $c.inspectorResizer.addEventListener('pointerdown', handleDragStart);
    $c.inspectorResizer.addEventListener('mousedown', handleDragStart);
    $c.inspectorResizer.addEventListener('dblclick', () => {
      applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: true, notify: true });
    });
    $c.inspectorResizer.addEventListener('keydown', (ev) => {
      const key = ev?.key;
      if (key === 'ArrowLeft') {
        ev?.preventDefault?.();
        applyInspectorWidth($c.currentInspectorWidth - 24, { persist: true, notify: true });
      } else if (key === 'ArrowRight') {
        ev?.preventDefault?.();
        applyInspectorWidth($c.currentInspectorWidth + 24, { persist: true, notify: true });
      } else if (key === 'Home') {
        ev?.preventDefault?.();
        applyInspectorWidth(INSPECTOR_DEFAULT_WIDTH, { persist: true, notify: true });
      }
    });
  }

  $c.campaignWizard = $c.createCampaignWizardController({
    mount: $c.mount,
    escapeHtml: $c.escapeHtml,
    getComplexInventory: () => $c.complexInventoryState,
    getVisibleMultiTargets: $c.getVisibleMultiTargets,
    getSelectedTargetIds: () => $c.multiSelectedTargetIds,
    setTargetChecked: (cid, checked) => {
      if (checked) $c.multiSelectedTargetIds.add(cid);
      else $c.multiSelectedTargetIds.delete(cid);
      $c.renderMultiTargetsTable();
    },
    getTargetBoxMode: (cid) => $c.multiTargetBoxModes.get(cid) || 'auto',
    setTargetBoxMode: (cid, mode) => {
      $c.multiTargetBoxModes.set(cid, mode || 'auto');
      $c.renderMultiTargetsTable();
    },
    getTargetBoxSummary: (cid) => $c.multiTargetBoxSummaryMap.get(cid) || null,
    getActiveComplexId: () => $c.activeReferenceComplexId,
    getLigandLibrary: () => $c.ligandLibraryItems,
    getInspectorWidth: () => $c.currentInspectorWidth,
    setInspectorWidth: (w) => applyInspectorWidth(w, { persist: false, notify: true }),
    getDockPipeline: () => $c.dockPipeline,
    setDockPipeline: (pipe) => {
      $c.dockUserTouchedPipeline = true;
      $c.dockPipeline = pipe || 'dock';
      if ($c.dockPipelineSelect) $c.dockPipelineSelect.value = $c.dockPipeline;
      $c.syncDockProfileAndPipeline();
    },
    onMountEngineCardInStep4: (slotEl) => {
      if (!$c.cardDockEngine) return;
      if (slotEl) {
        const alreadyMounted = $c.cardDockEngine.classList.contains('in-wizard-step4') && $c.cardDockEngine.parentNode === slotEl;
        $c.cardDockEngine.classList.add('in-wizard-step4');
        if (typeof slotEl.appendChild === 'function' && $c.cardDockEngine.parentNode !== slotEl) {
          slotEl.appendChild($c.cardDockEngine);
        }
        if (!alreadyMounted) {
          $c.syncScorerChips();
          $c.syncBatchEngineSummary();
        }
      } else {
        $c.cardDockEngine.classList.remove('in-wizard-step4');
        if (
          $c.cardDockEngineHome?.parentNode &&
          typeof $c.cardDockEngineHome.parentNode.insertBefore === 'function' &&
          $c.cardDockEngine.parentNode !== $c.cardDockEngineHome.parentNode
        ) {
          $c.cardDockEngineHome.parentNode.insertBefore(
            $c.cardDockEngine,
            $c.cardDockEngineHome.nextSibling || null
          );
        }
      }
    },
    getBatchEngineSummaryText: () => $c.dockBatchEngineSummary?.textContent || '',
    onAddProteinsClick: () => $c.inputReceptorFile?.click(),
    onAddLigandsClick: () => $c.inputLigandFiles?.click(),
    onFocusProteinIn3D: (cid) => {
      if (cid) {
        $c.onComplexChange?.(cid);
      }
    },
    onAutoBoxForProtein: (cid) => {
      if (cid && cid !== $c.activeReferenceComplexId) $c.onComplexChange?.(cid);
      $c.onAutoGridBox?.($c.readNumericInput(padInput, 4.0));
    },
    onBlindBoxForProtein: (cid) => {
      if (cid && cid !== $c.activeReferenceComplexId) $c.onComplexChange?.(cid);
      $c.onBlindGridBox?.($c.readNumericInput(padInput, 4.0));
    },
    onCustomBoxEdit: (cid, gb) => {
      if (cid) {
        $c.multiTargetBoxSummaryMap.set(cid, {
          ...gb,
          box_mode: 'custom',
        });
        $c.renderMultiTargetsTable();
      }
      $c.onGridBoxChange?.({ ...gb, visible: true });
    },
    onResolveCampaign:
      typeof $c.onResolveCampaign === 'function'
        ? (campSpec) =>
            $c.onResolveCampaign({
              targets: $c.getMultiProteinTargetsSelection(),
              campaign: campSpec,
            })
        : null,
    onSyncOverridesToWorkbench: (overrideMap, hasExplicit) => {
      $c.multiTargetLigandOverrides.clear();
      if (hasExplicit && overrideMap instanceof Map) {
        for (const [cid, set] of overrideMap.entries()) {
          $c.multiTargetLigandOverrides.set(cid, new Set(set));
        }
      }
      $c.renderMultiTargetsTable();
      $c.renderMultiTargetLigandPicker();
    },
    onLaunchCampaign: (campSpec) => {
      $c.applyBatchScreeningMode('multi');
      return $c.onRunMultiProteinBatch?.($c.getMultiProteinTargetsSelection(), { campaign: campSpec });
    },
    onExportCampaignFile: (payload) => $c.onDownloadArtifact?.(payload),
    onPickOutputDir: () => $c.onPickCampaignOutputDir?.(),
    onWizardToggle: (isOpen) => {
      $c.panelDockingEl?.classList.toggle('wizard-active', Boolean(isOpen));
      if (!isOpen) {
        $c.renderMultiTargetsTable();
        $c.renderMultiTargetLigandPicker();
      }
    },
  });

  $c.btnOpenBatchWizard?.addEventListener('click', () => {
    $c.applyDockWorkflowMode('batch');
    $c.applyBatchScreeningMode('multi');
    $c.campaignWizard?.openWizard(1);
  });
  $c.btnMultiOpenWizard?.addEventListener('click', () => {
    $c.applyDockWorkflowMode('batch');
    $c.applyBatchScreeningMode('multi');
    $c.campaignWizard?.openWizard(1);
  });

  $c.syncMultiTargetInventory();
  $c.renderMultiTargetsTable();
  $c.applyDockWorkflowMode('single');

  const diagram2dHost = $c.mount.querySelector('#diagram-2d-host');
  const diagram2dDock = $c.mount.querySelector('#diagram-2d-dock');
  const diagram2dDockResizer = $c.mount.querySelector('#diagram-2d-dock-resizer');
  const diagram2dDockHead = $c.mount.querySelector('.kite-d2-dock-head');
  const diagram2dDockHost = $c.mount.querySelector('#diagram-2d-dock-host');
  const diagram2dBadge = $c.mount.querySelector('#diagram-2d-badge');
  const diagram2dStatus = $c.mount.querySelector('#diagram-2d-status');
  const diagram2dDockStatus = $c.mount.querySelector('#diagram-2d-dock-status');
  const layerRibbonChk = $c.mount.querySelector('#diagram-2d-layer-ribbon');
  const layerLinksChk = $c.mount.querySelector('#diagram-2d-layer-links');
  const layerSolventChk = $c.mount.querySelector('#diagram-2d-layer-solvent');
  const dockLayerRibbonChk = $c.mount.querySelector('#diagram-2d-dock-layer-ribbon');
  const dockLayerLinksChk = $c.mount.querySelector('#diagram-2d-dock-layer-links');
  const dockLayerSolventChk = $c.mount.querySelector('#diagram-2d-dock-layer-solvent');
  const btnDiagram2dPrint85 = $c.mount.querySelector('#btn-diagram-2d-print85');
  const btnDiagram2dDockPrint85 = $c.mount.querySelector('#btn-diagram-2d-dock-print85');
  const btnDiagram2dExpand = $c.mount.querySelector('#btn-diagram-2d-expand');

  function buildDiagram2dSvg(idPrefix = 'kd2-side', extra = {}) {
    return $c.renderInteractionDiagram2dSvg($c.diagram2dReport, {
      themeId: extra.themeId || $c.diagram2dThemeId,
      distanceMode: $c.diagram2dDistanceMode,
      pinnedContactIds: $c.diagram2dPinnedContacts,
      selectedContactId: $c.diagram2dSelectedContactId,
      showBackboneRibbon: $c.diagram2dShowBackbone,
      showPocketLinks: $c.diagram2dShowPocketLinks,
      showSolventHalo: $c.diagram2dShowSolventHalo,
      showWaterBridges: true,
      isExport: Boolean(extra.isExport),
      labelConfig: $c.residueLabelConfig,
      activeFilter: $c.diagram2dFilter,
      selectedResidueKey: $c.selectedSeqKey,
      idPrefix,
    });
  }

  function bindDiagramHostEvents(hostEl) {
    if (!hostEl) return;
    $c.bindInteractionDiagram2dEvents(hostEl, {
      getActiveFilter: () => $c.diagram2dFilter,
      onFilterChange: (nextFilter) => {
        $c.diagram2dFilter = nextFilter;
        renderDiagram2dViews();
      },
      onResidueHover: (payload) => {
        if (diagram2dStatus) {
          diagram2dStatus.textContent = payload
            ? payload.label
            : 'Click a residue or contact edge to focus in 3D and pin distances.';
        }
      },
      onContactHover: (c) => {
        if (diagram2dStatus) {
          diagram2dStatus.textContent = c
            ? `${c.resName}${c.resSeq}.${c.proteinAtom} ↔ ${c.ligandAtom} · ${c.dist} Å (click to focus & pin)`
            : 'Click a residue or contact edge to focus in 3D and pin distances.';
        }
      },
      onContactClick: (c) => {
        if (!c) return;
        $c.diagram2dSelectedContactId = c.id;
        if ($c.diagram2dPinnedContacts.has(c.id)) {
          $c.diagram2dPinnedContacts.delete(c.id);
        } else {
          $c.diagram2dPinnedContacts.add(c.id);
        }
        if (c.residueKey) {
          $c.selectedSeqKey = c.residueKey;
          syncSequenceResidueClasses(true);
          updateSequenceStatusBadge();
        }
        if (diagram2dStatus) {
          const pinNote = $c.diagram2dPinnedContacts.has(c.id) ? ' · Pinned' : '';
          diagram2dStatus.textContent = `${c.resName}${c.resSeq}.${c.proteinAtom} ↔ ${c.ligandAtom} (${c.dist} Å)${pinNote}`;
        }
        renderDiagram2dViews();
        $c.onDiagram2dContactClick?.(c);
      },
      onWaterClick: (w) => {
        if (!w) return;
        if (diagram2dStatus) {
          diagram2dStatus.textContent = w.label || `HOH ${w.chain}:${w.resSeq}`;
        }
        $c.onDiagram2dWaterClick?.(w);
      },
      onResidueClick: (payload) => {
        $c.selectedSeqKey = payload.key;
        syncSequenceResidueClasses(true);
        updateSequenceStatusBadge();
        renderDiagram2dViews();
        if ($c.onSelectSequenceResidue) {
          $c.onSelectSequenceResidue({
            chain: payload.chain,
            res_seq: payload.resSeq,
            res_name: payload.resName,
          });
        } else {
          $c.onFocusInteraction?.({
            chain: payload.chain,
            res_seq: payload.resSeq,
            res_name: payload.resName,
          });
        }
      },
    });
  }

  function setDiagram2dExportStatus(msg) {
    const text = String(msg || '');
    if (diagram2dStatus) diagram2dStatus.textContent = text;
    if (diagram2dDockStatus) diagram2dDockStatus.textContent = text;
  }

  function getDockStageHeight() {
    const stage = diagram2dDock?.parentElement;
    const measured = Number(stage?.clientHeight) || Number(stage?.getBoundingClientRect?.()?.height) || 0;
    if (measured > 0) return measured;
    return typeof globalThis.window?.innerHeight === 'number'
      ? Math.max(400, globalThis.window.innerHeight - 140)
      : 720;
  }

  function applyDiagram2dDockHeight(nextHeight) {
    const maxAllowed = Math.max(260, getDockStageHeight() - 20);
    const numeric = Number(nextHeight);
    const clamped = Math.max(
      $c.MIN_D2_DOCK_HEIGHT,
      Math.min(maxAllowed, Number.isFinite(numeric) ? Math.round(numeric) : $c.DEFAULT_D2_DOCK_HEIGHT)
    );
    $c.diagram2dDockHeight = clamped;
    if (diagram2dDock) {
      diagram2dDock.style.height = `${clamped}px`;
    }
    return clamped;
  }

  function syncDiagram2dPrint85State() {
    for (const pBtn of [btnDiagram2dPrint85, btnDiagram2dDockPrint85]) {
      if (pBtn) {
        pBtn.classList.toggle('active', $c.diagram2dPrint85mm);
        pBtn.setAttribute('aria-pressed', String($c.diagram2dPrint85mm));
      }
    }
    diagram2dHost?.classList?.toggle('is-print-85mm', $c.diagram2dPrint85mm);
    diagram2dDockHost?.classList?.toggle('is-print-85mm', $c.diagram2dPrint85mm);
  }

  function renderDiagram2dViews() {
    $c.mount.querySelectorAll('.kite-d2-theme-btn[data-d2-theme]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.d2Theme === $c.diagram2dThemeId);
    });
    $c.mount.querySelectorAll('.kite-d2-dist-btn[data-d2-dist]').forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.d2Dist === $c.diagram2dDistanceMode);
    });
    if (layerRibbonChk) layerRibbonChk.checked = $c.diagram2dShowBackbone;
    if (dockLayerRibbonChk) dockLayerRibbonChk.checked = $c.diagram2dShowBackbone;
    if (layerLinksChk) layerLinksChk.checked = $c.diagram2dShowPocketLinks;
    if (dockLayerLinksChk) dockLayerLinksChk.checked = $c.diagram2dShowPocketLinks;
    if (layerSolventChk) layerSolventChk.checked = $c.diagram2dShowSolventHalo;
    if (dockLayerSolventChk) dockLayerSolventChk.checked = $c.diagram2dShowSolventHalo;
    syncDiagram2dPrint85State();
    if (btnDiagram2dExpand) {
      btnDiagram2dExpand.textContent = $c.diagram2dExpanded ? 'Collapse 2D' : 'Expand 2D';
      btnDiagram2dExpand.setAttribute('aria-expanded', String($c.diagram2dExpanded));
    }
    if (diagram2dDock) {
      diagram2dDock.style.display = $c.diagram2dExpanded ? 'flex' : 'none';
      if ($c.diagram2dExpanded) {
        applyDiagram2dDockHeight($c.diagram2dDockHeight);
      }
    }
    if (diagram2dBadge) {
      if ($c.diagram2dReport && Array.isArray($c.diagram2dReport.residues)) {
        const hiddenN = Number($c.diagram2dReport.hidden_partner_count || 0);
        const extraTxt = hiddenN > 0 ? ` (+${hiddenN})` : '';
        const dg = Number($c.diagram2dReport.total_estimated_dg_kcal || 0);
        const scoreStr = Math.abs(dg).toFixed(1);
        diagram2dBadge.textContent = `${$c.diagram2dReport.residues.length} res${extraTxt} · Contact Score ${scoreStr}`;
        diagram2dBadge.className = 'kite-badge ok';
      } else {
        diagram2dBadge.textContent = 'Standby';
        diagram2dBadge.className = 'kite-badge';
      }
    }
    if (diagram2dHost) {
      diagram2dHost.innerHTML = buildDiagram2dSvg('kd2-side');
      bindDiagramHostEvents(diagram2dHost);
    }
    if (diagram2dDockHost && $c.diagram2dExpanded) {
      diagram2dDockHost.innerHTML = buildDiagram2dSvg('kd2-dock');
      bindDiagramHostEvents(diagram2dDockHost);
    } else if (diagram2dDockHost) {
      diagram2dDockHost.innerHTML = '';
    }
  }

  $c.mount.querySelectorAll('.kite-d2-theme-btn[data-d2-theme]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.d2Theme || $c.DEFAULT_DIAGRAM_2D_THEME_ID;
      if ($c.DIAGRAM_2D_THEMES[next]) {
        $c.diagram2dThemeId = next;
        renderDiagram2dViews();
        $c.onDiagram2dThemeChange?.($c.diagram2dThemeId);
      }
    });
  });
  $c.mount.querySelectorAll('.kite-d2-dist-btn[data-d2-dist]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.d2Dist;
      if (['off', 'polar', 'all'].includes(next)) {
        $c.diagram2dDistanceMode = next;
        renderDiagram2dViews();
      }
    });
  });
  for (const [chk, setter] of [
    [layerRibbonChk, (v) => { $c.diagram2dShowBackbone = v; }],
    [dockLayerRibbonChk, (v) => { $c.diagram2dShowBackbone = v; }],
    [layerLinksChk, (v) => { $c.diagram2dShowPocketLinks = v; }],
    [dockLayerLinksChk, (v) => { $c.diagram2dShowPocketLinks = v; }],
    [layerSolventChk, (v) => { $c.diagram2dShowSolventHalo = v; }],
    [dockLayerSolventChk, (v) => { $c.diagram2dShowSolventHalo = v; }],
  ]) {
    chk?.addEventListener('change', () => {
      setter(Boolean(chk.checked));
      renderDiagram2dViews();
    });
  }
  const togglePrint85 = () => {
    $c.diagram2dPrint85mm = !$c.diagram2dPrint85mm;
    renderDiagram2dViews();
  };
  btnDiagram2dPrint85?.addEventListener('click', togglePrint85);
  btnDiagram2dDockPrint85?.addEventListener('click', togglePrint85);
  btnDiagram2dExpand?.addEventListener('click', () => {
    $c.diagram2dExpanded = !$c.diagram2dExpanded;
    renderDiagram2dViews();
  });
  $c.mount.querySelector('#btn-diagram-2d-dock-close')?.addEventListener('click', () => {
    $c.diagram2dExpanded = false;
    renderDiagram2dViews();
  });
  $c.activeDockDrag = false;
  const beginDockResize = (e) => {
    if ($c.activeDockDrag) return;
    if (e?.button !== undefined && e.button !== 0) return;
    if (e?.target && typeof e.target.closest === 'function') {
      if (e.target !== diagram2dDockResizer && e.target.closest('.kite-d2-dock-actions, button, input, label, select, a')) {
        return;
      }
    }
    $c.activeDockDrag = true;
    e?.preventDefault?.();
    const startY = Number(e?.clientY) || 0;
    const rectH = Number(diagram2dDock?.getBoundingClientRect?.()?.height);
    const startHeight = Number.isFinite(rectH) && rectH > 0 ? rectH : $c.diagram2dDockHeight;
    diagram2dDock?.classList?.add('is-resizing');

    const moveEvtName = e?.type === 'mousedown' ? 'mousemove' : 'pointermove';
    const upEvtName = e?.type === 'mousedown' ? 'mouseup' : 'pointerup';
    const targetWin =
      typeof window !== 'undefined' && typeof window.addEventListener === 'function'
        ? window
        : $c.mount;

    const onMove = (moveEvt) => {
      const clientY = Number(moveEvt?.clientY);
      if (!Number.isFinite(clientY)) return;
      const deltaUp = startY - clientY;
      applyDiagram2dDockHeight(startHeight + deltaUp);
      if ($c.diagram2dPrint85mm && deltaUp > 16) {
        $c.diagram2dPrint85mm = false;
        syncDiagram2dPrint85State();
      }
    };

    const finish = () => {
      if (!$c.activeDockDrag) return;
      $c.activeDockDrag = false;
      diagram2dDock?.classList?.remove('is-resizing');
      targetWin?.removeEventListener?.(moveEvtName, onMove);
      targetWin?.removeEventListener?.(upEvtName, finish);
      targetWin?.removeEventListener?.('pointercancel', finish);
      targetWin?.removeEventListener?.('blur', finish);
    };

    targetWin?.addEventListener?.(moveEvtName, onMove);
    targetWin?.addEventListener?.(upEvtName, finish);
    targetWin?.addEventListener?.('pointercancel', finish);
    targetWin?.addEventListener?.('blur', finish);
  };

  diagram2dDockResizer?.addEventListener('pointerdown', beginDockResize);
  diagram2dDockResizer?.addEventListener('mousedown', beginDockResize);
  diagram2dDockHead?.addEventListener('pointerdown', beginDockResize);
  diagram2dDockHead?.addEventListener('mousedown', beginDockResize);
  diagram2dDockResizer?.addEventListener('dblclick', () => {
    const expandedTarget = Math.max(460, Math.round(getDockStageHeight() * 0.8));
    if ($c.diagram2dDockHeight < expandedTarget - 40) {
      if ($c.diagram2dPrint85mm) {
        $c.diagram2dPrint85mm = false;
        syncDiagram2dPrint85State();
      }
      applyDiagram2dDockHeight(expandedTarget);
    } else {
      applyDiagram2dDockHeight($c.DEFAULT_D2_DOCK_HEIGHT);
    }
  });
  diagram2dDockResizer?.addEventListener('keydown', (e) => {
    if (e?.key === 'ArrowUp') {
      e.preventDefault?.();
      if ($c.diagram2dPrint85mm) {
        $c.diagram2dPrint85mm = false;
        syncDiagram2dPrint85State();
      }
      applyDiagram2dDockHeight($c.diagram2dDockHeight + 32);
    } else if (e?.key === 'ArrowDown') {
      e.preventDefault?.();
      applyDiagram2dDockHeight($c.diagram2dDockHeight - 32);
    }
  });

  function formatExportResultStatus(res, fallbackFilename) {
    if (res && res.cancelled) return 'Export cancelled.';
    if (res && res.saved) {
      const leaf = String(res.path || fallbackFilename).split(/[/\\]/).pop() || fallbackFilename;
      return `Saved ${leaf}`;
    }
    return `Exported ${fallbackFilename}`;
  }

  const handleExport2dSvg = async () => {
    const cid = $c.diagram2dReport?.complex_id || 'complex';
    const filename = `${cid}_${$c.diagram2dThemeId}_2d.svg`;
    const svgMarkup = buildDiagram2dSvg('kd2-export', { isExport: true });
    $c.errorBanner.style.display = 'none';
    try {
      if (typeof $c.onDownloadArtifact === 'function') {
        setDiagram2dExportStatus('Saving SVG...');
        const res = await $c.onDownloadArtifact({
          filename,
          mimeType: 'image/svg+xml;charset=utf-8',
          content: svgMarkup,
          bytes: $c.diagramSvgToBytes(svgMarkup),
          filterName: 'SVG Vector Image',
          extensions: ['svg'],
        });
        setDiagram2dExportStatus(formatExportResultStatus(res, filename));
      } else {
        const ok = $c.downloadDiagramSvg(svgMarkup, filename);
        setDiagram2dExportStatus(ok ? `Exported ${filename}` : 'SVG export unavailable.');
      }
    } catch (err) {
      const msg = err?.message || String(err);
      setDiagram2dExportStatus(`SVG export failed: ${msg}`);
      $c.errorBanner.textContent = `2D SVG export failed: ${msg}`;
      $c.errorBanner.style.display = 'block';
    }
  };
  const handleExport2dPng = async () => {
    const cid = $c.diagram2dReport?.complex_id || 'complex';
    const filename = `${cid}_${$c.diagram2dThemeId}_2d.png`;
    const svgMarkup = buildDiagram2dSvg('kd2-export', { isExport: true });
    $c.errorBanner.style.display = 'none';
    try {
      if (typeof $c.onDownloadArtifact === 'function') {
        setDiagram2dExportStatus('Rendering 3x PNG...');
        const bytes = await $c.svgMarkupToPngBytes(svgMarkup, 3);
        const res = await $c.onDownloadArtifact({
          filename,
          mimeType: 'image/png',
          bytes,
          filterName: 'PNG Image',
          extensions: ['png'],
        });
        setDiagram2dExportStatus(formatExportResultStatus(res, filename));
      } else {
        setDiagram2dExportStatus('Rendering 3x PNG...');
        const ok = await $c.downloadDiagramPng(svgMarkup, filename, 3);
        setDiagram2dExportStatus(ok ? `Exported ${filename}` : 'PNG export unavailable.');
      }
    } catch (err) {
      const msg = err?.message || String(err);
      setDiagram2dExportStatus(`PNG export failed: ${msg}`);
      $c.errorBanner.textContent = `2D PNG export failed: ${msg}`;
      $c.errorBanner.style.display = 'block';
    }
  };
  $c.mount.querySelector('#btn-diagram-2d-svg')?.addEventListener('click', handleExport2dSvg);
  $c.mount.querySelector('#btn-diagram-2d-dock-svg')?.addEventListener('click', handleExport2dSvg);
  $c.mount.querySelector('#btn-diagram-2d-png')?.addEventListener('click', handleExport2dPng);
  $c.mount.querySelector('#btn-diagram-2d-dock-png')?.addEventListener('click', handleExport2dPng);
  return { formatPickedAtomLabel, normalizeSsKind, resolveSeqEntryByKey, resolveEntityMetaByKey, applySelectedResiduesList, toggleOrSelectResidueKey, applyResidueOverrideAction, handleQuickSelectAction, togglePinResidueLabels, hideViewerContextMenu, showViewerContextMenu, updateSequenceStatusBadge, syncSequenceResidueClasses, renderSequenceStrip, renderPendingMeasureBanner, syncMeasurementControls, populateSelectableAtoms, renderMeasurementsTable, handleCrystalOverlayToggle, readBlenderConfigFromUI, readSuperposeRequestFromUI, renderSuperposeResult, handleSuperposeInputChange, emitSuperposeStyle, onlineHubCtrl, setQuickLigandStatus, setQuickLigandControlsBusy, runQuickLigandFetch, btnWelcomeCopyBibtex, INSPECTOR_WIDTH_STORAGE_KEY, INSPECTOR_DEFAULT_WIDTH, INSPECTOR_MIN_WIDTH, INSPECTOR_MAX_WIDTH, clampInspectorWidth, notifyLayoutResize, applyInspectorWidth, diagram2dHost, diagram2dDock, diagram2dDockResizer, diagram2dDockHead, diagram2dDockHost, diagram2dBadge, diagram2dStatus, diagram2dDockStatus, layerRibbonChk, layerLinksChk, layerSolventChk, dockLayerRibbonChk, dockLayerLinksChk, dockLayerSolventChk, btnDiagram2dPrint85, btnDiagram2dDockPrint85, btnDiagram2dExpand, buildDiagram2dSvg, bindDiagramHostEvents, setDiagram2dExportStatus, getDockStageHeight, applyDiagram2dDockHeight, syncDiagram2dPrint85State, renderDiagram2dViews, togglePrint85, beginDockResize, formatExportResultStatus, handleExport2dSvg, handleExport2dPng };
}
