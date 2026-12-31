// SPDX-License-Identifier: Apache-2.0
// Public workbench API object returned by createWorkbenchUI().

export function buildWorkbenchPublicApi($c) {
  return {
    canvas: $c.canvas,
    studioLabelLayer: $c.studioLabelLayer,
    molstarHost: $c.molstarHost,
    getActiveTab() {
      return $c.activeTab;
    },
    setActiveTab(tab) {
      $c.applyTabVisuals(tab);
    },
    getAnalyzeSection() {
      return $c.activeAnalyzeSection;
    },
    setAnalyzeSection(section) {
      $c.setAnalyzeSection(section);
    },
    setComplexOptions(list, selectedId) {
      $c.complexInventoryState = Array.isArray(list) ? [...list] : [];
      const placeholder =
        selectedId === ''
          ? '<option value="" selected>— Open or Select Structure —</option>'
          : '';
      $c.complexSelect.innerHTML =
        placeholder +
        $c.complexInventoryState
          .map(
            (c) =>
              `<option value="${$c.escapeHtml(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${$c.escapeHtml(c.title || c.id)}</option>`
          )
          .join('');
      if (selectedId !== undefined && selectedId !== null) {
        $c.complexSelect.value = selectedId;
        $c.activeReferenceComplexId = selectedId || '—';
      } else if ($c.complexSelect.value) {
        $c.activeReferenceComplexId = $c.complexSelect.value;
      }
      if ($c.superposeRefLabel) $c.superposeRefLabel.textContent = $c.activeReferenceComplexId;

      const prevMobile = $c.superposeMobileSelect?.value;
      const nextMobile =
        prevMobile && $c.complexInventoryState.some((c) => c.id === prevMobile)
          ? prevMobile
          : $c.complexInventoryState.find((c) => c.id !== $c.activeReferenceComplexId)?.id ||
            $c.activeReferenceComplexId;
      if ($c.superposeMobileSelect) {
        $c.superposeMobileSelect.innerHTML = $c.complexInventoryState
          .map(
            (c) =>
              `<option value="${$c.escapeHtml(c.id)}" ${c.id === nextMobile ? 'selected' : ''}>${$c.escapeHtml(c.title || c.id)}</option>`
          )
          .join('');
        $c.superposeMobileSelect.value = nextMobile;
      }
      $c.syncMultiTargetInventory();
      $c.renderMultiTargetsTable();
      $c.campaignWizard?.refresh?.();
    },
    setSelectedComplex(id) {
      if ($c.activeReferenceComplexId && $c.activeReferenceComplexId !== id) {
        $c.prepAtomChargeOverrides = {};
      }
      $c.complexSelect.value = id;
      $c.activeReferenceComplexId = id;
      if ($c.superposeRefLabel) $c.superposeRefLabel.textContent = id;
      $c.renderMultiTargetsTable();
    },
    setSuperposeMobileSelection(id) {
      if ($c.superposeMobileSelect && id) {
        $c.superposeMobileSelect.value = id;
      }
    },
    setSuperposeBusy(busy, msg = '') {
      $c.superposeBusy = Boolean(busy);
      $c.btnSuperposeRun.disabled = $c.superposeBusy;
      $c.btnSuperposeRun.textContent = $c.superposeBusy ? 'Aligning...' : 'Align & Overlay';
      if ($c.superposeBusy) {
        $c.superposeBadge.textContent = 'Aligning...';
        $c.superposeBadge.className = 'kite-badge accent';
      }
      if (msg) {
        $c.superposeStatusEl.textContent = msg;
      }
    },
    setSuperposeResult(result) {
      $c.superposeBusy = false;
      $c.btnSuperposeRun.disabled = false;
      $c.btnSuperposeRun.textContent = 'Align & Overlay';
      $c.superposeResultState = result || null;
      $c.renderSuperposeResult();
    },
    clearSuperposeResult(opts = {}) {
      $c.superposeBusy = false;
      $c.btnSuperposeRun.disabled = false;
      $c.btnSuperposeRun.textContent = 'Align & Overlay';
      $c.superposeResultState = null;
      $c.superposeStatusEl.textContent =
        opts?.statusMessage ||
        'Select a mobile structure and click Align & Overlay to inspect 3D fit.';
      $c.renderSuperposeResult();
      if (opts?.badgeText) {
        $c.superposeBadge.textContent = String(opts.badgeText);
        $c.superposeBadge.className = `kite-badge ${opts.badgeCls || ''}`.trim();
      }
    },
    getSuperposeRequest() {
      return $c.readSuperposeRequestFromUI();
    },
    setLigandLibrary(items) {
      $c.ligandLibraryItems = Array.isArray(items) ? [...items] : [];
      const activeIds = new Set($c.ligandLibraryItems.map((it) => it.ligand_id));
      for (const id of Array.from($c.selectedLigandIds)) {
        if (!activeIds.has(id)) $c.selectedLigandIds.delete(id);
      }
      for (const id of Array.from($c.knownLigandIds)) {
        if (!activeIds.has(id)) $c.knownLigandIds.delete(id);
      }
      for (const id of activeIds) {
        if (!$c.knownLigandIds.has(id)) {
          $c.knownLigandIds.add(id);
          $c.selectedLigandIds.add(id);
        }
      }
      $c.renderLigandLibrary();
    },
    selectTargetLigand(ligandId) {
      const target = String(ligandId || '').trim();
      $c.dockTargetLigandId = target.length > 0 ? target : null;
      $c.syncDockLigandSelector();
    },
    getSelectedLigandIds() {
      return $c.ligandLibraryItems
        .filter((it) => $c.selectedLigandIds.has(it.ligand_id))
        .map((it) => it.ligand_id);
    },
    getBatchParallelJobs() {
      const raw = String($c.batchJobsSelect?.value ?? '').trim();
      if (!raw) return null;
      const n = parseInt(raw, 10);
      return Number.isInteger(n) && n >= 1 ? n : null;
    },
    setBatchBusy(busy) {
      $c.batchBusy = Boolean(busy);
      if ($c.batchBusy) {
        $c.batchStatusBadge.textContent = 'Screening...';
        $c.batchStatusBadge.className = 'kite-badge warn';
      }
      $c.updateBatchActionButtons();
    },
    setBatchProgress(evt) {
      if (!evt) return;
      const total = Math.max(1, Number(evt.total_ligands || 1));
      const completed = Math.max(0, Number(evt.completed_ligands || 0));
      const failed = Math.max(0, Number(evt.failed_ligands || 0));
      const pct = Math.min(100, Math.round(((completed + failed) / total) * 100));
      $c.batchProgressFill.style.width = `${pct}%`;

      const status = String(evt.status || 'running');
      const curName = evt.current_ligand_name || evt.current_ligand_id || '';
      const elapsed = evt.elapsed_ms !== undefined ? `${evt.elapsed_ms} ms` : '';
      if (status === 'completed') {
        $c.batchStatusBadge.textContent = 'Completed';
        $c.batchStatusBadge.className = 'kite-badge ok';
      } else if (status === 'cancelled') {
        $c.batchStatusBadge.textContent = 'Cancelled';
        $c.batchStatusBadge.className = 'kite-badge warn';
      } else if (status === 'failed') {
        $c.batchStatusBadge.textContent = 'Failed';
        $c.batchStatusBadge.className = 'kite-badge err';
      } else {
        $c.batchStatusBadge.textContent = `${completed}/${total}`;
        $c.batchStatusBadge.className = 'kite-badge accent';
      }
      $c.batchStatusText.textContent = `${status.toUpperCase()} · ${completed}/${total}${
        failed > 0 ? ` (${failed} failed)` : ''
      }${curName ? ` · ${curName}` : ''}${elapsed ? ` · ${elapsed}` : ''}`;

      if ($c.tab5AffinityPanel.isBusy?.()) {
        const isStageB = String(evt.current_ligand_name || '').startsWith('Stage B Boltz-2 GPU');
        const rawRatio = (completed + failed) / total;
        const mappedPct = isStageB
          ? Math.round(66 + rawRatio * 32)
          : Math.round(2 + rawRatio * 62);
        const cleanCur = String(evt.current_ligand_name || evt.current_ligand_id || '').replace(
          /^Stage B Boltz-2 GPU\s*·?\s*/,
          ''
        );
        const stageStr = isStageB
          ? `Stage B · Boltz-2 GPU Affinity (${completed}/${total})${cleanCur ? ` · ${cleanCur}` : ''}`
          : `Stage A · Physical Docking (${completed}/${total})${cleanCur ? ` · ${cleanCur}` : ''}`;
        $c.tab5AffinityPanel.setProgress({
          percent: status === 'completed' && isStageB ? 100 : mappedPct,
          stage: stageStr,
          elapsed_ms: evt.elapsed_ms,
        });
      }
    },
    setBatchReport(report, activeLigandId = null) {
      if (!report) {
        $c.currentBatchReport = null;
        $c.selectedBatchLigandId = null;
        $c.batchProgressFill.style.width = '0%';
        $c.batchStatusBadge.textContent = 'Idle';
        $c.batchStatusBadge.className = 'kite-badge';
        $c.batchStatusText.textContent = 'Select ligands above to run batch virtual screening.';
        $c.renderBatchResultsTable();
        $c.tab5AffinityPanel.setBatchReport(null);
        return;
      }
      $c.currentBatchReport = report;
      const results = Array.isArray(report.results) ? report.results : [];
      $c.selectedBatchLigandId =
        activeLigandId ??
        (results.find((r) => r.status === 'completed')?.ligand_id ?? results[0]?.ligand_id ?? null);

      const total = Math.max(1, Number(report.total_ligands || results.length || 1));
      const completed = Number(report.completed_ligands ?? results.length);
      const failed = Number(report.failed_ligands ?? 0);
      const pct = Math.min(100, Math.round(((completed + failed) / total) * 100));
      $c.batchProgressFill.style.width = `${pct}%`;

      const status = String(report.status || 'completed');
      const hasBoltzWarn = Boolean(report.boltz2_error);
      $c.batchStatusBadge.textContent =
        status === 'cancelled'
          ? 'Cancelled'
          : status === 'failed'
            ? 'Failed'
            : hasBoltzWarn
              ? `${completed} screened · Stage B warn`
              : `${completed} screened`;
      $c.batchStatusBadge.className = `kite-badge ${
        status === 'cancelled' || hasBoltzWarn ? 'warn' : status === 'failed' ? 'err' : 'ok'
      }`;
      const resumedCount = Number(report.resumed_ligands ?? 0);
      $c.batchStatusText.textContent = `${report.engine_mode || 'kite-apex'} · ${completed}/${total}${
        resumedCount > 0 ? ` (${resumedCount} resumed)` : ''
      }${failed > 0 ? ` (${failed} failed)` : ''} · ${report.elapsed_ms ?? 0} ms${
        hasBoltzWarn ? ` · Boltz-2 Stage B skipped: ${report.boltz2_error}` : ''
      }`;

      $c.renderBatchResultsTable();
      $c.tab5AffinityPanel.setBatchReport(report);
    },
    setSelectedBatchLigandId(ligandId) {
      $c.selectedBatchLigandId = ligandId ?? null;
      $c.renderBatchResultsTable();
    },
    setBatchScreeningMode(mode) {
      $c.applyBatchScreeningMode(mode);
    },
    getBatchScreeningMode() {
      return $c.batchScreeningMode;
    },
    setDockWorkflowMode(mode) {
      $c.applyDockWorkflowMode(mode);
    },
    getDockWorkflowMode() {
      return $c.dockWorkflowMode;
    },
    openGridBoxEditor() {
      if ($c.gridboxCoordsDetails) {
        $c.gridboxCoordsDetails.open = true;
      }
    },
    setMultiProteinTargetBoxes(boxMap, opts = {}) {
      const updatedId = opts?.updatedComplexId ?? null;
      const next = new Map();
      const entries =
        boxMap instanceof Map
          ? Array.from(boxMap.entries())
          : boxMap && typeof boxMap === 'object'
            ? Object.entries(boxMap)
            : [];
      for (const [k, v] of entries) {
        if (!k || !v) continue;
        next.set(k, v);
        if (v.box_mode && (updatedId === k || !$c.multiTargetBoxModes.has(k))) {
          $c.multiTargetBoxModes.set(k, v.box_mode);
        }
      }
      $c.multiTargetBoxSummaryMap = next;
      $c.renderMultiTargetsTable();
      $c.campaignWizard?.onGridBoxUpdated?.(updatedId);
    },
    getMultiProteinSelection() {
      return $c.getMultiProteinTargetsSelection();
    },
    addMultiProteinTarget(complexId) {
      const cid = String(complexId || '').trim();
      if (!cid || !$c.complexInventoryState.some((c) => c.id === cid)) return;
      $c.dismissedMultiTargetIds.delete(cid);
      $c.knownComplexTargetIds.add(cid);
      $c.multiPoolTargetIds.add(cid);
      $c.multiSelectedTargetIds.add(cid);
      if (!$c.multiTargetBoxModes.has(cid)) {
        const saved = $c.multiTargetBoxSummaryMap.get(cid);
        $c.multiTargetBoxModes.set(cid, saved?.box_mode || 'auto');
      }
      $c.renderMultiTargetsTable();
      $c.campaignWizard?.refresh?.();
    },
    clearMultiProteinTargets() {
      for (const id of $c.multiPoolTargetIds) {
        $c.dismissedMultiTargetIds.add(id);
      }
      $c.multiPoolTargetIds.clear();
      $c.multiSelectedTargetIds.clear();
      $c.multiTargetLigandOverrides.clear();
      $c.activeMultiLigandPickerComplexId = null;
      $c.renderMultiTargetsTable();
      $c.renderMultiTargetLigandPicker();
      $c.campaignWizard?.refresh?.();
    },
    openBatchWizard(step = 1) {
      $c.applyDockWorkflowMode('batch');
      $c.applyBatchScreeningMode('multi');
      $c.campaignWizard?.openWizard(step);
    },
    openEnsembleMatrixMode() {
      $c.applyDockWorkflowMode('batch');
      $c.applyBatchScreeningMode('multi');
    },
    closeBatchWizard() {
      $c.campaignWizard?.closeWizard();
    },
    isBatchWizardOpen() {
      return Boolean($c.campaignWizard?.isWizardOpen?.());
    },
    getCampaignSpec(opts) {
      return $c.campaignWizard?.buildCampaignSpec?.(opts) ?? null;
    },
    loadCampaignSpec(spec) {
      $c.campaignWizard?.loadCampaignSpec?.(spec);
    },
    notifyLigandsImported(info = {}) {
      $c.campaignWizard?.handleLigandsImported?.({
        ...info,
        dockWorkflowMode: $c.dockWorkflowMode,
      });
    },
    setInspectorWidth(widthPx) {
      return $c.applyInspectorWidth(widthPx, { persist: true, notify: true });
    },
    getInspectorWidth() {
      return $c.currentInspectorWidth;
    },
    setMultiProteinBusy(busy) {
      $c.multiBatchBusy = Boolean(busy);
      if ($c.multiBatchBusy) {
        $c.batchStatusBadge.textContent = 'Matrix...';
        $c.batchStatusBadge.className = 'kite-badge warn';
      }
      $c.updateMultiBatchActionButtons();
    },
    setMultiProteinProgress(evt) {
      if (!evt) return;
      const totalPairs = Math.max(1, Number(evt.total_pairs || 1));
      const completedPairs = Number(evt.completed_pairs || 0);
      const failedPairs = Number(evt.failed_pairs || 0);
      const pct = Math.min(100, Math.round(((completedPairs + failedPairs) / totalPairs) * 100));
      if ($c.multiProgressFill) $c.multiProgressFill.style.width = `${pct}%`;

      const status = String(evt.status || 'running');
      const curTarget = evt.current_complex_id || '';
      const curLig = evt.current_ligand_name || evt.current_ligand_id || '';
      if (status === 'completed') {
        $c.batchStatusBadge.textContent = `Matrix ${completedPairs}/${totalPairs}`;
        $c.batchStatusBadge.className = 'kite-badge ok';
      } else if (status === 'cancelled') {
        $c.batchStatusBadge.textContent = 'Cancelled';
        $c.batchStatusBadge.className = 'kite-badge warn';
      } else if (status === 'failed') {
        $c.batchStatusBadge.textContent = 'Failed';
        $c.batchStatusBadge.className = 'kite-badge err';
      } else {
        $c.batchStatusBadge.textContent = `${completedPairs}/${totalPairs} pairs`;
        $c.batchStatusBadge.className = 'kite-badge accent';
      }
      if ($c.multiStatusText) {
        const targetPos = `${Number(evt.completed_targets || 0)}/${Number(evt.total_targets || 0)} proteins`;
        $c.multiStatusText.textContent = `${status.toUpperCase()} · ${targetPos} · ${completedPairs}/${totalPairs} pairs${
          failedPairs > 0 ? ` (${failedPairs} failed)` : ''
        }${curTarget ? ` · ${curTarget}` : ''}${curLig ? ` / ${curLig}` : ''}`;
      }
    },
    setCampaignBundleStatus({ text = '', bundleDir = '', busy = false, kind = '' } = {}) {
      if ($c.btnExportMultiBundle) {
        $c.btnExportMultiBundle.disabled = Boolean(busy) || !$c.currentMultiProteinReport;
        $c.btnExportMultiBundle.textContent = busy ? 'Exporting...' : 'Output Folder…';
      }
      if (!$c.multiBundleStatusBar) return;
      if (!text && !bundleDir) {
        $c.multiBundleStatusBar.style.display = 'none';
        $c.lastCampaignBundleDir = '';
        return;
      }
      $c.multiBundleStatusBar.style.display = 'flex';
      $c.multiBundleStatusBar.className = `kite-bundle-status-bar${kind ? ` ${kind}` : ''}`;
      if ($c.multiBundleStatusText) $c.multiBundleStatusText.textContent = text;
      $c.lastCampaignBundleDir = String(bundleDir || '');
      if ($c.btnMultiOpenBundleDir) {
        $c.btnMultiOpenBundleDir.style.display = $c.lastCampaignBundleDir ? '' : 'none';
      }
    },
    getCampaignOutputConfig: () => $c.campaignWizard?.getOutputConfig?.() || null,
    setMultiProteinReport(report, activeCellKey = null) {
      if (!report) {
        $c.currentMultiProteinReport = null;
        $c.selectedMultiCellKey = null;
        if ($c.multiProgressFill) $c.multiProgressFill.style.width = '0%';
        if ($c.multiStatusText) {
          $c.multiStatusText.textContent =
            'Select target proteins and ligands to screen each protein in its own pocket.';
        }
        $c.renderMultiMatrixTable();
        return;
      }
      $c.currentMultiProteinReport = report;
      $c.selectedMultiCellKey = activeCellKey ?? $c.selectedMultiCellKey;
      const totalPairs = Math.max(1, Number(report.total_pairs || 1));
      const completedPairs = Number(report.completed_pairs || 0);
      const failedPairs = Number(report.failed_pairs || 0);
      const pct = Math.min(100, Math.round(((completedPairs + failedPairs) / totalPairs) * 100));
      if ($c.multiProgressFill) $c.multiProgressFill.style.width = `${pct}%`;

      const status = String(report.status || 'completed');
      $c.batchStatusBadge.textContent =
        status === 'cancelled'
          ? 'Cancelled'
          : status === 'failed'
            ? 'Failed'
            : `${report.completed_targets || 0}×${report.total_ligands || 0} matrix`;
      $c.batchStatusBadge.className = `kite-badge ${
        status === 'cancelled' ? 'warn' : status === 'failed' ? 'err' : 'ok'
      }`;
      if ($c.multiStatusText) {
        $c.multiStatusText.textContent = `${report.engine_mode || 'kite-apex'} · ${
          report.completed_targets || 0
        }/${report.total_targets || 0} proteins · ${completedPairs}/${totalPairs} pairs${
          failedPairs > 0 ? ` (${failedPairs} failed)` : ''
        } · ${report.elapsed_ms ?? 0} ms`;
      }
      $c.renderMultiMatrixTable();
    },
    setSelectedPreset(presetId) {
      $c.syncPresetButtons(presetId);
    },
    setReceptorPrep(report) {
      if (!report) return;
      const statusBadge = $c.mount.querySelector('#prep-status-badge');
      const callout = $c.mount.querySelector('#prep-callout');
      const metals = Array.isArray(report.metal_cofactors) ? report.metal_cofactors : [];
      const warnings = Array.isArray(report.warnings) ? report.warnings : [];
      const hetDecisions = Array.isArray(report.het_group_decisions)
        ? report.het_group_decisions
        : [];
      const strippedBufAtoms = Number(report.stripped_buffer_atoms || 0);

      $c.mount.querySelector('#prep-protein-atoms').textContent = Number(report.protein_atoms || 0).toLocaleString('en-US');
      $c.mount.querySelector('#prep-ligand-atoms').textContent = Number(report.ligand_atoms || 0).toLocaleString('en-US');
      $c.activeReceptorHasCrystalLigand = Number(report.ligand_atoms || 0) > 0;
      $c.syncDockLigandSelector();
      $c.syncRedockingDisplay();
      $c.mount.querySelector('#prep-water-count').textContent = `${Number(report.water_count || 0)} HOH`;
      $c.mount.querySelector('#prep-metals').textContent = metals.length ? metals.join(', ') : 'None detected';

      const hasOtherHet = hetDecisions.some((d) => d.role === 'other_hetatm' || d.role === 'unsupported_metal');
      const hasMetalOrWarning =
        metals.length > 0 ||
        hasOtherHet ||
        warnings.some((w) => /metal|cofactor|warn|missing|preserve|unsupported|non-buffer/i.test(String(w)));

      if (metals.length > 0) {
        statusBadge.textContent = `Cofactor (${metals.length})`;
        statusBadge.className = 'kite-badge warn';
        callout.className = 'kite-callout warn';
      } else if (hasMetalOrWarning) {
        statusBadge.textContent = 'Check Prep';
        statusBadge.className = 'kite-badge warn';
        callout.className = 'kite-callout warn';
      } else if (strippedBufAtoms > 0) {
        statusBadge.textContent = 'Buffers Flagged';
        statusBadge.className = 'kite-badge';
        callout.className = 'kite-callout';
      } else {
        statusBadge.textContent = 'Clean Receptor';
        statusBadge.className = 'kite-badge ok';
        callout.className = 'kite-callout ok';
      }

      if ($c.prepCompactSummaryEl) {
        const pAtoms = Number(report.protein_atoms || 0).toLocaleString('en-US');
        const lAtoms = Number(report.ligand_atoms || 0).toLocaleString('en-US');
        const hoh = Number(report.water_count || 0);
        const metalPart = metals.length ? ` · ${metals.join(', ')}` : '';
        $c.prepCompactSummaryEl.textContent = `${pAtoms} protein atoms · ${lAtoms} lig · ${hoh} HOH${metalPart}`;
      }
      const needsPrepAttention = hasMetalOrWarning || strippedBufAtoms > 0 || warnings.length > 0;
      if (needsPrepAttention) {
        $c.setPrepCollapsed(false);
      } else if (!$c.userPinnedPrepExpanded) {
        $c.setPrepCollapsed(true);
      }

      if (warnings.length > 0) {
        callout.innerHTML = `<ul>${warnings.map((w) => `<li>${$c.escapeHtml(w)}</li>`).join('')}</ul>`;
      } else {
        callout.textContent = 'No metal or organic cofactors detected; receptor ready for docking.';
      }

      if ($c.prepHetDecisionsEl) {
        const nonWaterDecisions = hetDecisions.filter((d) => d.role !== 'water');
        if (nonWaterDecisions.length > 0) {
          const roleLabels = {
            cofactor: 'Cofactor',
            metal: 'Metal',
            unsupported_metal: 'Unsupported Metal',
            bound_ligand: 'Bound Ligand',
            other_hetatm: 'Other HETATM',
            solvent_buffer: 'Solvent / Buffer',
          };
          const actionStyles = {
            retained: 'background:#dcfce7;color:#15803d;border:1px solid #86efac;',
            removed: 'background:#f1f5f9;color:#475569;border:1px solid #cbd5e1;',
            extracted_as_ligand: 'background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;',
            partially_retained: 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;',
          };
          $c.prepHetDecisionsEl.style.display = 'block';
          $c.prepHetDecisionsEl.innerHTML = `
            <div style="font-size:10px;font-weight:700;color:#334155;margin-bottom:4px;">HETATM GROUP DECISIONS (PRE-RUN)</div>
            <div style="display:flex;flex-direction:column;gap:3px;max-height:140px;overflow-y:auto;">
              ${nonWaterDecisions
                .map((d) => {
                  const idLabel = `${d.res_name} ${d.chain}:${d.res_seq}${d.ins_code || ''}`;
                  const rLabel = roleLabels[d.role] || d.role;
                  const aStyle = actionStyles[d.action] || actionStyles.removed;
                  return `<div class="kite-het-decision-row" data-het-role="${$c.escapeHtml(d.role)}" data-het-action="${$c.escapeHtml(d.action)}" style="display:flex;flex-direction:column;gap:1px;padding:4px 6px;border:1px solid #e2e8f0;border-radius:5px;background:#fff;font-size:10px;">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:4px;flex-wrap:wrap;">
                      <strong style="font-family:ui-monospace,Consolas,monospace;color:#0f172a;">${$c.escapeHtml(idLabel)} (${Number(d.atom_count || 0)} atoms)</strong>
                      <span style="display:inline-flex;gap:4px;align-items:center;">
                        <span style="color:#64748b;">${$c.escapeHtml(rLabel)}</span>
                        <span style="font-size:9.5px;font-weight:700;padding:0 5px;border-radius:4px;${aStyle}">${$c.escapeHtml(d.action)}</span>
                      </span>
                    </div>
                    <div style="color:#475569;line-height:1.3;">${$c.escapeHtml(d.reason || '')}</div>
                  </div>`;
                })
                .join('')}
            </div>`;
        } else {
          $c.prepHetDecisionsEl.style.display = 'none';
          $c.prepHetDecisionsEl.innerHTML = '';
        }
      }

      if ($c.prepChemicalAuditEl) {
        const audit = report.chemical_audit && typeof report.chemical_audit === 'object'
          ? report.chemical_audit
          : null;
        if (audit && Number(audit.heavy_atoms || 0) > 0) {
          const auditWarnings = Array.isArray(audit.warnings) ? audit.warnings : [];
          const warnCount = auditWarnings.filter((w) => w.severity === 'warn').length;
          const groups = Array.isArray(audit.detected_functional_groups)
            ? audit.detected_functional_groups
            : [];
          const protoTag = String(
            audit.prep_protocol_version || report.prep_protocol_version || 'prep-v2-chemgraph'
          );
          const badgeStyle =
            warnCount > 0
              ? 'background:#fef3c7;color:#92400e;border:1px solid #fcd34d;'
              : 'background:#dcfce7;color:#15803d;border:1px solid #86efac;';
          const netFc = Number.isFinite(Number(audit.net_formal_charge))
            ? Number(audit.net_formal_charge)
            : 0;
          const netQ = Number.isFinite(Number(audit.net_partial_charge))
            ? Number(audit.net_partial_charge)
            : 0;
          const polarH = Number(audit.polar_h_count || 0);
          const ad4Counts =
            audit.ad4_type_counts && typeof audit.ad4_type_counts === 'object'
              ? Object.entries(audit.ad4_type_counts)
              : [];
          const atomRows = Array.isArray(audit.atom_inspector) ? audit.atom_inspector : [];
          const changedAtomCount = atomRows.filter((r) => Boolean(r.changed)).length;
          const userOverrideCount = Number(audit.user_override_count || 0);
          $c.latestPrepProtocolVersion = protoTag;
          $c.latestPrepUserOverrideCount = userOverrideCount;
          const prevDrawerOpen = Boolean(
            $c.prepChemicalAuditEl.querySelector?.('#prep-atom-inspector-drawer')?.open
          );
          const fcStr = netFc > 0 ? `+${netFc}` : String(netFc);
          const fcPillStyle =
            netFc > 0
              ? 'background:#dbeafe;color:#1d4ed8;border:1px solid #93c5fd;'
              : netFc < 0
                ? 'background:#fce7f3;color:#be185d;border:1px solid #f9a8d4;'
                : 'background:#f1f5f9;color:#334155;border:1px solid #cbd5e1;';
          const chargeModelLabel =
            audit.charge_model === 'gasteiger_marsili_peoe_6iter'
              ? 'Gasteiger-Marsili PEOE'
              : audit.charge_model === 'zero_charges'
                ? 'Zero Charges'
                : String(audit.charge_model || 'Partial Charges');
          const renderInspectorRows = (filterMode = 'all') => {
            const filtered = atomRows.filter((row) => {
              if (filterMode === 'changed') {
                return Boolean(row.changed || row.user_overridden);
              }
              if (filterMode === 'charged') {
                return Number(row.formal_charge || 0) !== 0 || Math.abs(Number(row.partial_charge || 0)) >= 0.2;
              }
              if (filterMode === 'polar') {
                return Number(row.polar_h_count || 0) > 0 || Number(row.formal_charge || 0) !== 0 || ['N', 'NA', 'OA', 'SA'].includes(String(row.ad4_type || ''));
              }
              return true;
            });
            if (filtered.length === 0) {
              return '<tr><td colspan="6" style="padding:6px;text-align:center;color:#64748b;">No matching atoms for this filter.</td></tr>';
            }
            return filtered
              .map((row) => {
                const aIdx = Number(row.atom_index || 0);
                const fc = Number(row.formal_charge || 0);
                const bFc = Number(row.before_formal_charge ?? fc);
                const q = Number(row.partial_charge || 0);
                const hd = Number(row.polar_h_count || 0);
                const bHd = Number(row.before_polar_h_count ?? hd);
                const qh = Number(row.polar_h_charge || 0);
                const fcTxt = fc > 0 ? `+${fc}` : fc < 0 ? String(fc) : '0';
                const bFcTxt = bFc > 0 ? `+${bFc}` : bFc < 0 ? String(bFc) : '0';
                const fcClr = fc > 0 ? '#1d4ed8' : fc < 0 ? '#be185d' : '#64748b';
                const fcDiffHtml =
                  fc !== bFc
                    ? `<span style="color:#94a3b8;font-weight:500;">${bFcTxt}&rarr;</span><span style="color:${fcClr};">${fcTxt}</span>`
                    : `<span style="color:${fcClr};">${fcTxt}</span>`;
                const qTxt = `${q >= 0 ? '+' : ''}${q.toFixed(3)}`;
                const hdBase = hd > 0 ? `${hd} (${qh >= 0 ? '+' : ''}${qh.toFixed(2)})` : '—';
                const hdTxt = hd !== bHd ? `${bHd}&rarr;${hdBase}` : hdBase;
                const adType = String(row.ad4_type || '');
                const bAdType = String(row.before_ad4_type || adType);
                const adHtml =
                  bAdType && bAdType !== adType
                    ? `<span style="color:#94a3b8;">${$c.escapeHtml(bAdType)}&rarr;</span><span style="padding:0 4px;border-radius:3px;background:#eef2ff;color:#3730a3;font-weight:700;">${$c.escapeHtml(adType)}</span>`
                    : `<span style="padding:0 4px;border-radius:3px;background:#eef2ff;color:#3730a3;font-weight:700;">${$c.escapeHtml(adType)}</span>`;
                const roles = Array.isArray(row.role_tags) && row.role_tags.length > 0 ? row.role_tags.join(', ') : '—';
                const isOverridden = Boolean(row.user_overridden);
                const isChanged = Boolean(row.changed || isOverridden);
                const rowBg = isOverridden ? '#fffbeb' : isChanged ? '#f0f9ff' : 'transparent';
                const canOverride = ['N', 'O', 'S', 'P', 'C'].includes(String(row.elem || '').toUpperCase());
                const ovBtns = canOverride
                  ? `<span class="kite-fc-ov-group" style="display:inline-flex;gap:2px;margin-left:3px;">${[-1, 0, 1]
                      .map((v) => {
                        const active = isOverridden && fc === v;
                        const lbl = v > 0 ? '+1' : String(v);
                        return `<button type="button" data-prep-fc-atom="${aIdx}" data-prep-fc-val="${v}" title="Override atom ${$c.escapeHtml(row.atom_name || '')} formal charge to ${lbl} (click active to revert)" style="font-size:8.5px;line-height:1.1;padding:1px 3px;border-radius:3px;border:1px solid ${active ? '#2563eb' : '#cbd5e1'};background:${active ? '#dbeafe' : '#ffffff'};color:${active ? '#1d4ed8' : '#475569'};cursor:pointer;font-weight:${active ? '700' : '500'};">${lbl}</button>`;
                      })
                      .join('')}</span>`
                  : '';
                return `<tr class="kite-prep-atom-row${isChanged ? ' is-changed' : ''}${isOverridden ? ' is-overridden' : ''}" data-atom-index="${aIdx}" style="border-top:1px solid #e2e8f0;background:${rowBg};">
                  <td style="padding:3px 4px;font-family:ui-monospace,Consolas,monospace;font-weight:600;color:#0f172a;">${$c.escapeHtml(row.atom_name || row.elem || '')}</td>
                  <td style="padding:3px 4px;font-family:ui-monospace,Consolas,monospace;">${adHtml}</td>
                  <td style="padding:3px 4px;text-align:right;font-family:ui-monospace,Consolas,monospace;font-weight:700;white-space:nowrap;">${fcDiffHtml}${ovBtns}</td>
                  <td style="padding:3px 4px;text-align:right;font-family:ui-monospace,Consolas,monospace;color:#334155;">${qTxt}</td>
                  <td style="padding:3px 4px;text-align:right;font-family:ui-monospace,Consolas,monospace;color:#475569;">${hdTxt}</td>
                  <td style="padding:3px 4px;color:#475569;">${$c.escapeHtml(roles)}</td>
                </tr>`;
              })
              .join('');
          };

          $c.prepChemicalAuditEl.style.display = 'block';
          $c.prepChemicalAuditEl.dataset.auditWarnings = String(warnCount);
          const scopeState = $c.computeBenchmarkScopeState();
          const scopeBg = scopeState.inScope ? '#eff6ff' : '#fffbeb';
          const scopeBorder = scopeState.inScope ? '#bfdbfe' : '#fcd34d';
          const scopeColor = scopeState.inScope ? '#1d4ed8' : '#92400e';
          const scopeLabel = scopeState.inScope
            ? 'Astex85 · Vina 1.2.7: 76.5% Top-1 · 98.8% PB-Valid'
            : 'Custom protocol (outside Astex85 Vina 1.2.7 / pH 7.4 scope)';
          const scopeTitle = scopeState.inScope
            ? 'Protocol-scoped benchmark: AutoDock Vina v1.2.7 + prep-v2-chemgraph on Astex85 (85 complexes × 3 seeds, exh=8, pad=4 Å, pH 7.4): 76.5% Top-1 ≤ 2.0 Å (+3.2 pp vs v0.3.24), 93.3% Top-5, 98.8% PB-Valid (84/84 completed, 1 fail-closed VO4 kept in denominator).'
            : `Current protocol deviates from the Astex85 benchmark scope (${scopeState.reasons.join(', ')}).`;
          $c.prepChemicalAuditEl.innerHTML = `
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;margin-bottom:4px;flex-wrap:wrap;">
              <span style="font-size:10px;font-weight:700;color:#334155;">LIGAND CHEMICAL AUDIT (PRE-RUN)</span>
              <span style="font-size:9.5px;font-weight:700;padding:1px 6px;border-radius:4px;${badgeStyle}">
                ${warnCount > 0 ? `${warnCount} warning${warnCount > 1 ? 's' : ''}` : 'No warnings'} · ${$c.escapeHtml(protoTag)}
              </span>
            </div>
            <div id="prep-audit-external-target-note" style="display:none;margin-bottom:5px;padding:4px 6px;border-radius:5px;background:#eff6ff;border:1px solid #bfdbfe;color:#1e40af;font-size:9.5px;line-height:1.35;"></div>
            <div style="display:flex;gap:4px;flex-wrap:wrap;margin-bottom:4px;">
              <span id="prep-audit-net-charge-pill" style="font-size:9.5px;font-weight:700;padding:1px 6px;border-radius:4px;${fcPillStyle}">Net ${fcStr} (q=${netQ >= 0 ? '+' : ''}${netQ.toFixed(2)}e)</span>
              <span style="font-size:9.5px;padding:1px 6px;border-radius:4px;background:#f8fafc;border:1px solid #cbd5e1;color:#334155;">${polarH} polar HD</span>
              <span style="font-size:9.5px;padding:1px 6px;border-radius:4px;background:#f8fafc;border:1px solid #cbd5e1;color:#475569;">${$c.escapeHtml(chargeModelLabel)}</span>
              <span id="prep-audit-benchmark-pill" data-benchmark-scope="${scopeState.inScope ? 'in_scope' : 'out_of_scope'}" title="${$c.escapeHtml(scopeTitle)}" style="font-size:9.5px;font-weight:600;padding:1px 6px;border-radius:4px;background:${scopeBg};border:1px solid ${scopeBorder};color:${scopeColor};">${$c.escapeHtml(scopeLabel)}</span>
            </div>
            <div style="font-size:10px;color:#475569;margin-bottom:4px;line-height:1.35;">
              ${Number(audit.heavy_atoms || 0)} heavy · ${Number(audit.explicit_h_atoms || 0)} explicit H · ${Number(audit.aromatic_rings || 0)} arom. ring${Number(audit.aromatic_rings || 0) === 1 ? '' : 's'} · ${Number(audit.connected_components || 1)} fragment${Number(audit.connected_components || 1) === 1 ? '' : 's'}${Number(audit.chiral_center_count || 0) > 0 ? ` · ${Number(audit.chiral_center_count)} stereo center${Number(audit.chiral_center_count) === 1 ? '' : 's'}` : ''}
              ${ad4Counts.length ? `<div style="margin-top:3px;font-family:ui-monospace,Consolas,monospace;font-size:9.5px;color:#475569;">AD4: ${ad4Counts.map(([k, v]) => `${$c.escapeHtml(k)}×${Number(v)}`).join(' · ')}</div>` : ''}
              ${groups.length ? `<div style="margin-top:3px;display:flex;gap:3px;flex-wrap:wrap;">${groups.map((g) => `<span style="padding:0 5px;border-radius:4px;background:#f1f5f9;border:1px solid #cbd5e1;color:#334155;font-size:9.5px;">${$c.escapeHtml(g)}</span>`).join('')}</div>` : ''}
            </div>
            ${
              auditWarnings.length > 0
                ? `<div style="display:flex;flex-direction:column;gap:3px;max-height:140px;overflow-y:auto;">
                    ${auditWarnings
                      .map((w) => {
                        const isWarn = w.severity === 'warn';
                        const rowBg = isWarn ? '#fffbeb' : '#f8fafc';
                        const rowBorder = isWarn ? '#fde68a' : '#e2e8f0';
                        const tagColor = isWarn ? '#92400e' : '#334155';
                        return `<div class="kite-chem-audit-row" data-audit-code="${$c.escapeHtml(w.code || '')}" data-audit-severity="${$c.escapeHtml(w.severity || 'info')}" style="padding:4px 6px;border:1px solid ${rowBorder};border-radius:5px;background:${rowBg};font-size:10px;line-height:1.35;color:#1e293b;">
                          <strong style="color:${tagColor};font-family:ui-monospace,Consolas,monospace;font-size:9.5px;">[${$c.escapeHtml(w.code || 'audit')}]</strong> ${$c.escapeHtml(w.message || '')}
                        </div>`;
                      })
                      .join('')}
                  </div>`
                : '<div style="font-size:10px;color:#15803d;">No chemical preparation anomalies flagged.</div>'
            }
            ${
              atomRows.length > 0
                ? `<details id="prep-atom-inspector-drawer"${prevDrawerOpen ? ' open' : ''} style="margin-top:6px;border:1px solid #dbe4f0;border-radius:6px;background:#ffffff;">
                    <summary style="cursor:pointer;padding:4px 7px;font-size:10px;font-weight:700;color:#1e3a8a;user-select:none;">
                      Chemical Prep Inspector — ${atomRows.length} Atoms${changedAtomCount > 0 ? ` · ${changedAtomCount} Changed` : ''}${userOverrideCount > 0 ? ` · ${userOverrideCount} Overridden` : ''}
                    </summary>
                    <div style="padding:5px 6px 6px;border-top:1px solid #e2e8f0;">
                      <div style="display:flex;gap:4px;margin-bottom:5px;flex-wrap:wrap;align-items:center;">
                        <button type="button" class="kite-btn xs primary" data-prep-atom-filter="all">All (${atomRows.length})</button>
                        <button type="button" class="kite-btn xs" data-prep-atom-filter="changed">Changed (${changedAtomCount})</button>
                        <button type="button" class="kite-btn xs" data-prep-atom-filter="polar">Polar / H-Bond</button>
                        <button type="button" class="kite-btn xs" data-prep-atom-filter="charged">Ionized / |q|≥0.2</button>
                        ${userOverrideCount > 0 || Object.keys($c.prepAtomChargeOverrides).length > 0 ? '<button type="button" id="btn-prep-reset-overrides" class="kite-btn xs" style="margin-left:auto;color:#b45309;border-color:#fcd34d;background:#fffbeb;">Reset Overrides</button>' : ''}
                      </div>
                      <div style="max-height:180px;overflow-y:auto;border:1px solid #e2e8f0;border-radius:5px;">
                        <table style="width:100%;border-collapse:collapse;font-size:9.5px;">
                          <thead>
                            <tr style="background:#f8fafc;color:#475569;text-align:left;">
                              <th style="padding:3px 4px;">Atom</th>
                              <th style="padding:3px 4px;">AD4</th>
                              <th style="padding:3px 4px;text-align:right;">FC (Override)</th>
                              <th style="padding:3px 4px;text-align:right;">q (e)</th>
                              <th style="padding:3px 4px;text-align:right;">HD (qH)</th>
                              <th style="padding:3px 4px;">Roles</th>
                            </tr>
                          </thead>
                          <tbody id="prep-atom-inspector-tbody">${renderInspectorRows('all')}</tbody>
                        </table>
                      </div>
                    </div>
                  </details>`
                : ''
            }`;

          const inspectorTbody = $c.prepChemicalAuditEl.querySelector('#prep-atom-inspector-tbody');
          const bindOverrideButtons = () => {
            if (!inspectorTbody) return;
            inspectorTbody.querySelectorAll('[data-prep-fc-atom]').forEach((ovBtn) => {
              ovBtn.addEventListener('click', (ev) => {
                ev.stopPropagation?.();
                const aKey = String(ovBtn.getAttribute('data-prep-fc-atom') ?? '');
                const val = Number(ovBtn.getAttribute('data-prep-fc-val'));
                if (!aKey || !Number.isInteger(val)) return;
                if (Object.prototype.hasOwnProperty.call($c.prepAtomChargeOverrides, aKey) && $c.prepAtomChargeOverrides[aKey] === val) {
                  delete $c.prepAtomChargeOverrides[aKey];
                } else {
                  $c.prepAtomChargeOverrides[aKey] = val;
                }
                $c.refreshPrepBenchmarkScopePill();
                $c.onPrepConfigChange?.($c.readPrepConfig());
              });
            });
          };
          if (inspectorTbody && atomRows.length > 0) {
            bindOverrideButtons();
            const filterBtns = Array.from(
              $c.prepChemicalAuditEl.querySelectorAll('[data-prep-atom-filter]')
            );
            for (const btn of filterBtns) {
              btn.addEventListener('click', () => {
                const mode = btn.getAttribute('data-prep-atom-filter') || 'all';
                for (const b of filterBtns) {
                  b.classList.toggle('primary', b === btn);
                }
                inspectorTbody.innerHTML = renderInspectorRows(mode);
                bindOverrideButtons();
              });
            }
          }
          const btnResetOv = $c.prepChemicalAuditEl.querySelector('#btn-prep-reset-overrides');
          btnResetOv?.addEventListener('click', () => {
            $c.prepAtomChargeOverrides = {};
            $c.refreshPrepBenchmarkScopePill();
            $c.onPrepConfigChange?.($c.readPrepConfig());
          });
          $c.refreshLigandAuditTargetNote();
        } else {
          $c.prepChemicalAuditEl.style.display = 'none';
          $c.prepChemicalAuditEl.innerHTML = '';
          delete $c.prepChemicalAuditEl.dataset.auditWarnings;
        }
      }

      if ($c.prepSummaryMeta) {
        const retainedW =
          report.retained_waters !== undefined ? report.retained_waters : 0;
        const retainedCofs = Array.isArray(report.retained_cofactors)
          ? report.retained_cofactors
          : [];
        const flexList = Array.isArray(report.flexible_residues) ? report.flexible_residues : [];
        const flexStr = flexList.length ? flexList.join(', ') : 'none';
        const rotBonds =
          report.ligand_rotatable_bonds !== undefined ? report.ligand_rotatable_bonds : 0;
        const cofPart = retainedCofs.length ? ` · Retained cofactors: ${retainedCofs.join(', ')}` : '';
        const bufPart = strippedBufAtoms > 0 ? ` · Buffers stripped: ${strippedBufAtoms} atoms` : '';
        $c.prepSummaryMeta.textContent = `Waters kept: ${retainedW}${cofPart}${bufPart} · Flex res: ${flexStr} · Rot. bonds: ${rotBonds}`;
      }
    },
    showStereoConfirmPrompt(message, { onConfirm, onCancel } = {}) {
      if (!$c.dockStereoConfirmBox) return;
      $c.dockStereoConfirmBox.style.display = 'block';
      $c.dockStereoConfirmBox.dataset.stereoState = 'pending';
      $c.dockStereoConfirmBox.innerHTML = `
        <div style="font-weight:700;margin-bottom:4px;">Stereo-Defining Explicit H Guard (Blocked Before Docking)</div>
        <div style="font-size:10.5px;line-height:1.4;margin-bottom:6px;">${$c.escapeHtml(message)}</div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          <button type="button" id="btn-stereo-guard-cancel" class="kite-btn sm">Cancel (Keep Safe)</button>
          <button type="button" id="btn-stereo-guard-confirm" class="kite-btn sm primary">Confirm Lossy Stereo-H Strip &amp; Run</button>
        </div>
      `;
      let handled = false;
      const cancelBtn = $c.dockStereoConfirmBox.querySelector('#btn-stereo-guard-cancel');
      const confirmBtn = $c.dockStereoConfirmBox.querySelector('#btn-stereo-guard-confirm');
      cancelBtn?.addEventListener('click', () => {
        if (handled) return;
        handled = true;
        if (cancelBtn) cancelBtn.disabled = true;
        if (confirmBtn) confirmBtn.disabled = true;
        $c.dockStereoConfirmBox.style.display = 'none';
        $c.dockStereoConfirmBox.dataset.stereoState = '';
        $c.dockStereoConfirmBox.innerHTML = '';
        onCancel?.();
      });
      confirmBtn?.addEventListener('click', () => {
        if (handled) return;
        handled = true;
        if (cancelBtn) cancelBtn.disabled = true;
        if (confirmBtn) confirmBtn.disabled = true;
        $c.dockStereoConfirmBox.style.display = 'none';
        $c.dockStereoConfirmBox.dataset.stereoState = '';
        $c.dockStereoConfirmBox.innerHTML = '';
        onConfirm?.();
      });
    },
    showStereoInvalidatedNotice(reason = '') {
      if (!$c.dockStereoConfirmBox) return;
      const detail = String(reason || 'Docking settings changed').trim();
      $c.dockStereoConfirmBox.style.display = 'block';
      $c.dockStereoConfirmBox.dataset.stereoState = 'invalidated';
      $c.dockStereoConfirmBox.innerHTML = `
        <div style="font-weight:700;margin-bottom:3px;">Previous Stereo-H Warning Cleared</div>
        <div style="font-size:10.5px;line-height:1.4;margin-bottom:5px;">${$c.escapeHtml(detail)}. The prior confirmation was invalidated — click <strong>Run Docking</strong> again to validate the current setup.</div>
        <div><button type="button" id="btn-stereo-guard-dismiss" class="kite-btn sm">Dismiss</button></div>
      `;
      $c.dockStereoConfirmBox.querySelector('#btn-stereo-guard-dismiss')?.addEventListener('click', () => {
        $c.dockStereoConfirmBox.style.display = 'none';
        $c.dockStereoConfirmBox.dataset.stereoState = '';
        $c.dockStereoConfirmBox.innerHTML = '';
      });
    },
    clearStereoConfirmPrompt() {
      if (!$c.dockStereoConfirmBox) return;
      $c.dockStereoConfirmBox.style.display = 'none';
      $c.dockStereoConfirmBox.dataset.stereoState = '';
      $c.dockStereoConfirmBox.innerHTML = '';
    },
    getPrepConfig() {
      return $c.readPrepConfig();
    },
    setPrepConfig(prep) {
      $c.applyPrepConfig(prep);
    },
    getDockingConfig() {
      return $c.readDockingConfig();
    },
    setDockingConfig(cfg) {
      $c.applyDockingConfig(cfg);
    },
    getDockingSpec() {
      const resolveLiveBoxNum = (pair, stateVal) => {
        const raw = parseFloat(pair?.[1]?.value);
        if (Number.isFinite(raw) && Math.abs(raw - Number(stateVal)) > 0.101) {
          return raw;
        }
        return Number(stateVal);
      };
      const livePadRaw = parseFloat($c.paddingInput?.value);
      const livePad =
        Number.isFinite(livePadRaw) && Math.abs(livePadRaw - Number($c.gridBoxState.padding_angstrom)) > 0.101
          ? Math.max(0, Math.min(40, livePadRaw))
          : $c.gridBoxState.padding_angstrom;
      return {
        complex_id: $c.complexSelect.value,
        grid_box: {
          center: [
            resolveLiveBoxNum($c.gbControls.cx, $c.gridBoxState.center[0]),
            resolveLiveBoxNum($c.gbControls.cy, $c.gridBoxState.center[1]),
            resolveLiveBoxNum($c.gbControls.cz, $c.gridBoxState.center[2]),
          ],
          size: [
            Math.max(12, Math.min(200, resolveLiveBoxNum($c.gbControls.sx, $c.gridBoxState.size[0]))),
            Math.max(12, Math.min(200, resolveLiveBoxNum($c.gbControls.sy, $c.gridBoxState.size[1]))),
            Math.max(12, Math.min(200, resolveLiveBoxNum($c.gbControls.sz, $c.gridBoxState.size[2]))),
          ],
          padding_angstrom: livePad,
        },
        ...$c.readDockingConfig(),
      };
    },
    setCapabilities(caps) {
      this.setDockingCapabilities(caps);
    },
    setDockingCapabilities(caps) {
      $c.lastCapabilities = caps || null;
      if ($c.dockDiscoveredBinSelect) {
        const prev = $c.dockDiscoveredBinSelect.value || '';
        const bins = Array.isArray(caps?.discovered_binaries) ? caps.discovered_binaries : [];
        $c.dockDiscoveredBinSelect.innerHTML = [
          `<option value="">${
            caps?.resolved_kite_bin_path
              ? `Auto (${$c.escapeHtml(caps.resolved_kite_bin_path)})`
              : 'Auto-resolve default'
          }</option>`,
          ...bins.map(
            (b) =>
              `<option value="${$c.escapeHtml(b.path)}" ${
                b.path === prev ? 'selected' : ''
              }>${$c.escapeHtml(b.version || b.source || 'kite')} · ${$c.escapeHtml(b.path)}</option>`
          ),
        ].join('');
      }
      if (
        !$c.dockUserTouchedPipeline &&
        !caps?.resolved_kite_bin_path &&
        !$c.getEffectiveBinPath() &&
        caps?.resolved_vina_bin_path
      ) {
        $c.dockPipeline = 'vina';
      }
      if ($c.dockCapInfo) {
        if (!caps) {
          $c.dockCapInfo.textContent = 'Probing docking binaries...';
        } else {
          const cores = caps.detected_cpu_cores ?? '—';
          const ver = caps.binary_version || caps.builtin_engine_version || '';
          const calib = caps.calibration_available ? 'ready' : 'none';
          if (caps.resolved_kite_bin_path) {
            const pathText = `${ver ? `${ver} · ` : ''}${caps.resolved_kite_bin_path}`;
            const vinaNote = caps.vina_binary_version ? ` · Vina: ${caps.vina_binary_version}` : '';
            $c.dockCapInfo.textContent = `${pathText} · ${cores} CPUs · Calib: ${calib}${vinaNote}`;
          } else if (caps.resolved_vina_bin_path) {
            const vinaLabel = caps.vina_binary_version || 'AutoDock Vina';
            $c.dockCapInfo.textContent = `KITE CLI: not found (Browse or set KITE_BIN_PATH) · ${vinaLabel} · ${caps.resolved_vina_bin_path} · ${cores} CPUs`;
          } else {
            $c.dockCapInfo.textContent = `No KITE CLI or Vina binary detected · ${cores} CPUs · Calib: ${calib}`;
          }
        }
      }
      if (Array.isArray(caps?.managed_engines)) {
        $c.engineCatalog = caps.managed_engines;
      }
      $c.affinityPanel.renderCapabilitiesTiers($c.lastCapabilities, $c.lastDoctorReport);
      $c.tab5AffinityPanel.setCapabilities($c.lastCapabilities, $c.lastDoctorReport);
      $c.syncDockProfileAndPipeline();
    },
    setEngineCatalog(entries) {
      $c.engineCatalog = Array.isArray(entries) ? entries : [];
      $c.syncDockProfileAndPipeline();
    },
    setDoctorReport(report) {
      $c.lastDoctorReport = report || null;
      $c.affinityPanel.renderCapabilitiesTiers($c.lastCapabilities, $c.lastDoctorReport);
      $c.tab5AffinityPanel.setCapabilities($c.lastCapabilities, $c.lastDoctorReport);
    },
    setApexDiagnostic(title, text) {
      if (!$c.apexDiagDetails || !$c.apexDiagSummary || !$c.apexDiagOutput) return;
      $c.apexDiagDetails.style.display = 'block';
      $c.apexDiagDetails.open = true;
      $c.apexDiagSummary.textContent = title || 'CLI Diagnostics';
      $c.apexDiagOutput.textContent = text || '';
    },
    setApexScoreResult(report) {
      if (!$c.apexScoreResults || !$c.apexScoreBadge) return;
      if (!report) {
        $c.apexScoreBadge.textContent = 'Ready';
        $c.apexScoreBadge.className = 'kite-badge';
        $c.apexScoreResults.textContent = 'Run 3-CNN Score or 28-Ch Voxel Typing without re-docking.';
        return;
      }
      $c.lastApexScoreRawJson = report.raw_json || '';
      if ($c.diagActualJsonInput && $c.lastApexScoreRawJson) {
        $c.diagActualJsonInput.value = $c.lastApexScoreRawJson;
      }
      $c.apexScoreBadge.textContent = `${report.pose_count ?? report.poses?.length ?? 0} scored (${report.cnn_device || 'cpu'})`;
      $c.apexScoreBadge.className = 'kite-badge ok';
      const rows = (report.poses || [])
        .map((p) => {
          const models = p.model_scores
            ? Object.entries(p.model_scores)
                .map(([k, v]) => `${k.replace('crossdock_default2018_', 'cd_')}:${Number(v).toFixed(3)}`)
                .join(' ')
            : '';
          return `Pose #${p.pose_index + 1}: CNN ${Number(p.cnn_score).toFixed(4)} | pK ${Number(p.cnn_affinity_pk).toFixed(3)}${models ? ` | ${models}` : ''}`;
        })
        .join('\n');
      const fallbackNote = report.cuda_fallback_reason ? `\nCUDA fallback: ${report.cuda_fallback_reason}` : '';
      $c.apexScoreResults.innerHTML = `<pre class="kite-diag-box">${$c.escapeHtml(
        `${report.operation} (${report.receptor_typing})${fallbackNote}\n${rows}`
      )}</pre>`;
    },
    setApexTypeRawResult(report) {
      if (!$c.apexScoreResults || !$c.apexScoreBadge) return;
      if (!report) return;
      $c.apexScoreBadge.textContent = `${report.pose_count ?? 0} typed`;
      $c.apexScoreBadge.className = 'kite-badge accent';
      const summary = (report.poses || [])
        .map(
          (p) =>
            `Pose #${p.pose_index + 1}: ${p.ligand_atom_count} typed atoms @ [${(p.center || [])
              .map((v) => Number(v).toFixed(2))
              .join(', ')}]`
        )
        .join('\n');
      $c.apexScoreResults.innerHTML = `<pre class="kite-diag-box">${$c.escapeHtml(
        `Receptor typed atoms: ${report.receptor_atom_count ?? 0}\n${summary}`
      )}</pre>`;
    },
    setApexVerifyResult(report) {
      if (!$c.apexScoreResults || !$c.apexScoreBadge) return;
      if (!report) return;
      $c.apexScoreBadge.textContent = report.verified ? 'Parity Pass' : 'Parity Mismatch';
      $c.apexScoreBadge.className = `kite-badge ${report.verified ? 'ok' : 'err'}`;
      $c.apexScoreResults.innerHTML = `<pre class="kite-diag-box">${$c.escapeHtml(
        `verified: ${report.verified}\npose_count: ${report.pose_count ?? '—'}\nmax_score_diff: ${report.max_score_diff ?? '—'}\nmax_affinity_diff: ${report.max_affinity_diff ?? '—'}\n${report.message || ''}`
      )}</pre>`;
    },
    setGridBox(box) {
      $c.syncGridBoxInputs(box);
    },
    getGridBox() {
      return {
        center: [...$c.gridBoxState.center],
        size: [...$c.gridBoxState.size],
        padding_angstrom: $c.gridBoxState.padding_angstrom,
        visible: $c.gridBoxState.visible,
      };
    },
    setDockingBusy(busy) {
      $c.dockingBusy = Boolean(busy);
      const initialStage = $c.isWasmWeb ? 'Starting Pure-Rust Vina WASM worker...' : $c.dockInitialStageLabel($c.dockPipeline);
      $c.syncRunDockingButtonLabel();
      if ($c.btnCancelDocking) {
        $c.btnCancelDocking.style.display = busy && typeof $c.onCancelDocking === 'function' ? '' : 'none';
        $c.btnCancelDocking.disabled = false;
        $c.btnCancelDocking.textContent = 'Cancel';
      }
      const badgeEl = $c.mount.querySelector('#dock-engine-badge');
      if ($c.dockElapsedTimer) {
        clearInterval($c.dockElapsedTimer);
        $c.dockElapsedTimer = null;
      }
      if (busy) {
        badgeEl.textContent = '0% · Running';
        badgeEl.className = 'kite-badge warn';
        $c.dockStartWallMs = Date.now();
        $c.dockCurrentPercent = 0;
        $c.dockProgressStepsList = [
          { stage: initialStage, elapsedSec: '0.0s', done: false },
        ];
        if ($c.dockProgressPanel) $c.dockProgressPanel.style.display = 'block';
        if ($c.dockProgressStage) $c.dockProgressStage.textContent = initialStage;
        if ($c.dockProgressPct) $c.dockProgressPct.textContent = '0%';
        if ($c.dockProgressElapsed) $c.dockProgressElapsed.textContent = '0.0s';
        if ($c.dockProgressFill) $c.dockProgressFill.style.width = '0%';
        if ($c.dockProgressNote) {
          $c.dockProgressNote.style.display = 'none';
          $c.dockProgressNote.textContent = '';
        }
        $c.renderDockProgressSteps();
        if (typeof setInterval === 'function') {
          $c.dockElapsedTimer = setInterval(() => {
            if ($c.dockProgressElapsed) {
              $c.dockProgressElapsed.textContent = `${((Date.now() - $c.dockStartWallMs) / 1000).toFixed(1)}s`;
            }
          }, 100);
          $c.dockElapsedTimer?.unref?.();
        }
      } else {
        if ($c.dockStartWallMs > 0 && $c.dockProgressElapsed) {
          $c.dockProgressElapsed.textContent = `${((Date.now() - $c.dockStartWallMs) / 1000).toFixed(1)}s`;
        }
        if ($c.dockCurrentPercent < 100) {
          if ($c.dockProgressPanel) $c.dockProgressPanel.style.display = 'none';
          $c.syncDockProfileAndPipeline();
        }
      }
    },
    setDockingProgress(evt) {
      if (!evt) {
        if ($c.dockElapsedTimer) {
          clearInterval($c.dockElapsedTimer);
          $c.dockElapsedTimer = null;
        }
        $c.dockCurrentPercent = 0;
        $c.dockProgressStepsList = [];
        if ($c.dockProgressPanel) $c.dockProgressPanel.style.display = 'none';
        if ($c.dockProgressNote) {
          $c.dockProgressNote.style.display = 'none';
          $c.dockProgressNote.textContent = '';
        }
        if ($c.dockProgressSteps) $c.dockProgressSteps.innerHTML = '';
        return;
      }
      if ($c.dockProgressPanel) $c.dockProgressPanel.style.display = 'block';
      const rawPct = Math.round(Number(evt.percent ?? 0));
      const pct = Number.isFinite(rawPct) ? Math.max($c.dockCurrentPercent, Math.min(100, rawPct)) : $c.dockCurrentPercent;
      $c.dockCurrentPercent = pct;
      const elapsedMs = Number.isFinite(Number(evt.elapsed_ms))
        ? Math.max(0, Number(evt.elapsed_ms))
        : Math.max(0, Date.now() - ($c.dockStartWallMs || Date.now()));
      const elapsedText = `${(elapsedMs / 1000).toFixed(1)}s`;
      if ($c.dockProgressPct) $c.dockProgressPct.textContent = `${pct}%`;
      if ($c.dockProgressElapsed) $c.dockProgressElapsed.textContent = elapsedText;
      if ($c.dockProgressFill) $c.dockProgressFill.style.width = `${pct}%`;

      const stage = String(evt.stage || '').trim();
      if (stage) {
        if ($c.dockProgressStage) $c.dockProgressStage.textContent = stage;
        const badgeEl = $c.mount.querySelector('#dock-engine-badge');
        if (badgeEl && $c.btnRunDocking.disabled) {
          badgeEl.textContent = `${pct}% · ${stage.length > 22 ? `${stage.slice(0, 21)}…` : stage}`;
          badgeEl.className = 'kite-badge warn';
        }
        if (
          $c.dockProgressStepsList.length === 1 &&
          $c.dockProgressStepsList[0].stage.startsWith('Starting ')
        ) {
          $c.dockProgressStepsList = [];
        }
        const prev = $c.dockProgressStepsList[$c.dockProgressStepsList.length - 1];
        if (!prev || prev.stage !== stage) {
          for (const item of $c.dockProgressStepsList) item.done = true;
          $c.dockProgressStepsList.push({
            stage,
            elapsedSec: elapsedText,
            done: pct >= 100,
          });
        } else {
          prev.elapsedSec = elapsedText;
          if (pct >= 100) prev.done = true;
        }
        $c.renderDockProgressSteps();
      }

      if (evt.detail && $c.dockProgressNote) {
        $c.dockProgressNote.style.display = 'block';
        $c.dockProgressNote.textContent = String(evt.detail);
      }
      if ($c.tab5AffinityPanel.isBusy?.()) {
        $c.tab5AffinityPanel.setProgress(evt);
      }
    },
    setDockingResult(result, activePoseId = null) {
      $c.lastDockingResult = result || null;
      const badgeEl = $c.mount.querySelector('#dock-engine-badge');
      if (!result) {
        $c.currentPoses = [];
        $c.selectedPoseId = null;
        const idleAnalyzeBadge = $c.mount.querySelector('#analyze-pose-badge');
        if (idleAnalyzeBadge) {
          idleAnalyzeBadge.textContent = $c.resolveMolstarPosePillLabel({
            activePose: null,
            activeBatchRowFailed: null,
            hasCrystalLigand: $c.activeReceptorHasCrystalLigand,
          });
          idleAnalyzeBadge.title = '';
        }
        if ($c.dockRunMeta) {
          $c.dockRunMeta.textContent = 'Ready · Select an engine and run docking to inspect poses.';
        }
        if ($c.dockFallbackBanner) {
          $c.dockFallbackBanner.style.display = 'none';
          $c.dockFallbackBanner.textContent = '';
        }
        if ($c.dockPoolCounts) $c.dockPoolCounts.innerHTML = '';
        if ($c.dockProgressPanel && !$c.btnRunDocking.disabled) {
          $c.dockProgressPanel.style.display = 'none';
        }
        $c.syncDockProfileAndPipeline();
        $c.affinityPanel.renderAffinityRunSummary(null, false);
        $c.tab5AffinityPanel.setDockingResult(null);
        $c.renderDockingArtifactsBar(null);
        if ($c.dockNextStepBar) $c.dockNextStepBar.style.display = 'none';
        $c.renderDockingTable();
        if ($c.btnCopyDockMethods) $c.btnCopyDockMethods.disabled = true;
        if ($c.btnDockPubTable) $c.btnDockPubTable.disabled = true;
        return;
      }
      const engineMode = result.engine_mode || `kite-apex:${result.profile || 'apex'}`;
      badgeEl.textContent = engineMode;
      badgeEl.className = 'kite-badge ok';
      $c.currentPoses = Array.isArray(result.poses) ? result.poses : [];
      if ($c.btnCopyDockMethods) $c.btnCopyDockMethods.disabled = $c.currentPoses.length === 0;
      if ($c.btnDockPubTable) $c.btnDockPubTable.disabled = $c.currentPoses.length === 0;
      if ($c.currentPoses.length > 0) {
        $c.usageSurveyModal?.recordJobCompleted?.();
      }
      $c.selectedPoseId = activePoseId ?? ($c.currentPoses[0]?.pose_id ?? null);
      if ($c.dockRunMeta) {
        const backend = result.compute_backend || result.cnn_device || 'cpu';
        const verStr = result.binary_version ? `${result.binary_version} · ` : '';
        const timings = [];
        if (result.search_seconds != null) timings.push(`search ${Number(result.search_seconds).toFixed(2)}s`);
        if (result.cnn_seconds != null) timings.push(`cnn ${Number(result.cnn_seconds).toFixed(2)}s`);
        if (timings.length === 0 && result.elapsed_ms !== undefined) timings.push(`${result.elapsed_ms} ms`);
        const poolVal =
          result.candidate_pool_size !== undefined ? result.candidate_pool_size : $c.currentPoses.length;
        $c.dockRunMeta.textContent = `${verStr}${engineMode} · ${backend} · pool ${poolVal} · ${timings.join(' · ')}`;
      }
      if ($c.dockFallbackBanner) {
        if (result.cuda_fallback_reason) {
          $c.dockFallbackBanner.style.display = 'block';
          $c.dockFallbackBanner.textContent = `CUDA fallback to CPU: ${result.cuda_fallback_reason}`;
        } else {
          $c.dockFallbackBanner.style.display = 'none';
          $c.dockFallbackBanner.textContent = '';
        }
      }
      if ($c.dockPoolCounts) {
        const counts = result.pool_counts_by_engine;
        $c.dockPoolCounts.innerHTML =
          counts && typeof counts === 'object'
            ? Object.entries(counts)
                .map(([k, v]) => `<span class="kite-breakdown-pill"><span>${$c.escapeHtml(k)}</span>${v}</span>`)
                .join('')
            : '';
      }
      if ($c.selectedPoseId != null) {
        const pose = $c.currentPoses.find((p) => p.pose_id === $c.selectedPoseId);
        const analyzeBadge = $c.mount.querySelector('#analyze-pose-badge');
        if (analyzeBadge) {
          if (pose) {
            const scoreSummary = $c.formatPoseScoreSummary(pose, result);
            const rmsdSuffix =
              pose.crystal_rmsd_angstrom != null && Number.isFinite(Number(pose.crystal_rmsd_angstrom))
                ? ` · RMSD ${Number(pose.crystal_rmsd_angstrom).toFixed(2)} Å`
                : '';
            analyzeBadge.textContent = `Pose #${pose.pose_id} (${scoreSummary.badgeMetric}${rmsdSuffix})`;
            analyzeBadge.title = scoreSummary.affinityTooltip;
          } else {
            analyzeBadge.textContent = `Pose #${$c.selectedPoseId}`;
            analyzeBadge.title = '';
          }
        }
      }
      $c.renderDockingArtifactsBar(result.artifacts);
      if ($c.dockNextStepBar) {
        $c.dockNextStepBar.style.display = $c.currentPoses.length > 0 ? 'flex' : 'none';
      }
      $c.affinityPanel.renderAffinityRunSummary(result, $c.currentPoses.length > 0);
      $c.tab5AffinityPanel.setDockingResult(result);
      $c.renderDockingTable();
    },
    resetTab5SessionState(opts = {}) {
      $c.tab5AffinityPanel.resetSessionState(opts);
    },
    resetTab5EndpointPolicy() {
      $c.tab5AffinityPanel.resetEndpointPolicy();
    },
    getTab5ExperimentalSourceState() {
      return $c.tab5AffinityPanel.getExperimentalSourceState();
    },
    resetAnalysisPanels(opts = {}) {
      $c.resetAllAnalysisPanels(opts);
    },
    setAnalysisLigandTargetGuard(guard = null) {
      $c.mutationLabCtrl?.setLigandTargetGuard?.(guard);
      $c.medchemLabCtrl?.setLigandTargetGuard?.(guard);
      $c.pharmacophoreCtrl?.setLigandTargetGuard?.(guard);
      $c.densityStudioCtrl?.setLigandTargetGuard?.(guard);
      $c.hydrositeCtrl?.setLigandTargetGuard?.(guard);
      $c.trustShieldCtrl?.setLigandTargetGuard?.(guard);
    },
    setMutationLabLigandTargetGuard(guard = null) {
      $c.mutationLabCtrl?.setLigandTargetGuard?.(guard);
    },
    openStudioPngModal(caps = null) {
      $c.studioPngModal.open(caps ?? $c.onGetStudioPngCapabilities?.());
    },
    closeStudioPngModal() {
      $c.studioPngModal.close();
    },
    openPublicationFigureModal() {
      $c.pubFigureModal.open();
    },
    closePublicationFigureModal() {
      $c.pubFigureModal.close();
    },
    openDockingTableModal(source = null) {
      $c.dockTableModal.open(source);
    },
    closeDockingTableModal() {
      $c.dockTableModal.close();
    },
    openMdPubStudioModal(opts = {}) {
      $c.mdPubStudioModal.open(opts);
    },
    closeMdPubStudioModal() {
      $c.mdPubStudioModal.close();
    },
    openAffinityPubStudioModal(opts = {}) {
      $c.affPubStudioModal.open(opts);
    },
    closeAffinityPubStudioModal() {
      $c.affPubStudioModal.close();
    },
    openMethodsWriterModal() {
      $c.methodsWriterModal.open();
    },
    closeMethodsWriterModal() {
      $c.methodsWriterModal.close();
    },
    getMethodsWriterReport() {
      return $c.methodsWriterModal.getReport();
    },
    setTab5Busy(busy, label = '', opts = {}) {
      $c.tab5AffinityPanel.setBusy(busy, label, opts);
    },
    setTab5Progress(evt) {
      $c.tab5AffinityPanel.setProgress(evt);
    },
    setTab5UniversalBatchReport(report) {
      $c.tab5AffinityPanel.setUniversalBatchReport(report);
    },
    setTab5ApexSupportReport(report) {
      $c.tab5AffinityPanel.setApexSupportReport(report);
    },
    setTab5ValidationReport(report, opts = null) {
      $c.tab5AffinityPanel.setValidationReport(report, opts);
    },
    getTab5State() {
      return $c.tab5AffinityPanel.getState();
    },
    setTab5WorkflowMode(mode) {
      $c.tab5AffinityPanel.setWorkflowMode(mode);
    },
    getTab5AffinityConfig() {
      return $c.tab5AffinityPanel.getAffinityConfig();
    },
    getAffinityConfig() {
      return $c.affinityPanel.getAffinityConfig();
    },
    setAffinityConfig(cfg) {
      $c.affinityPanel.setAffinityConfig(cfg);
    },
    setRescoreBusy(busy) {
      $c.affinityPanel.setRescoreBusy(busy);
    },
    setPoseComparisonReport(report) {
      $c.poseComparisonPanel.setReport(report);
    },
    getPoseComparisonReport() {
      return $c.poseComparisonPanel.getReport();
    },
    setPoseComparisonBusy(busy) {
      $c.poseComparisonPanel.setBusy(busy);
    },
    setSelectedPoseId(poseId) {
      $c.selectedPoseId = poseId;
      $c.renderDockingTable();
    },
    setCrystalOverlayVisible(visible) {
      $c.crystalOverlayVisible = Boolean(visible);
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
      return $c.crystalOverlayVisible;
    },
    getCrystalOverlayVisible() {
      return $c.crystalOverlayVisible;
    },
    setAnalyzeLigandTarget(target) {
      $c.analyzeLigandTarget = target === 'crystal' ? 'crystal' : 'pose';
      $c.syncRedockingDisplay();
      return $c.analyzeLigandTarget;
    },
    getAnalyzeLigandTarget() {
      return $c.analyzeLigandTarget;
    },
    setInteractions(rows) {
      $c.allInteractions = Array.isArray(rows) ? rows : [];
      $c.selectedInteractionIdx = -1;
      $c.renderInteractionsTable();
    },
    setSequenceReport(report) {
      $c.sequenceReport = report || null;
      $c.sequenceResidueMap = new Map();
      $c.orderedSeqKeys = [];
      const seenOrd = new Set();
      const chains = Array.isArray($c.sequenceReport?.chains) ? $c.sequenceReport.chains : [];
      for (const ch of chains) {
        for (const res of ch.residues || []) {
          const rawKey = `${res.chain}:${res.res_seq}`;
          const normKey = $c.normalizeResidueKey(rawKey) || rawKey;
          $c.sequenceResidueMap.set(rawKey, res);
          if (normKey !== rawKey) $c.sequenceResidueMap.set(normKey, res);
          if (!seenOrd.has(normKey)) {
            seenOrd.add(normKey);
            $c.orderedSeqKeys.push(normKey);
          }
        }
      }
      const chainIds = chains.map((c) => c.chain_id);
      if ($c.seqChainFilter !== 'ALL' && !chainIds.includes($c.seqChainFilter)) {
        $c.seqChainFilter = 'ALL';
      }
      $c.seqChainSelect.innerHTML = [
        '<option value="ALL">All Chains</option>',
        ...chains.map(
          (c) =>
            `<option value="${$c.escapeHtml(c.chain_id)}" ${
              c.chain_id === $c.seqChainFilter ? 'selected' : ''
            }>Chain ${$c.escapeHtml(c.chain_id)} (${c.residue_count ?? c.residues?.length ?? 0})</option>`
        ),
      ].join('');
      $c.seqChainSelect.value = $c.seqChainFilter;
      $c.mutationLabCtrl?.populateResidues($c.sequenceReport);
      const filteredSel = $c.selectedResiduesList.filter((k) => $c.resolveEntityMetaByKey(k) !== null);
      if (filteredSel.length !== $c.selectedResiduesList.length) {
        $c.selectedResiduesList = filteredSel;
        $c.selectedResiduesSet = new Set(filteredSel);
      }
      $c.selectedSeqKey = filteredSel.length > 0 ? filteredSel[filteredSel.length - 1] : null;
      if ($c.hoveredSeqKey && !$c.resolveEntityMetaByKey($c.hoveredSeqKey)) {
        $c.hoveredSeqKey = null;
      }
      $c.populateSelectableAtoms($c.sequenceReport?.selectable_atoms || []);
      $c.syncMeasurementControls();
      $c.renderSequenceStrip();
      $c.residueSelectionCtrl?.sync();
    },
    setActiveSequenceResidue(chain, resSeq, { hovered = false, modifiers = null, fromViewer = false } = {}) {
      const valid =
        chain !== null &&
        chain !== undefined &&
        String(chain).trim() !== '' &&
        resSeq !== null &&
        resSeq !== undefined &&
        Number.isFinite(Number(resSeq));
      const nextKey = valid ? `${String(chain).trim()}:${Number(resSeq)}` : null;
      if (hovered) {
        $c.hoveredSeqKey = nextKey;
        $c.syncSequenceResidueClasses(false);
        $c.updateSequenceStatusBadge();
        return;
      }
      if (!nextKey) {
        $c.applySelectedResiduesList([], { emit: false });
        $c.renderDiagram2dViews();
        return;
      }
      if (fromViewer || modifiers) {
        $c.toggleOrSelectResidueKey(nextKey, {
          shift: Boolean(modifiers?.shift),
          ctrl: Boolean(modifiers?.ctrl),
          allowToggleOff: true,
          emitSelectCallback: false,
        });
      } else {
        const nk = $c.normalizeResidueKey(nextKey) || nextKey;
        $c.applySelectedResiduesList([nk], { emit: false, scrollSelected: true });
      }
      $c.renderDiagram2dViews();
    },
    setSelectedResidues(keys = [], { emit = false, scrollSelected = false } = {}) {
      return $c.applySelectedResiduesList(keys, { emit, scrollSelected });
    },
    getSelectedResidues() {
      return [...$c.selectedResiduesList];
    },
    applyResidueOverrideAction(action) {
      return $c.applyResidueOverrideAction(action);
    },
    togglePinResidueLabels(keys) {
      return $c.togglePinResidueLabels(keys);
    },
    triggerQuickSelect(kind) {
      return $c.handleQuickSelectAction(kind);
    },
    showViewerContextMenu(opts) {
      return $c.showViewerContextMenu(opts);
    },
    hideViewerContextMenu() {
      $c.hideViewerContextMenu();
    },
    isViewerContextMenuOpen() {
      return Boolean($c.viewerCtxMenuEl);
    },
    setDiagram2dReport(report) {
      $c.diagram2dReport = report || null;
      $c.diagram2dFilter = null;
      $c.diagram2dPinnedContacts.clear();
      $c.diagram2dSelectedContactId = null;
      $c.renderDiagram2dViews();
    },
    setDiagram2dTheme(themeId) {
      if ($c.DIAGRAM_2D_THEMES[themeId]) {
        $c.diagram2dThemeId = themeId;
        $c.renderDiagram2dViews();
      }
      return $c.diagram2dThemeId;
    },
    getDiagram2dTheme() {
      return $c.diagram2dThemeId;
    },
    getDiagram2dSvg(idPrefix = 'kd2-side', exportOpts = {}) {
      return $c.buildDiagram2dSvg(idPrefix, exportOpts);
    },
    setDiagram2dExpanded(expanded) {
      $c.diagram2dExpanded = Boolean(expanded);
      $c.renderDiagram2dViews();
      return $c.diagram2dExpanded;
    },
    setDiagram2dDockHeight(heightPx) {
      return $c.applyDiagram2dDockHeight(heightPx);
    },
    setMeasurementMode(mode) {
      const normalized = ['off', 'distance', 'angle', 'dihedral'].includes(mode) ? mode : 'off';
      $c.measurementMode = normalized;
      $c.pendingMeasureAtoms = [];
      $c.syncMeasurementControls();
    },
    setPendingMeasurementAtoms(atoms) {
      $c.pendingMeasureAtoms = Array.isArray(atoms) ? [...atoms] : [];
      $c.renderPendingMeasureBanner();
    },
    setMeasurements(list) {
      $c.measurementsList = Array.isArray(list) ? [...list] : [];
      $c.renderMeasurementsTable();
    },
    setRepresentations(reps) {
      $c.sceneAppearanceState = $c.mergeRepresentationsIntoAppearance($c.sceneAppearanceState, reps);
      $c.syncAppearanceControls();
    },
    setStudioSceneContext({ hasStructure = true, hasLigandAtoms = true } = {}) {
      $c.studioArtisticCtrl.sync($c.sceneAppearanceState, { hasStructure, hasLigandAtoms });
    },
    resetStudioDocumentSession() {
      $c.studioFreestyleCtrl.resetDocumentSession?.();
      $c.studioArtisticCtrl.resetDocumentSession?.();
      if ($c.studioRevealNotice) $c.studioRevealNotice.style.display = 'none';
    },
    stopStudioWindPreview(opts = {}) {
      $c.studioFreestyleCtrl.stopWindPreview?.(opts);
      $c.studioArtisticCtrl.stopWindPreview?.(opts);
    },
    getStudioWindPreviewState() {
      return {
        freestyleRunning: Boolean($c.studioFreestyleCtrl.isWindPreviewRunning?.()),
        presetsRunning: Boolean($c.studioArtisticCtrl.isWindPreviewRunning?.()),
      };
    },
    setStudioRevealNotice(info) {
      if (!$c.studioRevealNotice) return;
      if (!info || !info.surfaceOccluded) {
        $c.studioRevealNotice.style.display = 'none';
        return;
      }
      if ($c.studioRevealNoticeText) {
        $c.studioRevealNoticeText.textContent =
          info.message ||
          `Ligand remains enclosed by the opaque surface (${Math.round(Number(info.visibleRatioAfter || 0) * 100)}% visible).`;
      }
      if ($c.btnStudioRevealExposeLigand) {
        $c.btnStudioRevealExposeLigand.style.display = info.suggestCarveCavity ? '' : 'none';
      }
      $c.studioRevealNotice.style.display = 'flex';
    },
    setSceneAppearance(appearance) {
      $c.sceneAppearanceState = $c.normalizeSceneAppearance(appearance);
      $c.crystalOverlayVisible = Boolean($c.sceneAppearanceState.components?.crystalLigand?.visible ?? true);
      $c.syncPresetButtons($c.sceneAppearanceState.presetId);
      $c.syncAppearanceControls();
      $c.syncSequenceResidueClasses(false);
      $c.residueSelectionCtrl?.sync();
    },
    setViewOptics(viewOptics, { pane = 'all', profile = null } = {}) {
      $c.sceneAppearanceState = $c.normalizeSceneAppearance({
        ...$c.sceneAppearanceState,
        viewOptics: $c.normalizeViewOptics(viewOptics),
      });
      if (profile && (pane === 'molstar' || pane === 'all')) {
        $c.sideViewProfileMolstar = profile;
      }
      if (profile && (pane === 'studio' || pane === 'all')) {
        $c.sideViewProfileStudio = profile;
      }
      $c.syncViewOpticsAll();
    },
    setSideViewProfile(profile, pane = 'molstar') {
      if (pane === 'studio') {
        $c.sideViewProfileStudio = profile || null;
        $c.studioSideViewHud.setState($c.sceneAppearanceState.viewOptics, $c.sideViewProfileStudio);
      } else {
        $c.sideViewProfileMolstar = profile || null;
        $c.molstarSideViewHud.setState($c.sceneAppearanceState.viewOptics, $c.sideViewProfileMolstar);
      }
    },
    setSideViewVisible(visible, pane = 'all') {
      $c.setSideViewHudVisible(visible, pane);
    },
    getSideViewVisible(pane = 'molstar') {
      return pane === 'studio' ? $c.sideViewVisibleStudio : $c.sideViewVisibleMolstar;
    },
    getSceneAppearance() {
      return $c.normalizeSceneAppearance($c.sceneAppearanceState);
    },
    setSurfaceMetrics(metrics) {
      $c.surfaceMetricsState = metrics || null;
      $c.renderSurfaceSasaReadout();
    },
    setMdPickedPath(kind, pathStr) {
      if (kind === 'topology') {
        $c.mdPickedTopoUpload = null;
        if ($c.mdTopoPathInput) $c.mdTopoPathInput.value = String(pathStr || '');
      } else {
        $c.mdPickedTrajUpload = null;
        if ($c.mdTrajPathInput) $c.mdTrajPathInput.value = String(pathStr || '');
      }
    },
    setMdSession(summary) {
      $c.mdSessionState = summary || null;
      $c.mdAnalyzeError = null;
      $c.mdReportAppliedSig = null;
      $c.mdReportAppliedParams = null;
      $c.mdReportStale = false;
      $c.mdExternalOutdatedReason = null;
      $c.applyMdFieldErrors([]);
      if (!summary) {
        $c.mdReportState = null;
        $c.mdPlaying = false;
        $c.mdFrameState = {
          frameIndex: 0,
          totalFrames: 0,
          timePs: 0,
          rmsdAngstrom: null,
          ligandRmsdAngstrom: null,
          rgAngstrom: null,
          referenceFrame: 0,
        };
      } else {
        $c.mdReportState = null;
        if ($c.mdRefFrame) $c.mdRefFrame.value = '0';
        if ($c.mdStartFrame) $c.mdStartFrame.value = '0';
        if ($c.mdEndFrame) $c.mdEndFrame.value = '';
        $c.mdFrameState = {
          frameIndex: 0,
          totalFrames: Number(summary.frame_count ?? 0),
          timePs: Number(summary.start_time_ps ?? 0),
          rmsdAngstrom: 0,
          ligandRmsdAngstrom: Number(summary.ligand_atoms ?? 0) > 0 ? 0 : null,
          rgAngstrom: null,
          referenceFrame: 0,
        };
      }
      $c.renderMdSessionInfo();
      $c.renderMdFrameReadout();
      $c.renderMdReportDetails();
      $c.renderMdChartView();
      $c.syncMdControlsState();
      $c.mdMoviePanel?.setSession?.($c.mdSessionState);
      $c.mdStoryboardPanel?.setSession?.($c.mdSessionState);
      $c.mdGeometryAnd2dPanel?.setSession?.($c.mdSessionState);
      $c.mdAdvancedPanel?.setSession?.($c.mdSessionState);
      if (!summary) {
        $c.mdRmsfHeatmapActive = false;
        if ($c.btnMdRmsf3d) {
          $c.btnMdRmsf3d.classList.remove('active');
          $c.btnMdRmsf3d.setAttribute('aria-pressed', 'false');
        }
        if ($c.mdRmsfColorbar) $c.mdRmsfColorbar.style.display = 'none';
      }
    },
    setMdFrameState(frameInfo = {}) {
      const nextFrameIndex = Number(frameInfo.frameIndex ?? $c.mdFrameState.frameIndex ?? 0);
      const frameChanged = nextFrameIndex !== $c.mdFrameState.frameIndex;
      const hasTimePs =
        Object.prototype.hasOwnProperty.call(frameInfo, 'timePs') &&
        frameInfo.timePs !== undefined;
      const hasRmsd =
        Object.prototype.hasOwnProperty.call(frameInfo, 'rmsdAngstrom') &&
        frameInfo.rmsdAngstrom !== undefined;
      const hasLigRmsd =
        Object.prototype.hasOwnProperty.call(frameInfo, 'ligandRmsdAngstrom') &&
        frameInfo.ligandRmsdAngstrom !== undefined;
      const hasRg =
        Object.prototype.hasOwnProperty.call(frameInfo, 'rgAngstrom') &&
        frameInfo.rgAngstrom !== undefined;
      const hasRefFrame =
        Object.prototype.hasOwnProperty.call(frameInfo, 'referenceFrame') &&
        frameInfo.referenceFrame !== undefined;
      $c.mdFrameState = {
        frameIndex: nextFrameIndex,
        totalFrames: Number(frameInfo.totalFrames ?? $c.mdSessionState?.frame_count ?? $c.mdFrameState.totalFrames ?? 0),
        timePs: hasTimePs
          ? frameInfo.timePs === null
            ? null
            : Number(frameInfo.timePs)
          : frameChanged
            ? null
            : $c.mdFrameState.timePs,
        rmsdAngstrom: hasRmsd
          ? frameInfo.rmsdAngstrom
          : frameChanged
            ? null
            : $c.mdFrameState.rmsdAngstrom,
        ligandRmsdAngstrom: hasLigRmsd
          ? frameInfo.ligandRmsdAngstrom
          : frameChanged
            ? null
            : $c.mdFrameState.ligandRmsdAngstrom,
        rgAngstrom: hasRg
          ? frameInfo.rgAngstrom
          : frameChanged
            ? null
            : $c.mdFrameState.rgAngstrom,
        referenceFrame: hasRefFrame
          ? Math.max(0, Math.trunc(Number(frameInfo.referenceFrame) || 0))
          : $c.mdFrameState.referenceFrame ?? 0,
      };
      if (typeof frameInfo.playing === 'boolean') {
        $c.mdPlaying = frameInfo.playing;
      }
      $c.renderMdFrameReadout();
      $c.syncMdControlsState();
      $c.mdGeometryAnd2dPanel?.setActiveFrame?.($c.mdFrameState.frameIndex, { rerender: $c.mdChartTab === 'geometry' });
      $c.mdAdvancedPanel?.setActiveFrame?.($c.mdFrameState.frameIndex, { rerender: $c.mdChartTab === 'energy' });
      if ($c.mdReportState && ($c.mdChartTab === 'rmsd' || $c.mdChartTab === 'rg_sasa')) {
        if (!$c.updateMdChartCursor($c.mdChartHost, $c.mdFrameState.frameIndex)) {
          $c.renderMdChartView();
        }
      } else if (
        ['contacts', 'pca_fel', 'clusters', 'dssp'].includes($c.mdChartTab) &&
        $c.mdReportState
      ) {
        $c.renderMdChartView();
      }
    },
    syncMdAnalyzeInputs(partialParams = null) {
      $c.writeMdAnalyzeInputsFromParams(partialParams);
    },
    markMdReportOutdatedExternally(reason = 'MD analysis cache updated outside UI') {
      if (!$c.mdReportState) return;
      $c.mdExternalOutdatedReason = String(reason || 'MD analysis report outdated');
      $c.mdReportStale = true;
      $c.renderMdParamFeedback();
      $c.renderMdReportDetails();
      $c.syncMdControlsState();
    },
    setMdAnalysisReport(report, appliedParams = null, opts = null) {
      $c.mdReportState = report || null;
      $c.mdExternalOutdatedReason = null;
      if (report) {
        $c.mdAnalyzeError = null;
        const resolved = $c.buildAppliedParamsFromReport(report, appliedParams);
        // KS-41: Only overwrite form inputs on explicit project restore (`syncInputs: true`).
        // During normal analysis completion, preserve any edits the user made while the job was
        // running, mark the completed report Outdated · Re-run, and keep exports blocked until re-run.
        if (opts?.syncInputs) {
          $c.writeMdAnalyzeInputsFromParams(resolved);
        }
        $c.mdReportAppliedParams = resolved;
        $c.mdReportAppliedSig = $c.computeMdParamSignature(resolved);
        const liveCfg = $c.readMdAnalyzeConfigUi();
        const totalFrames = Number($c.mdSessionState?.frame_count ?? 0) || null;
        const liveCheck = $c.collectMdAnalyzeValidationErrors(liveCfg, { totalFrames });
        $c.applyMdFieldErrors(liveCheck.errors);
        $c.mdReportStale = !liveCheck.valid || $c.computeMdParamSignature(liveCfg) !== $c.mdReportAppliedSig;
      } else {
        $c.mdReportAppliedParams = null;
        $c.mdReportAppliedSig = null;
        $c.mdReportStale = false;
      }
      $c.renderMdParamFeedback();
      $c.renderMdReportDetails();
      $c.renderMdChartView();
      $c.syncMdControlsState();
      $c.mdMoviePanel?.setSession?.($c.mdSessionState);
      $c.mdStoryboardPanel?.setSession?.($c.mdSessionState);
      $c.mdGeometryAnd2dPanel?.setMdReport?.($c.mdReportState);
      $c.mdAdvancedPanel?.setMdReport?.($c.mdReportState);
    },
    setMdFieldErrors(errors = []) {
      $c.applyMdFieldErrors(errors);
      $c.renderMdReportDetails();
      $c.syncMdControlsState();
    },
    getMdFieldErrors() {
      return Object.fromEntries($c.mdFieldErrors.entries());
    },
    isMdReportStale() {
      return Boolean($c.mdReportStale || $c.mdFieldErrors.size > 0);
    },
    setMdAnalyzeError(errMsg) {
      $c.mdAnalyzeError = errMsg ? String(errMsg) : null;
      $c.renderMdParamFeedback();
      $c.renderMdReportDetails();
      $c.renderMdChartView();
      $c.syncMdControlsState();
    },
    setMdGeometryReport(report) {
      $c.mdGeometryAnd2dPanel?.setGeometryReport?.(report || null);
    },
    setMdBindingEnergyReport(report) {
      $c.mdAdvancedPanel?.setBindingEnergyReport?.(report || null);
    },
    setMdThermodynamicsReport(report) {
      $c.mdAdvancedPanel?.setThermodynamicsReport?.(report || null);
    },
    pinMdComparisonRun(runEntry) {
      $c.mdAdvancedPanel?.pinRun?.(runEntry);
    },
    setMdComparisonReport(report) {
      $c.mdAdvancedPanel?.setComparisonReport?.(report || null);
    },
    getMdPublicationFigureSvg() {
      return $c.composePubFigure();
    },
    getMdPublicationReportHtml() {
      return $c.buildMdPublicationReportHtml({
        session: $c.mdSessionState,
        report: $c.mdReportState,
        energyReport: $c.mdAdvancedPanel.getBindingEnergyReport(),
        diagram2dSvg: $c.mdGeometryAnd2dPanel.get2dOccupancySvg(),
        comparisonReport: $c.mdAdvancedPanel.getComparisonReport(),
      });
    },
    setMd2dOccupancyDiagram(diagram, meta = null) {
      $c.mdGeometryAnd2dPanel?.set2dOccupancyDiagram?.(diagram || null, meta);
    },
    getMd2dOccupancySvg() {
      return $c.mdGeometryAnd2dPanel?.get2dOccupancySvg?.() || '';
    },
    setMdRmsfHeatmapState({ active = false, minRmsf = 0, maxRmsf = 0 } = {}) {
      $c.mdRmsfHeatmapActive = Boolean(active);
      if ($c.btnMdRmsf3d) {
        $c.btnMdRmsf3d.classList.toggle('active', $c.mdRmsfHeatmapActive);
        $c.btnMdRmsf3d.setAttribute('aria-pressed', $c.mdRmsfHeatmapActive ? 'true' : 'false');
      }
      if ($c.mdRmsfColorbar) {
        $c.mdRmsfColorbar.style.display = $c.mdRmsfHeatmapActive ? 'inline-flex' : 'none';
      }
      if ($c.mdRmsfCbMin) $c.mdRmsfCbMin.textContent = `${Number(minRmsf).toFixed(2)} Å`;
      if ($c.mdRmsfCbMax) $c.mdRmsfCbMax.textContent = `${Number(maxRmsf).toFixed(2)} Å`;
    },
    setMdBusy(isBusy, label = null) {
      $c.mdBusy = Boolean(isBusy);
      if ($c.mdBusy) {
        $c.mdAnalyzeError = null;
      }
      if ($c.mdAnalyzeBadge && label) {
        $c.mdAnalyzeBadge.textContent = label;
        $c.mdAnalyzeBadge.className = `kite-badge ${$c.mdBusy ? 'accent' : 'ok'}`;
      }
      $c.renderMdReportDetails();
      $c.renderMdChartView();
      $c.syncMdControlsState();
    },
    setMdChartTab(tab) {
      if (
        [
          'rmsd',
          'rmsf',
          'rg_sasa',
          'contacts',
          'diagram2d',
          'geometry',
          'pca_fel',
          'clusters',
          'dccm',
          'dssp',
          'energy',
          'compare',
          'storyboard',
        ].includes(tab)
      ) {
        $c.mdChartTab = tab;
        $c.ensureMdDockHeightForTab(tab);
        $c.renderMdChartView();
      }
      return $c.mdChartTab;
    },
    getMdChartSvg(tab = $c.mdChartTab) {
      return $c.buildMdChartSvgString(tab === 'storyboard' ? 'rmsd' : tab);
    },
    getMdAnalyzeConfig() {
      return $c.readMdAnalyzeConfigUi();
    },
    getMdMovieConfig() {
      return $c.mdMoviePanel?.getConfig?.() || null;
    },
    setMdMovieConfig(patch) {
      return $c.mdMoviePanel?.setConfig?.(patch) || null;
    },
    setMdMovieCollapsed(collapsed) {
      $c.mdMoviePanel?.setCollapsed?.(Boolean(collapsed));
    },
    setMdMovieCapability(probe) {
      $c.mdMoviePanel?.setFormatCapability?.(probe);
    },
    setMdMovieProgress(state) {
      $c.mdMoviePanel?.setProgress?.(state);
    },
    resetMdAdvancedPanels(opts = {}) {
      $c.mdAdvancedPanel?.resetWorkspaceState?.(opts);
      $c.mdGeometryAnd2dPanel?.setSession?.(null);
      $c.mdGeometryAnd2dPanel?.setGeometryReport?.(null);
      $c.mdGeometryAnd2dPanel?.set2dOccupancyDiagram?.(null);
    },
    setMdStoryboard(sb, opts = {}) {
      $c.mdStoryboardPanel?.setStoryboard?.(sb, opts);
      $c.mdMoviePanel?.setStoryboardSummary?.(sb);
    },
    setMdStoryboardKeyMoments(moments) {
      $c.mdStoryboardPanel?.setKeyMoments?.(moments);
    },
    setMdStoryboardPreviewState(state = {}) {
      $c.mdStoryboardPanel?.setPreviewState?.(state);
      if ($c.mdCaptionBanner) {
        const cap = String(state.caption || '').trim();
        const alpha = Number(state.captionAlpha ?? 0);
        if (state.active && cap && alpha > 0.02) {
          $c.mdCaptionBanner.textContent = cap;
          $c.mdCaptionBanner.style.display = 'inline-flex';
          $c.mdCaptionBanner.style.opacity = String(Math.max(0, Math.min(1, alpha)));
        } else {
          $c.mdCaptionBanner.style.display = 'none';
          $c.mdCaptionBanner.style.opacity = '0';
        }
      }
    },
    setResidueLabelConfig(cfg) {
      $c.residueLabelConfig = $c.normalizeResidueLabelConfig(cfg);
      $c.syncResidueLabelControls();
      $c.renderInteractionsTable();
      $c.renderDiagram2dViews();
    },
    getResidueLabelConfig() {
      return {
        ...$c.residueLabelConfig,
        pinnedKeys: [...$c.residueLabelConfig.pinnedKeys],
        labelOffsets: { ...($c.residueLabelConfig.labelOffsets || {}) },
      };
    },
    setResidueLabelCount(count, cfg = null) {
      $c.residueLabelCount = Math.max(0, Number(count) || 0);
      if (cfg) $c.residueLabelConfig = $c.normalizeResidueLabelConfig(cfg);
      $c.syncResidueLabelControls();
    },
    setMolstarPill(text) {
      const pill = $c.mount.querySelector('#molstar-pill');
      if (pill) pill.textContent = text;
    },
    setStudioSyncStatus(text, cls = 'ok') {
      const el = $c.mount.querySelector('#studio-sync-badge');
      if (el) {
        el.textContent = text;
        el.className = `kite-badge ${cls}`;
      }
    },
    setBrowserStudioLaunch(info) {
      if (!info || !info.url) return;
      if ($c.studioBrowserHandoffBox) $c.studioBrowserHandoffBox.style.display = 'block';
      if ($c.studioBrowserUrlRow) $c.studioBrowserUrlRow.style.display = 'block';
      if ($c.studioBrowserUrlInput) $c.studioBrowserUrlInput.value = info.url;
      if ($c.studioBrowserStatus) {
        if (info.launched && info.launched_browser) {
          $c.studioBrowserStatus.textContent = `Opened in ${info.launched_browser} · WebGPU + OIDN`;
          $c.studioBrowserStatus.style.color = '#0f766e';
        } else {
          $c.studioBrowserStatus.textContent =
            info.note || 'Local WS daemon ready — copy URL into Chromium or Edge.';
          $c.studioBrowserStatus.style.color = '#b45309';
        }
      }
    },
    setBlenderCapabilities(caps) {
      if (!$c.blenderStatusBadge || !$c.blenderPathInfo) return;
      if (caps?.available && caps?.resolved_path) {
        $c.detectedBlenderPath = caps.resolved_path;
        $c.blenderStatusBadge.textContent = caps.version || 'Blender Ready';
        $c.blenderStatusBadge.className = 'kite-badge ok';
        $c.blenderPathInfo.textContent = caps.resolved_path;
        if ($c.blenderBinInput && !$c.blenderBinInput.value.trim()) {
          $c.blenderBinInput.placeholder = caps.resolved_path;
        }
      } else {
        $c.detectedBlenderPath = null;
        $c.blenderStatusBadge.textContent = 'Not Found';
        $c.blenderStatusBadge.className = 'kite-badge warn';
        $c.blenderPathInfo.textContent =
          'No external Blender executable detected. Install Blender 4.2+/5.x or browse to blender.exe.';
      }
    },
    getBlenderConfig() {
      return $c.readBlenderConfigFromUI();
    },
    setBlenderConfig(cfg = {}) {
      if (cfg.blender_bin_path !== undefined && $c.blenderBinInput) {
        $c.blenderBinInput.value = cfg.blender_bin_path ? String(cfg.blender_bin_path) : '';
      }
      return $c.readBlenderConfigFromUI();
    },
    setBlenderRunning(running, _mode = null) {
      const busy = Boolean(running);
      for (const b of [
        $c.btnOpenBlenderStudio,
        $c.btnBlenderOpenViewport,
        $c.btnDetectBlender,
      ]) {
        if (b) b.disabled = busy;
      }
      if ($c.blenderProgressBox && busy) {
        $c.blenderProgressBox.style.display = 'block';
      } else if ($c.blenderProgressBox && !busy) {
        $c.blenderProgressBox.style.display = 'none';
      }
    },
    setBlenderProgress(evt) {
      if (!$c.blenderProgressBox) return;
      if (!evt) {
        $c.blenderProgressBox.style.display = 'none';
        return;
      }
      $c.blenderProgressBox.style.display = 'block';
      const pct = Math.max(0, Math.min(100, Math.round(Number(evt.percent ?? 0))));
      if ($c.blenderProgressStage) {
        $c.blenderProgressStage.textContent = String(evt.message || evt.stage || 'Staging...');
      }
      if ($c.blenderProgressPct) {
        $c.blenderProgressPct.textContent =
          evt.sample != null && evt.total_samples != null
            ? `${pct}% (${evt.sample}/${evt.total_samples})`
            : `${pct}%`;
      }
      if ($c.blenderProgressFill) {
        $c.blenderProgressFill.style.width = `${pct}%`;
      }
    },
    setBlenderResult() {},
    setAiBridgeBadge({ enabled = false, connected = false, activeTool = null, error = null } = {}) {
      $c.aiBridgeEnabled = Boolean(enabled);
      if ($c.btnAiMenu) {
        $c.btnAiMenu.classList.toggle('bridge-active', $c.aiBridgeEnabled);
        $c.btnAiMenu.classList.toggle('bridge-connected', $c.aiBridgeEnabled && Boolean(connected));
        $c.btnAiMenu.classList.toggle('bridge-busy', $c.aiBridgeEnabled && Boolean(activeTool));
        $c.btnAiMenu.title = !$c.aiBridgeEnabled
          ? 'AI Assistant (Ctrl+K) · AI Bridge: OFF'
          : activeTool
            ? `AI Bridge active — executing ${activeTool}`
            : connected
              ? 'AI Assistant (Ctrl+K) · AI Bridge: ON (connected)'
              : 'AI Assistant (Ctrl+K) · AI Bridge: Connecting';
      }
      if (!$c.btnAiBridge) return;
      $c.btnAiBridge.setAttribute('aria-pressed', String($c.aiBridgeEnabled));
      $c.btnAiBridge.classList.toggle('active', $c.aiBridgeEnabled);
      $c.btnAiBridge.classList.toggle('connected', $c.aiBridgeEnabled && Boolean(connected));
      $c.btnAiBridge.classList.toggle('busy', $c.aiBridgeEnabled && Boolean(activeTool));
      if (!$c.aiBridgeEnabled) {
        $c.btnAiBridge.textContent = 'AI Bridge: OFF';
        $c.btnAiBridge.title =
          'Local AI Harness & MCP Assistant Bridge is OFF (click to enable)';
      } else if (activeTool) {
        $c.btnAiBridge.textContent = `AI: ${activeTool}`;
        $c.btnAiBridge.title = `AI Bridge active — executing ${activeTool}`;
      } else if (connected) {
        $c.btnAiBridge.textContent = 'AI Bridge: ON';
        $c.btnAiBridge.title = 'AI Bridge enabled & connected to live workbench relay';
      } else {
        $c.btnAiBridge.textContent = 'AI Bridge: Connecting';
        $c.btnAiBridge.title = 'AI Bridge enabled — connecting to /api/agent/ui-ws';
      }
      if (error) {
        $c.btnAiBridge.title = String(error);
      }
    },
    setPoseStreamState({ streaming, poseInfo, stats }) {
      $c.poseBtn.textContent = streaming ? 'Stop Pose Stream' : 'Start Pose Stream';
      $c.poseBtn.classList.toggle('active', streaming);
      const statusBadge = $c.mount.querySelector('#pose-status-badge');
      statusBadge.textContent = streaming ? 'Streaming' : poseInfo ? 'Done' : 'Idle';
      statusBadge.className = `kite-badge ${streaming ? 'accent' : poseInfo ? 'ok' : ''}`;

      if (poseInfo) {
        $c.mount.querySelector('#pose-id-val').textContent = `${poseInfo.runId} / #${poseInfo.poseId}`;
        $c.mount.querySelector('#pose-score-val').textContent = `${poseInfo.scoreKcal.toFixed(2)} kcal/mol`;
        $c.mount.querySelector('#pose-latency-val').textContent = `${poseInfo.poseUpdateMs} ms`;
      }
      if (stats) {
        const dropped = stats.coalescedDropped ?? Math.max(0, stats.receivedCount - stats.appliedCount);
        $c.mount.querySelector('#pose-stats-val').textContent =
          `${stats.appliedCount} / ${stats.receivedCount} (drop ${dropped})`;
      }
    },
    setBenchResult(res, error) {
      const statusBadge = $c.mount.querySelector('#bench-status-badge');
      if (error) {
        statusBadge.textContent = 'Error';
        statusBadge.className = 'kite-badge err';
        $c.mount.querySelector('#bench-ms-val').textContent = String(error.message || error);
        return;
      }
      if (!res) return;
      const underTarget = res.roundTripMs < 10;
      statusBadge.textContent = res.checksumOk ? (underTarget ? 'OK <10ms' : 'OK') : 'CRC FAIL';
      statusBadge.className = `kite-badge ${res.checksumOk ? 'ok' : 'err'}`;
      $c.mount.querySelector('#bench-ms-val').textContent = `${res.roundTripMs.toFixed(2)} ms`;
      $c.mount.querySelector('#bench-rate-val').textContent = `${res.throughputMiBs.toFixed(0)} MiB/s`;
      $c.mount.querySelector('#bench-crc-val').textContent = res.checksumOk
        ? `OK (${res.checksumHex})`
        : 'MISMATCH';
    },
    updateEngineState(state) {
      $c.lastStudioEngineState = state;
      const diag = state.diagnostics;
      if ($c.btnStudioRestoreCam) {
        $c.btnStudioRestoreCam.style.display = diag?.canRestorePreReveal ? '' : 'none';
      }
      $c.studioFreestyleCtrl.updateTelemetry(state);
      const isWebGL2 = state.renderBackend === 'webgl2' || diag?.renderBackend === 'webgl2';
      const gpu = diag?.gpu;
      if (gpu) {
        $c.mount.querySelector('#diag-adapter').textContent = gpu.adapterName;
        $c.mount.querySelector('#diag-adapter').title = gpu.adapterName;
        $c.mount.querySelector('#diag-vendor').textContent = `${gpu.vendor} / ${gpu.architecture}`;
        $c.mount.querySelector('#diag-storage').textContent = isWebGL2
          ? 'N/A (WebGL2)'
          : $c.formatBytesMiB(gpu.limits.maxStorageBufferBindingSize);
        $c.mount.querySelector('#diag-workgroup').textContent = isWebGL2
          ? 'N/A (WebGL2)'
          : $c.formatBytesMiB(gpu.limits.maxComputeWorkgroupStorageSize);
        $c.mount.querySelector('#diag-tex2d').textContent = `${gpu.limits.maxTextureDimension2D} px`;
        $c.mount.querySelector('#diag-coi').textContent = `${gpu.crossOriginIsolated} (no COOP/COEP)`;

        const fRow = $c.mount.querySelector('#webgpu-features-row');
        if (isWebGL2) {
          const reasonTitle = $c.escapeHtml(
            state.fallbackReason || diag?.fallbackReason || 'WebGPU unavailable'
          );
          const hasGtao = Array.isArray(gpu.features) && gpu.features.includes('webgl2-gtao');
          fRow.innerHTML = `
            <span class="kite-badge ok" title="${reasonTitle}">Three.js WebGL2 Studio</span>
            <span class="kite-badge">Backlit SSS + Thin-Film</span>
            <span class="kite-badge">${hasGtao ? 'GTAO Cavity AO' : 'PBR Raster'}</span>
          `;
        } else {
          fRow.innerHTML = `
            <span class="kite-badge ${gpu.hasShaderF16 ? 'ok' : 'warn'}">shader-f16: ${gpu.hasShaderF16 ? 'yes' : 'no'}</span>
            <span class="kite-badge ${gpu.hasSubgroups ? 'ok' : 'warn'}">subgroups: ${gpu.hasSubgroups ? 'yes' : 'no'}</span>
            <span class="kite-badge ${gpu.hasTimestampQuery ? 'ok' : ''}">timestamp: ${gpu.hasTimestampQuery ? 'yes' : 'no'}</span>
          `;
        }
      }

      $c.mount.querySelector('#diag-tris').textContent = state.triangles.toLocaleString('en-US');
      $c.mount.querySelector('#diag-init-ms').textContent = `${state.buildMs} ms / ${state.bvhInitMs} ms`;

      const s = state.samples;
      const sppStr = isWebGL2
        ? 'WebGL2 PBR (1-pass)'
        : s
          ? `${s.avg.toFixed(1)}/${state.targetSamples} (${s.samplesPerSecond.toFixed(1)}/s)`
          : `0/${state.targetSamples}`;
      $c.mount.querySelector('#diag-spp').textContent = sppStr;
      if (state.artistic) {
        $c.studioArtisticCtrl.sync($c.sceneAppearanceState, { engineArtistic: state.artistic });
      }

      const elapsedSec = (state.renderElapsedMs / 1000).toFixed(2);
      $c.mount.querySelector('#diag-elapsed').textContent = `${elapsedSec} s`;
      $c.mount.querySelector('#diag-devlost').textContent = String(diag?.deviceLostCount ?? 0);

      const oidnBadge = $c.mount.querySelector('#oidn-badge');
      const mobileTier = diag?.gpu?.mobileProfile || 'desktop';
      if (isWebGL2) {
        oidnBadge.textContent =
          mobileTier === 'phone'
            ? 'Mobile Safe PBR'
            : mobileTier === 'tablet'
              ? 'Tablet Safe PBR'
              : 'WebGL2 Studio';
        oidnBadge.className = 'kite-badge ok';
        oidnBadge.title =
          mobileTier !== 'desktop'
            ? 'Mobile/Tablet Safe Mode (direct WebGL2 Studio PBR, low-VRAM profile to prevent mobile browser crashes)'
            : 'Running universal Three.js WebGL2 Studio engine (Backlit SSS, Velvet Fur, Thin-Film Glass, GTAO)';
      } else {
        oidnBadge.title = '';
        if (diag?.oidn?.error) {
          oidnBadge.textContent = 'OIDN Error';
          oidnBadge.className = 'kite-badge err';
        } else if (!diag?.oidn?.enabled) {
          oidnBadge.textContent = 'OIDN Off';
          oidnBadge.className = 'kite-badge warn';
        } else if (diag?.oidn?.complete) {
          oidnBadge.textContent = 'OIDN Complete';
          oidnBadge.className = 'kite-badge ok';
        } else if (diag?.oidn?.running) {
          oidnBadge.textContent = `OIDN ${(diag.oidn.progress * 100).toFixed(0)}%`;
          oidnBadge.className = 'kite-badge accent';
        } else {
          oidnBadge.textContent = 'OIDN Active';
          oidnBadge.className = 'kite-badge accent';
        }
      }

      const pill = $c.mount.querySelector('#viewport-pill');
      if (state.stage === 'empty') {
        pill.textContent = 'No visible geometry · Enable an available layer';
      } else if (isWebGL2) {
        pill.textContent = `${state.complex} · ${state.preset} · WEBGL2 PBR (NO WEBGPU) · ${state.triangles.toLocaleString('en-US')} tris`;
      } else {
        const statusText = state.complete ? 'COMPLETE (OIDN)' : state.stage.toUpperCase();
        pill.textContent = `${state.complex} · ${state.preset} · ${statusText} · ${sppStr}`;
      }

      if ($c.studioBrowserHandoffBox) {
        $c.studioBrowserHandoffBox.style.display =
          isWebGL2 && $c.transportKind === 'tauri-ipc' ? 'block' : 'none';
      }
    },
    showError(msg, opts = {}) {
      const raw = String(msg);
      const missingEngineId = $c.inferMissingEngineIdFromError(
        raw,
        $c.pipelineToEngineId($c.dockPipeline)
      );
      if (
        missingEngineId &&
        !$c.isWebEdition &&
        missingEngineId === $c.pipelineToEngineId($c.dockPipeline) &&
        $c.focusInlineEngineInstallerCard()
      ) {
        return;
      }
      const structuredCode = $c.extractStructuredErrorCode(raw, opts?.errorCode || null);
      if (typeof document !== 'undefined' && typeof document.createElement === 'function' && typeof $c.errorBanner.replaceChildren === 'function') {
        const msgSpan = document.createElement('span');
        msgSpan.className = 'kite-error-banner-msg';
        msgSpan.textContent = raw;

        const actionsWrap = document.createElement('span');
        actionsWrap.className = 'kite-error-banner-actions';

        const reportBtn = document.createElement('button');
        reportBtn.type = 'button';
        reportBtn.className = 'kite-btn sm kite-error-report-btn';
        reportBtn.textContent = 'Report This Error';
        reportBtn.title = 'Open IP-safe bug reporter with only the structured error code (banner text is never copied)';
        reportBtn.addEventListener('click', () => {
          $c.bugReportModal?.openModal?.({
            errorCode: structuredCode,
            activeTab: $c.activeTab || 'unknown',
            operation: opts?.operation || 'unknown',
            engine: $c.pipelineToEngineId($c.dockPipeline) || null,
          });
        });

        const dismissBtn = document.createElement('button');
        dismissBtn.type = 'button';
        dismissBtn.className = 'kite-error-dismiss-btn';
        dismissBtn.setAttribute('aria-label', 'Dismiss error banner');
        dismissBtn.textContent = '×';
        dismissBtn.addEventListener('click', () => {
          $c.errorBanner.replaceChildren();
          $c.errorBanner.style.display = 'none';
          $c.onClearError?.();
        });

        actionsWrap.append(reportBtn, dismissBtn);
        $c.errorBanner.replaceChildren(msgSpan, actionsWrap);
      } else {
        $c.errorBanner.textContent = raw;
      }
      $c.errorBanner.style.display = 'flex';
    },
    clearError() {
      if (typeof $c.errorBanner.replaceChildren === 'function') {
        $c.errorBanner.replaceChildren();
      } else {
        $c.errorBanner.textContent = '';
      }
      $c.errorBanner.style.display = 'none';
      $c.onClearError?.();
    },
    setProjectAuditSnapshot(snapshot) {
      $c.projectPanel.setProjectAuditSnapshot(snapshot);
    },
    getProjectSaveOptions() {
      return $c.projectPanel.getProjectSaveOptions();
    },
    setProjectBusy(busy) {
      $c.projectPanel.setProjectBusy(busy);
    },
    openProjectModal() {
      $c.projectPanel.openModal();
    },
    closeProjectModal() {
      $c.projectPanel.closeModal();
    },
    setAppVersion(version) {
      $c.appUpdateModal?.setCurrentVersion?.(version);
    },
    setAppUpdateReport(report) {
      $c.appUpdateModal?.setUpdateReport?.(report);
    },
    openAppUpdateModal(opts) {
      $c.appUpdateModal?.openModal?.(opts);
    },
    closeAppUpdateModal() {
      $c.appUpdateModal?.closeModal?.();
    },
    checkAppUpdateNow(opts) {
      return $c.appUpdateModal?.checkNow?.(opts) ?? Promise.resolve(null);
    },
    getAppUpdateState() {
      return $c.appUpdateModal?.getState?.() ?? null;
    },
    setOfflinePolicyStatus(status) {
      $c.appUpdateModal?.setOfflinePolicyStatus?.(status);
      $c.bugReportModal?.setOfflinePolicyStatus?.(status);
      $c.usageSurveyModal?.setOfflinePolicyStatus?.(status);
    },
    openBugReportModal(ctx) {
      return $c.bugReportModal?.openModal?.(ctx);
    },
    closeBugReportModal() {
      $c.bugReportModal?.closeModal?.();
    },
    getBugReportState() {
      return $c.bugReportModal?.getState?.() ?? null;
    },
    openUsageSurveyModal() {
      $c.usageSurveyModal?.openModal?.();
    },
    closeUsageSurveyModal() {
      $c.usageSurveyModal?.closeModal?.();
    },
    evaluateSurveyStartupPrompt(opts) {
      return $c.usageSurveyModal?.evaluateStartupPrompt?.(opts) ?? { shown: false, reason: 'unavailable' };
    },
    recordUsageJobCompleted() {
      $c.usageSurveyModal?.recordJobCompleted?.();
    },
    getUsageSurveyState() {
      return $c.usageSurveyModal?.getState?.() ?? null;
    },
    setCopilotSupported(supported) {
      $c.copilotPanel.setCopilotSupported(supported);
    },
    setCopilotState(state) {
      $c.copilotPanel.setCopilotState(state);
    },
    getCopilotState() {
      return $c.copilotPanel.getCopilotState();
    },
    handleCopilotStreamEvent(evt) {
      $c.copilotPanel.handleCopilotStreamEvent(evt);
    },
    openCopilotSettings() {
      $c.copilotPanel.openCopilotSettings();
    },
    closeCopilotSettings() {
      $c.copilotPanel.closeCopilotSettings();
    },
    onPendingAgentApproval(appr) {
      $c.copilotPanel.onPendingAgentApproval(appr);
    },
    onAgentApprovalResolved(resolved) {
      $c.copilotPanel.onAgentApprovalResolved(resolved);
    },
    resetWorkspaceUi() {
      $c.prepAtomChargeOverrides = {};
      $c.latestPrepUserOverrideCount = 0;
      $c.activeReceptorHasCrystalLigand = false;
      $c.dockTargetLigandId = null;
      $c.preparedInputsState = {
        vina_receptor_pdbqt: null,
        vina_ligand_pdbqt: null,
        ga_receptor_pdbqt: null,
        gnina_reference_sdf: null,
        ga_reference_sdf: null,
        pass_cnn_receptor_pdb: true,
      };
      $c.applyPreparedBadge('#pi-vina-rec-badge', null, 'Auto');
      $c.applyPreparedBadge('#pi-vina-lig-badge', null, 'Auto');
      $c.applyPreparedBadge('#pi-ga-rec-badge', null, 'Auto');
      $c.applyPreparedBadge('#pi-gnina-ref-badge', null, 'None');
      $c.applyPreparedBadge('#pi-ga-ref-badge', null, 'None');
      if ($c.dockQuickLigandInput) $c.dockQuickLigandInput.value = '';
      if ($c.dockQuickLigandStatus) {
        $c.dockQuickLigandStatus.style.display = 'none';
        $c.dockQuickLigandStatus.textContent = '';
      }
      const prepProt = $c.mount.querySelector('#prep-protein-atoms');
      const prepLig = $c.mount.querySelector('#prep-ligand-atoms');
      const prepWat = $c.mount.querySelector('#prep-water-count');
      const prepMet = $c.mount.querySelector('#prep-metals');
      const prepHet = $c.mount.querySelector('#prep-het-decisions');
      const prepCompact = $c.mount.querySelector('#prep-compact-summary');
      const prepMeta = $c.mount.querySelector('#prep-summary-meta');
      const stereoBox = $c.mount.querySelector('#dock-stereo-confirm-box');
      if (prepProt) prepProt.textContent = '—';
      if (prepLig) prepLig.textContent = '—';
      if (prepWat) prepWat.textContent = '—';
      if (prepMet) prepMet.textContent = 'None';
      if (prepHet) {
        prepHet.innerHTML = '';
        prepHet.style.display = 'none';
      }
      if (prepCompact) prepCompact.textContent = 'Standby · Open a .pdb / .cif structure to inspect prep.';
      if (prepMeta) prepMeta.textContent = 'Waters kept: — · Flex res: none · Rot. bonds: —';
      if (stereoBox) {
        stereoBox.style.display = 'none';
        stereoBox.innerHTML = '';
      }
      this.setDockingResult(null);
      this.setBatchReport(null);
      $c.hitTriageMap = {};
      $c.activeBatchTriageFilter = 'all';
      $c.batchTriagePbValidOnly = false;
      if ($c.batchTriagePbValidChk) $c.batchTriagePbValidChk.checked = false;
      $c.renderBatchResultsTable();
      this.setMultiProteinReport(null);
      this.setLigandLibrary([]);
      this.setInteractions([]);
      this.setMeasurements([]);
      this.setDiagram2dReport(null);
      this.clearSuperposeResult();
      this.setMdSession(null);
      this.resetMdAdvancedPanels();
      this.setProjectAuditSnapshot(null);
      $c.resetAllAnalysisPanels({ scope: 'complex' });
      $c.tab5AffinityPanel.resetSessionState({
        clearStaged: true,
        clearExperimental: true,
        resetEndpointPolicy: true,
      });
      this.setGridBox({
        center: [0, 0, 0],
        size: [20, 20, 20],
        padding_angstrom: 4.0,
        visible: true,
      });
      this.setWelcomeVisible(true);
    },
    setWelcomeVisible(visible) {
      const show = Boolean(visible);
      if ($c.welcomeOverlay) {
        $c.welcomeOverlay.hidden = !show;
        $c.welcomeOverlay.style.display = show ? 'flex' : 'none';
        $c.welcomeOverlay.classList.remove('dragover');
        $c.welcomeOverlay.classList.toggle('is-paused', !show);
      }
      if (show) {
        const pill = $c.mount.querySelector('#molstar-pill');
        if (pill) pill.textContent = 'Ready · Open a structure to begin';
        const prepBadge = $c.mount.querySelector('#prep-status-badge');
        const prepCallout = $c.mount.querySelector('#prep-callout');
        if (prepBadge) {
          prepBadge.textContent = 'Standby';
          prepBadge.className = 'kite-badge';
        }
        if (prepCallout) {
          prepCallout.className = 'kite-callout';
          prepCallout.textContent = 'Open a .pdb / .cif structure or .kiteproj project to inspect receptor prep.';
        }
        if ($c.seqStatusBadge) $c.seqStatusBadge.textContent = '0 res · 0 pocket';
        if ($c.sequenceResiduesEl) {
          $c.sequenceResiduesEl.innerHTML = '<span class="kite-seq-empty">Open a structure to view sequence...</span>';
        }
      }
    },
    isWelcomeVisible() {
      return Boolean($c.welcomeOverlay && !$c.welcomeOverlay.hidden && $c.welcomeOverlay.style.display !== 'none');
    },
    setWelcomeScene(sceneId, options) {
      return $c.setWelcomeScene(sceneId, options);
    },
    getWelcomeScene() {
      return $c.activeWelcomeSceneId;
    },
    getWelcomeScenes() {
      return $c.WELCOME_SCENES.map(({ id, model, title, trTitle, caption }) => ({
        id,
        model,
        title,
        trTitle,
        caption,
      }));
    },
    getHitTriageSnapshot() {
      return $c.serializeTriageForProject($c.hitTriageMap);
    },
    setBatchHitTriage(ligandId, status, note = undefined) {
      const cid = $c.getActiveBatchComplexId();
      const key = $c.buildBatchTriageKey(cid, ligandId);
      const row = $c.currentBatchReport?.results?.find?.((r) => r.ligand_id === ligandId);
      $c.hitTriageMap = $c.setTriageDecision($c.hitTriageMap, {
        key,
        complexId: cid,
        ligandId,
        ligandName: row?.ligand_name || ligandId,
        poseId: 1,
        status,
        ...(note !== undefined ? { note } : {}),
      });
      $c.renderBatchResultsTable();
    },
    openScriptConsole() {
      $c.scriptConsole?.open?.();
    },
    closeScriptConsole() {
      $c.scriptConsole?.close?.();
    },
    runKiteScript(script) {
      return $c.scriptConsole?.run?.(script);
    },
    setHitTriageSnapshot(rawMap) {
      $c.hitTriageMap = $c.deserializeTriageFromProject(rawMap);
      $c.renderBatchResultsTable();
      if ($c.selectedPoseId != null && Array.isArray($c.lastDockingResult?.poses)) {
        const curPose = $c.lastDockingResult.poses.find((p) => p.pose_id === $c.selectedPoseId);
        if (curPose) $c.renderPoseBreakdown(curPose);
      }
    },
    getBatchCheckpointConfig() {
      const dir = String($c.batchCheckpointDirInput?.value || '').trim();
      return {
        checkpoint_dir: dir || null,
        resume_from_checkpoint: Boolean($c.chkBatchResumeCheckpoint?.checked ?? true),
      };
    },
    dispose() {
      $c.disposeWorkbench();
    },
  };
}
